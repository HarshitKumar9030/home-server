//! Background agents: each is its own Gemini loop on a tokio task, with a live step log.

use crate::{gemini, AppState};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::HashMap, sync::Arc};
use tokio::sync::RwLock;
use uuid::Uuid;

#[derive(Serialize, Clone)]
pub struct Agent {
    id: Uuid,
    name: String,
    goal: String,
    status: String, // running | done | failed | cancelled
    steps: Vec<gemini::Step>,
    result: Option<String>,
    started: chrono::DateTime<chrono::Utc>,
    #[serde(skip)]
    abort: Option<tokio::task::AbortHandle>,
}

#[derive(Clone, Default)]
pub struct Registry(Arc<RwLock<HashMap<Uuid, Agent>>>);

const AGENT_SYSTEM: &str = "You are a Home Server background agent working autonomously on a \
personal Ubuntu home server. Complete the goal end to end with the tools, verifying each \
step. Never delete user data, open public ports or change passwords unless the goal says \
so explicitly. Finish with a short report of what you did and anything left for the user.";

fn notification_report(report: &str) -> String {
    if report.len() <= 4096 {
        report.to_owned()
    } else {
        "Open [Agents](#agents) to read the full report.".into()
    }
}

pub async fn start(state: AppState, name: String, goal: String) -> Uuid {
    let id = Uuid::new_v4();
    let reg = state.agents.clone();
    reg.0.write().await.insert(id, Agent {
        id, name, goal: goal.clone(), status: "running".into(), steps: vec![], result: None,
        started: chrono::Utc::now(), abort: None,
    });

    let st = state.clone();
    let task = tokio::spawn(async move {
        let mut contents = vec![json!({ "role": "user", "parts": [{ "text": goal }] })];
        let log = st.agents.clone();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<gemini::Step>();
        let writer = tokio::spawn({
            let log = log.clone();
            async move {
                while let Some(step) = rx.recv().await {
                    if let Some(a) = log.0.write().await.get_mut(&id) {
                        a.steps.push(step);
                    }
                }
            }
        });
        let opts = gemini::Opts::default_for(&st);
        let system = crate::memory::system_with(AGENT_SYSTEM).await;
        let out = gemini::run_loop(&st, &mut contents, false, &system, 40, &opts, |s| {
            if s.kind != "status" { let _ = tx.send(s); }
        })
        .await;
        drop(tx);
        let _ = writer.await;
        let mut guard = log.0.write().await;
        let mut note = None;
        if let Some(a) = guard.get_mut(&id) {
            match out {
                Ok(r) => { a.status = "done".into(); note = Some(("success", format!("Agent finished: {}", a.name), notification_report(&r))); a.result = Some(r); }
                Err(e) => { a.status = "failed".into(); note = Some(("error", format!("Agent failed: {}", a.name), e.to_string())); a.result = Some(e.to_string()); }
            }
        }
        drop(guard);
        if let Some((k, t, b)) = note { crate::notify::push(&st, k, t, b).await; }
    });
    if let Some(a) = reg.0.write().await.get_mut(&id) {
        a.abort = Some(task.abort_handle());
    }
    id
}

pub async fn list(State(s): State<AppState>) -> Json<Vec<Agent>> {
    let mut v: Vec<_> = s.agents.0.read().await.values().cloned().collect();
    v.sort_by(|a, b| b.started.cmp(&a.started));
    Json(v)
}

pub async fn get(State(s): State<AppState>, Path(id): Path<Uuid>) -> Result<Json<Agent>, StatusCode> {
    s.agents.0.read().await.get(&id).cloned().map(Json).ok_or(StatusCode::NOT_FOUND)
}

#[derive(Deserialize)]
pub struct SpawnReq { name: String, goal: String }

pub async fn spawn(State(s): State<AppState>, Json(r): Json<SpawnReq>) -> Json<serde_json::Value> {
    let id = start(s.clone(), r.name, r.goal).await;
    Json(json!({ "id": id }))
}

pub async fn cancel(State(s): State<AppState>, Path(id): Path<Uuid>) -> StatusCode {
    match s.agents.0.write().await.get_mut(&id) {
        Some(a) => {
            if let Some(h) = a.abort.take() { h.abort(); }
            if a.status == "running" { a.status = "cancelled".into(); }
            StatusCode::NO_CONTENT
        }
        None => StatusCode::NOT_FOUND,
    }
}
