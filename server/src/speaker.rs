//! The host microphone worker talks to the core over private process pipes.
use crate::{
    gemini::{answer_voice, VoiceRequest, VoiceTurn},
    AppState,
};
use axum::{extract::State, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::{watch, Mutex},
};

type ApiError = (StatusCode, String);

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(crate) struct Settings {
    enabled: bool,
    source: String,
    sink: String,
}

#[derive(Clone)]
pub(crate) struct Speaker {
    config: watch::Sender<Settings>,
    phase: watch::Sender<String>,
    stopping: watch::Sender<bool>,
    save: Arc<Mutex<()>>,
}

fn assets() -> PathBuf {
    crate::data_dir().join("speaker")
}
fn preferences() -> PathBuf {
    crate::data_dir().join("speaker.json")
}

fn worker(settings: &Settings, test: bool, gemini_key: &str) -> Command {
    let mut command = Command::new(assets().join("venv/bin/python"));
    command
        .arg("-c")
        .arg(include_str!("speaker_worker.py"))
        .arg(assets().join("model"))
        .arg(&settings.source)
        .arg(&settings.sink)
        .env("GEMINI_API_KEY", gemini_key)
        .kill_on_drop(true);
    if test {
        command.arg("--test");
    }
    command
}

fn installed() -> bool {
    assets().join("ready").is_file()
        && assets().join("venv/bin/python").is_file()
        && assets().join("model/am/final.mdl").is_file()
}

impl Speaker {
    pub async fn load() -> anyhow::Result<Self> {
        let settings = match tokio::fs::read(preferences()).await {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(settings) => settings,
                Err(error) => {
                    tracing::warn!(%error, "ignoring invalid server speaker configuration");
                    Settings::default()
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Settings::default(),
            Err(error) => {
                tracing::warn!(%error, "could not read server speaker configuration");
                Settings::default()
            }
        };
        Ok(Self {
            config: watch::channel(settings).0,
            phase: watch::channel("Starting".into()).0,
            stopping: watch::channel(false).0,
            save: Arc::new(Mutex::new(())),
        })
    }

    pub fn shutdown(&self) {
        self.stopping.send_replace(true);
    }

    pub async fn run(self, state: AppState) {
        let mut config = self.config.subscribe();
        let mut stopping = self.stopping.subscribe();
        loop {
            let settings = config.borrow_and_update().clone();
            if *stopping.borrow() {
                return;
            }
            if !settings.enabled {
                self.phase.send_replace("Off".into());
                tokio::select! { _ = config.changed() => {}, _ = stopping.changed() => {} }
                continue;
            }
            if !installed() || state.config.gemini_key.is_empty() {
                self.phase.send_replace("Setup required".into());
            } else {
                self.phase.send_replace("Opening server microphone".into());
                match worker(&settings, false, &state.config.gemini_key)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .spawn()
                {
                    Ok(mut child) => {
                        let mut input = child.stdin.take().expect("piped worker input");
                        let mut output =
                            BufReader::new(child.stdout.take().expect("piped worker output"))
                                .lines();
                        let mut turns = Vec::<VoiceTurn>::new();
                        let work = async {
                            while let Some(line) = output.next_line().await? {
                                let Ok(event) = serde_json::from_str::<Value>(&line) else {
                                    continue;
                                };
                                if let Some(status) = event["status"].as_str() {
                                    self.phase.send_replace(status.to_string());
                                }
                                if let Some(text) = event["request"]
                                    .as_str()
                                    .filter(|text| !text.is_empty() && text.len() <= 4000)
                                {
                                    let request = VoiceRequest {
                                        message: text.into(),
                                        history: turns.clone(),
                                    };
                                    let reply = match answer_voice(&state, request).await {
                                        Ok(value) => {
                                            let reply = value["reply"].as_str().unwrap_or_default();
                                            if turns.len() == 6 {
                                                turns.remove(0);
                                            }
                                            turns.push(VoiceTurn {
                                                user: text.into(),
                                                reply: reply.chars().take(1900).collect(),
                                            });
                                            reply.to_string()
                                        }
                                        Err((_, message)) => message,
                                    };
                                    input
                                        .write_all(
                                            format!("{}\n", json!({"reply": reply})).as_bytes(),
                                        )
                                        .await?;
                                }
                            }
                            Ok::<(), std::io::Error>(())
                        };
                        let interrupted = tokio::select! {
                            biased;
                            _ = stopping.changed() => true,
                            _ = config.changed() => true,
                            result = work => {
                                if let Err(error) = result { tracing::warn!(%error, "server speaker worker disconnected"); }
                                false
                            },
                        };
                        drop(input);
                        if tokio::time::timeout(Duration::from_secs(2), child.wait())
                            .await
                            .is_err()
                        {
                            let _ = child.kill().await;
                        }
                        if interrupted {
                            continue;
                        }
                    }
                    Err(error) => {
                        tracing::warn!(%error, "could not start server speaker");
                    }
                }
                if config.has_changed().unwrap_or(false) || *stopping.borrow() {
                    continue;
                }
                self.phase
                    .send_replace("Audio disconnected. Retrying…".into());
            }
            tokio::select! {
                _ = config.changed() => {},
                _ = stopping.changed() => {},
                _ = tokio::time::sleep(Duration::from_secs(5)) => {}
            }
        }
    }
}

async fn devices(kind: &str) -> Option<Vec<Value>> {
    let output = tokio::time::timeout(
        Duration::from_secs(3),
        Command::new("pactl")
            .args(["--format=json", "list", kind])
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    if !output.status.success() {
        return None;
    }
    let all: Vec<Value> = serde_json::from_slice(&output.stdout).ok()?;
    Some(
        all.iter()
            .filter_map(|device| {
                let name = device["name"].as_str()?;
                if kind == "sources" && name.ends_with(".monitor") {
                    return None;
                }
                Some(json!({"name": name, "label": device["description"].as_str().unwrap_or(name)}))
            })
            .collect(),
    )
}

pub async fn status(State(state): State<AppState>) -> Json<Value> {
    let (sources, sinks) = tokio::join!(devices("sources"), devices("sinks"));
    let settings = state.speaker.config.borrow().clone();
    let phase = state.speaker.phase.borrow().clone();
    Json(json!({
        "settings": settings, "phase": phase, "installed": installed(),
        "gemini": !state.config.gemini_key.is_empty(),
        "audio_available": sources.is_some() && sinks.is_some(),
        "sources": sources.unwrap_or_default(), "sinks": sinks.unwrap_or_default(),
    }))
}

pub async fn configure(
    State(state): State<AppState>,
    Json(settings): Json<Settings>,
) -> Result<Json<Value>, ApiError> {
    let _guard = state.speaker.save.lock().await;
    if settings.enabled {
        let (sources, sinks) = tokio::join!(devices("sources"), devices("sinks"));
        if !installed() || state.config.gemini_key.is_empty() {
            return Err((
                StatusCode::SERVICE_UNAVAILABLE,
                "Install server speaker support and configure Gemini first.".into(),
            ));
        }
        let available = |list: Option<Vec<Value>>, name: &str| {
            list.is_some_and(|devices| {
                devices
                    .iter()
                    .any(|device| device["name"].as_str() == Some(name))
            })
        };
        if !available(sources, &settings.source) || !available(sinks, &settings.sink) {
            return Err((
                StatusCode::BAD_REQUEST,
                "Choose an available server microphone and speaker.".into(),
            ));
        }
    }
    let data = serde_json::to_vec(&settings).map_err(internal)?;
    crate::write_state(&preferences(), &data)
        .await
        .map_err(internal)?;
    state.speaker.config.send_replace(settings);
    Ok(Json(json!({"ok": true})))
}

pub async fn test_output(
    State(state): State<AppState>,
    Json(settings): Json<Settings>,
) -> Result<Json<Value>, ApiError> {
    let _guard = state.speaker.save.lock().await;
    if state.speaker.config.borrow().enabled || state.speaker.phase.borrow().as_str() != "Off" {
        return Err((
            StatusCode::CONFLICT,
            "Stop server listening before testing the speaker.".into(),
        ));
    }
    if !installed()
        || !devices("sinks").await.is_some_and(|sinks| {
            sinks
                .iter()
                .any(|sink| sink["name"].as_str() == Some(&settings.sink))
        })
    {
        return Err((
            StatusCode::BAD_REQUEST,
            "Choose an available server speaker.".into(),
        ));
    }
    let result = tokio::time::timeout(
        Duration::from_secs(32),
        worker(&settings, true, &state.config.gemini_key).output(),
    )
    .await;
    match result {
        Ok(Ok(output)) if output.status.success() => {
            let offline = String::from_utf8_lossy(&output.stdout).lines().any(|line| {
                serde_json::from_str::<Value>(line)
                    .is_ok_and(|event| event["status"] == "Speaking with offline voice")
            });
            Ok(Json(json!({"ok": true, "offline": offline})))
        }
        _ => Err((
            StatusCode::BAD_GATEWAY,
            "The server could not play the sample on that speaker.".into(),
        )),
    }
}

fn internal(error: impl std::fmt::Display) -> ApiError {
    tracing::error!(%error, "could not save server speaker settings");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not save server speaker settings.".into(),
    )
}
