use crate::error::AppError;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

pub const DEFAULT_DEBOUNCE_MS: u64 = 150;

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
    if let Ok(rel) = abs_path.strip_prefix(worldbook_path) {
        let posix = rel_to_posix(rel)?;
        return Some(format!("世界书/{posix}"));
    }

    if let Ok(rel) = abs_path.strip_prefix(project_root) {
        let posix = rel_to_posix(rel)?;
        if posix == "卡面.yaml" || posix == "yggdrasill.yaml" || posix.starts_with("外观/") {
            return Some(posix);
        }
    }

    None
}

enum DebounceSignal {
    Path(String),
    Stop,
}

pub struct WorkspaceWatcher {
    _watcher: RecommendedWatcher,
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

        let worker = thread::Builder::new()
            .name("ygg-watcher-debounce".to_string())
            .spawn(move || {
                let mut pending = BTreeSet::new();
                loop {
                    if pending.is_empty() {
                        match rx.recv() {
                            Ok(DebounceSignal::Path(p)) => {
                                pending.insert(p);
                            }
                            Ok(DebounceSignal::Stop) | Err(_) => break,
                        }
                    } else {
                        match rx.recv_timeout(debounce_dur) {
                            Ok(DebounceSignal::Path(p)) => {
                                pending.insert(p);
                            }
                            Ok(DebounceSignal::Stop) | Err(RecvTimeoutError::Disconnected) => {
                                break;
                            }
                            Err(RecvTimeoutError::Timeout) => {
                                let batch: Vec<String> = pending.iter().cloned().collect();
                                pending.clear();
                                if !batch.is_empty() {
                                    on_batch(batch);
                                }
                            }
                        }
                    }
                }
            })
            .map_err(|e| {
                AppError::internal(format!("启动监听去抖线程失败：{e}"), "watcher.thread")
            })?;

        let tx_event = tx.clone();
        let proj_for_cb = real_project.clone();
        let wb_for_cb = real_worldbook.clone();

        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                for raw_path in event.paths {
                    let candidate = fs::canonicalize(&raw_path).unwrap_or(raw_path);
                    if let Some(rel) =
                        normalize_watched_event_path(&proj_for_cb, &wb_for_cb, &candidate)
                    {
                        let _ = tx_event.send(DebounceSignal::Path(rel));
                    }
                }
            }
        })
        .map_err(|e| AppError::internal(format!("初始化文件监听器失败：{e}"), "watcher.init"))?;

        watcher
            .watch(&real_worldbook, RecursiveMode::Recursive)
            .map_err(|e| AppError::internal(format!("监听世界书目录失败：{e}"), "watcher.watch"))?;

        if real_project != real_worldbook {
            let _ = watcher.watch(&real_project, RecursiveMode::NonRecursive);
            let appearance_dir = real_project.join("外观");
            if appearance_dir.is_dir() {
                let _ = watcher.watch(&appearance_dir, RecursiveMode::Recursive);
            }
        }

        Ok(Self {
            _watcher: watcher,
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
