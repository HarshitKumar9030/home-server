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
            o("HOST_PORT", "Host TCP port", "25565"),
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
    stop_grace_period: 60s
    tty: true
    stdin_open: true
    ports: ["{{HOST_PORT}}:25565/tcp"]
    environment:
      EULA: "TRUE"
      SERVER_PORT: "25565"
      SERVER_IP: ""
      ENABLE_STATUS: "true"
      ENABLE_RCON: "true"
      RCON_PORT: "25575"
      CREATE_CONSOLE_IN_PIPE: "true"
      OVERRIDE_SERVER_PROPERTIES: "true"
      SKIP_SERVER_PROPERTIES: "false"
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
        opts: &[o("HOST_PORT", "Host UDP port", "19132"), o("SERVER_NAME", "Server name", "Home Server"), Opt { key: "GAMEMODE", label: "Game mode", default: "survival", choices: &["survival", "creative"] }],
        compose: r#"services:
  bedrock:
    image: itzg/minecraft-bedrock-server:latest
    restart: unless-stopped
    stop_grace_period: 60s
    ports: ["{{HOST_PORT}}:19132/udp"]
    environment: { EULA: "TRUE", SERVER_PORT: "19132", SERVER_NAME: "{{SERVER_NAME}}", GAMEMODE: "{{GAMEMODE}}" }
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
        opts: &[o("PASSWORD", "Password", ""), o("WORKSPACE", "Folder to open", "/srv/nas")],
        compose: r#"services:
  code:
    image: lscr.io/linuxserver/code-server:latest
    restart: unless-stopped
    ports: ["8443:8443"]
    environment: { PASSWORD: {{PASSWORD}}, DEFAULT_WORKSPACE: /workspace }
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
        .current_dir(&dir).kill_on_drop(true).output().await.map_err(ise)?;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).into()) }
    else { Err(ise(String::from_utf8_lossy(&o.stderr).trim().to_string())) }
}

pub async fn list() -> Json<Value> {
    let ps = crate::extra::sh("docker", &["ps", "-a", "--format", "{{.Label \"com.docker.compose.project\"}}|{{.State}}"]).await;
    let (addresses, tailscale) = tokio::join!(crate::local_access::lan_addresses(), crate::extra::sh("tailscale", &["ip", "-4"]));
    let tailscale = tailscale.trim().parse::<std::net::Ipv4Addr>().ok();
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
    Json(json!({ "apps": apps, "lan_ip": addresses.first(), "tailscale_ip": tailscale,
        "docker": !crate::extra::sh("which", &["docker"]).await.trim().is_empty() }))
}

#[derive(Deserialize)]
pub struct Install { #[serde(default)] options: HashMap<String, String> }

pub async fn install(axum::extract::State(st): axum::extract::State<crate::AppState>, Path(id): Path<String>, Json(r): Json<Install>) -> Result<String, ApiErr> {
    let Some(app) = CATALOG.iter().find(|a| a.id == id) else {
        let c = custom_load().await.into_iter().find(|c| c.id == id).ok_or((StatusCode::NOT_FOUND, "unknown app".into()))?;
        return start_custom(&st, &c).await;
    };
    let _guard = CONFIGURE.lock().await;
    let mut yml = app.compose.to_string();
    for o in app.opts {
        if o.key == "PASSWORD" {
            yml = yml.replace("{{PASSWORD}}", &password_scalar(r.options.get(o.key).map(String::as_str).unwrap_or(""))?);
            continue;
        }
        let v = r.options.get(o.key).map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(o.default);
        // Values land inside quoted YAML or a volume path: refuse anything that could break out.
        if v.chars().any(|c| matches!(c, '"' | '\n' | '\r' | '\\' | '{' | '}' | '`' | '$')) {
            return Err((StatusCode::BAD_REQUEST, format!("{} has characters that aren't allowed", o.label)));
        }
        if o.key == "HOST_PORT" { parse_host_port(v)?; }
        if !o.choices.is_empty() && !o.choices.contains(&v) {
            return Err((StatusCode::BAD_REQUEST, format!("{} must be one of {:?}", o.label, o.choices)));
        }
        yml = yml.replace(&format!("{{{{{}}}}}", o.key), v);
    }
    let dir = root().join(&id);
    tokio::fs::create_dir_all(dir.join("data")).await.map_err(ise)?;
    crate::write_state(&dir.join("compose.yml"), yml.as_bytes()).await.map_err(ise)?;
    let out = compose(&id, &["-f", "compose.yml", "up", "-d", "--pull", "missing"]).await
        .map_err(|error| if id == "code-server" { (error.0, "Could not start code-server. Check the Docker service and the app logs.".into()) } else { error });
    match &out {
        Ok(_) => crate::notify::push(&st, "success", format!("{} is running", app.name), format!("Installed on port {}.", app.port)).await,
        Err(e) => crate::notify::push(&st, "error", format!("{} failed to install", app.name), e.1.chars().take(200).collect::<String>()).await,
    }
    out
}

fn password_scalar(value: &str) -> Result<String, ApiErr> {
    if value.trim() != value || value.chars().count() < 10 || value.len() > 1024 || value.chars().any(char::is_control) {
        return Err((StatusCode::BAD_REQUEST, "Use at least 10 characters, without surrounding spaces or control characters.".into()));
    }
    // JSON strings are valid YAML double-quoted scalars. Compose also interpolates dollars.
    serde_json::to_string(&value.replace('$', "$$")).map_err(ise)
}

fn parse_host_port(value: &str) -> Result<u16, ApiErr> {
    value.parse::<u16>().ok().filter(|port| *port > 0)
        .ok_or((StatusCode::BAD_REQUEST, "Enter a host port from 1 to 65535.".into()))
}

fn game_ports(id: &str) -> Option<(u16, &'static str)> {
    match id { "minecraft" => Some((25565, "tcp")), "minecraft-bedrock" => Some((19132, "udp")), _ => None }
}

fn configured_manifest(id: &str, current: &str, value: &str) -> Result<String, ApiErr> {
    let edited: Option<Vec<String>> = if id == "code-server" {
        let password = password_scalar(value)?;
        let prefix = "    environment: { PASSWORD: ";
        let suffix = ", DEFAULT_WORKSPACE: /workspace }";
        Some(current.lines().map(|line| {
            if line.starts_with(prefix) && line.ends_with(suffix) { format!("{prefix}{password}{suffix}") }
            else { line.to_string() }
        }).collect())
    } else if let Some((port, protocol)) = game_ports(id) {
        let host = parse_host_port(value)?;
        let prefix = "    ports: [\"";
        let suffix = format!(":{port}/{protocol}\"]");
        let legacy = format!(":{port}\"]");
        let old_port = |line: &str| line.strip_prefix(prefix)
            .and_then(|line| line.strip_suffix(&suffix).or_else(|| line.strip_suffix(&legacy)))
            .and_then(|port| port.parse::<u16>().ok());
        if !current.lines().any(|line| old_port(line).is_some()) {
            return Err((StatusCode::CONFLICT, "The game port is no longer managed by Home Server.".into()));
        }
        Some(current.lines().map(|line| {
            if old_port(line).is_some() { format!("{prefix}{host}{suffix}") }
            else { line.to_string() }
        }).collect())
    } else { None };
    let updated = edited.map(|lines| {
        let mut manifest = format!("{}\n", lines.join("\n"));
        if id == "minecraft" && !manifest.contains("      ENABLE_RCON:") {
            manifest = manifest.replacen("      EULA: \"TRUE\"\n", "      EULA: \"TRUE\"\n      ENABLE_RCON: \"true\"\n", 1);
        }
        manifest
    });
    updated.filter(|next| next.trim_end() != current.trim_end())
        .ok_or((StatusCode::CONFLICT, "The setting is unchanged or this Compose file is no longer managed by Home Server.".into()))
}

#[derive(Deserialize)]
pub struct Configure { value: String }

static CONFIGURE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub async fn configure(Path(id): Path<String>, Json(req): Json<Configure>) -> Result<&'static str, ApiErr> {
    known_app(&id).await?;
    let _guard = CONFIGURE.lock().await;
    let path = root().join(&id).join("compose.yml");
    let current = tokio::fs::read_to_string(&path).await.map_err(ise)?;
    let updated = configured_manifest(&id, &current, &req.value)?;
    apply_manifest(&id, &path, &current, &updated).await?;
    Ok("Settings applied")
}

async fn apply_manifest(id: &str, path: &std::path::Path, current: &str, updated: &str) -> Result<String, ApiErr> {
    crate::write_state(path, updated.as_bytes()).await.map_err(ise)?;
    let result = compose(id, &["-f", "compose.yml", "up", "-d", "--pull", "missing"]).await;
    if let Err(error) = result {
        crate::write_state(path, current.as_bytes()).await.map_err(ise)?;
        let restored = compose(id, &["-f", "compose.yml", "up", "-d"]).await.is_ok();
        let status = if restored { "Previous app settings restored." } else { "Previous settings saved. Check the app logs and start it again." };
        let detail = if id == "code-server" { "Could not recreate code-server.".into() } else { error.1 };
        return Err((error.0, format!("{detail} {status}")));
    }
    result
}

const JAVA_SERVER_ENV: &[(&str, &str)] = &[
    ("SERVER_PORT", "25565"),
    ("SERVER_IP", ""),
    ("ENABLE_STATUS", "true"),
    ("ENABLE_RCON", "true"),
    ("RCON_PORT", "25575"),
    ("CREATE_CONSOLE_IN_PIPE", "true"),
    ("OVERRIDE_SERVER_PROPERTIES", "true"),
    ("SKIP_SERVER_PROPERTIES", "false"),
];

fn repair_java_server(manifest: &str) -> Option<String> {
    if !manifest.contains("\n  mc:\n    image: itzg/minecraft-server:") || !manifest.contains("\n      EULA: \"TRUE\"\n") {
        return None;
    }
    let keys: Vec<_> = JAVA_SERVER_ENV.iter().map(|(key, _)| format!("      {key}:")).collect();
    let mut lines = String::new();
    for line in manifest.lines() {
        if keys.iter().any(|prefix| line.starts_with(prefix)) { continue; }
        lines.push_str(line);
        lines.push('\n');
        if line == "      EULA: \"TRUE\"" {
            for (key, value) in JAVA_SERVER_ENV { lines.push_str(&format!("      {key}: \"{value}\"\n")); }
        }
    }
    (lines.trim_end() != manifest.trim_end()).then_some(lines)
}

pub async fn action(Path((id, action)): Path<(String, String)>) -> Result<String, ApiErr> {
    known_app(&id).await?;
    let lifecycle = |verb| {
        let mut args = vec!["-f", "compose.yml", verb];
        if game(&id).is_some() { args.extend(["--timeout", "60"]); }
        args
    };
    if id == "minecraft" && matches!(action.as_str(), "start" | "restart" | "update") {
        let _guard = CONFIGURE.lock().await;
        if action == "update" { compose(&id, &["-f", "compose.yml", "pull"]).await?; }
        let path = root().join(&id).join("compose.yml");
        let manifest = tokio::fs::read_to_string(&path).await.map_err(ise)?;
        if let Some(updated) = repair_java_server(&manifest) {
            return apply_manifest(&id, &path, &manifest, &updated).await;
        }
        let args = if action == "restart" { lifecycle("restart") } else { vec!["-f", "compose.yml", "up", "-d"] };
        return compose(&id, &args).await;
    }
    match action.as_str() {
        "start" => compose(&id, &["-f", "compose.yml", "up", "-d"]).await,
        "stop" | "restart" => compose(&id, &lifecycle(action.as_str())).await,
        "update" => { compose(&id, &["-f", "compose.yml", "pull"]).await?; compose(&id, &["-f", "compose.yml", "up", "-d"]).await }
        "logs" => compose(&id, &["-f", "compose.yml", "logs", "--tail", "300", "--no-color"]).await,
        // Removes containers only; ./data stays so a reinstall picks up where it left off.
        "uninstall" => {
            compose(&id, &lifecycle("down")).await?;
            tokio::fs::remove_file(root().join(&id).join("compose.yml")).await.map_err(ise)?;
            Ok("removed (data kept)".into())
        }
        _ => Err((StatusCode::BAD_REQUEST, "bad action".into())),
    }
}

async fn known_app(id: &str) -> Result<(), ApiErr> {
    if CATALOG.iter().any(|app| app.id == id) || custom_load().await.iter().any(|app| app.id == id) {
        Ok(())
    } else {
        Err((StatusCode::NOT_FOUND, "Unknown app.".into()))
    }
}

fn game(id: &str) -> Option<(&'static str, &'static str)> {
    match id {
        "minecraft" => Some(("mc", "rcon-cli")),
        "minecraft-bedrock" => Some(("bedrock", "send-command")),
        _ => None,
    }
}

async fn game_command(id: &str, command: &str) -> Result<String, ApiErr> {
    let (service, client) = game(id).ok_or((StatusCode::BAD_REQUEST, "No Minecraft console for this app.".into()))?;
    let command = command.trim().trim_start_matches('/').trim();
    if command.is_empty() || command.starts_with('-') || command.len() > 200 || command.chars().any(char::is_control) {
        return Err((StatusCode::BAD_REQUEST, "Enter a single console command, up to 200 bytes.".into()));
    }
    let mut args = vec!["-f", "compose.yml", "exec", "-T", service, client];
    if id == "minecraft-bedrock" {
        args.extend(command.split_ascii_whitespace());
    } else {
        args.extend(["--host", "127.0.0.1", command]);
    }
    tokio::time::timeout(std::time::Duration::from_secs(8), async {
        let result = compose(id, &args).await;
        if id != "minecraft" || !result.as_ref().err().is_some_and(|error| error.1.contains("connection refused")) {
            return result;
        }
        // A refused connection never delivered the command. Don't replay commands after a timeout.
        if command != "list" && compose(id, &["-f", "compose.yml", "exec", "-T", service, "mc-send-to-console", command]).await.is_ok() {
            return Ok("Sent through the Minecraft console. Check Logs for the result.".into());
        }
        Err((StatusCode::SERVICE_UNAVAILABLE,
            "Minecraft’s RCON listener is offline. If the server is still starting, wait for it to finish. Otherwise use Manage → Restart to repair the console settings. Check Logs if it still won’t start.".into()))
    }).await.map_err(|_| (StatusCode::GATEWAY_TIMEOUT, "Minecraft console did not respond.".into()))?
}

#[derive(Deserialize)]
pub struct Cmd { command: String }

pub async fn mc_command(Json(c): Json<Cmd>) -> Result<String, ApiErr> {
    game_command("minecraft", &c.command).await
}

pub async fn console(Path(id): Path<String>, Json(c): Json<Cmd>) -> Result<String, ApiErr> {
    game_command(&id, &c.command).await
}

fn ps_rows(raw: &str) -> Vec<Value> {
    if let Ok(rows) = serde_json::from_str::<Vec<Value>>(raw) {
        rows
    } else {
        raw.lines().filter_map(|line| serde_json::from_str(line).ok()).collect()
    }
}

fn java_players(raw: &str) -> Option<Value> {
    // Vanilla and Paper both report a count, capacity, and colon-separated names.
    let (prefix, names) = raw.trim().split_once(':')?;
    let mut numbers = prefix.split_whitespace().filter_map(|word| word.parse::<u32>().ok());
    let names: Vec<_> = names.split(',').map(str::trim).filter(|name| !name.is_empty()).collect();
    Some(json!({"online": numbers.next()?, "max": numbers.next()?, "names": names}))
}

pub async fn details(Path(id): Path<String>) -> Result<Json<Value>, ApiErr> {
    known_app(&id).await?;
    if !root().join(&id).join("compose.yml").exists() {
        return Err((StatusCode::NOT_FOUND, "Install the app to manage it.".into()));
    }
    let raw = tokio::time::timeout(std::time::Duration::from_secs(8),
        compose(&id, &["-f", "compose.yml", "ps", "-a", "--format", "json"])).await
        .map_err(|_| (StatusCode::GATEWAY_TIMEOUT, "Docker did not respond.".into()))??;
    let containers = ps_rows(&raw);
    let ids: Vec<_> = containers.iter().filter(|row| row["State"] == "running")
        .filter_map(|row| row["ID"].as_str()).filter(|id| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_hexdigit())).collect();
    let stats = async {
        if ids.is_empty() { return Vec::new(); }
        let mut args = vec!["stats", "--no-stream", "--format", "{{json .}}"];
        args.extend(ids);
        let command = tokio::process::Command::new("docker").args(args).kill_on_drop(true).output();
        match tokio::time::timeout(std::time::Duration::from_secs(5), command).await {
            Ok(Ok(output)) if output.status.success() => ps_rows(&String::from_utf8_lossy(&output.stdout)),
            _ => Vec::new(),
        }
    };
    let players = async {
        if id == "minecraft" && containers.iter().any(|row| row["Service"] == "mc" && row["State"] == "running") {
            game_command(&id, "list").await.ok().and_then(|reply| java_players(&reply))
        } else { None }
    };
    let publisher = game_ports(&id).and_then(|(target, protocol)| {
        containers.iter().filter(|row| row["State"] == "running").filter_map(|row| row["Publishers"].as_array())
            .flatten().filter_map(|row| {
                if row["TargetPort"] != target || row["Protocol"] != protocol { return None; }
                let bind: std::net::IpAddr = row["URL"].as_str()?.parse().ok()?;
                let port = u16::try_from(row["PublishedPort"].as_u64()?).ok().filter(|port| *port > 0)?;
                Some((bind, port, protocol))
            }).min_by_key(|(bind, _, _)| (bind.is_loopback(), bind.is_ipv6(), !bind.is_unspecified()))
    });
    let game_status = async {
        let Some((bind, port, "tcp")) = publisher.filter(|_| id == "minecraft") else { return None };
        let host = match bind {
            std::net::IpAddr::V4(ip) if ip.is_unspecified() => std::net::Ipv4Addr::LOCALHOST.into(),
            std::net::IpAddr::V6(ip) if ip.is_unspecified() => std::net::Ipv6Addr::LOCALHOST.into(),
            bind => bind,
        };
        Some(crate::minecraft_status::check(std::net::SocketAddr::new(host, port)).await)
    };
    let (stats, players, game_status) = tokio::join!(stats, players, game_status);
    let endpoint = publisher.map(|(bind, port, protocol)| json!({ "port": port, "protocol": protocol, "bind": bind }));
    let services: Vec<_> = containers.iter().map(|row| {
        let usage = stats.iter().find(|usage| usage["ID"].as_str()
            .is_some_and(|short| row["ID"].as_str().is_some_and(|id| id.starts_with(short))));
        json!({
            "id": row["ID"], "service": row["Service"], "name": row["Name"], "image": row["Image"],
            "state": row["State"], "status": row["Status"], "health": row["Health"],
            "cpu": usage.map(|usage| &usage["CPUPerc"]), "memory": usage.map(|usage| &usage["MemUsage"]),
        })
    }).collect();
    Ok(Json(json!({ "services": services, "players": players, "endpoint": endpoint, "game_status": game_status })))
}

#[cfg(test)]
mod dashboard_tests {
    use super::*;

    #[test]
    fn repairs_legacy_java_console_in_place() {
        let manifest = "services:\n  mc:\n    image: itzg/minecraft-server:latest\n    ports: [\"25577:25565/tcp\"]\n    environment:\n      EULA: \"TRUE\"\n      ENABLE_RCON: \"false\"\n      MEMORY: \"2G\"\n    volumes: [\"./data:/data\"]\n";
        let repaired = repair_java_server(manifest).unwrap();
        assert_eq!(repaired.matches("ENABLE_RCON:").count(), 1);
        assert!(repaired.contains("ENABLE_RCON: \"true\""));
        assert!(repaired.contains("ENABLE_STATUS: \"true\""));
        assert!(repaired.contains("SERVER_PORT: \"25565\""));
        assert!(repaired.contains("SERVER_IP: \"\""));
        assert!(repaired.contains("CREATE_CONSOLE_IN_PIPE: \"true\""));
        assert!(repaired.contains("MEMORY: \"2G\""));
        assert!(repaired.contains("25577:25565/tcp"));
        assert!(repaired.contains("./data:/data"));
        assert!(repair_java_server(&repaired).is_none());
        assert!(repair_java_server(&manifest.replace("itzg/minecraft-server", "another/image")).is_none());
    }

    #[test]
    fn configures_managed_apps_without_changing_volumes() {
        let original = "    environment: { PASSWORD: \"change-me\", DEFAULT_WORKSPACE: /workspace }\n    volumes: [\"./data:/config\", \"/mnt/my-project:/workspace\"]\n";
        let updated = configured_manifest("code-server", original, r#"correct$horse"battery"#).unwrap();
        assert!(updated.contains(r#"correct$$horse\"battery"#));
        assert!(updated.contains("/mnt/my-project:/workspace"));
        assert!(password_scalar("  leading space").is_err());
        let game = "    ports: [\"25565:25565\"]\n    volumes: [\"./data:/data\"]\n";
        assert_eq!(configured_manifest("minecraft", game, "25566").unwrap(), "    ports: [\"25566:25565/tcp\"]\n    volumes: [\"./data:/data\"]\n");
        assert!(configured_manifest("minecraft", game, "0").is_err());
    }

    #[test]
    fn parses_compose_array_and_stream_output() {
        assert_eq!(ps_rows(r#"[{"State":"running"}]"#).len(), 1);
        assert_eq!(ps_rows("{\"State\":\"running\"}\n{\"State\":\"exited\"}").len(), 2);
    }

    #[test]
    fn parses_minecraft_player_list() {
        let players = java_players("There are 2 of a max of 20 players online: Alex, Steve").unwrap();
        assert_eq!(players, json!({ "online": 2, "max": 20, "names": ["Alex", "Steve"] }));
        assert_eq!(java_players("There are 0 of a max of 20 players online:").unwrap()["names"], json!([]));
    }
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
