use crate::error::AppError;
use crate::workspace::atomic_write_bytes;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TerminalProfile {
    pub id: String,
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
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

pub fn default_profiles() -> Vec<TerminalProfile> {
    vec![
        TerminalProfile {
            id: "shell".to_string(),
            name: "Shell".to_string(),
            command: String::new(),
            args: Vec::new(),
            builtin: true,
        },
        TerminalProfile {
            id: "claude".to_string(),
            name: "Claude Code".to_string(),
            command: "claude".to_string(),
            args: Vec::new(),
            builtin: true,
        },
        TerminalProfile {
            id: "codex".to_string(),
            name: "Codex".to_string(),
            command: "codex".to_string(),
            args: Vec::new(),
            builtin: true,
        },
        TerminalProfile {
            id: "dsh".to_string(),
            name: "DSH".to_string(),
            command: "dsh".to_string(),
            args: Vec::new(),
            builtin: true,
        },
    ]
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
fn default_shell_command() -> String {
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
fn default_shell_command() -> String {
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
    let parsed: Vec<TerminalProfile> = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return default_profiles(),
    };
    merge_with_builtins(parsed)
}

fn merge_with_builtins(input: Vec<TerminalProfile>) -> Vec<TerminalProfile> {
    let builtins = default_profiles();
    let builtin_ids: HashSet<String> = builtins.iter().map(|p| p.id.clone()).collect();
    let mut result = builtins;
    let mut seen: HashSet<String> = builtin_ids;

    for mut prof in input {
        let id = prof.id.trim().to_string();
        if id.is_empty() || seen.contains(&id) {
            continue;
        }
        prof.id = id.clone();
        prof.name = prof.name.trim().to_string();
        prof.command = prof.command.trim().to_string();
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
    }

    let merged = merge_with_builtins(profiles);
    let path = app_data_dir.join("terminal-profiles.json");
    let payload = serde_json::to_string_pretty(&merged)
        .map_err(|e| AppError::internal(format!("序列化配置档失败：{e}"), "profiles.serialize"))?;
    atomic_write_bytes(&path, format!("{payload}\n").as_bytes())?;
    Ok(merged)
}

/// 纯 argv 解析，绝不拼接 shell 字符串，避免命令注入风险。
pub fn resolve_spawn_argv(
    profiles: &[TerminalProfile],
    options: &PtySpawnOptions,
) -> Result<(String, Vec<String>), AppError> {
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
        return Ok((trimmed.to_string(), args));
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

    let program = if profile.command.is_empty() {
        default_shell_command()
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

    Ok((program, args))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn default_profiles_include_shell_claude_codex_dsh() {
        let list = default_profiles();
        let ids: Vec<&str> = list.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["shell", "claude", "codex", "dsh"]);
        assert!(list.iter().all(|p| p.builtin));
    }

    #[test]
    fn custom_profiles_persist_and_keep_builtins() {
        let dir = TempDir::new().expect("temp");
        let custom = TerminalProfile {
            id: "custom-agent".to_string(),
            name: "Custom Agent".to_string(),
            command: "/bin/echo".to_string(),
            args: vec!["--flag".to_string(), "hello; rm -rf /".to_string()],
            builtin: false,
        };
        let saved = save_profiles(dir.path(), vec![custom.clone()]).expect("save");
        assert_eq!(saved.len(), 5);
        assert_eq!(saved[4].id, "custom-agent");
        assert!(!saved[4].builtin);

        let loaded = load_profiles(dir.path());
        assert_eq!(loaded, saved);

        // 安全 argv 解析保持原样参数数组，不经 shell 展开
        let (prog, args) = resolve_spawn_argv(
            &loaded,
            &PtySpawnOptions {
                profile_id: Some("custom-agent".to_string()),
                ..Default::default()
            },
        )
        .expect("resolve");
        assert_eq!(prog, "/bin/echo");
        assert_eq!(args, vec!["--flag", "hello; rm -rf /"]);
    }
}
