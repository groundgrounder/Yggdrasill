pub mod engine_worker;
pub mod error;
pub mod profiles;
pub mod pty;
pub mod snapshots;
pub mod watcher;
pub mod workspace;

use crate::engine_worker::EngineWorker;
use crate::error::AppError;
use crate::profiles::{load_profiles, save_profiles, PtySpawnOptions, TerminalProfile};
use crate::pty::{PtyDataEvent, PtyExitEvent, PtyManager, TerminalSession};
use crate::snapshots::{
    create_snapshot, get_session_diff, list_snapshots, rollback_all, rollback_file,
    snapshot_root_for_workspace, SessionDiffResult, SnapshotMeta,
};
use crate::watcher::{WorkspaceWatcher, DEFAULT_DEBOUNCE_MS};
use crate::workspace::{
    load_recent_workspaces, read_text_file, record_recent_workspace, search_files, write_text_file,
    FileContent, RecentWorkspaceItem, SearchResult, WorkspaceState, WriteAccess,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostCapabilities {
    pub host_kind: &'static str,
    pub can_write: bool,
    pub can_watch: bool,
    pub can_snapshot: bool,
    pub can_terminal: bool,
    pub can_pack: bool,
    pub can_unpack: bool,
    pub can_pick_directory: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileResult {
    pub path: String,
    pub sha256: String,
    pub check: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackFileResult {
    pub ok: bool,
    pub snapshot_id: String,
    pub path: String,
    pub action: String,
    pub check: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackAllResult {
    pub ok: bool,
    pub snapshot_id: String,
    pub restored: Vec<String>,
    pub deleted: Vec<String>,
    pub check: Value,
}

pub struct StudioAppState {
    pub app_data_dir: PathBuf,
    pub workspace: Mutex<WorkspaceState>,
    pub watcher: Mutex<Option<WorkspaceWatcher>>,
    pub pty: PtyManager,
    pub engine: EngineWorker,
}

impl StudioAppState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            app_data_dir,
            workspace: Mutex::new(WorkspaceState::Empty),
            watcher: Mutex::new(None),
            pty: PtyManager::new(),
            engine: EngineWorker::new(),
        }
    }

    pub fn shutdown_all(&self) {
        if let Ok(mut guard) = self.watcher.lock() {
            if let Some(mut w) = guard.take() {
                w.stop();
            }
        }
        self.pty.kill_all();
        self.engine.shutdown();
    }

    fn current_workspace(&self) -> Result<WorkspaceState, AppError> {
        self.workspace
            .lock()
            .map(|g| g.clone())
            .map_err(|_| AppError::internal("工作区状态锁异常", "workspace.lock"))
    }
}

fn require_writable_dir(ws: &WorkspaceState) -> Result<(PathBuf, PathBuf), AppError> {
    match ws {
        WorkspaceState::Empty => Err(AppError::bad_request(
            "当前尚未打开工作区",
            "workspace.not_open",
        )),
        WorkspaceState::Card {
            readonly_reason, ..
        } => Err(AppError::forbidden(
            readonly_reason.clone(),
            "studio.readonly_card",
        )),
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            readonly,
            readonly_reason,
            ..
        } => {
            if *readonly {
                return Err(AppError::forbidden(
                    readonly_reason
                        .clone()
                        .unwrap_or_else(|| "当前工作区只读，禁止此操作".to_string()),
                    "studio.readonly",
                ));
            }
            Ok((project_root.clone(), worldbook_path.clone()))
        }
    }
}

#[tauri::command]
fn studio_capabilities(state: State<'_, StudioAppState>) -> Result<HostCapabilities, AppError> {
    let ws = state.current_workspace()?;
    let (can_write, can_snapshot, can_pack) = match ws {
        WorkspaceState::Empty => (false, false, false),
        WorkspaceState::Card { .. } => (false, false, false),
        WorkspaceState::Directory { readonly, .. } => (!readonly, !readonly, true),
    };
    Ok(HostCapabilities {
        host_kind: "tauri",
        can_write,
        can_watch: true,
        can_snapshot,
        can_terminal: true,
        can_pack,
        can_unpack: true,
        can_pick_directory: true,
    })
}

#[tauri::command]
fn studio_get_workspace(state: State<'_, StudioAppState>) -> Result<Value, AppError> {
    let ws = state.current_workspace()?;
    if matches!(ws, WorkspaceState::Empty) {
        return Ok(Value::Null);
    }
    state.engine.call("getWorkspace", json!({}))
}

#[tauri::command]
fn studio_open_workspace(
    app: AppHandle,
    state: State<'_, StudioAppState>,
    path: String,
    mode: Option<String>,
) -> Result<Value, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::bad_request(
            "工作区路径不能为空",
            "workspace.empty",
        ));
    }

    let resolved_mode = match mode.as_deref() {
        Some("card") => "card",
        Some("directory") => "directory",
        _ => {
            let p = PathBuf::from(trimmed);
            if p.is_file() {
                "card"
            } else {
                "directory"
            }
        }
    };

    let opened = state.engine.call(
        "openWorkspace",
        json!({
            "mode": resolved_mode,
            "path": trimmed,
        }),
    )?;

    let info = opened.get("info").cloned().unwrap_or(Value::Null);
    let project_name = opened
        .get("projectName")
        .and_then(Value::as_str)
        .unwrap_or("Yggdrasill")
        .to_string();
    let readonly = opened
        .get("readonly")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let readonly_reason = info
        .get("readonlyReason")
        .and_then(Value::as_str)
        .map(str::to_string);

    // 停掉旧监听器，避免句柄泄露
    if let Ok(mut w_guard) = state.watcher.lock() {
        if let Some(mut old) = w_guard.take() {
            old.stop();
        }
    }

    let (new_ws_state, recent_path) = if resolved_mode == "card" {
        let card_path = std::fs::canonicalize(trimmed).unwrap_or_else(|_| PathBuf::from(trimmed));
        let rec = card_path.to_string_lossy().into_owned();
        (
            WorkspaceState::Card {
                card_path,
                project_name: project_name.clone(),
                readonly_reason: readonly_reason.unwrap_or_else(|| {
                    "成品卡只读模式不支持编辑、格式化或快照回滚，请先解包为本地目录".to_string()
                }),
            },
            rec,
        )
    } else {
        let project_root = PathBuf::from(
            opened
                .get("projectRoot")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    AppError::internal("域引擎未返回 projectRoot", "engine.invalid_response")
                })?,
        );
        let worldbook_path = PathBuf::from(
            opened
                .get("worldbookPath")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    AppError::internal("域引擎未返回 worldbookPath", "engine.invalid_response")
                })?,
        );
        let rec = project_root.to_string_lossy().into_owned();

        // 为目录模式启动原生 notify 文件监听（约 150ms 去抖）
        let app_for_watch = app.clone();
        if let Ok(watcher) = WorkspaceWatcher::start(
            &project_root,
            &worldbook_path,
            DEFAULT_DEBOUNCE_MS,
            move |paths| {
                let _ = app_for_watch.emit("studio://files-changed", paths);
            },
        ) {
            if let Ok(mut w_guard) = state.watcher.lock() {
                *w_guard = Some(watcher);
            }
        }

        (
            WorkspaceState::Directory {
                project_root,
                worldbook_path,
                project_name: project_name.clone(),
                readonly,
                readonly_reason,
            },
            rec,
        )
    };

    if let Ok(mut guard) = state.workspace.lock() {
        *guard = new_ws_state;
    }

    let _ = record_recent_workspace(
        &state.app_data_dir,
        &recent_path,
        &project_name,
        resolved_mode,
    );
    Ok(info)
}

#[tauri::command]
fn studio_list_recent_workspaces(
    state: State<'_, StudioAppState>,
) -> Result<Vec<RecentWorkspaceItem>, AppError> {
    Ok(load_recent_workspaces(&state.app_data_dir))
}

#[tauri::command]
fn studio_read_file(
    state: State<'_, StudioAppState>,
    rel_path: String,
) -> Result<FileContent, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Empty => Err(AppError::bad_request(
            "当前尚未打开工作区",
            "workspace.not_open",
        )),
        WorkspaceState::Card { .. } => {
            let val = state.engine.call("readFile", json!({ "path": rel_path }))?;
            serde_json::from_value(val)
                .map_err(|e| AppError::internal(format!("解析文件内容失败：{e}"), "file.decode"))
        }
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            readonly,
            ..
        } => read_text_file(&project_root, &worldbook_path, &rel_path, readonly),
    }
}

#[tauri::command]
fn studio_write_file(
    state: State<'_, StudioAppState>,
    rel_path: String,
    content: String,
    expected_sha256: Option<String>,
) -> Result<WriteFileResult, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Empty => Err(AppError::bad_request(
            "当前尚未打开工作区",
            "workspace.not_open",
        )),
        WorkspaceState::Card {
            readonly_reason, ..
        } => Err(AppError::forbidden(readonly_reason, "studio.readonly_card")),
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            readonly,
            readonly_reason,
            ..
        } => {
            let (canonical, sha256) = write_text_file(
                &project_root,
                &worldbook_path,
                &rel_path,
                &content,
                expected_sha256.as_deref(),
                WriteAccess {
                    readonly,
                    is_card: false,
                    readonly_reason: readonly_reason.as_deref(),
                },
            )?;
            let check = state.engine.call("runCheck", json!({}))?;
            Ok(WriteFileResult {
                path: canonical,
                sha256,
                check,
            })
        }
    }
}

#[tauri::command]
fn studio_search_files(
    state: State<'_, StudioAppState>,
    query: String,
) -> Result<SearchResult, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Empty => Ok(SearchResult {
            query,
            truncated: false,
            total_matches: 0,
            matches: Vec::new(),
        }),
        WorkspaceState::Card { .. } => {
            let val = state
                .engine
                .call("searchFiles", json!({ "query": query }))?;
            serde_json::from_value(val)
                .map_err(|e| AppError::internal(format!("解析搜索结果失败：{e}"), "search.decode"))
        }
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } => search_files(&project_root, &worldbook_path, &query),
    }
}

#[tauri::command]
fn studio_create_snapshot(
    state: State<'_, StudioAppState>,
    label: Option<String>,
) -> Result<SnapshotMeta, AppError> {
    let ws = state.current_workspace()?;
    let (project_root, worldbook_path) = require_writable_dir(&ws)?;
    let snap_root = snapshot_root_for_workspace(&state.app_data_dir, &worldbook_path)?;
    create_snapshot(&project_root, &worldbook_path, &snap_root, label.as_deref())
}

#[tauri::command]
fn studio_list_snapshots(state: State<'_, StudioAppState>) -> Result<Vec<SnapshotMeta>, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } => {
            let snap_root = snapshot_root_for_workspace(&state.app_data_dir, &worldbook_path)?;
            list_snapshots(&project_root, &worldbook_path, &snap_root)
        }
        _ => Ok(Vec::new()),
    }
}

#[tauri::command]
fn studio_get_session_diff(
    state: State<'_, StudioAppState>,
    snapshot_id: Option<String>,
) -> Result<SessionDiffResult, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } => {
            let snap_root = snapshot_root_for_workspace(&state.app_data_dir, &worldbook_path)?;
            get_session_diff(
                &project_root,
                &worldbook_path,
                &snap_root,
                snapshot_id.as_deref(),
            )
        }
        _ => Ok(SessionDiffResult {
            snapshot_id: None,
            label: None,
            created_at: None,
            changes: Vec::new(),
        }),
    }
}

#[tauri::command]
fn studio_rollback_file(
    state: State<'_, StudioAppState>,
    snapshot_id: String,
    rel_path: String,
) -> Result<RollbackFileResult, AppError> {
    let ws = state.current_workspace()?;
    let (project_root, worldbook_path) = require_writable_dir(&ws)?;
    let snap_root = snapshot_root_for_workspace(&state.app_data_dir, &worldbook_path)?;
    let outcome = rollback_file(
        &project_root,
        &worldbook_path,
        &snap_root,
        &snapshot_id,
        &rel_path,
    )?;
    let check = state.engine.call("runCheck", json!({}))?;
    Ok(RollbackFileResult {
        ok: outcome.ok,
        snapshot_id: outcome.snapshot_id,
        path: outcome.path,
        action: outcome.action,
        check,
    })
}

#[tauri::command]
fn studio_rollback_all(
    state: State<'_, StudioAppState>,
    snapshot_id: String,
) -> Result<RollbackAllResult, AppError> {
    let ws = state.current_workspace()?;
    let (project_root, worldbook_path) = require_writable_dir(&ws)?;
    let snap_root = snapshot_root_for_workspace(&state.app_data_dir, &worldbook_path)?;
    let outcome = rollback_all(&project_root, &worldbook_path, &snap_root, &snapshot_id)?;
    let check = state.engine.call("runCheck", json!({}))?;
    Ok(RollbackAllResult {
        ok: outcome.ok,
        snapshot_id: outcome.snapshot_id,
        restored: outcome.restored,
        deleted: outcome.deleted,
        check,
    })
}

#[tauri::command]
fn pty_spawn(
    app: AppHandle,
    state: State<'_, StudioAppState>,
    options: Option<PtySpawnOptions>,
) -> Result<TerminalSession, AppError> {
    let opts = options.unwrap_or_default();
    let profiles = load_profiles(&state.app_data_dir);
    let active_dir = state.current_workspace()?.active_dir();

    let app_data = app.clone();
    let app_exit = app;
    state.pty.spawn(
        &opts,
        &profiles,
        active_dir,
        move |session_id, data| {
            let _ = app_data.emit("studio://pty-data", PtyDataEvent { session_id, data });
        },
        move |session_id, code| {
            let _ = app_exit.emit("studio://pty-exit", PtyExitEvent { session_id, code });
        },
    )
}

#[tauri::command]
fn pty_write(
    state: State<'_, StudioAppState>,
    session_id: String,
    data: String,
) -> Result<(), AppError> {
    state.pty.write(&session_id, &data)
}

#[tauri::command]
fn pty_resize(
    state: State<'_, StudioAppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), AppError> {
    state.pty.resize(&session_id, cols, rows)
}

#[tauri::command]
fn pty_kill(state: State<'_, StudioAppState>, session_id: String) -> Result<(), AppError> {
    state.pty.kill(&session_id)
}

#[tauri::command]
fn pty_list_profiles(state: State<'_, StudioAppState>) -> Result<Vec<TerminalProfile>, AppError> {
    Ok(load_profiles(&state.app_data_dir))
}

#[tauri::command]
fn pty_save_profiles(
    state: State<'_, StudioAppState>,
    profiles: Vec<TerminalProfile>,
) -> Result<Vec<TerminalProfile>, AppError> {
    save_profiles(&state.app_data_dir, profiles)
}

#[tauri::command]
fn engine_call(
    state: State<'_, StudioAppState>,
    method: String,
    params: Option<Value>,
) -> Result<Value, AppError> {
    state
        .engine
        .call(&method, params.unwrap_or_else(|| json!({})))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("yggdrasill-studio"));
            let _ = std::fs::create_dir_all(&app_data_dir);
            app.manage(StudioAppState::new(app_data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            studio_capabilities,
            studio_get_workspace,
            studio_open_workspace,
            studio_list_recent_workspaces,
            studio_read_file,
            studio_write_file,
            studio_search_files,
            studio_create_snapshot,
            studio_list_snapshots,
            studio_get_session_diff,
            studio_rollback_file,
            studio_rollback_all,
            pty_spawn,
            pty_write,
            pty_resize,
            pty_kill,
            pty_list_profiles,
            pty_save_profiles,
            engine_call,
        ])
        .build(tauri::generate_context!())
        .expect("构建 Yggdrasill Studio Tauri 应用失败");

    app.run(|app_handle, event| match event {
        RunEvent::Exit
        | RunEvent::ExitRequested { .. }
        | RunEvent::WindowEvent {
            event: WindowEvent::Destroyed,
            ..
        } => {
            if let Some(state) = app_handle.try_state::<StudioAppState>() {
                state.shutdown_all();
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn card_readonly_mode_rejects_snapshot_and_rollback_with_403() {
        let card_ws = WorkspaceState::Card {
            card_path: PathBuf::from("/tmp/fake.json"),
            project_name: "fake".to_string(),
            readonly_reason: "成品卡只读".to_string(),
        };
        let err = require_writable_dir(&card_ws).unwrap_err();
        assert_eq!(err.status, 403);
        assert_eq!(err.code, "studio.readonly_card");
    }
}
