pub mod config;
pub mod crypto;
pub mod engine;
pub mod webdav;

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::Duration,
};

use crate::{package, storage, workspace};

use engine::SyncRunReport;
use webdav::{BackupEntry, WebDav};

pub const FORCE_UNLOCK_MARKER: &str = ".webdav_force_unlock";

static ACTIVE_RUNS: LazyLock<Mutex<HashSet<PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

struct RunGuard(PathBuf);

impl RunGuard {
    fn acquire(app_data_dir: &str) -> Result<Self, String> {
        let path = Path::new(app_data_dir)
            .canonicalize()
            .map_err(|_| "sync_local_path_invalid")?;
        let mut active = ACTIVE_RUNS.lock().map_err(|_| "sync_local_busy")?;
        if !active.insert(path.clone()) {
            return Err("sync_local_busy".into());
        }
        Ok(Self(path))
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE_RUNS.lock() {
            active.remove(&self.0);
        }
    }
}

pub async fn test_connection(app_data_dir: &str) -> Result<(), String> {
    WebDav::new(&config::load(app_data_dir)?)?
        .test_connection()
        .await
}

fn take_force_unlock_marker(app_data_dir: &str) -> bool {
    let path = Path::new(app_data_dir).join(FORCE_UNLOCK_MARKER);
    if fs::symlink_metadata(&path)
        .is_ok_and(|meta| !meta.file_type().is_symlink() && meta.is_file())
    {
        let _ = fs::remove_file(&path);
        return true;
    }
    false
}

pub async fn force_unlock(app_data_dir: &str) -> Result<(), String> {
    let config = config::load(app_data_dir)?;
    if !config.enabled {
        return Err("sync_not_enabled".into());
    }
    let _guard = RunGuard::acquire(app_data_dir)?;
    let mut dav = WebDav::new(&config)?;
    dav.force_unlock_remote().await
}

pub async fn run(app_data_dir: &str) -> Result<SyncRunReport, String> {
    let config = config::load(app_data_dir)?;
    if !config.enabled {
        return Err("sync_not_enabled".into());
    }
    if config.passphrase.trim().is_empty() {
        return Err(crypto::PASSPHRASE_REQUIRED.into());
    }
    let _guard = RunGuard::acquire(app_data_dir)?;
    let force_unlock = take_force_unlock_marker(app_data_dir);
    let mut dav = WebDav::new(&config)?;
    let result = match dav.acquire(force_unlock).await {
        Ok(()) => {
            let run = engine::sync_all(app_data_dir, &mut dav, &config).await;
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
    let summary = match &result {
        Ok(report) => serde_json::to_string(report).map_err(|_| "sync_local_json_invalid")?,
        Err(err) => serde_json::json!({"error": user_error(err)}).to_string(),
    };
    config::record_run(app_data_dir, &config, storage::now_iso_utc(), summary)?;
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
    let mut dav = WebDav::new(&config)?;
    let (title, entries) = match (work_id, local_root) {
        (Some(id), None) if !storage::is_local_world_id(id) => {
            let dir = storage::world_dir(app_data_dir, id)?;
            (
                storage::read_world_meta(&dir)?.title,
                package::world_zip_entries(&dir)?,
            )
        }
        (None, Some(root)) => workspace::local_sync_snapshot(app_data_dir, root)?,
        _ => return Err("sync_backup_target_invalid".into()),
    };
    let zip = package::snapshot_zip(entries)?;
    let title = safe_name(&title);
    let stamp = compact_time(&storage::now_iso_utc()).ok_or("sync_local_date_invalid")?;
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
    WebDav::new(&config)?.list_dir("backups").await
}

pub async fn restore_backup(app_data_dir: &str, name: &str) -> Result<storage::WorldMeta, String> {
    storage::validate_safe_id(name)?;
    if !name.ends_with(".zip") {
        return Err("sync_backup_target_invalid".into());
    }
    let config = config::load(app_data_dir)?;
    let dav = WebDav::new(&config)?;
    let bytes = dav
        .get_bytes(&format!("backups/{name}"))
        .await?
        .ok_or("sync_backup_missing")?;
    storage::import_sync_snapshot(app_data_dir, &bytes, "cloud_backup")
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
