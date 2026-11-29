//! NAS: a sandboxed file manager over HS_NAS_ROOT (default /srv/nas), the same
//! folder Samba shares on the LAN. Every path is resolved inside the root.

use crate::AppState;
use axum::{
    extract::{Multipart, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Component, Path, PathBuf};

type ApiErr = (StatusCode, String);
fn bad(e: impl ToString) -> ApiErr { (StatusCode::BAD_REQUEST, e.to_string()) }
fn ise(e: impl ToString) -> ApiErr { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }

/// Joins a client path onto the root, refusing anything that escapes it.
pub fn resolve(root: &str, rel: &str) -> Result<PathBuf, ApiErr> {
    let mut p = PathBuf::from(root);
    for c in Path::new(rel.trim_start_matches('/')).components() {
        match c {
            Component::Normal(s) => p.push(s),
            Component::CurDir => {}
            _ => return Err(bad("invalid path")),
        }
    }
    // Symlinks may point outside: check the real location of the deepest existing ancestor.
    let root_real = std::fs::canonicalize(root).map_err(ise)?;
    let mut probe = p.as_path();
    while !probe.exists() {
        probe = probe.parent().ok_or_else(|| bad("invalid path"))?;
    }
    if !std::fs::canonicalize(probe).map_err(ise)?.starts_with(&root_real) {
        return Err(bad("path escapes the NAS root"));
    }
    Ok(p)
}

#[derive(Deserialize)]
pub struct PathQ { #[serde(default)] path: String }

pub async fn list(State(s): State<AppState>, Query(q): Query<PathQ>) -> Result<Json<Value>, ApiErr> {
    let dir = resolve(&s.config.nas_root, &q.path)?;
    let mut rd = tokio::fs::read_dir(&dir).await.map_err(bad)?;
    let mut items = vec![];
    while let Some(e) = rd.next_entry().await.map_err(ise)? {
        let Ok(m) = e.metadata().await else { continue };
        let modified = m.modified().ok().map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339());
        items.push(json!({
            "name": e.file_name().to_string_lossy(),
            "dir": m.is_dir(),
            "size": m.len(),
            "modified": modified,
        }));
    }
    items.sort_by(|a, b| {
        b["dir"].as_bool().cmp(&a["dir"].as_bool())
            .then_with(|| a["name"].as_str().unwrap_or("").to_lowercase().cmp(&b["name"].as_str().unwrap_or("").to_lowercase()))
    });
    Ok(Json(json!({ "path": q.path, "items": items })))
}

pub async fn download(State(s): State<AppState>, Query(q): Query<PathQ>, mut request: axum::extract::Request) -> Result<Response, ApiErr> {
    use std::os::unix::fs::MetadataExt;
    let path = resolve(&s.config.nas_root, &q.path)?;
    let metadata = tokio::fs::metadata(&path).await
        .map_err(|_| (StatusCode::NOT_FOUND, "File not found.".into()))?;
    if !metadata.is_file() { return Err((StatusCode::NOT_FOUND, "File not found.".into())); }
    let tag = header::HeaderValue::from_str(&format!(
        "\"{:x}-{:x}-{:x}-{:x}-{:x}-{:x}-{:x}\"",
        metadata.dev(), metadata.ino(), metadata.len(), metadata.mtime(), metadata.mtime_nsec(),
        metadata.ctime(), metadata.ctime_nsec()
    )).map_err(ise)?;
    let headers = request.headers_mut();
    if headers.get(header::IF_RANGE).is_some_and(|validator| validator != &tag) {
        headers.remove(header::RANGE);
    }

    let filename = path.file_name().unwrap_or_default().to_string_lossy();
    let plain: String = filename.chars().map(|ch| {
        if ch.is_ascii_graphic() && !matches!(ch, '"' | '\\' | '%' | ';') || ch == ' ' { ch } else { '_' }
    }).collect();
    let encoded: String = filename.bytes().map(|byte| {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) { (byte as char).to_string() }
        else { format!("%{byte:02X}") }
    }).collect();
    let disposition = header::HeaderValue::from_str(&format!("attachment; filename=\"{plain}\"; filename*=UTF-8''{encoded}")).map_err(ise)?;
    let mut response = tower_http::services::ServeFile::new(path).try_call(request).await.map_err(ise)?.into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static("application/octet-stream"));
    headers.insert(header::CONTENT_DISPOSITION, disposition);
    headers.insert(header::ETAG, tag);
    headers.insert(header::CACHE_CONTROL, header::HeaderValue::from_static("private, no-cache, no-transform"));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, header::HeaderValue::from_static("nosniff"));
    Ok(response)
}

pub async fn preview(State(s): State<AppState>, Query(q): Query<PathQ>, request: axum::extract::Request) -> Result<Response, ApiErr> {
    let path = resolve(&s.config.nas_root, &q.path)?;
    let mime = match path.extension().and_then(|ext| ext.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg", "png" => "image/png", "gif" => "image/gif",
        "webp" => "image/webp", "avif" => "image/avif", "bmp" => "image/bmp",
        "mp3" => "audio/mpeg", "m4a" => "audio/mp4", "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg", "flac" => "audio/flac",
        "mp4" | "m4v" => "video/mp4", "webm" => "video/webm", "ogv" => "video/ogg",
        _ => return Err((StatusCode::UNSUPPORTED_MEDIA_TYPE, "This file type cannot be previewed.".into())),
    };
    if !tokio::fs::metadata(&path).await.is_ok_and(|metadata| metadata.is_file()) {
        return Err((StatusCode::NOT_FOUND, "File not found.".into()));
    }
    let mut response = tower_http::services::ServeFile::new(path).try_call(request).await.map_err(ise)?.into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(mime));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, header::HeaderValue::from_static("nosniff"));
    headers.insert(header::CACHE_CONTROL, header::HeaderValue::from_static("private, no-store"));
    Ok(response)
}

pub async fn upload(State(s): State<AppState>, Query(q): Query<PathQ>, mut mp: Multipart) -> Result<Json<Value>, ApiErr> {
    use tokio::io::AsyncWriteExt;
    let dir = resolve(&s.config.nas_root, &q.path)?;
    let mut saved = 0;
    while let Some(mut field) = mp.next_field().await.map_err(bad)? {
        let Some(name) = field.file_name().map(|n| n.to_string()) else { continue };
        let name = Path::new(&name).file_name().ok_or_else(|| bad("bad name"))?.to_owned();
        let mut f = tokio::fs::File::create(dir.join(name)).await.map_err(ise)?;
        while let Some(chunk) = field.chunk().await.map_err(bad)? {
            f.write_all(&chunk).await.map_err(ise)?;
        }
        saved += 1;
    }
    Ok(Json(json!({ "saved": saved })))
}

#[derive(Deserialize)]
pub struct Op { op: String, path: String, to: Option<String> }

pub async fn op(State(s): State<AppState>, Json(o): Json<Op>) -> Result<&'static str, ApiErr> {
    let root = &s.config.nas_root;
    let p = resolve(root, &o.path)?;
    if p == PathBuf::from(root) && o.op != "mkdir" {
        return Err(bad("refusing to touch the NAS root"));
    }
    match o.op.as_str() {
        "mkdir" => tokio::fs::create_dir_all(&p).await.map_err(ise)?,
        "rename" => {
            let to = resolve(root, o.to.as_deref().ok_or_else(|| bad("missing to"))?)?;
            tokio::fs::rename(&p, to).await.map_err(ise)?
        }
        // Delete moves to .trash inside the NAS so mistakes are recoverable.
        "trash" => {
            let trash = PathBuf::from(root).join(".trash");
            tokio::fs::create_dir_all(&trash).await.map_err(ise)?;
            let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
            let name = format!("{}-{stamp}", p.file_name().unwrap_or_default().to_string_lossy());
            tokio::fs::rename(&p, trash.join(name)).await.map_err(ise)?
        }
        _ => return Err(bad("unknown op")),
    }
    Ok("ok")
}

/// Storage overview for the NAS page: shares from smb.conf, Samba status, SMART health.
pub async fn nas(State(s): State<AppState>) -> Json<Value> {
    let conf = tokio::fs::read_to_string("/etc/samba/smb.conf").await.unwrap_or_default();
    let mut shares = vec![];
    let mut cur: Option<(String, String)> = None;
    for line in conf.lines().map(str::trim) {
        if line.starts_with('[') && line.ends_with(']') {
            if let Some((n, p)) = cur.take() { if !p.is_empty() { shares.push(json!({ "name": n, "path": p })); } }
            let n = line[1..line.len() - 1].to_string();
            if !["global", "printers", "print$", "homes"].contains(&n.as_str()) { cur = Some((n, String::new())); }
        } else if let (Some((_, p)), Some(v)) = (cur.as_mut(), line.strip_prefix("path")) {
            *p = v.trim_start_matches([' ', '=']).trim().to_string();
        }
    }
    if let Some((n, p)) = cur { if !p.is_empty() { shares.push(json!({ "name": n, "path": p })); } }

    let smbd = crate::extra::sh("systemctl", &["is-active", "smbd"]).await;
    let lsblk: Value = serde_json::from_str(
        &crate::extra::sh("lsblk", &["-J", "-b", "-o", "NAME,SIZE,TYPE,MOUNTPOINT,MODEL,ROTA,TRAN"]).await,
    ).unwrap_or_default();
    let mut health = vec![];
    if let Some(devs) = lsblk["blockdevices"].as_array() {
        for d in devs.iter().filter(|d| d["type"] == "disk") {
            let name = d["name"].as_str().unwrap_or_default();
            let out = crate::extra::sh("sudo", &["-n", "smartctl", "-H", &format!("/dev/{name}")]).await;
            let ok = if out.contains("PASSED") || out.contains(": OK") { Some(true) }
                     else if out.contains("FAILED") { Some(false) } else { None };
            health.push(json!({ "disk": name, "healthy": ok }));
        }
    }
    let ip = crate::extra::sh("hostname", &["-I"]).await;
    Json(json!({
        "root": s.config.nas_root,
        "samba": smbd.trim() == "active",
        "shares": shares,
        "devices": lsblk["blockdevices"],
        "health": health,
        "lan_ip": ip.split_whitespace().next(),
        "hostname": sysinfo::System::host_name(),
    }))
}
