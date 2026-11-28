//! Remote desktop in the browser: a WebSocket <-> TCP bridge to the local VNC server
//! (x11vnc/TigerVNC on the XFCE session). noVNC on the client speaks RFB over it,
//! so the desktop works through the same tunnel as everything else.

use crate::AppState;
use axum::{
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, State},
    response::Response,
};
use futures::{SinkExt, StreamExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub async fn ws(State(s): State<AppState>, upgrade: WebSocketUpgrade) -> Response {
    let addr = s.config.vnc_addr.clone();
    upgrade.protocols(["binary"]).on_upgrade(move |sock| bridge(sock, addr))
}

async fn bridge(socket: WebSocket, addr: String) {
    let Ok(tcp) = tokio::net::TcpStream::connect(&addr).await else {
        tracing::warn!("VNC server not reachable at {addr}");
        return;
    };
    let (mut tr, mut tw) = tcp.into_split();
    let (mut ws_tx, mut ws_rx) = socket.split();

    let up = async {
        while let Some(Ok(m)) = ws_rx.next().await {
            let data = match m {
                Message::Binary(b) => b,
                Message::Text(t) => t.into_bytes(),
                Message::Close(_) => break,
                _ => continue,
            };
            if tw.write_all(&data).await.is_err() {
                break;
            }
        }
    };
    let down = async {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match tr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if ws_tx.send(Message::Binary(buf[..n].to_vec())).await.is_err() {
                        break;
                    }
                }
            }
        }
    };
    tokio::select! { _ = up => {}, _ = down => {} }
}
