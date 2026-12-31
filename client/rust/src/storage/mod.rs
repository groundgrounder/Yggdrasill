use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::engine;
use crate::package;
use crate::workspace::schema;

static NEXT_ID_SEQ: AtomicU64 = AtomicU64::new(1);
static SETTINGS_LOCK: Mutex<()> = Mutex::new(());
static PENDING_TURN_TARGETS: LazyLock<Mutex<HashMap<PathBuf, (String, u32)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
const SETTINGS_PORTABLE_META: &str = ".settings_portable_meta.json";
pub const BUNDLED_WORLD_ID: &str = "sanguo-bundled";
pub const BUNDLED_CAMELOT_WORLD_ID: &str = "camelot-bundled";
pub const BUNDLED_SANGUO_CARD_ID: &str = "yggdrasill.sanguo-yanyi.ch01-03";
pub const BUNDLED_CAMELOT_CARD_ID: &str = "yggdrasill.camelot.rise";
pub const BUNDLED_WORLD_IDS: &[&str] = &[BUNDLED_WORLD_ID, BUNDLED_CAMELOT_WORLD_ID];
pub const BUNDLED_SOURCE_TYPE: &str = "bundled";
pub const BUNDLED_MANIFEST_FILENAME: &str = ".bundled_manifest.json";
pub const CREATIVE_PREFS_FILE_NAME: &str = "creative_prefs.json";

pub fn is_bundled_world_id(world_id: &str) -> bool {
    BUNDLED_WORLD_IDS.contains(&world_id)
}

/// 根据内置示例 `.zip` 内根级 `card.yaml` / `卡面.yaml` 的 `card_id` / `卡ID` 解析目标世界 ID。
pub fn detect_bundled_world_id(zip_bytes: &[u8]) -> Result<&'static str, String> {
    use std::io::{Cursor, Read};
    let mut archive = zip::ZipArchive::new(Cursor::new(zip_bytes))
        .map_err(|e| format!("无效的 ZIP 归档文件：{e}"))?;
    let mut root_card_index = None;
    let mut wrapped_card_index = None;
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("读取 ZIP 条目 #{i} 失败：{e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        let trimmed = name.trim_start_matches("./");
        if trimmed == schema::FILE_CARD_EN || trimmed == schema::FILE_CARD_ZH {
            root_card_index = Some(i);
            break;
        }
        let parts: Vec<&str> = trimmed.split('/').collect();
        if parts.len() == 2
            && (parts[1] == schema::FILE_CARD_EN || parts[1] == schema::FILE_CARD_ZH)
            && wrapped_card_index.is_none()
        {
            wrapped_card_index = Some(i);
        }
    }
    if let Some(idx) = root_card_index.or(wrapped_card_index) {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("读取卡面文件失败：{e}"))?;
        let mut buf = Vec::new();
        entry
            .take(256 * 1024)
            .read_to_end(&mut buf)
            .map_err(|e| format!("解压卡面文件失败：{e}"))?;
        if let Ok(text) = String::from_utf8(buf) {
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed
                    .strip_prefix("card_id:")
                    .or_else(|| trimmed.strip_prefix("卡ID:"))
                {
                    let card_id = rest.trim().trim_matches('"').trim_matches('\'');
                    if card_id == BUNDLED_CAMELOT_CARD_ID {
                        return Ok(BUNDLED_CAMELOT_WORLD_ID);
                    }
                    if card_id == BUNDLED_SANGUO_CARD_ID {
                        return Ok(BUNDLED_WORLD_ID);
                    }
                }
            }
        }
    }
    Ok(BUNDLED_WORLD_ID)
}

fn default_true() -> bool {
    true
}

/// 应用级全局创作习惯（独立保存在 `<appDataDir>/creative_prefs.json`，不改动 FRB `AppSettings`）。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreativePreferences {
    #[serde(default)]
    pub auto_approve_growth: bool,
    #[serde(default = "default_true")]
    pub default_living: bool,
    #[serde(default = "default_true")]
    pub default_turn_options: bool,
}

impl Default for CreativePreferences {
    fn default() -> Self {
        Self {
            auto_approve_growth: false,
            default_living: true,
            default_turn_options: true,
        }
    }
}

pub fn creative_prefs_path(app_data_dir: &str) -> PathBuf {
    Path::new(app_data_dir).join(CREATIVE_PREFS_FILE_NAME)
}

pub fn load_creative_prefs(app_data_dir: &str) -> Result<CreativePreferences, String> {
    if app_data_dir.trim().is_empty() {
        return Err("应用数据目录不能为空".into());
    }
    let path = creative_prefs_path(app_data_dir);
    if !path.exists() {
        return Ok(CreativePreferences::default());
    }
    let raw =
        fs::read_to_string(&path).map_err(|e| format!("读取 creative_prefs.json 失败：{e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 creative_prefs.json 失败：{e}"))
}

pub fn save_creative_prefs(app_data_dir: &str, prefs: &CreativePreferences) -> Result<(), String> {
    if app_data_dir.trim().is_empty() {
        return Err("应用数据目录不能为空".into());
    }
    let path = creative_prefs_path(app_data_dir);
    let text = serde_json::to_string_pretty(prefs)
        .map_err(|e| format!("序列化 creative_prefs.json 失败：{e}"))?;
    crate::workspace::atomic_write_path_with_mode(&path, format!("{text}\n").as_bytes(), true)
        .map_err(|e| format!("保存 creative_prefs.json 失败：{e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BundledManifest {
    pub zip_sha256: String,
    pub files: BTreeMap<String, String>,
}

enum BundledManifestState {
    Missing,
    Loaded(BundledManifest),
    Unreadable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SettingsPortableMeta {
    updated_at: String,
    portable_sha256: String,
}

#[derive(Clone, Serialize, Deserialize, Default)]
pub struct ModelProfile {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    #[serde(default)]
    pub available_models: Vec<String>,
}

impl fmt::Debug for ModelProfile {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ModelProfile")
            .field("base_url", &self.base_url)
            .field(
                "api_key",
                &if self.api_key.is_empty() {
                    "<empty>"
                } else {
                    "<redacted>"
                },
            )
            .field("model", &self.model)
            .field("temperature", &self.temperature)
            .field("max_tokens", &self.max_tokens)
            .field("reasoning_effort", &self.reasoning_effort)
            .field("available_models_len", &self.available_models.len())
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentLocalProject {
    pub root_path: String,
    pub title: String,
    pub last_opened_at: String,
    pub file_count: u32,
}

fn default_theme_preset() -> String {
    "gallery".to_string()
}

pub(crate) fn normalize_theme_preset(raw: &str) -> String {
    match raw.trim() {
        "paper" => "paper".to_string(),
        _ => default_theme_preset(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme_mode: String,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    pub font_size: f64,
    pub line_height: f64,
    pub primary_model: ModelProfile,
    pub separate_bookkeeper: bool,
    pub bookkeeper_model: ModelProfile,
    pub bookkeeper_response_mode: String,
    #[serde(default)]
    pub recent_local_projects: Vec<RecentLocalProject>,
    #[serde(default)]
    pub allow_edit_builtin_skills: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: "light".to_string(),
            theme_preset: default_theme_preset(),
            font_size: 16.0,
            line_height: 1.75,
            primary_model: ModelProfile {
                base_url: String::new(),
                api_key: String::new(),
                model: String::new(),
                temperature: Some(0.8),
                max_tokens: None,
                reasoning_effort: None,
                available_models: Vec::new(),
            },
            separate_bookkeeper: false,
            bookkeeper_model: ModelProfile {
                base_url: String::new(),
                api_key: String::new(),
                model: String::new(),
                temperature: Some(0.0),
                max_tokens: None,
                reasoning_effort: None,
                available_models: Vec::new(),
            },
            bookkeeper_response_mode: "prompt_json".to_string(),
            recent_local_projects: Vec::new(),
            allow_edit_builtin_skills: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorldMeta {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub source_type: String,
    pub cover_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub active_save_id: String,
    pub current_floor: u32,
    pub current_time: String,
    pub current_location: String,
    pub worldline: Option<String>,
    pub pending_growth_count: u32,
    pub has_origin_card: bool,
    #[serde(default)]
    pub novel_chapter_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrowthMoveRecord {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrowthInboxItem {
    pub id: String,
    pub floor: u32,
    pub kind: String,
    pub entity_id: String,
    pub title: String,
    pub summary: String,
    pub status: String,
    #[serde(default)]
    pub auto_approved: bool,
    pub file_paths: Vec<String>,
    pub moved_files: Vec<GrowthMoveRecord>,
    pub state_path: Option<String>,
    pub editable_fields: BTreeMap<String, Value>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveData {
    pub save_id: String,
    pub name: String,
    pub session: Value,
    pub state: Value,
    pub floors: Vec<Value>,
    pub chat_lines: Vec<Value>,
    pub growth_inbox: Vec<GrowthInboxItem>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveSlotSummary {
    pub save_id: String,
    pub name: String,
    pub current_floor: u32,
    pub current_time: String,
    pub updated_at: String,
    pub is_active: bool,
}

pub fn now_iso_utc() -> String {
    iso_utc(SystemTime::now())
}

pub(crate) fn iso_utc(time: SystemTime) -> String {
    let secs = time
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Howard Hinnant civil-from-days algorithm
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub fn generate_id(prefix: &str) -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let seq = NEXT_ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}-{ms:x}-{seq:04x}")
}

pub(crate) fn generate_world_id() -> Result<String, String> {
    use ring::rand::{SecureRandom, SystemRandom};
    use std::fmt::Write;
    let mut random = [0; 16];
    SystemRandom::new()
        .fill(&mut random)
        .map_err(|_| "sync_randomness_failed")?;
    let mut id = String::from("world-");
    for byte in random {
        let _ = write!(id, "{byte:02x}");
    }
    Ok(id)
}

pub fn validate_safe_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 128
        || id == "."
        || id == ".."
        || id.contains('/')
        || id.contains('\\')
        || id.contains(':')
        || id.contains('\0')
        || id.ends_with(['.', ' '])
        || id.chars().any(|c| c.is_control())
    {
        return Err(format!("非法标识符：{id}"));
    }
    Ok(())
}

pub fn validate_rel_path(rel: &str) -> Result<String, String> {
    let norm = rel.replace('\\', "/");
    if norm.is_empty() || norm.starts_with('/') || norm.contains('\0') {
        return Err(format!("非法相对路径：{rel}"));
    }
    let bytes = norm.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(format!("禁止盘符路径：{rel}"));
    }
    let parts: Vec<&str> = norm.split('/').collect();
    if parts
        .iter()
        .any(|p| p.is_empty() || *p == "." || *p == "..")
    {
        return Err(format!("相对路径包含越界或空段：{rel}"));
    }
    Ok(parts.join("/"))
}

pub const LOCAL_WORLD_ID_PREFIX: &str = "local-";

pub fn worlds_root(app_data_dir: &str) -> PathBuf {
    Path::new(app_data_dir).join("worlds")
}

pub fn local_sessions_root(app_data_dir: &str) -> PathBuf {
    Path::new(app_data_dir).join("local_play_sessions")
}

pub fn is_local_world_id(world_id: &str) -> bool {
    world_id.starts_with(LOCAL_WORLD_ID_PREFIX)
}

pub fn world_dir(app_data_dir: &str, world_id: &str) -> Result<PathBuf, String> {
    validate_safe_id(world_id)?;
    if let Some(root_hash) = world_id.strip_prefix(LOCAL_WORLD_ID_PREFIX) {
        validate_safe_id(root_hash)?;
        return Ok(local_sessions_root(app_data_dir).join(root_hash));
    }
    Ok(worlds_root(app_data_dir).join(world_id))
}

/// 若该会话目录绑定了本地 IDE 项目（`local_play_sessions/<root_hash>/binding.json`），返回对应本地项目根路径。
pub fn local_binding_root(wdir: &Path) -> Option<PathBuf> {
    let raw = fs::read_to_string(wdir.join("binding.json")).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let root = val.get("root_path").and_then(Value::as_str)?.trim();
    if root.is_empty() {
        return None;
    }
    let path = PathBuf::from(root);
    if path.is_dir() {
        Some(path)
    } else {
        None
    }
}

/// 当允许同步且会话绑定了本地目录时，实时将本地世界书与 `卡面.yaml` 同步进会话缓存。
fn refresh_local_bound_files_if_needed(
    wdir: &Path,
    allow_sync: bool,
) -> Result<BTreeMap<String, String>, String> {
    if allow_sync {
        if let Some(local_root) = local_binding_root(wdir) {
            let live = engine_files_subset(&read_world_files_dir(&local_root)?);
            if !live.is_empty() {
                sync_engine_files_to_disk(&wdir.join("files"), &live)?;
            }
        }
    }
    read_world_files_dir(&wdir.join("files"))
}

/// 解析 NovelWriter 稿件根目录：本地 IDE 项目直连 `<root_path>/(novel|小说)/`，沙箱世界落在 `worlds/<id>/files/(novel|小说)/`。
pub fn novel_dir_for_world(wdir: &Path) -> PathBuf {
    let base = local_binding_root(wdir).unwrap_or_else(|| wdir.join("files"));
    let dir_name =
        schema::resolve_slot_dir_for_write(&base, schema::DIR_NOVEL_EN, schema::DIR_NOVEL_ZH)
            .unwrap_or(schema::DIR_NOVEL_EN);
    base.join(dir_name)
}

/// 解析 NovelWriter 读取世界书的根目录：本地 IDE 项目直读实时磁盘 `<root_path>`，沙箱世界读 `worlds/<id>/files`。
pub fn novel_worldbook_root(wdir: &Path) -> PathBuf {
    if let Some(local_root) = local_binding_root(wdir) {
        return local_root;
    }
    wdir.join("files")
}

fn portable_settings_sha256(settings: &AppSettings) -> Result<String, String> {
    let mut val = serde_json::to_value(settings).map_err(|e| format!("序列化设置失败：{e}"))?;
    if let Some(obj) = val.as_object_mut() {
        obj.remove("recent_local_projects");
    }
    let bytes = serde_json::to_vec(&val).map_err(|e| format!("序列化设置失败：{e}"))?;
    Ok(crate::workspace::sha256_bytes_hex(&bytes))
}

fn read_settings_portable_meta(app_data_dir: &str) -> Option<SettingsPortableMeta> {
    let raw = fs::read_to_string(Path::new(app_data_dir).join(SETTINGS_PORTABLE_META)).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_settings_portable_meta(
    app_data_dir: &str,
    portable_sha256: String,
    updated_at: String,
) -> Result<(), String> {
    let path = Path::new(app_data_dir).join(SETTINGS_PORTABLE_META);
    let meta = SettingsPortableMeta {
        updated_at,
        portable_sha256,
    };
    let text =
        serde_json::to_string_pretty(&meta).map_err(|e| format!("序列化设置元信息失败：{e}"))?;
    crate::workspace::atomic_write_path_with_mode(&path, format!("{text}\n").as_bytes(), true)
}

pub(crate) fn settings_portable_updated_at(app_data_dir: &str, settings: &AppSettings) -> String {
    if let Ok(hash) = portable_settings_sha256(settings) {
        if let Some(meta) = read_settings_portable_meta(app_data_dir) {
            if meta.portable_sha256 == hash && !meta.updated_at.is_empty() {
                return meta.updated_at;
            }
        }
    }
    Path::new(app_data_dir)
        .join("settings.json")
        .metadata()
        .and_then(|meta| meta.modified())
        .map(iso_utc)
        .unwrap_or_default()
}

fn save_settings_file_raw(app_data_dir: &str, settings: &AppSettings) -> Result<(), String> {
    let root = Path::new(app_data_dir);
    fs::create_dir_all(root).map_err(|e| format!("创建应用数据目录失败：{e}"))?;
    let path = root.join("settings.json");
    let json_text =
        serde_json::to_string_pretty(settings).map_err(|e| format!("序列化设置失败：{e}"))?;
    crate::workspace::atomic_write_path_with_mode(&path, format!("{json_text}\n").as_bytes(), true)
        .map_err(|e| format!("写入设置文件失败：{e}"))
}

pub fn load_settings(app_data_dir: &str) -> Result<AppSettings, String> {
    let path = Path::new(app_data_dir).join("settings.json");
    if !path.exists() {
        return Ok(AppSettings::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取设置文件失败：{e}"))?;
    let mut settings: AppSettings =
        serde_json::from_str(&raw).map_err(|e| format!("解析设置 JSON 失败：{e}"))?;
    settings.theme_preset = normalize_theme_preset(&settings.theme_preset);
    Ok(settings)
}

pub fn save_settings(app_data_dir: &str, settings: &AppSettings) -> Result<(), String> {
    let _guard = SETTINGS_LOCK
        .lock()
        .map_err(|_| "锁定设置文件失败".to_string())?;
    let mut normalized = settings.clone();
    normalized.theme_preset = normalize_theme_preset(&normalized.theme_preset);
    let prev_hash = load_settings(app_data_dir)
        .ok()
        .and_then(|prev| portable_settings_sha256(&prev).ok());
    let settings_existed = Path::new(app_data_dir).join("settings.json").exists();
    let next_hash = portable_settings_sha256(&normalized)?;
    save_settings_file_raw(app_data_dir, &normalized)?;
    let portable_changed = !settings_existed
        || prev_hash.as_deref() != Some(next_hash.as_str())
        || read_settings_portable_meta(app_data_dir).is_none();
    if portable_changed {
        let _ = write_settings_portable_meta(app_data_dir, next_hash, now_iso_utc());
    }
    Ok(())
}

pub(crate) fn update_settings_from_sync(
    app_data_dir: &str,
    expected_portable: &serde_json::Value,
    next_portable: &serde_json::Value,
    updated_at: &str,
) -> Result<(), String> {
    let _guard = SETTINGS_LOCK
        .lock()
        .map_err(|_| "锁定设置文件失败".to_string())?;
    let newest = load_settings(app_data_dir)?;
    let mut current_portable =
        serde_json::to_value(&newest).map_err(|_| "sync_local_json_invalid")?;
    if let Some(object) = current_portable.as_object_mut() {
        object.remove("recent_local_projects");
    }
    if &current_portable != expected_portable {
        return Err("sync_local_changed".into());
    }
    let mut settings: AppSettings =
        serde_json::from_value(next_portable.clone()).map_err(|_| "sync_remote_json_invalid")?;
    settings.theme_preset = normalize_theme_preset(&settings.theme_preset);
    settings.recent_local_projects = newest.recent_local_projects;
    let next_hash = portable_settings_sha256(&settings)?;
    save_settings_file_raw(app_data_dir, &settings)?;
    let _ = write_settings_portable_meta(app_data_dir, next_hash, updated_at.to_string());
    Ok(())
}

pub fn record_recent_local_project(
    app_data_dir: &str,
    root_path: &str,
    title: &str,
    file_count: u32,
) -> Result<Vec<RecentLocalProject>, String> {
    let _guard = SETTINGS_LOCK
        .lock()
        .map_err(|_| "锁定设置文件失败".to_string())?;
    let mut settings = load_settings(app_data_dir)?;
    // 若尚无独立可同步设置时间戳，在改写 settings.json 前先固化既有 mtime，避免本地近期项目抬高同步时间
    if read_settings_portable_meta(app_data_dir).is_none() {
        let existing_mtime = Path::new(app_data_dir)
            .join("settings.json")
            .metadata()
            .and_then(|m| m.modified())
            .map(iso_utc)
            .unwrap_or_else(|_| now_iso_utc());
        if let Ok(hash) = portable_settings_sha256(&settings) {
            let _ = write_settings_portable_meta(app_data_dir, hash, existing_mtime);
        }
    }
    let now = now_iso_utc();
    settings
        .recent_local_projects
        .retain(|item| item.root_path != root_path);
    settings.recent_local_projects.insert(
        0,
        RecentLocalProject {
            root_path: root_path.to_string(),
            title: title.to_string(),
            last_opened_at: now,
            file_count,
        },
    );
    settings.recent_local_projects.truncate(12);
    save_settings_file_raw(app_data_dir, &settings)?;
    Ok(settings.recent_local_projects)
}

pub fn read_world_files_dir(files_root: &Path) -> Result<BTreeMap<String, String>, String> {
    fn walk(root: &Path, current: &Path, out: &mut BTreeMap<String, String>) -> Result<(), String> {
        if !current.exists() {
            return Ok(());
        }
        let mut entries: Vec<_> = fs::read_dir(current)
            .map_err(|e| format!("读取目录失败：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("遍历目录项失败：{e}"))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| format!("读取元数据失败：{e}"))?;
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                walk(root, &path, out)?;
            } else if meta.is_file() {
                let rel = path
                    .strip_prefix(root)
                    .map_err(|e| format!("计算相对路径失败：{e}"))?
                    .to_string_lossy()
                    .replace('\\', "/");
                if let Ok(content) = fs::read_to_string(&path) {
                    out.insert(rel, content);
                }
            }
        }
        Ok(())
    }

    let mut map = BTreeMap::new();
    walk(files_root, files_root, &mut map)?;
    Ok(map)
}

/// 收集供引擎编译使用的世界书文本文件（剔除 novel/小说、appearance/外观 等非世界书引擎输入）。
pub fn engine_files_subset(all_files: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    all_files
        .iter()
        .filter(|(k, _)| schema::is_engine_input_path(k))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

pub(crate) fn ensure_worldbook_fixed_roots(files_root: &Path) -> Result<(), String> {
    let Some(wb_name) = schema::resolve_slot_dir(
        files_root,
        schema::DIR_WORLDBOOK_EN,
        schema::DIR_WORLDBOOK_ZH,
    )?
    else {
        return Ok(());
    };
    let worldbook_root = files_root.join(wb_name);
    let fixed_roots = if wb_name == schema::DIR_WORLDBOOK_EN {
        schema::WORLDBOOK_FIXED_ROOTS_EN
    } else {
        schema::WORLDBOOK_FIXED_ROOTS_ZH
    };
    for root in fixed_roots {
        fs::create_dir_all(worldbook_root.join(root))
            .map_err(|e| format!("创建世界书固定根失败 {root}：{e}"))?;
    }
    Ok(())
}

fn prune_empty_worldbook_ancestors(files_root: &Path, removed_file: &Path) {
    let candidates = [
        (
            files_root.join(schema::DIR_WORLDBOOK_EN),
            schema::WORLDBOOK_FIXED_ROOTS_EN,
        ),
        (
            files_root.join(schema::DIR_WORLDBOOK_ZH),
            schema::WORLDBOOK_FIXED_ROOTS_ZH,
        ),
    ];
    for (worldbook_root, fixed_names) in candidates {
        if !removed_file.starts_with(&worldbook_root) {
            continue;
        }
        let fixed_roots: Vec<PathBuf> = fixed_names
            .iter()
            .map(|root| worldbook_root.join(root))
            .collect();
        let mut dir = removed_file.parent();
        while let Some(current) = dir {
            if current == worldbook_root || !current.starts_with(&worldbook_root) {
                break;
            }
            if fixed_roots.iter().any(|fixed| current == fixed) {
                break;
            }
            match fs::remove_dir(current) {
                Ok(()) => dir = current.parent(),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    dir = current.parent();
                }
                Err(_) => break,
            }
        }
    }
}

/// 将新版本世界书文件集合同步写入 `worlds/<id>/files/`，保留 `novel/`/`小说/` 与 `appearance/`/`外观/` 透传目录不动。
pub fn sync_engine_files_to_disk(
    files_root: &Path,
    new_engine_files: &BTreeMap<String, String>,
) -> Result<(), String> {
    fs::create_dir_all(files_root).map_err(|e| format!("创建文件目录失败：{e}"))?;
    let existing = read_world_files_dir(files_root)?;
    let existing_engine_keys: HashSet<String> = existing
        .keys()
        .filter(|k| schema::is_engine_input_path(k))
        .cloned()
        .collect();

    let mut deleted_worldbook_files = Vec::new();
    for old_key in existing_engine_keys {
        if !new_engine_files.contains_key(&old_key) {
            let safe = validate_rel_path(&old_key)?;
            let target = crate::workspace::join_rel_path(files_root, &safe);
            if schema::is_worldbook_path(&old_key) {
                deleted_worldbook_files.push(target.clone());
            }
            match fs::remove_file(&target) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(format!("删除旧文件失败 {safe}：{error}")),
            }
        }
    }

    for (rel, content) in new_engine_files {
        let safe = validate_rel_path(rel)?;
        let target = crate::workspace::join_rel_path(files_root, &safe);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败：{e}"))?;
        }
        fs::write(&target, content).map_err(|e| format!("写入文件失败 {safe}：{e}"))?;
    }
    for target in deleted_worldbook_files {
        prune_empty_worldbook_ancestors(files_root, &target);
    }
    if new_engine_files
        .keys()
        .any(|key| schema::is_worldbook_path(key))
        || files_root.join(schema::DIR_WORLDBOOK_EN).exists()
        || files_root.join(schema::DIR_WORLDBOOK_ZH).exists()
    {
        ensure_worldbook_fixed_roots(files_root)?;
    }
    Ok(())
}

pub fn write_all_files_to_disk(
    files_root: &Path,
    all_files: &BTreeMap<String, Vec<u8>>,
) -> Result<(), String> {
    fs::create_dir_all(files_root).map_err(|e| format!("创建文件目录失败：{e}"))?;
    for (rel, bytes) in all_files {
        let safe = validate_rel_path(rel)?;
        let target = crate::workspace::join_rel_path(files_root, &safe);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败：{e}"))?;
        }
        fs::write(&target, bytes).map_err(|e| format!("写入文件失败 {safe}：{e}"))?;
    }
    if all_files.keys().any(|key| schema::is_worldbook_path(key)) {
        ensure_worldbook_fixed_roots(files_root)?;
    }
    Ok(())
}

pub fn count_novel_chapters(wdir: &Path) -> u32 {
    crate::novel::count_chapters_in_novel_dir(&novel_dir_for_world(wdir))
}

pub fn read_world_meta(wdir: &Path) -> Result<WorldMeta, String> {
    let raw = fs::read_to_string(wdir.join("meta.json"))
        .map_err(|e| format!("读取世界元数据失败：{e}"))?;
    let mut meta: WorldMeta =
        serde_json::from_str(&raw).map_err(|e| format!("解析世界元数据失败：{e}"))?;
    meta.novel_chapter_count = count_novel_chapters(wdir);
    Ok(meta)
}

pub fn write_world_meta(wdir: &Path, meta: &WorldMeta) -> Result<(), String> {
    let text = serde_json::to_string_pretty(meta).map_err(|e| format!("序列化元数据失败：{e}"))?;
    fs::create_dir_all(wdir).map_err(|e| format!("创建世界目录失败：{e}"))?;
    let root = wdir
        .canonicalize()
        .map_err(|e| format!("规范化世界目录失败：{e}"))?;
    crate::workspace::atomic_write_contained(&root, "meta.json", format!("{text}\n").as_bytes())
        .map_err(|e| format!("写入世界元数据失败：{e}"))
}

pub(crate) fn resolve_safe_cover_path(wdir: &Path, cover_path: Option<&str>) -> Option<PathBuf> {
    let rel = cover_path.map(str::trim).filter(|s| !s.is_empty())?;
    let norm = validate_rel_path(rel).ok()?;
    let canonical_root = wdir.canonicalize().ok()?;
    let target = crate::workspace::resolve_contained_target(&canonical_root, &norm).ok()?;
    if target.is_file() {
        Some(target)
    } else {
        None
    }
}

pub fn resolve_player_user_name(state: &Value) -> String {
    let mode = state
        .pointer("/开局/玩家/模式")
        .and_then(Value::as_str)
        .unwrap_or("自建");
    if mode == "扮演" {
        if let Some(role_id) = state
            .pointer("/开局/玩家/扮演角色组")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return role_id.to_string();
        }
    }
    if let Some(name) = state
        .pointer("/开局/玩家/档案/姓名")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return name.to_string();
    }
    "玩家".to_string()
}

pub fn extract_player_identity(state: &Value) -> Value {
    let player = state.pointer("/开局/玩家");
    let raw_mode = player
        .and_then(|p| p.get("模式"))
        .and_then(Value::as_str)
        .unwrap_or("自建");
    if raw_mode == "扮演" {
        let role_id = player
            .and_then(|p| p.get("扮演角色组"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let display_name = role_id.clone().unwrap_or_default();
        return json!({
            "mode": "roleplay",
            "role_id": role_id,
            "display_name": display_name,
            "bio": Value::Null,
            "appearance": Value::Null,
            "configured": !display_name.is_empty(),
        });
    }
    let name = player
        .and_then(|p| p.pointer("/档案/姓名"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let bio = player
        .and_then(|p| p.pointer("/档案/出身"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let appearance = player
        .and_then(|p| p.pointer("/档案/稳定体貌/体型"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let configured = name.is_some() || bio.is_some() || appearance.is_some();
    json!({
        "mode": "custom",
        "role_id": Value::Null,
        "display_name": name.unwrap_or_default(),
        "bio": bio,
        "appearance": appearance,
        "configured": configured,
    })
}

pub fn write_save_data(wdir: &Path, save: &SaveData) -> Result<(), String> {
    validate_safe_id(&save.save_id)?;
    let saves_dir = wdir.join("saves");
    fs::create_dir_all(&saves_dir).map_err(|e| format!("创建存档目录失败：{e}"))?;
    let json_text =
        serde_json::to_string_pretty(save).map_err(|e| format!("序列化存档失败：{e}"))?;
    let root = wdir.canonicalize().map_err(|e| e.to_string())?;
    crate::workspace::atomic_write_contained(
        &root,
        &format!("saves/{}.json", save.save_id),
        format!("{json_text}\n").as_bytes(),
    )?;
    write_save_chat_mirror(&root, save)
}

pub(crate) fn write_save_chat_mirror(root: &Path, save: &SaveData) -> Result<(), String> {
    validate_safe_id(&save.save_id)?;
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("规范化作品目录失败：{e}"))?;
    let mut jsonl_lines = Vec::with_capacity(save.chat_lines.len() + 1);
    let user_name = resolve_player_user_name(&save.state);
    let header = json!({
        "user_name": user_name,
        "character_name": save.session.get("title").and_then(Value::as_str).unwrap_or("世界树"),
        "create_date": save.updated_at,
        "chat_metadata": { "save_id": save.save_id }
    });
    jsonl_lines.push(header.to_string());
    for line in &save.chat_lines {
        jsonl_lines.push(line.to_string());
    }
    crate::workspace::atomic_write_contained(
        &canonical_root,
        &format!("saves/{}.chat.jsonl", save.save_id),
        format!("{}\n", jsonl_lines.join("\n")).as_bytes(),
    )
}

pub fn read_save_data(wdir: &Path, save_id: &str) -> Result<SaveData, String> {
    validate_safe_id(save_id)?;
    let path = wdir.join("saves").join(format!("{save_id}.json"));
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取存档失败：{e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析存档 JSON 失败：{e}"))
}

fn extract_state_meta_fields(state: &Value) -> (String, String, Option<String>) {
    let time = state
        .pointer("/世界/当前时间")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let landmark = state
        .pointer("/世界/当前地点/地标")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let scene = state
        .pointer("/世界/当前地点/场景")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let location = match (landmark.is_empty(), scene.is_empty()) {
        (false, false) if scene != landmark => format!("{landmark} · {scene}"),
        (false, _) => landmark.to_string(),
        (true, false) => scene.to_string(),
        (true, true) => String::new(),
    };
    let worldline = state
        .pointer("/开局/世界线")
        .and_then(Value::as_str)
        .map(ToString::to_string);
    (time, location, worldline)
}

fn count_pending_growth(save: &SaveData) -> u32 {
    save.growth_inbox
        .iter()
        .filter(|item| item.status == "pending")
        .count() as u32
}

pub fn update_meta_from_save(meta: &mut WorldMeta, save: &SaveData) {
    let (time, location, worldline) = extract_state_meta_fields(&save.state);
    meta.active_save_id = save.save_id.clone();
    meta.current_floor = save
        .session
        .get("currentFloor")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    meta.current_time = time;
    meta.current_location = location;
    meta.worldline = worldline;
    meta.pending_growth_count = count_pending_growth(save);
    meta.updated_at = save.updated_at.clone();
}

pub fn build_initial_save_from_files(
    files: &BTreeMap<String, String>,
    title: &str,
    save_id: &str,
    save_name: &str,
    living: bool,
) -> Result<SaveData, String> {
    build_initial_save_from_files_with_opening(files, title, save_id, save_name, living, None, None)
}

pub fn default_play_preferences_value() -> Value {
    json!({
        "textNorms": "inherit",
        "textNormsCustom": "",
        "turnOptions": true,
        "turnOptionsMode": "text",
        "style": {
            "mode": "inherit",
            "preset": "",
            "custom": "",
            "pov": "",
            "length": ""
        },
        "narratorPersona": {
            "enabled": false,
            "preset": "",
            "name": "",
            "role": "",
            "traits": "",
            "voice": ""
        }
    })
}

fn normalize_play_preferences_value(raw: Option<&Value>) -> Value {
    let mut out = default_play_preferences_value();
    let Some(src) = raw.and_then(Value::as_object) else {
        return out;
    };
    if let Some(v) = src.get("textNorms").and_then(Value::as_str) {
        out["textNorms"] = Value::String(v.trim().to_string());
    }
    if let Some(v) = src.get("textNormsCustom").and_then(Value::as_str) {
        out["textNormsCustom"] = Value::String(v.trim().to_string());
    }
    if let Some(v) = src.get("turnOptions").and_then(Value::as_bool) {
        out["turnOptions"] = Value::Bool(v);
    }
    if let Some(v) = src.get("turnOptionsMode").and_then(Value::as_str) {
        out["turnOptionsMode"] = Value::String(v.trim().to_string());
    }
    if let Some(style) = src.get("style").and_then(Value::as_object) {
        for key in ["mode", "preset", "custom", "pov", "length"] {
            if let Some(v) = style.get(key).and_then(Value::as_str) {
                out["style"][key] = Value::String(v.trim().to_string());
            }
        }
    }
    if let Some(narrator) = src.get("narratorPersona").and_then(Value::as_object) {
        if let Some(v) = narrator.get("enabled").and_then(Value::as_bool) {
            out["narratorPersona"]["enabled"] = Value::Bool(v);
        }
        for key in ["preset", "name", "role", "traits", "voice"] {
            if let Some(v) = narrator.get(key).and_then(Value::as_str) {
                out["narratorPersona"][key] = Value::String(v.trim().to_string());
            }
        }
    }
    out
}

pub fn build_initial_save_from_files_with_opening(
    files: &BTreeMap<String, String>,
    title: &str,
    save_id: &str,
    save_name: &str,
    living: bool,
    seal_options: Option<&Value>,
    opening_greeting_override: Option<&str>,
) -> Result<SaveData, String> {
    build_initial_save_from_files_with_opening_and_prefs(
        files,
        title,
        save_id,
        save_name,
        living,
        seal_options,
        opening_greeting_override,
        None,
    )
}

fn extract_first_non_empty_text(value: Option<&Value>) -> Option<String> {
    let val = value?;
    match val {
        Value::String(s) => {
            let trimmed = s.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        }
        Value::Object(map) => {
            for key in ["概况", "简介", "背景概况", "背景", "说明", "描述", "定位"]
            {
                if let Some(found) = extract_first_non_empty_text(map.get(key)) {
                    return Some(found);
                }
            }
            for (key, child) in map {
                if key.ends_with("ID") || key == "名称" || key == "类型" {
                    continue;
                }
                if let Some(found) = extract_first_non_empty_text(Some(child)) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for child in items {
                if let Some(found) = extract_first_non_empty_text(Some(child)) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn inspect_graph_for_opening(
    files_json: &str,
    state: &Value,
    session: &Value,
    title: &str,
) -> Result<Value, String> {
    let state_json =
        serde_json::to_string(state).map_err(|e| format!("序列化开局状态失败：{e}"))?;
    let options = json!({
        "session": session,
        "title": title,
        "currentFloor": 0,
    });
    let raw = engine::inspect_world_graph(files_json.to_string(), state_json, options.to_string())?;
    serde_json::from_str(&raw).map_err(|e| format!("解析世界图谱开场白失败：{e}"))
}

fn resolve_preset_or_fallback_greeting(
    files_json: &str,
    state: &Value,
    session: &Value,
    title: &str,
) -> Result<String, String> {
    let graph = inspect_graph_for_opening(files_json, state, session, title)?;
    let selected_plan_id = state
        .pointer("/开局/方案")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let default_greeting = graph
        .get("defaultGreeting")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");

    let opening_plans = graph
        .get("openingPlans")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    let has_default_plan = opening_plans
        .iter()
        .any(|p| p.get("isDefault").and_then(Value::as_bool) == Some(true));

    let selected_plan = selected_plan_id.and_then(|pid| {
        opening_plans
            .iter()
            .find(|p| p.get("id").and_then(Value::as_str) == Some(pid))
    });

    let matched_preset = if let Some(plan) = selected_plan {
        plan.get("greeting")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
    } else if selected_plan_id.is_none() || !has_default_plan {
        default_greeting
    } else {
        ""
    };

    if !matched_preset.is_empty() {
        return Ok(matched_preset.to_string());
    }

    if let Some(plan_summary) = selected_plan
        .and_then(|p| p.get("summary"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Ok(plan_summary.to_string());
    }

    let active_worldline = state
        .pointer("/开局/世界线")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(world_texts) = graph.get("worldTexts").and_then(Value::as_array) {
        for item in world_texts {
            let file = item.get("file").and_then(Value::as_str).unwrap_or("");
            let is_top_overview = (file.starts_with("世界概况/")
                && !file.starts_with("世界概况/世界线/"))
                || (file.starts_with("overview/") && !file.starts_with("overview/worldlines/"));
            if is_top_overview {
                if let Some(text) = extract_first_non_empty_text(item.get("content")) {
                    return Ok(text);
                }
            }
        }
        if let Some(wl) = active_worldline {
            let prefix_zh = format!("世界概况/世界线/{wl}/");
            let prefix_en = format!("overview/worldlines/{wl}/");
            for item in world_texts {
                let file = item.get("file").and_then(Value::as_str).unwrap_or("");
                if file.starts_with(&prefix_zh) || file.starts_with(&prefix_en) {
                    if let Some(text) = extract_first_non_empty_text(item.get("content")) {
                        return Ok(text);
                    }
                }
            }
        }
    }

    Ok(String::new())
}

fn apply_floor0_narration(
    floor0: &mut Value,
    chat_lines: &mut Vec<Value>,
    narration: &str,
    session_title: &str,
    timestamp: &str,
) {
    let clean = narration.trim();
    if let Some(obj) = floor0.as_object_mut() {
        obj.insert("narration".to_string(), Value::String(clean.to_string()));
    }
    if clean.is_empty() {
        chat_lines.clear();
    } else {
        *chat_lines = vec![json!({
            "is_user": false,
            "name": session_title,
            "mes": clean,
            "send_date": timestamp,
            "floor": 0,
        })];
    }
}

#[allow(clippy::too_many_arguments)]
pub fn build_initial_save_from_files_with_opening_and_prefs(
    files: &BTreeMap<String, String>,
    title: &str,
    save_id: &str,
    save_name: &str,
    living: bool,
    seal_options: Option<&Value>,
    opening_greeting_override: Option<&str>,
    preferences: Option<&Value>,
) -> Result<SaveData, String> {
    let engine_files = engine_files_subset(files);
    let files_json =
        serde_json::to_string(&engine_files).map_err(|e| format!("序列化文件映射失败：{e}"))?;
    let now = now_iso_utc();
    let mut opts = serde_json::Map::new();
    opts.insert("title".to_string(), Value::String(title.to_string()));
    opts.insert("saveId".to_string(), Value::String(save_id.to_string()));
    opts.insert("living".to_string(), Value::Bool(living));
    opts.insert("nowIso".to_string(), Value::String(now.clone()));
    if let Some(prefs) = preferences {
        if prefs.is_object() {
            opts.insert("preferences".to_string(), prefs.clone());
        }
    }
    let mut seal_map = seal_options
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    if !engine_files.contains_key(schema::FILE_CARD_EN)
        && !engine_files.contains_key(schema::FILE_CARD_ZH)
    {
        if let Ok(raw_graph) = engine::inspect_world_graph(
            files_json.clone(),
            String::new(),
            json!({
                "title": title,
                "currentFloor": 0,
            })
            .to_string(),
        ) {
            if let Ok(graph) = serde_json::from_str::<Value>(&raw_graph) {
                let opening_plans = graph
                    .get("openingPlans")
                    .and_then(Value::as_array)
                    .map(Vec::as_slice)
                    .unwrap_or(&[]);
                let selected_plan = match seal_map
                    .get("方案")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Some(pid) => opening_plans
                        .iter()
                        .find(|p| p.get("id").and_then(Value::as_str) == Some(pid)),
                    None => {
                        let first = opening_plans.first();
                        if let Some(pid) = first
                            .and_then(|p| p.get("id"))
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            seal_map.insert("方案".to_string(), Value::String(pid.to_string()));
                        }
                        first
                    }
                };
                let plan_has_time = selected_plan
                    .and_then(|p| p.get("startTime"))
                    .and_then(Value::as_str)
                    .is_some_and(|s| !s.trim().is_empty());
                if !seal_map.contains_key("开局时间") && !plan_has_time {
                    if let Some(t) = graph
                        .get("currentTime")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        seal_map.insert("开局时间".to_string(), Value::String(t.to_string()));
                    }
                }
            }
        }
    }
    if !seal_map.is_empty() {
        opts.insert("sealOptions".to_string(), Value::Object(seal_map));
    }
    let raw = engine::play_init_card(files_json.clone(), Value::Object(opts).to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析 play_init_card 返回失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_else(|| raw.clone());
        return Err(format!("初始化世界存档失败：{errs}"));
    }

    let mut floor0 = parsed["floorRecord"].clone();
    let mut chat_lines = parsed["chatLines"].as_array().cloned().unwrap_or_default();
    let session_title = parsed
        .pointer("/session/title")
        .and_then(Value::as_str)
        .unwrap_or(title);

    let resolved_narration = match opening_greeting_override {
        Some(raw_override) => raw_override.trim().to_string(),
        None => resolve_preset_or_fallback_greeting(
            &files_json,
            &parsed["state"],
            &parsed["session"],
            title,
        )?,
    };
    apply_floor0_narration(
        &mut floor0,
        &mut chat_lines,
        &resolved_narration,
        session_title,
        &now,
    );

    Ok(SaveData {
        save_id: save_id.to_string(),
        name: save_name.to_string(),
        session: parsed["session"].clone(),
        state: parsed["state"].clone(),
        floors: vec![floor0],
        chat_lines,
        growth_inbox: Vec::new(),
        updated_at: now,
    })
}

pub fn list_worlds(app_data_dir: &str) -> Result<Vec<WorldMeta>, String> {
    let root = worlds_root(app_data_dir);
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut worlds = Vec::new();
    let entries = fs::read_dir(&root).map_err(|e| format!("读取 worlds 目录失败：{e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if let Ok(meta) = read_world_meta(&path) {
            worlds.push(meta);
        }
    }
    worlds.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
    Ok(worlds)
}

fn is_ignored_os_junk(name: &str) -> bool {
    name == ".DS_Store" || name.starts_with("._")
}

pub(crate) fn collect_file_sha256_map(root: &Path) -> Result<BTreeMap<String, String>, String> {
    fn walk(base: &Path, current: &Path, out: &mut BTreeMap<String, String>) -> Result<(), String> {
        if !current.exists() {
            return Ok(());
        }
        let mut entries: Vec<_> = fs::read_dir(current)
            .map_err(|e| format!("读取目录失败：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("遍历目录项失败：{e}"))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if is_ignored_os_junk(&name_str) {
                continue;
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| format!("读取元数据失败：{e}"))?;
            let rel = path
                .strip_prefix(base)
                .map_err(|e| format!("计算相对路径失败：{e}"))?
                .to_string_lossy()
                .replace('\\', "/");
            if meta.file_type().is_symlink() {
                return Err(format!("检测到符号链接：{rel}"));
            }
            if meta.is_dir() {
                walk(base, &path, out)?;
            } else if meta.is_file() {
                let bytes = fs::read(&path).map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
                out.insert(rel, crate::workspace::sha256_bytes_hex(&bytes));
            }
        }
        Ok(())
    }

    let mut out = BTreeMap::new();
    walk(root, root, &mut out)?;
    Ok(out)
}

fn read_bundled_manifest_state(wdir: &Path) -> BundledManifestState {
    let path = wdir.join(BUNDLED_MANIFEST_FILENAME);
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<BundledManifest>(&raw)
            .map(BundledManifestState::Loaded)
            .unwrap_or(BundledManifestState::Unreadable),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => BundledManifestState::Missing,
        Err(_) => BundledManifestState::Unreadable,
    }
}

pub(crate) fn write_bundled_manifest(
    wdir: &Path,
    manifest: &BundledManifest,
) -> Result<(), String> {
    let text =
        serde_json::to_string_pretty(manifest).map_err(|e| format!("序列化内置包清单失败：{e}"))?;
    fs::create_dir_all(wdir).map_err(|e| format!("创建世界目录失败：{e}"))?;
    let root = wdir
        .canonicalize()
        .map_err(|e| format!("规范化世界目录失败：{e}"))?;
    crate::workspace::atomic_write_contained(
        &root,
        BUNDLED_MANIFEST_FILENAME,
        format!("{text}\n").as_bytes(),
    )
    .map_err(|e| format!("写入内置包清单失败：{e}"))
}

fn dir_contains_md_file(dir: &Path) -> Result<bool, String> {
    if !dir.exists() {
        return Ok(false);
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("读取目录失败：{e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("遍历目录项失败：{e}"))?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if is_ignored_os_junk(&name_str) {
            continue;
        }
        let path = entry.path();
        let meta = fs::symlink_metadata(&path).map_err(|e| format!("读取元数据失败：{e}"))?;
        if meta.file_type().is_symlink() {
            return Ok(true);
        }
        if meta.is_dir() {
            if dir_contains_md_file(&path)? {
                return Ok(true);
            }
        } else if meta.is_file()
            && path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn is_bundled_saves_pristine(wdir: &Path) -> bool {
    let saves_dir = wdir.join("saves");
    let Ok(entries) = fs::read_dir(&saves_dir) else {
        return false;
    };
    for entry in entries {
        let Ok(entry) = entry else {
            return false;
        };
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if is_ignored_os_junk(&name_str) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(entry.path()) else {
            return false;
        };
        if meta.file_type().is_symlink() || !meta.is_file() {
            return false;
        }
        if name_str != "main.json" && name_str != "main.chat.jsonl" {
            return false;
        }
    }

    let Ok(save) = read_save_data(wdir, "main") else {
        return false;
    };
    if save.save_id != "main"
        || save_current_floor(&save) != 0
        || save.floors.len() > 1
        || !save.growth_inbox.is_empty()
        || save
            .chat_lines
            .iter()
            .any(|line| line.get("is_user").and_then(Value::as_bool) == Some(true))
    {
        return false;
    }

    let chat_mirror = saves_dir.join("main.chat.jsonl");
    if chat_mirror.exists() {
        let Ok(raw) = fs::read_to_string(&chat_mirror) else {
            return false;
        };
        for line in raw.lines().filter(|l| !l.trim().is_empty()) {
            let Ok(parsed) = serde_json::from_str::<Value>(line) else {
                return false;
            };
            if parsed.get("is_user").and_then(Value::as_bool) == Some(true) {
                return false;
            }
        }
    }

    true
}

pub(crate) fn is_unmodified_bundled_world_dir(wdir: &Path) -> bool {
    let Ok(meta) = read_world_meta(wdir) else {
        return false;
    };
    if !is_bundled_world_id(&meta.id)
        || meta.source_type != BUNDLED_SOURCE_TYPE
        || meta.current_floor != 0
        || meta.novel_chapter_count != 0
        || meta.pending_growth_count != 0
        || meta.active_save_id != "main"
    {
        return false;
    }
    if !is_bundled_saves_pristine(wdir) {
        return false;
    }
    match read_bundled_manifest_state(wdir) {
        BundledManifestState::Loaded(manifest) => collect_file_sha256_map(&wdir.join("files"))
            .is_ok_and(|current| current == manifest.files),
        BundledManifestState::Missing => {
            let files_dir = wdir.join("files");
            dir_contains_md_file(&files_dir.join(schema::DIR_NOVEL_ZH)).is_ok_and(|has_md| !has_md)
                && dir_contains_md_file(&files_dir.join(schema::DIR_NOVEL_EN))
                    .is_ok_and(|has_md| !has_md)
                && fs::symlink_metadata(files_dir.join(schema::DIR_GUIDELINES_ZH)).is_err()
                && fs::symlink_metadata(files_dir.join(schema::DIR_GUIDELINES_EN)).is_err()
                && fs::symlink_metadata(files_dir.join(schema::FILE_AGENTS)).is_err()
        }
        BundledManifestState::Unreadable => false,
    }
}

fn should_auto_upgrade_bundled_world(wdir: &Path, meta: &WorldMeta, zip_bytes: &[u8]) -> bool {
    if !is_bundled_world_id(&meta.id)
        || meta.source_type != BUNDLED_SOURCE_TYPE
        || meta.current_floor != 0
        || meta.pending_growth_count != 0
        || meta.active_save_id != "main"
    {
        return false;
    }

    match read_bundled_manifest_state(wdir) {
        BundledManifestState::Unreadable => false,
        BundledManifestState::Loaded(manifest) => {
            let incoming_zip_sha = crate::workspace::sha256_bytes_hex(zip_bytes);
            if manifest.zip_sha256 == incoming_zip_sha {
                return false;
            }
            if !is_bundled_saves_pristine(wdir) {
                return false;
            }
            collect_file_sha256_map(&wdir.join("files"))
                .is_ok_and(|current| current == manifest.files)
        }
        BundledManifestState::Missing => {
            if meta.novel_chapter_count != 0 || !is_bundled_saves_pristine(wdir) {
                return false;
            }
            let files_dir = wdir.join("files");
            dir_contains_md_file(&files_dir.join(schema::DIR_NOVEL_ZH)).is_ok_and(|has_md| !has_md)
                && dir_contains_md_file(&files_dir.join(schema::DIR_NOVEL_EN))
                    .is_ok_and(|has_md| !has_md)
                && fs::symlink_metadata(files_dir.join(schema::DIR_GUIDELINES_ZH)).is_err()
                && fs::symlink_metadata(files_dir.join(schema::DIR_GUIDELINES_EN)).is_err()
                && fs::symlink_metadata(files_dir.join(schema::FILE_AGENTS)).is_err()
        }
    }
}

const BUNDLED_SEEDED_MARKER: &str = ".bundled_seeded";

pub fn init_workspace(
    app_data_dir: &str,
    bundled_sanguo_zip: Option<&[u8]>,
) -> Result<Vec<WorldMeta>, String> {
    let root = Path::new(app_data_dir);
    fs::create_dir_all(worlds_root(app_data_dir))
        .map_err(|e| format!("初始化数据目录失败：{e}"))?;
    if !root.join("settings.json").exists() {
        save_settings(app_data_dir, &AppSettings::default())?;
    }
    let existing = list_worlds(app_data_dir)?;
    let seeded_marker = root.join(BUNDLED_SEEDED_MARKER);
    if !existing.is_empty() && !seeded_marker.exists() {
        let _ = fs::write(&seeded_marker, b"1\n");
    }
    if let Some(zip_bytes) = bundled_sanguo_zip.filter(|b| !b.is_empty()) {
        let target_id = detect_bundled_world_id(zip_bytes)?;
        if existing.is_empty() && !seeded_marker.exists() {
            let _ = package::import_world_zip_bytes(
                app_data_dir,
                zip_bytes,
                Some(BUNDLED_SOURCE_TYPE),
                Some(target_id),
            )?;
            let _ = fs::write(&seeded_marker, b"1\n");
        } else if let Some(bundled_meta) = existing
            .iter()
            .find(|m| m.id == target_id && m.source_type == BUNDLED_SOURCE_TYPE)
        {
            let bundled_dir = world_dir(app_data_dir, target_id)?;
            if should_auto_upgrade_bundled_world(&bundled_dir, bundled_meta, zip_bytes) {
                let _ = install_bundled_world(app_data_dir, zip_bytes)?;
            }
        }
    }
    list_worlds(app_data_dir)
}

pub fn install_bundled_world(
    app_data_dir: &str,
    bundled_sanguo_zip: &[u8],
) -> Result<WorldMeta, String> {
    let target_id = detect_bundled_world_id(bundled_sanguo_zip)?;
    let root = Path::new(app_data_dir);
    fs::create_dir_all(worlds_root(app_data_dir))
        .map_err(|e| format!("初始化数据目录失败：{e}"))?;
    let target_dir = world_dir(app_data_dir, target_id)?;
    let temporary = root.join(format!(".{}", generate_id("bundled-stage")));
    fs::create_dir(&temporary).map_err(|e| format!("创建内置示例暂存目录失败：{e}"))?;

    let result = (|| {
        let temp_dir = temporary
            .to_str()
            .ok_or_else(|| "内置示例暂存路径非合法 UTF-8".to_string())?;
        let meta = package::import_world_zip_bytes(
            temp_dir,
            bundled_sanguo_zip,
            Some(BUNDLED_SOURCE_TYPE),
            Some(target_id),
        )?;
        let staged = world_dir(temp_dir, target_id)?;
        let backup = temporary.join(format!("old-{target_id}"));
        let moved_old = if target_dir.exists() {
            fs::rename(&target_dir, &backup).map_err(|e| format!("暂存旧示例作品失败：{e}"))?;
            true
        } else {
            false
        };
        if let Err(err) = fs::rename(&staged, &target_dir) {
            if moved_old {
                let _ = fs::rename(&backup, &target_dir);
            }
            return Err(format!("替换示例作品目录失败：{err}"));
        }
        let _ = crate::sync::config::clear_deleted_work(app_data_dir, &meta.id);
        Ok(meta)
    })();

    let _ = fs::remove_dir_all(&temporary);
    result
}

pub(crate) fn validate_worldbook_role_id(raw: &str) -> Result<String, String> {
    let id = raw.trim();
    if ["玩家", "player", "__proto__", "constructor", "prototype"].contains(&id) {
        return Err(format!("主角名称不能使用保留词「{id}」"));
    }
    if id.contains(['.', '/', '\\']) || id.chars().any(char::is_control) {
        return Err("主角名称不能包含路径字符或控制字符".to_string());
    }
    Ok(id.to_string())
}

pub fn create_sandbox_world(
    app_data_dir: &str,
    title: String,
    premise: String,
    protagonist_name: String,
    opening_greeting: String,
) -> Result<WorldMeta, String> {
    let clean_title = title.trim();
    let resolved_title = if clean_title.is_empty() {
        "Untitled World".to_string()
    } else {
        clean_title.to_string()
    };
    let clean_premise = premise.trim();
    let resolved_premise = if clean_premise.is_empty() {
        format!("World background for \"{resolved_title}\" is waiting to be filled in.")
    } else {
        clean_premise.to_string()
    };
    let protagonist = validate_worldbook_role_id(&protagonist_name)?;

    let now = now_iso_utc();
    let world_id = generate_world_id()?;
    let save_id = "main".to_string();

    let creative_prefs = load_creative_prefs(app_data_dir)?;
    let files_map = crate::workspace::build_canonical_english_project_files(
        &format!("yggdrasill.sandbox.{world_id}"),
        &resolved_title,
        clean_premise,
        &protagonist,
        &opening_greeting,
    );

    let files_json =
        serde_json::to_string(&files_map).map_err(|e| format!("序列化文件映射失败：{e}"))?;
    let opts = json!({
        "title": resolved_title,
        "saveId": save_id,
        "living": creative_prefs.default_living,
        "nowIso": now,
        "preferences": {
            "turnOptions": creative_prefs.default_turn_options
        }
    });

    let raw = engine::play_init_card(files_json, opts.to_string())?;
    let parsed: Value = serde_json::from_str(&raw).map_err(|e| format!("解析开局结果失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_else(|| raw.clone());
        return Err(format!("创建作品失败：{errs}"));
    }

    let wdir = world_dir(app_data_dir, &world_id)?;
    fs::create_dir_all(wdir.join("files")).map_err(|e| format!("创建世界目录失败：{e}"))?;
    sync_engine_files_to_disk(&wdir.join("files"), &files_map)?;

    let mut session = parsed["session"].clone();
    if let Some(obj) = session.as_object_mut() {
        obj.insert(
            "living".to_string(),
            Value::Bool(creative_prefs.default_living),
        );
    }
    let save = SaveData {
        save_id: save_id.clone(),
        name: "默认存档".to_string(),
        session,
        state: parsed["state"].clone(),
        floors: vec![parsed["floorRecord"].clone()],
        chat_lines: parsed["chatLines"].as_array().cloned().unwrap_or_default(),
        growth_inbox: Vec::new(),
        updated_at: now.clone(),
    };
    write_save_data(&wdir, &save)?;

    let mut meta = WorldMeta {
        id: world_id,
        title: resolved_title,
        subtitle: resolved_premise.chars().take(72).collect(),
        source_type: "sandbox".to_string(),
        cover_path: None,
        created_at: now.clone(),
        updated_at: now,
        active_save_id: save_id,
        current_floor: 0,
        current_time: String::new(),
        current_location: String::new(),
        worldline: None,
        pending_growth_count: 0,
        has_origin_card: false,
        novel_chapter_count: 0,
    };
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    let _ = crate::sync::config::clear_deleted_work(app_data_dir, &meta.id);
    Ok(meta)
}

pub(crate) fn yaml_inline(raw: &str) -> String {
    let cleaned = raw.replace(['\r', '\n'], " ");
    serde_json::to_string(&cleaned).unwrap_or_else(|_| "\"\"".to_string())
}

pub fn delete_world(app_data_dir: &str, world_id: &str) -> Result<(), String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    clear_pending_turn_target(&wdir);
    if wdir.exists() {
        fs::remove_dir_all(&wdir).map_err(|e| format!("删除世界目录失败：{e}"))?;
    }
    if is_bundled_world_id(world_id) {
        let _ = fs::write(Path::new(app_data_dir).join(BUNDLED_SEEDED_MARKER), b"1\n");
    }
    let _ = crate::sync::config::record_deleted_work(app_data_dir, world_id);
    Ok(())
}

pub fn list_saves(app_data_dir: &str, world_id: &str) -> Result<Vec<SaveSlotSummary>, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let saves_dir = wdir.join("saves");
    let mut out = Vec::new();
    if saves_dir.exists() {
        for entry in fs::read_dir(&saves_dir)
            .map_err(|e| format!("读取存档目录失败：{e}"))?
            .flatten()
        {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(save) = serde_json::from_str::<SaveData>(&raw) {
                    let (time, _, _) = extract_state_meta_fields(&save.state);
                    let floor = save
                        .session
                        .get("currentFloor")
                        .and_then(Value::as_u64)
                        .unwrap_or(0) as u32;
                    out.push(SaveSlotSummary {
                        is_active: save.save_id == meta.active_save_id,
                        save_id: save.save_id,
                        name: save.name,
                        current_floor: floor,
                        current_time: time,
                        updated_at: save.updated_at,
                    });
                }
            }
        }
    }
    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(out)
}

pub fn load_world_session_json(app_data_dir: &str, world_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    let saves = list_saves(app_data_dir, world_id)?;
    let cover_abs_path = resolve_safe_cover_path(&wdir, meta.cover_path.as_deref()).map(|p| {
        crate::workspace::strip_windows_verbatim_prefix(&p)
            .to_string_lossy()
            .to_string()
    });

    let player_identity = extract_player_identity(&save.state);
    let opening_plan_id = save
        .state
        .pointer("/开局/方案")
        .and_then(Value::as_str)
        .map(ToString::to_string);

    let preferences = normalize_play_preferences_value(save.session.get("preferences"));
    let living = save
        .session
        .get("living")
        .and_then(Value::as_bool)
        .unwrap_or(true);

    let payload = json!({
        "meta": meta,
        "save": save,
        "saves": saves,
        "cover_abs_path": cover_abs_path,
        "player_identity": player_identity,
        "opening_plan_id": opening_plan_id,
        "preferences": preferences,
        "living": living,
    });
    serde_json::to_string(&payload).map_err(|e| format!("序列化会话详情失败：{e}"))
}

fn clean_single_line(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn create_new_save(
    app_data_dir: &str,
    world_id: &str,
    save_name: String,
) -> Result<String, String> {
    create_save_with_opening(app_data_dir, world_id, save_name, "{}".to_string())
}

pub fn create_save_with_opening(
    app_data_dir: &str,
    world_id: &str,
    save_name: String,
    opening_options_json: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let files = refresh_local_bound_files_if_needed(&wdir, true)?;

    let opts: Value = if opening_options_json.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(&opening_options_json)
            .map_err(|e| format!("解析开局配置 JSON 失败：{e}"))?
    };

    let plan_id = opts
        .get("planId")
        .or_else(|| opts.get("方案"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let player_mode_raw = opts
        .get("playerMode")
        .or_else(|| opts.get("mode"))
        .or_else(|| opts.get("模式"))
        .and_then(Value::as_str)
        .map(str::trim);

    let role_id = opts
        .get("roleId")
        .or_else(|| opts.get("roleGroupId"))
        .or_else(|| opts.get("扮演角色组"))
        .or_else(|| opts.get("角色组"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let opening_mode_explicit = opts
        .get("openingMode")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let opening_greeting = opts
        .get("openingGreeting")
        .or_else(|| opts.get("开场白"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let opening_greeting_override: Option<String> = match opening_mode_explicit {
        Some("ai") => Some(String::new()),
        Some("custom") => {
            let text = opening_greeting.ok_or_else(|| "请输入开场白正文".to_string())?;
            Some(text)
        }
        Some("preset") => None,
        Some(other) => return Err(format!("不支持的开场白模式：{other}")),
        None => opening_greeting,
    };

    let creative_prefs = load_creative_prefs(app_data_dir)?;
    let replace_active_if_unused = opts
        .get("replaceActiveIfUnused")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let living = opts
        .get("living")
        .and_then(Value::as_bool)
        .unwrap_or(creative_prefs.default_living);
    let mut initial_preferences_val = opts
        .get("preferences")
        .filter(|v| v.is_object())
        .cloned()
        .unwrap_or_else(|| json!({}));
    if let Some(obj) = initial_preferences_val.as_object_mut() {
        obj.entry("turnOptions".to_string())
            .or_insert(Value::Bool(creative_prefs.default_turn_options));
    }
    let initial_preferences = Some(&initial_preferences_val);

    let mut seal_map = serde_json::Map::new();
    if let Some(ref pid) = plan_id {
        seal_map.insert("方案".to_string(), Value::String(pid.clone()));
    }

    let mut default_slot_label: Option<String> = None;
    match player_mode_raw {
        Some("roleplay" | "扮演") => {
            let rid = role_id
                .clone()
                .ok_or_else(|| "扮演模式必须指定角色组 ID".to_string())?;
            seal_map.insert(
                "玩家".to_string(),
                json!({
                    "模式": "扮演",
                    "扮演角色组": rid,
                }),
            );
            let mut group_choice = serde_json::Map::new();
            group_choice.insert(rid.clone(), json!({ "启用": true }));
            seal_map.insert("角色组".to_string(), Value::Object(group_choice));
            default_slot_label = Some(format!("扮演：{rid}"));
        }
        Some("custom" | "自建") => {
            let profile_src = opts
                .get("customProfile")
                .or_else(|| opts.get("档案"))
                .unwrap_or(&opts);
            let mut archive = serde_json::Map::new();
            let custom_name = profile_src
                .get("name")
                .or_else(|| profile_src.get("姓名"))
                .and_then(Value::as_str)
                .map(clean_single_line)
                .filter(|s| !s.is_empty());
            if let Some(ref n) = custom_name {
                archive.insert("姓名".to_string(), Value::String(n.clone()));
                default_slot_label = Some(n.clone());
            }
            if let Some(gender) = profile_src
                .get("gender")
                .or_else(|| profile_src.get("性别"))
                .and_then(Value::as_str)
                .map(clean_single_line)
                .filter(|s| !s.is_empty())
            {
                archive.insert("性别".to_string(), Value::String(gender));
            }
            if let Some(bio) = profile_src
                .get("bio")
                .or_else(|| profile_src.get("summary"))
                .or_else(|| profile_src.get("简介"))
                .or_else(|| profile_src.get("出身"))
                .and_then(Value::as_str)
                .map(clean_single_line)
                .filter(|s| !s.is_empty())
            {
                archive.insert("出身".to_string(), Value::String(bio));
            }
            if let Some(appearance) = profile_src
                .get("appearance")
                .or_else(|| profile_src.get("外貌"))
                .and_then(Value::as_str)
                .map(clean_single_line)
                .filter(|s| !s.is_empty())
            {
                archive.insert("稳定体貌".to_string(), json!({ "体型": appearance }));
            }
            seal_map.insert(
                "玩家".to_string(),
                json!({
                    "模式": "自建",
                    "档案": Value::Object(archive),
                }),
            );
        }
        Some(other) => {
            return Err(format!("不支持的扮演开局模式：{other}"));
        }
        None => {}
    }

    let existing_unused_save = if replace_active_if_unused && !meta.active_save_id.is_empty() {
        read_save_data(&wdir, &meta.active_save_id)
            .ok()
            .filter(|s| {
                s.session
                    .get("currentFloor")
                    .and_then(Value::as_u64)
                    .unwrap_or(0)
                    == 0
            })
    } else {
        None
    };

    let (save_id, display_name) = if let Some(existing) = existing_unused_save {
        let name = if save_name.trim().is_empty() {
            existing.name
        } else {
            save_name.trim().to_string()
        };
        (existing.save_id, name)
    } else {
        let new_id = generate_id("save");
        let name = if !save_name.trim().is_empty() {
            save_name.trim().to_string()
        } else {
            default_slot_label.unwrap_or_else(|| "新存档".to_string())
        };
        (new_id, name)
    };

    let seal_val = Value::Object(seal_map);
    let save = build_initial_save_from_files_with_opening_and_prefs(
        &files,
        &meta.title,
        &save_id,
        &display_name,
        living,
        Some(&seal_val),
        opening_greeting_override.as_deref(),
        initial_preferences,
    )?;
    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    load_world_session_json(app_data_dir, world_id)
}

pub fn update_save_preferences(
    app_data_dir: &str,
    world_id: &str,
    patch_json: String,
    living: Option<bool>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;

    let patch: Value = if patch_json.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(&patch_json).map_err(|e| format!("解析扮演偏好补丁 JSON 失败：{e}"))?
    };
    let now = now_iso_utc();
    let payload = json!({
        "session": save.session,
        "patch": patch,
        "nowIso": now,
    });
    let raw = engine::play_update_preferences(payload.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析偏好更新结果失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_else(|| raw.clone());
        return Err(format!("扮演偏好更新失败：{errs}"));
    }
    let mut next_session = parsed
        .get("session")
        .cloned()
        .unwrap_or_else(|| save.session.clone());
    if let Some(flag) = living {
        if let Some(obj) = next_session.as_object_mut() {
            obj.insert("living".to_string(), Value::Bool(flag));
            obj.insert("updatedAt".to_string(), Value::String(now.clone()));
        }
    }
    save.session = next_session;
    save.updated_at = now;
    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    load_world_session_json(app_data_dir, world_id)
}

pub fn switch_save(app_data_dir: &str, world_id: &str, save_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, save_id)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    load_world_session_json(app_data_dir, world_id)
}

pub fn rename_save(
    app_data_dir: &str,
    world_id: &str,
    save_id: &str,
    save_name: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    validate_safe_id(save_id)?;
    let clean_name = clean_single_line(&save_name);
    if clean_name.is_empty() {
        return Err("存档名称不能为空".to_string());
    }
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, save_id)?;
    let now = now_iso_utc();
    save.name = clean_name;
    save.updated_at = now.clone();
    write_save_data(&wdir, &save)?;
    if meta.active_save_id == save.save_id {
        meta.updated_at = now;
        write_world_meta(&wdir, &meta)?;
    }
    load_world_session_json(app_data_dir, world_id)
}

pub fn delete_save(app_data_dir: &str, world_id: &str, save_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let _existing = read_save_data(&wdir, save_id)?;
    let deleted_active = meta.active_save_id == save_id;
    if deleted_active {
        clear_pending_turn_target(&wdir);
    }
    let saves_dir = wdir.join("saves");
    fs::remove_file(saves_dir.join(format!("{save_id}.json")))
        .map_err(|e| format!("删除存档失败：{e}"))?;
    match fs::remove_file(saves_dir.join(format!("{save_id}.chat.jsonl"))) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => return Err(format!("删除存档聊天记录失败：{err}")),
    }

    let remaining = list_saves(app_data_dir, world_id)?;
    if let Some(next_slot) = remaining.first() {
        if deleted_active {
            let next = read_save_data(&wdir, &next_slot.save_id)?;
            update_meta_from_save(&mut meta, &next);
            write_world_meta(&wdir, &meta)?;
        }
        load_world_session_json(app_data_dir, world_id)
    } else {
        meta.active_save_id.clear();
        write_world_meta(&wdir, &meta)?;
        create_new_save(app_data_dir, world_id, "默认存档".to_string())
    }
}

fn turn_target_key(wdir: &Path) -> PathBuf {
    wdir.canonicalize().unwrap_or_else(|_| wdir.to_path_buf())
}

fn save_current_floor(save: &SaveData) -> u32 {
    save.session
        .get("currentFloor")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32
}

fn record_pending_turn_target(wdir: &Path, save_id: &str, floor: u32) {
    if let Ok(mut map) = PENDING_TURN_TARGETS.lock() {
        map.insert(turn_target_key(wdir), (save_id.to_string(), floor));
    }
}

fn verify_pending_turn_target(wdir: &Path, active_save_id: &str, floor: u32) -> Result<(), String> {
    if let Ok(map) = PENDING_TURN_TARGETS.lock() {
        if let Some((expected_save_id, expected_floor)) = map.get(&turn_target_key(wdir)) {
            if expected_save_id != active_save_id || *expected_floor != floor {
                return Err(format!(
                    "当前活动存档或回合进度已变更（预期 {expected_save_id}@{expected_floor}，当前 {active_save_id}@{floor}），已拦截跨存档写入"
                ));
            }
        }
    }
    Ok(())
}

fn clear_pending_turn_target(wdir: &Path) {
    if let Ok(mut map) = PENDING_TURN_TARGETS.lock() {
        map.remove(&turn_target_key(wdir));
    }
}

pub fn prepare_opening_prompt(
    app_data_dir: &str,
    world_id: &str,
    hint: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    if save_current_floor(&save) != 0 {
        return Err("仅支持在第 0 轮生成开场白".to_string());
    }
    record_pending_turn_target(&wdir, &save.save_id, 0);

    let files = engine_files_subset(&refresh_local_bound_files_if_needed(
        &wdir,
        save.growth_inbox.is_empty(),
    )?);
    let norms_files = crate::norms::read_world_norms_files(&wdir)?;
    let global_norms_files = crate::norms::read_global_norms_files(app_data_dir)?;
    let payload = json!({
        "files": files,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
        "state": save.state,
        "session": save.session,
        "recentMessages": [],
        "input": "",
        "bookkeeping": false,
        "preferences": save.session.get("preferences").cloned().unwrap_or(Value::Null),
    });
    let ctx_raw = engine::play_build_context(payload.to_string())?;
    let ctx_parsed: Value =
        serde_json::from_str(&ctx_raw).map_err(|e| format!("解析开场白上下文失败：{e}"))?;
    let rendered = ctx_parsed
        .get("rendered")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "开场白上下文未生成系统提示".to_string())?;

    let files_json =
        serde_json::to_string(&files).map_err(|e| format!("序列化世界书文件失败：{e}"))?;
    let graph_opt =
        inspect_graph_for_opening(&files_json, &save.state, &save.session, &meta.title).ok();
    let plan_summary = graph_opt.as_ref().and_then(|graph| {
        let pid = save
            .state
            .pointer("/开局/方案")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())?;
        graph
            .get("openingPlans")
            .and_then(Value::as_array)?
            .iter()
            .find(|p| p.get("id").and_then(Value::as_str) == Some(pid))
            .and_then(|p| p.get("summary"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
    });
    let world_overview = graph_opt.as_ref().and_then(|graph| {
        graph
            .get("worldTexts")
            .and_then(Value::as_array)?
            .iter()
            .find(|item| {
                let file = item.get("file").and_then(Value::as_str).unwrap_or("");
                (file.starts_with("世界概况/") && !file.starts_with("世界概况/世界线/"))
                    || (file.starts_with("overview/") && !file.starts_with("overview/worldlines/"))
            })
            .and_then(|item| extract_first_non_empty_text(item.get("content")))
    });

    let clean_hint = hint.trim();
    let is_cjk = |c: char| ('\u{4e00}'..='\u{9fff}').contains(&c);
    let lang_samples: Vec<&str> = [
        meta.title.trim(),
        plan_summary.as_deref().unwrap_or(""),
        clean_hint,
        world_overview.as_deref().unwrap_or(""),
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect();
    let prefer_english =
        !lang_samples.is_empty() && !lang_samples.iter().any(|s| s.chars().any(is_cjk));

    let identity = extract_player_identity(&save.state);
    let (time_text, location_text, _) = extract_state_meta_fields(&save.state);
    let lines = if prefer_english {
        let identity_line = if identity.get("mode").and_then(Value::as_str) == Some("roleplay") {
            let role = identity
                .get("display_name")
                .and_then(Value::as_str)
                .unwrap_or("");
            format!("Current player identity: playing character \"{role}\"")
        } else {
            let name = identity
                .get("display_name")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Unnamed Traveler");
            let mut parts = vec![format!(
                "Current player identity: custom character \"{name}\""
            )];
            if let Some(bio) = identity
                .get("bio")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
            {
                parts.push(format!("Bio: {bio}"));
            }
            if let Some(appearance) = identity
                .get("appearance")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
            {
                parts.push(format!("Appearance: {appearance}"));
            }
            parts.join("; ")
        };
        let mut en_lines = vec![
            "Write the opening scene (Act I) directly in the same language as the work."
                .to_string(),
            identity_line,
        ];
        if !time_text.is_empty() {
            en_lines.push(format!("Current time: {time_text}"));
        }
        if !location_text.is_empty() {
            en_lines.push(format!("Current location: {location_text}"));
        }
        if let Some(summary) = plan_summary {
            en_lines.push(format!("Selected opening plan summary: {summary}"));
        }
        if !clean_hint.is_empty() {
            en_lines.push(format!("Creator opening hint: {clean_hint}"));
        }
        en_lines.push(
            "Requirements: stay faithful to the current identity perspective, location, characters present, and active text norms, style, and turn-option conventions. Output the opening scene prose directly in English; never output <command>, JSON, or out-of-character notes.".to_string(),
        );
        en_lines
    } else {
        let identity_line = if identity.get("mode").and_then(Value::as_str) == Some("roleplay") {
            let role = identity
                .get("display_name")
                .and_then(Value::as_str)
                .unwrap_or("");
            format!("当前玩家身份：扮演角色「{role}」")
        } else {
            let name = identity
                .get("display_name")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("未命名旅人");
            let mut parts = vec![format!("当前玩家身份：自建角色「{name}」")];
            if let Some(bio) = identity
                .get("bio")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
            {
                parts.push(format!("简介：{bio}"));
            }
            if let Some(appearance) = identity
                .get("appearance")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
            {
                parts.push(format!("外貌：{appearance}"));
            }
            parts.join("；")
        };
        let mut zh_lines = vec!["请直接描写第一幕开场场景正文。".to_string(), identity_line];
        if !time_text.is_empty() {
            zh_lines.push(format!("当前时间：{time_text}"));
        }
        if !location_text.is_empty() {
            zh_lines.push(format!("当前地点：{location_text}"));
        }
        if let Some(summary) = plan_summary {
            zh_lines.push(format!("所选开局方案概述：{summary}"));
        }
        if !clean_hint.is_empty() {
            zh_lines.push(format!("创作者开场提示：{clean_hint}"));
        }
        zh_lines.push(
            "要求：贴合当前身份视角、地点、在场人物及已生效的文本规范与文风/行动选项约定，直接呈现场景正文；严禁输出 <命令>、JSON 或场外说明。".to_string(),
        );
        zh_lines
    };

    serde_json::to_string(&json!({
        "system": rendered,
        "user": lines.join("\n"),
    }))
    .map_err(|e| format!("序列化开场白提示失败：{e}"))
}

pub fn commit_opening_narration(
    app_data_dir: &str,
    world_id: &str,
    narration: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;
    if save_current_floor(&save) != 0 {
        return Err("仅支持在第 0 轮原位写入开场白".to_string());
    }
    verify_pending_turn_target(&wdir, &save.save_id, 0)?;
    clear_pending_turn_target(&wdir);

    if save.floors.is_empty() {
        return Err("当前存档缺少第 0 轮记录".to_string());
    }
    let now = now_iso_utc();
    let session_title = save
        .session
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or(&meta.title)
        .to_string();
    apply_floor0_narration(
        &mut save.floors[0],
        &mut save.chat_lines,
        &narration,
        &session_title,
        &now,
    );
    save.updated_at = now;

    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    load_world_session_json(app_data_dir, world_id)
}

pub fn prepare_turn_context(
    app_data_dir: &str,
    world_id: &str,
    input: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    record_pending_turn_target(&wdir, &save.save_id, save_current_floor(&save));
    let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
    let norms_files = crate::norms::read_world_norms_files(&wdir)?;
    let global_norms_files = crate::norms::read_global_norms_files(app_data_dir)?;
    let recent: Vec<Value> = save
        .chat_lines
        .iter()
        .rev()
        .take(12)
        .cloned()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let payload = json!({
        "files": files,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
        "state": save.state,
        "recentMessages": recent,
        "input": input,
        "bookkeeping": true,
        "preferences": save.session.get("preferences").cloned().unwrap_or(Value::Null),
    });
    engine::play_build_context(payload.to_string())
}

pub fn prepare_bookkeeper_prompt(
    app_data_dir: &str,
    world_id: &str,
    input: String,
    narration: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    verify_pending_turn_target(&wdir, &save.save_id, save_current_floor(&save))?;
    let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
    let norms_files = crate::norms::read_world_norms_files(&wdir)?;
    let global_norms_files = crate::norms::read_global_norms_files(app_data_dir)?;
    let living = save
        .session
        .get("living")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let payload = json!({
        "files": files,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
        "state": save.state,
        "input": input,
        "narration": narration,
        "living": living,
        "preferences": save.session.get("preferences").cloned().unwrap_or(Value::Null),
    });
    engine::play_build_bookkeeper_prompt(payload.to_string())
}

fn extract_growth_items(
    floor: u32,
    keep_json: &Value,
    commit: &Value,
    now: &str,
) -> Vec<GrowthInboxItem> {
    let mut items = Vec::new();
    let created_files: Vec<String> = commit
        .pointer("/fileOps/created")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(ToString::to_string))
                .collect()
        })
        .unwrap_or_default();
    let moved_files: Vec<GrowthMoveRecord> = commit
        .pointer("/fileOps/moved")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    let from = v.get("from")?.as_str()?.to_string();
                    let to = v.get("to")?.as_str()?.to_string();
                    Some(GrowthMoveRecord { from, to })
                })
                .collect()
        })
        .unwrap_or_default();

    let ext = keep_json.get("世界扩展");

    // 1. 新增角色
    if let Some(roles) = commit
        .pointer("/expansions/新增角色")
        .and_then(Value::as_array)
    {
        for id_val in roles {
            let Some(id) = id_val.as_str() else { continue };
            let raw_item = ext
                .and_then(|e| e.get("新增角色"))
                .and_then(Value::as_array)
                .and_then(|arr| {
                    arr.iter()
                        .find(|r| r.get("id").and_then(Value::as_str) == Some(id))
                });
            let title = raw_item
                .and_then(|r| r.get("显示名").and_then(Value::as_str))
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(id)
                .to_string();
            let summary = raw_item
                .and_then(|r| {
                    r.get("出身")
                        .and_then(Value::as_str)
                        .or_else(|| r.get("体型或外貌").and_then(Value::as_str))
                })
                .unwrap_or("本轮新增的角色。")
                .to_string();
            let prefix_zh = format!("世界书/角色/{id}/");
            let prefix_en = format!("worldbook/characters/{id}/");
            let files: Vec<String> = created_files
                .iter()
                .filter(|p| p.starts_with(&prefix_zh) || p.starts_with(&prefix_en))
                .cloned()
                .collect();
            let mut editable = BTreeMap::new();
            if let Some(g) = raw_item.and_then(|r| r.get("性别")).and_then(Value::as_str) {
                editable.insert("性别".to_string(), Value::String(g.to_string()));
            }
            if let Some(r) = raw_item.and_then(|r| r.get("种族")).and_then(Value::as_str) {
                editable.insert("种族".to_string(), Value::String(r.to_string()));
            }
            items.push(GrowthInboxItem {
                id: generate_id("grow"),
                floor,
                kind: "role".to_string(),
                entity_id: id.to_string(),
                title,
                summary,
                status: "pending".to_string(),
                auto_approved: false,
                file_paths: files,
                moved_files: Vec::new(),
                state_path: None,
                editable_fields: editable,
                created_at: now.to_string(),
            });
        }
    }

    // 2. 新增地点 / 势力 / 装备
    for (action_key, kind, folder_en, folder_zh) in [
        (
            "新增地点",
            "location",
            "worldbook/locations/",
            "世界书/地点/",
        ),
        ("新增势力", "faction", "worldbook/factions/", "世界书/势力/"),
        (
            "新增装备",
            "equipment",
            "worldbook/equipment/",
            "世界书/装备/",
        ),
    ] {
        if let Some(ids) = commit
            .pointer(&format!("/expansions/{action_key}"))
            .and_then(Value::as_array)
        {
            for id_val in ids {
                let Some(id) = id_val.as_str() else { continue };
                let raw_item = ext
                    .and_then(|e| e.get(action_key))
                    .and_then(Value::as_array)
                    .and_then(|arr| {
                        arr.iter()
                            .find(|r| r.get("id").and_then(Value::as_str) == Some(id))
                    });
                let title = raw_item
                    .and_then(|r| r.get("名称").and_then(Value::as_str))
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(id)
                    .to_string();
                let summary = raw_item
                    .and_then(|r| {
                        ["概况", "简介", "说明", "描述"]
                            .iter()
                            .find_map(|k| r.get(*k).and_then(Value::as_str))
                    })
                    .unwrap_or("本轮新增的设定条目。")
                    .to_string();
                let suffix = format!("/{id}.txt");
                let files: Vec<String> = created_files
                    .iter()
                    .filter(|p| {
                        (p.starts_with(folder_en) || p.starts_with(folder_zh))
                            && p.ends_with(&suffix)
                    })
                    .cloned()
                    .collect();
                let parent_id = raw_item
                    .and_then(|r| r.get("上级").and_then(Value::as_str))
                    .unwrap_or("");
                let related_moves: Vec<GrowthMoveRecord> = if !parent_id.is_empty() {
                    let parent_suffix = format!("/{parent_id}.txt");
                    moved_files
                        .iter()
                        .filter(|m| {
                            (m.from.starts_with(folder_en) || m.from.starts_with(folder_zh))
                                && m.from.ends_with(&parent_suffix)
                        })
                        .cloned()
                        .collect()
                } else {
                    Vec::new()
                };
                let mut editable = BTreeMap::new();
                if let Some(t) = raw_item.and_then(|r| r.get("类型")).and_then(Value::as_str) {
                    editable.insert("类型".to_string(), Value::String(t.to_string()));
                }
                items.push(GrowthInboxItem {
                    id: generate_id("grow"),
                    floor,
                    kind: kind.to_string(),
                    entity_id: id.to_string(),
                    title,
                    summary,
                    status: "pending".to_string(),
                    auto_approved: false,
                    file_paths: files,
                    moved_files: related_moves,
                    state_path: None,
                    editable_fields: editable,
                    created_at: now.to_string(),
                });
            }
        }
    }

    // 3. 新情况（动态事件）
    if let Some(new_events) = keep_json.get("新情况").and_then(Value::as_array) {
        for ev in new_events {
            let Some(ev_id) = ev.get("事件ID").and_then(Value::as_str) else {
                continue;
            };
            if ev_id.trim().is_empty() {
                continue;
            }
            let summary = ev
                .get("摘要")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            items.push(GrowthInboxItem {
                id: generate_id("grow"),
                floor,
                kind: "event".to_string(),
                entity_id: ev_id.to_string(),
                title: ev_id.to_string(),
                summary,
                status: "pending".to_string(),
                auto_approved: false,
                file_paths: Vec::new(),
                moved_files: Vec::new(),
                state_path: Some(format!("事件.{ev_id}")),
                editable_fields: BTreeMap::new(),
                created_at: now.to_string(),
            });
        }
    }

    items
}

pub fn commit_turn(
    app_data_dir: &str,
    world_id: &str,
    input: String,
    narration: String,
    keep_json_text: String,
    allow_partial: bool,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;
    verify_pending_turn_target(&wdir, &save.save_id, save_current_floor(&save))?;
    let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
    let now = now_iso_utc();

    let payload = json!({
        "files": files,
        "session": save.session,
        "state": save.state,
        "input": input,
        "narration": narration,
        "keepJson": keep_json_text,
        "allowPartial": allow_partial,
        "nowIso": now,
    });

    let raw = engine::play_commit_turn(payload.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析提交回合返回失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_else(|| raw.clone());
        return Err(format!("记账提交失败：{errs}"));
    }

    let next_files: BTreeMap<String, String> = parsed["files"]
        .as_object()
        .ok_or_else(|| "play_commit_turn 未返回 files".to_string())?
        .iter()
        .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
        .collect();
    sync_engine_files_to_disk(&wdir.join("files"), &next_files)?;

    let floor_record = parsed["floorRecord"].clone();
    let new_floor = parsed
        .pointer("/session/currentFloor")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    let keep_parsed = floor_record.get("keepJson").cloned().unwrap_or(Value::Null);
    let creative_prefs = load_creative_prefs(app_data_dir)?;
    let mut new_growth_items = extract_growth_items(new_floor, &keep_parsed, &parsed, &now);
    if creative_prefs.auto_approve_growth {
        for item in &mut new_growth_items {
            item.status = "accepted".to_string();
            item.auto_approved = true;
        }
    }

    save.session = parsed["session"].clone();
    save.state = parsed["state"].clone();
    save.floors.push(floor_record);
    if let Some(lines) = parsed.get("chatLines").and_then(Value::as_array) {
        save.chat_lines.extend(lines.iter().cloned());
    }
    save.growth_inbox.extend(new_growth_items.iter().cloned());
    save.updated_at = now;

    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    clear_pending_turn_target(&wdir);

    let response = json!({
        "ok": true,
        "meta": meta,
        "save": save,
        "new_growth_items": new_growth_items,
        "warnings": parsed.get("warnings").cloned().unwrap_or_else(|| json!([])),
        "summary": parsed.get("summary").cloned().unwrap_or(Value::Null),
    });
    serde_json::to_string(&response).map_err(|e| format!("序列化回合结果失败：{e}"))
}

/// 当记账阶段因模型输出异常失败时，保留叙事正文落盘避免玩家内容丢失。
pub fn commit_narration_only(
    app_data_dir: &str,
    world_id: &str,
    input: String,
    narration: String,
    warning: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;
    verify_pending_turn_target(&wdir, &save.save_id, save_current_floor(&save))?;
    let now = now_iso_utc();

    let next_floor = save
        .session
        .get("currentFloor")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32
        + 1;
    if let Some(obj) = save.session.as_object_mut() {
        obj.insert("currentFloor".to_string(), json!(next_floor));
        obj.insert("updatedAt".to_string(), json!(now));
    }

    let floor_record = json!({
        "floor": next_floor,
        "timestamp": now,
        "input": input,
        "narration": narration,
        "keepJson": Value::Null,
        "expansions": Value::Null,
        "createdFiles": [],
        "movedFiles": [],
        "commands": [],
        "applied": [],
        "warnings": [warning],
        "state": save.state,
    });
    save.floors.push(floor_record);

    let player_name = resolve_player_user_name(&save.state);
    if !input.is_empty() {
        save.chat_lines.push(json!({
            "is_user": true,
            "name": player_name,
            "mes": input,
            "send_date": now,
            "floor": next_floor,
        }));
    }
    save.chat_lines.push(json!({
        "is_user": false,
        "name": meta.title,
        "mes": narration,
        "send_date": now,
        "floor": next_floor,
    }));
    save.updated_at = now;

    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    clear_pending_turn_target(&wdir);

    let response = json!({
        "ok": true,
        "meta": meta,
        "save": save,
        "new_growth_items": [],
        "warnings": [warning],
    });
    serde_json::to_string(&response).map_err(|e| format!("序列化回退落盘失败：{e}"))
}

fn merge_kept_growth_into_floor(target_rec: &mut Value, kept: &Value, next_state: &Value) {
    let Some(obj) = target_rec.as_object_mut() else {
        return;
    };
    obj.insert("state".to_string(), next_state.clone());

    let mut created: Vec<String> = obj
        .get("createdFiles")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default();
    if let Some(kept_created) = kept.get("createdFiles").and_then(Value::as_array) {
        for path in kept_created.iter().filter_map(Value::as_str) {
            if !created.iter().any(|existing| existing == path) {
                created.push(path.to_string());
            }
        }
    }

    let mut moved: Vec<(String, String)> = obj
        .get("movedFiles")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    let from = v.get("from")?.as_str()?;
                    let to = v.get("to")?.as_str()?;
                    Some((from.to_string(), to.to_string()))
                })
                .collect()
        })
        .unwrap_or_default();
    if let Some(kept_moved) = kept.get("movedFiles").and_then(Value::as_array) {
        for entry in kept_moved {
            let (Some(from), Some(to)) = (
                entry.get("from").and_then(Value::as_str),
                entry.get("to").and_then(Value::as_str),
            ) else {
                continue;
            };
            if let Some(pos) = created.iter().position(|existing| existing == from) {
                // 若起点路径本就在目标轮次创建，合并后净效应为直接创建终点路径。
                created.remove(pos);
                if !created.iter().any(|existing| existing == to) {
                    created.push(to.to_string());
                }
                continue;
            }
            if let Some(pos) = moved
                .iter()
                .position(|(_, existing_to)| existing_to == from)
            {
                if moved[pos].0 == to {
                    moved.remove(pos);
                } else {
                    moved[pos].1 = to.to_string();
                }
                continue;
            }
            if !moved
                .iter()
                .any(|(existing_from, existing_to)| existing_from == from && existing_to == to)
            {
                moved.push((from.to_string(), to.to_string()));
            }
        }
    }

    obj.insert("createdFiles".to_string(), json!(created));
    obj.insert(
        "movedFiles".to_string(),
        Value::Array(
            moved
                .into_iter()
                .map(|(from, to)| json!({ "from": from, "to": to }))
                .collect(),
        ),
    );

    if let Some(added_roles) = kept
        .get("addedRoles")
        .and_then(Value::as_array)
        .filter(|arr| !arr.is_empty())
    {
        let expansions = obj
            .entry("expansions".to_string())
            .or_insert_with(|| json!({}));
        if !expansions.is_object() {
            *expansions = json!({});
        }
        if let Some(exp_obj) = expansions.as_object_mut() {
            let roles = exp_obj
                .entry("新增角色".to_string())
                .or_insert_with(|| json!([]));
            if !roles.is_array() {
                *roles = json!([]);
            }
            if let Some(roles_arr) = roles.as_array_mut() {
                for id in added_roles.iter().filter_map(Value::as_str) {
                    if !roles_arr
                        .iter()
                        .any(|existing| existing.as_str() == Some(id))
                    {
                        roles_arr.push(Value::String(id.to_string()));
                    }
                }
            }
        }
    }
}

pub fn rollback_turn(
    app_data_dir: &str,
    world_id: &str,
    target_floor: u32,
) -> Result<String, String> {
    rollback_turn_with_options(app_data_dir, world_id, target_floor, true)
}

pub fn rollback_turn_with_options(
    app_data_dir: &str,
    world_id: &str,
    target_floor: u32,
    rollback_growth: bool,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    clear_pending_turn_target(&wdir);
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;
    let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
    let now = now_iso_utc();

    let mut floors_map = serde_json::Map::new();
    for rec in &save.floors {
        if let Some(f) = rec.get("floor").and_then(Value::as_u64) {
            floors_map.insert(f.to_string(), rec.clone());
        }
    }

    let payload = json!({
        "files": files,
        "session": save.session,
        "floors": Value::Object(floors_map),
        "targetFloor": target_floor,
        "chatLines": save.chat_lines,
        "rollbackGrowth": rollback_growth,
        "nowIso": now,
    });
    let raw = engine::play_rollback(payload.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析回退楼层返回失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_else(|| raw.clone());
        return Err(format!("回退楼层失败：{errs}"));
    }

    if rollback_growth {
        let next_files: BTreeMap<String, String> = parsed["files"]
            .as_object()
            .ok_or_else(|| "play_rollback 未返回 files".to_string())?
            .iter()
            .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
            .collect();
        sync_engine_files_to_disk(&wdir.join("files"), &next_files)?;
    }

    save.session = parsed["session"].clone();
    save.state = parsed["state"].clone();
    save.floors.retain(|rec| {
        rec.get("floor")
            .and_then(Value::as_u64)
            .is_some_and(|f| f <= u64::from(target_floor))
    });
    if !rollback_growth {
        if let Some(target_rec) = save.floors.iter_mut().find(|rec| {
            rec.get("floor")
                .and_then(Value::as_u64)
                .is_some_and(|f| f == u64::from(target_floor))
        }) {
            let kept = parsed.get("keptGrowth").unwrap_or(&Value::Null);
            merge_kept_growth_into_floor(target_rec, kept, &save.state);
        }
        save.growth_inbox.retain(|item| {
            item.floor <= target_floor || (item.kind != "event" && item.status != "discarded")
        });
        for item in &mut save.growth_inbox {
            if item.floor > target_floor {
                item.floor = target_floor;
            }
        }
    } else {
        save.growth_inbox.retain(|item| item.floor <= target_floor);
    }
    save.chat_lines = parsed["chatLines"].as_array().cloned().unwrap_or_default();
    save.updated_at = now;

    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;

    load_world_session_json(app_data_dir, world_id)
}

pub fn resolve_growth_item(
    app_data_dir: &str,
    world_id: &str,
    item_id: String,
    action: String,
    edits_json: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let mut save = read_save_data(&wdir, &meta.active_save_id)?;

    if action == "accept_all" {
        for item in &mut save.growth_inbox {
            if item.status == "pending" {
                item.status = "accepted".to_string();
                item.auto_approved = false;
            }
        }
        save.updated_at = now_iso_utc();
        write_save_data(&wdir, &save)?;
        update_meta_from_save(&mut meta, &save);
        write_world_meta(&wdir, &meta)?;
        return load_world_session_json(app_data_dir, world_id);
    }

    let idx = save
        .growth_inbox
        .iter()
        .position(|it| it.id == item_id)
        .ok_or_else(|| format!("未找到设定变更条目：{item_id}"))?;
    let target_item = save.growth_inbox[idx].clone();

    match action.as_str() {
        "accept" => {
            save.growth_inbox[idx].status = "accepted".to_string();
            save.growth_inbox[idx].auto_approved = false;
        }
        "edit" => {
            let edits: Value = if edits_json.trim().is_empty() {
                json!({})
            } else {
                serde_json::from_str(&edits_json)
                    .map_err(|e| format!("轻改表单 JSON 不合法：{e}"))?
            };
            let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
            let payload = json!({
                "files": files,
                "state": save.state,
                "item": {
                    "kind": target_item.kind,
                    "entityId": target_item.entity_id,
                    "filePaths": target_item.file_paths,
                    "statePath": target_item.state_path,
                },
                "edits": edits,
            });
            let raw = engine::apply_growth_edit(payload.to_string())?;
            let parsed: Value =
                serde_json::from_str(&raw).map_err(|e| format!("解析轻改结果失败：{e}"))?;
            if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
                let errs = parsed
                    .get("errors")
                    .map(Value::to_string)
                    .unwrap_or_else(|| raw.clone());
                return Err(format!("轻改校验未通过：{errs}"));
            }
            let next_files: BTreeMap<String, String> = parsed["files"]
                .as_object()
                .ok_or_else(|| "轻改未返回 files".to_string())?
                .iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect();
            sync_engine_files_to_disk(&wdir.join("files"), &next_files)?;
            save.state = parsed["state"].clone();
            if let Some(last_floor) = save.floors.last_mut() {
                if let Some(obj) = last_floor.as_object_mut() {
                    obj.insert("state".to_string(), save.state.clone());
                }
            }
            if let Some(t) = edits.get("title").and_then(Value::as_str) {
                if !t.trim().is_empty() {
                    save.growth_inbox[idx].title = t.trim().to_string();
                }
            }
            if let Some(s) = edits.get("summary").and_then(Value::as_str) {
                if !s.trim().is_empty() {
                    save.growth_inbox[idx].summary = s.trim().to_string();
                }
            }
            save.growth_inbox[idx].status = "edited".to_string();
            save.growth_inbox[idx].auto_approved = false;
        }
        "discard" => {
            let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);
            let before_state = save
                .floors
                .iter()
                .find(|rec| {
                    rec.get("floor")
                        .and_then(Value::as_u64)
                        .is_some_and(|f| f == u64::from(target_item.floor.saturating_sub(1)))
                })
                .and_then(|rec| rec.get("state"))
                .cloned()
                .unwrap_or(Value::Null);

            let payload = json!({
                "files": files,
                "state": save.state,
                "beforeState": before_state,
                "item": {
                    "kind": target_item.kind,
                    "entityId": target_item.entity_id,
                    "filePaths": target_item.file_paths,
                    "movedFiles": target_item.moved_files,
                    "statePath": target_item.state_path,
                },
            });
            let raw = engine::discard_growth_item(payload.to_string())?;
            let parsed: Value =
                serde_json::from_str(&raw).map_err(|e| format!("解析丢弃结果失败：{e}"))?;
            if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
                let errs = parsed
                    .get("errors")
                    .map(Value::to_string)
                    .unwrap_or_else(|| raw.clone());
                return Err(format!("丢弃设定变更失败：{errs}"));
            }
            let next_files: BTreeMap<String, String> = parsed["files"]
                .as_object()
                .ok_or_else(|| "丢弃未返回 files".to_string())?
                .iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect();
            sync_engine_files_to_disk(&wdir.join("files"), &next_files)?;
            save.state = parsed["state"].clone();
            if let Some(last_floor) = save.floors.last_mut() {
                if let Some(obj) = last_floor.as_object_mut() {
                    obj.insert("state".to_string(), save.state.clone());
                }
            }
            save.growth_inbox[idx].status = "discarded".to_string();
        }
        other => return Err(format!("不支持的审阅操作：{other}")),
    }

    save.updated_at = now_iso_utc();
    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    load_world_session_json(app_data_dir, world_id)
}

pub fn inspect_world_graph(app_data_dir: &str, world_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    let allow_sync = save_current_floor(&save) == 0 && save.growth_inbox.is_empty();
    let files = engine_files_subset(&refresh_local_bound_files_if_needed(&wdir, allow_sync)?);
    let files_json =
        serde_json::to_string(&files).map_err(|e| format!("序列化世界书文件失败：{e}"))?;
    let state_json =
        serde_json::to_string(&save.state).map_err(|e| format!("序列化状态失败：{e}"))?;
    let options = json!({
        "session": save.session,
        "title": meta.title,
        "currentFloor": meta.current_floor,
    });
    engine::inspect_world_graph(files_json, state_json, options.to_string())
}

pub fn convert_local_to_managed_world(
    app_data_dir: &str,
    root_path: &str,
) -> Result<WorldMeta, String> {
    let (_, entries) = crate::workspace::local_sync_snapshot(app_data_dir, root_path)?;
    let zip = package::snapshot_zip(entries)?;
    import_sync_snapshot(app_data_dir, &zip, "converted_local")
}

pub(crate) fn import_sync_snapshot(
    app_data_dir: &str,
    bytes: &[u8],
    source: &str,
) -> Result<WorldMeta, String> {
    let root = Path::new(app_data_dir);
    fs::create_dir_all(worlds_root(app_data_dir)).map_err(|e| e.to_string())?;
    let temporary = root.join(format!(".{}", generate_id("world-import")));
    fs::create_dir(&temporary).map_err(|e| e.to_string())?;
    let result = (|| {
        let temp_dir = temporary.to_str().ok_or("sync_local_path_invalid")?;
        let world_id = generate_world_id()?;
        let meta = package::import_world_zip_bytes(temp_dir, bytes, Some(source), Some(&world_id))?;
        let staged = world_dir(temp_dir, &world_id)?;
        let canonical_staged = staged
            .canonicalize()
            .map_err(|e| format!("无法规范化暂存作品目录：{e}"))?;
        for slot in list_saves(temp_dir, &world_id)? {
            let save = read_save_data(&canonical_staged, &slot.save_id)?;
            write_save_chat_mirror(&canonical_staged, &save)?;
        }
        let dest = world_dir(app_data_dir, &world_id)?;
        fs::rename(staged, dest).map_err(|e| e.to_string())?;
        let _ = crate::sync::config::clear_deleted_work(app_data_dir, &meta.id);
        Ok(meta)
    })();
    let _ = fs::remove_dir_all(&temporary);
    result
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn temp_app_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ygg-storage-test-{label}-{}-{}",
            std::process::id(),
            generate_id("t")
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_rename_save_updates_name_and_rejects_empty() {
        let dir = temp_app_dir("rename");
        let app_data = dir.to_str().unwrap();
        let meta = create_sandbox_world(
            app_data,
            "重命名测试".to_string(),
            "测试世界概况".to_string(),
            "".to_string(),
            "开场白".to_string(),
        )
        .unwrap();

        let err = rename_save(
            app_data,
            &meta.id,
            &meta.active_save_id,
            "   \n\t ".to_string(),
        )
        .expect_err("空名称应被拒绝");
        assert_eq!(err, "存档名称不能为空");

        // 新建第二存档使其成为激活存档
        let s2_json: Value = serde_json::from_str(
            &create_new_save(app_data, &meta.id, "第二存档".to_string()).unwrap(),
        )
        .unwrap();
        let s2_id = s2_json["meta"]["active_save_id"]
            .as_str()
            .unwrap()
            .to_string();

        // 重命名非激活存档（main）
        let renamed_inactive: Value = serde_json::from_str(
            &rename_save(app_data, &meta.id, "main", "  主线   分支一  ".to_string()).unwrap(),
        )
        .unwrap();
        let main_slot = renamed_inactive["saves"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["save_id"] == "main")
            .unwrap();
        assert_eq!(main_slot["name"], "主线 分支一");
        assert_eq!(renamed_inactive["meta"]["active_save_id"], s2_id);

        // 重命名当前激活存档并核对 meta.updated_at 同步
        let wdir = world_dir(app_data, &meta.id).unwrap();
        let renamed_active: Value = serde_json::from_str(
            &rename_save(app_data, &meta.id, &s2_id, "当前定稿".to_string()).unwrap(),
        )
        .unwrap();
        assert_eq!(renamed_active["save"]["name"], "当前定稿");
        let saved_s2 = read_save_data(&wdir, &s2_id).unwrap();
        let disk_meta = read_world_meta(&wdir).unwrap();
        assert_eq!(saved_s2.name, "当前定稿");
        assert_eq!(disk_meta.updated_at, saved_s2.updated_at);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_delete_save_inactive_active_and_last_reset() {
        let dir = temp_app_dir("delete");
        let app_data = dir.to_str().unwrap();
        let meta = create_sandbox_world(
            app_data,
            "删除存档测试".to_string(),
            "测试世界概况".to_string(),
            "".to_string(),
            "开场白".to_string(),
        )
        .unwrap();
        let wdir = world_dir(app_data, &meta.id).unwrap();

        // 创建第二、第三存档，并固定各存档更新时间确保 recent 排序确定
        let s2_json: Value = serde_json::from_str(
            &create_new_save(app_data, &meta.id, "第二存档".to_string()).unwrap(),
        )
        .unwrap();
        let s2_id = s2_json["meta"]["active_save_id"]
            .as_str()
            .unwrap()
            .to_string();
        let mut s2 = read_save_data(&wdir, &s2_id).unwrap();
        s2.updated_at = "2026-12-29T01:00:00Z".to_string();
        write_save_data(&wdir, &s2).unwrap();

        let s3_json: Value = serde_json::from_str(
            &create_new_save(app_data, &meta.id, "第三存档".to_string()).unwrap(),
        )
        .unwrap();
        let s3_id = s3_json["meta"]["active_save_id"]
            .as_str()
            .unwrap()
            .to_string();
        let mut s3 = read_save_data(&wdir, &s3_id).unwrap();
        s3.updated_at = "2026-12-29T02:00:00Z".to_string();
        write_save_data(&wdir, &s3).unwrap();

        let mut main_save = read_save_data(&wdir, "main").unwrap();
        main_save.updated_at = "2026-12-29T00:00:00Z".to_string();
        write_save_data(&wdir, &main_save).unwrap();

        // 1) 删除非激活存档（main）：激活存档不变且 .json/.chat.jsonl 均清理
        assert!(wdir.join("saves/main.chat.jsonl").exists());
        let after_del_inactive: Value =
            serde_json::from_str(&delete_save(app_data, &meta.id, "main").unwrap()).unwrap();
        assert_eq!(after_del_inactive["meta"]["active_save_id"], s3_id);
        assert_eq!(after_del_inactive["saves"].as_array().unwrap().len(), 2);
        assert!(!wdir.join("saves/main.json").exists());
        assert!(!wdir.join("saves/main.chat.jsonl").exists());

        // 2) 删除当前激活存档（s3）：应切换至剩余最近存档（s2）并清理 s3 的 .chat.jsonl
        record_pending_turn_target(&wdir, &s3_id, 0);
        assert!(wdir.join(format!("saves/{s3_id}.chat.jsonl")).exists());
        let after_del_active: Value =
            serde_json::from_str(&delete_save(app_data, &meta.id, &s3_id).unwrap()).unwrap();
        assert_eq!(after_del_active["meta"]["active_save_id"], s2_id);
        assert_eq!(after_del_active["save"]["name"], "第二存档");
        assert_eq!(after_del_active["saves"].as_array().unwrap().len(), 1);
        assert!(!wdir.join(format!("saves/{s3_id}.json")).exists());
        assert!(!wdir.join(format!("saves/{s3_id}.chat.jsonl")).exists());

        // 3) 删除仅存的最后一个存档（s2）：自动重置为第 0 轮「默认存档」
        let after_del_last: Value =
            serde_json::from_str(&delete_save(app_data, &meta.id, &s2_id).unwrap()).unwrap();
        let new_id = after_del_last["meta"]["active_save_id"]
            .as_str()
            .unwrap()
            .to_string();
        assert_ne!(new_id, s2_id);
        assert_eq!(after_del_last["save"]["name"], "默认存档");
        assert_eq!(after_del_last["meta"]["current_floor"], 0);
        assert_eq!(after_del_last["saves"].as_array().unwrap().len(), 1);
        assert!(!wdir.join(format!("saves/{s2_id}.json")).exists());
        assert!(!wdir.join(format!("saves/{s2_id}.chat.jsonl")).exists());
        assert!(wdir.join(format!("saves/{new_id}.json")).exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_local_bound_sync_and_no_face_plan_summary_fallback() {
        let dir = temp_app_dir("local-sync-opening");
        let app_data = dir.to_str().unwrap();
        let local_root = dir.join("harbor_world");
        fs::create_dir_all(&local_root).unwrap();
        let local_root_str = local_root.to_str().unwrap();

        crate::workspace::workspace_init_local_project_with_options(
            app_data,
            local_root_str,
            "海港纪事",
            "常年海雾弥漫的群岛港城。",
            "",
            "",
        )
        .unwrap();

        // 移除 card.yaml 并写入带概述的默认开局方案
        fs::remove_file(local_root.join("card.yaml")).unwrap();
        let plans_dir = local_root.join("worldbook/history/opening-plans");
        fs::create_dir_all(&plans_dir).unwrap();
        fs::write(
            plans_dir.join("方案甲.yaml"),
            "summary: 清晨雾散，灯塔铜钟鸣响。\nstart_time: ER0001-01-01\n",
        )
        .unwrap();

        let prepared: Value = serde_json::from_str(
            &crate::workspace::workspace_prepare_local_play_session(
                app_data,
                local_root_str,
                false,
            )
            .unwrap(),
        )
        .unwrap();
        let world_id = prepared["worldId"].as_str().unwrap().to_string();
        assert_eq!(
            prepared["session"]["save"]["floors"][0]["narration"],
            "清晨雾散，灯塔铜钟鸣响。"
        );

        // 在本地项目目录补写 card.yaml（不手动调用 reload_worldbook）
        fs::write(
            local_root.join("card.yaml"),
            "card_id: yggdrasill.local.harbor\ncard_version: 1.0.0\nname: 海港纪事\ndescription: 测试\nopening:\n  plan: 方案甲\n  start_time: ER0001-01-01\n  player:\n    mode: custom\n    profile: {}\ngreeting: 潮声拍打木栈道，第一盏铜灯亮起。\n",
        )
        .unwrap();

        // 第 0 轮 inspect_world_graph 自动同步磁盘最新 card.yaml
        let graph: Value =
            serde_json::from_str(&inspect_world_graph(app_data, &world_id).unwrap()).unwrap();
        assert_eq!(graph["defaultGreeting"], "潮声拍打木栈道，第一盏铜灯亮起。");

        // 再更新 card.yaml，create_save_with_opening 实时同步并读取最新开场白
        fs::write(
            local_root.join("card.yaml"),
            "card_id: yggdrasill.local.harbor\ncard_version: 1.0.0\nname: 海港纪事\ndescription: 测试\nopening:\n  plan: 方案甲\n  start_time: ER0001-01-01\n  player:\n    mode: custom\n    profile: {}\ngreeting: 晚潮将至，港务钟楼灯影摇曳。\n",
        )
        .unwrap();
        let created: Value = serde_json::from_str(
            &create_save_with_opening(
                app_data,
                &world_id,
                "最新开局".to_string(),
                json!({"openingMode": "preset", "planId": "方案甲"}).to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            created["save"]["floors"][0]["narration"],
            "晚潮将至，港务钟楼灯影摇曳。"
        );
        assert_eq!(
            created["save"]["chat_lines"][0]["mes"],
            "晚潮将至，港务钟楼灯影摇曳。"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_multi_plan_non_default_avoids_greeting_leak_and_falls_back() {
        let dir = temp_app_dir("multi-plan-fallback");
        let app_data = dir.to_str().unwrap();
        let local_root = dir.join("multi_plan_world");
        fs::create_dir_all(&local_root).unwrap();
        let local_root_str = local_root.to_str().unwrap();

        crate::workspace::workspace_init_local_project_with_options(
            app_data,
            local_root_str,
            "多方案测试",
            "世界概况兜底描述。",
            "",
            "方案甲专属开场白。",
        )
        .unwrap();

        let plans_dir = local_root.join("worldbook/history/opening-plans");
        fs::create_dir_all(&plans_dir).unwrap();
        fs::write(
            plans_dir.join("方案甲.yaml"),
            "summary: 方案甲概述。\nstart_time: ER0001-01-01\n",
        )
        .unwrap();
        fs::write(
            plans_dir.join("方案乙.yaml"),
            "summary: 方案乙独有概述。\nstart_time: ER0001-02-01\n",
        )
        .unwrap();
        fs::write(
            local_root.join("card.yaml"),
            "card_id: yggdrasill.local.multi\ncard_version: 1.0.0\nname: 多方案测试\ndescription: 测试\nopening:\n  plan: 方案甲\n  start_time: ER0001-01-01\n  player:\n    mode: custom\n    profile: {}\ngreeting: 方案甲专属开场白。\n",
        )
        .unwrap();

        let prepared: Value = serde_json::from_str(
            &crate::workspace::workspace_prepare_local_play_session(
                app_data,
                local_root_str,
                false,
            )
            .unwrap(),
        )
        .unwrap();
        let world_id = prepared["worldId"].as_str().unwrap().to_string();

        let graph: Value =
            serde_json::from_str(&inspect_world_graph(app_data, &world_id).unwrap()).unwrap();
        assert_eq!(graph["defaultGreeting"], "方案甲专属开场白。");
        let plans = graph["openingPlans"].as_array().unwrap();
        let plan_a = plans.iter().find(|p| p["id"] == "方案甲").unwrap();
        let plan_b = plans.iter().find(|p| p["id"] == "方案乙").unwrap();
        assert_eq!(plan_a["greeting"], "方案甲专属开场白。");
        assert_eq!(plan_b["greeting"], "");

        // 选中未配 按方案 开场白的非默认方案 方案乙：不串用 方案甲 顶层开场白，回退 方案乙 概述
        let save_b: Value = serde_json::from_str(
            &create_save_with_opening(
                app_data,
                &world_id,
                "乙线".to_string(),
                json!({"openingMode": "preset", "planId": "方案乙"}).to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(save_b["save"]["floors"][0]["narration"], "方案乙独有概述。");

        // 无 卡面.yaml 且无开局方案时，自动回退 世界书/世界概况/* 首个非空文本字段值
        let bare_root = dir.join("bare_world");
        fs::create_dir_all(&bare_root).unwrap();
        let bare_root_str = bare_root.to_str().unwrap();
        crate::workspace::workspace_init_local_project_with_options(
            app_data,
            bare_root_str,
            "纯概况测试",
            "世界概况兜底描述。",
            "",
            "",
        )
        .unwrap();
        fs::remove_file(bare_root.join("card.yaml")).unwrap();
        let bare_prepared: Value = serde_json::from_str(
            &crate::workspace::workspace_prepare_local_play_session(app_data, bare_root_str, false)
                .unwrap(),
        )
        .unwrap();
        assert_eq!(
            bare_prepared["session"]["save"]["floors"][0]["narration"],
            "世界概况兜底描述。"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_ai_opening_mode_and_custom_greeting_commit_floor0() {
        let dir = temp_app_dir("ai-opening-commit");
        let app_data = dir.to_str().unwrap();
        let meta = create_sandbox_world(
            app_data,
            "开场白生成测试".to_string(),
            "雨夜孤城，灯影摇曳。".to_string(),
            "".to_string(),
            "默认预设开场白。".to_string(),
        )
        .unwrap();

        // 1) custom 模式空文本应报错
        assert!(create_save_with_opening(
            app_data,
            &meta.id,
            "空自定".to_string(),
            json!({"openingMode": "custom", "openingGreeting": "   "}).to_string(),
        )
        .is_err());

        // 2) custom 模式非空写入 floor 0 与 chat_lines
        let custom_save: Value = serde_json::from_str(
            &create_save_with_opening(
                app_data,
                &meta.id,
                "自定线".to_string(),
                json!({
                    "openingMode": "custom",
                    "openingGreeting": "  雪夜城门半掩，火把映红青砖。  "
                })
                .to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            custom_save["save"]["floors"][0]["narration"],
            "雪夜城门半掩，火把映红青砖。"
        );
        assert_eq!(
            custom_save["save"]["chat_lines"][0]["mes"],
            "雪夜城门半掩，火把映红青砖。"
        );

        // 3) ai 模式置空第 0 轮后，经 prepare_opening_prompt + commit_opening_narration 原位落盘
        let ai_save: Value = serde_json::from_str(
            &create_save_with_opening(
                app_data,
                &meta.id,
                "生成线".to_string(),
                json!({
                    "openingMode": "ai",
                    "playerMode": "custom",
                    "customProfile": {"name": "旅人", "bio": "海边抄录员"}
                })
                .to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(ai_save["save"]["floors"][0]["narration"], "");
        assert_eq!(ai_save["save"]["chat_lines"].as_array().unwrap().len(), 0);
        assert_eq!(ai_save["meta"]["current_floor"], 0);

        let prompt: Value = serde_json::from_str(
            &prepare_opening_prompt(app_data, &meta.id, "从雨夜入城写起".to_string()).unwrap(),
        )
        .unwrap();
        assert!(!prompt["system"].as_str().unwrap().trim().is_empty());
        let user_text = prompt["user"].as_str().unwrap();
        assert!(user_text.contains("旅人"));
        assert!(user_text.contains("海边抄录员"));
        assert!(user_text.contains("从雨夜入城写起"));

        let committed: Value = serde_json::from_str(
            &commit_opening_narration(
                app_data,
                &meta.id,
                "  细雨斜打城门石额，提灯人低声呼喝。  ".to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(committed["meta"]["current_floor"], 0);
        assert_eq!(committed["save"]["session"]["currentFloor"], 0);
        assert_eq!(committed["save"]["floors"].as_array().unwrap().len(), 1);
        assert_eq!(
            committed["save"]["floors"][0]["narration"],
            "细雨斜打城门石额，提灯人低声呼喝。"
        );
        let chat_lines = committed["save"]["chat_lines"].as_array().unwrap();
        assert_eq!(chat_lines.len(), 1);
        assert_eq!(chat_lines[0]["is_user"], false);
        assert_eq!(chat_lines[0]["floor"], 0);
        assert_eq!(chat_lines[0]["mes"], "细雨斜打城门石额，提灯人低声呼喝。");

        let _ = fs::remove_dir_all(&dir);
    }
}
