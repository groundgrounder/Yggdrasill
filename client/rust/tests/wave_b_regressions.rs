use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    task::JoinHandle,
};
use ygg_rust_core::{
    api::agent::{
        list_turn_snapshots, load_skill_doc, rollback_turn_snapshot, run_turn, skills_catalog,
        AgentProjectTarget, AgentRunRequest, AgentStreamEvent, AgentToolProtocol,
    },
    llm::{
        self, LlmMessage, LlmResponseMode, LlmStreamEvent, LlmStreamEventKind, LlmStreamRequest,
    },
    mcp::{server::McpServerState, McpServerOptions},
    novel, package,
    storage::{self, AppSettings, WorldMeta},
    sync::{
        self,
        config::{self, WebDavConfig},
    },
    terminal, workspace,
};

struct TempDir(PathBuf);

impl TempDir {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(storage::generate_id(prefix));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn str(&self) -> &str {
        self.0.to_str().unwrap()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Default)]
struct DavState {
    dirs: BTreeSet<String>,
    files: BTreeMap<String, Vec<u8>>,
    requests: Vec<(String, String, Option<String>)>,
    fail_next_manifest: bool,
}

struct MockDav {
    endpoint: String,
    state: Arc<Mutex<DavState>>,
    task: JoinHandle<()>,
}

impl MockDav {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/dav/root", listener.local_addr().unwrap());
        let state = Arc::new(Mutex::new(DavState {
            dirs: ["/dav/root".to_string()].into(),
            ..DavState::default()
        }));
        let server = state.clone();
        let task = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let st = server.clone();
                tokio::spawn(async move {
                    let _ = dav_respond(stream, st).await;
                });
            }
        });
        Self {
            endpoint,
            state,
            task,
        }
    }

    fn device(&self, name: &str) -> TempDir {
        let dev = TempDir::new(&format!("yg-wb-{name}"));
        config::save(
            dev.str(),
            WebDavConfig {
                endpoint_url: self.endpoint.clone(),
                enabled: true,
                username: "fixture-user".into(),
                password: "fixture-password".into(),
                passphrase: "fixture-passphrase".into(),
                ..WebDavConfig::default()
            },
        )
        .unwrap();
        dev
    }

    fn put_raw(&self, rel: &str, bytes: Vec<u8>) {
        let full = format!("/dav/root/Yggdrasill/{}", rel.trim_start_matches('/'));
        let mut st = self.state.lock().unwrap();
        let mut cur = "/dav/root".to_string();
        let scoped = format!("Yggdrasill/{}", rel.trim_start_matches('/'));
        let parts: Vec<&str> = scoped.split('/').collect();
        for seg in &parts[..parts.len().saturating_sub(1)] {
            cur.push('/');
            cur.push_str(seg);
            st.dirs.insert(cur.clone());
        }
        st.files.insert(full, bytes);
    }

    fn mkdir_raw(&self, rel: &str) {
        let mut st = self.state.lock().unwrap();
        let mut cur = "/dav/root".to_string();
        let scoped = format!("Yggdrasill/{}", rel.trim_start_matches('/'));
        for seg in scoped.split('/').filter(|s| !s.is_empty()) {
            cur.push('/');
            cur.push_str(seg);
            st.dirs.insert(cur.clone());
        }
    }

    fn get_raw(&self, rel: &str) -> Option<Vec<u8>> {
        let full = format!("/dav/root/Yggdrasill/{}", rel.trim_start_matches('/'));
        self.state.lock().unwrap().files.get(&full).cloned()
    }

    fn requests(&self) -> Vec<(String, String, Option<String>)> {
        self.state.lock().unwrap().requests.clone()
    }

    fn clear_requests(&self) {
        self.state.lock().unwrap().requests.clear();
    }
}

impl Drop for MockDav {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn dav_respond(mut stream: TcpStream, state: Arc<Mutex<DavState>>) -> std::io::Result<()> {
    let mut request = Vec::new();
    let mut chunk = [0u8; 8192];
    let header_end = loop {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            return Ok(());
        }
        request.extend_from_slice(&chunk[..read]);
        if let Some(i) = request.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
    };
    let header = String::from_utf8_lossy(&request[..header_end]).to_string();
    let mut first = header.lines().next().unwrap().split_whitespace();
    let method = first.next().unwrap();
    let path = first.next().unwrap().trim_end_matches('/');
    let header_value = |name: &str| {
        header
            .lines()
            .filter_map(|line| line.split_once(':'))
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.trim())
    };
    let length = header_value("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    while request.len() - header_end < length {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            return Ok(());
        }
        request.extend_from_slice(&chunk[..read]);
    }
    let parent = path.rsplit_once('/').unwrap().0;
    let depth = header_value("depth");
    let (status, body) = {
        let mut st = state.lock().unwrap();
        st.requests
            .push((method.into(), path.into(), depth.map(String::from)));
        let mut body = Vec::new();
        let status = match method {
            "OPTIONS" => "200 OK",
            "MKCOL" if !st.dirs.contains(parent) => "409 Conflict",
            "MKCOL" if st.dirs.insert(path.into()) => "201 Created",
            "MKCOL" => "405 Method Not Allowed",
            "PUT" if !st.dirs.contains(parent) => "409 Conflict",
            "PUT" if st.fail_next_manifest && path.ends_with("/manifest.json") => {
                st.fail_next_manifest = false;
                "503 Service Unavailable"
            }
            "PUT" => {
                st.files.insert(
                    path.into(),
                    request[header_end..header_end + length].to_vec(),
                );
                "201 Created"
            }
            "GET" => match st.files.get(path) {
                Some(b) => {
                    body = b.clone();
                    "200 OK"
                }
                None => "404 Not Found",
            },
            "DELETE" => {
                if st.files.remove(path).is_some() || st.dirs.remove(path) {
                    "204 No Content"
                } else {
                    "404 Not Found"
                }
            }
            "PROPFIND" if !st.dirs.contains(path) => "404 Not Found",
            "PROPFIND" => {
                let xml = format!(
                    "<D:multistatus xmlns:D='DAV:'><D:response><D:href>{path}/</D:href><D:propstat><D:prop><D:getlastmodified>Thu, 10 Dec 2020 12:00:00 GMT</D:getlastmodified></D:prop></D:propstat></D:response></D:multistatus>"
                );
                body = xml.into_bytes();
                "207 Multi-Status"
            }
            _ => "501 Not Implemented",
        };
        (status, body)
    };
    stream
        .write_all(
            format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            )
            .as_bytes(),
        )
        .await?;
    stream.write_all(&body).await
}

fn build_zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut cursor = std::io::Cursor::new(Vec::<u8>::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            writer.start_file(*name, opts).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap();
    }
    cursor.into_inner()
}

async fn spawn_mock_llm_server(responses: Vec<String>) -> (String, JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
    let queue = Arc::new(Mutex::new(std::collections::VecDeque::from(responses)));
    let task = tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let body = queue.lock().unwrap().pop_front().unwrap_or_default();
            tokio::spawn(async move {
                let mut req = Vec::new();
                let mut buf = [0u8; 4096];
                let header_end = loop {
                    match stream.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => {
                            req.extend_from_slice(&buf[..n]);
                            if let Some(pos) = req.windows(4).position(|w| w == b"\r\n\r\n") {
                                break pos + 4;
                            }
                        }
                    }
                };
                let head = String::from_utf8_lossy(&req[..header_end]);
                let len = head
                    .lines()
                    .filter_map(|l| l.split_once(':'))
                    .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
                    .and_then(|(_, v)| v.trim().parse::<usize>().ok())
                    .unwrap_or(0);
                while req.len() - header_end < len {
                    match stream.read(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => req.extend_from_slice(&buf[..n]),
                    }
                }
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            });
        }
    });
    (endpoint, task)
}

fn sse_body(frames: &[Value]) -> String {
    let mut out = String::new();
    for f in frames {
        out.push_str("data: ");
        out.push_str(&serde_json::to_string(f).unwrap());
        out.push_str("\n\n");
    }
    out.push_str("data: [DONE]\n\n");
    out
}

#[test]
fn test_windows_verbatim_prefix_strip_and_join_rel_path() {
    assert_eq!(
        workspace::strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\demo\work")),
        PathBuf::from(r"C:\Users\demo\work")
    );
    assert_eq!(
        workspace::strip_windows_verbatim_prefix(Path::new(r"\\?\UNC\server\share\work")),
        PathBuf::from(r"\\server\share\work")
    );
    assert_eq!(
        workspace::strip_windows_verbatim_prefix(Path::new(r"\\?\Volume{1234-5678}\work")),
        PathBuf::from(r"\\?\Volume{1234-5678}\work")
    );
    assert_eq!(
        workspace::strip_windows_verbatim_prefix(Path::new("/tmp/ygg/work")),
        PathBuf::from("/tmp/ygg/work")
    );

    let joined = workspace::join_rel_path(Path::new("/tmp/root"), "世界书/设定\\事件.yaml");
    assert_eq!(
        joined,
        PathBuf::from("/tmp/root")
            .join("世界书")
            .join("设定")
            .join("事件.yaml")
    );

    assert!(workspace::is_windows_reserved_device_name("CON"));
    assert!(workspace::is_windows_reserved_device_name("nul.txt"));
    assert!(workspace::is_windows_reserved_device_name("COM1.yaml"));
    assert!(workspace::is_windows_reserved_device_name("lpt9"));
    assert!(!workspace::is_windows_reserved_device_name("control.yaml"));
    assert!(!workspace::is_windows_reserved_device_name("COM0"));
    for (raw, expected) in [("CON.1", "_CON.1"), ("NUL.draft", "_NUL.draft")] {
        let out = novel::sanitize_export_filename(raw, "fallback");
        assert_eq!(out, expected);
        assert!(!workspace::is_windows_reserved_device_name(&out));
    }
}

#[test]
fn test_zip_import_case_insensitive_collision_and_atomic_rollback() {
    let app = TempDir::new("yg-zip-collision");
    let collision_zip = build_zip_bytes(&[
        ("世界书/世界概况/Info.txt", b"upper"),
        ("世界书/世界概况/info.txt", b"lower"),
    ]);
    let err = package::import_world_zip_bytes(app.str(), &collision_zip, None, None).unwrap_err();
    assert!(
        err.contains("大小写") || err.contains("冲突"),
        "unexpected error: {err}"
    );
    let worlds_dir = app.path().join("worlds");
    if worlds_dir.exists() {
        let leftovers: Vec<_> = fs::read_dir(&worlds_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert!(
            leftovers.is_empty(),
            "expected 0 orphan dirs, got {leftovers:?}"
        );
    }

    // 缺少合法世界书文件的 ZIP 失败后也必须原子回滚，不留孤儿目录
    let empty_zip = build_zip_bytes(&[("说明.txt", b"not a world")]);
    assert!(package::import_world_zip_bytes(app.str(), &empty_zip, None, None).is_err());
    if worlds_dir.exists() {
        let leftovers: Vec<_> = fs::read_dir(&worlds_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert!(
            leftovers.is_empty(),
            "expected 0 orphan dirs, got {leftovers:?}"
        );
    }
}

#[test]
fn test_write_save_data_and_chat_mirror_with_uncanonicalized_root() {
    let app = TempDir::new("yg-uncanon-app");
    let project = TempDir::new("yg-uncanon-project");
    workspace::workspace_init_local_project(app.str(), project.str(), "路径测试").unwrap();
    let local_session =
        workspace::workspace_prepare_local_play_session(app.str(), project.str(), false).unwrap();
    let local_session: Value = serde_json::from_str(&local_session).unwrap();
    let local_id = local_session["worldId"].as_str().unwrap();
    let local_world = storage::world_dir(app.str(), local_id).unwrap();
    let save = storage::read_save_data(&local_world, "save-1").unwrap();
    let mirror_path = format!("saves/{}.chat.jsonl", save.save_id);
    let local_mirror = workspace::join_rel_path(&local_world, &mirror_path);

    fs::remove_file(&local_mirror).unwrap();
    let uncanonical_world = local_world.join("saves").join("..");
    storage::write_save_data(&uncanonical_world, &save).unwrap();
    let expected_mirror = fs::read_to_string(&local_mirror).unwrap();

    // 只留下源 JSON 存档，要求转换时重新生成聊天镜像。
    fs::remove_file(&local_mirror).unwrap();
    let alias = app.path().join("alias");
    fs::create_dir(&alias).unwrap();
    let uncanonical_app = alias.join("..");
    let imported =
        storage::convert_local_to_managed_world(uncanonical_app.to_str().unwrap(), project.str())
            .unwrap();
    assert_eq!(imported.source_type, "converted_local");
    assert_eq!(imported.active_save_id, save.save_id);
    let imported_world = storage::world_dir(app.str(), &imported.id).unwrap();
    let imported_mirror = workspace::join_rel_path(&imported_world, &mirror_path);
    assert_eq!(
        fs::read_to_string(imported_mirror).unwrap(),
        expected_mirror
    );
}

#[test]
fn test_agent_skills_dot_slash_reference_normalized_and_traversal_blocked() {
    let catalog = skills_catalog().unwrap();
    let (target_skill_id, raw_ref) = catalog
        .skills
        .iter()
        .find_map(|s| {
            let doc = load_skill_doc(&s.id, None).ok()?;
            doc.references.first().map(|r| (s.id.clone(), r.clone()))
        })
        .expect("bundled skills should include at least one reference");
    let with_dot_slash = format!("./{raw_ref}");
    let with_multi_dot = format!("././{}", raw_ref.replace('/', "\\"));

    let doc_plain = load_skill_doc(&target_skill_id, Some(&raw_ref)).unwrap();
    let doc_dot = load_skill_doc(&target_skill_id, Some(&with_dot_slash)).unwrap();
    let doc_multi = load_skill_doc(&target_skill_id, Some(&with_multi_dot)).unwrap();
    assert_eq!(doc_plain.content, doc_dot.content);
    assert_eq!(doc_plain.content, doc_multi.content);

    assert!(load_skill_doc(&target_skill_id, Some("../secret.md")).is_err());
    assert!(load_skill_doc(&target_skill_id, Some("./../secret.md")).is_err());
}

#[tokio::test]
async fn test_agent_sandbox_play_preserves_existing_disk_worldbook_files() {
    let call_mcp =
        |state: &mut McpServerState, id: u64, name: &str, args: Value| -> (bool, Value) {
            let resp = state
                .handle_message(&json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "tools/call",
                    "params": {
                        "name": name,
                        "arguments": args
                    }
                }))
                .expect("tools/call must return a response");
            let is_error = resp["result"]["isError"].as_bool().unwrap_or(true);
            let payload = if is_error {
                json!({ "error": resp["result"]["content"][0]["text"].as_str().unwrap_or("") })
            } else {
                resp["result"]["structuredContent"].clone()
            };
            (!is_error, payload)
        };

    // 1. 独立外部 MCP（client_assistant: false）保持内存沙箱写盘拦截契约
    for dry_run in [true, false] {
        let app = TempDir::new("yg-mcp-sandbox-app");
        let project = TempDir::new("yg-mcp-sandbox-project");
        workspace::workspace_init_local_project(app.str(), project.str(), "原作品").unwrap();
        let sentinel = workspace::join_rel_path(project.path(), "worldbook/overview/原书标记.txt");
        let original_text = "不可被沙盒演练清空的原书内容";
        fs::write(&sentinel, original_text).unwrap();
        let sandbox_background =
            workspace::join_rel_path(project.path(), "世界书/世界概况/世界背景.txt");
        assert!(!sandbox_background.exists());

        let mut mcp = McpServerState::new(McpServerOptions {
            project_dir: Some(project.path().to_path_buf()),
            app_data_dir: Some(app.path().to_path_buf()),
            read_only: false,
            client_assistant: false,
        });
        let (init_ok, init) = call_mcp(
            &mut mcp,
            1,
            "ygg_play_init_sandbox",
            json!({
                "options": {
                    "spec": {
                        "标题": "临时演练",
                        "开局时间": "纪元0001年01月01日",
                        "世界概况": "临时演练的背景"
                    }
                },
                "dry_run": dry_run
            }),
        );
        assert!(init_ok, "sandbox init failed: {init}");
        assert_eq!(init["dry_run"], dry_run);
        assert_eq!(init["session"]["currentFloor"], 0);

        let (commit_ok, commit) = call_mcp(
            &mut mcp,
            2,
            "ygg_play_commit",
            json!({
                "payload": {
                    "input": "玩家行动",
                    "narration": "叙事段落",
                    "keepJson": {
                        "时间": { "方式": "写日期", "日期": "纪元0001年01月02日", "事件ID": "" },
                        "地点": { "地标": "", "场景": "" },
                        "在场": [],
                        "发生的事件": [],
                        "新情况": [],
                        "动态伏笔": []
                    }
                },
                "dry_run": false
            }),
        );
        if dry_run {
            assert!(
                !commit_ok,
                "memory sandbox accepted a disk commit: {commit}"
            );
            let error = commit["error"].as_str().unwrap();
            assert!(
                error.contains("内存沙箱（未落盘），禁止直接覆写项目磁盘文件"),
                "{error}"
            );
            assert!(!sandbox_background.exists());
        } else {
            assert!(commit_ok, "disk-backed commit failed: {commit}");
            assert_eq!(commit["dry_run"], false);
            assert_eq!(commit["session"]["currentFloor"], 1);
            assert!(fs::read_to_string(sandbox_background)
                .unwrap()
                .contains("临时演练的背景"));
        }
        assert_eq!(fs::read_to_string(sentinel).unwrap(), original_text);
    }

    // 2. 内置 Agent 调用 ygg_play_init_sandbox 必须被拒绝且不改动磁盘
    let app = TempDir::new("yg-agent-sandbox-blocked-app");
    let project = TempDir::new("yg-agent-sandbox-blocked-project");
    workspace::workspace_init_local_project(app.str(), project.str(), "原作品").unwrap();
    let sandbox_background =
        workspace::join_rel_path(project.path(), "世界书/世界概况/世界背景.txt");
    let (endpoint, server_task) = spawn_mock_llm_server(vec![
        sse_body(&[json!({
            "choices": [{
                "delta": {
                    "tool_calls": [{
                        "index": 0,
                        "id": "call_init",
                        "type": "function",
                        "function": {
                            "name": "ygg_play_init_sandbox",
                            "arguments": json!({"dry_run": false}).to_string()
                        }
                    }]
                }
            }]
        })]),
        sse_body(&[json!({ "choices": [{ "delta": { "content": "已引导前往扮演模块。" } }] })]),
    ])
    .await;

    let mut events = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: storage::generate_id("run"),
            app_data_dir: app.str().into(),
            target: AgentProjectTarget::LocalDirectory {
                root_path: project.str().into(),
            },
            user_prompt: "帮我开一个沙盒扮演".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: Some(storage::ModelProfile {
                base_url: endpoint,
                model: "mock".into(),
                api_key: "fixture-agent-api-key".into(),
                ..Default::default()
            }),
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: Some(AgentToolProtocol::Auto),
            max_steps: Some(4),
            max_tool_output_bytes: None,
            session_id: None,
            backend: None,
            cli_profile_json: None,
            permission_mode: None,
        },
        |event| events.push(event),
    )
    .await;
    server_task.abort();

    let (init_name, init_ok, init_payload) = events
        .iter()
        .find_map(|event| match event {
            AgentStreamEvent::ToolCallFinished {
                name,
                ok,
                output_json,
                ..
            } => Some((
                name.as_str(),
                *ok,
                serde_json::from_str::<Value>(output_json).unwrap(),
            )),
            _ => None,
        })
        .expect("expected rejected tool result");
    assert_eq!(init_name, "ygg_play_init_sandbox");
    assert!(!init_ok);
    assert!(init_payload["error"]
        .as_str()
        .unwrap_or("")
        .contains("扮演"));
    assert!(!sandbox_background.exists());
}

#[tokio::test]
async fn test_agent_snapshot_protects_external_user_edits_and_skips_corrupted_record() {
    let tmp = TempDir::new("yg-agent-snap");
    let app = tmp.path().join("app");
    let proj = tmp.path().join("project");
    fs::create_dir_all(&app).unwrap();
    fs::create_dir_all(&proj).unwrap();
    let target_file = proj.join("世界书/设定/角色.yaml");
    fs::create_dir_all(target_file.parent().unwrap()).unwrap();
    fs::write(&target_file, "名称: 初始\n").unwrap();

    let (endpoint, server_task) = spawn_mock_llm_server(vec![
        sse_body(&[json!({
            "choices": [{
                "delta": {
                    "tool_calls": [{
                        "index": 0,
                        "id": "call_write",
                        "type": "function",
                        "function": {
                            "name": "write_file",
                            "arguments": "{\"path\":\"世界书/设定/角色.yaml\",\"content\":\"名称: 助手改写\\n\"}"
                        }
                    }]
                }
            }]
        })]),
        sse_body(&[json!({
            "choices": [{
                "delta": { "content": "已更新角色文件。" }
            }]
        })]),
    ])
    .await;

    let target = AgentProjectTarget::LocalDirectory {
        root_path: proj.to_str().unwrap().into(),
    };
    let req = AgentRunRequest {
        run_id: storage::generate_id("run"),
        app_data_dir: app.to_str().unwrap().into(),
        target: target.clone(),
        user_prompt: "改写角色".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: endpoint,
            model: "mock".into(),
            api_key: "k".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::Auto),
        max_steps: Some(4),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };

    let mut snapshot_id = None;
    let user_edit = "名称: 用户手动新稿\n";
    run_turn(req, |ev| match ev {
        AgentStreamEvent::ToolCallFinished { name, ok: true, .. } if name == "write_file" => {
            assert_eq!(
                fs::read_to_string(&target_file).unwrap(),
                "名称: 助手改写\n"
            );
            fs::write(&target_file, user_edit).unwrap();
        }
        AgentStreamEvent::TurnChangesReady { summary } => {
            snapshot_id = Some(summary.snapshot_id);
        }
        _ => {}
    })
    .await;
    server_task.abort();

    let sid = snapshot_id.expect("expected snapshot");
    assert_eq!(fs::read_to_string(&target_file).unwrap(), user_edit);
    // 写入一条损坏快照记录，验证 list_turn_snapshots 自动跳过而不整列表崩溃
    let snap_root = app.join("agent_snapshots");
    let snap_dir = fs::read_dir(&snap_root)
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .find(|p| p.is_dir())
        .expect("expected snapshot project directory");
    fs::write(snap_dir.join("zzz-corrupted.json"), "{not-valid-json").unwrap();
    let listed = list_turn_snapshots(app.to_str().unwrap(), &target).unwrap();
    assert!(listed.iter().any(|s| s.snapshot_id == sid));

    // 工具写入后、轮次结束前的用户改动必须阻止回滚。
    let err = rollback_turn_snapshot(app.to_str().unwrap(), &target, &sid).unwrap_err();
    assert!(
        err.contains("已变化") || err.contains("冲突") || err.contains("撤销已停止"),
        "expected conflict error, got: {err}"
    );
    assert_eq!(fs::read_to_string(&target_file).unwrap(), user_edit);
}

#[tokio::test]
async fn test_webdav_expired_lock_auto_takeover_and_force_unlock() {
    let dav = MockDav::start().await;
    let dev = dav.device("lock");
    let _work = storage::create_sandbox_world(
        dev.str(),
        "锁测试".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();

    // 1. 写入已过期 11 分钟的锁租约 -> sync::run 应自动接管并成功同步
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    let expired_lease = json!({
        "owner": "dead-device",
        "acquired_at_ms": now_ms.saturating_sub(660_000),
        "ttl_secs": 600
    });
    dav.mkdir_raw("ygg-sync-lock");
    dav.put_raw(
        "ygg-sync-lock/lock.json",
        serde_json::to_vec(&expired_lease).unwrap(),
    );
    let report = sync::run(dev.str(), false)
        .await
        .expect("expired lock should be taken over");
    assert!(report.uploaded > 0);

    // 2. 写入刚获取的新鲜锁 -> 正常同步返回 sync_remote_busy；显式传 force_unlock = true 后成功接管
    let fresh_lease = json!({
        "owner": "active-other-device",
        "acquired_at_ms": now_ms,
        "ttl_secs": 600
    });
    dav.mkdir_raw("ygg-sync-lock");
    dav.put_raw(
        "ygg-sync-lock/lock.json",
        serde_json::to_vec(&fresh_lease).unwrap(),
    );
    let err = sync::run(dev.str(), false).await.unwrap_err();
    assert_eq!(err, "sync_remote_busy");

    let forced = sync::run(dev.str(), true)
        .await
        .expect("explicit force_unlock should allow takeover");
    assert!(forced.completed_at.contains('T'));
}

#[tokio::test]
async fn test_webdav_files_conflict_routes_to_appearance_and_passes_validate_path() {
    let dav = MockDav::start().await;
    let a = dav.device("conf-a");
    let b = dav.device("conf-b");
    let work = storage::create_sandbox_world(
        a.str(),
        "卡面冲突测试".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let card_rel = "files/卡面.yaml";
    let a_file = a.path().join("worlds").join(&work.id).join(card_rel);
    fs::write(&a_file, "名称: 初始卡面\n").unwrap();
    sync::run(a.str(), false).await.unwrap();
    sync::run(b.str(), false).await.unwrap();

    // 双端同时改写顶层 files/卡面.yaml
    fs::write(&a_file, "名称: 设备A版本\n").unwrap();
    let b_file = b.path().join("worlds").join(&work.id).join(card_rel);
    fs::write(&b_file, "名称: 设备B版本\n").unwrap();
    sync::run(b.str(), false).await.unwrap();
    let report = sync::run(a.str(), false).await.unwrap();

    let conflict = report
        .conflicts
        .iter()
        .find(|c| c.path == card_rel)
        .expect("expected conflict on files/卡面.yaml");
    let copy_path = conflict.copy_path.as_deref().unwrap();
    assert!(
        copy_path.starts_with("files/appearance/卡面.conflict-"),
        "expected conflict copy routed into files/appearance/, got {copy_path}"
    );
    assert!(a
        .path()
        .join("worlds")
        .join(&work.id)
        .join(copy_path)
        .exists());

    // 下一轮同步必须能顺利同步冲突副本且通过 validate_path
    sync::run(b.str(), false).await.unwrap();
    assert!(b
        .path()
        .join("worlds")
        .join(&work.id)
        .join(copy_path)
        .exists());
}

#[tokio::test]
async fn test_webdav_whole_work_delete_order_and_interrupted_recovery() {
    let dav = MockDav::start().await;
    let a = dav.device("del-a");
    let b = dav.device("del-b");
    let work = storage::create_sandbox_world(
        a.str(),
        "整部删除测试".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    sync::run(a.str(), false).await.unwrap();
    sync::run(b.str(), false).await.unwrap();

    storage::delete_world(a.str(), &work.id).unwrap();
    dav.clear_requests();
    dav.state.lock().unwrap().fail_next_manifest = true;
    let err = sync::run(a.str(), false).await.unwrap_err();
    assert_eq!(err, "sync_webdav_http:503");

    // 核实 DELETE 请求中 meta 包排在第一位
    let deletes: Vec<String> = dav
        .requests()
        .into_iter()
        .filter(|(m, p, _)| m == "DELETE" && p.contains(&work.id))
        .map(|(_, p, _)| p)
        .collect();
    assert!(!deletes.is_empty());
    assert!(
        deletes[0].contains("/packs/meta-") && deletes[0].ends_with(".pack"),
        "meta pack must be deleted first, got order: {deletes:?}"
    );

    // 重试同步通过 recover_pending 完成全部剩余包清理且另一端不会复生残骸
    sync::run(a.str(), false).await.unwrap();
    sync::run(b.str(), false).await.unwrap();
    assert!(
        storage::list_worlds(b.str())
            .unwrap()
            .iter()
            .all(|w| w.id != work.id),
        "deleted work must not resurrect on peer device"
    );
    assert!(
        dav.state
            .lock()
            .unwrap()
            .files
            .keys()
            .all(|k| !k.contains(&format!("/works/{}/packs/", work.id))),
        "no stale packs should remain after whole-work delete recovery"
    );
}

#[tokio::test]
async fn test_webdav_api_key_clear_sync_portable_mtime_and_sanguo_bundled_yield() {
    let dav = MockDav::start().await;
    let a = dav.device("set-a");
    let b = dav.device("set-b");

    // 1. A 设 api_key 并同步至 B
    let mut s_a = storage::load_settings(a.str()).unwrap();
    s_a.primary_model.base_url = "https://api.example.test/v1".into();
    s_a.primary_model.api_key = "secret-key-123".into();
    s_a.primary_model.model = "gpt-test".into();
    storage::save_settings(a.str(), &s_a).unwrap();
    sync::run(a.str(), false).await.unwrap();
    sync::run(b.str(), false).await.unwrap();
    assert_eq!(
        storage::load_settings(b.str())
            .unwrap()
            .primary_model
            .api_key,
        "secret-key-123"
    );

    // 2. A 清空 api_key 并切暗色主题；B 仅记录本地项目（不应抬高可移植设置时间戳）
    std::thread::sleep(Duration::from_millis(10));
    s_a.primary_model.api_key = String::new();
    s_a.theme_mode = "dark".into();
    storage::save_settings(a.str(), &s_a).unwrap();
    sync::run(a.str(), false).await.unwrap();

    std::thread::sleep(Duration::from_millis(20));
    storage::record_recent_local_project(b.str(), "/tmp/local-only-project", "本地项目", 3)
        .unwrap();
    sync::run(b.str(), false).await.unwrap();
    let s_b = storage::load_settings(b.str()).unwrap();
    assert_eq!(
        s_b.primary_model.api_key, "",
        "cleared api_key must propagate"
    );
    assert_eq!(
        s_b.theme_mode, "dark",
        "local recent project must not overwrite remote theme"
    );
    assert_eq!(s_b.recent_local_projects.len(), 1);

    // 3. sanguo-bundled 首次同步让位：A 删除初始 bundled 后，新设备 C 含全新 0 轮 bundled 首次同步应干净让位被清理
    let make_pristine_bundled = |dev: &TempDir| {
        let m = storage::create_sandbox_world(
            dev.str(),
            "三国演义".into(),
            String::new(),
            String::new(),
            String::new(),
        )
        .unwrap();
        let src = storage::world_dir(dev.str(), &m.id).unwrap();
        let dst = storage::worlds_root(dev.str()).join("sanguo-bundled");
        fs::rename(&src, &dst).unwrap();
        let mut meta = storage::read_world_meta(&dst).unwrap();
        meta.id = "sanguo-bundled".into();
        meta.source_type = "bundled".into();
        meta.current_floor = 0;
        storage::write_world_meta(&dst, &meta).unwrap();
    };
    make_pristine_bundled(&a);
    sync::run(a.str(), false).await.unwrap();
    storage::delete_world(a.str(), "sanguo-bundled").unwrap();
    sync::run(a.str(), false).await.unwrap();

    let c = dav.device("set-c");
    make_pristine_bundled(&c);
    sync::run(c.str(), false).await.unwrap();
    assert!(
        !storage::worlds_root(c.str())
            .join("sanguo-bundled")
            .exists(),
        "pristine 0-turn sanguo-bundled on new device must yield to remote tombstone"
    );
}

#[tokio::test]
async fn test_webdav_encryption_policy_guard_and_cover_path_containment() {
    let dav = MockDav::start().await;
    let a = dav.device("enc-a");
    let work = storage::create_sandbox_world(
        a.str(),
        "加密护栏测试".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let secret_text = b"PLAINTEXT_SENTINEL_CONTENT_12345";
    let chapter_path = a
        .path()
        .join("worlds")
        .join(&work.id)
        .join("files/小说/ch1.md");
    fs::create_dir_all(chapter_path.parent().unwrap()).unwrap();
    fs::write(&chapter_path, secret_text).unwrap();

    // 先以明文同步一次
    sync::run(a.str(), false).await.unwrap();
    let plain_manifest: Value = serde_json::from_slice(
        &dav.get_raw(&format!("works/{}/manifest.json", work.id))
            .unwrap(),
    )
    .unwrap();
    let plain_pack = plain_manifest["files/小说/ch1.md"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let plain_pack_bytes = dav
        .get_raw(&format!("works/{}/{plain_pack}", work.id))
        .unwrap();
    assert_eq!(
        ygg_rust_core::sync::pack::decode_pack(&plain_pack_bytes, |_| Ok(())).unwrap()
            ["files/小说/ch1.md"],
        secret_text
    );

    // 开启 encrypt_works = true 后再同步，旧明文包须被移除，新包必须重加密为密文且不泄露文件名
    let mut cfg = config::load(a.str()).unwrap();
    cfg.encrypt_works = true;
    config::save(a.str(), cfg).unwrap();
    sync::run(a.str(), false).await.unwrap();
    let enc_manifest: Value = serde_json::from_slice(
        &dav.get_raw(&format!("works/{}/manifest.json", work.id))
            .unwrap(),
    )
    .unwrap();
    let enc_pack = enc_manifest["files/小说/ch1.md"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(enc_pack, plain_pack);
    assert!(dav
        .get_raw(&format!("works/{}/{plain_pack}", work.id))
        .is_none());
    let after_bytes = dav
        .get_raw(&format!("works/{}/{enc_pack}", work.id))
        .unwrap();
    let enc_json: Value = serde_json::from_slice(&after_bytes).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");
    let after_text = String::from_utf8_lossy(&after_bytes);
    assert!(
        !after_text.contains("PLAINTEXT_SENTINEL") && !after_text.contains("ch1.md"),
        "remote pack must be encrypted without leaking plaintext or file names"
    );

    // 篡改远端 meta.json 注入越界 cover_path（伪造 YGGPACK1 meta 包），另一端同步必须拒绝
    let b = dav.device("enc-b");
    let mut poisoned: WorldMeta = serde_json::from_slice(
        &fs::read(a.path().join("worlds").join(&work.id).join("meta.json")).unwrap(),
    )
    .unwrap();
    poisoned.cover_path = Some("../../secret.txt".into());
    let poisoned_bytes = serde_json::to_vec(&poisoned).unwrap();
    let poisoned_sha = {
        use sha2::{Digest, Sha256};
        Sha256::digest(&poisoned_bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    };
    let poisoned_pack_rel = ygg_rust_core::sync::pack::compute_pack_rel(
        "meta",
        false,
        &std::collections::BTreeMap::from([("meta.json".to_string(), poisoned_sha.clone())]),
    );
    let poisoned_pack_bytes = ygg_rust_core::sync::pack::encode_pack(
        ygg_rust_core::sync::pack::PackCodec::Deflate,
        &std::collections::BTreeMap::from([("meta.json".to_string(), poisoned_bytes)]),
    )
    .unwrap();
    dav.put_raw(
        &format!("works/{}/{poisoned_pack_rel}", work.id),
        poisoned_pack_bytes,
    );
    let mut manifest = enc_manifest;
    manifest["meta.json"]["encrypted"] = json!(false);
    manifest["meta.json"]["plain_sha256"] = json!(poisoned_sha);
    manifest["meta.json"]["pack"] = json!(poisoned_pack_rel);
    dav.put_raw(
        &format!("works/{}/manifest.json", work.id),
        serde_json::to_vec(&manifest).unwrap(),
    );
    let err = sync::run(b.str(), false).await.unwrap_err();
    assert!(
        err.contains("sync_work_meta_invalid"),
        "expected poisoned cover_path rejection, got: {err}"
    );
}

#[tokio::test]
async fn test_llm_sse_error_null_ignored_and_tool_call_missing_index_fallback() {
    let body = sse_body(&[
        json!({
            "error": null,
            "choices": [{
                "delta": { "content": "你好" }
            }]
        }),
        json!({
            "error": null,
            "choices": [{
                "delta": { "content": "世界" }
            }]
        }),
    ]);
    let (endpoint, server_task) = spawn_mock_llm_server(vec![body]).await;

    let req = LlmStreamRequest {
        request_id: storage::generate_id("llm"),
        endpoint_url: endpoint,
        api_key: "k".into(),
        model: "m".into(),
        messages: vec![LlmMessage {
            role: "user".into(),
            content: "hi".into(),
        }],
        temperature: Some(0.0),
        max_tokens: Some(64),
        reasoning_effort: None,
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };
    let mut out = String::new();
    llm::stream_chat_completion(req, |ev: LlmStreamEvent| {
        if ev.kind == LlmStreamEventKind::Delta {
            out.push_str(&ev.delta);
        }
        Ok(())
    })
    .await
    .expect("error: null in SSE frame must not fail stream");
    server_task.abort();
    assert_eq!(out, "你好世界");

    // 验证 Agent 原生工具流缺少 tool_calls[].index 时回退到数组位置，且兼容 "error": null
    let tmp = TempDir::new("yg-tool-idx");
    let app = tmp.path().join("app");
    let proj = tmp.path().join("proj");
    fs::create_dir_all(&app).unwrap();
    fs::create_dir_all(&proj).unwrap();
    fs::write(proj.join("note.txt"), "hello").unwrap();

    let (agent_ep, agent_srv) = spawn_mock_llm_server(vec![
        sse_body(&[json!({
            "error": null,
            "choices": [{
                "delta": {
                    "tool_calls": [{
                        "id": "call_no_idx",
                        "type": "function",
                        "function": {
                            "name": "list_files",
                            "arguments": "{}"
                        }
                    }]
                }
            }]
        })]),
        sse_body(&[json!({
            "error": null,
            "choices": [{
                "delta": { "content": "列举完成" }
            }]
        })]),
    ])
    .await;

    let saw_tool_done = Arc::new(AtomicBool::new(false));
    let flag = saw_tool_done.clone();
    run_turn(
        AgentRunRequest {
            run_id: storage::generate_id("run"),
            app_data_dir: app.to_str().unwrap().into(),
            target: AgentProjectTarget::LocalDirectory {
                root_path: proj.to_str().unwrap().into(),
            },
            user_prompt: "列一下文件".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: Some(storage::ModelProfile {
                base_url: agent_ep,
                model: "m".into(),
                api_key: "k".into(),
                ..Default::default()
            }),
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: Some(AgentToolProtocol::Auto),
            max_steps: Some(4),
            max_tool_output_bytes: None,
            session_id: None,
            backend: None,
            cli_profile_json: None,
            permission_mode: None,
        },
        move |ev| {
            if let AgentStreamEvent::ToolCallFinished { name, ok, .. } = ev {
                if name == "list_files" && ok {
                    flag.store(true, Ordering::SeqCst);
                }
            }
        },
    )
    .await;
    agent_srv.abort();
    assert!(saw_tool_done.load(Ordering::SeqCst));
}

#[test]
fn test_pty_disconnect_no_deadlock_and_reused_session_id_isolated() {
    let dir = TempDir::new("yg-pty");
    let sid = storage::generate_id("pty-reuse");

    // 1. 启动后立即通过回调返回 Err 模拟前端 sink 断开，确认无死锁且能及时退出
    terminal::terminal_spawn_with_callback(sid.clone(), dir.str().into(), 80, 24, None, |_ev| {
        Err("sink disconnected".into())
    })
    .unwrap();
    let _ = terminal::terminal_write(&sid, "echo hi\n");
    let _ = terminal::terminal_kill(&sid);

    // 2. 立即复用同一个 session_id 启动新会话，确认旧会话退出不会误删新会话
    let received = Arc::new(AtomicBool::new(false));
    let recv_flag = received.clone();
    terminal::terminal_spawn_with_callback(
        sid.clone(),
        dir.str().into(),
        80,
        24,
        None,
        move |ev| {
            if !ev.data.is_empty() {
                recv_flag.store(true, Ordering::SeqCst);
            }
            Ok(())
        },
    )
    .unwrap();
    std::thread::sleep(Duration::from_millis(120));
    terminal::terminal_write(&sid, "echo alive\n")
        .expect("reused session must stay registered and writable");
    std::thread::sleep(Duration::from_millis(150));
    let killed = terminal::terminal_kill(&sid).unwrap();
    assert!(
        killed,
        "reused session must still be active before explicit kill"
    );
}

#[test]
fn test_novel_multi_scene_rejects_body_write_and_delete_chapter_boundaries() {
    let app = TempDir::new("yg-novel-guard");
    let world = storage::create_sandbox_world(
        app.str(),
        "写作保护".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let wdir = storage::world_dir(app.str(), &world.id).unwrap();
    let multi_dir = wdir.join("files/小说/正文/01-多场章");
    fs::create_dir_all(&multi_dir).unwrap();
    fs::write(multi_dir.join("章节.yaml"), "标题: 多场章\n状态: draft\n").unwrap();
    fs::write(multi_dir.join("01-序幕.md"), "第一场正文").unwrap();
    fs::write(multi_dir.join("02-尾声.md"), "第二场正文").unwrap();

    // 尝试向多场景目录章写入非空正文必须被拒绝，保护子场景文件
    let err = novel::save_chapter(
        app.str(),
        &world.id,
        "正文/01-多场章".to_string(),
        None,
        None,
        None,
        Some("企图覆盖多场正文".into()),
    )
    .unwrap_err();
    assert!(
        err.contains("多场") || err.contains("子场") || err.contains("只读"),
        "expected multi-scene write guard error, got: {err}"
    );
    assert_eq!(
        fs::read_to_string(multi_dir.join("01-序幕.md")).unwrap(),
        "第一场正文"
    );

    // 仅更新标题/元信息（content: None）应允许通过
    novel::save_chapter(
        app.str(),
        &world.id,
        "正文/01-多场章".to_string(),
        Some("多场章修订".into()),
        None,
        None,
        None,
    )
    .expect("metadata-only update on multi-scene chapter should succeed");

    // delete_chapter 边界护栏：禁止删除根目录、核心 YAML 或不存在章节
    for forbidden in ["正文", "番外", "书目.yaml", "正文/不存在章节.md"] {
        assert!(
            novel::delete_chapter(app.str(), &world.id, forbidden.to_string()).is_err(),
            "delete_chapter should reject {forbidden}"
        );
    }
    assert!(wdir.join("files/小说/正文").exists());
}

#[test]
fn test_storage_settings_mode_0600_recent_local_no_default_and_play_save_guard() {
    let app = TempDir::new("yg-storage-guard");
    let settings = AppSettings::default();
    storage::save_settings(app.str(), &settings).unwrap();

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(app.path().join("settings.json"))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600, "settings.json must be written with 0600 mode");
    }

    // workspace_open_sandbox_world 不应污染 recent_local_projects
    let world = storage::create_sandbox_world(
        app.str(),
        "应用内作品".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    workspace::workspace_open_sandbox_world(app.str(), &world.id).unwrap();
    assert!(
        storage::load_settings(app.str())
            .unwrap()
            .recent_local_projects
            .is_empty(),
        "opening sandbox world must not pollute recent_local_projects"
    );

    // Play 跨存档提交护栏：在存档 A 上 prepare_turn_context 后切到存档 B，commit_narration_only 必须失败
    let _ = storage::prepare_turn_context(app.str(), &world.id, "行动A".to_string()).unwrap();
    let created = storage::create_new_save(app.str(), &world.id, "二号槽".into()).unwrap();
    let created_val: Value = serde_json::from_str(&created).unwrap();
    let save_b = created_val["meta"]["active_save_id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(save_b, "main");
    let cross_err = storage::commit_narration_only(
        app.str(),
        &world.id,
        "行动A".into(),
        "叙事A".into(),
        String::new(),
    )
    .unwrap_err();
    assert!(
        cross_err.contains("存档") || cross_err.contains("切换"),
        "expected cross-save commit guard error, got: {cross_err}"
    );

    // 损坏 settings.json 后调用 record_recent_local_project 必须返回 Err 而非覆盖清空原配置
    fs::write(app.path().join("settings.json"), "{corrupted-json").unwrap();
    assert!(storage::record_recent_local_project(app.str(), "/tmp/p", "p", 1).is_err());
    assert_eq!(
        fs::read_to_string(app.path().join("settings.json")).unwrap(),
        "{corrupted-json"
    );
}

#[test]
fn test_workspace_case_only_rename_and_novel_anchor_clear() {
    let app = TempDir::new("yg-case-rename");
    let proj = TempDir::new("yg-case-proj");
    workspace::workspace_init_local_project(app.str(), proj.str(), "大小写测试").unwrap();
    workspace::workspace_create_file(proj.str(), "世界书/notes.txt", "hello").unwrap();

    let renamed =
        workspace::workspace_rename_file(proj.str(), "世界书/notes.txt", "世界书/Notes.txt")
            .expect("case-only rename should succeed");
    let parsed: Value = serde_json::from_str(&renamed).unwrap();
    assert_eq!(parsed["newPath"], "世界书/Notes.txt");
    assert_eq!(
        fs::read_to_string(proj.path().join("世界书/Notes.txt")).unwrap(),
        "hello"
    );

    // 验证 validate_safe_id 拒绝冒号与尾随点/空格
    assert!(storage::validate_safe_id("bad:id").is_err());
    assert!(storage::validate_safe_id("bad.").is_err());
    assert!(storage::validate_safe_id("bad ").is_err());
    assert!(storage::validate_safe_id("good-id_1").is_ok());

    // 验证 Novel 锚点置空时清理旧可选字段
    let world = storage::create_sandbox_world(
        app.str(),
        "锚点清理".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let created = novel::create_chapter(
        app.str(),
        &world.id,
        "main".to_string(),
        "第一章".to_string(),
        r#"{"anchor_time":"纪元0001年01月01日","scene_outline":"旧大纲"}"#.to_string(),
        "正文".to_string(),
        None,
        None,
        None,
    )
    .unwrap();
    let ws: Value = serde_json::from_str(&created).unwrap();
    let cid = ws["active_chapter_id"].as_str().unwrap().to_string();
    let updated = novel::save_chapter(
        app.str(),
        &world.id,
        cid.clone(),
        None,
        None,
        Some(r#"{"anchor_time":null,"scene_outline":""}"#.into()),
        None,
    )
    .unwrap();
    let ws2: Value = serde_json::from_str(&updated).unwrap();
    let chap = ws2["manifest"]["chapters"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == cid)
        .unwrap();
    assert!(chap["anchor"]["anchor_time"].is_null());
    assert_eq!(chap["anchor"]["scene_outline"], "");
}
