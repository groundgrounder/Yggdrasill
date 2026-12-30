use std::{
    collections::BTreeSet,
    fmt,
    fs::{self, OpenOptions},
    io::{ErrorKind, Write},
    path::Path,
    sync::Mutex,
};

use serde::{Deserialize, Serialize};

use crate::{storage::generate_id, workspace};

const CONFIG: &str = "webdav_sync.json";
const STATE: &str = "webdav_sync_state.json";
const DELETED_WORKS: &str = "webdav_deleted_works.json";
static CONFIG_LOCK: Mutex<()> = Mutex::new(());
static DELETED_WORKS_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct WebDavConfig {
    pub enabled: bool,
    pub endpoint_url: String,
    pub username: String,
    pub password: String,
    pub passphrase: String,
    pub encrypt_works: bool,
    pub sync_on_startup: bool,
    pub last_sync_at: Option<String>,
    pub last_sync_summary: Option<String>,
}

impl fmt::Debug for WebDavConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("WebDavConfig")
            .field("enabled", &self.enabled)
            .field("endpoint_url", &"<redacted>")
            .field("username", &"<redacted>")
            .field("password", &"<redacted>")
            .field("passphrase", &"<redacted>")
            .field("encrypt_works", &self.encrypt_works)
            .field("sync_on_startup", &self.sync_on_startup)
            .field("last_sync_at", &self.last_sync_at)
            .finish_non_exhaustive()
    }
}

pub fn load(app_data_dir: &str) -> Result<WebDavConfig, String> {
    read_json(&Path::new(app_data_dir).join(CONFIG)).map(|v| v.unwrap_or_default())
}

pub fn save(app_data_dir: &str, mut config: WebDavConfig) -> Result<(), String> {
    let _guard = CONFIG_LOCK.lock().map_err(|_| "sync_configuration_busy")?;
    let current = load(app_data_dir)?;
    if current.endpoint_url == config.endpoint_url && current.username == config.username {
        config.last_sync_at = current.last_sync_at;
        config.last_sync_summary = current.last_sync_summary;
    } else {
        config.last_sync_at = None;
        config.last_sync_summary = None;
    }
    write_private(app_data_dir, CONFIG, &config)
}

pub(super) fn record_run(
    app_data_dir: &str,
    config: &WebDavConfig,
    at: String,
    summary: String,
) -> Result<(), String> {
    let _guard = CONFIG_LOCK.lock().map_err(|_| "sync_configuration_busy")?;
    let mut current = load(app_data_dir)?;
    if current.endpoint_url == config.endpoint_url && current.username == config.username {
        current.last_sync_at = Some(at);
        current.last_sync_summary = Some(summary);
        write_private(app_data_dir, CONFIG, &current)?;
    }
    Ok(())
}

pub(super) fn read_state<T: serde::de::DeserializeOwned>(dir: &str) -> Result<Option<T>, String> {
    read_json(&Path::new(dir).join(STATE))
}

pub(super) fn write_state(dir: &str, data: &impl Serialize) -> Result<(), String> {
    write_private(dir, STATE, data)
}

pub fn record_deleted_work(app_data_dir: &str, work_id: &str) -> Result<(), String> {
    if crate::storage::is_local_world_id(work_id)
        || work_id.starts_with('.')
        || crate::storage::validate_safe_id(work_id).is_err()
    {
        return Ok(());
    }
    let _guard = DELETED_WORKS_LOCK
        .lock()
        .map_err(|_| "sync_configuration_busy")?;
    let mut deleted: BTreeSet<String> =
        read_json(&Path::new(app_data_dir).join(DELETED_WORKS))?.unwrap_or_default();
    if deleted.insert(work_id.to_string()) {
        write_private(app_data_dir, DELETED_WORKS, &deleted)?;
    }
    Ok(())
}

pub fn clear_deleted_work(app_data_dir: &str, work_id: &str) -> Result<(), String> {
    let _guard = DELETED_WORKS_LOCK
        .lock()
        .map_err(|_| "sync_configuration_busy")?;
    let path = Path::new(app_data_dir).join(DELETED_WORKS);
    let Some(mut deleted): Option<BTreeSet<String>> = read_json(&path)? else {
        return Ok(());
    };
    if !deleted.remove(work_id) {
        return Ok(());
    }
    if deleted.is_empty() {
        let root = Path::new(app_data_dir)
            .canonicalize()
            .map_err(|_| "sync_local_write_failed")?;
        let target = workspace::resolve_contained_target(&root, DELETED_WORKS)?;
        match fs::remove_file(target) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(_) => Err("sync_local_write_failed".into()),
        }
    } else {
        write_private(app_data_dir, DELETED_WORKS, &deleted)
    }
}

pub(super) fn read_deleted_works(app_data_dir: &str) -> Result<BTreeSet<String>, String> {
    let _guard = DELETED_WORKS_LOCK
        .lock()
        .map_err(|_| "sync_configuration_busy")?;
    read_json(&Path::new(app_data_dir).join(DELETED_WORKS)).map(Option::unwrap_or_default)
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|_| "sync_local_json_invalid".to_string()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("sync_local_read_failed".into()),
    }
}

fn write_private(dir: &str, name: &str, data: &impl Serialize) -> Result<(), String> {
    let root = Path::new(dir);
    fs::create_dir_all(root).map_err(|_| "sync_local_write_failed")?;
    let root = root.canonicalize().map_err(|_| "sync_local_write_failed")?;
    let target = workspace::resolve_contained_target(&root, name)?;
    let tmp = root.join(format!(".{}", generate_id("webdav-tmp")));
    let bytes = serde_json::to_vec_pretty(data).map_err(|_| "sync_local_json_invalid")?;
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp).map_err(|_| "sync_local_write_failed")?;
    let written = file.write_all(&bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| fs::rename(&tmp, target));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|_| "sync_local_write_failed".into())
}
