use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::RecvTimeoutError;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use super::config::{load_cli_agents_config, resolve_profile_session_config, CliAgentProfile};
use super::model::{
    AgentEvent, CliAdapter, PermissionMode, Timeouts, TurnInput, TurnStatus, UserInputResponse,
};
use super::runtime::AgentRuntime;
use crate::llm::{LlmResponseMode, LlmStreamEvent, LlmStreamEventKind, LlmStreamRequest};

const CLI_ENDPOINT_PREFIX: &str = "ygg-cli://";
const HEADER_APP_DATA_DIR: &str = "x-ygg-app-data-dir";
const HEADER_PROFILE_JSON: &str = "x-ygg-cli-profile-json";
const CANCEL_GRACE: Duration = Duration::from_millis(300);

static ISO_DIR_SEQ: AtomicU64 = AtomicU64::new(1);

struct IsolatedTempDir {
    path: PathBuf,
}

impl IsolatedTempDir {
    fn create() -> Result<Self, String> {
        let seq = ISO_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("ygg-cli-iso-{}-{seq}-{nanos}", std::process::id()));
        fs::create_dir_all(&path).map_err(|e| format!("创建无工具隔离临时目录失败：{e}"))?;
        Ok(Self { path })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for IsolatedTempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn find_header<'a>(headers: &'a [(String, String)], target: &str) -> Option<&'a str> {
    headers.iter().find_map(|(name, value)| {
        name.trim()
            .eq_ignore_ascii_case(target)
            .then(|| value.trim())
            .filter(|v| !v.is_empty())
    })
}

fn resolve_profile_for_request(req: &LlmStreamRequest) -> Result<CliAgentProfile, String> {
    if let Some(raw_json) = find_header(&req.extra_headers, HEADER_PROFILE_JSON) {
        let profile: CliAgentProfile = serde_json::from_str(raw_json)
            .map_err(|e| format!("解析 {HEADER_PROFILE_JSON} 失败：{e}"))?;
        return Ok(profile);
    }
    let Some(app_data_dir) = find_header(&req.extra_headers, HEADER_APP_DATA_DIR) else {
        return Err(format!(
            "ygg-cli:// 请求缺少 {HEADER_APP_DATA_DIR} 或 {HEADER_PROFILE_JSON} 请求头"
        ));
    };
    let slot = req
        .endpoint_url
        .trim()
        .strip_prefix(CLI_ENDPOINT_PREFIX)
        .unwrap_or("")
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_matches('/')
        .to_ascii_lowercase();
    let cfg = load_cli_agents_config(app_data_dir)?;
    match slot.as_str() {
        "primary" => Ok(cfg.primary_cli),
        "bookkeeper" => Ok(cfg.bookkeeper_cli),
        other => Err(format!(
            "未知的 ygg-cli:// 槽位「{other}」，可选值：primary / bookkeeper"
        )),
    }
}

fn build_single_turn_prompt(req: &LlmStreamRequest) -> String {
    let mut out = String::from(
        "【无工具纯生成模式】请直接输出所要求的目标内容。禁止调用任何工具，禁止访问或读写任何文件，禁止执行任何命令。\n",
    );
    if matches!(
        req.response_mode,
        LlmResponseMode::PromptJson | LlmResponseMode::JsonSchema
    ) {
        out.push_str(
            "\n输出要求：请仅输出一个合法的 JSON 对象，不要包含 Markdown 代码块或任何额外解释文本。\n",
        );
        if let Some(schema_raw) = req
            .json_schema_json
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            out.push_str("必须严格遵循以下 JSON Schema：\n");
            out.push_str(schema_raw.trim());
            out.push('\n');
        }
    }
    for msg in &req.messages {
        let role = msg.role.trim().to_ascii_lowercase();
        let label = match role.as_str() {
            "system" => "系统指令",
            "user" => "用户",
            "assistant" => "助手",
            other => other,
        };
        out.push_str("\n### ");
        out.push_str(label);
        out.push('\n');
        out.push_str(&msg.content);
        if !msg.content.ends_with('\n') {
            out.push('\n');
        }
    }
    out
}

fn emit(
    tx: &mpsc::UnboundedSender<LlmStreamEvent>,
    request_id: &str,
    kind: LlmStreamEventKind,
    delta: String,
    finish_reason: Option<String>,
    error: Option<String>,
) {
    let _ = tx.send(LlmStreamEvent {
        request_id: request_id.to_owned(),
        kind,
        delta,
        finish_reason,
        error,
    });
}

/// 在空白临时目录、零 MCP、`PermissionMode::ReadOnly` 隔离环境下执行单轮 CLI 生成。
pub(crate) async fn stream_cli_completion<F>(
    req: LlmStreamRequest,
    cancel_token: CancellationToken,
    mut on_event: F,
) -> Result<(), String>
where
    F: FnMut(LlmStreamEvent) -> Result<(), String>,
{
    let request_id = req.request_id.clone();
    let profile = match resolve_profile_for_request(&req) {
        Ok(p) => p,
        Err(msg) => {
            let _ = on_event(LlmStreamEvent {
                request_id,
                kind: LlmStreamEventKind::Error,
                delta: String::new(),
                finish_reason: None,
                error: Some(msg.clone()),
            });
            return Err(msg);
        }
    };
    let prompt = build_single_turn_prompt(&req);
    let requested_model = if !profile.model.trim().is_empty() {
        Some(profile.model.trim().to_owned())
    } else if !req.model.trim().is_empty() {
        Some(req.model.trim().to_owned())
    } else {
        None
    };
    let requested_effort = if !profile.thought_level.trim().is_empty() {
        Some(profile.thought_level.trim().to_owned())
    } else {
        req.reasoning_effort
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };

    let open_cancel = Arc::new(AtomicBool::new(false));
    let open_cancel_watcher = open_cancel.clone();
    let cancel_token_watcher = cancel_token.clone();
    let cancel_task = tokio::spawn(async move {
        cancel_token_watcher.cancelled().await;
        open_cancel_watcher.store(true, Ordering::Release);
    });

    let (tx, mut rx) = mpsc::unbounded_channel::<LlmStreamEvent>();
    let worker_req_id = request_id.clone();
    let worker_cancel = cancel_token.clone();

    let worker = tokio::task::spawn_blocking(move || -> Result<(), String> {
        let iso_dir = IsolatedTempDir::create().inspect_err(|msg| {
            emit(
                &tx,
                &worker_req_id,
                LlmStreamEventKind::Error,
                String::new(),
                None,
                Some(msg.clone()),
            );
        })?;
        // 强制零 MCP、ReadOnly 审批全拒，工作目录严格锁定在新建空白临时目录。
        let config = resolve_profile_session_config(
            &profile,
            iso_dir.path().to_path_buf(),
            PermissionMode::ReadOnly,
            Vec::new(),
        )
        .inspect_err(|msg| {
            emit(
                &tx,
                &worker_req_id,
                LlmStreamEventKind::Error,
                String::new(),
                None,
                Some(msg.clone()),
            );
        })?;

        let runtime = AgentRuntime::new().with_timeouts(Timeouts {
            exit_grace: Duration::from_millis(80),
            term_grace: Duration::from_millis(200),
            ..Timeouts::default()
        });
        let session = match runtime.start_cancellable(config, open_cancel.clone()) {
            Ok(session) => session,
            Err(err) => {
                if worker_cancel.is_cancelled() || open_cancel.load(Ordering::Acquire) {
                    emit(
                        &tx,
                        &worker_req_id,
                        LlmStreamEventKind::Cancelled,
                        String::new(),
                        Some("cancelled".into()),
                        None,
                    );
                    return Ok(());
                }
                let msg = format!("启动本机 CLI 失败：{err}");
                emit(
                    &tx,
                    &worker_req_id,
                    LlmStreamEventKind::Error,
                    String::new(),
                    None,
                    Some(msg.clone()),
                );
                return Err(msg);
            }
        };

        let mut controls = session.controls();
        if profile.adapter == CliAdapter::Codex
            && (requested_model.is_some() || requested_effort.is_some())
            && controls.models.is_empty()
        {
            let deadline = Instant::now() + Duration::from_millis(800);
            while Instant::now() < deadline {
                if worker_cancel.is_cancelled() || open_cancel.load(Ordering::Acquire) {
                    break;
                }
                let remain = deadline.saturating_duration_since(Instant::now());
                match session
                    .events()
                    .recv_timeout(remain.min(Duration::from_millis(30)))
                {
                    Ok(AgentEvent::ControlsUpdated(next)) => {
                        controls = next;
                        if !controls.models.is_empty() {
                            break;
                        }
                    }
                    Ok(AgentEvent::Exited(_)) => break,
                    Ok(_) => {}
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            if controls.models.is_empty() {
                controls = session.controls();
            }
        }
        if let Some(model_id) = requested_model {
            if controls.models.iter().any(|m| m.id == model_id) {
                let _ = session.set_model(model_id);
                controls = session.controls();
            }
        }
        if let Some(effort_id) = requested_effort {
            if controls.thought_levels.iter().any(|l| l.id == effort_id) {
                let _ = session.set_thought_level(effort_id);
            }
        }

        if worker_cancel.is_cancelled() {
            let _ = session.close();
            emit(
                &tx,
                &worker_req_id,
                LlmStreamEventKind::Cancelled,
                String::new(),
                Some("cancelled".into()),
                None,
            );
            return Ok(());
        }

        let turn = match session.submit(TurnInput { text: prompt }) {
            Ok(turn) => turn,
            Err(err) => {
                let _ = session.close();
                let msg = format!("提交本机 CLI 生成请求失败：{err}");
                emit(
                    &tx,
                    &worker_req_id,
                    LlmStreamEventKind::Error,
                    String::new(),
                    None,
                    Some(msg.clone()),
                );
                return Err(msg);
            }
        };

        let mut cancel_sent_at: Option<Instant> = None;
        let mut last_error: Option<String> = None;
        let outcome = loop {
            if worker_cancel.is_cancelled() {
                if let Some(at) = cancel_sent_at {
                    if at.elapsed() >= CANCEL_GRACE {
                        break TurnOutcome::Cancelled;
                    }
                } else {
                    let _ = session.cancel(turn);
                    cancel_sent_at = Some(Instant::now());
                }
            }
            match session.events().recv_timeout(Duration::from_millis(20)) {
                Ok(AgentEvent::ThoughtDelta { text, .. }) if !text.is_empty() => {
                    emit(
                        &tx,
                        &worker_req_id,
                        LlmStreamEventKind::ReasoningDelta,
                        text,
                        None,
                        None,
                    );
                }
                Ok(AgentEvent::TextDelta { text, .. }) if !text.is_empty() => {
                    emit(
                        &tx,
                        &worker_req_id,
                        LlmStreamEventKind::Delta,
                        text,
                        None,
                        None,
                    );
                }
                Ok(AgentEvent::UserInputRequested(req)) => {
                    let _ = session.respond_user_input(req.id, UserInputResponse::Decline);
                }
                Ok(AgentEvent::Error(err)) => {
                    last_error = Some(format!("本机 CLI 运行错误：{err}"));
                }
                Ok(AgentEvent::TurnFinished { status, .. }) => {
                    break match status {
                        TurnStatus::Completed => TurnOutcome::Completed,
                        TurnStatus::Cancelled => TurnOutcome::Cancelled,
                        TurnStatus::Failed => TurnOutcome::Failed(
                            last_error.unwrap_or_else(|| "本机 CLI 生成失败".into()),
                        ),
                    };
                }
                Ok(AgentEvent::Exited(_)) => {
                    break if worker_cancel.is_cancelled() {
                        TurnOutcome::Cancelled
                    } else {
                        TurnOutcome::Failed(
                            last_error.unwrap_or_else(|| "本机 CLI 进程意外退出".into()),
                        )
                    };
                }
                Ok(_) => {}
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    break if worker_cancel.is_cancelled() {
                        TurnOutcome::Cancelled
                    } else {
                        TurnOutcome::Failed(
                            last_error.unwrap_or_else(|| "本机 CLI 事件通道意外断开".into()),
                        )
                    };
                }
            }
        };

        // 先彻底关闭并回收 CLI 子进程，再由 `iso_dir` 的 Drop 删除临时目录。
        let _ = session.close();
        drop(iso_dir);

        match outcome {
            TurnOutcome::Completed => {
                emit(
                    &tx,
                    &worker_req_id,
                    LlmStreamEventKind::Done,
                    String::new(),
                    Some("stop".into()),
                    None,
                );
                Ok(())
            }
            TurnOutcome::Cancelled => {
                emit(
                    &tx,
                    &worker_req_id,
                    LlmStreamEventKind::Cancelled,
                    String::new(),
                    Some("cancelled".into()),
                    None,
                );
                Ok(())
            }
            TurnOutcome::Failed(msg) => {
                emit(
                    &tx,
                    &worker_req_id,
                    LlmStreamEventKind::Error,
                    String::new(),
                    None,
                    Some(msg.clone()),
                );
                Err(msg)
            }
        }
    });

    let mut callback_err: Option<String> = None;
    while let Some(ev) = rx.recv().await {
        if callback_err.is_none() {
            if let Err(err) = on_event(ev) {
                callback_err = Some(err);
                cancel_token.cancel();
            }
        }
    }

    cancel_task.abort();
    let worker_res = worker
        .await
        .map_err(|e| format!("本机 CLI 工作线程异常退出：{e}"))?;

    if let Some(err) = callback_err {
        return Err(err);
    }
    worker_res
}

enum TurnOutcome {
    Completed,
    Cancelled,
    Failed(String),
}
