use crate::AppState;
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::Serialize;
use serde_json::{json, Value};
use sysinfo::{Disks, Networks};

#[derive(Serialize)]
pub struct Stats {
    pub hostname: String,
    pub os: String,
    pub kernel: String,
    pub uptime: u64,
    pub load: [f64; 3],
    pub cpu_usage: f32,
    pub cpu_cores: Vec<f32>,
    pub cpu_brand: String,
    pub mem_total: u64,
    pub mem_used: u64,
    pub swap_total: u64,
    pub swap_used: u64,
    pub disks: Vec<Value>,
    pub net_rx: u64,
    pub net_tx: u64,
    pub temps: Vec<Value>,
    pub battery: Option<Value>,
}

impl Stats {
    pub fn max_temp(&self) -> f32 {
        self.temps.iter().filter_map(|t| t["temp"].as_f64()).fold(0.0, f64::max) as f32
    }
}

pub async fn collect(state: &AppState) -> Stats {
    let mut sys = state.sys.lock().await;
    sys.refresh_cpu();
    sys.refresh_memory();
    let load = sysinfo::System::load_average();
    let disks = Disks::new_with_refreshed_list()
        .iter()
        .filter(|d| !d.mount_point().to_string_lossy().starts_with("/snap"))
        .map(|d| json!({
            "mount": d.mount_point().to_string_lossy(),
            "total": d.total_space(),
            "free": d.available_space(),
            "fs": d.file_system().to_string_lossy(),
        }))
        .collect();
    let nets = Networks::new_with_refreshed_list();
    let (rx, tx) = nets
        .iter()
        .filter(|(n, _)| *n != "lo")
        .fold((0, 0), |(r, t), (_, d)| (r + d.total_received(), t + d.total_transmitted()));
    let temps = sysinfo::Components::new_with_refreshed_list()
        .iter()
        .map(|c| json!({ "label": c.label(), "temp": c.temperature() }))
        .collect();
    Stats {
        hostname: sysinfo::System::host_name().unwrap_or_default(),
        os: sysinfo::System::long_os_version().unwrap_or_default(),
        kernel: sysinfo::System::kernel_version().unwrap_or_default(),
        uptime: sysinfo::System::uptime(),
        load: [load.one, load.five, load.fifteen],
        cpu_usage: sys.global_cpu_info().cpu_usage(),
        cpu_cores: sys.cpus().iter().map(|c| c.cpu_usage()).collect(),
        cpu_brand: sys.cpus().first().map(|c| c.brand().to_string()).unwrap_or_default(),
        mem_total: sys.total_memory(),
        mem_used: sys.used_memory(),
        swap_total: sys.total_swap(),
        swap_used: sys.used_swap(),
        disks,
        net_rx: rx,
        net_tx: tx,
        temps,
        battery: battery(),
    }
}

/// Laptop servers: report battery from sysfs so the UI can warn on power loss.
fn battery() -> Option<Value> {
    let base = std::path::Path::new("/sys/class/power_supply/BAT0");
    let read = |f: &str| std::fs::read_to_string(base.join(f)).ok().map(|s| s.trim().to_string());
    Some(json!({ "capacity": read("capacity")?.parse::<u8>().ok()?, "status": read("status")? }))
}

pub async fn stats(State(s): State<AppState>) -> Json<Stats> {
    Json(collect(&s).await)
}

pub async fn processes(State(s): State<AppState>) -> Json<Vec<Value>> {
    let mut sys = s.sys.lock().await;
    sys.refresh_processes();
    let mut list: Vec<_> = sys
        .processes()
        .values()
        .map(|p| json!({
            "pid": p.pid().as_u32(),
            "name": p.name(),
            "cpu": p.cpu_usage(),
            "mem": p.memory(),
        }))
        .collect();
    list.sort_by(|a, b| b["cpu"].as_f64().partial_cmp(&a["cpu"].as_f64()).unwrap_or(std::cmp::Ordering::Equal));
    list.truncate(40);
    Json(list)
}

pub async fn services() -> Result<Json<Vec<Value>>, (StatusCode, String)> {
    let out = tokio::process::Command::new("systemctl")
        .args(["list-units", "--type=service", "--all", "--no-pager", "--plain", "--no-legend", "--output=json"])
        .output()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let v: Vec<Value> = serde_json::from_slice(&out.stdout).unwrap_or_default();
    Ok(Json(v))
}

pub async fn service_action(Path((name, action)): Path<(String, String)>) -> Result<String, (StatusCode, String)> {
    if !["start", "stop", "restart"].contains(&action.as_str())
        || !name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@".contains(c))
    {
        return Err((StatusCode::BAD_REQUEST, "bad request".into()));
    }
    let out = tokio::process::Command::new("sudo")
        .args(["-n", "systemctl", &action, &name])
        .output()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    if out.status.success() {
        Ok("ok".into())
    } else {
        Err((StatusCode::INTERNAL_SERVER_ERROR, String::from_utf8_lossy(&out.stderr).into()))
    }
}
