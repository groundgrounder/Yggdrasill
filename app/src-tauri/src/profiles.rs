use crate::error::AppError;
use crate::workspace::atomic_write_bytes;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::Path;

const LEGACY_BUILTIN_IDS: [&str; 3] = ["claude", "codex", "dsh"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TerminalProfile {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(default)]
    pub builtin: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnOptions {
    pub cols: Option<u16>,
    pub rows: Option<u16>,
    pub command: Option<String>,
    pub args: Option<Vec<String>>,
    pub cwd: Option<String>,
    pub profile_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedSpawnSpec {
    pub program: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    pub cwd: Option<String>,
}

pub fn default_profiles() -> Vec<TerminalProfile> {
    vec![TerminalProfile {
        id: "shell".to_string(),
        name: "Shell".to_string(),
        command: String::new(),
        args: Vec::new(),
        env: BTreeMap::new(),
        cwd: None,
        builtin: true,
    }]
}

fn is_legacy_builtin_id(id: &str) -> bool {
    LEGACY_BUILTIN_IDS.contains(&id)
}

pub fn is_valid_env_key(key: &str) -> bool {
    !key.trim().is_empty()
        && !key.contains('=')
        && !key.contains('\0')
        && !key.contains('\n')
        && !key.contains('\r')
}

/// 判定常见支持 `-l` 登录参数的 Unix Shell（按可执行文件 basename 判定）。
/// 纯 `/bin/sh` 或未知二进制返回 false，避免传入不支持的 `-l` 选项。
#[cfg(not(target_os = "windows"))]
pub fn shell_supports_login_flag(shell_path: &str) -> bool {
    let basename = Path::new(shell_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(shell_path)
        .trim_start_matches('-');
    matches!(basename, "zsh" | "bash" | "fish" | "ksh" | "tcsh" | "csh")
}

#[cfg(target_os = "windows")]
fn find_executable_in_path(exe_name: &str) -> Option<String> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(exe_name);
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().into_owned());
        }
    }
    None
}

#[cfg(target_os = "windows")]
pub(crate) fn default_shell_command() -> String {
    for candidate in ["pwsh.exe", "powershell.exe"] {
        if let Some(found) = find_executable_in_path(candidate) {
            return found;
        }
    }
    if let Ok(comspec) = std::env::var("COMSPEC") {
        let trimmed = comspec.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_file() {
            return trimmed.to_string();
        }
    }
    "cmd.exe".to_string()
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn default_shell_command() -> String {
    if let Ok(shell) = std::env::var("SHELL") {
        let trimmed = shell.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_file() {
            return trimmed.to_string();
        }
    }
    "/bin/sh".to_string()
}

pub fn load_profiles(app_data_dir: &Path) -> Vec<TerminalProfile> {
    let path = app_data_dir.join("terminal-profiles.json");
    let raw = match std::fs::read_to_string(&path) {
        Ok(s) => s,
        Err(_) => return default_profiles(),
    };
    let entries: Vec<serde_json::Value> = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return default_profiles(),
    };
    merge_with_builtins(
        entries
            .into_iter()
            .filter_map(|entry| serde_json::from_value(entry).ok())
            .collect(),
    )
}

fn normalize_optional_cwd(cwd: Option<String>) -> Option<String> {
    cwd.and_then(|raw| {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.contains('\0') {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn merge_with_builtins(input: Vec<TerminalProfile>) -> Vec<TerminalProfile> {
    let builtins = default_profiles();
    let builtin_ids: HashSet<String> = builtins.iter().map(|p| p.id.clone()).collect();
    let mut result = builtins;
    let mut seen: HashSet<String> = builtin_ids;

    for mut prof in input {
        let id = prof.id.trim().to_string();
        if id.is_empty()
            || seen.contains(&id)
            || id.contains('\0')
            || prof.name.contains('\0')
            || prof.command.contains('\0')
            || prof.args.iter().any(|arg| arg.contains('\0'))
        {
            continue;
        }
        // 旧版本自动写入的内置项（claude / codex / dsh）加载和保存时自动清理；
        // 用户自定义项（builtin == false）无论 id 为何均 100% 保留。
        if prof.builtin && is_legacy_builtin_id(&id) {
            continue;
        }
        prof.id = id.clone();
        prof.name = prof.name.trim().to_string();
        prof.command = prof.command.trim().to_string();
        prof.env = prof
            .env
            .into_iter()
            .filter_map(|(k, v)| {
                let key = k.trim().to_string();
                if is_valid_env_key(&key) && !v.contains('\0') {
                    Some((key, v))
                } else {
                    None
                }
            })
            .collect();
        prof.cwd = normalize_optional_cwd(prof.cwd);
        prof.builtin = false;
        if prof.name.is_empty() || prof.command.is_empty() {
            continue;
        }
        seen.insert(id);
        result.push(prof);
    }

    result
}

pub fn save_profiles(
    app_data_dir: &Path,
    profiles: Vec<TerminalProfile>,
) -> Result<Vec<TerminalProfile>, AppError> {
    for p in &profiles {
        if p.id.contains('\0') || p.name.contains('\0') || p.command.contains('\0') {
            return Err(AppError::bad_request(
                "终端配置档包含非法空字符",
                "profiles.invalid",
            ));
        }
        if p.args.iter().any(|a| a.contains('\0')) {
            return Err(AppError::bad_request(
                "终端配置档参数包含非法空字符",
                "profiles.invalid_arg",
            ));
        }
        for (k, v) in &p.env {
            if !is_valid_env_key(k) {
                return Err(AppError::bad_request(
                    format!("终端配置档环境变量键非法：{k:?}"),
                    "profiles.invalid_env_key",
                ));
            }
            if v.contains('\0') {
                return Err(AppError::bad_request(
                    format!("终端配置档环境变量「{k}」的值包含非法空字符"),
                    "profiles.invalid_env_value",
                ));
            }
        }
        if let Some(cwd) = &p.cwd {
            if cwd.contains('\0') {
                return Err(AppError::bad_request(
                    "终端配置档工作目录包含非法空字符",
                    "profiles.invalid_cwd",
                ));
            }
        }
    }

    let merged = merge_with_builtins(profiles);
    let path = app_data_dir.join("terminal-profiles.json");
    let payload = serde_json::to_string_pretty(&merged)
        .map_err(|e| AppError::internal(format!("序列化配置档失败：{e}"), "profiles.serialize"))?;
    atomic_write_bytes(&path, format!("{payload}\n").as_bytes())?;
    Ok(merged)
}

fn resolve_spawn_spec_with_shell(
    profiles: &[TerminalProfile],
    options: &PtySpawnOptions,
    default_shell: &str,
) -> Result<ResolvedSpawnSpec, AppError> {
    if let Some(cmd) = &options.command {
        let trimmed = cmd.trim();
        if trimmed.is_empty() || trimmed.contains('\0') {
            return Err(AppError::bad_request(
                "命令不能为空或含空字符",
                "pty.invalid_cmd",
            ));
        }
        let args = options.args.clone().unwrap_or_default();
        if args.iter().any(|a| a.contains('\0')) {
            return Err(AppError::bad_request(
                "命令参数包含非法空字符",
                "pty.invalid_arg",
            ));
        }
        return Ok(ResolvedSpawnSpec {
            program: trimmed.to_string(),
            args,
            env: BTreeMap::new(),
            cwd: None,
        });
    }

    let profile_id = options.profile_id.as_deref().unwrap_or("shell");
    let profile = profiles
        .iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| {
            AppError::not_found(
                format!("未知终端配置档：{profile_id}"),
                "pty.unknown_profile",
            )
        })?;

    let is_default_shell = profile.command.is_empty();
    let program = if is_default_shell {
        default_shell.to_string()
    } else {
        profile.command.clone()
    };

    let args = match &options.args {
        Some(extra) => {
            let mut combined = profile.args.clone();
            combined.extend(extra.iter().cloned());
            combined
        }
        None => profile.args.clone(),
    };

    // Unix 默认 Shell 且未额外覆盖参数时，对支持登录模式的 Shell 自动附带 `-l`
    #[cfg(not(target_os = "windows"))]
    let args = if is_default_shell && args.is_empty() && shell_supports_login_flag(&program) {
        vec!["-l".to_string()]
    } else {
        args
    };

    Ok(ResolvedSpawnSpec {
        program,
        args,
        env: profile.env.clone(),
        cwd: normalize_optional_cwd(profile.cwd.clone()),
    })
}

/// 纯 argv 与配置档元数据解析，绝不拼接 shell 字符串，避免命令注入风险。
pub fn resolve_spawn_spec(
    profiles: &[TerminalProfile],
    options: &PtySpawnOptions,
) -> Result<ResolvedSpawnSpec, AppError> {
    let default_shell = default_shell_command();
    resolve_spawn_spec_with_shell(profiles, options, &default_shell)
}

/// 纯 argv 解析，绝不拼接 shell 字符串，避免命令注入风险。
pub fn resolve_spawn_argv(
    profiles: &[TerminalProfile],
    options: &PtySpawnOptions,
) -> Result<(String, Vec<String>), AppError> {
    let spec = resolve_spawn_spec(profiles, options)?;
    Ok((spec.program, spec.args))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_profiles_retains_valid_entries_around_malformed_ones() {
        let dir = tempfile::TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("terminal-profiles.json"),
            r#"[
                {"id":"first","name":"First","command":"first"},
                {"id":"bad-type","name":"Bad","command":"ignored","args":42},
                {"id":"bad-value","name":"Bad","command":"ignored","args":["\u0000"]},
                null,
                {"id":"last","name":"Last","command":"last","args":["中文参数"]}
            ]"#,
        )
        .unwrap();
        let profiles = load_profiles(dir.path());
        let ids: Vec<_> = profiles.iter().map(|profile| profile.id.as_str()).collect();
        assert_eq!(ids, ["shell", "first", "last"]);
        assert!(profiles[1].args.is_empty());
        assert_eq!(profiles[2].args, ["中文参数"]);
    }
    use tempfile::TempDir;

    #[test]
    fn default_profiles_only_contains_shell() {
        let list = default_profiles();
        let ids: Vec<&str> = list.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["shell"]);
        assert_eq!(list.len(), 1);
        assert!(list[0].builtin);
        assert!(list[0].command.is_empty());
        assert!(list[0].args.is_empty());
        assert!(list[0].env.is_empty());
        assert!(list[0].cwd.is_none());
    }

    #[test]
    fn legacy_builtin_profiles_migrated_while_preserving_custom_profiles() {
        let dir = TempDir::new().expect("temp");
        let legacy_json = r#"[
  { "id": "shell", "name": "Shell", "command": "", "args": [], "builtin": true },
  { "id": "claude", "name": "Claude Code", "command": "claude", "args": [], "builtin": true },
  { "id": "codex", "name": "Codex", "command": "codex", "args": [], "builtin": true },
  { "id": "dsh", "name": "DSH", "command": "dsh", "args": [], "builtin": true },
  { "id": "my-agent", "name": "我的 Agent", "command": "my-cli", "args": ["--mode", "chat"], "builtin": false },
  { "id": "codex", "name": "用户同名自定义", "command": "/opt/homebrew/bin/codex", "args": ["--full-auto"], "builtin": false }
]"#;
        std::fs::write(dir.path().join("terminal-profiles.json"), legacy_json)
            .expect("write legacy");

        let loaded = load_profiles(dir.path());
        let ids: Vec<&str> = loaded.iter().map(|p| p.id.as_str()).collect();
        // 旧 builtin 的 claude / codex / dsh 已清理；用户自定义 my-agent 与 builtin=false 的自定义项 100% 保留
        assert_eq!(ids, vec!["shell", "my-agent", "codex"]);
        assert!(loaded[0].builtin);
        assert!(!loaded[1].builtin);
        assert_eq!(loaded[1].command, "my-cli");
        assert!(loaded[1].env.is_empty());
        assert!(loaded[1].cwd.is_none());
        assert!(!loaded[2].builtin);
        assert_eq!(loaded[2].name, "用户同名自定义");
        assert_eq!(loaded[2].command, "/opt/homebrew/bin/codex");

        // 传入含旧 builtin 项调用 save_profiles 同样自动清理
        let legacy_parsed: Vec<TerminalProfile> =
            serde_json::from_str(legacy_json).expect("parse legacy");
        let saved = save_profiles(dir.path(), legacy_parsed).expect("save migrated");
        let saved_ids: Vec<&str> = saved.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(saved_ids, vec!["shell", "my-agent", "codex"]);
    }

    #[test]
    fn custom_profiles_persist_env_cwd_and_validate_inputs() {
        let dir = TempDir::new().expect("temp");
        let mut env = BTreeMap::new();
        env.insert("FOO".to_string(), "bar=baz".to_string());
        env.insert("CUSTOM_FLAG".to_string(), "1".to_string());

        let custom = TerminalProfile {
            id: "custom-agent".to_string(),
            name: "Custom Agent".to_string(),
            command: "/bin/echo".to_string(),
            args: vec!["--flag".to_string(), "hello; rm -rf /".to_string()],
            env: env.clone(),
            cwd: Some("/tmp".to_string()),
            builtin: false,
        };
        let saved = save_profiles(dir.path(), vec![custom.clone()]).expect("save");
        assert_eq!(saved.len(), 2);
        assert_eq!(saved[1].id, "custom-agent");
        assert_eq!(saved[1].env, env);
        assert_eq!(saved[1].cwd.as_deref(), Some("/tmp"));
        assert!(!saved[1].builtin);

        let loaded = load_profiles(dir.path());
        assert_eq!(loaded, saved);

        // 编辑后保存往返一致
        let mut edited = loaded[1].clone();
        edited.name = "Updated Agent".to_string();
        edited.env.insert("FOO".to_string(), "updated".to_string());
        edited.cwd = None;
        let resaved = save_profiles(dir.path(), vec![loaded[0].clone(), edited]).expect("resave");
        assert_eq!(resaved.len(), 2);
        assert_eq!(resaved[1].name, "Updated Agent");
        assert_eq!(
            resaved[1].env.get("FOO").map(String::as_str),
            Some("updated")
        );
        assert!(resaved[1].cwd.is_none());

        // 安全 argv 解析保持原样参数数组，不经 shell 展开
        let spec = resolve_spawn_spec(
            &resaved,
            &PtySpawnOptions {
                profile_id: Some("custom-agent".to_string()),
                ..Default::default()
            },
        )
        .expect("resolve");
        assert_eq!(spec.program, "/bin/echo");
        assert_eq!(spec.args, vec!["--flag", "hello; rm -rf /"]);
        assert_eq!(spec.env.get("FOO").map(String::as_str), Some("updated"));

        // 校验非法 env key / env value / cwd
        let mut bad_key_env = BTreeMap::new();
        bad_key_env.insert("BAD=KEY".to_string(), "1".to_string());
        let bad_key = TerminalProfile {
            id: "bad1".to_string(),
            name: "Bad1".to_string(),
            command: "echo".to_string(),
            args: vec![],
            env: bad_key_env,
            cwd: None,
            builtin: false,
        };
        assert_eq!(
            save_profiles(dir.path(), vec![bad_key]).unwrap_err().code,
            "profiles.invalid_env_key"
        );

        let mut newline_key_env = BTreeMap::new();
        newline_key_env.insert("BAD\nKEY".to_string(), "1".to_string());
        let bad_nl = TerminalProfile {
            id: "bad2".to_string(),
            name: "Bad2".to_string(),
            command: "echo".to_string(),
            args: vec![],
            env: newline_key_env,
            cwd: None,
            builtin: false,
        };
        assert_eq!(
            save_profiles(dir.path(), vec![bad_nl]).unwrap_err().code,
            "profiles.invalid_env_key"
        );

        let mut bad_val_env = BTreeMap::new();
        bad_val_env.insert("GOOD_KEY".to_string(), "bad\0val".to_string());
        let bad_val = TerminalProfile {
            id: "bad3".to_string(),
            name: "Bad3".to_string(),
            command: "echo".to_string(),
            args: vec![],
            env: bad_val_env,
            cwd: None,
            builtin: false,
        };
        assert_eq!(
            save_profiles(dir.path(), vec![bad_val]).unwrap_err().code,
            "profiles.invalid_env_value"
        );

        let bad_cwd = TerminalProfile {
            id: "bad4".to_string(),
            name: "Bad4".to_string(),
            command: "echo".to_string(),
            args: vec![],
            env: BTreeMap::new(),
            cwd: Some("/tmp/\0evil".to_string()),
            builtin: false,
        };
        assert_eq!(
            save_profiles(dir.path(), vec![bad_cwd]).unwrap_err().code,
            "profiles.invalid_cwd"
        );
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn unix_default_shell_enables_login_flag_only_for_supported_shells() {
        let profiles = default_profiles();
        let default_opts = PtySpawnOptions {
            profile_id: Some("shell".to_string()),
            ..Default::default()
        };

        for shell in [
            "/bin/zsh",
            "/usr/bin/bash",
            "/opt/homebrew/bin/fish",
            "/bin/ksh",
            "/bin/tcsh",
            "/bin/csh",
        ] {
            assert!(shell_supports_login_flag(shell), "应支持 -l：{shell}");
            let spec =
                resolve_spawn_spec_with_shell(&profiles, &default_opts, shell).expect("resolve");
            assert_eq!(spec.program, shell);
            assert_eq!(spec.args, vec!["-l"], "默认启动 {shell} 应自动附带 -l");
        }

        // /bin/sh 与未知二进制不误加 -l
        for shell in ["/bin/sh", "/usr/bin/dash", "/usr/local/bin/custom-shell"] {
            assert!(!shell_supports_login_flag(shell), "不应强加 -l：{shell}");
            let spec =
                resolve_spawn_spec_with_shell(&profiles, &default_opts, shell).expect("resolve");
            assert_eq!(spec.program, shell);
            assert!(spec.args.is_empty(), "{shell} 不应被附加 -l");
        }

        // 若调用方显式传入自定义 args，则不额外注入 -l
        let override_opts = PtySpawnOptions {
            profile_id: Some("shell".to_string()),
            args: Some(vec!["-c".to_string(), "echo hi".to_string()]),
            ..Default::default()
        };
        let spec = resolve_spawn_spec_with_shell(&profiles, &override_opts, "/bin/zsh")
            .expect("resolve override");
        assert_eq!(spec.args, vec!["-c", "echo hi"]);
    }
}
