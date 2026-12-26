use std::collections::{BTreeMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};

use super::model::{ProxyEndpoint, ProxyPolicy};

const PROXIES: [&str; 6] = [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
];
const BYPASS: [&str; 2] = ["NO_PROXY", "no_proxy"];

pub type Environment = BTreeMap<OsString, OsString>;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct EnvironmentSummary {
    pub mode: &'static str,
    pub changed_keys: usize,
}

/// 按三态代理策略装配子进程环境变量：
/// - `Follow`：继承宿主环境（如传入 `matched_proxy` 则写入代理变量）；
/// - `ForceProxy`：注入 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` 并护航回环绕过列表；
/// - `ForceDirect`：清除全部 6 项代理环境变量并保留回环绕过列表。
pub fn build_environment(
    parent: &Environment,
    overrides: &BTreeMap<OsString, Option<OsString>>,
    proxy: &ProxyPolicy,
    matched_proxy: Option<&ProxyEndpoint>,
) -> (Environment, EnvironmentSummary) {
    let mut environment = parent.clone();
    for (key, value) in overrides {
        if let Some(value) = value {
            environment.insert(key.clone(), value.clone());
        } else {
            environment.remove(key);
        }
    }
    let (mode, endpoint) = match proxy {
        ProxyPolicy::Follow => ("follow", matched_proxy),
        ProxyPolicy::ForceProxy(endpoint) => ("force_proxy", Some(endpoint)),
        ProxyPolicy::ForceDirect => ("force_direct", None),
    };
    if let Some(endpoint) = endpoint {
        for key in PROXIES {
            environment.insert(key.into(), endpoint.url().clone());
        }
    } else if matches!(proxy, ProxyPolicy::ForceDirect) {
        for key in PROXIES {
            environment.remove(OsStr::new(key));
        }
    }

    // 环境变量为 OS 字符串：仅在 ASCII 边界分割并去重，保留宿主非 UTF-8 字节序列。
    let mut bypass = Vec::<Vec<u8>>::new();
    for raw in BYPASS
        .iter()
        .filter_map(|key| environment.get(OsStr::new(key)))
        .map(|value| value.as_encoded_bytes())
        .chain([b"127.0.0.1,localhost,::1".as_slice()])
    {
        for entry in raw.split(|byte| *byte == b',').map(<[u8]>::trim_ascii) {
            let entry = if entry.eq_ignore_ascii_case(b"localhost") {
                b"localhost"
            } else {
                entry
            };
            if !entry.is_empty() && !bypass.iter().any(|item| item.eq_ignore_ascii_case(entry)) {
                bypass.push(entry.to_vec());
            }
        }
    }
    let joined = bypass.join(&b',');
    // SAFETY: 所有切片与拼接均发生在 ASCII 分隔符边界，追加内容均为纯 ASCII。
    let joined = unsafe { OsString::from_encoded_bytes_unchecked(joined) };
    for key in BYPASS {
        environment.insert(key.into(), joined.clone());
    }

    let changed_keys = environment
        .iter()
        .filter(|(key, value)| parent.get(*key) != Some(*value))
        .count()
        + parent
            .keys()
            .filter(|key| !environment.contains_key(*key))
            .count();
    (environment, EnvironmentSummary { mode, changed_keys })
}

/// 合并当前进程 `PATH`、可选登录 shell `PATH` 与常见用户工具目录，缓解 GUI 启动 `PATH` 残缺。
pub fn default_search_paths(login_path: Option<&OsStr>) -> OsString {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    let user = std::env::var("USER").ok();
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from);
    let local_appdata = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    build_search_paths(
        std::env::var_os("PATH").as_deref(),
        login_path,
        home.as_deref(),
        user.as_deref(),
        appdata.as_deref(),
        local_appdata.as_deref(),
        true,
    )
}

pub fn build_search_paths(
    process_path: Option<&OsStr>,
    login_path: Option<&OsStr>,
    home: Option<&Path>,
    user: Option<&str>,
    appdata: Option<&Path>,
    local_appdata: Option<&Path>,
    include_common_dirs: bool,
) -> OsString {
    let mut directories: Vec<PathBuf> = Vec::new();
    let mut seen = HashSet::new();
    let mut push = |directory: PathBuf| {
        if directory.as_os_str().is_empty() || !directory.is_absolute() {
            return;
        }
        if !path_entry_is_listable(&directory) {
            return;
        }
        if seen.insert(directory.clone()) {
            directories.push(directory);
        }
    };
    for source in [process_path, login_path] {
        for directory in std::env::split_paths(source.unwrap_or_default()) {
            push(directory);
        }
    }
    if include_common_dirs {
        #[cfg(unix)]
        {
            let _ = (appdata, local_appdata);
            for directory in [
                "/opt/homebrew/bin",
                "/opt/homebrew/sbin",
                "/usr/local/bin",
                "/run/current-system/sw/bin",
            ] {
                push(PathBuf::from(directory));
            }
            if let Some(user_name) = user.map(str::trim).filter(|s| {
                !s.is_empty() && !s.contains(['/', '\\', '\0']) && *s != "." && *s != ".."
            }) {
                push(PathBuf::from(format!(
                    "/etc/profiles/per-user/{user_name}/bin"
                )));
            }
            if let Some(home) = home {
                for relative in [
                    ".local/bin",
                    ".cargo/bin",
                    ".npm-global/bin",
                    ".bun/bin",
                    ".opencode/bin",
                    ".volta/bin",
                    ".claude/local",
                    ".hermes/bin",
                    ".mise/shims",
                    ".asdf/shims",
                    ".fnm/aliases/default/bin",
                    ".pnpm",
                ] {
                    push(home.join(relative));
                }
                #[cfg(target_os = "macos")]
                push(home.join("Library/pnpm"));
            }
        }
        #[cfg(windows)]
        {
            let _ = user;
            if let Some(home) = home {
                for relative in [".cargo\\bin", ".local\\bin", ".bun\\bin", "scoop\\shims"] {
                    push(home.join(relative));
                }
            }
            if let Some(appdata) = appdata {
                push(appdata.join("npm"));
            }
            if let Some(local_appdata) = local_appdata {
                push(local_appdata.join("Programs"));
                push(local_appdata.join("Microsoft\\WinGet\\Links"));
            }
        }
        #[cfg(not(any(unix, windows)))]
        {
            let _ = (home, user, appdata, local_appdata);
        }
    }
    std::env::join_paths(directories).unwrap_or_default()
}

fn path_entry_is_listable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        !path.as_os_str().as_bytes().contains(&b':')
    }
    #[cfg(not(unix))]
    {
        !path.as_os_str().to_string_lossy().contains(';')
    }
}
