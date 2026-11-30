use crate::error::AppError;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub const MAX_WRITE_BYTES: usize = 2 * 1024 * 1024;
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

pub fn is_inside_path(parent: &Path, child: &Path) -> bool {
    child == parent || child.starts_with(parent)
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

        fs::rename(&tmp_path, target)
            .map_err(|e| AppError::internal(format!("原子替换目标文件失败：{e}"), "file.rename"))?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_result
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

    let mut abs_path = contain_root.clone();
    let sub_parts: Vec<&str> = if is_worldbook {
        canonical_rel
            .strip_prefix("世界书/")
            .unwrap_or("")
            .split('/')
            .collect()
    } else {
        canonical_rel.split('/').collect()
    };
    for part in sub_parts {
        abs_path.push(part);
    }

    if !is_inside_path(&contain_root, &abs_path) {
        return Err(AppError::bad_request(
            format!("路径越界：{rel_path}"),
            "path.escape",
        ));
    }

    // 逐层检查已有祖先与目标自身，严拒符号链接及指向根目录外部的逃逸路径
    let mut cursor = contain_root.clone();
    let rel_tail = abs_path
        .strip_prefix(&contain_root)
        .map_err(|_| AppError::bad_request(format!("路径越界：{rel_path}"), "path.escape"))?;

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
    Ok(FileContent {
        path: resolved.canonical_rel,
        content,
        sha256,
        readonly,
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
    let mut items = load_recent_workspaces(app_data_dir);
    items.retain(|item| !(item.path == path && item.mode == mode));
    items.insert(
        0,
        RecentWorkspaceItem {
            path: path.to_string(),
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
}
