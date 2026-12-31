use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use base64::engine::general_purpose::STANDARD as B64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::engine;
use crate::package::{extract_png_card_json, generate_default_cover_png, ExportPackageResult};
use crate::storage::{
    self, engine_files_subset, record_recent_local_project, validate_rel_path, world_dir,
    RecentLocalProject,
};

pub mod schema;

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
const JPEG_MAGIC: &[u8; 3] = &[0xFF, 0xD8, 0xFF];
pub(crate) const MAX_BASEMAP_BINARY_BYTES: u64 = 16 * 1024 * 1024;
pub(crate) const MAX_BASEMAP_SVG_BYTES: usize = 2 * 1024 * 1024;
pub(crate) const SOURCE_MATERIALS_READONLY_ERR: &str = schema::REFERENCE_READONLY_ERR;
const MAX_SOURCE_PREVIEW_TRIGGER_BYTES: u64 = 512 * 1024;
const MAX_SOURCE_PREVIEW_BYTES: usize = 256 * 1024;
const SOURCE_PREVIEW_TRUNCATED_NOTICE: &str =
    "\n\n[文件较大，界面仅预览前 256 KB；AI 助手可通过分页读取完整原文]";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceFileNode {
    pub path: String,
    pub name: String,
    pub section: String,
    pub is_dir: bool,
    pub size: u64,
    pub fingerprint: String,
}

/// 检测是否为 Windows 保留设备名（忽略扩展名与大小写，如 `CON`、`NUL.txt`、`COM1`、`LPT9.md`）。
pub fn is_windows_reserved_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).trim();
    if stem.is_empty() {
        return false;
    }
    let upper = stem.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

/// 按 `/` 或 `\` 逐段拼接相对路径，避免 Windows `\\?\` verbatim 根路径上直接 `.join("a/b")` 触发 `ERROR_INVALID_NAME`。
pub fn join_rel_path(root: &Path, rel: &str) -> PathBuf {
    let mut out = root.to_path_buf();
    for seg in rel.split(['/', '\\']) {
        if !seg.is_empty() {
            out.push(seg);
        }
    }
    out
}

/// 剥离 Windows `fs::canonicalize` 产出的 verbatim 扩展前缀：
/// - `\\?\C:\...` -> `C:\...`
/// - `\\?\UNC\server\share\...` -> `\\server\share\...`
///
/// 其余路径（含 Linux/macOS 路径与 `\\?\Volume{...}` 设备路径）原样返回。
pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let Some(raw) = path.to_str() else {
        return path.to_path_buf();
    };
    if raw.len() > 8 && raw[..8].eq_ignore_ascii_case(r"\\?\UNC\") {
        let rest = &raw[8..];
        if !rest.is_empty() && !rest.starts_with('\\') {
            return PathBuf::from(format!(r"\\{rest}"));
        }
    }
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        let bytes = rest.as_bytes();
        if bytes.len() >= 2
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && (bytes.len() == 2 || bytes[2] == b'\\' || bytes[2] == b'/')
        {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

pub(crate) fn atomic_write_path_with_mode(
    target: &Path,
    bytes: &[u8],
    private_mode: bool,
) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
        }
    }
    let file_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_name = format!(".{file_name}.ygg-tmp-{pid}-{seq}");
    let tmp_path = match target.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent.join(tmp_name),
        _ => PathBuf::from(tmp_name),
    };

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    if private_mode {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    #[cfg(not(unix))]
    let _ = private_mode;

    let mut f = opts
        .open(&tmp_path)
        .map_err(|e| format!("创建原子临时文件失败：{e}"))?;
    let write_res: Result<(), String> = (|| {
        f.write_all(bytes)
            .map_err(|e| format!("写入临时文件失败：{e}"))?;
        f.sync_all().map_err(|e| format!("刷新磁盘缓冲失败：{e}"))?;
        drop(f);
        fs::rename(&tmp_path, target).map_err(|e| format!("原子替换目标文件失败：{e}"))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(())
}

/// 校验相对路径是否位于桌面 IDE 受管范围内（英文规范路径及兼容旧中文路径）。
pub(crate) fn ensure_managed_rel_path(
    rel_path: &str,
    allow_author_notes: bool,
) -> Result<String, String> {
    let norm = validate_rel_path(rel_path)?;
    let is_managed = schema::is_card_file(&norm)
        || norm == schema::FILE_CONFIG
        || norm == schema::FILE_AGENTS
        || schema::is_worldbook_path(&norm)
        || schema::is_appearance_path(&norm)
        || schema::is_novel_path(&norm)
        || schema::is_maps_path(&norm)
        || schema::is_guidelines_path(&norm)
        || (allow_author_notes && schema::is_author_path(&norm));
    if !is_managed {
        return Err(format!(
            "路径不在受管项目范围内（仅允许 worldbook/、card.yaml、appearance/、yggdrasill.yaml、AGENTS.md、novel/、maps/、guidelines/ 及对应旧中文别名）：{norm}"
        ));
    }
    Ok(norm)
}

/// 校验相对路径是否位于可读范围内（在受管范围基础上按需放行 `author/`/`作者资料/` 与只读 `reference/`/`来源资料/`）。
pub(crate) fn ensure_readable_rel_path(
    rel_path: &str,
    allow_author_notes: bool,
    allow_source_materials: bool,
) -> Result<String, String> {
    let norm = validate_rel_path(rel_path)?;
    if allow_source_materials && schema::is_reference_path(&norm) {
        return Ok(norm);
    }
    ensure_managed_rel_path(&norm, allow_author_notes)
}

fn reject_source_materials_write(rel_path: &str) -> Result<(), String> {
    if let Ok(norm) = validate_rel_path(rel_path) {
        if schema::is_reference_path(&norm) {
            return Err(SOURCE_MATERIALS_READONLY_ERR.to_string());
        }
    }
    Ok(())
}

/// 解析并规范化本地项目根目录：支持传入项目根（含 `worldbook/` 或 `世界书/`）或直接传入世界书目录。
pub fn resolve_project_root(raw_path: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("项目目录路径不能为空".to_string());
    }
    let path = Path::new(trimmed);
    if !path.exists() {
        return Err(format!("目录不存在：{trimmed}"));
    }
    if !path.is_dir() {
        return Err(format!("目标不是目录：{trimmed}"));
    }
    let canonical = fs::canonicalize(path).map_err(|e| format!("无法规范化目录路径：{e}"))?;
    let base_name = canonical.file_name().and_then(|s| s.to_str()).unwrap_or("");
    if schema::is_worldbook_dir_name(base_name) {
        if let Some(parent) = canonical.parent() {
            if parent.is_dir() {
                return fs::canonicalize(parent)
                    .map_err(|e| format!("无法规范化上级项目根目录：{e}"));
            }
        }
    }
    Ok(canonical)
}

/// 严格校验目标路径在 `canonical_root` 边界内，禁止 `..`、绝对路径注入与任何指向根外/中间节点的符号链接。
fn resolve_safe_target(canonical_root: &Path, rel_path: &str) -> Result<(String, PathBuf), String> {
    resolve_managed_target(canonical_root, rel_path, false)
}

pub(crate) fn resolve_managed_target(
    canonical_root: &Path,
    rel_path: &str,
    allow_author_notes: bool,
) -> Result<(String, PathBuf), String> {
    let norm = ensure_managed_rel_path(rel_path, allow_author_notes)?;
    let target = resolve_contained_target(canonical_root, &norm)?;
    Ok((norm, target))
}

pub(crate) fn resolve_readable_target(
    canonical_root: &Path,
    rel_path: &str,
    allow_author_notes: bool,
    allow_source_materials: bool,
) -> Result<(String, PathBuf), String> {
    let norm = ensure_readable_rel_path(rel_path, allow_author_notes, allow_source_materials)?;
    let target = resolve_contained_target(canonical_root, &norm)?;
    Ok((norm, target))
}

pub(crate) fn resolve_contained_target(
    canonical_root: &Path,
    rel_path: &str,
) -> Result<PathBuf, String> {
    let norm = validate_rel_path(rel_path)?;
    let mut current = canonical_root.to_path_buf();

    for seg in norm.split('/') {
        if seg.eq_ignore_ascii_case(".git")
            || (cfg!(windows) && (seg.contains(':') || seg.ends_with(['.', ' '])))
        {
            return Err(format!("安全拦截：非法路径段 {rel_path}"));
        }
        current.push(seg);
        match fs::symlink_metadata(&current) {
            Ok(meta) if meta.is_symlink() => {
                return Err(format!("安全拦截：禁止跟随符号链接 {norm}"))
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(format!("安全拦截：无法检查路径 {norm}：{err}")),
        }
    }

    // 二次校验：对已存在目标或最深存在祖先做 canonicalize 前缀比对
    let mut probe = current.as_path();
    while !probe.exists() {
        match probe.parent() {
            Some(p) => probe = p,
            None => return Err(format!("安全拦截：无法定位合法祖先目录 {norm}")),
        }
    }
    let canonical_probe =
        fs::canonicalize(probe).map_err(|e| format!("安全拦截：路径规范化失败 {norm}：{e}"))?;
    if !canonical_probe.starts_with(canonical_root) {
        return Err(format!("安全拦截：路径越界离开项目根目录 {norm}"));
    }
    if current
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(format!("安全拦截：禁止相对父路径穿越 {norm}"));
    }

    Ok(current)
}

pub(crate) fn sha256_bytes_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

fn fingerprint_for_bytes(bytes: &[u8]) -> String {
    format!("{}:{}", bytes.len(), sha256_bytes_hex(bytes))
}

fn atomic_write_bytes(
    canonical_root: &Path,
    rel_path: &str,
    bytes: &[u8],
) -> Result<(String, PathBuf, String), String> {
    atomic_write_managed_bytes(canonical_root, rel_path, bytes, false)
}

fn atomic_write_managed_bytes(
    canonical_root: &Path,
    rel_path: &str,
    bytes: &[u8],
    allow_author_notes: bool,
) -> Result<(String, PathBuf, String), String> {
    let (norm, target) = resolve_managed_target(canonical_root, rel_path, allow_author_notes)?;
    atomic_write_contained(canonical_root, &norm, bytes)?;
    Ok((norm, target, fingerprint_for_bytes(bytes)))
}

pub(crate) fn atomic_write_contained(
    canonical_root: &Path,
    norm: &str,
    bytes: &[u8],
) -> Result<(), String> {
    let target = resolve_contained_target(canonical_root, norm)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败 {norm}：{e}"))?;
        // 确保新建父目录链均无符号链接逃逸
        let canonical_parent =
            fs::canonicalize(parent).map_err(|e| format!("规范化父目录失败 {norm}：{e}"))?;
        if !canonical_parent.starts_with(canonical_root) {
            return Err(format!("安全拦截：父目录越界 {norm}"));
        }
    }

    let file_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_name = format!(".{file_name}.ygg-tmp-{pid}-{seq}");
    let tmp_path = target.parent().unwrap_or(canonical_root).join(tmp_name);

    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp_path)
        .map_err(|e| format!("创建原子临时文件失败 {norm}：{e}"))?;
    let write_res: Result<(), String> = (|| {
        f.write_all(bytes)
            .map_err(|e| format!("写入临时文件失败 {norm}：{e}"))?;
        f.sync_all()
            .map_err(|e| format!("刷新磁盘缓冲失败 {norm}：{e}"))?;
        drop(f);
        resolve_contained_target(canonical_root, norm)?;
        fs::rename(&tmp_path, &target).map_err(|e| format!("原子替换目标文件失败 {norm}：{e}"))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(())
}

fn section_for_rel(rel: &str) -> String {
    schema::section_for_rel(rel).to_string()
}

fn valid_utf8_prefix(bytes: &[u8]) -> Option<&str> {
    match std::str::from_utf8(bytes) {
        Ok(s) => Some(s),
        Err(e) if e.error_len().is_none() => std::str::from_utf8(&bytes[..e.valid_up_to()]).ok(),
        Err(_) => None,
    }
}

fn read_source_preview_and_fingerprint(
    path: &Path,
    rel: &str,
    meta_len: u64,
) -> Result<(Option<String>, u64, String, bool), String> {
    if meta_len > MAX_SOURCE_PREVIEW_TRIGGER_BYTES {
        let mut file = File::open(path).map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        let mut prefix = Vec::with_capacity(MAX_SOURCE_PREVIEW_BYTES);
        let mut total_bytes: u64 = 0;
        loop {
            let n = file
                .read(&mut buf)
                .map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
            if n == 0 {
                break;
            }
            let chunk = &buf[..n];
            hasher.update(chunk);
            if prefix.len() < MAX_SOURCE_PREVIEW_BYTES {
                let take = (MAX_SOURCE_PREVIEW_BYTES - prefix.len()).min(n);
                prefix.extend_from_slice(&chunk[..take]);
            }
            total_bytes = total_bytes.saturating_add(n as u64);
        }
        let digest = hasher.finalize();
        let mut hex = String::with_capacity(digest.len() * 2);
        for b in digest {
            use std::fmt::Write;
            let _ = write!(&mut hex, "{b:02x}");
        }
        let fp = format!("{total_bytes}:{hex}");
        let preview =
            valid_utf8_prefix(&prefix).map(|s| format!("{s}{SOURCE_PREVIEW_TRUNCATED_NOTICE}"));
        Ok((preview, total_bytes, fp, true))
    } else {
        let bytes = fs::read(path).map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
        let fp = fingerprint_for_bytes(&bytes);
        let size = bytes.len() as u64;
        let text = String::from_utf8(bytes).ok();
        Ok((text, size, fp, false))
    }
}

struct ManagedSnapshot {
    nodes: Vec<WorkspaceFileNode>,
    text_files: BTreeMap<String, String>,
    raw_files: BTreeMap<String, Vec<u8>>,
    fingerprints: BTreeMap<String, String>,
}

fn scan_managed_workspace(canonical_root: &Path) -> Result<ManagedSnapshot, String> {
    schema::check_top_slot_conflicts(canonical_root)?;
    let mut nodes = Vec::new();
    let mut text_files = BTreeMap::new();
    let mut raw_files = BTreeMap::new();
    let mut fingerprints = BTreeMap::new();

    fn walk_dir(
        canonical_root: &Path,
        current_dir: &Path,
        nodes: &mut Vec<WorkspaceFileNode>,
        text_files: &mut BTreeMap<String, String>,
        raw_files: &mut BTreeMap<String, Vec<u8>>,
        fingerprints: &mut BTreeMap<String, String>,
    ) -> Result<(), String> {
        if !current_dir.exists() {
            return Ok(());
        }
        let meta =
            fs::symlink_metadata(current_dir).map_err(|e| format!("读取目录元数据失败：{e}"))?;
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return Ok(());
        }
        let mut entries: Vec<_> = fs::read_dir(current_dir)
            .map_err(|e| format!("读取目录失败：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("遍历目录项失败：{e}"))?;
        entries.sort_by_key(|e| e.file_name());

        for entry in entries {
            let name = entry.file_name();
            let name_str = name.to_string_lossy().to_string();
            if name_str.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let item_meta =
                fs::symlink_metadata(&path).map_err(|e| format!("读取文件元数据失败：{e}"))?;
            if item_meta.file_type().is_symlink() {
                continue;
            }
            let rel = path
                .strip_prefix(canonical_root)
                .map_err(|e| format!("计算相对路径失败：{e}"))?
                .to_string_lossy()
                .replace('\\', "/");

            if item_meta.is_dir() {
                nodes.push(WorkspaceFileNode {
                    path: rel.clone(),
                    name: name_str,
                    section: section_for_rel(&format!("{rel}/")),
                    is_dir: true,
                    size: 0,
                    fingerprint: String::new(),
                });
                walk_dir(
                    canonical_root,
                    &path,
                    nodes,
                    text_files,
                    raw_files,
                    fingerprints,
                )?;
            } else if item_meta.is_file() {
                if schema::is_reference_path(&rel) {
                    let (preview, size, fp, _) =
                        read_source_preview_and_fingerprint(&path, &rel, item_meta.len())?;
                    if let Some(text) = preview {
                        text_files.insert(rel.clone(), text);
                    }
                    // reference/ (来源资料/) 不写入 raw_files，避免大文件膨胀及备份/导出泄露
                    fingerprints.insert(rel.clone(), fp.clone());
                    nodes.push(WorkspaceFileNode {
                        path: rel.clone(),
                        name: name_str,
                        section: section_for_rel(&rel),
                        is_dir: false,
                        size,
                        fingerprint: fp,
                    });
                } else {
                    let bytes = fs::read(&path).map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
                    let fp = fingerprint_for_bytes(&bytes);
                    let size = bytes.len() as u64;
                    if let Ok(text) = String::from_utf8(bytes.clone()) {
                        text_files.insert(rel.clone(), text);
                    }
                    raw_files.insert(rel.clone(), bytes);
                    fingerprints.insert(rel.clone(), fp.clone());
                    nodes.push(WorkspaceFileNode {
                        path: rel.clone(),
                        name: name_str,
                        section: section_for_rel(&rel),
                        is_dir: false,
                        size,
                        fingerprint: fp,
                    });
                }
            }
        }
        Ok(())
    }

    // 1. 顶层受管单文件
    for single in schema::ALL_TOP_FILES {
        let p = canonical_root.join(single);
        if let Ok(meta) = fs::symlink_metadata(&p) {
            if !meta.file_type().is_symlink() && meta.is_file() {
                let bytes = fs::read(&p).map_err(|e| format!("读取 {single} 失败：{e}"))?;
                let fp = fingerprint_for_bytes(&bytes);
                let size = bytes.len() as u64;
                if let Ok(text) = String::from_utf8(bytes.clone()) {
                    text_files.insert((*single).to_string(), text);
                }
                raw_files.insert((*single).to_string(), bytes);
                fingerprints.insert((*single).to_string(), fp.clone());
                nodes.push(WorkspaceFileNode {
                    path: (*single).to_string(),
                    name: (*single).to_string(),
                    section: section_for_rel(single),
                    is_dir: false,
                    size,
                    fingerprint: fp,
                });
            }
        }
    }

    // 2. 受管目录（含 author/作者资料 与只读 reference/来源资料）
    for dir_name in schema::ALL_TOP_DIRS {
        let p = canonical_root.join(dir_name);
        if let Ok(meta) = fs::symlink_metadata(&p) {
            if !meta.file_type().is_symlink() && meta.is_dir() {
                walk_dir(
                    canonical_root,
                    &p,
                    &mut nodes,
                    &mut text_files,
                    &mut raw_files,
                    &mut fingerprints,
                )?;
            }
        }
    }

    nodes.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(ManagedSnapshot {
        nodes,
        text_files,
        raw_files,
        fingerprints,
    })
}

fn infer_project_title(canonical_root: &Path, text_files: &BTreeMap<String, String>) -> String {
    if let (Some(title), _) = schema::card_face_title_and_desc(text_files) {
        return title;
    }
    canonical_root
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Untitled Project")
        .to_string()
}

fn open_workspace_dir(
    app_data_dir: &str,
    root_path: &str,
    record_recent: bool,
) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let snapshot = scan_managed_workspace(&canonical_root)?;
    let title = infer_project_title(&canonical_root, &snapshot.text_files);
    let root_str = strip_windows_verbatim_prefix(&canonical_root)
        .to_string_lossy()
        .to_string();
    let file_count = snapshot.fingerprints.len() as u32;

    let recent: Vec<RecentLocalProject> = if !app_data_dir.trim().is_empty() {
        if record_recent {
            record_recent_local_project(app_data_dir, &root_str, &title, file_count)
                .unwrap_or_default()
        } else {
            storage::load_settings(app_data_dir)
                .map(|s| s.recent_local_projects)
                .unwrap_or_default()
        }
    } else {
        Vec::new()
    };

    let payload = json!({
        "ok": true,
        "rootPath": root_str,
        "title": title,
        "fileCount": file_count,
        "nodes": snapshot.nodes,
        "files": snapshot.text_files,
        "fingerprints": snapshot.fingerprints,
        "recentProjects": recent,
    });
    serde_json::to_string(&payload).map_err(|e| format!("序列化本地工作区失败：{e}"))
}

/// 打开任意本地世界树项目目录（或直接打开 `世界书/`），扫描受管文件并记入 `recent_local_projects`。
pub fn workspace_open_local(app_data_dir: &str, root_path: &str) -> Result<String, String> {
    open_workspace_dir(app_data_dir, root_path, true)
}

/// 打开现有书架世界（`worlds/<world_id>/files`）作为桌面 IDE 工作区（不污染 `recent_local_projects`）。
pub fn workspace_open_sandbox_world(app_data_dir: &str, world_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let files_dir = wdir.join("files");
    if !files_dir.is_dir() {
        return Err(format!("世界目录不存在：{world_id}"));
    }
    open_workspace_dir(app_data_dir, &files_dir.to_string_lossy(), false)
}

fn yaml_scalar(raw: &str) -> String {
    let cleaned = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    serde_json::to_string(&cleaned).unwrap_or_else(|_| "\"\"".to_string())
}

pub(crate) const DEFAULT_EVENT_TYPES_EN: &str = "\
main_types: [world, relationship, personal]
world_event: world
tags: [combat, training, travel, trade, family, disaster]
outcomes:
  relationship_change: [relationship, affinity]
  ability_change: [equipment]
  identity_change: [identity, position, profile_transition]
  knowledge_change: [knowledge]
  plot_condition_change: [plot_flags]
";

pub(crate) const DEFAULT_SESSION_VARS_EN: &str = "\
vocab:
  relationship_stage: [stranger, acquaintance, friendly, trusted, estranged]
  equipment_state: [intact, damaged, destroyed]
character:
  relationship: {map: {key: {ref: character_group}, value: {values: vocab.relationship_stage}}}
  affinity: {map: {key: {ref: character_group}, value: {number: [-100, 100]}}}
  identity: {set: {shape: text}}
  position: {map: {key: {ref: factions}, value: {shape: text}}}
  knowledge: {set: {shape: text}}
world: {}
";

pub(crate) const DEFAULT_CALENDAR_EN: &str = "\
prefix: \"ER\"
year_digits: 4
months: 12
days_per_month: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
format: iso
";

pub(crate) const DEFAULT_START_TIME_EN: &str = "ER0001-01-01";

pub(crate) const DEFAULT_LIBRARIES_EN: &str = "\
locations:
  organization: hierarchy
  allowed_parents:
    region: []
    town: [region]
    landmark: [town]
  fields:
    type:
      required: true
      values: [region, town, landmark]
    summary:
      required: true
      shape: text
factions:
  organization: category
  levels: [type]
  fields:
    type:
      values: [office, guild, order]
    summary:
      shape: text
equipment:
  organization: category
  levels: [type]
  fields:
    type:
      values: [item, weapon, attire]
    summary:
      shape: text
";

/// Build the canonical English scaffold file map for a new project/world.
pub(crate) fn build_canonical_english_project_files(
    card_id: &str,
    title: &str,
    premise: &str,
    protagonist: &str,
    opening_greeting: &str,
) -> BTreeMap<String, String> {
    let clean_premise = premise.trim();
    let clean_title = if !title.trim().is_empty() {
        title.trim().to_string()
    } else if !clean_premise.is_empty() {
        clean_premise.chars().take(16).collect()
    } else {
        "New World".to_string()
    };

    let world_bg_text = if clean_premise.is_empty() {
        format!("World background for \"{clean_title}\" is waiting to be filled in.")
    } else {
        clean_premise.to_string()
    };
    let face_desc_text = if clean_premise.is_empty() {
        format!("You are the narrator of \"{clean_title}\", advancing the story through events and character actions.")
    } else {
        clean_premise.to_string()
    };
    let face_opening_text = if opening_greeting.trim().is_empty() {
        if clean_premise.is_empty() {
            format!("Welcome to \"{clean_title}\".")
        } else {
            format!("Welcome to \"{clean_title}\". {clean_premise}")
        }
    } else {
        opening_greeting.trim().to_string()
    };
    let player_yaml = if protagonist.is_empty() {
        "    mode: custom\n    profile: {}".to_string()
    } else {
        format!(
            "    mode: roleplay\n    roleplay_group: {}",
            storage::yaml_inline(protagonist)
        )
    };

    let mut files = BTreeMap::new();
    if !protagonist.is_empty() {
        let dir = format!("worldbook/characters/{protagonist}");
        let profile_id = format!("{protagonist}-initial");
        let profile = storage::yaml_inline(&profile_id);
        let name = storage::yaml_inline(protagonist);
        files.insert(
            format!("{dir}/group.yaml"),
            format!(
                "display_name: {name}\npack: main\ncategory: protagonist\nenabled_by_default: true\ninit_mode: on_appearance\nprofiles:\n  - profile_id: {profile}\n    default: true\n"
            ),
        );
        files.insert(
            format!("{dir}/basic-info.txt"),
            format!(
                "name: {name}\ngender: unknown\nspecies: human\norigin: Origin yet to be revealed.\nappearance:\n  build: Ordinary build.\nabilities:\n  traits: []\n  skill_notes: []\n"
            ),
        );
        files.insert(
            format!("{dir}/profiles/{profile_id}/persona.txt"),
            format!(
                "core_identity: [{name}]\nprinciples:\n  - Act according to current circumstances and self-interest.\n  - Respond to others based on actual interactions.\nvalues: [personal safety, immediate goal]\nspeech:\n  self_and_address: Use natural self-reference and forms of address.\ngeneral_reactions:\n  - When probed by a stranger: Observe cautiously.\n  - When surprised by a sudden shift: Steady the situation before deciding.\ntaboos: [Do not assert unknown facts ahead of time.]\n"
            ),
        );
    }

    files.insert(
        "worldbook/settings/calendar.yaml".to_string(),
        DEFAULT_CALENDAR_EN.to_string(),
    );
    files.insert(
        "worldbook/settings/event-types.yaml".to_string(),
        DEFAULT_EVENT_TYPES_EN.to_string(),
    );
    files.insert(
        "worldbook/settings/session-vars.yaml".to_string(),
        DEFAULT_SESSION_VARS_EN.to_string(),
    );
    files.insert(
        "worldbook/settings/character-types.yaml".to_string(),
        "packs: [main]\ncategories: [protagonist, major, supporting]\n".to_string(),
    );
    files.insert(
        "worldbook/settings/libraries.yaml".to_string(),
        DEFAULT_LIBRARIES_EN.to_string(),
    );
    files.insert(
        "worldbook/locations/locations.txt".to_string(),
        format!(
            "summary: {}\n",
            yaml_scalar(&format!(
                "Regions, towns, and landmarks of \"{clean_title}\"."
            ))
        ),
    );
    files.insert(
        "worldbook/factions/factions.txt".to_string(),
        format!(
            "summary: {}\n",
            yaml_scalar(&format!(
                "Offices, guilds, and orders across \"{clean_title}\"."
            ))
        ),
    );
    files.insert(
        "worldbook/equipment/equipment.txt".to_string(),
        format!(
            "summary: {}\n",
            yaml_scalar(&format!(
                "Everyday gear and notable items in \"{clean_title}\"."
            ))
        ),
    );
    files.insert(
        "worldbook/overview/overview.txt".to_string(),
        format!("background: {}\n", yaml_scalar(&world_bg_text)),
    );
    files.insert(
        "worldbook/roleplay-rules/roleplay-rules.txt".to_string(),
        "tone: Keep prose restrained and grounded, focusing on action and concrete detail.\n"
            .to_string(),
    );
    files.insert(
        "card.yaml".to_string(),
        format!(
            "card_id: {card_id}\ncard_version: 1.0.0\nname: {}\ndescription: {}\nopening:\n  start_time: {DEFAULT_START_TIME_EN}\n  player:\n{player_yaml}\ngreeting: {}\n",
            yaml_scalar(&clean_title),
            yaml_scalar(&face_desc_text),
            yaml_scalar(&face_opening_text),
        ),
    );
    files
}

/// 在指定空目录初始化 0 错误最小规范世界树项目并打开。
pub fn workspace_init_local_project(
    app_data_dir: &str,
    root_path: &str,
    title: &str,
) -> Result<String, String> {
    workspace_init_local_project_with_options(app_data_dir, root_path, title, "", "", "")
}

/// 在指定目录按统一作品表单（名称、世界背景、主角、开场白）初始化 0 错误规范英文世界树项目并打开。
pub fn workspace_init_local_project_with_options(
    app_data_dir: &str,
    root_path: &str,
    title: &str,
    premise: &str,
    protagonist_name: &str,
    opening_greeting: &str,
) -> Result<String, String> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err("新建项目目录路径不能为空".to_string());
    }
    let protagonist = storage::validate_worldbook_role_id(protagonist_name)?;
    let root = Path::new(trimmed);
    fs::create_dir_all(root).map_err(|e| format!("创建项目目录失败：{e}"))?;
    let canonical_root = fs::canonicalize(root).map_err(|e| format!("规范化项目目录失败：{e}"))?;
    schema::check_top_slot_conflicts(&canonical_root)?;

    let clean_premise = premise.trim();
    let clean_title = if !title.trim().is_empty() {
        title.trim().to_string()
    } else if !clean_premise.is_empty() {
        clean_premise.chars().take(16).collect()
    } else {
        canonical_root
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("New World")
            .to_string()
    };

    for sub in [
        "worldbook/settings",
        "worldbook/characters",
        "worldbook/history",
        "worldbook/history/events",
        "worldbook/history/arcs",
        "worldbook/history/worldlines",
        "worldbook/history/opening-plans",
        "worldbook/overview",
        "worldbook/roleplay-rules",
        "worldbook/locations",
        "worldbook/factions",
        "worldbook/equipment",
    ] {
        fs::create_dir_all(join_rel_path(&canonical_root, sub))
            .map_err(|e| format!("创建标准目录失败 {sub}：{e}"))?;
    }

    let initial_files = build_canonical_english_project_files(
        "yggdrasill.local.project",
        &clean_title,
        clean_premise,
        &protagonist,
        opening_greeting,
    );

    for (rel, content) in initial_files {
        let target = join_rel_path(&canonical_root, &rel);
        if !target.exists() {
            atomic_write_bytes(&canonical_root, &rel, content.as_bytes())?;
        }
    }

    workspace_open_local(app_data_dir, &canonical_root.to_string_lossy())
}

pub fn workspace_read_file(root_path: &str, rel_path: &str) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let (norm, target) = resolve_readable_target(&canonical_root, rel_path, true, true)?;
    if !target.is_file() {
        return Err(format!("文件不存在：{norm}"));
    }
    if schema::is_reference_path(&norm) {
        let meta =
            fs::symlink_metadata(&target).map_err(|e| format!("读取文件元数据失败 {norm}：{e}"))?;
        let (preview, size, fp, truncated) =
            read_source_preview_and_fingerprint(&target, &norm, meta.len())?;
        let content = preview.ok_or_else(|| format!("文件不是有效 UTF-8 文本 {norm}"))?;
        return serde_json::to_string(&json!({
            "ok": true,
            "path": norm,
            "content": content,
            "bytes": size,
            "fingerprint": fp,
            "truncated": truncated,
        }))
        .map_err(|e| format!("序列化文件内容失败：{e}"));
    }
    let bytes = fs::read(&target).map_err(|e| format!("读取文件失败 {norm}：{e}"))?;
    let content = String::from_utf8(bytes.clone())
        .map_err(|e| format!("文件不是有效 UTF-8 文本 {norm}：{e}"))?;
    let fp = fingerprint_for_bytes(&bytes);
    serde_json::to_string(&json!({
        "ok": true,
        "path": norm,
        "content": content,
        "bytes": bytes.len(),
        "fingerprint": fp,
    }))
    .map_err(|e| format!("序列化文件内容失败：{e}"))
}

/// 校验底图目标路径：强制位于 `maps/` 或 `地图/` 下，拒绝绝对路径、反斜杠、空字节、`..`、隐藏点段、Windows 保留设备名及非法后缀。
pub(crate) fn validate_basemap_target_rel(
    raw_rel: &str,
) -> Result<(String, String, String), String> {
    let trimmed = raw_rel.trim();
    if trimmed.is_empty()
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed.starts_with('/')
    {
        return Err(format!("安全拦截：非法底图目标路径 {raw_rel}"));
    }
    let norm = validate_rel_path(trimmed)?;
    let Some(map_file) = schema::strip_slot_prefix(&norm, schema::DIR_MAPS_EN, schema::DIR_MAPS_ZH)
    else {
        return Err(format!(
            "安全拦截：底图路径必须位于 maps/ (地图/) 目录下：{norm}"
        ));
    };
    if map_file.is_empty() {
        return Err("安全拦截：底图文件名不能为空".to_string());
    }
    for seg in map_file.split('/') {
        if seg.is_empty()
            || seg == "."
            || seg == ".."
            || seg.starts_with('.')
            || seg.ends_with(['.', ' '])
            || seg
                .chars()
                .any(|c| c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
            || is_windows_reserved_device_name(seg)
        {
            return Err(format!("安全拦截：底图路径含非法段 {norm}"));
        }
    }
    let ext_lower = Path::new(map_file)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext_lower.as_str(), "svg" | "png" | "jpg" | "jpeg" | "webp") {
        return Err(format!(
            "不支持的底图格式（仅允许 .svg / .png / .jpg / .jpeg / .webp）：{norm}"
        ));
    }
    let map_file = map_file.to_string();
    Ok((norm, map_file, ext_lower))
}

fn validate_bitmap_magic(ext_lower: &str, data: &[u8]) -> Result<(), String> {
    let ok = match ext_lower {
        "png" => data.len() >= 8 && &data[..8] == PNG_MAGIC,
        "jpg" | "jpeg" => data.len() >= 3 && &data[..3] == JPEG_MAGIC,
        "webp" => data.len() >= 12 && &data[..4] == b"RIFF" && &data[8..12] == b"WEBP",
        _ => false,
    };
    if !ok {
        return Err(format!("安全拦截：位图文件头与 .{ext_lower} 格式不匹配"));
    }
    Ok(())
}

pub(crate) fn validate_safe_svg_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("SVG 内容不能为空".to_string());
    }
    if bytes.len() > MAX_BASEMAP_SVG_BYTES {
        return Err(format!(
            "安全拦截：SVG 体积超过 2 MB 上限（当前 {} 字节）",
            bytes.len()
        ));
    }
    let text =
        std::str::from_utf8(bytes).map_err(|e| format!("SVG 文件不是合法 UTF-8 文本：{e}"))?;
    let raw = engine::ide_validate_safe_svg(text.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析 SVG 校验结果失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join("；")
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "SVG 未通过安全静态子集校验".to_string());
        return Err(format!("SVG 安全校验未通过：{errs}"));
    }
    Ok(())
}

/// 安全读取受管二进制文件（`<= 16 MB`，拒绝路径穿越、非普通文件与符号链接逃逸）。
pub fn workspace_read_binary_file(root_path: &str, rel_path: &str) -> Result<Vec<u8>, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let (norm, target) = resolve_safe_target(&canonical_root, rel_path)?;
    let meta =
        fs::symlink_metadata(&target).map_err(|e| format!("无法读取文件元数据 {norm}：{e}"))?;
    if meta.file_type().is_symlink() {
        return Err(format!("安全拦截：禁止跟随符号链接 {norm}"));
    }
    if !meta.is_file() {
        return Err(format!("文件不存在或不是普通文件：{norm}"));
    }
    if meta.len() > MAX_BASEMAP_BINARY_BYTES {
        return Err(format!(
            "安全拦截：文件体积超过 16 MB 上限（{norm}，{} 字节）",
            meta.len()
        ));
    }
    let bytes = fs::read(&target).map_err(|e| format!("读取二进制文件失败 {norm}：{e}"))?;
    if (bytes.len() as u64) > MAX_BASEMAP_BINARY_BYTES {
        return Err(format!(
            "安全拦截：文件体积超过 16 MB 上限（{norm}，{} 字节）",
            bytes.len()
        ));
    }
    Ok(bytes)
}

/// 安全导入底图至项目 `地图/` 目录（支持本地路径或原始字节二选一；校验 SVG 静态安全子集或位图魔数并原子写盘）。
pub fn workspace_import_basemap(
    root_path: &str,
    source_path: Option<&str>,
    bytes: Option<&[u8]>,
    target_rel_path: &str,
) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let (norm, map_file, ext_lower) = validate_basemap_target_rel(target_rel_path)?;

    let clean_source = source_path.map(str::trim).filter(|s| !s.is_empty());
    let data: Vec<u8> = match (clean_source, bytes) {
        (Some(_), Some(_)) => {
            return Err("source_path 与 bytes 仅可二选一提供".to_string());
        }
        (None, None) => {
            return Err("必须提供 source_path 或 bytes 之一".to_string());
        }
        (Some(src), None) => {
            let src_path = Path::new(src);
            let meta = fs::symlink_metadata(src_path)
                .map_err(|e| format!("无法访问源底图文件 {src}：{e}"))?;
            if meta.file_type().is_symlink() {
                return Err(format!("安全拦截：拒绝导入符号链接文件 {src}"));
            }
            if !meta.is_file() {
                return Err(format!("安全拦截：源路径不是普通文件 {src}"));
            }
            if meta.len() == 0 {
                return Err("源底图文件为空".to_string());
            }
            if meta.len() > MAX_BASEMAP_BINARY_BYTES {
                return Err(format!(
                    "安全拦截：底图体积超过 16 MB 上限（{} 字节）",
                    meta.len()
                ));
            }
            fs::read(src_path).map_err(|e| format!("读取源底图文件失败 {src}：{e}"))?
        }
        (None, Some(raw)) => {
            if raw.is_empty() {
                return Err("底图字节数据为空".to_string());
            }
            if (raw.len() as u64) > MAX_BASEMAP_BINARY_BYTES {
                return Err(format!(
                    "安全拦截：底图体积超过 16 MB 上限（{} 字节）",
                    raw.len()
                ));
            }
            raw.to_vec()
        }
    };

    if data.is_empty() || (data.len() as u64) > MAX_BASEMAP_BINARY_BYTES {
        return Err("安全拦截：底图体积须在 1 字节至 16 MB 之间".to_string());
    }

    let kind = if ext_lower == "svg" {
        validate_safe_svg_bytes(&data)?;
        "svg"
    } else {
        validate_bitmap_magic(&ext_lower, &data)?;
        "bitmap"
    };

    let (written_norm, _, fp) = atomic_write_bytes(&canonical_root, &norm, &data)?;
    serde_json::to_string(&json!({
        "ok": true,
        "path": written_norm,
        "mapFile": map_file,
        "bytes": data.len(),
        "fingerprint": fp,
        "kind": kind,
    }))
    .map_err(|e| format!("序列化底图导入结果失败：{e}"))
}

pub fn workspace_write_file(
    root_path: &str,
    rel_path: &str,
    content: &str,
) -> Result<String, String> {
    reject_source_materials_write(rel_path)?;
    let canonical_root = resolve_project_root(root_path)?;
    let (norm, _, fp) =
        atomic_write_managed_bytes(&canonical_root, rel_path, content.as_bytes(), true)?;
    serde_json::to_string(&json!({
        "ok": true,
        "path": norm,
        "bytes": content.len(),
        "fingerprint": fp,
    }))
    .map_err(|e| format!("序列化写入结果失败：{e}"))
}

pub fn workspace_create_file(
    root_path: &str,
    rel_path: &str,
    content: &str,
) -> Result<String, String> {
    reject_source_materials_write(rel_path)?;
    let canonical_root = resolve_project_root(root_path)?;
    let (norm, target) = resolve_managed_target(&canonical_root, rel_path, true)?;
    if target.exists() {
        return Err(format!("目标文件已存在：{norm}"));
    }
    let (_, _, fp) = atomic_write_managed_bytes(&canonical_root, &norm, content.as_bytes(), true)?;
    serde_json::to_string(&json!({
        "ok": true,
        "path": norm,
        "bytes": content.len(),
        "fingerprint": fp,
    }))
    .map_err(|e| format!("序列化创建结果失败：{e}"))
}

fn is_same_existing_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(a), fs::metadata(b)) {
            (Ok(ma), Ok(mb)) => ma.dev() == mb.dev() && ma.ino() == mb.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        match (fs::canonicalize(a), fs::canonicalize(b)) {
            (Ok(ca), Ok(cb)) => ca == cb,
            _ => false,
        }
    }
}

fn rename_case_only_via_temp(
    old_target: &Path,
    new_target: &Path,
    old_norm: &str,
    new_norm: &str,
) -> Result<(), String> {
    let parent = old_target
        .parent()
        .ok_or_else(|| format!("重命名文件失败：无法解析父目录 {old_norm}"))?;
    let pid = std::process::id();
    let tmp_target = loop {
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let candidate = parent.join(format!(".ygg-rename-tmp-{pid}-{seq}"));
        if !candidate.exists() {
            break candidate;
        }
    };
    fs::rename(old_target, &tmp_target)
        .map_err(|e| format!("重命名文件失败（中转阶段） {old_norm} -> {new_norm}：{e}"))?;
    if let Err(e) = fs::rename(&tmp_target, new_target) {
        let _ = fs::rename(&tmp_target, old_target);
        return Err(format!("重命名文件失败 {old_norm} -> {new_norm}：{e}"));
    }
    Ok(())
}

pub fn workspace_rename_file(
    root_path: &str,
    old_rel_path: &str,
    new_rel_path: &str,
) -> Result<String, String> {
    reject_source_materials_write(old_rel_path)?;
    reject_source_materials_write(new_rel_path)?;
    let canonical_root = resolve_project_root(root_path)?;
    let (old_norm, old_target) = resolve_managed_target(&canonical_root, old_rel_path, true)?;
    let (new_norm, new_target) = resolve_managed_target(&canonical_root, new_rel_path, true)?;
    if !old_target.is_file() {
        return Err(format!("源文件不存在：{old_norm}"));
    }
    let is_case_only_same_file = old_norm != new_norm
        && old_norm.to_lowercase() == new_norm.to_lowercase()
        && new_target.exists()
        && is_same_existing_file(&old_target, &new_target);
    if new_target.exists() && !is_case_only_same_file {
        return Err(format!("目标路径已存在：{new_norm}"));
    }
    if let Some(parent) = new_target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标父目录失败：{e}"))?;
        let canonical_parent =
            fs::canonicalize(parent).map_err(|e| format!("规范化目标父目录失败：{e}"))?;
        if !canonical_parent.starts_with(&canonical_root) {
            return Err(format!("安全拦截：目标父目录越界 {new_norm}"));
        }
    }
    if is_case_only_same_file {
        rename_case_only_via_temp(&old_target, &new_target, &old_norm, &new_norm)?;
    } else {
        fs::rename(&old_target, &new_target)
            .map_err(|e| format!("重命名文件失败 {old_norm} -> {new_norm}：{e}"))?;
    }
    let bytes = fs::read(&new_target).unwrap_or_default();
    let fp = fingerprint_for_bytes(&bytes);
    serde_json::to_string(&json!({
        "ok": true,
        "oldPath": old_norm,
        "newPath": new_norm,
        "fingerprint": fp,
    }))
    .map_err(|e| format!("序列化重命名结果失败：{e}"))
}

pub fn workspace_delete_file(root_path: &str, rel_path: &str) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    // 允许用户删除误导的 来源资料/ 单文件或 作者资料/ 单文件
    let (norm, target) = resolve_readable_target(&canonical_root, rel_path, true, true)?;
    if !target.is_file() {
        return Err(format!("文件不存在或不是普通文件：{norm}"));
    }
    fs::remove_file(&target).map_err(|e| format!("删除文件失败 {norm}：{e}"))?;
    serde_json::to_string(&json!({
        "ok": true,
        "path": norm,
    }))
    .map_err(|e| format!("序列化删除结果失败：{e}"))
}

/// 批量原子写入与删除（供全库 `format` 与 `migrate` 一键落盘复用）。
pub fn workspace_apply_batch(
    root_path: &str,
    writes_json: &str,
    deletes_json: &str,
) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let writes: BTreeMap<String, String> = if writes_json.trim().is_empty() {
        BTreeMap::new()
    } else {
        serde_json::from_str(writes_json).map_err(|e| format!("解析写入映射 JSON 失败：{e}"))?
    };
    let deletes: Vec<String> = if deletes_json.trim().is_empty() {
        Vec::new()
    } else {
        serde_json::from_str(deletes_json).map_err(|e| format!("解析删除列表 JSON 失败：{e}"))?
    };

    // 先全部校验路径安全边界，再执行写入/删除
    for rel in writes.keys() {
        reject_source_materials_write(rel)?;
        let _ = resolve_safe_target(&canonical_root, rel)?;
    }
    for rel in &deletes {
        reject_source_materials_write(rel)?;
        let _ = resolve_safe_target(&canonical_root, rel)?;
    }

    let mut written = Vec::new();
    for (rel, content) in &writes {
        let (norm, _, _) = atomic_write_bytes(&canonical_root, rel, content.as_bytes())?;
        written.push(norm);
    }
    let mut deleted = Vec::new();
    for rel in &deletes {
        let (norm, target) = resolve_safe_target(&canonical_root, rel)?;
        if target.is_file() {
            fs::remove_file(&target).map_err(|e| format!("删除文件失败 {norm}：{e}"))?;
            deleted.push(norm);
        }
    }

    let snapshot = scan_managed_workspace(&canonical_root)?;
    serde_json::to_string(&json!({
        "ok": true,
        "written": written,
        "deleted": deleted,
        "fingerprints": snapshot.fingerprints,
    }))
    .map_err(|e| format!("序列化批量应用结果失败：{e}"))
}

/// 基于确定性内容指纹的轻量外部变更探测：准确检出 `created`、`modified`、`deleted`。
pub fn workspace_poll_changes(
    root_path: &str,
    known_fingerprint_map_json: &str,
) -> Result<String, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let known: BTreeMap<String, String> = if known_fingerprint_map_json.trim().is_empty() {
        BTreeMap::new()
    } else {
        serde_json::from_str(known_fingerprint_map_json)
            .map_err(|e| format!("解析已知指纹表 JSON 失败：{e}"))?
    };

    let snapshot = scan_managed_workspace(&canonical_root)?;
    let current = &snapshot.fingerprints;

    let mut created = Vec::new();
    let mut modified = Vec::new();
    let mut deleted = Vec::new();

    for (path, fp) in current {
        match known.get(path) {
            None => created.push(path.clone()),
            Some(old_fp) if old_fp != fp => modified.push(path.clone()),
            _ => {}
        }
    }
    for path in known.keys() {
        if !current.contains_key(path) {
            deleted.push(path.clone());
        }
    }

    let has_changes = !created.is_empty() || !modified.is_empty() || !deleted.is_empty();
    serde_json::to_string(&json!({
        "ok": true,
        "hasChanges": has_changes,
        "created": created,
        "modified": modified,
        "deleted": deleted,
        "fingerprints": current,
        "nodes": snapshot.nodes,
    }))
    .map_err(|e| format!("序列化变更探测结果失败：{e}"))
}

/// 从本地项目目录一键零 WASM 导出标准 `.png` 成品角色卡。
pub fn workspace_export_card_png(
    root_path: &str,
    output_path: &str,
) -> Result<ExportPackageResult, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let snapshot = scan_managed_workspace(&canonical_root)?;
    let files = engine_files_subset(&snapshot.text_files);
    if !files.keys().any(|k| schema::is_worldbook_path(k)) {
        return Err("当前目录未找到 worldbook/ (世界书/) 文件，无法导出成品卡".to_string());
    }

    let title = infer_project_title(&canonical_root, &snapshot.text_files);
    let shell_raw = engine::blank_card_shell_json()?;
    let base_card_val: Value =
        serde_json::from_str(shell_raw).map_err(|e| format!("解析内置卡壳模板失败：{e}"))?;

    // 优先使用项目内封面图片，否则生成编辑部默认书脊封面 PNG
    let cover_bytes = [
        canonical_root.join("appearance").join("cover.png"),
        canonical_root.join("appearance").join("封面.png"),
        canonical_root.join("外观").join("封面.png"),
        canonical_root.join("cover.png"),
    ]
    .into_iter()
    .find(|p| p.is_file())
    .and_then(|p| fs::read(p).ok())
    .unwrap_or_else(|| generate_default_cover_png(240, 320));
    let cover_b64 = B64_STD.encode(&cover_bytes);

    let payload = json!({
        "baseCard": base_card_val,
        "files": files,
        "avatarPngBase64": cover_b64,
        "isTemplateShell": true,
        "title": title,
        "description": format!("{title} — Yggdrasill 桌面 IDE 导出成品卡"),
        "skipSampling": true,
    });

    let raw = engine::repack_card_png(payload.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析 repackCardPng 返回失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let msg = parsed
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("成品卡打包失败");
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_default();
        return Err(format!("{msg} {errs}").trim().to_string());
    }

    let png_b64 = parsed
        .get("pngBase64")
        .and_then(Value::as_str)
        .ok_or_else(|| "repackCardPng 未返回 pngBase64".to_string())?;
    let png_bytes = B64_STD
        .decode(png_b64)
        .map_err(|e| format!("解码成品卡 PNG 失败：{e}"))?;

    let out_file = Path::new(output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }
    fs::write(out_file, &png_bytes).map_err(|e| format!("写入成品卡 PNG 失败：{e}"))?;

    Ok(ExportPackageResult {
        output_path: output_path.to_string(),
        bytes: png_bytes.len() as u64,
        worldbook_hash: parsed
            .pointer("/manifest/世界书哈希")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        program_fingerprint: parsed
            .pointer("/manifest/程序指纹")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        source_kind: "local_workspace".to_string(),
    })
}

/// 从本地项目目录一键导出标准 `.zip` 完整世界包（包含 `世界书/`、`卡面.yaml`、`外观/`、`yggdrasill.yaml`、`小说/`）。
pub fn workspace_export_zip(
    root_path: &str,
    output_path: &str,
) -> Result<ExportPackageResult, String> {
    let canonical_root = resolve_project_root(root_path)?;
    let snapshot = scan_managed_workspace(&canonical_root)?;
    if snapshot.raw_files.is_empty() {
        return Err("当前项目目录没有可导出的受管文件".to_string());
    }

    let out_file = Path::new(output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }

    let file = File::create(out_file).map_err(|e| format!("创建 ZIP 文件失败：{e}"))?;
    let mut writer = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for (rel, data) in &snapshot.raw_files {
        if schema::is_author_path(rel) || schema::is_reference_path(rel) {
            continue;
        }
        writer
            .start_file(rel, options)
            .map_err(|e| format!("写入 ZIP 条目失败 {rel}：{e}"))?;
        writer
            .write_all(data)
            .map_err(|e| format!("写入 ZIP 数据失败 {rel}：{e}"))?;
    }
    writer
        .finish()
        .map_err(|e| format!("完成 ZIP 归档失败：{e}"))?;

    let size = fs::metadata(out_file).map(|m| m.len()).unwrap_or_default();
    Ok(ExportPackageResult {
        output_path: output_path.to_string(),
        bytes: size,
        worldbook_hash: None,
        program_fingerprint: None,
        source_kind: "local_workspace_zip".to_string(),
    })
}

fn read_and_unpack_card(card_path: &str) -> Result<Value, String> {
    let bytes = fs::read(card_path).map_err(|e| format!("读取角色卡文件失败：{e}"))?;
    let is_png = (bytes.len() >= 8 && &bytes[..8] == PNG_MAGIC)
        || card_path.to_ascii_lowercase().ends_with(".png");
    let card_json_text = if is_png {
        extract_png_card_json(&bytes)?
    } else {
        String::from_utf8(bytes).map_err(|e| format!("角色卡 JSON 不是合法 UTF-8：{e}"))?
    };

    let unpacked_raw = engine::unpack_card_json(card_json_text)?;
    let unpacked: Value = serde_json::from_str(&unpacked_raw)
        .map_err(|e| format!("解析 unpackCardJson 结果失败：{e}"))?;
    if unpacked.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(format!("角色卡解包失败：{unpacked_raw}"));
    }
    if !unpacked["files"].is_object() {
        return Err("角色卡解包结果缺少 files 字段".to_string());
    }
    Ok(unpacked)
}

fn normalize_card_import_rel(raw_rel: &str) -> Result<String, String> {
    let checked_raw = validate_rel_path(raw_rel)?;
    let norm_rel = if schema::is_card_file(&checked_raw)
        || checked_raw == schema::FILE_CONFIG
        || schema::is_worldbook_path(&checked_raw)
        || schema::is_appearance_path(&checked_raw)
        || schema::is_novel_path(&checked_raw)
        || schema::is_guidelines_path(&checked_raw)
        || schema::is_maps_path(&checked_raw)
        || schema::is_reference_path(&checked_raw)
        || schema::is_author_path(&checked_raw)
    {
        checked_raw
    } else {
        format!("worldbook/{checked_raw}")
    };
    Ok(norm_rel)
}

struct ExistingMergeContext {
    canonical_root: Option<PathBuf>,
    existing_files: BTreeMap<String, String>,
    existing_source_paths: Vec<String>,
}

fn collect_existing_for_merge(target_dir: &Path) -> Result<ExistingMergeContext, String> {
    if !target_dir.exists() {
        return Ok(ExistingMergeContext {
            canonical_root: None,
            existing_files: BTreeMap::new(),
            existing_source_paths: Vec::new(),
        });
    }
    let canonical_root =
        fs::canonicalize(target_dir).map_err(|e| format!("规范化目标项目目录失败：{e}"))?;
    let snapshot = scan_managed_workspace(&canonical_root)?;
    let mut existing_files = BTreeMap::new();
    for (rel, content) in snapshot.text_files {
        if !schema::is_reference_path(&rel) {
            existing_files.insert(rel, content);
        }
    }
    let existing_source_paths = snapshot
        .nodes
        .into_iter()
        .filter(|n| !n.is_dir && schema::is_reference_path(&n.path))
        .map(|n| n.path)
        .collect();
    Ok(ExistingMergeContext {
        canonical_root: Some(canonical_root),
        existing_files,
        existing_source_paths,
    })
}

fn query_target_save_stats(
    app_data_dir: &str,
    canonical_root: &Path,
    world_id: Option<&str>,
) -> (usize, bool) {
    let trimmed_app = app_data_dir.trim();
    if trimmed_app.is_empty() {
        return (0, false);
    }
    let effective_world_id = world_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| local_session_id(canonical_root));
    match storage::list_saves(trimmed_app, &effective_world_id) {
        Ok(saves) => {
            let save_count = saves.len();
            let has_progress_save = saves.iter().any(|s| s.current_floor > 0) || save_count > 1;
            (save_count, has_progress_save)
        }
        Err(_) => (0, false),
    }
}

fn cleanup_empty_worldbook_parents(canonical_root: &Path, file_path: &Path) {
    let candidates = [
        (
            canonical_root.join(schema::DIR_WORLDBOOK_EN),
            schema::WORLDBOOK_FIXED_ROOTS_EN,
        ),
        (
            canonical_root.join(schema::DIR_WORLDBOOK_ZH),
            schema::WORLDBOOK_FIXED_ROOTS_ZH,
        ),
    ];
    for (wb_root, fixed_names) in candidates {
        if !file_path.starts_with(&wb_root) {
            continue;
        }
        let fixed_dirs = fixed_names.map(|name| wb_root.join(name));
        let mut cursor = file_path.parent();
        while let Some(dir) = cursor {
            if dir == wb_root || dir == canonical_root || !dir.starts_with(&wb_root) {
                break;
            }
            if fixed_dirs.iter().any(|fixed| fixed == dir) {
                break;
            }
            let is_empty = fs::read_dir(dir)
                .map(|mut it| it.next().is_none())
                .unwrap_or(false);
            if !is_empty {
                break;
            }
            if fs::remove_dir(dir).is_err() {
                break;
            }
            cursor = dir.parent();
        }
    }
}

/// 预检旧角色卡导入当前作品时的同名冲突与已有存档状态（零写盘）。
pub fn workspace_preview_card_import(
    app_data_dir: &str,
    card_path: &str,
    target_dir: &str,
    world_id: Option<&str>,
) -> Result<String, String> {
    let unpacked = read_and_unpack_card(card_path)?;
    let target = Path::new(target_dir.trim());
    let existing = collect_existing_for_merge(target)?;
    let (save_count, has_progress_save) = match existing.canonical_root.as_deref() {
        Some(root) => query_target_save_stats(app_data_dir, root, world_id),
        None => (0, false),
    };

    let payload = json!({
        "existingFiles": existing.existing_files,
        "existingSourcePaths": existing.existing_source_paths,
        "unpacked": unpacked,
        "mode": "preview",
        "saveCount": save_count,
    });
    let payload_raw =
        serde_json::to_string(&payload).map_err(|e| format!("序列化预检参数失败：{e}"))?;
    let plan_raw = engine::plan_workspace_card_import(payload_raw)?;
    let mut plan: Value =
        serde_json::from_str(&plan_raw).map_err(|e| format!("解析预检结果失败：{e}"))?;
    if let Some(obj) = plan.as_object_mut() {
        obj.insert("saveCount".to_string(), json!(save_count));
        obj.insert("hasProgressSave".to_string(), json!(has_progress_save));
    }
    serde_json::to_string(&plan).map_err(|e| format!("序列化预检结果失败：{e}"))
}

/// 按显式模式（`direct` / `merge_skip` / `merge_rename` / `overwrite`）将角色卡写入目标工作区。
pub fn workspace_import_card_with_mode(
    card_path: &str,
    target_dir: &str,
    options_json: &str,
) -> Result<String, String> {
    let options: Value = if options_json.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(options_json).map_err(|e| format!("解析导入选项 JSON 失败：{e}"))?
    };
    let mode = options
        .get("mode")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("merge_skip");
    if !matches!(mode, "direct" | "merge_skip" | "merge_rename" | "overwrite") {
        return Err(format!("不支持的角色卡导入模式：{mode}"));
    }

    let unpacked = read_and_unpack_card(card_path)?;
    let target = Path::new(target_dir.trim());
    fs::create_dir_all(target).map_err(|e| format!("创建目标项目目录失败：{e}"))?;
    let canonical_root =
        fs::canonicalize(target).map_err(|e| format!("规范化目标项目目录失败：{e}"))?;
    let existing = collect_existing_for_merge(&canonical_root)?;
    let existing_has_worldbook = existing
        .existing_files
        .keys()
        .any(|k| schema::is_worldbook_path(k));

    let payload = json!({
        "existingFiles": existing.existing_files,
        "existingSourcePaths": existing.existing_source_paths,
        "unpacked": unpacked,
        "mode": mode,
        "saveCount": 0,
    });
    let payload_raw =
        serde_json::to_string(&payload).map_err(|e| format!("序列化合并参数失败：{e}"))?;
    let plan_raw = engine::plan_workspace_card_import(payload_raw)?;
    let plan: Value =
        serde_json::from_str(&plan_raw).map_err(|e| format!("解析合并计划失败：{e}"))?;

    let writes_obj = plan["writes"]
        .as_object()
        .ok_or_else(|| "合并计划缺少 writes 字段".to_string())?;
    let deletes_arr = plan["deletes"]
        .as_array()
        .ok_or_else(|| "合并计划缺少 deletes 字段".to_string())?;

    // 先全量校验删除与写入路径边界，再执行任何磁盘变更
    let mut validated_deletes = Vec::with_capacity(deletes_arr.len());
    for raw in deletes_arr {
        let Some(rel) = raw.as_str() else {
            continue;
        };
        let norm = validate_rel_path(rel)?;
        if !schema::is_worldbook_path(&norm) {
            return Err(format!("安全拦截：禁止在导入合并时删除非世界书文件 {norm}"));
        }
        let (safe_norm, target_path) = resolve_safe_target(&canonical_root, &norm)?;
        validated_deletes.push((safe_norm, target_path));
    }

    let mut validated_writes = Vec::with_capacity(writes_obj.len());
    for (raw_rel, val) in writes_obj {
        let Some(text) = val.as_str() else {
            continue;
        };
        let norm_rel = normalize_card_import_rel(raw_rel)?;
        if schema::is_reference_path(&norm_rel) {
            let _ = resolve_contained_target(&canonical_root, &norm_rel)?;
        } else {
            let _ = resolve_managed_target(&canonical_root, &norm_rel, false)?;
        }
        validated_writes.push((norm_rel, text.as_bytes().to_vec()));
    }

    let mut deleted_count = 0usize;
    for (_, target_path) in &validated_deletes {
        if target_path.is_file() {
            fs::remove_file(target_path)
                .map_err(|e| format!("删除被替换的旧文件失败 {}：{e}", target_path.display()))?;
            cleanup_empty_worldbook_parents(&canonical_root, target_path);
            deleted_count += 1;
        }
    }

    let mut written_count = 0usize;
    let mut has_worldbook_files = existing_has_worldbook;
    for (norm_rel, bytes) in &validated_writes {
        if schema::is_reference_path(norm_rel) {
            atomic_write_contained(&canonical_root, norm_rel, bytes)?;
        } else {
            atomic_write_bytes(&canonical_root, norm_rel, bytes)?;
        }
        if schema::is_worldbook_path(norm_rel) {
            has_worldbook_files = true;
        }
        written_count += 1;
    }
    if has_worldbook_files {
        storage::ensure_worldbook_fixed_roots(&canonical_root)?;
    }

    let title = plan
        .get("cardTitle")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("导入角色卡");
    let display_root = strip_windows_verbatim_prefix(&canonical_root);
    serde_json::to_string(&json!({
        "ok": true,
        "rootPath": display_root.to_string_lossy().to_string(),
        "title": title,
        "cardForm": plan.get("cardForm").cloned().unwrap_or(json!("single_character")),
        "mode": mode,
        "archivePrefix": plan.get("archivePrefix").cloned().unwrap_or(json!("来源资料/原卡拆包")),
        "fileCount": written_count,
        "deletedCount": deleted_count,
        "stats": plan.get("stats").cloned().unwrap_or_else(|| json!({})),
    }))
    .map_err(|e| format!("序列化导入结果失败：{e}"))
}

/// 将旧角色卡（`.png` / `.json`）拆包写入目标本地项目目录（严格路径校验 + 原子落盘）。
pub fn workspace_import_card_into_dir(card_path: &str, target_dir: &str) -> Result<String, String> {
    let unpacked = read_and_unpack_card(card_path)?;
    let files_obj = unpacked["files"]
        .as_object()
        .ok_or_else(|| "角色卡解包结果缺少 files 字段".to_string())?;

    let target = Path::new(target_dir.trim());
    fs::create_dir_all(target).map_err(|e| format!("创建目标项目目录失败：{e}"))?;
    let canonical_root =
        fs::canonicalize(target).map_err(|e| format!("规范化目标项目目录失败：{e}"))?;

    let mut written_count = 0usize;
    let mut has_worldbook_files = false;
    for (raw_rel, val) in files_obj {
        let Some(text) = val.as_str() else {
            continue;
        };
        let norm_rel = normalize_card_import_rel(raw_rel)?;
        if schema::is_reference_path(&norm_rel) {
            atomic_write_contained(&canonical_root, &norm_rel, text.as_bytes())?;
        } else {
            atomic_write_bytes(&canonical_root, &norm_rel, text.as_bytes())?;
        }
        if schema::is_worldbook_path(&norm_rel) {
            has_worldbook_files = true;
        }
        written_count += 1;
    }
    if has_worldbook_files {
        storage::ensure_worldbook_fixed_roots(&canonical_root)?;
    }

    let title = unpacked
        .get("title")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("导入角色卡");

    let display_root = strip_windows_verbatim_prefix(&canonical_root);
    serde_json::to_string(&json!({
        "ok": true,
        "rootPath": display_root.to_string_lossy().to_string(),
        "title": title,
        "fileCount": written_count,
    }))
    .map_err(|e| format!("序列化导入结果失败：{e}"))
}

/// 为本地桌面 IDE 项目准备或热重载专属试玩/写作桥接会话：
/// - 全部存档与试玩运行时文件隔离保存在 `<app_data_dir>/local_play_sessions/<root_hash>/` 下，
///   严禁向用户本地项目 `世界书/` 写任何临时存档或热生长垃圾文件；
/// - 同步写入 `binding.json` 使 NovelWriter 直接读写 `<root_path>/小说/` 与实时读取 `<root_path>/世界书/`；
/// - 当 `reload_worldbook == true` 时从磁盘重新读取最新世界书并热更新当前试玩会话。
pub(crate) fn local_sync_snapshot(
    app_data_dir: &str,
    root_path: &str,
) -> Result<(String, BTreeMap<String, Vec<u8>>), String> {
    let root = resolve_project_root(root_path)?;
    let snapshot = scan_managed_workspace(&root)?;
    let title = infer_project_title(&root, &snapshot.text_files);
    let session = world_dir(app_data_dir, &local_session_id(&root))?;
    let mut entries = snapshot.raw_files;
    for (path, bytes) in crate::package::read_all_files_raw(&session.join("saves"))? {
        if !path.contains('/') && path.ends_with(".json") {
            entries.insert(format!("saves/{path}"), bytes);
        }
    }
    if let Ok(meta) = storage::read_world_meta(&session) {
        entries.insert(
            "meta.json".into(),
            serde_json::to_vec(&storage::WorldMeta {
                title: title.clone(),
                ..meta
            })
            .map_err(|e| e.to_string())?,
        );
    }
    Ok((title, entries))
}

fn local_session_id(root: &Path) -> String {
    let display = strip_windows_verbatim_prefix(root);
    let hash = sha256_bytes_hex(display.to_string_lossy().as_bytes());
    format!("{}{}", storage::LOCAL_WORLD_ID_PREFIX, &hash[..16])
}

pub fn workspace_prepare_local_play_session(
    app_data_dir: &str,
    root_path: &str,
    reload_worldbook: bool,
) -> Result<String, String> {
    if app_data_dir.trim().is_empty() {
        return Err("app_data_dir 不能为空".to_string());
    }
    let canonical_root = resolve_project_root(root_path)?;
    let root_str = strip_windows_verbatim_prefix(&canonical_root)
        .to_string_lossy()
        .to_string();
    let world_id = local_session_id(&canonical_root);
    let session_dir = storage::world_dir(app_data_dir, &world_id)?;

    fs::create_dir_all(session_dir.join("files"))
        .map_err(|e| format!("创建本地试玩会话目录失败：{e}"))?;
    fs::create_dir_all(session_dir.join("saves"))
        .map_err(|e| format!("创建本地试玩存档目录失败：{e}"))?;

    // 写入本地项目绑定元信息，供 NovelWriter 直连 <root_path>/小说/ 与实时世界书
    let binding = json!({
        "root_path": root_str,
        "world_id": world_id,
        "updated_at": storage::now_iso_utc(),
    });
    fs::write(
        session_dir.join("binding.json"),
        format!(
            "{}\n",
            serde_json::to_string_pretty(&binding).unwrap_or_else(|_| binding.to_string())
        ),
    )
    .map_err(|e| format!("写入本地会话绑定文件失败：{e}"))?;

    // 从本地项目磁盘实时读取受管世界书（剔除 小说/ 与 外观/）并同步至隔离试玩快照目录
    let snapshot = scan_managed_workspace(&canonical_root)?;
    let engine_files = engine_files_subset(&snapshot.text_files);
    if engine_files.is_empty() {
        return Err("本地项目未检测到世界书文件，无法启动试玩会话".to_string());
    }
    storage::sync_engine_files_to_disk(&session_dir.join("files"), &engine_files)?;

    let title = infer_project_title(&canonical_root, &snapshot.text_files);
    let meta_path = session_dir.join("meta.json");
    let now = storage::now_iso_utc();

    let creative_prefs = storage::load_creative_prefs(app_data_dir)?;
    let default_prefs = json!({
        "turnOptions": creative_prefs.default_turn_options,
    });
    if !meta_path.is_file() {
        let save_id = "save-1".to_string();
        let save = storage::build_initial_save_from_files_with_opening_and_prefs(
            &engine_files,
            &title,
            &save_id,
            "本地试玩存档",
            creative_prefs.default_living,
            None,
            None,
            Some(&default_prefs),
        )?;
        storage::write_save_data(&session_dir, &save)?;

        let mut meta = storage::WorldMeta {
            id: world_id.clone(),
            title: title.clone(),
            subtitle: format!("本地目录 · {}", engine_files.len()),
            source_type: "local_ide".to_string(),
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
            novel_chapter_count: storage::count_novel_chapters(&session_dir),
        };
        storage::update_meta_from_save(&mut meta, &save);
        storage::write_world_meta(&session_dir, &meta)?;
    } else if reload_worldbook {
        let mut meta = storage::read_world_meta(&session_dir)?;
        meta.title = title.clone();
        meta.subtitle = format!("本地目录 · {}", engine_files.len());

        let active_save_id = meta.active_save_id.clone();
        let existing_save = storage::read_save_data(&session_dir, &active_save_id);
        let fresh_save = storage::build_initial_save_from_files_with_opening_and_prefs(
            &engine_files,
            &title,
            &active_save_id,
            "本地试玩存档",
            creative_prefs.default_living,
            None,
            None,
            Some(&default_prefs),
        )?;

        match existing_save {
            Ok(mut save) if save.floors.len() > 1 => {
                // 已有推进楼层时保留既有楼层进度，同步最新世界书文件映射与标题供下一回合热路由
                if let Some(obj) = save.session.as_object_mut() {
                    obj.insert("title".to_string(), Value::String(title.clone()));
                }
                save.updated_at = now;
                storage::write_save_data(&session_dir, &save)?;
                storage::update_meta_from_save(&mut meta, &save);
            }
            _ => {
                // 初始 0 楼或损坏时用最新编译世界书完全刷新开局状态与开场白
                storage::write_save_data(&session_dir, &fresh_save)?;
                storage::update_meta_from_save(&mut meta, &fresh_save);
            }
        }
        storage::write_world_meta(&session_dir, &meta)?;
    }

    let session_json_str = storage::load_world_session_json(app_data_dir, &world_id)?;
    let session_val: Value = serde_json::from_str(&session_json_str).unwrap_or_else(|_| json!({}));

    serde_json::to_string(&json!({
        "ok": true,
        "worldId": world_id,
        "rootPath": root_str,
        "sessionDir": session_dir.to_string_lossy().to_string(),
        "title": title,
        "reloaded": reload_worldbook,
        "fileCount": engine_files.len(),
        "session": session_val,
    }))
    .map_err(|e| format!("序列化本地试玩会话结果失败：{e}"))
}
