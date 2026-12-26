use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use super::environment::default_search_paths;
use super::model::{
    CliAdapter, McpServer, PermissionMode, ProxyEndpoint, ProxyMode, ProxyPolicy, SessionConfig,
};
use super::presets::{find_preset, resolve_executable_in, CUSTOM_PRESET_ID};
use crate::workspace::atomic_write_path_with_mode;

pub const CLI_AGENTS_FILE_NAME: &str = "cli_agents.json";

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct CliAgentProfile {
    #[serde(default)]
    pub preset_id: String,
    #[serde(default)]
    pub adapter: CliAdapter,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub thought_level: String,
    #[serde(default)]
    pub proxy_mode: ProxyMode,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub cached_models: Vec<String>,
    #[serde(default)]
    pub cached_thought_levels: Vec<String>,
}

impl CliAgentProfile {
    pub fn default_primary() -> Self {
        Self {
            preset_id: "agy".into(),
            adapter: CliAdapter::Acp,
            command: String::new(),
            args: Vec::new(),
            model: String::new(),
            thought_level: String::new(),
            proxy_mode: ProxyMode::Follow,
            proxy_url: String::new(),
            cached_models: Vec::new(),
            cached_thought_levels: Vec::new(),
        }
    }

    pub fn default_bookkeeper() -> Self {
        Self {
            preset_id: "omp".into(),
            adapter: CliAdapter::Acp,
            command: String::new(),
            args: Vec::new(),
            model: String::new(),
            thought_level: String::new(),
            proxy_mode: ProxyMode::Follow,
            proxy_url: String::new(),
            cached_models: Vec::new(),
            cached_thought_levels: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct CliAgentsConfig {
    #[serde(default = "default_backend")]
    pub primary_backend: String,
    #[serde(default = "default_backend")]
    pub bookkeeper_backend: String,
    #[serde(default)]
    pub permission_mode: PermissionMode,
    #[serde(default = "CliAgentProfile::default_primary")]
    pub primary_cli: CliAgentProfile,
    #[serde(default = "CliAgentProfile::default_bookkeeper")]
    pub bookkeeper_cli: CliAgentProfile,
}

fn default_backend() -> String {
    "api".into()
}

impl Default for CliAgentsConfig {
    fn default() -> Self {
        Self {
            primary_backend: default_backend(),
            bookkeeper_backend: default_backend(),
            permission_mode: PermissionMode::AutoApprove,
            primary_cli: CliAgentProfile::default_primary(),
            bookkeeper_cli: CliAgentProfile::default_bookkeeper(),
        }
    }
}

pub fn cli_agents_config_path(app_data_dir: &str) -> PathBuf {
    Path::new(app_data_dir).join(CLI_AGENTS_FILE_NAME)
}

/// 读取设备本地 `cli_agents.json`（完全独立于 `settings.json` 与 WebDAV 同步）。
pub fn load_cli_agents_config(app_data_dir: &str) -> Result<CliAgentsConfig, String> {
    if app_data_dir.trim().is_empty() {
        return Err("应用数据目录不能为空".into());
    }
    let path = cli_agents_config_path(app_data_dir);
    if !path.exists() {
        return Ok(CliAgentsConfig::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取 cli_agents.json 失败：{e}"))?;
    let cfg: CliAgentsConfig =
        serde_json::from_str(&raw).map_err(|e| format!("解析 cli_agents.json 失败：{e}"))?;
    validate_cli_agents_config(&cfg)?;
    Ok(cfg)
}

/// 校验并原子保存设备本地 `cli_agents.json`（不触碰 `settings.json` 与 `portable_settings_sha256`）。
pub fn save_cli_agents_config(app_data_dir: &str, config: &CliAgentsConfig) -> Result<(), String> {
    if app_data_dir.trim().is_empty() {
        return Err("应用数据目录不能为空".into());
    }
    validate_cli_agents_config(config)?;
    let path = cli_agents_config_path(app_data_dir);
    let text = serde_json::to_string_pretty(config)
        .map_err(|e| format!("序列化 cli_agents.json 失败：{e}"))?;
    atomic_write_path_with_mode(&path, format!("{text}\n").as_bytes(), true)
        .map_err(|e| format!("保存 cli_agents.json 失败：{e}"))
}

pub fn validate_cli_agents_config(config: &CliAgentsConfig) -> Result<(), String> {
    validate_backend("primary_backend", &config.primary_backend)?;
    validate_backend("bookkeeper_backend", &config.bookkeeper_backend)?;
    validate_profile("primary_cli", &config.primary_cli)?;
    validate_profile("bookkeeper_cli", &config.bookkeeper_cli)?;
    Ok(())
}

fn validate_backend(field: &str, value: &str) -> Result<(), String> {
    match value {
        "api" | "cli" => Ok(()),
        other => Err(format!(
            "无效的 {field}：{other}（仅允许 \"api\" 或 \"cli\"）"
        )),
    }
}

fn validate_profile(field: &str, profile: &CliAgentProfile) -> Result<(), String> {
    let preset = profile.preset_id.trim();
    if preset.is_empty() {
        return Err(format!("{field}.preset_id 不能为空"));
    }
    if preset != CUSTOM_PRESET_ID && find_preset(preset).is_none() {
        return Err(format!("未知的 CLI 预设：{preset}"));
    }
    if profile.command.contains('\0') || profile.command.contains(['\r', '\n']) {
        return Err(format!("{field}.command 包含非法控制字符"));
    }
    if preset == CUSTOM_PRESET_ID && profile.command.trim().is_empty() {
        return Err(format!("{field} 使用 custom 预设时 command 不能为空"));
    }
    if profile.args.iter().any(|arg| arg.contains('\0')) {
        return Err(format!("{field}.args 包含非法空字符"));
    }
    if profile.proxy_mode == ProxyMode::Custom {
        let url = profile.proxy_url.trim();
        if url.is_empty() {
            return Err(format!("{field} 使用自定义代理时 proxy_url 不能为空"));
        }
        if url.chars().any(char::is_control) {
            return Err(format!("{field}.proxy_url 包含非法控制字符"));
        }
        let lower = url.to_ascii_lowercase();
        let valid_scheme = ["http://", "https://", "socks5://", "socks5h://"]
            .iter()
            .any(|prefix| lower.starts_with(prefix));
        if !valid_scheme {
            return Err(format!(
                "{field}.proxy_url 须以 http://、https://、socks5:// 或 socks5h:// 开头"
            ));
        }
    }
    Ok(())
}

/// 将 `CliAgentProfile` 解析为可直接启动的 `SessionConfig`。
pub fn resolve_profile_session_config(
    profile: &CliAgentProfile,
    cwd: PathBuf,
    permission_mode: PermissionMode,
    mcp: Vec<McpServer>,
) -> Result<SessionConfig, String> {
    validate_profile("cli_profile", profile)?;
    if !cwd.is_dir() {
        return Err(format!("工作目录不存在或不是目录：{}", cwd.display()));
    }

    let preset = find_preset(&profile.preset_id);
    let raw_command = if !profile.command.trim().is_empty() {
        profile.command.trim()
    } else if let Some(preset) = preset {
        preset.binary_name
    } else {
        return Err("custom 预设缺少 command".into());
    };

    let search = default_search_paths(None);
    let pathext = std::env::var_os("PATHEXT");
    let executable = resolve_executable_in(raw_command, Some(&search), pathext.as_deref())?;

    let args: Vec<OsString> = if profile.command.trim().is_empty() && profile.args.is_empty() {
        preset
            .map(|p| p.suggested_args.iter().map(OsString::from).collect())
            .unwrap_or_default()
    } else {
        profile.args.iter().map(OsString::from).collect()
    };

    let proxy = match profile.proxy_mode {
        ProxyMode::Follow => ProxyPolicy::Follow,
        ProxyMode::Custom => ProxyPolicy::ForceProxy(ProxyEndpoint::new(profile.proxy_url.trim())),
        ProxyMode::Direct => ProxyPolicy::ForceDirect,
    };

    let mut env = BTreeMap::new();
    env.insert(OsString::from("PATH"), Some(search));

    Ok(SessionConfig {
        adapter: profile.adapter,
        command: PathBuf::from(executable),
        args,
        cwd,
        env,
        proxy,
        permission_mode,
        mcp,
    })
}
