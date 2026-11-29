//! The Gemini core: a function-calling loop over the REST API.
//! The model's own `content` objects are kept verbatim in history so thought
//! signatures survive between turns. Chat streams its progress over SSE
//! (status, each tool step, the reply) so the UI can show what it's doing live.

use crate::{tools, AppState};
use axum::{
    extract::State,
    http::StatusCode,
    response::sse::{Event, KeepAlive, Sse},
    Json,
};
use futures::Stream;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{convert::Infallible, time::Duration};

pub const SYSTEM: &str = "You are the AI core of a personal Ubuntu home server \
(an old laptop: i5 8th-gen U, 16 GB RAM, Wi-Fi, behind CGNAT with no port forwarding). \
You can run commands, read/write files, call HTTP APIs, search the web, keep the owner's to-do list, \
remember things, schedule recurring tasks, install or define Docker apps, send notifications, and add \
new AI model providers to this dashboard (Ollama, OpenRouter, OpenAI, Groq, LM Studio or any \
OpenAI-compatible API) with add_ai_provider. When asked to integrate a model, do it end to end: install \
or start what is needed, register it, then confirm the new model ids. \
Be concise. Inspect before you change anything; prefer reversible steps; explain destructive \
actions before taking them and ask the user first for anything that deletes data, exposes a \
service publicly or changes credentials. Use web_search for anything current or that you are \
unsure about. For long multi-step jobs, call spawn_agent.";

#[derive(Serialize, Clone)]
pub struct Step {
    pub kind: String, // "tool" | "text" | "status"
    pub name: Option<String>,
    pub args: Option<Value>,
    pub result: Option<Value>,
    pub text: Option<String>,
}

impl Step {
    fn status(s: &str) -> Self { Step { kind: "status".into(), name: None, args: None, result: None, text: Some(s.into()) } }
    fn text(t: String) -> Self { Step { kind: "text".into(), name: None, args: None, result: None, text: Some(t) } }
}

#[derive(Clone)]
pub struct Opts {
    pub model: String,
    /// Gemini thinking level: "low" | "medium" | "high"; None leaves the model's default.
    pub thinking: Option<&'static str>,
}

impl Opts {
    pub fn default_for(state: &AppState) -> Self { Opts { model: state.config.gemini_model.clone(), thinking: None } }
}

fn valid_model(m: &str) -> bool {
    m.starts_with("gemini-") && m.len() < 64 && m.chars().all(|c| c.is_ascii_alphanumeric() || "-.".contains(c))
}

async fn post(state: &AppState, model: &str, body: &Value) -> anyhow::Result<Value> {
    let key = &state.config.gemini_key;
    if key.is_empty() {
        anyhow::bail!("GEMINI_API_KEY is not set on the server");
    }
    let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let res = reqwest::Client::new().post(url).header("x-goog-api-key", key).json(body).send().await?;
    let status = res.status();
    let v: Value = res.json().await?;
    if !status.is_success() {
        anyhow::bail!("Gemini {}: {}", status, v["error"]["message"].as_str().unwrap_or("error"));
    }
    Ok(v)
}

pub async fn generate(state: &AppState, contents: &[Value], allow_spawn: bool, system: &str, opts: &Opts) -> anyhow::Result<Value> {
    let mut body = json!({
        "systemInstruction": { "parts": [{ "text": system }] },
        "contents": contents,
        "tools": tools::declarations(allow_spawn),
    });
    if let Some(level) = opts.thinking {
        body["generationConfig"] = json!({ "thinkingConfig": { "thinkingLevel": level } });
    }
    let v = post(state, &opts.model, &body).await?;
    Ok(v["candidates"][0]["content"].clone())
}

fn status_for_tool(name: &str) -> &'static str {
    match name {
        "web_search" => "researching",
        "read_file" | "system_stats" => "analyzing",
        _ => "working",
    }
}

/// Runs the model until it stops calling tools. `on_step` sees every step as it happens.
pub async fn run_loop<F>(
    state: &AppState,
    contents: &mut Vec<Value>,
    allow_spawn: bool,
    system: &str,
    max_turns: usize,
    opts: &Opts,
    mut on_step: F,
) -> anyhow::Result<String>
where
    F: FnMut(Step) + Send,
{
    for _ in 0..max_turns {
        on_step(Step::status("thinking"));
        let content = generate(state, contents, allow_spawn, system, opts).await?;
        let parts = content["parts"].as_array().cloned().unwrap_or_default();
        contents.push(content);

        let calls: Vec<&Value> = parts.iter().filter(|p| p.get("functionCall").is_some()).collect();
        let text: String = parts.iter().filter(|p| p["thought"] != true).filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("");

        if calls.is_empty() {
            on_step(Step::status("writing"));
            on_step(Step::text(text.clone()));
            return Ok(text);
        }
        if !text.trim().is_empty() {
            on_step(Step::text(text));
        }
        let mut responses = vec![];
        for p in calls {
            let name = p["functionCall"]["name"].as_str().unwrap_or_default().to_string();
            let args = p["functionCall"]["args"].clone();
            let mut st = Step::status(status_for_tool(&name));
            st.name = Some(name.clone());
            st.args = Some(args.clone());
            on_step(st);
            let result = tools::call(state, &name, &args).await;
            on_step(Step { kind: "tool".into(), name: Some(name.clone()), args: Some(args), result: Some(result.clone()), text: None });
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
    #[serde(default)]
    model: Option<String>,
    /// "quick" | "think" | "deep"
    #[serde(default)]
    effort: Option<String>,
    /// Saved chat to continue; omitted starts a new one. The server keeps its history.
    #[serde(default)]
    conversation_id: Option<String>,
}

fn opts_from(state: &AppState, req: &ChatReq) -> Result<Opts, (StatusCode, String)> {
    let mut o = Opts::default_for(state);
    if let Some(m) = req.model.as_deref().filter(|m| !m.is_empty()) {
        let other = m.contains('/') && m.len() < 200 && !m.contains(char::is_whitespace);
        if !valid_model(m) && !other { return Err((StatusCode::BAD_REQUEST, "bad model".into())); }
        o.model = m.to_string();
    }
    o.thinking = match req.effort.as_deref() { Some("quick") => Some("low"), Some("think") => Some("medium"), Some("deep") => Some("high"), _ => None };
    Ok(o)
}

/// Streams `{type:"step", step}` events, then `{type:"done", reply, history}` or `{type:"error", message}`.
pub async fn stream(State(s): State<AppState>, Json(mut req): Json<ChatReq>) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, (StatusCode, String)> {
    let opts = opts_from(&s, &req)?;
    let provider = crate::providers::find(&opts.model).await;
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    tokio::spawn(async move {
        let _existing = match req.conversation_id.as_deref().filter(|id| crate::conversations::valid(id)) {
            Some(id) => Some(crate::conversations::lock(id).await),
            None => None,
        };
        let system = crate::memory::system_with(SYSTEM).await;
        let now = chrono::Utc::now().timestamp_millis();
        let mut conv = match req.conversation_id.as_deref() {
            Some(id) => crate::conversations::load(id).await,
            None => None,
        }.unwrap_or_else(|| crate::conversations::Conversation {
            id: crate::conversations::new_id(), title: crate::conversations::title_from(&req.message),
            created: now, updated: now, history: std::mem::take(&mut req.history), ..Default::default()
        });
        let _new = if req.conversation_id.as_deref() == Some(conv.id.as_str()) {
            None
        } else {
            Some(crate::conversations::lock(&conv.id).await)
        };
        let _ = tx.send(json!({ "type": "conversation", "id": conv.id, "title": conv.title }));
        let req = ChatReq { history: std::mem::take(&mut conv.history), ..req };
        let tools_used = std::sync::Arc::new(std::sync::Mutex::new(Vec::<Step>::new()));
        let t2 = tx.clone();
        let tu = tools_used.clone();
        let emit = move |st: Step| {
            if st.kind == "tool" { if let Ok(mut v) = tu.lock() { v.push(st.clone()); } }
            let _ = t2.send(json!({ "type": "step", "step": st }));
        };
        // History is kept in each backend's own format; switching between Gemini and another
        // provider mid-chat starts that backend's history fresh.
        let gemini_fmt = req.history.first().map(|h| h.get("parts").is_some()).unwrap_or(true);
        let (out, contents) = if let Some((p, model)) = provider {
            let mut msgs = if gemini_fmt { vec![] } else { req.history };
            msgs.push(json!({ "role": "user", "content": req.message }));
            let r = crate::providers::run_loop(&s, &p, &model, &mut msgs, true, &system, 16, emit).await;
            (r, msgs)
        } else {
            let mut contents = if gemini_fmt { req.history } else { vec![] };
            contents.push(json!({ "role": "user", "parts": [{ "text": req.message }] }));
            let r = run_loop(&s, &mut contents, true, &system, 16, &opts, emit).await;
            (r, contents)
        };
        let elapsed = (chrono::Utc::now().timestamp_millis() - now) / 1000;
        let steps: Vec<Step> = tools_used.lock().map(|v| v.clone()).unwrap_or_default();
        conv.turns.push(json!({ "role": "user", "text": req.message }));
        conv.model = opts.model.clone();
        conv.updated = chrono::Utc::now().timestamp_millis();
        let _ = match out {
            Ok(reply) => {
                conv.turns.push(json!({ "role": "ai", "text": reply, "steps": steps, "elapsed": elapsed }));
                conv.history = contents;
                crate::conversations::save(&conv).await;
                tx.send(json!({ "type": "done", "reply": reply, "conversation_id": conv.id }))
            }
            Err(e) => {
                conv.turns.push(json!({ "role": "ai", "text": "", "steps": steps, "error": e.to_string(), "elapsed": elapsed }));
                crate::conversations::save(&conv).await;
                tx.send(json!({ "type": "error", "message": e.to_string(), "conversation_id": conv.id }))
            }
        };
    });
    let stream = futures::stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|v| (Ok(Event::default().data(v.to_string())), rx))
    });
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(10))))
}

/// Models this API key can use for chat, newest first, with the configured default on top.
pub async fn models(State(s): State<AppState>) -> Json<Value> {
    let def = s.config.gemini_model.clone();
    let mut out: Vec<Value> = vec![];
    if !s.config.gemini_key.is_empty() {
        if let Ok(r) = reqwest::Client::new().get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200")
            .header("x-goog-api-key", &s.config.gemini_key).send().await {
            if let Ok(v) = r.json::<Value>().await {
                for m in v["models"].as_array().cloned().unwrap_or_default() {
                    let id = m["name"].as_str().unwrap_or("").trim_start_matches("models/").to_string();
                    let methods = m["supportedGenerationMethods"].as_array().cloned().unwrap_or_default();
                    let skip = ["embedding", "tts", "image", "live", "audio", "aqa", "vision", "learnlm", "gemma"].iter().any(|k| id.contains(k));
                    if !id.starts_with("gemini-") || skip || !methods.iter().any(|x| x == "generateContent") { continue; }
                    out.push(json!({ "id": id, "name": m["displayName"], "description": m["description"] }));
                }
            }
        }
    }
    out.sort_by(|a, b| b["id"].as_str().cmp(&a["id"].as_str()));
    out.retain(|m| m["id"] != def.as_str());
    out.insert(0, json!({ "id": def, "name": def, "description": "Default model from server/.env" }));
    for o in out.iter_mut() { o["provider"] = json!("Google Gemini"); o["kind"] = json!("gemini"); }
    for p in crate::providers::load().await {
        for m in &p.models {
            out.push(json!({ "id": format!("{}/{}", p.id, m), "name": m, "provider": p.name, "kind": p.id, "description": p.base_url }));
        }
    }
    Json(json!({ "default": def, "models": out }))
}

// ---------------- Web search agent (Gemini grounded with Google Search) ----------------

fn humanize(url: &str) -> Option<String> {
    let path = url.split("://").nth(1)?.split_once('/')?.1;
    let seg = path.split(['?', '#']).next()?.trim_end_matches('/').rsplit('/').next()?;
    let seg = seg.trim_end_matches(".html").trim_end_matches(".htm").trim_end_matches(".php");
    if seg.len() < 4 || seg.chars().all(|c| c.is_ascii_digit()) { return None; }
    let words: String = seg.replace(['-', '_', '+'], " ");
    let mut c = words.chars();
    Some(c.next()?.to_uppercase().collect::<String>() + c.as_str())
}

/// Resolves Google's grounding redirect to the real page URL.
async fn resolve(uri: &str) -> Option<String> {
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(3)).build().ok()?;
    let r = client.get(uri).send().await.ok()?;
    r.headers().get("location").and_then(|l| l.to_str().ok()).map(String::from)
}

pub async fn web_search(state: &AppState, query: &str, model: Option<&str>) -> anyhow::Result<Value> {
    let model = model.filter(|m| valid_model(m)).unwrap_or(&state.config.gemini_model).to_string();
    let body = json!({
        "systemInstruction": { "parts": [{ "text": "Answer using Google Search. Be accurate and concise: a short direct answer, then key details as a few short paragraphs or a list. Prefer recent, authoritative sources." }] },
        "contents": [{ "role": "user", "parts": [{ "text": query }] }],
        "tools": [{ "google_search": {} }],
    });
    let v = post(state, &model, &body).await?;
    let cand = &v["candidates"][0];
    let mut answer: String = cand["content"]["parts"].as_array().cloned().unwrap_or_default().iter()
        .filter(|p| p["thought"] != true).filter_map(|p| p["text"].as_str()).collect();
    let meta = &cand["groundingMetadata"];
    let chunks = meta["groundingChunks"].as_array().cloned().unwrap_or_default();

    let resolved = futures::future::join_all(chunks.iter().map(|c| {
        let uri = c["web"]["uri"].as_str().unwrap_or("").to_string();
        async move { resolve(&uri).await.unwrap_or(uri) }
    })).await;
    let sources: Vec<Value> = chunks.iter().zip(resolved).enumerate().map(|(i, (c, url))| {
        let domain = c["web"]["title"].as_str().unwrap_or("").to_string();
        let host = url.split("://").nth(1).and_then(|r| r.split('/').next()).unwrap_or(&domain).trim_start_matches("www.").to_string();
        json!({
            "id": format!("s{i}"), "url": url,
            "title": humanize(&url).unwrap_or_else(|| if domain.is_empty() { host.clone() } else { domain.clone() }),
            "favicon": format!("https://www.google.com/s2/favicons?domain={host}&sz=64"),
        })
    }).collect();

    // Inline citation markers [[1,2]] at the end of each supported segment (byte offsets, end first).
    let mut supports: Vec<(usize, Vec<u64>)> = meta["groundingSupports"].as_array().cloned().unwrap_or_default().iter()
        .filter_map(|s| Some((s["segment"]["endIndex"].as_u64()? as usize, s["groundingChunkIndices"].as_array()?.iter().filter_map(|x| x.as_u64()).collect())))
        .collect();
    supports.sort_by(|a, b| b.0.cmp(&a.0));
    supports.dedup_by_key(|s| s.0);
    for (end, idx) in supports {
        if end <= answer.len() && answer.is_char_boundary(end) && !idx.is_empty() {
            let mark = format!("[[{}]]", idx.iter().take(3).map(|i| (i + 1).to_string()).collect::<Vec<_>>().join(","));
            answer.insert_str(end, &mark);
        }
    }
    Ok(json!({ "answer": answer, "sources": sources, "queries": meta["webSearchQueries"] }))
}

#[derive(Deserialize)]
pub struct SearchReq { query: String, #[serde(default)] model: Option<String> }

pub async fn search(State(s): State<AppState>, Json(r): Json<SearchReq>) -> Result<Json<Value>, (StatusCode, String)> {
    if r.query.trim().is_empty() { return Err((StatusCode::BAD_REQUEST, "empty query".into())); }
    web_search(&s, r.query.trim(), r.model.as_deref()).await.map(Json).map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string()))
}
