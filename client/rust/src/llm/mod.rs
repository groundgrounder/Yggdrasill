use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;

pub const HEADER_SESSION_ID: &str = "x-session-id";
pub const CLIENT_USER_AGENT: &str = concat!("Yggdrasill/", env!("CARGO_PKG_VERSION"));

fn format_ses_hex16(bytes: [u8; 16]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(4 + 32);
    out.push_str("ses_");
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

/// Normalize or generate a privacy-safe ASCII `x-session-id` header value.
pub fn resolve_session_header_value(raw: Option<&str>) -> String {
    if let Some(trimmed) = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter(|s| !s.eq_ignore_ascii_case("null") && !s.eq_ignore_ascii_case("undefined"))
    {
        if trimmed.starts_with("ses_")
            && (8..=128).contains(&trimmed.len())
            && trimmed.bytes().all(|b| (0x21..=0x7E).contains(&b))
        {
            return trimmed.to_string();
        }
        let digest = Sha256::digest(trimmed.as_bytes());
        let mut prefix = [0u8; 16];
        prefix.copy_from_slice(&digest[..16]);
        return format_ses_hex16(prefix);
    }

    let mut random_bytes = [0u8; 16];
    if SystemRandom::new().fill(&mut random_bytes).is_ok() {
        return format_ses_hex16(random_bytes);
    }

    let mut hasher = Sha256::new();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    hasher.update(nanos.to_le_bytes());
    hasher.update(
        NEXT_INSTANCE_ID
            .fetch_add(1, Ordering::Relaxed)
            .to_le_bytes(),
    );
    let digest = hasher.finalize();
    random_bytes.copy_from_slice(&digest[..16]);
    format_ses_hex16(random_bytes)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LlmResponseMode {
    Text,
    JsonSchema,
    PromptJson,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmMessage {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct LlmStreamRequest {
    pub request_id: String,
    pub endpoint_url: String,
    pub api_key: String,
    pub model: String,
    pub messages: Vec<LlmMessage>,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    pub response_mode: LlmResponseMode,
    pub json_schema_name: Option<String>,
    pub json_schema_json: Option<String>,
    pub extra_headers: Vec<(String, String)>,
}

fn is_sensitive_header_name(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "authorization"
            | "proxy-authorization"
            | "x-api-key"
            | "api-key"
            | "x-auth-token"
            | "x-goog-api-key"
            | "cookie"
    )
}

fn collect_sensitive_secrets(api_key: &str, extra_headers: &[(String, String)]) -> Vec<String> {
    let mut secrets: Vec<String> = Vec::new();
    let trimmed_key = api_key.trim();
    if !trimmed_key.is_empty() {
        secrets.push(trimmed_key.to_owned());
    }
    for (name, value) in extra_headers {
        if is_sensitive_header_name(name) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                secrets.push(trimmed.to_owned());
            }
        }
    }
    secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    secrets.dedup();
    secrets
}

fn redact_secrets(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_owned();
    for secret in secrets {
        if !secret.is_empty() {
            out = out.replace(secret, "<redacted>");
        }
    }
    out
}

fn redact_key(text: &str, api_key: &str) -> String {
    let secrets = collect_sensitive_secrets(api_key, &[]);
    redact_secrets(text, &secrets)
}

fn apply_request_headers(
    headers: &mut HeaderMap,
    api_key: &str,
    extra_headers: &[(String, String)],
) -> Result<(), String> {
    if !api_key.trim().is_empty() {
        let auth_value = HeaderValue::from_str(&format!("Bearer {}", api_key.trim()))
            .map_err(|_| "API Key 包含无效 HTTP 头字符，请检查是否含换行或控制字符".to_string())?;
        headers.insert(AUTHORIZATION, auth_value);
    }
    for (name, value) in extra_headers {
        let trimmed_name = name.trim();
        if trimmed_name.eq_ignore_ascii_case(HEADER_SESSION_ID) {
            let normalized = resolve_session_header_value(Some(value));
            let header_val = HeaderValue::from_str(&normalized)
                .map_err(|e| format!("无效自定义请求头值 {trimmed_name}：{e}"))?;
            headers.insert(HeaderName::from_static(HEADER_SESSION_ID), header_val);
            continue;
        }
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|e| format!("无效自定义请求头名称 {name}：{e}"))?;
        let header_val =
            HeaderValue::from_str(value).map_err(|e| format!("无效自定义请求头值 {name}：{e}"))?;
        headers.insert(header_name, header_val);
    }
    if !headers.contains_key(HEADER_SESSION_ID) {
        let generated = resolve_session_header_value(None);
        let header_val =
            HeaderValue::from_str(&generated).map_err(|e| format!("生成会话请求头失败：{e}"))?;
        headers.insert(HeaderName::from_static(HEADER_SESSION_ID), header_val);
    }
    Ok(())
}

async fn read_bounded_error_body(
    response: reqwest::Response,
    limit: usize,
    cancel_token: Option<&CancellationToken>,
) -> Option<Vec<u8>> {
    let mut err_stream = response.bytes_stream();
    let mut detail_bytes = Vec::new();
    while detail_bytes.len() < limit {
        let next_chunk = if let Some(cancel) = cancel_token {
            tokio::select! {
                biased;
                _ = cancel.cancelled() => return None,
                chunk = tokio::time::timeout(LLM_ERROR_BODY_TIMEOUT, err_stream.next()) => chunk,
            }
        } else {
            tokio::time::timeout(LLM_ERROR_BODY_TIMEOUT, err_stream.next()).await
        };
        let chunk = match next_chunk {
            Ok(Some(Ok(bytes))) => bytes,
            _ => break,
        };
        let take = (limit - detail_bytes.len()).min(chunk.len());
        detail_bytes.extend_from_slice(&chunk[..take]);
    }
    Some(detail_bytes)
}

impl fmt::Debug for LlmStreamRequest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let secrets = collect_sensitive_secrets(&self.api_key, &self.extra_headers);
        f.debug_struct("LlmStreamRequest")
            .field("request_id", &redact_secrets(&self.request_id, &secrets))
            .field(
                "endpoint_url",
                &redact_secrets(&self.endpoint_url, &secrets),
            )
            .field(
                "api_key",
                &if self.api_key.is_empty() {
                    "<empty>"
                } else {
                    "<redacted>"
                },
            )
            .field("model", &redact_secrets(&self.model, &secrets))
            .field("messages_len", &self.messages.len())
            .field("temperature", &self.temperature)
            .field("max_tokens", &self.max_tokens)
            .field("reasoning_effort", &self.reasoning_effort)
            .field("response_mode", &self.response_mode)
            .field(
                "json_schema_name",
                &self
                    .json_schema_name
                    .as_deref()
                    .map(|name| redact_secrets(name, &secrets)),
            )
            .field("has_json_schema", &self.json_schema_json.is_some())
            .field("extra_headers_len", &self.extra_headers.len())
            .finish()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LlmStreamEventKind {
    Delta,
    ReasoningDelta,
    Done,
    Cancelled,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmStreamEvent {
    pub request_id: String,
    pub kind: LlmStreamEventKind,
    pub delta: String,
    pub finish_reason: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmConnectionTestResult {
    pub ok: bool,
    pub elapsed_ms: u64,
    pub preview: String,
    pub error: Option<String>,
}

type ActiveEntry = (u64, CancellationToken);

static NEXT_INSTANCE_ID: AtomicU64 = AtomicU64::new(1);
static ACTIVE_REQUESTS: OnceLock<Mutex<HashMap<String, ActiveEntry>>> = OnceLock::new();
static HTTP_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn active_registry() -> &'static Mutex<HashMap<String, ActiveEntry>> {
    ACTIVE_REQUESTS.get_or_init(|| Mutex::new(HashMap::new()))
}

const LLM_CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const LLM_FIRST_RESPONSE_TIMEOUT: Duration = Duration::from_secs(120);
const LLM_CHUNK_IDLE_TIMEOUT: Duration = Duration::from_secs(120);
const LLM_ERROR_BODY_TIMEOUT: Duration = Duration::from_secs(15);
const LLM_ERROR_BODY_LIMIT: usize = 16 * 1024;
const LLM_TEST_CONNECTION_TIMEOUT: Duration = Duration::from_secs(30);

fn shared_http_client() -> Result<&'static reqwest::Client, String> {
    let client = HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .use_rustls_tls()
            .user_agent(CLIENT_USER_AGENT)
            .connect_timeout(LLM_CONNECT_TIMEOUT)
            .pool_idle_timeout(Duration::from_secs(30))
            .tcp_keepalive(Duration::from_secs(30))
            .http2_keep_alive_interval(Duration::from_secs(20))
            .http2_keep_alive_timeout(Duration::from_secs(15))
            .http2_keep_alive_while_idle(false)
            .build()
            .map_err(|e| format!("初始化 rustls HTTP 客户端失败：{e}"))
    });
    match client {
        Ok(c) => Ok(c),
        Err(e) => Err(e.clone()),
    }
}

pub(crate) struct ActiveRequestGuard {
    request_id: String,
    instance_id: u64,
}

impl ActiveRequestGuard {
    pub(crate) fn register(request_id: &str) -> Result<(Self, CancellationToken), String> {
        let instance_id = NEXT_INSTANCE_ID.fetch_add(1, Ordering::Relaxed);
        let cancel_token = CancellationToken::new();
        {
            let mut map = active_registry()
                .lock()
                .map_err(|_| "锁定取消注册表失败".to_string())?;
            if let Some((_, prev_token)) =
                map.insert(request_id.to_string(), (instance_id, cancel_token.clone()))
            {
                prev_token.cancel();
            }
        }
        Ok((
            Self {
                request_id: request_id.to_string(),
                instance_id,
            },
            cancel_token,
        ))
    }
}

impl Drop for ActiveRequestGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = active_registry().lock() {
            if map
                .get(&self.request_id)
                .is_some_and(|(id, _)| *id == self.instance_id)
            {
                map.remove(&self.request_id);
            }
        }
    }
}

pub fn cancel_request(request_id: &str) -> bool {
    if let Ok(mut map) = active_registry().lock() {
        if let Some((_, token)) = map.remove(request_id) {
            token.cancel();
            return true;
        }
    }
    false
}

/// 规范化 OpenAI 兼容聊天补全端点 URL（若仅填到 `/v1` 或基地址，自动补齐 `/chat/completions`）。
pub fn normalize_chat_endpoint(raw_url: &str) -> String {
    let trimmed = raw_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.ends_with("/chat/completions") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/chat/completions")
    }
}

/// 规范化 OpenAI 兼容模型列表端点 URL（将 `/v1`、`/v1/` 或 `/v1/chat/completions` 统一归一为 `/v1/models`）。
pub fn normalize_models_endpoint(raw_url: &str) -> String {
    let trimmed = raw_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.ends_with("/models") {
        return trimmed.to_string();
    }
    if let Some(base) = trimmed.strip_suffix("/chat/completions") {
        let base = base.trim_end_matches('/');
        if base.is_empty() {
            return String::new();
        }
        return format!("{base}/models");
    }
    format!("{trimmed}/models")
}

/// 规范化思考档位值：仅当为 `"low"` / `"medium"` / `"high"` 时返回有效值；默认或空值返回 `None`。
pub fn normalize_reasoning_effort(raw: Option<&str>) -> Option<&'static str> {
    match raw?.trim().to_ascii_lowercase().as_str() {
        "low" => Some("low"),
        "medium" => Some("medium"),
        "high" => Some("high"),
        _ => None,
    }
}

/// 读取 OpenAI 兼容端点可用模型 ID 列表（去重并稳定排序，严禁泄露 API Key）。
pub async fn list_models(endpoint_url: &str, api_key: &str) -> Result<Vec<String>, String> {
    list_models_inner(endpoint_url, api_key)
        .await
        .map_err(|msg| redact_key(&msg, api_key))
}

async fn list_models_inner(endpoint_url: &str, api_key: &str) -> Result<Vec<String>, String> {
    let endpoint = normalize_models_endpoint(endpoint_url);
    if endpoint.is_empty() {
        return Err("请先填写 API Base URL".to_string());
    }

    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
    if !api_key.trim().is_empty() {
        let auth_value = HeaderValue::from_str(&format!("Bearer {}", api_key.trim()))
            .map_err(|_| "API Key 包含无效 HTTP 头字符，请检查是否含换行或控制字符".to_string())?;
        headers.insert(AUTHORIZATION, auth_value);
    }

    let client = shared_http_client()?;
    let response = client
        .get(&endpoint)
        .timeout(Duration::from_secs(15))
        .headers(headers)
        .send()
        .await
        .map_err(|e| format!("读取模型列表失败：{e}"))?;

    let status = response.status();
    if !status.is_success() {
        let detail_bytes = read_bounded_error_body(response, LLM_ERROR_BODY_LIMIT, None)
            .await
            .unwrap_or_default();
        let detail = if detail_bytes.is_empty() {
            "<无法读取错误体>".to_string()
        } else {
            String::from_utf8_lossy(&detail_bytes).into_owned()
        };
        let trimmed: String = detail.trim().chars().take(240).collect();
        return Err(format!("HTTP {}：{}", status.as_u16(), trimmed));
    }

    let payload: Value = response
        .json()
        .await
        .map_err(|e| format!("解析模型列表 JSON 失败：{e}"))?;

    let items = payload
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| payload.as_array())
        .ok_or_else(|| "模型列表响应缺少 data 数组".to_string())?;

    let mut unique = BTreeSet::new();
    for item in items {
        let id = item
            .get("id")
            .and_then(Value::as_str)
            .or_else(|| item.as_str())
            .map(str::trim)
            .unwrap_or_default();
        if !id.is_empty() {
            unique.insert(id.to_string());
        }
    }

    Ok(unique.into_iter().collect())
}

pub fn build_request_body(req: &LlmStreamRequest) -> Result<Value, String> {
    if req.model.trim().is_empty() {
        return Err("LLM 请求缺少 model".to_string());
    }
    let mut messages: Vec<Value> = req
        .messages
        .iter()
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();

    if req.response_mode == LlmResponseMode::PromptJson {
        let mut instruction =
            "请仅输出一个合法的 JSON 对象，不要包含 Markdown 代码块或任何额外解释文本。"
                .to_string();
        if let Some(schema_raw) = req
            .json_schema_json
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            instruction.push_str("\n必须严格遵循以下 JSON Schema：\n");
            instruction.push_str(schema_raw.trim());
        }

        if let Some(first_sys) = messages
            .iter_mut()
            .find(|m| m.get("role").and_then(Value::as_str) == Some("system"))
        {
            let existing = first_sys
                .get("content")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let merged = if existing.trim().is_empty() {
                instruction
            } else {
                format!("{existing}\n\n{instruction}")
            };
            first_sys["content"] = Value::String(merged);
        } else {
            messages.insert(0, json!({ "role": "system", "content": instruction }));
        }
    }

    let mut body = json!({
        "model": req.model,
        "messages": messages,
        "stream": true,
    });

    if let Some(temp) = req.temperature {
        body["temperature"] = json!(temp);
    }
    if let Some(max_tokens) = req.max_tokens {
        body["max_tokens"] = json!(max_tokens);
    }
    if let Some(effort) = normalize_reasoning_effort(req.reasoning_effort.as_deref()) {
        body["reasoning_effort"] = json!(effort);
    }

    if req.response_mode == LlmResponseMode::JsonSchema {
        let schema_raw = req
            .json_schema_json
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "JsonSchema 模式缺少 json_schema_json".to_string())?;
        let schema_value: Value = serde_json::from_str(schema_raw)
            .map_err(|e| format!("json_schema_json 不是合法 JSON：{e}"))?;
        let name = req
            .json_schema_name
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("yggdrasill_response");
        body["response_format"] = json!({
            "type": "json_schema",
            "json_schema": {
                "name": name,
                "strict": true,
                "schema": schema_value,
            }
        });
    }

    Ok(body)
}

#[derive(Debug)]
struct SseParser {
    utf8_pending: Vec<u8>,
    buffer: String,
    event_type: Option<String>,
    data_lines: Vec<String>,
    max_buffer_bytes: usize,
}

impl Default for SseParser {
    fn default() -> Self {
        Self::with_buffer_limit(MAX_SSE_BUFFER_BYTES)
    }
}

#[derive(Debug, PartialEq, Eq)]
struct ParsedSseFrame {
    event: Option<String>,
    data: String,
}

impl SseParser {
    fn with_buffer_limit(max_buffer_bytes: usize) -> Self {
        Self {
            utf8_pending: Vec::new(),
            buffer: String::new(),
            event_type: None,
            data_lines: Vec::new(),
            max_buffer_bytes,
        }
    }

    fn inflight_bytes(&self) -> usize {
        self.utf8_pending.len()
            + self.buffer.len()
            + self.data_lines.iter().map(String::len).sum::<usize>()
    }

    fn check_buffer_limit(&self) -> Result<(), ChatStreamError> {
        if self.inflight_bytes() > self.max_buffer_bytes {
            return Err(stream_size_limit_error());
        }
        Ok(())
    }

    fn decode_utf8_incremental(&mut self, chunk: &[u8]) {
        if chunk.is_empty() {
            return;
        }
        self.utf8_pending.extend_from_slice(chunk);
        loop {
            match std::str::from_utf8(&self.utf8_pending) {
                Ok(valid) => {
                    self.buffer.push_str(valid);
                    self.utf8_pending.clear();
                    break;
                }
                Err(err) => {
                    let valid_up_to = err.valid_up_to();
                    if valid_up_to > 0 {
                        if let Ok(valid) = std::str::from_utf8(&self.utf8_pending[..valid_up_to]) {
                            self.buffer.push_str(valid);
                        }
                    }
                    if let Some(error_len) = err.error_len() {
                        // 确认为非法字节序列，而非分片截断尾部
                        self.buffer.push('\u{FFFD}');
                        self.utf8_pending.drain(..valid_up_to + error_len);
                        if self.utf8_pending.is_empty() {
                            break;
                        }
                    } else {
                        // 尾部为不完整的多字节 UTF-8 序列，保留至下个网络分片补全
                        if valid_up_to > 0 {
                            self.utf8_pending.drain(..valid_up_to);
                        }
                        break;
                    }
                }
            }
        }
    }

    fn push_bytes(&mut self, chunk: &[u8]) -> Result<Vec<ParsedSseFrame>, ChatStreamError> {
        self.decode_utf8_incremental(chunk);
        let mut frames = Vec::new();

        while let Some(pos) = self.buffer.find('\n') {
            let mut line = self.buffer[..pos].to_string();
            self.buffer.drain(..=pos);
            if line.ends_with('\r') {
                line.pop();
            }
            if let Some(frame) = self.process_line(&line) {
                frames.push(frame);
            }
        }
        self.check_buffer_limit()?;
        Ok(frames)
    }

    fn flush(&mut self) -> Vec<ParsedSseFrame> {
        if !self.utf8_pending.is_empty() {
            let leftover = std::mem::take(&mut self.utf8_pending);
            self.buffer.push_str(&String::from_utf8_lossy(&leftover));
        }
        let mut frames = Vec::new();
        if !self.buffer.is_empty() {
            let mut rem = std::mem::take(&mut self.buffer);
            if rem.ends_with('\r') {
                rem.pop();
            }
            if let Some(frame) = self.process_line(&rem) {
                frames.push(frame);
            }
        }
        if let Some(frame) = self.dispatch_current() {
            frames.push(frame);
        }
        frames
    }

    fn process_line(&mut self, line: &str) -> Option<ParsedSseFrame> {
        if line.is_empty() {
            return self.dispatch_current();
        }
        if line.starts_with(':') {
            return None;
        }
        let (field, raw_value) = match line.split_once(':') {
            Some((k, v)) => (k, v.strip_prefix(' ').unwrap_or(v)),
            None => (line, ""),
        };
        match field {
            "event" => {
                self.event_type = Some(raw_value.to_string());
            }
            "data" => {
                self.data_lines.push(raw_value.to_string());
            }
            _ => {}
        }
        None
    }

    fn dispatch_current(&mut self) -> Option<ParsedSseFrame> {
        let event = self.event_type.take();
        if self.data_lines.is_empty() {
            return None;
        }
        let data = self.data_lines.join("\n");
        self.data_lines.clear();
        Some(ParsedSseFrame { event, data })
    }
}

fn extract_reasoning_text(obj: &Value) -> Option<String> {
    if let Some(text) = obj.get("reasoning_content").and_then(Value::as_str) {
        if !text.is_empty() {
            return Some(text.to_owned());
        }
    }
    if let Some(text) = obj.get("reasoning").and_then(Value::as_str) {
        if !text.is_empty() {
            return Some(text.to_owned());
        }
    }
    if let Some(details) = obj.get("reasoning_details").and_then(Value::as_array) {
        let mut combined = String::new();
        for detail in details {
            if detail.get("type").and_then(Value::as_str) == Some("reasoning.text") {
                if let Some(text) = detail.get("text").and_then(Value::as_str) {
                    combined.push_str(text);
                }
            }
        }
        if !combined.is_empty() {
            return Some(combined);
        }
    }
    None
}

fn extract_completion_message(choice: &Value) -> Option<&Value> {
    choice
        .get("message")
        .filter(|v| v.is_object())
        .or_else(|| choice.get("delta").filter(|v| v.is_object()))
}

fn build_choice_events(
    request_id: &str,
    msg_obj: Option<&Value>,
    finish_reason: Option<String>,
) -> Vec<LlmStreamEvent> {
    let reasoning = msg_obj.and_then(extract_reasoning_text);
    let content = msg_obj
        .and_then(|d| d.get("content"))
        .and_then(Value::as_str)
        .unwrap_or_default();

    let mut events = Vec::new();
    if let Some(r) = reasoning {
        events.push(LlmStreamEvent {
            request_id: request_id.to_string(),
            kind: LlmStreamEventKind::ReasoningDelta,
            delta: r,
            finish_reason: None,
            error: None,
        });
    }
    if !content.is_empty() || finish_reason.is_some() {
        events.push(LlmStreamEvent {
            request_id: request_id.to_string(),
            kind: LlmStreamEventKind::Delta,
            delta: content.to_string(),
            finish_reason,
            error: None,
        });
    }
    events
}

fn interpret_sse_frame(
    request_id: &str,
    frame: ParsedSseFrame,
) -> Result<Vec<LlmStreamEvent>, String> {
    let trimmed = frame.data.trim();
    if trimmed == "[DONE]" {
        return Ok(vec![LlmStreamEvent {
            request_id: request_id.to_string(),
            kind: LlmStreamEventKind::Done,
            delta: String::new(),
            finish_reason: Some("stop".to_string()),
            error: None,
        }]);
    }

    if frame.event.as_deref() == Some("error") {
        return Err(format!("SSE error 事件：{trimmed}"));
    }

    let payload: Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("SSE JSON 解析失败：{e}（原文：{trimmed}）"))?;

    if let Some(err_obj) = payload.get("error").filter(|v| !v.is_null()) {
        let msg = err_obj
            .get("message")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .unwrap_or_else(|| err_obj.to_string());
        return Err(format!("上游模型错误：{msg}"));
    }

    let choice = payload
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first());

    let delta_obj = choice.and_then(|c| c.get("delta"));
    let finish_reason = choice
        .and_then(|c| c.get("finish_reason"))
        .and_then(Value::as_str)
        .map(ToString::to_string);

    Ok(build_choice_events(request_id, delta_obj, finish_reason))
}

fn is_json_content_type(headers: &HeaderMap) -> bool {
    headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|ct| ct.to_ascii_lowercase().contains("application/json"))
}

enum BodyReadOutcome {
    Bytes(Vec<u8>),
    Cancelled,
}

async fn read_bounded_json_body(
    response: reqwest::Response,
    limit: usize,
    cancel_token: &CancellationToken,
    idle_timeout_msg: &'static str,
    read_err_msg: &'static str,
) -> Result<BodyReadOutcome, ChatStreamError> {
    let mut stream = response.bytes_stream();
    let mut buf = Vec::new();
    loop {
        let next_chunk = tokio::select! {
            biased;
            _ = cancel_token.cancelled() => return Ok(BodyReadOutcome::Cancelled),
            chunk = tokio::time::timeout(LLM_CHUNK_IDLE_TIMEOUT, stream.next()) => match chunk {
                Ok(item) => item,
                Err(_) => return Err(ChatStreamError::Failed(idle_timeout_msg.to_string())),
            },
        };
        let Some(chunk) = next_chunk else {
            return Ok(BodyReadOutcome::Bytes(buf));
        };
        let bytes = chunk.map_err(|_| ChatStreamError::Failed(read_err_msg.to_string()))?;
        if buf.len().saturating_add(bytes.len()) > limit {
            return Err(stream_size_limit_error());
        }
        buf.extend_from_slice(&bytes);
    }
}

fn parse_non_sse_completion_value(raw: &[u8], had_overflow: bool) -> Result<Value, String> {
    if had_overflow {
        return Err("上游 HTTP 200 未返回有效 SSE 流，且响应体超过大小上限".to_string());
    }
    let text = String::from_utf8_lossy(raw);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("上游返回了空响应体（HTTP 200，未收到 SSE 或 JSON 数据）".to_string());
    }
    let payload: Value = serde_json::from_str(trimmed).map_err(|_| {
        "上游 HTTP 200 未返回有效 SSE 流或 JSON 补全，请检查 API 地址或代理响应".to_string()
    })?;
    if let Some(err_obj) = payload.get("error").filter(|v| !v.is_null()) {
        let msg = err_obj
            .get("message")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .unwrap_or_else(|| err_obj.to_string());
        return Err(format!("上游模型错误：{msg}"));
    }
    let has_valid_choice = payload
        .get("choices")
        .and_then(Value::as_array)
        .is_some_and(|arr| !arr.is_empty() && arr[0].is_object());
    if !has_valid_choice {
        return Err("上游 HTTP 200 JSON 缺少有效 choices 数组，无法解析补全结果".to_string());
    }
    Ok(payload)
}

fn interpret_completion_payload(request_id: &str, payload: &Value) -> Vec<LlmStreamEvent> {
    let choice = payload
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first());
    let msg = choice.and_then(extract_completion_message);
    let finish_reason = choice
        .and_then(|c| c.get("finish_reason"))
        .and_then(Value::as_str)
        .map(ToString::to_string);
    let mut events = build_choice_events(request_id, msg, finish_reason.clone());
    events.push(LlmStreamEvent {
        request_id: request_id.to_string(),
        kind: LlmStreamEventKind::Done,
        delta: String::new(),
        finish_reason: Some(finish_reason.unwrap_or_else(|| "stop".to_string())),
        error: None,
    });
    events
}

fn emit_stream_error(
    request_id: &str,
    message: &str,
    on_event: &mut impl FnMut(LlmStreamEvent) -> Result<(), String>,
) {
    let _ = on_event(LlmStreamEvent {
        request_id: request_id.to_string(),
        kind: LlmStreamEventKind::Error,
        delta: String::new(),
        finish_reason: None,
        error: Some(message.to_string()),
    });
}

fn record_raw_fallback(buf: &mut Vec<u8>, overflowed: &mut bool, chunk: &[u8], limit: usize) {
    if *overflowed {
        return;
    }
    if buf.len().saturating_add(chunk.len()) > limit {
        buf.clear();
        *overflowed = true;
        return;
    }
    buf.extend_from_slice(chunk);
}

pub async fn stream_chat_completion<F>(req: LlmStreamRequest, mut on_event: F) -> Result<(), String>
where
    F: FnMut(LlmStreamEvent) -> Result<(), String>,
{
    let request_id = req.request_id.clone();
    let secrets = collect_sensitive_secrets(&req.api_key, &req.extra_headers);
    let mut emitted_error = false;
    let result = stream_chat_completion_inner(req, |mut event| {
        if event.kind == LlmStreamEventKind::Error {
            emitted_error = true;
        }
        event.error = event
            .error
            .map(|message| redact_secrets(&message, &secrets));
        on_event(event)
    })
    .await;
    match result {
        Ok(()) => Ok(()),
        Err(message) => {
            let redacted = redact_secrets(&message, &secrets);
            if !emitted_error {
                let _ = on_event(LlmStreamEvent {
                    request_id,
                    kind: LlmStreamEventKind::Error,
                    delta: String::new(),
                    finish_reason: None,
                    error: Some(redacted.clone()),
                });
            }
            Err(redacted)
        }
    }
}

async fn stream_chat_completion_inner<F>(
    req: LlmStreamRequest,
    mut on_event: F,
) -> Result<(), String>
where
    F: FnMut(LlmStreamEvent) -> Result<(), String>,
{
    if req.request_id.trim().is_empty() {
        return Err("LLM 请求缺少 request_id".to_string());
    }
    if req.endpoint_url.trim().starts_with("ygg-cli://") {
        let (_guard, cancel_token) = ActiveRequestGuard::register(&req.request_id)?;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            return crate::cli_agent::llm_bridge::stream_cli_completion(
                req,
                cancel_token,
                on_event,
            )
            .await;
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = cancel_token;
            let msg = "当前平台（移动端）不支持本机 CLI Agent 生成通道".to_string();
            let _ = on_event(LlmStreamEvent {
                request_id: req.request_id,
                kind: LlmStreamEventKind::Error,
                delta: String::new(),
                finish_reason: None,
                error: Some(msg.clone()),
            });
            return Err(msg);
        }
    }
    let endpoint = normalize_chat_endpoint(&req.endpoint_url);
    if endpoint.is_empty() {
        return Err("LLM 请求缺少 endpoint_url".to_string());
    }

    let body = build_request_body(&req)?;
    let (_guard, cancel_token) = ActiveRequestGuard::register(&req.request_id)?;

    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
    apply_request_headers(&mut headers, &req.api_key, &req.extra_headers)?;

    let client = shared_http_client()?;
    let request_future = tokio::time::timeout(
        LLM_FIRST_RESPONSE_TIMEOUT,
        client.post(&endpoint).headers(headers).json(&body).send(),
    );

    let response = tokio::select! {
        biased;
        _ = cancel_token.cancelled() => {
            let _ = on_event(LlmStreamEvent {
                request_id: req.request_id.clone(),
                kind: LlmStreamEventKind::Cancelled,
                delta: String::new(),
                finish_reason: Some("cancelled".to_string()),
                error: None,
            });
            return Ok(());
        }
        res = request_future => match res {
            Ok(Ok(resp)) => resp,
            Ok(Err(e)) => return Err(format!("HTTP 请求失败：{e}")),
            Err(_) => return Err("HTTP 请求等待响应超时".to_string()),
        },
    };

    let status = response.status();
    if !status.is_success() {
        let Some(detail_bytes) =
            read_bounded_error_body(response, LLM_ERROR_BODY_LIMIT, Some(&cancel_token)).await
        else {
            let _ = on_event(LlmStreamEvent {
                request_id: req.request_id.clone(),
                kind: LlmStreamEventKind::Cancelled,
                delta: String::new(),
                finish_reason: Some("cancelled".to_string()),
                error: None,
            });
            return Ok(());
        };
        let detail = if detail_bytes.is_empty() {
            "<无错误详情>".to_string()
        } else {
            String::from_utf8_lossy(&detail_bytes).into_owned()
        };
        let err_text = format!("HTTP {}：{}", status.as_u16(), detail.trim());
        let _ = on_event(LlmStreamEvent {
            request_id: req.request_id.clone(),
            kind: LlmStreamEventKind::Error,
            delta: String::new(),
            finish_reason: None,
            error: Some(err_text.clone()),
        });
        return Err(err_text);
    }

    if is_json_content_type(response.headers()) {
        let body_bytes = match read_bounded_json_body(
            response,
            MAX_STREAM_DECODED_BYTES,
            &cancel_token,
            "读取响应体空闲超时（长时间未收到数据）",
            "读取 JSON 响应体失败",
        )
        .await
        {
            Ok(BodyReadOutcome::Bytes(bytes)) => bytes,
            Ok(BodyReadOutcome::Cancelled) => {
                let _ = on_event(LlmStreamEvent {
                    request_id: req.request_id.clone(),
                    kind: LlmStreamEventKind::Cancelled,
                    delta: String::new(),
                    finish_reason: Some("cancelled".to_string()),
                    error: None,
                });
                return Ok(());
            }
            Err(err) => {
                let err_msg = err.message();
                emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                return Err(err_msg);
            }
        };
        let payload = match parse_non_sse_completion_value(&body_bytes, false) {
            Ok(val) => val,
            Err(err_msg) => {
                emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                return Err(err_msg);
            }
        };
        for ev in interpret_completion_payload(&req.request_id, &payload) {
            on_event(ev)?;
        }
        return Ok(());
    }

    let mut parser = SseParser::default();
    let mut stream = response.bytes_stream();
    let mut emitted_done = false;
    let mut valid_sse_frames: usize = 0;
    let mut raw_fallback = Vec::new();
    let mut raw_fallback_overflow = false;

    loop {
        tokio::select! {
            biased;
            _ = cancel_token.cancelled() => {
                let _ = on_event(LlmStreamEvent {
                    request_id: req.request_id.clone(),
                    kind: LlmStreamEventKind::Cancelled,
                    delta: String::new(),
                    finish_reason: Some("cancelled".to_string()),
                    error: None,
                });
                return Ok(());
            }
            next_chunk = tokio::time::timeout(LLM_CHUNK_IDLE_TIMEOUT, stream.next()) => {
                let next_chunk = match next_chunk {
                    Ok(item) => item,
                    Err(_) => {
                        let err_msg = "读取 SSE 流空闲超时（长时间未收到数据）".to_string();
                        emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                        return Err(err_msg);
                    }
                };
                match next_chunk {
                    Some(Ok(bytes)) => {
                        if valid_sse_frames == 0 {
                            record_raw_fallback(
                                &mut raw_fallback,
                                &mut raw_fallback_overflow,
                                &bytes,
                                MAX_SSE_BUFFER_BYTES,
                            );
                        }
                        let frames = match parser.push_bytes(&bytes) {
                            Ok(frames) => frames,
                            Err(err) => {
                                let err_msg = err.message();
                                emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                                return Err(err_msg);
                            }
                        };
                        for frame in frames {
                            if valid_sse_frames == 0 && !raw_fallback.is_empty() {
                                raw_fallback.clear();
                                raw_fallback.shrink_to_fit();
                            }
                            valid_sse_frames += 1;
                            match interpret_sse_frame(&req.request_id, frame) {
                                Ok(events) => {
                                    for ev in events {
                                        let is_done = ev.kind == LlmStreamEventKind::Done;
                                        on_event(ev)?;
                                        if is_done {
                                            return Ok(());
                                        }
                                    }
                                }
                                Err(err_msg) => {
                                    emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                                    return Err(err_msg);
                                }
                            }
                        }
                    }
                    Some(Err(err)) => {
                        let err_msg = format!("读取 SSE 流失败：{err}");
                        emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                        return Err(err_msg);
                    }
                    None => {
                        for frame in parser.flush() {
                            if valid_sse_frames == 0 && !raw_fallback.is_empty() {
                                raw_fallback.clear();
                                raw_fallback.shrink_to_fit();
                            }
                            valid_sse_frames += 1;
                            match interpret_sse_frame(&req.request_id, frame) {
                                Ok(events) => {
                                    for ev in events {
                                        if ev.kind == LlmStreamEventKind::Done {
                                            emitted_done = true;
                                        }
                                        on_event(ev)?;
                                    }
                                }
                                Err(err_msg) => {
                                    emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                                    return Err(err_msg);
                                }
                            }
                        }
                        if valid_sse_frames == 0 {
                            let payload =
                                match parse_non_sse_completion_value(&raw_fallback, raw_fallback_overflow) {
                                    Ok(val) => val,
                                    Err(err_msg) => {
                                        emit_stream_error(&req.request_id, &err_msg, &mut on_event);
                                        return Err(err_msg);
                                    }
                                };
                            for ev in interpret_completion_payload(&req.request_id, &payload) {
                                on_event(ev)?;
                            }
                            return Ok(());
                        }
                        if !emitted_done {
                            on_event(LlmStreamEvent {
                                request_id: req.request_id.clone(),
                                kind: LlmStreamEventKind::Done,
                                delta: String::new(),
                                finish_reason: Some("eof".to_string()),
                                error: None,
                            })?;
                        }
                        return Ok(());
                    }
                }
            }
        }
    }
}

#[derive(Default, Serialize)]
pub(crate) struct FunctionCall {
    pub id: String,
    #[serde(rename = "type")]
    kind: &'static str,
    pub function: FunctionArguments,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra_content: Option<Value>,
}

#[derive(Default, Serialize)]
pub(crate) struct FunctionArguments {
    pub name: String,
    pub arguments: String,
}

#[derive(Default)]
pub(crate) struct StreamingChatResponse {
    pub content: String,
    pub calls: BTreeMap<u32, FunctionCall>,
    pub reasoning_content: String,
    pub has_reasoning_content_field: bool,
    pub reasoning: String,
    pub has_reasoning_field: bool,
    pub reasoning_details: Vec<Value>,
    pub finish_reason: Option<String>,
    decoded_bytes: usize,
}

#[derive(Debug)]
pub(crate) enum ChatStreamError {
    Cancelled,
    ToolsUnsupported(u16),
    Failed(String),
}

impl ChatStreamError {
    fn message(self) -> String {
        match self {
            ChatStreamError::Cancelled => "轮次已取消".into(),
            ChatStreamError::ToolsUnsupported(status) => {
                format!("模型不支持原生工具调用（HTTP {status}）")
            }
            ChatStreamError::Failed(message) => message,
        }
    }
}

const MAX_STREAM_WIRE_BYTES: usize = 128 * 1024 * 1024;
const MAX_STREAM_DECODED_BYTES: usize = 16 * 1024 * 1024;
const MAX_SSE_BUFFER_BYTES: usize = 8 * 1024 * 1024;
const STREAM_SIZE_LIMIT_MESSAGE: &str = "模型流式响应超过大小上限";

#[derive(Debug, Clone, Copy)]
struct StreamLimits {
    max_wire_bytes: usize,
    max_decoded_bytes: usize,
    max_sse_buffer_bytes: usize,
}

impl Default for StreamLimits {
    fn default() -> Self {
        Self {
            max_wire_bytes: MAX_STREAM_WIRE_BYTES,
            max_decoded_bytes: MAX_STREAM_DECODED_BYTES,
            max_sse_buffer_bytes: MAX_SSE_BUFFER_BYTES,
        }
    }
}

fn stream_size_limit_error() -> ChatStreamError {
    ChatStreamError::Failed(STREAM_SIZE_LIMIT_MESSAGE.to_string())
}

fn reserve_decoded(
    current: usize,
    added: usize,
    limits: &StreamLimits,
) -> Result<usize, ChatStreamError> {
    let next = current.saturating_add(added);
    if next > limits.max_decoded_bytes {
        return Err(stream_size_limit_error());
    }
    Ok(next)
}

fn json_string_content_len(text: &str) -> usize {
    let mut len = 0;
    for ch in text.chars() {
        len += match ch {
            '"' | '\\' | '\u{08}' | '\u{0c}' | '\n' | '\r' | '\t' => 2,
            ch if (ch as u32) < 0x20 => 6,
            ch => ch.len_utf8(),
        };
    }
    len
}

fn json_serialized_len(value: &Value) -> usize {
    match value {
        Value::Null => 4,
        Value::Bool(true) => 4,
        Value::Bool(false) => 5,
        Value::Number(number) => number.to_string().len(),
        Value::String(text) => json_string_content_len(text) + 2,
        Value::Array(items) => {
            2 + items.iter().map(json_serialized_len).sum::<usize>() + items.len().saturating_sub(1)
        }
        Value::Object(map) => {
            2 + map
                .iter()
                .map(|(key, value)| json_string_content_len(key) + 3 + json_serialized_len(value))
                .sum::<usize>()
                + map.len().saturating_sub(1)
        }
    }
}

fn merge_reasoning_text(last: &mut Value, incoming: &Value) -> Option<usize> {
    let last_map = last.as_object_mut()?;
    let new_map = incoming.as_object()?;
    if last_map.get("type").and_then(Value::as_str) != Some("reasoning.text")
        || new_map.get("type").and_then(Value::as_str) != Some("reasoning.text")
    {
        return None;
    }
    if last_map.contains_key("signature") || new_map.contains_key("signature") {
        return None;
    }
    let new_text = new_map.get("text").and_then(Value::as_str)?;
    last_map.get("text").and_then(Value::as_str)?;
    if last_map.len() != new_map.len() {
        return None;
    }
    for (key, value) in last_map.iter() {
        if key == "text" {
            continue;
        }
        if new_map.get(key) != Some(value) {
            return None;
        }
    }
    let added = json_string_content_len(new_text);
    match last_map.get_mut("text") {
        Some(Value::String(previous)) => previous.push_str(new_text),
        _ => return None,
    }
    Some(added)
}

fn unsupported_tools(body: &str) -> bool {
    let body = body.to_ascii_lowercase();
    let tool_parameter = body.contains("tools")
        || body.contains("tool_choice")
        || body.contains("function calling")
        || body.contains("tool calling");
    let unsupported = [
        "support",
        "unknown",
        "unrecognized",
        "unsupported",
        "not allowed",
        "unexpected",
        "extra inputs",
        "invalid parameter",
        "not available",
        "not permitted",
        "not implemented",
        "不支持",
    ]
    .iter()
    .any(|keyword| body.contains(keyword));
    tool_parameter && unsupported
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentStreamDelta<'a> {
    Content(&'a str),
    Reasoning(&'a str),
}

impl StreamingChatResponse {
    fn accept_choice_payload(
        &mut self,
        choice: &Value,
        payload: &Value,
        limits: &StreamLimits,
        on_delta: &mut impl FnMut(AgentStreamDelta<'_>),
    ) -> Result<(), ChatStreamError> {
        if let Some(reason) = choice["finish_reason"].as_str() {
            self.finish_reason = Some(reason.to_owned());
        }
        let mut decoded = self.decoded_bytes;
        let content_to_emit = payload["content"].as_str().filter(|text| !text.is_empty());
        if let Some(text) = payload["content"].as_str() {
            decoded = reserve_decoded(decoded, text.len(), limits)?;
            self.content.push_str(text);
        }
        if let Some(text) = payload["reasoning_content"].as_str() {
            decoded = reserve_decoded(decoded, text.len(), limits)?;
            self.has_reasoning_content_field = true;
            self.reasoning_content.push_str(text);
        }
        if let Some(text) = payload["reasoning"].as_str() {
            decoded = reserve_decoded(decoded, text.len(), limits)?;
            self.has_reasoning_field = true;
            self.reasoning.push_str(text);
        }
        if let Some(details) = payload["reasoning_details"].as_array() {
            for detail in details {
                let merged_added = self
                    .reasoning_details
                    .last_mut()
                    .and_then(|last| merge_reasoning_text(last, detail));
                if let Some(added) = merged_added {
                    decoded = reserve_decoded(decoded, added, limits)?;
                    continue;
                }
                decoded = reserve_decoded(decoded, json_serialized_len(detail), limits)?;
                self.reasoning_details.push(detail.clone());
            }
        }
        for (pos, call) in payload["tool_calls"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            let index = match call.get("index") {
                Some(val) if !val.is_null() => val
                    .as_u64()
                    .and_then(|v| u32::try_from(v).ok())
                    .filter(|index| *index < 64)
                    .ok_or_else(|| {
                        ChatStreamError::Failed("模型返回了无效的工具调用索引".into())
                    })?,
                _ => u32::try_from(pos)
                    .ok()
                    .filter(|index| *index < 64)
                    .ok_or_else(|| {
                        ChatStreamError::Failed("模型返回了无效的工具调用索引".into())
                    })?,
            };
            let pending = self.calls.entry(index).or_default();
            pending.kind = "function";
            if let Some(id) = call["id"].as_str().filter(|id| *id != pending.id) {
                decoded = reserve_decoded(decoded, id.len(), limits)?;
                pending.id.push_str(id);
            }
            let function = &call["function"];
            if let Some(name) = function["name"]
                .as_str()
                .filter(|name| *name != pending.function.name)
            {
                decoded = reserve_decoded(decoded, name.len(), limits)?;
                pending.function.name.push_str(name);
            }
            let arguments = function["arguments"].as_str().unwrap_or_default();
            if !arguments.is_empty() {
                decoded = reserve_decoded(decoded, arguments.len(), limits)?;
                pending.function.arguments.push_str(arguments);
            }
            let extra = &call["extra_content"];
            let has_extra = match extra {
                Value::Null => false,
                Value::Object(fields) => !fields.is_empty(),
                Value::Array(items) => !items.is_empty(),
                Value::String(text) => !text.is_empty(),
                _ => true,
            };
            if has_extra {
                decoded = reserve_decoded(decoded, json_serialized_len(extra), limits)?;
                pending.extra_content = Some(extra.clone());
            }
        }
        let reasoning_to_emit = extract_reasoning_text(payload);
        self.decoded_bytes = decoded;
        if let Some(reasoning) = reasoning_to_emit {
            on_delta(AgentStreamDelta::Reasoning(&reasoning));
        }
        if let Some(content) = content_to_emit {
            on_delta(AgentStreamDelta::Content(content));
        }
        Ok(())
    }

    fn accept_frame(
        &mut self,
        frame: ParsedSseFrame,
        limits: &StreamLimits,
        on_delta: &mut impl FnMut(AgentStreamDelta<'_>),
    ) -> Result<bool, ChatStreamError> {
        if frame.data.trim() == "[DONE]" {
            return Ok(true);
        }
        let data: Value = serde_json::from_str(frame.data.trim())
            .map_err(|_| ChatStreamError::Failed("模型返回了无效的 SSE JSON".into()))?;
        if frame.event.as_deref() == Some("error")
            || data.get("error").is_some_and(|v| !v.is_null())
        {
            return Err(ChatStreamError::Failed("模型返回了 SSE 错误".into()));
        }
        let choice = &data["choices"][0];
        let delta = &choice["delta"];
        self.accept_choice_payload(choice, delta, limits, on_delta)?;
        Ok(false)
    }

    fn accept_completion_json(
        &mut self,
        data: &Value,
        limits: &StreamLimits,
        on_delta: &mut impl FnMut(AgentStreamDelta<'_>),
    ) -> Result<(), ChatStreamError> {
        let choice = &data["choices"][0];
        let empty = Value::Null;
        let payload = extract_completion_message(choice).unwrap_or(&empty);
        self.accept_choice_payload(choice, payload, limits, on_delta)
    }
}

pub(crate) async fn stream_agent_chat(
    request: &LlmStreamRequest,
    body: Value,
    cancel: &CancellationToken,
    on_delta: impl FnMut(AgentStreamDelta<'_>),
) -> Result<StreamingChatResponse, ChatStreamError> {
    stream_agent_chat_with_limits(request, body, cancel, on_delta, StreamLimits::default()).await
}

async fn stream_agent_chat_with_limits(
    request: &LlmStreamRequest,
    body: Value,
    cancel: &CancellationToken,
    mut on_delta: impl FnMut(AgentStreamDelta<'_>),
    limits: StreamLimits,
) -> Result<StreamingChatResponse, ChatStreamError> {
    let endpoint = normalize_chat_endpoint(&request.endpoint_url);
    if endpoint.is_empty() || request.model.trim().is_empty() {
        return Err(ChatStreamError::Failed("请填写模型和 API Base URL".into()));
    }
    let has_tools = body.get("tools").is_some();
    let client = shared_http_client().map_err(ChatStreamError::Failed)?;
    let secrets = collect_sensitive_secrets(&request.api_key, &request.extra_headers);
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
    apply_request_headers(&mut headers, &request.api_key, &request.extra_headers)
        .map_err(|msg| ChatStreamError::Failed(redact_secrets(&msg, &secrets)))?;
    let http = client.post(endpoint).headers(headers).json(&body);
    let response = tokio::select! {
        biased;
        _ = cancel.cancelled() => return Err(ChatStreamError::Cancelled),
        response = tokio::time::timeout(LLM_FIRST_RESPONSE_TIMEOUT, http.send()) => match response {
            Ok(Ok(resp)) => resp,
            Ok(Err(e)) => {
                let kind = if e.is_timeout() { "超时" } else if e.is_connect() { "连接失败" } else { "请求失败" };
                return Err(ChatStreamError::Failed(format!("模型 HTTP {kind}")));
            }
            Err(_) => return Err(ChatStreamError::Failed("模型 HTTP 响应超时".into())),
        },
    };
    let status = response.status();
    if !status.is_success() {
        if has_tools && matches!(status.as_u16(), 400 | 404 | 422) {
            let Some(detail) =
                read_bounded_error_body(response, LLM_ERROR_BODY_LIMIT, Some(cancel)).await
            else {
                return Err(ChatStreamError::Cancelled);
            };
            if unsupported_tools(&String::from_utf8_lossy(&detail)) {
                return Err(ChatStreamError::ToolsUnsupported(status.as_u16()));
            }
        }
        return Err(ChatStreamError::Failed(format!(
            "模型 HTTP {}",
            status.as_u16()
        )));
    }
    let is_json = is_json_content_type(response.headers());
    if is_json {
        let json_limit = limits.max_wire_bytes.min(MAX_STREAM_DECODED_BYTES);
        let body_bytes = match read_bounded_json_body(
            response,
            json_limit,
            cancel,
            "模型 JSON 响应空闲超时",
            "读取模型 JSON 响应失败",
        )
        .await?
        {
            BodyReadOutcome::Bytes(bytes) => bytes,
            BodyReadOutcome::Cancelled => return Err(ChatStreamError::Cancelled),
        };
        let payload = parse_non_sse_completion_value(&body_bytes, false)
            .map_err(|msg| ChatStreamError::Failed(redact_secrets(&msg, &secrets)))?;
        let mut parsed = StreamingChatResponse::default();
        parsed.accept_completion_json(&payload, &limits, &mut on_delta)?;
        return Ok(parsed);
    }

    let mut bytes = response.bytes_stream();
    let mut parser = SseParser::with_buffer_limit(limits.max_sse_buffer_bytes);
    let mut response = StreamingChatResponse::default();
    let mut total: usize = 0;
    let mut valid_sse_frames: usize = 0;
    let fallback_limit = limits.max_sse_buffer_bytes.min(limits.max_wire_bytes);
    let mut raw_fallback = Vec::new();
    let mut raw_fallback_overflow = false;
    loop {
        let chunk = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(ChatStreamError::Cancelled),
            chunk = tokio::time::timeout(LLM_CHUNK_IDLE_TIMEOUT, bytes.next()) => match chunk {
                Ok(item) => item,
                Err(_) => return Err(ChatStreamError::Failed("模型 SSE 流空闲超时".into())),
            },
        };
        let Some(chunk) = chunk else {
            for frame in parser.flush() {
                if valid_sse_frames == 0 && !raw_fallback.is_empty() {
                    raw_fallback.clear();
                    raw_fallback.shrink_to_fit();
                }
                valid_sse_frames += 1;
                if response.accept_frame(frame, &limits, &mut on_delta)? {
                    break;
                }
            }
            if valid_sse_frames == 0 {
                let payload = parse_non_sse_completion_value(&raw_fallback, raw_fallback_overflow)
                    .map_err(|msg| ChatStreamError::Failed(redact_secrets(&msg, &secrets)))?;
                response.accept_completion_json(&payload, &limits, &mut on_delta)?;
            }
            return Ok(response);
        };
        let chunk = chunk.map_err(|_| ChatStreamError::Failed("读取模型 SSE 流失败".into()))?;
        total = total.saturating_add(chunk.len());
        if total > limits.max_wire_bytes {
            return Err(stream_size_limit_error());
        }
        if valid_sse_frames == 0 {
            record_raw_fallback(
                &mut raw_fallback,
                &mut raw_fallback_overflow,
                &chunk,
                fallback_limit,
            );
        }
        for frame in parser.push_bytes(&chunk)? {
            if valid_sse_frames == 0 && !raw_fallback.is_empty() {
                raw_fallback.clear();
                raw_fallback.shrink_to_fit();
            }
            valid_sse_frames += 1;
            if response.accept_frame(frame, &limits, &mut on_delta)? {
                return Ok(response);
            }
        }
    }
}

/// 最小模型连通性测试：发送极短聊天请求并返回连通状态与耗时（严禁泄露 API Key）。
pub async fn test_connection(
    endpoint_url: String,
    api_key: String,
    model: String,
) -> LlmConnectionTestResult {
    let started = Instant::now();
    let endpoint = normalize_chat_endpoint(&endpoint_url);
    if endpoint.is_empty() {
        return LlmConnectionTestResult {
            ok: false,
            elapsed_ms: started.elapsed().as_millis() as u64,
            preview: String::new(),
            error: Some("请先填写 API Base URL".to_string()),
        };
    }
    if model.trim().is_empty() {
        return LlmConnectionTestResult {
            ok: false,
            elapsed_ms: started.elapsed().as_millis() as u64,
            preview: String::new(),
            error: Some("请先填写模型名称".to_string()),
        };
    }

    let req = LlmStreamRequest {
        request_id: format!(
            "conn-test-{}",
            NEXT_INSTANCE_ID.fetch_add(1, Ordering::Relaxed)
        ),
        endpoint_url: endpoint,
        api_key,
        model: model.trim().to_string(),
        messages: vec![LlmMessage {
            role: "user".to_string(),
            content: "请仅回复 OK".to_string(),
        }],
        temperature: Some(0.0),
        max_tokens: Some(16),
        reasoning_effort: None,
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let req_id = req.request_id.clone();
    let api_key = req.api_key.clone();
    let mut content_preview = String::new();
    let mut reasoning_preview = String::new();
    let result = tokio::time::timeout(
        LLM_TEST_CONNECTION_TIMEOUT,
        stream_chat_completion(req, |ev| {
            match ev.kind {
                LlmStreamEventKind::Delta => content_preview.push_str(&ev.delta),
                LlmStreamEventKind::ReasoningDelta => reasoning_preview.push_str(&ev.delta),
                _ => {}
            }
            Ok(())
        }),
    )
    .await;
    match result {
        Ok(Ok(())) => {
            let trimmed_content = content_preview.trim();
            let trimmed_reasoning = reasoning_preview.trim();
            if trimmed_content.is_empty() && trimmed_reasoning.is_empty() {
                LlmConnectionTestResult {
                    ok: false,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    preview: String::new(),
                    error: Some("上游未返回正文或思考内容，请检查模型配置或网关响应".to_string()),
                }
            } else {
                let chosen = if !trimmed_content.is_empty() {
                    trimmed_content
                } else {
                    trimmed_reasoning
                };
                LlmConnectionTestResult {
                    ok: true,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    preview: redact_key(chosen, &api_key).chars().take(60).collect(),
                    error: None,
                }
            }
        }
        Ok(Err(err)) => LlmConnectionTestResult {
            ok: false,
            elapsed_ms: started.elapsed().as_millis() as u64,
            preview: String::new(),
            error: Some(err),
        },
        Err(_) => {
            cancel_request(&req_id);
            LlmConnectionTestResult {
                ok: false,
                elapsed_ms: started.elapsed().as_millis() as u64,
                preview: String::new(),
                error: Some("连接测试超时（30 秒内未收到响应）".to_string()),
            }
        }
    }
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    #[test]
    fn test_sse_parser_incremental_utf8_multibyte_split() {
        let mut parser = SseParser::default();
        let raw_line = "data: {\"choices\":[{\"delta\":{\"content\":\"世界树与桃园结义🌳\"}}]}\n\n";
        let bytes = raw_line.as_bytes();

        // 逐字节推送，确保每个 3 字节汉字和 4 字节表情都被切开跨分片
        let mut frames = Vec::new();
        for b in bytes {
            frames.extend(parser.push_bytes(&[*b]).unwrap());
        }
        frames.extend(parser.flush());

        assert_eq!(frames.len(), 1);
        assert!(
            !frames[0].data.contains('\u{FFFD}'),
            "增量 UTF-8 解码不得出现 U+FFFD：{}",
            frames[0].data
        );
        let mut events = interpret_sse_frame("utf8-test", frames.remove(0)).expect("解析帧失败");
        assert_eq!(events.len(), 1);
        let ev = events.remove(0);
        assert_eq!(ev.delta, "世界树与桃园结义🌳");
    }

    #[test]
    fn test_sse_parser_3byte_cjk_exact_split_1_plus_2() {
        let mut parser = SseParser::default();
        // "世" 的 UTF-8 为 [0xE4, 0xB8, 0x96]，拆成 [..0xE4] 和 [0xB8, 0x96..]
        let mut part1 = b"data: ".to_vec();
        part1.push(0xE4);
        let mut part2 = vec![0xB8, 0x96];
        part2.extend_from_slice("界树\n\n".as_bytes());

        assert!(parser.push_bytes(&part1).unwrap().is_empty());
        let frames = parser.push_bytes(&part2).unwrap();
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].data, "世界树");
        assert!(!frames[0].data.contains('\u{FFFD}'));
    }

    fn stream_test_request(endpoint: String) -> LlmStreamRequest {
        LlmStreamRequest {
            request_id: format!(
                "unit-stream-test-{}",
                NEXT_INSTANCE_ID.fetch_add(1, Ordering::Relaxed)
            ),
            endpoint_url: endpoint,
            api_key: "sk-unit-test-private".into(),
            model: "test-model".into(),
            messages: vec![LlmMessage {
                role: "user".into(),
                content: "hi".into(),
            }],
            temperature: None,
            max_tokens: None,
            reasoning_effort: None,
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![],
        }
    }

    async fn mock_sse_body(body: String) -> (String, tokio::task::JoinHandle<()>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        let handle = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(pos) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                    break pos + 4;
                }
            };
            let headers = String::from_utf8_lossy(&request[..body_start]);
            let size: usize = headers
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse().unwrap())
                })
                .unwrap();
            while request.len() < body_start + size {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
            }
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(body.as_bytes()).await.unwrap();
        });
        (endpoint, handle)
    }

    async fn expect_stream_limit_error(limits: StreamLimits, body: String) {
        let (endpoint, handle) = mock_sse_body(body).await;
        let request = stream_test_request(endpoint);
        let cancel = CancellationToken::new();
        let result =
            stream_agent_chat_with_limits(&request, json!({}), &cancel, |_| {}, limits).await;
        handle.await.unwrap();
        let Err(ChatStreamError::Failed(message)) = result else {
            panic!("应返回流式大小上限错误");
        };
        assert_eq!(message, "模型流式响应超过大小上限");
    }

    #[tokio::test]
    async fn test_stream_wire_limit_rejects_oversized_raw_sse() {
        let body = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"content":"0123456789abcdef"}}]})
        );
        assert!(body.len() > 32);
        expect_stream_limit_error(
            StreamLimits {
                max_wire_bytes: 32,
                ..Default::default()
            },
            body,
        )
        .await;
    }

    #[tokio::test]
    async fn test_stream_decoded_limit_rejects_oversized_decoded_payload() {
        let body = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"content":"0123456789abcdef"}}]})
        );
        expect_stream_limit_error(
            StreamLimits {
                max_decoded_bytes: 8,
                ..Default::default()
            },
            body,
        )
        .await;
    }

    #[tokio::test]
    async fn test_stream_sse_buffer_limit_rejects_newline_free_stream() {
        let body = format!("data: {}", "x".repeat(64));
        assert!(!body.contains('\n'));
        expect_stream_limit_error(
            StreamLimits {
                max_sse_buffer_bytes: 16,
                ..Default::default()
            },
            body,
        )
        .await;
    }

    fn delta_frame(delta: Value) -> ParsedSseFrame {
        ParsedSseFrame {
            event: None,
            data: json!({"choices":[{"delta":delta}]}).to_string(),
        }
    }

    fn accept_delta(response: &mut StreamingChatResponse, delta: Value) {
        response
            .accept_frame(delta_frame(delta), &StreamLimits::default(), &mut |_| {})
            .unwrap();
    }

    #[test]
    fn test_reasoning_details_merges_adjacent_same_metadata_text() {
        let mut response = StreamingChatResponse::default();
        for text in ["甲", "乙", "丙"] {
            accept_delta(
                &mut response,
                json!({
                    "reasoning_details": [
                        {"type":"reasoning.text","text":text,"index":0,"id":"block-1"}
                    ]
                }),
            );
        }
        assert_eq!(
            response.reasoning_details,
            vec![json!({
                "type":"reasoning.text",
                "text":"甲乙丙",
                "index":0,
                "id":"block-1"
            })]
        );
    }

    #[test]
    fn test_reasoning_details_never_merges_incompatible_items() {
        let mut response = StreamingChatResponse::default();
        let cases = [
            json!({"type":"reasoning.text","text":"a","index":0}),
            json!({"type":"reasoning.encrypted","data":"opaque"}),
            json!({"type":"reasoning.encrypted","data":"opaque"}),
            json!({"type":"reasoning.text","text":"s1","signature":"sig","index":0}),
            json!({"type":"reasoning.text","text":"s2","signature":"sig","index":0}),
            json!({"type":"reasoning.text","text":"u1","index":0}),
            json!({"type":"reasoning.text","text":"i1","index":1}),
            json!({"type":"reasoning.text","text":"i2","index":2}),
            json!({"type":"reasoning.text","text":"m1","index":3,"id":"a"}),
            json!({"type":"reasoning.text","text":"m2","index":3,"id":"b"}),
            json!({"type":"reasoning.text","text":"z1","index":4}),
            json!({"type":"reasoning.text","text":"z2","index":4}),
        ];
        for detail in cases {
            accept_delta(&mut response, json!({"reasoning_details": [detail]}));
        }
        let expected = vec![
            json!({"type":"reasoning.text","text":"a","index":0}),
            json!({"type":"reasoning.encrypted","data":"opaque"}),
            json!({"type":"reasoning.encrypted","data":"opaque"}),
            json!({"type":"reasoning.text","text":"s1","signature":"sig","index":0}),
            json!({"type":"reasoning.text","text":"s2","signature":"sig","index":0}),
            json!({"type":"reasoning.text","text":"u1","index":0}),
            json!({"type":"reasoning.text","text":"i1","index":1}),
            json!({"type":"reasoning.text","text":"i2","index":2}),
            json!({"type":"reasoning.text","text":"m1","index":3,"id":"a"}),
            json!({"type":"reasoning.text","text":"m2","index":3,"id":"b"}),
            json!({"type":"reasoning.text","text":"z1z2","index":4}),
        ];
        assert_eq!(response.reasoning_details, expected);
    }

    #[test]
    fn test_active_request_guard_instance_isolation() {
        let req_id = "guard-isolation-test-req";
        let (guard_old, token_old) = ActiveRequestGuard::register(req_id).unwrap();
        let (guard_new, token_new) = ActiveRequestGuard::register(req_id).unwrap();

        // 同 request_id 顶替后，旧令牌已取消、新令牌仍存活
        assert!(token_old.is_cancelled());
        assert!(!token_new.is_cancelled());

        // 旧守卫晚退出时，绝不能误删新请求的取消令牌
        drop(guard_old);
        assert!(!token_new.is_cancelled());

        // 此时主动取消应精准命中新请求
        assert!(cancel_request(req_id));
        assert!(token_new.is_cancelled());
        drop(guard_new);
    }

    #[test]
    fn test_llm_stream_request_debug_redacts_api_key() {
        let secret = "sk-live-super-secret-token-987654321";
        let req = LlmStreamRequest {
            request_id: "dbg-1".to_string(),
            endpoint_url: "https://api.example.com/v1".to_string(),
            api_key: secret.to_string(),
            model: "test-model".to_string(),
            messages: vec![LlmMessage {
                role: "user".to_string(),
                content: "hi".to_string(),
            }],
            temperature: Some(0.7),
            max_tokens: Some(128),
            reasoning_effort: None,
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![],
        };
        let rendered = format!("{req:?}");
        assert!(
            !rendered.contains(secret),
            "Debug 输出绝不能包含原始 API Key：{rendered}"
        );
        assert!(rendered.contains("<redacted>"), "实际 Debug：{rendered}");

        let empty_req = LlmStreamRequest {
            api_key: String::new(),
            ..req
        };
        let rendered_empty = format!("{empty_req:?}");
        assert!(
            rendered_empty.contains("<empty>"),
            "空密钥应显示 <empty>：{rendered_empty}"
        );
    }

    async fn mock_http_response(
        status_line: &str,
        content_type: &str,
        body: String,
    ) -> (String, tokio::task::JoinHandle<String>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        let status_line = status_line.to_string();
        let content_type = content_type.to_string();
        let handle = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(pos) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                    break pos + 4;
                }
            };
            let raw_headers = String::from_utf8_lossy(&request[..body_start]).into_owned();
            let size: usize = raw_headers
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse().unwrap())
                })
                .unwrap_or(0);
            while request.len() < body_start + size {
                let n = socket.read(&mut buf).await.unwrap();
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..n]);
            }
            let header = format!(
                "HTTP/1.1 {status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(body.as_bytes()).await.unwrap();
            raw_headers
        });
        (endpoint, handle)
    }

    #[tokio::test]
    async fn test_list_models_error_body_is_bounded() {
        let oversized = format!("boom-{}", "x".repeat(64 * 1024));
        let (endpoint, handle) =
            mock_http_response("500 Internal Server Error", "text/plain", oversized).await;
        let err = list_models(&endpoint, "sk-models-secret")
            .await
            .unwrap_err();
        handle.await.unwrap();
        assert!(err.starts_with("HTTP 500：boom-"), "实际错误：{err}");
        assert!(err.chars().count() <= 260, "错误文本过长：{}", err.len());

        let (endpoint2, handle2) = mock_http_response(
            "500 Internal Server Error",
            "text/plain",
            "y".repeat(64 * 1024),
        )
        .await;
        let resp = shared_http_client()
            .unwrap()
            .get(format!("{endpoint2}/models"))
            .send()
            .await
            .unwrap();
        let bytes = read_bounded_error_body(resp, LLM_ERROR_BODY_LIMIT, None)
            .await
            .unwrap();
        handle2.await.unwrap();
        assert_eq!(bytes.len(), LLM_ERROR_BODY_LIMIT);
    }

    #[tokio::test]
    async fn test_extra_headers_redacted_and_forwarded_in_agent_stream() {
        let header_secret = "x-custom-secret-token-abcdef";
        let err_body = format!("echoed {header_secret} and sk-unit-test-private");
        let (endpoint, handle) =
            mock_http_response("401 Unauthorized", "text/plain", err_body).await;
        let mut req = stream_test_request(endpoint);
        req.extra_headers = vec![
            ("X-API-Key".into(), header_secret.into()),
            ("X-Custom-Tag".into(), "ygg-tag".into()),
        ];
        let debug_text = format!("{req:?}");
        assert!(!debug_text.contains(header_secret));
        let err = stream_chat_completion(req.clone(), |_| Ok(()))
            .await
            .unwrap_err();
        let raw_headers = handle.await.unwrap();
        assert!(!err.contains(header_secret), "敏感头泄露：{err}");
        assert!(!err.contains("sk-unit-test-private"), "API Key 泄露：{err}");
        assert!(raw_headers.to_ascii_lowercase().contains("x-api-key:"));

        let sse_body = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"content":"ok"}}]})
        );
        let (endpoint2, handle2) =
            mock_http_response("200 OK", "text/event-stream", sse_body).await;
        req.endpoint_url = endpoint2;
        let cancel = CancellationToken::new();
        let resp = stream_agent_chat_with_limits(
            &req,
            json!({}),
            &cancel,
            |_| {},
            StreamLimits::default(),
        )
        .await
        .unwrap();
        let raw_headers2 = handle2.await.unwrap();
        assert_eq!(resp.content, "ok");
        assert!(
            raw_headers2
                .to_ascii_lowercase()
                .contains("x-custom-tag: ygg-tag"),
            "agent 流式请求未透传 extra_headers：{raw_headers2}"
        );
        assert!(
            raw_headers2
                .to_ascii_lowercase()
                .contains(&format!("x-api-key: {header_secret}")),
            "agent 流式请求未透传 X-API-Key：{raw_headers2}"
        );
    }

    fn extract_header_value(raw_headers: &str, target: &str) -> Option<String> {
        raw_headers.lines().find_map(|line| {
            let (name, value) = line.split_once(':')?;
            name.trim()
                .eq_ignore_ascii_case(target)
                .then(|| value.trim().to_string())
        })
    }

    fn is_hashed_ses_id(value: &str) -> bool {
        value.len() == 36
            && value.starts_with("ses_")
            && value[4..]
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    }

    #[test]
    fn test_resolve_session_header_value() {
        let passthrough = "ses_0123456789abcdef_custom-ID";
        assert_eq!(resolve_session_header_value(Some(passthrough)), passthrough);
        assert_eq!(
            resolve_session_header_value(Some(&format!("  {passthrough}  "))),
            passthrough
        );

        let too_short = resolve_session_header_value(Some("ses_123"));
        assert!(is_hashed_ses_id(&too_short));
        assert_ne!(too_short, "ses_123");

        let structured_key = "novel:雨夜长街:第一章-秘密标题";
        let hashed_a = resolve_session_header_value(Some(structured_key));
        let hashed_b = resolve_session_header_value(Some(structured_key));
        assert_eq!(hashed_a, hashed_b);
        assert!(is_hashed_ses_id(&hashed_a));
        assert!(!hashed_a.contains("雨夜长街"));
        assert!(!hashed_a.contains("秘密标题"));
        assert!(!hashed_a.contains("novel:"));

        let other_hashed = resolve_session_header_value(Some("novel:雨夜长街:第二章"));
        assert_ne!(hashed_a, other_hashed);

        for empty in [None, Some(""), Some("   "), Some("null"), Some("UNDEFINED")] {
            let first = resolve_session_header_value(empty);
            let second = resolve_session_header_value(empty);
            assert!(is_hashed_ses_id(&first), "unexpected id: {first}");
            assert!(is_hashed_ses_id(&second), "unexpected id: {second}");
            assert_ne!(first, second);
        }
    }

    #[tokio::test]
    async fn test_transport_sends_user_agent_and_session_headers() {
        // list_models sends User-Agent
        let (models_ep, models_handle) = mock_http_response(
            "200 OK",
            "application/json",
            r#"{"data":[{"id":"m1"}]}"#.into(),
        )
        .await;
        let models = list_models(&models_ep, "sk-test").await.unwrap();
        assert_eq!(models, vec!["m1".to_string()]);
        let models_headers = models_handle.await.unwrap();
        assert_eq!(
            extract_header_value(&models_headers, "user-agent").as_deref(),
            Some(CLIENT_USER_AGENT)
        );

        // Two test_connection calls send User-Agent and distinct random x-session-id values
        let ok_sse = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"content":"OK"}}]})
        );
        let (tc_ep1, tc_handle1) =
            mock_http_response("200 OK", "text/event-stream", ok_sse.clone()).await;
        let tc1 = test_connection(tc_ep1, "sk-test".into(), "m1".into()).await;
        assert!(tc1.ok);
        let tc_headers1 = tc_handle1.await.unwrap();

        let (tc_ep2, tc_handle2) =
            mock_http_response("200 OK", "text/event-stream", ok_sse.clone()).await;
        let tc2 = test_connection(tc_ep2, "sk-test".into(), "m1".into()).await;
        assert!(tc2.ok);
        let tc_headers2 = tc_handle2.await.unwrap();

        assert_eq!(
            extract_header_value(&tc_headers1, "user-agent").as_deref(),
            Some(CLIENT_USER_AGENT)
        );
        assert_eq!(
            extract_header_value(&tc_headers2, "user-agent").as_deref(),
            Some(CLIENT_USER_AGENT)
        );
        let tc_ses1 = extract_header_value(&tc_headers1, HEADER_SESSION_ID).unwrap();
        let tc_ses2 = extract_header_value(&tc_headers2, HEADER_SESSION_ID).unwrap();
        assert!(is_hashed_ses_id(&tc_ses1));
        assert!(is_hashed_ses_id(&tc_ses2));
        assert_ne!(tc_ses1, tc_ses2);

        // stream_chat_completion and stream_agent_chat normalize structured session keys deterministically
        let session_key = "play:雾港档案:存档甲";
        let expected_ses = resolve_session_header_value(Some(session_key));
        let (s_ep1, s_handle1) =
            mock_http_response("200 OK", "text/event-stream", ok_sse.clone()).await;
        let mut req1 = stream_test_request(s_ep1);
        req1.extra_headers = vec![("X-Session-Id".into(), session_key.into())];
        stream_chat_completion(req1, |_| Ok(())).await.unwrap();
        let s_headers1 = s_handle1.await.unwrap();

        let (s_ep2, s_handle2) = mock_http_response("200 OK", "text/event-stream", ok_sse).await;
        let mut req2 = stream_test_request(s_ep2);
        req2.extra_headers = vec![(HEADER_SESSION_ID.into(), session_key.into())];
        let cancel = CancellationToken::new();
        stream_agent_chat_with_limits(&req2, json!({}), &cancel, |_| {}, StreamLimits::default())
            .await
            .unwrap();
        let s_headers2 = s_handle2.await.unwrap();

        assert_eq!(
            extract_header_value(&s_headers1, "user-agent").as_deref(),
            Some(CLIENT_USER_AGENT)
        );
        assert_eq!(
            extract_header_value(&s_headers2, "user-agent").as_deref(),
            Some(CLIENT_USER_AGENT)
        );
        assert_eq!(
            extract_header_value(&s_headers1, HEADER_SESSION_ID).as_deref(),
            Some(expected_ses.as_str())
        );
        assert_eq!(
            extract_header_value(&s_headers2, HEADER_SESSION_ID).as_deref(),
            Some(expected_ses.as_str())
        );
    }

    #[tokio::test]
    async fn test_stream_chat_completion_emits_error_on_preflight_and_connect_failure() {
        // Missing request_id
        let mut req_no_id = stream_test_request("http://127.0.0.1:9/v1".into());
        req_no_id.request_id = String::new();
        let mut events = Vec::new();
        let err = stream_chat_completion(req_no_id, |ev| {
            events.push(ev);
            Ok(())
        })
        .await
        .unwrap_err();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, LlmStreamEventKind::Error);
        assert_eq!(events[0].error.as_deref(), Some(err.as_str()));

        // Invalid HTTP header value containing secret api_key
        let bad_key = "sk-bad-secret\r\nInjected: 1";
        let mut req_bad_header = stream_test_request("http://127.0.0.1:9/v1".into());
        req_bad_header.api_key = bad_key.into();
        let mut events_header = Vec::new();
        let err_header = stream_chat_completion(req_bad_header, |ev| {
            events_header.push(ev);
            Ok(())
        })
        .await
        .unwrap_err();
        assert_eq!(events_header.len(), 1);
        assert_eq!(events_header[0].kind, LlmStreamEventKind::Error);
        assert!(!err_header.contains(bad_key));
        assert_eq!(events_header[0].error.as_deref(), Some(err_header.as_str()));

        // Connection failure (bind ephemeral port then drop listener)
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dead_addr = listener.local_addr().unwrap();
        drop(listener);
        let req_dead = stream_test_request(format!("http://{dead_addr}/v1"));
        let mut events_dead = Vec::new();
        let err_dead = stream_chat_completion(req_dead, |ev| {
            events_dead.push(ev);
            Ok(())
        })
        .await
        .unwrap_err();
        assert_eq!(events_dead.len(), 1);
        assert_eq!(events_dead[0].kind, LlmStreamEventKind::Error);
        assert_eq!(events_dead[0].error.as_deref(), Some(err_dead.as_str()));
        assert!(err_dead.contains("HTTP 请求失败"));
    }

    #[test]
    fn test_interpret_sse_frame_reasoning_priority_and_finish_reason() {
        // Priority 1: reasoning_content wins over reasoning and reasoning_details
        let frame1 = ParsedSseFrame {
            event: None,
            data: json!({
                "choices": [{
                    "delta": {
                        "reasoning_content": "首要思考",
                        "reasoning": "次级思考",
                        "reasoning_details": [{"type": "reasoning.text", "text": "详情思考"}],
                        "content": "正文"
                    },
                    "finish_reason": "stop"
                }]
            })
            .to_string(),
        };
        let events1 = interpret_sse_frame("req-1", frame1).unwrap();
        assert_eq!(events1.len(), 2);
        assert_eq!(events1[0].kind, LlmStreamEventKind::ReasoningDelta);
        assert_eq!(events1[0].delta, "首要思考");
        assert_eq!(events1[0].finish_reason, None);
        assert_eq!(events1[1].kind, LlmStreamEventKind::Delta);
        assert_eq!(events1[1].delta, "正文");
        assert_eq!(events1[1].finish_reason.as_deref(), Some("stop"));

        // Priority 2: empty reasoning_content falls back to reasoning
        let frame2 = ParsedSseFrame {
            event: None,
            data: json!({
                "choices": [{
                    "delta": {
                        "reasoning_content": "",
                        "reasoning": "回退思考",
                        "reasoning_details": [{"type": "reasoning.text", "text": "详情思考"}]
                    },
                    "finish_reason": "length"
                }]
            })
            .to_string(),
        };
        let events2 = interpret_sse_frame("req-2", frame2).unwrap();
        assert_eq!(events2.len(), 2);
        assert_eq!(events2[0].kind, LlmStreamEventKind::ReasoningDelta);
        assert_eq!(events2[0].delta, "回退思考");
        assert_eq!(events2[1].kind, LlmStreamEventKind::Delta);
        assert_eq!(events2[1].delta, "");
        assert_eq!(events2[1].finish_reason.as_deref(), Some("length"));

        // Priority 3: reasoning_details concatenates only reasoning.text items
        let frame3 = ParsedSseFrame {
            event: None,
            data: json!({
                "choices": [{
                    "delta": {
                        "reasoning_details": [
                            {"type": "reasoning.text", "text": "片段甲"},
                            {"type": "reasoning.encrypted", "data": "opaque"},
                            {"type": "reasoning.text", "text": "片段乙"}
                        ]
                    }
                }]
            })
            .to_string(),
        };
        let events3 = interpret_sse_frame("req-3", frame3).unwrap();
        assert_eq!(events3.len(), 1);
        assert_eq!(events3[0].kind, LlmStreamEventKind::ReasoningDelta);
        assert_eq!(events3[0].delta, "片段甲片段乙");
    }

    #[test]
    fn test_accept_frame_emits_reasoning_with_dedup_priority_and_preserves_fields() {
        let mut resp = StreamingChatResponse::default();
        let mut emitted = Vec::new();
        let frame = delta_frame(json!({
            "reasoning_content": "优先源",
            "reasoning": "次级源",
            "reasoning_details": [{"type": "reasoning.text", "text": "详情源"}],
            "content": "回复"
        }));
        resp.accept_frame(frame, &StreamLimits::default(), &mut |ev| match ev {
            AgentStreamDelta::Reasoning(t) => emitted.push(("reasoning", t.to_owned())),
            AgentStreamDelta::Content(t) => emitted.push(("content", t.to_owned())),
        })
        .unwrap();
        assert_eq!(
            emitted,
            vec![
                ("reasoning", "优先源".to_string()),
                ("content", "回复".to_string())
            ]
        );
        // All three fields remain faithfully collected for multi-turn replay
        assert_eq!(resp.reasoning_content, "优先源");
        assert_eq!(resp.reasoning, "次级源");
        assert_eq!(resp.reasoning_details.len(), 1);
    }

    #[tokio::test]
    async fn test_non_sse_json_completion_chat_and_agent_with_reasoning_and_tool_calls() {
        // 1. application/json for stream_chat_completion
        let json_body = json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "reasoning_content": "非流式思考",
                    "content": "非流式正文"
                },
                "finish_reason": "stop"
            }]
        })
        .to_string();
        let (ep1, h1) = mock_http_response(
            "200 OK",
            "application/json; charset=utf-8",
            json_body.clone(),
        )
        .await;
        let mut events = Vec::new();
        stream_chat_completion(stream_test_request(ep1), |ev| {
            events.push(ev);
            Ok(())
        })
        .await
        .unwrap();
        h1.await.unwrap();
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].kind, LlmStreamEventKind::ReasoningDelta);
        assert_eq!(events[0].delta, "非流式思考");
        assert_eq!(events[1].kind, LlmStreamEventKind::Delta);
        assert_eq!(events[1].delta, "非流式正文");
        assert_eq!(events[1].finish_reason.as_deref(), Some("stop"));
        assert_eq!(events[2].kind, LlmStreamEventKind::Done);
        assert_eq!(events[2].finish_reason.as_deref(), Some("stop"));

        // 2. Mislabelled Content-Type (text/plain) carrying raw JSON completion
        let (ep2, h2) = mock_http_response("200 OK", "text/plain", json_body).await;
        let mut events2 = Vec::new();
        stream_chat_completion(stream_test_request(ep2), |ev| {
            events2.push(ev);
            Ok(())
        })
        .await
        .unwrap();
        h2.await.unwrap();
        assert_eq!(events2.len(), 3);
        assert_eq!(events2[0].kind, LlmStreamEventKind::ReasoningDelta);
        assert_eq!(events2[1].delta, "非流式正文");
        assert_eq!(events2[2].kind, LlmStreamEventKind::Done);

        // 3. stream_agent_chat_with_limits with message + tool_calls (no index) + reasoning
        let agent_json = json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "reasoning": "规划工具",
                    "content": "准备调用",
                    "tool_calls": [{
                        "id": "call_json_1",
                        "type": "function",
                        "function": {"name": "ygg_check", "arguments": "{\"scope\":\"all\"}"}
                    }]
                },
                "finish_reason": "tool_calls"
            }]
        })
        .to_string();
        let (ep3, h3) = mock_http_response("200 OK", "application/json", agent_json).await;
        let mut emitted = Vec::new();
        let cancel = CancellationToken::new();
        let resp = stream_agent_chat_with_limits(
            &stream_test_request(ep3),
            json!({}),
            &cancel,
            |ev| match ev {
                AgentStreamDelta::Reasoning(t) => emitted.push(("reasoning", t.to_owned())),
                AgentStreamDelta::Content(t) => emitted.push(("content", t.to_owned())),
            },
            StreamLimits::default(),
        )
        .await
        .unwrap();
        h3.await.unwrap();
        assert_eq!(
            emitted,
            vec![
                ("reasoning", "规划工具".to_string()),
                ("content", "准备调用".to_string())
            ]
        );
        assert_eq!(resp.content, "准备调用");
        assert_eq!(resp.reasoning, "规划工具");
        assert_eq!(resp.finish_reason.as_deref(), Some("tool_calls"));
        assert_eq!(resp.calls.len(), 1);
        assert_eq!(resp.calls[&0].id, "call_json_1");
        assert_eq!(resp.calls[&0].function.name, "ygg_check");
        assert_eq!(resp.calls[&0].function.arguments, "{\"scope\":\"all\"}");

        // 4. Fallback to choices[0].delta and JSON error redaction
        let delta_json = json!({
            "choices": [{
                "delta": {"content": "delta回退"},
                "finish_reason": "stop"
            }]
        })
        .to_string();
        let (ep4, h4) = mock_http_response("200 OK", "application/json", delta_json).await;
        let mut events4 = Vec::new();
        stream_chat_completion(stream_test_request(ep4), |ev| {
            events4.push(ev);
            Ok(())
        })
        .await
        .unwrap();
        h4.await.unwrap();
        assert_eq!(events4[0].delta, "delta回退");

        let err_json = json!({"error": {"message": "bad key sk-unit-test-private"}}).to_string();
        let (ep5, h5) = mock_http_response("200 OK", "application/json", err_json).await;
        let mut events5 = Vec::new();
        let err5 = stream_chat_completion(stream_test_request(ep5), |ev| {
            events5.push(ev);
            Ok(())
        })
        .await
        .unwrap_err();
        h5.await.unwrap();
        assert!(!err5.contains("sk-unit-test-private"));
        assert_eq!(events5.last().unwrap().kind, LlmStreamEventKind::Error);
    }

    #[tokio::test]
    async fn test_rejects_html_plaintext_empty_and_missing_choices_200_responses() {
        let cases = [
            ("text/html", "<html><body>Bad Gateway</body></html>"),
            ("text/plain", "service temporarily unavailable"),
            ("text/event-stream", ""),
            ("application/json", "{\"ok\":true}"),
            ("application/json", "{\"choices\":[]}"),
        ];
        for (content_type, body) in cases {
            let (ep, h) = mock_http_response("200 OK", content_type, body.to_string()).await;
            let mut events = Vec::new();
            let err = stream_chat_completion(stream_test_request(ep), |ev| {
                events.push(ev);
                Ok(())
            })
            .await
            .unwrap_err();
            h.await.unwrap();
            assert!(!err.is_empty(), "case ({content_type}, {body}) 应报错");
            assert!(
                events.iter().any(|e| e.kind == LlmStreamEventKind::Error),
                "case ({content_type}, {body}) 必须发出 Error 事件：{events:?}"
            );
            assert!(
                !events.iter().any(|e| e.kind == LlmStreamEventKind::Done),
                "case ({content_type}, {body}) 不得发出静默 Done：{events:?}"
            );

            let (ep_a, h_a) = mock_http_response("200 OK", content_type, body.to_string()).await;
            let cancel = CancellationToken::new();
            let agent_res = stream_agent_chat_with_limits(
                &stream_test_request(ep_a),
                json!({}),
                &cancel,
                |_| {},
                StreamLimits::default(),
            )
            .await;
            h_a.await.unwrap();
            assert!(
                matches!(agent_res, Err(ChatStreamError::Failed(_))),
                "agent case ({content_type}, {body}) 应失败"
            );
        }
    }

    #[tokio::test]
    async fn test_connection_rejects_empty_and_supports_reasoning_preview() {
        // 1. Empty SSE stream ([DONE] only) -> ok: false
        let (ep1, h1) =
            mock_http_response("200 OK", "text/event-stream", "data: [DONE]\r\n\r\n".into()).await;
        let res1 = test_connection(ep1, "sk-test".into(), "m1".into()).await;
        h1.await.unwrap();
        assert!(!res1.ok);
        assert!(res1.error.is_some());

        // 2. Reasoning-only stream -> ok: true, preview falls back to reasoning (<=60 chars)
        let long_thought = "思考内容".repeat(25);
        let reasoning_sse = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"reasoning_content": long_thought}}]})
        );
        let (ep2, h2) = mock_http_response("200 OK", "text/event-stream", reasoning_sse).await;
        let res2 = test_connection(ep2, "sk-test".into(), "m1".into()).await;
        h2.await.unwrap();
        assert!(res2.ok);
        assert_eq!(res2.preview.chars().count(), 60);
        assert!(long_thought.starts_with(&res2.preview));

        // 3. Both reasoning and content -> preview prefers content
        let both_sse = format!(
            "data: {}\r\n\r\ndata: [DONE]\r\n\r\n",
            json!({"choices":[{"delta":{"reasoning_content": "内部思考", "content": "OK"}}]})
        );
        let (ep3, h3) = mock_http_response("200 OK", "text/event-stream", both_sse).await;
        let res3 = test_connection(ep3, "sk-test".into(), "m1".into()).await;
        h3.await.unwrap();
        assert!(res3.ok);
        assert_eq!(res3.preview, "OK");

        // 4. Non-SSE JSON empty content -> ok: false
        let empty_json =
            json!({"choices":[{"message":{"role":"assistant","content":""}}]}).to_string();
        let (ep4, h4) = mock_http_response("200 OK", "application/json", empty_json).await;
        let res4 = test_connection(ep4, "sk-test".into(), "m1".into()).await;
        h4.await.unwrap();
        assert!(!res4.ok);
        assert!(res4.error.is_some());
    }
}
