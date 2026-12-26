use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::path::Path;

use super::environment::default_search_paths;
use super::model::CliAdapter;

pub const CUSTOM_PRESET_ID: &str = "custom";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct CliAgentPreset {
    pub id: &'static str,
    pub display_name: &'static str,
    pub binary_name: &'static str,
    pub adapter: CliAdapter,
    pub suggested_args: &'static [&'static str],
}

/// 13 项内置 CLI Agent 预设单源清单（对齐 v1.3 架构文档与 hortus-config）。
pub const CLI_AGENT_PRESETS: &[CliAgentPreset] = &[
    CliAgentPreset {
        id: "agy",
        display_name: "Antigravity CLI",
        binary_name: "agy",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp", "--stdio"],
    },
    CliAgentPreset {
        id: "omp",
        display_name: "OMP",
        binary_name: "omp",
        adapter: CliAdapter::Acp,
        suggested_args: &["--mode=acp"],
    },
    CliAgentPreset {
        id: "codex",
        display_name: "Codex",
        binary_name: "codex",
        adapter: CliAdapter::Codex,
        suggested_args: &["app-server", "--stdio"],
    },
    CliAgentPreset {
        id: "claude-code",
        display_name: "Claude Code",
        binary_name: "claude-agent-acp",
        adapter: CliAdapter::Acp,
        suggested_args: &[],
    },
    CliAgentPreset {
        id: "opencode",
        display_name: "OpenCode",
        binary_name: "opencode",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp"],
    },
    CliAgentPreset {
        id: "hermes",
        display_name: "Hermes",
        binary_name: "hermes",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp"],
    },
    CliAgentPreset {
        id: "pi",
        display_name: "Pi",
        binary_name: "pi-acp",
        adapter: CliAdapter::Acp,
        suggested_args: &[],
    },
    CliAgentPreset {
        id: "gemini",
        display_name: "Gemini CLI",
        binary_name: "gemini",
        adapter: CliAdapter::Acp,
        suggested_args: &["--acp"],
    },
    CliAgentPreset {
        id: "copilot",
        display_name: "GitHub Copilot",
        binary_name: "copilot",
        adapter: CliAdapter::Acp,
        suggested_args: &["--acp"],
    },
    CliAgentPreset {
        id: "kimi",
        display_name: "Kimi CLI",
        binary_name: "kimi",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp"],
    },
    CliAgentPreset {
        id: "qwen",
        display_name: "Qwen Code",
        binary_name: "qwen",
        adapter: CliAdapter::Acp,
        suggested_args: &["--acp"],
    },
    CliAgentPreset {
        id: "goose",
        display_name: "Goose",
        binary_name: "goose",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp"],
    },
    CliAgentPreset {
        id: "kiro",
        display_name: "Kiro CLI",
        binary_name: "kiro-cli",
        adapter: CliAdapter::Acp,
        suggested_args: &["acp"],
    },
];

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct DiscoveredCliAgent {
    pub id: String,
    pub display_name: String,
    pub binary_name: String,
    pub executable: String,
    pub adapter: CliAdapter,
    pub suggested_args: Vec<String>,
}

pub fn find_preset(id: &str) -> Option<&'static CliAgentPreset> {
    let trimmed = id.trim();
    CLI_AGENT_PRESETS.iter().find(|p| p.id == trimmed)
}

/// 扫描当前系统与常见用户工具目录中已安装的 CLI 预设（仅校验存在性与可执行权限，绝不启动子进程）。
pub fn discover_cli_presets() -> Vec<DiscoveredCliAgent> {
    let search = default_search_paths(None);
    let pathext = std::env::var_os("PATHEXT");
    discover_cli_presets_in(Some(&search), pathext.as_deref())
}

/// 在指定搜索路径与 `PATHEXT` 下执行零执行预设发现（便于隔离测试）。
pub fn discover_cli_presets_in(
    search: Option<&OsStr>,
    pathext: Option<&OsStr>,
) -> Vec<DiscoveredCliAgent> {
    CLI_AGENT_PRESETS
        .iter()
        .filter_map(|preset| {
            let executable = resolve_executable_in(preset.binary_name, search, pathext).ok()?;
            Some(DiscoveredCliAgent {
                id: preset.id.into(),
                display_name: preset.display_name.into(),
                binary_name: preset.binary_name.into(),
                executable,
                adapter: preset.adapter,
                suggested_args: preset
                    .suggested_args
                    .iter()
                    .map(|arg| (*arg).into())
                    .collect(),
            })
        })
        .collect()
}

/// 解析命令为规范化绝对可执行文件路径；绝不启动外部进程或 shell。
pub fn resolve_executable_in(
    command: &str,
    search: Option<&OsStr>,
    pathext: Option<&OsStr>,
) -> Result<String, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("命令路径为空或包含非法空字符".into());
    }
    if has_path_separator(trimmed) {
        let path = Path::new(trimmed);
        if !path.is_absolute() {
            return Err(format!("含路径分隔符的命令必须是绝对路径：{trimmed}"));
        }
        return verify_candidate_with_pathext(path, pathext);
    }
    let search_path = match search.filter(|s| !s.is_empty()) {
        Some(s) => s.to_os_string(),
        None => default_search_paths(None),
    };
    for directory in std::env::split_paths(&search_path) {
        // 跳过空项与相对路径，防止子进程 chdir 后校验对象与实际 exec 对象不一致。
        if !directory.is_absolute() {
            continue;
        }
        let candidate = directory.join(trimmed);
        if let Ok(resolved) = verify_candidate_with_pathext(&candidate, pathext) {
            return Ok(resolved);
        }
    }
    Err(format!("未在 PATH 中找到可执行文件：{trimmed}"))
}

fn has_path_separator(command: &str) -> bool {
    if command.contains('/') {
        return true;
    }
    #[cfg(windows)]
    {
        if command.contains('\\') {
            return true;
        }
        let bytes = command.as_bytes();
        if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
            return true;
        }
    }
    false
}

fn verify_candidate_with_pathext(path: &Path, pathext: Option<&OsStr>) -> Result<String, String> {
    if let Ok(resolved) = verified_executable(path) {
        return Ok(resolved);
    }
    #[cfg(windows)]
    {
        if path.extension().is_none() {
            let ext_raw = pathext
                .and_then(|s| s.to_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(".COM;.EXE;.BAT;.CMD");
            for ext in ext_raw.split(';').map(str::trim).filter(|s| !s.is_empty()) {
                let normalized_ext = if ext.starts_with('.') {
                    ext.to_string()
                } else {
                    format!(".{ext}")
                };
                let mut with_ext = path.as_os_str().to_os_string();
                with_ext.push(normalized_ext);
                if let Ok(resolved) = verified_executable(Path::new(&with_ext)) {
                    return Ok(resolved);
                }
            }
        }
    }
    #[cfg(not(windows))]
    let _ = pathext;
    Err(format!("目标不存在或不可执行：{}", path.display()))
}

fn verified_executable(path: &Path) -> Result<String, String> {
    let metadata = fs::metadata(path).map_err(|e| format!("无法访问命令 {e}"))?;
    if !metadata.is_file() || !is_executable(path) {
        return Err(format!("目标不是可执行文件：{}", path.display()));
    }
    let resolved = fs::canonicalize(path).map_err(|e| format!("无法解析命令路径：{e}"))?;
    let resolved = crate::workspace::strip_windows_verbatim_prefix(&resolved);
    resolved
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| "可执行文件路径不是有效 UTF-8".into())
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let Ok(c_path) = CString::new(path.as_os_str().as_bytes()) else {
            return false;
        };
        // X_OK 同步覆盖 POSIX 权限位与文件系统 ACL。
        // SAFETY: `c_path` 是以 NUL 结尾的有效路径指针。
        unsafe { libc::access(c_path.as_ptr(), libc::X_OK) == 0 }
    }
    #[cfg(windows)]
    {
        if !path.is_file() {
            return false;
        }
        match path.extension().and_then(|e| e.to_str()) {
            Some(ext) => matches!(
                ext.to_ascii_lowercase().as_str(),
                "exe" | "cmd" | "bat" | "com"
            ),
            None => false,
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        path.is_file()
    }
}
