//! Notifications: agents finishing, apps installed, disk/heat/memory alerts, failed services.
//! Kept in memory and mirrored to ~/.local/share/home-server/notifications.json.

use crate::AppState;
use axum::{extract::State, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Arc};
use tokio::sync::RwLock;

#[derive(Serialize, Deserialize, Clone)]
pub struct Note { id: u64, t: i64, kind: String, title: String, body: String, read: bool }

pub type Shared = Arc<RwLock<Vec<Note>>>;
const KEEP: usize = 200;

fn path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/notifications.json")
}

pub fn load() -> Shared {
    let v = std::fs::read(path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    Arc::new(RwLock::new(v))
}

async fn persist(v: &[Note]) {
    let p = path();
    if let Some(d) = p.parent() { let _ = tokio::fs::create_dir_all(d).await; }
    let _ = tokio::fs::write(p, serde_json::to_vec(v).unwrap_or_default()).await;
}

/// kind: "success" | "error" | "warning" | "info"
pub async fn push(state: &AppState, kind: &str, title: impl Into<String>, body: impl Into<String>) {
    let mut v = state.notes.write().await;
    let id = v.iter().map(|n| n.id).max().unwrap_or(0) + 1;
    v.insert(0, Note { id, t: chrono::Utc::now().timestamp_millis(), kind: kind.into(), title: title.into(), body: body.into(), read: false });
    v.truncate(KEEP);
    persist(&v).await;
}

pub async fn list(State(s): State<AppState>) -> Json<Value> {
    let v = s.notes.read().await;
    Json(json!({ "unread": v.iter().filter(|n| !n.read).count(), "items": *v }))
}

pub async fn read_all(State(s): State<AppState>) -> &'static str {
    let mut v = s.notes.write().await;
    v.iter_mut().for_each(|n| n.read = true);
    persist(&v).await;
    "ok"
}

pub async fn clear(State(s): State<AppState>) -> &'static str {
    let mut v = s.notes.write().await;
    v.clear();
    persist(&v).await;
    "ok"
}

/// Watches the machine and raises alerts, each at most once per cool-down.
pub fn spawn_watch(state: AppState) {
    tokio::spawn(async move {
        let mut last: std::collections::HashMap<&'static str, i64> = Default::default();
        let mut failed_before = 0usize;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            tick.tick().await;
            let now = chrono::Utc::now().timestamp();
            let mut due = |k: &'static str, every: i64| { let ok = now - last.get(k).copied().unwrap_or(0) > every; if ok { last.insert(k, now); } ok };
            let s = crate::stats::collect(&state).await;
            if let Some(root) = s.disks.iter().find(|d| d["mount"] == "/") {
                let (t, f) = (root["total"].as_f64().unwrap_or(1.0), root["free"].as_f64().unwrap_or(0.0));
                let used = (1.0 - f / t.max(1.0)) * 100.0;
                if used > 90.0 && due("disk", 6 * 3600) { push(&state, "warning", "System disk almost full", format!("{used:.0}% used. Ask the assistant to clean up old logs and Docker images.")).await; }
            }
            let temp = s.max_temp();
            if temp > 90.0 && due("temp", 1800) { push(&state, "warning", "Running hot", format!("CPU at {temp:.0}°C. Check the fan and keep the lid open.")).await; }
            let mem = s.mem_used as f64 / s.mem_total.max(1) as f64 * 100.0;
            if mem > 95.0 && due("mem", 1800) { push(&state, "warning", "Memory nearly full", format!("{mem:.0}% in use.")).await; }
            if let Some(b) = &s.battery {
                if b["status"] == "Discharging" && due("power", 3600) { push(&state, "warning", "Running on battery", format!("Charger unplugged, {}% left.", b["capacity"])).await; }
            }
            let failed = crate::extra::sh("systemctl", &["--failed", "--plain", "--no-legend", "--type=service"]).await;
            let names: Vec<&str> = failed.lines().filter_map(|l| l.split_whitespace().next()).collect();
            if names.len() > failed_before { push(&state, "error", "A service failed", names.join(", ")).await; }
            failed_before = names.len();
        }
    });
}
