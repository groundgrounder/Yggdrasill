pub mod author_kit;
pub mod error;
pub mod profiles;
pub mod pty;
pub mod scaffold;
pub mod snapshots;
pub mod watcher;
pub mod workspace;

use crate::author_kit::{
    get_author_kit_status, sync_author_kit, AuthorKitStatus, SyncAuthorKitRequest,
    SyncAuthorKitResult,
};
use crate::error::AppError;
use crate::profiles::{load_profiles, save_profiles, PtySpawnOptions, TerminalProfile};
use crate::pty::{PtyDataEvent, PtyExitEvent, PtyManager, TerminalSession};
use crate::scaffold::{create_project, CreateProjectRequest, CreateProjectResult};
use crate::snapshots::{
    create_snapshot, get_session_diff, list_snapshots, rollback_all, rollback_file,
    snapshot_root_for_workspace, SessionDiffResult, SnapshotMeta,
};
use crate::watcher::{WorkspaceWatcher, DEFAULT_DEBOUNCE_MS};
use crate::workspace::{
    load_recent_workspaces, open_workspace_native, read_card_bytes, read_text_file,
    read_workspace_bundle, record_recent_workspace, search_files, workspace_meta_from_state,
    write_pack_output, write_text_file, write_unpacked_files, CardBytesResult, FileContent,
    OpenedWorkspaceMeta, RecentWorkspaceItem, SearchResult, UnpackedFileWrite, WorkspaceBundle,
    WorkspaceState, WriteAccess, WritePackOutputResult, WriteUnpackedFilesResult,
};
use serde::Serialize;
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
    pub can_create_project: bool,
    pub can_sync_author_kit: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileResult {
    pub path: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackFileResult {
    pub ok: bool,
    pub snapshot_id: String,
    pub path: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackAllResult {
    pub ok: bool,
    pub snapshot_id: String,
    pub restored: Vec<String>,
    pub deleted: Vec<String>,
}

pub struct StudioAppState {
    pub app_data_dir: PathBuf,
    pub workspace: Mutex<WorkspaceState>,
    pub watcher: Mutex<Option<WorkspaceWatcher>>,
    pub pty: PtyManager,
}

impl StudioAppState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            app_data_dir,
            workspace: Mutex::new(WorkspaceState::Empty),
            watcher: Mutex::new(None),
            pty: PtyManager::new(),
        }
    }

    pub fn shutdown_all(&self) {
        if let Ok(mut guard) = self.watcher.lock() {
            if let Some(mut w) = guard.take() {
                w.stop();
            }
        }
        self.pty.kill_all();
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
        can_create_project: true,
        can_sync_author_kit: true,
    })
}

#[tauri::command]
fn studio_get_workspace(
    state: State<'_, StudioAppState>,
) -> Result<Option<OpenedWorkspaceMeta>, AppError> {
    let ws = state.current_workspace()?;
    Ok(workspace_meta_from_state(&ws))
}

#[tauri::command]
fn studio_open_workspace(
    app: AppHandle,
    state: State<'_, StudioAppState>,
    path: String,
    mode: Option<String>,
) -> Result<OpenedWorkspaceMeta, AppError> {
    let (new_ws_state, meta, recent_path) = open_workspace_native(&path, mode.as_deref())?;

    // 停掉旧监听器，避免句柄泄露
    if let Ok(mut w_guard) = state.watcher.lock() {
        if let Some(mut old) = w_guard.take() {
            old.stop();
        }
    }

    if let WorkspaceState::Directory {
        ref project_root,
        ref worldbook_path,
        ..
    } = new_ws_state
    {
        let app_for_watch = app.clone();
        if let Ok(watcher) = WorkspaceWatcher::start(
            project_root,
            worldbook_path,
            DEFAULT_DEBOUNCE_MS,
            move |paths| {
                let _ = app_for_watch.emit("studio://files-changed", paths);
            },
        ) {
            if let Ok(mut w_guard) = state.watcher.lock() {
                *w_guard = Some(watcher);
            }
        }
    }

    if let Ok(mut guard) = state.workspace.lock() {
        *guard = new_ws_state;
    }

    if meta.mode == "directory" {
        let _ = record_recent_workspace(
            &state.app_data_dir,
            &recent_path,
            &meta.project_name,
            &meta.mode,
        );
    }
    Ok(meta)
}

#[tauri::command]
fn studio_read_workspace_bundle(
    state: State<'_, StudioAppState>,
) -> Result<WorkspaceBundle, AppError> {
    let ws = state.current_workspace()?;
    match ws {
        WorkspaceState::Empty => Err(AppError::bad_request(
            "当前尚未打开工作区",
            "workspace.not_open",
        )),
        WorkspaceState::Card { .. } => Err(AppError::bad_request(
            "当前为成品卡只读模式，请通过 studio_read_card_bytes 读取",
            "workspace.not_directory",
        )),
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            project_name,
            readonly,
            readonly_reason,
        } => read_workspace_bundle(
            &project_root,
            &worldbook_path,
            &project_name,
            readonly,
            readonly_reason,
        ),
    }
}

#[tauri::command]
fn studio_read_card_bytes(path: String) -> Result<CardBytesResult, AppError> {
    read_card_bytes(&path)
}

#[tauri::command]
fn studio_write_pack_output(
    state: State<'_, StudioAppState>,
    output_path: String,
    content: String,
) -> Result<WritePackOutputResult, AppError> {
    let ws = state.current_workspace()?;
    let active_wb = match ws {
        WorkspaceState::Directory { worldbook_path, .. } => Some(worldbook_path),
        _ => None,
    };
    write_pack_output(&output_path, &content, active_wb.as_deref())
}

#[tauri::command]
fn studio_write_unpacked_files(
    state: State<'_, StudioAppState>,
    output_dir: String,
    files: Vec<UnpackedFileWrite>,
    force: Option<bool>,
) -> Result<WriteUnpackedFilesResult, AppError> {
    let ws = state.current_workspace()?;
    let active_wb = match ws {
        WorkspaceState::Directory { worldbook_path, .. } => Some(worldbook_path),
        _ => None,
    };
    write_unpacked_files(
        &output_dir,
        &files,
        force.unwrap_or(false),
        active_wb.as_deref(),
    )
}

#[tauri::command]
fn studio_create_project(req: CreateProjectRequest) -> Result<CreateProjectResult, AppError> {
    create_project(&req)
}

#[tauri::command]
fn studio_get_author_kit_status(
    state: State<'_, StudioAppState>,
) -> Result<AuthorKitStatus, AppError> {
    let ws = state.current_workspace()?;
    let project_root = match ws {
        WorkspaceState::Directory { project_root, .. } => Some(project_root),
        _ => None,
    };
    Ok(get_author_kit_status(project_root.as_deref()))
}

#[tauri::command]
async fn studio_sync_author_kit(
    state: State<'_, StudioAppState>,
    req: SyncAuthorKitRequest,
) -> Result<SyncAuthorKitResult, AppError> {
    let ws = state.current_workspace()?;
    let (project_root, _) = require_writable_dir(&ws)?;
    tauri::async_runtime::spawn_blocking(move || sync_author_kit(&project_root, &req))
        .await
        .map_err(|e| AppError::internal(format!("同步任务执行中断：{e}"), "author_kit.join"))?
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
        WorkspaceState::Card { .. } => Err(AppError::bad_request(
            "成品卡只读模式由内置内存引擎读取",
            "workspace.card_memory_only",
        )),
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
            Ok(WriteFileResult {
                path: canonical,
                sha256,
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
        WorkspaceState::Card { .. } => Err(AppError::bad_request(
            "成品卡只读模式由内置内存引擎执行搜索",
            "workspace.card_memory_only",
        )),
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
    Ok(RollbackFileResult {
        ok: outcome.ok,
        snapshot_id: outcome.snapshot_id,
        path: outcome.path,
        action: outcome.action,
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
    Ok(RollbackAllResult {
        ok: outcome.ok,
        snapshot_id: outcome.snapshot_id,
        restored: outcome.restored,
        deleted: outcome.deleted,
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
            studio_read_workspace_bundle,
            studio_read_card_bytes,
            studio_write_pack_output,
            studio_write_unpacked_files,
            studio_create_project,
            studio_get_author_kit_status,
            studio_sync_author_kit,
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
