use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use ygg_rust_core::api::agent::save_instructions;
use ygg_rust_core::cli_agent::{
    build_environment, build_search_paths, discover_cli_presets_in, load_cli_agents_config,
    resolve_executable_in, save_cli_agents_config, test_cli_connection, validate_cli_agents_config,
    AgentEvent, AgentRuntime, ApprovalDecision, CliAdapter, CliAgentProfile, CliAgentsConfig,
    ErrorCode, PermissionMode, ProxyEndpoint, ProxyMode, ProxyPolicy, SessionConfig, Timeouts,
    TurnInput, TurnStatus, UserInputAnswer, UserInputDisposition, UserInputFieldKind,
    UserInputResponse, CLI_AGENT_PRESETS, CUSTOM_PRESET_ID,
};
use ygg_rust_core::llm::{
    cancel_request, stream_chat_completion, LlmMessage, LlmResponseMode, LlmStreamEvent,
    LlmStreamEventKind, LlmStreamRequest,
};
use ygg_rust_core::mcp::{format_mcp_client_config_json, resolve_bundled_mcp_binary_from};
use ygg_rust_core::storage::{load_settings, save_settings, AppSettings};
use ygg_rust_core::{
    list_turn_snapshots, rollback_turn_snapshot, AgentFileChangeKind, AgentProjectTarget,
    DirectoryTurnSnapshot, SnapshotProject,
};

static TEST_SEQ: AtomicU64 = AtomicU64::new(1);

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
            "ygg-core01-{label}-{}-{seq}-{nanos}",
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
    resolve_executable_in("node", None, None).expect("测试环境需要可用的 node 可执行文件")
}

#[cfg(unix)]
fn write_executable(path: &Path, content: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::write(path, content).expect("写入测试可执行脚本失败");
    let mut perms = fs::metadata(path).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(path, perms).unwrap();
}

fn mock_acp_script() -> String {
    r#"
const fs = require('fs');
const readline = require('readline');

const auditPath = process.env.MOCK_AUDIT_FILE || '';
const mode = process.env.MOCK_MODE || 'normal';
const hangPidFile = process.env.MOCK_PID_FILE || '';

function audit(obj) {
  if (!auditPath) return;
  fs.appendFileSync(auditPath, JSON.stringify(obj) + '\n');
}

function send(obj) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
}

if (hangPidFile) {
  fs.writeFileSync(hangPidFile, String(process.pid));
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
        agentInfo: { name: 'mock-acp', version: '1.0.0' },
        agentCapabilities: { loadSession: true, sessionCapabilities: { close: {} } },
      },
    });
  } else if (msg.method === 'session/new') {
    audit({ type: 'new', cwd: msg.params.cwd, mcpServers: msg.params.mcpServers });
    send({
      id: msg.id,
      result: {
        sessionId: 'acp-sess-1',
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: 'mock-a',
            options: [
              { value: 'mock-a', name: 'Mock A' },
              { value: 'mock-b', name: 'Mock B' },
            ],
          },
          {
            id: 'thought',
            category: 'thought_level',
            currentValue: 'medium',
            options: [
              { value: 'low', name: 'Low' },
              { value: 'medium', name: 'Medium' },
              { value: 'high', name: 'High' },
            ],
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
    audit({ type: 'prompt', text, cwd: process.cwd() });
    if (mode === 'hang') {
      send({
        method: 'session/update',
        params: {
          sessionId: 'acp-sess-1',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '开始生成' } },
        },
      });
      return;
    }
    send({
      method: 'session/update',
      params: {
        sessionId: 'acp-sess-1',
        update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '思考过程' } },
      },
    });
    send({
      id: 'perm-1',
      method: 'session/request_permission',
      params: {
        sessionId: 'acp-sess-1',
        toolCall: { toolCallId: 'tool-1', title: '写入测试文件' },
        options: [
          { optionId: 'allow_once_id', name: '允许一次', kind: 'allow_once' },
          { optionId: 'reject_once_id', name: '拒绝', kind: 'reject_once' },
        ],
      },
    });
  } else if (msg.id === 'perm-1' && msg.result) {
    audit({ type: 'perm_result', result: msg.result });
    send({
      method: 'session/update',
      params: {
        sessionId: 'acp-sess-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tool-1',
          kind: 'edit',
          title: '写入测试文件',
          status: 'completed',
        },
      },
    });
    send({
      method: 'session/update',
      params: {
        sessionId: 'acp-sess-1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '{"ok":true}' } },
      },
    });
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
    .to_string()
}

fn mock_codex_script() -> String {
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

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { userAgent: 'mock-codex/0.9.0' } });
  } else if (msg.method === 'thread/start') {
    audit({
      type: 'thread_start',
      cwd: msg.params.cwd,
      sandbox: msg.params.sandbox,
      approvalPolicy: msg.params.approvalPolicy,
      config: msg.params.config,
    });
    send({
      id: msg.id,
      result: {
        thread: { id: 'codex-thread-1' },
        model: 'codex-m1',
        reasoningEffort: 'low',
      },
    });
  } else if (msg.method === 'model/list') {
    setTimeout(() => send({
      id: msg.id,
      result: {
        data: [
          {
            model: 'codex-m1',
            displayName: 'Codex M1',
            defaultReasoningEffort: 'low',
            supportedReasoningEfforts: [
              { reasoningEffort: 'low', description: 'fast' },
              { reasoningEffort: 'high', description: 'deep' },
            ],
          },
          {
            model: 'codex-m2',
            displayName: 'Codex M2',
            defaultReasoningEffort: 'high',
            supportedReasoningEfforts: [
              { reasoningEffort: 'high', description: 'deep' },
            ],
          },
        ],
      },
    }), 30);
  } else if (msg.method === 'turn/start') {
    activeTurnId = 'turn-codex-1';
    const text = (msg.params.input && msg.params.input[0] && msg.params.input[0].text) || '';
    audit({
      type: 'turn_start',
      text,
      cwd: process.cwd(),
      model: msg.params.model ?? null,
      effort: msg.params.effort ?? null,
    });
    send({ id: msg.id, result: { turn: { id: activeTurnId } } });
    send({
      method: 'turn/started',
      params: { threadId: 'codex-thread-1', turn: { id: activeTurnId } },
    });
    send({
      method: 'item/reasoning/textDelta',
      params: { threadId: 'codex-thread-1', turnId: activeTurnId, itemId: 'r1', delta: '推演中' },
    });
    send({
      id: 'codex-perm-1',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'codex-thread-1',
        turnId: activeTurnId,
        itemId: 'c1',
        command: 'rm -rf /tmp/never',
        availableDecisions: ['accept', 'decline'],
      },
    });
  } else if (msg.id === 'codex-perm-1' && msg.result) {
    audit({ type: 'codex_perm', result: msg.result });
    send({
      method: 'item/agentMessage/delta',
      params: { threadId: 'codex-thread-1', turnId: activeTurnId, itemId: 'm1', delta: 'Codex回复' },
    });
    send({
      method: 'turn/completed',
      params: { threadId: 'codex-thread-1', turn: { id: activeTurnId, status: 'completed', model: 'codex-m1' } },
    });
  }
});
"#
    .to_string()
}

fn read_audit_lines(path: &Path) -> Vec<Value> {
    if !path.exists() {
        return Vec::new();
    }
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).expect("审计行必须是合法 JSON"))
        .collect()
}

fn write_wrapper_script(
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
        let script_path = dir.join(name);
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
        write_executable(&script_path, &body);
        script_path
    }
    #[cfg(windows)]
    {
        let _ = extra_env;
        let script_path = dir.join(format!("{name}.cmd"));
        let mut body = format!(
            "@echo off\r\nset MOCK_AUDIT_FILE={}\r\n",
            audit_file.display()
        );
        for (k, v) in extra_env {
            body.push_str(&format!("set {k}={v}\r\n"));
        }
        body.push_str(&format!("\"{node}\" \"{}\"\r\n", js_path.display()));
        fs::write(&script_path, body).unwrap();
        script_path
    }
}

#[test]
fn test_presets_zero_exec_discovery_and_proxy_environment() {
    let ids: Vec<&str> = CLI_AGENT_PRESETS.iter().map(|p| p.id).collect();
    assert_eq!(
        ids,
        vec![
            "agy",
            "omp",
            "codex",
            "claude-code",
            "opencode",
            "hermes",
            "pi",
            "gemini",
            "copilot",
            "kimi",
            "qwen",
            "goose",
            "kiro",
        ]
    );

    let dir = TempDir::new("preset-discover");
    let marker = dir.path().join("executed.marker");

    #[cfg(unix)]
    {
        for bin in ["agy", "codex", "opencode"] {
            let script = format!(
                "#!/bin/sh\necho executed > '{}'\n",
                marker.display().to_string().replace('\'', "'\\''")
            );
            write_executable(&dir.path().join(bin), &script);
        }
        // 非可执行文件不应被识别
        fs::write(dir.path().join("gemini"), "#!/bin/sh\n").unwrap();
    }
    #[cfg(windows)]
    {
        for bin in ["agy.cmd", "codex.cmd", "opencode.cmd"] {
            let script = format!("@echo off\r\necho executed > \"{}\"\r\n", marker.display());
            fs::write(dir.path().join(bin), script).unwrap();
        }
    }

    let discovered = discover_cli_presets_in(Some(dir.path().as_os_str()), None);
    let found_ids: Vec<&str> = discovered.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(found_ids, vec!["agy", "codex", "opencode"]);
    assert!(!marker.exists(), "预设发现必须零执行目标程序");

    // 合并搜索路径去重
    let joined = build_search_paths(
        Some(dir.path().as_os_str()),
        Some(dir.path().as_os_str()),
        Some(dir.path()),
        Some("tester"),
        None,
        None,
        true,
    );
    let split: Vec<PathBuf> = std::env::split_paths(&joined).collect();
    assert_eq!(
        split.iter().filter(|p| p.as_path() == dir.path()).count(),
        1,
        "重复路径项应去重"
    );

    // 三态代理环境变量装配
    let mut parent = BTreeMap::new();
    parent.insert(OsString::from("HTTP_PROXY"), OsString::from("http://old:1"));
    parent.insert(
        OsString::from("https_proxy"),
        OsString::from("http://old:2"),
    );
    parent.insert(
        OsString::from("ALL_PROXY"),
        OsString::from("socks5://old:3"),
    );
    parent.insert(OsString::from("NO_PROXY"), OsString::from("example.com"));

    let (follow_env, follow_sum) =
        build_environment(&parent, &BTreeMap::new(), &ProxyPolicy::Follow, None);
    assert_eq!(follow_sum.mode, "follow");
    assert_eq!(
        follow_env.get(OsStr::new("HTTP_PROXY")),
        Some(&OsString::from("http://old:1"))
    );
    let follow_no_proxy = follow_env
        .get(OsStr::new("NO_PROXY"))
        .unwrap()
        .to_string_lossy();
    assert!(follow_no_proxy.contains("127.0.0.1"));
    assert!(follow_no_proxy.contains("localhost"));
    assert!(follow_no_proxy.contains("::1"));
    assert!(follow_no_proxy.contains("example.com"));

    let (custom_env, custom_sum) = build_environment(
        &parent,
        &BTreeMap::new(),
        &ProxyPolicy::ForceProxy(ProxyEndpoint::new("http://127.0.0.1:7890")),
        None,
    );
    assert_eq!(custom_sum.mode, "force_proxy");
    for key in [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
    ] {
        assert_eq!(
            custom_env.get(OsStr::new(key)),
            Some(&OsString::from("http://127.0.0.1:7890"))
        );
    }
    let custom_no_proxy = custom_env
        .get(OsStr::new("NO_PROXY"))
        .unwrap()
        .to_string_lossy();
    assert!(custom_no_proxy.contains("127.0.0.1"));
    assert!(custom_no_proxy.contains("localhost"));
    assert!(custom_no_proxy.contains("::1"));

    let (direct_env, direct_sum) =
        build_environment(&parent, &BTreeMap::new(), &ProxyPolicy::ForceDirect, None);
    assert_eq!(direct_sum.mode, "force_direct");
    for key in [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
    ] {
        assert!(!direct_env.contains_key(OsString::from(key).as_os_str()));
    }
}

#[test]
fn test_cli_agents_config_persistence_and_settings_isolation() {
    let dir = TempDir::new("cli-config-iso");
    let app_data = dir.path().to_str().unwrap();

    let default_settings = AppSettings::default();
    save_settings(app_data, &default_settings).unwrap();
    let settings_bytes_before = fs::read(dir.path().join("settings.json")).unwrap();
    let meta_bytes_before = fs::read(dir.path().join(".settings_portable_meta.json")).unwrap();

    let defaults = load_cli_agents_config(app_data).unwrap();
    assert_eq!(defaults.primary_backend, "api");
    assert_eq!(defaults.bookkeeper_backend, "api");
    assert_eq!(defaults.permission_mode, PermissionMode::AutoApprove);

    let cfg = CliAgentsConfig {
        primary_backend: "cli".into(),
        bookkeeper_backend: "api".into(),
        permission_mode: PermissionMode::Interactive,
        primary_cli: CliAgentProfile {
            preset_id: CUSTOM_PRESET_ID.into(),
            adapter: CliAdapter::Codex,
            command: "/usr/bin/env".into(),
            args: vec!["codex".into()],
            model: "codex-m1".into(),
            thought_level: "high".into(),
            proxy_mode: ProxyMode::Custom,
            proxy_url: "http://127.0.0.1:7890".into(),
            cached_models: vec!["codex-m1".into()],
            cached_thought_levels: vec!["low".into(), "high".into()],
        },
        bookkeeper_cli: CliAgentProfile::default_bookkeeper(),
    };
    save_cli_agents_config(app_data, &cfg).unwrap();
    let loaded = load_cli_agents_config(app_data).unwrap();
    assert_eq!(loaded, cfg);

    // 确认 settings.json 与 portable meta 零变化
    assert_eq!(
        fs::read(dir.path().join("settings.json")).unwrap(),
        settings_bytes_before
    );
    assert_eq!(
        fs::read(dir.path().join(".settings_portable_meta.json")).unwrap(),
        meta_bytes_before
    );
    assert_eq!(
        serde_json::to_value(load_settings(app_data).unwrap()).unwrap(),
        serde_json::to_value(default_settings).unwrap()
    );

    // 校验拦截非法配置
    let mut bad = cfg.clone();
    bad.primary_backend = "invalid".into();
    assert!(validate_cli_agents_config(&bad).is_err());

    let mut bad_proxy = cfg.clone();
    bad_proxy.primary_cli.proxy_url = "ftp://127.0.0.1:21".into();
    assert!(validate_cli_agents_config(&bad_proxy).is_err());

    let mut bad_custom = cfg;
    bad_custom.primary_cli.command.clear();
    assert!(validate_cli_agents_config(&bad_custom).is_err());
}

#[test]
fn test_acp_and_codex_connection_controls_and_interactive_approval() {
    let dir = TempDir::new("mock-runtime");
    let acp_audit = dir.path().join("acp.audit.jsonl");
    let codex_audit = dir.path().join("codex.audit.jsonl");
    let acp_bin = write_wrapper_script(dir.path(), "mock-acp", &mock_acp_script(), &acp_audit, &[]);
    let codex_bin = write_wrapper_script(
        dir.path(),
        "mock-codex",
        &mock_codex_script(),
        &codex_audit,
        &[],
    );

    let acp_profile = CliAgentProfile {
        preset_id: CUSTOM_PRESET_ID.into(),
        adapter: CliAdapter::Acp,
        command: acp_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let acp_res = test_cli_connection(&acp_profile, Some(dir.path()), Some(Duration::from_secs(5)));
    assert!(acp_res.ok, "ACP 握手测试应成功：{:?}", acp_res.error);
    assert_eq!(
        acp_res
            .models
            .iter()
            .map(|m| m.id.as_str())
            .collect::<Vec<_>>(),
        vec!["mock-a", "mock-b"]
    );
    assert_eq!(
        acp_res
            .thought_levels
            .iter()
            .map(|t| t.id.as_str())
            .collect::<Vec<_>>(),
        vec!["low", "medium", "high"]
    );

    let codex_profile = CliAgentProfile {
        preset_id: CUSTOM_PRESET_ID.into(),
        adapter: CliAdapter::Codex,
        command: codex_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let codex_res = test_cli_connection(
        &codex_profile,
        Some(dir.path()),
        Some(Duration::from_secs(5)),
    );
    assert!(codex_res.ok, "Codex 握手测试应成功：{:?}", codex_res.error);
    assert_eq!(
        codex_res
            .models
            .iter()
            .map(|m| m.id.as_str())
            .collect::<Vec<_>>(),
        vec!["codex-m1", "codex-m2"]
    );
    assert_eq!(codex_res.current_thought_level_id.as_deref(), Some("low"));

    // 交互审批模式：动态切模型/思考档位 + 批准请求 + 流式接收思考/工具/正文
    let cfg = SessionConfig {
        adapter: CliAdapter::Acp,
        command: acp_bin,
        args: vec![],
        cwd: dir.path().to_path_buf(),
        env: BTreeMap::new(),
        proxy: ProxyPolicy::Follow,
        permission_mode: PermissionMode::Interactive,
        mcp: vec![],
    };
    let runtime = AgentRuntime::new();
    let session = runtime.start(cfg).unwrap();
    session.set_model("mock-b").unwrap();
    session.set_thought_level("high").unwrap();
    let _turn = session.submit(TurnInput::from("测试交互审批")).unwrap();

    let mut saw_thought = String::new();
    let mut saw_text = String::new();
    let mut saw_tool = false;
    let mut approved = false;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let ev = session
            .events()
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .expect("等待 ACP 事件超时");
        match ev {
            AgentEvent::ThoughtDelta { text, .. } => saw_thought.push_str(&text),
            AgentEvent::TextDelta { text, .. } => saw_text.push_str(&text),
            AgentEvent::ToolUpdated(t) => saw_tool |= t.status.as_deref() == Some("completed"),
            AgentEvent::ApprovalRequested(req) => {
                session.decide(req.id, ApprovalDecision::AllowOnce).unwrap();
                approved = true;
            }
            AgentEvent::TurnFinished { status, .. } => {
                assert_eq!(status, TurnStatus::Completed);
                break;
            }
            _ => {}
        }
    }
    session.close().unwrap();
    assert!(approved);
    assert!(saw_tool);
    assert_eq!(saw_thought, "思考过程");
    assert_eq!(saw_text, "{\"ok\":true}");

    let audit = read_audit_lines(&acp_audit);
    assert!(audit
        .iter()
        .any(|e| e["type"] == "set_config" && e["value"] == "mock-b"));
    assert!(audit
        .iter()
        .any(|e| e["type"] == "set_config" && e["value"] == "high"));
    assert!(audit.iter().any(
        |e| e["type"] == "perm_result" && e["result"]["outcome"]["optionId"] == "allow_once_id"
    ));
}

fn send_mcp_line(stdin: &mut impl Write, payload: &Value) {
    let line = serde_json::to_string(payload).unwrap();
    writeln!(stdin, "{line}").unwrap();
    stdin.flush().unwrap();
}

fn read_mcp_line(reader: &mut BufReader<impl Read>) -> Value {
    let mut line = String::new();
    let n = reader.read_line(&mut line).expect("读取 MCP stdout 失败");
    assert!(n > 0, "MCP 服务提前关闭 stdout");
    serde_json::from_str(line.trim()).expect("MCP stdout 行必须是合法 JSON")
}

#[test]
fn test_yggdrasill_mcp_binary_rw_readonly_lazy_binding_and_resources() {
    let bin = env!("CARGO_BIN_EXE_yggdrasill-mcp");
    let help = Command::new(bin).arg("--help").output().unwrap();
    assert!(help.status.success());
    let help_text = String::from_utf8_lossy(&help.stdout);
    assert!(help_text.contains("--read-only"));
    assert!(help_text.contains("--client-assistant"));

    let ver = Command::new(bin).arg("--version").output().unwrap();
    assert!(ver.status.success());
    assert!(String::from_utf8_lossy(&ver.stdout).contains("yggdrasill-mcp"));

    let dir = TempDir::new("mcp-test");
    let app_data = dir.path().join("app_data");
    let project = dir.path().join("book");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(&project).unwrap();
    save_instructions(
        app_data.to_str().unwrap(),
        "global",
        None,
        "全局写作约束：语言克制。\n",
    )
    .unwrap();

    // 1. 无 --project 延迟绑定 + Content-Length 帧兼容 + ygg_init + ygg_check
    let mut child = Command::new(bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    let init_req = serde_json::to_vec(&json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } }
    }))
    .unwrap();
    write!(stdin, "Content-Length: {}\r\n\r\n", init_req.len()).unwrap();
    stdin.write_all(&init_req).unwrap();
    stdin.flush().unwrap();

    let mut header = String::new();
    stdout.read_line(&mut header).unwrap();
    assert!(header.to_ascii_lowercase().starts_with("content-length:"));
    let len: usize = header.split_once(':').unwrap().1.trim().parse().unwrap();
    let mut sep = String::new();
    stdout.read_line(&mut sep).unwrap();
    let mut body = vec![0u8; len];
    stdout.read_exact(&mut body).unwrap();
    let init_resp: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(init_resp["result"]["serverInfo"]["name"], "yggdrasill-mcp");

    send_mcp_line(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
    );
    let tools_resp = read_mcp_line(&mut stdout);
    let tool_names: Vec<&str> = tools_resp["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(tool_names.len(), 44);
    assert!(tool_names.contains(&"list_files"));
    assert!(tool_names.contains(&"search_files"));
    assert!(tool_names.contains(&"read_file"));
    assert!(!tool_names.contains(&"write_file"));
    assert!(!tool_names.contains(&"edit_file"));
    assert!(!tool_names.contains(&"delete_file"));
    assert!(tool_names.contains(&"ygg_check"));
    assert!(tool_names.contains(&"ygg_norms_save"));
    assert!(tool_names.contains(&"ygg_map_validate_svg"));

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "ygg_init",
                "arguments": {
                    "project_dir": project.to_string_lossy(),
                    "title": "MCP 测试卷"
                }
            }
        }),
    );
    let init_world_resp = read_mcp_line(&mut stdout);
    assert_eq!(init_world_resp["result"]["isError"], false);

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "ygg_check",
                "arguments": { "project_dir": project.to_string_lossy() }
            }
        }),
    );
    let check_resp = read_mcp_line(&mut stdout);
    assert_eq!(check_resp["result"]["isError"], false);
    assert_eq!(
        check_resp["result"]["structuredContent"]["summary"]["错误"].as_u64(),
        Some(0),
        "初始化作品检查应为 0 错误：{check_resp}"
    );

    send_mcp_line(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 5, "method": "resources/list" }),
    );
    let res_list = read_mcp_line(&mut stdout);
    let uris: Vec<&str> = res_list["result"]["resources"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["uri"].as_str().unwrap())
        .collect();
    assert_eq!(
        uris,
        vec![
            "yggdrasill://guide",
            "yggdrasill://instructions",
            "yggdrasill://skills/catalog",
        ]
    );

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "resources/read",
            "params": { "uri": "yggdrasill://skills/catalog" }
        }),
    );
    let catalog_resp = read_mcp_line(&mut stdout);
    let catalog_json: Value = serde_json::from_str(
        catalog_resp["result"]["contents"][0]["text"]
            .as_str()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(catalog_json["skills"].as_array().unwrap().len(), 16);
    let first_skill_id = catalog_json["skills"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {
                "name": "load_skill",
                "arguments": { "skill_id": first_skill_id }
            }
        }),
    );
    let skill_resp = read_mcp_line(&mut stdout);
    assert_eq!(skill_resp["result"]["isError"], false);
    assert!(!skill_resp["result"]["structuredContent"]["content"]
        .as_str()
        .unwrap_or("")
        .is_empty());

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": {
                "name": "ygg_map_validate_svg",
                "arguments": {
                    "svg_content": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\"><rect width=\"10\" height=\"10\"/></svg>"
                }
            }
        }),
    );
    let svg_ok = read_mcp_line(&mut stdout);
    assert_eq!(svg_ok["result"]["isError"], false);
    assert_eq!(svg_ok["result"]["structuredContent"]["ok"], true);

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "tools/call",
            "params": {
                "name": "ygg_map_validate_svg",
                "arguments": {
                    "svg_content": "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"
                }
            }
        }),
    );
    let svg_bad = read_mcp_line(&mut stdout);
    assert_eq!(svg_bad["result"]["structuredContent"]["ok"], false);

    // 默认服务端 guide 资源包含主角与扮演准则红线，且 ygg_check 返回创作防呆提示
    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "resources/read",
            "params": { "uri": "yggdrasill://guide" }
        }),
    );
    let default_guide_res = read_mcp_line(&mut stdout);
    let default_guide_text = default_guide_res["result"]["contents"][0]["text"]
        .as_str()
        .unwrap();
    assert!(default_guide_text.contains("具名主角必须建在 `worldbook/characters/{id}/`"));
    assert!(
        default_guide_text.contains("`roleplay-rules/` / `扮演准则/` 只放全局文风与通用叙事纪律")
    );

    let guideline_file = project.join("worldbook/roleplay-rules/主角人设.txt");
    fs::create_dir_all(guideline_file.parent().unwrap()).unwrap();
    fs::write(&guideline_file, "核心设定: 年轻旅人。\n").unwrap();
    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "ygg_check",
                "arguments": { "project_dir": project.to_string_lossy() }
            }
        }),
    );
    let hint_check_resp = read_mcp_line(&mut stdout);
    assert_eq!(hint_check_resp["result"]["isError"], false);
    assert_eq!(
        hint_check_resp["result"]["structuredContent"]["summary"]["错误"].as_u64(),
        Some(0),
        "防呆提示不得阻断检查：{hint_check_resp}"
    );
    let hints = hint_check_resp["result"]["structuredContent"]["hints"]
        .as_array()
        .expect("hints 须为数组");
    assert!(
        hints.iter().any(|h| h["规则"] == "扮演准则.疑似人设或开局"
            && h["文件"] == "roleplay-rules/主角人设.txt"),
        "ygg_check 应返回 扮演准则.疑似人设或开局：{hint_check_resp}"
    );
    assert_eq!(
        hint_check_resp["result"]["structuredContent"]["summary"]["提示"].as_u64(),
        Some(hints.len() as u64)
    );
    fs::remove_file(&guideline_file).unwrap();

    drop(stdin);
    assert!(child.wait().unwrap().success());

    // 2. 绑定 --project 与 --app-data-dir：验证 ygg_norms_save 与合并指令资源
    fs::write(project.join("AGENTS.md"), "作品指令：保持史传笔法。\n").unwrap();
    let mut rw_child = Command::new(bin)
        .args([
            "--project",
            project.to_str().unwrap(),
            "--app-data-dir",
            app_data.to_str().unwrap(),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut rw_in = rw_child.stdin.take().unwrap();
    let mut rw_out = BufReader::new(rw_child.stdout.take().unwrap());

    send_mcp_line(
        &mut rw_in,
        &json!({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "resources/read",
            "params": { "uri": "yggdrasill://instructions" }
        }),
    );
    let instr = read_mcp_line(&mut rw_out);
    let instr_text = instr["result"]["contents"][0]["text"].as_str().unwrap();
    assert!(instr_text.contains("全局写作约束"));
    assert!(instr_text.contains("保持史传笔法"));

    send_mcp_line(
        &mut rw_in,
        &json!({
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "ygg_norms_save",
                "arguments": {
                    "category": "文风",
                    "name": "清冷白描",
                    "body": "多用短句，少堆修饰。"
                }
            }
        }),
    );
    let save_resp = read_mcp_line(&mut rw_out);
    assert_eq!(save_resp["result"]["isError"], false);
    assert!(project.join("guidelines/styles/清冷白描.md").is_file());
    assert!(!app_data.join("norms/styles/清冷白描.md").exists());

    drop(rw_in);
    assert!(rw_child.wait().unwrap().success());

    // 3. --read-only 隐藏全部 17 个写工具并拒收调用
    let mut ro_child = Command::new(bin)
        .args(["--project", project.to_str().unwrap(), "--read-only"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut ro_in = ro_child.stdin.take().unwrap();
    let mut ro_out = BufReader::new(ro_child.stdout.take().unwrap());

    send_mcp_line(
        &mut ro_in,
        &json!({ "jsonrpc": "2.0", "id": 20, "method": "tools/list" }),
    );
    let ro_tools = read_mcp_line(&mut ro_out);
    let ro_names: Vec<&str> = ro_tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(ro_names.len(), 27);
    assert!(ro_names.contains(&"list_files"));
    assert!(ro_names.contains(&"search_files"));
    assert!(ro_names.contains(&"read_file"));
    assert!(!ro_names.contains(&"ygg_norms_save"));
    assert!(!ro_names.contains(&"ygg_format"));
    assert!(!ro_names.contains(&"ygg_init"));

    send_mcp_line(
        &mut ro_in,
        &json!({
            "jsonrpc": "2.0",
            "id": 21,
            "method": "tools/call",
            "params": {
                "name": "ygg_norms_save",
                "arguments": {
                    "category": "文风",
                    "name": "不应落盘",
                    "body": "只读拦截测试"
                }
            }
        }),
    );
    let denied = read_mcp_line(&mut ro_out);
    assert_eq!(denied["error"]["code"], -32602);
    assert!(!project.join("规范/文风/不应落盘.md").exists());

    drop(ro_in);
    assert!(ro_child.wait().unwrap().success());

    // 4. 随包路径解析与外部 MCP 客户端配置 JSON
    let resolved = resolve_bundled_mcp_binary_from(Some(Path::new(bin)), None);
    assert_eq!(resolved.as_deref(), Some(Path::new(bin)));
    let snippet =
        format_mcp_client_config_json(Path::new(bin), Some(&project), Some(&app_data), true);
    let parsed: Value = serde_json::from_str(&snippet).unwrap();
    assert_eq!(parsed["mcpServers"]["yggdrasill"]["command"], bin);
    assert!(parsed["mcpServers"]["yggdrasill"]["args"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "--read-only"));
    assert!(!parsed["mcpServers"]["yggdrasill"]["args"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "--client-assistant"));

    // 5. --client-assistant 模式（含与不含 --read-only 及 --app-data-dir）
    for (extra_args, expected_count) in [
        (
            vec![
                "--project",
                project.to_str().unwrap(),
                "--app-data-dir",
                app_data.to_str().unwrap(),
                "--client-assistant",
            ],
            35usize,
        ),
        (
            vec![
                "--project",
                project.to_str().unwrap(),
                "--read-only",
                "--client-assistant",
            ],
            24usize,
        ),
    ] {
        let mut ca_child = Command::new(bin)
            .args(extra_args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut ca_in = ca_child.stdin.take().unwrap();
        let mut ca_out = BufReader::new(ca_child.stdout.take().unwrap());

        send_mcp_line(
            &mut ca_in,
            &json!({ "jsonrpc": "2.0", "id": 30, "method": "tools/list" }),
        );
        let ca_tools = read_mcp_line(&mut ca_out);
        let ca_names: Vec<&str> = ca_tools["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(ca_names.len(), expected_count);
        assert!(!ca_names.iter().any(|n| n.starts_with("ygg_play_")));

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 31,
                "method": "tools/call",
                "params": { "name": "ygg_play_init_sandbox", "arguments": {} }
            }),
        );
        let play_err = read_mcp_line(&mut ca_out);
        assert_eq!(play_err["result"]["isError"], true);
        assert!(play_err["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or("")
            .contains("扮演"));

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 32,
                "method": "tools/call",
                "params": { "name": "ygg_play_status", "arguments": {} }
            }),
        );
        let play_status_err = read_mcp_line(&mut ca_out);
        assert_eq!(play_status_err["result"]["isError"], true);
        assert!(play_status_err["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or("")
            .contains("扮演"));

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 33,
                "method": "tools/call",
                "params": { "name": "ygg_skills_list", "arguments": {} }
            }),
        );
        let skills_resp = read_mcp_line(&mut ca_out);
        assert_eq!(skills_resp["result"]["isError"], false);
        let skills_sc = &skills_resp["result"]["structuredContent"];
        assert_eq!(skills_sc["skills"].as_array().unwrap().len(), 15);
        assert_eq!(skills_sc["categories"].as_array().unwrap().len(), 3);
        assert!(!skills_sc["skills"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["id"] == "ygg-play"));
        assert!(!skills_sc["categories"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["id"] == "play"));

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 34,
                "method": "resources/read",
                "params": { "uri": "yggdrasill://skills/catalog" }
            }),
        );
        let cat_res = read_mcp_line(&mut ca_out);
        let cat_val: Value =
            serde_json::from_str(cat_res["result"]["contents"][0]["text"].as_str().unwrap())
                .unwrap();
        assert_eq!(cat_val["skills"].as_array().unwrap().len(), 15);
        assert_eq!(cat_val["categories"].as_array().unwrap().len(), 3);

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 35,
                "method": "tools/call",
                "params": {
                    "name": "load_skill",
                    "arguments": { "skill_id": "ygg-play" }
                }
            }),
        );
        let load_play_err = read_mcp_line(&mut ca_out);
        assert_eq!(load_play_err["result"]["isError"], true);
        assert!(load_play_err["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or("")
            .contains("扮演"));

        send_mcp_line(
            &mut ca_in,
            &json!({
                "jsonrpc": "2.0",
                "id": 36,
                "method": "resources/read",
                "params": { "uri": "yggdrasill://guide" }
            }),
        );
        let guide_res = read_mcp_line(&mut ca_out);
        let guide_text = guide_res["result"]["contents"][0]["text"].as_str().unwrap();
        assert!(guide_text.contains("客户端宿主职责边界"));
        assert!(guide_text.contains("saves/"));
        assert!(guide_text.contains("具名主角必须建在 `worldbook/characters/{id}/`"));
        assert!(guide_text.contains("`roleplay-rules/` / `扮演准则/` 只放全局文风与通用叙事纪律"));
        assert!(!guide_text.contains("ygg_play_init_sandbox"));

        drop(ca_in);
        assert!(ca_child.wait().unwrap().success());
    }
}

#[test]
fn test_directory_turn_snapshot_captures_and_rollbacks_external_disk_edits() {
    let dir = TempDir::new("dir-snapshot");
    let app_data = dir.path().join("app_data");
    let project_root = dir.path().join("work");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(project_root.join("世界书/角色")).unwrap();
    fs::create_dir_all(project_root.join("世界书/地点")).unwrap();
    fs::create_dir_all(project_root.join("外观")).unwrap();
    fs::create_dir_all(project_root.join(".git")).unwrap();

    let caocao_before = b"name: CaoCao\ntitle: Chengxiang\n".to_vec();
    let luoyang_before = b"name: Luoyang\nregion: Sili\n".to_vec();
    let cover_before = vec![0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
    fs::write(project_root.join("世界书/角色/曹操.txt"), &caocao_before).unwrap();
    fs::write(project_root.join("世界书/地点/洛阳.txt"), &luoyang_before).unwrap();
    fs::write(project_root.join("外观/封面.png"), &cover_before).unwrap();
    fs::write(project_root.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    fs::write(project_root.join(".bundled_manifest.json"), "{\"v\":1}\n").unwrap();

    let target = AgentProjectTarget::LocalDirectory {
        root_path: project_root.to_string_lossy().into_owned(),
    };
    let project = SnapshotProject::open(app_data.to_str().unwrap(), &target).unwrap();

    // 无变更轮次不产生快照
    let noop = DirectoryTurnSnapshot::capture_before(&project).unwrap();
    assert!(noop
        .capture_after_and_commit(&project, "空轮次".into())
        .unwrap()
        .is_none());

    // 模拟外部 CLI 直接改盘：修改、删除、新建深层文件、新建空目录、修改元数据
    let before = DirectoryTurnSnapshot::capture_before(&project).unwrap();
    fs::write(
        project_root.join("世界书/角色/曹操.txt"),
        b"name: CaoCao\ntitle: WeiWang\nline3: added\n",
    )
    .unwrap();
    fs::remove_file(project_root.join("世界书/地点/洛阳.txt")).unwrap();
    fs::create_dir_all(project_root.join("世界书/新建目录/子目录")).unwrap();
    fs::write(
        project_root.join("世界书/新建目录/子目录/新人物.txt"),
        "name: GuoJia\n",
    )
    .unwrap();
    fs::create_dir_all(project_root.join("世界书/新建空目录")).unwrap();
    fs::create_dir_all(project_root.join("地图")).unwrap();
    fs::write(project_root.join("地图/测试.png"), [10u8, 20, 30]).unwrap();
    fs::write(project_root.join(".bundled_manifest.json"), "{\"v\":2}\n").unwrap();

    let summary = before
        .capture_after_and_commit(&project, "外部 CLI 改动".into())
        .unwrap()
        .expect("应产出轮次快照摘要");

    let by_path: BTreeMap<_, _> = summary.files.iter().map(|f| (f.path.as_str(), f)).collect();
    assert_eq!(
        by_path["世界书/角色/曹操.txt"].kind,
        AgentFileChangeKind::Modified
    );
    assert!(by_path["世界书/角色/曹操.txt"].lines_added >= 1);
    assert!(by_path["世界书/角色/曹操.txt"].lines_removed >= 1);
    assert_eq!(
        by_path["世界书/地点/洛阳.txt"].kind,
        AgentFileChangeKind::Deleted
    );
    assert_eq!(
        by_path["世界书/新建目录/子目录/新人物.txt"].kind,
        AgentFileChangeKind::Created
    );
    assert_eq!(by_path["地图/测试.png"].kind, AgentFileChangeKind::Created);
    assert!(!by_path.contains_key(".bundled_manifest.json"));
    assert!(!by_path.contains_key(".git/HEAD"));

    assert_eq!(
        list_turn_snapshots(app_data.to_str().unwrap(), &target)
            .unwrap()
            .len(),
        1
    );

    let rolled =
        rollback_turn_snapshot(app_data.to_str().unwrap(), &target, &summary.snapshot_id).unwrap();
    assert!(rolled.rolled_back);

    assert_eq!(
        fs::read(project_root.join("世界书/角色/曹操.txt")).unwrap(),
        caocao_before
    );
    assert_eq!(
        fs::read(project_root.join("世界书/地点/洛阳.txt")).unwrap(),
        luoyang_before
    );
    assert_eq!(
        fs::read(project_root.join("外观/封面.png")).unwrap(),
        cover_before
    );
    assert!(!project_root.join("世界书/新建目录").exists());
    assert!(!project_root.join("世界书/新建空目录").exists());
    assert!(!project_root.join("地图/测试.png").exists());
}

#[tokio::test]
async fn test_llm_ygg_cli_isolated_generation_for_acp_codex_and_cancel() {
    let dir = TempDir::new("ygg-cli-llm");
    let app_data = dir.path().join("app_data");
    let fake_project = dir.path().join("secret_project");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(&fake_project).unwrap();

    // 1. Mock ACP via ygg-cli://primary (app_data_dir/cli_agents.json)
    let acp_audit = dir.path().join("llm-acp.audit.jsonl");
    let acp_bin = write_wrapper_script(dir.path(), "llm-acp", &mock_acp_script(), &acp_audit, &[]);
    let cfg = CliAgentsConfig {
        primary_backend: "cli".into(),
        bookkeeper_backend: "api".into(),
        permission_mode: PermissionMode::AutoApprove, // ygg-cli:// 必须强制降级为 ReadOnly 拒批
        primary_cli: CliAgentProfile {
            preset_id: CUSTOM_PRESET_ID.into(),
            adapter: CliAdapter::Acp,
            command: acp_bin.to_string_lossy().into_owned(),
            args: vec![],
            ..CliAgentProfile::default_primary()
        },
        bookkeeper_cli: CliAgentProfile::default_bookkeeper(),
    };
    save_cli_agents_config(app_data.to_str().unwrap(), &cfg).unwrap();

    let mut events = Vec::new();
    stream_chat_completion(
        LlmStreamRequest {
            request_id: "cli-acp-1".into(),
            endpoint_url: "ygg-cli://primary".into(),
            api_key: String::new(),
            model: "mock-a".into(),
            messages: vec![LlmMessage {
                role: "user".into(),
                content: "返回测试 JSON".into(),
            }],
            temperature: None,
            max_tokens: None,
            reasoning_effort: None,
            response_mode: LlmResponseMode::PromptJson,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![(
                "x-ygg-app-data-dir".into(),
                app_data.to_string_lossy().into_owned(),
            )],
        },
        |ev| {
            events.push(ev);
            Ok(())
        },
    )
    .await
    .unwrap();

    assert!(events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::ReasoningDelta && e.delta == "思考过程"));
    assert!(events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::Delta && e.delta == "{\"ok\":true}"));
    assert_eq!(
        events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Done)
    );

    let acp_lines = read_audit_lines(&acp_audit);
    let new_ev = acp_lines.iter().find(|e| e["type"] == "new").unwrap();
    let iso_cwd = PathBuf::from(new_ev["cwd"].as_str().unwrap());
    assert_ne!(iso_cwd, fake_project);
    assert!(!iso_cwd.exists(), "隔离临时目录应在完成后清理");
    assert_eq!(new_ev["mcpServers"].as_array().unwrap().len(), 0);
    assert!(acp_lines.iter().any(|e| {
        e["type"] == "perm_result" && e["result"]["outcome"]["optionId"] == "reject_once_id"
    }));
    let prompt_ev = acp_lines.iter().find(|e| e["type"] == "prompt").unwrap();
    assert!(prompt_ev["text"].as_str().unwrap().contains("JSON 对象"));

    // 2. Mock Codex via x-ygg-cli-profile-json
    let codex_audit = dir.path().join("llm-codex.audit.jsonl");
    let codex_bin = write_wrapper_script(
        dir.path(),
        "llm-codex",
        &mock_codex_script(),
        &codex_audit,
        &[],
    );
    let codex_profile = CliAgentProfile {
        preset_id: CUSTOM_PRESET_ID.into(),
        adapter: CliAdapter::Codex,
        command: codex_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let mut codex_events = Vec::new();
    stream_chat_completion(
        LlmStreamRequest {
            request_id: "cli-codex-1".into(),
            endpoint_url: "ygg-cli://bookkeeper".into(),
            api_key: String::new(),
            model: "codex-m2".into(),
            messages: vec![LlmMessage {
                role: "user".into(),
                content: "Codex 测试".into(),
            }],
            temperature: None,
            max_tokens: None,
            reasoning_effort: Some("high".into()),
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![(
                "x-ygg-cli-profile-json".into(),
                serde_json::to_string(&codex_profile).unwrap(),
            )],
        },
        |ev| {
            codex_events.push(ev);
            Ok(())
        },
    )
    .await
    .unwrap();

    assert!(codex_events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::ReasoningDelta && e.delta == "推演中"));
    assert!(codex_events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::Delta && e.delta == "Codex回复"));
    assert_eq!(
        codex_events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Done)
    );

    let codex_lines = read_audit_lines(&codex_audit);
    let ts_ev = codex_lines
        .iter()
        .find(|e| e["type"] == "thread_start")
        .unwrap();
    assert_eq!(ts_ev["sandbox"], "read-only");
    assert_eq!(ts_ev["approvalPolicy"], "never");
    assert_eq!(ts_ev["config"]["mcp_servers"], json!({}));
    assert!(!PathBuf::from(ts_ev["cwd"].as_str().unwrap()).exists());
    let turn_ev = codex_lines
        .iter()
        .find(|e| e["type"] == "turn_start")
        .unwrap();
    assert_eq!(turn_ev["model"], "codex-m2");
    assert_eq!(turn_ev["effort"], "high");
    assert!(codex_lines
        .iter()
        .any(|e| e["type"] == "codex_perm" && e["result"]["decision"] == "decline"));

    // 3. Cancel in-flight ygg-cli:// stream
    let cancel_audit = dir.path().join("llm-cancel.audit.jsonl");
    let pid_file = dir.path().join("hang.pid");
    let hang_bin = write_wrapper_script(
        dir.path(),
        "llm-hang",
        &mock_acp_script(),
        &cancel_audit,
        &[
            ("MOCK_MODE", "hang"),
            ("MOCK_PID_FILE", pid_file.to_str().unwrap()),
        ],
    );
    let hang_profile = CliAgentProfile {
        preset_id: CUSTOM_PRESET_ID.into(),
        adapter: CliAdapter::Acp,
        command: hang_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let collected: Arc<Mutex<Vec<LlmStreamEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let collected_cb = collected.clone();
    let req_id = "cli-cancel-1".to_string();
    let req_id_cb = req_id.clone();

    stream_chat_completion(
        LlmStreamRequest {
            request_id: req_id,
            endpoint_url: "ygg-cli://primary".into(),
            api_key: String::new(),
            model: String::new(),
            messages: vec![LlmMessage {
                role: "user".into(),
                content: "挂起测试".into(),
            }],
            temperature: None,
            max_tokens: None,
            reasoning_effort: None,
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![(
                "x-ygg-cli-profile-json".into(),
                serde_json::to_string(&hang_profile).unwrap(),
            )],
        },
        move |ev| {
            let should_cancel = ev.kind == LlmStreamEventKind::Delta;
            collected_cb.lock().unwrap().push(ev);
            if should_cancel {
                assert!(cancel_request(&req_id_cb));
            }
            Ok(())
        },
    )
    .await
    .unwrap();

    let cancel_events = collected.lock().unwrap();
    assert!(cancel_events
        .iter()
        .any(|e| e.kind == LlmStreamEventKind::Delta && e.delta == "开始生成"));
    assert_eq!(
        cancel_events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Cancelled)
    );
    let cancel_lines = read_audit_lines(&cancel_audit);
    let cancel_new = cancel_lines.iter().find(|e| e["type"] == "new").unwrap();
    assert!(!PathBuf::from(cancel_new["cwd"].as_str().unwrap()).exists());

    #[cfg(unix)]
    if let Ok(pid_text) = fs::read_to_string(&pid_file) {
        if let Ok(pid) = pid_text.trim().parse::<i32>() {
            // SAFETY: signal 0 仅检测进程存活状态，不向进程发送实际信号。
            let alive = unsafe { libc::kill(pid, 0) == 0 };
            assert!(!alive, "取消后子进程 {pid} 应已被回收");
        }
    }
}

fn mock_acp_user_input_script() -> &'static str {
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
let lastPrompt = '';

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    audit({ type: 'init_caps', caps: msg.params.clientCapabilities });
    send({
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: 'mock-acp-ask', version: '1.0.0' },
        agentCapabilities: { loadSession: false, sessionCapabilities: { close: {} } },
      },
    });
  } else if (msg.method === 'session/new') {
    send({
      id: msg.id,
      result: {
        sessionId: 'ask-sess-1',
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: 'm1',
            options: [{ value: 'm1', name: 'M1' }, { value: 'm2', name: 'M2' }],
          },
        ],
      },
    });
  } else if (msg.method === 'session/set_config_option') {
    send({
      id: 'ctrl-ask',
      method: 'elicitation/create',
      params: {
        sessionId: 'ask-sess-1',
        mode: 'form',
        message: '控制切换期间提问',
        requestedSchema: {
          type: 'object',
          properties: { value: { type: 'string', enum: ['Approve', 'Deny'] } },
          required: ['value'],
        },
      },
    });
    setTimeout(() => send({ id: msg.id, result: {} }), 30);
  } else if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    lastPrompt = (msg.params.prompt && msg.params.prompt[0] && msg.params.prompt[0].text) || '';
    if (lastPrompt.includes('APPROVE_DENY_FORM')) {
      send({
        id: 'elicit-ad',
        method: 'elicitation/create',
        params: {
          sessionId: 'ask-sess-1',
          mode: 'form',
          message: '是否继续？',
          requestedSchema: {
            type: 'object',
            properties: {
              value: { type: 'string', enum: ['Approve', 'Deny'] },
            },
            required: ['value'],
          },
        },
      });
    } else if (lastPrompt.includes('MULTI_FIELD_FORM')) {
      send({
        id: 'elicit-multi',
        method: 'elicitation/create',
        params: {
          sessionId: 'ask-sess-1',
          message: '完善设置',
          requestedSchema: {
            type: 'object',
            properties: {
              q10: { type: 'string', format: 'password', title: '口令', default: 'leak-default' },
              q2: {
                type: 'string',
                title: '风格',
                oneOf: [
                  { const: 'terse', title: '冷峻', description: '短句白描' },
                  { const: 'warm', title: '温情' },
                ],
              },
              q3: {
                type: 'array',
                title: '元素',
                minItems: 1,
                maxItems: 2,
                items: { enum: ['rain', 'fog', 'wind'], enumNames: ['雨', '雾', '风'] },
              },
              q4: { type: 'boolean', title: '开启暗线', default: true },
              q5: { type: 'integer', title: '章数', default: 3 },
              q6: { type: 'number', title: '倍率', default: 1.5 },
            },
            required: ['q2', 'q3', 'q4', 'q5', 'q6', 'q10'],
          },
        },
      });
    } else if (lastPrompt.includes('PERM_CHOICE_WITH_REJECT')) {
      send({
        id: 'perm-choice-1',
        method: 'session/request_permission',
        params: {
          sessionId: 'ask-sess-1',
          toolCall: { toolCallId: 'tc-choice-1', title: '选择叙事分支' },
          options: [
            { optionId: 'opt_a', name: '走向灯塔', kind: 'allow_once' },
            { optionId: 'opt_b', name: '留在港口', kind: 'allow_once' },
            { optionId: 'opt_skip', name: '跳过', kind: 'reject_once' },
          ],
        },
      });
    } else if (lastPrompt.includes('PERM_CHOICE_NO_REJECT')) {
      send({
        id: 'perm-choice-2',
        method: 'session/request_permission',
        params: {
          sessionId: 'ask-sess-1',
          toolCall: {
            toolCallId: 'tc-choice-2',
            title: '确认策略',
            rawInput: { questions: [{ id: 'branch', header: '策略', question: '先做哪一步？' }] },
          },
          options: [
            { optionId: 'plan_first', name: '先写大纲', kind: 'allow_once' },
          ],
        },
      });
    } else if (lastPrompt.includes('REGULAR_TOOL_PERM')) {
      send({
        id: 'perm-tool-1',
        method: 'session/request_permission',
        params: {
          sessionId: 'ask-sess-1',
          toolCall: { toolCallId: 'tc-tool-1', title: '读取文件' },
          options: [
            { optionId: 'allow_1', name: '允许', kind: 'allow_once' },
            { optionId: 'reject_1', name: '拒绝', kind: 'reject_once' },
          ],
        },
      });
    }
  } else if (msg.method === 'session/cancel') {
    audit({ type: 'cancel_received' });
    if (pendingPromptId !== null) {
      send({ id: pendingPromptId, result: { stopReason: 'cancelled' } });
      pendingPromptId = null;
    }
  } else if (msg.result) {
    audit({ type: 'reply', id: msg.id, result: msg.result });
    if (
      msg.id !== 'ctrl-ask' &&
      msg.result.action !== 'cancel' &&
      pendingPromptId !== null
    ) {
      send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
      pendingPromptId = null;
    }
  } else if (msg.method === 'session/close') {
    send({ id: msg.id, result: {} });
  }
});
"#
}

fn mock_codex_user_input_script() -> &'static str {
    r#"
const fs = require('fs');
const readline = require('readline');

const auditPath = process.env.MOCK_AUDIT_FILE || '';
function audit(obj) {
  if (auditPath) fs.appendFileSync(auditPath, JSON.stringify(obj) + '\n');
}
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let activeTurnId = null;
let turnSeq = 0;

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { userAgent: 'mock-codex-ask/1.0.0' } });
  } else if (msg.method === 'thread/start') {
    send({ id: msg.id, result: { thread: { id: 'codex-ask-thread' }, model: 'm1', reasoningEffort: 'low' } });
  } else if (msg.method === 'model/list') {
    send({ id: msg.id, result: { data: [] } });
  } else if (msg.method === 'turn/start') {
    turnSeq += 1;
    activeTurnId = 'codex-turn-' + turnSeq;
    const text = (msg.params.input && msg.params.input[0] && msg.params.input[0].text) || '';
    send({ id: msg.id, result: { turn: { id: activeTurnId } } });
    send({ method: 'turn/started', params: { threadId: 'codex-ask-thread', turn: { id: activeTurnId } } });
    if (text.includes('REQUEST_USER_INPUT')) {
      send({
        id: 'codex-ask-' + turnSeq,
        method: 'item/tool/requestUserInput',
        params: {
          threadId: 'codex-ask-thread',
          turnId: activeTurnId,
          itemId: 'ask-item-' + turnSeq,
          questions: [
            {
              id: 'tone',
              header: '语气',
              question: '偏哪种语气？',
              isOther: true,
              options: [
                { label: '克制', description: '留白' },
                { label: '明快' },
              ],
            },
            {
              id: 'token',
              header: '口令',
              question: '输入口令',
              isSecret: true,
            },
          ],
        },
      });
    } else if (text.includes('MCP_ELICIT_NULL_TURN')) {
      send({
        id: 'codex-elicit-null',
        method: 'mcpServer/elicitation/request',
        params: {
          threadId: 'codex-ask-thread',
          turnId: null,
          message: '补充参数',
          requestedSchema: {
            type: 'object',
            properties: {
              chapter: { type: 'integer', title: '章节号' },
            },
            required: ['chapter'],
          },
        },
      });
    }
  } else if (msg.result) {
    audit({ type: 'reply', id: msg.id, result: msg.result });
    send({
      method: 'turn/completed',
      params: { threadId: 'codex-ask-thread', turn: { id: activeTurnId, status: 'completed' } },
    });
  }
});
"#
}

#[tokio::test]
async fn test_user_input_auto_approve_readonly_immunity_timeout_pause_and_wire_formats() {
    let dir = TempDir::new("user-input-protocols");
    let acp_audit = dir.path().join("acp-ask.audit.jsonl");
    let acp_bin = write_wrapper_script(
        dir.path(),
        "mock-acp-ask",
        mock_acp_user_input_script(),
        &acp_audit,
        &[],
    );

    // 1. ACP in AutoApprove AND ReadOnly: Approve/Deny elicitation, multi-field validation,
    //    multi allow_once permission choice, rawInput.questions choice, regular tool approval,
    //    human wait timeout pause, and wait_response decline.
    for mode in [PermissionMode::AutoApprove, PermissionMode::ReadOnly] {
        let audit_path = dir.path().join(format!("acp-{mode:?}.audit.jsonl"));
        let bin = write_wrapper_script(
            dir.path(),
            &format!("acp-{mode:?}"),
            mock_acp_user_input_script(),
            &audit_path,
            &[],
        );
        let cfg = SessionConfig {
            adapter: CliAdapter::Acp,
            command: bin,
            args: vec![],
            cwd: dir.path().to_path_buf(),
            env: BTreeMap::new(),
            proxy: ProxyPolicy::Follow,
            permission_mode: mode,
            mcp: vec![],
        };
        let session = AgentRuntime::new()
            .with_timeouts(Timeouts {
                first_response: Duration::from_millis(120),
                turn: Duration::from_millis(160),
                ..Timeouts::default()
            })
            .start(cfg)
            .unwrap();

        // 非活跃控制期收到提问须安全拒单
        session.set_model("m2").unwrap();

        // Approve/Deny 表单绝不自动审批或自动拒单
        session
            .submit(TurnInput::from("APPROVE_DENY_FORM"))
            .unwrap();
        let req = loop {
            match session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .expect("应收到 UserInputRequested")
            {
                AgentEvent::UserInputRequested(req) => break req,
                AgentEvent::ApprovalRequested(appr) => {
                    panic!("elicitation/create 不得进入工具审批：{appr:?}");
                }
                _ => {}
            }
        };
        // 等待超过 first_response/turn 超时窗口，验证暂停计时生效
        std::thread::sleep(Duration::from_millis(260));
        session
            .respond_user_input(
                req.id,
                UserInputResponse::Submit(vec![UserInputAnswer {
                    field_id: "value".into(),
                    values: vec!["Approve".into()],
                    bool_value: None,
                }]),
            )
            .unwrap();
        loop {
            match session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                AgentEvent::TurnFinished { status, .. } => {
                    assert_eq!(status, TurnStatus::Completed);
                    break;
                }
                AgentEvent::Error(e) => panic!("等待期间不应超时或报错：{e}"),
                _ => {}
            }
        }

        // 多字段表单：自然序 q2 < q3 < ... < q10、密码清空默认、非法答案不消耗挂起请求
        session.submit(TurnInput::from("MULTI_FIELD_FORM")).unwrap();
        let req = loop {
            if let AgentEvent::UserInputRequested(req) = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                break req;
            }
        };
        let ids: Vec<&str> = req.fields.iter().map(|f| f.id.as_str()).collect();
        assert_eq!(ids, vec!["q2", "q3", "q4", "q5", "q6", "q10"]);
        let secret_field = req.fields.iter().find(|f| f.id == "q10").unwrap();
        assert!(secret_field.is_secret);
        assert!(secret_field.default_values.is_empty());
        assert_eq!(req.fields[0].kind, UserInputFieldKind::SingleSelect);
        assert_eq!(req.fields[1].kind, UserInputFieldKind::MultiSelect);

        // 缺少必填字段 -> InvalidInput 且不消耗挂起请求
        let err = session
            .respond_user_input(req.id, UserInputResponse::Submit(vec![]))
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidInput);
        // 合法提交
        session
            .respond_user_input(
                req.id,
                UserInputResponse::Submit(vec![
                    UserInputAnswer {
                        field_id: "q2".into(),
                        values: vec!["terse".into()],
                        bool_value: None,
                    },
                    UserInputAnswer {
                        field_id: "q3".into(),
                        values: vec!["rain".into(), "fog".into()],
                        bool_value: None,
                    },
                    UserInputAnswer {
                        field_id: "q4".into(),
                        values: vec![],
                        bool_value: Some(true),
                    },
                    UserInputAnswer {
                        field_id: "q5".into(),
                        values: vec!["7".into()],
                        bool_value: None,
                    },
                    UserInputAnswer {
                        field_id: "q6".into(),
                        values: vec!["2.5".into()],
                        bool_value: None,
                    },
                    UserInputAnswer {
                        field_id: "q10".into(),
                        values: vec!["secret-xyz".into()],
                        bool_value: None,
                    },
                ]),
            )
            .unwrap();
        loop {
            if let AgentEvent::TurnFinished { status, .. } = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                assert_eq!(status, TurnStatus::Completed);
                break;
            }
        }

        // 多 allow_once 选项 session/request_permission：跳过优先回 reject_once
        session
            .submit(TurnInput::from("PERM_CHOICE_WITH_REJECT"))
            .unwrap();
        let req = loop {
            match session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                AgentEvent::UserInputRequested(req) => break req,
                AgentEvent::ApprovalRequested(a) => {
                    panic!("多 allow_once 选择题不得进入工具审批：{a:?}");
                }
                _ => {}
            }
        };
        assert_eq!(req.fields[0].options.len(), 2);
        session
            .respond_user_input(req.id, UserInputResponse::Decline)
            .unwrap();
        loop {
            if let AgentEvent::TurnFinished { status, .. } = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                assert_eq!(status, TurnStatus::Completed);
                break;
            }
        }

        // rawInput.questions 非空数组无 reject 项：提交选 optionId
        session
            .submit(TurnInput::from("PERM_CHOICE_NO_REJECT"))
            .unwrap();
        let req = loop {
            if let AgentEvent::UserInputRequested(req) = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                break req;
            }
        };
        assert_eq!(req.fields[0].header.as_deref(), Some("策略"));
        assert_eq!(req.fields[0].label, "先做哪一步？");
        session
            .respond_user_input(
                req.id,
                UserInputResponse::Submit(vec![UserInputAnswer {
                    field_id: req.fields[0].id.clone(),
                    values: vec!["plan_first".into()],
                    bool_value: None,
                }]),
            )
            .unwrap();
        loop {
            if let AgentEvent::TurnFinished { status, .. } = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                assert_eq!(status, TurnStatus::Completed);
                break;
            }
        }

        // 常规单 allow_once 工具审批保持原行为（AutoApprove 自动放行，ReadOnly 自动拒绝）
        session
            .submit(TurnInput::from("REGULAR_TOOL_PERM"))
            .unwrap();
        loop {
            if let AgentEvent::TurnFinished { status, .. } = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                assert_eq!(status, TurnStatus::Completed);
                break;
            }
        }

        // 轮次取消时回复 action: "cancel"
        session
            .submit(TurnInput::from("APPROVE_DENY_FORM"))
            .unwrap();
        let turn_cancel_req = loop {
            if let AgentEvent::UserInputRequested(req) = session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                break req;
            }
        };
        session.cancel(turn_cancel_req.turn).unwrap();
        let mut saw_cancelled = false;
        loop {
            match session
                .events()
                .recv_timeout(Duration::from_secs(3))
                .unwrap()
            {
                AgentEvent::UserInputResolved {
                    id,
                    disposition: UserInputDisposition::Cancelled,
                } if id == turn_cancel_req.id => saw_cancelled = true,
                AgentEvent::TurnFinished { status, .. } => {
                    assert_eq!(status, TurnStatus::Cancelled);
                    break;
                }
                _ => {}
            }
        }
        assert!(saw_cancelled);
        session.close().unwrap();

        let lines = read_audit_lines(&audit_path);
        assert!(lines
            .iter()
            .any(|e| e["id"] == "ctrl-ask" && e["result"]["action"] == "decline"));
        assert!(lines.iter().any(|e| {
            e["id"] == "elicit-ad"
                && e["result"]["action"] == "accept"
                && e["result"]["content"]["value"] == "Approve"
        }));
        assert!(lines
            .iter()
            .any(|e| { e["id"] == "elicit-ad" && e["result"]["action"] == "cancel" }));
        assert!(lines.iter().any(|e| {
            e["id"] == "elicit-multi"
                && e["result"]["action"] == "accept"
                && e["result"]["content"]["q2"] == "terse"
                && e["result"]["content"]["q3"] == json!(["rain", "fog"])
                && e["result"]["content"]["q4"] == true
                && e["result"]["content"]["q5"] == 7
                && e["result"]["content"]["q6"] == 2.5
                && e["result"]["content"]["q10"] == "secret-xyz"
        }));
        assert!(lines.iter().any(|e| {
            e["id"] == "perm-choice-1"
                && e["result"]["outcome"] == json!({"outcome":"selected","optionId":"opt_skip"})
        }));
        assert!(lines.iter().any(|e| {
            e["id"] == "perm-choice-2"
                && e["result"]["outcome"] == json!({"outcome":"selected","optionId":"plan_first"})
        }));
        let expected_tool_perm = if mode == PermissionMode::AutoApprove {
            "allow_1"
        } else {
            "reject_1"
        };
        assert!(lines.iter().any(|e| {
            e["id"] == "perm-tool-1" && e["result"]["outcome"]["optionId"] == expected_tool_perm
        }));
    }

    // 2. Codex item/tool/requestUserInput & mcpServer/elicitation/request (turnId: null, omitted mode)
    let codex_audit = dir.path().join("codex-ask.audit.jsonl");
    let codex_bin = write_wrapper_script(
        dir.path(),
        "mock-codex-ask",
        mock_codex_user_input_script(),
        &codex_audit,
        &[],
    );
    let codex_session = AgentRuntime::new()
        .start(SessionConfig {
            adapter: CliAdapter::Codex,
            command: codex_bin,
            args: vec![],
            cwd: dir.path().to_path_buf(),
            env: BTreeMap::new(),
            proxy: ProxyPolicy::Follow,
            permission_mode: PermissionMode::AutoApprove,
            mcp: vec![],
        })
        .unwrap();

    codex_session
        .submit(TurnInput::from("REQUEST_USER_INPUT"))
        .unwrap();
    let req = loop {
        if let AgentEvent::UserInputRequested(req) = codex_session
            .events()
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
        {
            break req;
        }
    };
    assert!(req.fields[0].allow_other);
    assert!(req.fields[1].is_secret);
    codex_session
        .respond_user_input(
            req.id,
            UserInputResponse::Submit(vec![
                UserInputAnswer {
                    field_id: "tone".into(),
                    values: vec!["自定义古意".into()],
                    bool_value: None,
                },
                UserInputAnswer {
                    field_id: "token".into(),
                    values: vec!["tok-123".into()],
                    bool_value: None,
                },
            ]),
        )
        .unwrap();
    loop {
        if let AgentEvent::TurnFinished { status, .. } = codex_session
            .events()
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
        {
            assert_eq!(status, TurnStatus::Completed);
            break;
        }
    }

    codex_session
        .submit(TurnInput::from("MCP_ELICIT_NULL_TURN"))
        .unwrap();
    let req = loop {
        if let AgentEvent::UserInputRequested(req) = codex_session
            .events()
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
        {
            break req;
        }
    };
    codex_session
        .respond_user_input(
            req.id,
            UserInputResponse::Submit(vec![UserInputAnswer {
                field_id: "chapter".into(),
                values: vec!["12".into()],
                bool_value: None,
            }]),
        )
        .unwrap();
    loop {
        if let AgentEvent::TurnFinished { status, .. } = codex_session
            .events()
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
        {
            assert_eq!(status, TurnStatus::Completed);
            break;
        }
    }
    codex_session.close().unwrap();

    let c_lines = read_audit_lines(&codex_audit);
    assert!(c_lines.iter().any(|e| {
        e["id"] == "codex-ask-1"
            && e["result"]["answers"]["tone"]["answers"] == json!(["自定义古意"])
            && e["result"]["answers"]["token"]["answers"] == json!(["tok-123"])
    }));
    assert!(c_lines.iter().any(|e| {
        e["id"] == "codex-elicit-null"
            && e["result"]["action"] == "accept"
            && e["result"]["content"]["chapter"] == 12
    }));

    // 3. ygg-cli:// llm_bridge 收到提问时立刻自动 Decline，绝不挂死
    let iso_profile = CliAgentProfile {
        preset_id: CUSTOM_PRESET_ID.into(),
        adapter: CliAdapter::Acp,
        command: acp_bin.to_string_lossy().into_owned(),
        args: vec![],
        ..CliAgentProfile::default_primary()
    };
    let mut iso_events = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(5),
        stream_chat_completion(
            LlmStreamRequest {
                request_id: "iso-auto-decline".into(),
                endpoint_url: "ygg-cli://primary".into(),
                api_key: String::new(),
                model: String::new(),
                messages: vec![LlmMessage {
                    role: "user".into(),
                    content: "APPROVE_DENY_FORM".into(),
                }],
                temperature: None,
                max_tokens: None,
                reasoning_effort: None,
                response_mode: LlmResponseMode::Text,
                json_schema_name: None,
                json_schema_json: None,
                extra_headers: vec![(
                    "x-ygg-cli-profile-json".into(),
                    serde_json::to_string(&iso_profile).unwrap(),
                )],
            },
            |ev| {
                iso_events.push(ev);
                Ok(())
            },
        ),
    )
    .await
    .expect("llm_bridge 收到提问不得挂死")
    .unwrap();
    assert_eq!(
        iso_events.last().map(|e| e.kind),
        Some(LlmStreamEventKind::Done)
    );
    let iso_lines = read_audit_lines(&acp_audit);
    assert!(iso_lines
        .iter()
        .any(|e| e["id"] == "elicit-ad" && e["result"]["action"] == "decline"));
}

#[test]
fn test_mcp_source_materials_readonly_tools_and_write_exclusion() {
    let bin = env!("CARGO_BIN_EXE_yggdrasill-mcp");
    let dir = TempDir::new("mcp-source-ro");
    let project = dir.path().join("book");
    fs::create_dir_all(project.join("来源资料")).unwrap();
    fs::create_dir_all(project.join("世界书/设定")).unwrap();
    fs::write(project.join("世界书/设定/纪年.yaml"), "前缀: 纪元\n").unwrap();

    let mut large_source = String::new();
    for idx in 1..=20000 {
        large_source.push_str(&format!("第{idx:05}行 海雾漫过旧码头。\n"));
    }
    large_source.push_str("卷末秘辛：钟楼长鸣。\n");
    assert!(large_source.len() > 512 * 1024);
    fs::write(project.join("来源资料/第一卷.txt"), &large_source).unwrap();

    let mut child = Command::new(bin)
        .args(["--project", project.to_str().unwrap()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {
                "name": "list_files",
                "arguments": { "prefix": "来源资料" }
            }
        }),
    );
    let list_resp = read_mcp_line(&mut stdout);
    assert_eq!(list_resp["result"]["isError"], false);
    assert_eq!(
        list_resp["result"]["structuredContent"]["files"],
        json!(["来源资料/第一卷.txt"])
    );

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "search_files",
                "arguments": { "query": "卷末秘辛", "prefix": "来源资料" }
            }
        }),
    );
    let search_resp = read_mcp_line(&mut stdout);
    assert_eq!(search_resp["result"]["isError"], false);
    assert_eq!(
        search_resp["result"]["structuredContent"]["matches"][0]["line"],
        20001
    );

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "read_file",
                "arguments": {
                    "path": "来源资料/第一卷.txt",
                    "start_line": 20001,
                    "end_line": 20001
                }
            }
        }),
    );
    let read_resp = read_mcp_line(&mut stdout);
    assert_eq!(read_resp["result"]["isError"], false);
    assert_eq!(
        read_resp["result"]["structuredContent"]["content"],
        "卷末秘辛：钟楼长鸣。\n"
    );

    // MCP 不暴露通用写工具，调用返回 -32601 未知工具
    for (idx, tool_name) in ["write_file", "edit_file", "delete_file"]
        .into_iter()
        .enumerate()
    {
        send_mcp_line(
            &mut stdin,
            &json!({
                "jsonrpc": "2.0",
                "id": 10 + idx,
                "method": "tools/call",
                "params": {
                    "name": tool_name,
                    "arguments": { "path": "来源资料/第一卷.txt" }
                }
            }),
        );
        let denied = read_mcp_line(&mut stdout);
        assert_eq!(denied["error"]["code"], -32601, "工具 {tool_name} 应被拒绝");
    }

    send_mcp_line(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 20,
            "method": "resources/read",
            "params": { "uri": "yggdrasill://guide" }
        }),
    );
    let guide_resp = read_mcp_line(&mut stdout);
    let guide_text = guide_resp["result"]["contents"][0]["text"]
        .as_str()
        .unwrap();
    assert!(guide_text.contains("来源资料/"));

    drop(stdin);
    assert!(child.wait().unwrap().success());
}

#[test]
fn test_mcp_and_agent_descriptions_are_pure_english() {
    fn has_cjk(s: &str) -> bool {
        s.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
    }

    fn check_descriptions(value: &Value, path: &str, count: &mut usize) {
        match value {
            Value::Object(map) => {
                for (k, v) in map {
                    let next = format!("{path}.{k}");
                    if k == "description" {
                        let text = v
                            .as_str()
                            .unwrap_or_else(|| panic!("{next} must be a string"));
                        assert!(!text.trim().is_empty(), "{next} must be non-empty");
                        assert!(!has_cjk(text), "{next} contains CJK characters: {text}");
                        *count += 1;
                    } else {
                        check_descriptions(v, &next, count);
                    }
                }
            }
            Value::Array(items) => {
                for (idx, item) in items.iter().enumerate() {
                    check_descriptions(item, &format!("{path}[{idx}]"), count);
                }
            }
            _ => {}
        }
    }

    let bin = env!("CARGO_BIN_EXE_yggdrasill-mcp");
    let mut child = Command::new(bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_mcp_line(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
    );
    let tools_resp = read_mcp_line(&mut stdout);
    let tools_arr = tools_resp["result"]["tools"].as_array().unwrap();
    assert!(!tools_arr.is_empty());

    send_mcp_line(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 2, "method": "resources/list" }),
    );
    let res_resp = read_mcp_line(&mut stdout);
    let res_arr = res_resp["result"]["resources"].as_array().unwrap();
    assert_eq!(res_arr.len(), 3);

    drop(stdin);
    assert!(child.wait().unwrap().success());

    let mut mcp_desc_count = 0usize;
    check_descriptions(&tools_resp["result"]["tools"], "tools", &mut mcp_desc_count);
    check_descriptions(
        &res_resp["result"]["resources"],
        "resources",
        &mut mcp_desc_count,
    );
    assert!(mcp_desc_count >= tools_arr.len() + res_arr.len());

    // Verify built-in agent tool definitions and parameter descriptions contain zero CJK
    let agent_src = include_str!("../src/agent/tools.rs");
    let start = agent_src
        .find("const TOOLS: &[Tool] = &[")
        .expect("TOOLS table not found");
    let end = agent_src[start..]
        .find("pub(super) fn native_definitions()")
        .expect("native_definitions not found");
    let section = &agent_src[start..start + end];
    for (idx, line) in section.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.contains("\"description\"") {
            assert!(
                !has_cjk(trimmed),
                "agent/tools.rs description line contains CJK (+{idx}): {trimmed}"
            );
        }
    }
    let tools_array_end = section.find("];").expect("TOOLS end not found");
    assert!(
        !has_cjk(&section[..tools_array_end]),
        "agent/tools.rs TOOLS array contains CJK characters"
    );
    assert!(
        !has_cjk(
            agent_src
                .lines()
                .find(|l| l.contains("schema[\"description\"]"))
                .unwrap_or("")
        ),
        "agent/tools.rs runtime description override contains CJK characters"
    );
}
