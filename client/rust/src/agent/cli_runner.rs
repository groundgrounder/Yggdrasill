#[cfg(any(target_os = "android", target_os = "ios"))]
use super::{AgentRunRequest, AgentStreamEvent};

#[cfg(any(target_os = "android", target_os = "ios"))]
pub(super) async fn run_cli_turn(
    _request: AgentRunRequest,
    mut emit: impl FnMut(AgentStreamEvent),
) {
    emit(AgentStreamEvent::Error {
        message: "当前平台（移动端）不支持本机 CLI Agent".into(),
    });
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop {
    use std::collections::{BTreeMap, HashSet};
    use std::ffi::OsString;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, RecvTimeoutError, TryRecvError};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use serde_json::json;
    use tokio::sync::mpsc as tokio_mpsc;

    use crate::cli_agent::{
        load_cli_agents_config, resolve_profile_session_config, AgentEvent, AgentRuntime,
        ApprovalDecision, ApprovalId, ApprovalOptionKind, ApprovalRequest, CliAdapter,
        CliAgentProfile, EngineSessionId, ItemId, McpServer, PermissionMode, SessionControls,
        SessionHandle, Timeouts, TurnInput, TurnStatus, UserInputAnswer, UserInputId,
        UserInputRequest, UserInputResponse,
    };
    use crate::llm::ActiveRequestGuard;
    use crate::mcp::resolve_bundled_mcp_binary;
    use crate::storage::now_iso_utc;

    use super::super::sessions::{
        append_turn_to_session, build_resume_fallback_context, ensure_session_for_turn,
        ActiveSessionGuard, AgentCreateSessionOptions, AgentSavedActivity, AgentSavedTurn,
        SessionTurnUpdate,
    };
    use super::super::snapshot::{DirectoryTurnSnapshot, Project};
    use super::super::{
        register_approval_waiter, register_user_input_waiter, remove_approval_waiter,
        remove_user_input_waiter, request_key, AgentRunRequest, AgentStreamEvent, REDACTED,
    };

    const CANCEL_GRACE: Duration = Duration::from_millis(500);
    const RESUME_CONTEXT_MAX_BYTES: usize = 8192;
    const ACTIVITY_PREVIEW_MAX_BYTES: usize = 2048;
    const CLIENT_HOST_SCOPE_PREFIX: &str = "\
[Yggdrasill 客户端宿主说明]\n\
当前运行于 Yggdrasill 客户端「AI 助手」面板。互动扮演的开局、多存档槽与回合推演由工作台独立的「扮演」模块负责。\n\
即便本机全局安装过 ygg-play 技能，也严禁在本助手会话内加载 ygg-play、运行 ygg play 或写入 saves/ 另起扮演会话。\n\
遇扮演需求请引导用户切至「扮演」模块；本助手专注协助构筑 worldbook/（旧中文 世界书/）、绘制 maps/（地图/）底图、打磨 guidelines/（规范/）预设与共创 novel/（小说/）章节。\n\
世界书主角红线：作品中的具名主角（无论原创或原作人物）必须作为标准角色组建入 worldbook/characters/{主角ID}/（旧中文项目为 世界书/角色/{主角ID}/；保留字 player /「玩家」仅指无预设角色时的运行时匿名自建槽位）。\n\
扮演准则红线：worldbook/roleplay-rules/（旧中文 世界书/扮演准则/）每轮全量常驻，只写全局文风与通用叙事纪律，严禁写入角色/主角人设或第一幕开局场景（默认扮演主角、第一幕 greeting/开场白 与可选 opening_commands/开场命令 归项目根 card.yaml / 卡面.yaml 及 history/opening-plans/ 或 历史/开局方案/）。\n\
[/Yggdrasill 客户端宿主说明]\n\n";

    struct ApprovalWaitGuard {
        run_id: String,
        approval_id: String,
        active: bool,
    }

    impl ApprovalWaitGuard {
        fn new(run_id: &str, approval_id: &str) -> Self {
            Self {
                run_id: run_id.to_owned(),
                approval_id: approval_id.to_owned(),
                active: true,
            }
        }

        fn disarm(&mut self) {
            self.active = false;
        }
    }

    impl Drop for ApprovalWaitGuard {
        fn drop(&mut self) {
            if self.active {
                remove_approval_waiter(&self.run_id, &self.approval_id);
            }
        }
    }

    struct PendingApproval {
        approval_id: String,
        runtime_id: ApprovalId,
        request: ApprovalRequest,
        rx: mpsc::Receiver<String>,
        guard: ApprovalWaitGuard,
    }

    struct UserInputWaitGuard {
        run_id: String,
        request_id: String,
        active: bool,
    }

    impl UserInputWaitGuard {
        fn new(run_id: &str, request_id: &str) -> Self {
            Self {
                run_id: run_id.to_owned(),
                request_id: request_id.to_owned(),
                active: true,
            }
        }

        fn disarm(&mut self) {
            self.active = false;
        }
    }

    impl Drop for UserInputWaitGuard {
        fn drop(&mut self) {
            if self.active {
                remove_user_input_waiter(&self.run_id, &self.request_id);
            }
        }
    }

    struct PendingUserInput {
        request_id: String,
        runtime_id: UserInputId,
        request: UserInputRequest,
        rx: mpsc::Receiver<String>,
        guard: UserInputWaitGuard,
    }

    struct CliTurnOutcome {
        assistant_text: String,
        thought_text: String,
        activities: Vec<AgentSavedActivity>,
        engine_session_id: Option<String>,
        effective_model: Option<String>,
        effective_thought_level: Option<String>,
        cancelled: bool,
        error_message: Option<String>,
    }

    fn permission_mode_as_str(mode: PermissionMode) -> &'static str {
        match mode {
            PermissionMode::Interactive => "interactive",
            PermissionMode::AutoApprove => "auto_approve",
            PermissionMode::ReadOnly => "read_only",
        }
    }

    fn parse_permission_mode(raw: &str) -> Result<PermissionMode, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "interactive" => Ok(PermissionMode::Interactive),
            "auto_approve" => Ok(PermissionMode::AutoApprove),
            "read_only" => Ok(PermissionMode::ReadOnly),
            other => Err(format!(
                "不支持的权限档位：{other}（可选：interactive / auto_approve / read_only）"
            )),
        }
    }

    fn option_kind_as_str(kind: ApprovalOptionKind) -> &'static str {
        match kind {
            ApprovalOptionKind::AllowOnce => "allow_once",
            ApprovalOptionKind::AllowAlways => "allow_always",
            ApprovalOptionKind::RejectOnce => "reject_once",
            ApprovalOptionKind::RejectAlways => "reject_always",
        }
    }

    fn serialize_approval_options(req: &ApprovalRequest) -> String {
        let items: Vec<_> = req
            .options
            .iter()
            .enumerate()
            .map(|(idx, opt)| {
                json!({
                    "option_id": idx.to_string(),
                    "kind": option_kind_as_str(opt.kind),
                    "label": opt.label,
                })
            })
            .collect();
        serde_json::to_string(&items).unwrap_or_else(|_| "[]".into())
    }

    fn resolve_approval_decision(req: &ApprovalRequest, option_id: &str) -> ApprovalDecision {
        let trimmed = option_id.trim();
        let lower = trimmed.to_ascii_lowercase();
        match lower.as_str() {
            "allow_once" => {
                if req
                    .options
                    .iter()
                    .any(|o| o.kind == ApprovalOptionKind::AllowOnce)
                {
                    return ApprovalDecision::AllowOnce;
                }
                if req
                    .options
                    .iter()
                    .any(|o| o.kind == ApprovalOptionKind::AllowAlways)
                {
                    return ApprovalDecision::AllowAlways;
                }
                if let Some(idx) = req.options.iter().position(|o| {
                    matches!(
                        o.kind,
                        ApprovalOptionKind::AllowOnce | ApprovalOptionKind::AllowAlways
                    )
                }) {
                    return ApprovalDecision::Select(idx);
                }
                return ApprovalDecision::Deny;
            }
            "allow_always" => {
                if req
                    .options
                    .iter()
                    .any(|o| o.kind == ApprovalOptionKind::AllowAlways)
                {
                    return ApprovalDecision::AllowAlways;
                }
                if req
                    .options
                    .iter()
                    .any(|o| o.kind == ApprovalOptionKind::AllowOnce)
                {
                    return ApprovalDecision::AllowOnce;
                }
                return ApprovalDecision::Deny;
            }
            "deny" | "reject" | "reject_once" | "reject_always" => {
                return ApprovalDecision::Deny;
            }
            _ => {}
        }
        if let Ok(idx) = trimmed.parse::<usize>() {
            if idx < req.options.len() {
                return ApprovalDecision::Select(idx);
            }
        }
        if let Some(idx) = req.options.iter().position(|o| o.label == trimmed) {
            return ApprovalDecision::Select(idx);
        }
        ApprovalDecision::Deny
    }

    fn auto_allow_decision(req: &ApprovalRequest) -> ApprovalDecision {
        if req
            .options
            .iter()
            .any(|o| o.kind == ApprovalOptionKind::AllowOnce)
        {
            ApprovalDecision::AllowOnce
        } else if req
            .options
            .iter()
            .any(|o| o.kind == ApprovalOptionKind::AllowAlways)
        {
            ApprovalDecision::AllowAlways
        } else {
            ApprovalDecision::Deny
        }
    }

    fn format_controls_json(
        session_id: Option<&str>,
        engine_session_id: &str,
        profile: &CliAgentProfile,
        permission_mode: PermissionMode,
        controls: &SessionControls,
    ) -> String {
        json!({
            "session_id": session_id,
            "engine_session_id": engine_session_id,
            "backend": "cli",
            "cli_preset_id": profile.preset_id,
            "cli_adapter": profile.adapter.as_str(),
            "permission_mode": permission_mode_as_str(permission_mode),
            "controls": controls,
        })
        .to_string()
    }

    fn truncate_preview(text: &str) -> String {
        if text.len() <= ACTIVITY_PREVIEW_MAX_BYTES {
            return text.to_owned();
        }
        let end = text.floor_char_boundary(ACTIVITY_PREVIEW_MAX_BYTES - '…'.len_utf8());
        format!("{}…", &text[..end])
    }

    fn build_mcp_servers(project: &Project, permission_mode: PermissionMode) -> Vec<McpServer> {
        let Some(binary) = resolve_bundled_mcp_binary() else {
            return Vec::new();
        };
        let mut args = vec![
            OsString::from("--project"),
            project.root().as_os_str().to_owned(),
            OsString::from("--app-data-dir"),
            project.app_root().as_os_str().to_owned(),
            OsString::from("--client-assistant"),
        ];
        if permission_mode == PermissionMode::ReadOnly {
            args.push(OsString::from("--read-only"));
        }
        vec![McpServer::Stdio {
            name: "yggdrasill".into(),
            command: binary,
            args,
            env: BTreeMap::new(),
        }]
    }

    fn wait_codex_initial_controls(session: &SessionHandle, controls: &mut SessionControls) {
        if !controls.models.is_empty() {
            return;
        }
        let deadline = Instant::now() + Duration::from_millis(800);
        while Instant::now() < deadline {
            let remain = deadline.saturating_duration_since(Instant::now());
            match session
                .events()
                .recv_timeout(remain.min(Duration::from_millis(40)))
            {
                Ok(AgentEvent::ControlsUpdated(next)) => {
                    *controls = next;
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
            *controls = session.controls();
        }
    }

    fn finalize_open_tools(
        started: &mut HashSet<ItemId>,
        finished: &mut HashSet<ItemId>,
        names: &BTreeMap<ItemId, String>,
        activities: &mut [AgentSavedActivity],
        ok: bool,
        tx: &tokio_mpsc::UnboundedSender<AgentStreamEvent>,
    ) {
        let pending_ids: Vec<ItemId> = started.difference(finished).copied().collect();
        for item in pending_ids {
            finished.insert(item);
            let call_id = format!("cli-tool-{}", item.0);
            let name = names
                .get(&item)
                .cloned()
                .unwrap_or_else(|| "tool".to_owned());
            if let Some(act) = activities
                .iter_mut()
                .find(|a| a.id == call_id && a.kind == "tool")
            {
                act.completed = true;
                act.ok = ok;
            }
            let _ = tx.send(AgentStreamEvent::ToolCallFinished {
                call_id,
                name,
                ok,
                output_json: json!({ "ok": ok }).to_string(),
            });
        }
    }

    fn reject_and_clear_pending_approvals(
        session: &SessionHandle,
        pending: &mut Vec<PendingApproval>,
        run_id: &str,
    ) {
        for mut item in pending.drain(..) {
            remove_approval_waiter(run_id, &item.approval_id);
            item.guard.disarm();
            let _ = session.decide(item.runtime_id, ApprovalDecision::Deny);
        }
    }

    fn decline_and_clear_pending_user_inputs(
        session: &SessionHandle,
        pending: &mut Vec<PendingUserInput>,
        run_id: &str,
    ) {
        for mut item in pending.drain(..) {
            remove_user_input_waiter(run_id, &item.request_id);
            item.guard.disarm();
            let _ = session.respond_user_input(item.runtime_id, UserInputResponse::Decline);
        }
    }

    fn parse_user_input_response(raw: &str) -> Result<UserInputResponse, String> {
        let parsed: serde_json::Value =
            serde_json::from_str(raw).map_err(|e| format!("解析提问回答失败：{e}"))?;
        match parsed["action"].as_str() {
            Some("decline") => Ok(UserInputResponse::Decline),
            Some("submit") => {
                let answers_val = parsed
                    .get("answers")
                    .ok_or_else(|| "提交回答缺少 answers 字段".to_owned())?;
                let answers: Vec<UserInputAnswer> = serde_json::from_value(answers_val.clone())
                    .map_err(|e| format!("解析回答列表失败：{e}"))?;
                Ok(UserInputResponse::Submit(answers))
            }
            _ => Err("提问回答 action 无效".into()),
        }
    }

    fn collect_secret_values(
        request: &UserInputRequest,
        answers: &[UserInputAnswer],
        secrets: &mut Vec<String>,
    ) {
        for answer in answers {
            let is_secret = request
                .fields
                .iter()
                .find(|field| field.id == answer.field_id)
                .is_some_and(|field| field.is_secret);
            if !is_secret {
                continue;
            }
            for value in &answer.values {
                if !value.is_empty() && !secrets.iter().any(|existing| existing == value) {
                    secrets.push(value.clone());
                }
            }
        }
        secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    }

    fn scrub_secret_text(text: &str, secrets: &[String]) -> String {
        if secrets.is_empty() || text.is_empty() {
            return text.to_owned();
        }
        let mut out = text.to_owned();
        for secret in secrets {
            if !secret.is_empty() && out.contains(secret.as_str()) {
                out = out.replace(secret.as_str(), REDACTED);
            }
        }
        out
    }

    pub(in super::super) async fn run_cli_turn(
        request: AgentRunRequest,
        mut emit: impl FnMut(AgentStreamEvent),
    ) {
        if request.run_id.trim().is_empty() {
            emit(AgentStreamEvent::Error {
                message: "轮次 ID 不能为空".into(),
            });
            return;
        }
        if request.user_prompt.trim().is_empty() {
            emit(AgentStreamEvent::Error {
                message: "创作请求不能为空".into(),
            });
            return;
        }
        let cfg = match load_cli_agents_config(&request.app_data_dir) {
            Ok(cfg) => cfg,
            Err(message) => {
                emit(AgentStreamEvent::Error { message });
                return;
            }
        };
        let profile = match request
            .cli_profile_json
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(raw) => match serde_json::from_str::<CliAgentProfile>(raw) {
                Ok(p) => p,
                Err(e) => {
                    emit(AgentStreamEvent::Error {
                        message: format!("解析 cli_profile_json 失败：{e}"),
                    });
                    return;
                }
            },
            None => cfg.primary_cli,
        };
        let permission_mode = match request
            .permission_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(raw) => match parse_permission_mode(raw) {
                Ok(mode) => mode,
                Err(message) => {
                    emit(AgentStreamEvent::Error { message });
                    return;
                }
            },
            None => cfg.permission_mode,
        };
        let project = match Project::open(&request.app_data_dir, &request.target) {
            Ok(project) => Arc::new(project),
            Err(message) => {
                emit(AgentStreamEvent::Error { message });
                return;
            }
        };
        let project_lock = match project.lock() {
            Ok(lock) => lock,
            Err(message) => {
                emit(AgentStreamEvent::Error { message });
                return;
            }
        };
        let (_active_request, cancel_token) =
            match ActiveRequestGuard::register(&request_key(&request.run_id)) {
                Ok(pair) => pair,
                Err(message) => {
                    emit(AgentStreamEvent::Error { message });
                    return;
                }
            };

        let session_id = request
            .session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let mut existing_transcript = None;
        let mut active_session_guard = None;
        if let Some(ref sid) = session_id {
            let defaults = AgentCreateSessionOptions {
                session_id: Some(sid.clone()),
                backend: Some("cli".into()),
                cli_preset_id: Some(profile.preset_id.clone()),
                cli_adapter: Some(profile.adapter.as_str().into()),
                model: (!profile.model.trim().is_empty()).then(|| profile.model.trim().to_owned()),
                thought_level: (!profile.thought_level.trim().is_empty())
                    .then(|| profile.thought_level.trim().to_owned()),
                permission_mode: Some(permission_mode_as_str(permission_mode).into()),
                title: None,
            };
            match ensure_session_for_turn(&project, sid, defaults) {
                Ok(transcript) => existing_transcript = Some(transcript),
                Err(message) => {
                    emit(AgentStreamEvent::Error { message });
                    return;
                }
            }
            match ActiveSessionGuard::register(&project.project_hash(), sid) {
                Ok(guard) => active_session_guard = Some(guard),
                Err(message) => {
                    emit(AgentStreamEvent::Error { message });
                    return;
                }
            }
        }

        // 前置快照硬闸门：捕获失败直接退出，绝不无快照启动外部 CLI。
        let proj_before = Arc::clone(&project);
        let snapshot = match tokio::task::spawn_blocking(move || {
            DirectoryTurnSnapshot::capture_before(&proj_before)
        })
        .await
        .map_err(|e| format!("前置目录快照任务异常：{e}"))
        .and_then(|res| res)
        {
            Ok(snapshot) => snapshot,
            Err(message) => {
                drop(active_session_guard);
                emit(AgentStreamEvent::Error { message });
                return;
            }
        };

        let mcp_servers = build_mcp_servers(&project, permission_mode);
        let session_config = match resolve_profile_session_config(
            &profile,
            project.root().to_path_buf(),
            permission_mode,
            mcp_servers,
        ) {
            Ok(cfg) => cfg,
            Err(message) => {
                drop(active_session_guard);
                emit(AgentStreamEvent::Error { message });
                return;
            }
        };

        let resume_id = existing_transcript.as_ref().and_then(|t| {
            let matches_preset =
                t.session.cli_preset_id.as_deref() == Some(profile.preset_id.as_str());
            let matches_adapter =
                t.session.cli_adapter.as_deref() == Some(profile.adapter.as_str());
            if matches_preset && matches_adapter {
                t.session
                    .engine_session_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
            } else {
                None
            }
        });
        let prior_turns = existing_transcript
            .as_ref()
            .map(|t| t.turns.clone())
            .unwrap_or_default();

        let open_cancel = Arc::new(AtomicBool::new(false));
        let open_cancel_watcher = open_cancel.clone();
        let cancel_watcher_token = cancel_token.clone();
        let cancel_task = tokio::spawn(async move {
            cancel_watcher_token.cancelled().await;
            open_cancel_watcher.store(true, Ordering::Release);
        });

        let (tx, mut rx) = tokio_mpsc::unbounded_channel::<AgentStreamEvent>();
        let worker_run_id = request.run_id.clone();
        let worker_session_id = session_id.clone();
        let worker_profile = profile.clone();
        let worker_prompt = request.user_prompt.clone();
        let worker_cancel = cancel_token.clone();
        let worker_tx = tx.clone();

        let worker = tokio::task::spawn_blocking(move || -> CliTurnOutcome {
            let runtime = AgentRuntime::new().with_timeouts(Timeouts {
                exit_grace: Duration::from_millis(120),
                term_grace: Duration::from_millis(250),
                ..Timeouts::default()
            });

            let mut used_fallback_context = false;
            let mut is_new_cli_session = true;
            let session = if let Some(eid) = resume_id {
                match runtime.resume_cancellable(
                    session_config.clone(),
                    EngineSessionId(eid),
                    open_cancel.clone(),
                ) {
                    Ok(handle) => {
                        is_new_cli_session = false;
                        handle
                    }
                    Err(_) => {
                        if worker_cancel.is_cancelled() || open_cancel.load(Ordering::Acquire) {
                            return CliTurnOutcome {
                                assistant_text: String::new(),
                                thought_text: String::new(),
                                activities: Vec::new(),
                                engine_session_id: None,
                                effective_model: None,
                                effective_thought_level: None,
                                cancelled: true,
                                error_message: None,
                            };
                        }
                        used_fallback_context = true;
                        match runtime.start_cancellable(session_config, open_cancel.clone()) {
                            Ok(handle) => handle,
                            Err(err) => {
                                let cancelled = worker_cancel.is_cancelled()
                                    || open_cancel.load(Ordering::Acquire);
                                return CliTurnOutcome {
                                    assistant_text: String::new(),
                                    thought_text: String::new(),
                                    activities: Vec::new(),
                                    engine_session_id: None,
                                    effective_model: None,
                                    effective_thought_level: None,
                                    cancelled,
                                    error_message: (!cancelled)
                                        .then(|| format!("启动本机 CLI 失败：{err}")),
                                };
                            }
                        }
                    }
                }
            } else {
                match runtime.start_cancellable(session_config, open_cancel.clone()) {
                    Ok(handle) => handle,
                    Err(err) => {
                        let cancelled =
                            worker_cancel.is_cancelled() || open_cancel.load(Ordering::Acquire);
                        return CliTurnOutcome {
                            assistant_text: String::new(),
                            thought_text: String::new(),
                            activities: Vec::new(),
                            engine_session_id: None,
                            effective_model: None,
                            effective_thought_level: None,
                            cancelled,
                            error_message: (!cancelled)
                                .then(|| format!("启动本机 CLI 失败：{err}")),
                        };
                    }
                }
            };

            let engine_session_id = session.identity().engine_session_id.0;
            let mut controls = session.controls();
            if worker_profile.adapter == CliAdapter::Codex {
                wait_codex_initial_controls(&session, &mut controls);
            }

            let wanted_model = worker_profile.model.trim();
            if !wanted_model.is_empty() && controls.models.iter().any(|m| m.id == wanted_model) {
                let _ = session.set_model(wanted_model);
                controls = session.controls();
            }
            let wanted_thought = worker_profile.thought_level.trim();
            if !wanted_thought.is_empty()
                && controls
                    .thought_levels
                    .iter()
                    .any(|t| t.id == wanted_thought)
            {
                let _ = session.set_thought_level(wanted_thought);
                controls = session.controls();
            }

            let _ = worker_tx.send(AgentStreamEvent::ControlsUpdated {
                controls_json: format_controls_json(
                    worker_session_id.as_deref(),
                    &engine_session_id,
                    &worker_profile,
                    permission_mode,
                    &controls,
                ),
            });

            if worker_cancel.is_cancelled() {
                let _ = session.close();
                return CliTurnOutcome {
                    assistant_text: String::new(),
                    thought_text: String::new(),
                    activities: Vec::new(),
                    engine_session_id: Some(engine_session_id),
                    effective_model: controls.current_model_id,
                    effective_thought_level: controls.current_thought_level_id,
                    cancelled: true,
                    error_message: None,
                };
            }

            let mut submitted_text = String::new();
            if is_new_cli_session {
                submitted_text.push_str(CLIENT_HOST_SCOPE_PREFIX);
            }
            if used_fallback_context {
                if let Some(prefix) =
                    build_resume_fallback_context(&prior_turns, RESUME_CONTEXT_MAX_BYTES)
                {
                    submitted_text.push_str(&prefix);
                }
            }
            submitted_text.push_str(&worker_prompt);

            let turn = match session.submit(TurnInput {
                text: submitted_text,
            }) {
                Ok(turn) => turn,
                Err(err) => {
                    let _ = session.close();
                    return CliTurnOutcome {
                        assistant_text: String::new(),
                        thought_text: String::new(),
                        activities: Vec::new(),
                        engine_session_id: Some(engine_session_id),
                        effective_model: controls.current_model_id,
                        effective_thought_level: controls.current_thought_level_id,
                        cancelled: false,
                        error_message: Some(format!("提交本机 CLI 请求失败：{err}")),
                    };
                }
            };

            let mut assistant_text = String::new();
            let mut thought_text = String::new();
            let mut activities: Vec<AgentSavedActivity> = Vec::new();
            let mut started_tools: HashSet<ItemId> = HashSet::new();
            let mut finished_tools: HashSet<ItemId> = HashSet::new();
            let mut tool_names: BTreeMap<ItemId, String> = BTreeMap::new();
            let mut pending_approvals: Vec<PendingApproval> = Vec::new();
            let mut pending_user_inputs: Vec<PendingUserInput> = Vec::new();
            let mut secret_values: Vec<String> = Vec::new();
            let mut cancel_sent_at: Option<Instant> = None;
            let mut last_error: Option<String> = None;
            let mut cancelled = false;

            loop {
                if worker_cancel.is_cancelled() {
                    if !pending_user_inputs.is_empty() {
                        decline_and_clear_pending_user_inputs(
                            &session,
                            &mut pending_user_inputs,
                            &worker_run_id,
                        );
                    }
                    if !pending_approvals.is_empty() {
                        reject_and_clear_pending_approvals(
                            &session,
                            &mut pending_approvals,
                            &worker_run_id,
                        );
                    }
                    if let Some(at) = cancel_sent_at {
                        if at.elapsed() >= CANCEL_GRACE {
                            cancelled = true;
                            break;
                        }
                    } else {
                        let _ = session.cancel(turn);
                        cancel_sent_at = Some(Instant::now());
                    }
                }

                let mut resolved_ui_indices = Vec::new();
                for (idx, pending) in pending_user_inputs.iter().enumerate() {
                    match pending.rx.try_recv() {
                        Ok(raw_json) => {
                            let response = parse_user_input_response(&raw_json)
                                .unwrap_or(UserInputResponse::Decline);
                            if let UserInputResponse::Submit(ref answers) = response {
                                collect_secret_values(
                                    &pending.request,
                                    answers,
                                    &mut secret_values,
                                );
                            }
                            let _ = session.respond_user_input(pending.runtime_id, response);
                            resolved_ui_indices.push(idx);
                        }
                        Err(TryRecvError::Disconnected) => {
                            let _ = session
                                .respond_user_input(pending.runtime_id, UserInputResponse::Decline);
                            resolved_ui_indices.push(idx);
                        }
                        Err(TryRecvError::Empty) => {}
                    }
                }
                for idx in resolved_ui_indices.into_iter().rev() {
                    let mut item = pending_user_inputs.remove(idx);
                    remove_user_input_waiter(&worker_run_id, &item.request_id);
                    item.guard.disarm();
                }

                let mut resolved_indices = Vec::new();
                for (idx, pending) in pending_approvals.iter().enumerate() {
                    match pending.rx.try_recv() {
                        Ok(option_id) => {
                            let decision = resolve_approval_decision(&pending.request, &option_id);
                            let _ = session.decide(pending.runtime_id, decision);
                            resolved_indices.push(idx);
                        }
                        Err(TryRecvError::Disconnected) => {
                            let _ = session.decide(pending.runtime_id, ApprovalDecision::Deny);
                            resolved_indices.push(idx);
                        }
                        Err(TryRecvError::Empty) => {}
                    }
                }
                for idx in resolved_indices.into_iter().rev() {
                    let mut item = pending_approvals.remove(idx);
                    remove_approval_waiter(&worker_run_id, &item.approval_id);
                    item.guard.disarm();
                }

                match session.events().recv_timeout(Duration::from_millis(20)) {
                    Ok(AgentEvent::ControlsUpdated(next)) => {
                        controls = next;
                        let _ = worker_tx.send(AgentStreamEvent::ControlsUpdated {
                            controls_json: format_controls_json(
                                worker_session_id.as_deref(),
                                &engine_session_id,
                                &worker_profile,
                                permission_mode,
                                &controls,
                            ),
                        });
                    }
                    Ok(AgentEvent::ThoughtDelta { text, .. }) if !text.is_empty() => {
                        let safe = scrub_secret_text(&text, &secret_values);
                        thought_text.push_str(&safe);
                        let _ = worker_tx.send(AgentStreamEvent::ThoughtDelta { delta: safe });
                    }
                    Ok(AgentEvent::TextDelta { text, .. }) if !text.is_empty() => {
                        let safe = scrub_secret_text(&text, &secret_values);
                        assistant_text.push_str(&safe);
                        let _ = worker_tx.send(AgentStreamEvent::AssistantDelta { delta: safe });
                    }
                    Ok(AgentEvent::ToolUpdated(tool)) => {
                        let call_id = format!("cli-tool-{}", tool.item.0);
                        let name = tool
                            .title
                            .clone()
                            .or_else(|| tool.kind.clone())
                            .or_else(|| tool_names.get(&tool.item).cloned())
                            .unwrap_or_else(|| "tool".into());
                        tool_names.entry(tool.item).or_insert_with(|| name.clone());
                        if started_tools.insert(tool.item) {
                            activities.push(AgentSavedActivity {
                                id: call_id.clone(),
                                kind: "tool".into(),
                                name: name.clone(),
                                reference_path: None,
                                completed: false,
                                ok: true,
                                output_preview: String::new(),
                            });
                            let _ = worker_tx.send(AgentStreamEvent::ToolCallStarted {
                                call_id: call_id.clone(),
                                name: name.clone(),
                            });
                        }
                        if matches!(
                            tool.status.as_deref(),
                            Some("completed" | "failed" | "error" | "cancelled")
                        ) && finished_tools.insert(tool.item)
                        {
                            let ok = tool.status.as_deref() == Some("completed");
                            let content_text = if !tool.structured_content.is_empty() {
                                tool.structured_content
                                    .iter()
                                    .map(|s| s.0.as_str())
                                    .collect::<Vec<_>>()
                                    .join("\n")
                            } else {
                                tool.content.join("\n")
                            };
                            let preview =
                                scrub_secret_text(&truncate_preview(&content_text), &secret_values);
                            let safe_content = scrub_secret_text(&content_text, &secret_values);
                            let output_json = json!({
                                "ok": ok,
                                "status": tool.status,
                                "output": safe_content,
                            })
                            .to_string();
                            if let Some(act) = activities
                                .iter_mut()
                                .find(|a| a.id == call_id && a.kind == "tool")
                            {
                                act.completed = true;
                                act.ok = ok;
                                act.output_preview = preview;
                            }
                            let _ = worker_tx.send(AgentStreamEvent::ToolCallFinished {
                                call_id,
                                name,
                                ok,
                                output_json,
                            });
                        }
                    }
                    Ok(AgentEvent::ApprovalRequested(req)) => match permission_mode {
                        PermissionMode::AutoApprove => {
                            let decision = auto_allow_decision(&req);
                            let _ = session.decide(req.id, decision);
                        }
                        PermissionMode::ReadOnly => {
                            let _ = session.decide(req.id, ApprovalDecision::Deny);
                        }
                        PermissionMode::Interactive => {
                            let approval_id = format!("appr-{}", req.id.0);
                            let (appr_tx, appr_rx) = mpsc::channel::<String>();
                            register_approval_waiter(&worker_run_id, &approval_id, appr_tx);
                            let options_json = serialize_approval_options(&req);
                            let title = req.title.clone().unwrap_or_else(|| "工具执行审批".into());
                            let _ = worker_tx.send(AgentStreamEvent::ApprovalRequested {
                                approval_id: approval_id.clone(),
                                title,
                                options_json,
                            });
                            pending_approvals.push(PendingApproval {
                                approval_id: approval_id.clone(),
                                runtime_id: req.id,
                                request: req,
                                rx: appr_rx,
                                guard: ApprovalWaitGuard::new(&worker_run_id, &approval_id),
                            });
                        }
                    },
                    Ok(AgentEvent::UserInputRequested(req)) => {
                        let request_id = format!("ask-{}", req.id.0);
                        let (ui_tx, ui_rx) = mpsc::channel::<String>();
                        register_user_input_waiter(&worker_run_id, &request_id, ui_tx, req.clone());
                        let fields_json =
                            serde_json::to_string(&req.fields).unwrap_or_else(|_| "[]".into());
                        let title = req.title.clone().unwrap_or_default();
                        let _ = worker_tx.send(AgentStreamEvent::UserInputRequested {
                            request_id: request_id.clone(),
                            title,
                            fields_json,
                        });
                        pending_user_inputs.push(PendingUserInput {
                            request_id: request_id.clone(),
                            runtime_id: req.id,
                            request: req,
                            rx: ui_rx,
                            guard: UserInputWaitGuard::new(&worker_run_id, &request_id),
                        });
                    }
                    Ok(AgentEvent::Error(err)) => {
                        last_error = Some(scrub_secret_text(
                            &format!("本机 CLI 运行错误：{err}"),
                            &secret_values,
                        ));
                    }
                    Ok(AgentEvent::TurnFinished { status, .. }) => {
                        match status {
                            TurnStatus::Completed => {
                                finalize_open_tools(
                                    &mut started_tools,
                                    &mut finished_tools,
                                    &tool_names,
                                    &mut activities,
                                    true,
                                    &worker_tx,
                                );
                            }
                            TurnStatus::Cancelled => {
                                cancelled = true;
                                finalize_open_tools(
                                    &mut started_tools,
                                    &mut finished_tools,
                                    &tool_names,
                                    &mut activities,
                                    false,
                                    &worker_tx,
                                );
                            }
                            TurnStatus::Failed => {
                                if last_error.is_none() {
                                    last_error = Some("本机 CLI 执行失败".into());
                                }
                                finalize_open_tools(
                                    &mut started_tools,
                                    &mut finished_tools,
                                    &tool_names,
                                    &mut activities,
                                    false,
                                    &worker_tx,
                                );
                            }
                        }
                        break;
                    }
                    Ok(AgentEvent::Exited(_)) => {
                        if worker_cancel.is_cancelled() {
                            cancelled = true;
                        } else if last_error.is_none() {
                            last_error = Some("本机 CLI 进程意外退出".into());
                        }
                        finalize_open_tools(
                            &mut started_tools,
                            &mut finished_tools,
                            &tool_names,
                            &mut activities,
                            false,
                            &worker_tx,
                        );
                        break;
                    }
                    Ok(_) => {}
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => {
                        if worker_cancel.is_cancelled() {
                            cancelled = true;
                        } else if last_error.is_none() {
                            last_error = Some("本机 CLI 事件通道意外断开".into());
                        }
                        finalize_open_tools(
                            &mut started_tools,
                            &mut finished_tools,
                            &tool_names,
                            &mut activities,
                            false,
                            &worker_tx,
                        );
                        break;
                    }
                }
            }

            decline_and_clear_pending_user_inputs(
                &session,
                &mut pending_user_inputs,
                &worker_run_id,
            );
            reject_and_clear_pending_approvals(&session, &mut pending_approvals, &worker_run_id);
            let _ = session.close();

            if !secret_values.is_empty() {
                assistant_text = scrub_secret_text(&assistant_text, &secret_values);
                thought_text = scrub_secret_text(&thought_text, &secret_values);
                for act in &mut activities {
                    act.name = scrub_secret_text(&act.name, &secret_values);
                    act.output_preview = scrub_secret_text(&act.output_preview, &secret_values);
                }
                last_error = last_error.map(|msg| scrub_secret_text(&msg, &secret_values));
            }

            CliTurnOutcome {
                assistant_text,
                thought_text,
                activities,
                engine_session_id: Some(engine_session_id),
                effective_model: controls.current_model_id,
                effective_thought_level: controls.current_thought_level_id,
                cancelled,
                error_message: last_error,
            }
        });

        drop(tx);
        while let Some(ev) = rx.recv().await {
            emit(ev);
        }
        cancel_task.abort();
        let mut outcome = match worker.await {
            Ok(outcome) => outcome,
            Err(e) => CliTurnOutcome {
                assistant_text: String::new(),
                thought_text: String::new(),
                activities: Vec::new(),
                engine_session_id: None,
                effective_model: None,
                effective_thought_level: None,
                cancelled: false,
                error_message: Some(format!("本机 CLI 工作线程异常退出：{e}")),
            },
        };

        // 无论 Done / Cancelled / Error，均在子进程关闭后执行后置目录快照。
        let proj_after = Arc::clone(&project);
        let prompt_preview = request.user_prompt.clone();
        let change_summary = match tokio::task::spawn_blocking(move || {
            snapshot.capture_after_and_commit(&proj_after, prompt_preview)
        })
        .await
        .map_err(|e| format!("后置目录快照任务异常：{e}"))
        .and_then(|res| res)
        {
            Ok(summary) => summary,
            Err(message) => {
                if outcome.error_message.is_none() {
                    outcome.error_message = Some(message.clone());
                }
                None
            }
        };

        if let Some(ref summary) = change_summary {
            emit(AgentStreamEvent::TurnChangesReady {
                summary: summary.clone(),
            });
        }

        if let Some(ref sid) = session_id {
            let saved_turn = AgentSavedTurn {
                turn_id: request.run_id.clone(),
                user_prompt: request.user_prompt.clone(),
                assistant_text: outcome.assistant_text.clone(),
                thought_text: outcome.thought_text.clone(),
                activities: outcome.activities,
                change_summary,
                steps: Some(1),
                step_limit_reached: false,
                cancelled: outcome.cancelled,
                error_message: outcome.error_message.clone(),
                created_at: now_iso_utc(),
            };
            let meta = SessionTurnUpdate {
                backend: "cli".into(),
                cli_preset_id: Some(profile.preset_id.clone()),
                cli_adapter: Some(profile.adapter.as_str().into()),
                engine_session_id: outcome.engine_session_id,
                model: outcome.effective_model.or_else(|| {
                    (!profile.model.trim().is_empty()).then(|| profile.model.trim().to_owned())
                }),
                thought_level: outcome.effective_thought_level.or_else(|| {
                    (!profile.thought_level.trim().is_empty())
                        .then(|| profile.thought_level.trim().to_owned())
                }),
                permission_mode: Some(permission_mode_as_str(permission_mode).into()),
            };
            if let Err(err) = append_turn_to_session(&project, sid, saved_turn, meta) {
                if outcome.error_message.is_none() {
                    outcome.error_message = Some(err);
                }
            }
        }

        // 先释放运行态登记与互斥锁，确保前端/测试收到终止事件后立即可执行删除或新轮次。
        drop(active_session_guard);
        drop(_active_request);
        drop(project_lock);

        if outcome.cancelled {
            emit(AgentStreamEvent::Cancelled);
        } else if let Some(message) = outcome.error_message {
            emit(AgentStreamEvent::Error { message });
        } else {
            emit(AgentStreamEvent::Done {
                summary: outcome.assistant_text,
                steps: 1,
                step_limit_reached: false,
            });
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(super) use desktop::run_cli_turn;
