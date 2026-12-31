use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

use futures_util::stream::{self, StreamExt};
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
    pack::{self, PackCodec},
    webdav::{self, WebDav},
    SyncProgress,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pack: Option<String>,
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
    #[serde(default)]
    legacy_root_cleaned: bool,
}

const WORK_CONCURRENCY: usize = 4;

enum IndexUpdate {
    Keep,
    Upsert(WorkEntry),
    Remove,
}

struct LegacyWorkCache {
    raw_manifest: Option<Vec<u8>>,
    raw_pending: Option<Vec<u8>>,
    manifest: Option<Manifest>,
    pending: Option<Pending>,
}

type PathValidator = fn(&str) -> Result<(), String>;

struct LegacyScopeCache {
    name: &'static str,
    validate: PathValidator,
    cache: LegacyWorkCache,
}

struct LegacyRootPlan {
    parent_dav: WebDav,
    has_settings: bool,
    has_index: bool,
    parent_index: Option<Index>,
    probed_works: BTreeMap<String, LegacyWorkCache>,
    migrated_backups: Vec<String>,
    had_backups_dir: bool,
    scope_caches: Vec<LegacyScopeCache>,
}

struct PreScannedWork {
    id: String,
    dir: PathBuf,
    files: Files,
    local: Hashes,
    local_is_unmodified_bundled: bool,
    local_title: Option<String>,
    index_entry: Option<WorkEntry>,
    pre_registered: bool,
    locally_deleted: bool,
}

struct ParallelProgressState {
    active: Vec<(String, String)>,
    completed: u32,
}

fn merge_report(dst: &mut SyncRunReport, src: SyncRunReport) {
    dst.uploaded += src.uploaded;
    dst.downloaded += src.downloaded;
    dst.deleted += src.deleted;
    dst.synced_works += src.synced_works;
    dst.conflicts.extend(src.conflicts);
}

fn is_parent_auth_error(err: &str) -> bool {
    matches!(err, "sync_webdav_http:401" | "sync_webdav_http:403")
}

fn parse_legacy_manifest_and_pending(
    raw_manifest: Option<&[u8]>,
    raw_pending: Option<&[u8]>,
    validate: fn(&str) -> Result<(), String>,
) -> (Option<Manifest>, Option<Pending>) {
    let manifest = raw_manifest
        .and_then(|bytes| serde_json::from_slice::<Manifest>(bytes).ok())
        .filter(|m| validate_manifest_entries(m, validate).is_ok());
    let pending = raw_pending
        .and_then(|bytes| serde_json::from_slice::<Pending>(bytes).ok())
        .filter(|p| validate_manifest_entries(&p.entries, validate).is_ok());
    (manifest, pending)
}

fn collect_legacy_refs(
    base_dir: &str,
    manifest: Option<&Manifest>,
    pending: Option<&Pending>,
    validate: fn(&str) -> Result<(), String>,
) -> (BTreeSet<String>, BTreeSet<String>, bool, bool) {
    let mut object_rels = BTreeSet::new();
    let mut loose_dirs = BTreeSet::new();
    let mut has_packs = false;
    let mut has_loose = false;
    let files_root = format!("{base_dir}/files");
    for (path, entry) in manifest
        .into_iter()
        .flat_map(|m| m.iter())
        .chain(pending.into_iter().flat_map(|p| p.entries.iter()))
    {
        if entry.deleted || validate(path).is_err() {
            continue;
        }
        if let Some(pack_rel) = entry.pack.as_deref() {
            if pack::validate_pack_rel(pack_rel).is_ok() {
                object_rels.insert(format!("{base_dir}/{pack_rel}"));
                has_packs = true;
            }
        } else {
            has_loose = true;
            let full = format!("{files_root}/{path}");
            let mut cur = full.as_str();
            while let Some((parent, _)) = cur.rsplit_once('/') {
                if parent.len() <= files_root.len() {
                    break;
                }
                loose_dirs.insert(parent.to_string());
                cur = parent;
            }
            object_rels.insert(full);
        }
    }
    (object_rels, loose_dirs, has_packs, has_loose)
}

async fn load_legacy_work_cache(
    parent_dav: &WebDav,
    base_dir: &str,
    validate: fn(&str) -> Result<(), String>,
) -> Result<LegacyWorkCache, String> {
    let raw_manifest = parent_dav
        .get_bytes(&format!("{base_dir}/manifest.json"))
        .await?;
    let raw_pending = parent_dav
        .get_bytes(&format!("{base_dir}/pending.json"))
        .await?;
    let (manifest, pending) = parse_legacy_manifest_and_pending(
        raw_manifest.as_deref(),
        raw_pending.as_deref(),
        validate,
    );
    Ok(LegacyWorkCache {
        raw_manifest,
        raw_pending,
        manifest,
        pending,
    })
}

async fn copy_legacy_objects(
    parent_dav: &WebDav,
    dst_dav: &WebDav,
    base_dir: &str,
    cache: &LegacyWorkCache,
    validate: fn(&str) -> Result<(), String>,
) -> Result<(), String> {
    let (object_rels, loose_dirs, has_packs, has_loose) = collect_legacy_refs(
        base_dir,
        cache.manifest.as_ref(),
        cache.pending.as_ref(),
        validate,
    );
    let mut dst_dirs = BTreeSet::new();
    dst_dirs.insert(base_dir.to_string());
    if has_packs {
        dst_dirs.insert(format!("{base_dir}/packs"));
    }
    if has_loose {
        dst_dirs.insert(format!("{base_dir}/files"));
    }
    for dir in loose_dirs {
        dst_dirs.insert(dir);
    }
    dst_dav.ensure_dirs(dst_dirs).await?;

    let mut st = stream::iter(object_rels.into_iter().map(|rel| async move {
        if parent_dav.is_cancelled() {
            return Err("sync_cancelled".to_string());
        }
        if let Some(bytes) = parent_dav.get_bytes(&rel).await? {
            dst_dav.put_bytes(&rel, bytes).await?;
        }
        Ok::<_, String>(())
    }))
    .buffer_unordered(webdav::CONCURRENCY);
    while let Some(res) = st.next().await {
        res?;
    }
    if let Some(raw_pending) = &cache.raw_pending {
        dst_dav
            .put_bytes(&format!("{base_dir}/pending.json"), raw_pending.clone())
            .await?;
    }
    if let Some(raw_manifest) = &cache.raw_manifest {
        dst_dav
            .put_bytes(&format!("{base_dir}/manifest.json"), raw_manifest.clone())
            .await?;
    }
    Ok(())
}

async fn delete_dir_best_effort(dav: &WebDav, rel: &str) -> Result<(), String> {
    match dav.delete(rel).await {
        Ok(()) => Ok(()),
        Err(err)
            if matches!(
                err.as_str(),
                "sync_webdav_http:403" | "sync_webdav_http:405" | "sync_webdav_http:409"
            ) =>
        {
            Ok(())
        }
        Err(err) => Err(err),
    }
}

async fn delete_legacy_collection_contents(
    parent_dav: &WebDav,
    base_dir: &str,
    cache: &LegacyWorkCache,
    validate: fn(&str) -> Result<(), String>,
) -> Result<(), String> {
    let (object_rels, loose_dirs, has_packs, has_loose) = collect_legacy_refs(
        base_dir,
        cache.manifest.as_ref(),
        cache.pending.as_ref(),
        validate,
    );
    let mut st = stream::iter(object_rels.into_iter().map(|rel| async move {
        if parent_dav.is_cancelled() {
            return Err("sync_cancelled".to_string());
        }
        parent_dav.delete(&rel).await
    }))
    .buffer_unordered(webdav::CONCURRENCY);
    while let Some(res) = st.next().await {
        res?;
    }

    let mut ordered_dirs: Vec<String> = loose_dirs.into_iter().collect();
    ordered_dirs.sort_by(|a, b| {
        b.matches('/')
            .count()
            .cmp(&a.matches('/').count())
            .then_with(|| b.cmp(a))
    });
    for dir in ordered_dirs {
        delete_dir_best_effort(parent_dav, &dir).await?;
    }
    if cache.raw_pending.is_some() {
        parent_dav
            .delete(&format!("{base_dir}/pending.json"))
            .await?;
    }
    if cache.raw_manifest.is_some() {
        parent_dav
            .delete(&format!("{base_dir}/manifest.json"))
            .await?;
    }
    if has_packs {
        delete_dir_best_effort(parent_dav, &format!("{base_dir}/packs")).await?;
    }
    if has_loose {
        delete_dir_best_effort(parent_dav, &format!("{base_dir}/files")).await?;
    }
    delete_dir_best_effort(parent_dav, base_dir).await
}

async fn maybe_migrate_legacy_root(
    app_data_dir: &str,
    dav: &WebDav,
    state: &mut Baseline,
    local_world_ids: &BTreeSet<String>,
    deleted_works: &BTreeSet<String>,
) -> Result<Option<LegacyRootPlan>, String> {
    if state.legacy_root_cleaned {
        return Ok(None);
    }
    let Some(parent_dav) = dav.legacy_parent() else {
        return Ok(None);
    };

    let raw_settings = match parent_dav.get_bytes("settings.enc.json").await {
        Ok(bytes) => bytes,
        Err(err) if is_parent_auth_error(&err) => {
            state.legacy_root_cleaned = true;
            config::write_state(app_data_dir, state)?;
            return Ok(None);
        }
        Err(err) => return Err(err),
    };
    let valid_settings = raw_settings.filter(|bytes| {
        serde_json::from_slice::<SettingsDoc>(bytes).is_ok()
            && serde_json::from_slice::<Value>(bytes).is_ok_and(|doc| {
                doc.get("envelope")
                    .and_then(|env| env.get("format"))
                    .and_then(Value::as_str)
                    == Some("ygg-enc-v1")
            })
    });

    let raw_index = match parent_dav.get_bytes("index.json").await {
        Ok(bytes) => bytes,
        Err(err) if is_parent_auth_error(&err) => {
            state.legacy_root_cleaned = true;
            config::write_state(app_data_dir, state)?;
            return Ok(None);
        }
        Err(err) => return Err(err),
    };
    let parent_index = raw_index.and_then(|bytes| serde_json::from_slice::<Index>(&bytes).ok());

    let mut probed_works: BTreeMap<String, LegacyWorkCache> = BTreeMap::new();
    let mut confirmed = valid_settings.is_some();
    if !confirmed {
        if let Some(ref p_index) = parent_index {
            for id in p_index.keys() {
                if validate_work_id(id).is_err() {
                    continue;
                }
                let cache =
                    load_legacy_work_cache(&parent_dav, &format!("works/{id}"), validate_path)
                        .await?;
                let has_valid_work = cache.manifest.is_some() || cache.pending.is_some();
                probed_works.insert(id.clone(), cache);
                if has_valid_work {
                    confirmed = true;
                    break;
                }
            }
        }
    }
    if !confirmed {
        state.legacy_root_cleaned = true;
        config::write_state(app_data_dir, state)?;
        return Ok(None);
    }

    // 1. Copy settings.enc.json if missing in /Yggdrasill/.
    let has_settings = valid_settings.is_some();
    if let Some(settings_bytes) = valid_settings {
        if dav.get_bytes("settings.enc.json").await?.is_none() {
            dav.put_bytes("settings.enc.json", settings_bytes).await?;
        }
    }

    // 2. Copy missing .zip backups from parent root backups/.
    let parent_backups: Vec<_> = parent_dav
        .list_dir("backups")
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|b| b.name.ends_with(".zip") && storage::validate_safe_id(&b.name).is_ok())
        .collect();
    let had_backups_dir = !parent_backups.is_empty();
    let mut migrated_backups = Vec::new();
    if had_backups_dir {
        let existing_dst: BTreeSet<String> = dav
            .list_dir("backups")
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|b| b.name)
            .collect();
        let mut ensured_backups_dir = false;
        for entry in parent_backups {
            if existing_dst.contains(&entry.name) {
                migrated_backups.push(entry.name);
                continue;
            }
            if let Some(bytes) = parent_dav
                .get_bytes(&format!("backups/{}", entry.name))
                .await?
            {
                if !ensured_backups_dir {
                    dav.ensure_dir("backups").await?;
                    ensured_backups_dir = true;
                }
                dav.put_bytes(&format!("backups/{}", entry.name), bytes)
                    .await?;
                migrated_backups.push(entry.name);
            }
        }
    }

    // 3. Copy agent and norms if missing in /Yggdrasill/.
    let mut scope_caches = Vec::new();
    for (name, validate_fn) in [
        ("agent", validate_agent_path as PathValidator),
        ("norms", validate_global_norms_path as PathValidator),
    ] {
        let cache = load_legacy_work_cache(&parent_dav, name, validate_fn).await?;
        if cache.raw_manifest.is_some() || cache.raw_pending.is_some() {
            if dav
                .get_bytes(&format!("{name}/manifest.json"))
                .await?
                .is_none()
            {
                copy_legacy_objects(&parent_dav, dav, name, &cache, validate_fn).await?;
            }
            scope_caches.push(LegacyScopeCache {
                name,
                validate: validate_fn,
                cache,
            });
        }
    }

    // 4. Copy index.json and remote-only works if /Yggdrasill/index.json does not exist yet.
    let has_index = parent_index.is_some();
    if let Some(ref p_index) = parent_index {
        let dst_has_index = dav.get_bytes("index.json").await?.is_some();
        if !dst_has_index {
            let mut migrated_index = Index::new();
            for (id, entry) in p_index {
                if validate_work_id(id).is_err() {
                    continue;
                }
                migrated_index.insert(id.clone(), entry.clone());
                if !entry.deleted && !local_world_ids.contains(id) && !deleted_works.contains(id) {
                    let base_dir = format!("works/{id}");
                    if !probed_works.contains_key(id) {
                        let cache =
                            load_legacy_work_cache(&parent_dav, &base_dir, validate_path).await?;
                        probed_works.insert(id.clone(), cache);
                    }
                    let cache = &probed_works[id];
                    if cache.raw_manifest.is_some() || cache.raw_pending.is_some() {
                        copy_legacy_objects(&parent_dav, dav, &base_dir, cache, validate_path)
                            .await?;
                    }
                }
            }
            dav.put_json("index.json", &migrated_index).await?;
        }
    }

    Ok(Some(LegacyRootPlan {
        parent_dav,
        has_settings,
        has_index,
        parent_index,
        probed_works,
        migrated_backups,
        had_backups_dir,
        scope_caches,
    }))
}

async fn cleanup_legacy_root(mut plan: LegacyRootPlan) -> Result<(), String> {
    let parent_dav = &plan.parent_dav;
    if let Some(p_index) = plan.parent_index {
        for id in p_index.into_keys() {
            if validate_work_id(&id).is_err() {
                continue;
            }
            let base_dir = format!("works/{id}");
            let cache = match plan.probed_works.remove(&id) {
                Some(cached) => cached,
                None => load_legacy_work_cache(parent_dav, &base_dir, validate_path).await?,
            };
            delete_legacy_collection_contents(parent_dav, &base_dir, &cache, validate_path).await?;
        }
        delete_dir_best_effort(parent_dav, "works").await?;
    }

    for scope in plan.scope_caches {
        delete_legacy_collection_contents(parent_dav, scope.name, &scope.cache, scope.validate)
            .await?;
    }

    if plan.had_backups_dir && !plan.migrated_backups.is_empty() {
        let mut st = stream::iter(plan.migrated_backups.into_iter().map(|name| async move {
            if parent_dav.is_cancelled() {
                return Err("sync_cancelled".to_string());
            }
            parent_dav.delete(&format!("backups/{name}")).await
        }))
        .buffer_unordered(webdav::CONCURRENCY);
        while let Some(res) = st.next().await {
            res?;
        }
        delete_dir_best_effort(parent_dav, "backups").await?;
    }

    parent_dav.delete(webdav::LOCK_LEASE_PATH).await?;
    delete_dir_best_effort(parent_dav, webdav::LOCK_DIR).await?;

    if plan.has_index {
        parent_dav.delete("index.json").await?;
    }
    // Delete settings.enc.json last so an interrupted cleanup resumes cleanly on the next sync.
    if plan.has_settings {
        parent_dav.delete("settings.enc.json").await?;
    }
    Ok(())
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
    dav: &WebDav,
    config: &WebDavConfig,
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
) -> Result<SyncRunReport, String> {
    let canonical_scope =
        sha256_bytes_hex(format!("{}\n{}", dav.canonical_scope_url(), config.username).as_bytes());
    let raw_scope = sha256_bytes_hex(
        format!(
            "{}\n{}",
            config.endpoint_url.trim().trim_end_matches('/'),
            config.username
        )
        .as_bytes(),
    );
    let mut state = config::read_state::<Baseline>(app_data_dir)?
        .filter(|baseline| baseline.scope == canonical_scope || baseline.scope == raw_scope)
        .map(|mut baseline| {
            baseline.scope = canonical_scope.clone();
            baseline
        })
        .unwrap_or_else(|| Baseline {
            scope: canonical_scope,
            ..Baseline::default()
        });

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
    let deleted_works = config::read_deleted_works(app_data_dir)?;
    let local_world_ids: BTreeSet<String> =
        local_worlds.iter().map(|meta| meta.id.clone()).collect();

    let legacy_plan = maybe_migrate_legacy_root(
        app_data_dir,
        dav,
        &mut state,
        &local_world_ids,
        &deleted_works,
    )
    .await?;

    let mut report = SyncRunReport::default();
    on_progress(SyncProgress {
        phase: "settings".into(),
        label: None,
        completed: 0,
        total: 0,
    });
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
    on_progress(SyncProgress {
        phase: "agent".into(),
        label: None,
        completed: 0,
        total: 0,
    });
    let agent_dir = resolve_contained_target(&canonical_app, "agent")?;
    let norms_dir = resolve_contained_target(&canonical_app, "norms")?;
    let agent_sync = AgentSync {
        dav,
        config,
        dir: &agent_dir,
        encryption_change: match state.agent_encryption {
            Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
            None if config.encrypt_works => Some(true),
            _ => None,
        },
        on_progress,
    };
    let norms_sync = NormsSync {
        dav,
        config,
        dir: &norms_dir,
        encryption_change: match state.norms_encryption {
            Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
            None if config.encrypt_works => Some(true),
            _ => None,
        },
        on_progress,
    };
    let ((agent_hashes, agent_report), (norms_hashes, norms_report)) = tokio::try_join!(
        agent_sync.run(&state.agent_files),
        norms_sync.run(&state.norms_files),
    )?;
    merge_report(&mut report, agent_report);
    merge_report(&mut report, norms_report);
    state.agent_files = agent_hashes;
    state.agent_encryption = Some(config.encrypt_works);
    state.norms_files = norms_hashes;
    state.norms_encryption = Some(config.encrypt_works);
    config::write_state(app_data_dir, &state)?;

    let mut index = dav
        .get_json::<Index>("index.json")
        .await?
        .unwrap_or_default();
    let ids: BTreeSet<_> = local_worlds
        .into_iter()
        .map(|meta| meta.id)
        .chain(index.keys().cloned())
        .chain(state.works.keys().cloned())
        .chain(deleted_works.iter().cloned())
        .collect();

    let mut scan_inputs = Vec::with_capacity(ids.len());
    for id in ids {
        validate_work_id(&id)?;
        let dir = resolve_contained_target(&root, &id)?;
        let index_entry = index.get(&id).cloned();
        let locally_deleted = deleted_works.contains(&id);
        scan_inputs.push((id, dir, index_entry, locally_deleted));
    }

    let mut scanned = Vec::with_capacity(scan_inputs.len());
    let mut scan_stream = stream::iter(scan_inputs.into_iter().map(
        |(id, dir, index_entry, locally_deleted)| async move {
            let work_dir = dir.clone();
            let work_id = id.clone();
            let (files, local, local_is_unmodified_bundled) =
                tokio::task::spawn_blocking(move || {
                    let files = local_files(&work_dir)?;
                    let local = file_hashes(&files);
                    let local_is_unmodified_bundled = storage::is_bundled_world_id(&work_id)
                        && local.contains_key("meta.json")
                        && storage::is_unmodified_bundled_world_dir(&work_dir);
                    Ok::<_, String>((files, local, local_is_unmodified_bundled))
                })
                .await
                .map_err(|_| "sync_local_task_failed".to_string())??;
            let local_title = files
                .get("meta.json")
                .and_then(|bytes| serde_json::from_slice::<WorldMeta>(bytes).ok())
                .map(|meta| meta.title)
                .filter(|t| !t.is_empty());
            Ok::<_, String>(PreScannedWork {
                id,
                dir,
                files,
                local,
                local_is_unmodified_bundled,
                local_title,
                index_entry,
                pre_registered: false,
                locally_deleted,
            })
        },
    ))
    .buffer_unordered(WORK_CONCURRENCY);
    while let Some(res) = scan_stream.next().await {
        scanned.push(res?);
    }
    scanned.sort_by(|a, b| a.id.cmp(&b.id));

    let mut active_works = Vec::new();
    let mut state_dirty = false;
    for item in scanned {
        let have_local = item.local.contains_key("meta.json");
        let had_world = state
            .works
            .get(&item.id)
            .is_some_and(|base| base.contains_key("meta.json"));

        // Skip unmodified bundled world on empty remote without network requests or progress events.
        if item.local_is_unmodified_bundled && item.index_entry.is_none() {
            if state.works.get(&item.id) != Some(&item.local) {
                state.works.insert(item.id.clone(), item.local);
                state_dirty = true;
            }
            if item.locally_deleted {
                config::clear_deleted_work(app_data_dir, &item.id)?;
            }
            continue;
        }
        // Skip archived tombstones with no local files.
        if !have_local
            && item.files.is_empty()
            && item.index_entry.as_ref().is_some_and(|e| e.deleted)
        {
            if state.works.remove(&item.id).is_some() {
                state_dirty = true;
            }
            if item.locally_deleted {
                config::clear_deleted_work(app_data_dir, &item.id)?;
            }
            continue;
        }
        // Skip empty un-uploaded ids unless a deleted unmodified bundled world needs a tombstone.
        let needs_bundled_tombstone =
            storage::is_bundled_world_id(&item.id) && (had_world || item.locally_deleted);
        if !have_local
            && item.files.is_empty()
            && item.index_entry.is_none()
            && !needs_bundled_tombstone
        {
            if state.works.remove(&item.id).is_some() {
                state_dirty = true;
            }
            if item.locally_deleted {
                config::clear_deleted_work(app_data_dir, &item.id)?;
            }
            continue;
        }
        active_works.push(item);
    }
    if state_dirty {
        config::write_state(app_data_dir, &state)?;
    }

    // Batch-register all newly uploaded local works in a single index.json PUT.
    let now = storage::now_iso_utc();
    let mut pre_registered_any = false;
    for item in &mut active_works {
        if item.local.contains_key("meta.json") && item.index_entry.is_none() {
            index.insert(
                item.id.clone(),
                WorkEntry {
                    title: item.local_title.clone().unwrap_or_default(),
                    updated_at: now.clone(),
                    deleted: false,
                },
            );
            item.pre_registered = true;
            pre_registered_any = true;
        }
    }
    if pre_registered_any {
        dav.put_json("index.json", &index).await?;
    }

    let encryption_change = match state.works_encryption {
        Some(previous) if previous != config.encrypt_works => Some(config.encrypt_works),
        None if config.encrypt_works => Some(true),
        _ => None,
    };
    let total_works = active_works.len() as u32;
    let use_parallel_progress = total_works > 1;
    let parallel_state = std::sync::Mutex::new(ParallelProgressState {
        active: Vec::new(),
        completed: 0,
    });
    let noop_progress = |_p: SyncProgress| {};
    let progress_ref = &parallel_state;
    let mut index_dirty = false;

    let work_inputs: Vec<(PreScannedWork, Option<Hashes>)> = active_works
        .into_iter()
        .map(|item| {
            let base_snapshot = state.works.get(&item.id).cloned();
            (item, base_snapshot)
        })
        .collect();
    let mut work_stream = stream::iter(work_inputs.into_iter().map(|(item, base_snapshot)| {
        let display_title = item
            .index_entry
            .as_ref()
            .map(|e| e.title.clone())
            .filter(|t| !t.is_empty())
            .or_else(|| item.local_title.clone())
            .unwrap_or_else(|| item.id.clone());
        let child_progress: &(dyn Fn(SyncProgress) + Send + Sync) = if use_parallel_progress {
            &noop_progress
        } else {
            on_progress
        };
        async move {
            if dav.is_cancelled() {
                return Err("sync_cancelled".to_string());
            }
            if use_parallel_progress {
                let mut st = progress_ref.lock().unwrap_or_else(|e| e.into_inner());
                if !st.active.iter().any(|(wid, _)| wid == &item.id) {
                    st.active.push((item.id.clone(), display_title));
                }
                let active_count = st.active.len();
                let lead_title = st.active[0].1.clone();
                if active_count >= 2 {
                    on_progress(SyncProgress {
                        phase: "works_parallel".into(),
                        label: Some(format!("{active_count}\n{lead_title}")),
                        completed: st.completed,
                        total: total_works,
                    });
                } else {
                    on_progress(SyncProgress {
                        phase: "work".into(),
                        label: Some(lead_title),
                        completed: st.completed,
                        total: total_works,
                    });
                }
            }
            let work = WorkSync {
                dav,
                config,
                id: &item.id,
                dir: &item.dir,
                index_entry: item.index_entry,
                pre_registered: item.pre_registered,
                locally_deleted: item.locally_deleted,
                encryption_change,
                on_progress: child_progress,
            };
            let (update, hashes, work_report) = work
                .run(
                    item.files,
                    item.local,
                    item.local_is_unmodified_bundled,
                    base_snapshot.as_ref(),
                )
                .await?;
            Ok::<_, String>((item.id, item.locally_deleted, update, hashes, work_report))
        }
    }))
    .buffer_unordered(WORK_CONCURRENCY);

    while let Some(res) = work_stream.next().await {
        let (id, locally_deleted, update, hashes, work_report) = match res {
            Ok(outcome) => outcome,
            Err(err) => {
                if err != "sync_cancelled" && index_dirty {
                    let _ = dav.put_json("index.json", &index).await;
                }
                return Err(err);
            }
        };
        if use_parallel_progress {
            let mut st = progress_ref.lock().unwrap_or_else(|e| e.into_inner());
            st.active.retain(|(wid, _)| wid != &id);
            st.completed += 1;
            let active_count = st.active.len();
            if active_count >= 2 {
                on_progress(SyncProgress {
                    phase: "works_parallel".into(),
                    label: Some(format!("{active_count}\n{}", st.active[0].1)),
                    completed: st.completed,
                    total: total_works,
                });
            } else if active_count == 1 {
                on_progress(SyncProgress {
                    phase: "work".into(),
                    label: Some(st.active[0].1.clone()),
                    completed: st.completed,
                    total: total_works,
                });
            } else {
                on_progress(SyncProgress {
                    phase: "work".into(),
                    label: None,
                    completed: st.completed,
                    total: total_works,
                });
            }
        }
        match update {
            IndexUpdate::Keep => {}
            IndexUpdate::Upsert(entry) => {
                if index.get(&id) != Some(&entry) {
                    index.insert(id.clone(), entry);
                    index_dirty = true;
                }
            }
            IndexUpdate::Remove => {
                if index.remove(&id).is_some() {
                    index_dirty = true;
                }
            }
        }
        merge_report(&mut report, work_report);
        if hashes.is_empty() {
            state.works.remove(&id);
        } else {
            state.works.insert(id.clone(), hashes);
        }
        config::write_state(app_data_dir, &state)?;
        if locally_deleted {
            config::clear_deleted_work(app_data_dir, &id)?;
        }
    }

    if index_dirty {
        dav.put_json("index.json", &index).await?;
    }

    state.works_encryption = Some(config.encrypt_works);
    config::write_state(app_data_dir, &state)?;

    if let Some(plan) = legacy_plan {
        cleanup_legacy_root(plan).await?;
        state.legacy_root_cleaned = true;
        config::write_state(app_data_dir, &state)?;
    }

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

struct SyncScope<'a> {
    phase: &'a str,
    label: Option<&'a str>,
    base_dir: String,
    aad_prefix: String,
    pack_aad_prefix: String,
    slot_for: fn(&str) -> (String, PackCodec),
    validate: fn(&str) -> Result<(), String>,
    is_work: bool,
}

impl SyncScope<'_> {
    fn meta_path(&self, name: &str) -> String {
        format!("{}/{name}", self.base_dir)
    }

    fn remote_file(&self, path: &str) -> String {
        format!("{}/files/{path}", self.base_dir)
    }

    fn remote_pack(&self, pack_rel: &str) -> String {
        format!("{}/{pack_rel}", self.base_dir)
    }

    fn remote_entry_object(&self, path: &str, entry: &FileEntry) -> Result<String, String> {
        if let Some(pack_rel) = entry.pack.as_deref() {
            pack::validate_pack_rel(pack_rel)?;
            Ok(self.remote_pack(pack_rel))
        } else {
            Ok(self.remote_file(path))
        }
    }

    fn aad(&self, path: &str) -> String {
        format!("{}{path}", self.aad_prefix)
    }

    fn pack_aad(&self, pack_rel: &str) -> String {
        format!("{}{pack_rel}", self.pack_aad_prefix)
    }
}

fn validate_manifest_entries(
    manifest: &Manifest,
    validate: fn(&str) -> Result<(), String>,
) -> Result<(), String> {
    for (path, entry) in manifest {
        validate(path)?;
        if let Some(pack_rel) = entry.pack.as_deref() {
            pack::validate_pack_rel(pack_rel)?;
        }
    }
    Ok(())
}

fn emit_progress(
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
    scope: &SyncScope<'_>,
    completed: u32,
    total: u32,
) {
    on_progress(SyncProgress {
        phase: scope.phase.to_string(),
        label: scope.label.map(str::to_string),
        completed,
        total,
    });
}

enum FetchTask {
    Pack {
        pack_rel: String,
        encrypted: bool,
        entries: Vec<(String, FileEntry)>,
    },
    Legacy {
        path: String,
        entry: FileEntry,
    },
}

async fn prefetch_remote_files(
    dav: &WebDav,
    passphrase: &str,
    scope: &SyncScope<'_>,
    items: Vec<(String, FileEntry)>,
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut pack_groups: BTreeMap<String, (bool, Vec<(String, FileEntry)>)> = BTreeMap::new();
    let mut legacy_items = Vec::new();
    for (path, entry) in items {
        if let Some(pack_rel) = entry.pack.clone() {
            pack::validate_pack_rel(&pack_rel)?;
            let group = pack_groups
                .entry(pack_rel)
                .or_insert_with(|| (entry.encrypted, Vec::new()));
            if group.0 != entry.encrypted {
                return Err("sync_remote_pack_invalid".into());
            }
            group.1.push((path, entry));
        } else {
            legacy_items.push((path, entry));
        }
    }
    let mut tasks = Vec::with_capacity(pack_groups.len() + legacy_items.len());
    for (pack_rel, (encrypted, entries)) in pack_groups {
        tasks.push(FetchTask::Pack {
            pack_rel,
            encrypted,
            entries,
        });
    }
    for (path, entry) in legacy_items {
        tasks.push(FetchTask::Legacy { path, entry });
    }

    let total = tasks.len() as u32;
    let mut completed = 0u32;
    let mut fetched = BTreeMap::new();
    emit_progress(on_progress, scope, completed, total);
    let mut st = stream::iter(tasks.into_iter().map(|task| {
        let passphrase = passphrase.to_string();
        async move {
            match task {
                FetchTask::Pack {
                    pack_rel,
                    encrypted,
                    entries,
                } => {
                    let remote = scope.remote_pack(&pack_rel);
                    let aad = scope.pack_aad(&pack_rel);
                    let raw = dav
                        .get_bytes(&remote)
                        .await?
                        .ok_or("sync_remote_file_missing")?;
                    let mut unpacked = pack::decode_remote_pack_async(
                        raw,
                        encrypted,
                        passphrase,
                        aad,
                        scope.validate,
                    )
                    .await?;
                    let mut extracted = Vec::with_capacity(entries.len());
                    for (path, entry) in entries {
                        let plain = unpacked.remove(&path).ok_or("sync_remote_file_missing")?;
                        extracted.push((path, entry.plain_sha256, plain));
                    }
                    let verified = tokio::task::spawn_blocking(move || {
                        let mut out = Vec::with_capacity(extracted.len());
                        for (path, expected, plain) in extracted {
                            if sha256_bytes_hex(&plain) != expected {
                                return Err("sync_remote_hash_mismatch".to_string());
                            }
                            out.push((path, plain));
                        }
                        Ok::<_, String>(out)
                    })
                    .await
                    .map_err(|_| "sync_local_task_failed".to_string())??;
                    Ok::<_, String>(verified)
                }
                FetchTask::Legacy { path, entry } => {
                    let remote = scope.remote_file(&path);
                    let aad = scope.aad(&path);
                    let data = dav
                        .get_bytes(&remote)
                        .await?
                        .ok_or("sync_remote_file_missing")?;
                    let plain = check_remote_bytes_async(
                        passphrase,
                        aad,
                        data,
                        entry.encrypted,
                        entry.plain_sha256,
                    )
                    .await?;
                    Ok(vec![(path, plain)])
                }
            }
        }
    }))
    .buffer_unordered(webdav::CONCURRENCY);
    while let Some(res) = st.next().await {
        for (path, plain) in res? {
            fetched.insert(path, plain);
        }
        completed += 1;
        emit_progress(on_progress, scope, completed, total);
        dav.renew_lock_if_needed().await?;
    }
    Ok(fetched)
}

struct PackUpload {
    pack_rel: String,
    codec: PackCodec,
    encrypted: bool,
    files: Files,
}

struct PackPublishPlan {
    next_manifest: Manifest,
    packs_to_upload: Vec<PackUpload>,
    stale_remote_objects: BTreeSet<String>,
    is_whole_work_delete: bool,
}

fn plan_pack_publish(
    scope: &SyncScope<'_>,
    current_manifest: &Manifest,
    resulting: &Hashes,
    final_files: &Files,
    scope_encrypted: bool,
) -> Result<PackPublishPlan, String> {
    let now = storage::now_iso_utc();
    let is_whole_work_delete =
        scope.is_work && !resulting.contains_key("meta.json") && resulting.is_empty();
    let mut next_manifest = Manifest::new();
    let mut packs_to_upload = Vec::new();
    let mut next_active_packs = BTreeSet::new();

    if is_whole_work_delete {
        let existing_tombstone = current_manifest.len() == 1
            && current_manifest
                .get("meta.json")
                .is_some_and(|e| e.deleted && e.pack.is_none());
        let meta_entry = if existing_tombstone {
            current_manifest["meta.json"].clone()
        } else {
            FileEntry {
                plain_sha256: String::new(),
                encrypted: false,
                updated_at: now,
                deleted: true,
                pack: None,
            }
        };
        next_manifest.insert("meta.json".into(), meta_entry);
    } else {
        let mut slots: BTreeMap<String, (PackCodec, Hashes)> = BTreeMap::new();
        for (path, hash) in resulting {
            let (slot, codec) = (scope.slot_for)(path);
            let entry = slots.entry(slot).or_insert_with(|| (codec, Hashes::new()));
            entry.1.insert(path.clone(), hash.clone());
        }

        let mut active_by_pack: BTreeMap<&str, usize> = BTreeMap::new();
        for entry in current_manifest.values() {
            if !entry.deleted {
                if let Some(pack_rel) = entry.pack.as_deref() {
                    *active_by_pack.entry(pack_rel).or_default() += 1;
                }
            }
        }

        for (slot, (codec, slot_hashes)) in slots {
            let pack_rel = pack::compute_pack_rel(&slot, scope_encrypted, &slot_hashes);
            let slot_already_packed = slot_hashes.iter().all(|(path, hash)| {
                active(current_manifest.get(path)).is_some_and(|entry| {
                    entry.plain_sha256 == *hash
                        && entry.encrypted == scope_encrypted
                        && entry.pack.as_deref() == Some(pack_rel.as_str())
                })
            }) && active_by_pack
                .get(pack_rel.as_str())
                .is_some_and(|count| *count == slot_hashes.len());

            if slot_already_packed {
                for path in slot_hashes.keys() {
                    next_manifest.insert(path.clone(), current_manifest[path].clone());
                }
            } else {
                let mut pack_files = Files::new();
                for (path, hash) in &slot_hashes {
                    let bytes = final_files
                        .get(path)
                        .ok_or("sync_local_read_failed")?
                        .clone();
                    pack_files.insert(path.clone(), bytes);
                    let updated_at = active(current_manifest.get(path))
                        .filter(|prev| {
                            prev.plain_sha256 == *hash && prev.encrypted == scope_encrypted
                        })
                        .map(|prev| prev.updated_at.clone())
                        .unwrap_or_else(|| now.clone());
                    next_manifest.insert(
                        path.clone(),
                        FileEntry {
                            plain_sha256: hash.clone(),
                            encrypted: scope_encrypted,
                            updated_at,
                            deleted: false,
                            pack: Some(pack_rel.clone()),
                        },
                    );
                }
                packs_to_upload.push(PackUpload {
                    pack_rel: pack_rel.clone(),
                    codec,
                    encrypted: scope_encrypted,
                    files: pack_files,
                });
            }
            next_active_packs.insert(pack_rel);
        }

        for (path, old_entry) in current_manifest {
            if resulting.contains_key(path) {
                continue;
            }
            if old_entry.deleted && old_entry.pack.is_none() {
                next_manifest.insert(path.clone(), old_entry.clone());
            } else {
                next_manifest.insert(
                    path.clone(),
                    FileEntry {
                        plain_sha256: String::new(),
                        encrypted: false,
                        updated_at: now.clone(),
                        deleted: true,
                        pack: None,
                    },
                );
            }
        }
    }

    let mut stale_remote_objects = BTreeSet::new();
    for (old_path, old_entry) in current_manifest {
        if old_entry.deleted {
            continue;
        }
        if let Some(old_pack) = old_entry.pack.as_deref() {
            if !next_active_packs.contains(old_pack) {
                stale_remote_objects.insert(scope.remote_pack(old_pack));
            }
        } else {
            stale_remote_objects.insert(scope.remote_file(old_path));
        }
    }

    Ok(PackPublishPlan {
        next_manifest,
        packs_to_upload,
        stale_remote_objects,
        is_whole_work_delete,
    })
}

#[allow(clippy::too_many_arguments)]
async fn publish_packs(
    dav: &WebDav,
    passphrase: &str,
    report: &mut SyncRunReport,
    scope: &SyncScope<'_>,
    manifest: &mut Manifest,
    mut plan: PackPublishPlan,
    logical_uploads: u32,
    logical_deletes: u32,
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
) -> Result<(), String> {
    let manifest_changed = plan.next_manifest != *manifest;
    if plan.packs_to_upload.is_empty() && !manifest_changed && plan.stale_remote_objects.is_empty()
    {
        return Ok(());
    }

    let old_meta_remote = if plan.is_whole_work_delete {
        match active(manifest.get("meta.json")) {
            Some(entry) => {
                let remote = scope.remote_entry_object("meta.json", entry)?;
                plan.stale_remote_objects.remove(&remote);
                Some(remote)
            }
            None => None,
        }
    } else {
        None
    };

    let total = (usize::from(old_meta_remote.is_some())
        + plan.packs_to_upload.len()
        + plan.stale_remote_objects.len()) as u32;
    let mut completed = 0u32;

    let mut dirs = BTreeSet::new();
    dirs.insert(scope.base_dir.clone());
    if !plan.packs_to_upload.is_empty() {
        dirs.insert(format!("{}/packs", scope.base_dir));
    }
    dav.ensure_dirs(dirs).await?;

    let pending_path = scope.meta_path("pending.json");
    let manifest_path = scope.meta_path("manifest.json");
    let wrote_pending = manifest_changed || !plan.packs_to_upload.is_empty();
    if wrote_pending {
        let pending = Pending {
            entries: plan
                .next_manifest
                .iter()
                .filter(|(path, entry)| manifest.get(*path) != Some(*entry))
                .map(|(path, entry)| (path.clone(), entry.clone()))
                .collect(),
        };
        dav.put_json(&pending_path, &pending).await?;
    }
    if total > 0 {
        emit_progress(on_progress, scope, completed, total);
    }

    // 整部作品删除时须在提交 manifest 墓碑前先单独 DELETE 旧 meta 对象，防止中断后留下可复活作品
    if let Some(meta_remote) = old_meta_remote {
        if dav.is_cancelled() {
            return Err("sync_cancelled".into());
        }
        dav.delete(&meta_remote).await?;
        completed += 1;
        emit_progress(on_progress, scope, completed, total);
        dav.renew_lock_if_needed().await?;
    }

    if !plan.packs_to_upload.is_empty() {
        let dav_ref: &WebDav = dav;
        let mut st = stream::iter(plan.packs_to_upload.into_iter().map(|upload| {
            let target = scope.remote_pack(&upload.pack_rel);
            let aad = scope.pack_aad(&upload.pack_rel);
            let passphrase = passphrase.to_string();
            async move {
                if dav_ref.is_cancelled() {
                    return Err("sync_cancelled".to_string());
                }
                let content = pack::encode_remote_pack_async(
                    upload.codec,
                    upload.files,
                    upload.encrypted,
                    passphrase,
                    aad,
                )
                .await?;
                dav_ref.put_bytes(&target, content).await
            }
        }))
        .buffer_unordered(webdav::CONCURRENCY);
        while let Some(res) = st.next().await {
            res?;
            completed += 1;
            emit_progress(on_progress, scope, completed, total);
            dav_ref.renew_lock_if_needed().await?;
        }
    }

    if manifest_changed {
        dav.put_json(&manifest_path, &plan.next_manifest).await?;
        *manifest = plan.next_manifest;
        report.uploaded += logical_uploads;
        report.deleted += logical_deletes;
    }
    if wrote_pending {
        dav.delete(&pending_path).await?;
    }

    if !plan.stale_remote_objects.is_empty() {
        let dav_ref: &WebDav = dav;
        let mut st = stream::iter(
            plan.stale_remote_objects
                .into_iter()
                .map(|target| async move {
                    if dav_ref.is_cancelled() {
                        return Err("sync_cancelled".to_string());
                    }
                    dav_ref.delete(&target).await
                }),
        )
        .buffer_unordered(webdav::CONCURRENCY);
        while let Some(res) = st.next().await {
            res?;
            completed += 1;
            emit_progress(on_progress, scope, completed, total);
            dav_ref.renew_lock_if_needed().await?;
        }
    }
    Ok(())
}

enum RecoveryTask {
    Pack {
        pack_rel: String,
        encrypted: bool,
        manifest_refs_pack: bool,
        items: Vec<(String, FileEntry)>,
    },
    Legacy {
        path: String,
        next: FileEntry,
        prev: Option<FileEntry>,
    },
}

#[allow(clippy::too_many_arguments)]
async fn recover_pending_entries(
    dav: &WebDav,
    passphrase: &str,
    scope: &SyncScope<'_>,
    manifest: &mut Manifest,
    entries: Manifest,
    pending_path: &str,
    local_files: &Files,
    baseline: &Hashes,
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
) -> Result<(), String> {
    validate_manifest_entries(&entries, scope.validate)?;
    let mut pack_groups: BTreeMap<String, (bool, Vec<(String, FileEntry)>)> = BTreeMap::new();
    let mut legacy_items = Vec::new();
    for (path, next) in entries {
        if manifest.get(&path) == Some(&next) {
            continue;
        }
        if let Some(pack_rel) = next.pack.clone() {
            let group = pack_groups
                .entry(pack_rel)
                .or_insert_with(|| (next.encrypted, Vec::new()));
            if group.0 != next.encrypted {
                return Err("sync_remote_pack_invalid".into());
            }
            group.1.push((path, next));
        } else {
            let prev = manifest.get(&path).cloned();
            legacy_items.push((path, next, prev));
        }
    }

    let mut tasks = Vec::with_capacity(pack_groups.len() + legacy_items.len());
    for (pack_rel, (encrypted, items)) in pack_groups {
        let manifest_refs_pack = manifest
            .values()
            .any(|entry| !entry.deleted && entry.pack.as_deref() == Some(pack_rel.as_str()));
        tasks.push(RecoveryTask::Pack {
            pack_rel,
            encrypted,
            manifest_refs_pack,
            items,
        });
    }
    for (path, next, prev) in legacy_items {
        tasks.push(RecoveryTask::Legacy { path, next, prev });
    }

    let total = tasks.len() as u32;
    let mut completed = 0u32;
    if total > 0 {
        emit_progress(on_progress, scope, completed, total);
    }
    let prev_pack_cache: tokio::sync::Mutex<BTreeMap<String, Option<Files>>> =
        tokio::sync::Mutex::new(BTreeMap::new());
    let prev_pack_cache_ref = &prev_pack_cache;

    let mut st = stream::iter(tasks.into_iter().map(|task| {
        let passphrase = passphrase.to_string();
        async move {
            if dav.is_cancelled() {
                return Err("sync_cancelled".to_string());
            }
            match task {
                RecoveryTask::Pack {
                    pack_rel,
                    encrypted,
                    manifest_refs_pack,
                    items,
                } => {
                    let remote = scope.remote_pack(&pack_rel);
                    let aad = scope.pack_aad(&pack_rel);
                    let bytes = dav.get_bytes(&remote).await?;
                    let group_matched = match bytes.clone() {
                        Some(raw) => match pack::decode_remote_pack_async(
                            raw,
                            encrypted,
                            passphrase,
                            aad,
                            scope.validate,
                        )
                        .await
                        {
                            Ok(unpacked) => {
                                if items.iter().any(|(_, next)| next.deleted) {
                                    false
                                } else {
                                    let checks: Vec<(String, Option<Vec<u8>>)> = items
                                        .iter()
                                        .map(|(path, next)| {
                                            (next.plain_sha256.clone(), unpacked.get(path).cloned())
                                        })
                                        .collect();
                                    tokio::task::spawn_blocking(move || {
                                        checks.into_iter().all(|(expected, data)| {
                                            data.is_some_and(|plain| {
                                                sha256_bytes_hex(&plain) == expected
                                            })
                                        })
                                    })
                                    .await
                                    .map_err(|_| "sync_local_task_failed".to_string())?
                                }
                            }
                            Err(_) => false,
                        },
                        None => false,
                    };
                    if group_matched {
                        return Ok::<_, String>(items);
                    }
                    if !manifest_refs_pack {
                        if bytes.is_some() {
                            dav.delete(&remote).await?;
                        }
                        return Ok(Vec::new());
                    }
                    let recoverable = items.iter().all(|(path, _)| {
                        local_files.contains_key(path) || baseline.contains_key(path)
                    });
                    if recoverable {
                        Ok(Vec::new())
                    } else {
                        Err("sync_remote_hash_mismatch".into())
                    }
                }
                RecoveryTask::Legacy { path, next, prev } => {
                    let remote = scope.remote_file(&path);
                    let aad = scope.aad(&path);
                    let bytes = dav.get_bytes(&remote).await?;
                    let next_matched = match (bytes.as_deref(), active(Some(&next))) {
                        (None, None) => true,
                        (Some(raw), Some(entry)) => check_remote_bytes_async(
                            passphrase.clone(),
                            aad.clone(),
                            raw.to_vec(),
                            entry.encrypted,
                            entry.plain_sha256.clone(),
                        )
                        .await
                        .is_ok(),
                        _ => false,
                    };
                    if next_matched {
                        return Ok(vec![(path, next)]);
                    }
                    let prev_matched = match active(prev.as_ref()) {
                        None => bytes.is_none(),
                        Some(entry) => {
                            if let Some(prev_pack) = entry.pack.as_deref() {
                                let cached = {
                                    let mut cache = prev_pack_cache_ref.lock().await;
                                    if let Some(existing) = cache.get(prev_pack) {
                                        existing.clone()
                                    } else {
                                        let loaded = match dav
                                            .get_bytes(&scope.remote_pack(prev_pack))
                                            .await?
                                        {
                                            Some(raw) => pack::decode_remote_pack_async(
                                                raw,
                                                entry.encrypted,
                                                passphrase.clone(),
                                                scope.pack_aad(prev_pack),
                                                scope.validate,
                                            )
                                            .await
                                            .ok(),
                                            None => None,
                                        };
                                        cache.insert(prev_pack.to_string(), loaded.clone());
                                        loaded
                                    }
                                };
                                match cached.and_then(|mut files| files.remove(&path)) {
                                    Some(plain) => {
                                        let expected = entry.plain_sha256.clone();
                                        tokio::task::spawn_blocking(move || {
                                            sha256_bytes_hex(&plain) == expected
                                        })
                                        .await
                                        .map_err(|_| "sync_local_task_failed".to_string())?
                                    }
                                    None => false,
                                }
                            } else if let Some(raw) = bytes.as_deref() {
                                check_remote_bytes_async(
                                    passphrase.clone(),
                                    aad.clone(),
                                    raw.to_vec(),
                                    entry.encrypted,
                                    entry.plain_sha256.clone(),
                                )
                                .await
                                .is_ok()
                            } else {
                                false
                            }
                        }
                    };
                    if prev_matched {
                        return Ok(Vec::new());
                    }
                    if !next.deleted {
                        if active(prev.as_ref()).is_none() {
                            if bytes.is_some() {
                                dav.delete(&remote).await?;
                            }
                            return Ok(Vec::new());
                        }
                        if let Some(local_raw) = local_files.get(&path) {
                            let payload = local_raw.clone();
                            let hash_input = payload.clone();
                            let local_sha =
                                tokio::task::spawn_blocking(move || sha256_bytes_hex(&hash_input))
                                    .await
                                    .map_err(|_| "sync_local_task_failed".to_string())?;
                            let content = if next.encrypted {
                                serde_json::to_vec(
                                    &crypto::encrypt_async(passphrase, aad, payload).await?,
                                )
                                .map_err(|_| "sync_remote_json_invalid")?
                            } else {
                                payload
                            };
                            dav.put_bytes(&remote, content).await?;
                            return Ok(vec![(
                                path,
                                FileEntry {
                                    plain_sha256: local_sha,
                                    encrypted: next.encrypted,
                                    updated_at: storage::now_iso_utc(),
                                    deleted: false,
                                    pack: None,
                                },
                            )]);
                        }
                        if baseline.contains_key(&path) {
                            if bytes.is_some() {
                                dav.delete(&remote).await?;
                            }
                            return Ok(vec![(
                                path,
                                FileEntry {
                                    plain_sha256: String::new(),
                                    encrypted: false,
                                    updated_at: storage::now_iso_utc(),
                                    deleted: true,
                                    pack: None,
                                },
                            )]);
                        }
                    }
                    Err("sync_remote_hash_mismatch".into())
                }
            }
        }
    }))
    .buffer_unordered(webdav::CONCURRENCY);

    while let Some(res) = st.next().await {
        for (path, next) in res? {
            manifest.insert(path, next);
        }
        completed += 1;
        emit_progress(on_progress, scope, completed, total);
        dav.renew_lock_if_needed().await?;
    }
    dav.put_json(&scope.meta_path("manifest.json"), manifest)
        .await?;
    dav.delete(pending_path).await
}

struct WorkSync<'a> {
    dav: &'a WebDav,
    config: &'a WebDavConfig,
    id: &'a str,
    dir: &'a Path,
    index_entry: Option<WorkEntry>,
    pre_registered: bool,
    locally_deleted: bool,
    encryption_change: Option<bool>,
    on_progress: &'a (dyn Fn(SyncProgress) + Send + Sync),
}

#[derive(Default, Serialize, Deserialize)]
struct Pending {
    entries: Manifest,
}

impl WorkSync<'_> {
    fn scope<'a>(&self, label: Option<&'a str>) -> SyncScope<'a> {
        SyncScope {
            phase: "work",
            label,
            base_dir: format!("works/{}", self.id),
            aad_prefix: format!("{}:{}/", crypto::WORK_FILE, self.id),
            pack_aad_prefix: format!("{}:{}/", crypto::WORK_PACK, self.id),
            slot_for: pack::work_slot_for_path,
            validate: validate_path,
            is_work: true,
        }
    }

    fn work_path(&self, path: &str) -> String {
        format!("works/{}/{path}", self.id)
    }

    fn remote_file(&self, path: &str) -> String {
        self.work_path(&format!("files/{path}"))
    }

    async fn run(
        self,
        files: Files,
        local: Hashes,
        local_is_unmodified_bundled: bool,
        baseline: Option<&Hashes>,
    ) -> Result<(IndexUpdate, Hashes, SyncRunReport), String> {
        let mut report = SyncRunReport::default();
        let have_local = local.contains_key("meta.json");
        let empty = Hashes::new();
        let base = baseline.unwrap_or(&empty);
        let had_world = base.contains_key("meta.json");

        // 空远端跳过上传未改动的内置示例（sanguo-bundled / camelot-bundled），仅将本地哈希记入基线
        if local_is_unmodified_bundled && self.index_entry.is_none() {
            return Ok((IndexUpdate::Keep, local, report));
        }

        // 已归档删除墓碑且本地无残余文件时零请求、零进度直接跳过
        if !have_local && files.is_empty() && self.index_entry.as_ref().is_some_and(|e| e.deleted) {
            return Ok((IndexUpdate::Keep, empty, report));
        }

        // 本地删除了此前跳过上传的未改动内置示例，仅写入轻量删除墓碑供其他设备让位清理
        if storage::is_bundled_world_id(&self.id)
            && !have_local
            && (had_world || self.locally_deleted)
            && self.index_entry.is_none()
        {
            let now = storage::now_iso_utc();
            let mut tombstone = Manifest::new();
            tombstone.insert(
                "meta.json".to_string(),
                FileEntry {
                    plain_sha256: String::new(),
                    encrypted: false,
                    updated_at: now.clone(),
                    deleted: true,
                    pack: None,
                },
            );
            self.dav
                .ensure_dir(self.work_path("").trim_end_matches('/'))
                .await?;
            self.dav
                .put_json(&self.work_path("manifest.json"), &tombstone)
                .await?;
            return Ok((
                IndexUpdate::Upsert(WorkEntry {
                    title: String::new(),
                    updated_at: now,
                    deleted: true,
                }),
                empty,
                report,
            ));
        }

        if !have_local && files.is_empty() && self.index_entry.is_none() {
            return Ok((IndexUpdate::Keep, empty, report));
        }

        let local_title = files
            .get("meta.json")
            .and_then(|bytes| serde_json::from_slice::<WorldMeta>(bytes).ok())
            .map(|meta| meta.title)
            .filter(|t| !t.is_empty());
        let mut title = self
            .index_entry
            .as_ref()
            .map(|entry| entry.title.clone())
            .filter(|t| !t.is_empty())
            .or(local_title)
            .unwrap_or_default();
        let progress_label = (!title.is_empty()).then(|| title.clone());
        let scope = self.scope(progress_label.as_deref());
        emit_progress(self.on_progress, &scope, 0, 0);

        let mut manifest = if local_is_unmodified_bundled
            && self.index_entry.as_ref().is_some_and(|e| !e.deleted)
        {
            match self
                .dav
                .get_json::<Manifest>(&self.work_path("manifest.json"))
                .await?
            {
                None => {
                    // 上次首次上传中途断连残留（有 index 项无 manifest.json），跳过 recover_pending 直接清理
                    if let Err(err) = self.dav.delete(&self.work_path("pending.json")).await {
                        if err == "sync_cancelled" {
                            return Err(err);
                        }
                    }
                    return Ok((IndexUpdate::Remove, local, report));
                }
                Some(existing) => existing,
            }
        } else if self.index_entry.is_some() {
            self.dav
                .get_json::<Manifest>(&self.work_path("manifest.json"))
                .await?
                .unwrap_or_default()
        } else {
            Manifest::new()
        };
        validate_manifest_entries(&manifest, validate_path)?;
        if self.index_entry.is_some() {
            if !have_local && files.is_empty() {
                let pending = self
                    .dav
                    .get_json::<Pending>(&self.work_path("pending.json"))
                    .await?;
                if let Some(pending) = &pending {
                    validate_manifest_entries(&pending.entries, validate_path)?;
                }
                // 情形 1：无基线本地主动删作，直接清理远端残余并写入删除墓碑
                if self.locally_deleted && !had_world {
                    let (entry, hashes) = self
                        .purge_remote_work(&scope, &title, &manifest, pending.as_ref(), &mut report)
                        .await?;
                    return Ok((entry, hashes, report));
                }
                // 情形 2：远端从未提交有效 meta.json 的断传半成品，跳过大文件 GET 风暴直接清理
                if active(manifest.get("meta.json")).is_none()
                    && !self
                        .has_uploaded_pending_meta(&scope, pending.as_ref())
                        .await?
                {
                    let (entry, hashes) = self
                        .purge_remote_work(&scope, &title, &manifest, pending.as_ref(), &mut report)
                        .await?;
                    return Ok((entry, hashes, report));
                }
                self.recover_pending_loaded(&scope, &mut manifest, &files, base, pending)
                    .await?;
            } else {
                self.recover_pending(&scope, &mut manifest, &files, base)
                    .await?;
            }
        }
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.work_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav
                        .note_file_parent(&scope.remote_entry_object(path, entry)?);
                }
            }
        }
        let remote = remote_hashes(&manifest);
        let have_remote = remote.contains_key("meta.json");

        // 无基线新设备的未游玩 0 轮内置示例主动让步于远端进度或删除墓碑，避免覆盖云端进度或复活已删示例
        let yield_bundled_to_remote =
            baseline.is_none() && self.index_entry.is_some() && local_is_unmodified_bundled;

        // A whole-work deletion racing with a file edit restores the complete edited work.
        let preserve_local =
            had_world && have_local && !have_remote && has_non_delete_diff(&local, base);
        let preserve_remote =
            had_world && !have_local && have_remote && has_non_delete_diff(&remote, base);
        // 远端尚无作品记录且本地存在时，必须以空基线对比，确保跳过期记录的哈希不会误判为远端已删
        let effective_base = if yield_bundled_to_remote {
            &local
        } else if preserve_local || preserve_remote || (self.index_entry.is_none() && have_local) {
            &empty
        } else {
            base
        };
        if !have_local && !have_remote && files.is_empty() {
            let update = match self.index_entry {
                Some(mut entry)
                    if !entry.deleted
                        && manifest.get("meta.json").is_some_and(|meta| meta.deleted) =>
                {
                    entry.deleted = true;
                    entry.updated_at = storage::now_iso_utc();
                    IndexUpdate::Upsert(entry)
                }
                _ if self.pre_registered => IndexUpdate::Remove,
                _ => IndexUpdate::Keep,
            };
            return Ok((update, empty, report));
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
        let scope_encrypted = if self.config.encrypt_works {
            true
        } else {
            self.encryption_change.unwrap_or(inherited_encryption)
        };

        let mut to_fetch = Vec::new();
        for path in &paths {
            validate_path(path)?;
            let l = local.get(path).map(String::as_str);
            let r = remote.get(path).map(String::as_str);
            let b = effective_base.get(path).map(String::as_str);
            let action = compare(l, b, r);
            if matches!(action, Action::Download | Action::Conflict) {
                if let Some(entry) = active(manifest.get(path)) {
                    to_fetch.push((path.clone(), entry.clone()));
                }
            }
        }
        let mut prefetched = if to_fetch.is_empty() {
            BTreeMap::new()
        } else {
            prefetch_remote_files(
                self.dav,
                &self.config.passphrase,
                &scope,
                to_fetch,
                self.on_progress,
            )
            .await?
        };

        let mut final_files = files.clone();
        let mut logical_upload_paths = BTreeSet::new();
        let mut logical_delete_paths = BTreeSet::new();
        let mut copies = BTreeSet::new();
        let mut resulting = local.clone();
        let touched = local != remote;
        for path in paths {
            if self.dav.is_cancelled() {
                return Err("sync_cancelled".into());
            }
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = effective_base.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != scope_encrypted);
            if action == Action::Equal && !reencrypt && path != "meta.json" {
                continue;
            }
            let mut bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => prefetched.remove(&path),
            };
            if action == Action::Conflict {
                let from_cloud = prefetched.remove(&path).ok_or("sync_remote_file_missing")?;
                if path == "meta.json" {
                    let from_disk = bytes.as_ref().ok_or("sync_local_read_failed")?;
                    bytes = Some(merge_meta(from_disk, &from_cloud)?);
                    report.conflicts.push(SyncConflict {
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
                        entry.plain_sha256 != hash || entry.encrypted != scope_encrypted
                    }) {
                        logical_upload_paths.insert(candidate.clone());
                        copies.insert(candidate.clone());
                    }
                    final_files.insert(candidate.clone(), copy);
                    resulting.insert(candidate.clone(), hash);
                    report.conflicts.push(SyncConflict {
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
                    if let Some(data) = bytes.clone() {
                        final_files.insert(path.clone(), data);
                    }
                    report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    final_files.remove(&path);
                    report.deleted += 1;
                }
            } else if let Some(data) = bytes.clone() {
                final_files.insert(path.clone(), data);
            }
            if !copies.contains(&path)
                && (r != next_hash.as_deref() || bytes.is_some() && reencrypt)
            {
                if bytes.is_some() {
                    logical_upload_paths.insert(path);
                } else if remote_entry.is_some() {
                    logical_delete_paths.insert(path);
                }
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
        let publish_label = (!title.is_empty()).then_some(title.as_str());
        let publish_scope = self.scope(publish_label);
        let plan = plan_pack_publish(
            &publish_scope,
            &manifest,
            &resulting,
            &final_files,
            scope_encrypted,
        )?;
        publish_packs(
            self.dav,
            &self.config.passphrase,
            &mut report,
            &publish_scope,
            &mut manifest,
            plan,
            logical_upload_paths.len() as u32,
            logical_delete_paths.len() as u32,
            self.on_progress,
        )
        .await?;
        let update = if deleted && self.pre_registered {
            IndexUpdate::Remove
        } else if self.pre_registered {
            if progress_label.as_deref().unwrap_or("") != title || deleted {
                IndexUpdate::Upsert(WorkEntry {
                    title,
                    deleted,
                    updated_at: storage::now_iso_utc(),
                })
            } else {
                IndexUpdate::Keep
            }
        } else if let Some(entry) = self.index_entry.as_ref() {
            if entry.title == title && entry.deleted == deleted && !touched {
                IndexUpdate::Keep
            } else {
                IndexUpdate::Upsert(WorkEntry {
                    title,
                    deleted,
                    updated_at: storage::now_iso_utc(),
                })
            }
        } else if !deleted {
            IndexUpdate::Upsert(WorkEntry {
                title,
                deleted: false,
                updated_at: storage::now_iso_utc(),
            })
        } else {
            IndexUpdate::Keep
        };
        if !deleted {
            report.synced_works += 1;
        }
        Ok((update, resulting, report))
    }

    async fn has_uploaded_pending_meta(
        &self,
        scope: &SyncScope<'_>,
        pending: Option<&Pending>,
    ) -> Result<bool, String> {
        let Some(meta_entry) = pending
            .as_ref()
            .and_then(|p| active(p.entries.get("meta.json")))
        else {
            return Ok(false);
        };
        if let Some(pack_rel) = meta_entry.pack.as_deref() {
            pack::validate_pack_rel(pack_rel)?;
            let Some(raw) = self.dav.get_bytes(&scope.remote_pack(pack_rel)).await? else {
                return Ok(false);
            };
            let Ok(mut unpacked) = pack::decode_remote_pack_async(
                raw,
                meta_entry.encrypted,
                self.config.passphrase.clone(),
                scope.pack_aad(pack_rel),
                scope.validate,
            )
            .await
            else {
                return Ok(false);
            };
            let Some(plain) = unpacked.remove("meta.json") else {
                return Ok(false);
            };
            let expected = meta_entry.plain_sha256.clone();
            tokio::task::spawn_blocking(move || sha256_bytes_hex(&plain) == expected)
                .await
                .map_err(|_| "sync_local_task_failed".to_string())
        } else {
            match self.dav.get_bytes(&self.remote_file("meta.json")).await? {
                Some(raw) => Ok(check_remote_bytes_async(
                    self.config.passphrase.clone(),
                    scope.aad("meta.json"),
                    raw,
                    meta_entry.encrypted,
                    meta_entry.plain_sha256.clone(),
                )
                .await
                .is_ok()),
                None => Ok(false),
            }
        }
    }

    async fn purge_remote_work(
        &self,
        scope: &SyncScope<'_>,
        title: &str,
        manifest: &Manifest,
        pending: Option<&Pending>,
        report: &mut SyncRunReport,
    ) -> Result<(IndexUpdate, Hashes), String> {
        let mut meta_targets = BTreeSet::new();
        let mut targets = BTreeSet::new();
        for (path, entry) in manifest
            .iter()
            .chain(pending.into_iter().flat_map(|p| p.entries.iter()))
        {
            if entry.deleted {
                continue;
            }
            let remote = scope.remote_entry_object(path, entry)?;
            if path == "meta.json" {
                meta_targets.insert(remote);
            } else {
                targets.insert(remote);
            }
        }
        for meta_remote in &meta_targets {
            targets.remove(meta_remote);
        }
        let total = (meta_targets.len() + targets.len()) as u32;
        let mut completed = 0u32;
        if total > 0 {
            emit_progress(self.on_progress, scope, completed, total);
        }
        for meta_remote in meta_targets {
            if self.dav.is_cancelled() {
                return Err("sync_cancelled".into());
            }
            self.dav.delete(&meta_remote).await?;
            completed += 1;
            report.deleted += 1;
            emit_progress(self.on_progress, scope, completed, total);
            self.dav.renew_lock_if_needed().await?;
        }
        {
            let dav_ref: &WebDav = self.dav;
            let mut st = stream::iter(targets.into_iter().map(|target| async move {
                if dav_ref.is_cancelled() {
                    return Err("sync_cancelled".to_string());
                }
                dav_ref.delete(&target).await
            }))
            .buffer_unordered(webdav::CONCURRENCY);
            while let Some(res) = st.next().await {
                res?;
                completed += 1;
                report.deleted += 1;
                emit_progress(self.on_progress, scope, completed, total);
                dav_ref.renew_lock_if_needed().await?;
            }
        }
        let now = storage::now_iso_utc();
        let mut tombstone = Manifest::new();
        tombstone.insert(
            "meta.json".to_string(),
            FileEntry {
                plain_sha256: String::new(),
                encrypted: false,
                updated_at: now.clone(),
                deleted: true,
                pack: None,
            },
        );
        if !manifest.is_empty() || pending.is_some() {
            self.dav.note_file_parent(&self.work_path("manifest.json"));
        }
        self.dav
            .ensure_dir(self.work_path("").trim_end_matches('/'))
            .await?;
        self.dav
            .put_json(&self.work_path("manifest.json"), &tombstone)
            .await?;
        if pending.is_some() {
            self.dav.delete(&self.work_path("pending.json")).await?;
        }
        Ok((
            IndexUpdate::Upsert(WorkEntry {
                title: title.to_string(),
                updated_at: now,
                deleted: true,
            }),
            Hashes::new(),
        ))
    }

    async fn recover_pending(
        &self,
        scope: &SyncScope<'_>,
        manifest: &mut Manifest,
        local_files: &Files,
        baseline: &Hashes,
    ) -> Result<(), String> {
        let pending = self
            .dav
            .get_json::<Pending>(&self.work_path("pending.json"))
            .await?;
        self.recover_pending_loaded(scope, manifest, local_files, baseline, pending)
            .await
    }

    async fn recover_pending_loaded(
        &self,
        scope: &SyncScope<'_>,
        manifest: &mut Manifest,
        local_files: &Files,
        baseline: &Hashes,
        pending: Option<Pending>,
    ) -> Result<(), String> {
        let pending_path = self.work_path("pending.json");
        let Some(pending) = pending else {
            return Ok(());
        };
        validate_manifest_entries(&pending.entries, validate_path)?;
        if pending
            .entries
            .get("meta.json")
            .is_some_and(|entry| entry.deleted)
        {
            let meta_remote = match manifest.get("meta.json") {
                Some(entry) if !entry.deleted => scope.remote_entry_object("meta.json", entry)?,
                _ => self.remote_file("meta.json"),
            };
            let mut to_delete = BTreeSet::new();
            for (path, entry) in manifest.iter() {
                if !entry.deleted {
                    to_delete.insert(scope.remote_entry_object(path, entry)?);
                }
            }
            for (path, next) in &pending.entries {
                if next.deleted {
                    let remote = match manifest.get(path) {
                        Some(prev) if !prev.deleted => scope.remote_entry_object(path, prev)?,
                        _ => scope.remote_entry_object(path, next)?,
                    };
                    to_delete.insert(remote);
                }
            }
            let mut any_deleted_missing = self.dav.get_bytes(&meta_remote).await?.is_none();
            if !any_deleted_missing {
                for remote in &to_delete {
                    if remote != &meta_remote && self.dav.get_bytes(remote).await?.is_none() {
                        any_deleted_missing = true;
                        break;
                    }
                }
            }
            if any_deleted_missing {
                to_delete.remove(&meta_remote);
                self.dav.delete(&meta_remote).await?;
                {
                    let dav_ref: &WebDav = self.dav;
                    let mut st = stream::iter(to_delete.into_iter().map(|remote| async move {
                        if dav_ref.is_cancelled() {
                            return Err("sync_cancelled".to_string());
                        }
                        dav_ref.delete(&remote).await
                    }))
                    .buffer_unordered(webdav::CONCURRENCY);
                    while let Some(res) = st.next().await {
                        res?;
                        dav_ref.renew_lock_if_needed().await?;
                    }
                }
                let updated_at = pending
                    .entries
                    .get("meta.json")
                    .map(|e| e.updated_at.clone())
                    .unwrap_or_else(storage::now_iso_utc);
                let mut tombstone = Manifest::new();
                tombstone.insert(
                    "meta.json".into(),
                    FileEntry {
                        plain_sha256: String::new(),
                        encrypted: false,
                        updated_at,
                        deleted: true,
                        pack: None,
                    },
                );
                *manifest = tombstone;
                self.dav
                    .put_json(&self.work_path("manifest.json"), manifest)
                    .await?;
            }
            return self.dav.delete(&pending_path).await;
        }
        recover_pending_entries(
            self.dav,
            &self.config.passphrase,
            scope,
            manifest,
            pending.entries,
            &pending_path,
            local_files,
            baseline,
            self.on_progress,
        )
        .await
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
    let default_dir = if dir.join("files/appearance").is_dir()
        || (dir.join("files/worldbook").is_dir() && !dir.join("files/外观").is_dir())
    {
        "files/appearance"
    } else {
        "files/外观"
    };
    let (raw_dir, name) = path.rsplit_once('/').unwrap_or((default_dir, path));
    let directory = if raw_dir == "files" {
        default_dir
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
    dav: &'a WebDav,
    config: &'a WebDavConfig,
    dir: &'a Path,
    encryption_change: Option<bool>,
    on_progress: &'a (dyn Fn(SyncProgress) + Send + Sync),
}

impl AgentSync<'_> {
    fn scope(&self) -> SyncScope<'static> {
        SyncScope {
            phase: "agent",
            label: None,
            base_dir: "agent".into(),
            aad_prefix: format!("{}:", crypto::AGENT_FILE),
            pack_aad_prefix: format!("{}:", crypto::AGENT_PACK),
            slot_for: pack::content_slot_for_path,
            validate: validate_agent_path,
            is_work: false,
        }
    }

    fn agent_path(&self, path: &str) -> String {
        format!("agent/{path}")
    }

    async fn run(&self, baseline: &Hashes) -> Result<(Hashes, SyncRunReport), String> {
        let mut report = SyncRunReport::default();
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
        validate_manifest_entries(&manifest, validate_agent_path)?;
        let scope = self.scope();
        self.recover_pending(&scope, &mut manifest, &files, baseline)
            .await?;
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.agent_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav
                        .note_file_parent(&scope.remote_entry_object(path, entry)?);
                }
            }
        }
        let remote = remote_hashes(&manifest);
        if local.is_empty() && remote.is_empty() && baseline.is_empty() {
            return Ok((Hashes::new(), report));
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
        let scope_encrypted = if self.config.encrypt_works {
            true
        } else {
            self.encryption_change.unwrap_or(inherited_encryption)
        };

        let mut to_fetch = Vec::new();
        for path in &paths {
            validate_agent_path(path)?;
            let l = local.get(path).map(String::as_str);
            let r = remote.get(path).map(String::as_str);
            let b = baseline.get(path).map(String::as_str);
            let action = compare(l, b, r);
            if matches!(action, Action::Download | Action::Conflict) {
                if let Some(entry) = active(manifest.get(path)) {
                    to_fetch.push((path.clone(), entry.clone()));
                }
            }
        }
        let mut prefetched = if to_fetch.is_empty() {
            BTreeMap::new()
        } else {
            prefetch_remote_files(
                self.dav,
                &self.config.passphrase,
                &scope,
                to_fetch,
                self.on_progress,
            )
            .await?
        };

        let mut final_files = files.clone();
        let mut logical_upload_paths = BTreeSet::new();
        let mut logical_delete_paths = BTreeSet::new();
        let mut copies = BTreeSet::new();
        let mut resulting = local.clone();

        for path in paths {
            if self.dav.is_cancelled() {
                return Err("sync_cancelled".into());
            }
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = baseline.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != scope_encrypted);
            if action == Action::Equal && !reencrypt {
                continue;
            }
            let bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => prefetched.remove(&path),
            };
            if action == Action::Conflict {
                let from_cloud = prefetched.remove(&path).ok_or("sync_remote_file_missing")?;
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
                    entry.plain_sha256 != hash || entry.encrypted != scope_encrypted
                }) {
                    logical_upload_paths.insert(candidate.clone());
                    copies.insert(candidate.clone());
                }
                final_files.insert(candidate.clone(), copy);
                resulting.insert(candidate.clone(), hash);
                report.conflicts.push(SyncConflict {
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
                    if let Some(data) = bytes.clone() {
                        final_files.insert(path.clone(), data);
                    }
                    report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    final_files.remove(&path);
                    report.deleted += 1;
                }
            } else if let Some(data) = bytes.clone() {
                final_files.insert(path.clone(), data);
            }
            if !copies.contains(&path)
                && (r != next_hash.as_deref() || bytes.is_some() && reencrypt)
            {
                if bytes.is_some() {
                    logical_upload_paths.insert(path);
                } else if remote_entry.is_some() {
                    logical_delete_paths.insert(path);
                }
            }
        }

        let plan = plan_pack_publish(&scope, &manifest, &resulting, &final_files, scope_encrypted)?;
        publish_packs(
            self.dav,
            &self.config.passphrase,
            &mut report,
            &scope,
            &mut manifest,
            plan,
            logical_upload_paths.len() as u32,
            logical_delete_paths.len() as u32,
            self.on_progress,
        )
        .await?;
        Ok((resulting, report))
    }

    async fn recover_pending(
        &self,
        scope: &SyncScope<'_>,
        manifest: &mut Manifest,
        local_files: &Files,
        baseline: &Hashes,
    ) -> Result<(), String> {
        let pending_path = self.agent_path("pending.json");
        let Some(pending) = self.dav.get_json::<Pending>(&pending_path).await? else {
            return Ok(());
        };
        recover_pending_entries(
            self.dav,
            &self.config.passphrase,
            scope,
            manifest,
            pending.entries,
            &pending_path,
            local_files,
            baseline,
            self.on_progress,
        )
        .await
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
    dav: &'a WebDav,
    config: &'a WebDavConfig,
    dir: &'a Path,
    encryption_change: Option<bool>,
    on_progress: &'a (dyn Fn(SyncProgress) + Send + Sync),
}

impl NormsSync<'_> {
    fn scope(&self) -> SyncScope<'static> {
        SyncScope {
            phase: "norms",
            label: None,
            base_dir: "norms".into(),
            aad_prefix: format!("{}:", crypto::NORMS_FILE),
            pack_aad_prefix: format!("{}:", crypto::NORMS_PACK),
            slot_for: pack::content_slot_for_path,
            validate: validate_global_norms_path,
            is_work: false,
        }
    }

    fn norms_path(&self, path: &str) -> String {
        format!("norms/{path}")
    }

    async fn run(&self, baseline: &Hashes) -> Result<(Hashes, SyncRunReport), String> {
        let mut report = SyncRunReport::default();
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
        validate_manifest_entries(&manifest, validate_global_norms_path)?;
        let scope = self.scope();
        self.recover_pending(&scope, &mut manifest, &files, baseline)
            .await?;
        if !manifest.is_empty() {
            self.dav.note_file_parent(&self.norms_path("manifest.json"));
            for (path, entry) in &manifest {
                if !entry.deleted {
                    self.dav
                        .note_file_parent(&scope.remote_entry_object(path, entry)?);
                }
            }
        }
        let remote = remote_hashes(&manifest);
        if local.is_empty() && remote.is_empty() && baseline.is_empty() {
            return Ok((Hashes::new(), report));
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
        let scope_encrypted = if self.config.encrypt_works {
            true
        } else {
            self.encryption_change.unwrap_or(inherited_encryption)
        };

        let mut to_fetch = Vec::new();
        for path in &paths {
            validate_global_norms_path(path)?;
            let l = local.get(path).map(String::as_str);
            let r = remote.get(path).map(String::as_str);
            let b = baseline.get(path).map(String::as_str);
            let action = compare(l, b, r);
            if matches!(action, Action::Download | Action::Conflict) {
                if let Some(entry) = active(manifest.get(path)) {
                    to_fetch.push((path.clone(), entry.clone()));
                }
            }
        }
        let mut prefetched = if to_fetch.is_empty() {
            BTreeMap::new()
        } else {
            prefetch_remote_files(
                self.dav,
                &self.config.passphrase,
                &scope,
                to_fetch,
                self.on_progress,
            )
            .await?
        };

        let mut final_files = files.clone();
        let mut logical_upload_paths = BTreeSet::new();
        let mut logical_delete_paths = BTreeSet::new();
        let mut copies = BTreeSet::new();
        let mut resulting = local.clone();

        for path in paths {
            if self.dav.is_cancelled() {
                return Err("sync_cancelled".into());
            }
            let l = local.get(&path).map(String::as_str);
            let r = remote.get(&path).map(String::as_str);
            let b = baseline.get(&path).map(String::as_str);
            let remote_entry = active(manifest.get(&path));
            let action = compare(l, b, r);
            let reencrypt = remote_entry.is_some_and(|entry| entry.encrypted != scope_encrypted);
            if action == Action::Equal && !reencrypt {
                continue;
            }
            let bytes = match action {
                Action::Equal | Action::Upload | Action::Conflict => files.get(&path).cloned(),
                Action::Download => prefetched.remove(&path),
            };
            if action == Action::Conflict {
                let from_cloud = prefetched.remove(&path).ok_or("sync_remote_file_missing")?;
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
                    entry.plain_sha256 != hash || entry.encrypted != scope_encrypted
                }) {
                    logical_upload_paths.insert(candidate.clone());
                    copies.insert(candidate.clone());
                }
                final_files.insert(candidate.clone(), copy);
                resulting.insert(candidate.clone(), hash);
                report.conflicts.push(SyncConflict {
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
                    if let Some(data) = bytes.clone() {
                        final_files.insert(path.clone(), data);
                    }
                    report.downloaded += 1;
                } else {
                    resulting.remove(&path);
                    final_files.remove(&path);
                    report.deleted += 1;
                }
            } else if let Some(data) = bytes.clone() {
                final_files.insert(path.clone(), data);
            }
            if !copies.contains(&path)
                && (r != next_hash.as_deref() || bytes.is_some() && reencrypt)
            {
                if bytes.is_some() {
                    logical_upload_paths.insert(path);
                } else if remote_entry.is_some() {
                    logical_delete_paths.insert(path);
                }
            }
        }

        let plan = plan_pack_publish(&scope, &manifest, &resulting, &final_files, scope_encrypted)?;
        publish_packs(
            self.dav,
            &self.config.passphrase,
            &mut report,
            &scope,
            &mut manifest,
            plan,
            logical_upload_paths.len() as u32,
            logical_delete_paths.len() as u32,
            self.on_progress,
        )
        .await?;
        Ok((resulting, report))
    }

    async fn recover_pending(
        &self,
        scope: &SyncScope<'_>,
        manifest: &mut Manifest,
        local_files: &Files,
        baseline: &Hashes,
    ) -> Result<(), String> {
        let pending_path = self.norms_path("pending.json");
        let Some(pending) = self.dav.get_json::<Pending>(&pending_path).await? else {
            return Ok(());
        };
        recover_pending_entries(
            self.dav,
            &self.config.passphrase,
            scope,
            manifest,
            pending.entries,
            &pending_path,
            local_files,
            baseline,
            self.on_progress,
        )
        .await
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
