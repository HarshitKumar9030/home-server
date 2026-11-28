//! The Gemini core: a function-calling loop over the REST API.
//! The model's own `content` objects are kept verbatim in history so thought
//! signatures survive between turns.

use crate::{tools, AppState};
use axum::{extract::State, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const SYSTEM: &str = "You are Folioo, the AI core of a personal Ubuntu home server \
(an old laptop: i5 8th-gen U, 16 GB RAM, Wi-Fi, behind CGNAT with no port forwarding). \
You can run commands and read/write files on it. Be concise. Inspect before you change \
anything; prefer reversible steps; explain destructive actions before taking them and ask \
the user first for anything that deletes data, exposes a service publicly or changes \
credentials. For long multi-step jobs, call spawn_agent.";

#[derive(Serialize, Clone)]
pub struct Step {
    pub kind: String, // "tool" | "text"
    pub name: Option<String>,
    pub args: Option<Value>,
    pub result: Option<Value>,
    pub text: Option<String>,
}

pub async fn generate(state: &AppState, contents: &[Value], allow_spawn: bool, system: &str) -> anyhow::Result<Value> {
    let c = &state.config;
    if c.gemini_key.is_empty() {
        anyhow::bail!("GEMINI_API_KEY is not set on the server");
    }
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        c.gemini_model
    );
    let body = json!({
        "systemInstruction": { "parts": [{ "text": system }] },
        "contents": contents,
        "tools": tools::declarations(allow_spawn),
    });
    let res = reqwest::Client::new()
        .post(url)
        .header("x-goog-api-key", &c.gemini_key)
        .json(&body)
        .send()
        .await?;
    let status = res.status();
    let v: Value = res.json().await?;
    if !status.is_success() {
        anyhow::bail!("Gemini {}: {}", status, v["error"]["message"].as_str().unwrap_or("error"));
    }
    Ok(v["candidates"][0]["content"].clone())
}

/// Runs the model until it stops calling tools. `on_step` sees every step as it happens.
pub async fn run_loop<F>(
    state: &AppState,
    contents: &mut Vec<Value>,
    allow_spawn: bool,
    system: &str,
    max_turns: usize,
    mut on_step: F,
) -> anyhow::Result<String>
where
    F: FnMut(Step) + Send,
{
    for _ in 0..max_turns {
        let content = generate(state, contents, allow_spawn, system).await?;
        let parts = content["parts"].as_array().cloned().unwrap_or_default();
        contents.push(content);

        let calls: Vec<&Value> = parts.iter().filter(|p| p.get("functionCall").is_some()).collect();
        let text: String = parts.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("");

        if calls.is_empty() {
            on_step(Step { kind: "text".into(), name: None, args: None, result: None, text: Some(text.clone()) });
            return Ok(text);
        }
        if !text.trim().is_empty() {
            on_step(Step { kind: "text".into(), name: None, args: None, result: None, text: Some(text) });
        }
        let mut responses = vec![];
        for p in calls {
            let name = p["functionCall"]["name"].as_str().unwrap_or_default().to_string();
            let args = p["functionCall"]["args"].clone();
            let result = tools::call(state, &name, &args).await;
            on_step(Step {
                kind: "tool".into(),
                name: Some(name.clone()),
                args: Some(args),
                result: Some(result.clone()),
                text: None,
            });
            responses.push(json!({ "functionResponse": { "name": name, "response": result } }));
        }
        contents.push(json!({ "role": "user", "parts": responses }));
    }
    anyhow::bail!("stopped after {max_turns} turns")
}

#[derive(Deserialize)]
pub struct ChatReq {
    /// Prior Gemini `contents` returned by the last call (opaque to the client).
    #[serde(default)]
    history: Vec<Value>,
    message: String,
}

#[derive(Serialize)]
pub struct ChatRes {
    reply: String,
    steps: Vec<Step>,
    history: Vec<Value>,
}

pub async fn chat(State(s): State<AppState>, Json(req): Json<ChatReq>) -> Result<Json<ChatRes>, (StatusCode, String)> {
    let mut contents = req.history;
    contents.push(json!({ "role": "user", "parts": [{ "text": req.message }] }));
    let mut steps = vec![];
    let reply = run_loop(&s, &mut contents, true, SYSTEM, 12, |st| steps.push(st))
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string()))?;
    Ok(Json(ChatRes { reply, steps, history: contents }))
}
