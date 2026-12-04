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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub author_aux_files: Vec<BundleFileEntry>,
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ManagedFileWriteInput {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RenameManagedPathResult {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeleteManagedPathResult {
    pub deleted_paths: Vec<String>,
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

pub(crate) fn retry_windows_sharing<T>(
    mut operation: impl FnMut() -> std::io::Result<T>,
) -> std::io::Result<T> {
    #[cfg(target_os = "windows")]
    for _ in 0..4 {
        match operation() {
            Err(err)
                if err.kind() == std::io::ErrorKind::PermissionDenied
                    || matches!(err.raw_os_error(), Some(5 | 32)) =>
            {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            result => return result,
        }
    }
    operation()
}

pub(crate) fn is_link(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

pub(crate) fn optional_metadata(path: &Path) -> std::io::Result<Option<fs::Metadata>> {
    match retry_windows_sharing(|| fs::symlink_metadata(path)) {
        Ok(meta) => Ok(Some(meta)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err),
    }
}

#[cfg(target_os = "macos")]
fn is_macos_system_root_symlink(path: &Path) -> bool {
    let expected = match path.to_str() {
        Some("/var") => "private/var",
        Some("/tmp") => "private/tmp",
        Some("/etc") => "private/etc",
        _ => return false,
    };
    fs::read_link(path).ok().is_some_and(|target| {
        target == Path::new(expected) || target == Path::new("/").join(expected)
    })
}

#[cfg(not(target_os = "macos"))]
fn is_macos_system_root_symlink(_path: &Path) -> bool {
    false
}

pub(crate) fn absolute_write_target(raw: &str, code: &'static str) -> Result<PathBuf, AppError> {
    let path = Path::new(raw);
    if !path.is_absolute() || raw.contains('\0') {
        return Err(AppError::bad_request("请提供绝对路径", code));
    }
    // Strip redundant separators before inspecting link metadata (a trailing slash follows a link).
    let path: PathBuf = path.components().collect();
    #[cfg(target_os = "windows")]
    {
        use std::path::{Component, Prefix};
        for part in path.components() {
            let permitted = match part {
                Component::Prefix(prefix) => matches!(
                    prefix.kind(),
                    Prefix::Disk(_)
                        | Prefix::VerbatimDisk(_)
                        | Prefix::UNC(_, _)
                        | Prefix::VerbatimUNC(_, _)
                ),
                Component::Normal(name) => is_portable_path_component(&name.to_string_lossy()),
                _ => true,
            };
            if !permitted {
                return Err(AppError::bad_request(
                    "路径包含 Windows 非法文件名或卷前缀",
                    code,
                ));
            }
        }
    }
    let chain: Vec<_> = path.ancestors().collect();
    for part in chain.into_iter().rev() {
        match optional_metadata(part) {
            Ok(Some(meta))
                if is_link(&meta) && !(part != path && is_macos_system_root_symlink(part)) =>
            {
                return Err(AppError::bad_request("目标路径含符号链接", "path.symlink"));
            }
            Ok(_) => {}
            Err(err) => {
                return Err(AppError::bad_request(
                    format!("无法检查目标路径：{err}"),
                    code,
                ))
            }
        }
    }
    let resolved = canonicalize_with_existing_ancestor(&path);
    if resolved
        .components()
        .any(|part| part == std::path::Component::ParentDir)
    {
        return Err(AppError::bad_request("无法规范化目标路径", code));
    }
    Ok(resolved)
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

        retry_windows_sharing(|| fs::rename(&tmp_path, target))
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

const PROTECTED_MANAGED_ROOTS: [&str; 13] = [
    "",
    ".",
    "世界书",
    "外观",
    "世界树文档",
    "作者资料",
    "世界书/设定",
    "世界书/角色",
    "世界书/历史",
    "世界书/历史/事件",
    "世界书/历史/事件串",
    "世界书/历史/开局方案",
    "世界书/历史/世界线",
];

pub fn is_protected_managed_path(canonical_rel: &str) -> bool {
    let trimmed = canonical_rel.trim().trim_end_matches('/');
    if PROTECTED_MANAGED_ROOTS.contains(&trimmed) {
        return true;
    }
    if trimmed.starts_with("世界树文档/") || trimmed.starts_with("作者资料/") {
        return true;
    }
    trimmed
        .split('/')
        .any(|seg| matches!(seg, ".git" | "node_modules" | "作者资料"))
}

pub fn normalize_managed_op_path(raw_path: &str) -> Result<String, AppError> {
    let trimmed = raw_path.trim().trim_end_matches('/');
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
    if is_protected_managed_path(trimmed) {
        return Err(AppError::forbidden(
            format!("禁止修改或删除受保护目录/路径：{trimmed}"),
            "path.protected",
        ));
    }
    let canonical = normalize_rel_path(trimmed)?;
    if is_protected_managed_path(&canonical) {
        return Err(AppError::forbidden(
            format!("禁止修改或删除受保护目录/路径：{canonical}"),
            "path.protected",
        ));
    }
    Ok(canonical)
}

fn ensure_write_access(access: WriteAccess<'_>) -> Result<(), AppError> {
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
    Ok(())
}

fn assert_dir_tree_has_no_symlinks(
    dir_abs: &Path,
    rel_prefix: &str,
    collected_files: &mut Vec<String>,
) -> Result<(), AppError> {
    for entry in retry_windows_sharing(|| fs::read_dir(dir_abs)).map_err(workspace_path_error)? {
        let entry = entry.map_err(workspace_path_error)?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| AppError::bad_request("目录包含非 UTF-8 文件名", "path.invalid"))?;
        let full = entry.path();
        let meta =
            retry_windows_sharing(|| fs::symlink_metadata(&full)).map_err(workspace_path_error)?;
        if is_link(&meta) {
            return Err(AppError::bad_request(
                format!("目录内含符号链接，已拒绝操作：{rel_prefix}/{name}"),
                "path.symlink",
            ));
        }
        let child_rel = format!("{rel_prefix}/{name}");
        if meta.is_dir() {
            assert_dir_tree_has_no_symlinks(&full, &child_rel, collected_files)?;
        } else if meta.is_file() {
            collected_files.push(child_rel);
        }
    }
    Ok(())
}

fn cleanup_empty_parents(start_dir: Option<&Path>, contain_root: &Path, is_worldbook: bool) {
    let Some(mut cursor) = start_dir.map(Path::to_path_buf) else {
        return;
    };
    while cursor != contain_root && is_inside_path(contain_root, &cursor) {
        if let Ok(rel) = cursor.strip_prefix(contain_root) {
            let rel_posix = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            let canonical_dir = if is_worldbook {
                if rel_posix.is_empty() {
                    "世界书".to_string()
                } else {
                    format!("世界书/{rel_posix}")
                }
            } else {
                rel_posix
            };
            if is_protected_managed_path(&canonical_dir) {
                break;
            }
        }
        let Ok(meta) = fs::symlink_metadata(&cursor) else {
            break;
        };
        if is_link(&meta) || !meta.is_dir() {
            break;
        }
        let Ok(mut entries) = fs::read_dir(&cursor) else {
            break;
        };
        if entries.next().is_some() {
            break;
        }
        if fs::remove_dir(&cursor).is_err() {
            break;
        }
        if !cursor.pop() {
            break;
        }
    }
}

pub fn create_text_file(
    project_root: &Path,
    worldbook_path: &Path,
    rel_path: &str,
    content: &str,
    access: WriteAccess<'_>,
) -> Result<(String, String), AppError> {
    ensure_write_access(access)?;
    if content.len() > MAX_WRITE_BYTES {
        return Err(AppError::too_large(
            "文件内容超出 2 MiB 上限",
            "file.too_large",
        ));
    }
    let canonical = normalize_managed_op_path(rel_path)?;
    let resolved = resolve_safe_path(project_root, worldbook_path, &canonical, false)?;
    if optional_metadata(&resolved.abs_path)
        .map_err(|e| AppError::internal(format!("检查目标路径失败：{e}"), "file.stat_failed"))?
        .is_some()
    {
        return Err(AppError::conflict(
            format!("目标路径已存在：{}", resolved.canonical_rel),
            "file.exists",
        ));
    }
    atomic_write_bytes(&resolved.abs_path, content.as_bytes())?;
    let sha = sha256_bytes(content.as_bytes());
    Ok((resolved.canonical_rel, sha))
}

pub fn create_text_files(
    project_root: &Path,
    worldbook_path: &Path,
    files: &[ManagedFileWriteInput],
    access: WriteAccess<'_>,
) -> Result<Vec<String>, AppError> {
    ensure_write_access(access)?;
    if files.is_empty() {
        return Err(AppError::bad_request(
            "新建文件列表不能为空",
            "file.empty_batch",
        ));
    }

    let mut planned: Vec<(ResolvedSafePath, &str)> = Vec::with_capacity(files.len());
    let mut seen: BTreeSet<String> = BTreeSet::new();

    for item in files {
        if item.content.len() > MAX_WRITE_BYTES {
            return Err(AppError::too_large(
                format!("文件内容超出 2 MiB 上限：{}", item.path),
                "file.too_large",
            ));
        }
        let canonical = normalize_managed_op_path(&item.path)?;
        if !seen.insert(canonical.clone()) {
            return Err(AppError::conflict(
                format!("批量新建包含重复路径：{canonical}"),
                "file.exists",
            ));
        }
        let resolved = resolve_safe_path(project_root, worldbook_path, &canonical, false)?;
        if optional_metadata(&resolved.abs_path)
            .map_err(|e| AppError::internal(format!("检查目标路径失败：{e}"), "file.stat_failed"))?
            .is_some()
        {
            return Err(AppError::conflict(
                format!("目标路径已存在：{}", resolved.canonical_rel),
                "file.exists",
            ));
        }
        planned.push((resolved, item.content.as_str()));
    }

    // 防止同批中一个文件路径与另一文件的父目录冲突
    for (i, (left, _)) in planned.iter().enumerate() {
        let prefix = format!("{}/", left.canonical_rel);
        for (j, (right, _)) in planned.iter().enumerate() {
            if i != j && right.canonical_rel.starts_with(&prefix) {
                return Err(AppError::conflict(
                    format!(
                        "路径冲突：{} 与 {}",
                        left.canonical_rel, right.canonical_rel
                    ),
                    "file.conflict",
                ));
            }
        }
    }

    let mut written = Vec::with_capacity(planned.len());
    for (resolved, content) in planned {
        atomic_write_bytes(&resolved.abs_path, content.as_bytes())?;
        written.push(resolved.canonical_rel);
    }
    Ok(written)
}

pub fn rename_managed_path(
    project_root: &Path,
    worldbook_path: &Path,
    from_rel: &str,
    to_rel: &str,
    access: WriteAccess<'_>,
) -> Result<RenameManagedPathResult, AppError> {
    ensure_write_access(access)?;
    let from_canon = normalize_managed_op_path(from_rel)?;
    let to_canon = normalize_managed_op_path(to_rel)?;
    if from_canon == to_canon {
        return Err(AppError::bad_request("目标路径与原路径相同", "path.same"));
    }
    if to_canon.starts_with(&format!("{from_canon}/")) {
        return Err(AppError::bad_request(
            "不能将目录移动到其自身子目录中",
            "path.into_self",
        ));
    }

    let from_resolved = resolve_safe_path(project_root, worldbook_path, &from_canon, true)?;
    let to_resolved = resolve_safe_path(project_root, worldbook_path, &to_canon, false)?;

    if optional_metadata(&to_resolved.abs_path)
        .map_err(|e| AppError::internal(format!("检查目标路径失败：{e}"), "file.stat_failed"))?
        .is_some()
    {
        return Err(AppError::conflict(
            format!("目标路径已存在：{}", to_resolved.canonical_rel),
            "file.exists",
        ));
    }

    let from_meta = fs::symlink_metadata(&from_resolved.abs_path)
        .map_err(|e| AppError::not_found(format!("源路径不存在：{e}"), "file.not_found"))?;
    if is_link(&from_meta) {
        return Err(AppError::bad_request(
            format!("禁止重命名符号链接：{}", from_resolved.canonical_rel),
            "path.symlink",
        ));
    }
    if from_meta.is_dir() {
        let mut ignored = Vec::new();
        assert_dir_tree_has_no_symlinks(
            &from_resolved.abs_path,
            &from_resolved.canonical_rel,
            &mut ignored,
        )?;
    }

    if let Some(parent) = to_resolved.abs_path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            AppError::internal(format!("创建目标父目录失败：{e}"), "file.mkdir_failed")
        })?;
    }
    retry_windows_sharing(|| fs::rename(&from_resolved.abs_path, &to_resolved.abs_path))
        .map_err(|e| AppError::internal(format!("重命名失败：{e}"), "file.rename"))?;

    cleanup_empty_parents(
        from_resolved.abs_path.parent(),
        &from_resolved.contain_root,
        from_resolved.canonical_rel.starts_with("世界书/"),
    );

    Ok(RenameManagedPathResult {
        from: from_resolved.canonical_rel,
        to: to_resolved.canonical_rel,
    })
}

pub fn delete_managed_path(
    project_root: &Path,
    worldbook_path: &Path,
    rel_path: &str,
    access: WriteAccess<'_>,
) -> Result<DeleteManagedPathResult, AppError> {
    ensure_write_access(access)?;
    let canonical = normalize_managed_op_path(rel_path)?;
    let resolved = resolve_safe_path(project_root, worldbook_path, &canonical, true)?;
    let meta = fs::symlink_metadata(&resolved.abs_path)
        .map_err(|e| AppError::not_found(format!("目标不存在：{e}"), "file.not_found"))?;
    if is_link(&meta) {
        return Err(AppError::bad_request(
            format!("禁止删除符号链接：{}", resolved.canonical_rel),
            "path.symlink",
        ));
    }

    let mut deleted_paths = Vec::new();
    if meta.is_file() {
        retry_windows_sharing(|| fs::remove_file(&resolved.abs_path))
            .map_err(|e| AppError::internal(format!("删除文件失败：{e}"), "file.delete_failed"))?;
        deleted_paths.push(resolved.canonical_rel.clone());
    } else if meta.is_dir() {
        assert_dir_tree_has_no_symlinks(
            &resolved.abs_path,
            &resolved.canonical_rel,
            &mut deleted_paths,
        )?;
        deleted_paths.sort();
        retry_windows_sharing(|| fs::remove_dir_all(&resolved.abs_path))
            .map_err(|e| AppError::internal(format!("删除目录失败：{e}"), "file.delete_failed"))?;
    } else {
        return Err(AppError::bad_request(
            format!("目标不是普通文件或目录：{}", resolved.canonical_rel),
            "file.not_regular",
        ));
    }

    cleanup_empty_parents(
        resolved.abs_path.parent(),
        &resolved.contain_root,
        resolved.canonical_rel.starts_with("世界书/"),
    );

    Ok(DeleteManagedPathResult { deleted_paths })
}

pub fn apply_managed_file_batch(
    project_root: &Path,
    worldbook_path: &Path,
    writes: &[ManagedFileWriteInput],
    deletes: &[String],
    access: WriteAccess<'_>,
) -> Result<(), AppError> {
    ensure_write_access(access)?;

    let mut resolved_writes = Vec::with_capacity(writes.len());
    for item in writes {
        if item.content.len() > MAX_WRITE_BYTES {
            return Err(AppError::too_large(
                format!("文件内容超出 2 MiB 上限：{}", item.path),
                "file.too_large",
            ));
        }
        let canonical = normalize_managed_op_path(&item.path)?;
        let resolved = resolve_safe_path(project_root, worldbook_path, &canonical, false)?;
        resolved_writes.push((resolved, item.content.as_str()));
    }

    let mut resolved_deletes = Vec::with_capacity(deletes.len());
    for rel in deletes {
        let canonical = normalize_managed_op_path(rel)?;
        let resolved = resolve_safe_path(project_root, worldbook_path, &canonical, false)?;
        resolved_deletes.push(resolved);
    }

    for (resolved, content) in resolved_writes {
        atomic_write_bytes(&resolved.abs_path, content.as_bytes())?;
    }

    for resolved in resolved_deletes {
        if let Some(meta) = optional_metadata(&resolved.abs_path)
            .map_err(|e| AppError::internal(format!("检查待删文件失败：{e}"), "file.stat_failed"))?
        {
            if is_link(&meta) || !meta.is_file() {
                return Err(AppError::bad_request(
                    format!("拒绝删除非普通文件：{}", resolved.canonical_rel),
                    "file.not_regular",
                ));
            }
            retry_windows_sharing(|| fs::remove_file(&resolved.abs_path)).map_err(|e| {
                AppError::internal(format!("删除文件失败：{e}"), "file.delete_failed")
            })?;
            cleanup_empty_parents(
                resolved.abs_path.parent(),
                &resolved.contain_root,
                resolved.canonical_rel.starts_with("世界书/"),
            );
        }
    }

    Ok(())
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
        #[cfg(target_os = "windows")]
        if !is_portable_path_component(seg) {
            return Err(AppError::bad_request(
                "路径包含 Windows 非法文件名",
                "path.invalid",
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

fn canonical_workspace_dir(path: &Path) -> Result<PathBuf, AppError> {
    if !optional_metadata(path)
        .map_err(workspace_path_error)?
        .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
    {
        return Err(AppError::bad_request(
            "工作区目录已移除或被替换",
            "workspace.invalid",
        ));
    }
    retry_windows_sharing(|| fs::canonicalize(path)).map_err(workspace_path_error)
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

    let real_project = canonical_workspace_dir(project_root)?;
    let real_worldbook = canonical_workspace_dir(worldbook_path)?;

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
        match retry_windows_sharing(|| fs::symlink_metadata(&cursor)) {
            Ok(meta) => {
                if is_link(&meta) {
                    return Err(AppError::bad_request(
                        format!("禁止访问符号链接：{canonical_rel}"),
                        "path.symlink",
                    ));
                }
                let real_cursor =
                    retry_windows_sharing(|| fs::canonicalize(&cursor)).map_err(|e| {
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
    if is_link(&meta) || !meta.is_file() {
        return Err(AppError::bad_request(
            format!("目标不是普通文件：{}", resolved.canonical_rel),
            "file.not_regular",
        ));
    }
    let entry = bundle_text(&resolved.abs_path, &resolved.canonical_rel)
        .map_err(|err| bundle_read_error(&resolved.canonical_rel, err))?;
    let effective_readonly = readonly || is_reference_doc_path(&resolved.canonical_rel);
    Ok(FileContent {
        path: resolved.canonical_rel,
        content: entry.content,
        sha256: entry.sha256,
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
            if is_link(&meta) || !meta.is_file() {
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

fn workspace_path_error(err: std::io::Error) -> AppError {
    AppError::internal(format!("枚举工作区路径失败：{err}"), "fs.readdir_failed")
}

fn walk_managed_dir(
    dir_abs: &Path,
    rel_prefix: &str,
    visit: &mut impl FnMut(String, PathBuf, bool),
) -> Result<(), AppError> {
    for entry in retry_windows_sharing(|| fs::read_dir(dir_abs)).map_err(workspace_path_error)? {
        let entry = entry.map_err(workspace_path_error)?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| AppError::bad_request("工作区包含非 UTF-8 文件名", "path.invalid"))?;
        if name == "node_modules" || name.starts_with('.') {
            continue;
        }
        let full = entry.path();
        let meta =
            retry_windows_sharing(|| fs::symlink_metadata(&full)).map_err(workspace_path_error)?;
        if is_link(&meta) {
            continue;
        }
        let rel = format!("{rel_prefix}/{name}");
        if meta.is_dir() {
            walk_managed_dir(&full, &rel, visit)?;
            visit(rel, full, true);
        } else if meta.is_file() {
            visit(rel, full, false);
        }
    }
    Ok(())
}

/// 枚举当前项目全部可管理用户文件（世界书/**、外观/**、卡面.yaml、yggdrasill.yaml）。
pub fn collect_project_user_files(
    project_root: &Path,
    worldbook_path: &Path,
) -> Result<BTreeMap<String, PathBuf>, AppError> {
    let project_root = canonical_workspace_dir(project_root)?;
    let worldbook_path = canonical_workspace_dir(worldbook_path)?;
    let mut files = BTreeMap::new();
    {
        let mut visit = |rel, path, is_dir: bool| {
            if !is_dir {
                files.insert(rel, path);
            }
        };
        walk_managed_dir(&worldbook_path, "世界书", &mut visit)?;
        let appearance = project_root.join("外观");
        if optional_metadata(&appearance)
            .map_err(workspace_path_error)?
            .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
        {
            walk_managed_dir(&appearance, "外观", &mut visit)?;
        }
    }
    for name in ["卡面.yaml", "yggdrasill.yaml"] {
        let full = project_root.join(name);
        if optional_metadata(&full)
            .map_err(workspace_path_error)?
            .is_some_and(|meta| !is_link(&meta) && meta.is_file())
        {
            files.insert(name.to_string(), full);
        }
    }
    Ok(files)
}

/// 枚举世界书全部受管子目录（含空目录）。
pub fn collect_worldbook_dirs(worldbook_path: &Path) -> Result<Vec<String>, AppError> {
    collect_managed_dirs(worldbook_path, "世界书")
}

pub(crate) fn collect_appearance_dirs(project_root: &Path) -> Result<Vec<String>, AppError> {
    let appearance = project_root.join("外观");
    if optional_metadata(&appearance)
        .map_err(workspace_path_error)?
        .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
    {
        collect_managed_dirs(&appearance, "外观")
    } else {
        Ok(Vec::new())
    }
}

fn collect_managed_dirs(path: &Path, prefix: &str) -> Result<Vec<String>, AppError> {
    let mut dirs = vec![prefix.to_string()];
    walk_managed_dir(path, prefix, &mut |rel, _, is_dir| {
        if is_dir {
            dirs.push(rel);
        }
    })?;
    dirs.sort();
    Ok(dirs)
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
        if !is_link(&meta) && meta.is_dir() {
            if let Ok(real_docs) = fs::canonicalize(&docs_dir) {
                if is_inside_path(&real_project, &real_docs) {
                    walk_managed_dir(&real_docs, "世界树文档", &mut |rel, abs, is_dir| {
                        if !is_dir && rel.to_ascii_lowercase().ends_with(".md") {
                            docs.insert(rel, abs);
                        }
                    })?;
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
        if is_link(&meta) || !meta.is_file() || meta.len() > MAX_SEARCH_FILE_BYTES {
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
    let values: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap_or_default();
    let mut seen = BTreeSet::new();
    values
        .into_iter()
        .filter_map(|value| serde_json::from_value::<RecentWorkspaceItem>(value).ok())
        .filter(|item| {
            !item.path.trim().is_empty()
                && !item.path.contains('\0')
                && matches!(item.mode.as_str(), "directory" | "card")
        })
        .map(|mut item| {
            item.path = display_clean_path(Path::new(&item.path));
            item
        })
        .filter(|item| seen.insert((recent_path_key(&item.path), item.mode.clone())))
        .take(MAX_RECENT_WORKSPACES)
        .collect()
}

fn recent_path_key(path: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        path.replace('/', "\\").to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_owned()
    }
}

pub fn record_recent_workspace(
    app_data_dir: &Path,
    path: &str,
    name: &str,
    mode: &str,
) -> Result<Vec<RecentWorkspaceItem>, AppError> {
    let clean_path = display_clean_path(Path::new(path));
    let mut items = load_recent_workspaces(app_data_dir);
    let key = recent_path_key(&clean_path);
    items.retain(|item| recent_path_key(&item.path) != key || item.mode != mode);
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
            if is_link(&meta) {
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
        if is_link(&sym_meta) {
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

fn is_managed_text(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            ["yaml", "yml", "txt", "css", "md", "json"]
                .iter()
                .any(|text| ext.eq_ignore_ascii_case(text))
        })
}

fn bundle_text(path: &Path, rel: &str) -> std::io::Result<BundleFileEntry> {
    let bytes = retry_windows_sharing(|| fs::read(path))?;
    Ok(BundleFileEntry {
        path: rel.to_string(),
        content: String::from_utf8_lossy(&bytes).into_owned(),
        sha256: sha256_bytes(&bytes),
        size: bytes.len(),
    })
}

fn bundle_read_error(rel: &str, err: std::io::Error) -> AppError {
    AppError::bad_request(format!("读取文本失败（{rel}）：{err}"), "file.read_failed")
}

fn read_author_aux_files(project_root: &Path) -> Result<Vec<BundleFileEntry>, AppError> {
    let author_root = project_root.join("作者资料");
    if !optional_metadata(&author_root)
        .map_err(workspace_path_error)?
        .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
    {
        return Ok(Vec::new());
    }
    let mut inputs = BTreeMap::new();
    let sources = author_root.join("出处");
    if optional_metadata(&sources)
        .map_err(workspace_path_error)?
        .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
    {
        for entry in
            retry_windows_sharing(|| fs::read_dir(&sources)).map_err(workspace_path_error)?
        {
            let entry = entry.map_err(workspace_path_error)?;
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "yaml") {
                if let Some(name) = entry
                    .file_name()
                    .to_str()
                    .filter(|name| !name.starts_with('.'))
                {
                    inputs.insert(format!("作者资料/出处/{name}"), path);
                }
            }
        }
    }
    let pending = author_root.join("暂存");
    if optional_metadata(&pending)
        .map_err(workspace_path_error)?
        .is_some_and(|meta| !is_link(&meta) && meta.is_dir())
    {
        inputs.insert(
            "作者资料/暂存/暂存清单.yaml".to_string(),
            pending.join("暂存清单.yaml"),
        );
    }
    let mut entries = Vec::new();
    for (rel, path) in inputs {
        if optional_metadata(&path)
            .map_err(workspace_path_error)?
            .is_some_and(|meta| !is_link(&meta) && meta.is_file())
        {
            entries.push(bundle_text(&path, &rel).map_err(|err| bundle_read_error(&rel, err))?);
        }
    }
    Ok(entries)
}

/// 一次批量读取当前目录工作区的全部用户文本文件（跳过 `.git`、`node_modules`、隐藏文件与符号链接）。
pub fn read_workspace_bundle(
    project_root: &Path,
    worldbook_path: &Path,
    project_name: &str,
    readonly: bool,
    readonly_reason: Option<String>,
) -> Result<WorkspaceBundle, AppError> {
    let real_project = canonical_workspace_dir(project_root)?;
    let real_worldbook = canonical_workspace_dir(worldbook_path)?;

    let collected = collect_project_user_files(&real_project, &real_worldbook)?;
    let mut files = Vec::with_capacity(collected.len());
    for (rel_path, abs_path) in collected {
        if is_managed_text(&abs_path) {
            files.push(
                bundle_text(&abs_path, &rel_path)
                    .map_err(|err| bundle_read_error(&rel_path, err))?,
            );
        }
    }

    let collected_docs = collect_reference_doc_files(&real_project)?;
    let mut reference_docs = Vec::with_capacity(collected_docs.len());
    for (rel_path, abs_path) in collected_docs {
        let meta = match fs::symlink_metadata(&abs_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if is_link(&meta) || !meta.is_file() || meta.len() > MAX_WRITE_BYTES as u64 {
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
        author_aux_files: read_author_aux_files(&real_project)?,
    })
}

/// 只读取监听器报告的受管路径。已删除目录通过路径通知内存镜像清理其子树。
pub fn read_changed_files(
    project_root: &Path,
    worldbook_path: &Path,
    rel_paths: &[String],
) -> Result<ChangedFilesBatch, AppError> {
    let real_project = canonical_workspace_dir(project_root)?;
    let real_worldbook = optional_metadata(worldbook_path)
        .map_err(workspace_path_error)?
        .filter(|meta| !is_link(meta) && meta.is_dir())
        .map(|_| retry_windows_sharing(|| fs::canonicalize(worldbook_path)))
        .transpose()
        .map_err(workspace_path_error)?;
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
                let Ok(canonical) = normalize_rel_path(rel) else {
                    continue;
                };
                if canonical != *rel {
                    continue;
                }
                let root = if is_worldbook {
                    let Some(root) = &real_worldbook else {
                        batch.removed.push(rel.clone());
                        continue;
                    };
                    root
                } else {
                    &real_project
                };
                match resolve_managed_path(root.clone(), canonical, false) {
                    Ok(path) => path.abs_path,
                    Err(err) if matches!(err.code.as_str(), "path.symlink" | "path.escape") => {
                        batch.removed.push(rel.clone());
                        continue;
                    }
                    Err(err) => return Err(err),
                }
            }
        };

        match optional_metadata(&abs).map_err(|err| bundle_read_error(rel, err))? {
            Some(meta) if is_link(&meta) => batch.removed.push(rel.clone()),
            Some(meta) if meta.is_dir() => batch.requires_full_reload = true,
            Some(meta) if meta.is_file() && is_managed_text(&abs) => match bundle_text(&abs, rel) {
                Ok(entry) => batch.updated.push(entry),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    batch.removed.push(rel.clone())
                }
                Err(err) => return Err(bundle_read_error(rel, err)),
            },
            None => batch.removed.push(rel.clone()),
            _ if is_managed_text(&abs) || matches!(rel.as_str(), "世界书" | "外观") => {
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
    if is_link(&meta) {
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

/// 原子写入打包生成的角色卡字节（支持 `.json` / `.png`，严禁写入当前 `世界书/` 内部）。
pub fn write_pack_output_bytes(
    output_path: &str,
    bytes: &[u8],
    active_worldbook: Option<&Path>,
) -> Result<WritePackOutputResult, AppError> {
    let trimmed = output_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::bad_request(
            "打包输出路径不能为空",
            "pack.invalid_output",
        ));
    }
    if bytes.is_empty() {
        return Err(AppError::bad_request(
            "打包输出内容不能为空",
            "pack.empty_output",
        ));
    }
    if (bytes.len() as u64) > MAX_CARD_BYTES {
        return Err(AppError::too_large(
            "打包输出超过 50 MiB 上限",
            "pack.too_large",
        ));
    }
    let target = absolute_write_target(trimmed, "pack.invalid_output")?;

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
        if is_link(&meta) || meta.is_dir() {
            return Err(AppError::bad_request(
                format!(
                    "打包输出路径为目录或符号链接，拒绝覆盖：{}",
                    display_clean_path(&target)
                ),
                "pack.invalid_output",
            ));
        }
    }

    atomic_write_bytes(&target, bytes)?;
    let final_path = fs::canonicalize(&target).unwrap_or(target);
    Ok(WritePackOutputResult {
        output_path: display_clean_path(&final_path),
        bytes: bytes.len(),
        sha256: sha256_bytes(bytes),
    })
}

/// 原子写入打包生成的角色卡 JSON（严禁写入当前 `世界书/` 内部）。
pub fn write_pack_output(
    output_path: &str,
    content: &str,
    active_worldbook: Option<&Path>,
) -> Result<WritePackOutputResult, AppError> {
    write_pack_output_bytes(output_path, content.as_bytes(), active_worldbook)
}

pub(crate) fn is_portable_path_component(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end_matches(' ')
        .to_ascii_uppercase();
    let reserved = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    });
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !reserved
        && !name
            .chars()
            .any(|ch| ch <= '\u{1f}' || "<>:\"/\\|?*".contains(ch))
}

fn unpack_path_components(raw: &str) -> Result<Option<Vec<&str>>, AppError> {
    if raw.starts_with('/') || raw.as_bytes().get(1) == Some(&b':') {
        return Err(AppError::bad_request(
            "解包文件禁止使用绝对路径",
            "path.absolute",
        ));
    }
    let parts: Vec<_> = raw.split('/').collect();
    if parts
        .iter()
        .any(|part| matches!(*part, "." | "..") || DANGEROUS_SEGMENTS.contains(part))
    {
        return Err(AppError::bad_request(
            "解包文件路径含非法段",
            "path.traversal",
        ));
    }
    if parts
        .iter()
        .any(|part| part.len() > 255 || !is_portable_path_component(part))
    {
        return Err(AppError::bad_request(
            format!("解包文件名非法：{raw}"),
            "path.invalid",
        ));
    }
    // Historical CLI bundles could contain .gitkeep and other dotfiles.
    Ok((!parts.iter().any(|part| part.starts_with('.'))).then_some(parts))
}

#[derive(Default)]
pub struct UnpackContext<'a> {
    pub input_card: Option<&'a Path>,
    pub active_project: Option<&'a Path>,
    pub active_worldbook: Option<&'a Path>,
}

fn unpack_io(err: std::io::Error) -> AppError {
    AppError::internal(format!("解包文件系统操作失败：{err}"), "unpack.io")
}

fn unpack_metadata(path: &Path) -> Result<Option<fs::Metadata>, AppError> {
    let meta = optional_metadata(path).map_err(unpack_io)?;
    if meta.as_ref().is_some_and(is_link) {
        return Err(AppError::bad_request("解包目标含符号链接", "path.symlink"));
    }
    Ok(meta)
}

fn create_unpack_parents(path: &Path, created: &mut Vec<PathBuf>) -> Result<(), AppError> {
    let mut missing = Vec::new();
    for part in path.ancestors() {
        if unpack_metadata(part)?.is_some() {
            break;
        }
        missing.push(part);
    }
    for dir in missing.into_iter().rev() {
        fs::create_dir(dir).map_err(unpack_io)?;
        created.push(dir.to_path_buf());
    }
    Ok(())
}

fn exchange_unpacked(
    output: &Path,
    stage: &Path,
    backup: &Path,
    units: &BTreeSet<String>,
    rename: impl Fn(&Path, &Path) -> std::io::Result<()>,
) -> Result<(), AppError> {
    let mut saved = Vec::new();
    let mut installed = Vec::new();
    let mut created = Vec::new();
    let result = (|| {
        for rel in units {
            let target = output.join(rel);
            if unpack_metadata(&target)?.is_some() {
                let old = backup.join(rel);
                fs::create_dir_all(old.parent().expect("backup parent")).map_err(unpack_io)?;
                rename(&target, &old).map_err(unpack_io)?;
                saved.push(rel);
            }
        }
        for rel in units {
            let pending = stage.join(rel);
            if pending.exists() {
                let target = output.join(rel);
                create_unpack_parents(target.parent().expect("output parent"), &mut created)?;
                rename(&pending, &target).map_err(unpack_io)?;
                installed.push(rel);
            }
        }
        Ok(())
    })();
    if result.is_err() {
        let mut rollback_error = None;
        for rel in installed.into_iter().rev() {
            if let Err(err) =
                retry_windows_sharing(|| fs::rename(output.join(rel), stage.join(rel)))
            {
                rollback_error = Some(err);
            }
        }
        for rel in saved.into_iter().rev() {
            let target = output.join(rel);
            let restored = match optional_metadata(&target) {
                Ok(None) => retry_windows_sharing(|| fs::rename(backup.join(rel), &target)),
                Ok(Some(_)) => Err(std::io::Error::new(
                    std::io::ErrorKind::AlreadyExists,
                    "还原路径被占用",
                )),
                Err(err) => Err(err),
            };
            if let Err(err) = restored {
                rollback_error = Some(err);
            }
        }
        for dir in created.into_iter().rev() {
            let _ = fs::remove_dir(dir);
        }
        if let Some(err) = rollback_error {
            return Err(AppError::internal(
                format!(
                    "解包交换失败，旧稿备份保留在 {}：{err}",
                    display_clean_path(backup)
                ),
                "unpack.rollback_failed",
            ));
        }
    }
    result
}

/// 在同卷暂存完整输出，再交换世界书、外观与覆盖文件。
pub fn write_unpacked_files(
    output_dir: &str,
    files: &[UnpackedFileWrite],
    force: bool,
    context: UnpackContext<'_>,
) -> Result<WriteUnpackedFilesResult, AppError> {
    let output = absolute_write_target(output_dir.trim(), "unpack.invalid_output")?;
    if output.parent().is_none() {
        return Err(AppError::bad_request(
            "输出目录不能是文件系统根目录",
            "unpack.invalid_output",
        ));
    }
    let contains_active = [context.active_project, context.active_worldbook]
        .into_iter()
        .flatten()
        .any(|active| is_inside_path(&output, &canonicalize_with_existing_ancestor(active)));
    let inside_worldbook = context
        .active_worldbook
        .is_some_and(|wb| is_inside_path(&canonicalize_with_existing_ancestor(wb), &output));
    if contains_active || inside_worldbook {
        return Err(AppError::bad_request(
            "输出与当前工作区冲突，请先切换目录",
            "unpack.invalid_output",
        ));
    }
    if let Some(input) = context.input_card {
        let input = absolute_write_target(&input.to_string_lossy(), "unpack.invalid_input")?;
        if is_inside_path(&output, &input) {
            return Err(AppError::bad_request(
                "输出目录包含输入成品卡",
                "unpack.invalid_output",
            ));
        }
    }
    if files.is_empty() {
        return Err(AppError::bad_request(
            "解包文件列表不能为空",
            "unpack.empty_files",
        ));
    }

    let mut units = BTreeSet::new();
    // A folded prefix records its original spelling and whether it is a directory.
    let mut paths = BTreeMap::new();
    let mut prepared = BTreeMap::new();
    for item in files {
        let Some(parts) = unpack_path_components(&item.path)? else {
            continue;
        };
        let root = parts[0];
        let replace_tree = matches!(root, "世界书" | "外观");
        if replace_tree && parts.len() == 1 {
            return Err(AppError::bad_request(
                "世界书与外观必须是目录",
                "path.invalid",
            ));
        }
        let mut prefix = String::new();
        for (i, part) in parts.iter().enumerate() {
            if i > 0 {
                prefix.push('/');
            }
            prefix.push_str(part);
            let dir = i + 1 < parts.len();
            if let Some((previous, previous_dir)) =
                paths.insert(prefix.to_uppercase(), (prefix.clone(), dir))
            {
                if previous != prefix || !dir || !previous_dir {
                    return Err(AppError::bad_request(
                        format!("解包路径重名或类型冲突：{prefix}"),
                        "unpack.duplicate_path",
                    ));
                }
            }
            if let Some(meta) = unpack_metadata(&output.join(&prefix))? {
                if (dir && !meta.is_dir()) || (!dir && !meta.is_file()) {
                    return Err(AppError::bad_request(
                        format!("解包目标类型冲突：{prefix}"),
                        "unpack.target_conflict",
                    ));
                }
            }
        }

        let bytes = if item.base64.unwrap_or(false) {
            BASE64_STANDARD.decode(item.content.trim()).map_err(|e| {
                AppError::bad_request(
                    format!("解包二进制文件 Base64 解码失败（{prefix}）：{e}"),
                    "unpack.invalid_base64",
                )
            })?
        } else {
            item.content.as_bytes().to_vec()
        };
        units.insert(if replace_tree {
            root.to_string()
        } else {
            prefix.clone()
        });
        prepared.insert(prefix, bytes);
    }
    if prepared.is_empty() {
        return Ok(WriteUnpackedFilesResult {
            output_dir: display_clean_path(&output),
            written_files: Vec::new(),
        });
    }

    if let Some(meta) = unpack_metadata(&output)? {
        if !meta.is_dir() {
            return Err(AppError::bad_request(
                "解包输出路径不是目录",
                "unpack.invalid_output",
            ));
        }
        if !force
            && fs::read_dir(&output)
                .map_err(unpack_io)?
                .next()
                .transpose()
                .map_err(unpack_io)?
                .is_some()
        {
            return Err(AppError::bad_request(
                "输出目录非空，请勾选强制覆写",
                "unpack.exists",
            ));
        }
        if force {
            for name in ["世界书", "外观"] {
                if let Some(meta) = unpack_metadata(&output.join(name))? {
                    if !meta.is_dir() {
                        return Err(AppError::bad_request(
                            format!("解包目标不是目录：{name}"),
                            "unpack.target_conflict",
                        ));
                    }
                    units.insert(name.to_string());
                }
            }
        }
    }

    let id = Uuid::new_v4().simple();
    let stage = output.join(format!(".ygg-unpack-{id}"));
    let backup = output.join(format!(".ygg-unpack-bak-{id}"));
    let mut output_dirs = Vec::new();
    let mut stage_created = false;
    let mut backup_created = false;
    let result = (|| {
        create_unpack_parents(&output, &mut output_dirs)?;
        fs::create_dir(&stage).map_err(unpack_io)?;
        stage_created = true;
        for (rel, bytes) in &prepared {
            let target = stage.join(rel);
            fs::create_dir_all(target.parent().expect("stage parent")).map_err(unpack_io)?;
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)
                .map_err(unpack_io)?;
            file.write_all(bytes)
                .and_then(|_| file.sync_all())
                .map_err(unpack_io)?;
        }
        fs::create_dir(&backup).map_err(unpack_io)?;
        backup_created = true;
        exchange_unpacked(&output, &stage, &backup, &units, |from, to| {
            retry_windows_sharing(|| fs::rename(from, to))
        })
    })();
    let keep_backup = result
        .as_ref()
        .is_err_and(|err| err.code == "unpack.rollback_failed");
    let cleanup_stage = if stage_created {
        retry_windows_sharing(|| fs::remove_dir_all(&stage))
    } else {
        Ok(())
    };
    let cleanup_backup = if backup_created && !keep_backup {
        retry_windows_sharing(|| fs::remove_dir_all(&backup))
    } else {
        Ok(())
    };
    if result.is_err() {
        for dir in output_dirs.into_iter().rev() {
            let _ = fs::remove_dir(dir);
        }
    }
    result?;
    cleanup_stage.and(cleanup_backup).map_err(|err| {
        AppError::internal(
            format!("解包已写入，清理暂存或备份目录失败：{err}"),
            "unpack.cleanup_failed",
        )
    })?;
    Ok(WriteUnpackedFilesResult {
        output_dir: display_clean_path(&output),
        written_files: prepared.into_keys().collect(),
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

    fn unpack_text(path: &str) -> UnpackedFileWrite {
        UnpackedFileWrite {
            path: path.into(),
            content: "new".into(),
            base64: None,
        }
    }

    #[test]
    fn forced_unpack_preflight_leaves_old_project_intact() {
        let (_tmp, output, worldbook) = setup_temp_project();
        let output = fs::canonicalize(output).unwrap();
        fs::create_dir(output.join("外观")).unwrap();
        fs::write(output.join("外观/旧样式.css"), "old style").unwrap();
        let original = fs::read(worldbook.join("设定/世界观.yaml")).unwrap();
        let count_before = fs::read_dir(&output).unwrap().count();

        for (first, second, code) in [
            ("世界书/角色/新的.yaml", "外观/CON.txt", "path.invalid"),
            (
                "世界书/角色/Name.yaml",
                "世界书/角色/name.yaml",
                "unpack.duplicate_path",
            ),
            (
                "世界书/Role/甲.yaml",
                "世界书/role/乙.yaml",
                "unpack.duplicate_path",
            ),
            ("外观/主题", "外观/主题/样式.css", "unpack.duplicate_path"),
            ("世界书/角色/新的.yaml", "外观/样式.css ", "path.invalid"),
            ("世界书/角色/新的.yaml", "外观/样式.css.", "path.invalid"),
            ("世界书/角色/新的.yaml", "外观/样?式.css", "path.invalid"),
            (
                "世界书/角色/新的.yaml",
                "世界书/.git/../x",
                "path.traversal",
            ),
        ] {
            let err = write_unpacked_files(
                &output.to_string_lossy(),
                &[unpack_text(first), unpack_text(second)],
                true,
                UnpackContext::default(),
            )
            .unwrap_err();
            assert_eq!(err.code, code);
            assert_eq!(
                fs::read(worldbook.join("设定/世界观.yaml")).unwrap(),
                original
            );
            assert_eq!(
                fs::read_to_string(output.join("外观/旧样式.css")).unwrap(),
                "old style"
            );
            assert_eq!(fs::read_dir(&output).unwrap().count(), count_before);
        }
    }

    #[test]
    fn unpack_exchange_restores_old_entries_after_install_failure() {
        let (_tmp, output, worldbook) = setup_temp_project();
        fs::create_dir(output.join("外观")).unwrap();
        fs::write(output.join("外观/旧样式.css"), "old style").unwrap();
        let stage = output.join(".stage");
        let backup = output.join(".backup");
        fs::create_dir_all(stage.join("世界书")).unwrap();
        fs::create_dir_all(stage.join("外观")).unwrap();
        fs::write(stage.join("世界书/新稿.yaml"), "new book").unwrap();
        fs::write(stage.join("外观/样式.css"), "new style").unwrap();
        fs::write(stage.join("卡面.yaml"), "new face").unwrap();
        fs::create_dir(&backup).unwrap();

        let units = ["世界书", "卡面.yaml", "外观"]
            .map(str::to_owned)
            .into_iter()
            .collect();
        let err = exchange_unpacked(&output, &stage, &backup, &units, |from, to| {
            if from == stage.join("外观") {
                return Err(std::io::Error::other("injected final install failure"));
            }
            fs::rename(from, to)
        })
        .unwrap_err();
        assert_eq!(err.code, "unpack.io");
        assert_eq!(
            fs::read_to_string(worldbook.join("设定/世界观.yaml")).unwrap(),
            "标题: 雾港\n"
        );
        assert_eq!(
            fs::read_to_string(output.join("外观/旧样式.css")).unwrap(),
            "old style"
        );
        assert_eq!(
            fs::read_to_string(output.join("卡面.yaml")).unwrap(),
            "名称: 雾港\n"
        );
        assert_eq!(fs::read_dir(&backup).unwrap().count(), 0);
        assert!(!worldbook.join("新稿.yaml").exists());
    }

    #[test]
    fn unpack_rejects_active_roots_and_input_card_and_skips_legacy_dotfiles() {
        let (tmp, project, worldbook) = setup_temp_project();
        let base = fs::canonicalize(tmp.path()).unwrap();
        let project = fs::canonicalize(project).unwrap();
        let worldbook = fs::canonicalize(worldbook).unwrap();
        let card_dir = base.join("card-dir");
        fs::create_dir(&card_dir).unwrap();
        let card = card_dir.join("source.json");
        fs::write(&card, "{}").unwrap();
        let files = [
            unpack_text("世界书/角色/.gitkeep"),
            unpack_text("世界书/设定/新稿.yaml"),
        ];
        for protected in [
            &base,
            &project,
            &worldbook,
            &worldbook.join("导出"),
            &card_dir,
        ] {
            let err = write_unpacked_files(
                &protected.to_string_lossy(),
                &files,
                true,
                UnpackContext {
                    input_card: Some(&card),
                    active_project: Some(&project),
                    active_worldbook: Some(&worldbook),
                },
            )
            .unwrap_err();
            assert_eq!(err.code, "unpack.invalid_output");
        }
        let err =
            write_unpacked_files("relative", &files, true, UnpackContext::default()).unwrap_err();
        assert_eq!(err.code, "unpack.invalid_output");
        assert_eq!(
            write_pack_output("relative.json", "{}", None)
                .unwrap_err()
                .code,
            "pack.invalid_output"
        );
        let export = project.join("导出");
        let written = write_unpacked_files(
            &export.to_string_lossy(),
            &files,
            false,
            UnpackContext {
                input_card: Some(&card),
                active_project: Some(&project),
                active_worldbook: Some(&worldbook),
            },
        )
        .unwrap();
        assert_eq!(written.written_files, ["世界书/设定/新稿.yaml"]);
        assert!(!export.join("世界书/角色/.gitkeep").exists());
        assert_eq!(fs::read_to_string(card).unwrap(), "{}");
    }

    #[cfg(unix)]
    #[test]
    fn pack_and_unpack_reject_raw_symlink_targets_and_ancestors() {
        use std::os::unix::fs::symlink;

        let (_tmp, output, _) = setup_temp_project();
        let output = fs::canonicalize(output).unwrap();
        let file = output.join("target.json");
        let alias = output.join("link.json");
        fs::write(&file, "original").unwrap();
        symlink(&file, &alias).unwrap();
        assert_eq!(
            write_pack_output(&alias.to_string_lossy(), "new", None)
                .unwrap_err()
                .code,
            "path.symlink"
        );
        assert_eq!(fs::read_to_string(file).unwrap(), "original");

        let dir = output.join("actual");
        let alias = output.join("link");
        fs::create_dir(&dir).unwrap();
        symlink(&dir, &alias).unwrap();
        for destination in [
            format!("{}/", alias.display()),
            alias.join("child").to_string_lossy().into_owned(),
        ] {
            let error = write_unpacked_files(
                &destination,
                &[unpack_text("卡面.yaml")],
                true,
                UnpackContext::default(),
            )
            .unwrap_err();
            assert_eq!(error.code, "path.symlink");
        }
        assert_eq!(fs::read_dir(dir).unwrap().count(), 0);
    }

    #[test]
    fn full_and_incremental_bundles_tolerate_non_utf8_and_mount_aux_inputs_separately() {
        let (_tmp, project, worldbook) = setup_temp_project();
        let text = "世界书/设定/原稿.txt";
        let image = "外观/预览.png";
        let source = "作者资料/出处/引用.yaml";
        let pending = "作者资料/暂存/暂存清单.yaml";
        for path in ["外观", "作者资料/出处", "作者资料/暂存"] {
            fs::create_dir_all(project.join(path)).unwrap();
        }
        let raw = [b'a', 0xff, b'b'];
        fs::write(project.join(text), raw).unwrap();
        fs::write(project.join(image), [0x89, b'P', b'N', b'G']).unwrap();
        fs::write(project.join(source), "[]\n").unwrap();
        fs::write(project.join(pending), "[]\n").unwrap();
        fs::write(project.join("作者资料/暂存/私记.yaml"), "private").unwrap();

        let bundle = read_workspace_bundle(&project, &worldbook, "test", false, None).unwrap();
        let original = bundle.files.iter().find(|file| file.path == text).unwrap();
        assert_eq!(original.content, "a�b");
        assert_eq!(original.sha256, sha256_bytes(&raw));
        assert!(!bundle
            .files
            .iter()
            .any(|file| file.path == image || file.path.starts_with("作者资料/")));
        assert_eq!(
            bundle
                .author_aux_files
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            [source, pending]
        );
        assert!(!collect_project_user_files(&project, &worldbook)
            .unwrap()
            .contains_key(source));

        let changed =
            read_changed_files(&project, &worldbook, &[text.into(), image.into()]).unwrap();
        assert_eq!(changed.updated, std::slice::from_ref(original));
        assert!(changed.removed.is_empty());
        assert_eq!(
            read_text_file(&project, &worldbook, text, false)
                .unwrap()
                .sha256,
            original.sha256
        );
    }

    #[test]
    fn recent_json_keeps_valid_rows_and_normalizes_saved_path_spelling() {
        let tmp = TempDir::new().unwrap();
        let raw = serde_json::json!([
            { "path": r"\\?\C:\三国", "mode": "directory", "name": "三国", "openedAt": "b" },
            { "path": 42, "mode": "directory" },
            { "path": r"C:\三国", "mode": "directory", "name": "duplicate", "openedAt": "a" },
            { "path": "/work/雾港", "mode": "directory", "name": "雾港", "openedAt": "a" }
        ]);
        fs::write(tmp.path().join("recent.json"), raw.to_string()).unwrap();
        let recent = load_recent_workspaces(tmp.path());
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[0].path, r"C:\三国");
        assert_eq!(recent[1].name, "雾港");
        #[cfg(target_os = "windows")]
        {
            let updated =
                record_recent_workspace(tmp.path(), r"c:\三国", "重开", "directory").unwrap();
            assert_eq!(updated.len(), 2);
            assert_eq!(updated[0].name, "重开");
        }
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
        let expected: BTreeSet<&str> = [
            "世界书/已删除目录",
            "世界书/设定/已删除.yaml",
            #[cfg(unix)]
            "世界书/目录链接/outside.yaml",
            #[cfg(unix)]
            "世界书/设置链接.yaml",
        ]
        .into_iter()
        .collect();
        assert_eq!(
            batch
                .removed
                .iter()
                .map(String::as_str)
                .collect::<BTreeSet<_>>(),
            expected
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
        let tmp_root = fs::canonicalize(tmp.path()).unwrap();

        // 1. read_card_bytes 读取二进制 PNG 魔数并校验 base64 / sha256
        let png_bytes: Vec<u8> = vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01];
        let png_path = tmp_root.join("sample.png");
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
            let link_card = tmp_root.join("link.png");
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

        let good_pack_path = tmp_root.join("dist/雾港.json");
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
        let unpack_dir = tmp_root.join("unpacked");
        let traversal_err = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &[UnpackedFileWrite {
                path: "../evil.txt".to_string(),
                content: "bad".to_string(),
                base64: Some(false),
            }],
            false,
            UnpackContext {
                active_worldbook: Some(&worldbook_path),
                ..UnpackContext::default()
            },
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
            UnpackContext {
                active_worldbook: Some(&worldbook_path),
                ..UnpackContext::default()
            },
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
            UnpackContext {
                active_worldbook: Some(&worldbook_path),
                ..UnpackContext::default()
            },
        )
        .unwrap_err();
        assert_eq!(exists_err.code, "unpack.exists");

        // 传 force=true 时清理旧 世界书/ 并重新写入
        fs::write(unpack_dir.join("世界书/stale.yaml"), "old").expect("write stale");
        let forced = write_unpacked_files(
            &unpack_dir.to_string_lossy(),
            &files,
            true,
            UnpackContext {
                active_worldbook: Some(&worldbook_path),
                ..UnpackContext::default()
            },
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

    #[test]
    fn managed_file_ops_and_pack_output_bytes_enforce_security_and_cleanup() {
        let (tmp, project_root, worldbook_path) = setup_temp_project();
        let tmp_root = fs::canonicalize(tmp.path()).unwrap();

        // 1. create_text_file 正常新建、父目录自动创建与 409 冲突
        let (created_rel, sha) = create_text_file(
            &project_root,
            &worldbook_path,
            "世界书/世界概况/新建草稿.txt",
            "概况: 测试内容。\n",
            WriteAccess::default(),
        )
        .expect("create text file");
        assert_eq!(created_rel, "世界书/世界概况/新建草稿.txt");
        assert_eq!(sha, sha256_bytes("概况: 测试内容。\n".as_bytes()));

        let dup_err = create_text_file(
            &project_root,
            &worldbook_path,
            "世界书/世界概况/新建草稿.txt",
            "重复",
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(dup_err.status, 409);
        assert_eq!(dup_err.code, "file.exists");

        // 2. create_text_files 批量预检：含冲突项时整批 409 且 0 半成品残留
        let batch_err = create_text_files(
            &project_root,
            &worldbook_path,
            &[
                ManagedFileWriteInput {
                    path: "世界书/世界概况/不应残留.txt".to_string(),
                    content: "noop".to_string(),
                },
                ManagedFileWriteInput {
                    path: "世界书/世界概况/新建草稿.txt".to_string(),
                    content: "dup".to_string(),
                },
            ],
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(batch_err.status, 409);
        assert!(!worldbook_path.join("世界概况/不应残留.txt").exists());

        // 3. rename_managed_path 支持文件与目录重命名、409 冲突、禁止移入自身子目录与受保护根 403
        let renamed = rename_managed_path(
            &project_root,
            &worldbook_path,
            "世界书/世界概况/新建草稿.txt",
            "世界书/世界概况/已改名草稿.txt",
            WriteAccess::default(),
        )
        .expect("rename file");
        assert_eq!(renamed.from, "世界书/世界概况/新建草稿.txt");
        assert_eq!(renamed.to, "世界书/世界概况/已改名草稿.txt");
        assert!(worldbook_path.join("世界概况/已改名草稿.txt").exists());

        create_text_files(
            &project_root,
            &worldbook_path,
            &[ManagedFileWriteInput {
                path: "世界书/历史/事件/临时事件甲/事件.txt".to_string(),
                content: "事件ID: 临时事件甲\n".to_string(),
            }],
            WriteAccess::default(),
        )
        .expect("create event dir");

        let into_self_err = rename_managed_path(
            &project_root,
            &worldbook_path,
            "世界书/历史/事件/临时事件甲",
            "世界书/历史/事件/临时事件甲/子目录",
            WriteAccess::default(),
        )
        .unwrap_err();
        assert_eq!(into_self_err.code, "path.into_self");

        let renamed_dir = rename_managed_path(
            &project_root,
            &worldbook_path,
            "世界书/历史/事件/临时事件甲",
            "世界书/历史/事件/临时事件乙",
            WriteAccess::default(),
        )
        .expect("rename dir");
        assert_eq!(renamed_dir.to, "世界书/历史/事件/临时事件乙");
        assert!(worldbook_path
            .join("历史/事件/临时事件乙/事件.txt")
            .exists());

        // 4. delete_managed_path 删除文件后自动清理变空的非固定父目录，同时保留固定根
        let del_res = delete_managed_path(
            &project_root,
            &worldbook_path,
            "世界书/历史/事件/临时事件乙/事件.txt",
            WriteAccess::default(),
        )
        .expect("delete nested event file");
        assert_eq!(
            del_res.deleted_paths,
            vec!["世界书/历史/事件/临时事件乙/事件.txt".to_string()]
        );
        assert!(!worldbook_path.join("历史/事件/临时事件乙").exists());
        assert!(worldbook_path.join("历史/事件").exists());

        // 5. 安全边界：路径穿越 / 绝对路径 / 受保护根 403 / 只读 403 / 成品卡 403
        assert_eq!(
            create_text_file(
                &project_root,
                &worldbook_path,
                "../escape.txt",
                "x",
                WriteAccess::default(),
            )
            .unwrap_err()
            .code,
            "path.traversal"
        );
        assert_eq!(
            create_text_file(
                &project_root,
                &worldbook_path,
                "/etc/passwd",
                "x",
                WriteAccess::default(),
            )
            .unwrap_err()
            .code,
            "path.absolute"
        );
        for protected in [
            "世界书",
            "世界书/设定",
            "世界书/角色",
            "世界书/历史",
            "世界书/历史/事件",
            "外观",
            "世界树文档/作者指南.md",
            "作者资料/私密.txt",
        ] {
            let err = delete_managed_path(
                &project_root,
                &worldbook_path,
                protected,
                WriteAccess::default(),
            )
            .unwrap_err();
            assert_eq!(err.status, 403, "受保护路径 {protected} 必须返回 403");
        }

        let ro_err = create_text_file(
            &project_root,
            &worldbook_path,
            "世界书/世界概况/只读拒绝.txt",
            "x",
            WriteAccess {
                readonly: true,
                is_card: false,
                readonly_reason: None,
            },
        )
        .unwrap_err();
        assert_eq!(ro_err.status, 403);

        let card_err = delete_managed_path(
            &project_root,
            &worldbook_path,
            "世界书/世界概况/已改名草稿.txt",
            WriteAccess {
                readonly: true,
                is_card: true,
                readonly_reason: None,
            },
        )
        .unwrap_err();
        assert_eq!(card_err.status, 403);

        // 6. Unix 符号链接防护（目录内含符号链接时拒绝删除与重命名）
        #[cfg(unix)]
        {
            let outside = tmp_root.join("outside-secret.txt");
            fs::write(&outside, "secret").expect("write outside");
            let trap_dir = worldbook_path.join("历史/事件/陷阱目录");
            fs::create_dir_all(&trap_dir).expect("mkdir trap");
            std::os::unix::fs::symlink(&outside, trap_dir.join("link.txt")).expect("symlink");

            let del_link_err = delete_managed_path(
                &project_root,
                &worldbook_path,
                "世界书/历史/事件/陷阱目录",
                WriteAccess::default(),
            )
            .unwrap_err();
            assert_eq!(del_link_err.code, "path.symlink");

            let ren_link_err = rename_managed_path(
                &project_root,
                &worldbook_path,
                "世界书/历史/事件/陷阱目录",
                "世界书/历史/事件/陷阱改名",
                WriteAccess::default(),
            )
            .unwrap_err();
            assert_eq!(ren_link_err.code, "path.symlink");
            let _ = fs::remove_file(trap_dir.join("link.txt"));
            let _ = fs::remove_dir(&trap_dir);
        }

        // 7. apply_managed_file_batch 批量写入与删除
        apply_managed_file_batch(
            &project_root,
            &worldbook_path,
            &[ManagedFileWriteInput {
                path: "世界书/世界概况/批处理新文件.txt".to_string(),
                content: "批次内容\n".to_string(),
            }],
            &["世界书/世界概况/已改名草稿.txt".to_string()],
            WriteAccess::default(),
        )
        .expect("apply batch");
        assert!(worldbook_path.join("世界概况/批处理新文件.txt").exists());
        assert!(!worldbook_path.join("世界概况/已改名草稿.txt").exists());

        // 8. write_pack_output_bytes 正常写入 PNG 字节，拒绝落入 世界书/ 与空字节
        let png_bytes: Vec<u8> = vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02];
        let png_out = tmp_root.join("dist/card-cover.png");
        let pack_png_res = write_pack_output_bytes(
            &png_out.to_string_lossy(),
            &png_bytes,
            Some(&worldbook_path),
        )
        .expect("write pack png bytes");
        assert_eq!(pack_png_res.bytes, png_bytes.len());
        assert_eq!(fs::read(&png_out).expect("read png out"), png_bytes);

        let inside_wb_err = write_pack_output_bytes(
            &worldbook_path.join("bad.png").to_string_lossy(),
            &png_bytes,
            Some(&worldbook_path),
        )
        .unwrap_err();
        assert_eq!(inside_wb_err.code, "pack.invalid_output");

        let empty_err = write_pack_output_bytes(
            &tmp_root.join("dist/empty.png").to_string_lossy(),
            &[],
            Some(&worldbook_path),
        )
        .unwrap_err();
        assert_eq!(empty_err.code, "pack.empty_output");
    }
}
