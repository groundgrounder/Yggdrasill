use std::collections::HashSet;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};

use super::snapshot::{AgentProjectTarget, AgentTurnChangeSummary, Project};
use crate::llm::LlmMessage;
use crate::storage::{generate_id, now_iso_utc, validate_safe_id};
use crate::workspace::{atomic_write_contained, resolve_contained_target};

pub const MAX_TRANSCRIPT_BYTES: usize = 1_048_576;
const MAX_READ_TRANSCRIPT_BYTES: u64 = 4 * 1024 * 1024;
const DEFAULT_SESSION_TITLE: &str = "新对话";
const AUTO_TITLE_MAX_CHARS: usize = 36;
const TRIM_ACTIVITY_PREVIEW_BYTES: usize = 512;
const TRIM_THOUGHT_BYTES: usize = 512;
const INDEX_FILE: &str = "index.json";

static ACTIVE_SESSIONS: OnceLock<Mutex<HashSet<(String, String)>>> = OnceLock::new();
static SESSIONS_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSessionSummary {
    pub session_id: String,
    pub title: String,
    #[serde(default)]
    pub title_customized: bool,
    pub backend: String,
    #[serde(default)]
    pub cli_preset_id: Option<String>,
    #[serde(default)]
    pub cli_adapter: Option<String>,
    #[serde(default)]
    pub engine_session_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub thought_level: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub turn_count: u32,
    #[serde(default)]
    pub snapshot_ids: Vec<String>,
    #[serde(default)]
    pub is_running: bool,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSavedActivity {
    pub id: String,
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub reference_path: Option<String>,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub ok: bool,
    #[serde(default)]
    pub output_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSavedTurn {
    pub turn_id: String,
    pub user_prompt: String,
    #[serde(default)]
    pub assistant_text: String,
    #[serde(default)]
    pub thought_text: String,
    #[serde(default)]
    pub activities: Vec<AgentSavedActivity>,
    #[serde(default)]
    pub change_summary: Option<AgentTurnChangeSummary>,
    #[serde(default)]
    pub steps: Option<u32>,
    #[serde(default)]
    pub step_limit_reached: bool,
    #[serde(default)]
    pub cancelled: bool,
    #[serde(default)]
    pub error_message: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSessionTranscript {
    pub session: AgentSessionSummary,
    #[serde(default)]
    pub turns: Vec<AgentSavedTurn>,
    #[serde(default)]
    pub truncated: bool,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AgentCreateSessionOptions {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub backend: Option<String>,
    #[serde(default)]
    pub cli_preset_id: Option<String>,
    #[serde(default)]
    pub cli_adapter: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub thought_level: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AgentSessionCleanupResult {
    pub deleted_session_ids: Vec<String>,
    pub skipped_running_session_ids: Vec<String>,
    pub deleted_snapshot_ids: Vec<String>,
    pub retained_shared_snapshot_ids: Vec<String>,
}

pub(super) struct ActiveSessionGuard {
    project_hash: String,
    session_id: String,
}

impl ActiveSessionGuard {
    pub(super) fn register(project_hash: &str, session_id: &str) -> Result<Self, String> {
        validate_safe_id(session_id)?;
        let mut active = ACTIVE_SESSIONS
            .get_or_init(|| Mutex::new(HashSet::new()))
            .lock()
            .map_err(|_| "会话运行状态锁不可用")?;
        let key = (project_hash.to_owned(), session_id.to_owned());
        if !active.insert(key.clone()) {
            return Err("该会话已有正在运行的轮次".into());
        }
        Ok(Self {
            project_hash: key.0,
            session_id: key.1,
        })
    }
}

impl Drop for ActiveSessionGuard {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE_SESSIONS
            .get_or_init(|| Mutex::new(HashSet::new()))
            .lock()
        {
            active.remove(&(self.project_hash.clone(), self.session_id.clone()));
        }
    }
}

pub(super) fn is_session_running(project_hash: &str, session_id: &str) -> bool {
    ACTIVE_SESSIONS
        .get_or_init(|| Mutex::new(HashSet::new()))
        .lock()
        .map(|active| active.contains(&(project_hash.to_owned(), session_id.to_owned())))
        .unwrap_or(false)
}

fn io_lock() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    SESSIONS_IO_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "会话存储锁不可用".into())
}

fn sessions_rel_dir(project: &Project) -> String {
    format!("agent_sessions/{}", project.project_hash())
}

fn index_rel_path(project: &Project) -> String {
    format!("{}/{INDEX_FILE}", sessions_rel_dir(project))
}

fn transcript_rel_path(project: &Project, session_id: &str) -> String {
    format!("{}/{session_id}.transcript.json", sessions_rel_dir(project))
}

fn normalize_backend(raw: Option<&str>) -> Result<String, String> {
    match raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        None | Some("api") => Ok("api".into()),
        Some("cli") => Ok("cli".into()),
        Some(other) => Err(format!(
            "不支持的会话后端：{other}（仅允许 \"api\" 或 \"cli\"）"
        )),
    }
}

fn normalize_permission_mode(raw: Option<&str>) -> Result<Option<String>, String> {
    match raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        None => Ok(None),
        Some("interactive") => Ok(Some("interactive".into())),
        Some("auto_approve") => Ok(Some("auto_approve".into())),
        Some("read_only") => Ok(Some("read_only".into())),
        Some(other) => Err(format!("不支持的权限档位：{other}")),
    }
}

fn normalize_opt_string(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

fn collapse_whitespace(text: &str) -> String {
    let mut out = String::with_capacity(text.len().min(128));
    let mut prev_space = false;
    for ch in text.chars() {
        if ch.is_control() || ch.is_whitespace() {
            if !out.is_empty() && !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

#[flutter_rust_bridge::frb(ignore)]
pub fn auto_title_from_prompt(prompt: &str) -> String {
    let first_line = prompt
        .lines()
        .map(collapse_whitespace)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    let title: String = first_line.chars().take(AUTO_TITLE_MAX_CHARS).collect();
    if title.is_empty() {
        DEFAULT_SESSION_TITLE.into()
    } else {
        title
    }
}

fn read_bounded_regular_file(path: &Path, max_bytes: u64) -> Option<Vec<u8>> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > max_bytes {
        return None;
    }
    let file = fs::File::open(path).ok()?;
    let opened_meta = file.metadata().ok()?;
    if !opened_meta.is_file() || opened_meta.len() > max_bytes {
        return None;
    }
    let mut raw = Vec::new();
    file.take(max_bytes + 1).read_to_end(&mut raw).ok()?;
    if raw.len() as u64 > max_bytes {
        return None;
    }
    Some(raw)
}

fn load_index_unlocked(project: &Project) -> Result<Vec<AgentSessionSummary>, String> {
    let path = resolve_contained_target(project.app_root(), &index_rel_path(project))?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            return Err("会话索引文件异常：禁止使用符号链接".into());
        }
        Ok(meta) if !meta.is_file() => return Err("会话索引路径不是普通文件".into()),
        Ok(_) => {}
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("无法检查会话索引：{e}")),
    }
    let bytes = fs::read(&path).map_err(|e| format!("无法读取会话索引：{e}"))?;
    let mut sessions: Vec<AgentSessionSummary> =
        serde_json::from_slice(&bytes).map_err(|_| "会话索引格式无效".to_string())?;
    let hash = project.project_hash();
    for s in &mut sessions {
        s.is_running = is_session_running(&hash, &s.session_id);
    }
    Ok(sessions)
}

fn save_index_unlocked(project: &Project, sessions: &[AgentSessionSummary]) -> Result<(), String> {
    let mut clean: Vec<AgentSessionSummary> = sessions.to_vec();
    for item in &mut clean {
        // 运行状态仅在读取时动态叠加，不持久化到磁盘避免异常退出后残留脏状态。
        item.is_running = false;
    }
    let bytes = serde_json::to_vec(&clean).map_err(|e| format!("会话索引序列化失败：{e}"))?;
    atomic_write_contained(project.app_root(), &index_rel_path(project), &bytes)
}

fn load_transcript_unlocked(
    project: &Project,
    session_id: &str,
) -> Result<Option<AgentSessionTranscript>, String> {
    validate_safe_id(session_id)?;
    let path = resolve_contained_target(
        project.app_root(),
        &transcript_rel_path(project, session_id),
    )?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            return Err("会话记录文件异常：禁止使用符号链接".into());
        }
        Ok(meta) if !meta.is_file() => return Err("会话记录路径不是普通文件".into()),
        Ok(_) => {}
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("无法检查会话记录：{e}")),
    }
    let bytes = fs::read(&path).map_err(|e| format!("无法读取会话记录：{e}"))?;
    let mut transcript: AgentSessionTranscript =
        serde_json::from_slice(&bytes).map_err(|_| "会话记录格式无效".to_string())?;
    transcript.session.is_running = is_session_running(&project.project_hash(), session_id);
    Ok(Some(transcript))
}

fn save_transcript_unlocked(
    project: &Project,
    transcript: &mut AgentSessionTranscript,
) -> Result<Vec<u8>, String> {
    validate_safe_id(&transcript.session.session_id)?;
    let mut disk_copy = transcript.clone();
    disk_copy.session.is_running = false;
    let _ = trim_session_transcript(&mut disk_copy, MAX_TRANSCRIPT_BYTES)?;
    transcript.truncated = disk_copy.truncated;
    transcript.turns = disk_copy.turns.clone();
    let bytes = serde_json::to_vec(&disk_copy).map_err(|e| format!("会话记录序列化失败：{e}"))?;
    atomic_write_contained(
        project.app_root(),
        &transcript_rel_path(project, &disk_copy.session.session_id),
        &bytes,
    )?;
    Ok(bytes)
}

fn encoded_size(transcript: &AgentSessionTranscript) -> Result<usize, String> {
    serde_json::to_vec(transcript)
        .map(|v| v.len())
        .map_err(|e| format!("会话记录序列化失败：{e}"))
}

fn shrink_utf8_to_bytes(text: &mut String, max_bytes: usize, add_ellipsis: bool) -> bool {
    if text.len() <= max_bytes {
        return false;
    }
    if max_bytes == 0 {
        text.clear();
        return true;
    }
    if add_ellipsis && max_bytes > '…'.len_utf8() {
        let budget = max_bytes - '…'.len_utf8();
        let end = text.floor_char_boundary(budget);
        text.truncate(end);
        text.push('…');
    } else {
        let end = text.floor_char_boundary(max_bytes);
        text.truncate(end);
    }
    true
}

/// 将单份会话转录裁剪到 `max_bytes` 以内，保证输出始终为合法完整 JSON。
/// 裁剪顺序：较早轮次工具输出预览 → 较早轮次思考文本 → 移除最早轮次（至少保留最新一轮）→ 压缩最新一轮超长字段。
#[flutter_rust_bridge::frb(ignore)]
pub fn trim_session_transcript(
    transcript: &mut AgentSessionTranscript,
    max_bytes: usize,
) -> Result<bool, String> {
    if encoded_size(transcript)? <= max_bytes {
        return Ok(false);
    }
    transcript.truncated = true;

    // 第一阶段：按从旧到新顺序裁剪工具输出预览。
    let mut size = encoded_size(transcript)?;
    for turn_idx in 0..transcript.turns.len() {
        if size <= max_bytes {
            return Ok(true);
        }
        let act_count = transcript.turns[turn_idx].activities.len();
        for act_idx in 0..act_count {
            if size <= max_bytes {
                return Ok(true);
            }
            if shrink_utf8_to_bytes(
                &mut transcript.turns[turn_idx].activities[act_idx].output_preview,
                TRIM_ACTIVITY_PREVIEW_BYTES,
                true,
            ) {
                size = encoded_size(transcript)?;
            }
        }
    }

    // 第二阶段：按从旧到新顺序裁剪思考文本。
    for turn_idx in 0..transcript.turns.len() {
        if size <= max_bytes {
            return Ok(true);
        }
        if shrink_utf8_to_bytes(
            &mut transcript.turns[turn_idx].thought_text,
            TRIM_THOUGHT_BYTES,
            true,
        ) {
            size = encoded_size(transcript)?;
        }
    }

    // 第三阶段：移除最早的历史轮次（至少保留最新一轮）。
    while size > max_bytes && transcript.turns.len() > 1 {
        transcript.turns.remove(0);
        size = encoded_size(transcript)?;
    }

    // 第四阶段：若仅剩最新一轮仍超限，逐项压减该轮超长字段。
    if size > max_bytes && !transcript.turns.is_empty() {
        let last_idx = transcript.turns.len() - 1;
        for act in &mut transcript.turns[last_idx].activities {
            if !act.output_preview.is_empty() {
                act.output_preview.clear();
            }
        }
        size = encoded_size(transcript)?;
        if size > max_bytes && !transcript.turns[last_idx].thought_text.is_empty() {
            transcript.turns[last_idx].thought_text.clear();
            size = encoded_size(transcript)?;
        }
        while size > max_bytes && !transcript.turns[last_idx].activities.is_empty() {
            let keep = transcript.turns[last_idx].activities.len() / 2;
            transcript.turns[last_idx].activities.truncate(keep);
            size = encoded_size(transcript)?;
        }
        if size > max_bytes {
            if let Some(summary) = transcript.turns[last_idx].change_summary.as_mut() {
                summary.user_prompt_preview.clear();
                if !summary.files.is_empty() {
                    summary.files.clear();
                }
            }
            size = encoded_size(transcript)?;
        }
        if size > max_bytes {
            if let Some(err) = transcript.turns[last_idx].error_message.as_mut() {
                let target = err.len() / 2;
                shrink_utf8_to_bytes(err, target.min(1024), true);
            }
            size = encoded_size(transcript)?;
        }
        while size > max_bytes
            && (!transcript.turns[last_idx].assistant_text.is_empty()
                || !transcript.turns[last_idx].user_prompt.is_empty())
        {
            let overflow = size - max_bytes;
            let last = &mut transcript.turns[last_idx];
            if last.assistant_text.len() >= last.user_prompt.len()
                && !last.assistant_text.is_empty()
            {
                let next_len = last
                    .assistant_text
                    .len()
                    .saturating_sub(overflow.max(last.assistant_text.len() / 4).max(1));
                shrink_utf8_to_bytes(&mut last.assistant_text, next_len, next_len > 0);
            } else {
                let next_len = last
                    .user_prompt
                    .len()
                    .saturating_sub(overflow.max(last.user_prompt.len() / 4).max(1));
                shrink_utf8_to_bytes(&mut last.user_prompt, next_len, next_len > 0);
            }
            size = encoded_size(transcript)?;
        }
    }

    if size > max_bytes {
        let target = transcript.session.title.len().min(64);
        shrink_utf8_to_bytes(&mut transcript.session.title, target, true);
    }

    Ok(true)
}

fn sort_sessions_desc(sessions: &mut [AgentSessionSummary]) {
    sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
}

fn read_transcript_search_texts(project: &Project, session_id: &str) -> Option<Vec<String>> {
    validate_safe_id(session_id).ok()?;
    let path = resolve_contained_target(
        project.app_root(),
        &transcript_rel_path(project, session_id),
    )
    .ok()?;
    let raw = read_bounded_regular_file(&path, MAX_READ_TRANSCRIPT_BYTES)?;
    let transcript: AgentSessionTranscript = serde_json::from_slice(&raw).ok()?;
    let mut texts = Vec::with_capacity(transcript.turns.len() * 2);
    for turn in transcript.turns {
        if !turn.user_prompt.is_empty() {
            texts.push(turn.user_prompt);
        }
        if !turn.assistant_text.is_empty() {
            texts.push(turn.assistant_text);
        }
    }
    Some(texts)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn list_sessions(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    query: Option<&str>,
    backend_filter: Option<&str>,
) -> Result<Vec<AgentSessionSummary>, String> {
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    let mut sessions = load_index_unlocked(&project)?;
    sort_sessions_desc(&mut sessions);

    let filter = backend_filter
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase);
    let needle = query
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    let mut result = Vec::new();
    for session in sessions {
        if let Some(ref wanted) = filter {
            let matched = match wanted.as_str() {
                "all" => true,
                "api" => session.backend == "api",
                "cli" => session.backend == "cli",
                preset => session
                    .cli_preset_id
                    .as_deref()
                    .is_some_and(|id| id.eq_ignore_ascii_case(preset)),
            };
            if !matched {
                continue;
            }
        }
        if let Some(ref needle) = needle {
            let title_hit = session.title.to_lowercase().contains(needle);
            if !title_hit {
                let Some(texts) = read_transcript_search_texts(&project, &session.session_id)
                else {
                    continue;
                };
                if !texts.iter().any(|t| t.to_lowercase().contains(needle)) {
                    continue;
                }
            }
        }
        result.push(session);
    }
    Ok(result)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn create_session(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    options: AgentCreateSessionOptions,
) -> Result<AgentSessionSummary, String> {
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    create_session_unlocked(&project, options)
}

fn create_session_unlocked(
    project: &Project,
    options: AgentCreateSessionOptions,
) -> Result<AgentSessionSummary, String> {
    let session_id = match normalize_opt_string(options.session_id) {
        Some(id) => {
            validate_safe_id(&id)?;
            id
        }
        None => generate_id("sess"),
    };
    let backend = normalize_backend(options.backend.as_deref())?;
    let permission_mode = normalize_permission_mode(options.permission_mode.as_deref())?;
    let custom_title = normalize_opt_string(options.title);
    let (title, title_customized) = match custom_title {
        Some(t) => (collapse_whitespace(&t), true),
        None => (DEFAULT_SESSION_TITLE.into(), false),
    };
    let mut sessions = load_index_unlocked(project)?;
    if sessions.iter().any(|s| s.session_id == session_id) {
        return Err(format!("会话 ID 已存在：{session_id}"));
    }
    let now = now_iso_utc();
    let summary = AgentSessionSummary {
        session_id: session_id.clone(),
        title,
        title_customized,
        backend,
        cli_preset_id: normalize_opt_string(options.cli_preset_id),
        cli_adapter: normalize_opt_string(options.cli_adapter),
        engine_session_id: None,
        model: normalize_opt_string(options.model),
        thought_level: normalize_opt_string(options.thought_level),
        permission_mode,
        created_at: now.clone(),
        updated_at: now,
        turn_count: 0,
        snapshot_ids: Vec::new(),
        is_running: false,
    };
    let mut transcript = AgentSessionTranscript {
        session: summary.clone(),
        turns: Vec::new(),
        truncated: false,
    };
    save_transcript_unlocked(project, &mut transcript)?;
    sessions.insert(0, summary.clone());
    sort_sessions_desc(&mut sessions);
    save_index_unlocked(project, &sessions)?;
    Ok(summary)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn load_session(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    session_id: &str,
) -> Result<AgentSessionTranscript, String> {
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    let sessions = load_index_unlocked(&project)?;
    let Some(summary) = sessions.into_iter().find(|s| s.session_id == session_id) else {
        return Err("会话不存在".into());
    };
    if let Some(mut transcript) = load_transcript_unlocked(&project, session_id)? {
        transcript.session = summary;
        Ok(transcript)
    } else {
        Ok(AgentSessionTranscript {
            session: summary,
            turns: Vec::new(),
            truncated: false,
        })
    }
}

pub(super) fn ensure_session_for_turn(
    project: &Project,
    session_id: &str,
    defaults: AgentCreateSessionOptions,
) -> Result<AgentSessionTranscript, String> {
    validate_safe_id(session_id)?;
    let _guard = io_lock()?;
    let sessions = load_index_unlocked(project)?;
    if let Some(summary) = sessions.into_iter().find(|s| s.session_id == session_id) {
        if let Some(mut transcript) = load_transcript_unlocked(project, session_id)? {
            transcript.session = summary;
            return Ok(transcript);
        }
        return Ok(AgentSessionTranscript {
            session: summary,
            turns: Vec::new(),
            truncated: false,
        });
    }
    let mut opts = defaults;
    opts.session_id = Some(session_id.to_owned());
    let summary = create_session_unlocked(project, opts)?;
    Ok(AgentSessionTranscript {
        session: summary,
        turns: Vec::new(),
        truncated: false,
    })
}

pub(super) struct SessionTurnUpdate {
    pub backend: String,
    pub cli_preset_id: Option<String>,
    pub cli_adapter: Option<String>,
    pub engine_session_id: Option<String>,
    pub model: Option<String>,
    pub thought_level: Option<String>,
    pub permission_mode: Option<String>,
}

pub(super) fn append_turn_to_session(
    project: &Project,
    session_id: &str,
    turn: AgentSavedTurn,
    meta: SessionTurnUpdate,
) -> Result<AgentSessionSummary, String> {
    validate_safe_id(session_id)?;
    let _guard = io_lock()?;
    let mut sessions = load_index_unlocked(project)?;
    let now = now_iso_utc();
    let idx = sessions.iter().position(|s| s.session_id == session_id);
    let mut summary = match idx {
        Some(pos) => sessions.remove(pos),
        None => AgentSessionSummary {
            session_id: session_id.to_owned(),
            title: DEFAULT_SESSION_TITLE.into(),
            title_customized: false,
            backend: meta.backend.clone(),
            cli_preset_id: None,
            cli_adapter: None,
            engine_session_id: None,
            model: None,
            thought_level: None,
            permission_mode: None,
            created_at: now.clone(),
            updated_at: now.clone(),
            turn_count: 0,
            snapshot_ids: Vec::new(),
            is_running: false,
        },
    };
    let mut transcript =
        load_transcript_unlocked(project, session_id)?.unwrap_or_else(|| AgentSessionTranscript {
            session: summary.clone(),
            turns: Vec::new(),
            truncated: false,
        });

    if !summary.title_customized && summary.turn_count == 0 {
        summary.title = auto_title_from_prompt(&turn.user_prompt);
    }
    summary.backend = meta.backend;
    if let Some(preset) = meta.cli_preset_id {
        summary.cli_preset_id = Some(preset);
    }
    if let Some(adapter) = meta.cli_adapter {
        summary.cli_adapter = Some(adapter);
    }
    if let Some(eid) = meta.engine_session_id {
        summary.engine_session_id = Some(eid);
    }
    if let Some(model) = meta.model {
        summary.model = Some(model);
    }
    if let Some(thought) = meta.thought_level {
        summary.thought_level = Some(thought);
    }
    if let Some(mode) = meta.permission_mode {
        summary.permission_mode = Some(mode);
    }
    if let Some(ref change) = turn.change_summary {
        if !summary
            .snapshot_ids
            .iter()
            .any(|id| id == &change.snapshot_id)
        {
            summary.snapshot_ids.push(change.snapshot_id.clone());
        }
    }
    summary.turn_count = summary.turn_count.saturating_add(1);
    summary.updated_at = now;

    transcript.session = summary.clone();
    transcript.turns.push(turn);
    save_transcript_unlocked(project, &mut transcript)?;

    // 先插入头部再按 updated_at 稳定倒序，确保同一秒内的最新会话排在最前。
    sessions.insert(0, summary.clone());
    sort_sessions_desc(&mut sessions);
    save_index_unlocked(project, &sessions)?;
    Ok(summary)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn rename_session(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    session_id: &str,
    title: &str,
) -> Result<AgentSessionSummary, String> {
    validate_safe_id(session_id)?;
    let cleaned = collapse_whitespace(title);
    if cleaned.is_empty() {
        return Err("会话标题不能为空".into());
    }
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    let mut sessions = load_index_unlocked(&project)?;
    let Some(pos) = sessions.iter().position(|s| s.session_id == session_id) else {
        return Err("会话不存在".into());
    };
    let mut summary = sessions.remove(pos);
    summary.title = cleaned;
    summary.title_customized = true;
    summary.updated_at = now_iso_utc();
    summary.is_running = is_session_running(&project.project_hash(), session_id);

    if let Some(mut transcript) = load_transcript_unlocked(&project, session_id)? {
        transcript.session = summary.clone();
        save_transcript_unlocked(&project, &mut transcript)?;
    }

    sessions.insert(0, summary.clone());
    sort_sessions_desc(&mut sessions);
    save_index_unlocked(&project, &sessions)?;
    Ok(summary)
}

fn remove_transcript_file(project: &Project, session_id: &str) -> Result<(), String> {
    let path = resolve_contained_target(
        project.app_root(),
        &transcript_rel_path(project, session_id),
    )?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("无法删除会话记录 {session_id}：{e}")),
    }
}

fn cleanup_orphan_snapshots(
    project: &Project,
    candidate_ids: Vec<String>,
    kept_sessions: &[AgentSessionSummary],
) -> Result<(Vec<String>, Vec<String>), String> {
    let referenced: HashSet<&str> = kept_sessions
        .iter()
        .flat_map(|s| s.snapshot_ids.iter().map(String::as_str))
        .collect();
    let mut seen = HashSet::new();
    let mut deleted = Vec::new();
    let mut retained = Vec::new();
    for id in candidate_ids {
        if !seen.insert(id.clone()) {
            continue;
        }
        if referenced.contains(id.as_str()) {
            retained.push(id);
            continue;
        }
        if project.delete_snapshot_by_id(&id)? {
            deleted.push(id);
        }
    }
    Ok((deleted, retained))
}

#[flutter_rust_bridge::frb(ignore)]
pub fn delete_session(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    session_id: &str,
    delete_snapshots: bool,
) -> Result<AgentSessionCleanupResult, String> {
    validate_safe_id(session_id)?;
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    if is_session_running(&project.project_hash(), session_id) {
        return Err("会话正在运行中，无法删除，请先停止当前轮次".into());
    }
    let mut sessions = load_index_unlocked(&project)?;
    let Some(pos) = sessions.iter().position(|s| s.session_id == session_id) else {
        return Err("会话不存在".into());
    };
    let removed = sessions.remove(pos);
    save_index_unlocked(&project, &sessions)?;
    remove_transcript_file(&project, &removed.session_id)?;

    let (deleted_snapshot_ids, retained_shared_snapshot_ids) = if delete_snapshots {
        cleanup_orphan_snapshots(&project, removed.snapshot_ids, &sessions)?
    } else {
        (Vec::new(), Vec::new())
    };
    Ok(AgentSessionCleanupResult {
        deleted_session_ids: vec![removed.session_id],
        skipped_running_session_ids: Vec::new(),
        deleted_snapshot_ids,
        retained_shared_snapshot_ids,
    })
}

#[flutter_rust_bridge::frb(ignore)]
pub fn clear_finished_sessions(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    delete_snapshots: bool,
) -> Result<AgentSessionCleanupResult, String> {
    let project = Project::open(app_data_dir, target)?;
    let _guard = io_lock()?;
    let hash = project.project_hash();
    let sessions = load_index_unlocked(&project)?;
    let mut kept = Vec::new();
    let mut deleted_session_ids = Vec::new();
    let mut skipped_running_session_ids = Vec::new();
    let mut candidate_snapshots = Vec::new();

    for session in sessions {
        if is_session_running(&hash, &session.session_id) {
            skipped_running_session_ids.push(session.session_id.clone());
            kept.push(session);
        } else {
            deleted_session_ids.push(session.session_id.clone());
            candidate_snapshots.extend(session.snapshot_ids);
        }
    }

    save_index_unlocked(&project, &kept)?;
    for sid in &deleted_session_ids {
        remove_transcript_file(&project, sid)?;
    }

    let (deleted_snapshot_ids, retained_shared_snapshot_ids) = if delete_snapshots {
        cleanup_orphan_snapshots(&project, candidate_snapshots, &kept)?
    } else {
        (Vec::new(), Vec::new())
    };
    Ok(AgentSessionCleanupResult {
        deleted_session_ids,
        skipped_running_session_ids,
        deleted_snapshot_ids,
        retained_shared_snapshot_ids,
    })
}

/// 当 CLI 会话不支持原生 resume 或原会话已失效时，从最近历史轮次提取精简上下文摘要。
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(super) fn build_resume_fallback_context(
    turns: &[AgentSavedTurn],
    max_bytes: usize,
) -> Option<String> {
    if turns.is_empty() || max_bytes == 0 {
        return None;
    }
    let mut chunks: Vec<String> = Vec::new();
    let mut used = 0usize;
    for turn in turns.iter().rev() {
        let mut entry = String::new();
        if !turn.user_prompt.trim().is_empty() {
            entry.push_str("用户：");
            let mut prompt = turn.user_prompt.trim().to_owned();
            shrink_utf8_to_bytes(&mut prompt, 1024, true);
            entry.push_str(&prompt);
            entry.push('\n');
        }
        if !turn.assistant_text.trim().is_empty() {
            entry.push_str("助手：");
            let mut reply = turn.assistant_text.trim().to_owned();
            shrink_utf8_to_bytes(&mut reply, 1536, true);
            entry.push_str(&reply);
            entry.push('\n');
        }
        if entry.is_empty() {
            continue;
        }
        if used + entry.len() > max_bytes && !chunks.is_empty() {
            break;
        }
        used += entry.len();
        chunks.push(entry);
    }
    if chunks.is_empty() {
        return None;
    }
    chunks.reverse();
    let mut out = String::from("【历史对话摘要（原底层会话未恢复，以下为最近记录）】\n");
    for chunk in chunks {
        out.push_str(&chunk);
    }
    out.push_str("【本轮指令】\n");
    Some(out)
}

pub(super) fn turns_to_history_messages(turns: &[AgentSavedTurn]) -> Vec<LlmMessage> {
    let mut messages = Vec::new();
    for turn in turns {
        if !turn.user_prompt.trim().is_empty() {
            messages.push(LlmMessage {
                role: "user".into(),
                content: turn.user_prompt.clone(),
            });
        }
        if !turn.assistant_text.trim().is_empty() {
            messages.push(LlmMessage {
                role: "assistant".into(),
                content: turn.assistant_text.clone(),
            });
        }
    }
    messages
}
