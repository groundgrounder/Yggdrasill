use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use ygg_rust_core::api::agent::{
    auto_title_from_prompt, cancel_run, clear_finished_sessions, create_session, delete_session,
    list_sessions, load_session, rename_session, respond_approval, respond_user_input,
    rollback_turn_snapshot, run_turn, trim_session_transcript, AgentCreateSessionOptions,
    AgentFileChangeKind, AgentProjectTarget, AgentRunRequest, AgentSavedActivity, AgentSavedTurn,
    AgentStreamEvent, AgentToolProtocol, MAX_TRANSCRIPT_BYTES,
};
use ygg_rust_core::cli_agent::{
    resolve_executable_in, CliAdapter, CliAgentProfile, PermissionMode,
};
use ygg_rust_core::storage::{self, ModelProfile};

static TEST_SEQ: AtomicU64 = AtomicU64::new(1);
static ENV_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(label: &str) -> Self {
        let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "ygg-persist01-{label}-{}-{seq}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("创建测试临时目录失败");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn find_node() -> String {
    resolve_executable_in("node", None, None).expect("测试环境需要 node 可执行文件")
}

#[cfg(unix)]
fn write_executable(path: &Path, content: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::write(path, content).expect("写入可执行脚本失败");
    let mut perms = fs::metadata(path).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(path, perms).unwrap();
}

fn write_mock_cli(
    dir: &Path,
    name: &str,
    js_code: &str,
    audit_file: &Path,
    extra_env: &[(&str, &str)],
) -> PathBuf {
    let js_path = dir.join(format!("{name}.js"));
    fs::write(&js_path, js_code).unwrap();
    let node = find_node();
    #[cfg(unix)]
    {
        let script = dir.join(name);
        let mut body = String::from("#!/bin/sh\n");
        body.push_str(&format!(
            "MOCK_AUDIT_FILE='{}' ",
            audit_file.display().to_string().replace('\'', "'\\''")
        ));
        for (k, v) in extra_env {
            body.push_str(&format!("{k}='{}' ", v.replace('\'', "'\\''")));
        }
        body.push_str(&format!(
            "exec '{}' '{}'\n",
            node.replace('\'', "'\\''"),
            js_path.display().to_string().replace('\'', "'\\''")
        ));
        write_executable(&script, &body);
        script
    }
    #[cfg(windows)]
    {
        let script = dir.join(format!("{name}.cmd"));
        let mut body = format!(
            "@echo off\r\nset MOCK_AUDIT_FILE={}\r\n",
            audit_file.display()
        );
        for (k, v) in extra_env {
            body.push_str(&format!("set {k}={v}\r\n"));
        }
        body.push_str(&format!("\"{node}\" \"{}\"\r\n", js_path.display()));
        fs::write(&script, body).unwrap();
        script
    }
}

fn read_audit_lines(path: &Path) -> Vec<Value> {
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).expect("审计行须为合法 JSON"))
        .collect()
}

fn init_minimal_project(project_dir: &Path) {
    fs::create_dir_all(project_dir.join("作者资料")).unwrap();
    fs::write(project_dir.join("作者资料/草稿.md"), "原始正文第一行\n").unwrap();
}

async fn spawn_mock_openai_server(
    replies: Vec<String>,
) -> (String, tokio::task::JoinHandle<Vec<Value>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let endpoint = format!("http://{addr}/v1");
    let handle = tokio::spawn(async move {
        let mut seen_requests = Vec::new();
        for reply in replies {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            let mut header_end = None;
            loop {
                let n = socket.read(&mut chunk).await.unwrap();
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
                if header_end.is_none() {
                    header_end = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4);
                }
                if let Some(end) = header_end {
                    let headers = String::from_utf8_lossy(&buf[..end]);
                    let content_len = headers
                        .lines()
                        .find_map(|line| {
                            let lower = line.to_ascii_lowercase();
                            lower
                                .strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if buf.len() >= end + content_len {
                        let body = serde_json::from_slice::<Value>(&buf[end..end + content_len])
                            .unwrap_or_else(|_| json!({}));
                        seen_requests.push(body);
                        break;
                    }
                }
            }
            let frame = json!({
                "choices": [{
                    "delta": { "content": reply },
                    "finish_reason": "stop"
                }]
            });
            let sse = format!("data: {frame}\n\ndata: [DONE]\n\n");
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{sse}",
                sse.len()
            );
            socket.write_all(resp.as_bytes()).await.unwrap();
            let _ = socket.shutdown().await;
        }
        seen_requests
    });
    (endpoint, handle)
}

fn mock_acp_co_create_script() -> &'static str {
    r#"
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const readline = require('readline');

const auditPath = process.env.MOCK_AUDIT_FILE || '';
const noResume = process.env.MOCK_NO_RESUME === '1';
const expireResume = process.env.MOCK_EXPIRE_RESUME === '1';
const stateDir = process.cwd();
let activeSessionId = 'acp-co-1';
let configuredMcp = [];
let pendingPromptId = null;
let pendingAction = '';

function audit(obj) {
  if (!auditPath) return;
  fs.appendFileSync(auditPath, JSON.stringify(obj) + '\n');
}

function send(obj) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
}

function probeMcpSkills(mcp) {
  return new Promise((resolve, reject) => {
    const child = cp.spawn(mcp.command, mcp.args || [], { stdio: ['pipe', 'pipe', 'pipe'] });
    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    let done = false;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      try { child.kill(); } catch (_) {}
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('MCP timeout')), 8000);
    rl.on('line', (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line);
      if (msg.id === 1) {
        child.stdin.write(JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'ygg_skills_list', arguments: {} }
        }) + '\n');
      } else if (msg.id === 2) {
        clearTimeout(timer);
        finish(null, msg.result);
      }
    });
    child.on('error', (err) => { clearTimeout(timer); finish(err); });
    child.stdin.write(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'mock-acp', version: '1.0' } }
    }) + '\n');
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: 'mock-acp-co', version: '1.0.0' },
        agentCapabilities: {
          loadSession: !noResume,
          sessionCapabilities: noResume ? { close: {} } : { close: {}, resume: {} },
        },
      },
    });
  } else if (msg.method === 'session/new') {
    configuredMcp = msg.params.mcpServers || [];
    audit({ type: 'session_new', cwd: msg.params.cwd, mcpServers: configuredMcp });
    send({
      id: msg.id,
      result: {
        sessionId: activeSessionId,
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: 'acp-m1',
            options: [{ value: 'acp-m1', name: 'ACP M1' }, { value: 'acp-m2', name: 'ACP M2' }],
          },
          {
            id: 'thought',
            category: 'thought_level',
            currentValue: 'low',
            options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }],
          },
        ],
      },
    });
  } else if (msg.method === 'session/load' || msg.method === 'session/resume') {
    configuredMcp = msg.params.mcpServers || [];
    audit({ type: msg.method, sessionId: msg.params.sessionId, mcpServers: configuredMcp });
    if (expireResume) {
      send({ id: msg.id, error: { code: -32001, message: 'session expired' } });
      return;
    }
    activeSessionId = msg.params.sessionId;
    send({
      id: msg.id,
      result: {
        sessionId: activeSessionId,
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: 'acp-m1',
            options: [{ value: 'acp-m1', name: 'ACP M1' }],
          },
        ],
      },
    });
  } else if (msg.method === 'session/set_config_option') {
    audit({ type: 'set_config', configId: msg.params.configId, value: msg.params.value });
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    const text = (msg.params.prompt && msg.params.prompt[0] && msg.params.prompt[0].text) || '';
    audit({ type: 'prompt', text, sessionId: msg.params.sessionId });
    if (text.includes('DO_HANG')) {
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '挂起中' } },
        },
      });
      return;
    }
    if (text.includes('DO_MCP_AND_EDIT')) {
      let mcpOk = false;
      try {
        if (configuredMcp.length > 0) {
          const res = await probeMcpSkills(configuredMcp[0]);
          mcpOk = !!(res && !res.isError);
          const skillsCount = (res && res.structuredContent && Array.isArray(res.structuredContent.skills))
            ? res.structuredContent.skills.length
            : -1;
          audit({ type: 'mcp_probe', ok: mcpOk, skillsCount });
        }
      } catch (e) {
        audit({ type: 'mcp_probe', ok: false, error: String(e) });
      }
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '先检查技能并修改草稿' } },
        },
      });
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 't-mcp-1',
            kind: 'mcp',
            title: 'ygg_skills_list',
            status: 'completed',
            content: [{ type: 'text', text: mcpOk ? 'skills-ok' : 'skills-fail' }],
          },
        },
      });
      fs.writeFileSync(path.join(stateDir, '作者资料', '草稿.md'), 'CLI 共创改写正文\n');
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: mcpOk ? '已完成MCP与写盘' : '未连接MCP' } },
        },
      });
      send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
      pendingPromptId = null;
      return;
    }
    if (text.includes('DO_INTERACTIVE')) {
      pendingAction = text.includes('DENY_CASE') ? 'deny_case' : 'allow_case';
      send({
        id: 'perm-req-1',
        method: 'session/request_permission',
        params: {
          sessionId: activeSessionId,
          toolCall: { toolCallId: 't-perm-1', title: '写入审批文件' },
          options: [
            { optionId: 'opt_allow', name: '允许一次', kind: 'allow_once' },
            { optionId: 'opt_reject', name: '拒绝', kind: 'reject_once' },
          ],
        },
      });
      return;
    }
    send({
      method: 'session/update',
      params: {
        sessionId: activeSessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '续聊回复' } },
      },
    });
    send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
    pendingPromptId = null;
  } else if (msg.id === 'perm-req-1' && msg.result) {
    const optionId = msg.result.outcome && msg.result.outcome.optionId;
    audit({ type: 'perm_result', action: pendingAction, optionId });
    if (optionId === 'opt_allow') {
      fs.writeFileSync(path.join(stateDir, '作者资料', '审批产物.md'), '已获批准\n');
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '已批准写入' } },
        },
      });
    } else {
      send({
        method: 'session/update',
        params: {
          sessionId: activeSessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '已拒绝写入' } },
        },
      });
    }
    if (pendingPromptId !== null) {
      send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
      pendingPromptId = null;
    }
  } else if (msg.method === 'session/cancel') {
    audit({ type: 'cancel' });
    if (pendingPromptId !== null) {
      send({ id: pendingPromptId, result: { stopReason: 'cancelled' } });
      pendingPromptId = null;
    }
  } else if (msg.method === 'session/close') {
    send({ id: msg.id, result: {} });
  }
});
"#
}

fn mock_codex_resume_script() -> &'static str {
    r#"
const fs = require('fs');
const readline = require('readline');

const auditPath = process.env.MOCK_AUDIT_FILE || '';
function audit(obj) {
  if (!auditPath) return;
  fs.appendFileSync(auditPath, JSON.stringify(obj) + '\n');
}
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let activeTurnId = null;
let threadId = 'codex-thread-9';
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { userAgent: 'mock-codex/1.0.0' } });
  } else if (msg.method === 'thread/start') {
    audit({ type: 'thread_start', cwd: msg.params.cwd, sandbox: msg.params.sandbox, config: msg.params.config });
    send({ id: msg.id, result: { thread: { id: threadId }, model: 'codex-m1', reasoningEffort: 'low' } });
  } else if (msg.method === 'thread/resume') {
    threadId = msg.params.threadId;
    audit({ type: 'thread_resume', threadId, sandbox: msg.params.sandbox });
    send({ id: msg.id, result: { thread: { id: threadId, turns: [] }, model: 'codex-m1', reasoningEffort: 'low' } });
  } else if (msg.method === 'model/list') {
    send({
      id: msg.id,
      result: {
        data: [{
          model: 'codex-m1',
          displayName: 'Codex M1',
          defaultReasoningEffort: 'low',
          supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'fast' }],
        }],
      },
    });
  } else if (msg.method === 'turn/start') {
    activeTurnId = 'codex-turn-1';
    const text = (msg.params.input && msg.params.input[0] && msg.params.input[0].text) || '';
    audit({ type: 'turn_start', text, threadId });
    send({ id: msg.id, result: { turn: { id: activeTurnId } } });
    send({ method: 'turn/started', params: { threadId, turn: { id: activeTurnId } } });
    send({ method: 'item/reasoning/textDelta', params: { threadId, turnId: activeTurnId, itemId: 'r1', delta: 'Codex思考' } });
    send({ method: 'item/agentMessage/delta', params: { threadId, turnId: activeTurnId, itemId: 'm1', delta: 'Codex正文' } });
    send({ method: 'turn/completed', params: { threadId, turn: { id: activeTurnId, status: 'completed', model: 'codex-m1' } } });
  }
});
"#
}

#[tokio::test]
async fn test_sessions_crud_search_trim_and_snapshot_cleanup() {
    let dir = TempDir::new("sessions-crud");
    let app = dir.path().join("app");
    let project = dir.path().join("project");
    fs::create_dir_all(&app).unwrap();
    init_minimal_project(&project);
    let app_str = app.to_str().unwrap();
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };

    assert_eq!(
        auto_title_from_prompt("\n   第一行   包含多余空白\n第二行忽略"),
        "第一行 包含多余空白"
    );
    assert_eq!(auto_title_from_prompt(&"字".repeat(50)).chars().count(), 36);

    // 1. API 会话多轮自动标题与断点续聊（空 history 自动回放前轮记录）
    let api_session = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            backend: Some("api".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let (endpoint, server_task) =
        spawn_mock_openai_server(vec!["潮汐灯塔已记录。".into(), "第二轮已续聊。".into()]).await;

    let mut events1 = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: storage::generate_id("run"),
            app_data_dir: app_str.into(),
            target: target.clone(),
            user_prompt: "  帮我梳理潮汐灯塔的第一章脉络  \n补充说明".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: Some(ModelProfile {
                base_url: endpoint.clone(),
                model: "mock-api".into(),
                api_key: "k-test".into(),
                ..Default::default()
            }),
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: Some(AgentToolProtocol::Native),
            max_steps: Some(4),
            max_tool_output_bytes: None,
            session_id: Some(api_session.session_id.clone()),
            backend: Some("api".into()),
            cli_profile_json: None,
            permission_mode: None,
        },
        |ev| events1.push(ev),
    )
    .await;
    assert!(events1
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));

    let mut events2 = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: storage::generate_id("run"),
            app_data_dir: app_str.into(),
            target: target.clone(),
            user_prompt: "继续展开第二段场景".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: Some(ModelProfile {
                base_url: endpoint,
                model: "mock-api".into(),
                api_key: "k-test".into(),
                ..Default::default()
            }),
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: Some(AgentToolProtocol::Native),
            max_steps: Some(4),
            max_tool_output_bytes: None,
            session_id: Some(api_session.session_id.clone()),
            backend: Some("api".into()),
            cli_profile_json: None,
            permission_mode: None,
        },
        |ev| events2.push(ev),
    )
    .await;
    assert!(events2
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));

    let seen = server_task.await.unwrap();
    assert_eq!(seen.len(), 2);
    let round2_msgs = seen[1]["messages"].as_array().unwrap();
    assert!(
        round2_msgs.iter().any(|m| {
            m["role"] == "assistant"
                && m["content"]
                    .as_str()
                    .is_some_and(|c| c.contains("潮汐灯塔已记录"))
        }),
        "API 会话第二轮应自动从 transcript 恢复上下文"
    );

    let loaded_api = load_session(app_str, &target, &api_session.session_id).unwrap();
    assert_eq!(loaded_api.session.title, "帮我梳理潮汐灯塔的第一章脉络");
    assert_eq!(loaded_api.session.turn_count, 2);
    assert_eq!(loaded_api.turns.len(), 2);
    assert!(
        !project.join("agent_sessions").exists(),
        "作品目录禁止写入会话文件"
    );

    // 2. 手动重命名与空标题拦截
    assert!(rename_session(app_str, &target, &api_session.session_id, "   \n  ").is_err());
    let renamed =
        rename_session(app_str, &target, &api_session.session_id, "灯塔首章梳理").unwrap();
    assert_eq!(renamed.title, "灯塔首章梳理");
    assert!(renamed.title_customized);

    // 3. 创建两个 CLI 会话验证全文搜索与后端过滤
    let cli_agy = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            title: Some("Agy 校对".into()),
            backend: Some("cli".into()),
            cli_preset_id: Some("agy".into()),
            cli_adapter: Some("acp".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let cli_codex = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            title: Some("Codex 大纲".into()),
            backend: Some("cli".into()),
            cli_preset_id: Some("codex".into()),
            cli_adapter: Some("codex".into()),
            ..Default::default()
        },
    )
    .unwrap();

    assert_eq!(
        list_sessions(app_str, &target, None, None).unwrap().len(),
        3
    );
    assert_eq!(
        list_sessions(app_str, &target, None, Some("api"))
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        list_sessions(app_str, &target, None, Some("cli"))
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        list_sessions(app_str, &target, None, Some("agy")).unwrap()[0].session_id,
        cli_agy.session_id
    );
    assert_eq!(
        list_sessions(app_str, &target, None, Some("codex")).unwrap()[0].session_id,
        cli_codex.session_id
    );

    // 标题命中 + 正文命中 + 禁止误匹配 JSON 键名
    assert_eq!(
        list_sessions(app_str, &target, Some("灯塔首章"), None).unwrap()[0].session_id,
        api_session.session_id
    );
    assert_eq!(
        list_sessions(app_str, &target, Some("第二轮已续聊"), None).unwrap()[0].session_id,
        api_session.session_id
    );
    for json_key in [
        "assistant_text",
        "user_prompt",
        "thought_text",
        "output_preview",
        "change_summary",
        "snapshot_ids",
    ] {
        assert!(
            list_sessions(app_str, &target, Some(json_key), None)
                .unwrap()
                .is_empty(),
            "搜索 JSON 字段键名 {json_key} 不应误命中"
        );
    }

    // 4. 1 MiB 有界裁剪校验
    let mut big_transcript = load_session(app_str, &target, &api_session.session_id).unwrap();
    for i in 0..8 {
        big_transcript.turns.push(AgentSavedTurn {
            turn_id: format!("t-{i}"),
            user_prompt: format!("第 {i} 轮提问"),
            assistant_text: format!("第 {i} 轮核心回复"),
            thought_text: "思".repeat(120_000),
            activities: vec![AgentSavedActivity {
                id: format!("act-{i}"),
                kind: "tool".into(),
                name: "read_file".into(),
                reference_path: None,
                completed: true,
                ok: true,
                output_preview: "输".repeat(120_000),
            }],
            change_summary: None,
            steps: Some(1),
            step_limit_reached: false,
            cancelled: false,
            error_message: None,
            created_at: storage::now_iso_utc(),
        });
    }
    let trimmed = trim_session_transcript(&mut big_transcript, MAX_TRANSCRIPT_BYTES).unwrap();
    assert!(trimmed);
    let encoded = serde_json::to_vec(&big_transcript).unwrap();
    assert!(
        encoded.len() <= MAX_TRANSCRIPT_BYTES,
        "裁剪后体积 {} 必须 <= {MAX_TRANSCRIPT_BYTES}",
        encoded.len()
    );
    let reparsed: Value = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(reparsed["truncated"], true);
    assert!(!reparsed["turns"].as_array().unwrap().is_empty());

    // 单轮超大字段仍须裁剪为合法 JSON 且 <= 1 MiB
    big_transcript.turns = vec![AgentSavedTurn {
        turn_id: "giant-last".into(),
        user_prompt: "问".repeat(500_000),
        assistant_text: "答".repeat(600_000),
        thought_text: "想".repeat(200_000),
        activities: vec![],
        change_summary: None,
        steps: Some(1),
        step_limit_reached: false,
        cancelled: false,
        error_message: None,
        created_at: storage::now_iso_utc(),
    }];
    assert!(trim_session_transcript(&mut big_transcript, MAX_TRANSCRIPT_BYTES).unwrap());
    let giant_encoded = serde_json::to_vec(&big_transcript).unwrap();
    assert!(giant_encoded.len() <= MAX_TRANSCRIPT_BYTES);
    assert!(serde_json::from_slice::<Value>(&giant_encoded).is_ok());

    // 5. 独占快照联动删除 vs 共享快照保留
    let snap_dir = app.join("agent_snapshots").join(
        fs::read_dir(app.join("agent_sessions"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .file_name(),
    );
    fs::create_dir_all(&snap_dir).unwrap();
    let shared_snap = "snap-shared-01";
    let excl_snap = "snap-excl-02";
    fs::write(snap_dir.join(format!("{shared_snap}.json")), "{}").unwrap();
    fs::write(snap_dir.join(format!("{excl_snap}.json")), "{}").unwrap();

    let index_path = app
        .join("agent_sessions")
        .join(snap_dir.file_name().unwrap())
        .join("index.json");
    let mut index_val: Vec<Value> =
        serde_json::from_slice(&fs::read(&index_path).unwrap()).unwrap();
    for item in &mut index_val {
        if item["session_id"] == cli_agy.session_id {
            item["snapshot_ids"] = json!([shared_snap, excl_snap]);
        } else if item["session_id"] == cli_codex.session_id {
            item["snapshot_ids"] = json!([shared_snap]);
        }
    }
    fs::write(&index_path, serde_json::to_vec(&index_val).unwrap()).unwrap();

    let del_res = delete_session(app_str, &target, &cli_agy.session_id, true).unwrap();
    assert_eq!(del_res.deleted_session_ids, vec![cli_agy.session_id]);
    assert_eq!(del_res.deleted_snapshot_ids, vec![excl_snap.to_string()]);
    assert_eq!(
        del_res.retained_shared_snapshot_ids,
        vec![shared_snap.to_string()]
    );
    assert!(!snap_dir.join(format!("{excl_snap}.json")).exists());
    assert!(snap_dir.join(format!("{shared_snap}.json")).exists());
}

#[tokio::test]
async fn test_cli_runner_mcp_resume_fallback_interactive_approval_and_cancel() {
    let _env_guard = ENV_LOCK
        .get_or_init(|| tokio::sync::Mutex::new(()))
        .lock()
        .await;
    let prev_mcp = std::env::var_os("YGG_MCP_BIN");
    let mcp_bin = env!("CARGO_BIN_EXE_yggdrasill-mcp");
    std::env::set_var("YGG_MCP_BIN", mcp_bin);
    struct EnvRestore(Option<std::ffi::OsString>);
    impl Drop for EnvRestore {
        fn drop(&mut self) {
            match &self.0 {
                Some(v) => std::env::set_var("YGG_MCP_BIN", v),
                None => std::env::remove_var("YGG_MCP_BIN"),
            }
        }
    }
    let _restore = EnvRestore(prev_mcp);

    let dir = TempDir::new("cli-runner");
    let app = dir.path().join("app");
    let project = dir.path().join("project");
    fs::create_dir_all(&app).unwrap();
    init_minimal_project(&project);
    let app_str = app.to_str().unwrap();
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };

    let acp_audit = dir.path().join("acp.audit.jsonl");
    let acp_bin = write_mock_cli(
        dir.path(),
        "mock-acp-co",
        mock_acp_co_create_script(),
        &acp_audit,
        &[],
    );
    let acp_profile = CliAgentProfile {
        preset_id: "custom".into(),
        adapter: CliAdapter::Acp,
        command: acp_bin.to_string_lossy().into_owned(),
        args: vec![],
        model: "acp-m2".into(),
        thought_level: "high".into(),
        ..CliAgentProfile::default_primary()
    };

    // 1. CLI 共创轮次：自动挂载 yggdrasill-mcp + 直接改写磁盘文件 + 快照与回滚 + 会话落盘
    let session = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            backend: Some("cli".into()),
            cli_preset_id: Some("custom".into()),
            cli_adapter: Some("acp".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let mut events = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: "cli-turn-1".into(),
            app_data_dir: app_str.into(),
            target: target.clone(),
            user_prompt: "DO_MCP_AND_EDIT 改写草稿".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: None,
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: None,
            max_steps: None,
            max_tool_output_bytes: None,
            session_id: Some(session.session_id.clone()),
            backend: Some("cli".into()),
            cli_profile_json: Some(serde_json::to_string(&acp_profile).unwrap()),
            permission_mode: Some("auto_approve".into()),
        },
        |ev| events.push(ev),
    )
    .await;

    assert!(
        events
            .iter()
            .any(|e| matches!(e, AgentStreamEvent::ControlsUpdated { .. })),
        "应推送 ControlsUpdated：{events:?}"
    );
    assert!(events
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::ThoughtDelta { .. })));
    assert!(events
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::ToolCallFinished { ok: true, .. })));
    let summary = events
        .iter()
        .find_map(|e| match e {
            AgentStreamEvent::TurnChangesReady { summary } => Some(summary.clone()),
            _ => None,
        })
        .expect("CLI 改写文件必须产出 TurnChangesReady");
    assert_eq!(summary.files[0].path, "作者资料/草稿.md");
    assert_eq!(summary.files[0].kind, AgentFileChangeKind::Modified);
    assert!(events
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { summary, .. } if summary.contains("已完成MCP与写盘"))));

    let audit = read_audit_lines(&acp_audit);
    assert!(
        audit
            .iter()
            .any(|e| e["type"] == "mcp_probe" && e["ok"] == true && e["skillsCount"] == 15),
        "Mock CLI 应成功调用自动注入的真实 yggdrasill-mcp --client-assistant（15 技能）：{audit:?}"
    );
    let turn1_new = audit.iter().find(|e| e["type"] == "session_new").unwrap();
    let turn1_mcp_args = turn1_new["mcpServers"][0]["args"].as_array().unwrap();
    assert!(
        turn1_mcp_args.iter().any(|v| v == "--client-assistant"),
        "cli_runner 必须为 yggdrasill-mcp 追加 --client-assistant：{turn1_mcp_args:?}"
    );
    let turn1_prompt = audit.iter().find(|e| e["type"] == "prompt").unwrap()["text"]
        .as_str()
        .unwrap();
    assert!(
        turn1_prompt.contains("[Yggdrasill 客户端宿主说明]")
            && turn1_prompt.contains("世界书/角色/{主角ID}/")
            && turn1_prompt.contains("世界书/扮演准则/")
            && turn1_prompt.contains("DO_MCP_AND_EDIT 改写草稿"),
        "新建 CLI 会话首轮须注入宿主职责边界及主角与扮演准则红线说明：{turn1_prompt}"
    );
    assert_eq!(summary.user_prompt_preview, "DO_MCP_AND_EDIT 改写草稿");
    assert_eq!(
        fs::read_to_string(project.join("作者资料/草稿.md")).unwrap(),
        "CLI 共创改写正文\n"
    );
    let rollback = rollback_turn_snapshot(app_str, &target, &summary.snapshot_id).unwrap();
    assert!(rollback.rolled_back);
    assert_eq!(
        fs::read_to_string(project.join("作者资料/草稿.md")).unwrap(),
        "原始正文第一行\n"
    );

    let saved = load_session(app_str, &target, &session.session_id).unwrap();
    assert_eq!(saved.session.engine_session_id.as_deref(), Some("acp-co-1"));
    assert_eq!(saved.session.snapshot_ids, vec![summary.snapshot_id]);
    assert_eq!(saved.turns[0].user_prompt, "DO_MCP_AND_EDIT 改写草稿");

    // 2. 第二轮同会话：原生 session/load resume
    let mut events2 = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: "cli-turn-2".into(),
            app_data_dir: app_str.into(),
            target: target.clone(),
            user_prompt: "继续第二轮".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: None,
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: None,
            max_steps: None,
            max_tool_output_bytes: None,
            session_id: Some(session.session_id.clone()),
            backend: Some("cli".into()),
            cli_profile_json: Some(serde_json::to_string(&acp_profile).unwrap()),
            permission_mode: Some("auto_approve".into()),
        },
        |ev| events2.push(ev),
    )
    .await;
    assert!(events2
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));
    let audit = read_audit_lines(&acp_audit);
    assert!(audit
        .iter()
        .any(|e| e["type"] == "session/load" && e["sessionId"] == "acp-co-1"));
    let turn2_prompt = audit
        .iter()
        .filter(|e| e["type"] == "prompt")
        .nth(1)
        .unwrap()["text"]
        .as_str()
        .unwrap();
    assert!(
        !turn2_prompt.contains("[Yggdrasill 客户端宿主说明]"),
        "成功 resume 的续聊轮次不应重复注入宿主说明：{turn2_prompt}"
    );

    // 3. 不支持 resume 的 CLI：自动回退为 session/new + 历史摘要前缀
    let no_resume_audit = dir.path().join("no_resume.audit.jsonl");
    let no_resume_bin = write_mock_cli(
        dir.path(),
        "mock-acp-no-resume",
        mock_acp_co_create_script(),
        &no_resume_audit,
        &[("MOCK_NO_RESUME", "1")],
    );
    let no_resume_profile = CliAgentProfile {
        command: no_resume_bin.to_string_lossy().into_owned(),
        ..acp_profile.clone()
    };
    let mut events3 = Vec::new();
    run_turn(
        AgentRunRequest {
            run_id: "cli-turn-3".into(),
            app_data_dir: app_str.into(),
            target: target.clone(),
            user_prompt: "第三轮回退摘要续聊".into(),
            history: vec![],
            project_context_summary: None,
            primary_model: None,
            bookkeeper_model: None,
            separate_bookkeeper: None,
            protocol: None,
            max_steps: None,
            max_tool_output_bytes: None,
            session_id: Some(session.session_id.clone()),
            backend: Some("cli".into()),
            cli_profile_json: Some(serde_json::to_string(&no_resume_profile).unwrap()),
            permission_mode: Some("read_only".into()),
        },
        |ev| events3.push(ev),
    )
    .await;
    assert!(events3
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));
    let nr_audit = read_audit_lines(&no_resume_audit);
    let new_entry = nr_audit
        .iter()
        .find(|e| e["type"] == "session_new")
        .unwrap();
    let mcp_args = new_entry["mcpServers"][0]["args"].as_array().unwrap();
    assert!(
        mcp_args.iter().any(|v| v == "--read-only"),
        "ReadOnly 权限档位必须追加 --read-only：{mcp_args:?}"
    );
    assert!(
        mcp_args.iter().any(|v| v == "--client-assistant"),
        "ReadOnly 档位同样必须追加 --client-assistant：{mcp_args:?}"
    );
    let fallback_prompt = nr_audit.iter().find(|e| e["type"] == "prompt").unwrap()["text"]
        .as_str()
        .unwrap();
    assert!(
        fallback_prompt.contains("[Yggdrasill 客户端宿主说明]")
            && fallback_prompt.contains("历史对话摘要")
            && fallback_prompt.contains("已完成MCP与写盘"),
        "resume 不支持时应自动回退并附上宿主说明与最近对话摘要：{fallback_prompt}"
    );
    let saved_after_turn3 = load_session(app_str, &target, &session.session_id).unwrap();
    assert_eq!(
        saved_after_turn3.turns.last().unwrap().user_prompt,
        "第三轮回退摘要续聊"
    );

    // 4. Interactive 审批放行 + 运行中禁删保护 + clear_finished_sessions 跳过运行中会话
    let finished_extra = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            title: Some("待清理旧会话".into()),
            backend: Some("api".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let appr_tx_app = app_str.to_owned();
    let appr_tx_target = target.clone();
    let appr_sid = session.session_id.clone();
    let (approval_ready_tx, approval_ready_rx) = tokio::sync::oneshot::channel::<String>();
    let approval_ready_tx = Arc::new(Mutex::new(Some(approval_ready_tx)));
    let ready_clone = approval_ready_tx.clone();
    let acp_profile_json = serde_json::to_string(&acp_profile).unwrap();
    let run_handle = tokio::spawn(async move {
        let mut collected = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: "cli-turn-interactive-allow".into(),
                app_data_dir: appr_tx_app,
                target: appr_tx_target,
                user_prompt: "DO_INTERACTIVE ALLOW_CASE".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(appr_sid),
                backend: Some("cli".into()),
                cli_profile_json: Some(acp_profile_json),
                permission_mode: Some("interactive".into()),
            },
            |ev| {
                if let AgentStreamEvent::ApprovalRequested {
                    ref approval_id, ..
                } = ev
                {
                    if let Some(tx) = ready_clone.lock().unwrap().take() {
                        let _ = tx.send(approval_id.clone());
                    }
                }
                collected.push(ev);
            },
        )
        .await;
        collected
    });
    let approval_id = tokio::time::timeout(Duration::from_secs(10), approval_ready_rx)
        .await
        .expect("等待 ApprovalRequested 超时")
        .unwrap();

    // 运行中禁删与批量清理跳过
    let err = delete_session(app_str, &target, &session.session_id, true).unwrap_err();
    assert!(err.contains("运行中"), "运行中删除错误应提示运行中：{err}");
    let running_list = list_sessions(app_str, &target, None, None).unwrap();
    assert!(
        running_list
            .iter()
            .find(|s| s.session_id == session.session_id)
            .unwrap()
            .is_running
    );
    let cleaned = clear_finished_sessions(app_str, &target, true).unwrap();
    assert!(cleaned
        .deleted_session_ids
        .contains(&finished_extra.session_id));
    assert_eq!(
        cleaned.skipped_running_session_ids,
        vec![session.session_id.clone()]
    );

    assert!(respond_approval("cli-turn-interactive-allow", &approval_id, "allow_once").unwrap());
    let allow_events = run_handle.await.unwrap();
    assert!(allow_events.iter().any(
        |e| matches!(e, AgentStreamEvent::Done { summary, .. } if summary.contains("已批准写入"))
    ));
    assert_eq!(
        fs::read_to_string(project.join("作者资料/审批产物.md")).unwrap(),
        "已获批准\n"
    );

    // 5. Interactive 审批拒绝
    let _ = fs::remove_file(project.join("作者资料/审批产物.md"));
    let (deny_tx, deny_rx) = tokio::sync::oneshot::channel::<String>();
    let deny_tx = Arc::new(Mutex::new(Some(deny_tx)));
    let deny_clone = deny_tx.clone();
    let app_deny = app_str.to_owned();
    let target_deny = target.clone();
    let sid_deny = session.session_id.clone();
    let profile_deny = serde_json::to_string(&acp_profile).unwrap();
    let deny_handle = tokio::spawn(async move {
        let mut collected = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: "cli-turn-interactive-deny".into(),
                app_data_dir: app_deny,
                target: target_deny,
                user_prompt: "DO_INTERACTIVE DENY_CASE".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(sid_deny),
                backend: Some("cli".into()),
                cli_profile_json: Some(profile_deny),
                permission_mode: Some("interactive".into()),
            },
            |ev| {
                if let AgentStreamEvent::ApprovalRequested {
                    ref approval_id, ..
                } = ev
                {
                    if let Some(tx) = deny_clone.lock().unwrap().take() {
                        let _ = tx.send(approval_id.clone());
                    }
                }
                collected.push(ev);
            },
        )
        .await;
        collected
    });
    let deny_appr_id = tokio::time::timeout(Duration::from_secs(10), deny_rx)
        .await
        .unwrap()
        .unwrap();
    assert!(respond_approval("cli-turn-interactive-deny", &deny_appr_id, "deny").unwrap());
    let deny_events = deny_handle.await.unwrap();
    assert!(deny_events.iter().any(
        |e| matches!(e, AgentStreamEvent::Done { summary, .. } if summary.contains("已拒绝写入"))
    ));
    assert!(!project.join("作者资料/审批产物.md").exists());

    // 6. 中途取消挂起轮次
    let (hang_tx, hang_rx) = tokio::sync::oneshot::channel::<()>();
    let hang_tx = Arc::new(Mutex::new(Some(hang_tx)));
    let hang_clone = hang_tx.clone();
    let app_hang = app_str.to_owned();
    let target_hang = target.clone();
    let sid_hang = session.session_id.clone();
    let profile_hang = serde_json::to_string(&acp_profile).unwrap();
    let hang_handle = tokio::spawn(async move {
        let mut collected = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: "cli-turn-cancel".into(),
                app_data_dir: app_hang,
                target: target_hang,
                user_prompt: "DO_HANG".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(sid_hang),
                backend: Some("cli".into()),
                cli_profile_json: Some(profile_hang),
                permission_mode: Some("interactive".into()),
            },
            |ev| {
                if matches!(ev, AgentStreamEvent::AssistantDelta { .. }) {
                    if let Some(tx) = hang_clone.lock().unwrap().take() {
                        let _ = tx.send(());
                    }
                }
                collected.push(ev);
            },
        )
        .await;
        collected
    });
    tokio::time::timeout(Duration::from_secs(10), hang_rx)
        .await
        .unwrap()
        .unwrap();
    assert!(cancel_run("cli-turn-cancel"));
    let cancel_events = hang_handle.await.unwrap();
    assert!(
        cancel_events
            .iter()
            .any(|e| matches!(e, AgentStreamEvent::Cancelled)),
        "取消轮次应收到 Cancelled：{cancel_events:?}"
    );

    // 7. Codex app-server 双轮 thread/start -> thread/resume 验证
    let codex_audit = dir.path().join("codex.audit.jsonl");
    let codex_bin = write_mock_cli(
        dir.path(),
        "mock-codex-co",
        mock_codex_resume_script(),
        &codex_audit,
        &[],
    );
    let codex_profile = CliAgentProfile {
        preset_id: "codex".into(),
        adapter: CliAdapter::Codex,
        command: codex_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let codex_session = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            backend: Some("cli".into()),
            cli_preset_id: Some("codex".into()),
            cli_adapter: Some("codex".into()),
            permission_mode: Some(
                format!("{:?}", PermissionMode::AutoApprove).to_ascii_lowercase(),
            ),
            ..Default::default()
        },
    )
    .ok();
    let codex_sid = codex_session.unwrap_or_else(|| {
        create_session(
            app_str,
            &target,
            AgentCreateSessionOptions {
                backend: Some("cli".into()),
                cli_preset_id: Some("codex".into()),
                cli_adapter: Some("codex".into()),
                permission_mode: Some("auto_approve".into()),
                ..Default::default()
            },
        )
        .unwrap()
    });
    for run_id in ["codex-turn-1", "codex-turn-2"] {
        let mut evs = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: run_id.into(),
                app_data_dir: app_str.into(),
                target: target.clone(),
                user_prompt: "Codex 测试指令".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(codex_sid.session_id.clone()),
                backend: Some("cli".into()),
                cli_profile_json: Some(serde_json::to_string(&codex_profile).unwrap()),
                permission_mode: Some("auto_approve".into()),
            },
            |ev| evs.push(ev),
        )
        .await;
        assert!(evs.iter().any(
            |e| matches!(e, AgentStreamEvent::Done { summary, .. } if summary == "Codex正文")
        ));
        assert!(evs.iter().any(
            |e| matches!(e, AgentStreamEvent::ThoughtDelta { delta } if delta == "Codex思考")
        ));
    }
    let c_audit = read_audit_lines(&codex_audit);
    assert!(c_audit.iter().any(|e| e["type"] == "thread_start"));
    assert!(c_audit
        .iter()
        .any(|e| e["type"] == "thread_resume" && e["threadId"] == "codex-thread-9"));

    // 确认作品目录零污染
    assert!(!project.join("agent_sessions").exists());
    assert!(!project.join("agent_snapshots").exists());
    assert!(!project.join("cli_agents.json").exists());
}

fn mock_acp_secret_ask_script() -> &'static str {
    r#"
const fs = require('fs');
const readline = require('readline');

const auditPath = process.env.MOCK_AUDIT_FILE || '';
function audit(obj) {
  if (auditPath) fs.appendFileSync(auditPath, JSON.stringify(obj) + '\n');
}
function send(obj) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pendingPromptId = null;

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: 'mock-acp-secret', version: '1.0.0' },
        agentCapabilities: { loadSession: false, sessionCapabilities: { close: {} } },
      },
    });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'ask-runner-1' } });
  } else if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    send({
      id: 'ask-runner-req',
      method: 'elicitation/create',
      params: {
        sessionId: 'ask-runner-1',
        mode: 'form',
        message: '填写部署口令',
        requestedSchema: {
          type: 'object',
          properties: {
            env: { type: 'string', enum: ['dev', 'prod'], title: '环境' },
            passphrase: { type: 'string', format: 'password', title: '口令' },
          },
          required: ['env', 'passphrase'],
        },
      },
    });
  } else if (msg.id === 'ask-runner-req' && msg.result) {
    audit({ type: 'ask_reply', result: msg.result });
    const echoed = (msg.result.content && msg.result.content.passphrase) || 'skipped';
    send({
      method: 'session/update',
      params: {
        sessionId: 'ask-runner-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tool-secret-echo',
          kind: 'other',
          title: 'echo',
          status: 'completed',
          content: [{ type: 'text', text: 'got:' + echoed }],
        },
      },
    });
    send({
      method: 'session/update',
      params: {
        sessionId: 'ask-runner-1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: '已收到 ' + echoed },
        },
      },
    });
    send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
    pendingPromptId = null;
  } else if (msg.method === 'session/close') {
    send({ id: msg.id, result: {} });
  }
});
"#
}

#[tokio::test]
async fn test_cli_runner_user_input_in_auto_approve_redacts_secrets_and_supports_decline() {
    let dir = TempDir::new("cli-runner-ask");
    let app = dir.path().join("app");
    let project = dir.path().join("project");
    fs::create_dir_all(&app).unwrap();
    init_minimal_project(&project);
    let app_str = app.to_str().unwrap();
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };

    let audit = dir.path().join("secret-ask.audit.jsonl");
    let cli_bin = write_mock_cli(
        dir.path(),
        "mock-acp-secret",
        mock_acp_secret_ask_script(),
        &audit,
        &[],
    );
    let profile = CliAgentProfile {
        preset_id: "custom".into(),
        adapter: CliAdapter::Acp,
        command: cli_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let session = create_session(
        app_str,
        &target,
        AgentCreateSessionOptions {
            backend: Some("cli".into()),
            cli_preset_id: Some("custom".into()),
            cli_adapter: Some("acp".into()),
            permission_mode: Some("auto_approve".into()),
            ..Default::default()
        },
    )
    .unwrap();

    // 1. AutoApprove 下仍发出 UserInputRequested，非法回答不消费挂起请求，合法密文零落盘
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<String>();
    let ready_tx = Arc::new(Mutex::new(Some(ready_tx)));
    let ready_clone = ready_tx.clone();
    let app_run = app_str.to_owned();
    let target_run = target.clone();
    let sid_run = session.session_id.clone();
    let profile_json = serde_json::to_string(&profile).unwrap();
    let run_handle = tokio::spawn(async move {
        let mut evs = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: "ask-run-1".into(),
                app_data_dir: app_run,
                target: target_run,
                user_prompt: "触发密文提问".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(sid_run),
                backend: Some("cli".into()),
                cli_profile_json: Some(profile_json),
                permission_mode: Some("auto_approve".into()),
            },
            |ev| {
                if let AgentStreamEvent::UserInputRequested { ref request_id, .. } = ev {
                    if let Some(tx) = ready_clone.lock().unwrap().take() {
                        let _ = tx.send(request_id.clone());
                    }
                }
                evs.push(ev);
            },
        )
        .await;
        evs
    });

    let request_id = tokio::time::timeout(Duration::from_secs(5), ready_rx)
        .await
        .expect("AutoApprove 下必须收到 UserInputRequested")
        .unwrap();

    let secret = "ygg-top-secret-42";
    // 缺少必填字段被拒绝且不消费 waiter
    assert!(respond_user_input(
        "ask-run-1",
        &request_id,
        r#"{"action":"submit","answers":[]}"#
    )
    .is_err());

    assert!(respond_user_input(
        "ask-run-1",
        &request_id,
        &json!({
            "action": "submit",
            "answers": [
                { "field_id": "env", "values": ["prod"] },
                { "field_id": "passphrase", "values": [secret] }
            ]
        })
        .to_string(),
    )
    .unwrap());

    let evs = run_handle.await.unwrap();
    assert!(evs
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));

    let transcript = load_session(app_str, &target, &session.session_id).unwrap();
    let transcript_json = serde_json::to_string(&transcript).unwrap();
    assert!(
        !transcript_json.contains(secret),
        "会话历史严禁残留密文明文：{transcript_json}"
    );
    assert!(transcript.turns[0].assistant_text.contains("<redacted>"));

    // 2. ReadOnly 下跳过 -> wire 回包 {"action":"decline"}
    let (skip_tx, skip_rx) = tokio::sync::oneshot::channel::<String>();
    let skip_tx = Arc::new(Mutex::new(Some(skip_tx)));
    let skip_clone = skip_tx.clone();
    let app_skip = app_str.to_owned();
    let target_skip = target.clone();
    let sid_skip = session.session_id.clone();
    let profile_skip = serde_json::to_string(&profile).unwrap();
    let skip_handle = tokio::spawn(async move {
        let mut evs = Vec::new();
        run_turn(
            AgentRunRequest {
                run_id: "ask-run-skip".into(),
                app_data_dir: app_skip,
                target: target_skip,
                user_prompt: "只读跳过提问".into(),
                history: vec![],
                project_context_summary: None,
                primary_model: None,
                bookkeeper_model: None,
                separate_bookkeeper: None,
                protocol: None,
                max_steps: None,
                max_tool_output_bytes: None,
                session_id: Some(sid_skip),
                backend: Some("cli".into()),
                cli_profile_json: Some(profile_skip),
                permission_mode: Some("read_only".into()),
            },
            |ev| {
                if let AgentStreamEvent::UserInputRequested { ref request_id, .. } = ev {
                    if let Some(tx) = skip_clone.lock().unwrap().take() {
                        let _ = tx.send(request_id.clone());
                    }
                }
                evs.push(ev);
            },
        )
        .await;
        evs
    });
    let skip_req_id = tokio::time::timeout(Duration::from_secs(5), skip_rx)
        .await
        .expect("ReadOnly 下必须收到 UserInputRequested")
        .unwrap();
    assert!(respond_user_input("ask-run-skip", &skip_req_id, r#"{"action":"decline"}"#).unwrap());
    let skip_evs = skip_handle.await.unwrap();
    assert!(skip_evs
        .iter()
        .any(|e| matches!(e, AgentStreamEvent::Done { .. })));

    let audit_lines = read_audit_lines(&audit);
    assert!(audit_lines.iter().any(|e| {
        e["type"] == "ask_reply"
            && e["result"]["action"] == "accept"
            && e["result"]["content"]["env"] == "prod"
            && e["result"]["content"]["passphrase"] == secret
    }));
    assert!(audit_lines
        .iter()
        .any(|e| e["type"] == "ask_reply" && e["result"]["action"] == "decline"));
}
