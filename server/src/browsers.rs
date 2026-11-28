//! Remote browsers that keep running after you close the dashboard (or restart it).
//! Each session is a headless Chromium launched with `systemd-run --user` as its own unit,
//! so it lives outside this process's cgroup. The UI watches and drives it over CDP:
//! /ws/browser/:id is a WebSocket proxy to the page's DevTools socket.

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
use std::path::PathBuf;
use tokio_tungstenite::tungstenite::Message as TMsg;

type ApiErr = (StatusCode, String);
fn ise(e: impl ToString) -> ApiErr { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }

#[derive(Serialize, Deserialize, Clone)]
pub struct Session { id: String, name: String, port: u16, created: i64 }

fn data_dir() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    PathBuf::from(home).join(".local/share/home-server/browsers")
}
fn index_path() -> PathBuf { data_dir().join("sessions.json") }
fn unit(id: &str) -> String { format!("hs-browser-{id}") }

async fn load() -> Vec<Session> {
    tokio::fs::read(index_path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
async fn save(v: &[Session]) -> Result<(), ApiErr> {
    tokio::fs::create_dir_all(data_dir()).await.map_err(ise)?;
    tokio::fs::write(index_path(), serde_json::to_vec_pretty(v).unwrap()).await.map_err(ise)
}

async fn chromium() -> Option<String> {
    for c in ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"] {
        if !crate::extra::sh("which", &[c]).await.trim().is_empty() { return Some(c.into()); }
    }
    None
}

async fn targets(port: u16) -> Option<Vec<Value>> {
    let r = reqwest::get(format!("http://127.0.0.1:{port}/json/list")).await.ok()?;
    r.json::<Vec<Value>>().await.ok()
}

pub async fn list() -> Json<Value> {
    let mut out = vec![];
    for s in load().await {
        let page = targets(s.port).await
            .and_then(|t| t.into_iter().find(|t| t["type"] == "page"));
        out.push(json!({
            "id": s.id, "name": s.name, "created": s.created,
            "running": page.is_some(),
            "title": page.as_ref().map(|p| p["title"].clone()),
            "url": page.as_ref().map(|p| p["url"].clone()),
        }));
    }
    Json(json!({ "available": chromium().await.is_some(), "sessions": out }))
}

#[derive(Deserialize)]
pub struct NewReq { #[serde(default)] name: String, #[serde(default)] url: String }

pub async fn create(Json(r): Json<NewReq>) -> Result<Json<Value>, ApiErr> {
    let bin = chromium().await.ok_or_else(|| (StatusCode::NOT_IMPLEMENTED, "Chromium is not installed. Run: sudo snap install chromium".to_string()))?;
    let mut all = load().await;
    let id = uuid::Uuid::new_v4().simple().to_string()[..8].to_string();
    let port = (9300..9400).find(|p| !all.iter().any(|s| s.port == *p)).ok_or_else(|| ise("too many sessions"))?;
    let profile = data_dir().join(&id);
    tokio::fs::create_dir_all(&profile).await.map_err(ise)?;
    let url = if r.url.is_empty() { "https://www.google.com".to_string() } else { r.url };
    let out = tokio::process::Command::new("systemd-run")
        .args(["--user", "--collect", &format!("--unit={}", unit(&id)), "--property=Restart=on-failure", &bin,
            "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
            "--window-size=1280,800", &format!("--remote-debugging-port={port}"), "--remote-debugging-address=127.0.0.1",
            "--remote-allow-origins=*", &format!("--user-data-dir={}", profile.display()), &url])
        .output().await.map_err(ise)?;
    if !out.status.success() { return Err(ise(String::from_utf8_lossy(&out.stderr))); }
    let name = if r.name.is_empty() { format!("Browser {}", all.len() + 1) } else { r.name };
    all.push(Session { id: id.clone(), name, port, created: chrono::Utc::now().timestamp() });
    save(&all).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn remove(Path(id): Path<String>) -> Result<StatusCode, ApiErr> {
    let mut all = load().await;
    let _ = tokio::process::Command::new("systemctl").args(["--user", "stop", &unit(&id)]).output().await;
    all.retain(|s| s.id != id);
    save(&all).await?;
    let _ = tokio::fs::remove_dir_all(data_dir().join(&id)).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Relaunch a stopped session with its saved profile (cookies and logins survive).
pub async fn start(Path(id): Path<String>) -> Result<&'static str, ApiErr> {
    let all = load().await;
    let s = all.iter().find(|s| s.id == id).ok_or((StatusCode::NOT_FOUND, "no such session".into()))?;
    if targets(s.port).await.is_some() { return Ok("ok"); }
    let bin = chromium().await.ok_or_else(|| ise("Chromium is not installed"))?;
    let profile = data_dir().join(&id);
    let out = tokio::process::Command::new("systemd-run")
        .args(["--user", "--collect", &format!("--unit={}", unit(&id)), "--property=Restart=on-failure", &bin,
            "--headless=new", "--no-first-run", "--disable-gpu", "--window-size=1280,800",
            &format!("--remote-debugging-port={}", s.port), "--remote-debugging-address=127.0.0.1",
            "--remote-allow-origins=*", &format!("--user-data-dir={}", profile.display()), "--restore-last-session"])
        .output().await.map_err(ise)?;
    if out.status.success() { Ok("ok") } else { Err(ise(String::from_utf8_lossy(&out.stderr))) }
}

pub async fn ws(State(_s): State<AppState>, Path(id): Path<String>, up: WebSocketUpgrade) -> Result<Response, ApiErr> {
    let s = load().await.into_iter().find(|s| s.id == id).ok_or((StatusCode::NOT_FOUND, "no such session".into()))?;
    let page = targets(s.port).await.and_then(|t| t.into_iter().find(|t| t["type"] == "page"))
        .ok_or((StatusCode::SERVICE_UNAVAILABLE, "browser not running".into()))?;
    let target = page["webSocketDebuggerUrl"].as_str().unwrap_or_default().to_string();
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
