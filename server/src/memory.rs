//! Long-term notes the owner asks the assistant to remember. Injected into every system prompt.

use serde_json::{json, Value};
use std::path::PathBuf;
use tokio::sync::Mutex;

static LOCK: Mutex<()> = Mutex::const_new(());

fn path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/memory.json")
}

pub async fn load() -> Vec<String> {
    tokio::fs::read(path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

async fn save(v: &[String]) -> std::io::Result<()> {
    crate::write_state(&path(), &serde_json::to_vec_pretty(v)?).await
}

pub async fn remember(fact: &str) -> Value {
    let fact = fact.trim();
    if fact.is_empty() || fact.len() > 500 { return json!({ "error": "fact must be 1 to 500 characters" }); }
    let _g = LOCK.lock().await;
    let mut v = load().await;
    if !v.iter().any(|f| f == fact) {
        if v.len() >= 200 { return json!({ "error": "Memory is full. Remove an old note first." }); }
        v.push(fact.to_string());
    }
    if save(&v).await.is_err() { return json!({ "error": "Could not save assistant memory." }); }
    json!({ "ok": true, "count": v.len() })
}

pub async fn forget(query: &str) -> Value {
    let _g = LOCK.lock().await;
    let mut v = load().await;
    let q = query.to_lowercase();
    let before = v.len();
    v.retain(|f| !f.to_lowercase().contains(&q));
    if save(&v).await.is_err() { return json!({ "error": "Could not save assistant memory." }); }
    json!({ "removed": before - v.len() })
}

/// The base prompt plus anything remembered.
pub async fn system_with(base: &str) -> String {
    let facts = load().await;
    if facts.is_empty() { return base.to_string(); }
    format!("{base}\n\nThings the owner asked you to remember:\n{}", facts.iter().map(|f| format!("- {f}")).collect::<Vec<_>>().join("\n"))
}
