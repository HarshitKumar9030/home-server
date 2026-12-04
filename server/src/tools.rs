//! Tools the Gemini core can call. They run as the user the server runs as.

use crate::AppState;
use serde_json::{json, Value};
use std::time::Duration;

pub fn declarations(allow_spawn: bool) -> Value {
    let mut fns = vec![
        json!({
            "name": "run_command",
            "description": "Run a bash command on the home server (Ubuntu) and return stdout, stderr and exit code. Use for inspecting and administering the machine: apt, docker, systemctl, files, networking.",
            "parameters": { "type": "object", "properties": {
                "command": { "type": "string" },
                "timeout_secs": { "type": "integer", "description": "Default 60, max 600" }
            }, "required": ["command"] }
        }),
        json!({
            "name": "read_file",
            "description": "Read a text file (first 64 KB).",
            "parameters": { "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] }
        }),
        json!({
            "name": "write_file",
            "description": "Create or overwrite a text file.",
            "parameters": { "type": "object", "properties": {
                "path": { "type": "string" }, "content": { "type": "string" }
            }, "required": ["path", "content"] }
        }),
        json!({
            "name": "generate_image",
            "description": "Generate an image from a text prompt with an image model (Gemini, OpenAI or xAI, whichever has a key). The image is shown to the owner in the chat; do not describe it at length afterwards.",
            "parameters": { "type": "object", "properties": {
                "prompt": { "type": "string", "description": "A detailed description of the image" },
                "model": { "type": "string", "description": "Optional image model id, e.g. gemini-3.1-flash-image, gpt-image-2.5-flare, grok-imagine-image-2.0" }
            }, "required": ["prompt"] }
        }),
        json!({
            "name": "web_search",
            "description": "Search the web with Google and get a grounded answer with sources. Use for anything current: versions, docs, prices, news, how-tos.",
            "parameters": { "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] }
        }),
        json!({
            "name": "draft_email",
            "description": "Prepare one plain-text Gmail message for the owner to review in System → Gmail outbox. This never sends an email. Only draft requested email, and ask for the recipient address if it is unknown. Use this tool rather than shell or HTTP for mail; report that it is waiting for review.",
            "parameters": { "type": "object", "properties": {
                "to": { "type": "string" }, "subject": { "type": "string" }, "body": { "type": "string" }
            }, "required": ["to", "subject", "body"] }
        }),
        json!({
            "name": "add_todo",
            "description": "Add an item to the owner's to-do list on the dashboard (for follow-ups they need to do themselves).",
            "parameters": { "type": "object", "properties": { "label": { "type": "string" } }, "required": ["label"] }
        }),
        json!({
            "name": "add_ai_provider",
            "description": "Register an OpenAI-compatible AI provider so its models appear in the dashboard's model picker and can be chatted with. Examples: Ollama http://127.0.0.1:11434/v1 (no key), OpenRouter https://openrouter.ai/api/v1, OpenAI https://api.openai.com/v1, Groq https://api.groq.com/openai/v1, LM Studio http://127.0.0.1:1234/v1. Leave models empty to auto-discover from /models.",
            "parameters": { "type": "object", "properties": {
                "name": { "type": "string" }, "base_url": { "type": "string" },
                "api_key": { "type": "string", "description": "Optional; empty for local servers" },
                "models": { "type": "array", "items": { "type": "string" } }
            }, "required": ["name", "base_url"] }
        }),
        json!({ "name": "list_ai_providers", "description": "List registered AI providers and their models (keys hidden).", "parameters": { "type": "object", "properties": {} } }),
        json!({ "name": "remove_ai_provider", "description": "Remove a registered AI provider by id.", "parameters": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        json!({
            "name": "http_request",
            "description": "Make an HTTP request from the server (APIs, webhooks, local services). Returns status and up to 20 KB of the body.",
            "parameters": { "type": "object", "properties": {
                "method": { "type": "string", "description": "GET, POST, PUT, PATCH or DELETE" }, "url": { "type": "string" },
                "headers": { "type": "object" }, "body": { "type": "string" }
            }, "required": ["url"] }
        }),
        json!({
            "name": "notify",
            "description": "Send the owner a dashboard notification (bell and toast).",
            "parameters": { "type": "object", "properties": {
                "title": { "type": "string" }, "body": { "type": "string" }, "kind": { "type": "string", "description": "success, info, warning or error" }
            }, "required": ["title"] }
        }),
        json!({ "name": "remember", "description": "Save a long-term fact or preference about the owner or this server; it is included in every future conversation.", "parameters": { "type": "object", "properties": { "fact": { "type": "string" } }, "required": ["fact"] } }),
        json!({ "name": "forget", "description": "Remove remembered facts containing this text.", "parameters": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] } }),
        json!({
            "name": "schedule_task",
            "description": "Create or replace a recurring task as a persistent systemd user timer that survives reboots. on_calendar uses systemd syntax: daily, hourly, weekly, \"*-*-* 03:00:00\", \"Mon *-*-* 09:00\".",
            "parameters": { "type": "object", "properties": {
                "name": { "type": "string" }, "command": { "type": "string", "description": "bash command to run" }, "on_calendar": { "type": "string" }
            }, "required": ["name", "command", "on_calendar"] }
        }),
        json!({ "name": "list_scheduled_tasks", "description": "List scheduled tasks with their next and last run.", "parameters": { "type": "object", "properties": {} } }),
        json!({ "name": "remove_scheduled_task", "description": "Stop and delete a scheduled task by name.", "parameters": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] } }),
        json!({
            "name": "add_custom_app",
            "description": "Add any self-hosted app to the dashboard's Apps page from a Docker Compose file and start it. Use for apps not in the built-in catalog (e.g. Ollama, Open WebUI, Paperless, Navidrome). Keep data in ./data volumes.",
            "parameters": { "type": "object", "properties": {
                "id": { "type": "string", "description": "lowercase slug" }, "name": { "type": "string" }, "category": { "type": "string" },
                "about": { "type": "string" }, "port": { "type": "integer" }, "web": { "type": "boolean" }, "compose": { "type": "string", "description": "full compose.yml" }
            }, "required": ["id", "name", "port", "compose"] }
        }),
        json!({
            "name": "system_stats",
            "description": "Current CPU, memory, disk, network, temperature and battery stats.",
            "parameters": { "type": "object", "properties": {} }
        }),
    ];
    if allow_spawn {
        fns.push(json!({
            "name": "spawn_agent",
            "description": "Start a background AI agent for a long or multi-step job (installing and configuring software, audits, migrations). Returns the agent id; the user can watch it in the Agents tab.",
            "parameters": { "type": "object", "properties": {
                "name": { "type": "string", "description": "Short title" },
                "goal": { "type": "string", "description": "Complete, self-contained instructions" }
            }, "required": ["name", "goal"] }
        }));
    }
    json!([{ "functionDeclarations": fns }])
}

pub fn voice_allowed(name: &str) -> bool {
    matches!(name, "system_stats" | "web_search")
}

pub fn voice_declarations() -> Value {
    let mut declarations = declarations(false);
    declarations[0]["functionDeclarations"].as_array_mut().expect("tool declarations")
        .retain(|tool| tool["name"].as_str().is_some_and(voice_allowed));
    declarations
}

fn truncate(s: String, max: usize) -> String {
    if s.len() <= max {
        return s;
    }
    let mut cut = max;
    while !s.is_char_boundary(cut) {
        cut -= 1;
    }
    format!("{}\n…[truncated {} bytes]", &s[..cut], s.len() - cut)
}

/// Boxed so the agent recursion (tool -> spawn_agent -> agent loop -> tool) has a named type.
pub fn call<'a>(state: &'a AppState, name: &'a str, args: &'a Value) -> futures::future::BoxFuture<'a, Value> {
    Box::pin(async move { match name {
        "run_command" => {
            let cmd = args["command"].as_str().unwrap_or_default();
            let secs = args["timeout_secs"].as_u64().unwrap_or(60).min(600);
            let fut = tokio::process::Command::new("bash")
                .args(["-lc", cmd])
                .env("DEBIAN_FRONTEND", "noninteractive")
                .kill_on_drop(true)
                .output();
            match tokio::time::timeout(Duration::from_secs(secs), fut).await {
                Ok(Ok(o)) => json!({
                    "exit_code": o.status.code(),
                    "stdout": truncate(String::from_utf8_lossy(&o.stdout).into(), 12_000),
                    "stderr": truncate(String::from_utf8_lossy(&o.stderr).into(), 4_000),
                }),
                Ok(Err(e)) => json!({ "error": e.to_string() }),
                Err(_) => json!({ "error": format!("timed out after {secs}s") }),
            }
        }
        "read_file" => match tokio::fs::read(args["path"].as_str().unwrap_or_default()).await {
            Ok(b) => json!({ "content": truncate(String::from_utf8_lossy(&b).into(), 65_536) }),
            Err(e) => json!({ "error": e.to_string() }),
        },
        "write_file" => {
            let path = args["path"].as_str().unwrap_or_default();
            match tokio::fs::write(path, args["content"].as_str().unwrap_or_default()).await {
                Ok(_) => json!({ "ok": true }),
                Err(e) => json!({ "error": e.to_string() }),
            }
        }
        "generate_image" => crate::images::tool(state, args["prompt"].as_str().unwrap_or_default(), args["model"].as_str()).await,
        "web_search" => match crate::gemini::web_search(state, args["query"].as_str().unwrap_or_default(), None).await {
            Ok(v) => v,
            Err(e) => json!({ "error": e.to_string() }),
        },
        "draft_email" => crate::gmail::draft(state, args).await,
        "add_todo" => match crate::todos::add_label(args["label"].as_str().unwrap_or_default()).await {
            Ok(_) => json!({ "ok": true }),
            Err(e) => json!({ "error": e.1 }),
        },
        "add_ai_provider" => {
            let models: Vec<String> = args["models"].as_array().map(|a| a.iter().filter_map(|m| m.as_str().map(String::from)).collect()).unwrap_or_default();
            match crate::providers::upsert(args["name"].as_str().unwrap_or(""), args["base_url"].as_str().unwrap_or(""), args["api_key"].as_str().unwrap_or(""), models).await {
                Ok(v) => { crate::notify::push(state, "success", format!("Added AI provider {}", args["name"].as_str().unwrap_or("")), "Its models are now in the model picker.").await; v }
                Err(e) => json!({ "error": e.to_string() }),
            }
        }
        "list_ai_providers" => json!(crate::providers::public().await),
        "remove_ai_provider" => match crate::providers::remove_id(args["id"].as_str().unwrap_or("")).await {
            Ok(r) => json!({ "removed": r }), Err(e) => json!({ "error": e.to_string() }),
        },
        "http_request" => http_request(args).await,
        "notify" => {
            let kind = match args["kind"].as_str() { Some(k @ ("success" | "warning" | "error")) => k, _ => "info" };
            crate::notify::push(state, kind, args["title"].as_str().unwrap_or("Assistant"), args["body"].as_str().unwrap_or("")).await;
            json!({ "ok": true })
        }
        "remember" => crate::memory::remember(args["fact"].as_str().unwrap_or("")).await,
        "forget" => crate::memory::forget(args["text"].as_str().unwrap_or("")).await,
        "schedule_task" => crate::schedules::create(args["name"].as_str().unwrap_or(""), args["command"].as_str().unwrap_or(""), args["on_calendar"].as_str().unwrap_or("")).await,
        "list_scheduled_tasks" => crate::schedules::list_value().await,
        "remove_scheduled_task" => crate::schedules::remove(args["name"].as_str().unwrap_or("")).await,
        "add_custom_app" => crate::apps::add_custom(state, args).await,
        "system_stats" => serde_json::to_value(crate::stats::collect(state).await).unwrap_or_default(),
        "spawn_agent" => {
            let id = crate::agents::start(
                state.clone(),
                args["name"].as_str().unwrap_or("Agent").to_string(),
                args["goal"].as_str().unwrap_or_default().to_string(),
            )
            .await;
            json!({ "agent_id": id })
        }
        other => json!({ "error": format!("unknown tool {other}") }),
    }
    })
}

async fn http_request(args: &Value) -> Value {
    let url = args["url"].as_str().unwrap_or_default();
    if !(url.starts_with("http://") || url.starts_with("https://")) { return json!({ "error": "url must be http(s)" }); }
    let method = reqwest::Method::from_bytes(args["method"].as_str().unwrap_or("GET").to_uppercase().as_bytes()).unwrap_or(reqwest::Method::GET);
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(30)).build() { Ok(c) => c, Err(e) => return json!({ "error": e.to_string() }) };
    let mut req = client.request(method, url);
    if let Some(h) = args["headers"].as_object() {
        for (k, v) in h { if let Some(v) = v.as_str() { req = req.header(k.as_str(), v); } }
    }
    if let Some(b) = args["body"].as_str() { req = req.body(b.to_string()); }
    match req.send().await {
        Ok(r) => {
            let status = r.status().as_u16();
            let ct = r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            let body = r.text().await.unwrap_or_default();
            json!({ "status": status, "content_type": ct, "body": truncate(body, 20_000) })
        }
        Err(e) => json!({ "error": e.to_string() }),
    }
}

#[cfg(test)]
mod voice_tests {
    use super::*;

    #[test]
    fn voice_exposes_only_health_and_search_tools() {
        let declarations = voice_declarations();
        let names: Vec<_> = declarations[0]["functionDeclarations"].as_array().unwrap()
            .iter().filter_map(|tool| tool["name"].as_str()).collect();
        assert_eq!(names, ["web_search", "system_stats"]);
        for name in ["run_command", "http_request", "spawn_agent", "draft_email"] {
            assert!(!voice_allowed(name));
        }
    }
}
