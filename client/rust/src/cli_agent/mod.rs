pub mod config;
pub mod environment;
pub mod model;
pub mod presets;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(crate) mod llm_bridge;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod protocol;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod runtime;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod transport;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(crate) mod wire;

pub use config::{
    cli_agents_config_path, load_cli_agents_config, resolve_profile_session_config,
    save_cli_agents_config, validate_cli_agents_config, CliAgentProfile, CliAgentsConfig,
    CLI_AGENTS_FILE_NAME,
};
pub use environment::{
    build_environment, build_search_paths, default_search_paths, Environment, EnvironmentSummary,
};
pub use model::*;
pub use presets::{
    discover_cli_presets, discover_cli_presets_in, find_preset, resolve_executable_in,
    CliAgentPreset, DiscoveredCliAgent, CLI_AGENT_PRESETS, CUSTOM_PRESET_ID,
};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use runtime::{AgentRuntime, Clock, SessionControl, SessionHandle};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use transport::{ProcessTransport, Transport, TransportEvent, TransportFactory};

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Duration;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CliConnectionTestResult {
    pub ok: bool,
    pub elapsed_ms: u64,
    pub adapter: CliAdapter,
    pub server_name: Option<String>,
    pub server_version: Option<String>,
    pub models: Vec<ModelOption>,
    pub current_model_id: Option<String>,
    pub thought_levels: Vec<ThoughtLevelOption>,
    pub current_thought_level_id: Option<String>,
    pub error: Option<String>,
}

/// 按需启动目标 CLI 完成握手、读取 `SessionControls` 模型与思考档位后优雅关闭。
/// 仅用于用户显式点击“测试连接 / 刷新模型”，预设发现绝不调用本函数。
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn test_cli_connection(
    profile: &CliAgentProfile,
    cwd: Option<&Path>,
    timeout: Option<Duration>,
) -> CliConnectionTestResult {
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::{Instant, SystemTime, UNIX_EPOCH};

    static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

    let started = Instant::now();
    let fail = |msg: String| CliConnectionTestResult {
        ok: false,
        elapsed_ms: started.elapsed().as_millis() as u64,
        adapter: profile.adapter,
        server_name: None,
        server_version: None,
        models: Vec::new(),
        current_model_id: None,
        thought_levels: Vec::new(),
        current_thought_level_id: None,
        error: Some(msg),
    };

    let mut owned_temp: Option<std::path::PathBuf> = None;
    let effective_cwd = match cwd {
        Some(dir) => dir.to_path_buf(),
        None => {
            let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let dir = std::env::temp_dir()
                .join(format!("ygg-cli-test-{}-{seq}-{nanos}", std::process::id()));
            if let Err(e) = fs::create_dir_all(&dir) {
                return fail(format!("创建临时测试目录失败：{e}"));
            }
            owned_temp = Some(dir.clone());
            dir
        }
    };

    let cleanup_temp = |dir: Option<std::path::PathBuf>| {
        if let Some(dir) = dir {
            let _ = fs::remove_dir_all(dir);
        }
    };

    let config = match resolve_profile_session_config(
        profile,
        effective_cwd,
        PermissionMode::ReadOnly,
        Vec::new(),
    ) {
        Ok(cfg) => cfg,
        Err(e) => {
            cleanup_temp(owned_temp);
            return fail(e);
        }
    };

    let mut timeouts = Timeouts::default();
    if let Some(limit) = timeout {
        timeouts.handshake = limit;
        timeouts.opening = limit;
    }

    let runtime = AgentRuntime::new().with_timeouts(timeouts);
    let session = match runtime.start(config) {
        Ok(session) => session,
        Err(e) => {
            cleanup_temp(owned_temp);
            return fail(format!("CLI 握手失败：{e}"));
        }
    };

    // Codex app-server 在 `thread/start` 后异步发出 `model/list`，短暂等待其返回。
    let mut controls = session.controls();
    if profile.adapter == CliAdapter::Codex && controls.models.is_empty() {
        let wait_limit = timeout
            .map(|t| t.min(Duration::from_secs(2)))
            .unwrap_or_else(|| Duration::from_secs(2));
        let deadline = Instant::now() + wait_limit;
        while Instant::now() < deadline {
            let remain = deadline.saturating_duration_since(Instant::now());
            match session
                .events()
                .recv_timeout(remain.min(Duration::from_millis(50)))
            {
                Ok(AgentEvent::ControlsUpdated(next)) => {
                    controls = next;
                    if !controls.models.is_empty() {
                        break;
                    }
                }
                Ok(AgentEvent::Exited(_)) => break,
                Ok(_) => {}
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        if controls.models.is_empty() {
            controls = session.controls();
        }
    }

    let _ = session.close();
    cleanup_temp(owned_temp);

    CliConnectionTestResult {
        ok: true,
        elapsed_ms: started.elapsed().as_millis() as u64,
        adapter: profile.adapter,
        server_name: None,
        server_version: None,
        models: controls.models,
        current_model_id: controls.current_model_id,
        thought_levels: controls.thought_levels,
        current_thought_level_id: controls.current_thought_level_id,
        error: None,
    }
}

/// 移动端不支持本机 CLI 子进程运行时，仅提供清晰错误兜底确保全目标编译通过。
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn test_cli_connection(
    profile: &CliAgentProfile,
    _cwd: Option<&Path>,
    _timeout: Option<Duration>,
) -> CliConnectionTestResult {
    CliConnectionTestResult {
        ok: false,
        elapsed_ms: 0,
        adapter: profile.adapter,
        server_name: None,
        server_version: None,
        models: Vec::new(),
        current_model_id: None,
        thought_levels: Vec::new(),
        current_thought_level_id: None,
        error: Some("当前平台（移动端）不支持本机 CLI Agent".to_string()),
    }
}
