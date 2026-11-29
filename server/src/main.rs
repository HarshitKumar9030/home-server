mod access;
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
mod notify;
mod memory;
mod providers;
mod schedules;
mod todos;
mod stats;
mod terminal;
mod tools;
mod vnc;

use axum::{
    middleware,
    routing::{get, post},
    Router,
};
use std::{net::SocketAddr, sync::Arc};
use tower_http::{compression::CompressionLayer, services::ServeDir, services::ServeFile};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub agents: agents::Registry,
    pub sys: Arc<tokio::sync::Mutex<sysinfo::System>>,
    pub history: history::Shared,
    pub notes: notify::Shared,
    pub password: Arc<tokio::sync::RwLock<String>>,
}

pub struct Config {
    pub password: String,
    pub session_secret: String,
    pub gemini_key: String,
    pub gemini_model: String,
    pub vnc_addr: String,
    pub web_dir: String,
    pub nas_root: String,
    pub bind: String,
}

impl Config {
    fn from_env() -> Self {
        let get = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.to_string());
        let password = get("HS_PASSWORD", "");
        if password.is_empty() {
            tracing::warn!("HS_PASSWORD is not set; refusing all logins until it is");
        }
        Self {
            session_secret: get("HS_SECRET", &auth::random_token()),
            password,
            gemini_key: get("GEMINI_API_KEY", ""),
            gemini_model: get("GEMINI_MODEL", "gemini-3.8-flash"),
            vnc_addr: get("HS_VNC_ADDR", "127.0.0.1:5901"),
            web_dir: get("HS_WEB_DIR", "../web/out"),
            nas_root: get("HS_NAS_ROOT", "/srv/nas"),
            bind: get("HS_BIND", "127.0.0.1:8080"),
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()))
        .init();

    let config = Arc::new(Config::from_env());
    let state = AppState {
        config: config.clone(),
        agents: agents::Registry::default(),
        sys: Arc::new(tokio::sync::Mutex::new(sysinfo::System::new_all())),
        history: Default::default(),
        notes: notify::load(),
        password: Arc::new(tokio::sync::RwLock::new(config.password.clone())),
    };
    notify::spawn_watch(state.clone());
    history::spawn(state.clone());
    browsers::spawn_keeper(state.clone());

    let protected = Router::new()
        .route("/api/stats", get(stats::stats))
        .route("/api/processes", get(stats::processes))
        .route("/api/services", get(stats::services))
        .route("/api/services/:name/:action", post(stats::service_action))
        .route("/api/history", get(history::get))
        .route("/api/nas", get(files::nas))
        .route("/api/files", get(files::list).post(files::op))
        .route("/api/files/download", get(files::download))
        .route("/api/files/upload", post(files::upload).layer(axum::extract::DefaultBodyLimit::disable()))
        .route("/api/docker", get(extra::containers))
        .route("/api/docker/:id/logs", get(extra::container_logs))
        .route("/api/docker/:id/:action", post(extra::container_action))
        .route("/api/logs", get(extra::logs))
        .route("/api/network", get(extra::network))
        .route("/api/updates", get(extra::updates))
        .route("/api/power/:action", post(extra::power))
        .route("/api/apps", get(apps::list))
        .route("/api/apps/minecraft/command", post(apps::mc_command))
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
        .route("/api/access", get(access::status))
        .route("/api/access/cloudflare", post(access::cloudflare))
        .route("/api/access/funnel", post(access::funnel))
        .route("/api/ai/providers", get(providers::list).post(providers::add))
        .route("/api/ai/providers/:id", axum::routing::delete(providers::remove))
        .route("/api/schedules", get(schedules::list))
        .route("/api/schedules/:id", axum::routing::delete(schedules::delete))
        .route("/api/ai/stream", post(gemini::stream))
        .route("/api/ai/models", get(gemini::models))
        .route("/api/ai/search", post(gemini::search))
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
        .route_layer(middleware::from_fn_with_state(state.clone(), auth::require));

    let web = ServeDir::new(&config.web_dir)
        .append_index_html_on_directories(true)
        .fallback(ServeFile::new(format!("{}/index.html", config.web_dir)));

    let app = Router::new()
        .route("/api/login", post(auth::login))
        .route("/api/logout", post(auth::logout))
        .route("/api/health", get(|| async { "ok" }))
        .merge(protected)
        .fallback_service(web)
        .layer(CompressionLayer::new())
        .with_state(state);

    let addr: SocketAddr = config.bind.parse()?;
    tracing::info!("Home Server listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
