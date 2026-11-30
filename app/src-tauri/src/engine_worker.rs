use crate::error::AppError;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

#[derive(Debug, Deserialize)]
struct WorkerErrorPayload {
    message: String,
    status: Option<u16>,
    code: Option<String>,
}

#[derive(Debug, Deserialize)]
struct WorkerResponse {
    id: Option<u64>,
    ok: bool,
    result: Option<Value>,
    error: Option<WorkerErrorPayload>,
}

/// 按序探测 Node.js 可执行文件：`YGG_NODE_BIN` -> `PATH` -> macOS 常见位置（`/opt/homebrew/bin/node`、`/usr/local/bin/node`）。
pub fn resolve_node_binary() -> Result<PathBuf, AppError> {
    if let Ok(explicit) = std::env::var("YGG_NODE_BIN") {
        let p = PathBuf::from(explicit.trim());
        if p.is_file() {
            return Ok(p);
        }
        return Err(AppError::internal(
            format!(
                "环境变量 YGG_NODE_BIN 指向的 Node 可执行文件不存在：{}",
                p.display()
            ),
            "engine.node_not_found",
        ));
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("node");
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    for mac_path in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
        let p = PathBuf::from(mac_path);
        if p.is_file() {
            return Ok(p);
        }
    }

    Err(AppError::internal(
        "未找到 Node.js 运行时（已按序探测 YGG_NODE_BIN、PATH 与 /opt/homebrew/bin/node、/usr/local/bin/node），请安装 Node.js >= 20 或设置 YGG_NODE_BIN",
        "engine.node_not_found",
    ))
}

/// 定位 `studio-ui/server/worker-stdio.mjs`。
pub fn resolve_worker_script() -> Result<PathBuf, AppError> {
    if let Ok(explicit) = std::env::var("YGG_STUDIO_WORKER_PATH") {
        let p = PathBuf::from(explicit.trim());
        if p.is_file() {
            return Ok(p);
        }
    }

    let mut search_roots = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        search_roots.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            search_roots.push(parent.to_path_buf());
        }
    }
    search_roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")));

    for root in search_roots {
        let mut cursor = root;
        for _ in 0..8 {
            let direct = cursor.join("studio-ui/server/worker-stdio.mjs");
            if direct.is_file() {
                return Ok(direct);
            }
            let bundled = cursor.join("resources/studio-ui/server/worker-stdio.mjs");
            if bundled.is_file() {
                return Ok(bundled);
            }
            if !cursor.pop() {
                break;
            }
        }
    }

    Err(AppError::internal(
        "未找到域引擎工作进程脚本 studio-ui/server/worker-stdio.mjs，请检查运行目录或设置 YGG_STUDIO_WORKER_PATH",
        "engine.worker_not_found",
    ))
}

struct WorkerProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

impl WorkerProcess {
    fn spawn(node_bin: &Path, script: &Path) -> Result<Self, AppError> {
        let mut child = Command::new(node_bin)
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|e| {
                AppError::internal(
                    format!("启动域引擎工作进程失败（{}）：{e}", node_bin.display()),
                    "engine.spawn_failed",
                )
            })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| AppError::internal("无法获取域引擎 stdin", "engine.stdio_failed"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::internal("无法获取域引擎 stdout", "engine.stdio_failed"))?;

        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            next_id: 1,
        })
    }

    fn send_rpc(&mut self, method: &str, params: &Value) -> Result<Value, AppError> {
        let id = self.next_id;
        self.next_id += 1;
        let payload = json!({
            "id": id,
            "method": method,
            "params": params,
        });
        let line = serde_json::to_string(&payload).map_err(|e| {
            AppError::internal(format!("序列化域引擎请求失败：{e}"), "engine.serialize")
        })?;
        writeln!(self.stdin, "{line}")
            .and_then(|_| self.stdin.flush())
            .map_err(|e| {
                AppError::internal(
                    format!("向域引擎写入请求失败（子进程可能已退出）：{e}"),
                    "engine.broken_pipe",
                )
            })?;

        let mut resp_line = String::new();
        let n = self.stdout.read_line(&mut resp_line).map_err(|e| {
            AppError::internal(format!("读取域引擎响应失败：{e}"), "engine.read_failed")
        })?;
        if n == 0 {
            return Err(AppError::internal(
                "域引擎工作进程意外退出，正在准备重建",
                "engine.eof",
            ));
        }

        let resp: WorkerResponse = serde_json::from_str(resp_line.trim()).map_err(|e| {
            AppError::internal(
                format!("解析域引擎响应 JSON 失败：{e}"),
                "engine.invalid_response",
            )
        })?;

        if resp.id != Some(id) {
            return Err(AppError::internal(
                "域引擎响应帧序号不匹配",
                "engine.id_mismatch",
            ));
        }

        if resp.ok {
            Ok(resp.result.unwrap_or(Value::Null))
        } else {
            let err = resp.error.unwrap_or(WorkerErrorPayload {
                message: "域引擎调用失败".to_string(),
                status: Some(500),
                code: Some("engine.error".to_string()),
            });
            Err(AppError::new(
                err.message,
                err.status.unwrap_or(500),
                err.code.unwrap_or_else(|| "engine.error".to_string()),
            ))
        }
    }

    fn shutdown(mut self) {
        let _ = self.send_rpc("shutdown", &json!({}));
        drop(self.stdin);
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct WorkerState {
    proc: Option<WorkerProcess>,
    last_open_params: Option<Value>,
}

/// 独立域引擎工作进程管理器（M2 经零端口 NDJSON 子进程复用 M1 域内核，M3 可整块替换）。
pub struct EngineWorker {
    state: Mutex<WorkerState>,
}

impl Default for EngineWorker {
    fn default() -> Self {
        Self::new()
    }
}

impl EngineWorker {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(WorkerState {
                proc: None,
                last_open_params: None,
            }),
        }
    }

    fn ensure_running(guard: &mut WorkerState) -> Result<&mut WorkerProcess, AppError> {
        let needs_spawn = match guard.proc.as_mut() {
            Some(proc) => !matches!(proc.child.try_wait(), Ok(None)),
            None => true,
        };

        if needs_spawn {
            if let Some(old) = guard.proc.take() {
                old.shutdown();
            }
            let node_bin = resolve_node_binary()?;
            let script = resolve_worker_script()?;
            let mut proc = WorkerProcess::spawn(&node_bin, &script)?;
            if let Some(open_params) = guard.last_open_params.clone() {
                proc.send_rpc("openWorkspace", &open_params)?;
            }
            guard.proc = Some(proc);
        }

        guard
            .proc
            .as_mut()
            .ok_or_else(|| AppError::internal("无法初始化域引擎进程", "engine.not_ready"))
    }

    pub fn call(&self, method: &str, params: Value) -> Result<Value, AppError> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::internal("域引擎锁异常", "engine.lock"))?;

        let first_attempt = {
            let proc = Self::ensure_running(&mut guard)?;
            proc.send_rpc(method, &params)
        };

        let result = match first_attempt {
            Ok(val) => Ok(val),
            Err(err) if err.code == "engine.broken_pipe" || err.code == "engine.eof" => {
                // 异常退出后自动重建并重试一次
                if let Some(old) = guard.proc.take() {
                    old.shutdown();
                }
                let proc = Self::ensure_running(&mut guard)?;
                proc.send_rpc(method, &params)
            }
            Err(err) => Err(err),
        };

        if result.is_ok() {
            if method == "openWorkspace" {
                guard.last_open_params = Some(params);
            } else if method == "closeWorkspace" {
                guard.last_open_params = None;
            }
        }

        result
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.state.lock() {
            if let Some(proc) = guard.proc.take() {
                proc.shutdown();
            }
        }
    }
}

impl Drop for EngineWorker {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    fn copy_dir_recursive(src: &Path, dst: &Path) {
        fs::create_dir_all(dst).expect("mkdir dst");
        for entry in fs::read_dir(src).expect("read_dir") {
            let entry = entry.expect("entry");
            let s = entry.path();
            let d = dst.join(entry.file_name());
            if s.is_dir() {
                copy_dir_recursive(&s, &d);
            } else if s.is_file() {
                fs::copy(&s, &d).expect("copy");
            }
        }
    }

    #[test]
    fn engine_worker_full_rpc_loop_on_wugang_and_card_403() {
        let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .canonicalize()
            .expect("repo root");
        let wugang_src = repo_root.join("test/fixtures/雾港");
        assert!(wugang_src.is_dir(), "雾港夹具目录应存在");

        let tmp = TempDir::new().expect("temp");
        let proj_copy = tmp.path().join("雾港");
        let pack_out = tmp.path().join("packed/雾港.json");
        let unpack_out = tmp.path().join("unpacked");
        copy_dir_recursive(&wugang_src, &proj_copy);

        let worker = EngineWorker::new();

        // 1. 打开雾港目录副本并执行全套领域 RPC
        let opened = worker
            .call(
                "openWorkspace",
                json!({
                    "mode": "directory",
                    "path": proj_copy.to_string_lossy(),
                }),
            )
            .expect("open directory workspace");
        assert_eq!(opened["mode"], "directory");
        assert_eq!(opened["readonly"], false);

        let check = worker.call("runCheck", json!({})).expect("runCheck");
        assert_eq!(check["passed"], true);
        assert_eq!(check["errors"], 0);

        let snap = worker
            .call("getViewSnapshot", json!({}))
            .expect("getViewSnapshot");
        let first_event = snap["事件"][0]["事件ID"]
            .as_str()
            .expect("sample event id")
            .to_string();

        let wif = worker
            .call("runWhatIf", json!({ "排除": [first_event] }))
            .expect("runWhatIf");
        assert!(wif["没发生"].is_array());

        let first_place = snap["条目库"]["地点"]["标识"][0]
            .as_str()
            .unwrap_or("雾港码头");
        let ctx = worker
            .call(
                "previewContext",
                json!({ "地点": first_place, "raw": true }),
            )
            .expect("previewContext");
        assert!(ctx["汇总"]["总字符"].as_u64().unwrap_or(0) > 0);

        let themes = worker
            .call("inspectThemes", json!({}))
            .expect("inspectThemes");
        assert_eq!(themes["ok"], true);

        let packed = worker
            .call(
                "packCard",
                json!({ "outputPath": pack_out.to_string_lossy() }),
            )
            .expect("packCard");
        assert_eq!(packed["ok"], true);
        assert_eq!(packed["programFiles"], 40);

        let unpacked = worker
            .call(
                "unpackCard",
                json!({
                    "cardPath": pack_out.to_string_lossy(),
                    "outputDir": unpack_out.to_string_lossy(),
                }),
            )
            .expect("unpackCard");
        assert_eq!(unpacked["ok"], true);
        assert_eq!(unpacked["worldbookHash"], packed["manifest"]["世界书哈希"]);

        // 2. 切换至成品卡只读模式并验证 403 边界
        let card_opened = worker
            .call(
                "openWorkspace",
                json!({
                    "mode": "card",
                    "path": pack_out.to_string_lossy(),
                }),
            )
            .expect("open card workspace");
        assert_eq!(card_opened["mode"], "card");
        assert_eq!(card_opened["readonly"], true);

        let card_check = worker.call("runCheck", json!({})).expect("card runCheck");
        assert_eq!(card_check["errors"], 0);

        let pack_err = worker.call("packCard", json!({})).unwrap_err();
        assert_eq!(pack_err.status, 403);

        let fmt_err = worker
            .call("formatYaml", json!({ "content": "a: 1\n" }))
            .unwrap_err();
        assert_eq!(fmt_err.status, 403);

        worker.shutdown();
    }
}
