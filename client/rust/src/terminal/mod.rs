use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TerminalOutputEventKind {
    Output,
    Exited,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerminalOutputEvent {
    pub session_id: String,
    pub kind: TerminalOutputEventKind,
    pub data: String,
    pub exit_code: Option<i32>,
}

/// 增量 UTF-8 解码器（与 `llm::SseParser` 增量 UTF-8 解码逻辑对齐）：
/// 防止多字节汉字或 Emoji 跨 PTY 读缓冲边界时被截断为 `U+FFFD`。
#[derive(Debug, Default)]
pub struct IncrementalUtf8Decoder {
    pending: Vec<u8>,
}

impl IncrementalUtf8Decoder {
    pub fn push_bytes(&mut self, chunk: &[u8]) -> String {
        if chunk.is_empty() {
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
                    let valid_up_to = err.valid_up_to();
                    if valid_up_to > 0 {
                        if let Ok(valid) = std::str::from_utf8(&self.pending[..valid_up_to]) {
                            out.push_str(valid);
                        }
                    }
                    if let Some(error_len) = err.error_len() {
                        // 确认为非法字节序列，替换为 U+FFFD 后继续解码剩余字节
                        out.push('\u{FFFD}');
                        self.pending.drain(..valid_up_to + error_len);
                        if self.pending.is_empty() {
                            break;
                        }
                    } else {
                        // 尾部是不完整的多字节 UTF-8 序列，留待下次读取补全
                        if valid_up_to > 0 {
                            self.pending.drain(..valid_up_to);
                        }
                        break;
                    }
                }
            }
        }
        out
    }

    pub fn flush(&mut self) -> String {
        if self.pending.is_empty() {
            return String::new();
        }
        let leftover = std::mem::take(&mut self.pending);
        String::from_utf8_lossy(&leftover).into_owned()
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop {
    use std::collections::HashMap;
    use std::fs;
    use std::io::{Read, Write};
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::thread;

    use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

    use super::{IncrementalUtf8Decoder, TerminalOutputEvent, TerminalOutputEventKind};

    static NEXT_INSTANCE_ID: AtomicU64 = AtomicU64::new(1);

    struct TerminalSession {
        instance_id: u64,
        master: Box<dyn MasterPty + Send>,
        writer: Box<dyn Write + Send>,
        child: Arc<Mutex<Box<dyn Child + Send + Sync>>>,
        closed: Arc<AtomicBool>,
    }

    static SESSIONS: OnceLock<Mutex<HashMap<String, TerminalSession>>> = OnceLock::new();

    fn registry() -> &'static Mutex<HashMap<String, TerminalSession>> {
        SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn resolve_shell_program(shell_override: Option<&str>) -> String {
        if let Some(custom) = shell_override.map(str::trim).filter(|s| !s.is_empty()) {
            return custom.to_string();
        }
        #[cfg(windows)]
        {
            if let Ok(comspec) = std::env::var("COMSPEC") {
                if !comspec.trim().is_empty() {
                    return comspec;
                }
            }
            "powershell.exe".to_string()
        }
        #[cfg(not(windows))]
        {
            if let Ok(shell) = std::env::var("SHELL") {
                let trimmed = shell.trim();
                if !trimmed.is_empty() && Path::new(trimmed).exists() {
                    return trimmed.to_string();
                }
            }
            for fallback in ["/bin/zsh", "/bin/bash", "/bin/sh"] {
                if Path::new(fallback).exists() {
                    return fallback.to_string();
                }
            }
            "/bin/sh".to_string()
        }
    }

    fn validate_cwd(cwd: &str) -> Result<std::path::PathBuf, String> {
        let trimmed = cwd.trim();
        if trimmed.is_empty() {
            return Err("终端工作目录不能为空".to_string());
        }
        let path = Path::new(trimmed);
        let meta =
            fs::metadata(path).map_err(|e| format!("终端工作目录不可访问 {trimmed}：{e}"))?;
        if !meta.is_dir() {
            return Err(format!("终端工作目录不是普通目录：{trimmed}"));
        }
        let canonical =
            fs::canonicalize(path).map_err(|e| format!("无法规范化终端工作目录 {trimmed}：{e}"))?;
        Ok(crate::workspace::strip_windows_verbatim_prefix(&canonical))
    }

    pub fn spawn_with_callback<F>(
        session_id: String,
        cwd: String,
        cols: u16,
        rows: u16,
        shell_override: Option<String>,
        mut on_event: F,
    ) -> Result<(), String>
    where
        F: FnMut(TerminalOutputEvent) -> Result<(), String> + Send + 'static,
    {
        let clean_id = session_id.trim().to_string();
        if clean_id.is_empty() {
            return Err("终端 session_id 不能为空".to_string());
        }
        let canonical_cwd = validate_cwd(&cwd)?;
        let safe_cols = cols.max(20);
        let safe_rows = rows.max(5);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: safe_rows,
                cols: safe_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("创建 PTY 终端失败：{e}"))?;

        let shell = resolve_shell_program(shell_override.as_deref());
        let mut cmd = CommandBuilder::new(&shell);
        cmd.cwd(&canonical_cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        #[cfg(not(windows))]
        {
            if std::env::var("LANG").is_err() {
                cmd.env("LANG", "zh_CN.UTF-8");
            }
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("启动终端 Shell ({shell}) 失败：{e}"))?;
        // 立刻释放 slave 端，确保子进程退出后 master reader 立即收到 EOF
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("克隆 PTY 读取句柄失败：{e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("获取 PTY 写入句柄失败：{e}"))?;

        let child_arc: Arc<Mutex<Box<dyn Child + Send + Sync>>> = Arc::new(Mutex::new(child));
        let closed_flag = Arc::new(AtomicBool::new(false));
        let instance_id = NEXT_INSTANCE_ID.fetch_add(1, Ordering::Relaxed);

        // 若复用同一 session_id，先终止旧会话
        let _ = kill_session(&clean_id);

        {
            let mut map = registry()
                .lock()
                .map_err(|_| "锁定终端会话表失败".to_string())?;
            map.insert(
                clean_id.clone(),
                TerminalSession {
                    instance_id,
                    master: pair.master,
                    writer,
                    child: Arc::clone(&child_arc),
                    closed: Arc::clone(&closed_flag),
                },
            );
        }

        let reader_session_id = clean_id.clone();
        let reader_child = Arc::clone(&child_arc);
        let reader_closed = Arc::clone(&closed_flag);

        let spawn_result = thread::Builder::new()
            .name(format!("ygg-pty-reader-{reader_session_id}"))
            .spawn(move || {
                let mut decoder = IncrementalUtf8Decoder::default();
                let mut buf = [0u8; 4096];
                let mut sink_closed = false;

                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let text = decoder.push_bytes(&buf[..n]);
                            if !text.is_empty()
                                && on_event(TerminalOutputEvent {
                                    session_id: reader_session_id.clone(),
                                    kind: TerminalOutputEventKind::Output,
                                    data: text,
                                    exit_code: None,
                                })
                                .is_err()
                            {
                                sink_closed = true;
                                reader_closed.store(true, Ordering::SeqCst);
                                break;
                            }
                        }
                        Err(err) => {
                            if !reader_closed.load(Ordering::SeqCst)
                                && on_event(TerminalOutputEvent {
                                    session_id: reader_session_id.clone(),
                                    kind: TerminalOutputEventKind::Error,
                                    data: format!("PTY 读取结束：{err}"),
                                    exit_code: None,
                                })
                                .is_err()
                            {
                                sink_closed = true;
                                reader_closed.store(true, Ordering::SeqCst);
                            }
                            break;
                        }
                    }
                }

                // 先释放 master reader 句柄再回收子进程，避免读句柄阻塞子进程退出或与 kill_session 死锁
                drop(reader);

                if !sink_closed {
                    let tail = decoder.flush();
                    if !tail.is_empty()
                        && on_event(TerminalOutputEvent {
                            session_id: reader_session_id.clone(),
                            kind: TerminalOutputEventKind::Output,
                            data: tail,
                            exit_code: None,
                        })
                        .is_err()
                    {
                        sink_closed = true;
                        reader_closed.store(true, Ordering::SeqCst);
                    }
                }

                // 回收子进程退出码，防止僵尸进程；若下游流已断开或已请求关闭，先强杀再 wait 彻底杜绝死锁
                let exit_code = if let Ok(mut guard) = reader_child.lock() {
                    match guard.try_wait() {
                        Ok(Some(status)) => Some(status.exit_code() as i32),
                        Ok(None) => {
                            if sink_closed || reader_closed.load(Ordering::SeqCst) {
                                let _ = guard.kill();
                            }
                            guard.wait().ok().map(|s| s.exit_code() as i32)
                        }
                        Err(_) => None,
                    }
                } else {
                    None
                };

                // 严格按 instance_id + Arc::ptr_eq 校验身份，防止旧读线程误删已复用的同名新会话
                if let Ok(mut map) = registry().lock() {
                    if map.get(&reader_session_id).is_some_and(|s| {
                        s.instance_id == instance_id && Arc::ptr_eq(&s.closed, &reader_closed)
                    }) {
                        map.remove(&reader_session_id);
                    }
                }

                if !sink_closed {
                    let _ = on_event(TerminalOutputEvent {
                        session_id: reader_session_id,
                        kind: TerminalOutputEventKind::Exited,
                        data: String::new(),
                        exit_code,
                    });
                }
            });

        if let Err(e) = spawn_result {
            closed_flag.store(true, Ordering::SeqCst);
            if let Ok(mut map) = registry().lock() {
                if map
                    .get(&clean_id)
                    .is_some_and(|s| s.instance_id == instance_id)
                {
                    map.remove(&clean_id);
                }
            }
            if let Ok(mut guard) = child_arc.lock() {
                let _ = guard.kill();
                let _ = guard.wait();
            }
            return Err(format!("启动 PTY 后台读线程失败：{e}"));
        }

        Ok(())
    }

    pub fn write_session(session_id: &str, data: &str) -> Result<(), String> {
        let mut map = registry()
            .lock()
            .map_err(|_| "锁定终端会话表失败".to_string())?;
        let session = map
            .get_mut(session_id)
            .ok_or_else(|| format!("终端会话不存在或已关闭：{session_id}"))?;
        session
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("写入终端失败：{e}"))?;
        session
            .writer
            .flush()
            .map_err(|e| format!("刷新终端输入失败：{e}"))?;
        Ok(())
    }

    pub fn resize_session(session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let map = registry()
            .lock()
            .map_err(|_| "锁定终端会话表失败".to_string())?;
        let session = map
            .get(session_id)
            .ok_or_else(|| format!("终端会话不存在或已关闭：{session_id}"))?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("调整终端尺寸失败：{e}"))?;
        Ok(())
    }

    pub fn kill_session(session_id: &str) -> Result<bool, String> {
        let removed = {
            let mut map = registry()
                .lock()
                .map_err(|_| "锁定终端会话表失败".to_string())?;
            map.remove(session_id)
        };
        let Some(session) = removed else {
            return Ok(false);
        };
        session.closed.store(true, Ordering::SeqCst);
        if let Ok(mut child) = session.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        drop(session.writer);
        drop(session.master);
        Ok(true)
    }

    pub fn active_session_count() -> usize {
        registry().lock().map(|m| m.len()).unwrap_or(0)
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile {
    use super::TerminalOutputEvent;

    pub fn spawn_with_callback<F>(
        _session_id: String,
        _cwd: String,
        _cols: u16,
        _rows: u16,
        _shell_override: Option<String>,
        _on_event: F,
    ) -> Result<(), String>
    where
        F: FnMut(TerminalOutputEvent) -> Result<(), String> + Send + 'static,
    {
        Err("移动端目标不包含内置 PTY 终端支持，请在桌面端使用内置多终端".to_string())
    }

    pub fn write_session(_session_id: &str, _data: &str) -> Result<(), String> {
        Err("移动端目标不包含内置 PTY 终端支持".to_string())
    }

    pub fn resize_session(_session_id: &str, _cols: u16, _rows: u16) -> Result<(), String> {
        Err("移动端目标不包含内置 PTY 终端支持".to_string())
    }

    pub fn kill_session(_session_id: &str) -> Result<bool, String> {
        Ok(false)
    }

    pub fn active_session_count() -> usize {
        0
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use desktop as imp;
#[cfg(any(target_os = "android", target_os = "ios"))]
use mobile as imp;

pub fn terminal_spawn_with_callback<F>(
    session_id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    shell_override: Option<String>,
    on_event: F,
) -> Result<(), String>
where
    F: FnMut(TerminalOutputEvent) -> Result<(), String> + Send + 'static,
{
    imp::spawn_with_callback(session_id, cwd, cols, rows, shell_override, on_event)
}

pub fn terminal_write(session_id: &str, data: &str) -> Result<(), String> {
    imp::write_session(session_id, data)
}

pub fn terminal_resize(session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
    imp::resize_session(session_id, cols, rows)
}

pub fn terminal_kill(session_id: &str) -> Result<bool, String> {
    imp::kill_session(session_id)
}

pub fn active_session_count() -> usize {
    imp::active_session_count()
}

#[cfg(test)]
mod tests {
    use super::IncrementalUtf8Decoder;

    #[test]
    fn incremental_utf8_preserves_split_multibyte_cjk() {
        let sample = "桃园结义·世界树终端UTF8测试";
        let bytes = sample.as_bytes();
        let mut decoder = IncrementalUtf8Decoder::default();
        let mut rebuilt = String::new();
        // 故意按 1 字节 / 2 字节不对齐切分多字节 UTF-8 字符
        for chunk in bytes.chunks(2) {
            rebuilt.push_str(&decoder.push_bytes(chunk));
        }
        rebuilt.push_str(&decoder.flush());
        assert_eq!(rebuilt, sample);
        assert!(!rebuilt.contains('\u{FFFD}'));
    }
}
