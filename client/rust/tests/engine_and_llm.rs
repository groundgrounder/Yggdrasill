use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use ygg_rust_core::engine;
use ygg_rust_core::llm::{
    cancel_request, list_models, normalize_models_endpoint, stream_chat_completion, LlmMessage,
    LlmResponseMode, LlmStreamEvent, LlmStreamEventKind, LlmStreamRequest,
};
use ygg_rust_core::storage;

fn repo_root() -> PathBuf {
    // CARGO_MANIFEST_DIR = <repo>/client/rust
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("无法定位仓库根目录")
        .to_path_buf()
}

fn load_project_text_files(project_dir: &Path) -> BTreeMap<String, String> {
    fn walk(root: &Path, current: &Path, out: &mut BTreeMap<String, String>) {
        let mut entries: Vec<_> = fs::read_dir(current)
            .expect("读取目录失败")
            .map(|e| e.expect("读取目录项失败"))
            .collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with('.') {
                continue;
            }
            let path = entry.path();
            if path.is_dir() {
                walk(root, &path, out);
            } else if path.is_file() {
                let rel = path
                    .strip_prefix(root)
                    .expect("计算相对路径失败")
                    .to_string_lossy()
                    .replace('\\', "/");
                if rel.starts_with("worldbook/")
                    || rel.starts_with("author/")
                    || (rel.starts_with("maps/") && rel.to_ascii_lowercase().ends_with(".svg"))
                    || rel == "card.yaml"
                    || rel.starts_with("世界书/")
                    || rel.starts_with("作者资料/")
                    || (rel.starts_with("地图/") && rel.to_ascii_lowercase().ends_with(".svg"))
                    || rel == "卡面.yaml"
                    || rel == "yggdrasill.yaml"
                {
                    let content = fs::read_to_string(&path)
                        .unwrap_or_else(|e| panic!("读取文本文件失败 {}：{e}", path.display()));
                    out.insert(rel, content);
                }
            }
        }
    }

    let mut files = BTreeMap::new();
    walk(project_dir, project_dir, &mut files);
    files
}

#[test]
fn test_engine_info_ready() {
    let info = engine::engine_info().expect("engine_info 调用失败");
    assert!(info.quickjs_ready, "QuickJS 应处于就绪状态");
    assert!(!info.engine_version.is_empty(), "引擎版本不能为空");
    assert_eq!(info.bundle_sha256.len(), 64, "SHA-256 应为 64 位十六进制");
    assert!(
        info.bundle_sha256.chars().all(|c| c.is_ascii_hexdigit()),
        "SHA-256 仅含十六进制字符"
    );
    assert!(
        info.bundle_bytes > 100_000,
        "嵌入 JS 产物应包含完整纯 JS 内核"
    );
}

#[test]
fn test_wugang_fixture_check_and_route() {
    let fixture_dir = repo_root().join("test/fixtures/雾港");
    let files = load_project_text_files(&fixture_dir);
    let files_json = serde_json::to_string(&files).unwrap();

    let check_raw = engine::check_worldbook(files_json.clone()).expect("雾港 check_worldbook 失败");
    let check: Value = serde_json::from_str(&check_raw).unwrap();
    assert_eq!(
        check["summary"]["错误"].as_u64(),
        Some(0),
        "雾港夹具检查应为 0 错误，实际：{check}"
    );
    assert_eq!(check["summary"]["文件"].as_u64(), Some(87));

    let route_raw = engine::compile_and_route(
        files_json,
        String::new(),
        "检查雾港码头与钟楼近况。".to_string(),
        "{}".to_string(),
    )
    .expect("雾港 compile_and_route 失败");
    let routed: Value = serde_json::from_str(&route_raw).unwrap();
    let rendered = routed["rendered"].as_str().expect("缺少 rendered 字段");
    assert!(rendered.contains("<协议>"), "渲染上下文应包含 <协议>");
    assert!(
        rendered.contains("<世界状态>"),
        "渲染上下文应包含 <世界状态>"
    );
    assert!(
        routed["state"]["世界"]["当前时间"].is_string(),
        "应返回有效开局状态"
    );
}

#[test]
fn test_sanguo_example_check_and_route() {
    let example_dir = repo_root().join("examples/three-kingdoms");
    let files = load_project_text_files(&example_dir);
    let files_json = serde_json::to_string(&files).unwrap();

    let started = Instant::now();
    let check_raw =
        engine::check_worldbook(files_json.clone()).expect("三国演义 check_worldbook 失败");
    let check_elapsed = started.elapsed();
    let check: Value = serde_json::from_str(&check_raw).unwrap();
    assert_eq!(
        check["summary"]["错误"].as_u64(),
        Some(0),
        "三国演义（752 文件）检查应为 0 错误，实际：{check}"
    );
    assert_eq!(check["summary"]["文件"].as_u64(), Some(752));
    assert!(
        check_elapsed < Duration::from_secs(60),
        "三国演义全量检查耗时过长：{check_elapsed:?}"
    );

    let route_raw = engine::compile_and_route(
        files_json,
        String::new(),
        "刘备、关羽、张飞在桃园结义后议事。".to_string(),
        "{}".to_string(),
    )
    .expect("三国演义 compile_and_route 失败");
    let routed: Value = serde_json::from_str(&route_raw).unwrap();
    let rendered = routed["rendered"].as_str().expect("缺少 rendered 字段");
    assert!(rendered.contains("<协议>"), "渲染上下文应包含 <协议>");
    assert!(
        rendered.contains("<世界概况>"),
        "渲染上下文应包含 <世界概况>"
    );
    assert!(
        rendered.contains("<世界状态>"),
        "渲染上下文应包含 <世界状态>"
    );
    assert!(rendered.len() > 500, "渲染上下文文本应充实非空");
}

#[test]
fn test_play_sandbox_full_lifecycle() {
    let init_options = json!({
        "spec": {
            "标题": "雾中灯塔",
            "开局时间": "纪元0001年01月01日",
            "世界概况": "一座坐落于潮汐群岛边缘的古老灯塔镇。",
            "初始地点": [
                {
                    "id": "灯塔码头",
                    "名称": "灯塔码头",
                    "类型": "城镇",
                    "概况": "海雾常年萦绕的木栈码头。"
                }
            ],
            "初始场景": {
                "地标": "灯塔码头",
                "场景": "木栈道尽头"
            },
            "开场白": "潮水退去，灯塔钟声敲响第一下。"
        },
        "nowIso": "2026-12-06T00:00:00.000Z"
    });

    let init_raw =
        engine::play_init_sandbox(init_options.to_string()).expect("play_init_sandbox 失败");
    let init: Value = serde_json::from_str(&init_raw).unwrap();
    assert_eq!(init["ok"].as_bool(), Some(true), "沙盒开局失败：{init}");
    assert_eq!(init["session"]["currentFloor"].as_u64(), Some(0));

    let ctx_payload = json!({
        "files": init["files"],
        "state": init["state"],
        "recentMessages": [],
        "input": "我沿着木栈道走向灯塔大门。"
    });
    let ctx_raw =
        engine::play_build_context(ctx_payload.to_string()).expect("play_build_context 失败");
    let ctx: Value = serde_json::from_str(&ctx_raw).unwrap();
    let rendered = ctx["rendered"].as_str().expect("缺少 rendered");
    assert!(rendered.contains("<协议>"));
    assert!(rendered.contains("<世界状态>"));
    assert!(rendered.contains("灯塔码头"));

    let keeper_payload = json!({
        "files": init["files"],
        "state": init["state"],
        "input": "我沿着木栈道走向灯塔大门。",
        "narration": "次日清晨海雾散去，守灯人阿澄在石阶旁迎上前来，递出一盏黄铜提灯。",
        "living": true
    });
    let keeper_raw = engine::play_build_bookkeeper_prompt(keeper_payload.to_string())
        .expect("play_build_bookkeeper_prompt 失败");
    let keeper: Value = serde_json::from_str(&keeper_raw).unwrap();
    assert!(keeper["system"]
        .as_str()
        .unwrap_or_default()
        .contains("世界扩展"));
    assert!(keeper["user"]
        .as_str()
        .unwrap_or_default()
        .contains("守灯人阿澄"));
    assert!(keeper["schema"]["properties"]["世界扩展"].is_object());

    // 按记账 schema 提交一回合：推进时间 + 记录动态事件 + 热生长新增地点
    let keep_json = json!({
        "时间": { "方式": "写日期", "日期": "纪元0001年01月02日", "事件ID": "" },
        "地点": { "地标": "灯塔石阶", "场景": "塔门前" },
        "在场": [],
        "发生的事件": [],
        "新情况": [
            {
                "事件ID": "初访灯塔石阶",
                "摘要": "玩家次日登上灯塔石阶并取得黄铜提灯。",
                "实际参与者": [],
                "结束事件串": "",
                "关键词": ["灯塔", "提灯"],
                "变化": []
            }
        ],
        "动态伏笔": [],
        "世界扩展": {
            "新增地点": [
                {
                    "id": "灯塔石阶",
                    "名称": "灯塔石阶",
                    "类型": "场所",
                    "概况": "通往古老灯塔顶层的螺旋石阶。",
                    "上级": "灯塔码头"
                }
            ],
            "新增势力": [],
            "新增装备": [],
            "新增角色": []
        }
    });

    let commit_payload = json!({
        "files": init["files"],
        "session": init["session"],
        "state": init["state"],
        "input": "我沿着木栈道走向灯塔大门。",
        "narration": "次日清晨海雾散去，守灯人阿澄在石阶旁迎上前来，递出一盏黄铜提灯。",
        "keepJson": keep_json,
        "nowIso": "2026-12-06T00:05:00.000Z"
    });
    let commit_raw =
        engine::play_commit_turn(commit_payload.to_string()).expect("play_commit_turn 失败");
    let commit: Value = serde_json::from_str(&commit_raw).unwrap();
    assert_eq!(commit["ok"].as_bool(), Some(true), "提交回合失败：{commit}");
    assert_eq!(commit["session"]["currentFloor"].as_u64(), Some(1));
    assert_eq!(
        commit["state"]["世界"]["当前时间"].as_str(),
        Some("纪元0001年01月02日")
    );
    assert_eq!(
        commit["state"]["世界"]["当前地点"]["地标"].as_str(),
        Some("灯塔石阶")
    );
    assert!(commit["state"]["事件"]["初访灯塔石阶"].is_object());
}

async fn read_http_request_body(socket: &mut tokio::net::TcpStream) -> String {
    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let header_end;
    loop {
        let n = socket.read(&mut buf).await.unwrap();
        if n == 0 {
            return String::new();
        }
        raw.extend_from_slice(&buf[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
    }
    let headers_str = String::from_utf8_lossy(&raw[..header_end]);
    let content_length: usize = headers_str
        .lines()
        .find_map(|line| {
            let (k, v) = line.split_once(':')?;
            if k.eq_ignore_ascii_case("content-length") {
                v.trim().parse().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);

    while raw.len() < header_end + content_length {
        let n = socket.read(&mut buf).await.unwrap();
        if n == 0 {
            break;
        }
        raw.extend_from_slice(&buf[..n]);
    }
    String::from_utf8_lossy(&raw[header_end..header_end + content_length]).to_string()
}

#[tokio::test]
async fn test_llm_sse_streaming_and_split_chunks() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let _body = read_http_request_body(&mut socket).await;
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
        socket.write_all(head.as_bytes()).await.unwrap();

        // 故意跨 TCP 分片切开一条 SSE data 帧，验证解析器缓冲区拼接正确
        socket.write_all(b": keep-alive comment\n\n").await.unwrap();
        socket
            .write_all("data: {\"choices\":[{\"delta\":{\"content\":\"世界树".as_bytes())
            .await
            .unwrap();
        socket.flush().await.unwrap();
        tokio::time::sleep(Duration::from_millis(15)).await;
        socket
            .write_all("的枝叶\"}}]}\n\n".as_bytes())
            .await
            .unwrap();
        socket
            .write_all("data: {\"choices\":[{\"delta\":{\"content\":\"在风中低语。\"},\"finish_reason\":\"stop\"}]}\n\n".as_bytes())
            .await
            .unwrap();
        socket.write_all(b"data: [DONE]\n\n").await.unwrap();
        socket.flush().await.unwrap();
    });

    let req = LlmStreamRequest {
        request_id: "req-stream-1".to_string(),
        endpoint_url: format!("http://{addr}/v1/chat/completions"),
        api_key: "test-key".to_string(),
        model: "mock-model".to_string(),
        messages: vec![LlmMessage {
            role: "user".to_string(),
            content: "描述世界树".to_string(),
        }],
        temperature: Some(0.7),
        max_tokens: Some(128),
        reasoning_effort: None,
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let mut events: Vec<LlmStreamEvent> = Vec::new();
    stream_chat_completion(req, |ev| {
        events.push(ev);
        Ok(())
    })
    .await
    .expect("SSE 流式请求应成功");

    server.await.unwrap();

    let combined: String = events
        .iter()
        .filter(|e| e.kind == LlmStreamEventKind::Delta)
        .map(|e| e.delta.as_str())
        .collect();
    assert_eq!(combined, "世界树的枝叶在风中低语。");
    assert_eq!(
        events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Done)
    );
}

#[tokio::test]
async fn test_llm_prompt_json_vs_json_schema_bodies() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let captured: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
    let captured_server = Arc::clone(&captured);

    let server = tokio::spawn(async move {
        for _ in 0..2 {
            let (mut socket, _) = listener.accept().await.unwrap();
            let body_text = read_http_request_body(&mut socket).await;
            let parsed: Value = serde_json::from_str(&body_text).unwrap();
            captured_server.lock().unwrap().push(parsed);

            let resp = concat!(
                "HTTP/1.1 200 OK\r\n",
                "Content-Type: text/event-stream\r\n",
                "Connection: close\r\n\r\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"{\\\"ok\\\":true}\"},\"finish_reason\":\"stop\"}]}\n\n",
                "data: [DONE]\n\n"
            );
            socket.write_all(resp.as_bytes()).await.unwrap();
            socket.flush().await.unwrap();
        }
    });

    let schema = json!({
        "type": "object",
        "properties": { "ok": { "type": "boolean" } },
        "required": ["ok"],
        "additionalProperties": false
    })
    .to_string();

    let base_messages = vec![
        LlmMessage {
            role: "system".to_string(),
            content: "你是记账员。".to_string(),
        },
        LlmMessage {
            role: "user".to_string(),
            content: "记录本回合状态".to_string(),
        },
    ];

    let req_schema = LlmStreamRequest {
        request_id: "req-schema".to_string(),
        endpoint_url: format!("http://{addr}/v1/chat/completions"),
        api_key: String::new(),
        model: "mock-model".to_string(),
        messages: base_messages.clone(),
        temperature: Some(0.0),
        max_tokens: None,
        reasoning_effort: None,
        response_mode: LlmResponseMode::JsonSchema,
        json_schema_name: Some("bookkeeper".to_string()),
        json_schema_json: Some(schema.clone()),
        extra_headers: vec![],
    };
    stream_chat_completion(req_schema, |_| Ok(()))
        .await
        .expect("JsonSchema 请求应成功");

    let req_prompt_json = LlmStreamRequest {
        request_id: "req-prompt-json".to_string(),
        endpoint_url: format!("http://{addr}/v1/chat/completions"),
        api_key: String::new(),
        model: "mock-model".to_string(),
        messages: base_messages,
        temperature: Some(0.0),
        max_tokens: None,
        reasoning_effort: None,
        response_mode: LlmResponseMode::PromptJson,
        json_schema_name: Some("bookkeeper".to_string()),
        json_schema_json: Some(schema),
        extra_headers: vec![],
    };
    stream_chat_completion(req_prompt_json, |_| Ok(()))
        .await
        .expect("PromptJson 请求应成功");

    server.await.unwrap();

    let bodies = captured.lock().unwrap();
    assert_eq!(bodies.len(), 2);

    // 1. JsonSchema 模式：发送 response_format
    assert_eq!(
        bodies[0]["response_format"]["type"].as_str(),
        Some("json_schema")
    );
    assert_eq!(
        bodies[0]["response_format"]["json_schema"]["name"].as_str(),
        Some("bookkeeper")
    );
    assert_eq!(
        bodies[0]["response_format"]["json_schema"]["strict"].as_bool(),
        Some(true)
    );

    // 2. PromptJson 模式（兼容不支持 json_schema 结构化输出的端点）：严禁发送 response_format，改为系统提示词约束 JSON
    assert!(
        bodies[1].get("response_format").is_none(),
        "PromptJson 模式不得发送 response_format"
    );
    let sys_content = bodies[1]["messages"][0]["content"]
        .as_str()
        .expect("缺少系统消息");
    assert!(sys_content.contains("合法的 JSON 对象"));
    assert!(sys_content.contains("\"additionalProperties\":false"));
}

#[tokio::test]
async fn test_llm_non_2xx_error_propagation() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let _body = read_http_request_body(&mut socket).await;
        let payload = "{\"error\":{\"message\":\"json_schema is not supported by upstream\"}}";
        let resp = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            payload.len(),
            payload
        );
        socket.write_all(resp.as_bytes()).await.unwrap();
        socket.flush().await.unwrap();
    });

    let req = LlmStreamRequest {
        request_id: "req-err-400".to_string(),
        endpoint_url: format!("http://{addr}/v1/chat/completions"),
        api_key: String::new(),
        model: "mock-model".to_string(),
        messages: vec![LlmMessage {
            role: "user".to_string(),
            content: "hi".to_string(),
        }],
        temperature: None,
        max_tokens: None,
        reasoning_effort: None,
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let mut seen_error_event = false;
    let res = stream_chat_completion(req, |ev| {
        if ev.kind == LlmStreamEventKind::Error {
            seen_error_event = true;
        }
        Ok(())
    })
    .await;

    assert!(seen_error_event, "应向回调推送 Error 事件");
    let err = res.expect_err("HTTP 400 应返回 Err");
    assert!(err.contains("400"), "错误详情应含状态码：{err}");
    assert!(
        err.contains("json_schema is not supported"),
        "错误详情应透传上游响应体：{err}"
    );
    server.await.unwrap();
}

#[tokio::test]
async fn test_llm_mid_stream_cancellation() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let _server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let _body = read_http_request_body(&mut socket).await;
        let head = concat!(
            "HTTP/1.1 200 OK\r\n",
            "Content-Type: text/event-stream\r\n",
            "Connection: close\r\n\r\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"第一段\"}}]}\n\n"
        );
        socket.write_all(head.as_bytes()).await.unwrap();
        socket.flush().await.unwrap();
        // 故意挂起等待客户端中途取消
        tokio::time::sleep(Duration::from_secs(10)).await;
    });

    let request_id = "req-cancel-mid".to_string();
    let req = LlmStreamRequest {
        request_id: request_id.clone(),
        endpoint_url: format!("http://{addr}/v1/chat/completions"),
        api_key: String::new(),
        model: "mock-model".to_string(),
        messages: vec![LlmMessage {
            role: "user".to_string(),
            content: "长文流式输出".to_string(),
        }],
        temperature: None,
        max_tokens: None,
        reasoning_effort: None,
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let started = Instant::now();
    let mut events = Vec::new();
    let cancel_id = request_id.clone();

    stream_chat_completion(req, |ev| {
        let is_first_delta = ev.kind == LlmStreamEventKind::Delta && events.is_empty();
        events.push(ev);
        if is_first_delta {
            assert!(cancel_request(&cancel_id), "应成功触发在途请求取消");
        }
        Ok(())
    })
    .await
    .expect("主动取消应干净返回 Ok");

    assert!(
        started.elapsed() < Duration::from_secs(2),
        "取消应立即中止流，而非等待服务端超时"
    );
    assert!(events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::Delta && e.delta == "第一段"));
    assert_eq!(
        events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Cancelled)
    );
}

#[tokio::test]
async fn test_llm_list_models_normalization_dedup_and_redaction() {
    assert_eq!(
        normalize_models_endpoint("https://api.example.com/v1"),
        "https://api.example.com/v1/models"
    );
    assert_eq!(
        normalize_models_endpoint("https://api.example.com/v1/"),
        "https://api.example.com/v1/models"
    );
    assert_eq!(
        normalize_models_endpoint("https://api.example.com/v1/chat/completions"),
        "https://api.example.com/v1/models"
    );
    assert_eq!(
        normalize_models_endpoint("https://api.example.com/v1/models"),
        "https://api.example.com/v1/models"
    );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let seen_paths: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let seen_paths_srv = Arc::clone(&seen_paths);
    let secret = "sk-models-secret-token-xyz";
    let secret_srv = secret.to_string();

    let server = tokio::spawn(async move {
        for idx in 0..3 {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 4096];
            let n = socket.read(&mut buf).await.unwrap();
            let req_text = String::from_utf8_lossy(&buf[..n]).to_string();
            let first_line = req_text.lines().next().unwrap_or_default().to_string();
            seen_paths_srv.lock().unwrap().push(first_line);

            if idx < 2 {
                assert!(
                    req_text.contains(&format!("Bearer {secret_srv}")),
                    "应携带 Authorization Bearer 头：{req_text}"
                );
                let payload = json!({
                    "object": "list",
                    "data": [
                        { "id": "gpt-4o-mini" },
                        { "id": "deepseek-reasoner" },
                        { "id": "" },
                        { "id": "  " },
                        { "id": "gpt-4o-mini" },
                        { "id": "claude-3-7-sonnet" }
                    ]
                })
                .to_string();
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    payload.len(),
                    payload
                );
                socket.write_all(resp.as_bytes()).await.unwrap();
            } else {
                let payload = format!(
                    "{{\"error\":{{\"message\":\"invalid api key {secret_srv} rejected\"}}}}"
                );
                let resp = format!(
                    "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    payload.len(),
                    payload
                );
                socket.write_all(resp.as_bytes()).await.unwrap();
            }
            socket.flush().await.unwrap();
        }
    });

    // 1. /v1 基地址归一
    let models_a = list_models(&format!("http://{addr}/v1"), secret)
        .await
        .expect("/v1 读取模型列表应成功");
    assert_eq!(
        models_a,
        vec![
            "claude-3-7-sonnet".to_string(),
            "deepseek-reasoner".to_string(),
            "gpt-4o-mini".to_string(),
        ]
    );

    // 2. /v1/chat/completions 归一
    let models_b = list_models(&format!("http://{addr}/v1/chat/completions"), secret)
        .await
        .expect("/v1/chat/completions 读取模型列表应成功");
    assert_eq!(models_b, models_a);

    // 3. HTTP 错误必须严格脱敏 api_key
    let err = list_models(&format!("http://{addr}/v1"), secret)
        .await
        .expect_err("HTTP 401 应返回错误");
    assert!(err.contains("401"), "错误应含状态码：{err}");
    assert!(!err.contains(secret), "模型列表错误严禁泄露 API Key：{err}");
    assert!(err.contains("<redacted>"), "错误应脱敏为 <redacted>：{err}");

    server.await.unwrap();
    let paths = seen_paths.lock().unwrap();
    assert_eq!(paths.len(), 3);
    for line in paths.iter() {
        assert!(
            line.starts_with("GET /v1/models "),
            "请求路径应归一为 GET /v1/models：{line}"
        );
    }
}

#[tokio::test]
async fn test_llm_reasoning_effort_injection_and_omission() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let captured: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
    let captured_srv = Arc::clone(&captured);

    let server = tokio::spawn(async move {
        for _ in 0..3 {
            let (mut socket, _) = listener.accept().await.unwrap();
            let body_text = read_http_request_body(&mut socket).await;
            let parsed: Value = serde_json::from_str(&body_text).unwrap();
            captured_srv.lock().unwrap().push(parsed);

            let resp = concat!(
                "HTTP/1.1 200 OK\r\n",
                "Content-Type: text/event-stream\r\n",
                "Connection: close\r\n\r\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"},\"finish_reason\":\"stop\"}]}\n\n",
                "data: [DONE]\n\n"
            );
            socket.write_all(resp.as_bytes()).await.unwrap();
            socket.flush().await.unwrap();
        }
    });

    for (idx, effort) in [Some("high".to_string()), None, Some("default".to_string())]
        .into_iter()
        .enumerate()
    {
        let req = LlmStreamRequest {
            request_id: format!("req-effort-{idx}"),
            endpoint_url: format!("http://{addr}/v1"),
            api_key: String::new(),
            model: "o3-mini".to_string(),
            messages: vec![LlmMessage {
                role: "user".to_string(),
                content: "hi".to_string(),
            }],
            temperature: None,
            max_tokens: Some(64),
            reasoning_effort: effort,
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![],
        };
        stream_chat_completion(req, |_| Ok(()))
            .await
            .expect("请求应成功");
    }

    server.await.unwrap();
    let bodies = captured.lock().unwrap();
    assert_eq!(bodies.len(), 3);
    assert_eq!(bodies[0]["reasoning_effort"], "high");
    assert!(
        bodies[1].get("reasoning_effort").is_none(),
        "None 时不得注入 reasoning_effort：{}",
        bodies[1]
    );
    assert!(
        bodies[2].get("reasoning_effort").is_none(),
        "default 时不得注入 reasoning_effort：{}",
        bodies[2]
    );
}

#[test]
fn test_legacy_settings_json_loads_without_new_model_profile_fields() {
    let tmp_dir = std::env::temp_dir().join(format!(
        "ygg-legacy-settings-{}",
        storage::generate_id("test")
    ));
    fs::create_dir_all(&tmp_dir).unwrap();
    let legacy_json = json!({
        "theme_mode": "dark",
        "font_size": 17.0,
        "line_height": 1.8,
        "primary_model": {
            "base_url": "https://api.example.com/v1",
            "api_key": "sk-legacy-secret",
            "model": "gpt-4o",
            "temperature": 0.7,
            "max_tokens": 2048
        },
        "separate_bookkeeper": false,
        "bookkeeper_model": {
            "base_url": "",
            "api_key": "",
            "model": "",
            "temperature": 0.0,
            "max_tokens": 1536
        },
        "bookkeeper_response_mode": "prompt_json"
    });
    fs::write(
        tmp_dir.join("settings.json"),
        serde_json::to_string_pretty(&legacy_json).unwrap(),
    )
    .unwrap();

    let loaded = storage::load_settings(tmp_dir.to_str().unwrap())
        .expect("旧版 settings.json 应向后兼容加载");
    assert_eq!(loaded.theme_mode, "dark");
    assert_eq!(loaded.primary_model.model, "gpt-4o");
    assert_eq!(loaded.primary_model.reasoning_effort, None);
    assert!(loaded.primary_model.available_models.is_empty());

    let dbg = format!("{:?}", loaded.primary_model);
    assert!(!dbg.contains("sk-legacy-secret"));
    assert!(dbg.contains("<redacted>"));

    let _ = fs::remove_dir_all(&tmp_dir);
}
