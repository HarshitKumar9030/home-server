//! Assistants prepare a durable outbox. Only the dashboard's review action calls Gmail.

use axum::{extract::Path, http::StatusCode, Json};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use tokio::sync::Mutex;
use uuid::Uuid;

type ApiError = (StatusCode, String);
static OUTBOX: Mutex<()> = Mutex::const_new(());

#[derive(Deserialize, Serialize)]
struct Draft {
    id: Uuid,
    to: String,
    subject: String,
    body: String,
    created: i64,
    #[serde(default)]
    sender: Option<String>,
}

fn dir() -> PathBuf {
    crate::data_dir().join("gmail-outbox")
}
fn path(id: Uuid) -> PathBuf {
    dir().join(format!("{id}.json"))
}

fn credentials() -> Option<[String; 4]> {
    let values = [
        "GMAIL_CLIENT_ID",
        "GMAIL_CLIENT_SECRET",
        "GMAIL_REFRESH_TOKEN",
        "GMAIL_ACCOUNT",
    ]
    .map(|key| std::env::var(key).unwrap_or_default());
    (values[..3].iter().all(|value| !value.trim().is_empty()) && modest_address(&values[3]))
        .then_some(values)
}

fn modest_address(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^_`{|}~".contains(&b))
        && domain.contains('.')
        && domain.split('.').all(|part| {
            !part.is_empty()
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
        && value.len() <= 254
}

pub async fn draft(state: &crate::AppState, args: &Value) -> Value {
    let Some([_, _, _, sender]) = credentials() else {
        return json!({ "error": "Open System → Gmail outbox for setup." });
    };
    let field = |name: &str| args[name].as_str().unwrap_or_default().trim().to_string();
    let draft = Draft {
        id: Uuid::new_v4(),
        to: field("to"),
        subject: field("subject"),
        body: field("body"),
        created: chrono::Utc::now().timestamp_millis(),
        sender: Some(sender),
    };
    if !modest_address(&draft.to)
        || draft.subject.is_empty()
        || draft.subject.chars().any(char::is_control)
        || draft.subject.len() > 120
        || draft.body.is_empty()
        || draft.body.len() > 24_000
    {
        return json!({ "error": "Use one email address, a single-line subject up to 120 bytes, and a plain text body up to 24,000 bytes." });
    }
    let Ok(bytes) = serde_json::to_vec(&draft) else {
        return json!({"error": "Couldn’t encode email draft."});
    };
    if let Err(error) = crate::write_state(&path(draft.id), &bytes).await {
        tracing::error!(%error, "could not save Gmail draft");
        return json!({"error": "Couldn’t save email draft."});
    }
    crate::notify::push(
        state,
        "info",
        "Email ready to review",
        "Open System → Gmail outbox to review and send it.",
    )
    .await;
    json!({ "draft_id": draft.id, "status": "pending_review", "message": "Draft saved in System → Gmail outbox. The owner must review and send it." })
}

pub async fn list() -> Result<Json<Value>, ApiError> {
    let mut drafts = Vec::new();
    match tokio::fs::read_dir(dir()).await {
        Ok(mut entries) => {
            while let Some(entry) = entries.next_entry().await.map_err(storage)? {
                let path = entry.path();
                let uncertain = path.extension().is_some_and(|ext| ext == "sending");
                if !uncertain && !path.extension().is_some_and(|ext| ext == "json") {
                    continue;
                }
                let Ok(bytes) = tokio::fs::read(path).await else {
                    continue;
                };
                if let Ok(draft) = serde_json::from_slice::<Draft>(&bytes) {
                    let mut value = json!(draft);
                    value["uncertain"] = json!(uncertain);
                    drafts.push(value);
                }
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(storage(error)),
    }
    drafts.sort_by_key(|draft| std::cmp::Reverse(draft["created"].as_i64()));
    Ok(Json(
        json!({ "configured": credentials().is_some(), "drafts": drafts }),
    ))
}

pub async fn discard(Path(id): Path<Uuid>) -> Result<StatusCode, ApiError> {
    let _guard = OUTBOX.lock().await;
    for file in [path(id), path(id).with_extension("sending")] {
        match tokio::fs::remove_file(file).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(storage(error)),
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn send(Path(id): Path<Uuid>) -> Result<Json<Value>, ApiError> {
    let [client_id, client_secret, refresh_token, sender] = credentials().ok_or((
        StatusCode::SERVICE_UNAVAILABLE,
        "Gmail OAuth credentials are missing.".into(),
    ))?;
    let _guard = OUTBOX.lock().await;
    let path = path(id);
    let sending = path.with_extension("sending");
    if tokio::fs::try_exists(&sending).await.map_err(storage)? {
        return Err((
            StatusCode::CONFLICT,
            "Delivery is unconfirmed. Check Gmail Sent before creating another draft.".into(),
        ));
    }
    let bytes = tokio::fs::read(&path).await.map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            (StatusCode::NOT_FOUND, "Draft not found.".into())
        } else {
            storage(error)
        }
    })?;
    let draft: Draft = serde_json::from_slice(&bytes).map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Couldn’t read email draft.".into(),
        )
    })?;
    if draft.sender.as_deref() != Some(&sender) {
        return Err((
            StatusCode::CONFLICT,
            "This draft was created for a different Gmail account.".into(),
        ));
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(unreachable)?;
    let response = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("refresh_token", refresh_token),
            ("grant_type", "refresh_token".into()),
        ])
        .send()
        .await
        .map_err(unreachable)?;
    if !response.status().is_success() {
        return Err((
            StatusCode::BAD_GATEWAY,
            "Google declined the Gmail credentials. Reconnect the account.".into(),
        ));
    }
    let token = response.json::<Value>().await.map_err(unreachable)?;
    let token = token["access_token"].as_str().ok_or((
        StatusCode::BAD_GATEWAY,
        "Google returned no Gmail access token.".into(),
    ))?;
    let raw = encode(&draft);
    tokio::fs::rename(&path, &sending).await.map_err(storage)?;

    // Once the request is dispatched, a transport error is ambiguous. Keep the draft
    // marked so a refresh, restart, or retry can't send the same email twice.
    let result = client
        .post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
        .bearer_auth(token)
        .json(&json!({ "raw": raw }))
        .send()
        .await;
    match result {
        Ok(response) if response.status().is_success() => {
            if let Err(error) = tokio::fs::remove_file(&sending).await {
                tracing::error!(%error, "Gmail accepted delivery but outbox cleanup failed");
            }
            Ok(Json(json!({ "sent": true })))
        }
        Ok(response) if response.status().is_client_error() => {
            tokio::fs::rename(&sending, &path).await.map_err(storage)?;
            Err((
                StatusCode::BAD_GATEWAY,
                format!("Gmail declined the message ({}).", response.status()),
            ))
        }
        _ => Err((
            StatusCode::BAD_GATEWAY,
            "Delivery is unconfirmed. Check Gmail Sent before sending again.".into(),
        )),
    }
}

fn encode(draft: &Draft) -> String {
    let mut subject = String::new();
    let mut word = String::new();
    for ch in draft.subject.chars() {
        if word.len() + ch.len_utf8() > 42 {
            subject.push_str(&format!("=?UTF-8?B?{}?=\r\n ", STANDARD.encode(&word)));
            word.clear();
        }
        word.push(ch);
    }
    subject.push_str(&format!("=?UTF-8?B?{}?=", STANDARD.encode(word)));
    let body = STANDARD.encode(&draft.body);
    let body = body
        .as_bytes()
        .chunks(76)
        .map(|chunk| std::str::from_utf8(chunk).unwrap_or_default())
        .collect::<Vec<_>>()
        .join("\r\n");
    let from = draft
        .sender
        .as_ref()
        .map(|sender| format!("From: {sender}\r\n"))
        .unwrap_or_default();
    URL_SAFE_NO_PAD.encode(format!(
        "{from}To: {}\r\nSubject: {subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n{body}\r\n",
        draft.to
    ))
}

fn unreachable(_: impl std::fmt::Display) -> ApiError {
    (
        StatusCode::BAD_GATEWAY,
        "Couldn’t reach Google’s Gmail authorization service.".into(),
    )
}
fn storage(error: std::io::Error) -> ApiError {
    tracing::error!(%error, "Gmail outbox storage error");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "Couldn’t update the Gmail outbox.".into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recipient_is_a_single_address() {
        assert!(modest_address("person+test@example.com"));
        assert!(!modest_address("person@example.com,other@example.com"));
        assert!(!modest_address(
            "person@example.com\r\nBcc:test@example.com"
        ));
    }
}
