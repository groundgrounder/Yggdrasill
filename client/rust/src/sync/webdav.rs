use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use futures_util::stream::{self, StreamExt};
use reqwest::{redirect, Client, Method, Response, StatusCode, Url};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use super::config::WebDavConfig;

const MAX_OBJECT_BYTES: usize = 192 * 1024 * 1024;
const MAX_LIST_BYTES: usize = 8 * 1024 * 1024;
const APP_SUBDIR: &str = "Yggdrasill";
pub const LOCK_DIR: &str = "ygg-sync-lock";
pub const LOCK_LEASE_PATH: &str = "ygg-sync-lock/lock.json";
pub const DEFAULT_LOCK_TTL_SECS: u64 = 600;
const LOCK_RENEW_INTERVAL_MS: u64 = (DEFAULT_LOCK_TTL_SECS * 1000) / 3;
pub(super) const CONCURRENCY: usize = 6;
const RETRY_DELAYS_MS: [u64; 2] = [150, 450];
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
    legacy_parent_endpoint: Option<Url>,
    username: String,
    password: String,
    dirs: std::sync::Mutex<HashSet<String>>,
    dir_mkcol_lock: tokio::sync::Mutex<()>,
    lock_owner: Option<String>,
    lock_renewed_at_ms: AtomicU64,
    cancel: CancellationToken,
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
        let raw_path = endpoint.path().trim_end_matches('/').to_string();
        let (parent_prefix, last_seg) =
            raw_path.rsplit_once('/').unwrap_or(("", raw_path.as_str()));
        let already_scoped = !last_seg.is_empty()
            && decode_segment(last_seg)
                .as_deref()
                .unwrap_or(last_seg)
                .eq_ignore_ascii_case(APP_SUBDIR);
        let legacy_parent_endpoint = if already_scoped {
            endpoint.set_path(&format!("{parent_prefix}/{APP_SUBDIR}/"));
            None
        } else {
            let mut parent = endpoint.clone();
            parent.set_path(&format!("{raw_path}/"));
            endpoint.set_path(&format!("{raw_path}/{APP_SUBDIR}/"));
            Some(parent)
        };
        let client = Client::builder()
            .redirect(redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(45))
            .timeout(Duration::from_secs(120))
            .pool_idle_timeout(Duration::from_secs(30))
            .tcp_keepalive(Duration::from_secs(20))
            .http2_keep_alive_interval(Some(Duration::from_secs(20)))
            .http2_keep_alive_timeout(Duration::from_secs(10))
            .http2_keep_alive_while_idle(true)
            .build()
            .map_err(|_| "sync_network_failed".to_string())?;
        Ok(Self {
            client,
            endpoint,
            legacy_parent_endpoint,
            username: config.username.clone(),
            password: config.password.clone(),
            dirs: std::sync::Mutex::new(HashSet::new()),
            dir_mkcol_lock: tokio::sync::Mutex::new(()),
            lock_owner: None,
            lock_renewed_at_ms: AtomicU64::new(0),
            cancel: CancellationToken::new(),
        })
    }

    pub(super) fn canonical_scope_url(&self) -> String {
        self.endpoint.as_str().trim_end_matches('/').to_string()
    }

    pub(super) fn legacy_parent(&self) -> Option<WebDav> {
        let parent_url = self.legacy_parent_endpoint.clone()?;
        Some(Self {
            client: self.client.clone(),
            endpoint: parent_url,
            legacy_parent_endpoint: None,
            username: self.username.clone(),
            password: self.password.clone(),
            dirs: std::sync::Mutex::new(HashSet::new()),
            dir_mkcol_lock: tokio::sync::Mutex::new(()),
            lock_owner: None,
            lock_renewed_at_ms: AtomicU64::new(0),
            cancel: self.cancel.clone(),
        })
    }

    pub(super) fn with_cancel(mut self, cancel: CancellationToken) -> Self {
        self.cancel = cancel;
        self
    }

    pub(super) fn is_cancelled(&self) -> bool {
        self.cancel.is_cancelled()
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

    async fn sleep_retry(&self, delay: Duration, cancellable: bool) -> Result<(), String> {
        if cancellable {
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => Err("sync_cancelled".into()),
                () = tokio::time::sleep(delay) => Ok(()),
            }
        } else {
            tokio::time::sleep(delay).await;
            Ok(())
        }
    }

    async fn send_once(
        &self,
        request: reqwest::RequestBuilder,
        cancellable: bool,
    ) -> Result<Response, String> {
        if cancellable && self.cancel.is_cancelled() {
            return Err("sync_cancelled".into());
        }
        let res = if cancellable {
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return Err("sync_cancelled".into()),
                res = request.send() => res,
            }
        } else {
            request.send().await
        };
        res.map_err(|_| {
            if cancellable && self.cancel.is_cancelled() {
                "sync_cancelled".to_string()
            } else {
                "sync_network_failed".to_string()
            }
        })
    }

    /// 仅对传输层 `reqwest::Error`（映射为 `sync_network_failed` 且未取消）重试最多 2 次，
    /// HTTP 状态码响应（如 401/404/409/412/503）绝不自动重试。
    async fn send_request(
        &self,
        request: reqwest::RequestBuilder,
        cancellable: bool,
    ) -> Result<Response, String> {
        let template = request.try_clone();
        let mut initial = Some(request);
        let mut delays = RETRY_DELAYS_MS.iter().copied();
        loop {
            let builder = if let Some(first) = initial.take() {
                first
            } else {
                match template.as_ref().and_then(|b| b.try_clone()) {
                    Some(cloned) => cloned,
                    None => return Err("sync_network_failed".into()),
                }
            };
            match self.send_once(builder, cancellable).await {
                Ok(response) => return Ok(response),
                Err(err) if err == "sync_network_failed" => {
                    let Some(delay_ms) = delays.next() else {
                        return Err(err);
                    };
                    if template.is_none() {
                        return Err(err);
                    }
                    self.sleep_retry(Duration::from_millis(delay_ms), cancellable)
                        .await?;
                }
                Err(err) => return Err(err),
            }
        }
    }

    async fn mkcol_url(&self, url: Url) -> Result<StatusCode, String> {
        Ok(self
            .send_request(
                self.client
                    .request(
                        Method::from_bytes(b"MKCOL").expect("static DAV method"),
                        url,
                    )
                    .basic_auth(&self.username, Some(&self.password)),
                true,
            )
            .await?
            .status())
    }

    async fn mkcol(&self, rel: &str) -> Result<StatusCode, String> {
        self.mkcol_url(self.url(rel)).await
    }

    pub(super) async fn ensure_root_collection(&self) -> Result<(), String> {
        let segments: Vec<String> = self
            .endpoint
            .path()
            .split('/')
            .filter(|seg| !seg.is_empty())
            .map(str::to_string)
            .collect();
        if segments.is_empty() {
            return Ok(());
        }
        let mut target = self.endpoint.clone();
        target
            .path_segments_mut()
            .map_err(|_| "sync_endpoint_invalid")?
            .pop_if_empty();
        let status = self.mkcol_url(target).await?;
        if is_mkcol_ok(status) {
            return Ok(());
        }
        if status != StatusCode::CONFLICT {
            return Err(http_error(status));
        }
        // 409 Conflict: walk upward only as far as missing ancestors, then create back down.
        let mut create_from = None;
        for depth in (1..segments.len()).rev() {
            let mut ancestor = self.endpoint.clone();
            ancestor.set_path(&format!("/{}", segments[..depth].join("/")));
            let st = self.mkcol_url(ancestor).await?;
            if is_mkcol_ok(st) {
                create_from = Some(depth + 1);
                break;
            }
            if st != StatusCode::CONFLICT {
                return Err(http_error(st));
            }
        }
        let Some(start_depth) = create_from else {
            return Err(http_error(StatusCode::CONFLICT));
        };
        for depth in start_depth..=segments.len() {
            let mut ancestor = self.endpoint.clone();
            ancestor.set_path(&format!("/{}", segments[..depth].join("/")));
            let st = self.mkcol_url(ancestor).await?;
            if !is_mkcol_ok(st) {
                return Err(http_error(st));
            }
        }
        Ok(())
    }

    pub async fn test_connection(&mut self) -> Result<(), String> {
        let options = self
            .send_request(self.request(Method::OPTIONS, ""), true)
            .await?
            .status();
        if options == StatusCode::UNAUTHORIZED {
            return Err(http_error(options));
        }
        let probe = self
            .send_request(
                self.request(
                    Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                    "",
                )
                .header("Depth", "0")
                .header("Content-Type", "application/xml")
                .body(PROPERTIES),
                true,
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
        let response = self
            .send_request(
                self.client
                    .request(
                        Method::from_bytes(b"MKCOL").expect("static DAV method"),
                        path,
                    )
                    .basic_auth(&self.username, Some(&self.password)),
                true,
            )
            .await?;
        if response.status() == StatusCode::CREATED {
            return Ok(());
        }
        Err(http_error(response.status()))
    }

    pub(super) fn note_file_parent(&self, mut path: &str) {
        let mut dirs = self.dirs.lock().unwrap_or_else(|e| e.into_inner());
        while let Some((parent, _)) = path.rsplit_once('/') {
            if !dirs.insert(parent.to_string()) {
                break;
            }
            path = parent;
        }
    }

    pub async fn ensure_dir(&self, rel: &str) -> Result<(), String> {
        self.ensure_dirs([rel.to_string()]).await
    }

    /// 展开全部缺失祖先路径，按深度升序逐层以最多 6 路并发创建目录，保证父目录严格先于子目录完成。
    pub async fn ensure_dirs(
        &self,
        rel_dirs: impl IntoIterator<Item = String>,
    ) -> Result<(), String> {
        let by_depth = {
            let known = self.dirs.lock().unwrap_or_else(|e| e.into_inner());
            collect_missing_by_depth(&known, rel_dirs)
        };
        if by_depth.is_empty() {
            return Ok(());
        }
        let _guard = self.dir_mkcol_lock.lock().await;
        for (_depth, paths) in by_depth {
            let pending: Vec<String> = {
                let known = self.dirs.lock().unwrap_or_else(|e| e.into_inner());
                paths.into_iter().filter(|p| !known.contains(p)).collect()
            };
            if pending.is_empty() {
                continue;
            }
            let mut st = stream::iter(pending.into_iter().map(|path| async move {
                let status = self.mkcol(&path).await?;
                if is_mkcol_ok(status) {
                    Ok(path)
                } else {
                    Err(http_error(status))
                }
            }))
            .buffer_unordered(CONCURRENCY);
            let mut done = Vec::new();
            let mut err = None;
            while let Some(res) = st.next().await {
                match res {
                    Ok(path) => done.push(path),
                    Err(e) => {
                        err = Some(e);
                        break;
                    }
                }
            }
            {
                let mut known = self.dirs.lock().unwrap_or_else(|e| e.into_inner());
                known.extend(done);
            }
            if let Some(err) = err {
                return Err(err);
            }
        }
        Ok(())
    }

    pub(super) async fn acquire(&mut self, force_unlock: bool) -> Result<(), String> {
        self.ensure_root_collection().await?;
        let owner = crate::storage::generate_id("lock");
        let now = now_unix_ms();
        let lease = LockLease {
            owner: owner.clone(),
            acquired_at_ms: now,
            ttl_secs: DEFAULT_LOCK_TTL_SECS,
        };
        match self.mkcol(LOCK_DIR).await? {
            StatusCode::CREATED => {
                if let Err(err) = self.put_json(LOCK_LEASE_PATH, &lease).await {
                    let _ = self.delete_inner(LOCK_DIR, false).await;
                    return Err(err);
                }
                self.lock_owner = Some(owner);
                self.lock_renewed_at_ms.store(now, Ordering::Relaxed);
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
                        let next_now = now_unix_ms();
                        let next_lease = LockLease {
                            owner: owner.clone(),
                            acquired_at_ms: next_now,
                            ttl_secs: DEFAULT_LOCK_TTL_SECS,
                        };
                        if let Err(err) = self.put_json(LOCK_LEASE_PATH, &next_lease).await {
                            let _ = self.delete_inner(LOCK_DIR, false).await;
                            return Err(err);
                        }
                        self.lock_owner = Some(owner);
                        self.lock_renewed_at_ms.store(next_now, Ordering::Relaxed);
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

    pub(super) async fn renew_lock_if_needed(&self) -> Result<(), String> {
        let Some(owner) = self.lock_owner.as_deref() else {
            return Ok(());
        };
        let last = self.lock_renewed_at_ms.load(Ordering::Relaxed);
        let now = now_unix_ms();
        if last == 0 || now.saturating_sub(last) < LOCK_RENEW_INTERVAL_MS {
            return Ok(());
        }
        if self
            .lock_renewed_at_ms
            .compare_exchange(last, now, Ordering::AcqRel, Ordering::Relaxed)
            .is_err()
        {
            return Ok(());
        }
        let lease = LockLease {
            owner: owner.to_string(),
            acquired_at_ms: now,
            ttl_secs: DEFAULT_LOCK_TTL_SECS,
        };
        if let Err(err) = self.put_json(LOCK_LEASE_PATH, &lease).await {
            let _ = self.lock_renewed_at_ms.compare_exchange(
                now,
                last,
                Ordering::AcqRel,
                Ordering::Relaxed,
            );
            return Err(err);
        }
        Ok(())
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
        let response = self
            .send_request(
                self.request(
                    Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                    LOCK_DIR,
                )
                .header("Depth", "0")
                .header("Content-Type", "application/xml")
                .body(PROPERTIES),
                true,
            )
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let bytes = bounded_bytes(response, 64 * 1024, Some(&self.cancel))
            .await
            .ok()?;
        let xml = std::str::from_utf8(&bytes).ok()?;
        extract_first_last_modified(xml)
    }

    /// 释放云端锁不受已触发的 `cancel` 阻断，确保取消同步后仍可清理自身持有的锁目录。
    pub(super) async fn release(&mut self) -> Result<(), String> {
        if let Some(expected_owner) = self.lock_owner.as_deref() {
            if let Ok(Some(bytes)) = self.get_bytes_inner(LOCK_LEASE_PATH, false).await {
                if let Ok(current) = serde_json::from_slice::<LockLease>(&bytes) {
                    if current.owner != expected_owner {
                        // 锁已被其他设备在过期后合法接管，不再误删新持锁者目录
                        self.lock_owner = None;
                        self.lock_renewed_at_ms.store(0, Ordering::Relaxed);
                        return Ok(());
                    }
                }
            }
        }
        let _ = self.delete_inner(LOCK_LEASE_PATH, false).await;
        self.delete_inner(LOCK_DIR, false).await?;
        self.lock_owner = None;
        self.lock_renewed_at_ms.store(0, Ordering::Relaxed);
        Ok(())
    }

    async fn get_bytes_inner(
        &self,
        rel: &str,
        cancellable: bool,
    ) -> Result<Option<Vec<u8>>, String> {
        let cancel_opt = cancellable.then_some(&self.cancel);
        let mut delays = RETRY_DELAYS_MS.iter().copied();
        loop {
            let response = match self
                .send_once(self.request(Method::GET, rel), cancellable)
                .await
            {
                Ok(response) => response,
                Err(err) if err == "sync_network_failed" => {
                    let Some(delay_ms) = delays.next() else {
                        return Err(err);
                    };
                    self.sleep_retry(Duration::from_millis(delay_ms), cancellable)
                        .await?;
                    continue;
                }
                Err(err) => return Err(err),
            };
            match response.status() {
                StatusCode::NOT_FOUND => return Ok(None),
                status if status.is_success() => {
                    match bounded_bytes(response, MAX_OBJECT_BYTES, cancel_opt).await {
                        Ok(bytes) => return Ok(Some(bytes)),
                        Err(err) if err == "sync_network_failed" => {
                            let Some(delay_ms) = delays.next() else {
                                return Err(err);
                            };
                            self.sleep_retry(Duration::from_millis(delay_ms), cancellable)
                                .await?;
                            continue;
                        }
                        Err(err) => return Err(err),
                    }
                }
                status => return Err(http_error(status)),
            }
        }
    }

    pub async fn get_bytes(&self, rel: &str) -> Result<Option<Vec<u8>>, String> {
        self.get_bytes_inner(rel, true).await
    }

    pub async fn put_bytes(&self, rel: &str, bytes: Vec<u8>) -> Result<(), String> {
        let status = self
            .send_request(self.request(Method::PUT, rel).body(bytes), true)
            .await?
            .status();
        if status.is_success() {
            Ok(())
        } else {
            Err(http_error(status))
        }
    }

    pub(super) async fn put_new(&self, rel: &str, bytes: Vec<u8>) -> Result<bool, String> {
        let status = self
            .send_request(
                self.request(Method::PUT, rel)
                    .header("If-None-Match", "*")
                    .body(bytes),
                true,
            )
            .await?
            .status();
        match status {
            StatusCode::PRECONDITION_FAILED => Ok(false),
            status if status.is_success() => Ok(true),
            status => Err(http_error(status)),
        }
    }

    async fn delete_inner(&self, rel: &str, cancellable: bool) -> Result<(), String> {
        let response = self
            .send_request(self.request(Method::DELETE, rel), cancellable)
            .await?;
        let status = if response.status() == StatusCode::MOVED_PERMANENTLY && !rel.ends_with('/') {
            self.send_request(
                self.request(Method::DELETE, &format!("{rel}/")),
                cancellable,
            )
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

    pub async fn delete(&self, rel: &str) -> Result<(), String> {
        self.delete_inner(rel, true).await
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
        let response = self
            .send_request(
                self.request(
                    Method::from_bytes(b"PROPFIND").expect("static DAV method"),
                    &rel,
                )
                .header("Depth", "1")
                .header("Content-Type", "application/xml")
                .body(PROPERTIES),
                true,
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
        let bytes = bounded_bytes(response, MAX_LIST_BYTES, Some(&self.cancel)).await?;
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

fn is_mkcol_ok(status: StatusCode) -> bool {
    matches!(
        status,
        StatusCode::CREATED
            | StatusCode::METHOD_NOT_ALLOWED
            | StatusCode::MOVED_PERMANENTLY
            | StatusCode::OK
            | StatusCode::NO_CONTENT
    )
}

fn collect_missing_by_depth(
    known: &HashSet<String>,
    rel_dirs: impl IntoIterator<Item = String>,
) -> BTreeMap<usize, BTreeSet<String>> {
    let mut by_depth: BTreeMap<usize, BTreeSet<String>> = BTreeMap::new();
    for raw in rel_dirs {
        let trimmed = raw.trim_matches('/');
        if trimmed.is_empty() {
            continue;
        }
        let mut path = String::new();
        let mut depth = 0usize;
        for segment in trimmed.split('/') {
            if segment.is_empty() {
                continue;
            }
            depth += 1;
            if !path.is_empty() {
                path.push('/');
            }
            path.push_str(segment);
            if !known.contains(&path) {
                by_depth.entry(depth).or_default().insert(path.clone());
            }
        }
    }
    by_depth
}

fn http_error(status: StatusCode) -> String {
    format!("sync_webdav_http:{}", status.as_u16())
}

async fn bounded_bytes(
    mut response: Response,
    limit: usize,
    cancel: Option<&CancellationToken>,
) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    loop {
        let next = if let Some(token) = cancel {
            tokio::select! {
                biased;
                () = token.cancelled() => return Err("sync_cancelled".into()),
                chunk = response.chunk() => chunk,
            }
        } else {
            response.chunk().await
        };
        let Some(chunk) = next.map_err(|_| {
            if cancel.is_some_and(CancellationToken::is_cancelled) {
                "sync_cancelled".to_string()
            } else {
                "sync_network_failed".to_string()
            }
        })?
        else {
            break;
        };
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

    #[tokio::test]
    async fn test_renew_lock_if_needed_refreshes_after_interval() {
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
        };
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut tmp = [0u8; 4096];
            let header_end = loop {
                let n = stream.read(&mut tmp).await.unwrap();
                assert!(n > 0);
                buf.extend_from_slice(&tmp[..n]);
                if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break i + 4;
                }
            };
            let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
            let len: usize = head
                .lines()
                .filter_map(|l| l.split_once(':'))
                .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
                .and_then(|(_, v)| v.trim().parse().ok())
                .unwrap_or(0);
            while buf.len() - header_end < len {
                let n = stream.read(&mut tmp).await.unwrap();
                assert!(n > 0);
                buf.extend_from_slice(&tmp[..n]);
            }
            let body: LockLease =
                serde_json::from_slice(&buf[header_end..header_end + len]).unwrap();
            stream
                .write_all(
                    b"HTTP/1.1 201 Created\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .await
                .unwrap();
            (head, body)
        });

        let mut dav = WebDav::new(&cfg(&format!("http://{addr}/dav"))).unwrap();
        let now = now_unix_ms();
        dav.lock_owner = Some("lock-test-owner".into());
        dav.lock_renewed_at_ms
            .store(now.saturating_sub(1_000), Ordering::Relaxed);
        // 未到 200s 续租阈值，不触发任何网络请求
        dav.renew_lock_if_needed().await.unwrap();

        // 超过 200s 阈值后自动刷新 lock.json
        let stale = now.saturating_sub(LOCK_RENEW_INTERVAL_MS + 1_000);
        dav.lock_renewed_at_ms.store(stale, Ordering::Relaxed);
        dav.renew_lock_if_needed().await.unwrap();
        let (head, lease) = server.await.unwrap();
        assert!(head.starts_with("PUT /dav/Yggdrasill/ygg-sync-lock/lock.json "));
        assert_eq!(lease.owner, "lock-test-owner");
        assert_eq!(lease.ttl_secs, DEFAULT_LOCK_TTL_SECS);
        assert!(lease.acquired_at_ms >= now);
        assert!(dav.lock_renewed_at_ms.load(Ordering::Relaxed) >= now);
    }
}
