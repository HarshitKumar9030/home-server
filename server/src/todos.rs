//! A small server-side to-do list the owner and the AI share.

use axum::{extract::Path, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use tokio::sync::Mutex;

#[derive(Serialize, Deserialize, Clone)]
pub struct Todo { id: String, label: String, done: bool, created: i64 }

static LOCK: Mutex<()> = Mutex::const_new(());
type ApiErr = (StatusCode, String);

fn path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/todos.json")
}
async fn load() -> Vec<Todo> {
    tokio::fs::read(path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
async fn save(v: &[Todo]) -> Result<(), ApiErr> {
    let p = path();
    if let Some(d) = p.parent() { let _ = tokio::fs::create_dir_all(d).await; }
    tokio::fs::write(p, serde_json::to_vec_pretty(v).unwrap()).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

pub async fn add_label(label: &str) -> Result<Todo, ApiErr> {
    let label = label.trim();
    if label.is_empty() || label.len() > 300 { return Err((StatusCode::BAD_REQUEST, "bad label".into())); }
    let _g = LOCK.lock().await;
    let mut v = load().await;
    let t = Todo { id: uuid::Uuid::new_v4().simple().to_string()[..10].into(), label: label.into(), done: false, created: chrono::Utc::now().timestamp() };
    v.push(t.clone());
    save(&v).await?;
    Ok(t)
}

pub async fn list() -> Json<Vec<Todo>> { Json(load().await) }

#[derive(Deserialize)]
pub struct New { label: String }
pub async fn add(Json(n): Json<New>) -> Result<Json<Todo>, ApiErr> { add_label(&n.label).await.map(Json) }

#[derive(Deserialize)]
pub struct Patch { done: Option<bool>, label: Option<String> }
pub async fn update(Path(id): Path<String>, Json(p): Json<Patch>) -> Result<Json<Value>, ApiErr> {
    let _g = LOCK.lock().await;
    let mut v = load().await;
    let t = v.iter_mut().find(|t| t.id == id).ok_or((StatusCode::NOT_FOUND, "no such todo".into()))?;
    if let Some(d) = p.done { t.done = d; }
    if let Some(l) = p.label.filter(|l| !l.trim().is_empty()) { t.label = l.trim().into(); }
    save(&v).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn remove(Path(id): Path<String>) -> Result<StatusCode, ApiErr> {
    let _g = LOCK.lock().await;
    let mut v = load().await;
    v.retain(|t| t.id != id);
    save(&v).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn clear_done() -> Result<StatusCode, ApiErr> {
    let _g = LOCK.lock().await;
    let mut v = load().await;
    v.retain(|t| !t.done);
    save(&v).await?;
    Ok(StatusCode::NO_CONTENT)
}
