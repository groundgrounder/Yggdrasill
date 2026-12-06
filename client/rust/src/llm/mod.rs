use std::collections::HashMap;
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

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
    pub response_mode: LlmResponseMode,
    pub json_schema_name: Option<String>,
    pub json_schema_json: Option<String>,
    pub extra_headers: Vec<(String, String)>,
}

impl fmt::Debug for LlmStreamRequest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LlmStreamRequest")
            .field("request_id", &self.request_id)
            .field("endpoint_url", &self.endpoint_url)
            .field(
                "api_key",
                &if self.api_key.is_empty() {
                    "<empty>"
                } else {
                    "<redacted>"
                },
            )
            .field("model", &self.model)
            .field("messages_len", &self.messages.len())
            .field("temperature", &self.temperature)
            .field("max_tokens", &self.max_tokens)
            .field("response_mode", &self.response_mode)
            .field("json_schema_name", &self.json_schema_name)
            .field("has_json_schema", &self.json_schema_json.is_some())
            .field("extra_headers_len", &self.extra_headers.len())
            .finish()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LlmStreamEventKind {
    Delta,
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

fn shared_http_client() -> Result<&'static reqwest::Client, String> {
    let client = HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .use_rustls_tls()
            .build()
            .map_err(|e| format!("初始化 rustls HTTP 客户端失败：{e}"))
    });
    match client {
        Ok(c) => Ok(c),
        Err(e) => Err(e.clone()),
    }
}

struct ActiveRequestGuard {
    request_id: String,
    instance_id: u64,
}

impl ActiveRequestGuard {
    fn register(request_id: &str) -> Result<(Self, CancellationToken), String> {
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

#[derive(Debug, Default)]
struct SseParser {
    utf8_pending: Vec<u8>,
    buffer: String,
    event_type: Option<String>,
    data_lines: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
struct ParsedSseFrame {
    event: Option<String>,
    data: String,
}

impl SseParser {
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

    fn push_bytes(&mut self, chunk: &[u8]) -> Vec<ParsedSseFrame> {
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
        frames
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

fn interpret_sse_frame(
    request_id: &str,
    frame: ParsedSseFrame,
) -> Result<Option<LlmStreamEvent>, String> {
    let trimmed = frame.data.trim();
    if trimmed == "[DONE]" {
        return Ok(Some(LlmStreamEvent {
            request_id: request_id.to_string(),
            kind: LlmStreamEventKind::Done,
            delta: String::new(),
            finish_reason: Some("stop".to_string()),
            error: None,
        }));
    }

    if frame.event.as_deref() == Some("error") {
        return Err(format!("SSE error 事件：{trimmed}"));
    }

    let payload: Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("SSE JSON 解析失败：{e}（原文：{trimmed}）"))?;

    if let Some(err_obj) = payload.get("error") {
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

    let delta = choice
        .and_then(|c| c.get("delta"))
        .and_then(|d| d.get("content"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    let finish_reason = choice
        .and_then(|c| c.get("finish_reason"))
        .and_then(Value::as_str)
        .map(ToString::to_string);

    if delta.is_empty() && finish_reason.is_none() {
        return Ok(None);
    }

    Ok(Some(LlmStreamEvent {
        request_id: request_id.to_string(),
        kind: LlmStreamEventKind::Delta,
        delta,
        finish_reason,
        error: None,
    }))
}

pub async fn stream_chat_completion<F>(req: LlmStreamRequest, mut on_event: F) -> Result<(), String>
where
    F: FnMut(LlmStreamEvent) -> Result<(), String>,
{
    if req.request_id.trim().is_empty() {
        return Err("LLM 请求缺少 request_id".to_string());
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
    if !req.api_key.trim().is_empty() {
        let auth_value = HeaderValue::from_str(&format!("Bearer {}", req.api_key.trim()))
            .map_err(|_| "API Key 包含无效 HTTP 头字符，请检查是否含换行或控制字符".to_string())?;
        headers.insert(AUTHORIZATION, auth_value);
    }
    for (name, value) in &req.extra_headers {
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|e| format!("无效自定义请求头名称 {name}：{e}"))?;
        let header_val =
            HeaderValue::from_str(value).map_err(|e| format!("无效自定义请求头值 {name}：{e}"))?;
        headers.insert(header_name, header_val);
    }

    let client = shared_http_client()?;
    let request_future = client.post(&endpoint).headers(headers).json(&body).send();

    let response = tokio::select! {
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
        res = request_future => res.map_err(|e| format!("HTTP 请求失败：{e}"))?,
    };

    let status = response.status();
    if !status.is_success() {
        let detail = response
            .text()
            .await
            .unwrap_or_else(|_| "<无法读取错误体>".to_string());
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

    let mut parser = SseParser::default();
    let mut stream = response.bytes_stream();
    let mut emitted_done = false;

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
            next_chunk = stream.next() => {
                match next_chunk {
                    Some(Ok(bytes)) => {
                        for frame in parser.push_bytes(&bytes) {
                            match interpret_sse_frame(&req.request_id, frame) {
                                Ok(Some(ev)) => {
                                    let is_done = ev.kind == LlmStreamEventKind::Done;
                                    on_event(ev)?;
                                    if is_done {
                                        return Ok(());
                                    }
                                }
                                Ok(None) => {}
                                Err(err_msg) => {
                                    let _ = on_event(LlmStreamEvent {
                                        request_id: req.request_id.clone(),
                                        kind: LlmStreamEventKind::Error,
                                        delta: String::new(),
                                        finish_reason: None,
                                        error: Some(err_msg.clone()),
                                    });
                                    return Err(err_msg);
                                }
                            }
                        }
                    }
                    Some(Err(err)) => {
                        let err_msg = format!("读取 SSE 流失败：{err}");
                        let _ = on_event(LlmStreamEvent {
                            request_id: req.request_id.clone(),
                            kind: LlmStreamEventKind::Error,
                            delta: String::new(),
                            finish_reason: None,
                            error: Some(err_msg.clone()),
                        });
                        return Err(err_msg);
                    }
                    None => {
                        for frame in parser.flush() {
                            match interpret_sse_frame(&req.request_id, frame) {
                                Ok(Some(ev)) => {
                                    if ev.kind == LlmStreamEventKind::Done {
                                        emitted_done = true;
                                    }
                                    on_event(ev)?;
                                }
                                Ok(None) => {}
                                Err(err_msg) => {
                                    let _ = on_event(LlmStreamEvent {
                                        request_id: req.request_id.clone(),
                                        kind: LlmStreamEventKind::Error,
                                        delta: String::new(),
                                        finish_reason: None,
                                        error: Some(err_msg.clone()),
                                    });
                                    return Err(err_msg);
                                }
                            }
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
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let mut preview = String::new();
    match stream_chat_completion(req, |ev| {
        if ev.kind == LlmStreamEventKind::Delta {
            preview.push_str(&ev.delta);
        }
        Ok(())
    })
    .await
    {
        Ok(()) => LlmConnectionTestResult {
            ok: true,
            elapsed_ms: started.elapsed().as_millis() as u64,
            preview: preview.trim().chars().take(60).collect(),
            error: None,
        },
        Err(err) => LlmConnectionTestResult {
            ok: false,
            elapsed_ms: started.elapsed().as_millis() as u64,
            preview: String::new(),
            error: Some(err),
        },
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
            frames.extend(parser.push_bytes(&[*b]));
        }
        frames.extend(parser.flush());

        assert_eq!(frames.len(), 1);
        assert!(
            !frames[0].data.contains('\u{FFFD}'),
            "增量 UTF-8 解码不得出现 U+FFFD：{}",
            frames[0].data
        );
        let ev = interpret_sse_frame("utf8-test", frames.remove(0))
            .expect("解析帧失败")
            .expect("应产出 Delta 事件");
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

        assert!(parser.push_bytes(&part1).is_empty());
        let frames = parser.push_bytes(&part2);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].data, "世界树");
        assert!(!frames[0].data.contains('\u{FFFD}'));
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
}
