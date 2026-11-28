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
            "name": "web_search",
            "description": "Search the web with Google and get a grounded answer with sources. Use for anything current: versions, docs, prices, news, how-tos.",
            "parameters": { "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] }
        }),
        json!({
            "name": "add_todo",
            "description": "Add an item to the owner's to-do list on the dashboard (for follow-ups they need to do themselves).",
            "parameters": { "type": "object", "properties": { "label": { "type": "string" } }, "required": ["label"] }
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
        "web_search" => match crate::gemini::web_search(state, args["query"].as_str().unwrap_or_default(), None).await {
            Ok(v) => v,
            Err(e) => json!({ "error": e.to_string() }),
        },
        "add_todo" => match crate::todos::add_label(args["label"].as_str().unwrap_or_default()).await {
            Ok(_) => json!({ "ok": true }),
            Err(e) => json!({ "error": e.1 }),
        },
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
