use std::{
    collections::HashSet,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use reqwest::{redirect, Client, Method, Response, StatusCode, Url};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::config::WebDavConfig;

const MAX_OBJECT_BYTES: usize = 192 * 1024 * 1024;
const MAX_LIST_BYTES: usize = 8 * 1024 * 1024;
pub const LOCK_DIR: &str = "ygg-sync-lock";
pub const LOCK_LEASE_PATH: &str = "ygg-sync-lock/lock.json";
pub const DEFAULT_LOCK_TTL_SECS: u64 = 600;
const PROPERTIES: &str = r#"<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct LockLease {
    pub owner: String,
    pub acquired_at_ms: u64,
    pub ttl_secs: u64,
}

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
    lock_owner: Option<String>,
}

fn is_loopback_host(endpoint: &Url) -> bool {
    let Some(host) = endpoint.host_str() else {
        return false;
    };
    if host.eq_ignore_ascii_case("localhost") {
        return true;
    }
    let stripped = host
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host);
    stripped
        .parse::<std::net::IpAddr>()
        .is_ok_and(|ip| ip.is_loopback())
}

impl WebDav {
    pub fn new(config: &WebDavConfig) -> Result<Self, String> {
        let mut endpoint = Url::parse(config.endpoint_url.trim())
            .map_err(|_| "sync_endpoint_invalid".to_string())?;
        let scheme_allowed = match endpoint.scheme() {
            "https" => true,
            "http" => is_loopback_host(&endpoint),
            _ => false,
        };
        if !scheme_allowed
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
            lock_owner: None,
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

    pub(super) async fn acquire(&mut self, force_unlock: bool) -> Result<(), String> {
        let owner = crate::storage::generate_id("lock");
        let lease = LockLease {
            owner: owner.clone(),
            acquired_at_ms: now_unix_ms(),
            ttl_secs: DEFAULT_LOCK_TTL_SECS,
        };
        match self.mkcol(LOCK_DIR).await? {
            StatusCode::CREATED => {
                if let Err(err) = self.put_json(LOCK_LEASE_PATH, &lease).await {
                    let _ = self.delete(LOCK_DIR).await;
                    return Err(err);
                }
                self.lock_owner = Some(owner);
                Ok(())
            }
            StatusCode::METHOD_NOT_ALLOWED
            | StatusCode::MOVED_PERMANENTLY
            | StatusCode::LOCKED
            | StatusCode::CONFLICT => {
                let can_takeover = if force_unlock {
                    true
                } else {
                    self.is_remote_lock_expired().await?
                };
                if !can_takeover {
                    return Err("sync_remote_busy".into());
                }
                let _ = self.delete(LOCK_LEASE_PATH).await;
                self.delete(LOCK_DIR).await?;
                match self.mkcol(LOCK_DIR).await? {
                    StatusCode::CREATED => {
                        let next_lease = LockLease {
                            owner: owner.clone(),
                            acquired_at_ms: now_unix_ms(),
                            ttl_secs: DEFAULT_LOCK_TTL_SECS,
                        };
                        if let Err(err) = self.put_json(LOCK_LEASE_PATH, &next_lease).await {
                            let _ = self.delete(LOCK_DIR).await;
                            return Err(err);
                        }
                        self.lock_owner = Some(owner);
                        Ok(())
                    }
                    StatusCode::METHOD_NOT_ALLOWED
                    | StatusCode::MOVED_PERMANENTLY
                    | StatusCode::LOCKED
                    | StatusCode::CONFLICT => Err("sync_remote_busy".into()),
                    status => Err(http_error(status)),
                }
            }
            status => Err(http_error(status)),
        }
    }

    async fn is_remote_lock_expired(&self) -> Result<bool, String> {
        if let Ok(Some(lease)) = self.get_json::<LockLease>(LOCK_LEASE_PATH).await {
            let age_ms = now_unix_ms().saturating_sub(lease.acquired_at_ms);
            let ttl_ms = lease.ttl_secs.saturating_mul(1000);
            return Ok(age_ms >= ttl_ms);
        }
        // 回退：旧版仅创建目录无 lock.json，或崩溃于 MKCOL 与 PUT 之间时检查服务端 getlastmodified
        let Some(modified) = self.lock_dir_last_modified().await else {
            return Ok(false);
        };
        let Some(modified_secs) = parse_http_date_unix_secs(&modified) else {
            return Ok(false);
        };
        let now_secs = now_unix_ms() / 1000;
        Ok(now_secs.saturating_sub(modified_secs) >= DEFAULT_LOCK_TTL_SECS)
    }

    async fn lock_dir_last_modified(&self) -> Option<String> {
        let response = Self::send(
            self.request(
                Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                LOCK_DIR,
            )
            .header("Depth", "0")
            .header("Content-Type", "application/xml")
            .body(PROPERTIES),
        )
        .await
        .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let bytes = bounded_bytes(response, 64 * 1024).await.ok()?;
        let xml = std::str::from_utf8(&bytes).ok()?;
        extract_first_last_modified(xml)
    }

    pub(super) async fn release(&mut self) -> Result<(), String> {
        if let Some(expected_owner) = self.lock_owner.as_deref() {
            if let Ok(Some(current)) = self.get_json::<LockLease>(LOCK_LEASE_PATH).await {
                if current.owner != expected_owner {
                    // 锁已被其他设备在过期后合法接管，不再误删新持锁者目录
                    self.lock_owner = None;
                    return Ok(());
                }
            }
        }
        let _ = self.delete(LOCK_LEASE_PATH).await;
        self.delete(LOCK_DIR).await?;
        self.lock_owner = None;
        Ok(())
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

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn extract_first_last_modified(mut xml: &str) -> Option<String> {
    let mut stack: Vec<&str> = Vec::new();
    while let Some((content, after)) = xml.split_once('<') {
        if stack.last().copied() == Some("getlastmodified") && !content.trim().is_empty() {
            return unescape_xml(content.trim());
        }
        if let Some(comment) = after.strip_prefix("!--") {
            xml = comment.split_once("-->")?.1;
            continue;
        }
        let (tag, rest) = after.split_once('>')?;
        xml = rest;
        if tag.starts_with('?') || tag.starts_with('!') {
            continue;
        }
        let name = tag
            .trim_start_matches('/')
            .split_whitespace()
            .next()?
            .trim_end_matches('/')
            .rsplit(':')
            .next()?;
        if tag.starts_with('/') {
            let _ = stack.pop();
        } else if !tag.ends_with('/') {
            stack.push(name);
        }
    }
    None
}

fn parse_http_date_unix_secs(raw: &str) -> Option<u64> {
    // RFC 1123: "Thu, 10 Dec 2026 12:00:00 GMT"
    let parts: Vec<&str> = raw.split_whitespace().collect();
    if parts.len() < 5 {
        return None;
    }
    let day: i64 = parts[1].parse().ok()?;
    let month: i64 = match parts[2] {
        "Jan" => 1,
        "Feb" => 2,
        "Mar" => 3,
        "Apr" => 4,
        "May" => 5,
        "Jun" => 6,
        "Jul" => 7,
        "Aug" => 8,
        "Sep" => 9,
        "Oct" => 10,
        "Nov" => 11,
        "Dec" => 12,
        _ => return None,
    };
    let year: i64 = parts[3].parse().ok()?;
    let mut hms = parts[4].split(':');
    let hour: i64 = hms.next()?.parse().ok()?;
    let minute: i64 = hms.next()?.parse().ok()?;
    let second: i64 = hms.next()?.parse().ok()?;
    if !(1..=31).contains(&day)
        || !(0..=23).contains(&hour)
        || !(0..=59).contains(&minute)
        || !(0..=60).contains(&second)
    {
        return None;
    }
    // Howard Hinnant days-from-civil algorithm
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m_adj = if month > 2 { month - 3 } else { month + 9 } as u64;
    let doy = (153 * m_adj + 2) / 5 + (day as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + (doe as i64) - 719_468;
    let total = days * 86_400 + hour * 3_600 + minute * 60 + second;
    u64::try_from(total).ok()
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

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn cfg(endpoint_url: &str) -> WebDavConfig {
        WebDavConfig {
            endpoint_url: endpoint_url.to_string(),
            username: "u".to_string(),
            password: "p".to_string(),
            ..WebDavConfig::default()
        }
    }

    #[test]
    fn test_webdav_requires_https_for_non_loopback_hosts() {
        assert_eq!(
            WebDav::new(&cfg("http://example.com/dav")).err().as_deref(),
            Some("sync_endpoint_invalid")
        );
        assert_eq!(
            WebDav::new(&cfg("http://192.168.1.20:8080/dav"))
                .err()
                .as_deref(),
            Some("sync_endpoint_invalid")
        );
        assert_eq!(
            WebDav::new(&cfg("ftp://example.com/dav")).err().as_deref(),
            Some("sync_endpoint_invalid")
        );
        assert!(WebDav::new(&cfg("https://example.com/dav")).is_ok());
        assert!(WebDav::new(&cfg("http://127.0.0.1:8080/dav")).is_ok());
        assert!(WebDav::new(&cfg("http://localhost:8080/dav")).is_ok());
        assert!(WebDav::new(&cfg("http://[::1]:8080/dav")).is_ok());
    }
}
