//! Home Server integration for an existing Pterodactyl Panel and Wings node.

use axum::{
    extract::{Path, Query},
    http::StatusCode,
    Json,
};
use reqwest::{Client, Method, Url};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::{collections::HashMap, time::Duration};

type ApiError = (StatusCode, String);
const APP: &str = "api/application/";
const USER: &str = "api/client/";

struct Panel {
    base: Url,
    app: String,
    client: Option<String>,
    owner: Option<u64>,
    http: Client,
}

fn bad(message: &str) -> ApiError {
    (StatusCode::BAD_REQUEST, message.into())
}
fn unavailable(message: &str) -> ApiError {
    (StatusCode::SERVICE_UNAVAILABLE, message.into())
}
fn upstream(message: &str) -> ApiError {
    (StatusCode::BAD_GATEWAY, message.into())
}

impl Panel {
    fn load() -> Result<Option<Self>, ApiError> {
        let Ok(base) = std::env::var("HS_PTERODACTYL_URL") else {
            return Ok(None);
        };
        if base.trim().is_empty() {
            return Ok(None);
        }
        let mut base = Url::parse(base.trim())
            .map_err(|_| unavailable("Set a valid Pterodactyl Panel URL."))?;
        if base.host().is_none()
            || !base.username().is_empty()
            || base.password().is_some()
            || base.query().is_some()
            || base.fragment().is_some()
            || !(base.scheme() == "https"
                || (base.scheme() == "http"
                    && base
                        .host_str()
                        .is_some_and(|host| matches!(host, "127.0.0.1" | "localhost" | "[::1]"))))
        {
            return Err(unavailable("Use an HTTPS Panel URL, or HTTP on localhost."));
        }
        if !base.path().ends_with('/') {
            base.set_path(&format!("{}/", base.path()));
        }
        let app = std::env::var("HS_PTERODACTYL_APPLICATION_KEY")
            .ok()
            .filter(|key| !key.trim().is_empty())
            .ok_or(unavailable("Set the Pterodactyl Application API key."))?;
        let http = Client::builder()
            .timeout(Duration::from_secs(25))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| upstream("Could not initialize the Pterodactyl connection."))?;
        Ok(Some(Self {
            base,
            app,
            client: std::env::var("HS_PTERODACTYL_CLIENT_KEY")
                .ok()
                .filter(|key| !key.trim().is_empty()),
            owner: std::env::var("HS_PTERODACTYL_OWNER_ID")
                .ok()
                .and_then(|id| id.parse::<u64>().ok())
                .filter(|id| *id > 0),
            http,
        }))
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<Value>,
    ) -> Result<Value, ApiError> {
        let url = self
            .base
            .join(path)
            .map_err(|_| upstream("Invalid Panel endpoint."))?;
        let key = if path.starts_with(USER) {
            self.client.as_ref().ok_or(unavailable(
                "Set a Pterodactyl Client API key for these controls.",
            ))?
        } else {
            &self.app
        };
        let mut req = self
            .http
            .request(method, url)
            .bearer_auth(key)
            .header("Accept", "application/json")
            .query(query);
        if let Some(body) = body {
            req = req.json(&body);
        }
        let response = req.send().await.map_err(|_| {
            upstream("Could not reach Pterodactyl. Check the Panel URL and its TLS certificate.")
        })?;
        let status = response.status();
        if status == StatusCode::NO_CONTENT {
            return Ok(Value::Null);
        }
        if !status.is_success() {
            return Err(match status {
                StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => upstream("Pterodactyl rejected the API key or its permissions."),
                StatusCode::NOT_FOUND => (status, "Pterodactyl could not find this resource. Check that the API key has access.".into()),
                StatusCode::UNPROCESSABLE_ENTITY => (status, "Pterodactyl rejected the settings. Check the allocation, egg variables and node capacity.".into()),
                StatusCode::CONFLICT => (status, "Pterodactyl reports a conflict. Refresh the server list before retrying.".into()),
                _ => upstream("Pterodactyl did not complete the request."),
            });
        }
        response
            .json()
            .await
            .map_err(|_| upstream("Pterodactyl did not return JSON. Check the Panel URL."))
    }

    async fn get(&self, path: &str) -> Result<Value, ApiError> {
        self.request(Method::GET, path, &[], None).await
    }

    async fn items(&self, path: &str) -> Result<Vec<Value>, ApiError> {
        let mut items = Vec::new();
        for page in 1..=50 {
            let payload = self
                .request(Method::GET, path, &[("page", page.to_string())], None)
                .await?;
            let data = payload["data"]
                .as_array()
                .ok_or(upstream("Pterodactyl returned an invalid list."))?;
            items.extend(data.iter().map(|entry| entry["attributes"].clone()));
            if payload
                .pointer("/meta/pagination/total_pages")
                .and_then(Value::as_u64)
                .unwrap_or(1)
                <= page
            {
                return Ok(items);
            }
        }
        Err(upstream(
            "The Panel returned too many pages. Narrow the selection in Pterodactyl.",
        ))
    }
}

fn configured() -> Result<Panel, ApiError> {
    Panel::load()?.ok_or(unavailable(
        "Connect a Pterodactyl Panel in the server configuration first.",
    ))
}

fn server_summary(server: &Value) -> Value {
    let allocation = server
        .pointer("/relationships/allocations/data")
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .map(|item| &item["attributes"])
                .find(|item| item["id"] == server["allocation"])
        });
    json!({
        "id": server["id"], "identifier": server["identifier"], "name": server["name"], "status": server["status"],
        "limits": {"cpu": server["limits"]["cpu"], "memory": server["limits"]["memory"], "disk": server["limits"]["disk"]},
        "address": allocation.and_then(|item| {
            let host = item["alias"].as_str().filter(|alias| !alias.is_empty()).or_else(|| item["ip"].as_str())?;
            let port = item["port"].as_u64()?;
            let host = if host.contains(':') { format!("[{host}]") } else { host.to_string() };
            Some(format!("{host}:{port}"))
        }),
    })
}

pub async fn list() -> Result<Json<Value>, ApiError> {
    let Some(panel) = Panel::load()? else {
        return Ok(Json(json!({"configured":false})));
    };
    let servers = panel
        .items(&format!("{APP}servers?include=allocations"))
        .await?;
    let link = std::env::var("HS_PTERODACTYL_BROWSER_URL").ok()
        .and_then(|value| Url::parse(&value).ok())
        .filter(|url| url.scheme() == "https" && url.host().is_some()
            && url.username().is_empty() && url.password().is_none()
            && url.query().is_none() && url.fragment().is_none())
        .map(|mut url| {
            if !url.path().ends_with('/') {
                url.set_path(&format!("{}/", url.path()));
            }
            url
        });
    Ok(Json(
        json!({"configured":true,"panel":link.as_ref().unwrap_or(&panel.base).as_str(),"create_enabled":panel.owner.is_some(),
        "client_enabled":panel.client.is_some(),"servers":servers.iter().map(server_summary).collect::<Vec<_>>()}),
    ))
}

#[derive(Deserialize)]
pub struct Catalog {
    node: Option<u64>,
    nest: Option<u64>,
    egg: Option<u64>,
}

pub async fn catalog(Query(q): Query<Catalog>) -> Result<Json<Value>, ApiError> {
    let panel = configured()?;
    let named = |items: Vec<Value>| {
        items
            .iter()
            .map(|item| json!({"id": item["id"], "name": item["name"]}))
            .collect::<Vec<_>>()
    };
    if let (Some(nest), Some(egg)) = (q.nest, q.egg) {
        return Ok(Json(egg_details(&panel, nest, egg).await?));
    }
    if let Some(nest) = q.nest {
        return Ok(Json(
            json!({"eggs":named(panel.items(&format!("{APP}nests/{nest}/eggs")).await?)}),
        ));
    }
    if let Some(node) = q.node {
        let allocations = panel
            .items(&format!("{APP}nodes/{node}/allocations"))
            .await?;
        return Ok(Json(
            json!({"allocations":allocations.iter().filter(|item| item["assigned"] == false)
            .map(|item| json!({"id":item["id"],"ip":item["ip"],"port":item["port"]})).collect::<Vec<_>>()}),
        ));
    }
    let (nodes, nests) = tokio::try_join!(
        panel.items("api/application/nodes"),
        panel.items("api/application/nests")
    )?;
    Ok(Json(json!({"nodes":named(nodes),"nests":named(nests)})))
}

async fn egg_details(panel: &Panel, nest: u64, egg: u64) -> Result<Value, ApiError> {
    let reply = panel
        .get(&format!("{APP}nests/{nest}/eggs/{egg}?include=variables"))
        .await?;
    let egg = &reply["attributes"];
    let variables = egg
        .pointer("/relationships/variables/data")
        .and_then(Value::as_array)
        .ok_or(upstream(
            "The Panel key must be able to read egg variables.",
        ))?;
    let images = egg["docker_images"]
        .as_object()
        .map(|map| map.values().filter_map(Value::as_str).collect::<Vec<_>>())
        .or_else(|| {
            egg["docker_images"]
                .as_array()
                .map(|array| array.iter().filter_map(Value::as_str).collect())
        })
        .unwrap_or_else(|| egg["docker_image"].as_str().into_iter().collect());
    Ok(json!({
        "images": images,
        "startup": egg["startup"],
        "variables": variables.iter().map(|item| {
            let item = &item["attributes"];
            json!({"key":item["env_variable"],"name":item["name"],"default":item["default_value"],
                "description":item["description"]})
        }).collect::<Vec<_>>(),
    }))
}

#[derive(Deserialize, serde::Serialize)]
pub struct Limits {
    cpu: u32,
    memory: u32,
    disk: u32,
}

impl Limits {
    fn validate(&self, creating: bool) -> Result<(), ApiError> {
        if creating && (self.cpu == 0 || self.memory == 0 || self.disk == 0) {
            return Err(bad("Enter positive CPU, memory and disk limits."));
        }
        Ok(())
    }
}

#[derive(Deserialize)]
pub struct Create {
    name: String,
    nest: u64,
    egg: u64,
    allocation: u64,
    image: String,
    environment: HashMap<String, String>,
    limits: Limits,
}

pub async fn create(Json(req): Json<Create>) -> Result<(StatusCode, Json<Value>), ApiError> {
    req.limits.validate(true)?;
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 64 {
        return Err(bad("Enter a server name between 1 and 64 characters."));
    }
    let panel = configured()?;
    let owner = panel.owner.ok_or(unavailable(
        "Set HS_PTERODACTYL_OWNER_ID to create servers.",
    ))?;
    let egg = egg_details(&panel, req.nest, req.egg).await?;
    if !egg["images"]
        .as_array()
        .is_some_and(|values| values.iter().any(|image| image == &req.image))
    {
        return Err(bad("Choose an image provided by this egg."));
    }
    let mut environment = Map::new();
    for variable in egg["variables"].as_array().into_iter().flatten() {
        let Some(key) = variable["key"].as_str() else {
            continue;
        };
        let value = req
            .environment
            .get(key)
            .map(String::as_str)
            .or_else(|| variable["default"].as_str())
            .unwrap_or("");
        environment.insert(key.to_string(), json!(value));
    }
    let payload = json!({"name":name,"user":owner,"egg":req.egg,"docker_image":req.image,"startup":egg["startup"],
        "environment":environment,"allocation":{"default":req.allocation},
        "limits":{"cpu":req.limits.cpu,"memory":req.limits.memory,"disk":req.limits.disk,"swap":0,"io":500},
        "feature_limits":{"databases":0,"allocations":1,"backups":1},"start_on_completion":false});
    let created = panel
        .request(Method::POST, "api/application/servers", &[], Some(payload))
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(server_summary(&created["attributes"])),
    ))
}

pub async fn delete(Path(id): Path<u64>) -> Result<StatusCode, ApiError> {
    let panel = configured()?;
    panel.request(Method::DELETE, &format!("{APP}servers/{id}"), &[], None).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn limits(
    Path(id): Path<u64>,
    Json(limits): Json<Limits>,
) -> Result<StatusCode, ApiError> {
    limits.validate(false)?;
    let panel = configured()?;
    let current = panel.get(&format!("{APP}servers/{id}")).await?;
    let server = &current["attributes"];
    let mut updated = server["limits"]
        .as_object()
        .cloned()
        .ok_or(upstream("Pterodactyl returned invalid resource limits."))?;
    updated.remove("oom_disabled");
    updated.extend([
        ("cpu".into(), json!(limits.cpu)),
        ("memory".into(), json!(limits.memory)),
        ("disk".into(), json!(limits.disk)),
    ]);
    panel.request(Method::PATCH, &format!("{APP}servers/{id}/build"), &[], Some(json!({
        "limits":updated,"allocation":server["allocation"],"feature_limits":server["feature_limits"],
    }))).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn client_path(panel: &Panel, id: u64, suffix: &str) -> Result<String, ApiError> {
    let server = panel.get(&format!("{APP}servers/{id}")).await?;
    let identifier = server["attributes"]["identifier"]
        .as_str()
        .filter(|id| {
            id.len() <= 36
                && !id.is_empty()
                && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        })
        .ok_or(upstream(
            "Pterodactyl returned an invalid server identifier.",
        ))?;
    Ok(format!("{USER}servers/{identifier}/{suffix}"))
}
pub async fn resources(Path(id): Path<u64>) -> Result<Json<Value>, ApiError> {
    let panel = configured()?;
    let path = client_path(&panel, id, "resources").await?;
    let data = panel.get(&path).await?;
    let attrs = &data["attributes"];
    Ok(Json(
        json!({"state":attrs["current_state"],"cpu":attrs["resources"]["cpu_absolute"],
        "memory_bytes":attrs["resources"]["memory_bytes"],"disk_bytes":attrs["resources"]["disk_bytes"]}),
    ))
}
#[derive(Deserialize)]
pub struct Power {
    signal: String,
}
pub async fn power(Path(id): Path<u64>, Json(req): Json<Power>) -> Result<StatusCode, ApiError> {
    if !matches!(req.signal.as_str(), "start" | "stop" | "restart") {
        return Err(bad("Choose start, stop or restart."));
    }
    let panel = configured()?;
    let path = client_path(&panel, id, "power").await?;
    panel
        .request(Method::POST, &path, &[], Some(json!({"signal":req.signal})))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
pub struct Command {
    command: String,
}
pub async fn command(
    Path(id): Path<u64>,
    Json(req): Json<Command>,
) -> Result<StatusCode, ApiError> {
    let command = req.command.trim();
    if command.is_empty() || command.len() > 1024 || command.chars().any(char::is_control) {
        return Err(bad("Enter a single console command."));
    }
    let panel = configured()?;
    let path = client_path(&panel, id, "command").await?;
    panel
        .request(Method::POST, &path, &[], Some(json!({"command":command})))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
