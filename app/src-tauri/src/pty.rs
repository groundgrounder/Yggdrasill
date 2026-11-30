use crate::error::AppError;
use crate::profiles::{resolve_spawn_argv, PtySpawnOptions, TerminalProfile};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use uuid::Uuid;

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

struct PtySessionHandle {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySessionHandle>>>,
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
        let (program, args) = resolve_spawn_argv(profiles, options)?;
        let cols = options.cols.unwrap_or(80).clamp(20, 500);
        let rows = options.rows.unwrap_or(24).clamp(5, 200);

        let effective_cwd = match options
            .cwd
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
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

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::internal(format!("创建 PTY 失败：{e}"), "pty.open_failed"))?;

        let mut cmd = CommandBuilder::new(&program);
        cmd.args(&args);
        cmd.cwd(&effective_cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");

        let mut child = pair.slave.spawn_command(cmd).map_err(|e| {
            AppError::bad_request(
                format!("启动终端命令失败（{program}）：{e}"),
                "pty.spawn_failed",
            )
        })?;
        // 立即释放 slave 端句柄，确保子进程退出时 master 读取正常收到 EOF
        drop(pair.slave);

        let killer = child.clone_killer();
        let mut reader = pair.master.try_clone_reader().map_err(|e| {
            AppError::internal(format!("获取 PTY 读取流失败：{e}"), "pty.reader_failed")
        })?;
        let writer = pair.master.take_writer().map_err(|e| {
            AppError::internal(format!("获取 PTY 写入流失败：{e}"), "pty.writer_failed")
        })?;

        let session_id = format!("pty-{}", Uuid::new_v4().simple());
        {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?;
            guard.insert(
                session_id.clone(),
                PtySessionHandle {
                    writer,
                    master: pair.master,
                    killer,
                },
            );
        }

        let sessions_ref = Arc::clone(&self.sessions);
        let sid_for_reader = session_id.clone();
        let sid_for_waiter = session_id.clone();

        let reader_handle = thread::Builder::new()
            .name(format!("ygg-pty-r-{}", &session_id[4..12]))
            .spawn(move || {
                let mut decoder = Utf8StreamDecoder::default();
                let mut buf = [0u8; 4096];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let text = decoder.push(&buf[..n]);
                            if !text.is_empty() {
                                on_data(sid_for_reader.clone(), text);
                            }
                        }
                        Err(_) => break,
                    }
                }
                let tail = decoder.finish();
                if !tail.is_empty() {
                    on_data(sid_for_reader, tail);
                }
            })
            .map_err(|e| {
                if let Ok(mut guard) = self.sessions.lock() {
                    if let Some(mut handle) = guard.remove(&session_id) {
                        let _ = handle.killer.kill();
                    }
                }
                AppError::internal(format!("启动 PTY 读取线程失败：{e}"), "pty.thread_failed")
            })?;

        thread::Builder::new()
            .name(format!("ygg-pty-w-{}", &session_id[4..12]))
            .spawn(move || {
                let exit_code = match child.wait() {
                    Ok(status) => status.exit_code() as i32,
                    Err(_) => -1,
                };
                // 在 Windows ConPTY 下需先释放 master（触发 ClosePseudoConsole）以通知读取管道 EOF；
                // Unix 下 reader 持有独立 dup fd，释放 master 不影响读完残余输出缓冲。
                let removed = sessions_ref
                    .lock()
                    .ok()
                    .and_then(|mut guard| guard.remove(&sid_for_waiter));
                drop(removed);
                let _ = reader_handle.join();
                on_exit(sid_for_waiter, exit_code);
            })
            .map_err(|e| {
                if let Ok(mut guard) = self.sessions.lock() {
                    if let Some(mut handle) = guard.remove(&session_id) {
                        let _ = handle.killer.kill();
                    }
                }
                AppError::internal(format!("启动 PTY 回收线程失败：{e}"), "pty.thread_failed")
            })?;

        Ok(TerminalSession { id: session_id })
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), AppError> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?;
        let handle = guard.get_mut(session_id).ok_or_else(|| {
            AppError::not_found(
                format!("终端会话不存在或已退出：{session_id}"),
                "pty.not_found",
            )
        })?;
        handle
            .writer
            .write_all(data.as_bytes())
            .and_then(|_| handle.writer.flush())
            .map_err(|e| AppError::internal(format!("写入 PTY 失败：{e}"), "pty.write_failed"))
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), AppError> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?;
        let handle = guard.get(session_id).ok_or_else(|| {
            AppError::not_found(
                format!("终端会话不存在或已退出：{session_id}"),
                "pty.not_found",
            )
        })?;
        handle
            .master
            .resize(PtySize {
                rows: rows.clamp(5, 200),
                cols: cols.clamp(20, 500),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::internal(format!("调整 PTY 尺寸失败：{e}"), "pty.resize_failed"))
    }

    pub fn kill(&self, session_id: &str) -> Result<(), AppError> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| AppError::internal("终端会话表锁异常", "pty.lock"))?;
        if let Some(mut handle) = guard.remove(session_id) {
            let _ = handle.killer.kill();
            drop(handle);
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_, mut handle) in guard.drain() {
                let _ = handle.killer.kill();
            }
        }
    }

    #[cfg(test)]
    pub fn active_count(&self) -> usize {
        self.sessions.lock().map(|g| g.len()).unwrap_or(0)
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
    use std::time::{Duration, Instant};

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
