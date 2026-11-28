//! One-click apps: a small catalog of Docker Compose templates (Minecraft, Jellyfin, ...).
//! Each install writes ~/home-server-apps/<id>/compose.yml from the template and the user's
//! options, then runs `docker compose up -d`. Data lives in ./data next to it and survives
//! stop, update and uninstall (uninstall only removes the containers).

use axum::{extract::Path, http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, path::PathBuf};

type ApiErr = (StatusCode, String);
fn ise(e: impl ToString) -> ApiErr { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }

struct Opt { key: &'static str, label: &'static str, default: &'static str, choices: &'static [&'static str] }
struct App {
    id: &'static str, name: &'static str, category: &'static str, about: &'static str,
    port: u16, web: bool, opts: &'static [Opt], compose: &'static str,
}

const fn o(key: &'static str, label: &'static str, default: &'static str) -> Opt { Opt { key, label, default, choices: &[] } }

const CATALOG: &[App] = &[
    App { id: "minecraft", name: "Minecraft server", category: "Games", port: 25565, web: false,
        about: "Java Edition server (Paper by default). Friends join over Tailscale, or with a playit.gg tunnel.",
        opts: &[
            Opt { key: "TYPE", label: "Server type", default: "PAPER", choices: &["PAPER", "VANILLA", "FABRIC", "FORGE", "PURPUR"] },
            o("VERSION", "Version", "LATEST"),
            Opt { key: "MEMORY", label: "Memory", default: "4G", choices: &["2G", "3G", "4G", "6G", "8G"] },
            Opt { key: "MODE", label: "Game mode", default: "survival", choices: &["survival", "creative", "adventure"] },
            Opt { key: "DIFFICULTY", label: "Difficulty", default: "normal", choices: &["peaceful", "easy", "normal", "hard"] },
            o("MOTD", "Message of the day", "A Home Server world"),
            o("OPS", "Operators (usernames)", ""),
        ],
        compose: r#"services:
  mc:
    image: itzg/minecraft-server:latest
    restart: unless-stopped
    tty: true
    stdin_open: true
    ports: ["25565:25565"]
    environment:
      EULA: "TRUE"
      TYPE: "{{TYPE}}"
      VERSION: "{{VERSION}}"
      MEMORY: "{{MEMORY}}"
      MODE: "{{MODE}}"
      DIFFICULTY: "{{DIFFICULTY}}"
      MOTD: "{{MOTD}}"
      OPS: "{{OPS}}"
    volumes: ["./data:/data"]
"# },
    App { id: "minecraft-bedrock", name: "Minecraft Bedrock", category: "Games", port: 19132, web: false,
        about: "Bedrock server for phones, consoles and Windows.",
        opts: &[o("SERVER_NAME", "Server name", "Home Server"), Opt { key: "GAMEMODE", label: "Game mode", default: "survival", choices: &["survival", "creative"] }],
        compose: r#"services:
  bedrock:
    image: itzg/minecraft-bedrock-server:latest
    restart: unless-stopped
    ports: ["19132:19132/udp"]
    environment: { EULA: "TRUE", SERVER_NAME: "{{SERVER_NAME}}", GAMEMODE: "{{GAMEMODE}}" }
    volumes: ["./data:/data"]
"# },
    App { id: "jellyfin", name: "Jellyfin", category: "Media", port: 8096, web: true,
        about: "Stream your movies, shows and music from the NAS to any device.",
        opts: &[o("MEDIA", "Media folder", "/srv/nas/Media")],
        compose: r#"services:
  jellyfin:
    image: jellyfin/jellyfin:latest
    restart: unless-stopped
    ports: ["8096:8096"]
    volumes: ["./data/config:/config", "./data/cache:/cache", "{{MEDIA}}:/media:ro"]
    devices: ["/dev/dri:/dev/dri"]
"# },
    App { id: "nextcloud", name: "Nextcloud", category: "Files", port: 8081, web: true,
        about: "Your own cloud drive, calendar and contacts.",
        opts: &[],
        compose: r#"services:
  nextcloud:
    image: nextcloud:latest
    restart: unless-stopped
    ports: ["8081:80"]
    volumes: ["./data:/var/www/html"]
"# },
    App { id: "immich", name: "Immich", category: "Photos", port: 2283, web: true,
        about: "Google Photos-style backup for your phone's photos and videos.",
        opts: &[o("UPLOAD", "Photo library folder", "/srv/nas/Photos")],
        compose: r#"services:
  immich-server:
    image: ghcr.io/immich-app/immich-server:release
    restart: unless-stopped
    ports: ["2283:2283"]
    volumes: ["{{UPLOAD}}:/usr/src/app/upload", "/etc/localtime:/etc/localtime:ro"]
    environment: { DB_PASSWORD: postgres, DB_USERNAME: postgres, DB_DATABASE_NAME: immich, DB_HOSTNAME: database, REDIS_HOSTNAME: redis }
    depends_on: [redis, database]
  immich-machine-learning:
    image: ghcr.io/immich-app/immich-machine-learning:release
    restart: unless-stopped
    volumes: ["./data/model-cache:/cache"]
  redis:
    image: docker.io/valkey/valkey:8-bookworm
    restart: unless-stopped
  database:
    image: ghcr.io/immich-app/postgres:14-vectorchord0.4.3-pgvectors0.2.0
    restart: unless-stopped
    environment: { POSTGRES_PASSWORD: postgres, POSTGRES_USER: postgres, POSTGRES_DB: immich, POSTGRES_INITDB_ARGS: "--data-checksums" }
    volumes: ["./data/postgres:/var/lib/postgresql/data"]
"# },
    App { id: "vaultwarden", name: "Vaultwarden", category: "Security", port: 8082, web: true,
        about: "A Bitwarden-compatible password manager server. Use it over Tailscale HTTPS.",
        opts: &[],
        compose: r#"services:
  vaultwarden:
    image: vaultwarden/server:latest
    restart: unless-stopped
    ports: ["8082:80"]
    volumes: ["./data:/data"]
"# },
    App { id: "uptime-kuma", name: "Uptime Kuma", category: "Monitoring", port: 3001, web: true,
        about: "Watch your sites and services and get alerts when they go down.",
        opts: &[],
        compose: r#"services:
  kuma:
    image: louislam/uptime-kuma:1
    restart: unless-stopped
    ports: ["3001:3001"]
    volumes: ["./data:/app/data"]
"# },
    App { id: "adguard", name: "AdGuard Home", category: "Network", port: 3000, web: true,
        about: "Network-wide ad and tracker blocking DNS. Point your devices' DNS at the server.",
        opts: &[],
        compose: r#"services:
  adguard:
    image: adguard/adguardhome:latest
    restart: unless-stopped
    ports: ["53:53/tcp", "53:53/udp", "3000:3000"]
    volumes: ["./data/work:/opt/adguardhome/work", "./data/conf:/opt/adguardhome/conf"]
"# },
    App { id: "home-assistant", name: "Home Assistant", category: "Smart home", port: 8123, web: true,
        about: "Automate lights, plugs and sensors from one place.",
        opts: &[],
        compose: r#"services:
  homeassistant:
    image: ghcr.io/home-assistant/home-assistant:stable
    restart: unless-stopped
    network_mode: host
    volumes: ["./data:/config", "/etc/localtime:/etc/localtime:ro"]
"# },
    App { id: "code-server", name: "VS Code (code-server)", category: "Dev", port: 8443, web: true,
        about: "VS Code in the browser, editing files on the server.",
        opts: &[o("PASSWORD", "Password", "change-me"), o("WORKSPACE", "Folder to open", "/srv/nas")],
        compose: r#"services:
  code:
    image: lscr.io/linuxserver/code-server:latest
    restart: unless-stopped
    ports: ["8443:8443"]
    environment: { PASSWORD: "{{PASSWORD}}", DEFAULT_WORKSPACE: /workspace }
    volumes: ["./data:/config", "{{WORKSPACE}}:/workspace"]
"# },
    App { id: "qbittorrent", name: "qBittorrent", category: "Downloads", port: 8085, web: true,
        about: "Torrent client with a web UI, saving straight to the NAS.",
        opts: &[o("DOWNLOADS", "Download folder", "/srv/nas/Media/Downloads")],
        compose: r#"services:
  qbittorrent:
    image: lscr.io/linuxserver/qbittorrent:latest
    restart: unless-stopped
    ports: ["8085:8085", "6881:6881", "6881:6881/udp"]
    environment: { WEBUI_PORT: "8085" }
    volumes: ["./data:/config", "{{DOWNLOADS}}:/downloads"]
"# },
    App { id: "syncthing", name: "Syncthing", category: "Files", port: 8384, web: true,
        about: "Keep folders in sync between your laptop, phone and the server.",
        opts: &[],
        compose: r#"services:
  syncthing:
    image: syncthing/syncthing:latest
    restart: unless-stopped
    ports: ["8384:8384", "22000:22000/tcp", "22000:22000/udp"]
    volumes: ["./data:/var/syncthing", "/srv/nas:/srv/nas"]
"# },
];

fn root() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/tmp".into())).join("home-server-apps")
}

async fn compose(id: &str, args: &[&str]) -> Result<String, ApiErr> {
    let dir = root().join(id);
    let o = tokio::process::Command::new("docker").arg("compose").args(["-p", &format!("hs-{id}")]).args(args)
        .current_dir(&dir).output().await.map_err(ise)?;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).into()) }
    else { Err(ise(String::from_utf8_lossy(&o.stderr).trim().to_string())) }
}

pub async fn list() -> Json<Value> {
    let ps = crate::extra::sh("docker", &["ps", "-a", "--format", "{{.Label \"com.docker.compose.project\"}}|{{.State}}"]).await;
    let ip = crate::extra::sh("hostname", &["-I"]).await;
    let apps: Vec<Value> = CATALOG.iter().map(|a| {
        let project = format!("hs-{}", a.id);
        let states: Vec<&str> = ps.lines().filter_map(|l| l.split_once('|')).filter(|(p, _)| *p == project).map(|(_, s)| s).collect();
        let installed = root().join(a.id).join("compose.yml").exists();
        json!({
            "id": a.id, "name": a.name, "category": a.category, "about": a.about, "port": a.port, "web": a.web,
            "installed": installed,
            "running": !states.is_empty() && states.iter().all(|s| *s == "running"),
            "options": a.opts.iter().map(|o| json!({ "key": o.key, "label": o.label, "default": o.default, "choices": o.choices })).collect::<Vec<_>>(),
        })
    }).collect();
    let mut apps = apps;
    for c in custom_load().await {
        let project = format!("hs-{}", c.id);
        let states: Vec<&str> = ps.lines().filter_map(|l| l.split_once('|')).filter(|(p, _)| *p == project).map(|(_, s)| s).collect();
        apps.push(json!({
            "id": c.id, "name": c.name, "category": c.category, "about": c.about, "port": c.port, "web": c.web,
            "installed": root().join(&c.id).join("compose.yml").exists(),
            "running": !states.is_empty() && states.iter().all(|s| *s == "running"),
            "options": [], "custom": true,
        }));
    }
    Json(json!({ "apps": apps, "lan_ip": ip.split_whitespace().next(),
        "docker": !crate::extra::sh("which", &["docker"]).await.trim().is_empty() }))
}

#[derive(Deserialize)]
pub struct Install { #[serde(default)] options: HashMap<String, String> }

pub async fn install(axum::extract::State(st): axum::extract::State<crate::AppState>, Path(id): Path<String>, Json(r): Json<Install>) -> Result<String, ApiErr> {
    let Some(app) = CATALOG.iter().find(|a| a.id == id) else {
        let c = custom_load().await.into_iter().find(|c| c.id == id).ok_or((StatusCode::NOT_FOUND, "unknown app".into()))?;
        return start_custom(&st, &c).await;
    };
    let mut yml = app.compose.to_string();
    for o in app.opts {
        let v = r.options.get(o.key).map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(o.default);
        // Values land inside quoted YAML or a volume path: refuse anything that could break out.
        if v.chars().any(|c| matches!(c, '"' | '\n' | '\r' | '\\' | '{' | '}' | '`' | '$')) {
            return Err((StatusCode::BAD_REQUEST, format!("{} has characters that aren't allowed", o.label)));
        }
        if !o.choices.is_empty() && !o.choices.contains(&v) {
            return Err((StatusCode::BAD_REQUEST, format!("{} must be one of {:?}", o.label, o.choices)));
        }
        yml = yml.replace(&format!("{{{{{}}}}}", o.key), v);
    }
    let dir = root().join(&id);
    tokio::fs::create_dir_all(dir.join("data")).await.map_err(ise)?;
    tokio::fs::write(dir.join("compose.yml"), yml).await.map_err(ise)?;
    let out = compose(&id, &["-f", "compose.yml", "up", "-d", "--pull", "missing"]).await;
    match &out {
        Ok(_) => crate::notify::push(&st, "success", format!("{} is running", app.name), format!("Installed on port {}.", app.port)).await,
        Err(e) => crate::notify::push(&st, "error", format!("{} failed to install", app.name), e.1.chars().take(200).collect::<String>()).await,
    }
    out
}

pub async fn action(Path((id, action)): Path<(String, String)>) -> Result<String, ApiErr> {
    if !CATALOG.iter().any(|a| a.id == id) && !custom_load().await.iter().any(|c| c.id == id) { return Err((StatusCode::NOT_FOUND, "unknown app".into())); }
    match action.as_str() {
        "start" => compose(&id, &["-f", "compose.yml", "up", "-d"]).await,
        "stop" => compose(&id, &["-f", "compose.yml", "stop"]).await,
        "restart" => compose(&id, &["-f", "compose.yml", "restart"]).await,
        "update" => { compose(&id, &["-f", "compose.yml", "pull"]).await?; compose(&id, &["-f", "compose.yml", "up", "-d"]).await }
        "logs" => compose(&id, &["-f", "compose.yml", "logs", "--tail", "300", "--no-color"]).await,
        // Removes containers only; ./data stays so a reinstall picks up where it left off.
        "uninstall" => {
            compose(&id, &["-f", "compose.yml", "down"]).await?;
            tokio::fs::remove_file(root().join(&id).join("compose.yml")).await.map_err(ise)?;
            Ok("removed (data kept)".into())
        }
        _ => Err((StatusCode::BAD_REQUEST, "bad action".into())),
    }
}

/// Minecraft console: send a command to the running server (whitelist, op, say ...).
#[derive(Deserialize)]
pub struct Cmd { command: String }

pub async fn mc_command(Json(c): Json<Cmd>) -> Result<String, ApiErr> {
    if c.command.len() > 200 || c.command.contains('\n') { return Err((StatusCode::BAD_REQUEST, "bad command".into())); }
    compose("minecraft", &["-f", "compose.yml", "exec", "-T", "mc", "rcon-cli", &c.command]).await
}

// ---------------- Custom apps the assistant (or owner) defines ----------------

#[derive(serde::Serialize, Deserialize, Clone)]
pub struct CustomApp { id: String, name: String, category: String, about: String, port: u16, web: bool, compose: String }

fn custom_path() -> PathBuf { root().join("custom.json") }

async fn custom_load() -> Vec<CustomApp> {
    tokio::fs::read(custom_path()).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

async fn start_custom(st: &crate::AppState, c: &CustomApp) -> Result<String, ApiErr> {
    let dir = root().join(&c.id);
    tokio::fs::create_dir_all(dir.join("data")).await.map_err(ise)?;
    tokio::fs::write(dir.join("compose.yml"), &c.compose).await.map_err(ise)?;
    let out = compose(&c.id, &["-f", "compose.yml", "up", "-d", "--pull", "missing"]).await;
    match &out {
        Ok(_) => crate::notify::push(st, "success", format!("{} is running", c.name), format!("Port {}.", c.port)).await,
        Err(e) => crate::notify::push(st, "error", format!("{} failed to start", c.name), e.1.chars().take(200).collect::<String>()).await,
    }
    out
}

/// Tool: register a compose-defined app on the Apps page and start it.
pub async fn add_custom(st: &crate::AppState, a: &Value) -> Value {
    let id = a["id"].as_str().unwrap_or("").to_lowercase();
    if id.is_empty() || id.len() > 40 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return json!({ "error": "id must be a lowercase slug" }); }
    if CATALOG.iter().any(|c| c.id == id) { return json!({ "error": "that id belongs to a built-in app; install it instead" }); }
    let compose_yml = a["compose"].as_str().unwrap_or("").to_string();
    if !compose_yml.contains("services:") { return json!({ "error": "compose must be a full compose.yml with services:" }); }
    let c = CustomApp {
        id: id.clone(), name: a["name"].as_str().unwrap_or(&id).to_string(),
        category: a["category"].as_str().unwrap_or("Custom").to_string(), about: a["about"].as_str().unwrap_or("").to_string(),
        port: a["port"].as_u64().unwrap_or(0) as u16, web: a["web"].as_bool().unwrap_or(true), compose: compose_yml,
    };
    let mut all = custom_load().await;
    all.retain(|x| x.id != id);
    all.push(c.clone());
    if let Err(e) = tokio::fs::create_dir_all(root()).await { return json!({ "error": e.to_string() }); }
    if let Err(e) = tokio::fs::write(custom_path(), serde_json::to_vec_pretty(&all).unwrap_or_default()).await { return json!({ "error": e.to_string() }); }
    match start_custom(st, &c).await {
        Ok(out) => json!({ "ok": true, "id": id, "output": out }),
        Err(e) => json!({ "registered": true, "start_error": e.1 }),
    }
}
