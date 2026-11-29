//! A Java server-list status request over a Docker-published game port.

use serde_json::{json, Value};
use std::{io, net::SocketAddr, time::Duration};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub async fn check(address: SocketAddr) -> Value {
    match tokio::time::timeout(Duration::from_secs(2), status(address)).await {
        Ok(Ok(reply)) => json!({"state": "ready", "version": reply["version"]["name"]}),
        Ok(Err(error)) if error.kind() == io::ErrorKind::ConnectionRefused => {
            json!({"state": "refused"})
        }
        Ok(Err(_)) => json!({"state": "no_reply"}),
        Err(_) => json!({"state": "timeout"}),
    }
}

async fn status(address: SocketAddr) -> io::Result<Value> {
    let mut stream = TcpStream::connect(address).await?;
    let host = address.ip().to_string();
    let mut handshake = vec![0];
    // The status handshake uses protocol -1 to query an unknown game version.
    write_varint(u32::MAX, &mut handshake);
    write_varint(host.len() as u32, &mut handshake);
    handshake.extend_from_slice(host.as_bytes());
    handshake.extend_from_slice(&address.port().to_be_bytes());
    handshake.push(1);
    let mut request = Vec::new();
    write_varint(handshake.len() as u32, &mut request);
    request.extend(handshake);
    request.extend_from_slice(&[1, 0]); // Status Request, one-byte body, packet id 0.
    stream.write_all(&request).await?;

    let length = read_varint(&mut stream).await? as usize;
    if !(2..=2 * 1024 * 1024).contains(&length) {
        return Err(invalid());
    }
    let mut frame = vec![0; length];
    stream.read_exact(&mut frame).await?;
    let mut packet = frame.as_slice();
    if read_varint(&mut packet).await? != 0
        || read_varint(&mut packet).await? as usize != packet.len()
    {
        return Err(invalid());
    }
    let reply: Value = serde_json::from_slice(packet).map_err(|_| invalid())?;
    if !reply["version"]["name"].is_string() {
        return Err(invalid());
    }
    Ok(reply)
}

fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "invalid Minecraft status packet",
    )
}

fn write_varint(mut value: u32, bytes: &mut Vec<u8>) {
    while value > 127 {
        bytes.push((value & 127) as u8 | 128);
        value >>= 7;
    }
    bytes.push(value as u8);
}

async fn read_varint(reader: &mut (impl AsyncRead + Unpin)) -> io::Result<u32> {
    let mut value = 0;
    for shift in (0..35).step_by(7) {
        let byte = reader.read_u8().await?;
        if shift == 28 && byte > 15 {
            return Err(invalid());
        }
        value |= u32::from(byte & 127) << shift;
        if byte & 128 == 0 {
            return Ok(value);
        }
    }
    Err(invalid())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn a_reachable_tcp_port_without_a_minecraft_reply_is_not_ready() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let upstream = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let length = read_varint(&mut socket).await.unwrap();
            let mut request = vec![0; length as usize + 2];
            socket.read_exact(&mut request).await.unwrap();
            socket
                .write_all(b"HTTP/1.1 400 Bad Request\r\n\r\n")
                .await
                .unwrap();
        });
        assert_eq!(check(addr).await["state"], "no_reply");
        upstream.await.unwrap();
    }

    #[tokio::test]
    async fn requires_a_server_list_response_and_reports_refused_ports() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let length = read_varint(&mut socket).await.unwrap();
            let mut handshake = vec![0; length as usize];
            socket.read_exact(&mut handshake).await.unwrap();
            assert_eq!(handshake[0], 0);
            assert_eq!(
                &handshake[handshake.len() - 3..],
                &[addr.port().to_be_bytes().as_slice(), &[1]].concat()
            );
            assert_eq!(socket.read_u16().await.unwrap(), 256);
            let payload = br#"{"version":{"name":"Fixture Java"},"players":{"online":0,"max":20}}"#;
            let mut response = vec![0];
            write_varint(payload.len() as u32, &mut response);
            response.extend_from_slice(payload);
            let mut bytes = Vec::new();
            write_varint(response.len() as u32, &mut bytes);
            bytes.extend(response);
            socket.write_all(&bytes).await.unwrap();
        });
        assert_eq!(
            check(addr).await,
            json!({"state":"ready", "version":"Fixture Java"})
        );
        server.await.unwrap();
        assert_eq!(check(addr).await["state"], "refused");
    }
}
