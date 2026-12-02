use crate::error::AppError;
use notify::event::ModifyKind;
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

pub const DEFAULT_DEBOUNCE_MS: u64 = 200;

pub fn is_relevant_event_kind(kind: &EventKind) -> bool {
    matches!(
        kind,
        EventKind::Create(_)
            | EventKind::Modify(ModifyKind::Data(_) | ModifyKind::Name(_) | ModifyKind::Any)
            | EventKind::Remove(_)
    )
}

pub fn is_ignored_component(name: &str) -> bool {
    name == ".git"
        || name == "node_modules"
        || name.starts_with(".ygg-tmp-")
        || name.starts_with('.')
        || name.ends_with(".swp")
        || name.ends_with(".swo")
        || name.ends_with('~')
}

fn rel_to_posix(rel: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(os) => {
                let s = os.to_str()?;
                if is_ignored_component(s) {
                    return None;
                }
                parts.push(s);
            }
            Component::CurDir => continue,
            _ => return None,
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

/// 将绝对路径过滤并规范化为受管 POSIX 相对路径；被过滤（`.git`、`node_modules`、临时/交换文件等）返回 `None`。
pub fn normalize_watched_event_path(
    project_root: &Path,
    worldbook_path: &Path,
    abs_path: &Path,
) -> Option<String> {
    if abs_path == worldbook_path {
        return Some("世界书".into());
    }
    if let Ok(rel) = abs_path.strip_prefix(worldbook_path) {
        let posix = rel_to_posix(rel)?;
        return Some(format!("世界书/{posix}"));
    }

    if let Ok(rel) = abs_path.strip_prefix(project_root) {
        let posix = rel_to_posix(rel)?;
        if posix == "卡面.yaml"
            || posix == "yggdrasill.yaml"
            || posix == "外观"
            || posix.starts_with("外观/")
        {
            return Some(posix);
        }
    }

    None
}

fn is_plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

enum DebounceSignal {
    Path(String),
    Stop,
}

pub struct WorkspaceWatcher {
    tx: Sender<DebounceSignal>,
    worker: Option<JoinHandle<()>>,
}

impl WorkspaceWatcher {
    pub fn start<F>(
        project_root: &Path,
        worldbook_path: &Path,
        debounce_ms: u64,
        on_batch: F,
    ) -> Result<Self, AppError>
    where
        F: Fn(Vec<String>) + Send + 'static,
    {
        let real_project = fs::canonicalize(project_root).map_err(|e| {
            AppError::bad_request(format!("监听项目路径无效：{e}"), "watcher.invalid")
        })?;
        let real_worldbook = fs::canonicalize(worldbook_path).map_err(|e| {
            AppError::bad_request(format!("监听世界书路径无效：{e}"), "watcher.invalid")
        })?;

        let (tx, rx) = mpsc::channel::<DebounceSignal>();
        let debounce_dur = Duration::from_millis(debounce_ms.max(20));

        let tx_event = tx.clone();
        let proj_for_cb = real_project.clone();
        let wb_for_cb = real_worldbook.clone();

        let mut watcher = RecommendedWatcher::new(
            move |res: notify::Result<Event>| {
                let Ok(event) = res else { return };
                if !is_relevant_event_kind(&event.kind) {
                    return;
                }
                // notify 返回以监听根为前缀的路径。保留原路径，避免跟随符号链接。
                for path in event.paths {
                    if let Some(rel) = normalize_watched_event_path(&proj_for_cb, &wb_for_cb, &path)
                    {
                        let _ = tx_event.send(DebounceSignal::Path(rel));
                    }
                }
            },
            Config::default().with_follow_symlinks(false),
        )
        .map_err(|e| AppError::internal(format!("初始化文件监听器失败：{e}"), "watcher.init"))?;

        watcher
            .watch(&real_worldbook, RecursiveMode::Recursive)
            .map_err(|e| AppError::internal(format!("监听世界书目录失败：{e}"), "watcher.watch"))?;

        let separate_root = real_project != real_worldbook;
        let appearance_dir = real_project.join("外观");
        if separate_root {
            let _ = watcher.watch(&real_project, RecursiveMode::NonRecursive);
            if is_plain_dir(&appearance_dir) {
                let _ = watcher.watch(&appearance_dir, RecursiveMode::Recursive);
            }
        }

        let worker = thread::Builder::new()
            .name("ygg-watcher-debounce".to_string())
            .spawn(move || {
                let mut pending = BTreeSet::new();
                loop {
                    let signal = if pending.is_empty() {
                        rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
                    } else {
                        rx.recv_timeout(debounce_dur)
                    };
                    match signal {
                        Ok(DebounceSignal::Path(path)) => {
                            pending.insert(path);
                        }
                        Ok(DebounceSignal::Stop) | Err(RecvTimeoutError::Disconnected) => break,
                        Err(RecvTimeoutError::Timeout) => {
                            // 根目录被移走或替换后，重新绑定到当前路径。
                            if separate_root {
                                for (rel, dir) in
                                    [("世界书", &real_worldbook), ("外观", &appearance_dir)]
                                {
                                    if pending.contains(rel) {
                                        let _ = watcher.unwatch(dir);
                                        if is_plain_dir(dir) {
                                            let _ = watcher.watch(dir, RecursiveMode::Recursive);
                                        }
                                    }
                                }
                            }
                            on_batch(std::mem::take(&mut pending).into_iter().collect());
                        }
                    }
                }
            })
            .map_err(|e| {
                AppError::internal(format!("启动监听去抖线程失败：{e}"), "watcher.thread")
            })?;

        Ok(Self {
            tx,
            worker: Some(worker),
        })
    }

    pub fn stop(&mut self) {
        let _ = self.tx.send(DebounceSignal::Stop);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for WorkspaceWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

/// 纯函数批量去重过滤（便于无窗口环境测试）。
pub fn filter_event_paths(
    project_root: &Path,
    worldbook_path: &Path,
    paths: &[PathBuf],
) -> Vec<String> {
    let mut set = BTreeSet::new();
    for p in paths {
        if let Some(rel) = normalize_watched_event_path(project_root, worldbook_path, p) {
            set.insert(rel);
        }
    }
    set.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tempfile::TempDir;

    #[test]
    fn relevant_event_kinds_only_include_content_and_structure_changes() {
        use notify::event::{
            AccessKind, AccessMode, CreateKind, DataChange, MetadataKind, RemoveKind, RenameMode,
        };
        use EventKind::*;

        for kind in [
            Create(CreateKind::Any),
            Modify(ModifyKind::Data(DataChange::Content)),
            Modify(ModifyKind::Name(RenameMode::Both)),
            Modify(ModifyKind::Any),
            Remove(RemoveKind::Any),
        ] {
            assert!(is_relevant_event_kind(&kind), "{kind:?}");
        }
        for kind in [
            Access(AccessKind::Any),
            Access(AccessKind::Read),
            Access(AccessKind::Open(AccessMode::Any)),
            Access(AccessKind::Close(AccessMode::Read)),
            Access(AccessKind::Close(AccessMode::Write)),
            Access(AccessKind::Close(AccessMode::Other)),
            Access(AccessKind::Other),
            Modify(ModifyKind::Metadata(MetadataKind::Any)),
            Modify(ModifyKind::Other),
            Other,
            Any,
        ] {
            assert!(!is_relevant_event_kind(&kind), "{kind:?}");
        }
    }

    #[test]
    fn real_notify_ignores_reads_then_reports_one_write() {
        let tmp = TempDir::new().expect("temp");
        let worldbook = tmp.path().join("世界书");
        fs::create_dir(&worldbook).expect("mkdir");
        let first = worldbook.join("一.yaml");
        let second = worldbook.join("二.yaml");
        fs::write(&first, "a: 1").expect("seed first");
        fs::write(&second, "b: 1").expect("seed second");

        let debounce_ms = DEFAULT_DEBOUNCE_MS;
        let quiet_window = Duration::from_millis(4 * debounce_ms);
        let (tx, rx) = mpsc::channel();
        let _watcher = WorkspaceWatcher::start(tmp.path(), &worldbook, debounce_ms, move |paths| {
            tx.send(paths).expect("send batch");
        })
        .expect("watcher");

        for _ in 0..6 {
            assert_eq!(fs::read_to_string(&first).unwrap(), "a: 1");
            assert_eq!(fs::read_to_string(&second).unwrap(), "b: 1");
            assert!(fs::metadata(&first).unwrap().is_file());
        }
        assert_eq!(
            rx.recv_timeout(quiet_window),
            Err(RecvTimeoutError::Timeout),
            "只读阶段必须零回调"
        );

        fs::write(&first, "a: 2").expect("modify");
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(4)).unwrap(),
            ["世界书/一.yaml"]
        );
        assert_eq!(
            rx.recv_timeout(quiet_window),
            Err(RecvTimeoutError::Timeout),
            "写入后只能收到一次回调"
        );
        eprintln!("reads: 0 batches over {quiet_window:?}; one write: 1 batch, no duplicate over {quiet_window:?}");
    }

    #[test]
    fn real_notify_watches_appearance_created_after_open() {
        use std::time::Instant;

        let tmp = TempDir::new().expect("temp");
        let worldbook = tmp.path().join("世界书");
        let appearance = tmp.path().join("外观");
        fs::create_dir(&worldbook).expect("mkdir");
        let (tx, rx) = mpsc::channel();
        let _watcher =
            WorkspaceWatcher::start(tmp.path(), &worldbook, DEFAULT_DEBOUNCE_MS, move |paths| {
                tx.send(paths).expect("send batch");
            })
            .expect("watcher");
        let timeout = Duration::from_secs(4);
        // macOS FSEvents 可能把启动监听前刚创建的「世界书」合批进首帧，按包含目标路径等待。
        let wait_for = |target: &str| {
            let deadline = Instant::now() + timeout;
            loop {
                let remaining = deadline.saturating_duration_since(Instant::now());
                let batch = rx
                    .recv_timeout(remaining)
                    .unwrap_or_else(|e| panic!("expected watcher batch containing {target}: {e}"));
                if batch.iter().any(|p| p == target) {
                    return;
                }
            }
        };

        fs::create_dir(&appearance).expect("create appearance");
        wait_for("外观");
        fs::write(appearance.join("主题.yaml"), "名称: 示例").expect("write theme");
        wait_for("外观/主题.yaml");
    }

    #[test]
    fn filters_git_node_modules_temp_and_swap_files() {
        let project = Path::new("/work/proj");
        let wb = Path::new("/work/proj/世界书");
        let input = vec![
            project.join(".git/index"),
            project.join("node_modules/pkg/index.js"),
            wb.join("设定/.ygg-tmp-1234"),
            wb.join("设定/世界观.yaml.swp"),
            wb.join("设定/世界观.yaml~"),
            wb.join("设定/世界观.yaml"),
            project.join("卡面.yaml"),
            project.join("外观/主题.yaml"),
            project.join("README.md"),
        ];

        let filtered = filter_event_paths(project, wb, &input);
        assert_eq!(
            filtered,
            vec!["世界书/设定/世界观.yaml", "卡面.yaml", "外观/主题.yaml",]
        );
    }

    #[test]
    fn real_notify_watcher_debounces_and_filters() {
        let tmp = TempDir::new().expect("temp");
        let project = tmp.path().join("proj");
        let wb = project.join("世界书");
        fs::create_dir_all(wb.join("设定")).expect("mkdir");
        fs::create_dir_all(project.join(".git")).expect("mkdir git");
        let target = wb.join("设定/测试.yaml");
        fs::write(&target, "a: 1\n").expect("seed");

        let received = Arc::new(Mutex::new(Vec::<Vec<String>>::new()));
        let rec_clone = Arc::clone(&received);
        let mut watcher = WorkspaceWatcher::start(&project, &wb, 80, move |batch| {
            rec_clone.lock().expect("lock").push(batch);
        })
        .expect("start watcher");

        // 写入应被忽略的 .git 与 .ygg-tmp-* 文件
        fs::write(project.join(".git/HEAD"), "ref: refs/heads/main\n").expect("write git");
        fs::write(wb.join("设定/.ygg-tmp-abc"), "tmp").expect("write tmp");
        // 连续修改目标文件两次，去抖后应聚合触发
        fs::write(&target, "a: 2\n").expect("modify 1");
        fs::write(&target, "a: 3\n").expect("modify 2");

        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        let mut seen_target = false;
        while std::time::Instant::now() < deadline {
            {
                let batches = received.lock().expect("lock");
                for batch in batches.iter() {
                    assert!(
                        !batch
                            .iter()
                            .any(|p| p.contains(".git") || p.contains(".ygg-tmp-")),
                        "不应包含被过滤路径：{batch:?}"
                    );
                    if batch.iter().any(|p| p == "世界书/设定/测试.yaml") {
                        seen_target = true;
                    }
                }
            }
            if seen_target {
                break;
            }
            thread::sleep(Duration::from_millis(40));
        }

        watcher.stop();
        assert!(seen_target, "真实目录修改后应经去抖回调收到目标文件");
    }
}
