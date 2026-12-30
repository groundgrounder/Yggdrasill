pub mod config;
pub mod crypto;
pub mod engine;
pub mod pack;
pub mod webdav;

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use crate::{package, storage, workspace};

use engine::SyncRunReport;
use webdav::{BackupEntry, WebDav};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProgress {
    pub phase: String,
    pub label: Option<String>,
    pub completed: u32,
    pub total: u32,
}

static ACTIVE_RUNS: LazyLock<Mutex<HashMap<PathBuf, CancellationToken>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct RunGuard {
    path: PathBuf,
    cancel: CancellationToken,
}

impl RunGuard {
    fn acquire(app_data_dir: &str) -> Result<Self, String> {
        let path = Path::new(app_data_dir)
            .canonicalize()
            .map_err(|_| "sync_local_path_invalid")?;
        let cancel = CancellationToken::new();
        let mut active = ACTIVE_RUNS.lock().map_err(|_| "sync_local_busy")?;
        if active.contains_key(&path) {
            return Err("sync_local_busy".into());
        }
        active.insert(path.clone(), cancel.clone());
        Ok(Self { path, cancel })
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE_RUNS.lock() {
            active.remove(&self.path);
        }
    }
}

pub fn cancel(app_data_dir: &str) -> bool {
    let Ok(path) = Path::new(app_data_dir).canonicalize() else {
        return false;
    };
    let Ok(active) = ACTIVE_RUNS.lock() else {
        return false;
    };
    let Some(token) = active.get(&path) else {
        return false;
    };
    token.cancel();
    true
}

pub async fn test_connection(app_data_dir: &str) -> Result<(), String> {
    WebDav::new(&config::load(app_data_dir)?)?
        .test_connection()
        .await
}

pub async fn run(app_data_dir: &str, force_unlock: bool) -> Result<SyncRunReport, String> {
    run_with_progress(app_data_dir, force_unlock, |_| {}).await
}

pub async fn run_with_progress(
    app_data_dir: &str,
    force_unlock: bool,
    on_progress: impl Fn(SyncProgress) + Send + Sync,
) -> Result<SyncRunReport, String> {
    let config = config::load(app_data_dir)?;
    if !config.enabled {
        return Err("sync_not_enabled".into());
    }
    if config.passphrase.trim().is_empty() {
        return Err(crypto::PASSPHRASE_REQUIRED.into());
    }
    let guard = RunGuard::acquire(app_data_dir)?;
    let mut dav = WebDav::new(&config)?.with_cancel(guard.cancel.clone());
    on_progress(SyncProgress {
        phase: "connecting".into(),
        label: None,
        completed: 0,
        total: 0,
    });
    let result = match dav.acquire(force_unlock).await {
        Ok(()) => {
            let run = engine::sync_all(app_data_dir, &dav, &config, &on_progress).await;
            let mut released = dav.release().await;
            for delay_ms in [150u64, 400] {
                if released.is_ok() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                released = dav.release().await;
            }
            run.and_then(|report| released.map(|()| report))
        }
        Err(err) => Err(err),
    };
    if !matches!(&result, Err(err) if err == "sync_cancelled") {
        let summary = match &result {
            Ok(report) => serde_json::to_string(report).map_err(|_| "sync_local_json_invalid")?,
            Err(err) => serde_json::json!({"error": user_error(err)}).to_string(),
        };
        config::record_run(app_data_dir, &config, storage::now_iso_utc(), summary)?;
    }
    result
}

pub fn user_error(error: &str) -> &str {
    if error.starts_with("sync_") {
        error
    } else {
        "sync_operation_failed"
    }
}

pub async fn backup_work(
    app_data_dir: &str,
    work_id: Option<&str>,
    local_root: Option<&str>,
) -> Result<String, String> {
    let config = config::load(app_data_dir)?;
    if !config.enabled {
        return Err("sync_not_enabled".into());
    }
    let dav = WebDav::new(&config)?;
    let app_dir = app_data_dir.to_string();
    let work_id = work_id.map(str::to_string);
    let local_root = local_root.map(str::to_string);
    let (title, zip) = tokio::task::spawn_blocking(move || {
        let (title, entries) = match (work_id.as_deref(), local_root.as_deref()) {
            (Some(id), None) if !storage::is_local_world_id(id) => {
                let dir = storage::world_dir(&app_dir, id)?;
                (
                    storage::read_world_meta(&dir)?.title,
                    package::world_zip_entries(&dir)?,
                )
            }
            (None, Some(root)) => workspace::local_sync_snapshot(&app_dir, root)?,
            _ => return Err("sync_backup_target_invalid".into()),
        };
        let zip = package::snapshot_zip(entries)?;
        Ok::<_, String>((title, zip))
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())??;
    let title = safe_name(&title);
    let stamp = compact_time(&storage::now_iso_utc()).ok_or("sync_local_date_invalid")?;
    dav.ensure_root_collection().await?;
    dav.ensure_dir("backups").await?;
    for n in 0..1000 {
        let prefix = if n == 0 {
            title.clone()
        } else {
            format!("{title}-{n}")
        };
        let name = format!("{prefix}-{stamp}.zip");
        if dav.put_new(&format!("backups/{name}"), zip.clone()).await? {
            return Ok(name);
        }
    }
    Err("sync_backup_name_unavailable".into())
}

pub async fn list_backups(app_data_dir: &str) -> Result<Vec<BackupEntry>, String> {
    let config = config::load(app_data_dir)?;
    let dav = WebDav::new(&config)?;
    let entries = dav.list_dir("backups").await?;
    if !entries.is_empty() {
        return Ok(entries);
    }
    if let Some(parent) = dav.legacy_parent() {
        if let Ok(legacy_entries) = parent.list_dir("backups").await {
            if !legacy_entries.is_empty() {
                return Ok(legacy_entries);
            }
        }
    }
    Ok(entries)
}

pub async fn restore_backup(app_data_dir: &str, name: &str) -> Result<storage::WorldMeta, String> {
    storage::validate_safe_id(name)?;
    if !name.ends_with(".zip") {
        return Err("sync_backup_target_invalid".into());
    }
    let config = config::load(app_data_dir)?;
    let dav = WebDav::new(&config)?;
    let rel = format!("backups/{name}");
    let bytes = match dav.get_bytes(&rel).await? {
        Some(bytes) => bytes,
        None => match dav.legacy_parent() {
            Some(parent) => match parent.get_bytes(&rel).await {
                Ok(Some(bytes)) => bytes,
                Ok(None) => return Err("sync_backup_missing".into()),
                Err(err)
                    if matches!(
                        err.as_str(),
                        "sync_webdav_http:401" | "sync_webdav_http:403" | "sync_webdav_http:404"
                    ) =>
                {
                    return Err("sync_backup_missing".into());
                }
                Err(err) => return Err(err),
            },
            None => return Err("sync_backup_missing".into()),
        },
    };
    let app_dir = app_data_dir.to_string();
    tokio::task::spawn_blocking(move || {
        storage::import_sync_snapshot(&app_dir, &bytes, "cloud_backup")
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())?
}

fn safe_name(title: &str) -> String {
    let mut name = String::new();
    for ch in title.chars() {
        if name.len() + ch.len_utf8() > 96 {
            break;
        }
        if ch.is_alphanumeric() || matches!(ch, '-' | '_' | ' ') {
            name.push(ch);
        } else {
            name.push('-');
        }
    }
    let name = name.trim_matches([' ', '-']);
    if name.is_empty() {
        "work".into()
    } else {
        name.into()
    }
}

fn compact_time(iso: &str) -> Option<String> {
    if iso.len() != 20 || !iso.is_ascii() {
        return None;
    }
    let date = iso[..10].replace('-', "");
    let time = iso[11..19].replace(':', "");
    (date.len() == 8
        && time.len() == 6
        && date.bytes().chain(time.bytes()).all(|b| b.is_ascii_digit()))
    .then(|| format!("{date}-{time}"))
}
