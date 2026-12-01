use crate::error::AppError;
use crate::workspace::{
    atomic_write_bytes, canonicalize_with_existing_ancestor, collect_appearance_dirs,
    collect_project_user_files, collect_worldbook_dirs, is_inside_path, is_link,
    is_reference_doc_path, optional_metadata, resolve_safe_path, retry_windows_sharing,
    sha256_bytes,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use similar::{ChangeTag, TextDiff};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotMeta {
    pub id: String,
    pub label: String,
    pub created_at: String,
    pub file_count: usize,
    #[serde(default)]
    pub directories: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SnapshotFileEntry {
    sha256: String,
    size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotManifestFile {
    id: String,
    label: String,
    created_at: String,
    file_count: usize,
    files: BTreeMap<String, SnapshotFileEntry>,
    #[serde(default)]
    directories: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    #[serde(rename = "type")]
    pub kind: String,
    pub text: String,
    pub old_line: Option<usize>,
    pub new_line: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub old_start: usize,
    pub old_lines: usize,
    pub new_start: usize,
    pub new_lines: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileDiffChange {
    pub path: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
    pub before_sha256: Option<String>,
    pub after_sha256: Option<String>,
    pub hunks: Vec<DiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionDiffResult {
    pub snapshot_id: Option<String>,
    pub label: Option<String>,
    pub created_at: Option<String>,
    pub changes: Vec<FileDiffChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RollbackFileOutcome {
    pub ok: bool,
    pub snapshot_id: String,
    pub path: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RollbackAllOutcome {
    pub ok: bool,
    pub snapshot_id: String,
    pub restored: Vec<String>,
    pub deleted: Vec<String>,
}

/// 根据规范化的世界书路径计算外部快照根目录：`<app_data_dir>/snapshots/<workspace_sha256_16>`。
pub fn snapshot_root_for_workspace(
    app_data_dir: &Path,
    worldbook_path: &Path,
) -> Result<PathBuf, AppError> {
    let real_wb = canonicalize_with_existing_ancestor(worldbook_path);
    let digest = sha256_bytes(real_wb.to_string_lossy().as_bytes());
    let key = &digest[..16];
    Ok(app_data_dir.join("snapshots").join(key))
}

/// 硬断言：严拒任何位于项目目录或世界书目录内部（或文件系统根目录）的快照路径。
pub fn assert_snapshot_dir_safe(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
) -> Result<PathBuf, AppError> {
    if snapshot_root.parent().is_none() {
        return Err(AppError::bad_request(
            "快照目录不能是文件系统根目录",
            "snapshot.invalid_dir",
        ));
    }
    let real_project = canonicalize_with_existing_ancestor(project_root);
    let real_worldbook = canonicalize_with_existing_ancestor(worldbook_path);
    let real_candidate = canonicalize_with_existing_ancestor(snapshot_root);

    if is_inside_path(&real_project, &real_candidate)
        || is_inside_path(&real_worldbook, &real_candidate)
    {
        return Err(AppError::bad_request(
            "快照目录必须位于世界书与项目目录之外",
            "snapshot.inside_project",
        ));
    }
    Ok(real_candidate)
}

fn validate_snapshot_id(id: &str) -> Result<&str, AppError> {
    if id.len() < 4
        || id.len() > 80
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AppError::bad_request(
            "非法的快照 ID",
            "snapshot.invalid_id",
        ));
    }
    Ok(id)
}

fn read_snapshot_manifest(
    snapshot_root: &Path,
    snapshot_id: &str,
) -> Result<(PathBuf, SnapshotManifestFile), AppError> {
    let safe_id = validate_snapshot_id(snapshot_id)?;
    let snap_dir = snapshot_root.join(safe_id);
    let meta_path = snap_dir.join("meta.json");
    for path in [&snap_dir, &meta_path] {
        if optional_metadata(path).is_ok_and(|meta| meta.is_some_and(|meta| is_link(&meta))) {
            return Err(AppError::internal("快照路径含符号链接", "snapshot.corrupt"));
        }
    }
    let raw = fs::read_to_string(&meta_path)
        .map_err(|_| AppError::not_found(format!("快照不存在：{safe_id}"), "snapshot.not_found"))?;
    let manifest: SnapshotManifestFile = serde_json::from_str(&raw)
        .map_err(|e| AppError::internal(format!("解析快照元数据失败：{e}"), "snapshot.corrupt"))?;
    Ok((snap_dir, manifest))
}

pub fn build_diff_hunks(before: &str, after: &str, context_radius: usize) -> Vec<DiffHunk> {
    if before == after {
        return Vec::new();
    }
    let diff = TextDiff::from_lines(before, after);
    let mut hunks = Vec::new();

    for group in diff.grouped_ops(context_radius) {
        let mut lines = Vec::new();
        for op in &group {
            for change in diff.iter_changes(op) {
                let kind = match change.tag() {
                    ChangeTag::Equal => " ",
                    ChangeTag::Delete => "-",
                    ChangeTag::Insert => "+",
                };
                let text = change
                    .value()
                    .trim_end_matches('\n')
                    .trim_end_matches('\r')
                    .to_string();
                lines.push(DiffLine {
                    kind: kind.to_string(),
                    text,
                    old_line: change.old_index().map(|i| i + 1),
                    new_line: change.new_index().map(|i| i + 1),
                });
            }
        }
        if lines.is_empty() {
            continue;
        }
        let old_start = lines.iter().find_map(|l| l.old_line).unwrap_or(1);
        let new_start = lines.iter().find_map(|l| l.new_line).unwrap_or(1);
        let old_lines = lines.iter().filter(|l| l.kind != "+").count();
        let new_lines = lines.iter().filter(|l| l.kind != "-").count();
        hunks.push(DiffHunk {
            old_start,
            old_lines,
            new_start,
            new_lines,
            lines,
        });
    }

    hunks
}

pub fn create_snapshot(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
    label: Option<&str>,
) -> Result<SnapshotMeta, AppError> {
    let safe_root = assert_snapshot_dir_safe(project_root, worldbook_path, snapshot_root)?;
    let now = Utc::now();
    let created_at = now.to_rfc3339();
    let stamp = now.format("%Y-%m-%dT%H-%M-%S-%3fZ");
    let short_uuid = &Uuid::new_v4().simple().to_string()[..6];
    let id = format!("snap-{stamp}-{short_uuid}");

    let project_files = collect_project_user_files(project_root, worldbook_path)?;
    let mut directories = collect_worldbook_dirs(worldbook_path)?;
    directories.extend(collect_appearance_dirs(project_root)?);

    let snap_dir = safe_root.join(format!(".tmp-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&safe_root)
        .and_then(|_| fs::create_dir(&snap_dir))
        .map_err(|e| AppError::internal(format!("创建快照暂存目录失败：{e}"), "snapshot.mkdir"))?;
    let result = (|| {
        let files_dir = snap_dir.join("files");
        fs::create_dir_all(&files_dir)
            .map_err(|e| AppError::internal(format!("创建快照目录失败：{e}"), "snapshot.mkdir"))?;

        let mut manifest_files = BTreeMap::new();

        for (rel_path, src_abs) in &project_files {
            let mut dest = files_dir.clone();
            for seg in rel_path.split('/') {
                dest.push(seg);
            }
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| {
                    AppError::internal(format!("创建快照子目录失败：{e}"), "snapshot.mkdir")
                })?;
            }
            // macOS APFS 走 clonefile，Linux Btrfs/XFS 走 FICLONE，ext4/tmpfs 自动回退拷贝
            reflink_copy::reflink_or_copy(src_abs, &dest).map_err(|e| {
                AppError::internal(
                    format!("复制快照文件失败（{rel_path}）：{e}"),
                    "snapshot.copy_failed",
                )
            })?;
            let data = fs::read(&dest).map_err(|e| {
                AppError::internal(format!("计算快照文件哈希失败：{e}"), "snapshot.hash_failed")
            })?;
            manifest_files.insert(
                rel_path.clone(),
                SnapshotFileEntry {
                    sha256: sha256_bytes(&data),
                    size: data.len() as u64,
                },
            );
        }

        let clean_label = match label.map(str::trim).filter(|s| !s.is_empty()) {
            Some(text) => text.chars().take(120).collect(),
            None => format!("快照 {}", now.format("%Y-%m-%d %H:%M:%S")),
        };

        let manifest = SnapshotManifestFile {
            id: id.clone(),
            label: clean_label.clone(),
            created_at: created_at.clone(),
            file_count: manifest_files.len(),
            files: manifest_files,
            directories,
        };
        let meta_json = serde_json::to_string_pretty(&manifest).map_err(|e| {
            AppError::internal(format!("序列化快照元数据失败：{e}"), "snapshot.serialize")
        })?;
        atomic_write_bytes(
            &snap_dir.join("meta.json"),
            format!("{meta_json}\n").as_bytes(),
        )?;

        retry_windows_sharing(|| fs::rename(&snap_dir, safe_root.join(&id)))
            .map_err(|e| AppError::internal(format!("发布快照失败：{e}"), "snapshot.publish"))?;
        Ok(SnapshotMeta {
            id,
            label: clean_label,
            created_at,
            file_count: manifest.file_count,
            directories: manifest.directories,
        })
    })();
    if result.is_err() {
        retry_windows_sharing(|| fs::remove_dir_all(&snap_dir)).map_err(|e| {
            AppError::internal(
                format!("快照失败，无法清理暂存目录：{e}"),
                "snapshot.cleanup",
            )
        })?;
    }
    result
}

pub fn list_snapshots(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
) -> Result<Vec<SnapshotMeta>, AppError> {
    let safe_root = assert_snapshot_dir_safe(project_root, worldbook_path, snapshot_root)?;
    let entries = match fs::read_dir(&safe_root) {
        Ok(rd) => rd,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => {
            return Err(AppError::internal(
                format!("读取快照列表失败：{err}"),
                "snapshot.readdir",
            ));
        }
    };

    let mut items = Vec::new();
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if validate_snapshot_id(&name).is_err() {
            continue;
        }
        let meta_path = entry.path().join("meta.json");
        let Ok(raw) = fs::read_to_string(&meta_path) else {
            continue;
        };
        if let Ok(manifest) = serde_json::from_str::<SnapshotManifestFile>(&raw) {
            items.push(SnapshotMeta {
                id: manifest.id,
                label: manifest.label,
                created_at: manifest.created_at,
                file_count: manifest.file_count,
                directories: manifest.directories,
            });
        }
    }

    items.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then_with(|| b.id.cmp(&a.id))
    });
    Ok(items)
}

pub fn get_session_diff(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
    snapshot_id: Option<&str>,
) -> Result<SessionDiffResult, AppError> {
    let safe_root = assert_snapshot_dir_safe(project_root, worldbook_path, snapshot_root)?;
    let target_id = match snapshot_id.filter(|s| !s.trim().is_empty()) {
        Some(id) => id.to_string(),
        None => {
            let list = list_snapshots(project_root, worldbook_path, &safe_root)?;
            match list.first() {
                Some(latest) => latest.id.clone(),
                None => {
                    return Ok(SessionDiffResult {
                        snapshot_id: None,
                        label: None,
                        created_at: None,
                        changes: Vec::new(),
                    });
                }
            }
        }
    };

    let (snap_dir, manifest) = read_snapshot_manifest(&safe_root, &target_id)?;
    let files_dir = snap_dir.join("files");
    let current_files = collect_project_user_files(project_root, worldbook_path)?;

    let mut all_paths = BTreeSet::new();
    for k in manifest.files.keys() {
        all_paths.insert(k.clone());
    }
    for k in current_files.keys() {
        all_paths.insert(k.clone());
    }

    let mut changes = Vec::new();
    for rel_path in all_paths {
        let snap_info = manifest.files.get(&rel_path);
        let cur_abs = current_files.get(&rel_path);

        match (snap_info, cur_abs) {
            (None, Some(cur_path)) => {
                let after_bytes = fs::read(cur_path).map_err(|e| {
                    AppError::internal(format!("读取新增文件失败：{e}"), "snapshot.read_failed")
                })?;
                let after_text = String::from_utf8_lossy(&after_bytes).into_owned();
                let after_sha = sha256_bytes(&after_bytes);
                let hunks = build_diff_hunks("", &after_text, 3);
                changes.push(FileDiffChange {
                    path: rel_path,
                    status: "added".to_string(),
                    before: None,
                    after: Some(after_text),
                    before_sha256: None,
                    after_sha256: Some(after_sha),
                    hunks,
                });
            }
            (Some(s_info), None) => {
                let mut backup = files_dir.clone();
                for seg in rel_path.split('/') {
                    backup.push(seg);
                }
                let before_bytes = fs::read(&backup).map_err(|e| {
                    AppError::internal(format!("读取快照备份失败：{e}"), "snapshot.read_failed")
                })?;
                let before_text = String::from_utf8_lossy(&before_bytes).into_owned();
                let hunks = build_diff_hunks(&before_text, "", 3);
                changes.push(FileDiffChange {
                    path: rel_path,
                    status: "deleted".to_string(),
                    before: Some(before_text),
                    after: None,
                    before_sha256: Some(s_info.sha256.clone()),
                    after_sha256: None,
                    hunks,
                });
            }
            (Some(s_info), Some(cur_path)) => {
                let after_bytes = fs::read(cur_path).map_err(|e| {
                    AppError::internal(format!("读取当前文件失败：{e}"), "snapshot.read_failed")
                })?;
                let after_sha = sha256_bytes(&after_bytes);
                if after_sha != s_info.sha256 {
                    let mut backup = files_dir.clone();
                    for seg in rel_path.split('/') {
                        backup.push(seg);
                    }
                    let before_bytes = fs::read(&backup).map_err(|e| {
                        AppError::internal(format!("读取快照备份失败：{e}"), "snapshot.read_failed")
                    })?;
                    let before_text = String::from_utf8_lossy(&before_bytes).into_owned();
                    let after_text = String::from_utf8_lossy(&after_bytes).into_owned();
                    let hunks = build_diff_hunks(&before_text, &after_text, 3);
                    changes.push(FileDiffChange {
                        path: rel_path,
                        status: "modified".to_string(),
                        before: Some(before_text),
                        after: Some(after_text),
                        before_sha256: Some(s_info.sha256.clone()),
                        after_sha256: Some(after_sha),
                        hunks,
                    });
                }
            }
            (None, None) => {}
        }
    }

    Ok(SessionDiffResult {
        snapshot_id: Some(manifest.id),
        label: Some(manifest.label),
        created_at: Some(manifest.created_at),
        changes,
    })
}

const FIXED_WORLDBOOK_ROOTS: [&str; 3] = ["设定", "角色", "历史"];

fn remove_empty_ancestors(start_dir: &Path, floor_dir: &Path, protected: &[PathBuf]) {
    let mut current = start_dir.to_path_buf();
    while current != floor_dir && is_inside_path(floor_dir, &current) {
        if protected
            .iter()
            .any(|dir| is_inside_path(&current, dir) && is_inside_path(dir, &current))
        {
            break;
        }
        if fs::remove_dir(&current).is_err() || !current.pop() {
            break;
        }
    }
}

fn snapshot_directories(
    project_root: &Path,
    worldbook_path: &Path,
    manifest: &SnapshotManifestFile,
) -> Result<Vec<PathBuf>, AppError> {
    manifest
        .directories
        .iter()
        .filter_map(|rel| {
            if rel == "世界书" {
                return None;
            }
            if rel == "外观" {
                return Some(
                    fs::canonicalize(project_root)
                        .map(|root| root.join("外观"))
                        .map_err(|e| {
                            AppError::internal(
                                format!("解析项目目录失败：{e}"),
                                "snapshot.stat_failed",
                            )
                        }),
                );
            }
            Some(
                resolve_safe_path(project_root, worldbook_path, rel, false).and_then(|resolved| {
                    if resolved.canonical_rel != *rel
                        || !(rel.starts_with("世界书/") || rel.starts_with("外观/"))
                    {
                        return Err(AppError::internal("快照目录路径无效", "snapshot.corrupt"));
                    }
                    Ok(resolved.abs_path)
                }),
            )
        })
        .collect()
}

fn target_metadata(path: &Path) -> Result<Option<fs::Metadata>, AppError> {
    let meta = optional_metadata(path).map_err(|e| {
        AppError::internal(format!("检查回滚目标失败：{e}"), "snapshot.stat_failed")
    })?;
    if meta.as_ref().is_some_and(|meta| !meta.is_file()) {
        return Err(AppError::bad_request(
            "回滚目标不是普通文件",
            "snapshot.invalid_target",
        ));
    }
    Ok(meta)
}

fn delete_new_file(
    abs_target: &Path,
    floor_dir: &Path,
    protected: &[PathBuf],
) -> Result<bool, AppError> {
    if target_metadata(abs_target)?.is_none() {
        return Ok(false);
    }
    retry_windows_sharing(|| fs::remove_file(abs_target)).map_err(|e| {
        AppError::internal(format!("删除新增文件失败：{e}"), "snapshot.delete_failed")
    })?;
    if let Some(parent) = abs_target.parent() {
        remove_empty_ancestors(parent, floor_dir, protected);
    }
    Ok(true)
}

fn load_verified_backup(
    snap_dir: &Path,
    rel_path: &str,
    snap_info: &SnapshotFileEntry,
) -> Result<Vec<u8>, AppError> {
    let mut backup = snap_dir.to_path_buf();
    for part in std::iter::once("files").chain(rel_path.split('/')) {
        backup.push(part);
        let meta = optional_metadata(&backup).map_err(|e| {
            AppError::internal(format!("检查快照备份失败：{e}"), "snapshot.corrupt")
        })?;
        if meta.is_none_or(|meta| is_link(&meta)) {
            return Err(AppError::internal(
                format!("快照备份缺失或含符号链接：{rel_path}"),
                "snapshot.corrupt",
            ));
        }
    }
    let backup_bytes = retry_windows_sharing(|| fs::read(&backup)).map_err(|e| {
        AppError::internal(format!("读取快照备份文件失败：{e}"), "snapshot.corrupt")
    })?;
    if sha256_bytes(&backup_bytes) != snap_info.sha256 {
        return Err(AppError::internal(
            format!("快照文件哈希校验失败：{rel_path}"),
            "snapshot.corrupt",
        ));
    }
    Ok(backup_bytes)
}

fn restore_if_changed(target: &Path, data: &[u8], expected_hash: &str) -> Result<bool, AppError> {
    if target_metadata(target)?.is_some() {
        let current = retry_windows_sharing(|| fs::read(target)).map_err(|e| {
            AppError::internal(format!("读取回滚目标失败：{e}"), "snapshot.read_failed")
        })?;
        if sha256_bytes(&current) == expected_hash {
            return Ok(false);
        }
    }
    atomic_write_bytes(target, data)?;
    Ok(true)
}

fn protected_directories(worldbook: &Path, recorded: &[PathBuf]) -> Vec<PathBuf> {
    recorded
        .iter()
        .cloned()
        .chain(FIXED_WORLDBOOK_ROOTS.map(|name| worldbook.join(name)))
        .collect()
}

pub fn rollback_file(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
    snapshot_id: &str,
    rel_path: &str,
) -> Result<RollbackFileOutcome, AppError> {
    let safe_root = assert_snapshot_dir_safe(project_root, worldbook_path, snapshot_root)?;
    let (snap_dir, manifest) = read_snapshot_manifest(&safe_root, snapshot_id)?;
    let resolved = resolve_safe_path(project_root, worldbook_path, rel_path, false)?;
    let canonical = resolved.canonical_rel;
    if is_reference_doc_path(&canonical) {
        return Err(AppError::forbidden("参考文档只读", "snapshot.readonly"));
    }
    let action = if let Some(snap_info) = manifest.files.get(&canonical) {
        let data = load_verified_backup(&snap_dir, &canonical, snap_info)?;
        if restore_if_changed(&resolved.abs_path, &data, &snap_info.sha256)? {
            "restored"
        } else {
            "unchanged"
        }
    } else {
        let directories = snapshot_directories(project_root, worldbook_path, &manifest)?;
        let protected = protected_directories(&resolved.contain_root, &directories);
        let floor = if canonical.starts_with("外观/") {
            resolved.contain_root.join("外观")
        } else {
            resolved.contain_root
        };
        if delete_new_file(&resolved.abs_path, &floor, &protected)? {
            "deleted"
        } else {
            "unchanged"
        }
    };
    Ok(RollbackFileOutcome {
        ok: true,
        snapshot_id: manifest.id,
        path: canonical,
        action: action.to_string(),
    })
}

pub fn rollback_all(
    project_root: &Path,
    worldbook_path: &Path,
    snapshot_root: &Path,
    snapshot_id: &str,
) -> Result<RollbackAllOutcome, AppError> {
    let safe_root = assert_snapshot_dir_safe(project_root, worldbook_path, snapshot_root)?;
    let (snap_dir, manifest) = read_snapshot_manifest(&safe_root, snapshot_id)?;
    let current_files = collect_project_user_files(project_root, worldbook_path)?;
    let directories = snapshot_directories(project_root, worldbook_path, &manifest)?;
    for dir in &directories {
        if optional_metadata(dir)
            .map_err(|e| {
                AppError::internal(format!("检查回滚目录失败：{e}"), "snapshot.stat_failed")
            })?
            .is_some_and(|meta| is_link(&meta) || !meta.is_dir())
        {
            return Err(AppError::bad_request(
                "快照目录与现有文件冲突",
                "snapshot.invalid_target",
            ));
        }
    }

    let mut validated = Vec::new();
    for (rel_path, entry) in &manifest.files {
        let resolved = resolve_safe_path(project_root, worldbook_path, rel_path, false)?;
        if resolved.canonical_rel != *rel_path || is_reference_doc_path(rel_path) {
            return Err(AppError::internal("快照文件路径无效", "snapshot.corrupt"));
        }
        target_metadata(&resolved.abs_path)?;
        validated.push((rel_path, entry, resolved.abs_path));
        load_verified_backup(&snap_dir, rel_path, entry)?;
    }

    // Restore before deleting additions, so even a locked restore target leaves additions intact.
    let mut restored = Vec::new();
    for (rel, entry, target) in validated {
        let data = load_verified_backup(&snap_dir, rel, entry)?;
        if restore_if_changed(&target, &data, &entry.sha256)? {
            restored.push(rel.clone());
        }
    }
    for dir in &directories {
        fs::create_dir_all(dir)
            .map_err(|e| AppError::internal(format!("恢复快照目录失败：{e}"), "snapshot.mkdir"))?;
    }

    let real_worldbook = fs::canonicalize(worldbook_path).map_err(|e| {
        AppError::internal(format!("解析世界书目录失败：{e}"), "snapshot.stat_failed")
    })?;
    let real_project = fs::canonicalize(project_root).map_err(|e| {
        AppError::internal(format!("解析项目目录失败：{e}"), "snapshot.stat_failed")
    })?;
    let appearance = real_project.join("外观");
    let protected = protected_directories(&real_worldbook, &directories);
    let mut deleted = Vec::new();
    for (rel, path) in current_files {
        if manifest.files.contains_key(&rel) {
            continue;
        }
        let floor = if rel.starts_with("外观/") {
            &appearance
        } else if rel.starts_with("世界书/") {
            &real_worldbook
        } else {
            &real_project
        };
        if delete_new_file(&path, floor, &protected)? {
            deleted.push(rel);
        }
    }

    Ok(RollbackAllOutcome {
        ok: true,
        snapshot_id: manifest.id,
        restored,
        deleted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn snapshot_tree_hashes(dir: &Path) -> BTreeMap<String, String> {
        let mut out = BTreeMap::new();
        fn walk(base: &Path, cur: &Path, out: &mut BTreeMap<String, String>) {
            for entry in fs::read_dir(cur).expect("read_dir") {
                let entry = entry.expect("entry");
                let path = entry.path();
                let rel = path
                    .strip_prefix(base)
                    .expect("strip")
                    .to_string_lossy()
                    .replace('\\', "/");
                if path.is_dir() {
                    walk(base, &path, out);
                } else {
                    let bytes = fs::read(&path).expect("read");
                    out.insert(rel, sha256_bytes(&bytes));
                }
            }
        }
        walk(dir, dir, &mut out);
        out
    }

    #[test]
    fn rollback_keeps_fixed_and_recorded_folders_and_recreates_empty_directories() {
        let tmp = TempDir::new().unwrap();
        let proj = tmp.path().join("project");
        let wb = proj.join("世界书");
        let root = tmp.path().join("snapshots");
        fs::create_dir_all(wb.join("角色")).unwrap();
        fs::create_dir_all(wb.join("设定/空目录")).unwrap();
        fs::create_dir_all(proj.join("外观/空主题")).unwrap();

        let snap = create_snapshot(&proj, &wb, &root, None).unwrap();
        assert!(snap.directories.contains(&"世界书/角色".into()));
        assert!(snap.directories.contains(&"世界书/设定/空目录".into()));
        assert!(snap.directories.contains(&"外观/空主题".into()));

        fs::write(wb.join("角色/新增.yaml"), "draft").unwrap();
        assert_eq!(
            rollback_file(&proj, &wb, &root, &snap.id, "世界书/角色/新增.yaml")
                .unwrap()
                .action,
            "deleted"
        );
        assert!(wb.join("角色").is_dir());

        fs::remove_dir(wb.join("设定/空目录")).unwrap();
        fs::remove_dir(proj.join("外观/空主题")).unwrap();
        fs::write(wb.join("角色/新增.yaml"), "draft").unwrap();
        rollback_all(&proj, &wb, &root, &snap.id).unwrap();
        assert!(wb.join("角色").is_dir());
        assert!(wb.join("设定/空目录").is_dir());
        assert!(proj.join("外观/空主题").is_dir());

        let manifest_path = root.join(&snap.id).join("meta.json");
        let mut legacy: serde_json::Value =
            serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
        legacy.as_object_mut().unwrap().remove("directories");
        fs::write(manifest_path, legacy.to_string()).unwrap();
        assert!(list_snapshots(&proj, &wb, &root).unwrap()[0]
            .directories
            .is_empty());
        fs::write(wb.join("角色/新增.yaml"), "draft").unwrap();
        rollback_file(&proj, &wb, &root, &snap.id, "世界书/角色/新增.yaml").unwrap();
        assert!(wb.join("角色").is_dir());
    }

    #[test]
    fn corrupt_or_missing_backup_aborts_whole_rollback_without_any_writes() {
        let tmp = TempDir::new().unwrap();
        let proj = tmp.path().join("project");
        let wb = proj.join("世界书");
        let root = tmp.path().join("snapshots");
        fs::create_dir_all(wb.join("角色")).unwrap();
        fs::write(wb.join("角色/旧稿.yaml"), "old").unwrap();
        let snap = create_snapshot(&proj, &wb, &root, None).unwrap();

        let old = wb.join("角色/旧稿.yaml");
        let new = wb.join("角色/手稿.yaml");
        fs::write(&old, "modified").unwrap();
        fs::write(&new, "draft").unwrap();
        let backup = root.join(&snap.id).join("files/世界书/角色/旧稿.yaml");
        fs::write(&backup, "corrupt").unwrap();
        let before = snapshot_tree_hashes(&proj);
        assert_eq!(
            rollback_all(&proj, &wb, &root, &snap.id).unwrap_err().code,
            "snapshot.corrupt"
        );
        assert_eq!(snapshot_tree_hashes(&proj), before);

        fs::remove_file(&backup).unwrap();
        assert_eq!(
            rollback_all(&proj, &wb, &root, &snap.id).unwrap_err().code,
            "snapshot.corrupt"
        );
        assert_eq!(snapshot_tree_hashes(&proj), before);
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    }

    // macOS APFS 在内核层禁止创建非 UTF-8 原始字节文件名（EILSEQ），该用例仅适用于允许任意字节名的 Unix 文件系统。
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn snapshot_reports_unrepresentable_file_names_before_publication() {
        use std::os::unix::ffi::OsStrExt;

        let tmp = TempDir::new().unwrap();
        let proj = tmp.path().join("project");
        let wb = proj.join("世界书");
        let root = tmp.path().join("snapshots");
        fs::create_dir_all(&wb).unwrap();
        fs::write(
            wb.join(std::ffi::OsStr::from_bytes(b"bad-\xff.txt")),
            "draft",
        )
        .unwrap();
        assert_eq!(
            create_snapshot(&proj, &wb, &root, None).unwrap_err().code,
            "path.invalid"
        );
        assert!(!root.exists());
    }

    #[test]
    fn rejects_snapshot_directory_inside_project_or_worldbook() {
        let tmp = TempDir::new().expect("temp");
        let proj = tmp.path().join("proj");
        let wb = proj.join("世界书");
        fs::create_dir_all(&wb).expect("mkdir");

        let inside_proj = proj.join(".snapshots");
        assert_eq!(
            assert_snapshot_dir_safe(&proj, &wb, &inside_proj)
                .unwrap_err()
                .code,
            "snapshot.inside_project"
        );

        let inside_wb = wb.join("cache");
        assert_eq!(
            assert_snapshot_dir_safe(&proj, &wb, &inside_wb)
                .unwrap_err()
                .code,
            "snapshot.inside_project"
        );
    }

    #[test]
    fn full_snapshot_diff_single_and_all_rollback_zero_pollution() {
        let tmp = TempDir::new().expect("temp");
        let proj = tmp.path().join("proj");
        let wb = proj.join("世界书");
        let app_data = tmp.path().join("app_data");
        fs::create_dir_all(wb.join("设定")).expect("mkdir");
        fs::create_dir_all(wb.join("历史/事件/E01")).expect("mkdir");
        fs::write(proj.join("卡面.yaml"), "名称: 测试卡\n版本: 1\n").expect("write");
        fs::write(wb.join("设定/世界观.yaml"), "标题: 雾港\n纪年: 001\n").expect("write");
        fs::write(
            wb.join("历史/事件/E01/事件.txt"),
            "事件ID: E01\n事件标题: 开端\n",
        )
        .expect("write");

        let before_hashes = snapshot_tree_hashes(&proj);
        let snap_root = snapshot_root_for_workspace(&app_data, &wb).expect("root");

        // 1. 创建快照
        let snap = create_snapshot(&proj, &wb, &snap_root, Some("初始快照")).expect("create");
        assert_eq!(snap.file_count, 3);
        let list = list_snapshots(&proj, &wb, &snap_root).expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, snap.id);

        // 2. 产生三类变更：modified / added / deleted
        fs::write(
            wb.join("设定/世界观.yaml"),
            "标题: 雾港\n纪年: 002\n备注: 改动\n",
        )
        .expect("mod");
        fs::create_dir_all(wb.join("历史/事件/E99")).expect("mkdir new");
        fs::write(wb.join("历史/事件/E99/事件.txt"), "事件ID: E99\n").expect("add");
        fs::remove_file(wb.join("历史/事件/E01/事件.txt")).expect("del");

        // 3. 验证 get_session_diff 精准识别三类变更与行级 hunks
        let diff = get_session_diff(&proj, &wb, &snap_root, Some(&snap.id)).expect("diff");
        assert_eq!(diff.changes.len(), 3);
        let by_path: BTreeMap<String, &FileDiffChange> =
            diff.changes.iter().map(|c| (c.path.clone(), c)).collect();
        assert_eq!(by_path["世界书/设定/世界观.yaml"].status, "modified");
        assert!(!by_path["世界书/设定/世界观.yaml"].hunks.is_empty());
        assert_eq!(by_path["世界书/历史/事件/E99/事件.txt"].status, "added");
        assert_eq!(by_path["世界书/历史/事件/E01/事件.txt"].status, "deleted");

        // 4. 单文件回滚（modified 文件）
        let rb_one = rollback_file(&proj, &wb, &snap_root, &snap.id, "世界书/设定/世界观.yaml")
            .expect("rollback one");
        assert_eq!(rb_one.action, "restored");
        assert_eq!(
            fs::read_to_string(wb.join("设定/世界观.yaml")).expect("read"),
            "标题: 雾港\n纪年: 001\n"
        );

        // 5. 整场回滚 -> 100% 逐字节复原，且删除新增文件及空目录，世界书目录零残留杂项
        let rb_all = rollback_all(&proj, &wb, &snap_root, &snap.id).expect("rollback all");
        assert_eq!(rb_all.deleted, vec!["世界书/历史/事件/E99/事件.txt"]);
        assert_eq!(rb_all.restored, vec!["世界书/历史/事件/E01/事件.txt"]);
        assert!(!wb.join("历史/事件/E99").exists(), "新增空目录应被彻底清理");

        let after_hashes = snapshot_tree_hashes(&proj);
        assert_eq!(
            before_hashes, after_hashes,
            "整场回滚后项目目录须与快照前 100% 逐字节一致"
        );

        // 确认 diff 归零
        let diff_after = get_session_diff(&proj, &wb, &snap_root, Some(&snap.id)).expect("diff");
        assert!(diff_after.changes.is_empty());
    }
}
