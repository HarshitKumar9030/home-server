//! Remote browsers that behave like your everyday Chrome, but live on the server.
//!
//! - Each session is a Chromium with its own persistent profile (cookies, logins, history,
//!   autofill, extensions' storage), launched with `systemd-run --user` as its own unit so it
//!   keeps running when you close the dashboard or the dashboard restarts.
//! - A keeper task saves every session's open tabs every 15 s and relaunches sessions after a
//!   reboot or crash with those tabs, so you come back to where you were.
//! - It presents a normal Chrome user agent (not "HeadlessChrome"), and downloads go to the NAS.
//! - The UI drives a tab over CDP through /ws/browser/:id/:tab (a WebSocket proxy).

use crate::AppState;
use axum::{
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, Path, State},
    http::StatusCode,
    response::Response,
    Json,
};
use futures::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, path::PathBuf, time::Duration};
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::Message as TMsg;

type ApiErr = (StatusCode, String);
fn ise(e: impl ToString) -> ApiErr { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }
fn nf() -> ApiErr { (StatusCode::NOT_FOUND, "no such browser".into()) }

#[derive(Serialize, Deserialize, Clone)]
pub struct Session {
    id: String,
    name: String,
    port: u16,
    created: i64,
    /// Open tabs at the last save, reopened on relaunch.
    #[serde(default)]
    tabs: Vec<String>,
    /// False once the user stops it on purpose, so the keeper doesn't bring it back.
    #[serde(default = "yes")]
    keep_alive: bool,
}
fn yes() -> bool { true }

static LAUNCH: Mutex<()> = Mutex::const_new(());
static INDEX: Mutex<()> = Mutex::const_new(());

fn data_dir() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    PathBuf::from(home).join(".local/share/home-server/browsers")
}
fn snap_profiles() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_else(|| "/tmp".into()))
        .join("snap/chromium/common/home-server-browsers")
}
fn index_path() -> PathBuf { data_dir().join("sessions.json") }
fn unit(id: &str) -> String { format!("hs-browser-{id}") }

async fn load() -> Vec<Session> {
    tokio::fs::read(index_path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
async fn save(v: &[Session]) -> Result<(), ApiErr> {
    tokio::fs::create_dir_all(data_dir()).await.map_err(ise)?;
    let tmp = index_path().with_extension("tmp");
    tokio::fs::write(&tmp, serde_json::to_vec_pretty(v).unwrap()).await.map_err(ise)?;
    tokio::fs::rename(tmp, index_path()).await.map_err(ise)
}
/// Read-modify-write the index under one lock.
async fn update<T>(f: impl FnOnce(&mut Vec<Session>) -> T) -> Result<T, ApiErr> {
    let _g = INDEX.lock().await;
    let mut all = load().await;
    let out = f(&mut all);
    save(&all).await?;
    Ok(out)
}

async fn chromium() -> Option<String> {
    if tokio::fs::try_exists("/snap/bin/chromium").await.unwrap_or(false) { return Some("/snap/bin/chromium".into()); }
    for c in ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"] {
        if !crate::extra::sh("which", &[c]).await.trim().is_empty() { return Some(c.into()); }
    }
    None
}

/// A regular desktop Chrome UA for the installed version, so sites treat it like normal Chrome.
async fn user_agent(bin: &str) -> String {
    let v = crate::extra::sh(bin, &["--version"]).await;
    let ver = v.split_whitespace().find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit())).unwrap_or("131.0.0.0");
    let major = ver.split('.').next().unwrap_or("131");
    format!("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36")
}

async fn launch(s: &Session) -> Result<(), ApiErr> {
    let bin = chromium().await.ok_or_else(|| (StatusCode::NOT_IMPLEMENTED, "Chromium is not installed. Run: sudo snap install chromium".to_string()))?;
    let _launch = LAUNCH.lock().await;
    if !load().await.iter().any(|entry| entry.id == s.id && entry.keep_alive) { return Ok(()); }
    let unit_name = unit(&s.id);
    let active = crate::extra::sh("systemctl", &["--user", "is-active", &unit_name]).await;
    if matches!(active.trim(), "active" | "activating" | "deactivating") { return Ok(()); }
    let legacy = data_dir().join(&s.id);
    let profile = if bin == "/snap/bin/chromium" {
        let profile = snap_profiles().join(&s.id);
        if !profile.exists() && legacy.exists() {
            tokio::fs::create_dir_all(snap_profiles()).await.map_err(ise)?;
            tokio::fs::rename(&legacy, &profile).await.map_err(|e| ise(format!("Could not migrate Chromium profile: {e}")))?;
        }
        profile
    } else { legacy };
    tokio::fs::create_dir_all(&profile).await.map_err(ise)?;
    let ua = user_agent(&bin).await;
    let _ = tokio::process::Command::new("systemctl").args(["--user", "reset-failed", &unit(&s.id)]).output().await;
    let mut args: Vec<String> = vec![
        "--user".into(), "--collect".into(), format!("--unit={}", unit(&s.id)),
        "--property=Restart=on-failure".into(), "--property=MemoryHigh=2G".into(), bin,
        "--headless=new".into(), "--no-first-run".into(), "--no-default-browser-check".into(),
        "--disable-gpu".into(), "--window-size=1280,800".into(), "--hide-scrollbars".into(),
        format!("--remote-debugging-port={}", s.port), "--remote-debugging-address=127.0.0.1".into(),
        "--remote-allow-origins=*".into(),
        format!("--user-data-dir={}", profile.display()),
        format!("--user-agent={ua}"),
        "--disable-blink-features=AutomationControlled".into(),
        "--password-store=basic".into(), // keeps saved passwords working without a desktop keyring
        "--lang=en-US".into(),
    ].into_iter().map(Into::into).collect();
    let tabs: Vec<String> = s.tabs.iter().filter(|u| !u.is_empty() && !u.starts_with("devtools://")).cloned().collect();
    args.push(tabs.first().cloned().unwrap_or_else(|| "about:blank".into()));
    let out = tokio::process::Command::new("systemd-run").args(&args).output().await.map_err(ise)?;
    if !out.status.success() { return Err(ise(String::from_utf8_lossy(&out.stderr))); }
    if tabs.len() > 1 {
        let client = reqwest::Client::builder().timeout(Duration::from_secs(2)).build().map_err(ise)?;
        let endpoint = format!("http://127.0.0.1:{}/json/version", s.port);
        for _ in 0..30 {
            if let Ok(response) = client.get(&endpoint).send().await {
                if let Ok(version) = response.json::<Value>().await {
                    if let Some(ws) = version["webSocketDebuggerUrl"].as_str() {
                        for url in tabs.iter().skip(1) {
                            let _ = cdp_once(ws, "Target.createTarget", json!({"url": url})).await;
                        }
                        break;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }
    Ok(())
}

async fn targets(port: u16) -> Option<Vec<Value>> {
    let r = tokio::time::timeout(Duration::from_secs(2), reqwest::get(format!("http://127.0.0.1:{port}/json/list"))).await.ok()?.ok()?;
    let v = r.json::<Vec<Value>>().await.ok()?;
    Some(v.into_iter().filter(|t| t["type"] == "page" && !t["url"].as_str().unwrap_or("").starts_with("devtools://")).collect())
}

/// Sends one CDP command on a fresh connection and returns its result.
async fn cdp_once(ws_url: &str, method: &str, params: Value) -> Option<Value> {
    let (mut c, _) = tokio_tungstenite::connect_async(ws_url).await.ok()?;
    c.send(TMsg::Text(json!({ "id": 1, "method": method, "params": params }).to_string().into())).await.ok()?;
    while let Some(Ok(m)) = tokio::time::timeout(Duration::from_secs(5), c.next()).await.ok()? {
        if let TMsg::Text(t) = m {
            let v: Value = serde_json::from_str(&t).ok()?;
            if v["id"] == 1 { return Some(v["result"].clone()); }
        }
    }
    None
}

async fn set_downloads(port: u16, nas_root: &str) {
    let Some(ver) = reqwest::get(format!("http://127.0.0.1:{port}/json/version")).await.ok() else { return };
    let Ok(v) = ver.json::<Value>().await else { return };
    let Some(ws) = v["webSocketDebuggerUrl"].as_str() else { return };
    let dir = PathBuf::from(nas_root).join("Downloads");
    let _ = tokio::fs::create_dir_all(&dir).await;
    cdp_once(ws, "Browser.setDownloadBehavior", json!({ "behavior": "allow", "downloadPath": dir, "eventsEnabled": false })).await;
}

/// Saves open tabs, relaunches sessions that should be alive, points downloads at the NAS.
pub fn spawn_keeper(state: AppState) {
    tokio::spawn(async move {
        let mut configured: HashSet<u16> = HashSet::new();
        let mut first = true;
        loop {
            let all = load().await;
            for s in &all {
                match targets(s.port).await {
                    Some(t) => {
                        if configured.insert(s.port) { set_downloads(s.port, &state.config.nas_root).await; }
                        let urls: Vec<String> = t.iter().filter_map(|x| x["url"].as_str().map(String::from)).collect();
                        if !urls.is_empty() && urls != s.tabs {
                            let id = s.id.clone();
                            let _ = update(|v| if let Some(x) = v.iter_mut().find(|x| x.id == id) { x.tabs = urls }).await;
                        }
                    }
                    None => {
                        configured.remove(&s.port);
                        // Restart after a reboot (first pass) or a crash that systemd gave up on.
                        if s.keep_alive {
                            let active = crate::extra::sh("systemctl", &["--user", "is-active", &unit(&s.id)]).await;
                            if first || active.trim() != "activating" {
                                if let Err(e) = launch(s).await { tracing::warn!("browser {} relaunch: {}", s.id, e.1); }
                            }
                        }
                    }
                }
            }
            first = false;
            tokio::time::sleep(Duration::from_secs(15)).await;
        }
    });
}

pub async fn list() -> Json<Value> {
    let mut out = vec![];
    for s in load().await {
        let tabs = targets(s.port).await;
        let first = tabs.as_ref().and_then(|t| t.first().cloned());
        out.push(json!({
            "id": s.id, "name": s.name, "created": s.created,
            "running": tabs.is_some(),
            "tab_count": tabs.as_ref().map(|t| t.len()).unwrap_or(s.tabs.len()),
            "title": first.as_ref().map(|p| p["title"].clone()),
            "url": first.as_ref().map(|p| p["url"].clone()).or_else(|| s.tabs.first().map(|u| json!(u))),
        }));
    }
    Json(json!({ "available": chromium().await.is_some(), "sessions": out }))
}

#[derive(Deserialize)]
pub struct NewReq { #[serde(default)] name: String, #[serde(default)] url: String }

pub async fn create(Json(r): Json<NewReq>) -> Result<Json<Value>, ApiErr> {
    let id = uuid::Uuid::new_v4().simple().to_string()[..8].to_string();
    let s = update(|all| {
        let port = (9300..9400).find(|p| !all.iter().any(|s| s.port == *p))?;
        let name = if r.name.is_empty() { format!("Browser {}", all.len() + 1) } else { r.name.clone() };
        let s = Session { id: id.clone(), name, port, created: chrono::Utc::now().timestamp(),
            tabs: if r.url.is_empty() { vec![] } else { vec![r.url.clone()] }, keep_alive: true };
        all.push(s.clone());
        Some(s)
    }).await?.ok_or_else(|| ise("too many sessions"))?;
    if let Err(e) = launch(&s).await {
        let _ = update(|all| all.retain(|x| x.id != s.id)).await;
        return Err(e);
    }
    Ok(Json(json!({ "id": id })))
}

pub async fn remove(Path(id): Path<String>) -> Result<StatusCode, ApiErr> {
    let _launch = LAUNCH.lock().await;
    if !load().await.iter().any(|s| s.id == id) { return Err(nf()); }
    let _ = tokio::process::Command::new("systemctl").args(["--user", "stop", &unit(&id)]).output().await;
    update(|all| all.retain(|s| s.id != id)).await?;
    let _ = tokio::fs::remove_dir_all(data_dir().join(&id)).await;
    let _ = tokio::fs::remove_dir_all(snap_profiles().join(&id)).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Resume a stopped session with its profile and last tabs.
pub async fn start(Path(id): Path<String>) -> Result<&'static str, ApiErr> {
    let s = update(|all| all.iter_mut().find(|s| s.id == id).map(|s| { s.keep_alive = true; s.clone() })).await?.ok_or_else(nf)?;
    if targets(s.port).await.is_none() { launch(&s).await?; }
    Ok("ok")
}

/// Stop to free memory; tabs and profile are kept for the next start.
pub async fn stop(Path(id): Path<String>) -> Result<&'static str, ApiErr> {
    let _launch = LAUNCH.lock().await;
    let s = update(|all| all.iter_mut().find(|s| s.id == id).map(|s| { s.keep_alive = false; s.clone() })).await?.ok_or_else(nf)?;
    if let Some(t) = targets(s.port).await {
        let urls: Vec<String> = t.iter().filter_map(|x| x["url"].as_str().map(String::from)).collect();
        update(|all| if let Some(x) = all.iter_mut().find(|x| x.id == id) { x.tabs = urls }).await?;
    }
    let _ = tokio::process::Command::new("systemctl").args(["--user", "stop", &unit(&id)]).output().await;
    Ok("ok")
}

async fn port_of(id: &str) -> Result<u16, ApiErr> {
    load().await.into_iter().find(|s| s.id == id).map(|s| s.port).ok_or_else(nf)
}

pub async fn tabs(Path(id): Path<String>) -> Result<Json<Value>, ApiErr> {
    let t = targets(port_of(&id).await?).await.ok_or((StatusCode::SERVICE_UNAVAILABLE, "browser not running".into()))?;
    Ok(Json(json!(t.iter().map(|x| json!({ "id": x["id"], "title": x["title"], "url": x["url"], "favicon": x["faviconUrl"] })).collect::<Vec<_>>())))
}

#[derive(Deserialize)]
pub struct TabReq { #[serde(default)] url: String }

pub async fn new_tab(Path(id): Path<String>, Json(r): Json<TabReq>) -> Result<Json<Value>, ApiErr> {
    let port = port_of(&id).await?;
    let url = if r.url.is_empty() { "https://www.google.com".to_string() } else { r.url };
    let res = reqwest::Client::new().put(format!("http://127.0.0.1:{port}/json/new?{url}")).send().await.map_err(ise)?;
    let v: Value = res.json().await.map_err(ise)?;
    Ok(Json(json!({ "id": v["id"] })))
}

pub async fn close_tab(Path((id, tab)): Path<(String, String)>) -> Result<StatusCode, ApiErr> {
    if !tab.chars().all(|c| c.is_ascii_alphanumeric()) { return Err((StatusCode::BAD_REQUEST, "bad tab".into())); }
    let port = port_of(&id).await?;
    reqwest::get(format!("http://127.0.0.1:{port}/json/close/{tab}")).await.map_err(ise)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn ws(State(_s): State<AppState>, Path((id, tab)): Path<(String, String)>, up: WebSocketUpgrade) -> Result<Response, ApiErr> {
    if !tab.chars().all(|c| c.is_ascii_alphanumeric()) { return Err((StatusCode::BAD_REQUEST, "bad tab".into())); }
    let port = port_of(&id).await?;
    let target = format!("ws://127.0.0.1:{port}/devtools/page/{tab}");
    Ok(up.max_message_size(64 << 20).on_upgrade(move |sock| bridge(sock, target)))
}

async fn bridge(sock: WebSocket, target: String) {
    let Ok((cdp, _)) = tokio_tungstenite::connect_async(target.as_str()).await else { return };
    let (mut cdp_tx, mut cdp_rx) = cdp.split();
    let (mut ws_tx, mut ws_rx) = sock.split();
    let up = async {
        while let Some(Ok(m)) = ws_rx.next().await {
            let m = match m { Message::Text(t) => TMsg::Text(t.into()), Message::Close(_) => break, _ => continue };
            if cdp_tx.send(m).await.is_err() { break; }
        }
    };
    let down = async {
        while let Some(Ok(m)) = cdp_rx.next().await {
            let m = match m { TMsg::Text(t) => Message::Text(t.to_string()), TMsg::Close(_) => break, _ => continue };
            if ws_tx.send(m).await.is_err() { break; }
        }
    };
    tokio::select! { _ = up => {}, _ = down => {} }
}
