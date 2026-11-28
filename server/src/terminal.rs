//! Browser terminal: a real PTY bridged over WebSocket (xterm.js on the client).
//! Text frames are keystrokes; a JSON frame `{"resize":[cols,rows]}` resizes.

use axum::{
    extract::ws::{Message, WebSocket, WebSocketUpgrade},
    response::Response,
};
use futures::{SinkExt, StreamExt};
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::{Read, Write};

pub async fn ws(upgrade: WebSocketUpgrade) -> Response {
    upgrade.on_upgrade(handle)
}

async fn handle(socket: WebSocket) {
    if let Err(e) = run(socket).await {
        tracing::warn!("terminal closed: {e}");
    }
}

async fn run(socket: WebSocket) -> anyhow::Result<()> {
    let pty = native_pty_system().openpty(PtySize { rows: 30, cols: 100, pixel_width: 0, pixel_height: 0 })?;
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
    let mut cmd = CommandBuilder::new(shell);
    cmd.arg("-l");
    cmd.env("TERM", "xterm-256color");
    if let Ok(home) = std::env::var("HOME") {
        cmd.cwd(home);
    }
    let mut child = pty.slave.spawn_command(cmd)?;
    drop(pty.slave);

    let mut reader = pty.master.try_clone_reader()?;
    let mut writer = pty.master.take_writer()?;
    let master = pty.master;

    let (mut tx, mut rx) = socket.split();
    let (out_tx, mut out_rx) = tokio::sync::mpsc::channel::<Vec<u8>>(64);

    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 || out_tx.blocking_send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });

    let send = tokio::spawn(async move {
        while let Some(chunk) = out_rx.recv().await {
            if tx.send(Message::Binary(chunk)).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = rx.next().await {
        match msg {
            Message::Text(t) => {
                if t.starts_with("{\"resize\"") {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
                        let c = v["resize"][0].as_u64().unwrap_or(100) as u16;
                        let r = v["resize"][1].as_u64().unwrap_or(30) as u16;
                        let _ = master.resize(PtySize { rows: r, cols: c, pixel_width: 0, pixel_height: 0 });
                    }
                } else {
                    writer.write_all(t.as_bytes())?;
                }
            }
            Message::Binary(b) => writer.write_all(&b)?,
            Message::Close(_) => break,
            _ => {}
        }
    }
    let _ = child.kill();
    send.abort();
    Ok(())
}
