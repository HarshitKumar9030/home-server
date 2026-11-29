//! Persist the dashboard's IPv4 listening mode separately from installer configuration.

use axum::{extract::State, http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::PathBuf,
};
use tokio::sync::Mutex;

type ApiError = (StatusCode, String);
static CHANGE: Mutex<()> = Mutex::const_new(());

fn path() -> PathBuf {
    crate::data_dir().join("local-access")
}

pub async fn listen_address(configured: SocketAddr) -> SocketAddr {
    let mode = tokio::fs::read_to_string(path()).await.unwrap_or_default();
    let ip = match mode.trim() {
        "lan" => Ipv4Addr::UNSPECIFIED,
        "loopback" => Ipv4Addr::LOCALHOST,
        _ => return configured,
    };
    SocketAddr::new(ip.into(), configured.port())
}

pub fn direct_lan(peer: SocketAddr, host: &str, bind: SocketAddr) -> bool {
    if !bind.ip().is_unspecified()
        || !matches!(peer.ip(), IpAddr::V4(ip) if ip.is_private() || ip.is_link_local())
    {
        return false;
    }
    let Ok(authority) = host.parse::<axum::http::uri::Authority>() else {
        return false;
    };
    let host = authority.host();
    matches!(host.parse::<Ipv4Addr>(), Ok(ip) if ip.is_private() || ip.is_link_local())
        || host.to_ascii_lowercase().ends_with(".local")
}

pub async fn lan_addresses() -> Vec<Ipv4Addr> {
    let interfaces = crate::extra::sh("ip", &["-j", "-4", "address", "show", "up"]).await;
    let mut addresses = Vec::new();
    if let Ok(interfaces) = serde_json::from_str::<Vec<Value>>(&interfaces) {
        for interface in interfaces {
            let name = interface["ifname"].as_str().unwrap_or_default();
            if ["docker", "br-", "veth", "tailscale"]
                .iter()
                .any(|prefix| name.starts_with(prefix))
            {
                continue;
            }
            if let Some(entries) = interface["addr_info"].as_array() {
                addresses.extend(
                    entries
                        .iter()
                        .filter_map(|entry| entry["local"].as_str()?.parse::<Ipv4Addr>().ok())
                        .filter(|ip| ip.is_private() || ip.is_link_local()),
                );
            }
        }
    }
    addresses
}

pub async fn status(State(state): State<crate::AppState>) -> Json<Value> {
    let bind = state.config.bind;
    let addresses: Vec<_> = lan_addresses()
        .await
        .into_iter()
        .map(|ip| format!("http://{ip}:{}", bind.port()))
        .collect();
    Json(
        json!({ "bind": bind.to_string(), "enabled": bind.ip().is_unspecified(), "addresses": addresses }),
    )
}

#[derive(Deserialize)]
pub struct Change {
    enabled: bool,
}

pub async fn change(
    State(state): State<crate::AppState>,
    Json(req): Json<Change>,
) -> Result<Json<Value>, ApiError> {
    let _guard = CHANGE.lock().await;
    let path = path();
    let previous = tokio::fs::read(&path).await.ok();
    let mode = if req.enabled { "lan" } else { "loopback" };
    let ip = if req.enabled {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    };
    let target = SocketAddr::new(ip.into(), state.config.bind.port());
    if target == state.config.bind {
        return Ok(Json(
            json!({ "bind": target.to_string(), "restarting": false }),
        ));
    }
    crate::write_state(&path, mode.as_bytes())
        .await
        .map_err(storage_error)?;
    let restart = tokio::process::Command::new("sudo")
        .args(["-n", "systemctl", "restart", "home-server", "--no-block"])
        .output()
        .await;
    if !matches!(restart, Ok(ref output) if output.status.success()) {
        if let Some(bytes) = previous {
            crate::write_state(&path, &bytes)
                .await
                .map_err(storage_error)?;
        } else {
            tokio::fs::remove_file(&path).await.map_err(storage_error)?;
        }
        return Err((StatusCode::SERVICE_UNAVAILABLE, "Couldn’t restart the Home Server system service. Check that it was installed with deploy/install.sh.".into()));
    }
    Ok(Json(
        json!({ "bind": target.to_string(), "restarting": true }),
    ))
}

fn storage_error(error: std::io::Error) -> ApiError {
    tracing::error!(%error, "could not save local access setting");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "Couldn’t save local access settings.".into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_direct_lan_peers_can_receive_plain_http_sessions() {
        let bind = "0.0.0.0:8080".parse().unwrap();
        let private = "192.168.1.23:50000".parse().unwrap();
        assert!(direct_lan(private, "192.168.1.12:8080", bind));
        assert!(direct_lan(private, "server.local:8080", bind));
        assert!(!direct_lan(private, "homeserver.example.com", bind));
        assert!(!direct_lan(
            "127.0.0.1:50000".parse().unwrap(),
            "server.local",
            bind
        ));
        assert!(!direct_lan(
            "203.0.113.10:50000".parse().unwrap(),
            "server.local",
            bind
        ));
        assert!(!direct_lan(
            private,
            "server.local",
            "127.0.0.1:8080".parse().unwrap()
        ));
    }
}
