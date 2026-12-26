use std::time::Duration;

use super::model::{ExitOutcome, RuntimeResult, SessionConfig, Timeouts};

/// stdout 可按任意字节分片到达；EOF 代表传输层结束屏障。
pub enum TransportEvent {
    Bytes(Vec<u8>),
    Eof,
}

pub trait Transport: Send {
    /// 发送一条完整的换行结尾 JSON 帧。
    fn send(&mut self, frame: Vec<u8>) -> RuntimeResult<()>;
    fn receive(&mut self, timeout: Duration) -> RuntimeResult<Option<TransportEvent>>;
    /// 关闭 stdin 并回收子进程（即使前期出现错误也须保证回收）。
    fn shutdown(&mut self, timeouts: &Timeouts) -> RuntimeResult<ExitOutcome>;
}

pub trait TransportFactory: Send {
    fn spawn(&mut self, config: &SessionConfig) -> RuntimeResult<Box<dyn Transport>>;
}

impl<F> TransportFactory for F
where
    F: FnMut(&SessionConfig) -> RuntimeResult<Box<dyn Transport>> + Send,
{
    fn spawn(&mut self, config: &SessionConfig) -> RuntimeResult<Box<dyn Transport>> {
        self(config)
    }
}

#[cfg(unix)]
pub use unix::ProcessTransport;

#[cfg(windows)]
pub use windows::ProcessTransport;

#[cfg(not(any(unix, windows)))]
pub struct ProcessTransport;

#[cfg(not(any(unix, windows)))]
impl ProcessTransport {
    pub fn spawn(_: &SessionConfig) -> RuntimeResult<Box<dyn Transport>> {
        Err(super::model::RuntimeError::new(
            super::model::ErrorCode::UnsupportedCapability,
            "process",
        ))
    }
}

#[cfg(unix)]
mod unix {
    use super::*;
    use crate::cli_agent::environment::build_environment;
    use crate::cli_agent::model::{ErrorCode, ProxyEndpoint, RuntimeError};
    use std::io::{self, Read, Write};
    use std::os::fd::AsRawFd;
    use std::os::unix::process::{CommandExt, ExitStatusExt};
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender, TrySendError};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::Instant;

    const POLL: Duration = Duration::from_millis(8);
    const CHUNK: usize = 8192;

    pub struct ProcessTransport {
        child: Option<Child>,
        input: Option<SyncSender<Vec<u8>>>,
        output: Receiver<TransportEvent>,
        stop: Arc<AtomicBool>,
        writers: Arc<AtomicBool>,
        threads: Vec<JoinHandle<()>>,
    }

    impl ProcessTransport {
        pub fn spawn(config: &SessionConfig) -> RuntimeResult<Box<dyn Transport>> {
            Self::with_matched_proxy(config, None)
                .map(|process| Box::new(process) as Box<dyn Transport>)
        }

        pub fn with_matched_proxy(
            config: &SessionConfig,
            matched: Option<&ProxyEndpoint>,
        ) -> RuntimeResult<Self> {
            let (env, _) = build_environment(
                &std::env::vars_os().collect(),
                &config.env,
                &config.proxy,
                matched,
            );
            let mut command = Command::new(&config.command);
            command
                .args(&config.args)
                .current_dir(&config.cwd)
                .env_clear()
                .envs(env)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            // SAFETY: fork 与 exec 之间仅执行 async-signal-safe 系统调用。
            unsafe {
                command.pre_exec(|| {
                    if libc::setpgid(0, 0) == -1 {
                        return Err(io::Error::last_os_error());
                    }
                    Ok(())
                });
            }
            let (input, writes) = mpsc::sync_channel(16);
            let (reads, output) = mpsc::sync_channel(32);
            let mut child = command.spawn().map_err(|_| spawn_error())?;
            let stdin = child
                .stdin
                .take()
                .ok_or_else(spawn_error)
                .and_then(|p| nonblocking(p).map_err(|_| spawn_error()))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(spawn_error)
                .and_then(|p| nonblocking(p).map_err(|_| spawn_error()))?;
            let stderr = child
                .stderr
                .take()
                .ok_or_else(spawn_error)
                .and_then(|p| nonblocking(p).map_err(|_| spawn_error()))?;

            let mut process = Self {
                child: Some(child),
                input: Some(input),
                output,
                stop: Arc::new(AtomicBool::new(false)),
                writers: Arc::new(AtomicBool::new(false)),
                threads: Vec::new(),
            };

            let stop = process.stop.clone();
            let writers = process.writers.clone();
            process.launch("agent-stdin", move || {
                write_frames(stdin, writes, &stop, &writers)
            })?;

            let stop = process.stop.clone();
            process.launch("agent-stdout", move || read_stdout(stdout, reads, &stop))?;

            let stop = process.stop.clone();
            process.launch("agent-stderr", move || drain_stderr(stderr, &stop))?;
            Ok(process)
        }

        fn launch(
            &mut self,
            name: &str,
            work: impl FnOnce() + Send + 'static,
        ) -> RuntimeResult<()> {
            let thread = thread::Builder::new()
                .name(name.into())
                .spawn(work)
                .map_err(|_| spawn_error())?;
            self.threads.push(thread);
            Ok(())
        }
    }

    impl Transport for ProcessTransport {
        fn send(&mut self, frame: Vec<u8>) -> RuntimeResult<()> {
            if frame.len() > super::super::wire::MAX_FRAME + 1 || frame.last() != Some(&b'\n') {
                return Err(RuntimeError::new(ErrorCode::InvalidInput, "frame_size"));
            }
            if self.writers.load(Ordering::Acquire) {
                return Err(closed("write"));
            }
            match self
                .input
                .as_ref()
                .ok_or_else(|| closed("write"))?
                .try_send(frame)
            {
                Ok(()) => Ok(()),
                Err(TrySendError::Full(_)) => Err(RuntimeError::new(ErrorCode::QueueFull, "write")),
                Err(TrySendError::Disconnected(_)) => Err(closed("write")),
            }
        }

        fn receive(&mut self, timeout: Duration) -> RuntimeResult<Option<TransportEvent>> {
            match self.output.recv_timeout(timeout) {
                Ok(event) => Ok(Some(event)),
                Err(RecvTimeoutError::Disconnected) => Ok(Some(TransportEvent::Eof)),
                Err(RecvTimeoutError::Timeout) => Ok(None),
            }
        }

        fn shutdown(&mut self, timeouts: &Timeouts) -> RuntimeResult<ExitOutcome> {
            self.input.take();
            let Some(mut child) = self.child.take() else {
                return Ok(ExitOutcome::default());
            };
            let pid = child.id() as libc::pid_t;

            let group_drained = || root_exited(pid) && !group_has_descendants(pid);
            let mut signalled = true;
            if !wait_for(timeouts.exit_grace, group_drained) {
                signalled = signal_group(pid, libc::SIGTERM);
                if !wait_for(timeouts.term_grace, group_drained) {
                    signalled = signal_group(pid, libc::SIGKILL) && signalled;
                }
            }
            let status = child.wait();
            self.stop.store(true, Ordering::Release);
            for thread in self.threads.drain(..) {
                let _ = thread.join();
            }

            let group_reaped = wait_for(timeouts.term_grace, || !group_exists(pid));
            let status = status.map_err(|_| closed("reap"))?;
            if !signalled || !group_reaped {
                return Err(closed("reap_group"));
            }
            Ok(ExitOutcome {
                code: status.code(),
                signal: status.signal(),
                group_reaped,
                requested: false,
            })
        }
    }

    impl Drop for ProcessTransport {
        fn drop(&mut self) {
            let _ = self.shutdown(&Timeouts::default());
        }
    }

    fn spawn_error() -> RuntimeError {
        RuntimeError::new(ErrorCode::SpawnFailed, "process")
    }

    fn closed(stage: &'static str) -> RuntimeError {
        RuntimeError::new(ErrorCode::TransportClosed, stage)
    }

    fn nonblocking<T: AsRawFd>(pipe: T) -> io::Result<T> {
        let fd = pipe.as_raw_fd();
        // SAFETY: `fd` 归属传入的管道对象且在调用期间保持存活。
        let result = unsafe { libc::fcntl(fd, libc::F_SETFL, libc::O_NONBLOCK) };
        if result == -1 {
            return Err(io::Error::last_os_error());
        }
        Ok(pipe)
    }

    fn write_frames(
        mut stdin: impl Write + AsRawFd,
        writes: Receiver<Vec<u8>>,
        stop: &AtomicBool,
        failed: &AtomicBool,
    ) {
        while !stop.load(Ordering::Acquire) {
            match writes.recv() {
                Ok(frame) => {
                    let mut remaining = frame.as_slice();
                    while !remaining.is_empty() && !stop.load(Ordering::Acquire) {
                        match stdin.write(remaining) {
                            Ok(n) if n != 0 => remaining = &remaining[n..],
                            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                                let mut pipe = libc::pollfd {
                                    fd: stdin.as_raw_fd(),
                                    events: libc::POLLOUT,
                                    revents: 0,
                                };
                                // SAFETY: `pipe` 指向当前线程持有的有效管道 fd。
                                let result = unsafe {
                                    libc::poll(&mut pipe, 1, POLL.as_millis() as libc::c_int)
                                };
                                if result < 0
                                    && io::Error::last_os_error().kind()
                                        != io::ErrorKind::Interrupted
                                {
                                    failed.store(true, Ordering::Release);
                                    return;
                                }
                            }
                            _ => {
                                failed.store(true, Ordering::Release);
                                return;
                            }
                        }
                    }
                }
                Err(_) => return,
            }
        }
    }

    fn read_stdout(
        mut stdout: impl Read + AsRawFd,
        send: SyncSender<TransportEvent>,
        stop: &AtomicBool,
    ) {
        let mut buffer = [0; CHUNK];
        while !stop.load(Ordering::Acquire) {
            let mut event = match stdout.read(&mut buffer) {
                Ok(0) => return,
                Ok(n) => TransportEvent::Bytes(buffer[..n].to_vec()),
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    let mut pipe = libc::pollfd {
                        fd: stdout.as_raw_fd(),
                        events: libc::POLLIN,
                        revents: 0,
                    };
                    // SAFETY: `pipe` 指向当前线程持有的有效管道 fd。
                    let result =
                        unsafe { libc::poll(&mut pipe, 1, POLL.as_millis() as libc::c_int) };
                    if result < 0 && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted
                    {
                        return;
                    }
                    continue;
                }
                Err(_) => return,
            };
            loop {
                match send.try_send(event) {
                    Ok(()) => break,
                    Err(TrySendError::Full(retry)) if !stop.load(Ordering::Acquire) => {
                        event = retry;
                        thread::sleep(POLL);
                    }
                    Err(_) => return,
                }
            }
        }
    }

    fn drain_stderr(mut stderr: impl Read + AsRawFd, stop: &AtomicBool) {
        const STDERR_POLL_MS: libc::c_int = 250;
        let mut buffer = [0; CHUNK];
        while !stop.load(Ordering::Acquire) {
            match stderr.read(&mut buffer) {
                Ok(0) => break,
                Ok(_) => continue,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    let mut pipe = libc::pollfd {
                        fd: stderr.as_raw_fd(),
                        events: libc::POLLIN,
                        revents: 0,
                    };
                    // SAFETY: `pipe` 指向当前线程持有的有效管道 fd。
                    let result = unsafe { libc::poll(&mut pipe, 1, STDERR_POLL_MS) };
                    if result < 0 && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted
                    {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    }

    fn wait_for(timeout: Duration, mut condition: impl FnMut() -> bool) -> bool {
        let start = Instant::now();
        loop {
            if condition() {
                return true;
            }
            if start.elapsed() >= timeout {
                return false;
            }
            thread::sleep(POLL.min(timeout.saturating_sub(start.elapsed())));
        }
    }

    fn root_exited(pid: libc::pid_t) -> bool {
        // SAFETY: 零初始化的 `siginfo_t` 是 `waitid` 的合法可写输出缓冲。
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                pid as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        if result == 0 {
            unsafe { info.si_pid() != 0 }
        } else {
            io::Error::last_os_error().raw_os_error() == Some(libc::ECHILD)
        }
    }

    #[cfg(target_os = "linux")]
    fn group_has_descendants(pid: libc::pid_t) -> bool {
        let Ok(processes) = std::fs::read_dir("/proc") else {
            return true;
        };
        processes.filter_map(Result::ok).any(|entry| {
            entry
                .file_name()
                .to_str()
                .and_then(|name| name.parse::<libc::pid_t>().ok())
                .is_some_and(|other| {
                    other > 0 && other != pid && unsafe { libc::getpgid(other) == pid }
                })
        })
    }

    #[cfg(target_os = "macos")]
    fn group_has_descendants(pid: libc::pid_t) -> bool {
        let mut members = [0 as libc::pid_t; 2];
        let count = unsafe {
            libc::proc_listpgrppids(
                pid,
                members.as_mut_ptr().cast(),
                std::mem::size_of_val(&members) as libc::c_int,
            )
        };
        count < 0 || members.iter().any(|member| *member != 0 && *member != pid)
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    fn group_has_descendants(_: libc::pid_t) -> bool {
        true
    }

    fn group_exists(pid: libc::pid_t) -> bool {
        (unsafe { libc::kill(-pid, 0) == 0 })
            || io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
    }

    fn signal_group(pid: libc::pid_t, signal: libc::c_int) -> bool {
        (unsafe { libc::kill(-pid, signal) == 0 })
            || io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH)
    }
}

#[cfg(windows)]
mod windows {
    use super::*;
    use crate::cli_agent::environment::build_environment;
    use crate::cli_agent::model::{ErrorCode, ProxyEndpoint, RuntimeError};
    use std::io::{self, Read, Write};
    use std::os::windows::process::CommandExt;
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender, TrySendError};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::Instant;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const POLL: Duration = Duration::from_millis(8);
    const CHUNK: usize = 8192;

    pub struct ProcessTransport {
        child: Option<Child>,
        input: Option<SyncSender<Vec<u8>>>,
        output: Receiver<TransportEvent>,
        stop: Arc<AtomicBool>,
        writers: Arc<AtomicBool>,
        threads: Vec<JoinHandle<()>>,
    }

    impl ProcessTransport {
        pub fn spawn(config: &SessionConfig) -> RuntimeResult<Box<dyn Transport>> {
            Self::with_matched_proxy(config, None)
                .map(|process| Box::new(process) as Box<dyn Transport>)
        }

        pub fn with_matched_proxy(
            config: &SessionConfig,
            matched: Option<&ProxyEndpoint>,
        ) -> RuntimeResult<Self> {
            let (env, _) = build_environment(
                &std::env::vars_os().collect(),
                &config.env,
                &config.proxy,
                matched,
            );
            let mut command = Command::new(&config.command);
            command
                .args(&config.args)
                .current_dir(&config.cwd)
                .env_clear()
                .envs(env)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .creation_flags(CREATE_NO_WINDOW);

            let (input, writes) = mpsc::sync_channel(16);
            let (reads, output) = mpsc::sync_channel(32);
            let mut child = command.spawn().map_err(|_| spawn_error())?;
            let stdin = child.stdin.take().ok_or_else(spawn_error)?;
            let stdout = child.stdout.take().ok_or_else(spawn_error)?;
            let stderr = child.stderr.take().ok_or_else(spawn_error)?;

            let mut process = Self {
                child: Some(child),
                input: Some(input),
                output,
                stop: Arc::new(AtomicBool::new(false)),
                writers: Arc::new(AtomicBool::new(false)),
                threads: Vec::new(),
            };

            let stop = process.stop.clone();
            let writers = process.writers.clone();
            process.launch("agent-stdin", move || {
                write_frames(stdin, writes, &stop, &writers)
            })?;

            let stop = process.stop.clone();
            process.launch("agent-stdout", move || read_stdout(stdout, reads, &stop))?;

            let stop = process.stop.clone();
            process.launch("agent-stderr", move || drain_stderr(stderr, &stop))?;
            Ok(process)
        }

        fn launch(
            &mut self,
            name: &str,
            work: impl FnOnce() + Send + 'static,
        ) -> RuntimeResult<()> {
            let thread = thread::Builder::new()
                .name(name.into())
                .spawn(work)
                .map_err(|_| spawn_error())?;
            self.threads.push(thread);
            Ok(())
        }
    }

    impl Transport for ProcessTransport {
        fn send(&mut self, frame: Vec<u8>) -> RuntimeResult<()> {
            if frame.len() > super::super::wire::MAX_FRAME + 1 || frame.last() != Some(&b'\n') {
                return Err(RuntimeError::new(ErrorCode::InvalidInput, "frame_size"));
            }
            if self.writers.load(Ordering::Acquire) {
                return Err(closed("write"));
            }
            match self
                .input
                .as_ref()
                .ok_or_else(|| closed("write"))?
                .try_send(frame)
            {
                Ok(()) => Ok(()),
                Err(TrySendError::Full(_)) => Err(RuntimeError::new(ErrorCode::QueueFull, "write")),
                Err(TrySendError::Disconnected(_)) => Err(closed("write")),
            }
        }

        fn receive(&mut self, timeout: Duration) -> RuntimeResult<Option<TransportEvent>> {
            match self.output.recv_timeout(timeout) {
                Ok(event) => Ok(Some(event)),
                Err(RecvTimeoutError::Disconnected) => Ok(Some(TransportEvent::Eof)),
                Err(RecvTimeoutError::Timeout) => Ok(None),
            }
        }

        fn shutdown(&mut self, timeouts: &Timeouts) -> RuntimeResult<ExitOutcome> {
            self.input.take();
            let Some(mut child) = self.child.take() else {
                return Ok(ExitOutcome::default());
            };
            let pid = child.id();

            let deadline = Instant::now() + timeouts.exit_grace;
            let mut exited_early = false;
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => {
                        exited_early = true;
                        break;
                    }
                    Ok(None) if Instant::now() < deadline => {
                        thread::sleep(POLL.min(deadline.saturating_duration_since(Instant::now())));
                    }
                    _ => break,
                }
            }

            if !exited_early {
                let killed_tree = Command::new("taskkill")
                    .args(["/T", "/F", "/PID", &pid.to_string()])
                    .creation_flags(CREATE_NO_WINDOW)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .is_ok();
                if !killed_tree {
                    let _ = child.kill();
                }
            }

            let status = child.wait().map_err(|_| closed("reap"))?;
            self.stop.store(true, Ordering::Release);
            for thread in self.threads.drain(..) {
                let _ = thread.join();
            }

            Ok(ExitOutcome {
                code: status.code(),
                signal: None,
                group_reaped: true,
                requested: false,
            })
        }
    }

    impl Drop for ProcessTransport {
        fn drop(&mut self) {
            let _ = self.shutdown(&Timeouts::default());
        }
    }

    fn spawn_error() -> RuntimeError {
        RuntimeError::new(ErrorCode::SpawnFailed, "process")
    }

    fn closed(stage: &'static str) -> RuntimeError {
        RuntimeError::new(ErrorCode::TransportClosed, stage)
    }

    fn write_frames(
        mut stdin: impl Write,
        writes: Receiver<Vec<u8>>,
        stop: &AtomicBool,
        failed: &AtomicBool,
    ) {
        while !stop.load(Ordering::Acquire) {
            match writes.recv() {
                Ok(frame) => {
                    if stdin.write_all(&frame).is_err() {
                        failed.store(true, Ordering::Release);
                        return;
                    }
                    let _ = stdin.flush();
                }
                Err(_) => return,
            }
        }
    }

    fn read_stdout(mut stdout: impl Read, send: SyncSender<TransportEvent>, stop: &AtomicBool) {
        let mut buffer = [0; CHUNK];
        while !stop.load(Ordering::Acquire) {
            let mut event = match stdout.read(&mut buffer) {
                Ok(0) => return,
                Ok(n) => TransportEvent::Bytes(buffer[..n].to_vec()),
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return,
            };
            loop {
                match send.try_send(event) {
                    Ok(()) => break,
                    Err(TrySendError::Full(retry)) if !stop.load(Ordering::Acquire) => {
                        event = retry;
                        thread::sleep(POLL);
                    }
                    Err(_) => return,
                }
            }
        }
    }

    fn drain_stderr(mut stderr: impl Read, stop: &AtomicBool) {
        let mut buffer = [0; CHUNK];
        while !stop.load(Ordering::Acquire) {
            match stderr.read(&mut buffer) {
                Ok(0) => break,
                Ok(_) => continue,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    }
}
