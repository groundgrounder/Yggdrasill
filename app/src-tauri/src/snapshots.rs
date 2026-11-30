use crate::error::AppError;
use crate::workspace::{
    atomic_write_bytes, canonicalize_with_existing_ancestor, collect_project_user_files,
    is_inside_path, resolve_safe_path, sha256_bytes,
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

    let snap_dir = safe_root.join(&id);
    let files_dir = snap_dir.join("files");
    fs::create_dir_all(&files_dir)
        .map_err(|e| AppError::internal(format!("创建快照目录失败：{e}"), "snapshot.mkdir"))?;

    let project_files = collect_project_user_files(project_root, worldbook_path)?;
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
    };
    let meta_json = serde_json::to_string_pretty(&manifest).map_err(|e| {
        AppError::internal(format!("序列化快照元数据失败：{e}"), "snapshot.serialize")
    })?;
    atomic_write_bytes(
        &snap_dir.join("meta.json"),
        format!("{meta_json}\n").as_bytes(),
    )?;

    Ok(SnapshotMeta {
        id,
        label: clean_label,
        created_at,
        file_count: manifest.file_count,
    })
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

fn remove_empty_ancestors(start_dir: &Path, floor_dir: &Path) {
    let mut current = start_dir.to_path_buf();
    loop {
        if current == floor_dir || !current.starts_with(floor_dir) {
            break;
        }
        let Ok(mut rd) = fs::read_dir(&current) else {
            break;
        };
        if rd.next().is_some() {
            break;
        }
        if fs::remove_dir(&current).is_err() {
            break;
        }
        if !current.pop() {
            break;
        }
    }
}

fn rollback_single_file(
    project_root: &Path,
    worldbook_path: &Path,
    snap_dir: &Path,
    manifest: &SnapshotManifestFile,
    rel_path: &str,
) -> Result<(String, &'static str), AppError> {
    let resolved = resolve_safe_path(project_root, worldbook_path, rel_path, false)?;
    let canonical = resolved.canonical_rel;
    let abs_target = resolved.abs_path;

    let Some(snap_info) = manifest.files.get(&canonical) else {
        // 快照中无此文件 -> 安全删除并清理空目录
        match fs::symlink_metadata(&abs_target) {
            Ok(meta) => {
                if meta.file_type().is_symlink() || !meta.is_file() {
                    return Err(AppError::bad_request(
                        format!("拒绝删除非普通文件或符号链接：{canonical}"),
                        "snapshot.symlink",
                    ));
                }
                fs::remove_file(&abs_target).map_err(|e| {
                    AppError::internal(format!("删除新增文件失败：{e}"), "snapshot.delete_failed")
                })?;
                if let Some(parent) = abs_target.parent() {
                    let real_wb = fs::canonicalize(worldbook_path)
                        .unwrap_or_else(|_| worldbook_path.to_path_buf());
                    let real_proj = fs::canonicalize(project_root)
                        .unwrap_or_else(|_| project_root.to_path_buf());
                    if canonical.starts_with("世界书/") {
                        remove_empty_ancestors(parent, &real_wb);
                    } else if canonical.starts_with("外观/") {
                        remove_empty_ancestors(parent, &real_proj.join("外观"));
                    }
                }
                return Ok((canonical, "deleted"));
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Ok((canonical, "unchanged"));
            }
            Err(err) => {
                return Err(AppError::internal(
                    format!("检查文件失败：{err}"),
                    "snapshot.stat_failed",
                ));
            }
        }
    };

    // 快照中有此文件 -> 校验备份完整性后原子恢复
    let mut backup = snap_dir.join("files");
    for seg in canonical.split('/') {
        backup.push(seg);
    }
    let backup_bytes = fs::read(&backup).map_err(|e| {
        AppError::internal(format!("读取快照备份文件失败：{e}"), "snapshot.corrupt")
    })?;
    if sha256_bytes(&backup_bytes) != snap_info.sha256 {
        return Err(AppError::internal(
            format!("快照文件哈希校验失败：{canonical}"),
            "snapshot.corrupt",
        ));
    }

    if let Ok(cur_bytes) = fs::read(&abs_target) {
        if sha256_bytes(&cur_bytes) == snap_info.sha256 {
            return Ok((canonical, "unchanged"));
        }
    }

    if let Ok(meta) = fs::symlink_metadata(&abs_target) {
        if meta.file_type().is_symlink() {
            return Err(AppError::bad_request(
                format!("拒绝覆盖符号链接：{canonical}"),
                "snapshot.symlink",
            ));
        }
    }

    atomic_write_bytes(&abs_target, &backup_bytes)?;
    Ok((canonical, "restored"))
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
    let (canonical, action) =
        rollback_single_file(project_root, worldbook_path, &snap_dir, &manifest, rel_path)?;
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

    let mut deleted = Vec::new();
    let mut restored = Vec::new();

    // 先删除快照后新增的文件并清理空目录
    for rel_path in current_files.keys() {
        if !manifest.files.contains_key(rel_path) {
            let (canonical, action) =
                rollback_single_file(project_root, worldbook_path, &snap_dir, &manifest, rel_path)?;
            if action == "deleted" {
                deleted.push(canonical);
            }
        }
    }

    // 再恢复全部已修改/已删除文件
    for rel_path in manifest.files.keys() {
        let (canonical, action) =
            rollback_single_file(project_root, worldbook_path, &snap_dir, &manifest, rel_path)?;
        if action == "restored" {
            restored.push(canonical);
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
