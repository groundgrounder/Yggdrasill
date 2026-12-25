use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    api::agent::extensions::supported_agent_sync_path,
    norms, package,
    storage::{self, AppSettings, SaveData, WorldMeta},
    workspace::{self, atomic_write_contained, resolve_contained_target, sha256_bytes_hex},
};

use super::{
    config::{self, WebDavConfig},
    crypto,
    webdav::WebDav,
};

type Manifest = BTreeMap<String, FileEntry>;
type Index = BTreeMap<String, WorkEntry>;
type Hashes = BTreeMap<String, String>;
type Files = BTreeMap<String, Vec<u8>>;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
struct FileEntry {
    plain_sha256: String,
    encrypted: bool,
    updated_at: String,
    deleted: bool,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
struct WorkEntry {
    title: String,
    updated_at: String,
    deleted: bool,
}

#[derive(Serialize, Deserialize)]
struct SettingsDoc {
    updated_at: String,
    plain_sha256: String,
    envelope: crypto::Envelope,
}

#[derive(Default, Serialize, Deserialize)]
struct Baseline {
    scope: String,
    works: BTreeMap<String, Hashes>,
    settings_fields: Option<Hashes>,
    works_encryption: Option<bool>,
    #[serde(default)]
    agent_files: Hashes,
    #[serde(default)]
    agent_encryption: Option<bool>,
    #[serde(default)]
    norms_files: Hashes,
    #[serde(default)]
    norms_encryption: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SyncConflict {
    pub work_id: Option<String>,
    pub path: String,
    pub copy_path: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct SyncRunReport {
    pub uploaded: u32,
    pub downloaded: u32,
    pub deleted: u32,
    pub conflicts: Vec<SyncConflict>,
    pub settings_synced: bool,
    pub synced_works: u32,
    pub completed_at: String,
    pub summary: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Action {
    Equal,
    Upload,
    Download,
    Conflict,
}

fn compare(local: Option<&str>, base: Option<&str>, remote: Option<&str>) -> Action {
    if local == remote {
        Action::Equal
    } else if local == base || local.is_none() && remote != base {
        Action::Download
    } else if remote == base || remote.is_none() {
        Action::Upload
    } else {
        Action::Conflict
    }
}

pub(super) async fn sync_all(
    app_data_dir: &str,
    dav: &mut WebDav,
    config: &WebDavConfig,
) -> Result<SyncRunReport, String> {
    let scope = sha256_bytes_hex(
        format!(
            "{}\n{}",
            config.endpoint_url.trim().trim_end_matches('/'),
            config.username
        )
        .as_bytes(),
    );
    let mut state = config::read_state::<Baseline>(app_data_dir)?
        .filter(|baseline| baseline.scope == scope)
        .unwrap_or_else(|| Baseline {
            scope,
            ..Baseline::default()
        });

    let mut report = SyncRunReport::default();
    let fields = sync_settings(
        app_data_dir,
        dav,
        config,
        state.settings_fields.as_ref(),
        &mut report,
    )
    .await?;
    state.settings_fields = Some(fields);
    config::write_state(app_data_dir, &state)?;

    let app_dir_buf = PathBuf::from(app_data_dir);
    let canonical_app =
        tokio::task::spawn_blocking(move || app_dir_buf.canonicalize().map_err(|e| e.to_string()))
            .await
            .map_err(|_| "sync_local_task_failed".to_string())??;
    let agent_dir = resolve_contained_target(&canonical_app, "agent")?;
    let mut agent_sync = AgentSync {
        dav,
        config,
        dir: &agent_dir,
        report: &mut report,
        encryption_change: match state.agent_encryption {
            Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
            None if config.encrypt_works => Some(true),
            _ => None,
        },
    };
    let agent_hashes = agent_sync.run(&state.agent_files).await?;
    state.agent_files = agent_hashes;
    state.agent_encryption = Some(config.encrypt_works);
    config::write_state(app_data_dir, &state)?;

    let norms_dir = resolve_contained_target(&canonical_app, "norms")?;
    let mut norms_sync = NormsSync {
        dav,
        config,
        dir: &norms_dir,
        report: &mut report,
        encryption_change: match state.norms_encryption {
            Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
            None if config.encrypt_works => Some(true),
            _ => None,
        },
    };
    let norms_hashes = norms_sync.run(&state.norms_files).await?;
    state.norms_files = norms_hashes;
    state.norms_encryption = Some(config.encrypt_works);
    config::write_state(app_data_dir, &state)?;

    let app_dir_owned = app_data_dir.to_string();
    let (root, local_worlds) = tokio::task::spawn_blocking(move || {
        let root = storage::worlds_root(&app_dir_owned);
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        let root = root.canonicalize().map_err(|e| e.to_string())?;
        let local_worlds = storage::list_worlds(&app_dir_owned)?;
        Ok::<_, String>((root, local_worlds))
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())??;
    let mut index = dav
        .get_json::<Index>("index.json")
        .await?
        .unwrap_or_default();
    let ids: BTreeSet<_> = local_worlds
        .into_iter()
        .map(|meta| meta.id)
        .chain(index.keys().cloned())
        .chain(state.works.keys().cloned())
        .collect();

    for id in ids {
        validate_work_id(&id)?;
        let dir = resolve_contained_target(&root, &id)?;
        let index_entry = index.get(&id).cloned();
        let mut work = WorkSync {
            dav,
            config,
            id: &id,
            dir: &dir,
            report: &mut report,
            index_entry,
            encryption_change: match state.works_encryption {
                Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
                None if config.encrypt_works => Some(true),
                _ => None,
            },
        };
        let (entry, hashes) = work.run(&mut index, state.works.get(&id)).await?;
        if let Some(entry) = entry {
            if index.get(&id) != Some(&entry) {
                index.insert(id.clone(), entry);
                dav.put_json("index.json", &index).await?;
            }
        }
        if hashes.is_empty() {
            state.works.remove(&id);
        } else {
            state.works.insert(id, hashes);
        }
        config::write_state(app_data_dir, &state)?;
    }

    state.works_encryption = Some(config.encrypt_works);
    config::write_state(app_data_dir, &state)?;
    report.completed_at = storage::now_iso_utc();
    report.summary = if report.conflicts.is_empty() {
        "completed"
    } else {
        "conflicts_preserved"
    }
    .into();
    Ok(report)
}

fn validate_work_id(id: &str) -> Result<(), String> {
    storage::validate_safe_id(id)?;
    if id.starts_with('.') || storage::is_local_world_id(id) {
        return Err("sync_remote_work_invalid".into());
    }
    Ok(())
}

fn supported_path(path: &str) -> bool {
    if path.split('/').any(|name| {
        name.is_empty()
            || name.starts_with('.')
            || name.ends_with(['~', ' ', '.'])
            || name.ends_with(".tmp")
            || name
                .chars()
                .any(|c| c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
            || workspace::is_windows_reserved_device_name(name)
    }) {
        return false;
    }
    match path {
        "meta.json" | "cover.png" | "origin_card.json" => true,
        _ => {
            if let Some(file) = path.strip_prefix("files/") {
                return workspace::ensure_managed_rel_path(file, false).is_ok();
            }
            path.strip_prefix("saves/")
                .and_then(|p| p.strip_suffix(".json"))
                .is_some_and(|id| storage::validate_safe_id(id).is_ok())
        }
    }
}

fn is_pristine_bundled_world(id: &str, files: &Files) -> bool {
    if id != "sanguo-bundled" {
        return false;
    }
    let Some(meta_bytes) = files.get("meta.json") else {
        return false;
    };
    let Ok(meta) = serde_json::from_slice::<WorldMeta>(meta_bytes) else {
        return false;
    };
    if meta.source_type != "bundled"
        || meta.current_floor != 0
        || meta.novel_chapter_count != 0
        || meta.pending_growth_count != 0
    {
        return false;
    }
    if files
        .keys()
        .any(|k| k.starts_with("files/小说/") || k.starts_with("files/规范/"))
    {
        return false;
    }
    let save_entries: Vec<(&String, &Vec<u8>)> = files
        .iter()
        .filter(|(k, _)| k.starts_with("saves/") && k.ends_with(".json"))
        .collect();
    if save_entries.len() != 1 {
        return false;
    }
    let Ok(save) = serde_json::from_slice::<SaveData>(save_entries[0].1) else {
        return false;
    };
    save.floors.len() <= 1
        && save.growth_inbox.is_empty()
        && save
            .session
            .get("currentFloor")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            == 0
}

fn has_non_delete_diff(current: &Hashes, base: &Hashes) -> bool {
    current
        .iter()
        .any(|(path, hash)| base.get(path) != Some(hash))
}

fn validate_cover_path(cover_path: Option<&str>) -> Result<(), String> {
    if let Some(rel) = cover_path {
        if rel != "cover.png" {
            return Err("sync_work_meta_invalid".into());
        }
    }
    Ok(())
}

fn validate_path(path: &str) -> Result<(), String> {
    if path.contains('\\') || !supported_path(path) {
        return Err("sync_remote_path_invalid".into());
    }
    Ok(())
}

fn local_files(dir: &Path) -> Result<Files, String> {
    let mut files = Files::new();
    for folder in ["files", "saves"] {
        let folder_path = dir.join(folder);
        if fs::symlink_metadata(&folder_path).is_ok_and(|meta| meta.is_symlink()) {
            return Err("sync_local_path_invalid".into());
        }
        for (rel, bytes) in package::read_all_files_raw(&folder_path)? {
            let path = format!("{folder}/{rel}");
            if supported_path(&path) {
                files.insert(path, bytes);
            }
        }
    }
    for rel in ["meta.json", "cover.png", "origin_card.json"] {
        if let Some(bytes) = read_file(dir, rel)? {
            files.insert(rel.into(), bytes);
        }
    }
    Ok(files)
}

fn read_file(dir: &Path, path: &str) -> Result<Option<Vec<u8>>, String> {
    if !dir.exists() {
        return Ok(None);
    }
    let target = resolve_contained_target(dir, path)?;
    match fs::read(target) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

fn active(entry: Option<&FileEntry>) -> Option<&FileEntry> {
    entry.filter(|entry| !entry.deleted)
}

fn file_hashes(files: &Files) -> Hashes {
    files
        .iter()
        .map(|(path, bytes)| (path.clone(), sha256_bytes_hex(bytes)))
        .collect()
}

async fn check_remote_bytes_async(
    passphrase: String,
    aad: String,
    bytes: Vec<u8>,
    encrypted: bool,
    expected_sha256: String,
) -> Result<Vec<u8>, String> {
    tokio::task::spawn_blocking(move || {
        let data = if encrypted {
            let envelope =
                serde_json::from_slice(&bytes).map_err(|_| crypto::AUTHENTICATION_FAILED)?;
            crypto::decrypt(&passphrase, &aad, envelope)?
        } else {
            bytes
        };
        if sha256_bytes_hex(&data) != expected_sha256 {
            return Err("sync_remote_hash_mismatch".into());
        }
        Ok(data)
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())?
}

fn remote_hashes(manifest: &Manifest) -> Hashes {
    manifest
        .iter()
        .filter(|(_, entry)| !entry.deleted)
        .map(|(path, entry)| (path.clone(), entry.plain_sha256.clone()))
        .collect()
}

struct WorkSync<'a> {
    dav: &'a mut WebDav,
    config: &'a WebDavConfig,
    id: &'a str,
    dir: &'a Path,
    report: &'a mut SyncRunReport,
    index_entry: Option<WorkEntry>,
    encryption_change: Option<bool>,
}

#[derive(Default, Serialize, Deserialize)]
struct Pending {
    entries: Manifest,
}

struct RemoteChange {
    path: String,
    entry: FileEntry,
    bytes: Option<Vec<u8>>,
}

impl WorkSync<'_> {
    fn work_path(&self, path: &str) -> String {
        format!("works/{}/{path}", self.id)
    }

    fn remote_file(&self, path: &str) -> String {
        self.work_path(&format!("files/{path}"))
    }

    fn aad(&self, path: &str) -> String {
        format!("{}:{}/{}", crypto::WORK_FILE, self.id, path)
    }

    async fn run(
        &mut self,
        index: &mut Index,
        baseline: Option<&Hashes>,
    ) -> Result<(Option<WorkEntry>, Hashes), String> {
        let work_dir = self.dir.to_path_buf();
        let (files, local) = tokio::task::spawn_blocking(move || {
            let files = local_files(&work_dir)?;
            let local = file_hashes(&files);
            Ok::<_, String>((files, local))
        })
        .await
        .map_err(|_| "sync_local_task_failed".to_string())??;
        let mut manifest = if self.index_entry.is_some() {
            self.dav
                .get_json::<Manifest>(&self.work_path("manifest.json"))
                .await?
                .unwrap_or_default()
        } else {
            Manifest::new()
        };
        for path in manifest.keys() {
            validate_path(path)?;
        }
        if self.index_entry.is_some() {
            self.recover_pending(&mut manifest).await?;
        }
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.work_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav.note_file_parent(&self.remote_file(path));
                }
            }
        }
        let remote = remote_hashes(&manifest);
        let empty = Hashes::new();
        let base = baseline.unwrap_or(&empty);
        let have_local = local.contains_key("meta.json");
        let have_remote = remote.contains_key("meta.json");
        let had_world = base.contains_key("meta.json");

        // 无基线新设备的未游玩 0 轮内置示例主动让步于远端进度或删除墓碑，避免覆盖云端进度或复活已删示例
        let yield_bundled_to_remote = baseline.is_none()
            && self.index_entry.is_some()
            && is_pristine_bundled_world(self.id, &files);

        // A whole-work deletion racing with a file edit restores the complete edited work.
        let preserve_local =
            had_world && have_local && !have_remote && has_non_delete_diff(&local, base);
        let preserve_remote =
            had_world && !have_local && have_remote && has_non_delete_diff(&remote, base);
        let effective_base = if yield_bundled_to_remote {
            &local
        } else if preserve_local || preserve_remote {
            &empty
        } else {
            base
        };
        if !have_local && !have_remote && files.is_empty() {
            let entry = self.index_entry.clone().map(|mut entry| {
                if !entry.deleted && manifest.get("meta.json").is_some_and(|meta| meta.deleted) {
                    entry.deleted = true;
                    entry.updated_at = storage::now_iso_utc();
                }
                entry
            });
            return Ok((entry, empty));
        }
        let mut paths: Vec<_> = local
            .keys()
            .chain(remote.keys())
            .chain(base.keys())
            .cloned()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        paths.sort_by_key(|path| path == "meta.json");
        let inherited_encryption = self.config.encrypt_works
            || manifest
                .values()
                .any(|entry| !entry.deleted && entry.encrypted);
        let mut changes = Vec::new();
        let mut copies = BTreeMap::new();
        let mut resulting = local.clone();
        let mut title = self
            .index_entry
            .as_ref()
            .map(|entry| entry.title.clone())
            .unwrap_or_default();
        let touched = local != remote;
        for path in paths {
            validate_path(&path)?;
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = effective_base.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let should_encrypt = if self.config.encrypt_works {
                true
            } else {
                self.encryption_change.unwrap_or_else(|| {
                    remote_entry.map_or(inherited_encryption, |entry| entry.encrypted)
                })
            };
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != should_encrypt);
            if action == Action::Equal && !reencrypt && path != "meta.json" {
                continue;
            }
            let mut bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => self.fetch(&path, remote_entry).await?,
            };
            if action == Action::Conflict {
                let from_cloud = self
                    .fetch(&path, remote_entry)
                    .await?
                    .ok_or("sync_remote_file_missing")?;
                if path == "meta.json" {
                    let from_disk = bytes.as_ref().ok_or("sync_local_read_failed")?;
                    bytes = Some(merge_meta(from_disk, &from_cloud)?);
                    self.report.conflicts.push(SyncConflict {
                        work_id: Some(self.id.into()),
                        path: path.clone(),
                        copy_path: None,
                    });
                } else {
                    let work_dir = self.dir.to_path_buf();
                    let conflict_path = path.clone();
                    let cloud_bytes = from_cloud;
                    let remote_entry_owned =
                        remote_entry.ok_or("sync_remote_file_missing")?.clone();
                    let manifest_snapshot = manifest.clone();
                    let (candidate, copy, hash) = tokio::task::spawn_blocking(move || {
                        let (candidate, copy) = keep_work_conflict(
                            &work_dir,
                            &conflict_path,
                            &cloud_bytes,
                            &remote_entry_owned,
                            &manifest_snapshot,
                        )?;
                        let hash = sha256_bytes_hex(&copy);
                        Ok::<_, String>((candidate, copy, hash))
                    })
                    .await
                    .map_err(|_| "sync_local_task_failed".to_string())??;
                    let prior = active(manifest.get(&candidate));
                    if prior.is_none_or(|entry| {
                        entry.plain_sha256 != hash || entry.encrypted != should_encrypt
                    }) {
                        copies.insert(
                            candidate.clone(),
                            RemoteChange {
                                path: candidate.clone(),
                                entry: FileEntry {
                                    plain_sha256: hash.clone(),
                                    encrypted: should_encrypt,
                                    updated_at: storage::now_iso_utc(),
                                    deleted: false,
                                },
                                bytes: Some(copy),
                            },
                        );
                    }
                    resulting.insert(candidate.clone(), hash);
                    self.report.conflicts.push(SyncConflict {
                        work_id: Some(self.id.into()),
                        path: path.clone(),
                        copy_path: Some(candidate),
                    });
                }
            }
            if path == "meta.json" {
                if let Some(data) = &mut bytes {
                    let mut meta: WorldMeta =
                        serde_json::from_slice(data).map_err(|_| "sync_work_meta_invalid")?;
                    if meta.id != self.id {
                        return Err("sync_work_meta_invalid".into());
                    }
                    validate_cover_path(meta.cover_path.as_deref())?;
                    let save_path = format!("saves/{}.json", meta.active_save_id);
                    if !resulting.contains_key(&save_path) {
                        if let Some(slot) = resulting.keys().find_map(|p| {
                            p.strip_prefix("saves/")
                                .and_then(|p| p.strip_suffix(".json"))
                        }) {
                            let save = storage::read_save_data(self.dir, slot)?;
                            storage::update_meta_from_save(&mut meta, &save);
                            *data = pretty_json(&meta)?;
                        }
                    }
                    title = meta.title;
                }
            }
            let next_hash = if let Some(data) = bytes.clone() {
                Some(
                    tokio::task::spawn_blocking(move || sha256_bytes_hex(&data))
                        .await
                        .map_err(|_| "sync_local_task_failed".to_string())?,
                )
            } else {
                None
            };
            if l != next_hash.as_deref() {
                let work_dir = self.dir.to_path_buf();
                let write_path = path.clone();
                let expected = l.map(str::to_string);
                let payload = bytes.clone();
                tokio::task::spawn_blocking(move || {
                    apply_work_local(
                        &work_dir,
                        &write_path,
                        expected.as_deref(),
                        payload.as_deref(),
                    )
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
                if let Some(hash) = &next_hash {
                    resulting.insert(path.clone(), hash.clone());
                    self.report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    self.report.deleted += 1;
                }
            }
            if r != next_hash.as_deref() || bytes.is_some() && reencrypt {
                changes.push(RemoteChange {
                    path,
                    entry: FileEntry {
                        deleted: bytes.is_none(),
                        plain_sha256: next_hash.unwrap_or_default(),
                        encrypted: should_encrypt && bytes.is_some(),
                        updated_at: storage::now_iso_utc(),
                    },
                    bytes,
                });
            }
        }

        let deleted = !resulting.contains_key("meta.json");
        if deleted && resulting.is_empty() && yield_bundled_to_remote && self.dir.exists() {
            let work_dir = self.dir.to_path_buf();
            tokio::task::spawn_blocking(move || {
                let _ = fs::remove_dir_all(work_dir);
            })
            .await
            .map_err(|_| "sync_local_task_failed".to_string())?;
        }
        if !deleted && self.index_entry.is_none() {
            let entry = WorkEntry {
                title: title.clone(),
                updated_at: storage::now_iso_utc(),
                deleted: false,
            };
            index.insert(self.id.into(), entry.clone());
            self.dav.put_json("index.json", index).await?;
            self.index_entry = Some(entry);
        }
        changes.retain(|change| !copies.contains_key(&change.path));
        let changes = copies.into_values().chain(changes).collect::<Vec<_>>();
        if !changes.is_empty() {
            self.publish(&mut manifest, changes).await?;
        }
        let entry = self.index_entry.as_ref().map(|entry| {
            if entry.title == title && entry.deleted == deleted && !touched {
                entry.clone()
            } else {
                WorkEntry {
                    title,
                    deleted,
                    updated_at: storage::now_iso_utc(),
                }
            }
        });
        if !deleted {
            self.report.synced_works += 1;
        }
        Ok((entry, resulting))
    }

    async fn fetch(
        &self,
        path: &str,
        entry: Option<&FileEntry>,
    ) -> Result<Option<Vec<u8>>, String> {
        let Some(entry) = entry else {
            return Ok(None);
        };
        let data = self
            .dav
            .get_bytes(&self.remote_file(path))
            .await?
            .ok_or("sync_remote_file_missing")?;
        check_remote_bytes_async(
            self.config.passphrase.clone(),
            self.aad(path),
            data,
            entry.encrypted,
            entry.plain_sha256.clone(),
        )
        .await
        .map(Some)
    }

    async fn publish(
        &mut self,
        manifest: &mut Manifest,
        mut changes: Vec<RemoteChange>,
    ) -> Result<(), String> {
        // 整部作品删除时必须先删 meta.json，防止中途断网后留下“有 meta.json 但缺文件”的残缺状态
        if changes
            .iter()
            .any(|change| change.path == "meta.json" && change.entry.deleted)
        {
            changes.sort_by_key(|change| change.path != "meta.json");
        }
        self.dav
            .ensure_dir(self.work_path("").trim_end_matches('/'))
            .await?;
        let pending = Pending {
            entries: changes
                .iter()
                .map(|change| (change.path.clone(), change.entry.clone()))
                .collect(),
        };
        self.dav
            .put_json(&self.work_path("pending.json"), &pending)
            .await?;
        for change in changes {
            let target = self.remote_file(&change.path);
            if let Some(bytes) = change.bytes {
                let content = if change.entry.encrypted {
                    serde_json::to_vec(
                        &crypto::encrypt_async(
                            self.config.passphrase.clone(),
                            self.aad(&change.path),
                            bytes,
                        )
                        .await?,
                    )
                    .map_err(|_| "sync_remote_json_invalid")?
                } else {
                    bytes
                };
                let parent = target.rsplit_once('/').ok_or("sync_remote_path_invalid")?.0;
                self.dav.ensure_dir(parent).await?;
                self.dav.put_bytes(&target, content).await?;
                self.report.uploaded += 1;
            } else {
                self.dav.delete(&target).await?;
                self.report.deleted += 1;
            }
            manifest.insert(change.path, change.entry);
        }
        self.dav
            .put_json(&self.work_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&self.work_path("pending.json")).await
    }

    async fn recover_pending(&self, manifest: &mut Manifest) -> Result<(), String> {
        let pending_path = self.work_path("pending.json");
        let Some(pending) = self.dav.get_json::<Pending>(&pending_path).await? else {
            return Ok(());
        };
        if pending
            .entries
            .get("meta.json")
            .is_some_and(|entry| entry.deleted)
        {
            let mut any_deleted_missing = self
                .dav
                .get_bytes(&self.remote_file("meta.json"))
                .await?
                .is_none();
            if !any_deleted_missing {
                for (path, next) in &pending.entries {
                    validate_path(path)?;
                    if next.deleted && self.dav.get_bytes(&self.remote_file(path)).await?.is_none()
                    {
                        any_deleted_missing = true;
                        break;
                    }
                }
            }
            if any_deleted_missing {
                let mut ordered: Vec<_> = pending.entries.into_iter().collect();
                ordered.sort_by_key(|(path, _)| path != "meta.json");
                for (path, next) in ordered {
                    validate_path(&path)?;
                    if next.deleted {
                        self.dav.delete(&self.remote_file(&path)).await?;
                        manifest.insert(path, next);
                    }
                }
                self.dav
                    .put_json(&self.work_path("manifest.json"), manifest)
                    .await?;
            }
            return self.dav.delete(&pending_path).await;
        }
        for (path, next) in pending.entries {
            validate_path(&path)?;
            let bytes = self.dav.get_bytes(&self.remote_file(&path)).await?;
            let next_matched = match (bytes.as_deref(), active(Some(&next))) {
                (None, None) => true,
                (Some(raw), Some(entry)) => check_remote_bytes_async(
                    self.config.passphrase.clone(),
                    self.aad(&path),
                    raw.to_vec(),
                    entry.encrypted,
                    entry.plain_sha256.clone(),
                )
                .await
                .is_ok(),
                _ => false,
            };
            if next_matched {
                manifest.insert(path, next);
            } else {
                let prev_matched = match (bytes.as_deref(), active(manifest.get(&path))) {
                    (None, None) => true,
                    (Some(raw), Some(entry)) => check_remote_bytes_async(
                        self.config.passphrase.clone(),
                        self.aad(&path),
                        raw.to_vec(),
                        entry.encrypted,
                        entry.plain_sha256.clone(),
                    )
                    .await
                    .is_ok(),
                    _ => false,
                };
                if !prev_matched {
                    return Err("sync_remote_hash_mismatch".into());
                }
            }
        }
        self.dav
            .put_json(&self.work_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&pending_path).await
    }
}

fn apply_work_local(
    dir: &Path,
    path: &str,
    expected: Option<&str>,
    bytes: Option<&[u8]>,
) -> Result<(), String> {
    let current = read_file(dir, path)?.map(|data| sha256_bytes_hex(&data));
    if current.as_deref() != expected {
        return Err("sync_local_changed".into());
    }
    if let Some(bytes) = bytes {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        if let Some(id) = path
            .strip_prefix("saves/")
            .and_then(|p| p.strip_suffix(".json"))
        {
            let save: SaveData = serde_json::from_slice(bytes).map_err(|_| "sync_save_invalid")?;
            if save.save_id != id {
                return Err("sync_save_invalid".into());
            }
            storage::write_save_chat_mirror(dir, &save)?;
        }
        atomic_write_contained(dir, path, bytes)
    } else {
        if let Some(id) = path
            .strip_prefix("saves/")
            .and_then(|p| p.strip_suffix(".json"))
        {
            let mirror = resolve_contained_target(dir, &format!("saves/{id}.chat.jsonl"))?;
            match fs::remove_file(mirror) {
                Ok(()) => {}
                Err(err) if err.kind() == ErrorKind::NotFound => {}
                Err(err) => return Err(err.to_string()),
            }
        }
        fs::remove_file(resolve_contained_target(dir, path)?).map_err(|e| e.to_string())
    }
}

fn keep_work_conflict(
    dir: &Path,
    path: &str,
    bytes: &[u8],
    entry: &FileEntry,
    manifest: &Manifest,
) -> Result<(String, Vec<u8>), String> {
    let timestamp = super::compact_time(&entry.updated_at).ok_or("sync_remote_date_invalid")?;
    let (raw_dir, name) = path.rsplit_once('/').unwrap_or(("files/外观", path));
    let directory = if raw_dir == "files" {
        "files/外观"
    } else {
        raw_dir
    };
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let extension = if extension.is_empty() {
        String::new()
    } else {
        format!(".{extension}")
    };
    for n in 0..1000 {
        let suffix = if n == 0 {
            format!("-conflict-{timestamp}")
        } else {
            format!("-conflict-{timestamp}-{n}")
        };
        let stem = &stem[..stem.floor_char_boundary(100 - suffix.len())];
        let separator = if directory.is_empty() { "" } else { "/" };
        let leaf = if directory == "saves" {
            format!("{stem}{suffix}")
        } else {
            format!("{stem}.{}", &suffix[1..])
        };
        let candidate = format!("{directory}{separator}{leaf}{extension}");
        validate_path(&candidate)?;
        let copy = if directory == "saves" {
            let mut save: SaveData =
                serde_json::from_slice(bytes).map_err(|_| "sync_save_invalid")?;
            save.save_id = leaf.clone();
            save.name = format!("{} ({timestamp})", save.name);
            if let Some(session) = save.session.as_object_mut() {
                session.insert("saveId".into(), Value::String(leaf));
            }
            pretty_json(&save)?
        } else {
            bytes.to_vec()
        };
        let copy_hash = sha256_bytes_hex(&copy);
        if active(manifest.get(&candidate)).is_some_and(|item| item.plain_sha256 != copy_hash) {
            continue;
        }
        match read_file(dir, &candidate)? {
            Some(existing) if existing == copy => return Ok((candidate, copy)),
            Some(_) => {}
            None => {
                apply_work_local(dir, &candidate, None, Some(&copy))?;
                return Ok((candidate, copy));
            }
        }
    }
    Err("sync_conflict_name_unavailable".into())
}

fn validate_agent_path(path: &str) -> Result<(), String> {
    if path.contains('\\') || !supported_agent_sync_path(path) {
        return Err("sync_remote_path_invalid".into());
    }
    Ok(())
}

fn local_agent_files(dir: &Path) -> Result<Files, String> {
    if !dir.exists() {
        return Ok(Files::new());
    }
    if fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_symlink()) {
        return Err("sync_local_path_invalid".into());
    }
    for sub in ["AGENTS.md", "skills", "overrides"] {
        let path = dir.join(sub);
        if fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_symlink()) {
            return Err("sync_local_path_invalid".into());
        }
    }
    let mut files = Files::new();
    for (rel, bytes) in package::read_all_files_raw(dir)? {
        if supported_agent_sync_path(&rel) {
            files.insert(rel, bytes);
        }
    }
    Ok(files)
}

fn prune_empty_agent_parents(root: &Path, removed: &Path) {
    let mut cur = removed.parent();
    while let Some(dir) = cur {
        if dir == root || !dir.starts_with(root) {
            break;
        }
        match fs::remove_dir(dir) {
            Ok(()) => cur = dir.parent(),
            Err(_) => break,
        }
    }
}

struct AgentSync<'a> {
    dav: &'a mut WebDav,
    config: &'a WebDavConfig,
    dir: &'a Path,
    report: &'a mut SyncRunReport,
    encryption_change: Option<bool>,
}

impl AgentSync<'_> {
    fn agent_path(&self, path: &str) -> String {
        format!("agent/{path}")
    }

    fn remote_file(&self, path: &str) -> String {
        format!("agent/files/{path}")
    }

    fn aad(&self, path: &str) -> String {
        format!("{}:{path}", crypto::AGENT_FILE)
    }

    async fn run(&mut self, baseline: &Hashes) -> Result<Hashes, String> {
        let agent_dir = self.dir.to_path_buf();
        let (files, local) = tokio::task::spawn_blocking(move || {
            let files = local_agent_files(&agent_dir)?;
            let local = file_hashes(&files);
            Ok::<_, String>((files, local))
        })
        .await
        .map_err(|_| "sync_local_task_failed".to_string())??;
        let mut manifest = self
            .dav
            .get_json::<Manifest>(&self.agent_path("manifest.json"))
            .await?
            .unwrap_or_default();
        for path in manifest.keys() {
            validate_agent_path(path)?;
        }
        self.recover_pending(&mut manifest).await?;
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.agent_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav.note_file_parent(&self.remote_file(path));
                }
            }
        }
        let remote = remote_hashes(&manifest);
        if local.is_empty() && remote.is_empty() && baseline.is_empty() {
            return Ok(Hashes::new());
        }

        let paths: Vec<_> = local
            .keys()
            .chain(remote.keys())
            .chain(baseline.keys())
            .cloned()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let inherited_encryption = self.config.encrypt_works
            || manifest
                .values()
                .any(|entry| !entry.deleted && entry.encrypted);
        let mut changes = Vec::new();
        let mut copies = BTreeMap::new();
        let mut resulting = local.clone();

        for path in paths {
            validate_agent_path(&path)?;
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = baseline.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let should_encrypt = if self.config.encrypt_works {
                true
            } else {
                self.encryption_change.unwrap_or_else(|| {
                    remote_entry.map_or(inherited_encryption, |entry| entry.encrypted)
                })
            };
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != should_encrypt);
            if action == Action::Equal && !reencrypt {
                continue;
            }
            let bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => self.fetch(&path, remote_entry).await?,
            };
            if action == Action::Conflict {
                let from_cloud = self
                    .fetch(&path, remote_entry)
                    .await?
                    .ok_or("sync_remote_file_missing")?;
                let agent_dir = self.dir.to_path_buf();
                let conflict_path = path.clone();
                let remote_entry_owned = remote_entry.ok_or("sync_remote_file_missing")?.clone();
                let manifest_snapshot = manifest.clone();
                let (candidate, copy, hash) = tokio::task::spawn_blocking(move || {
                    let (candidate, copy) = keep_prefixed_conflict(
                        &agent_dir,
                        &conflict_path,
                        &from_cloud,
                        &remote_entry_owned,
                        &manifest_snapshot,
                        validate_agent_path,
                    )?;
                    let hash = sha256_bytes_hex(&copy);
                    Ok::<_, String>((candidate, copy, hash))
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
                let prior = active(manifest.get(&candidate));
                if prior.is_none_or(|entry| {
                    entry.plain_sha256 != hash || entry.encrypted != should_encrypt
                }) {
                    copies.insert(
                        candidate.clone(),
                        RemoteChange {
                            path: candidate.clone(),
                            entry: FileEntry {
                                plain_sha256: hash.clone(),
                                encrypted: should_encrypt,
                                updated_at: storage::now_iso_utc(),
                                deleted: false,
                            },
                            bytes: Some(copy),
                        },
                    );
                }
                resulting.insert(candidate.clone(), hash);
                self.report.conflicts.push(SyncConflict {
                    work_id: None,
                    path: format!("agent/{path}"),
                    copy_path: Some(format!("agent/{candidate}")),
                });
            }
            let next_hash = if let Some(data) = bytes.clone() {
                Some(
                    tokio::task::spawn_blocking(move || sha256_bytes_hex(&data))
                        .await
                        .map_err(|_| "sync_local_task_failed".to_string())?,
                )
            } else {
                None
            };
            if l != next_hash.as_deref() {
                let agent_dir = self.dir.to_path_buf();
                let write_path = path.clone();
                let expected = l.map(str::to_string);
                let payload = bytes.clone();
                tokio::task::spawn_blocking(move || {
                    apply_prefixed_local(
                        &agent_dir,
                        &write_path,
                        expected.as_deref(),
                        payload.as_deref(),
                    )
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
                if let Some(hash) = &next_hash {
                    resulting.insert(path.clone(), hash.clone());
                    self.report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    self.report.deleted += 1;
                }
            }
            if r != next_hash.as_deref() || bytes.is_some() && reencrypt {
                changes.push(RemoteChange {
                    path,
                    entry: FileEntry {
                        deleted: bytes.is_none(),
                        plain_sha256: next_hash.unwrap_or_default(),
                        encrypted: should_encrypt && bytes.is_some(),
                        updated_at: storage::now_iso_utc(),
                    },
                    bytes,
                });
            }
        }

        changes.retain(|change| !copies.contains_key(&change.path));
        let changes = copies.into_values().chain(changes).collect::<Vec<_>>();
        if !changes.is_empty() {
            self.publish(&mut manifest, changes).await?;
        }
        Ok(resulting)
    }

    async fn fetch(
        &self,
        path: &str,
        entry: Option<&FileEntry>,
    ) -> Result<Option<Vec<u8>>, String> {
        let Some(entry) = entry else {
            return Ok(None);
        };
        let data = self
            .dav
            .get_bytes(&self.remote_file(path))
            .await?
            .ok_or("sync_remote_file_missing")?;
        check_remote_bytes_async(
            self.config.passphrase.clone(),
            self.aad(path),
            data,
            entry.encrypted,
            entry.plain_sha256.clone(),
        )
        .await
        .map(Some)
    }

    async fn publish(
        &mut self,
        manifest: &mut Manifest,
        changes: Vec<RemoteChange>,
    ) -> Result<(), String> {
        self.dav.ensure_dir("agent").await?;
        let pending = Pending {
            entries: changes
                .iter()
                .map(|change| (change.path.clone(), change.entry.clone()))
                .collect(),
        };
        self.dav
            .put_json(&self.agent_path("pending.json"), &pending)
            .await?;
        for change in changes {
            let target = self.remote_file(&change.path);
            if let Some(bytes) = change.bytes {
                let content = if change.entry.encrypted {
                    serde_json::to_vec(
                        &crypto::encrypt_async(
                            self.config.passphrase.clone(),
                            self.aad(&change.path),
                            bytes,
                        )
                        .await?,
                    )
                    .map_err(|_| "sync_remote_json_invalid")?
                } else {
                    bytes
                };
                let parent = target.rsplit_once('/').ok_or("sync_remote_path_invalid")?.0;
                self.dav.ensure_dir(parent).await?;
                self.dav.put_bytes(&target, content).await?;
                self.report.uploaded += 1;
            } else {
                self.dav.delete(&target).await?;
                self.report.deleted += 1;
            }
            manifest.insert(change.path, change.entry);
        }
        self.dav
            .put_json(&self.agent_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&self.agent_path("pending.json")).await
    }

    async fn recover_pending(&self, manifest: &mut Manifest) -> Result<(), String> {
        let pending_path = self.agent_path("pending.json");
        let Some(pending) = self.dav.get_json::<Pending>(&pending_path).await? else {
            return Ok(());
        };
        for (path, next) in pending.entries {
            validate_agent_path(&path)?;
            let bytes = self.dav.get_bytes(&self.remote_file(&path)).await?;
            let next_matched = match (bytes.as_deref(), active(Some(&next))) {
                (None, None) => true,
                (Some(raw), Some(entry)) => check_remote_bytes_async(
                    self.config.passphrase.clone(),
                    self.aad(&path),
                    raw.to_vec(),
                    entry.encrypted,
                    entry.plain_sha256.clone(),
                )
                .await
                .is_ok(),
                _ => false,
            };
            if next_matched {
                manifest.insert(path, next);
            } else {
                let prev_matched = match (bytes.as_deref(), active(manifest.get(&path))) {
                    (None, None) => true,
                    (Some(raw), Some(entry)) => check_remote_bytes_async(
                        self.config.passphrase.clone(),
                        self.aad(&path),
                        raw.to_vec(),
                        entry.encrypted,
                        entry.plain_sha256.clone(),
                    )
                    .await
                    .is_ok(),
                    _ => false,
                };
                if !prev_matched {
                    return Err("sync_remote_hash_mismatch".into());
                }
            }
        }
        self.dav
            .put_json(&self.agent_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&pending_path).await
    }
}

fn apply_prefixed_local(
    dir: &Path,
    path: &str,
    expected: Option<&str>,
    bytes: Option<&[u8]>,
) -> Result<(), String> {
    let current = read_file(dir, path)?.map(|data| sha256_bytes_hex(&data));
    if current.as_deref() != expected {
        return Err("sync_local_changed".into());
    }
    if let Some(bytes) = bytes {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let canonical = dir.canonicalize().map_err(|e| e.to_string())?;
        atomic_write_contained(&canonical, path, bytes)
    } else {
        if !dir.exists() {
            return Ok(());
        }
        let canonical = dir.canonicalize().map_err(|e| e.to_string())?;
        let target = resolve_contained_target(&canonical, path)?;
        match fs::remove_file(&target) {
            Ok(()) => {}
            Err(err) if err.kind() == ErrorKind::NotFound => {}
            Err(err) => return Err(err.to_string()),
        }
        prune_empty_agent_parents(&canonical, &target);
        Ok(())
    }
}

fn keep_prefixed_conflict(
    dir: &Path,
    path: &str,
    bytes: &[u8],
    entry: &FileEntry,
    manifest: &Manifest,
    validate: fn(&str) -> Result<(), String>,
) -> Result<(String, Vec<u8>), String> {
    let timestamp = super::compact_time(&entry.updated_at).ok_or("sync_remote_date_invalid")?;
    let (directory, name) = path.rsplit_once('/').unwrap_or(("", path));
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let extension = if extension.is_empty() {
        String::new()
    } else {
        format!(".{extension}")
    };
    for n in 0..1000 {
        let suffix = if n == 0 {
            format!(".conflict-{timestamp}")
        } else {
            format!(".conflict-{timestamp}-{n}")
        };
        let max_stem = 100usize.saturating_sub(suffix.len()).min(stem.len());
        let stem = &stem[..stem.floor_char_boundary(max_stem)];
        let separator = if directory.is_empty() { "" } else { "/" };
        let candidate = format!("{directory}{separator}{stem}{suffix}{extension}");
        validate(&candidate)?;
        let copy = bytes.to_vec();
        let copy_hash = sha256_bytes_hex(&copy);
        if active(manifest.get(&candidate)).is_some_and(|item| item.plain_sha256 != copy_hash) {
            continue;
        }
        match read_file(dir, &candidate)? {
            Some(existing) if existing == copy => return Ok((candidate, copy)),
            Some(_) => {}
            None => {
                apply_prefixed_local(dir, &candidate, None, Some(&copy))?;
                return Ok((candidate, copy));
            }
        }
    }
    Err("sync_conflict_name_unavailable".into())
}

fn validate_global_norms_path(path: &str) -> Result<(), String> {
    if path.contains('\\') || !norms::supported_global_norms_sync_path(path) {
        return Err("sync_remote_path_invalid".into());
    }
    Ok(())
}

fn local_norms_files(dir: &Path) -> Result<Files, String> {
    if !dir.exists() {
        return Ok(Files::new());
    }
    if fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_symlink()) {
        return Err("sync_local_path_invalid".into());
    }
    let mut files = Files::new();
    for cat in norms::NORMS_CATEGORIES {
        let sub = dir.join(cat);
        if !sub.exists() {
            continue;
        }
        if fs::symlink_metadata(&sub).is_ok_and(|meta| meta.is_symlink()) {
            return Err("sync_local_path_invalid".into());
        }
        for entry in fs::read_dir(&sub).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            if meta.file_type().is_symlink() || !meta.is_file() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(ToString::to_string) else {
                continue;
            };
            let rel = format!("{cat}/{name}");
            if norms::supported_global_norms_sync_path(&rel) {
                let bytes = fs::read(&path).map_err(|e| e.to_string())?;
                files.insert(rel, bytes);
            }
        }
    }
    Ok(files)
}

struct NormsSync<'a> {
    dav: &'a mut WebDav,
    config: &'a WebDavConfig,
    dir: &'a Path,
    report: &'a mut SyncRunReport,
    encryption_change: Option<bool>,
}

impl NormsSync<'_> {
    fn norms_path(&self, path: &str) -> String {
        format!("norms/{path}")
    }

    fn remote_file(&self, path: &str) -> String {
        format!("norms/files/{path}")
    }

    fn aad(&self, path: &str) -> String {
        format!("{}:{path}", crypto::NORMS_FILE)
    }

    async fn run(&mut self, baseline: &Hashes) -> Result<Hashes, String> {
        let norms_dir = self.dir.to_path_buf();
        let (files, local) = tokio::task::spawn_blocking(move || {
            let files = local_norms_files(&norms_dir)?;
            let local = file_hashes(&files);
            Ok::<_, String>((files, local))
        })
        .await
        .map_err(|_| "sync_local_task_failed".to_string())??;
        let mut manifest = self
            .dav
            .get_json::<Manifest>(&self.norms_path("manifest.json"))
            .await?
            .unwrap_or_default();
        for path in manifest.keys() {
            validate_global_norms_path(path)?;
        }
        self.recover_pending(&mut manifest).await?;
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.norms_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav.note_file_parent(&self.remote_file(path));
                }
            }
        }
        let remote = remote_hashes(&manifest);
        if local.is_empty() && remote.is_empty() && baseline.is_empty() {
            return Ok(Hashes::new());
        }

        let paths: Vec<_> = local
            .keys()
            .chain(remote.keys())
            .chain(baseline.keys())
            .cloned()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let inherited_encryption = self.config.encrypt_works
            || manifest
                .values()
                .any(|entry| !entry.deleted && entry.encrypted);
        let mut changes = Vec::new();
        let mut copies = BTreeMap::new();
        let mut resulting = local.clone();

        for path in paths {
            validate_global_norms_path(&path)?;
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = baseline.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let should_encrypt = if self.config.encrypt_works {
                true
            } else {
                self.encryption_change.unwrap_or_else(|| {
                    remote_entry.map_or(inherited_encryption, |entry| entry.encrypted)
                })
            };
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != should_encrypt);
            if action == Action::Equal && !reencrypt {
                continue;
            }
            let bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => self.fetch(&path, remote_entry).await?,
            };
            if action == Action::Conflict {
                let from_cloud = self
                    .fetch(&path, remote_entry)
                    .await?
                    .ok_or("sync_remote_file_missing")?;
                let norms_dir = self.dir.to_path_buf();
                let conflict_path = path.clone();
                let remote_entry_owned = remote_entry.ok_or("sync_remote_file_missing")?.clone();
                let manifest_snapshot = manifest.clone();
                let (candidate, copy, hash) = tokio::task::spawn_blocking(move || {
                    let (candidate, copy) = keep_prefixed_conflict(
                        &norms_dir,
                        &conflict_path,
                        &from_cloud,
                        &remote_entry_owned,
                        &manifest_snapshot,
                        validate_global_norms_path,
                    )?;
                    let hash = sha256_bytes_hex(&copy);
                    Ok::<_, String>((candidate, copy, hash))
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
                let prior = active(manifest.get(&candidate));
                if prior.is_none_or(|entry| {
                    entry.plain_sha256 != hash || entry.encrypted != should_encrypt
                }) {
                    copies.insert(
                        candidate.clone(),
                        RemoteChange {
                            path: candidate.clone(),
                            entry: FileEntry {
                                plain_sha256: hash.clone(),
                                encrypted: should_encrypt,
                                updated_at: storage::now_iso_utc(),
                                deleted: false,
                            },
                            bytes: Some(copy),
                        },
                    );
                }
                resulting.insert(candidate.clone(), hash);
                self.report.conflicts.push(SyncConflict {
                    work_id: None,
                    path: format!("norms/{path}"),
                    copy_path: Some(format!("norms/{candidate}")),
                });
            }
            let next_hash = if let Some(data) = bytes.clone() {
                Some(
                    tokio::task::spawn_blocking(move || sha256_bytes_hex(&data))
                        .await
                        .map_err(|_| "sync_local_task_failed".to_string())?,
                )
            } else {
                None
            };
            if l != next_hash.as_deref() {
                let norms_dir = self.dir.to_path_buf();
                let write_path = path.clone();
                let expected = l.map(str::to_string);
                let payload = bytes.clone();
                tokio::task::spawn_blocking(move || {
                    apply_prefixed_local(
                        &norms_dir,
                        &write_path,
                        expected.as_deref(),
                        payload.as_deref(),
                    )
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
                if let Some(hash) = &next_hash {
                    resulting.insert(path.clone(), hash.clone());
                    self.report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    self.report.deleted += 1;
                }
            }
            if r != next_hash.as_deref() || bytes.is_some() && reencrypt {
                changes.push(RemoteChange {
                    path,
                    entry: FileEntry {
                        deleted: bytes.is_none(),
                        plain_sha256: next_hash.unwrap_or_default(),
                        encrypted: should_encrypt && bytes.is_some(),
                        updated_at: storage::now_iso_utc(),
                    },
                    bytes,
                });
            }
        }

        changes.retain(|change| !copies.contains_key(&change.path));
        let changes = copies.into_values().chain(changes).collect::<Vec<_>>();
        if !changes.is_empty() {
            self.publish(&mut manifest, changes).await?;
        }
        Ok(resulting)
    }

    async fn fetch(
        &self,
        path: &str,
        entry: Option<&FileEntry>,
    ) -> Result<Option<Vec<u8>>, String> {
        let Some(entry) = entry else {
            return Ok(None);
        };
        let data = self
            .dav
            .get_bytes(&self.remote_file(path))
            .await?
            .ok_or("sync_remote_file_missing")?;
        check_remote_bytes_async(
            self.config.passphrase.clone(),
            self.aad(path),
            data,
            entry.encrypted,
            entry.plain_sha256.clone(),
        )
        .await
        .map(Some)
    }

    async fn publish(
        &mut self,
        manifest: &mut Manifest,
        changes: Vec<RemoteChange>,
    ) -> Result<(), String> {
        self.dav.ensure_dir("norms").await?;
        let pending = Pending {
            entries: changes
                .iter()
                .map(|change| (change.path.clone(), change.entry.clone()))
                .collect(),
        };
        self.dav
            .put_json(&self.norms_path("pending.json"), &pending)
            .await?;
        for change in changes {
            let target = self.remote_file(&change.path);
            if let Some(bytes) = change.bytes {
                let content = if change.entry.encrypted {
                    serde_json::to_vec(
                        &crypto::encrypt_async(
                            self.config.passphrase.clone(),
                            self.aad(&change.path),
                            bytes,
                        )
                        .await?,
                    )
                    .map_err(|_| "sync_remote_json_invalid")?
                } else {
                    bytes
                };
                let parent = target.rsplit_once('/').ok_or("sync_remote_path_invalid")?.0;
                self.dav.ensure_dir(parent).await?;
                self.dav.put_bytes(&target, content).await?;
                self.report.uploaded += 1;
            } else {
                self.dav.delete(&target).await?;
                self.report.deleted += 1;
            }
            manifest.insert(change.path, change.entry);
        }
        self.dav
            .put_json(&self.norms_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&self.norms_path("pending.json")).await
    }

    async fn recover_pending(&self, manifest: &mut Manifest) -> Result<(), String> {
        let pending_path = self.norms_path("pending.json");
        let Some(pending) = self.dav.get_json::<Pending>(&pending_path).await? else {
            return Ok(());
        };
        for (path, next) in pending.entries {
            validate_global_norms_path(&path)?;
            let bytes = self.dav.get_bytes(&self.remote_file(&path)).await?;
            let next_matched = match (bytes.as_deref(), active(Some(&next))) {
                (None, None) => true,
                (Some(raw), Some(entry)) => check_remote_bytes_async(
                    self.config.passphrase.clone(),
                    self.aad(&path),
                    raw.to_vec(),
                    entry.encrypted,
                    entry.plain_sha256.clone(),
                )
                .await
                .is_ok(),
                _ => false,
            };
            if next_matched {
                manifest.insert(path, next);
            } else {
                let prev_matched = match (bytes.as_deref(), active(manifest.get(&path))) {
                    (None, None) => true,
                    (Some(raw), Some(entry)) => check_remote_bytes_async(
                        self.config.passphrase.clone(),
                        self.aad(&path),
                        raw.to_vec(),
                        entry.encrypted,
                        entry.plain_sha256.clone(),
                    )
                    .await
                    .is_ok(),
                    _ => false,
                };
                if !prev_matched {
                    return Err("sync_remote_hash_mismatch".into());
                }
            }
        }
        self.dav
            .put_json(&self.norms_path("manifest.json"), manifest)
            .await?;
        self.dav.delete(&pending_path).await
    }
}

fn pretty_json(value: &impl Serialize) -> Result<Vec<u8>, String> {
    let mut data = serde_json::to_vec_pretty(value).map_err(|_| "sync_local_json_invalid")?;
    data.push(b'\n');
    Ok(data)
}

fn merge_meta(local: &[u8], remote: &[u8]) -> Result<Vec<u8>, String> {
    let mut local: WorldMeta =
        serde_json::from_slice(local).map_err(|_| "sync_work_meta_invalid")?;
    let remote: WorldMeta = serde_json::from_slice(remote).map_err(|_| "sync_work_meta_invalid")?;
    if local.id != remote.id {
        return Err("sync_work_meta_invalid".into());
    }
    validate_cover_path(local.cover_path.as_deref())?;
    validate_cover_path(remote.cover_path.as_deref())?;
    if remote.updated_at > local.updated_at {
        return pretty_json(&remote);
    }
    if local.subtitle.is_empty() {
        local.subtitle = remote.subtitle;
    }
    if local.active_save_id.is_empty() {
        local.active_save_id = remote.active_save_id;
    }
    pretty_json(&local)
}

fn settings_value(settings: &AppSettings) -> Result<Value, String> {
    let mut portable = serde_json::to_value(settings).map_err(|_| "sync_local_json_invalid")?;
    if let Some(object) = portable.as_object_mut() {
        object.remove("recent_local_projects");
    }
    Ok(portable)
}

fn hash_value(value: &Value) -> String {
    sha256_bytes_hex(value.to_string().as_bytes())
}

fn leaf_hashes(prefix: &str, value: &Value, fields: &mut Hashes) {
    if let Some(object) = value.as_object() {
        for (key, value) in object {
            leaf_hashes(&format!("{prefix}/{key}"), value, fields);
        }
    } else {
        fields.insert(prefix.into(), hash_value(value));
    }
}

fn merge_fields(
    prefix: &str,
    local: &Value,
    remote: &Value,
    baseline: &Hashes,
    prefer_local: bool,
    conflicts: &mut Vec<SyncConflict>,
) -> Value {
    if let (Some(local), Some(remote)) = (local.as_object(), remote.as_object()) {
        return Value::Object(
            local
                .iter()
                .map(|(key, value)| {
                    let merged = remote.get(key).map_or_else(
                        || value.clone(),
                        |other| {
                            merge_fields(
                                &format!("{prefix}/{key}"),
                                value,
                                other,
                                baseline,
                                prefer_local,
                                conflicts,
                            )
                        },
                    );
                    (key.clone(), merged)
                })
                .collect(),
        );
    }
    if local == remote {
        return local.clone();
    }
    let l = hash_value(local);
    let r = hash_value(remote);
    match compare(Some(&l), baseline.get(prefix).map(String::as_str), Some(&r)) {
        Action::Download => remote.clone(),
        Action::Equal | Action::Upload => local.clone(),
        Action::Conflict => {
            conflicts.push(SyncConflict {
                work_id: None,
                path: format!("settings.enc.json{prefix}"),
                copy_path: None,
            });
            if prefix.ends_with("/api_key") {
                if local.as_str() == Some("") {
                    return remote.clone();
                }
                if remote.as_str() == Some("") {
                    return local.clone();
                }
            }
            if prefer_local {
                local.clone()
            } else {
                remote.clone()
            }
        }
    }
}

// Independent field edits must not pair a key with a server it did not belong to.
fn keep_model_credentials_together(
    merged: &mut Value,
    local: &Value,
    remote: &Value,
    url_conflicted: bool,
) {
    let local_url = &local["base_url"];
    let remote_url = &remote["base_url"];
    if local_url == remote_url {
        return;
    }
    let (selected, alternate) = if &merged["base_url"] == local_url {
        (local, remote)
    } else {
        (remote, local)
    };
    if url_conflicted
        && selected["api_key"].as_str() == Some("")
        && alternate["api_key"]
            .as_str()
            .is_some_and(|key| !key.is_empty())
    {
        merged["base_url"] = alternate["base_url"].clone();
        merged["api_key"] = alternate["api_key"].clone();
    } else {
        merged["api_key"] = selected["api_key"].clone();
    }
}

async fn sync_settings(
    app_data_dir: &str,
    dav: &WebDav,
    config: &WebDavConfig,
    fields: Option<&Hashes>,
    report: &mut SyncRunReport,
) -> Result<Hashes, String> {
    let local = storage::load_settings(app_data_dir)?;
    let portable = settings_value(&local)?;
    let mut next = portable.clone();
    let mut defaults = Hashes::new();
    leaf_hashes("", &settings_value(&AppSettings::default())?, &mut defaults);
    let baseline_fields = fields.unwrap_or(&defaults);
    let at = storage::settings_portable_updated_at(app_data_dir, &local);
    let mut remote_hash = None;
    let mut synced_updated_at = storage::now_iso_utc();
    if let Some(doc) = dav.get_json::<SettingsDoc>("settings.enc.json").await? {
        let bytes = crypto::decrypt_async(
            config.passphrase.clone(),
            crypto::SETTINGS.to_string(),
            doc.envelope,
        )
        .await?;
        if sha256_bytes_hex(&bytes) != doc.plain_sha256 {
            return Err("sync_remote_hash_mismatch".into());
        }
        let mut remote: AppSettings =
            serde_json::from_slice(&bytes).map_err(|_| "sync_remote_json_invalid")?;
        remote.theme_preset = storage::normalize_theme_preset(&remote.theme_preset);
        let remote = settings_value(&remote)?;
        remote_hash = Some(sha256_bytes_hex(
            &serde_json::to_vec(&remote).map_err(|_| "sync_remote_json_invalid")?,
        ));
        next = merge_fields(
            "",
            &portable,
            &remote,
            baseline_fields,
            at >= doc.updated_at,
            &mut report.conflicts,
        );
        for field in ["primary_model", "bookkeeper_model"] {
            let url_path = format!("/{field}/base_url");
            let url_conflicted = compare(
                Some(&hash_value(&portable[field]["base_url"])),
                baseline_fields.get(&url_path).map(String::as_str),
                Some(&hash_value(&remote[field]["base_url"])),
            ) == Action::Conflict;
            keep_model_credentials_together(
                &mut next[field],
                &portable[field],
                &remote[field],
                url_conflicted,
            );
        }
        synced_updated_at = doc.updated_at;
    }
    let json = serde_json::to_vec(&next).map_err(|_| "sync_local_json_invalid")?;
    let plain_sha256 = sha256_bytes_hex(&json);
    if remote_hash.as_deref() != Some(&plain_sha256) {
        synced_updated_at = storage::now_iso_utc();
        let envelope = crypto::encrypt_async(
            config.passphrase.clone(),
            crypto::SETTINGS.to_string(),
            json,
        )
        .await?;
        dav.put_json(
            "settings.enc.json",
            &SettingsDoc {
                updated_at: synced_updated_at.clone(),
                plain_sha256,
                envelope,
            },
        )
        .await?;
    }
    if next != portable {
        let app_dir = app_data_dir.to_string();
        let expected_portable = portable.clone();
        let next_portable = next.clone();
        let updated_at = synced_updated_at.clone();
        tokio::task::spawn_blocking(move || {
            storage::update_settings_from_sync(
                &app_dir,
                &expected_portable,
                &next_portable,
                &updated_at,
            )
        })
        .await
        .map_err(|_| "sync_local_task_failed".to_string())??;
    }
    report.settings_synced = true;
    let mut hashes = Hashes::new();
    leaf_hashes("", &next, &mut hashes);
    Ok(hashes)
}
