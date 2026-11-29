//! Saved assistant chats: one JSON file per conversation under
//! ~/.local/share/home-server/conversations. Holds what the UI shows (turns) and what the model
//! needs to continue (history, in that backend's own format).

use axum::{extract::Path, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, path::PathBuf, sync::{Arc, LazyLock, Weak}};
use tokio::sync::{Mutex, OwnedMutexGuard};

static WRITERS: LazyLock<std::sync::Mutex<HashMap<String, Weak<Mutex<()>>>>> =
    LazyLock::new(Default::default);

pub async fn lock(id: &str) -> OwnedMutexGuard<()> {
    let mutex = {
        let mut writers = WRITERS.lock().expect("conversation lock registry");
        writers.retain(|_, active| active.strong_count() > 0);
        if let Some(active) = writers.get(id).and_then(Weak::upgrade) {
            active
        } else {
            let mutex = Arc::new(Mutex::new(()));
            writers.insert(id.to_string(), Arc::downgrade(&mutex));
            mutex
        }
    };
    mutex.lock_owned().await
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub created: i64,
    pub updated: i64,
    #[serde(default)]
    pub model: String,
    /// What the chat UI renders: {role:"user", text} and {role:"ai", text, steps, error, elapsed}.
    #[serde(default)]
    pub turns: Vec<Value>,
    /// Raw model history (Gemini contents or OpenAI messages), passed back on the next message.
    #[serde(default)]
    pub history: Vec<Value>,
}

type ApiErr = (StatusCode, String);

fn dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/conversations")
}
pub fn valid(id: &str) -> bool { !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') }

pub async fn load(id: &str) -> Option<Conversation> {
    if !valid(id) { return None; }
    tokio::fs::read(dir().join(format!("{id}.json"))).await.ok().and_then(|b| serde_json::from_slice(&b).ok())
}

pub async fn save(c: &Conversation) {
    if let Err(error) = save_checked(c).await {
        tracing::error!(%error, "could not save conversation");
    }
}

pub async fn save_checked(c: &Conversation) -> std::io::Result<()> {
    crate::write_state(&dir().join(format!("{}.json", c.id)), &serde_json::to_vec(c)?).await
}

pub fn new_id() -> String { uuid::Uuid::new_v4().simple().to_string()[..12].to_string() }

/// A short title from the first message: first line, trimmed to ~60 chars on a word boundary.
pub fn title_from(msg: &str) -> String {
    let line = msg.lines().find(|l| !l.trim().is_empty()).unwrap_or("New chat").trim();
    if line.chars().count() <= 60 { return line.to_string(); }
    let cut: String = line.chars().take(60).collect();
    format!("{}…", cut.rsplit_once(' ').map(|(a, _)| a).unwrap_or(&cut))
}

pub async fn list() -> Json<Vec<Value>> {
    let mut out = vec![];
    if let Ok(mut rd) = tokio::fs::read_dir(dir()).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            if e.path().extension().and_then(|x| x.to_str()) != Some("json") { continue; }
            if let Ok(b) = tokio::fs::read(e.path()).await {
                if let Ok(c) = serde_json::from_slice::<Conversation>(&b) {
                    out.push(json!({ "id": c.id, "title": c.title, "updated": c.updated, "model": c.model, "count": c.turns.len() }));
                }
            }
        }
    }
    out.sort_by(|a, b| b["updated"].as_i64().cmp(&a["updated"].as_i64()));
    Json(out)
}

pub async fn get(Path(id): Path<String>) -> Result<Json<Value>, ApiErr> {
    let c = load(&id).await.ok_or((StatusCode::NOT_FOUND, "no such chat".into()))?;
    Ok(Json(json!({ "id": c.id, "title": c.title, "model": c.model, "turns": c.turns, "updated": c.updated })))
}

#[derive(Deserialize)]
pub struct Rename { title: String }

pub async fn rename(Path(id): Path<String>, Json(r): Json<Rename>) -> Result<StatusCode, ApiErr> {
    let _guard = lock(&id).await;
    let mut c = load(&id).await.ok_or((StatusCode::NOT_FOUND, "no such chat".into()))?;
    let t = r.title.trim();
    if t.is_empty() || t.len() > 120 { return Err((StatusCode::BAD_REQUEST, "title must be 1 to 120 characters".into())); }
    c.title = t.to_string();
    save(&c).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete(Path(id): Path<String>) -> StatusCode {
    let _guard = lock(&id).await;
    if let Some(chat) = load(&id).await {
        if tokio::fs::remove_file(dir().join(format!("{id}.json"))).await.is_ok() {
            for image in chat.turns.iter().filter_map(|turn| turn["image"].as_str().and_then(|id| id.parse::<uuid::Uuid>().ok())) {
                crate::images::remove(image).await;
            }
        }
    }
    StatusCode::NO_CONTENT
}
