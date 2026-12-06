use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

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

#[derive(Debug, Clone, Serialize, Deserialize)]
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

static ACTIVE_REQUESTS: OnceLock<Mutex<HashMap<String, CancellationToken>>> = OnceLock::new();
static HTTP_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn active_registry() -> &'static Mutex<HashMap<String, CancellationToken>> {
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
}

impl Drop for ActiveRequestGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = active_registry().lock() {
            map.remove(&self.request_id);
        }
    }
}

pub fn cancel_request(request_id: &str) -> bool {
    if let Ok(mut map) = active_registry().lock() {
        if let Some(token) = map.remove(request_id) {
            token.cancel();
            return true;
        }
    }
    false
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
    fn push_bytes(&mut self, chunk: &[u8]) -> Vec<ParsedSseFrame> {
        let text = String::from_utf8_lossy(chunk);
        self.buffer.push_str(&text);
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
    if req.endpoint_url.trim().is_empty() {
        return Err("LLM 请求缺少 endpoint_url".to_string());
    }

    let body = build_request_body(&req)?;
    let cancel_token = CancellationToken::new();
    {
        let mut map = active_registry()
            .lock()
            .map_err(|_| "锁定取消注册表失败".to_string())?;
        if let Some(prev) = map.insert(req.request_id.clone(), cancel_token.clone()) {
            prev.cancel();
        }
    }
    let _guard = ActiveRequestGuard {
        request_id: req.request_id.clone(),
    };

    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
    if !req.api_key.trim().is_empty() {
        let auth_value = HeaderValue::from_str(&format!("Bearer {}", req.api_key.trim()))
            .map_err(|e| format!("无效 api_key 头：{e}"))?;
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
    let request_future = client
        .post(req.endpoint_url.trim())
        .headers(headers)
        .json(&body)
        .send();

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
