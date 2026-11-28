//! A fixed public address for the dashboard instead of a random quick-tunnel URL each start.
//!
//! Two ways, both outbound-only (CGNAT friendly):
//! - Custom domain: a named Cloudflare Tunnel. Create it in Cloudflare Zero Trust, add a public
//!   hostname (dash.example.com -> http://localhost:8080), paste the tunnel token here. The token
//!   installs cloudflared as a system service, so the same domain comes back after every reboot.
//! - No domain: Tailscale Funnel publishes https://<machine>.<tailnet>.ts.net, which never changes.

use axum::{http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};

type ApiErr = (StatusCode, String);

async fn run(cmd: &str, args: &[&str]) -> (bool, String) {
    match tokio::process::Command::new(cmd).args(args).output().await {
        Ok(o) => (o.status.success(), format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)).trim().to_string()),
        Err(e) => (false, e.to_string()),
    }
}

/// Hostnames from a cloudflared config file's ingress rules (locally managed tunnels).
fn config_hosts() -> Vec<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    [format!("{home}/.cloudflared/config.yml"), "/etc/cloudflared/config.yml".into()].iter()
        .filter_map(|p| std::fs::read_to_string(p).ok())
        .flat_map(|s| s.lines().filter_map(|l| l.trim().strip_prefix("- hostname:").or(l.trim().strip_prefix("hostname:")).map(|h| h.trim().to_string())).collect::<Vec<_>>())
        .filter(|h| !h.is_empty())
        .collect()
}

pub async fn status() -> Json<Value> {
    let installed = !crate::extra::sh("which", &["cloudflared"]).await.trim().is_empty();
    let active = crate::extra::sh("systemctl", &["is-active", "cloudflared"]).await.trim() == "active";
    let mut domains: Vec<String> = config_hosts();
    if let Ok(u) = std::env::var("HS_PUBLIC_URL") {
        let h = u.trim_start_matches("https://").trim_start_matches("http://").trim_end_matches('/').to_string();
        if !h.is_empty() && !domains.contains(&h) { domains.insert(0, h); }
    }

    let ts: Value = serde_json::from_str(&crate::extra::sh("tailscale", &["status", "--json"]).await).unwrap_or(Value::Null);
    let ts_name = ts["Self"]["DNSName"].as_str().map(|s| s.trim_end_matches('.').to_string()).filter(|s| !s.is_empty());
    let funnel = crate::extra::sh("tailscale", &["funnel", "status"]).await;
    let funnel_on = funnel.contains("Funnel on") || funnel.contains("(Funnel on)");

    Json(json!({
        "cloudflare": { "installed": installed, "active": active, "domains": domains },
        "tailscale": { "running": ts["BackendState"] == "Running", "name": ts_name, "funnel": funnel_on },
    }))
}

#[derive(Deserialize)]
pub struct CfToken { token: String, #[serde(default)] domain: String }

/// Installs cloudflared as a service bound to a named tunnel token (stable custom domain).
pub async fn cloudflare(Json(r): Json<CfToken>) -> Result<Json<Value>, ApiErr> {
    let token = r.token.trim();
    // Tunnel tokens are long base64; refuse anything that isn't, so it can't smuggle arguments.
    if token.len() < 80 || !token.chars().all(|c| c.is_ascii_alphanumeric() || "+/=_-".contains(c)) {
        return Err((StatusCode::BAD_REQUEST, "That doesn't look like a tunnel token. Copy the long value after `--token` in Cloudflare.".into()));
    }
    if crate::extra::sh("which", &["cloudflared"]).await.trim().is_empty() {
        return Err((StatusCode::PRECONDITION_FAILED, "cloudflared isn't installed. Run ./deploy/tunnel.sh cloudflare-token once, or ask the assistant to install it.".into()));
    }
    // Replace any earlier install (a quick tunnel or an old token) with this one.
    let _ = run("sudo", &["-n", "cloudflared", "service", "uninstall"]).await;
    let (ok, out) = run("sudo", &["-n", "cloudflared", "service", "install", token]).await;
    if !ok { return Err((StatusCode::INTERNAL_SERVER_ERROR, out)); }
    let domain = r.domain.trim().trim_start_matches("https://").trim_end_matches('/').to_string();
    if !domain.is_empty() && domain.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c)) {
        let _ = save_public_url(&format!("https://{domain}")).await;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
pub struct Funnel { on: bool }

/// Publishes the dashboard at the machine's fixed Tailscale name (no domain needed).
pub async fn funnel(Json(r): Json<Funnel>) -> Result<Json<Value>, ApiErr> {
    let (ok, out) = if r.on {
        run("sudo", &["-n", "tailscale", "funnel", "--bg", "8080"]).await
    } else {
        run("sudo", &["-n", "tailscale", "funnel", "reset"]).await
    };
    if ok { Ok(Json(json!({ "ok": true }))) } else { Err((StatusCode::INTERNAL_SERVER_ERROR, out)) }
}

/// Remembers the public URL in server/.env (HS_PUBLIC_URL) so the dashboard can show it.
async fn save_public_url(url: &str) -> std::io::Result<()> {
    let env_path = std::env::var("HS_ENV_FILE").unwrap_or_else(|_| ".env".into());
    let old = tokio::fs::read_to_string(&env_path).await.unwrap_or_default();
    let line = format!("HS_PUBLIC_URL={url}");
    let mut found = false;
    let mut lines: Vec<String> = old.lines().map(|l| if l.starts_with("HS_PUBLIC_URL=") { found = true; line.clone() } else { l.to_string() }).collect();
    if !found { lines.push(line); }
    std::env::set_var("HS_PUBLIC_URL", url);
    tokio::fs::write(&env_path, lines.join("\n") + "\n").await
}
