//! Extra AI providers beyond Gemini. Anything that speaks the OpenAI chat-completions API with
//! tool calls works: Ollama (local), LM Studio, OpenRouter, OpenAI, Groq, Together, DeepSeek,
//! Mistral, Anthropic's OpenAI-compatible endpoint, and so on. The assistant can add these itself
//! (add_provider), so "integrate more models" is something it can actually do.
//!
//! Stored in ~/.local/share/home-server/providers.json (mode 600). API keys never leave the server.

use crate::{gemini::Step, tools, AppState};
use axum::{extract::Path, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use tokio::sync::Mutex;

#[derive(Serialize, Deserialize, Clone)]
pub struct Provider {
    pub id: String,
    pub name: String,
    /// e.g. http://127.0.0.1:11434/v1 or https://openrouter.ai/api/v1
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub models: Vec<String>,
}

static LOCK: Mutex<()> = Mutex::const_new(());

fn path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join(".local/share/home-server/providers.json")
}

pub async fn load() -> Vec<Provider> {
    tokio::fs::read(path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

async fn save(v: &[Provider]) -> anyhow::Result<()> {
    let p = path();
    if let Some(d) = p.parent() { tokio::fs::create_dir_all(d).await?; }
    tokio::fs::write(&p, serde_json::to_vec_pretty(v)?).await?;
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600)); }
    Ok(())
}

fn slug(s: &str) -> String {
    let s: String = s.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    s.trim_matches('-').split('-').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("-")
}

/// Model ids are namespaced as "<provider-id>/<model>" so they never collide with Gemini's.
pub async fn find(model: &str) -> Option<(Provider, String)> {
    let (pid, m) = model.split_once('/')?;
    load().await.into_iter().find(|p| p.id == pid).map(|p| (p, m.to_string()))
}

/// Asks the provider which models it serves (GET /models); falls back to what was configured.
pub async fn discover(base_url: &str, api_key: &str) -> Vec<String> {
    let mut req = reqwest::Client::new().get(format!("{}/models", base_url.trim_end_matches('/')));
    if !api_key.is_empty() { req = req.bearer_auth(api_key); }
    let Ok(Ok(r)) = tokio::time::timeout(std::time::Duration::from_secs(6), req.send()).await else { return vec![] };
    let Ok(v) = r.json::<Value>().await else { return vec![] };
    let mut ids: Vec<String> = v["data"].as_array().cloned().unwrap_or_default().iter()
        .filter_map(|m| m["id"].as_str().map(String::from)).collect();
    ids.sort();
    ids.truncate(200);
    ids
}

pub async fn upsert(name: &str, base_url: &str, api_key: &str, models: Vec<String>) -> anyhow::Result<Value> {
    let base = base_url.trim().trim_end_matches('/').to_string();
    if !(base.starts_with("http://") || base.starts_with("https://")) { anyhow::bail!("base_url must start with http:// or https://"); }
    let id = slug(name);
    if id.is_empty() || id == "gemini" { anyhow::bail!("pick another name"); }
    let models = if models.is_empty() { discover(&base, api_key).await } else { models };
    let _g = LOCK.lock().await;
    let mut all = load().await;
    let key = if api_key.is_empty() { all.iter().find(|p| p.id == id).map(|p| p.api_key.clone()).unwrap_or_default() } else { api_key.to_string() };
    all.retain(|p| p.id != id);
    all.push(Provider { id: id.clone(), name: name.trim().to_string(), base_url: base, api_key: key, models: models.clone() });
    save(&all).await?;
    Ok(json!({ "id": id, "models": models.iter().map(|m| format!("{id}/{m}")).collect::<Vec<_>>() }))
}

pub async fn remove_id(id: &str) -> anyhow::Result<bool> {
    let _g = LOCK.lock().await;
    let mut all = load().await;
    let n = all.len();
    all.retain(|p| p.id != id);
    save(&all).await?;
    Ok(all.len() != n)
}

/// Public view: no keys.
pub async fn public() -> Vec<Value> {
    load().await.iter().map(|p| json!({
        "id": p.id, "name": p.name, "base_url": p.base_url, "has_key": !p.api_key.is_empty(), "models": p.models,
    })).collect()
}

// ---------------- HTTP handlers (Settings card) ----------------

type ApiErr = (StatusCode, String);

pub async fn list() -> Json<Vec<Value>> { Json(public().await) }

#[derive(Deserialize)]
pub struct NewProvider { name: String, base_url: String, #[serde(default)] api_key: String, #[serde(default)] models: Vec<String> }

pub async fn add(Json(p): Json<NewProvider>) -> Result<Json<Value>, ApiErr> {
    upsert(&p.name, &p.base_url, &p.api_key, p.models).await.map(Json).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

pub async fn remove(Path(id): Path<String>) -> Result<StatusCode, ApiErr> {
    remove_id(&id).await.map(|_| StatusCode::NO_CONTENT).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

// ---------------- OpenAI-compatible tool loop ----------------

/// Gemini-style function declarations, re-shaped for the OpenAI "tools" field.
fn openai_tools(allow_spawn: bool) -> Value {
    let decl = tools::declarations(allow_spawn);
    let fns = decl[0]["functionDeclarations"].as_array().cloned().unwrap_or_default();
    Value::Array(fns.into_iter().map(|f| json!({ "type": "function", "function": f })).collect())
}

/// Runs a chat with tools against an OpenAI-compatible provider. `messages` is the running
/// OpenAI-format history (system message excluded); it is extended in place.
pub async fn run_loop<F>(
    state: &AppState, provider: &Provider, model: &str, messages: &mut Vec<Value>, allow_spawn: bool,
    system: &str, max_turns: usize, mut on_step: F,
) -> anyhow::Result<String>
where
    F: FnMut(Step) + Send,
{
    let url = format!("{}/chat/completions", provider.base_url);
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(600)).build()?;
    for turn in 0..=max_turns {
        let final_turn = turn == max_turns;
        on_step(Step { kind: "status".into(), name: None, args: None, result: None, text: Some("thinking".into()) });
        let mut all = vec![json!({ "role": "system", "content": system })];
        all.extend(messages.iter().cloned());
        let mut req = client.post(&url).json(&json!({ "model": model, "messages": all, "tools": openai_tools(allow_spawn) }));
        if final_turn {
            req = client.post(&url).json(&json!({"model":model,"messages":all,"tools":openai_tools(allow_spawn),"tool_choice":"none"}));
        }
        if !provider.api_key.is_empty() { req = req.bearer_auth(&provider.api_key); }
        let res = req.send().await?;
        let status = res.status();
        let v: Value = res.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            let msg = v["error"]["message"].as_str().or(v["error"].as_str()).unwrap_or("request failed");
            anyhow::bail!("{} {}: {}", provider.name, status, msg);
        }
        let msg = v["choices"][0]["message"].clone();
        let text = msg["content"].as_str().unwrap_or("").to_string();
        let calls = msg["tool_calls"].as_array().cloned().unwrap_or_default();
        messages.push(json!({ "role": "assistant", "content": if text.is_empty() { Value::Null } else { json!(text) }, "tool_calls": if calls.is_empty() { Value::Null } else { json!(calls) } }));
        if calls.is_empty() {
            on_step(Step { kind: "status".into(), name: None, args: None, result: None, text: Some("writing".into()) });
            on_step(Step { kind: "text".into(), name: None, args: None, result: None, text: Some(text.clone()) });
            return Ok(text);
        }
        if !text.trim().is_empty() {
            on_step(Step { kind: "text".into(), name: None, args: None, result: None, text: Some(text) });
        }
        anyhow::ensure!(!final_turn, "The model did not finish after the tool limit");
        for c in calls {
            let name = c["function"]["name"].as_str().unwrap_or_default().to_string();
            let args: Value = c["function"]["arguments"].as_str().and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_else(|| c["function"]["arguments"].clone());
            on_step(Step { kind: "status".into(), name: Some(name.clone()), args: Some(args.clone()), result: None,
                text: Some(if name == "web_search" { "researching" } else { "working" }.into()) });
            let result = tools::call(state, &name, &args).await;
            on_step(Step { kind: "tool".into(), name: Some(name.clone()), args: Some(args), result: Some(result.clone()), text: None });
            messages.push(json!({ "role": "tool", "tool_call_id": c["id"], "content": result.to_string() }));
        }
    }
    anyhow::bail!("stopped after {max_turns} turns")
}
