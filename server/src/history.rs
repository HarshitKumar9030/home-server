//! Metrics history: a sampler every 5 s keeps the last hour at full resolution and
//! 24 hours of one-minute averages, so the UI can draw real graphs.

use crate::AppState;
use axum::{extract::{Query, State}, Json};
use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, sync::Arc};
use tokio::sync::RwLock;

#[derive(Serialize, Clone, Copy, Default)]
pub struct Point {
    t: i64,
    cpu: f32,
    mem: f32,
    rx: f64,   // bytes/s
    tx: f64,
    temp: f32,
    disk_r: f64, // bytes/s
    disk_w: f64,
}

#[derive(Default)]
pub struct History { fine: VecDeque<Point>, coarse: VecDeque<Point>, bucket: Vec<Point> }
pub type Shared = Arc<RwLock<History>>;

const FINE: usize = 720;    // 1 h at 5 s
const COARSE: usize = 1440; // 24 h at 1 min

fn avg(ps: &[Point]) -> Point {
    let n = ps.len().max(1) as f64;
    let s = |f: fn(&Point) -> f64| ps.iter().map(f).sum::<f64>() / n;
    Point {
        t: ps.last().map(|p| p.t).unwrap_or_default(),
        cpu: s(|p| p.cpu as f64) as f32, mem: s(|p| p.mem as f64) as f32,
        rx: s(|p| p.rx), tx: s(|p| p.tx), temp: s(|p| p.temp as f64) as f32,
        disk_r: s(|p| p.disk_r), disk_w: s(|p| p.disk_w),
    }
}

/// Sectors read/written across physical disks, from /proc/diskstats.
fn disk_bytes() -> (u64, u64) {
    let s = std::fs::read_to_string("/proc/diskstats").unwrap_or_default();
    s.lines().filter_map(|l| {
        let f: Vec<&str> = l.split_whitespace().collect();
        let name = *f.get(2)?;
        let whole = (name.starts_with("sd") && !name.chars().last()?.is_ascii_digit())
            || (name.starts_with("nvme") && !name.contains('p'));
        whole.then(|| (f[5].parse::<u64>().unwrap_or(0) * 512, f[9].parse::<u64>().unwrap_or(0) * 512))
    }).fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1))
}

pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        let mut last: Option<(u64, u64, u64, u64, std::time::Instant)> = None;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(5));
        loop {
            tick.tick().await;
            let s = crate::stats::collect(&state).await;
            let (dr, dw) = disk_bytes();
            let now = std::time::Instant::now();
            let mut p = Point {
                t: chrono::Utc::now().timestamp(),
                cpu: s.cpu_usage,
                mem: (s.mem_used as f64 / s.mem_total.max(1) as f64 * 100.0) as f32,
                temp: s.max_temp(),
                ..Default::default()
            };
            if let Some((rx, tx, r, w, t)) = last {
                let dt = now.duration_since(t).as_secs_f64().max(0.1);
                p.rx = s.net_rx.saturating_sub(rx) as f64 / dt;
                p.tx = s.net_tx.saturating_sub(tx) as f64 / dt;
                p.disk_r = dr.saturating_sub(r) as f64 / dt;
                p.disk_w = dw.saturating_sub(w) as f64 / dt;
            }
            last = Some((s.net_rx, s.net_tx, dr, dw, now));

            let mut h = state.history.write().await;
            h.fine.push_back(p);
            if h.fine.len() > FINE { h.fine.pop_front(); }
            h.bucket.push(p);
            if h.bucket.len() >= 12 {
                let a = avg(&h.bucket);
                h.bucket.clear();
                h.coarse.push_back(a);
                if h.coarse.len() > COARSE { h.coarse.pop_front(); }
            }
        }
    });
}

#[derive(Deserialize)]
pub struct Q { #[serde(default)] range: String }

pub async fn get(State(s): State<AppState>, Query(q): Query<Q>) -> Json<Vec<Point>> {
    let h = s.history.read().await;
    let pts: Vec<Point> = match q.range.as_str() {
        "24h" => h.coarse.iter().copied().collect(),
        "6h" => h.coarse.iter().rev().take(360).rev().copied().collect(),
        "15m" => h.fine.iter().rev().take(180).rev().copied().collect(),
        _ => h.fine.iter().copied().collect(),
    };
    Json(pts)
}
