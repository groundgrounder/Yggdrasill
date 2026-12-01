use crate::error::AppError;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub const MAX_WRITE_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_CARD_BYTES: u64 = 50 * 1024 * 1024;
pub const MAX_SEARCH_FILE_BYTES: u64 = 1024 * 1024;
pub const MAX_SEARCH_MATCHES: usize = 200;
pub const MAX_RECENT_WORKSPACES: usize = 12;

const DANGEROUS_SEGMENTS: [&str; 3] = ["__proto__", "constructor", "prototype"];

#[derive(Debug, Clone)]
pub enum WorkspaceState {
    Empty,
    Directory {
        project_root: PathBuf,
        worldbook_path: PathBuf,
        project_name: String,
        readonly: bool,
        readonly_reason: Option<String>,
    },
    Card {
        card_path: PathBuf,
        project_name: String,
        readonly_reason: String,
    },
}

impl WorkspaceState {
    pub fn is_card(&self) -> bool {
        matches!(self, Self::Card { .. })
    }

    pub fn is_readonly(&self) -> bool {
        match self {
            Self::Empty => true,
            Self::Card { .. } => true,
            Self::Directory { readonly, .. } => *readonly,
        }
    }

    pub fn active_dir(&self) -> Option<PathBuf> {
        match self {
            Self::Directory { project_root, .. } => Some(project_root.clone()),
            Self::Card { card_path, .. } => card_path.parent().map(Path::to_path_buf),
            Self::Empty => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentWorkspaceItem {
    pub path: String,
    pub name: String,
    pub mode: String,
    pub opened_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileContent {
    pub path: String,
    pub content: String,
    pub sha256: String,
    pub readonly: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchMatch {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub query: String,
    pub truncated: bool,
    pub total_matches: usize,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpenedWorkspaceMeta {
    pub mode: String,
    pub path: String,
    pub project_root: String,
    pub worldbook_path: String,
    pub worldbook_rel_prefix: String,
    pub project_name: String,
    pub readonly: bool,
    pub readonly_reason: Option<String>,
    pub has_face: bool,
    pub has_appearance: bool,
    pub has_settings: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BundleFileEntry {
    pub path: String,
    pub content: String,
    pub sha256: String,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBundle {
    pub project_root: String,
    pub worldbook_path: String,
    pub worldbook_rel_prefix: String,
    pub project_name: String,
    pub readonly: bool,
    pub readonly_reason: Option<String>,
    pub has_face: bool,
    pub has_appearance: bool,
    pub has_settings: bool,
    pub files: Vec<BundleFileEntry>,
    #[serde(default)]
    pub directories: Vec<String>,
    #[serde(default)]
    pub reference_docs: Vec<BundleFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFilesBatch {
    pub updated: Vec<BundleFileEntry>,
    pub removed: Vec<String>,
    pub has_face: bool,
    pub has_appearance: bool,
    pub has_settings: bool,
    pub requires_full_reload: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CardBytesResult {
    pub path: String,
    pub name: String,
    pub size: usize,
    pub sha256: String,
    pub base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WritePackOutputResult {
    pub output_path: String,
    pub bytes: usize,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnpackedFileWrite {
    pub path: String,
    pub content: String,
    #[serde(default)]
    pub base64: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WriteUnpackedFilesResult {
    pub output_dir: String,
    pub written_files: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ResolvedSafePath {
    pub canonical_rel: String,
    pub abs_path: PathBuf,
    pub contain_root: PathBuf,
}

pub fn sha256_bytes(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

/// 剥离 Windows `fs::canonicalize()` 产生的逐字路径前缀（`\\?\UNC\` -> `\\`、`\\?\` -> 空串），
/// 供对外展示与 `recent.json` 持久化使用；普通路径与 Unix 路径原样返回。
pub fn display_clean_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        raw.into_owned()
    }
}

#[cfg(target_os = "windows")]
fn normalized_compare_components(path: &Path) -> Vec<String> {
    let cleaned = display_clean_path(path);
    Path::new(&cleaned)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
        .collect()
}

pub fn is_inside_path(parent: &Path, child: &Path) -> bool {
    #[cfg(target_os = "windows")]
    {
        let parent_comps = normalized_compare_components(parent);
        let child_comps = normalized_compare_components(child);
        !parent_comps.is_empty()
            && child_comps.len() >= parent_comps.len()
            && child_comps[..parent_comps.len()] == parent_comps[..]
    }
    #[cfg(not(target_os = "windows"))]
    {
        child == parent || child.starts_with(parent)
    }
}

pub fn canonicalize_with_existing_ancestor(path: &Path) -> PathBuf {
    if let Ok(real) = fs::canonicalize(path) {
        return real;
    }
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    let mut cursor = path.to_path_buf();
    loop {
        if let Ok(real) = fs::canonicalize(&cursor) {
            let mut full = real;
            for seg in tail.into_iter().rev() {
                full.push(seg);
            }
            return full;
        }
        if let Some(name) = cursor.file_name() {
            tail.push(name.to_os_string());
        } else {
            return path.to_path_buf();
        }
        if !cursor.pop() {
            return path.to_path_buf();
        }
    }
}

fn rename_replace(tmp_path: &Path, target: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "windows")]
    {
        for attempt in 0..5u8 {
            match fs::rename(tmp_path, target) {
                Ok(()) => return Ok(()),
                Err(err)
                    if attempt < 4
                        && (err.kind() == std::io::ErrorKind::PermissionDenied
                            || matches!(err.raw_os_error(), Some(5 | 32))) =>
                {
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                Err(err) => return Err(err),
            }
        }
        fs::rename(tmp_path, target)
    }
    #[cfg(not(target_os = "windows"))]
    {
        fs::rename(tmp_path, target)
    }
}

/// 同目录临时文件 + `sync_all` + `rename` 原子落盘。
pub fn atomic_write_bytes(target: &Path, data: &[u8]) -> Result<(), AppError> {
    let parent = target
        .parent()
        .ok_or_else(|| AppError::bad_request("目标文件路径缺少父目录", "file.invalid_parent"))?;
    fs::create_dir_all(parent)
        .map_err(|e| AppError::internal(format!("创建目录失败：{e}"), "file.mkdir_failed"))?;

    let tmp_name = format!(".ygg-tmp-{}", Uuid::new_v4().simple());
    let tmp_path = parent.join(tmp_name);

    let write_result = (|| -> Result<(), AppError> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|e| AppError::internal(format!("创建临时文件失败：{e}"), "file.tmp_create"))?;
        file.write_all(data)
            .map_err(|e| AppError::internal(format!("写入临时文件失败：{e}"), "file.tmp_write"))?;
        file.sync_all()
            .map_err(|e| AppError::internal(format!("同步落盘失败：{e}"), "file.tmp_sync"))?;
        drop(file);

        rename_replace(&tmp_path, target)
            .map_err(|e| AppError::internal(format!("原子替换目标文件失败：{e}"), "file.rename"))?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_result
}

pub fn is_reference_doc_path(canonical_rel: &str) -> bool {
    canonical_rel.starts_with("世界树文档/")
}

/// 校验并规范化相对 POSIX 路径，严拒 `..`、绝对路径、隐藏目录（含 `.git/`）与危险段名。
pub fn normalize_rel_path(raw_path: &str) -> Result<String, AppError> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::bad_request("文件路径不能为空", "path.empty"));
    }
    if trimmed.contains('\0') || trimmed.contains('\\') {
        return Err(AppError::bad_request(
            format!("非法文件路径：{raw_path}"),
            "path.invalid",
        ));
    }
    if trimmed.starts_with('/') {
        return Err(AppError::bad_request(
            format!("禁止使用绝对路径：{raw_path}"),
            "path.absolute",
        ));
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(AppError::bad_request(
            format!("禁止使用绝对路径：{raw_path}"),
            "path.absolute",
        ));
    }

    for seg in trimmed.split('/') {
        if seg.is_empty()
            || seg == "."
            || seg == ".."
            || seg.starts_with('.')
            || DANGEROUS_SEGMENTS.contains(&seg)
        {
            return Err(AppError::bad_request(
                format!("路径包含非法段：{raw_path}"),
                "path.traversal",
            ));
        }
    }

    if trimmed == "卡面.yaml"
        || trimmed == "yggdrasill.yaml"
        || trimmed.starts_with("外观/")
        || trimmed.starts_with("世界书/")
        || trimmed.starts_with("世界树文档/")
    {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("世界书/{trimmed}"))
    }
}

/// 规范化路径并检查符号链接逃逸与根越界。
pub fn resolve_safe_path(
    project_root: &Path,
    worldbook_path: &Path,
    rel_path: &str,
    must_exist: bool,
) -> Result<ResolvedSafePath, AppError> {
    let canonical_rel = normalize_rel_path(rel_path)?;
    let is_worldbook = canonical_rel.starts_with("世界书/");

    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;
    let real_worldbook = fs::canonicalize(worldbook_path)
        .map_err(|e| AppError::bad_request(format!("无效世界书目录：{e}"), "workspace.invalid"))?;

    let contain_root = if is_worldbook {
        real_worldbook.clone()
    } else {
        real_project.clone()
    };

    resolve_managed_path(contain_root, canonical_rel, must_exist)
}

fn resolve_managed_path(
    contain_root: PathBuf,
    canonical_rel: String,
    must_exist: bool,
) -> Result<ResolvedSafePath, AppError> {
    let tail = canonical_rel
        .strip_prefix("世界书/")
        .unwrap_or(&canonical_rel);
    let mut abs_path = contain_root.clone();
    for part in tail.split('/') {
        abs_path.push(part);
    }

    if !is_inside_path(&contain_root, &abs_path) {
        return Err(AppError::bad_request(
            format!("路径越界：{canonical_rel}"),
            "path.escape",
        ));
    }

    // 逐层检查已有祖先与目标自身，严拒符号链接及指向根目录外部的逃逸路径
    let mut cursor = contain_root.clone();
    let rel_tail = abs_path
        .strip_prefix(&contain_root)
        .map_err(|_| AppError::bad_request(format!("路径越界：{canonical_rel}"), "path.escape"))?;

    for comp in rel_tail.components() {
        cursor.push(comp);
        match fs::symlink_metadata(&cursor) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err(AppError::bad_request(
                        format!("禁止访问符号链接：{canonical_rel}"),
                        "path.symlink",
                    ));
                }
                let real_cursor = fs::canonicalize(&cursor).map_err(|e| {
                    AppError::bad_request(format!("无法解析路径：{e}"), "path.stat_failed")
                })?;
                if !is_inside_path(&contain_root, &real_cursor) {
                    return Err(AppError::bad_request(
                        format!("路径越界：{canonical_rel}"),
                        "path.escape",
                    ));
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                if must_exist {
                    return Err(AppError::not_found(
                        format!("文件不存在：{canonical_rel}"),
                        "file.not_found",
                    ));
                }
                break;
            }
            Err(err) => {
                return Err(AppError::bad_request(
                    format!("无法检查路径：{err}"),
                    "path.stat_failed",
                ));
            }
        }
    }

    if must_exist && !abs_path.exists() {
        return Err(AppError::not_found(
            format!("文件不存在：{canonical_rel}"),
            "file.not_found",
        ));
    }

    Ok(ResolvedSafePath {
        canonical_rel,
        abs_path,
        contain_root,
    })
}

pub fn read_text_file(
    project_root: &Path,
    worldbook_path: &Path,
    rel_path: &str,
    readonly: bool,
) -> Result<FileContent, AppError> {
    let resolved = resolve_safe_path(project_root, worldbook_path, rel_path, true)?;
    let meta = fs::symlink_metadata(&resolved.abs_path)
        .map_err(|e| AppError::not_found(format!("读取文件元信息失败：{e}"), "file.not_found"))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(AppError::bad_request(
            format!("目标不是普通文件：{}", resolved.canonical_rel),
            "file.not_regular",
        ));
    }
    let content = fs::read_to_string(&resolved.abs_path).map_err(|e| {
        AppError::bad_request(format!("读取 UTF-8 文本失败：{e}"), "file.read_failed")
    })?;
    let sha256 = sha256_bytes(content.as_bytes());
    let effective_readonly = readonly || is_reference_doc_path(&resolved.canonical_rel);
    Ok(FileContent {
        path: resolved.canonical_rel,
        content,
        sha256,
        readonly: effective_readonly,
    })
}

#[derive(Debug, Clone, Copy, Default)]
pub struct WriteAccess<'a> {
    pub readonly: bool,
    pub is_card: bool,
    pub readonly_reason: Option<&'a str>,
}

pub fn write_text_file(
    project_root: &Path,
    worldbook_path: &Path,
    rel_path: &str,
    content: &str,
    expected_sha256: Option<&str>,
    access: WriteAccess<'_>,
) -> Result<(String, String), AppError> {
    if access.is_card {
        return Err(AppError::forbidden(
            access
                .readonly_reason
                .unwrap_or("成品卡只读模式不支持编辑或写入，请先解包为本地目录"),
            "studio.readonly_card",
        ));
    }
    if access.readonly {
        return Err(AppError::forbidden(
            access
                .readonly_reason
                .unwrap_or("当前工作区为只读模式，禁止写入"),
            "studio.readonly",
        ));
    }
    if content.len() > MAX_WRITE_BYTES {
        return Err(AppError::too_large(
            "文件内容超出 2 MiB 上限",
            "file.too_large",
        ));
    }

    let resolved = resolve_safe_path(project_root, worldbook_path, rel_path, false)?;
    if is_reference_doc_path(&resolved.canonical_rel) {
        return Err(AppError::forbidden(
            "「世界树文档/」为同步的只读参考文档，不支持直接编辑",
            "studio.readonly_doc",
        ));
    }
    let existing_bytes = match fs::symlink_metadata(&resolved.abs_path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err(AppError::bad_request(
                    format!("目标不是可写普通文件：{}", resolved.canonical_rel),
                    "file.not_regular",
                ));
            }
            Some(fs::read(&resolved.abs_path).map_err(|e| {
                AppError::internal(format!("读取原文件失败：{e}"), "file.read_failed")
            })?)
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
        Err(err) => {
            return Err(AppError::internal(
                format!("检查目标文件失败：{err}"),
                "file.stat_failed",
            ));
        }
    };

    if let Some(expected) = expected_sha256 {
        let current_hash = match &existing_bytes {
            Some(bytes) => sha256_bytes(bytes),
            None => String::new(),
        };
        if current_hash != expected {
            return Err(AppError::conflict(
                "文件已被外部修改（哈希冲突），请刷新后再保存",
                "file.conflict",
            ));
        }
    }

    atomic_write_bytes(&resolved.abs_path, content.as_bytes())?;
    let new_sha = sha256_bytes(content.as_bytes());
    Ok((resolved.canonical_rel, new_sha))
}

fn walk_managed_dir(
    dir_abs: &Path,
    rel_prefix: &str,
    contain_root: &Path,
    out: &mut BTreeMap<String, PathBuf>,
) -> Result<(), AppError> {
    let entries = match fs::read_dir(dir_abs) {
        Ok(rd) => rd,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(err) => {
            return Err(AppError::internal(
                format!("读取目录失败：{err}"),
                "fs.readdir_failed",
            ));
        }
    };

    let mut names: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let name = match entry.file_name().into_string() {
            Ok(s) => s,
            Err(_) => continue,
        };
        if name == ".git" || name == "node_modules" || name.starts_with('.') {
            continue;
        }
        names.push((name, entry.path()));
    }
    names.sort_by(|a, b| a.0.cmp(&b.0));

    for (name, full) in names {
        let meta = match fs::symlink_metadata(&full) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let real_full = match fs::canonicalize(&full) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if !is_inside_path(contain_root, &real_full) {
            continue;
        }
        let rel = if rel_prefix.is_empty() {
            name
        } else {
            format!("{rel_prefix}/{name}")
        };
        if meta.is_dir() {
            walk_managed_dir(&full, &rel, contain_root, out)?;
        } else if meta.is_file() {
            out.insert(rel, full);
        }
    }
    Ok(())
}

/// 枚举当前项目全部可管理用户文件（世界书/**、外观/**、卡面.yaml、yggdrasill.yaml）。
/// 自动跳过 `.git`、`node_modules`、隐藏文件与符号链接。
pub fn collect_project_user_files(
    project_root: &Path,
    worldbook_path: &Path,
) -> Result<BTreeMap<String, PathBuf>, AppError> {
    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;
    let real_worldbook = fs::canonicalize(worldbook_path)
        .map_err(|e| AppError::bad_request(format!("无效世界书目录：{e}"), "workspace.invalid"))?;

    let mut files = BTreeMap::new();
    walk_managed_dir(&real_worldbook, "世界书", &real_worldbook, &mut files)?;

    let appearance_dir = real_project.join("外观");
    if let Ok(meta) = fs::symlink_metadata(&appearance_dir) {
        if !meta.file_type().is_symlink() && meta.is_dir() {
            if let Ok(real_app) = fs::canonicalize(&appearance_dir) {
                if is_inside_path(&real_project, &real_app) {
                    walk_managed_dir(&real_app, "外观", &real_app, &mut files)?;
                }
            }
        }
    }

    for top_file in ["卡面.yaml", "yggdrasill.yaml"] {
        let full = real_project.join(top_file);
        if let Ok(meta) = fs::symlink_metadata(&full) {
            if !meta.file_type().is_symlink() && meta.is_file() {
                if let Ok(real_full) = fs::canonicalize(&full) {
                    if is_inside_path(&real_project, &real_full) {
                        files.insert(top_file.to_string(), real_full);
                    }
                }
            }
        }
    }

    Ok(files)
}

/// 枚举 `<世界书>/` 下全部受管子目录（含空目录，用于新建项目等空目录场景下精确还原目录树给内嵌检查器）。
pub fn collect_worldbook_dirs(worldbook_path: &Path) -> Result<Vec<String>, AppError> {
    let real_worldbook = fs::canonicalize(worldbook_path)
        .map_err(|e| AppError::bad_request(format!("无效世界书目录：{e}"), "workspace.invalid"))?;

    fn walk_dirs(
        dir_abs: &Path,
        rel_prefix: &str,
        contain_root: &Path,
        out: &mut BTreeSet<String>,
    ) -> Result<(), AppError> {
        let entries = match fs::read_dir(dir_abs) {
            Ok(rd) => rd,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(err) => {
                return Err(AppError::internal(
                    format!("读取目录失败：{err}"),
                    "fs.readdir_failed",
                ));
            }
        };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name == ".git" || name == "node_modules" || name.starts_with('.') {
                continue;
            }
            let full = entry.path();
            let Ok(meta) = fs::symlink_metadata(&full) else {
                continue;
            };
            if meta.file_type().is_symlink() || !meta.is_dir() {
                continue;
            }
            let Ok(real_full) = fs::canonicalize(&full) else {
                continue;
            };
            if !is_inside_path(contain_root, &real_full) {
                continue;
            }
            let rel = format!("{rel_prefix}/{name}");
            out.insert(rel.clone());
            walk_dirs(&full, &rel, contain_root, out)?;
        }
        Ok(())
    }

    let mut dirs = BTreeSet::new();
    dirs.insert("世界书".to_string());
    walk_dirs(&real_worldbook, "世界书", &real_worldbook, &mut dirs)?;
    Ok(dirs.into_iter().collect())
}

/// 枚举 `<项目根>/世界树文档/` 下的只读 Markdown 参考文档（与世界书严格隔离，绝不进入世界书检查、快照或打包）。
pub fn collect_reference_doc_files(
    project_root: &Path,
) -> Result<BTreeMap<String, PathBuf>, AppError> {
    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;

    let mut docs = BTreeMap::new();
    let docs_dir = real_project.join("世界树文档");
    if let Ok(meta) = fs::symlink_metadata(&docs_dir) {
        if !meta.file_type().is_symlink() && meta.is_dir() {
            if let Ok(real_docs) = fs::canonicalize(&docs_dir) {
                if is_inside_path(&real_project, &real_docs) {
                    let mut raw = BTreeMap::new();
                    walk_managed_dir(&real_docs, "世界树文档", &real_docs, &mut raw)?;
                    for (rel, abs) in raw {
                        if rel.to_ascii_lowercase().ends_with(".md") {
                            docs.insert(rel, abs);
                        }
                    }
                }
            }
        }
    }
    Ok(docs)
}

pub fn search_files(
    project_root: &Path,
    worldbook_path: &Path,
    query: &str,
) -> Result<SearchResult, AppError> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(SearchResult {
            query: String::new(),
            truncated: false,
            total_matches: 0,
            matches: Vec::new(),
        });
    }

    let needle = trimmed.to_lowercase();
    let files = collect_project_user_files(project_root, worldbook_path)?;
    let mut matches = Vec::new();
    let mut total_matches = 0usize;
    let mut truncated = false;

    for (rel_path, abs_path) in files {
        let meta = match fs::symlink_metadata(&abs_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_SEARCH_FILE_BYTES {
            continue;
        }
        let text = match fs::read_to_string(&abs_path) {
            Ok(s) => s,
            Err(_) => continue,
        };

        for (line_idx, line) in text.lines().enumerate() {
            let lower = line.to_lowercase();
            let mut search_from = 0usize;
            while let Some(found) = lower[search_from..].find(&needle) {
                let byte_pos = search_from + found;
                total_matches += 1;
                if matches.len() < MAX_SEARCH_MATCHES {
                    let col = lower[..byte_pos].chars().count() + 1;
                    let preview: String = line.trim().chars().take(180).collect();
                    matches.push(SearchMatch {
                        path: rel_path.clone(),
                        line: line_idx + 1,
                        column: col,
                        preview,
                    });
                } else {
                    truncated = true;
                }
                search_from = byte_pos + needle.len().max(1);
            }
        }
    }

    Ok(SearchResult {
        query: trimmed.to_string(),
        truncated,
        total_matches,
        matches,
    })
}

pub fn load_recent_workspaces(app_data_dir: &Path) -> Vec<RecentWorkspaceItem> {
    let recent_file = app_data_dir.join("recent.json");
    let raw = match fs::read_to_string(&recent_file) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let mut items: Vec<RecentWorkspaceItem> = serde_json::from_str(&raw).unwrap_or_default();
    items.truncate(MAX_RECENT_WORKSPACES);
    items
}

pub fn record_recent_workspace(
    app_data_dir: &Path,
    path: &str,
    name: &str,
    mode: &str,
) -> Result<Vec<RecentWorkspaceItem>, AppError> {
    let clean_path = display_clean_path(Path::new(path));
    let mut items = load_recent_workspaces(app_data_dir);
    items.retain(|item| !(item.path == clean_path && item.mode == mode));
    items.insert(
        0,
        RecentWorkspaceItem {
            path: clean_path,
            name: name.to_string(),
            mode: mode.to_string(),
            opened_at: Utc::now().to_rfc3339(),
        },
    );
    items.truncate(MAX_RECENT_WORKSPACES);

    let recent_file = app_data_dir.join("recent.json");
    let payload = serde_json::to_string_pretty(&items)
        .map_err(|e| AppError::internal(format!("序列化最近项目失败：{e}"), "recent.serialize"))?;
    atomic_write_bytes(&recent_file, format!("{payload}\n").as_bytes())?;
    Ok(items)
}

fn non_symlink_exists(path: &Path, expect_dir: bool) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return false;
            }
            if expect_dir {
                meta.is_dir()
            } else {
                meta.is_file()
            }
        }
        Err(_) => false,
    }
}

pub fn detect_workspace_flags(project_root: &Path) -> (bool, bool, bool) {
    let has_face = non_symlink_exists(&project_root.join("卡面.yaml"), false);
    let has_appearance = non_symlink_exists(&project_root.join("外观"), true);
    let has_settings = non_symlink_exists(&project_root.join("yggdrasill.yaml"), false);
    (has_face, has_appearance, has_settings)
}

pub fn workspace_meta_from_state(ws: &WorkspaceState) -> Option<OpenedWorkspaceMeta> {
    match ws {
        WorkspaceState::Empty => None,
        WorkspaceState::Card {
            card_path,
            project_name,
            readonly_reason,
        } => {
            let path_str = display_clean_path(card_path);
            Some(OpenedWorkspaceMeta {
                mode: "card".to_string(),
                path: path_str.clone(),
                project_root: "/项目".to_string(),
                worldbook_path: "/项目/世界书".to_string(),
                worldbook_rel_prefix: "世界书".to_string(),
                project_name: project_name.clone(),
                readonly: true,
                readonly_reason: Some(readonly_reason.clone()),
                has_face: false,
                has_appearance: false,
                has_settings: false,
            })
        }
        WorkspaceState::Directory {
            project_root,
            worldbook_path,
            project_name,
            readonly,
            readonly_reason,
        } => {
            let (has_face, has_appearance, has_settings) = detect_workspace_flags(project_root);
            let root_str = display_clean_path(project_root);
            let wb_str = display_clean_path(worldbook_path);
            Some(OpenedWorkspaceMeta {
                mode: "directory".to_string(),
                path: root_str.clone(),
                project_root: root_str,
                worldbook_path: wb_str,
                worldbook_rel_prefix: "世界书".to_string(),
                project_name: project_name.clone(),
                readonly: *readonly,
                readonly_reason: readonly_reason.clone(),
                has_face,
                has_appearance,
                has_settings,
            })
        }
    }
}

/// 纯 Rust 原生识别工作区目录（区分 `<项目根>` 与 `<项目根>/世界书`）或成品卡文件（`.json`/`.png`）。
pub fn open_workspace_native(
    input_path: &str,
    mode: Option<&str>,
) -> Result<(WorkspaceState, OpenedWorkspaceMeta, String), AppError> {
    let trimmed = input_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::bad_request(
            "工作区路径不能为空",
            "workspace.empty",
        ));
    }

    let raw_path = PathBuf::from(trimmed);
    let resolved_mode = match mode {
        Some("card") => "card",
        Some("directory") => "directory",
        _ => {
            if raw_path.is_file() {
                "card"
            } else {
                "directory"
            }
        }
    };

    if resolved_mode == "card" {
        let sym_meta = fs::symlink_metadata(&raw_path).map_err(|e| {
            AppError::bad_request(
                format!("无法访问成品卡文件（{trimmed}）：{e}"),
                "workspace.not_found",
            )
        })?;
        if sym_meta.file_type().is_symlink() {
            return Err(AppError::bad_request(
                format!("拒绝读取符号链接成品卡：{trimmed}"),
                "path.symlink",
            ));
        }
        if !sym_meta.is_file() {
            return Err(AppError::bad_request(
                format!("目标路径不是普通成品卡文件：{trimmed}"),
                "workspace.not_file",
            ));
        }
        if sym_meta.len() > MAX_CARD_BYTES {
            return Err(AppError::too_large(
                "成品卡文件超过 50 MiB 上限",
                "card.too_large",
            ));
        }
        let card_path = fs::canonicalize(&raw_path).map_err(|e| {
            AppError::bad_request(format!("无法解析成品卡路径：{e}"), "workspace.invalid")
        })?;
        let project_name = card_path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("世界树角色卡")
            .to_string();
        let readonly_reason =
            "成品卡只读模式不支持编辑、格式化或快照回滚，请先解包为本地目录".to_string();
        let recent_path = display_clean_path(&card_path);
        let ws = WorkspaceState::Card {
            card_path,
            project_name,
            readonly_reason,
        };
        let meta = workspace_meta_from_state(&ws)
            .ok_or_else(|| AppError::internal("构造工作区元数据失败", "workspace.meta"))?;
        return Ok((ws, meta, recent_path));
    }

    let meta = fs::metadata(&raw_path).map_err(|e| {
        AppError::bad_request(
            format!("目标目录不存在或不可读（{trimmed}）：{e}"),
            "workspace.not_found",
        )
    })?;
    if !meta.is_dir() {
        return Err(AppError::bad_request(
            format!("目标路径不是目录：{trimmed}"),
            "workspace.not_dir",
        ));
    }

    let real_input = fs::canonicalize(&raw_path).map_err(|e| {
        AppError::bad_request(format!("无法解析目录路径：{e}"), "workspace.invalid")
    })?;

    let nested_worldbook = real_input.join("世界书");
    let (project_root, worldbook_path) = if non_symlink_exists(&nested_worldbook, true) {
        let real_wb = fs::canonicalize(&nested_worldbook).map_err(|e| {
            AppError::bad_request(format!("无法解析世界书目录：{e}"), "workspace.invalid")
        })?;
        (real_input, real_wb)
    } else {
        let parent = real_input
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| real_input.clone());
        (parent, real_input)
    };

    let project_name = project_root
        .file_name()
        .or_else(|| worldbook_path.file_name())
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Yggdrasill")
        .to_string();
    let recent_path = display_clean_path(&project_root);
    let ws = WorkspaceState::Directory {
        project_root,
        worldbook_path,
        project_name,
        readonly: false,
        readonly_reason: None,
    };
    let meta = workspace_meta_from_state(&ws)
        .ok_or_else(|| AppError::internal("构造工作区元数据失败", "workspace.meta"))?;
    Ok((ws, meta, recent_path))
}

/// 一次批量读取当前目录工作区的全部用户文本文件（跳过 `.git`、`node_modules`、隐藏文件与符号链接）。
pub fn read_workspace_bundle(
    project_root: &Path,
    worldbook_path: &Path,
    project_name: &str,
    readonly: bool,
    readonly_reason: Option<String>,
) -> Result<WorkspaceBundle, AppError> {
    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;
    let real_worldbook = fs::canonicalize(worldbook_path)
        .map_err(|e| AppError::bad_request(format!("无效世界书目录：{e}"), "workspace.invalid"))?;

    let collected = collect_project_user_files(&real_project, &real_worldbook)?;
    let mut files = Vec::with_capacity(collected.len());
    for (rel_path, abs_path) in collected {
        let meta = fs::symlink_metadata(&abs_path).map_err(|e| {
            AppError::internal(
                format!("检查文件元信息失败（{rel_path}）：{e}"),
                "file.stat",
            )
        })?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            continue;
        }
        let content = fs::read_to_string(&abs_path).map_err(|e| {
            AppError::bad_request(
                format!("读取 UTF-8 文本失败（{rel_path}）：{e}"),
                "file.read_failed",
            )
        })?;
        let bytes = content.as_bytes();
        let sha256 = sha256_bytes(bytes);
        let size = bytes.len();
        files.push(BundleFileEntry {
            path: rel_path,
            content,
            sha256,
            size,
        });
    }

    let collected_docs = collect_reference_doc_files(&real_project)?;
    let mut reference_docs = Vec::with_capacity(collected_docs.len());
    for (rel_path, abs_path) in collected_docs {
        let meta = match fs::symlink_metadata(&abs_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_WRITE_BYTES as u64 {
            continue;
        }
        let Ok(content) = fs::read_to_string(&abs_path) else {
            continue;
        };
        let bytes = content.as_bytes();
        reference_docs.push(BundleFileEntry {
            path: rel_path,
            sha256: sha256_bytes(bytes),
            size: bytes.len(),
            content,
        });
    }

    let directories = collect_worldbook_dirs(&real_worldbook)?;
    let (has_face, has_appearance, has_settings) = detect_workspace_flags(&real_project);
    Ok(WorkspaceBundle {
        project_root: display_clean_path(&real_project),
        worldbook_path: display_clean_path(&real_worldbook),
        worldbook_rel_prefix: "世界书".to_string(),
        project_name: project_name.to_string(),
        readonly,
        readonly_reason,
        has_face,
        has_appearance,
        has_settings,
        files,
        directories,
        reference_docs,
    })
}

/// 只读取监听器报告的受管路径。已删除目录通过路径通知内存镜像清理其子树。
pub fn read_changed_files(
    project_root: &Path,
    worldbook_path: &Path,
    rel_paths: &[String],
) -> Result<ChangedFilesBatch, AppError> {
    if !non_symlink_exists(project_root, true) {
        return Err(AppError::bad_request(
            "项目目录已移除或被替换",
            "workspace.invalid",
        ));
    }
    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;
    let real_worldbook = if non_symlink_exists(worldbook_path, true) {
        fs::canonicalize(worldbook_path).ok()
    } else {
        None
    };
    let (has_face, has_appearance, has_settings) = detect_workspace_flags(project_root);
    let mut batch = ChangedFilesBatch {
        updated: Vec::new(),
        removed: Vec::new(),
        has_face,
        has_appearance,
        has_settings,
        requires_full_reload: false,
    };

    for rel in rel_paths.iter().collect::<BTreeSet<_>>() {
        let abs = match rel.as_str() {
            "世界书" => worldbook_path.to_path_buf(),
            "外观" => project_root.join("外观"),
            _ => {
                if rel.split('/').any(crate::watcher::is_ignored_component) {
                    continue;
                }
                let is_worldbook = rel.starts_with("世界书/");
                if !is_worldbook
                    && !rel.starts_with("外观/")
                    && !matches!(rel.as_str(), "卡面.yaml" | "yggdrasill.yaml")
                {
                    continue;
                }
                #[cfg(target_os = "windows")]
                if rel.contains(':') {
                    continue;
                }
                let Ok(canonical) = normalize_rel_path(rel) else {
                    continue;
                };
                if canonical != *rel {
                    continue;
                }
                let root = if is_worldbook {
                    let Some(root) = &real_worldbook else {
                        continue;
                    };
                    root
                } else {
                    &real_project
                };
                match resolve_managed_path(root.clone(), canonical, false) {
                    Ok(path) => path.abs_path,
                    Err(_) => continue,
                }
            }
        };

        match fs::symlink_metadata(&abs) {
            Ok(meta) if meta.is_dir() => {
                batch.requires_full_reload = true;
            }
            Ok(meta) if meta.is_file() && !matches!(rel.as_str(), "世界书" | "外观") => {
                let content = match fs::read_to_string(&abs) {
                    Ok(content) => content,
                    Err(err)
                        if matches!(
                            err.kind(),
                            std::io::ErrorKind::NotFound | std::io::ErrorKind::InvalidData
                        ) =>
                    {
                        batch.removed.push(rel.clone());
                        continue;
                    }
                    Err(err) => {
                        return Err(AppError::bad_request(
                            format!("读取变更文件失败（{rel}）：{err}"),
                            "file.read_failed",
                        ));
                    }
                };
                batch.updated.push(BundleFileEntry {
                    path: rel.clone(),
                    sha256: sha256_bytes(content.as_bytes()),
                    size: content.len(),
                    content,
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                batch.removed.push(rel.clone());
            }
            _ => {}
        }
    }

    Ok(batch)
}

/// 安全读取成品卡（`.json`/`.png`）原始字节，单卡上限 50 MiB，拒绝符号链接。
pub fn read_card_bytes(card_path: &str) -> Result<CardBytesResult, AppError> {
    let trimmed = card_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::bad_request(
            "成品卡文件路径不能为空",
            "card.empty_path",
        ));
    }
    let raw = PathBuf::from(trimmed);
    let meta = fs::symlink_metadata(&raw).map_err(|e| {
        AppError::not_found(
            format!("无法访问成品卡文件（{trimmed}）：{e}"),
            "card.not_found",
        )
    })?;
    if meta.file_type().is_symlink() {
        return Err(AppError::bad_request(
            format!("拒绝读取符号链接成品卡：{trimmed}"),
            "path.symlink",
        ));
    }
    if !meta.is_file() {
        return Err(AppError::bad_request(
            format!("目标路径不是普通文件：{trimmed}"),
            "file.not_regular",
        ));
    }
    if meta.len() > MAX_CARD_BYTES {
        return Err(AppError::too_large(
            "成品卡文件超过 50 MiB 上限",
            "card.too_large",
        ));
    }

    let real_path = fs::canonicalize(&raw).map_err(|e| {
        AppError::bad_request(format!("无法解析成品卡路径：{e}"), "card.invalid_path")
    })?;
    let bytes = fs::read(&real_path)
        .map_err(|e| AppError::internal(format!("读取成品卡字节失败：{e}"), "card.read_failed"))?;
    if (bytes.len() as u64) > MAX_CARD_BYTES {
        return Err(AppError::too_large(
            "成品卡文件超过 50 MiB 上限",
            "card.too_large",
        ));
    }
    if bytes.is_empty() {
        return Err(AppError::bad_request("成品卡文件为空", "card.empty"));
    }

    let sha256 = sha256_bytes(&bytes);
    let size = bytes.len();
    let encoded = BASE64_STANDARD.encode(&bytes);
    let name = real_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("card")
        .to_string();

    Ok(CardBytesResult {
        path: display_clean_path(&real_path),
        name,
        size,
        sha256,
        base64: encoded,
    })
}

/// 原子写入打包生成的角色卡 JSON（严禁写入当前 `世界书/` 内部）。
pub fn write_pack_output(
    output_path: &str,
    content: &str,
    active_worldbook: Option<&Path>,
) -> Result<WritePackOutputResult, AppError> {
    let trimmed = output_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::bad_request(
            "打包输出路径不能为空",
            "pack.invalid_output",
        ));
    }
    let raw = PathBuf::from(trimmed);
    let target = canonicalize_with_existing_ancestor(&raw);

    if let Some(wb) = active_worldbook {
        let real_wb = fs::canonicalize(wb).unwrap_or_else(|_| wb.to_path_buf());
        if is_inside_path(&real_wb, &target) {
            return Err(AppError::bad_request(
                "打包输出文件不能位于世界书目录内",
                "pack.invalid_output",
            ));
        }
    }

    if let Ok(meta) = fs::symlink_metadata(&target) {
        if meta.file_type().is_symlink() || meta.is_dir() {
            return Err(AppError::bad_request(
                format!(
                    "打包输出路径为目录或符号链接，拒绝覆盖：{}",
                    display_clean_path(&target)
                ),
                "pack.invalid_output",
            ));
        }
    }

    let bytes = content.as_bytes();
    atomic_write_bytes(&target, bytes)?;
    let final_path = fs::canonicalize(&target).unwrap_or(target);
    Ok(WritePackOutputResult {
        output_path: display_clean_path(&final_path),
        bytes: bytes.len(),
        sha256: sha256_bytes(bytes),
    })
}

fn normalize_unpacked_rel_path(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.contains('\\') {
        return Err(AppError::bad_request(
            format!("解包文件路径非法：{raw}"),
            "path.invalid",
        ));
    }
    if trimmed.starts_with('/') {
        return Err(AppError::bad_request(
            format!("解包文件禁止使用绝对路径：{raw}"),
            "path.absolute",
        ));
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(AppError::bad_request(
            format!("解包文件禁止使用绝对路径：{raw}"),
            "path.absolute",
        ));
    }
    for seg in trimmed.split('/') {
        if seg.is_empty()
            || seg == "."
            || seg == ".."
            || seg.starts_with('.')
            || DANGEROUS_SEGMENTS.contains(&seg)
        {
            return Err(AppError::bad_request(
                format!("解包文件路径包含非法段：{raw}"),
                "path.traversal",
            ));
        }
    }
    Ok(trimmed.to_string())
}

fn safe_clean_unpacked_subdir(real_out: &Path, sub_name: &str) -> Result<(), AppError> {
    let sub_path = real_out.join(sub_name);
    let meta = match fs::symlink_metadata(&sub_path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => {
            return Err(AppError::internal(
                format!("检查目录失败（{sub_name}）：{e}"),
                "unpack.clean_failed",
            ));
        }
    };
    if meta.file_type().is_symlink() {
        return Err(AppError::bad_request(
            format!("输出目录内“{sub_name}”为符号链接，拒绝清理"),
            "path.symlink",
        ));
    }
    let real_sub = fs::canonicalize(&sub_path).map_err(|e| {
        AppError::internal(
            format!("解析子目录失败（{sub_name}）：{e}"),
            "unpack.clean_failed",
        )
    })?;
    if !is_inside_path(real_out, &real_sub) || real_sub == real_out {
        return Err(AppError::bad_request(
            format!("输出目录内“{sub_name}”越界，拒绝清理"),
            "path.escape",
        ));
    }
    fs::remove_dir_all(&real_sub).map_err(|e| {
        AppError::internal(
            format!("清理子目录失败（{sub_name}）：{e}"),
            "unpack.clean_failed",
        )
    })
}

/// 原子写入解包还原的文本与可选二进制封面文件（严拒路径穿越、符号链接与未授权非空目录覆写）。
pub fn write_unpacked_files(
    output_dir: &str,
    files: &[UnpackedFileWrite],
    force: bool,
    active_worldbook: Option<&Path>,
) -> Result<WriteUnpackedFilesResult, AppError> {
    let trimmed_dir = output_dir.trim();
    if trimmed_dir.is_empty() || trimmed_dir.contains('\0') {
        return Err(AppError::bad_request(
            "解包输出目录不能为空",
            "unpack.missing_output",
        ));
    }
    if files.is_empty() {
        return Err(AppError::bad_request(
            "解包文件列表不能为空",
            "unpack.empty_files",
        ));
    }

    let raw_out = PathBuf::from(trimmed_dir);
    let resolved_out = canonicalize_with_existing_ancestor(&raw_out);
    if resolved_out.parent().is_none() {
        return Err(AppError::bad_request(
            "输出目录不能是文件系统根目录",
            "unpack.invalid_output",
        ));
    }
    if let Some(wb) = active_worldbook {
        let real_wb = fs::canonicalize(wb).unwrap_or_else(|_| wb.to_path_buf());
        if is_inside_path(&real_wb, &resolved_out) {
            return Err(AppError::bad_request(
                "解包输出目录不能位于当前世界书目录内",
                "unpack.invalid_output",
            ));
        }
    }

    // 先在内存中完成全部路径合法性与 Base64 解码校验，失败不触碰磁盘
    let mut seen = BTreeSet::new();
    let mut prepared: Vec<(String, Vec<u8>)> = Vec::with_capacity(files.len());
    for item in files {
        let rel = normalize_unpacked_rel_path(&item.path)?;
        if !seen.insert(rel.clone()) {
            return Err(AppError::bad_request(
                format!("解包文件列表存在重复路径：{rel}"),
                "unpack.duplicate_path",
            ));
        }
        let bytes = if item.base64.unwrap_or(false) {
            BASE64_STANDARD.decode(item.content.trim()).map_err(|e| {
                AppError::bad_request(
                    format!("解包二进制文件 Base64 解码失败（{rel}）：{e}"),
                    "unpack.invalid_base64",
                )
            })?
        } else {
            item.content.as_bytes().to_vec()
        };
        prepared.push((rel, bytes));
    }

    match fs::symlink_metadata(&resolved_out) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(AppError::bad_request(
                    format!(
                        "输出路径已存在且不是普通目录：{}",
                        display_clean_path(&resolved_out)
                    ),
                    "unpack.invalid_output",
                ));
            }
            let has_entries = fs::read_dir(&resolved_out)
                .map_err(|e| {
                    AppError::internal(format!("读取输出目录失败：{e}"), "unpack.readdir_failed")
                })?
                .next()
                .is_some();
            if has_entries && !force {
                return Err(AppError::bad_request(
                    format!(
                        "输出目录非空，未写入任何文件（如需覆盖还原文件请勾选强制覆写）：{}",
                        display_clean_path(&resolved_out)
                    ),
                    "unpack.exists",
                ));
            }
            if has_entries && force {
                let real_out = fs::canonicalize(&resolved_out).map_err(|e| {
                    AppError::internal(format!("解析输出目录失败：{e}"), "unpack.invalid_output")
                })?;
                safe_clean_unpacked_subdir(&real_out, "世界书")?;
                safe_clean_unpacked_subdir(&real_out, "外观")?;
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir_all(&resolved_out).map_err(|err| {
                AppError::internal(format!("创建输出目录失败：{err}"), "unpack.mkdir_failed")
            })?;
        }
        Err(e) => {
            return Err(AppError::internal(
                format!("检查输出目录失败：{e}"),
                "unpack.stat_failed",
            ));
        }
    }

    let real_out = fs::canonicalize(&resolved_out).map_err(|e| {
        AppError::internal(format!("解析输出目录失败：{e}"), "unpack.invalid_output")
    })?;

    let mut written_files = Vec::with_capacity(prepared.len());
    for (rel, bytes) in prepared {
        let mut cursor = real_out.clone();
        for seg in rel.split('/') {
            cursor.push(seg);
            if let Ok(meta) = fs::symlink_metadata(&cursor) {
                if meta.file_type().is_symlink() {
                    return Err(AppError::bad_request(
                        format!("目标路径含符号链接，拒绝写入：{rel}"),
                        "path.symlink",
                    ));
                }
            }
        }
        if !is_inside_path(&real_out, &cursor) || cursor == real_out {
            return Err(AppError::bad_request(
                format!("拟写路径越出输出目录：{rel}"),
                "path.escape",
            ));
        }
        atomic_write_bytes(&cursor, &bytes)?;
        written_files.push(rel);
    }
    written_files.sort();

    Ok(WriteUnpackedFilesResult {
        output_dir: display_clean_path(&real_out),
        written_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn setup_temp_project() -> (TempDir, PathBuf, PathBuf) {
        let dir = TempDir::new().expect("create temp dir");
        let project_root = dir.path().join("demo");
        let worldbook_path = project_root.join("世界书");
        fs::create_dir_all(worldbook_path.join("设定")).expect("create dirs");
        fs::write(worldbook_path.join("设定/世界观.yaml"), "标题: 雾港\n").expect("write sample");
        fs::write(project_root.join("卡面.yaml"), "名称: 雾港\n").expect("write face");
        (dir, project_root, worldbook_path)
    }

    #[test]
    fn read_changed_files_limits_updates_to_requested_managed_text() {
        let (tmp, project, worldbook) = setup_temp_project();
        let updated_path = "世界书/设定/世界观.yaml";
        let text = "标题: 新雾港\n";
        fs::write(worldbook.join("设定/世界观.yaml"), text).unwrap();
        fs::write(worldbook.join("设定/未请求.yaml"), "a: 1").unwrap();
        fs::write(project.join("yggdrasill.yaml"), "提及窗口: 4").unwrap();
        fs::create_dir(project.join("外观")).unwrap();
        fs::create_dir(worldbook.join("空目录")).unwrap();
        fs::write(tmp.path().join("outside.yaml"), "private: true").unwrap();

        let paths: Vec<String> = [
            updated_path,
            updated_path,
            "世界书/设定/已删除.yaml",
            "世界书/已删除目录",
            "世界书/../卡面.yaml",
            "../outside.yaml",
            "/outside.yaml",
            "README.md",
            "世界树文档/指南.md",
            "世界书/node_modules/module.txt",
        ]
        .map(str::to_owned)
        .into();
        #[cfg(unix)]
        let paths = {
            let mut paths = paths;
            use std::os::unix::fs::symlink;
            symlink(
                tmp.path().join("outside.yaml"),
                worldbook.join("设置链接.yaml"),
            )
            .unwrap();
            symlink(tmp.path(), worldbook.join("目录链接")).unwrap();
            paths.extend([
                "世界书/设置链接.yaml".into(),
                "世界书/目录链接/outside.yaml".into(),
            ]);
            paths
        };
        let batch = read_changed_files(&project, &worldbook, &paths).unwrap();
        assert_eq!(
            batch.updated,
            [BundleFileEntry {
                path: updated_path.into(),
                content: text.into(),
                sha256: sha256_bytes(text.as_bytes()),
                size: text.len(),
            }]
        );
        assert_eq!(
            batch.removed,
            ["世界书/已删除目录", "世界书/设定/已删除.yaml"]
        );
        assert!(batch.has_face && batch.has_settings && batch.has_appearance);
        assert!(!batch.requires_full_reload);

        let directory =
            read_changed_files(&project, &worldbook, &["世界书/空目录".into()]).unwrap();
        assert!(directory.requires_full_reload);
        assert!(directory.updated.is_empty());
    }

    #[test]
    fn rejects_traversal_absolute_git_and_symlink_escape() {
        let (tmp, project_root, worldbook_path) = setup_temp_project();
        let outside_file = tmp.path().join("secret.txt");
        fs::write(&outside_file, "top-secret").expect("write outside");

        assert_eq!(
            resolve_safe_path(&project_root, &worldbook_path, "../secret.txt", false)
                .unwrap_err()
                .status,
            400
        );
        assert_eq!(
            resolve_safe_path(
                &project_root,
                &worldbook_path,
                "世界书/../../secret.txt",
                false
            )
            .unwrap_err()
            .status,
            400
        );
        assert_eq!(
            resolve_safe_path(&project_root, &worldbook_path, "/etc/passwd", false)
                .unwrap_err()
                .status,
            400
        );
        assert_eq!(
            resolve_safe_path(&project_root, &worldbook_path, ".git/config", false)
                .unwrap_err()
                .status,
            400
        );

        #[cfg(unix)]
        {
            let link_path = worldbook_path.join("设定/escape.yaml");
            std::os::unix::fs::symlink(&outside_file, &link_path).expect("create symlink");
            let err = read_text_file(
                &project_root,
                &worldbook_path,
                "世界书/设定/escape.yaml",
                false,
            )
            .unwrap_err();
            assert_eq!(err.code, "path.symlink");
        }
    }

    #[test]
    fn enforces_size_limit_409_conflict_and_403_card_readonly() {
        let (_tmp, project_root, worldbook_path) = setup_temp_project();

        // 读取原文件
        let orig = read_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            false,
        )
        .expect("read");
        assert_eq!(orig.content, "标题: 雾港\n");

        // 超过 2 MiB 拒绝
        let huge = "a".repeat(MAX_WRITE_BYTES + 1);
        let too_big = write_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            &huge,
            Some(&orig.sha256),
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(too_big.status, 413);

        // 成品卡只读模式严格 403
        let card_err = write_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            "标题: 改\n",
            Some(&orig.sha256),
            WriteAccess {
                readonly: true,
                is_card: true,
                readonly_reason: None,
            },
        )
        .unwrap_err();
        assert_eq!(card_err.status, 403);

        // 过期 expected_sha256 返回 409
        let conflict = write_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            "标题: 冲突\n",
            Some(&"0".repeat(64)),
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(conflict.status, 409);

        // 正常原子写入成功且更新 sha256
        let (canonical, new_sha) = write_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            "标题: 新雾港\n",
            Some(&orig.sha256),
            WriteAccess::default(),
        )
        .expect("atomic write");
        assert_eq!(canonical, "世界书/设定/世界观.yaml");
        assert_ne!(new_sha, orig.sha256);

        let after = read_text_file(
            &project_root,
            &worldbook_path,
            "世界书/设定/世界观.yaml",
            false,
        )
        .expect("read after");
        assert_eq!(after.content, "标题: 新雾港\n");
        assert_eq!(after.sha256, new_sha);
    }

    #[test]
    fn search_skips_git_and_caps_at_200_matches() {
        let (_tmp, project_root, worldbook_path) = setup_temp_project();
        fs::create_dir_all(project_root.join(".git")).expect("mkdir .git");
        fs::write(project_root.join(".git/ignored.txt"), "雾港秘密").expect("write git");

        let mut many_lines = String::new();
        for i in 0..230 {
            many_lines.push_str(&format!("第{i}行 命中关键字\n"));
        }
        fs::write(worldbook_path.join("设定/多行.yaml"), many_lines).expect("write many");

        let res = search_files(&project_root, &worldbook_path, "命中关键字").expect("search");
        assert_eq!(res.total_matches, 230);
        assert_eq!(res.matches.len(), MAX_SEARCH_MATCHES);
        assert!(res.truncated);

        let git_res = search_files(&project_root, &worldbook_path, "雾港秘密").expect("search git");
        assert_eq!(git_res.total_matches, 0);
    }

    #[test]
    fn recent_workspaces_persists_max_12_in_app_data_dir() {
        let dir = TempDir::new().expect("temp");
        for i in 0..15 {
            record_recent_workspace(
                dir.path(),
                &format!("/tmp/proj-{i}"),
                &format!("proj-{i}"),
                "directory",
            )
            .expect("record");
        }
        let list = load_recent_workspaces(dir.path());
        assert_eq!(list.len(), MAX_RECENT_WORKSPACES);
        assert_eq!(list[0].name, "proj-14");
    }

    #[test]
    fn open_workspace_native_detects_project_root_worldbook_flags_and_card_mode() {
        let (tmp, project_root, worldbook_path) = setup_temp_project();
        fs::create_dir_all(project_root.join("外观")).expect("mkdir appearance");
        fs::write(project_root.join("yggdrasill.yaml"), "提及窗口: 4\n").expect("write settings");

        // 传入项目根
        let (ws1, meta1, _) =
            open_workspace_native(&project_root.to_string_lossy(), Some("directory"))
                .expect("open project root");
        assert!(!ws1.is_card());
        assert_eq!(meta1.mode, "directory");
        assert!(meta1.has_face);
        assert!(meta1.has_appearance);
        assert!(meta1.has_settings);
        assert_eq!(meta1.worldbook_rel_prefix, "世界书");

        // 传入子目录 世界书/
        let (_ws2, meta2, _) =
            open_workspace_native(&worldbook_path.to_string_lossy(), Some("directory"))
                .expect("open worldbook dir");
        assert_eq!(meta2.project_root, meta1.project_root);
        assert_eq!(meta2.worldbook_path, meta1.worldbook_path);

        // 成品卡只读模式
        let card_file = tmp.path().join("demo-card.json");
        fs::write(&card_file, r#"{"spec":"chara_card_v2"}"#).expect("write card");
        let (ws_card, meta_card, _) =
            open_workspace_native(&card_file.to_string_lossy(), None).expect("open card");
        assert!(ws_card.is_card());
        assert!(meta_card.readonly);
        assert_eq!(meta_card.mode, "card");
        assert_eq!(meta_card.project_name, "demo-card");
    }

    #[test]
    fn read_workspace_bundle_collects_user_files_and_skips_git_node_modules_and_symlinks() {
        let (_tmp, project_root, worldbook_path) = setup_temp_project();
        fs::create_dir_all(project_root.join(".git")).expect("mkdir .git");
        fs::write(project_root.join(".git/HEAD"), "ref: refs/heads/main\n").expect("write git");
        fs::create_dir_all(worldbook_path.join("node_modules/pkg")).expect("mkdir nm");
        fs::write(worldbook_path.join("node_modules/pkg/index.js"), "x").expect("write nm");
        fs::create_dir_all(project_root.join("外观")).expect("mkdir theme");
        fs::write(
            project_root.join("外观/主题.yaml"),
            "id: demo\nname: 示范\n",
        )
        .expect("write theme");
        fs::write(project_root.join("yggdrasill.yaml"), "提及窗口: 5\n").expect("write settings");

        #[cfg(unix)]
        {
            let outside = _tmp.path().join("outside.yaml");
            fs::write(&outside, "secret: true\n").expect("write outside");
            std::os::unix::fs::symlink(&outside, worldbook_path.join("设定/link.yaml"))
                .expect("symlink");
        }

        let bundle = read_workspace_bundle(&project_root, &worldbook_path, "demo", false, None)
            .expect("read bundle");
        assert!(bundle.has_face);
        assert!(bundle.has_appearance);
        assert!(bundle.has_settings);

        let paths: Vec<&str> = bundle.files.iter().map(|f| f.path.as_str()).collect();
        assert!(paths.contains(&"世界书/设定/世界观.yaml"));
        assert!(paths.contains(&"卡面.yaml"));
        assert!(paths.contains(&"yggdrasill.yaml"));
        assert!(paths.contains(&"外观/主题.yaml"));
        assert!(!paths
            .iter()
            .any(|p| p.contains(".git") || p.contains("node_modules") || p.contains("link.yaml")));

        let wb_entry = bundle
            .files
            .iter()
            .find(|f| f.path == "世界书/设定/世界观.yaml")
            .expect("find worldbook entry");
        assert_eq!(wb_entry.sha256, sha256_bytes(wb_entry.content.as_bytes()));
        assert_eq!(wb_entry.size, wb_entry.content.len());
    }

    #[test]
    fn read_card_bytes_and_pack_unpack_atomic_io_enforce_security_guards() {
        let (tmp, _project_root, worldbook_path) = setup_temp_project();

        // 1. read_card_bytes 读取二进制 PNG 魔数并校验 base64 / sha256
        let png_bytes: Vec<u8> = vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01];
        let png_path = tmp.path().join("sample.png");
        fs::write(&png_path, &png_bytes).expect("write png");
        let card_res = read_card_bytes(&png_path.to_string_lossy()).expect("read card bytes");
        assert_eq!(card_res.size, png_bytes.len());
        assert_eq!(card_res.sha256, sha256_bytes(&png_bytes));
        assert_eq!(
            BASE64_STANDARD
                .decode(&card_res.base64)
                .expect("decode b64"),
            png_bytes
        );

        #[cfg(unix)]
        {
            let link_card = tmp.path().join("link.png");
            std::os::unix::fs::symlink(&png_path, &link_card).expect("symlink card");
            let err = read_card_bytes(&link_card.to_string_lossy()).unwrap_err();
            assert_eq!(err.code, "path.symlink");
        }

        // 2. write_pack_output 拒绝写入 世界书/ 内，允许原子写入外部 dist/
        let bad_pack_path = worldbook_path.join("out.json");
        let pack_err = write_pack_output(
            &bad_pack_path.to_string_lossy(),
            "{}",
            Some(&worldbook_path),
        )
        .unwrap_err();
        assert_eq!(pack_err.code, "pack.invalid_output");

        let good_pack_path = tmp.path().join("dist/雾港.json");
        let pack_res = write_pack_output(
            &good_pack_path.to_string_lossy(),
            "{\"ok\":true}\n",
            Some(&worldbook_path),
        )
        .expect("write pack output");
        assert_eq!(pack_res.bytes, 12);
        assert_eq!(
            fs::read_to_string(&good_pack_path).expect("read written pack"),
            "{\"ok\":true}\n"
        );

        // 3. write_unpacked_files：拒绝路径穿越、拒绝非空目录未传 force、支持 base64 封面与 force 清理
        let unpack_dir = tmp.path().join("unpacked");
        let traversal_err = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &[UnpackedFileWrite {
                path: "../evil.txt".to_string(),
                content: "bad".to_string(),
                base64: Some(false),
            }],
            false,
            Some(&worldbook_path),
        )
        .unwrap_err();
        assert_eq!(traversal_err.code, "path.traversal");

        let files = vec![
            UnpackedFileWrite {
                path: "世界书/设定/世界观.yaml".to_string(),
                content: "标题: 雾港\n".to_string(),
                base64: Some(false),
            },
            UnpackedFileWrite {
                path: "卡面.yaml".to_string(),
                content: "名称: 雾港\n".to_string(),
                base64: Some(false),
            },
            UnpackedFileWrite {
                path: "封面.png".to_string(),
                content: BASE64_STANDARD.encode(&png_bytes),
                base64: Some(true),
            },
        ];
        let unpack_res = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &files,
            false,
            Some(&worldbook_path),
        )
        .expect("unpack write");
        assert_eq!(unpack_res.written_files.len(), 3);
        assert_eq!(
            fs::read(unpack_dir.join("封面.png")).expect("read cover"),
            png_bytes
        );

        // 非空目录未传 force 拒绝覆盖
        let exists_err = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &files,
            false,
            Some(&worldbook_path),
        )
        .unwrap_err();
        assert_eq!(exists_err.code, "unpack.exists");

        // 传 force=true 时清理旧 世界书/ 并重新写入
        fs::write(unpack_dir.join("世界书/stale.yaml"), "old").expect("write stale");
        let forced = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &files,
            true,
            Some(&worldbook_path),
        )
        .expect("forced unpack");
        assert_eq!(forced.written_files.len(), 3);
        assert!(!unpack_dir.join("世界书/stale.yaml").exists());
    }

    #[test]
    fn display_clean_path_strips_windows_verbatim_prefixes_and_preserves_unix_paths() {
        assert_eq!(
            display_clean_path(Path::new(r"\\?\C:\foo\bar")),
            r"C:\foo\bar"
        );
        assert_eq!(
            display_clean_path(Path::new(r"\\?\UNC\server\share\世界书")),
            r"\\server\share\世界书"
        );
        assert_eq!(display_clean_path(Path::new(r"C:\foo\bar")), r"C:\foo\bar");
        assert_eq!(
            display_clean_path(Path::new("/work/demo/世界书")),
            "/work/demo/世界书"
        );

        let dir = TempDir::new().expect("temp");
        let recorded =
            record_recent_workspace(dir.path(), r"\\?\C:\work\demo", "demo", "directory")
                .expect("record recent");
        assert_eq!(recorded[0].path, r"C:\work\demo");
    }

    #[test]
    fn reference_docs_are_readable_as_readonly_and_isolated_from_writes_and_user_files() {
        let (_tmp, project_root, worldbook_path) = setup_temp_project();
        fs::create_dir_all(project_root.join("世界树文档/参考")).expect("mkdir docs");
        fs::write(project_root.join("世界树文档/作者指南.md"), "# 作者指南\n").expect("write doc");
        fs::write(project_root.join("世界树文档/参考/命令.md"), "# 命令参考\n")
            .expect("write nested doc");
        fs::write(project_root.join("世界树文档/ignore.png"), [0u8; 8]).expect("write non-md");

        let user_files = collect_project_user_files(&project_root, &worldbook_path).expect("user");
        assert!(
            user_files.keys().all(|k| !k.starts_with("世界树文档/")),
            "用户世界书文件清单不得包含 世界树文档/"
        );

        let read = read_text_file(
            &project_root,
            &worldbook_path,
            "世界树文档/作者指南.md",
            false,
        )
        .expect("read doc");
        assert!(read.readonly, "世界树文档/ 读取必须强制标记为 readonly");
        assert_eq!(read.content, "# 作者指南\n");

        let write_err = write_text_file(
            &project_root,
            &worldbook_path,
            "世界树文档/作者指南.md",
            "# 篡改\n",
            None,
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(write_err.status, 403);
        assert_eq!(write_err.code, "studio.readonly_doc");

        let bundle =
            read_workspace_bundle(&project_root, &worldbook_path, "demo", false, None).expect("b");
        assert_eq!(bundle.reference_docs.len(), 2);
        assert!(bundle
            .reference_docs
            .iter()
            .any(|d| d.path == "世界树文档/参考/命令.md"));
    }
}
