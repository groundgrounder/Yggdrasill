use std::{collections::HashSet, time::Duration};

use reqwest::{redirect, Client, Method, Response, StatusCode, Url};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::config::WebDavConfig;

const MAX_OBJECT_BYTES: usize = 192 * 1024 * 1024;
const MAX_LIST_BYTES: usize = 8 * 1024 * 1024;
const PROPERTIES: &str = r#"<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEntry {
    pub name: String,
    pub size: Option<u64>,
    pub modified_at: Option<String>,
}

pub struct WebDav {
    client: Client,
    endpoint: Url,
    username: String,
    password: String,
    dirs: HashSet<String>,
}

impl WebDav {
    pub fn new(config: &WebDavConfig) -> Result<Self, String> {
        let mut endpoint = Url::parse(config.endpoint_url.trim())
            .map_err(|_| "sync_endpoint_invalid".to_string())?;
        if !matches!(endpoint.scheme(), "http" | "https")
            || endpoint.host_str().is_none()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
        {
            return Err("sync_endpoint_invalid".into());
        }
        let path = endpoint.path().trim_end_matches('/').to_string();
        endpoint.set_path(&format!("{path}/"));
        let client = Client::builder()
            .redirect(redirect::Policy::none())
            .timeout(Duration::from_secs(90))
            .connect_timeout(Duration::from_secs(15))
            .build()
            .map_err(|_| "sync_network_failed".to_string())?;
        Ok(Self {
            client,
            endpoint,
            username: config.username.clone(),
            password: config.password.clone(),
            dirs: HashSet::new(),
        })
    }

    fn url(&self, rel: &str) -> Url {
        if rel.is_empty() {
            return self.endpoint.clone();
        }
        let mut url = self.endpoint.clone();
        let encoded = rel
            .split('/')
            .map(encode_segment)
            .collect::<Vec<_>>()
            .join("/");
        url.set_path(&format!("{}{encoded}", self.endpoint.path()));
        url
    }

    fn request(&self, method: Method, rel: &str) -> reqwest::RequestBuilder {
        self.client
            .request(method, self.url(rel))
            .basic_auth(&self.username, Some(&self.password))
    }

    async fn send(request: reqwest::RequestBuilder) -> Result<Response, String> {
        request
            .send()
            .await
            .map_err(|_| "sync_network_failed".to_string())
    }

    async fn mkcol(&self, rel: &str) -> Result<StatusCode, String> {
        Ok(Self::send(self.request(
            Method::from_bytes(b"MKCOL").expect("static DAV method"),
            rel,
        ))
        .await?
        .status())
    }

    pub async fn test_connection(&mut self) -> Result<(), String> {
        let options = Self::send(self.request(Method::OPTIONS, ""))
            .await?
            .status();
        if options == StatusCode::UNAUTHORIZED {
            return Err(http_error(options));
        }
        let probe = Self::send(
            self.request(
                Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                "",
            )
            .header("Depth", "0")
            .header("Content-Type", "application/xml")
            .body(PROPERTIES),
        )
        .await?;
        if probe.status().is_success() {
            return Ok(());
        }
        if probe.status() != StatusCode::NOT_FOUND {
            return Err(http_error(probe.status()));
        }
        let mut path = self.endpoint.clone();
        path.path_segments_mut()
            .map_err(|_| "sync_endpoint_invalid")?
            .pop_if_empty();
        let response = Self::send(
            self.client
                .request(
                    Method::from_bytes(b"MKCOL").expect("static DAV method"),
                    path,
                )
                .basic_auth(&self.username, Some(&self.password)),
        )
        .await?;
        if response.status() == StatusCode::CREATED {
            return Ok(());
        }
        Err(http_error(response.status()))
    }

    pub(super) fn note_file_parent(&mut self, mut path: &str) {
        while let Some((parent, _)) = path.rsplit_once('/') {
            if !self.dirs.insert(parent.to_string()) {
                break;
            }
            path = parent;
        }
    }

    pub async fn ensure_dir(&mut self, rel: &str) -> Result<(), String> {
        let mut path = String::new();
        for segment in rel.split('/') {
            if !path.is_empty() {
                path.push('/');
            }
            path.push_str(segment);
            if self.dirs.contains(&path) {
                continue;
            }
            let status = self.mkcol(&path).await?;
            if matches!(
                status,
                StatusCode::CREATED
                    | StatusCode::METHOD_NOT_ALLOWED
                    | StatusCode::MOVED_PERMANENTLY
            ) {
                self.dirs.insert(path.clone());
            } else {
                return Err(http_error(status));
            }
        }
        Ok(())
    }

    pub(super) async fn acquire(&self) -> Result<(), String> {
        match self.mkcol("ygg-sync-lock").await? {
            StatusCode::CREATED => Ok(()),
            StatusCode::METHOD_NOT_ALLOWED | StatusCode::MOVED_PERMANENTLY | StatusCode::LOCKED => {
                Err("sync_remote_busy".into())
            }
            status => Err(http_error(status)),
        }
    }

    pub(super) async fn release(&self) -> Result<(), String> {
        self.delete("ygg-sync-lock").await
    }

    pub async fn get_bytes(&self, rel: &str) -> Result<Option<Vec<u8>>, String> {
        let response = Self::send(self.request(Method::GET, rel)).await?;
        match response.status() {
            StatusCode::NOT_FOUND => Ok(None),
            status if status.is_success() => {
                bounded_bytes(response, MAX_OBJECT_BYTES).await.map(Some)
            }
            status => Err(http_error(status)),
        }
    }

    pub async fn put_bytes(&self, rel: &str, bytes: Vec<u8>) -> Result<(), String> {
        let status = Self::send(self.request(Method::PUT, rel).body(bytes))
            .await?
            .status();
        if status.is_success() {
            Ok(())
        } else {
            Err(http_error(status))
        }
    }

    pub(super) async fn put_new(&self, rel: &str, bytes: Vec<u8>) -> Result<bool, String> {
        let status = Self::send(
            self.request(Method::PUT, rel)
                .header("If-None-Match", "*")
                .body(bytes),
        )
        .await?
        .status();
        match status {
            StatusCode::PRECONDITION_FAILED => Ok(false),
            status if status.is_success() => Ok(true),
            status => Err(http_error(status)),
        }
    }

    pub async fn delete(&self, rel: &str) -> Result<(), String> {
        let response = Self::send(self.request(Method::DELETE, rel)).await?;
        let status = if response.status() == StatusCode::MOVED_PERMANENTLY && !rel.ends_with('/') {
            Self::send(self.request(Method::DELETE, &format!("{rel}/")))
                .await?
                .status()
        } else {
            response.status()
        };
        if status == StatusCode::NOT_FOUND || status.is_success() {
            Ok(())
        } else {
            Err(http_error(status))
        }
    }

    pub(super) async fn get_json<T: DeserializeOwned>(
        &self,
        rel: &str,
    ) -> Result<Option<T>, String> {
        self.get_bytes(rel)
            .await?
            .map(|bytes| {
                serde_json::from_slice(&bytes).map_err(|_| "sync_remote_json_invalid".to_string())
            })
            .transpose()
    }

    pub(super) async fn put_json(&self, rel: &str, data: &impl Serialize) -> Result<(), String> {
        self.put_bytes(
            rel,
            serde_json::to_vec_pretty(data).map_err(|_| "sync_remote_json_invalid")?,
        )
        .await
    }

    pub async fn list_dir(&self, rel: &str) -> Result<Vec<BackupEntry>, String> {
        let rel = format!("{}/", rel.trim_end_matches('/'));
        let response = Self::send(
            self.request(
                Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                &rel,
            )
            .header("Depth", "1")
            .header("Content-Type", "application/xml")
            .body(PROPERTIES),
        )
        .await?;
        let status = response.status();
        if status == StatusCode::NOT_FOUND {
            return Ok(Vec::new());
        }
        if status != StatusCode::MULTI_STATUS {
            return Err(http_error(status));
        }
        let root = self.url(&rel);
        let bytes = bounded_bytes(response, MAX_LIST_BYTES).await?;
        parse_listing(
            &root,
            std::str::from_utf8(&bytes).map_err(|_| "sync_listing_invalid")?,
        )
    }
}

fn http_error(status: StatusCode) -> String {
    format!("sync_webdav_http:{}", status.as_u16())
}

async fn bounded_bytes(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "sync_network_failed")? {
        if chunk.len() > limit - bytes.len() {
            return Err("sync_object_too_large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn encode_segment(segment: &str) -> String {
    use std::fmt::Write;
    let mut encoded = String::new();
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

fn decode_segment(segment: &str) -> Option<String> {
    let mut bytes = segment.bytes();
    let mut out = Vec::new();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let high = char::from(bytes.next()?).to_digit(16)?;
            let low = char::from(bytes.next()?).to_digit(16)?;
            out.push((high * 16 + low) as u8);
        } else {
            out.push(byte);
        }
    }
    String::from_utf8(out).ok()
}

fn unescape_xml(mut text: &str) -> Option<String> {
    let mut decoded = String::new();
    while let Some((before, after)) = text.split_once('&') {
        decoded.push_str(before);
        let (entity, rest) = after.split_once(';')?;
        decoded.push(match entity {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "apos" => '\'',
            "quot" => '"',
            _ if entity.starts_with("#x") => {
                char::from_u32(u32::from_str_radix(&entity[2..], 16).ok()?)?
            }
            _ if entity.starts_with('#') => char::from_u32(entity[1..].parse().ok()?)?,
            _ => return None,
        });
        text = rest;
    }
    decoded.push_str(text);
    Some(decoded)
}

#[derive(Default)]
struct DavResponse {
    href: String,
    size: Option<u64>,
    modified_at: Option<String>,
    collection: bool,
}

// Consume only DAV multistatus fields. DTDs and entity declarations are never resolved.
fn parse_listing(root: &Url, mut xml: &str) -> Result<Vec<BackupEntry>, String> {
    let error = "sync_listing_invalid";
    let mut stack = Vec::new();
    let mut response = DavResponse::default();
    let mut entries = Vec::new();
    let mut multistatus = false;
    while let Some((content, after)) = xml.split_once('<') {
        let field = stack.last().copied();
        if !content.trim().is_empty() {
            let content = unescape_xml(content.trim()).ok_or(error)?;
            match field {
                Some("href") => response.href = content,
                Some("getcontentlength") => response.size = content.parse().ok(),
                Some("getlastmodified") => response.modified_at = Some(content),
                _ => {}
            }
        }
        if let Some(comment) = after.strip_prefix("!--") {
            xml = comment.split_once("-->").ok_or(error)?.1;
            continue;
        }
        let (tag, rest) = after.split_once('>').ok_or(error)?;
        xml = rest;
        if tag.starts_with('?') {
            continue;
        }
        if tag.starts_with('!') {
            return Err(error.into());
        }
        let name = tag
            .trim_start_matches('/')
            .split_whitespace()
            .next()
            .ok_or(error)?
            .trim_end_matches('/')
            .rsplit(':')
            .next()
            .ok_or(error)?;
        if tag.starts_with('/') {
            if stack.pop() != Some(name) {
                return Err(error.into());
            }
            if name == "response" {
                if let Some(entry) = backup_entry(root, std::mem::take(&mut response)) {
                    entries.push(entry);
                }
            }
        } else {
            multistatus |= name == "multistatus" && stack.is_empty();
            response.collection |= name == "collection";
            if !tag.ends_with('/') {
                stack.push(name);
            }
        }
    }
    if !multistatus || !stack.is_empty() {
        return Err(error.into());
    }
    entries.sort_by(|a, b| b.name.cmp(&a.name));
    entries.dedup_by(|a, b| a.name == b.name);
    Ok(entries)
}

fn backup_entry(root: &Url, response: DavResponse) -> Option<BackupEntry> {
    if response.collection || response.href.is_empty() {
        return None;
    }
    let url = root.join(&response.href).ok()?;
    let (parent, child) = url.path().rsplit_once('/')?;
    if url.origin() != root.origin()
        || decode_segment(parent)? != decode_segment(root.path().trim_end_matches('/'))?
    {
        return None;
    }
    let name = decode_segment(child)?;
    if !name.ends_with(".zip") || crate::storage::validate_safe_id(&name).is_err() {
        return None;
    }
    Some(BackupEntry {
        name,
        size: response.size,
        modified_at: response.modified_at,
    })
}
