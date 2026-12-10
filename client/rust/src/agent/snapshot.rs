use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

use crate::storage::{now_iso_utc, validate_safe_id, world_dir};
use crate::workspace::{
    atomic_write_contained, join_rel_path, resolve_contained_target, resolve_managed_target,
    resolve_project_root, sha256_bytes_hex,
};

const RETAIN_TURNS: usize = 20;
type ProjectLocks = Mutex<HashMap<PathBuf, Weak<AsyncMutex<()>>>>;
static PROJECT_LOCKS: OnceLock<ProjectLocks> = OnceLock::new();
static NEXT_SNAPSHOT: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum AgentProjectTarget {
    LocalDirectory {
        root_path: String,
    },
    ManagedWorld {
        app_data_dir: String,
        world_id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentFileChangeKind {
    Created,
    Modified,
    Deleted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentFileChange {
    pub path: String,
    pub kind: AgentFileChangeKind,
    pub lines_added: u32,
    pub lines_removed: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentTurnChangeSummary {
    pub snapshot_id: String,
    pub created_at: String,
    pub user_prompt_preview: String,
    pub files: Vec<AgentFileChange>,
    pub rolled_back: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentRollbackResult {
    pub snapshot_id: String,
    pub restored_paths: Vec<String>,
    pub rolled_back: bool,
}

pub(super) struct Project {
    pub(super) root: PathBuf,
    app_root: PathBuf,
}

impl Project {
    pub(super) fn open(app_data_dir: &str, target: &AgentProjectTarget) -> Result<Self, String> {
        let app_data_dir = if app_data_dir.trim().is_empty() {
            return Err("应用数据目录不能为空".into());
        } else {
            app_data_dir
        };
        let app_root =
            fs::canonicalize(app_data_dir).map_err(|e| format!("应用数据目录不可读：{e}"))?;
        let root = match target {
            AgentProjectTarget::LocalDirectory { root_path } => resolve_project_root(root_path)?,
            AgentProjectTarget::ManagedWorld {
                app_data_dir,
                world_id,
            } => {
                let managed_base = fs::canonicalize(app_data_dir)
                    .map_err(|e| format!("受管世界数据目录不可读：{e}"))?;
                let world = world_dir(app_data_dir, world_id)?;
                let relative = world
                    .strip_prefix(app_data_dir)
                    .map_err(|_| "无效的受管世界目录")?
                    .join("files");
                let relative = relative.to_str().ok_or("受管世界路径不是 UTF-8")?;
                let path = resolve_contained_target(&managed_base, relative)?;
                if !path.is_dir() {
                    return Err("受管世界项目不存在".into());
                }
                path
            }
        };
        Ok(Self { root, app_root })
    }

    pub(super) fn lock(&self) -> Result<OwnedMutexGuard<()>, String> {
        let mut locks = PROJECT_LOCKS
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .map_err(|_| "项目操作锁不可用")?;
        locks.retain(|_, lock| lock.strong_count() > 0);
        let lock = locks
            .get(&self.root)
            .and_then(Weak::upgrade)
            .unwrap_or_else(|| {
                let lock = Arc::new(AsyncMutex::new(()));
                locks.insert(self.root.clone(), Arc::downgrade(&lock));
                lock
            });
        lock.try_lock_owned()
            .map_err(|_| "该项目已有 Agent 轮次或撤销正在运行".into())
    }

    pub(super) fn resolve(&self, rel: &str) -> Result<(String, PathBuf), String> {
        resolve_managed_target(&self.root, rel, true)
    }

    fn read(&self, rel: &str) -> Result<Option<Vec<u8>>, String> {
        let (norm, path) = self.resolve(rel)?;
        read_file(&path, &norm)
    }

    fn set(&self, rel: &str, content: Option<&[u8]>) -> Result<(), String> {
        let (norm, path) = self.resolve(rel)?;
        match content {
            Some(bytes) => atomic_write_contained(&self.root, &norm, bytes),
            None => match fs::remove_file(path) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("无法删除 {norm}：{e}")),
            },
        }
    }

    fn snapshot_dir(&self) -> String {
        format!(
            "agent_snapshots/{}",
            sha256_bytes_hex(self.root.as_os_str().as_encoded_bytes())
        )
    }

    fn snapshot_records(&self) -> Result<Vec<SnapshotRecord>, String> {
        let dir = resolve_contained_target(&self.app_root, &self.snapshot_dir())?;
        let listing = match fs::read_dir(dir) {
            Ok(listing) => listing,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(format!("无法读取轮次快照目录：{e}")),
        };
        let mut records = Vec::new();
        for entry in listing {
            let entry = entry.map_err(|e| format!("无法读取快照目录项：{e}"))?;
            if let Some(id) = entry
                .file_name()
                .to_str()
                .and_then(|name| name.strip_suffix(".json"))
            {
                if let Ok(record) = self.snapshot_record(id) {
                    records.push(record);
                }
            }
        }
        records.sort_by(|a, b| b.summary.snapshot_id.cmp(&a.summary.snapshot_id));
        Ok(records)
    }

    fn snapshot_record(&self, id: &str) -> Result<SnapshotRecord, String> {
        validate_safe_id(id)?;
        let path = resolve_contained_target(
            &self.app_root,
            &format!("{}/{id}.json", self.snapshot_dir()),
        )?;
        let bytes = read_file(&path, id)?.ok_or("轮次快照不存在")?;
        let record: SnapshotRecord =
            serde_json::from_slice(&bytes).map_err(|_| "轮次快照格式无效")?;
        if record.summary.snapshot_id != id {
            return Err("轮次快照 ID 不符".into());
        }
        Ok(record)
    }

    fn save_snapshot(&self, record: &SnapshotRecord) -> Result<(), String> {
        let id = &record.summary.snapshot_id;
        let bytes = serde_json::to_vec(record).map_err(|e| format!("轮次快照序列化失败：{e}"))?;
        atomic_write_contained(
            &self.app_root,
            &format!("{}/{id}.json", self.snapshot_dir()),
            &bytes,
        )
    }

    fn prune(&self) -> Result<(), String> {
        for record in self.snapshot_records()?.into_iter().skip(RETAIN_TURNS) {
            let path = resolve_contained_target(
                &self.app_root,
                &format!(
                    "{}/{}.json",
                    self.snapshot_dir(),
                    record.summary.snapshot_id
                ),
            )?;
            fs::remove_file(path).map_err(|e| format!("无法清理旧快照：{e}"))?;
        }
        Ok(())
    }
}

fn read_file(path: &Path, label: &str) -> Result<Option<Vec<u8>>, String> {
    match fs::metadata(path) {
        Ok(meta) if meta.is_file() => fs::read(path)
            .map(Some)
            .map_err(|e| format!("无法读取 {label}：{e}")),
        Ok(_) => Err(format!("目标不是普通文件：{label}")),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("无法检查 {label}：{e}")),
    }
}

#[derive(Serialize, Deserialize)]
struct SnapshotFile {
    path: String,
    before_base64: Option<String>,
    after_sha256: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct SnapshotRecord {
    summary: AgentTurnChangeSummary,
    changes: Vec<SnapshotFile>,
    created_dirs: BTreeSet<String>,
}

type Changes = BTreeMap<String, Option<Vec<u8>>>;

pub(super) struct TurnSnapshot {
    before: Changes,
    written: Changes,
    created_dirs: BTreeSet<String>,
}

impl TurnSnapshot {
    pub(super) fn new() -> Self {
        Self {
            before: Changes::new(),
            written: Changes::new(),
            created_dirs: BTreeSet::new(),
        }
    }

    pub(super) fn apply(&mut self, project: &Project, changes: Changes) -> Result<(), String> {
        let mut before = Changes::new();
        let mut created_dirs = BTreeSet::new();
        let mut next = Changes::new();
        for (rel, value) in changes {
            let (norm, _) = project.resolve(&rel)?;
            let prefix = format!("{norm}/");
            if self.before.keys().chain(before.keys()).any(|path| {
                path.starts_with(&prefix)
                    || norm
                        .strip_prefix(path)
                        .is_some_and(|rest| rest.starts_with('/'))
            }) {
                return Err(format!("同一轮次不能把文件与其子路径互相替换：{norm}"));
            }
            if cfg!(any(target_os = "windows", target_os = "macos"))
                && self
                    .before
                    .keys()
                    .chain(before.keys())
                    .any(|path| path != &norm && path.to_lowercase() == norm.to_lowercase())
            {
                return Err(format!("同一轮次存在仅大小写不同的冲突路径：{norm}"));
            }
            let data = project.read(&norm)?;
            if data == value {
                continue;
            }
            if before.insert(norm.clone(), data).is_some() {
                return Err(format!("重复的操作路径：{norm}"));
            }
            if value.is_some() {
                let mut parent = norm.as_str();
                while let Some((dir, _)) = parent.rsplit_once('/') {
                    if join_rel_path(&project.root, dir).exists() {
                        break;
                    }
                    created_dirs.insert(dir.to_owned());
                    parent = dir;
                }
            }
            next.insert(norm, value);
        }
        // 先记住原始字节，再执行写盘。失败时补偿本次已经生效的变更。
        for (rel, bytes) in &before {
            self.before
                .entry(rel.clone())
                .or_insert_with(|| bytes.clone());
        }
        self.created_dirs.extend(created_dirs.iter().cloned());
        if let Err(e) = apply_changes(project, &next, &before) {
            prune_empty_dirs(project, &created_dirs);
            return Err(e);
        }
        // 记录工具实际写入磁盘的目标字节，确保撤销比对哈希不会被轮次中用户外部编辑污染
        for (rel, value) in next {
            self.written.insert(rel, value);
        }
        Ok(())
    }

    pub(super) fn finish(
        self,
        project: &Project,
        user_prompt: String,
    ) -> Result<Option<AgentTurnChangeSummary>, String> {
        let mut changes = Vec::new();
        let mut files = Vec::new();
        let mut final_state = Changes::new();
        for (path, before) in &self.before {
            let after = match self.written.get(path) {
                Some(written) => written.clone(),
                None => project.read(path)?,
            };
            if *before == after {
                continue;
            }
            let kind = match (before, &after) {
                (None, _) => AgentFileChangeKind::Created,
                (_, None) => AgentFileChangeKind::Deleted,
                _ => AgentFileChangeKind::Modified,
            };
            let (lines_added, lines_removed) = line_changes(before.as_deref(), after.as_deref());
            files.push(AgentFileChange {
                path: path.clone(),
                kind,
                lines_added,
                lines_removed,
            });
            changes.push(SnapshotFile {
                path: path.clone(),
                before_base64: before.as_ref().map(|bytes| STANDARD.encode(bytes)),
                after_sha256: after.as_ref().map(|bytes| sha256_bytes_hex(bytes)),
            });
            final_state.insert(path.clone(), after);
        }
        prune_empty_dirs(project, &self.created_dirs);
        if files.is_empty() {
            return Ok(None);
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let seq = NEXT_SNAPSHOT.fetch_add(1, Ordering::Relaxed);
        let summary = AgentTurnChangeSummary {
            snapshot_id: format!("{stamp:020}-{}-{seq}", std::process::id()),
            created_at: now_iso_utc(),
            user_prompt_preview: user_prompt.chars().take(160).collect(),
            files,
            rolled_back: false,
        };
        let record = SnapshotRecord {
            summary,
            changes,
            created_dirs: self.created_dirs,
        };
        if let Err(e) = project.save_snapshot(&record) {
            let mut revert_before = Changes::new();
            let mut revert_current = Changes::new();
            for (path, before_bytes) in self.before {
                if let Some(expected_after) = final_state.get(&path) {
                    if project.read(&path).ok().as_ref() == Some(expected_after) {
                        revert_before.insert(path.clone(), before_bytes);
                        revert_current.insert(path, expected_after.clone());
                    }
                }
            }
            apply_changes(project, &revert_before, &revert_current)?;
            prune_empty_dirs(project, &record.created_dirs);
            return Err(format!("无法保存轮次快照，已还原本轮文件：{e}"));
        }
        let _ = project.prune();
        Ok(Some(record.summary))
    }
}

fn apply_changes(project: &Project, next: &Changes, previous: &Changes) -> Result<(), String> {
    let mut applied: Vec<&str> = Vec::new();
    for (path, value) in next {
        if let Err(error) = project.set(path, value.as_deref()) {
            let failures: Vec<_> = applied
                .into_iter()
                .rev()
                .filter_map(|path| project.set(path, previous[path].as_deref()).err())
                .collect();
            return if failures.is_empty() {
                Err(error)
            } else {
                Err(format!("{error}，还原失败：{}", failures.join("、")))
            };
        }
        applied.push(path);
    }
    Ok(())
}

fn prune_empty_dirs(project: &Project, dirs: &BTreeSet<String>) {
    for dir in dirs.iter().rev() {
        if let Ok(path) = resolve_contained_target(&project.root, dir) {
            let _ = fs::remove_dir(path);
        }
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub fn list_turn_snapshots(
    app_data_dir: &str,
    target: &AgentProjectTarget,
) -> Result<Vec<AgentTurnChangeSummary>, String> {
    let project = Project::open(app_data_dir, target)?;
    Ok(project
        .snapshot_records()?
        .into_iter()
        .take(RETAIN_TURNS)
        .map(|r| r.summary)
        .collect())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn rollback_turn_snapshot(
    app_data_dir: &str,
    target: &AgentProjectTarget,
    snapshot_id: &str,
) -> Result<AgentRollbackResult, String> {
    let project = Project::open(app_data_dir, target)?;
    let _lock = project.lock()?;
    let mut record = project.snapshot_record(snapshot_id)?;
    if record.summary.rolled_back {
        return Err("该轮次已撤销".into());
    }
    let mut restore = Changes::new();
    let mut current = Changes::new();
    for change in &record.changes {
        let (path, _) = project.resolve(&change.path)?;
        let data = project.read(&path)?;
        if data.as_ref().map(|bytes| sha256_bytes_hex(bytes)) != change.after_sha256 {
            return Err(format!("文件自该轮次后已变化，撤销已停止：{path}"));
        }
        let restored = change
            .before_base64
            .as_ref()
            .map(|bytes| STANDARD.decode(bytes))
            .transpose()
            .map_err(|_| "快照的原始文件编码无效")?;
        restore.insert(path.clone(), restored);
        current.insert(path, data);
    }
    apply_changes(&project, &restore, &current)?;
    record.summary.rolled_back = true;
    if let Err(e) = project.save_snapshot(&record) {
        apply_changes(&project, &current, &restore)?;
        return Err(e);
    }
    prune_empty_dirs(&project, &record.created_dirs);
    Ok(AgentRollbackResult {
        snapshot_id: snapshot_id.into(),
        restored_paths: restore.into_keys().collect(),
        rolled_back: true,
    })
}

fn line_changes(before: Option<&[u8]>, after: Option<&[u8]>) -> (u32, u32) {
    let Ok(before) = std::str::from_utf8(before.unwrap_or_default()) else {
        return (0, 0);
    };
    let Ok(after) = std::str::from_utf8(after.unwrap_or_default()) else {
        return (0, 0);
    };
    let left: Vec<_> = before.split_inclusive('\n').collect();
    let right: Vec<_> = after.split_inclusive('\n').collect();
    let prefix = left.iter().zip(&right).take_while(|(a, b)| a == b).count();
    let left = &left[prefix..];
    let right = &right[prefix..];
    let suffix = left
        .iter()
        .rev()
        .zip(right.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let left = &left[..left.len() - suffix];
    let right = &right[..right.len() - suffix];
    if left.is_empty() || right.is_empty() {
        return (right.len() as u32, left.len() as u32);
    }
    // Myers 最短编辑序列，按原始行内容统计增删。
    let n = left.len() as isize;
    let m = right.len() as isize;
    let span = n + m;
    let offset = span + 1;
    let mut furthest = vec![0; (2 * span + 3) as usize];
    for distance in 0..=span {
        for diagonal in (-distance..=distance).step_by(2) {
            let i = (offset + diagonal) as usize;
            let mut x = if diagonal == -distance
                || (diagonal != distance && furthest[i - 1] < furthest[i + 1])
            {
                furthest[i + 1]
            } else {
                furthest[i - 1] + 1
            };
            let mut y = x - diagonal;
            while x < n && y < m && left[x as usize] == right[y as usize] {
                x += 1;
                y += 1;
            }
            if x >= n && y >= m {
                let added = (distance + m - n) / 2;
                return (added as u32, (distance - added) as u32);
            }
            furthest[i] = x;
        }
    }
    unreachable!()
}
