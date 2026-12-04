//! Explicit image mode in the assistant. Binary assets stay on disk beside saved chats.

use axum::{
    extract::{Path, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use tokio::sync::Semaphore;
use uuid::Uuid;

type ApiError = (StatusCode, String);
static GENERATION: Semaphore = Semaphore::const_new(1);
const MAX_IMAGE: usize = 16 * 1024 * 1024;
const GEMINI: &[(&str, &str)] = &[
    ("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash Lite Image"),
    ("gemini-3.1-flash-image", "Gemini 3.1 Flash Image"),
];
const OPENAI: &[(&str, &str)] = &[
    ("gpt-image-2.5-flare", "GPT Image 2.5 Flare"),
    ("gpt-image-2.5-sunburst", "GPT Image 2.5 Sunburst"),
];

const XAI: &[(&str, &str)] = &[("grok-imagine-image-2.0", "Grok Imagine Image 2.0")];

async fn image_key(variable: &str, provider_url: &str) -> String {
    if let Ok(key) = std::env::var(variable) {
        if !key.trim().is_empty() {
            return key;
        }
    }
    crate::providers::load()
        .await
        .into_iter()
        .find(|p| p.base_url.trim_end_matches('/') == provider_url && !p.api_key.is_empty())
        .map(|p| p.api_key)
        .unwrap_or_default()
}

pub async fn models(State(state): State<crate::AppState>) -> Json<Vec<Value>> {
    let mut models = Vec::new();
    for (available, list, provider) in [
        (!state.config.gemini_key.is_empty(), GEMINI, "Google Gemini"),
        (
            !image_key("OPENAI_IMAGE_API_KEY", "https://api.openai.com/v1")
                .await
                .is_empty(),
            OPENAI,
            "OpenAI",
        ),
        (
            !image_key("XAI_API_KEY", "https://api.x.ai/v1")
                .await
                .is_empty(),
            XAI,
            "xAI",
        ),
    ] {
        if available {
            models.extend(
                list.iter()
                    .map(|(id, name)| json!({ "id": id, "name": name, "provider": provider })),
            );
        }
    }
    Json(models)
}

#[derive(Deserialize)]
pub struct Generate {
    prompt: String,
    model: String,
    conversation: Option<String>,
}

pub async fn generate(
    State(state): State<crate::AppState>,
    Json(req): Json<Generate>,
) -> Result<Json<Value>, ApiError> {
    let prompt = req.prompt.trim();
    if prompt.is_empty() || prompt.len() > 8_000 {
        return Err((
            StatusCode::BAD_REQUEST,
            "Use an image prompt between 1 and 8,000 bytes.".into(),
        ));
    }
    let existing = if let Some(id) = req.conversation.as_deref() {
        if !crate::conversations::valid(id) {
            return Err((StatusCode::NOT_FOUND, "Chat not found.".into()));
        }
        let _guard = crate::conversations::lock(id).await;
        crate::conversations::load(id)
            .await
            .ok_or((StatusCode::NOT_FOUND, "Chat not found.".into()))?;
        Some(id)
    } else {
        None
    };
    let (id, format) = render(&state, prompt, &req.model).await?;
    let now = chrono::Utc::now().timestamp_millis();
    let chat_id = existing
        .map(str::to_string)
        .unwrap_or_else(crate::conversations::new_id);
    let _guard = crate::conversations::lock(&chat_id).await;
    let mut chat = if existing.is_some() {
        crate::conversations::load(&chat_id).await.ok_or((
            StatusCode::NOT_FOUND,
            "Chat was deleted during generation.".into(),
        ))?
    } else {
        crate::conversations::Conversation {
            id: chat_id,
            title: crate::conversations::title_from(prompt),
            created: now,
            ..Default::default()
        }
    };
    chat.updated = now;
    chat.turns.push(json!({ "role": "user", "text": prompt }));
    chat.turns
        .push(json!({ "role": "ai", "text": "", "image": id, "image_model": req.model }));
    if let Err(error) = crate::conversations::save_checked(&chat).await {
        crate::images::remove(id).await;
        return Err(storage(error));
    }
    Ok(Json(
        json!({ "id": id, "conversation": chat.id, "model": req.model, "mime": format.0 }),
    ))
}

/// Calls the provider and stores the image; returns its id and mime. Shared by image mode and the chat tool.
pub async fn render(state: &crate::AppState, prompt: &str, model: &str) -> Result<(Uuid, (&'static str, &'static str)), ApiError> {
    let _permit = GENERATION.try_acquire().map_err(|_| {
        (
            StatusCode::TOO_MANY_REQUESTS,
            "An image is already being generated.".into(),
        )
    })?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(upstream)?;
    let request = if GEMINI.iter().any(|(id, _)| *id == model) {
        if state.config.gemini_key.is_empty() {
            return Err(unconfigured());
        }
        client
            .post(format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                model
            ))
            .header("x-goog-api-key", &state.config.gemini_key)
            .json(&json!({
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["IMAGE"]}
            }))
    } else if OPENAI.iter().any(|(id, _)| *id == model) {
        let key = image_key("OPENAI_IMAGE_API_KEY", "https://api.openai.com/v1").await;
        if key.is_empty() {
            return Err(unconfigured());
        }
        client
            .post("https://api.openai.com/v1/images/generations")
            .bearer_auth(key)
            .json(&json!({"model": model, "prompt": prompt, "output_format": "png"}))
    } else if XAI.iter().any(|(id, _)| *id == model) {
        let key = image_key("XAI_API_KEY", "https://api.x.ai/v1").await;
        if key.is_empty() {
            return Err(unconfigured());
        }
        client
            .post("https://api.x.ai/v1/images/generations")
            .bearer_auth(key)
            .json(&json!({"model": model, "prompt": prompt, "response_format": "b64_json"}))
    } else {
        return Err((StatusCode::BAD_REQUEST, "Unknown image model.".into()));
    };

    let response = request.send().await.map_err(upstream)?;
    let status = response.status();
    if !status.is_success() {
        return Err((
            StatusCode::BAD_GATEWAY,
            format!(
                "Image provider returned {status}. Check the API key, billing, and model access."
            ),
        ));
    }
    let body = response.json::<Value>().await.map_err(upstream)?;
    let inline = body
        .pointer("/candidates/0/content/parts")
        .and_then(Value::as_array)
        .and_then(|parts| {
            parts
                .iter()
                .filter(|part| part["thought"] != true)
                .find_map(|part| part.get("inlineData"))
        });
    let encoded = inline
        .and_then(|part| part["data"].as_str())
        .or_else(|| body.pointer("/data/0/b64_json").and_then(Value::as_str))
        .ok_or((
            StatusCode::BAD_GATEWAY,
            "The provider returned no image. Try a different prompt.".into(),
        ))?;
    if encoded.len() > MAX_IMAGE.div_ceil(3) * 4 {
        return Err((
            StatusCode::BAD_GATEWAY,
            "The generated image exceeds 16 MB.".into(),
        ));
    }
    let bytes = STANDARD.decode(encoded).map_err(upstream)?;
    let format = mime(&bytes).ok_or((
        StatusCode::BAD_GATEWAY,
        "The provider returned an unsupported image.".into(),
    ))?;
    let id = Uuid::new_v4();
    crate::write_state(&path(id), &bytes).await.map_err(storage)?;
    Ok((id, format))
}

/// The first image model with a key, for the assistant's generate_image tool.
pub async fn default_model(state: &crate::AppState) -> Option<String> {
    models(State(state.clone())).await.0.first().and_then(|m| m["id"].as_str().map(String::from))
}

/// The chat assistant's generate_image tool.
pub async fn tool(state: &crate::AppState, prompt: &str, model: Option<&str>) -> Value {
    let prompt = prompt.trim();
    if prompt.is_empty() || prompt.len() > 8_000 { return json!({ "error": "Use an image prompt between 1 and 8,000 bytes." }); }
    let model = match model.filter(|m| !m.is_empty()) { Some(m) => m.to_string(), None => match default_model(state).await {
        Some(m) => m, None => return json!({ "error": "No image model is configured. Set GEMINI_API_KEY, OPENAI_IMAGE_API_KEY or XAI_API_KEY." }) } };
    match render(state, prompt, &model).await {
        Ok((id, _)) => json!({ "image": id, "model": model, "url": format!("/api/ai/images/{id}"), "note": "The image is shown to the owner in the chat." }),
        Err((_, e)) => json!({ "error": e }),
    }
}

pub async fn get(Path(id): Path<Uuid>) -> Result<Response, ApiError> {
    let bytes = tokio::fs::read(path(id))
        .await
        .map_err(|_| (StatusCode::NOT_FOUND, "Image not found.".into()))?;
    let (mime, ext) = mime(&bytes).ok_or((StatusCode::NOT_FOUND, "Image not found.".into()))?;
    Ok((
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("inline; filename=\"{id}.{ext}\""),
            ),
            (header::CACHE_CONTROL, "private, no-store".into()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".into()),
        ],
        bytes,
    )
        .into_response())
}

pub async fn remove(id: Uuid) {
    let _ = tokio::fs::remove_file(path(id)).await;
}

fn path(id: Uuid) -> PathBuf {
    crate::data_dir().join("images").join(id.to_string())
}

fn mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("image/png", "png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some(("image/jpeg", "jpg"))
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some(("image/webp", "webp"))
    } else {
        None
    }
}

fn unconfigured() -> ApiError {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        "Configure the image provider’s API key first.".into(),
    )
}
fn upstream(_: impl std::fmt::Display) -> ApiError {
    (
        StatusCode::BAD_GATEWAY,
        "Couldn’t read a response from the image provider.".into(),
    )
}
fn storage(error: std::io::Error) -> ApiError {
    tracing::error!(%error, "could not save generated image");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "Couldn’t save the generated image.".into(),
    )
}
