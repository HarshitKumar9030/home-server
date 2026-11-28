//! Recurring tasks as systemd user timers (~/.config/systemd/user/hs-task-*.{service,timer}),
//! so they survive reboots. Lingering (set by install.sh) keeps them running with nobody logged in.

use axum::{extract::Path, Json};
use serde_json::{json, Value};
use std::path::PathBuf;

fn dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".config/systemd/user")
}
fn slug(s: &str) -> String {
    let s: String = s.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    s.split('-').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("-")
}
async fn ctl(args: &[&str]) -> (bool, String) {
    match tokio::process::Command::new("systemctl").arg("--user").args(args).output().await {
        Ok(o) => (o.status.success(), format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr))),
        Err(e) => (false, e.to_string()),
    }
}

pub async fn create(name: &str, command: &str, on_calendar: &str) -> Value {
    let id = slug(name);
    if id.is_empty() || command.trim().is_empty() || on_calendar.trim().is_empty() || on_calendar.contains('\n') {
        return json!({ "error": "name, command and on_calendar are required" });
    }
    let (ok, out) = tokio::process::Command::new("systemd-analyze").args(["calendar", on_calendar]).output().await
        .map(|o| (o.status.success(), String::from_utf8_lossy(&o.stderr).to_string())).unwrap_or((true, String::new()));
    if !ok { return json!({ "error": format!("bad on_calendar: {}", out.trim()) }); }
    let d = dir();
    if let Err(e) = tokio::fs::create_dir_all(&d).await { return json!({ "error": e.to_string() }); }
    // The command is stored in its own script so no quoting can break the unit file.
    let script = d.join(format!("hs-task-{id}.sh"));
    let svc = format!("[Unit]\nDescription=Home Server task: {name}\n\n[Service]\nType=oneshot\nExecStart=/bin/bash -l {}\n", script.display());
    let timer = format!("[Unit]\nDescription=Home Server task timer: {name}\n\n[Timer]\nOnCalendar={on_calendar}\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n");
    let writes = [
        (script.clone(), format!("#!/bin/bash\nset -euo pipefail\n{command}\n")),
        (d.join(format!("hs-task-{id}.service")), svc),
        (d.join(format!("hs-task-{id}.timer")), timer),
    ];
    for (p, c) in writes { if let Err(e) = tokio::fs::write(&p, c).await { return json!({ "error": e.to_string() }); } }
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)); }
    ctl(&["daemon-reload"]).await;
    let (ok, out) = ctl(&["enable", "--now", &format!("hs-task-{id}.timer")]).await;
    if !ok { return json!({ "error": out.trim() }); }
    json!({ "ok": true, "id": id, "unit": format!("hs-task-{id}.timer") })
}

pub async fn list_value() -> Value {
    let (_, out) = ctl(&["list-timers", "hs-task-*", "--all", "--no-pager", "--output=json"]).await;
    let timers: Value = serde_json::from_str(&out).unwrap_or(json!([]));
    let mut tasks = vec![];
    if let Ok(mut rd) = tokio::fs::read_dir(dir()).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let n = e.file_name().to_string_lossy().to_string();
            if let Some(id) = n.strip_prefix("hs-task-").and_then(|x| x.strip_suffix(".timer")) {
                let unit = std::fs::read_to_string(e.path()).unwrap_or_default();
                let cal = unit.lines().find_map(|l| l.strip_prefix("OnCalendar=")).unwrap_or("").to_string();
                let cmd = std::fs::read_to_string(dir().join(format!("hs-task-{id}.sh"))).unwrap_or_default()
                    .lines().skip(2).collect::<Vec<_>>().join("\n");
                let t = timers.as_array().and_then(|a| a.iter().find(|t| t["unit"] == format!("hs-task-{id}.timer")).cloned());
                tasks.push(json!({ "id": id, "on_calendar": cal, "command": cmd,
                    "next": t.as_ref().map(|t| t["next"].clone()), "last": t.as_ref().map(|t| t["last"].clone()) }));
            }
        }
    }
    json!(tasks)
}

pub async fn remove(name: &str) -> Value {
    let id = slug(name);
    ctl(&["disable", "--now", &format!("hs-task-{id}.timer")]).await;
    for ext in ["timer", "service", "sh"] { let _ = tokio::fs::remove_file(dir().join(format!("hs-task-{id}.{ext}"))).await; }
    ctl(&["daemon-reload"]).await;
    json!({ "ok": true })
}

pub async fn list() -> Json<Value> { Json(list_value().await) }
pub async fn delete(Path(id): Path<String>) -> Json<Value> { Json(remove(&id).await) }
