use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::*;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use ygg_rust_core::api::agent::{
    cancel_run, list_turn_snapshots, load_skill_doc, rollback_turn_snapshot, run_turn,
    skills_catalog, skills_catalog_json, AgentFileChangeKind, AgentProjectTarget, AgentRunRequest,
    AgentStreamEvent, AgentToolProtocol,
};
use ygg_rust_core::{engine, llm::LlmMessage, storage, workspace};

const NOVEL: &str = "小说/正文/01.md";
const NOTES: &str = "作者资料/大纲.md";
const SECRET: &str = "mock-agent-private-credential";
const FINGERPRINT: &str = "75384bd2726a4945c06047d72a5502a5137104c55cc096848f51b58da4e62595";

struct Fixture {
    dir: PathBuf,
    project: PathBuf,
    app: PathBuf,
    target: AgentProjectTarget,
}

impl Fixture {
    fn new(managed: bool) -> Self {
        let dir = std::env::temp_dir().join(storage::generate_id(&format!(
            "ygg-agent-{}",
            std::process::id()
        )));
        let app = dir.join("app");
        let project = if managed {
            app.join("worlds/story/files")
        } else {
            dir.join("project")
        };
        fs::create_dir_all(&app).unwrap();
        fs::create_dir_all(&project).unwrap();
        let target = if managed {
            AgentProjectTarget::ManagedWorld {
                app_data_dir: app.to_str().unwrap().into(),
                world_id: "story".into(),
            }
        } else {
            AgentProjectTarget::LocalDirectory {
                root_path: project.to_str().unwrap().into(),
            }
        };
        Self {
            dir,
            project,
            app,
            target,
        }
    }

    fn write(&self, rel: &str, content: impl AsRef<[u8]>) {
        let file = self.project.join(rel);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, content).unwrap();
    }

    fn sandbox(&self) {
        let raw = engine::play_init_sandbox("{}".into()).unwrap();
        let sandbox: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(sandbox["ok"], true, "{sandbox}");
        for (path, content) in sandbox["files"].as_object().unwrap() {
            self.write(path, content.as_str().unwrap());
        }
        self.write(
            NOVEL,
            "---\n标题: 雨中走廊\n时间: 纪元0001年01月01日\n---\n灯还亮着。\n",
        );
    }

    fn request(&self, endpoint: String, protocol: AgentToolProtocol) -> AgentRunRequest {
        AgentRunRequest {
            run_id: storage::generate_id("run"),
            app_data_dir: self.app.to_str().unwrap().into(),
            target: self.target.clone(),
            user_prompt: "独立测试的主对话".into(),
            history: vec![],
            project_context_summary: Some("测试作品摘要".into()),
            primary_model: Some(storage::ModelProfile {
                base_url: endpoint,
                model: "primary".into(),
                api_key: SECRET.into(),
                ..Default::default()
            }),
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: Some(protocol),
            max_steps: None,
            max_tool_output_bytes: None,
            session_id: None,
            backend: None,
            cli_profile_json: None,
            permission_mode: None,
        }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

struct Reply {
    status: u16,
    body: String,
    stall: bool,
    chunk_size: usize,
}

impl Reply {
    fn sse(frames: Vec<Value>) -> Self {
        Self {
            status: 200,
            body: frames
                .into_iter()
                .map(|frame| format!("data: {frame}\r\n\r\n"))
                .collect::<String>()
                + "data: [DONE]\r\n\r\n",
            stall: false,
            chunk_size: 47,
        }
    }
}

fn delta(content: impl AsRef<str>) -> Value {
    json!({"choices":[{"delta":{"content":content.as_ref()}}]})
}

fn native(calls: Vec<Value>) -> Value {
    json!({"choices":[{"delta":{"tool_calls":calls}}]})
}

fn finish(reason: &str) -> Value {
    json!({"choices":[{"delta":{},"finish_reason":reason}]})
}

#[tokio::test]
async fn empty_length_response_reports_truncation() {
    let fixture = Fixture::new(false);
    let (endpoint, server) = mock(vec![Reply::sse(vec![finish("length")])]).await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Error { message })
                if message.contains("截断") && message.contains("调低思考档位")
                    && message.contains("最大输出长度")
        ),
        "{events:?}"
    );
    assert!(!events
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));
    assert_eq!(server.await.unwrap().len(), 1);
}

fn native_call(index: u32, id: &str, name: &str, arguments: impl AsRef<str>) -> Value {
    json!({"index":index,"id":id,"function":{"name":name,"arguments":arguments.as_ref()}})
}

#[tokio::test]
async fn proxy_thought_signature_and_reasoning_survive_repeated_tool_frames() {
    let fixture = Fixture::new(false);
    let signature = json!({"google":{"thought_signature":"opaque+/=signature"}});
    let mut first_call = native_call(0, "call-1", "list_files", "{");
    first_call["extra_content"] = signature.clone();
    let mut next_call = native_call(0, "call-1", "list_files", "}");
    next_call["extra_content"] = json!({});
    let mut first = native(vec![first_call]);
    let mut next = native(vec![next_call]);
    let (secret_start, secret_end) = SECRET.split_at(10);
    first["choices"][0]["delta"]["reasoning"] = json!(format!("inspect {secret_start}"));
    next["choices"][0]["delta"]["reasoning"] = json!(format!("{secret_end} then answer"));
    first["choices"][0]["delta"]["reasoning_details"] =
        json!([{"type":"reasoning.text","text":SECRET}]);
    next["choices"][0]["delta"]["reasoning_details"] =
        json!([{"type":"reasoning.encrypted","data":"opaque"}]);
    let (endpoint, server) = mock(vec![
        Reply::sse(vec![first, next, finish("tool_calls")]),
        Reply::sse(vec![delta("完成。"), finish("stop")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
    completed(&events);
    let tools = outputs(&events);
    assert_eq!(tools.len(), 1);
    assert_eq!((tools[0].0, tools[0].1), ("list_files", true));
    let assistant_text: String = events
        .iter()
        .filter_map(|e| match e {
            AgentStreamEvent::AssistantDelta { delta } => Some(delta.as_str()),
            _ => None,
        })
        .collect();
    assert!(!assistant_text.contains("then answer"));
    assert!(!format!("{events:?}").contains(SECRET));
    let thought_text: String = events
        .iter()
        .filter_map(|e| match e {
            AgentStreamEvent::ThoughtDelta { delta } => Some(delta.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(thought_text, "inspect <redacted> then answer");

    let requests = server.await.unwrap();
    let messages = &requests[1]["messages"];
    let assistant = &messages[2];
    assert_eq!(assistant["role"], "assistant");
    assert_eq!(assistant["reasoning"], "inspect <redacted> then answer");
    assert!(assistant.get("reasoning_content").is_none());
    assert_eq!(
        assistant["reasoning_details"],
        json!([
            {"type":"reasoning.text","text":"<redacted>"},
            {"type":"reasoning.encrypted","data":"opaque"}
        ])
    );
    assert_eq!(assistant["tool_calls"][0]["extra_content"], signature);
    assert_eq!(assistant["tool_calls"][0]["id"], "call-1");
    assert_eq!(assistant["tool_calls"][0]["function"]["name"], "list_files");
    assert_eq!(assistant["tool_calls"][0]["function"]["arguments"], "{}");
    assert_eq!(messages[3]["tool_call_id"], "call-1");
    assert!(!requests[1].to_string().contains(SECRET));
}

#[tokio::test]
async fn high_wire_amplification_reasoning_and_large_svg_tool_call_survive_stream() {
    let fixture = Fixture::new(false);
    const FRAME_COUNT: usize = 7000;
    let meta = "m".repeat(600);
    let mut body = String::new();
    for _ in 0..FRAME_COUNT {
        let frame = json!({
            "id": "chatcmpl-high-amplification",
            "object": "chat.completion.chunk",
            "created": 1_700_000_000u64,
            "model": "deepseek-flash",
            "choices": [{
                "index": 0,
                "delta": {
                    "reasoning_content": "x",
                    "reasoning_details": [{
                        "type": "reasoning.text",
                        "text": "y",
                        "index": 0,
                        "id": "reasoning-0",
                        "format": "deepseek-reasoning-high",
                        "stage": "summary",
                        "meta": meta,
                    }]
                }
            }]
        });
        body.push_str("data: ");
        body.push_str(&frame.to_string());
        body.push_str("\r\n\r\n");
    }
    let mut svg =
        String::from("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\">");
    for _ in 0..400 {
        svg.push_str("<circle cx=\"50\" cy=\"50\" r=\"1\"/>");
    }
    svg.push_str("</svg>");
    let save_args = json!({
        "file": "redraw.svg",
        "location_id": "__world__",
        "svg_content": svg,
        "bounds": ["0", "0", "100", "100"],
    });
    let arguments = save_args.to_string();
    let chunks: Vec<String> = arguments
        .as_bytes()
        .chunks(7)
        .map(|chunk| String::from_utf8(chunk.to_vec()).unwrap())
        .collect();
    for (i, chunk) in chunks.iter().enumerate() {
        let frame = if i == 0 {
            json!({
                "choices": [{
                    "delta": {
                        "tool_calls": [{
                            "index": 0,
                            "id": "call-svg",
                            "type": "function",
                            "function": {
                                "name": "ygg_map_save_svg_basemap",
                                "arguments": chunk,
                            }
                        }]
                    }
                }]
            })
        } else {
            json!({
                "choices": [{
                    "delta": {
                        "tool_calls": [{
                            "index": 0,
                            "function": {"arguments": chunk}
                        }]
                    }
                }]
            })
        };
        body.push_str("data: ");
        body.push_str(&frame.to_string());
        body.push_str("\r\n\r\n");
    }
    body.push_str("data: ");
    body.push_str(&finish("tool_calls").to_string());
    body.push_str("\r\n\r\ndata: [DONE]\r\n\r\n");
    assert!(
        body.len() >= 5 * 1024 * 1024,
        "原始 SSE 线缆字节不足 5 MiB：{}",
        body.len()
    );
    let (endpoint, server) = mock(vec![
        Reply {
            status: 200,
            body,
            stall: false,
            chunk_size: 4096,
        },
        Reply::sse(vec![delta("底图已重绘。"), finish("stop")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Done { summary, .. }) if summary == "底图已重绘。"
        ),
        "{:?}",
        events.last()
    );
    let requests = server.await.unwrap();
    assert_eq!(requests.len(), 2);
    let assistant = &requests[1]["messages"][2];
    assert_eq!(assistant["role"], "assistant");
    assert_eq!(assistant["reasoning_content"], "x".repeat(FRAME_COUNT));
    assert_eq!(
        assistant["reasoning_details"],
        json!([{
            "type": "reasoning.text",
            "text": "y".repeat(FRAME_COUNT),
            "index": 0,
            "id": "reasoning-0",
            "format": "deepseek-reasoning-high",
            "stage": "summary",
            "meta": meta,
        }])
    );
    assert_eq!(assistant["tool_calls"][0]["id"], "call-svg");
    assert_eq!(
        assistant["tool_calls"][0]["function"]["name"],
        "ygg_map_save_svg_basemap"
    );
    assert_eq!(
        assistant["tool_calls"][0]["function"]["arguments"],
        arguments
    );
    let calls = outputs(&events);
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "ygg_map_save_svg_basemap");
}

#[tokio::test]
async fn empty_after_tool_results_retries_once_even_after_prior_prose() {
    for recovers in [true, false] {
        let fixture = Fixture::new(false);
        let retry = if recovers {
            Reply::sse(vec![delta("工具结果已核对。"), finish("stop")])
        } else {
            Reply::sse(vec![delta(" ")])
        };
        let (endpoint, server) = mock(vec![
            Reply::sse(vec![
                delta("先查看文件。"),
                native(vec![native_call(0, "call-1", "list_files", "{}")]),
                finish("tool_calls"),
            ]),
            Reply::sse(vec![finish("stop")]),
            retry,
        ])
        .await;
        let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
        if recovers {
            assert!(
                matches!(events.last(), Some(AgentStreamEvent::Done { summary, steps: 3, .. })
                if summary == "工具结果已核对。"),
                "{events:?}"
            );
        } else {
            assert!(
                matches!(events.last(), Some(AgentStreamEvent::Error { message })
                if message.contains("未返回回复")),
                "{events:?}"
            );
            assert!(!events
                .iter()
                .any(|e| matches!(e, AgentStreamEvent::Done { .. })));
        }
        assert_eq!(outputs(&events).len(), 1);
        let requests = server.await.unwrap();
        assert_eq!(requests.len(), 3);
        let previous = requests[1]["messages"].as_array().unwrap();
        let after = requests[2]["messages"].as_array().unwrap();
        assert_eq!(&after[..previous.len()], previous);
        assert_eq!(after.len(), previous.len() + 1);
        assert_eq!(after.last().unwrap()["role"], "user");
        assert!(after.last().unwrap()["content"]
            .as_str()
            .unwrap()
            .contains("继续"));
    }
}

#[tokio::test]
async fn empty_without_tools_or_with_abnormal_finish_fails_without_retry() {
    let fixture = Fixture::new(false);
    for (reason, expected) in [
        ("stop", "未返回回复"),
        ("content_filter", "content_filter"),
        ("malformed_function_call", "malformed_function_call"),
    ] {
        let (endpoint, server) = mock(vec![Reply::sse(vec![finish(reason)])]).await;
        let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
        assert!(
            matches!(events.last(), Some(AgentStreamEvent::Error { message })
            if message.contains(expected)),
            "{events:?}"
        );
        assert_eq!(server.await.unwrap().len(), 1);
    }
}

fn block(name: &str, arguments: Value) -> String {
    let call = json!({"name": name,"arguments":arguments});
    format!("<ygg_tool_call>{call}</ygg_tool_call>")
}

fn blocks(calls: &[(&str, Value)]) -> Reply {
    Reply::sse(vec![delta(
        calls
            .iter()
            .map(|(name, args)| block(name, args.clone()))
            .collect::<String>(),
    )])
}

async fn mock(replies: Vec<Reply>) -> (String, JoinHandle<Vec<Value>>) {
    let limit = replies.len();
    mock_limited(replies, limit).await
}

async fn mock_limited(replies: Vec<Reply>, limit: usize) -> (String, JoinHandle<Vec<Value>>) {
    let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/v1", server.local_addr().unwrap());
    let job = tokio::spawn(async move {
        let mut requests = Vec::new();
        for reply in replies.into_iter().take(limit) {
            let (mut socket, _) = tokio::time::timeout(Duration::from_secs(30), server.accept())
                .await
                .unwrap()
                .unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(i) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                    break i + 4;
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
            let has_auth = headers.lines().any(|line| {
                line.to_ascii_lowercase()
                    .starts_with("authorization: bearer ")
            });
            assert!(has_auth);
            while request.len() < body_start + size {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
            }
            requests.push(serde_json::from_slice(&request[body_start..body_start + size]).unwrap());
            let size = reply.body.len() + usize::from(reply.stall) * 1024;
            let header = format!("HTTP/1.1 {} Mock\r\nContent-Type: text/event-stream\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n", reply.status);
            socket.write_all(header.as_bytes()).await.unwrap();
            for part in reply.body.as_bytes().chunks(reply.chunk_size.max(1)) {
                socket.write_all(part).await.unwrap();
            }
            if reply.stall {
                let end = tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buf))
                    .await
                    .unwrap()
                    .unwrap();
                assert_eq!(end, 0);
            }
        }
        requests
    });
    (endpoint, job)
}

async fn run(request: AgentRunRequest) -> Vec<AgentStreamEvent> {
    let mut events = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(60),
        run_turn(request, |event| events.push(event)),
    )
    .await
    .unwrap();
    events
}

fn completed(events: &[AgentStreamEvent]) {
    assert!(
        matches!(events.last(), Some(AgentStreamEvent::Done { .. })),
        "{:?}",
        events.last()
    );
}

fn outputs(events: &[AgentStreamEvent]) -> Vec<(&str, bool, Value)> {
    events
        .iter()
        .filter_map(|event| match event {
            AgentStreamEvent::ToolCallFinished {
                name,
                ok,
                output_json,
                ..
            } => Some((
                name.as_str(),
                *ok,
                serde_json::from_str(output_json).unwrap(),
            )),
            _ => None,
        })
        .collect()
}

#[test]
fn skills_pin_indexes_and_safe_reference_lookup() {
    let catalog = skills_catalog().unwrap();
    assert_eq!(catalog.tag, "v0.4.0");
    assert_eq!(catalog.commit, "7cfea5a2fe413b7089fb5bf0c54e1ad920e5a03d");
    assert_eq!(catalog.bundle_sha256.len(), 64);
    assert_eq!(catalog.categories.len(), 4);
    assert_eq!(catalog.skills.len(), 16);
    assert_eq!(
        serde_json::from_str::<Value>(&skills_catalog_json().unwrap()).unwrap()["skills"]
            .as_array()
            .unwrap()
            .len(),
        16
    );
    let map_skill = catalog
        .skills
        .iter()
        .find(|skill| skill.id == "ygg-map")
        .unwrap();
    assert!(map_skill.optional);
    let map_doc = load_skill_doc("ygg-map", None).unwrap();
    assert!(map_doc.content.starts_with("---"));
    assert!(map_doc
        .references
        .iter()
        .any(|r| r == "references/spatial-and-basemap-spec.md"));
    let map_ref =
        load_skill_doc("ygg-map", Some("references/spatial-and-basemap-spec.md")).unwrap();
    assert!(!map_ref.content.is_empty());
    assert_eq!(
        map_ref.reference_path.as_deref(),
        Some("references/spatial-and-basemap-spec.md")
    );
    let novel = load_skill_doc("ygg-novel", None).unwrap();
    assert!(novel.content.starts_with("---"));
    let reference = novel.references.first().unwrap();
    let doc = load_skill_doc("ygg-novel", Some(reference)).unwrap();
    assert!(!doc.content.is_empty());
    assert_eq!(doc.reference_path.as_ref(), Some(reference));
    assert!(load_skill_doc("../ygg-novel", None).is_err());
    for bad in [
        "../SKILL.md",
        "/etc/passwd",
        "references/../SKILL.md",
        "C:\\outside.md",
        "\0",
    ] {
        assert!(load_skill_doc("ygg-novel", Some(bad)).is_err());
    }
}

#[tokio::test]
async fn native_fragmented_calls_continue_with_tool_roles() {
    let fixture = Fixture::new(false);
    fixture.sandbox();
    let reference = load_skill_doc("ygg-novel", None).unwrap().references[0].clone();
    let ref_args = json!({"skill_id":"ygg-novel","reference_path":reference}).to_string();
    let (endpoint, server) = mock(vec![
        Reply::sse(vec![
            native(vec![native_call(0, "call-", "load_", r#"{"skill"#)]),
            native(vec![native_call(0, "1", "skill", r#"_id":"ygg-novel"}"#)]),
        ]),
        Reply::sse(vec![
            native(vec![
                native_call(2, "call-4", "ygg_novel_list", "{}"),
                native_call(0, "call-2", "load_skill_reference", &ref_args),
            ]),
            native(vec![native_call(1, "call-3", "ygg_check", "{}")]),
        ]),
        Reply::sse(vec![native(vec![native_call(
            0,
            "call-5",
            "write_file",
            json!({"path":NOTES,"content":"小镇醒了。\n"}).to_string(),
        )])]),
        Reply::sse(vec![delta("提纲"), delta("已写入。")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Native)).await;
    completed(&events);
    let calls = outputs(&events);
    assert_eq!(
        calls
            .iter()
            .map(|(name, ok, _)| (*name, *ok))
            .collect::<Vec<_>>(),
        vec![
            ("load_skill", true),
            ("load_skill_reference", true),
            ("ygg_check", true),
            ("ygg_novel_list", true),
            ("write_file", true),
        ]
    );
    assert!(matches!(
        events[0],
        AgentStreamEvent::ToolCallStarted { .. }
    ));
    assert!(matches!(events[1], AgentStreamEvent::SkillLoaded { .. }));
    assert!(matches!(
        events[2],
        AgentStreamEvent::ToolCallFinished { .. }
    ));
    assert!(matches!(
        events[events.len() - 2],
        AgentStreamEvent::TurnChangesReady { .. }
    ));
    assert!(
        matches!(&events[events.len() - 1], AgentStreamEvent::Done {steps:4, summary, ..} if summary == "提纲已写入。")
    );
    assert_eq!(
        fs::read_to_string(fixture.project.join(NOTES)).unwrap(),
        "小镇醒了。\n"
    );
    let requests = server.await.unwrap();
    let system = requests[0]["messages"][0]["content"].as_str().unwrap();
    for skill in skills_catalog().unwrap().skills {
        if skill.id == "ygg-play" {
            assert!(
                !system.contains(&format!("- {} |", skill.id)),
                "system prompt 不应列出 ygg-play：{system}"
            );
        } else {
            assert!(
                system.contains(&skill.id),
                "缺少技能 {}：{system}",
                skill.id
            );
        }
    }
    assert!(system.contains("宿主职责边界"));
    assert!(system.contains("世界书/角色/{主角ID}/"));
    assert!(system.contains("世界书/扮演准则/"));
    assert!(!system.contains("ygg_play_config"));
    assert!(system.contains("测试作品摘要"));
    assert!(!system.contains(&load_skill_doc("ygg-novel", None).unwrap().content));
    assert_eq!(requests[0]["tool_choice"], "auto");
    assert_eq!(requests[1]["messages"][2]["tool_calls"][0]["id"], "call-1");
    assert_eq!(requests[1]["messages"][3]["role"], "tool");
    assert_eq!(requests[1]["messages"][3]["tool_call_id"], "call-1");
    for assistant in requests.last().unwrap()["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["role"] == "assistant")
    {
        for key in ["reasoning_content", "reasoning", "reasoning_details"] {
            assert!(
                assistant.get(key).is_none(),
                "unexpected field {key}: {assistant}"
            );
        }
        for call in assistant["tool_calls"].as_array().unwrap() {
            assert!(call.get("extra_content").is_none(), "{call}");
        }
    }
}

#[tokio::test]
async fn auto_downgrades_on_tools_rejection_and_streams_only_prose() {
    let fixture = Fixture::new(false);
    let text = format!(
        "继续。{}{}",
        block(
            "write_file",
            json!({"path":NOTES,"content":"字面 </ygg_tool_call> 标记"})
        ),
        block("list_files", json!({"prefix":"作者资料"}))
    );
    let frames = text
        .chars()
        .collect::<Vec<_>>()
        .chunks(11)
        .map(|chunk| delta(chunk.iter().collect::<String>()))
        .collect();
    let (endpoint, server) = mock(vec![
        Reply {
            status: 400,
            body: format!(r#"{{"error":{{"message":"tools is not supported; {SECRET}"}}}}"#),
            stall: false,
            chunk_size: 47,
        },
        Reply::sse(frames),
        Reply::sse(vec![delta("已完成。")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Auto)).await;
    completed(&events);
    assert_eq!(outputs(&events).len(), 2);
    assert!(outputs(&events).iter().all(|(_, ok, _)| *ok));
    assert_eq!(
        fs::read_to_string(fixture.project.join(NOTES)).unwrap(),
        "字面 </ygg_tool_call> 标记"
    );
    let text: String = events
        .iter()
        .filter_map(|event| match event {
            AgentStreamEvent::AssistantDelta { delta } => Some(delta.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(text, "继续。已完成。");
    let requests = server.await.unwrap();
    assert!(requests[0].get("tools").is_some());
    assert!(requests[1].get("tools").is_none());
    assert!(requests[1]["messages"][0]["content"]
        .as_str()
        .unwrap()
        .contains("<ygg_tool_call>"));
    assert!(
        requests[2]["messages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["content"]
                .as_str()
                .is_some_and(|s| s.starts_with("<ygg_tool_result>")))
            .count()
            == 2
    );
    assert!(!format!("{events:?}").contains(SECRET));
}

#[tokio::test]
async fn unrelated_http_error_does_not_downgrade_or_echo_upstream() {
    let fixture = Fixture::new(false);
    let (endpoint, server) = mock(vec![Reply {
        status: 422,
        body: format!("invalid model and echoed key {SECRET}"),
        stall: false,
        chunk_size: 47,
    }])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::Auto)).await;
    assert!(
        matches!(events.as_slice(), [AgentStreamEvent::Error { message }] if message == "模型 HTTP 422")
    );
    assert_eq!(server.await.unwrap().len(), 1);
}

#[tokio::test]
async fn subcall_uses_configured_light_model_and_two_messages_only() {
    for separate in [true, false] {
        let fixture = Fixture::new(false);
        let (endpoint, server) = mock(vec![
            blocks(&[("run_isolated_subcall", json!({"system_prompt":"隔离规则","user_prompt":"独立材料","response_mode":"prompt_json"}))]),
            Reply::sse(vec![delta(r#"{"accepted":true}"#)]),
            Reply::sse(vec![delta("已复核。")]),
        ]).await;
        let mut request = fixture.request(endpoint.clone(), AgentToolProtocol::PromptFallback);
        request.history.push(LlmMessage {
            role: "user".into(),
            content: "旧会话材料".into(),
        });
        let settings = storage::AppSettings {
            separate_bookkeeper: separate,
            bookkeeper_model: storage::ModelProfile {
                base_url: endpoint,
                api_key: SECRET.into(),
                model: "light".into(),
                ..Default::default()
            },
            ..Default::default()
        };
        storage::save_settings(fixture.app.to_str().unwrap(), &settings).unwrap();
        let events = run(request).await;
        completed(&events);
        let model = if separate { "light" } else { "primary" };
        assert!(
            matches!(&events[1], AgentStreamEvent::SubcallStarted {model: actual} if actual == model)
        );
        assert!(matches!(
            &events[2],
            AgentStreamEvent::SubcallFinished { ok: true, .. }
        ));
        assert_eq!(outputs(&events)[0].2["json"]["accepted"], true);
        let requests = server.await.unwrap();
        let subcall = &requests[1];
        assert_eq!(subcall["model"], model);
        assert_eq!(subcall["messages"].as_array().unwrap().len(), 2);
        assert_eq!(subcall["messages"][1]["content"], "独立材料");
        assert!(!subcall.to_string().contains("旧会话材料"));
        assert!(!subcall.to_string().contains("主对话"));
        assert!(subcall.get("tools").is_none());
    }
}

#[tokio::test]
async fn quickjs_novel_diagnostics_and_epub_archive() {
    let fixture = Fixture::new(false);
    fixture.sandbox();
    let (endpoint, server) = mock(vec![
        blocks(&[
            ("ygg_status", json!({})),
            ("ygg_check", json!({})),
            ("ygg_tree", json!({})),
            ("ygg_novel_list", json!({})),
            ("ygg_novel_context", json!({"chapter_path":NOVEL})),
            ("ygg_novel_check", json!({"chapter_path":NOVEL})),
            ("ygg_novel_review_prompt", json!({"chapter_path":NOVEL})),
            ("ygg_novel_sync_prompt", json!({"chapter_path":NOVEL})),
            (
                "ygg_novel_sync_apply",
                json!({"chapter_path":NOVEL,"proposal":{},"dry_run":true}),
            ),
            (
                "ygg_novel_sync_apply",
                json!({"chapter_path":NOVEL,"proposal":{},"dry_run":false}),
            ),
            ("ygg_novel_export", json!({"format":"md"})),
            ("ygg_novel_export", json!({"format":"text"})),
            (
                "ygg_novel_export",
                json!({"format":"epub","output_path":"小说/导出/雨中.epub"}),
            ),
        ]),
        Reply::sse(vec![delta("完成三种导出。")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::PromptFallback)).await;
    completed(&events);
    server.await.unwrap();
    let calls = outputs(&events);
    assert_eq!(calls.len(), 13);
    for (name, ok, value) in &calls {
        assert!(ok, "{name}: {value}");
        assert!(value.is_object(), "{name}");
    }
    assert_eq!(calls[1].2["summary"]["错误"], 0);
    assert!(calls[2].2["markdown"].as_str().unwrap().contains("事件树"));
    assert!(calls[10].2["content"]
        .as_str()
        .unwrap()
        .contains("灯还亮着"));
    assert_eq!(calls[11].2["format"], "txt");
    assert_eq!(calls[12].2["entries"][0]["store"], true);
    assert!(fs::read_to_string(fixture.project.join(NOVEL))
        .unwrap()
        .contains("已记账: true"));
    let file = fs::File::open(fixture.project.join("小说/导出/雨中.epub")).unwrap();
    let mut zip = zip::ZipArchive::new(file).unwrap();
    {
        let mut mimetype = zip.by_index(0).unwrap();
        assert_eq!(mimetype.name(), "mimetype");
        assert_eq!(mimetype.compression(), zip::CompressionMethod::Stored);
        let mut content = String::new();
        mimetype.read_to_string(&mut content).unwrap();
        assert_eq!(content, "application/epub+zip");
    }
    for name in ["META-INF/container.xml", "OEBPS/content.opf"] {
        let mut entry = zip.by_name(name).unwrap();
        assert_eq!(entry.compression(), zip::CompressionMethod::Deflated);
        if name.ends_with(".opf") {
            let mut opf = String::new();
            entry.read_to_string(&mut opf).unwrap();
            assert!(opf.contains(r#"version="3.0""#));
        }
    }
}

#[tokio::test]
async fn shared_sandbox_blocks_all_file_operations_and_preserves_ide_policy() {
    let fixture = Fixture::new(false);
    fixture.write(NOTES, "这里有甲、甲。\n第二行\n第三行\n");
    let outside = fixture.dir.join("outside.txt");
    fs::write(&outside, "保留").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, fixture.project.join("作者资料/link.md")).unwrap();
    let paths = [
        "../outside.txt",
        outside.to_str().unwrap(),
        ".git/config",
        "作者资料/.git/config",
        "任意目录/note.md",
        "作者资料/\0.md",
        #[cfg(unix)]
        "作者资料/link.md",
    ];
    let mut batch = Vec::new();
    for path in paths {
        for name in ["read_file", "write_file", "edit_file", "delete_file"] {
            let args = match name {
                "write_file" => json!({"path":path,"content":"改写"}),
                "edit_file" => json!({"path":path,"old_text":"保留","new_text":"改写"}),
                _ => json!({"path":path}),
            };
            batch.push((name, args));
        }
    }
    let invalid = batch.len();
    batch.extend([
        (
            "edit_file",
            json!({"path":NOTES,"old_text":"甲","new_text":"乙"}),
        ),
        (
            "read_file",
            json!({"path":NOTES,"start_line":2,"end_line":2}),
        ),
        (
            "search_files",
            json!({"query":"第[二三]行","regex":true,"prefix":"作者资料","limit":1}),
        ),
        ("list_files", json!({"prefix":"作者资料"})),
    ]);
    let (endpoint, server) =
        mock(vec![blocks(&batch), Reply::sse(vec![delta("核对完毕。")])]).await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::PromptFallback)).await;
    completed(&events);
    server.await.unwrap();
    let results = outputs(&events);
    assert!(
        results[..=invalid].iter().all(|(_, ok, _)| !ok),
        "{results:?}"
    );
    assert_eq!(results[invalid + 1].2["content"], "第二行\n");
    assert_eq!(results[invalid + 2].2["matches"][0]["line"], 2);
    assert_eq!(results[invalid + 3].2["files"], json!([NOTES]));
    assert_eq!(fs::read_to_string(outside).unwrap(), "保留");
    // 桌面 IDE 单文件可读 作者资料/，批量写仍拒绝 作者资料/ 与只读 来源资料/
    assert!(workspace::workspace_read_file(fixture.project.to_str().unwrap(), NOTES).is_ok());
    assert!(workspace::workspace_apply_batch(
        fixture.project.to_str().unwrap(),
        &json!({ NOTES: "批量覆写" }).to_string(),
        "[]",
    )
    .is_err());
    assert!(workspace::workspace_apply_batch(
        fixture.project.to_str().unwrap(),
        &json!({ "来源资料/第一卷.txt": "批量覆写" }).to_string(),
        "[]",
    )
    .is_err());
}

#[tokio::test]
async fn managed_snapshot_restores_create_modify_and_delete() {
    let fixture = Fixture::new(true);
    let original = "甲\r\n乙\r\n保留\r\n";
    fixture.write(NOTES, original);
    let dropped = "小说/笔记/弃稿.md";
    fixture.write(dropped, b"\xEF\xBB\xBFkeep\r\n");
    let new = "作者资料/新建/内层/提纲.md";
    let (endpoint, server) = mock(vec![
        blocks(&[
            ("write_file", json!({"path":new,"content":"序\n甲\n"})),
            (
                "edit_file",
                json!({"path":NOTES,"old_text":"乙\r\n","new_text":"丙\n追加\n"}),
            ),
            ("delete_file", json!({"path":dropped})),
        ]),
        Reply::sse(vec![delta("已修改。")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::PromptFallback)).await;
    completed(&events);
    server.await.unwrap();
    let app = fixture.app.to_str().unwrap();
    let listed = list_turn_snapshots(app, &fixture.target).unwrap();
    assert_eq!(listed.len(), 1);
    let summary = &listed[0];
    assert_eq!(summary.files.len(), 3);
    assert!(!summary.rolled_back);
    assert!(summary.created_at.ends_with('Z'));
    assert_eq!(summary.user_prompt_preview, "独立测试的主对话");
    for change in &summary.files {
        match change.kind {
            AgentFileChangeKind::Created => assert_eq!(
                (
                    change.path.as_str(),
                    change.lines_added,
                    change.lines_removed
                ),
                (new, 2, 0)
            ),
            AgentFileChangeKind::Modified => assert_eq!(
                (
                    change.path.as_str(),
                    change.lines_added,
                    change.lines_removed
                ),
                (NOTES, 2, 1)
            ),
            AgentFileChangeKind::Deleted => assert_eq!(
                (
                    change.path.as_str(),
                    change.lines_added,
                    change.lines_removed
                ),
                (dropped, 0, 1)
            ),
        }
    }
    let rolled = rollback_turn_snapshot(app, &fixture.target, &summary.snapshot_id).unwrap();
    assert!(rolled.rolled_back);
    assert_eq!(rolled.restored_paths.len(), 3);
    assert_eq!(
        fs::read(fixture.project.join(NOTES)).unwrap(),
        original.as_bytes()
    );
    assert_eq!(
        fs::read(fixture.project.join(dropped)).unwrap(),
        b"\xEF\xBB\xBFkeep\r\n"
    );
    assert!(!fixture.project.join("作者资料/新建").exists());
    assert!(list_turn_snapshots(app, &fixture.target).unwrap()[0].rolled_back);
    assert!(
        rollback_turn_snapshot(app, &fixture.target, &summary.snapshot_id)
            .unwrap_err()
            .contains("已撤销")
    );
}

#[tokio::test]
async fn cancelled_stream_keeps_snapshot_and_redacts_split_key() {
    let fixture = Fixture::new(false);
    let tail = format!(
        "data: {}\n\ndata: {}\n\n",
        delta(&SECRET[..8]),
        delta(&SECRET[8..])
    );
    let (endpoint, server) = mock(vec![
        blocks(&[("write_file", json!({"path":NOTES,"content":"草稿"}))]),
        Reply {
            status: 200,
            body: tail,
            stall: true,
            chunk_size: 47,
        },
    ])
    .await;
    let request = fixture.request(endpoint, AgentToolProtocol::PromptFallback);
    let id = request.run_id.clone();
    let mut events = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(10),
        run_turn(request, |event| {
            if let AgentStreamEvent::AssistantDelta { delta } = &event {
                assert_eq!(delta, "<redacted>");
                assert!(cancel_run(&id));
            }
            events.push(event);
        }),
    )
    .await
    .unwrap();
    server.await.unwrap();
    assert!(matches!(events.last(), Some(AgentStreamEvent::Cancelled)));
    assert!(matches!(
        events[events.len() - 2],
        AgentStreamEvent::TurnChangesReady { .. }
    ));
    assert!(!format!("{events:?}").contains(SECRET));
    assert!(!cancel_run(&id));
}

#[tokio::test]
async fn max_steps_and_output_bound_produce_valid_json() {
    let fixture = Fixture::new(false);
    fixture.write(NOTES, "「文本」\"\n".repeat(1000));
    let (endpoint, server) = mock(vec![blocks(&[("read_file", json!({"path":NOTES}))])]).await;
    let mut request = fixture.request(endpoint, AgentToolProtocol::PromptFallback);
    request.max_steps = Some(1);
    request.max_tool_output_bytes = Some(640);
    assert!(!format!("{request:?}").contains(SECRET));
    let events = run(request).await;
    assert!(matches!(
        events.last(),
        Some(AgentStreamEvent::Done {
            steps: 1,
            step_limit_reached: true,
            ..
        })
    ));
    let calls = outputs(&events);
    assert_eq!(calls[0].2["truncated"], true);
    assert!(calls[0].2.to_string().len() <= 640);
    assert_eq!(server.await.unwrap().len(), 1);
}

#[tokio::test]
async fn default_run_exceeds_legacy_32_steps_without_truncation() {
    let fixture = Fixture::new(false);
    let mut replies: Vec<Reply> = (0..35)
        .map(|_| blocks(&[("list_files", json!({}))]))
        .collect();
    replies.push(Reply::sse(vec![delta("全部完成。"), finish("stop")]));
    let (endpoint, server) = mock(replies).await;
    let mut request = fixture.request(endpoint, AgentToolProtocol::PromptFallback);
    request.max_steps = None;
    let events = run(request).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Done {
                steps: 36,
                step_limit_reached: false,
                ..
            })
        ),
        "{:?}",
        events.last()
    );
    assert_eq!(server.await.unwrap().len(), 36);
}

#[tokio::test]
async fn consecutive_identical_tool_failures_trip_circuit_breaker() {
    let fixture = Fixture::new(false);
    let replies: Vec<Reply> = (0..7)
        .map(|_| blocks(&[("read_file", json!({"path":"世界书/不存在.md"}))]))
        .collect();
    let (endpoint, server) = mock_limited(replies, 5).await;
    let mut request = fixture.request(endpoint, AgentToolProtocol::PromptFallback);
    request.max_steps = None;
    let events = run(request).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Error { message }) if message.contains("连续重复报错")
        ),
        "{:?}",
        events.last()
    );
    assert_eq!(server.await.unwrap().len(), 5);

    let fixture = Fixture::new(false);
    let replies: Vec<Reply> = (0..7)
        .map(|index| {
            Reply::sse(vec![
                native(vec![native_call(
                    0,
                    &format!("call-{index}"),
                    "read_file",
                    "{",
                )]),
                finish("tool_calls"),
            ])
        })
        .collect();
    let (endpoint, server) = mock_limited(replies, 5).await;
    let mut request = fixture.request(endpoint, AgentToolProtocol::Native);
    request.max_steps = None;
    let events = run(request).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Error { message }) if message.contains("连续重复报错")
        ),
        "{:?}",
        events.last()
    );
    assert_eq!(server.await.unwrap().len(), 5);
}

#[tokio::test]
async fn distinct_or_interleaved_tool_calls_reset_failure_streak() {
    let fixture = Fixture::new(false);
    let mut replies: Vec<Reply> = (0..4)
        .map(|_| blocks(&[("read_file", json!({"path":"世界书/不存在.md"}))]))
        .collect();
    replies.push(blocks(&[(
        "read_file",
        json!({"path":"世界书/另一个不存在.md"}),
    )]));
    replies.extend((0..4).map(|_| blocks(&[("read_file", json!({"path":"世界书/不存在.md"}))])));
    replies.push(Reply::sse(vec![delta("已完成。"), finish("stop")]));
    let (endpoint, server) = mock(replies).await;
    let mut request = fixture.request(endpoint, AgentToolProtocol::PromptFallback);
    request.max_steps = None;
    let events = run(request).await;
    assert!(
        matches!(
            events.last(),
            Some(AgentStreamEvent::Done {
                steps: 10,
                step_limit_reached: false,
                ..
            })
        ),
        "{:?}",
        events.last()
    );
    assert_eq!(server.await.unwrap().len(), 10);
}

#[tokio::test]
async fn play_context_status_and_safe_pack_reuse_quickjs() {
    let fixture = Fixture::new(false);
    fixture.sandbox();
    let output = "作者资料/导出/卡.png";
    let (endpoint, server) = mock(vec![
        blocks(&[
            ("list_skills", json!({})),
            ("load_skill", json!({"skill_id":"ygg-play"})),
            (
                "ygg_play_init_card",
                json!({"options":{"sealOptions":{"开局时间":"纪元0001年01月01日"}}}),
            ),
            ("ygg_play_init_sandbox", json!({"options":{}})),
            ("ygg_play_status", json!({})),
            ("ygg_pack_preview", json!({})),
            ("ygg_pack", json!({"output_path":output})),
        ]),
        Reply::sse(vec![delta("打包完成。")]),
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::PromptFallback)).await;
    completed(&events);
    let requests = server.await.unwrap();
    let system = requests[0]["messages"][0]["content"].as_str().unwrap();
    assert!(system.contains("宿主职责边界"));
    assert!(system.contains("世界书/角色/{主角ID}/"));
    assert!(system.contains("世界书/扮演准则/"));
    assert!(!system.contains("ygg_play_config"));
    assert!(!system.contains("- ygg-play |"));
    let calls = outputs(&events);
    assert!(calls[0].1, "list_skills: {}", calls[0].2);
    let listed_skills = calls[0].2["skills"].as_array().unwrap();
    let listed_cats = calls[0].2["categories"].as_array().unwrap();
    assert_eq!(listed_skills.len(), 15);
    assert_eq!(listed_cats.len(), 3);
    assert!(!listed_skills.iter().any(|s| s["id"] == "ygg-play"));
    assert!(!listed_cats.iter().any(|c| c["id"] == "play"));

    for (name, ok, val) in &calls[1..=4] {
        assert!(!ok, "expected rejection for {name}");
        assert!(
            val["error"].as_str().unwrap_or("").contains("扮演"),
            "expected guidance for {name}: {val}"
        );
    }

    assert!(calls[5].1, "ygg_pack_preview: {}", calls[5].2);
    assert_eq!(calls[5].2["program_fingerprint"], FINGERPRINT);
    assert!(calls[6].1, "ygg_pack: {}", calls[6].2);
    let bytes = fs::read(fixture.project.join(Path::new(output))).unwrap();
    assert!(bytes.starts_with(b"\x89PNG\r\n\x1A\n"));
}

#[tokio::test]
async fn snapshot_after_model_error_and_conflicting_rollback_are_safe() {
    let fixture = Fixture::new(false);
    let (endpoint, server) = mock(vec![
        blocks(&[("write_file", json!({"path":NOTES,"content":"第一稿"}))]),
        Reply {
            status: 500,
            body: "unavailable".into(),
            stall: false,
            chunk_size: 47,
        },
    ])
    .await;
    let events = run(fixture.request(endpoint, AgentToolProtocol::PromptFallback)).await;
    server.await.unwrap();
    assert!(matches!(
        events.as_slice(),
        [
            _,
            _,
            AgentStreamEvent::TurnChangesReady { .. },
            AgentStreamEvent::Error { .. }
        ]
    ));
    let app = fixture.app.to_str().unwrap();
    let snapshots = list_turn_snapshots(app, &fixture.target).unwrap();
    fixture.write(NOTES, "人工第二稿");
    let error =
        rollback_turn_snapshot(app, &fixture.target, &snapshots[0].snapshot_id).unwrap_err();
    assert!(error.contains("已变化"));
    assert_eq!(
        fs::read_to_string(fixture.project.join(NOTES)).unwrap(),
        "人工第二稿"
    );
}

async fn mock_with_headers(replies: Vec<Reply>) -> (String, JoinHandle<Vec<(String, Value)>>) {
    let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/v1", server.local_addr().unwrap());
    let job = tokio::spawn(async move {
        let mut requests = Vec::new();
        for reply in replies {
            let (mut socket, _) = tokio::time::timeout(Duration::from_secs(30), server.accept())
                .await
                .unwrap()
                .unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(i) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                    break i + 4;
                }
            };
            let headers = String::from_utf8_lossy(&request[..body_start]).into_owned();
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
            let body: Value =
                serde_json::from_slice(&request[body_start..body_start + size]).unwrap();
            requests.push((headers, body));
            let header = format!(
                "HTTP/1.1 {} Mock\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                reply.status,
                reply.body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            for part in reply.body.as_bytes().chunks(reply.chunk_size.max(1)) {
                socket.write_all(part).await.unwrap();
            }
        }
        requests
    });
    (endpoint, job)
}

fn header_value(raw_headers: &str, target: &str) -> Option<String> {
    raw_headers.lines().find_map(|line| {
        let (name, value) = line.split_once(':')?;
        name.trim()
            .eq_ignore_ascii_case(target)
            .then(|| value.trim().to_string())
    })
}

fn is_ses_hex32(value: &str) -> bool {
    value.len() == 36
        && value.starts_with("ses_")
        && value[4..]
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

#[tokio::test]
async fn agent_session_affinity_and_isolated_subcall_headers() {
    let fixture = Fixture::new(false);
    let (endpoint, server) = mock_with_headers(vec![
        // Turn 1, step 1: tool call list_files
        Reply::sse(vec![
            native(vec![native_call(0, "call-1", "list_files", "{}")]),
            finish("tool_calls"),
        ]),
        // Turn 1, step 2: trigger isolated subcall
        Reply::sse(vec![
            native(vec![native_call(
                0,
                "call-2",
                "run_isolated_subcall",
                json!({
                    "system_prompt": "隔离规则",
                    "user_prompt": "独立材料",
                    "response_mode": "prompt_json"
                })
                .to_string(),
            )]),
            finish("tool_calls"),
        ]),
        // Turn 1, isolated subcall response
        Reply::sse(vec![delta(r#"{"ok":true}"#)]),
        // Turn 1, step 3: final answer
        Reply::sse(vec![delta("第一轮完成。"), finish("stop")]),
        // Turn 2, same session_id
        Reply::sse(vec![delta("第二轮完成。"), finish("stop")]),
        // Turn 3, different session_id
        Reply::sse(vec![delta("新会话完成。"), finish("stop")]),
    ])
    .await;

    let mut turn1 = fixture.request(endpoint.clone(), AgentToolProtocol::Native);
    turn1.session_id = Some("sess-affinity-a".into());
    completed(&run(turn1).await);

    let mut turn2 = fixture.request(endpoint.clone(), AgentToolProtocol::Native);
    turn2.session_id = Some("sess-affinity-a".into());
    completed(&run(turn2).await);

    let mut turn3 = fixture.request(endpoint, AgentToolProtocol::Native);
    turn3.session_id = Some("sess-affinity-b".into());
    completed(&run(turn3).await);

    let captured = server.await.unwrap();
    assert_eq!(captured.len(), 6);

    for (raw_headers, _) in &captured {
        assert_eq!(
            header_value(raw_headers, "user-agent").as_deref(),
            Some(ygg_rust_core::llm::CLIENT_USER_AGENT)
        );
    }

    let s1 = header_value(&captured[0].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();
    let s2 = header_value(&captured[1].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();
    let subcall_ses = header_value(&captured[2].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();
    let s3 = header_value(&captured[3].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();
    let turn2_ses = header_value(&captured[4].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();
    let turn3_ses = header_value(&captured[5].0, ygg_rust_core::llm::HEADER_SESSION_ID).unwrap();

    for sid in [&s1, &s2, &subcall_ses, &s3, &turn2_ses, &turn3_ses] {
        assert!(is_ses_hex32(sid), "invalid x-session-id: {sid}");
    }
    assert_eq!(s1, s2);
    assert_eq!(s1, s3);
    assert_eq!(s1, turn2_ses);
    assert_ne!(subcall_ses, s1);
    assert_ne!(turn3_ses, s1);
}

#[tokio::test]
async fn agent_forwards_reasoning_effort_when_set_and_omits_when_default() {
    let fixture = Fixture::new(false);
    let (endpoint, server) = mock(vec![
        Reply::sse(vec![delta("高档位完成。")]),
        Reply::sse(vec![delta("默认档位完成。")]),
    ])
    .await;

    let mut req_high = fixture.request(endpoint.clone(), AgentToolProtocol::Native);
    req_high.primary_model.as_mut().unwrap().reasoning_effort = Some("high".into());
    let events_high = run(req_high).await;
    completed(&events_high);

    let mut req_default = fixture.request(endpoint, AgentToolProtocol::Native);
    req_default.primary_model.as_mut().unwrap().reasoning_effort = None;
    let events_default = run(req_default).await;
    completed(&events_default);

    let requests = server.await.unwrap();
    assert_eq!(requests.len(), 2);
    assert_eq!(requests[0]["reasoning_effort"], "high");
    assert!(
        requests[1].get("reasoning_effort").is_none(),
        "默认思考档位不应在 Agent 请求体中附带 reasoning_effort：{}",
        requests[1]
    );
}
