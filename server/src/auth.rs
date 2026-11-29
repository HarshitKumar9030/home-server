//! Password login with an HMAC-style signed session cookie.
//! The dashboard gives full shell access, so every protected route goes through `require`.

use crate::AppState;
use axum::{
    extract::{ConnectInfo, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::net::SocketAddr;

const COOKIE: &str = "hs_session";
const TTL_SECS: i64 = 60 * 60 * 24 * 7;

pub fn random_token() -> String {
    let mut b = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut b);
    hex::encode(b)
}

fn sign(secret: &str, payload: &str) -> String {
    let mut h = Sha256::new();
    h.update(secret.as_bytes());
    h.update(b"|");
    h.update(payload.as_bytes());
    hex::encode(h.finalize())
}

fn make_session(secret: &str) -> String {
    let exp = chrono::Utc::now().timestamp() + TTL_SECS;
    let payload = format!("{exp}");
    format!("{payload}.{}", sign(secret, &payload))
}

fn valid_session(secret: &str, value: &str) -> bool {
    let Some((payload, sig)) = value.split_once('.') else { return false };
    let Ok(exp) = payload.parse::<i64>() else { return false };
    constant_eq(sig.as_bytes(), sign(secret, payload).as_bytes()) && exp > chrono::Utc::now().timestamp()
}

pub fn constant_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[derive(Deserialize)]
pub struct Login {
    password: String,
}

pub async fn login(State(s): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, jar: CookieJar, Json(body): Json<Login>) -> Response {
    // Small delay blunts brute force over the public tunnel.
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    let pw = s.password.read().await.clone();
    if pw.is_empty() || !constant_eq(body.password.as_bytes(), pw.as_bytes()) {
        return (StatusCode::UNAUTHORIZED, "invalid password").into_response();
    }
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or_default();
    let forwarded_https = headers.get("x-forwarded-proto").is_some_and(|value| value == "https");
    let insecure = std::env::var("HS_INSECURE_COOKIE").is_ok()
        || (!forwarded_https && crate::local_access::direct_lan(peer, host, s.config.bind));
    let cookie = Cookie::build((COOKIE, make_session(&s.config.session_secret)))
        .http_only(true)
        .secure(!insecure)
        .same_site(SameSite::Strict)
        .path("/")
        .max_age(time_dur(TTL_SECS))
        .build();
    (jar.add(cookie), "ok").into_response()
}

fn time_dur(secs: i64) -> cookie::time::Duration {
    cookie::time::Duration::seconds(secs)
}

pub async fn logout(jar: CookieJar) -> impl IntoResponse {
    (jar.remove(Cookie::build(COOKIE).path("/").build()), "ok")
}

pub async fn require(State(s): State<AppState>, jar: CookieJar, req: Request, next: Next) -> Response {
    match jar.get(COOKIE) {
        Some(c) if valid_session(&s.config.session_secret, c.value()) => next.run(req).await,
        _ => (StatusCode::UNAUTHORIZED, "login required").into_response(),
    }
}
