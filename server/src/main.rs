mod access;
mod local_access;
mod images;
mod gmail;
mod conversations;
mod update;
mod agents;
mod apps;
mod browsers;
mod auth;
mod extra;
mod files;
mod history;
mod gemini;
mod live;
mod notify;
mod memory;
mod minecraft_status;
mod providers;
mod pterodactyl;
mod schedules;
mod todos;
mod stats;
mod terminal;
mod tools;
mod vnc;
mod speaker;

use axum::{
    middleware,
    routing::{get, post},
    Router,
};
use std::{net::SocketAddr, path::{Path, PathBuf}, process::ExitCode, sync::Arc, time::Duration};
use tower_http::{compression::{CompressionLayer, DefaultPredicate, predicate::NotForContentType, Predicate}, services::ServeDir, services::ServeFile};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub agents: agents::Registry,
    pub sys: Arc<tokio::sync::Mutex<sysinfo::System>>,
    pub history: history::Shared,
    pub notes: notify::Shared,
    pub password: Arc<tokio::sync::RwLock<String>>,
    pub(crate) speaker: speaker::Speaker,
    pub restart: Option<tokio::sync::watch::Sender<bool>>,
}

pub struct Config {
    pub password: String,
    pub session_secret: String,
    pub gemini_key: String,
    pub gemini_model: String,
    /// The model behind spoken conversations; the URL only changes for tests.
    pub gemini_live_model: String,
    pub gemini_live_url: String,
    pub vnc_addr: String,
    pub web_dir: String,
    pub nas_root: String,
    pub bind: SocketAddr,
}

impl Config {
    fn from_env() -> anyhow::Result<Self> {
        let get = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.to_string());
        let password = get("HS_PASSWORD", "");
        if password.is_empty() {
            tracing::warn!("HS_PASSWORD is not set; refusing all logins until it is");
        }
        Ok(Self {
            session_secret: get("HS_SECRET", &auth::random_token()),
            password,
            gemini_key: get("GEMINI_API_KEY", ""),
            gemini_model: get("GEMINI_MODEL", "gemini-3.8-flash"),
            gemini_live_model: get("GEMINI_LIVE_MODEL", "gemini-live-1"),
            gemini_live_url: get("HS_GEMINI_LIVE_URL", "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"),
            vnc_addr: get("HS_VNC_ADDR", "127.0.0.1:5901"),
            web_dir: get("HS_WEB_DIR", "../web/out"),
            nas_root: get("HS_NAS_ROOT", "/srv/nas"),
            bind: get("HS_BIND", "127.0.0.1:8080").parse()?,
        })
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<ExitCode> {
    // systemd supplies INVOCATION_ID on service startup. Read it before .env.
    let supervised = std::env::var_os("INVOCATION_ID").is_some_and(|id| !id.is_empty());
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()))
        .init();

    let mut config = Config::from_env()?;
    match tokio::fs::read_to_string(data_dir().join("dashboard-password")).await {
        Ok(password) => config.password = password,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
        Err(error) => return Err(error.into()),
    }
    config.bind = local_access::listen_address(config.bind).await;
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    let config = Arc::new(config);
    let (restart, mut restart_requested) = tokio::sync::watch::channel(false);
    let state = AppState {
        config: config.clone(),
        agents: agents::Registry::default(),
        sys: Arc::new(tokio::sync::Mutex::new(sysinfo::System::new_all())),
        history: Default::default(),
        notes: notify::load(),
        password: Arc::new(tokio::sync::RwLock::new(config.password.clone())),
        speaker: speaker::Speaker::load().await?,
        restart: supervised.then_some(restart),
    };
    notify::spawn_watch(state.clone());
    history::spawn(state.clone());
    browsers::spawn_keeper(state.clone());
    let speaker = state.speaker.clone();
    let speaker_task = tokio::spawn(speaker.clone().run(state.clone()));

    let protected = Router::new()
        .route("/api/stats", get(stats::stats))
        .route("/api/processes", get(stats::processes))
        .route("/api/services", get(stats::services))
        .route("/api/services/:name/:action", post(stats::service_action))
        .route("/api/history", get(history::get))
        .route("/api/nas", get(files::nas))
        .route("/api/files", get(files::list).post(files::op))
        .route("/api/files/preview", get(files::preview))
        .route("/api/files/download", get(files::download))
        .route("/api/files/upload", post(files::upload).layer(axum::extract::DefaultBodyLimit::disable()))
        .route("/api/docker", get(extra::containers))
        .route("/api/docker/:id/logs", get(extra::container_logs))
        .route("/api/docker/:id/:action", post(extra::container_action))
        .route("/api/logs", get(extra::logs))
        .route("/api/network", get(extra::network))
        .route("/api/updates", get(extra::updates))
        .route("/api/power/:action", post(extra::power))
        .route("/api/game-servers", get(pterodactyl::list).post(pterodactyl::create))
        .route("/api/game-servers/catalog", get(pterodactyl::catalog))
        .route("/api/game-servers/:id", axum::routing::delete(pterodactyl::delete))
        .route("/api/game-servers/:id/limits", post(pterodactyl::limits))
        .route("/api/game-servers/:id/resources", get(pterodactyl::resources))
        .route("/api/game-servers/:id/power", post(pterodactyl::power))
        .route("/api/game-servers/:id/command", post(pterodactyl::command))
        .route("/api/apps", get(apps::list))
        .route("/api/apps/minecraft/command", post(apps::mc_command))
        .route("/api/apps/:id/configure", post(apps::configure))
        .route("/api/apps/:id/details", get(apps::details))
        .route("/api/apps/:id/console", post(apps::console))
        .route("/api/apps/:id/install", post(apps::install))
        .route("/api/apps/:id/:action", post(apps::action))
        .route("/api/browsers", get(browsers::list).post(browsers::create))
        .route("/api/browsers/:id", axum::routing::delete(browsers::remove))
        .route("/api/browsers/:id/start", post(browsers::start))
        .route("/api/browsers/:id/stop", post(browsers::stop))
        .route("/api/browsers/:id/tabs", get(browsers::tabs).post(browsers::new_tab))
        .route("/api/browsers/:id/tabs/:tab", axum::routing::delete(browsers::close_tab))
        .route("/ws/browser/:id/:tab", get(browsers::ws))
        .route("/api/conversations", get(conversations::list))
        .route("/api/conversations/:id", get(conversations::get).patch(conversations::rename).delete(conversations::delete))
        .route("/api/update", get(update::status).post(update::start))
        .route("/api/system/local-access", get(local_access::status).post(local_access::change))
        .route("/api/access", get(access::status))
        .route("/api/access/cloudflare", post(access::cloudflare))
        .route("/api/access/funnel", post(access::funnel))
        .route("/api/ai/providers", get(providers::list).post(providers::add))
        .route("/api/ai/providers/:id", axum::routing::delete(providers::remove))
        .route("/api/schedules", get(schedules::list))
        .route("/api/schedules/:id", axum::routing::delete(schedules::delete))
        .route("/api/ai/speaker", get(speaker::status).put(speaker::configure))
        .route("/api/ai/speaker/test", post(speaker::test_output))
        .route("/api/ai/voice", get(gemini::voice_status).post(gemini::voice))
        .route("/api/ai/stream", post(gemini::stream))
        .route("/api/ai/models", get(gemini::models))
        .route("/api/ai/search", post(gemini::search))
        .route("/api/ai/image-models", get(images::models))
        .route("/api/ai/images", post(images::generate))
        .route("/api/ai/images/:id", get(images::get))
        .route("/api/gmail/drafts", get(gmail::list))
        .route("/api/gmail/drafts/:id", post(gmail::send).delete(gmail::discard))
        .route("/api/notifications", get(notify::list).delete(notify::clear))
        .route("/api/notifications/read", post(notify::read_all))
        .route("/api/todos", get(todos::list).post(todos::add).delete(todos::clear_done))
        .route("/api/todos/:id", axum::routing::patch(todos::update).delete(todos::remove))
        .route("/api/power/schedule", get(extra::schedule_status).post(extra::schedule).delete(extra::schedule_cancel))
        .route("/api/password", post(extra::change_password))
        .route("/api/agents", get(agents::list).post(agents::spawn))
        .route("/api/agents/:id", get(agents::get).delete(agents::cancel))
        .route("/ws/terminal", get(terminal::ws))
        .route("/ws/vnc", get(vnc::ws))
        .route("/ws/live", get(live::ws))
        .route_layer(middleware::from_fn_with_state(state.clone(), auth::require));

    let web = ServeDir::new(&config.web_dir)
        .append_index_html_on_directories(true)
        .fallback(ServeFile::new(format!("{}/index.html", config.web_dir)));

    let app = Router::new()
        .route("/api/login", post(auth::login))
        .route("/api/password/reset", post(extra::reset_password))
        .route("/api/logout", post(auth::logout))
        .route("/api/health", get(|| async { "ok" }))
        .merge(protected)
        .fallback_service(web)
        .layer(CompressionLayer::new().compress_when(DefaultPredicate::new().and(NotForContentType::const_new("application/octet-stream"))))
        .with_state(state);

    tracing::info!(address = %listener.local_addr()?, "Home Server listening");
    let (stopping, mut signal) = tokio::sync::oneshot::channel();
    let speaker_shutdown = speaker.clone();
    let server = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(async move {
            let restart = tokio::select! {
                biased;
                _ = shutdown_signal() => false,
                requested = restart_requested.wait_for(|pending| *pending), if supervised => requested.is_ok(),
            };
            speaker_shutdown.shutdown();
            let _ = stopping.send(restart);
        });
    let server_future = std::future::IntoFuture::into_future(server);
    tokio::pin!(server_future);
    let restart = tokio::select! {
        biased;
        reason = &mut signal => {
            let restart = reason.unwrap_or(false);
            if restart {
                tracing::info!("Restarting Home Server to apply the listening address");
            } else {
                tracing::info!("Stopping Home Server");
            }
            if let Ok(result) = tokio::time::timeout(Duration::from_secs(12), &mut server_future).await {
                result?;
            }
            restart
        }
        result = &mut server_future => {
            result?;
            signal.try_recv().unwrap_or(false)
        }
    };
    speaker.shutdown();
    let _ = tokio::time::timeout(Duration::from_secs(4), speaker_task).await;
    // Earlier installations restart on any failure. Updated units classify this
    // exit as successful and still restart explicitly.
    Ok(if restart { ExitCode::from(75) } else { ExitCode::SUCCESS })
}

async fn shutdown_signal() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        if let Ok(mut terminate) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            tokio::select! {
                _ = interrupt => {},
                _ = terminate.recv() => {},
            }
            return;
        }
    }
    let _ = interrupt.await;
}

fn data_dir() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_else(|| "/tmp".into()))
        .join(".local/share/home-server")
}

async fn write_state(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt;
    let parent = path.parent().expect("app state has a parent directory");
    tokio::fs::create_dir_all(parent).await?;
    let tmp = parent.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let result = async {
        let mut file = tokio::fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(&tmp).await?;
        file.write_all(bytes).await?;
        file.sync_all().await?;
        tokio::fs::rename(&tmp, path).await
    }.await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&tmp).await;
    }
    result
}
