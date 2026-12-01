use crate::error::AppError;
#[cfg(not(target_os = "windows"))]
use crate::profiles::{default_shell_command, shell_supports_login_flag};
use crate::profiles::{resolve_spawn_spec, PtySpawnOptions, TerminalProfile};
use portable_pty::{native_pty_system, Child, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::collections::HashMap;
#[cfg(not(target_os = "windows"))]
use std::collections::HashSet;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "windows"))]
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(target_os = "windows"))]
use std::sync::OnceLock;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;
#[cfg(not(target_os = "windows"))]
use std::time::Instant;
use uuid::Uuid;

#[cfg(not(target_os = "windows"))]
const LOGIN_ENV_TOTAL_TIMEOUT: Duration = Duration::from_millis(2400);
#[cfg(not(target_os = "windows"))]
const MAX_LOGIN_ENV_BYTES: usize = 1024 * 1024;
#[cfg(not(target_os = "windows"))]
static LOGIN_ENV_CACHE: OnceLock<BTreeMap<String, String>> = OnceLock::new();
const PTY_DRAIN_TIMEOUT: Duration = Duration::from_millis(350);
const PTY_IO_RETRY: Duration = Duration::from_millis(15);

#[cfg(unix)]
fn make_pty_nonblocking(master: &dyn MasterPty) -> io::Result<()> {
    use std::ffi::c_int;

    const F_GETFL: c_int = 3;
    const F_SETFL: c_int = 4;
    #[cfg(target_os = "linux")]
    const O_NONBLOCK: c_int = 0o4000;
    #[cfg(not(target_os = "linux"))]
    const O_NONBLOCK: c_int = 0x0004;

    unsafe extern "C" {
        fn fcntl(fd: c_int, command: c_int, ...) -> c_int;
    }

    let fd = master
        .as_raw_fd()
        .ok_or_else(|| io::Error::other("PTY master 没有文件描述符"))?;
    // master 及其读写副本共用文件状态。切换前尚未启动任何 I/O 线程。
    let flags = unsafe { fcntl(fd, F_GETFL) };
    if flags < 0 || unsafe { fcntl(fd, F_SETFL, flags | O_NONBLOCK) } < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn is_transient_session_var(key: &str) -> bool {
    matches!(key, "SHLVL" | "PWD" | "OLDPWD" | "_" | "TERM" | "COLORTERM")
}

#[cfg(not(target_os = "windows"))]
fn is_clean_env_name(key: &str) -> bool {
    !key.is_empty()
        && !key
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '=')
}

/// 解析 `\0` 分隔的 `KEY=VALUE`（兼容含换行的值，忽略 `SHLVL`/`PWD`/`OLDPWD`/`_`/`TERM`/`COLORTERM` 等瞬态变量）。
#[cfg(not(target_os = "windows"))]
pub(crate) fn parse_null_separated_env(raw: &[u8]) -> BTreeMap<String, String> {
    let mut env_map = BTreeMap::new();
    for entry in raw.split(|b| *b == 0) {
        if entry.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(entry);
        let Some((raw_key, value)) = text.split_once('=') else {
            continue;
        };
        // 若登录脚本在 env 输出前向 stdout 打印了欢迎横幅，仅取最后一行作为变量名，同时保留 value 内换行。
        let key = raw_key.rsplit('\n').next().unwrap_or(raw_key);
        let key = key.strip_suffix('\r').unwrap_or(key);
        if !is_clean_env_name(key) || is_transient_session_var(key) {
            continue;
        }
        env_map.insert(key.to_string(), value.to_string());
    }
    env_map
}

#[cfg(not(target_os = "windows"))]
fn parse_line_separated_env(raw: &[u8]) -> BTreeMap<String, String> {
    let mut env_map = BTreeMap::new();
    let text = String::from_utf8_lossy(raw);
    for line in text.lines() {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if !is_clean_env_name(key) || is_transient_session_var(key) {
            continue;
        }
        env_map.insert(key.to_string(), value.to_string());
    }
    env_map
}

#[cfg(not(target_os = "windows"))]
fn run_command_with_timeout(program: &str, args: &[&str], timeout: Duration) -> Option<Vec<u8>> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    let mut stdout = child.stdout.take()?;
    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    let _reader = thread::Builder::new()
        .name("ygg-env-probe".to_string())
        .spawn(move || {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                match stdout.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(n) => {
                        let remain = MAX_LOGIN_ENV_BYTES.saturating_sub(buf.len());
                        if remain == 0 {
                            break;
                        }
                        buf.extend_from_slice(&chunk[..n.min(remain)]);
                    }
                    Err(_) => break,
                }
            }
            let _ = tx.send(buf);
        })
        .ok()?;

    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return None;
                }
                let wait_read = deadline
                    .saturating_duration_since(Instant::now())
                    .min(Duration::from_millis(200));
                return rx.recv_timeout(wait_read).ok();
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                let remaining = deadline.saturating_duration_since(Instant::now());
                thread::sleep(remaining.min(Duration::from_millis(15)));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn probe_login_shell_env(
    shell_path: &str,
    total_budget: Duration,
) -> Option<BTreeMap<String, String>> {
    if !shell_supports_login_flag(shell_path) {
        return None;
    }
    let deadline = Instant::now() + total_budget;

    // 优先使用 `env -0`（Linux / GNU coreutils 零歧义处理含换行变量）
    let budget1 = deadline.saturating_duration_since(Instant::now());
    if !budget1.is_zero() {
        if let Some(raw) = run_command_with_timeout(shell_path, &["-l", "-c", "env -0"], budget1) {
            let parsed = parse_null_separated_env(&raw);
            if !parsed.is_empty() {
                return Some(parsed);
            }
        }
    }

    // macOS BSD `/usr/bin/env` 可能不支持 `-0`，在剩余超时预算内回退到 POSIX awk 输出 `\0` 分隔键值
    let budget2 = deadline.saturating_duration_since(Instant::now());
    if budget2 >= Duration::from_millis(100) {
        if let Some(raw) = run_command_with_timeout(
            shell_path,
            &[
                "-l",
                "-c",
                "awk 'BEGIN { for (k in ENVIRON) printf \"%s=%s%c\", k, ENVIRON[k], 0 }'",
            ],
            budget2,
        ) {
            let parsed = parse_null_separated_env(&raw);
            if !parsed.is_empty() {
                return Some(parsed);
            }
        }
    }

    // 最终回退到纯 `env`
    let budget3 = deadline.saturating_duration_since(Instant::now());
    if budget3 >= Duration::from_millis(100) {
        if let Some(raw) = run_command_with_timeout(shell_path, &["-l", "-c", "env"], budget3) {
            let parsed = parse_line_separated_env(&raw);
            if !parsed.is_empty() {
                return Some(parsed);
            }
        }
    }

    None
}

#[cfg(not(target_os = "windows"))]
fn newest_nvm_bin(home: &Path) -> Option<PathBuf> {
    std::fs::read_dir(home.join(".nvm/versions/node"))
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name();
            let mut version = name.to_str()?.strip_prefix('v')?.split('.');
            let major: u64 = version.next()?.parse().ok()?;
            let minor: u64 = version.next()?.parse().ok()?;
            let patch: u64 = version.next()?.parse().ok()?;
            let bin = entry.path().join("bin");
            (version.next().is_none() && bin.is_dir()).then_some(((major, minor, patch), bin))
        })
        .max()
        .map(|(_, bin)| bin)
}

#[cfg(not(target_os = "windows"))]
fn common_user_bin_dirs(home: Option<&str>, user: Option<&str>) -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/opt/homebrew/sbin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/usr/local/sbin"),
    ];
    if let Some(h) = home.map(str::trim).filter(|s| !s.is_empty()) {
        let home_path = Path::new(h);
        for rel in [
            ".local/bin",
            ".cargo/bin",
            ".bun/bin",
            ".volta/bin",
            ".fnm/current/bin",
            ".local/share/mise/shims",
            ".asdf/shims",
            ".pyenv/shims",
            ".rbenv/shims",
            ".npm-global/bin",
            ".yarn/bin",
            ".pnpm",
            "go/bin",
            ".nix-profile/bin",
        ] {
            dirs.push(home_path.join(rel));
        }
        dirs.extend(newest_nvm_bin(home_path));
    }
    if let Some(u) = user.map(str::trim).filter(|s| !s.is_empty()) {
        dirs.push(PathBuf::from(format!("/etc/profiles/per-user/{u}/bin")));
    }
    dirs.push(PathBuf::from("/run/current-system/sw/bin"));
    dirs.push(PathBuf::from("/nix/var/nix/profiles/default/bin"));
    dirs
}

/// 按序去重合并：1. 登录 Shell `PATH`；2. 当前进程 `PATH`；3. 常见用户工具目录白名单（仅保留存在目录）。
#[cfg(not(target_os = "windows"))]
pub(crate) fn merge_unix_paths<F>(
    login_path: Option<&str>,
    process_path: Option<&str>,
    home: Option<&str>,
    user: Option<&str>,
    dir_exists: F,
) -> String
where
    F: Fn(&Path) -> bool,
{
    let mut seen: HashSet<String> = HashSet::new();
    let mut ordered: Vec<String> = Vec::new();

    let mut push_dir = |raw: &str| {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return;
        }
        let normalized = if trimmed.len() > 1 {
            trimmed.trim_end_matches('/')
        } else {
            trimmed
        };
        if seen.insert(normalized.to_string()) {
            ordered.push(normalized.to_string());
        }
    };

    if let Some(lp) = login_path {
        for part in lp.split(':') {
            push_dir(part);
        }
    }
    if let Some(pp) = process_path {
        for part in pp.split(':') {
            push_dir(part);
        }
    }
    for dir in common_user_bin_dirs(home, user) {
        if dir_exists(&dir) {
            if let Some(s) = dir.to_str() {
                push_dir(s);
            }
        }
    }

    ordered.join(":")
}

/// 进程级缓存（`OnceLock`）的 Unix 登录环境解析器：
/// 首次调用执行一次严格超时（≤ 2.5s）登录环境探测，并始终合并登录 PATH + 进程 PATH + 常见用户 bin 目录。
#[cfg(not(target_os = "windows"))]
pub(crate) fn resolve_login_shell_env() -> &'static BTreeMap<String, String> {
    LOGIN_ENV_CACHE.get_or_init(|| {
        let shell = default_shell_command();
        let mut env_map =
            probe_login_shell_env(&shell, LOGIN_ENV_TOTAL_TIMEOUT).unwrap_or_default();

        let login_path = env_map.get("PATH").cloned();
        let process_path = std::env::var("PATH").ok();
        let home = env_map
            .get("HOME")
            .cloned()
            .or_else(|| std::env::var("HOME").ok());
        let user = env_map
            .get("USER")
            .cloned()
            .or_else(|| std::env::var("USER").ok())
            .or_else(|| env_map.get("LOGNAME").cloned())
            .or_else(|| std::env::var("LOGNAME").ok());

        let merged_path = merge_unix_paths(
            login_path.as_deref(),
            process_path.as_deref(),
            home.as_deref(),
            user.as_deref(),
            |p| p.is_dir(),
        );
        if !merged_path.is_empty() {
            env_map.insert("PATH".to_string(), merged_path);
        }
        env_map
    })
}

#[cfg(not(target_os = "windows"))]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    match std::fs::metadata(path) {
        Ok(meta) => meta.is_file() && (meta.permissions().mode() & 0o111 != 0),
        Err(_) => false,
    }
}

/// 沿合并后的 `PATH` 按序查找首个存在的普通可执行文件并返回绝对路径，规避 `execvp` 仅检索父进程残缺 `PATH` 的问题。
#[cfg(not(target_os = "windows"))]
pub(crate) fn resolve_executable_in_path(program: &str, path_env: &str) -> Option<String> {
    if program.is_empty() || program.contains('/') {
        return None;
    }
    for dir in std::env::split_paths(path_env) {
        if dir.as_os_str().is_empty() {
            continue;
        }
        let candidate = dir.join(program);
        if is_executable_file(&candidate) {
            return Some(candidate.to_string_lossy().into_owned());
        }
    }
    None
}

#[cfg(any(target_os = "windows", test))]
fn windows_env_value<'a>(env: &'a BTreeMap<String, String>, key: &str) -> Option<&'a str> {
    // 与 CommandBuilder 注入环境时的遍历顺序一致，大小写冲突时取最后一个键。
    env.iter()
        .rev()
        .find(|(name, _)| name.eq_ignore_ascii_case(key))
        .map(|(_, value)| value.as_str())
}

#[cfg(any(target_os = "windows", test))]
fn resolve_windows_executable(
    program: &str,
    dirs: impl Iterator<Item = PathBuf>,
    pathext: &str,
) -> Option<PathBuf> {
    if program.is_empty()
        || program.contains('/')
        || program.contains('\\')
        || program.contains(':')
    {
        return None;
    }
    let exts: Vec<String> = pathext
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            if s.starts_with('.') {
                s.to_string()
            } else {
                format!(".{s}")
            }
        })
        .collect();
    let has_ext = Path::new(program).extension().is_some();

    for dir in dirs {
        if dir.as_os_str().is_empty() {
            continue;
        }
        let exact = dir.join(program);
        if has_ext && exact.is_file() {
            return Some(exact);
        }
        for ext in &exts {
            let candidate = dir.join(format!("{program}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if !has_ext && exact.is_file() {
            return Some(exact);
        }
    }
    None
}

#[cfg(any(target_os = "windows", test))]
fn configure_windows_batch(
    cmd: &mut CommandBuilder,
    program: &str,
    args: &[String],
    comspec: Option<&str>,
) -> Result<(), AppError> {
    let is_batch = Path::new(program)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"));
    if !is_batch {
        return Ok(());
    }
    if std::iter::once(program)
        .chain(args.iter().map(String::as_str))
        .any(|arg| arg.contains(['"', '%', '!']) || arg.chars().any(char::is_control))
    {
        return Err(AppError::bad_request(
            "批处理路径或参数包含不支持的引号、百分号、感叹号或控制字符",
            "pty.invalid_batch_arg",
        ));
    }

    // portable-pty 会按 Windows argv 规则转义字面双引号。通过环境变量传入
    // 已加引号的命令，让 cmd.exe 在 /S 处理命令尾部之后再展开它。
    let mut command = format!("\"{program}\"");
    for arg in args {
        command.push(' ');
        if arg.is_empty() || arg.contains([' ', '&', '|', '<', '>', '^', '(', ')']) {
            command.push('"');
            command.push_str(arg);
            command.push('"');
        } else {
            command.push_str(arg);
        }
    }
    let shell = comspec
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("cmd.exe");
    *cmd.get_argv_mut() = [shell, "/D", "/S", "/V:OFF", "/C", "%YGG_PTY_BATCH_COMMAND%"]
        .into_iter()
        .map(Into::into)
        .collect();
    cmd.env("YGG_PTY_BATCH_COMMAND", command);
    Ok(())
}

#[cfg(any(target_os = "macos", test))]
fn apply_macos_locale(cmd: &mut CommandBuilder) {
    if ["LANG", "LC_ALL", "LC_CTYPE"]
        .iter()
        .all(|key| cmd.get_env(key).is_none_or(|value| value.is_empty()))
    {
        cmd.env("LANG", "en_US.UTF-8");
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerminalSession {
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyDataEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyExitEvent {
    pub session_id: String,
    pub code: i32,
}

/// UTF-8 边界安全流式解码器：多字节中文等字符被 PTY 读取分片截断时暂存残余字节，避免乱码。
#[derive(Debug, Default)]
pub struct Utf8StreamDecoder {
    pending: Vec<u8>,
}

impl Utf8StreamDecoder {
    pub fn push(&mut self, chunk: &[u8]) -> String {
        if chunk.is_empty() && self.pending.is_empty() {
            return String::new();
        }
        self.pending.extend_from_slice(chunk);
        let mut out = String::new();

        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(valid) => {
                    out.push_str(valid);
                    self.pending.clear();
                    break;
                }
                Err(err) => {
                    let valid_len = err.valid_up_to();
                    if valid_len > 0 {
                        if let Ok(prefix) = std::str::from_utf8(&self.pending[..valid_len]) {
                            out.push_str(prefix);
                        }
                        self.pending.drain(..valid_len);
                    }
                    match err.error_len() {
                        Some(invalid_len) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..invalid_len);
                        }
                        None => {
                            // 尾部为不完整的多字节 UTF-8 序列，等待下次读取补齐
                            break;
                        }
                    }
                }
            }
        }

        out
    }

    pub fn finish(&mut self) -> String {
        if self.pending.is_empty() {
            return String::new();
        }
        let s = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending.clear();
        s
    }
}

#[derive(Clone)]
struct PtySessionHandle {
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    killer: Arc<Mutex<Box<dyn ChildKiller + Send + Sync>>>,
    closing: Arc<AtomicBool>,
}

impl PtySessionHandle {
    fn signal_exit(&self) {
        self.closing.store(true, Ordering::Release);
        if let Ok(mut killer) = self.killer.lock() {
            let _ = killer.kill();
        }
    }
}

#[derive(Default)]
struct PtySessions {
    active: HashMap<String, PtySessionHandle>,
    shutting_down: bool,
}

#[derive(Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<PtySessions>>,
}

fn fallback_home_dir() -> PathBuf {
    for key in ["HOME", "USERPROFILE"] {
        if let Ok(home) = std::env::var(key) {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                let p = PathBuf::from(trimmed);
                if p.is_dir() {
                    return p;
                }
            }
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

impl PtyManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn spawn<FData, FExit>(
        &self,
        options: &PtySpawnOptions,
        profiles: &[TerminalProfile],
        active_workspace_dir: Option<PathBuf>,
        on_data: FData,
        on_exit: FExit,
    ) -> Result<TerminalSession, AppError>
    where
        FData: Fn(String, String) + Send + 'static,
        FExit: Fn(String, i32) + Send + 'static,
    {
        let spec = resolve_spawn_spec(profiles, options)?;
        let cols = options.cols.unwrap_or(80).clamp(20, 500);
        let rows = options.rows.unwrap_or(24).clamp(5, 200);

        let requested_cwd = options
            .cwd
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| spec.cwd.as_deref().map(str::trim).filter(|s| !s.is_empty()));

        let effective_cwd = match requested_cwd {
            Some(dir) => {
                let p = PathBuf::from(dir);
                if p.is_dir() {
                    p
                } else {
                    return Err(AppError::bad_request(
                        format!("终端工作目录不存在：{dir}"),
                        "pty.invalid_cwd",
                    ));
                }
            }
            None => active_workspace_dir
                .filter(|p| p.is_dir())
                .unwrap_or_else(fallback_home_dir),
        };

        #[cfg(not(target_os = "windows"))]
        let login_env = resolve_login_shell_env();

        #[cfg(not(target_os = "windows"))]
        let effective_path = spec
            .env
            .get("PATH")
            .cloned()
            .or_else(|| login_env.get("PATH").cloned())
            .or_else(|| std::env::var("PATH").ok());

        // 裸命令直接沿合并后的 PATH 解析为绝对路径，避免 execvp 仅查询父进程残缺 PATH
        #[cfg(not(target_os = "windows"))]
        let resolved_program = effective_path
            .as_deref()
            .and_then(|path_env| resolve_executable_in_path(&spec.program, path_env))
            .unwrap_or_else(|| spec.program.clone());

        #[cfg(target_os = "windows")]
        let resolved_program = {
            let path = std::env::var("PATH").ok();
            let pathext = std::env::var("PATHEXT").ok();
            let effective_path = windows_env_value(&spec.env, "PATH").or(path.as_deref());
            let effective_pathext = windows_env_value(&spec.env, "PATHEXT")
                .or(pathext.as_deref())
                .unwrap_or(".COM;.EXE;.BAT;.CMD");
            effective_path
                .and_then(|path| {
                    resolve_windows_executable(
                        &spec.program,
                        std::env::split_paths(path),
                        effective_pathext,
                    )
                })
                .and_then(|path| std::path::absolute(path).ok())
                .map(|path| path.to_string_lossy().into_owned())
                .unwrap_or_else(|| spec.program.clone())
        };

        let mut cmd = CommandBuilder::new(&resolved_program);
        cmd.args(&spec.args);
        cmd.cwd(&effective_cwd);
        #[cfg(not(target_os = "windows"))]
        for (key, value) in login_env {
            cmd.env(key, value);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        for (key, value) in &spec.env {
            cmd.env(key, value);
        }
        #[cfg(target_os = "windows")]
        configure_windows_batch(
            &mut cmd,
            &resolved_program,
            &spec.args,
            std::env::var("COMSPEC").ok().as_deref(),
        )?;
        #[cfg(target_os = "macos")]
        apply_macos_locale(&mut cmd);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::internal(format!("创建 PTY 失败：{e}"), "pty.open_failed"))?;
        #[cfg(unix)]
        make_pty_nonblocking(pair.master.as_ref()).map_err(|e| {
            AppError::internal(format!("配置 PTY I/O 失败：{e}"), "pty.open_failed")
        })?;

        // 先获取 I/O 并创建线程，准备阶段失败时还没有子进程需要回收。
        let mut reader = pair.master.try_clone_reader().map_err(|e| {
            AppError::internal(format!("获取 PTY 读取流失败：{e}"), "pty.reader_failed")
        })?;
        let writer = pair.master.take_writer().map_err(|e| {
            AppError::internal(format!("获取 PTY 写入流失败：{e}"), "pty.writer_failed")
        })?;

        let session_id = format!("pty-{}", Uuid::new_v4().simple());
        let (reader_done, drain) = mpsc::channel();
        let output = Arc::new(Mutex::new(Some(on_data)));
        let reader_output = Arc::clone(&output);
        let reader_id = session_id.clone();
        thread::Builder::new()
            .name(format!("ygg-pty-r-{}", &session_id[4..12]))
            .spawn(move || {
                let emit = |text: String| {
                    if let Ok(output) = reader_output.lock() {
                        if let Some(callback) = output.as_ref() {
                            if !text.is_empty() {
                                callback(reader_id.clone(), text);
                            }
                            return true;
                        }
                    }
                    false
                };
                let mut decoder = Utf8StreamDecoder::default();
                let mut buf = [0u8; 4096];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) if emit(decoder.push(&buf[..n])) => {}
                        Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                        Err(e) if e.kind() == io::ErrorKind::WouldBlock && emit(String::new()) => {
                            thread::sleep(PTY_IO_RETRY);
                        }
                        _ => break,
                    }
                }
                emit(decoder.finish());
                let _ = reader_done.send(());
            })
            .map_err(|e| {
                AppError::internal(format!("启动 PTY 读取线程失败：{e}"), "pty.thread_failed")
            })?;

        let (reap, child_ready) =
            mpsc::channel::<(Box<dyn Child + Send + Sync>, PtySessionHandle)>();
        let sessions = Arc::clone(&self.sessions);
        let waiter_id = session_id.clone();
        thread::Builder::new()
            .name(format!("ygg-pty-w-{}", &session_id[4..12]))
            .spawn(move || {
                let Ok((mut child, handle)) = child_ready.recv() else {
                    return;
                };
                let exit_code = match child.wait() {
                    Ok(status) => status.exit_code() as i32,
                    Err(_) => -1,
                };
                handle.closing.store(true, Ordering::Release);
                let removed = sessions
                    .lock()
                    .ok()
                    .and_then(|mut guard| guard.active.remove(&waiter_id));
                drop(removed);

                // ConPTY 关闭 master 才会通知读取端 EOF，关闭调用也可能阻塞。
                #[cfg(target_os = "windows")]
                let _ = thread::Builder::new()
                    .name("ygg-pty-close".to_string())
                    .spawn(move || drop(handle));
                #[cfg(not(target_os = "windows"))]
                drop(handle);
                let _ = drain.recv_timeout(PTY_DRAIN_TIMEOUT);
                if let Ok(mut output) = output.lock() {
                    output.take();
                }
                on_exit(waiter_id, exit_code);
            })
            .map_err(|e| {
                AppError::internal(format!("启动 PTY 回收线程失败：{e}"), "pty.thread_failed")
            })?;

        let mut child = pair.slave.spawn_command(cmd).map_err(|e| {
            AppError::bad_request(
                format!("启动终端命令失败（{}）：{e}", spec.program),
                "pty.spawn_failed",
            )
        })?;
        drop(pair.slave);
        let handle = PtySessionHandle {
            writer: Arc::new(Mutex::new(writer)),
            master: Arc::new(Mutex::new(pair.master)),
            killer: Arc::new(Mutex::new(child.clone_killer())),
            closing: Arc::new(AtomicBool::new(false)),
        };
        let registered = self
            .sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))
            .and_then(|mut sessions| {
                if sessions.shutting_down {
                    return Err(AppError::conflict("终端正在关闭", "pty.shutdown"));
                }
                sessions.active.insert(session_id.clone(), handle.clone());
                Ok(())
            });
        if let Err(error) = registered {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        if let Err(error) = reap.send((child, handle)) {
            let (mut child, _handle) = error.0;
            let _ = self.kill(&session_id);
            let _ = child.kill();
            let _ = child.wait();
            return Err(AppError::internal(
                "PTY 回收线程已退出",
                "pty.thread_failed",
            ));
        }

        Ok(TerminalSession { id: session_id })
    }

    fn session(&self, session_id: &str) -> Result<PtySessionHandle, AppError> {
        self.sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?
            .active
            .get(session_id)
            .cloned()
            .ok_or_else(|| {
                AppError::not_found(
                    format!("终端会话不存在或已退出：{session_id}"),
                    "pty.not_found",
                )
            })
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), AppError> {
        let PtySessionHandle {
            writer, closing, ..
        } = self.session(session_id)?;
        let mut writer = writer
            .lock()
            .map_err(|_| AppError::internal("PTY 写入锁异常", "pty.write_failed"))?;
        let write_error = |e| AppError::internal(format!("写入 PTY 失败：{e}"), "pty.write_failed");
        let mut remaining = data.as_bytes();
        while !remaining.is_empty() {
            if closing.load(Ordering::Acquire) {
                return Err(AppError::not_found("终端会话已退出", "pty.not_found"));
            }
            match writer.write(remaining) {
                Ok(0) => return Err(write_error(io::ErrorKind::WriteZero.into())),
                Ok(written) => remaining = &remaining[written..],
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => thread::sleep(PTY_IO_RETRY),
                Err(e) => return Err(write_error(e)),
            }
        }
        writer.flush().map_err(write_error)
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), AppError> {
        let master = self.session(session_id)?.master;
        let master = master
            .lock()
            .map_err(|_| AppError::internal("PTY 尺寸锁异常", "pty.resize_failed"))?;
        master
            .resize(PtySize {
                rows: rows.clamp(5, 200),
                cols: cols.clamp(20, 500),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::internal(format!("调整 PTY 尺寸失败：{e}"), "pty.resize_failed"))
    }

    pub fn kill(&self, session_id: &str) -> Result<(), AppError> {
        let removed = self
            .sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?
            .active
            .remove(session_id);
        if let Some(handle) = removed {
            handle.signal_exit();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        let active = {
            let Ok(mut sessions) = self.sessions.lock() else {
                return;
            };
            sessions.shutting_down = true;
            std::mem::take(&mut sessions.active)
        };
        for handle in active.values() {
            handle.signal_exit();
        }
    }

    #[cfg(test)]
    pub fn active_count(&self) -> usize {
        self.sessions.lock().map(|g| g.active.len()).unwrap_or(0)
    }
}

impl Drop for PtyManager {
    fn drop(&mut self) {
        self.kill_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::default_profiles;
    use std::sync::mpsc;
    use std::time::Instant;

    #[test]
    fn windows_batch_uses_comspec_and_case_insensitive_path_overrides() {
        let dir = tempfile::TempDir::new().unwrap();
        let script = dir.path().join("claude.CMD");
        std::fs::write(&script, "").unwrap();
        let env = BTreeMap::from([
            (
                "Path".to_string(),
                dir.path().to_string_lossy().into_owned(),
            ),
            ("PaThExT".to_string(), ".EXE;CMD".to_string()),
        ]);
        let path = windows_env_value(&env, "PATH").unwrap();
        let pathext = windows_env_value(&env, "PATHEXT").unwrap();
        assert_eq!(
            resolve_windows_executable("claude", std::env::split_paths(path), pathext),
            Some(script)
        );

        let script = r"C:\Users\Studio User\npm\claude.CmD";
        let comspec = r"C:\Windows\System32\cmd.exe";
        let args = ["--prompt", "中文 参数", "", "a&b"].map(str::to_owned);
        let mut cmd = CommandBuilder::new(script);
        configure_windows_batch(&mut cmd, script, &args, Some(comspec)).unwrap();
        assert_eq!(
            cmd.get_argv().as_slice(),
            [
                comspec,
                "/D",
                "/S",
                "/V:OFF",
                "/C",
                "%YGG_PTY_BATCH_COMMAND%"
            ]
        );
        assert_eq!(
            cmd.get_env("YGG_PTY_BATCH_COMMAND")
                .and_then(|v| v.to_str()),
            Some(r#""C:\Users\Studio User\npm\claude.CmD" --prompt "中文 参数" "" "a&b""#)
        );

        let mut fallback = CommandBuilder::new("script.BAT");
        configure_windows_batch(&mut fallback, "script.BAT", &[], None).unwrap();
        assert_eq!(fallback.get_argv()[0], "cmd.exe");
        for bad in [
            "first\rsecond",
            "first\nsecond",
            "first\0second",
            "a\"b",
            "%ENV%",
            "!ENV!",
        ] {
            assert!(
                configure_windows_batch(&mut fallback, "script.BAT", &[bad.to_owned()], None)
                    .is_err()
            );
        }
        assert!(configure_windows_batch(&mut fallback, "first\nsecond.cmd", &[], None).is_err());

        let mut native = CommandBuilder::new("claude.exe");
        native.args(&args);
        let expected = native.get_argv().clone();
        configure_windows_batch(&mut native, "claude.exe", &args, None).unwrap();
        assert_eq!(native.get_argv(), &expected);
    }

    #[test]
    fn macos_locale_falls_back_only_without_an_effective_locale() {
        let mut cmd = CommandBuilder::new("zsh");
        cmd.env_clear();
        apply_macos_locale(&mut cmd);
        assert_eq!(
            cmd.get_env("LANG").and_then(|value| value.to_str()),
            Some("en_US.UTF-8")
        );

        for key in ["LANG", "LC_ALL", "LC_CTYPE"] {
            cmd.env_clear();
            cmd.env(key, "zh_CN.UTF-8");
            apply_macos_locale(&mut cmd);
            assert_eq!(
                cmd.get_env(key).and_then(|value| value.to_str()),
                Some("zh_CN.UTF-8")
            );
            if key != "LANG" {
                assert!(cmd.get_env("LANG").is_none());
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn version_manager_directories_include_newest_installed_nvm_bin() {
        let home = tempfile::TempDir::new().unwrap();
        for dir in [
            "v9.11.12/bin",
            "v22.9.1/bin",
            "v22.11.0/bin",
            "v100.0.0",
            "invalid/bin",
        ] {
            std::fs::create_dir_all(home.path().join(".nvm/versions/node").join(dir)).unwrap();
        }
        let dirs = common_user_bin_dirs(home.path().to_str(), None);
        for relative in [
            ".fnm/current/bin",
            ".local/share/mise/shims",
            ".asdf/shims",
            ".pyenv/shims",
            ".rbenv/shims",
            ".nvm/versions/node/v22.11.0/bin",
        ] {
            assert!(dirs.contains(&home.path().join(relative)));
        }
        assert_eq!(
            dirs.iter()
                .filter(|dir| dir.starts_with(home.path().join(".nvm")))
                .count(),
            1
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_conpty_launches_batch_with_spaced_and_chinese_arguments() {
        let root = tempfile::TempDir::new().unwrap();
        let dir = root.path().join("npm tools");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(
            dir.join("claude.cmd"),
            b"@echo off\r\nif not \"%~1\"==\"hello world\" exit /b 11\r\n\
              if not \"%~2\"==\"%YGG_TEST_EXPECTED_ARG%\" exit /b 12\r\nexit /b 7\r\n",
        )
        .unwrap();
        let profile = TerminalProfile {
            id: "batch".into(),
            name: "Batch".into(),
            command: "claude".into(),
            args: vec!["hello world".into(), "中文参数".into()],
            env: BTreeMap::from([
                ("Path".into(), dir.to_string_lossy().into_owned()),
                ("Pathext".into(), ".CMD".into()),
                ("YGG_TEST_EXPECTED_ARG".into(), "中文参数".into()),
            ]),
            cwd: root.path().to_str().map(str::to_owned),
            builtin: false,
        };
        let mgr = PtyManager::new();
        let (sent_data, data) = mpsc::channel();
        let (sent_exit, exit) = mpsc::channel();
        let session = mgr
            .spawn(
                &PtySpawnOptions {
                    profile_id: Some("batch".into()),
                    ..Default::default()
                },
                &[profile],
                None,
                move |_, text| {
                    let _ = sent_data.send(text);
                },
                move |_, code| {
                    let _ = sent_exit.send(code);
                },
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut output = String::new();
        loop {
            if let Ok(code) = exit.try_recv() {
                assert_eq!(code, 7, "{output:?}");
                break;
            }
            assert!(
                Instant::now() < deadline,
                "未收到批处理退出事件：{output:?}"
            );
            if let Ok(chunk) = data.recv_timeout(Duration::from_millis(20)) {
                if chunk.contains("\x1b[6n") {
                    let _ = mgr.write(&session.id, "\x1b[1;1R");
                }
                output.push_str(&chunk);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn pty_exit_is_delivered_while_a_descendant_still_holds_the_slave() {
        let mgr = PtyManager::new();
        let (sent_data, data) = mpsc::channel();
        let (sent_exit, exit) = mpsc::channel();
        mgr.spawn(
            &PtySpawnOptions {
                command: Some("/bin/sh".into()),
                args: Some(vec![
                    "-c".into(),
                    "trap '' HUP; sleep 3 & printf 'drained'; exit 23".into(),
                ]),
                ..Default::default()
            },
            &default_profiles(),
            None,
            move |_, text| {
                let _ = sent_data.send(text);
            },
            move |_, code| {
                let _ = sent_exit.send(code);
            },
        )
        .unwrap();
        assert_eq!(exit.recv_timeout(Duration::from_secs(2)).unwrap(), 23);
        let output: String = data.try_iter().collect();
        assert!(output.contains("drained"), "{output:?}");
        assert_eq!(mgr.active_count(), 0);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn blocked_pty_write_does_not_delay_resize_or_kill() {
        let mgr = Arc::new(PtyManager::new());
        let (sent_data, data) = mpsc::channel();
        let (sent_exit, exit) = mpsc::channel();
        let session = mgr
            .spawn(
                &PtySpawnOptions {
                    command: Some("/bin/sh".into()),
                    args: Some(vec![
                        "-c".into(),
                        "stty -echo -icanon; printf 'ready'; exec sleep 10".into(),
                    ]),
                    ..Default::default()
                },
                &default_profiles(),
                None,
                move |_, text| {
                    let _ = sent_data.send(text);
                },
                move |_, code| {
                    let _ = sent_exit.send(code);
                },
            )
            .unwrap();
        let mut received = String::new();
        while !received.contains("ready") {
            received.push_str(&data.recv_timeout(Duration::from_secs(2)).unwrap());
        }

        let (write_done, write_result) = mpsc::channel();
        let writer = Arc::clone(&mgr);
        let writer_id = session.id.clone();
        thread::spawn(move || {
            let _ = write_done.send(writer.write(&writer_id, &"x".repeat(2 * 1024 * 1024)));
        });
        assert!(matches!(
            write_result.recv_timeout(Duration::from_millis(100)),
            Err(mpsc::RecvTimeoutError::Timeout)
        ));

        let (controls_done, controls) = mpsc::channel();
        let controller = Arc::clone(&mgr);
        thread::spawn(move || {
            let _ = controls_done.send(
                controller
                    .resize(&session.id, 110, 32)
                    .and_then(|()| controller.kill(&session.id)),
            );
        });
        controls
            .recv_timeout(Duration::from_secs(2))
            .unwrap()
            .unwrap();
        exit.recv_timeout(Duration::from_secs(2)).unwrap();
        let _ = write_result.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(mgr.active_count(), 0);
    }

    #[test]
    fn utf8_stream_decoder_preserves_split_multibyte_chinese() {
        let sample = "世界树：雾港终端测试✓";
        let bytes = sample.as_bytes();
        let mut decoder = Utf8StreamDecoder::default();
        let mut rebuilt = String::new();
        // 故意按 1 字节步长逐字节喂入，最严苛地验证多字节 UTF-8 边界无乱码
        for b in bytes {
            rebuilt.push_str(&decoder.push(&[*b]));
        }
        rebuilt.push_str(&decoder.finish());
        assert_eq!(rebuilt, sample);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn real_pty_io_utf8_resize_exit_code_and_kill_cleanup() {
        let mgr = PtyManager::new();
        let profiles = default_profiles();

        // 1. 真实 PTY 启动 /bin/sh，写入含中文命令、resize 并正常退出（退出码 7）
        let (tx_data, rx_data) = mpsc::channel::<String>();
        let (tx_exit, rx_exit) = mpsc::channel::<i32>();

        let session = mgr
            .spawn(
                &PtySpawnOptions {
                    cols: Some(80),
                    rows: Some(24),
                    command: Some("/bin/sh".to_string()),
                    args: Some(vec![]),
                    cwd: None,
                    profile_id: None,
                },
                &profiles,
                None,
                move |_sid, chunk| {
                    let _ = tx_data.send(chunk);
                },
                move |_sid, code| {
                    let _ = tx_exit.send(code);
                },
            )
            .expect("spawn sh");

        mgr.resize(&session.id, 110, 32).expect("resize");
        mgr.write(&session.id, "printf '你好世界树_PTY_OK\\n'; exit 7\n")
            .expect("write");

        let exit_code = rx_exit
            .recv_timeout(Duration::from_secs(5))
            .expect("should receive exit code");
        assert_eq!(exit_code, 7);

        let mut output = String::new();
        while let Ok(chunk) = rx_data.try_recv() {
            output.push_str(&chunk);
        }
        assert!(
            output.contains("你好世界树_PTY_OK"),
            "PTY 回读输出应包含无乱码中文标记，实际：{output:?}"
        );

        // 等待会话从活跃表清理
        let deadline = Instant::now() + Duration::from_secs(2);
        while mgr.active_count() > 0 && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(mgr.active_count(), 0);

        // 2. 启动常驻子进程并验证主动 kill 回收（无残留）
        let (tx_kill_exit, rx_kill_exit) = mpsc::channel::<i32>();
        let long_session = mgr
            .spawn(
                &PtySpawnOptions {
                    cols: Some(80),
                    rows: Some(24),
                    command: Some("/bin/sh".to_string()),
                    args: Some(vec!["-c".to_string(), "sleep 30".to_string()]),
                    cwd: None,
                    profile_id: None,
                },
                &profiles,
                None,
                |_sid, _chunk| {},
                move |_sid, code| {
                    let _ = tx_kill_exit.send(code);
                },
            )
            .expect("spawn sleeper");

        assert_eq!(mgr.active_count(), 1);
        mgr.kill(&long_session.id).expect("kill");
        assert_eq!(mgr.active_count(), 0);

        // 回收线程在 child.wait() 回收子进程后触发 exit 回调
        let _ = rx_kill_exit
            .recv_timeout(Duration::from_secs(5))
            .expect("killed child should be reaped cleanly");
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn parse_null_separated_env_filters_transient_vars_and_preserves_multiline() {
        let raw = b"Welcome banner\nPATH=/opt/homebrew/bin:/usr/bin\0\
            SHLVL=3\0\
            PWD=/tmp/old\0\
            OLDPWD=/\0\
            _=/usr/bin/env\0\
            TERM=dumb\0\
            COLORTERM=24bit\0\
            MULTILINE_NOTE=line1\nline2=still_val\0\
            USER_CUSTOM=hello_world\0\
            BROKEN_LINE_WITHOUT_EQ\0";

        let parsed = parse_null_separated_env(raw);
        assert_eq!(
            parsed.get("PATH").map(String::as_str),
            Some("/opt/homebrew/bin:/usr/bin")
        );
        assert_eq!(
            parsed.get("MULTILINE_NOTE").map(String::as_str),
            Some("line1\nline2=still_val")
        );
        assert_eq!(
            parsed.get("USER_CUSTOM").map(String::as_str),
            Some("hello_world")
        );
        for transient in ["SHLVL", "PWD", "OLDPWD", "_", "TERM", "COLORTERM"] {
            assert!(
                !parsed.contains_key(transient),
                "应过滤瞬态会话变量 {transient}"
            );
        }
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn merge_unix_paths_deduplicates_login_process_and_common_user_bin_dirs() {
        let merged = merge_unix_paths(
            Some("/custom/login/bin:/opt/homebrew/bin/:/usr/bin"),
            Some("/usr/bin:/process/bin:/home/tester/.cargo/bin"),
            Some("/home/tester"),
            Some("tester"),
            |_| true,
        );
        let parts: Vec<&str> = merged.split(':').collect();

        // 优先级顺序：登录 PATH 在前，其次进程 PATH，最后常见用户目录
        assert_eq!(parts[0], "/custom/login/bin");
        assert_eq!(parts[1], "/opt/homebrew/bin");
        assert_eq!(parts[2], "/usr/bin");
        assert_eq!(parts[3], "/process/bin");
        assert_eq!(parts[4], "/home/tester/.cargo/bin");

        // 无重复项
        let unique: HashSet<&str> = parts.iter().copied().collect();
        assert_eq!(unique.len(), parts.len(), "合并后的 PATH 不得含重复目录");

        // 覆盖 macOS Homebrew / 通用 / 用户级工具 / NixOS 白名单目录
        for expected in [
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "/usr/local/sbin",
            "/home/tester/.local/bin",
            "/home/tester/.cargo/bin",
            "/home/tester/.bun/bin",
            "/home/tester/.volta/bin",
            "/home/tester/.npm-global/bin",
            "/home/tester/.yarn/bin",
            "/home/tester/.pnpm",
            "/home/tester/go/bin",
            "/home/tester/.nix-profile/bin",
            "/etc/profiles/per-user/tester/bin",
            "/run/current-system/sw/bin",
            "/nix/var/nix/profiles/default/bin",
        ] {
            assert!(
                parts.contains(&expected),
                "合并 PATH 应包含常见用户目录 {expected}，实际：{merged}"
            );
        }

        // dir_exists 返回 false 时仅保留 login + process PATH
        let filtered = merge_unix_paths(
            Some("/only/login"),
            Some("/only/proc"),
            Some("/home/tester"),
            Some("tester"),
            |_| false,
        );
        assert_eq!(filtered, "/only/login:/only/proc");
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn probe_command_timeout_kills_slow_process_promptly() {
        let started = Instant::now();
        let res =
            run_command_with_timeout("/bin/sh", &["-c", "sleep 10"], Duration::from_millis(150));
        assert!(res.is_none(), "超时探测应返回 None");
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "超时探测应立即终止子进程而非阻塞，耗时：{:?}",
            started.elapsed()
        );
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn bare_command_resolves_via_merged_path_and_custom_env_overrides_in_real_pty() {
        use std::os::unix::fs::PermissionsExt;
        use tempfile::TempDir;

        let dir_non_exec = TempDir::new().expect("temp non-exec");
        let dir_exec = TempDir::new().expect("temp exec");
        let dir_cwd = TempDir::new().expect("temp cwd");

        let tool_name = "ygg-test-bare-cli";
        // 前置目录放一个不可执行同名文件，验证解析器检查可执行位并跳过
        let decoy = dir_non_exec.path().join(tool_name);
        std::fs::write(&decoy, "#!/bin/sh\necho DECOY\n").expect("write decoy");
        std::fs::set_permissions(&decoy, std::fs::Permissions::from_mode(0o644))
            .expect("chmod 644");

        // 后续目录放真实可执行脚本，打印自定义 env、覆盖键与 pwd
        let real_bin = dir_exec.path().join(tool_name);
        let script = "#!/bin/sh\n\
            printf 'TOOL_OK arg=%s custom=%s override=%s cwd=%s\\n' \"$1\" \"$YGG_CUSTOM_TOKEN\" \"$YGG_OVERRIDE_KEY\" \"$(pwd)\"\n";
        std::fs::write(&real_bin, script).expect("write script");
        std::fs::set_permissions(&real_bin, std::fs::Permissions::from_mode(0o755))
            .expect("chmod 755");

        let merged_path = merge_unix_paths(
            Some(&format!(
                "{}:{}",
                dir_non_exec.path().display(),
                dir_exec.path().display()
            )),
            std::env::var("PATH").ok().as_deref(),
            None,
            None,
            |_| false,
        );
        let resolved = resolve_executable_in_path(tool_name, &merged_path)
            .expect("应沿合并 PATH 解析出真实可执行绝对路径");
        assert_eq!(PathBuf::from(&resolved), real_bin);

        // 通过自定义配置档以裸命令名在真实 PTY 中运行，同时验证自定义 env 透传/覆盖与 cwd 生效
        let mut custom_env = BTreeMap::new();
        custom_env.insert("PATH".to_string(), merged_path);
        custom_env.insert("YGG_CUSTOM_TOKEN".to_string(), "token-42".to_string());
        custom_env.insert("YGG_OVERRIDE_KEY".to_string(), "profile-wins".to_string());
        custom_env.insert("COLORTERM".to_string(), "custom-override".to_string());

        let custom_profile = TerminalProfile {
            id: "custom-bare-tool".to_string(),
            name: "Bare Tool".to_string(),
            command: tool_name.to_string(),
            args: vec!["hello world".to_string()],
            env: custom_env,
            cwd: Some(dir_cwd.path().to_string_lossy().into_owned()),
            builtin: false,
        };

        let mgr = PtyManager::new();
        let (tx_data, rx_data) = mpsc::channel::<String>();
        let (tx_exit, rx_exit) = mpsc::channel::<i32>();

        let _session = mgr
            .spawn(
                &PtySpawnOptions {
                    cols: Some(120),
                    rows: Some(24),
                    command: None,
                    args: None,
                    cwd: None,
                    profile_id: Some("custom-bare-tool".to_string()),
                },
                &[custom_profile],
                None,
                move |_sid, chunk| {
                    let _ = tx_data.send(chunk);
                },
                move |_sid, code| {
                    let _ = tx_exit.send(code);
                },
            )
            .expect("spawn bare command profile in real PTY");

        let exit_code = rx_exit
            .recv_timeout(Duration::from_secs(5))
            .expect("bare tool should exit cleanly");
        assert_eq!(exit_code, 0);

        let mut output = String::new();
        while let Ok(chunk) = rx_data.try_recv() {
            output.push_str(&chunk);
        }
        let expected_cwd = std::fs::canonicalize(dir_cwd.path()).expect("canonicalize cwd");
        assert!(
            output.contains("TOOL_OK arg=hello world custom=token-42 override=profile-wins"),
            "裸命令与自定义 env 应在真实 PTY 中生效，实际输出：{output:?}"
        );
        assert!(
            output.contains(&expected_cwd.to_string_lossy().into_owned())
                || output.contains(&dir_cwd.path().to_string_lossy().into_owned()),
            "配置档自定义 cwd 应在真实 PTY 中生效，实际输出：{output:?}"
        );

        // 同时验证自定义 env 可覆盖默认注入的同名键（COLORTERM）
        let mut override_env = BTreeMap::new();
        override_env.insert("COLORTERM".to_string(), "profile-colorterm".to_string());
        let override_profile = TerminalProfile {
            id: "override-check".to_string(),
            name: "Override Check".to_string(),
            command: "/bin/sh".to_string(),
            args: vec![
                "-c".to_string(),
                "printf 'CT=%s\\n' \"$COLORTERM\"".to_string(),
            ],
            env: override_env,
            cwd: None,
            builtin: false,
        };
        let (tx2_data, rx2_data) = mpsc::channel::<String>();
        let (tx2_exit, rx2_exit) = mpsc::channel::<i32>();
        let _s2 = mgr
            .spawn(
                &PtySpawnOptions {
                    profile_id: Some("override-check".to_string()),
                    ..Default::default()
                },
                &[override_profile],
                None,
                move |_sid, chunk| {
                    let _ = tx2_data.send(chunk);
                },
                move |_sid, code| {
                    let _ = tx2_exit.send(code);
                },
            )
            .expect("spawn override check");
        assert_eq!(
            rx2_exit.recv_timeout(Duration::from_secs(5)).expect("exit"),
            0
        );
        let mut out2 = String::new();
        while let Ok(chunk) = rx2_data.try_recv() {
            out2.push_str(&chunk);
        }
        assert!(
            out2.contains("CT=profile-colorterm"),
            "自定义 env 应覆盖默认注入的同名键 COLORTERM，实际输出：{out2:?}"
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn real_pty_io_utf8_resize_exit_code_and_kill_cleanup() {
        let mgr = PtyManager::new();
        let profiles = default_profiles();

        // 1. 真实 ConPTY 启动 cmd.exe /C，响应 ConPTY INHERIT_CURSOR 的 DSR 查询（\x1b[6n -> \x1b[1;1R），验证输出与退出码 7
        let (tx_data, rx_data) = mpsc::channel::<String>();
        let (tx_exit, rx_exit) = mpsc::channel::<i32>();

        let session = mgr
            .spawn(
                &PtySpawnOptions {
                    cols: Some(80),
                    rows: Some(24),
                    command: Some("cmd.exe".to_string()),
                    args: Some(vec![
                        "/Q".to_string(),
                        "/C".to_string(),
                        "echo YGG_PTY_WIN_OK & exit 7".to_string(),
                    ]),
                    cwd: None,
                    profile_id: None,
                },
                &profiles,
                None,
                move |_sid, chunk| {
                    let _ = tx_data.send(chunk);
                },
                move |_sid, code| {
                    let _ = tx_exit.send(code);
                },
            )
            .expect("spawn cmd.exe");

        let mut output = String::new();
        let mut exit_code: Option<i32> = None;
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            while let Ok(chunk) = rx_data.try_recv() {
                if chunk.contains("\x1b[6n") {
                    let _ = mgr.write(&session.id, "\x1b[1;1R");
                }
                output.push_str(&chunk);
            }
            if let Ok(code) = rx_exit.try_recv() {
                exit_code = Some(code);
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        while let Ok(chunk) = rx_data.try_recv() {
            output.push_str(&chunk);
        }

        assert_eq!(exit_code, Some(7), "应收到退出码 7，已收到输出：{output:?}");
        assert!(
            output.contains("YGG_PTY_WIN_OK"),
            "Windows ConPTY 回读输出应包含标记，实际：{output:?}"
        );

        let clean_deadline = Instant::now() + Duration::from_secs(2);
        while mgr.active_count() > 0 && Instant::now() < clean_deadline {
            thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(mgr.active_count(), 0);

        // 2. 启动常驻交互式 cmd.exe /Q /K，验证 resize、写入与主动 kill 回收（无残留子进程）
        let (tx_kill_data, rx_kill_data) = mpsc::channel::<String>();
        let (tx_kill_exit, rx_kill_exit) = mpsc::channel::<i32>();
        let long_session = mgr
            .spawn(
                &PtySpawnOptions {
                    cols: Some(80),
                    rows: Some(24),
                    command: Some("cmd.exe".to_string()),
                    args: Some(vec!["/Q".to_string(), "/K".to_string()]),
                    cwd: None,
                    profile_id: None,
                },
                &profiles,
                None,
                move |_sid, chunk| {
                    let _ = tx_kill_data.send(chunk);
                },
                move |_sid, code| {
                    let _ = tx_kill_exit.send(code);
                },
            )
            .expect("spawn waiting cmd.exe");

        if let Ok(first) = rx_kill_data.recv_timeout(Duration::from_secs(2)) {
            if first.contains("\x1b[6n") {
                let _ = mgr.write(&long_session.id, "\x1b[1;1R");
            }
        }
        mgr.resize(&long_session.id, 110, 32).expect("resize");
        mgr.write(&long_session.id, "echo YGG_INPUT_OK\r\n")
            .expect("write");

        assert_eq!(mgr.active_count(), 1);
        mgr.kill(&long_session.id).expect("kill");
        assert_eq!(mgr.active_count(), 0);

        let _ = rx_kill_exit
            .recv_timeout(Duration::from_secs(10))
            .expect("killed child should be reaped cleanly");
    }
}
