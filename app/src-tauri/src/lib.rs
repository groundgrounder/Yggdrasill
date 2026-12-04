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
    apply_managed_file_batch, create_text_file, create_text_files, delete_managed_path,
    load_recent_workspaces, open_workspace_native, read_card_bytes, read_changed_files,
    read_text_file, read_workspace_bundle, record_recent_workspace, rename_managed_path,
    search_files, workspace_meta_from_state, write_pack_output, write_pack_output_bytes,
    write_text_file, write_unpacked_files, CardBytesResult, ChangedFilesBatch,
    DeleteManagedPathResult, FileContent, ManagedFileWriteInput, OpenedWorkspaceMeta,
    RecentWorkspaceItem, RenameManagedPathResult, SearchResult, UnpackContext, UnpackedFileWrite,
    WorkspaceBundle, WorkspaceState, WriteAccess, WritePackOutputResult, WriteUnpackedFilesResult,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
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
    project_writes: Mutex<()>,
    workspace_epoch: AtomicU64,
    pub watcher: Mutex<Option<WorkspaceWatcher>>,
    pub pty: PtyManager,
}

impl StudioAppState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            app_data_dir,
            workspace: Mutex::new(WorkspaceState::Empty),
            project_writes: Mutex::new(()),
            workspace_epoch: AtomicU64::new(0),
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

    fn with_project_write<T>(
        &self,
        epoch: u64,
        operation: impl FnOnce(WorkspaceState) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let _guard = self
            .project_writes
            .lock()
            .map_err(|_| AppError::internal("项目写入锁异常", "workspace.lock"))?;
        if self.workspace_epoch.load(Ordering::Acquire) != epoch {
            return Err(AppError::conflict(
                "工作区已经切换，请重新发起操作",
                "workspace.changed",
            ));
        }
        operation(self.current_workspace()?)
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

async fn run_disk_task<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| AppError::internal(format!("磁盘任务执行中断：{e}"), "io.join"))?
}

#[tauri::command]
async fn studio_open_workspace(
    app: AppHandle,
    path: String,
    mode: Option<String>,
) -> Result<OpenedWorkspaceMeta, AppError> {
    run_disk_task(move || {
        let state = app.state::<StudioAppState>();
        let _open = state
            .project_writes
            .lock()
            .map_err(|_| AppError::internal("工作区切换锁异常", "workspace.lock"))?;
        let (new_ws_state, meta, recent_path) = open_workspace_native(&path, mode.as_deref())?;
        let next_epoch = state
            .workspace_epoch
            .load(Ordering::Relaxed)
            .wrapping_add(1);
        let watcher = match &new_ws_state {
            WorkspaceState::Directory {
                project_root,
                worldbook_path,
                ..
            } => {
                let app_for_watch = app.clone();
                WorkspaceWatcher::start(
                    project_root,
                    worldbook_path,
                    DEFAULT_DEBOUNCE_MS,
                    move |paths| {
                        if app_for_watch
                            .state::<StudioAppState>()
                            .workspace_epoch
                            .load(Ordering::Acquire)
                            == next_epoch
                        {
                            let _ = app_for_watch.emit("studio://files-changed", paths);
                        }
                    },
                )
                .ok()
            }
            _ => None,
        };

        let old_watcher = {
            let mut current = state
                .workspace
                .lock()
                .map_err(|_| AppError::internal("工作区状态锁异常", "workspace.lock"))?;
            let mut watching = state
                .watcher
                .lock()
                .map_err(|_| AppError::internal("工作区监听锁异常", "watcher.lock"))?;
            *current = new_ws_state;
            state.workspace_epoch.store(next_epoch, Ordering::Release);
            std::mem::replace(&mut *watching, watcher)
        };
        drop(old_watcher);

        if meta.mode == "directory" {
            let _ = record_recent_workspace(
                &state.app_data_dir,
                &recent_path,
                &meta.project_name,
                &meta.mode,
            );
        }
        Ok(meta)
    })
    .await
}

#[tauri::command]
async fn studio_read_workspace_bundle(
    state: State<'_, StudioAppState>,
) -> Result<WorkspaceBundle, AppError> {
    let ws = state.current_workspace()?;
    run_disk_task(move || match ws {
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
    })
    .await
}

#[tauri::command]
async fn studio_read_changed_files(
    state: State<'_, StudioAppState>,
    paths: Vec<String>,
) -> Result<ChangedFilesBatch, AppError> {
    let WorkspaceState::Directory {
        project_root,
        worldbook_path,
        ..
    } = state.current_workspace()?
    else {
        return Err(AppError::bad_request(
            "当前尚未打开目录工作区",
            "workspace.not_directory",
        ));
    };
    run_disk_task(move || read_changed_files(&project_root, &worldbook_path, &paths)).await
}

#[tauri::command]
async fn studio_read_card_bytes(path: String) -> Result<CardBytesResult, AppError> {
    run_disk_task(move || read_card_bytes(&path)).await
}

async fn run_project_write<T: Send + 'static>(
    app: AppHandle,
    operation: impl FnOnce(WorkspaceState, &std::path::Path) -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    let epoch = app
        .state::<StudioAppState>()
        .workspace_epoch
        .load(Ordering::Acquire);
    run_disk_task(move || {
        let state = app.state::<StudioAppState>();
        state.with_project_write(epoch, |ws| operation(ws, &state.app_data_dir))
    })
    .await
}

#[tauri::command]
async fn studio_write_pack_output(
    app: AppHandle,
    output_path: String,
    content: String,
) -> Result<WritePackOutputResult, AppError> {
    run_project_write(app, move |ws, _| {
        let active_wb = match ws {
            WorkspaceState::Directory { worldbook_path, .. } => Some(worldbook_path),
            _ => None,
        };
        write_pack_output(&output_path, &content, active_wb.as_deref())
    })
    .await
}

#[tauri::command]
async fn studio_write_pack_output_bytes(
    app: AppHandle,
    output_path: String,
    base64_bytes: String,
) -> Result<WritePackOutputResult, AppError> {
    run_project_write(app, move |ws, _| {
        let active_wb = match ws {
            WorkspaceState::Directory { worldbook_path, .. } => Some(worldbook_path),
            _ => None,
        };
        let bytes = BASE64_STANDARD.decode(base64_bytes.trim()).map_err(|e| {
            AppError::bad_request(
                format!("打包输出 Base64 字节解码失败：{e}"),
                "pack.invalid_bytes",
            )
        })?;
        write_pack_output_bytes(&output_path, &bytes, active_wb.as_deref())
    })
    .await
}

#[tauri::command]
async fn studio_write_unpacked_files(
    app: AppHandle,
    card_path: String,
    output_dir: String,
    files: Vec<UnpackedFileWrite>,
    force: Option<bool>,
) -> Result<WriteUnpackedFilesResult, AppError> {
    run_project_write(app, move |ws, _| {
        let mut context = UnpackContext {
            input_card: Some(std::path::Path::new(&card_path)),
            ..UnpackContext::default()
        };
        if let WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } = &ws
        {
            context.active_project = Some(project_root);
            context.active_worldbook = Some(worldbook_path);
        }
        write_unpacked_files(&output_dir, &files, force.unwrap_or(false), context)
    })
    .await
}

#[tauri::command]
async fn studio_create_project(
    app: AppHandle,
    req: CreateProjectRequest,
) -> Result<CreateProjectResult, AppError> {
    run_project_write(app, move |_, _| create_project(&req)).await
}

#[tauri::command]
async fn studio_get_author_kit_status(
    state: State<'_, StudioAppState>,
) -> Result<AuthorKitStatus, AppError> {
    let ws = state.current_workspace()?;
    let project_root = match ws {
        WorkspaceState::Directory { project_root, .. } => Some(project_root),
        _ => None,
    };
    run_disk_task(move || Ok(get_author_kit_status(project_root.as_deref()))).await
}

#[tauri::command]
async fn studio_sync_author_kit(
    app: AppHandle,
    req: SyncAuthorKitRequest,
) -> Result<SyncAuthorKitResult, AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, _) = require_writable_dir(&ws)?;
        sync_author_kit(&project_root, &req)
    })
    .await
}

#[tauri::command]
fn studio_list_recent_workspaces(
    state: State<'_, StudioAppState>,
) -> Result<Vec<RecentWorkspaceItem>, AppError> {
    Ok(load_recent_workspaces(&state.app_data_dir))
}

#[tauri::command]
async fn studio_read_file(
    state: State<'_, StudioAppState>,
    rel_path: String,
) -> Result<FileContent, AppError> {
    let ws = state.current_workspace()?;
    run_disk_task(move || match ws {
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
    })
    .await
}

#[tauri::command]
async fn studio_write_file(
    app: AppHandle,
    rel_path: String,
    content: String,
    expected_sha256: Option<String>,
) -> Result<WriteFileResult, AppError> {
    run_project_write(app, move |ws, _| match ws {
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
    })
    .await
}

#[tauri::command]
async fn studio_create_file(
    app: AppHandle,
    rel_path: String,
    content: String,
) -> Result<WriteFileResult, AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        let (canonical, sha256) = create_text_file(
            &project_root,
            &worldbook_path,
            &rel_path,
            &content,
            WriteAccess::default(),
        )?;
        Ok(WriteFileResult {
            path: canonical,
            sha256,
        })
    })
    .await
}

#[tauri::command]
async fn studio_create_files(
    app: AppHandle,
    files: Vec<ManagedFileWriteInput>,
) -> Result<Vec<String>, AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        create_text_files(
            &project_root,
            &worldbook_path,
            &files,
            WriteAccess::default(),
        )
    })
    .await
}

#[tauri::command]
async fn studio_rename_path(
    app: AppHandle,
    from_rel_path: String,
    to_rel_path: String,
) -> Result<RenameManagedPathResult, AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        rename_managed_path(
            &project_root,
            &worldbook_path,
            &from_rel_path,
            &to_rel_path,
            WriteAccess::default(),
        )
    })
    .await
}

#[tauri::command]
async fn studio_delete_path(
    app: AppHandle,
    rel_path: String,
) -> Result<DeleteManagedPathResult, AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        delete_managed_path(
            &project_root,
            &worldbook_path,
            &rel_path,
            WriteAccess::default(),
        )
    })
    .await
}

#[tauri::command]
async fn studio_apply_file_batch(
    app: AppHandle,
    writes: Vec<ManagedFileWriteInput>,
    deletes: Vec<String>,
) -> Result<(), AppError> {
    run_project_write(app, move |ws, _| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        apply_managed_file_batch(
            &project_root,
            &worldbook_path,
            &writes,
            &deletes,
            WriteAccess::default(),
        )
    })
    .await
}

#[tauri::command]
async fn studio_search_files(
    state: State<'_, StudioAppState>,
    query: String,
) -> Result<SearchResult, AppError> {
    let ws = state.current_workspace()?;
    run_disk_task(move || match ws {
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
    })
    .await
}

#[tauri::command]
async fn studio_create_snapshot(
    app: AppHandle,
    label: Option<String>,
) -> Result<SnapshotMeta, AppError> {
    run_project_write(app, move |ws, app_data_dir| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        let snap_root = snapshot_root_for_workspace(app_data_dir, &worldbook_path)?;
        create_snapshot(&project_root, &worldbook_path, &snap_root, label.as_deref())
    })
    .await
}

#[tauri::command]
async fn studio_list_snapshots(
    state: State<'_, StudioAppState>,
) -> Result<Vec<SnapshotMeta>, AppError> {
    let ws = state.current_workspace()?;
    let app_data_dir = state.app_data_dir.clone();
    run_disk_task(move || match ws {
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } => {
            let snap_root = snapshot_root_for_workspace(&app_data_dir, &worldbook_path)?;
            list_snapshots(&project_root, &worldbook_path, &snap_root)
        }
        _ => Ok(Vec::new()),
    })
    .await
}

#[tauri::command]
async fn studio_get_session_diff(
    state: State<'_, StudioAppState>,
    snapshot_id: Option<String>,
) -> Result<SessionDiffResult, AppError> {
    let ws = state.current_workspace()?;
    let app_data_dir = state.app_data_dir.clone();
    run_disk_task(move || match ws {
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            ..
        } => {
            let snap_root = snapshot_root_for_workspace(&app_data_dir, &worldbook_path)?;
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
    })
    .await
}

#[tauri::command]
async fn studio_rollback_file(
    app: AppHandle,
    snapshot_id: String,
    rel_path: String,
) -> Result<RollbackFileResult, AppError> {
    run_project_write(app, move |ws, app_data_dir| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        let snap_root = snapshot_root_for_workspace(app_data_dir, &worldbook_path)?;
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
    })
    .await
}

#[tauri::command]
async fn studio_rollback_all(
    app: AppHandle,
    snapshot_id: String,
) -> Result<RollbackAllResult, AppError> {
    run_project_write(app, move |ws, app_data_dir| {
        let (project_root, worldbook_path) = require_writable_dir(&ws)?;
        let snap_root = snapshot_root_for_workspace(app_data_dir, &worldbook_path)?;
        let outcome = rollback_all(&project_root, &worldbook_path, &snap_root, &snapshot_id)?;
        Ok(RollbackAllResult {
            ok: outcome.ok,
            snapshot_id: outcome.snapshot_id,
            restored: outcome.restored,
            deleted: outcome.deleted,
        })
    })
    .await
}

async fn run_pty_task<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| AppError::internal(format!("终端任务执行中断：{e}"), "pty.join"))?
}

#[tauri::command]
async fn pty_spawn(
    app: AppHandle,
    options: Option<PtySpawnOptions>,
) -> Result<TerminalSession, AppError> {
    run_pty_task(move || {
        let state = app.state::<StudioAppState>();
        let opts = options.unwrap_or_default();
        let profiles = load_profiles(&state.app_data_dir);
        let active_dir = state.current_workspace()?.active_dir();

        let app_data = app.clone();
        let app_exit = app.clone();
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
    })
    .await
}

#[tauri::command]
async fn pty_write(app: AppHandle, session_id: String, data: String) -> Result<(), AppError> {
    run_pty_task(move || app.state::<StudioAppState>().pty.write(&session_id, &data)).await
}

#[tauri::command]
async fn pty_resize(
    app: AppHandle,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), AppError> {
    run_pty_task(move || {
        app.state::<StudioAppState>()
            .pty
            .resize(&session_id, cols, rows)
    })
    .await
}

#[tauri::command]
async fn pty_kill(app: AppHandle, session_id: String) -> Result<(), AppError> {
    run_pty_task(move || app.state::<StudioAppState>().pty.kill(&session_id)).await
}

#[tauri::command]
async fn pty_list_profiles(app: AppHandle) -> Result<Vec<TerminalProfile>, AppError> {
    run_pty_task(move || Ok(load_profiles(&app.state::<StudioAppState>().app_data_dir))).await
}

#[tauri::command]
async fn pty_save_profiles(
    app: AppHandle,
    profiles: Vec<TerminalProfile>,
) -> Result<Vec<TerminalProfile>, AppError> {
    run_pty_task(move || save_profiles(&app.state::<StudioAppState>().app_data_dir, profiles)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir().or_else(|_| {
                app.path()
                    .home_dir()
                    .map(|home| home.join(".yggdrasill-studio"))
            })?;
            let _ = std::fs::create_dir_all(&app_data_dir);
            app.manage(StudioAppState::new(app_data_dir));
            #[cfg(unix)]
            tauri::async_runtime::spawn_blocking(|| {
                pty::resolve_login_shell_env();
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            studio_capabilities,
            studio_get_workspace,
            studio_open_workspace,
            studio_read_workspace_bundle,
            studio_read_changed_files,
            studio_read_card_bytes,
            studio_write_pack_output,
            studio_write_pack_output_bytes,
            studio_write_unpacked_files,
            studio_create_project,
            studio_get_author_kit_status,
            studio_sync_author_kit,
            studio_list_recent_workspaces,
            studio_read_file,
            studio_write_file,
            studio_create_file,
            studio_create_files,
            studio_rename_path,
            studio_delete_path,
            studio_apply_file_batch,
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
    fn competing_saves_check_sha_and_write_inside_the_same_lock() {
        use std::sync::{Arc, Barrier};

        let dir = tempfile::TempDir::new().unwrap();
        let workspace = dir.path().join("project");
        let book = workspace.join("世界书");
        std::fs::create_dir_all(&book).unwrap();
        let path = book.join("原稿.txt");
        std::fs::write(&path, "original").unwrap();
        let state = Arc::new(StudioAppState::new(dir.path().join("data")));
        *state.workspace.lock().unwrap() = WorkspaceState::Directory {
            project_root: workspace,
            worldbook_path: book,
            project_name: "test".into(),
            readonly: false,
            readonly_reason: None,
        };
        let expected = workspace::sha256_bytes(b"original");
        let ready = Arc::new(Barrier::new(2));
        let writers = ["first", "second"].map(|value| {
            let state = Arc::clone(&state);
            let ready = Arc::clone(&ready);
            let expected = expected.clone();
            std::thread::spawn(move || {
                ready.wait();
                state.with_project_write(0, |ws| {
                    let (root, book) = require_writable_dir(&ws)?;
                    write_text_file(
                        &root,
                        &book,
                        "原稿.txt",
                        value,
                        Some(&expected),
                        WriteAccess::default(),
                    )
                })
            })
        });
        let results = writers.map(|writer| writer.join().unwrap());
        assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
        assert_eq!(
            results.iter().find_map(|r| r.as_ref().err()).unwrap().code,
            "file.conflict"
        );
        let (_, sha) = results.into_iter().find_map(Result::ok).unwrap();
        assert_eq!(workspace::sha256_bytes(&std::fs::read(path).unwrap()), sha);

        state.workspace_epoch.fetch_add(1, Ordering::Release);
        let stale = state
            .with_project_write(0, |_| -> Result<(), AppError> {
                panic!("stale write must not start");
            })
            .unwrap_err();
        assert_eq!(stale.code, "workspace.changed");
    }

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
