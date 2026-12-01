//! Integrations: Docker, journald logs, network/tunnels, updates, power.

use axum::{
    extract::{Path, Query},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

type ApiErr = (StatusCode, String);

/// Runs a command and returns stdout ("" on failure). Never goes through a shell.
pub async fn sh(cmd: &str, args: &[&str]) -> String {
    tokio::process::Command::new(cmd).args(args).output().await
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

async fn run_ok(cmd: &str, args: &[&str]) -> Result<String, ApiErr> {
    let o = tokio::process::Command::new(cmd).args(args).output().await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).into()) }
    else { Err((StatusCode::INTERNAL_SERVER_ERROR, String::from_utf8_lossy(&o.stderr).trim().to_string())) }
}

fn safe_name(s: &str) -> Result<(), ApiErr> {
    if !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@:".contains(c)) { Ok(()) }
    else { Err((StatusCode::BAD_REQUEST, "bad name".into())) }
}

// ---------- Docker ----------

pub async fn containers() -> Json<Value> {
    let ps = sh("docker", &["ps", "-a", "--format", "{{json .}}"]).await;
    let stats = sh("docker", &["stats", "--no-stream", "--format", "{{json .}}"]).await;
    let stats: Vec<Value> = stats.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    let list: Vec<Value> = ps.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).map(|c| {
        let st = stats.iter().find(|s| s["ID"].as_str().map(|id| c["ID"].as_str().unwrap_or("").starts_with(id)).unwrap_or(false));
        json!({
            "id": c["ID"], "name": c["Names"], "image": c["Image"], "state": c["State"],
            "status": c["Status"], "ports": c["Ports"],
            "cpu": st.map(|s| s["CPUPerc"].clone()), "mem": st.map(|s| s["MemUsage"].clone()),
        })
    }).collect();
    let installed = !sh("which", &["docker"]).await.trim().is_empty();
    Json(json!({ "installed": installed, "containers": list }))
}

pub async fn container_action(Path((id, action)): Path<(String, String)>) -> Result<&'static str, ApiErr> {
    safe_name(&id)?;
    if !["start", "stop", "restart"].contains(&action.as_str()) { return Err((StatusCode::BAD_REQUEST, "bad action".into())); }
    run_ok("docker", &[&action, &id]).await.map(|_| "ok")
}

pub async fn container_logs(Path(id): Path<String>) -> Result<String, ApiErr> {
    safe_name(&id)?;
    let o = tokio::process::Command::new("docker").args(["logs", "--tail", "300", &id]).output().await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)))
}

// ---------- Logs ----------

#[derive(Deserialize)]
pub struct LogQ { unit: Option<String>, #[serde(default)] priority: Option<String>, lines: Option<u32> }

pub async fn logs(Query(q): Query<LogQ>) -> Result<Json<Vec<Value>>, ApiErr> {
    let n = q.lines.unwrap_or(200).min(2000).to_string();
    let mut args = vec!["--no-pager", "-o", "json", "-n", &n];
    if let Some(u) = q.unit.as_deref().filter(|u| !u.is_empty()) { safe_name(u)?; args.extend(["-u", u]); }
    if let Some(p) = q.priority.as_deref().filter(|p| !p.is_empty()) {
        if !["0", "1", "2", "3", "4", "5", "6", "7"].contains(&p) { return Err((StatusCode::BAD_REQUEST, "bad priority".into())); }
        args.extend(["-p", p]);
    }
    let out = sh("journalctl", &args).await;
    let v = out.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).map(|e| json!({
        "t": e["__REALTIME_TIMESTAMP"].as_str().and_then(|s| s.parse::<i64>().ok()).map(|us| us / 1000),
        "unit": e["_SYSTEMD_UNIT"].as_str().or(e["SYSLOG_IDENTIFIER"].as_str()),
        "prio": e["PRIORITY"].as_str().and_then(|s| s.parse::<u8>().ok()),
        "msg": e["MESSAGE"].as_str().unwrap_or(""),
    })).collect();
    Ok(Json(v))
}

// ---------- Network ----------

pub async fn network() -> Json<Value> {
    let addrs: Value = serde_json::from_str(&sh("ip", &["-j", "addr"]).await).unwrap_or_default();
    let ifaces: Vec<Value> = addrs.as_array().cloned().unwrap_or_default().into_iter()
        .filter(|i| i["ifname"] != "lo")
        .map(|i| json!({
            "name": i["ifname"], "state": i["operstate"], "mac": i["address"],
            "addrs": i["addr_info"].as_array().map(|a| a.iter().map(|x| format!("{}/{}", x["local"].as_str().unwrap_or(""), x["prefixlen"])).collect::<Vec<_>>()),
        })).collect();
    let wifi = sh("nmcli", &["-t", "-f", "ACTIVE,SSID,SIGNAL,RATE", "dev", "wifi"]).await;
    let wifi = wifi.lines().find(|l| l.starts_with("yes:")).map(|l| {
        let f: Vec<&str> = l.split(':').collect();
        json!({ "ssid": f.get(1), "signal": f.get(2).and_then(|s| s.parse::<u8>().ok()), "rate": f.get(3) })
    });
    let ts: Value = serde_json::from_str(&sh("tailscale", &["status", "--json"]).await).unwrap_or(Value::Null);
    let tailscale = (!ts.is_null()).then(|| json!({
        "state": ts["BackendState"], "ip": ts["Self"]["TailscaleIPs"][0], "dns": ts["Self"]["DNSName"],
        "peers": ts["Peer"].as_object().map(|p| p.values().map(|x| json!({
            "name": x["HostName"], "online": x["Online"], "os": x["OS"], "ip": x["TailscaleIPs"][0],
        })).collect::<Vec<_>>()),
    }));
    let cf = sh("systemctl", &["is-active", "cloudflared"]).await;
    let public_ip = tokio::time::timeout(std::time::Duration::from_secs(3), reqwest::get("https://api.ipify.org"))
        .await.ok().and_then(|r| r.ok());
    let public_ip = match public_ip { Some(r) => r.text().await.ok(), None => None };
    let listening = sh("ss", &["-Hltnp"]).await.lines().take(40).map(|l| {
        let f: Vec<&str> = l.split_whitespace().collect();
        json!({ "addr": f.get(3), "proc": f.get(5).map(|p| p.split('"').nth(1).unwrap_or(p)) })
    }).collect::<Vec<_>>();
    Json(json!({
        "interfaces": ifaces, "wifi": wifi, "tailscale": tailscale,
        "cloudflared": cf.trim() == "active", "public_ip": public_ip, "listening": listening,
    }))
}

// ---------- System: updates and power ----------

pub async fn updates() -> Json<Value> {
    let out = sh("apt", &["list", "--upgradable"]).await;
    let pkgs: Vec<&str> = out.lines().filter(|l| l.contains('/')).map(|l| l.split('/').next().unwrap_or(l)).collect();
    let reboot = std::path::Path::new("/var/run/reboot-required").exists();
    Json(json!({ "count": pkgs.len(), "packages": pkgs, "reboot_required": reboot }))
}

pub async fn power(Path(action): Path<String>) -> Result<&'static str, ApiErr> {
    let verb = match action.as_str() { "reboot" => "reboot", "shutdown" => "poweroff", _ => return Err((StatusCode::BAD_REQUEST, "bad action".into())) };
    run_ok("sudo", &["-n", "systemctl", verb]).await.map(|_| "ok")
}

// ---------- Scheduled power ----------

#[derive(Deserialize)]
pub struct Sched { action: String, minutes: u32 }

pub async fn schedule(Json(s): Json<Sched>) -> Result<&'static str, ApiErr> {
    if s.minutes == 0 || s.minutes > 24 * 60 { return Err((StatusCode::BAD_REQUEST, "pick 1 minute to 24 hours".into())); }
    let flag = match s.action.as_str() { "reboot" => "-r", "shutdown" => "-P", _ => return Err((StatusCode::BAD_REQUEST, "bad action".into())) };
    run_ok("sudo", &["-n", "/usr/sbin/shutdown", flag, &format!("+{}", s.minutes), "Scheduled from Home Server"]).await.map(|_| "ok")
}

pub async fn schedule_cancel() -> Result<&'static str, ApiErr> {
    run_ok("sudo", &["-n", "/usr/sbin/shutdown", "-c"]).await.map(|_| "ok")
}

/// systemd writes the pending shutdown here: USEC=<when> and MODE=reboot|poweroff.
pub async fn schedule_status() -> Json<Value> {
    let s = tokio::fs::read_to_string("/run/systemd/shutdown/scheduled").await.unwrap_or_default();
    let get = |k: &str| s.lines().find_map(|l| l.strip_prefix(k)).map(str::to_string);
    let at = get("USEC=").and_then(|u| u.parse::<i64>().ok()).map(|u| u / 1000);
    Json(json!({ "scheduled": at.is_some(), "at": at, "mode": get("MODE=") }))
}

// ---------- Dashboard password ----------

#[derive(Deserialize)]
pub struct PwChange { current: String, new: String }

pub async fn change_password(axum::extract::State(s): axum::extract::State<crate::AppState>, Json(p): Json<PwChange>) -> Result<&'static str, ApiErr> {
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    let mut current = s.password.write().await;
    if !crate::auth::constant_eq(p.current.as_bytes(), current.as_bytes()) {
        return Err((StatusCode::UNPROCESSABLE_ENTITY, "Current password is incorrect.".into()));
    }
    save_dashboard_password(&mut current, p.new).await
}

#[derive(Deserialize)]
pub struct PwReset { vnc: String, new: String }

static RESET_ATTEMPT: tokio::sync::Mutex<Option<std::time::Instant>> = tokio::sync::Mutex::const_new(None);

pub async fn reset_password(
    axum::extract::State(s): axum::extract::State<crate::AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: axum::http::HeaderMap,
    Json(p): Json<PwReset>,
) -> Result<&'static str, ApiErr> {
    let host = headers.get("host").and_then(|value| value.to_str().ok()).unwrap_or("");
    if !crate::local_access::direct_lan(peer, host, s.config.bind)
        || headers.keys().any(|name| name.as_str() == "forwarded" || name.as_str().starts_with("x-forwarded-"))
    {
        return Err((StatusCode::FORBIDDEN, "Connect directly to your server’s LAN address to reset the password.".into()));
    }
    let mut attempt = RESET_ATTEMPT.lock().await;
    if attempt.is_some_and(|last| last.elapsed() < std::time::Duration::from_secs(5)) {
        return Err((StatusCode::TOO_MANY_REQUESTS, "Wait five seconds before trying again.".into()));
    }
    *attempt = Some(std::time::Instant::now());
    validate_dashboard_password(&p.new)?;
    if !verify_vnc_password(&p.vnc).await {
        return Err((StatusCode::UNPROCESSABLE_ENTITY, "VNC verification failed. Check the desktop control password.".into()));
    }
    save_dashboard_password(&mut *s.password.write().await, p.new).await
}

async fn verify_vnc_password(password: &str) -> bool {
    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;

    if password.len() < 6 || password.len() > 1024 || password.chars().any(char::is_control) {
        return false;
    }
    let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from) else { return false };
    let modern = std::env::var_os("XDG_CONFIG_HOME").map(std::path::PathBuf::from)
        .unwrap_or_else(|| home.join(".config")).join("tigervnc/passwd");
    let stored = match tokio::fs::read(modern).await {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let Ok(bytes) = tokio::fs::read(home.join(".vnc/passwd")).await else { return false };
            bytes
        }
        Err(_) => return false,
    };
    if !matches!(stored.len(), 8 | 16) { return false; }
    let Ok(mut child) = tokio::process::Command::new("/usr/bin/vncpasswd")
        .arg("-f").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .kill_on_drop(true).spawn() else { return false };
    let mut input = child.stdin.take().expect("piped stdin");
    let result = tokio::time::timeout(std::time::Duration::from_secs(2), async move {
        input.write_all(password.as_bytes()).await?;
        input.write_all(b"\n").await?;
        drop(input);
        child.wait_with_output().await
    }).await;
    matches!(result, Ok(Ok(output)) if output.status.success() &&
        crate::auth::constant_eq(&output.stdout, &stored[..8]))
}

fn validate_dashboard_password(password: &str) -> Result<(), ApiErr> {
    if password.chars().count() < 10 || password.len() > 1024 || password.chars().any(char::is_control) {
        return Err((StatusCode::BAD_REQUEST, "Use at least 10 characters and no control characters.".into()));
    }
    Ok(())
}

async fn save_dashboard_password(current: &mut String, new: String) -> Result<&'static str, ApiErr> {
    validate_dashboard_password(&new)?;
    crate::write_state(&crate::data_dir().join("dashboard-password"), new.as_bytes()).await
        .map_err(|error| {
            tracing::error!(%error, "could not save dashboard password");
            (StatusCode::INTERNAL_SERVER_ERROR, "Could not save the new password.".into())
        })?;
    *current = new;
    Ok("ok")
}
