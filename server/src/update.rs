//! Self-update: compare the running checkout with its upstream and run deploy/update.sh as a
//! separate systemd user unit, so restarting this process doesn't kill the update midway.

use axum::{http::StatusCode, Json};
use serde_json::{json, Value};
use std::path::PathBuf;

/// The repo root: the server runs from <root>/server.
fn root() -> PathBuf {
    std::env::current_dir().ok().and_then(|d| d.parent().map(|p| p.to_path_buf())).unwrap_or_else(|| PathBuf::from(".."))
}

async fn git(args: &[&str]) -> String {
    tokio::process::Command::new("git").arg("-C").arg(root()).args(args).output().await
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
}

pub async fn status() -> Json<Value> {
    let _ = tokio::time::timeout(std::time::Duration::from_secs(15), git(&["fetch", "--quiet"])).await;
    let current = git(&["rev-parse", "--short", "HEAD"]).await;
    let behind: u32 = git(&["rev-list", "--count", "HEAD..@{u}"]).await.parse().unwrap_or(0);
    let log = git(&["log", "--format=%h%x09%s%x09%cr", "HEAD..@{u}", "-n", "20"]).await;
    let commits: Vec<Value> = log.lines().filter_map(|l| {
        let mut p = l.splitn(3, '\t');
        Some(json!({ "sha": p.next()?, "subject": p.next()?, "when": p.next()? }))
    }).collect();
    let running = crate::extra::sh("systemctl", &["--user", "is-active", "hs-update"]).await.trim() == "active";
    let last = tokio::fs::read_to_string(log_path()).await.unwrap_or_default();
    let tail: Vec<&str> = last.lines().rev().take(12).collect::<Vec<_>>().into_iter().rev().collect();
    Json(json!({
        "current": current, "date": git(&["log", "-1", "--format=%cr"]).await,
        "behind": behind, "commits": commits, "running": running, "log": tail.join("\n"),
    }))
}

fn log_path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/update.log")
}

pub async fn start() -> Result<Json<Value>, (StatusCode, String)> {
    let script = root().join("deploy/update.sh");
    if !script.exists() { return Err((StatusCode::NOT_FOUND, "deploy/update.sh not found".into())); }
    if let Some(d) = log_path().parent() { let _ = tokio::fs::create_dir_all(d).await; }
    let _ = tokio::process::Command::new("systemctl").args(["--user", "reset-failed", "hs-update"]).output().await;
    let cmd = format!("{} > {} 2>&1", script.display(), log_path().display());
    let out = tokio::process::Command::new("systemd-run")
        .args(["--user", "--collect", "--unit=hs-update", "--property=Type=exec", "/bin/bash", "-lc", &cmd])
        .output().await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    if out.status.success() { Ok(Json(json!({ "ok": true }))) }
    else { Err((StatusCode::INTERNAL_SERVER_ERROR, String::from_utf8_lossy(&out.stderr).trim().to_string())) }
}
