use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::Notify,
    task::JoinHandle,
};
use ygg_rust_core::{
    api::agent as agent_api,
    storage::{self, AppSettings, RecentLocalProject, WorldMeta},
    sync::{
        self,
        config::{self, WebDavConfig},
        crypto,
        pack::{self, PackCodec},
    },
    workspace,
};

const CHAPTER: &str = "files/小说/001-涿县 榜文 #1.md";
const WORLD_FILE: &str = "files/世界书/世界概况/世界概况.txt";
const SAVE: &str = "saves/main.json";

#[derive(Default)]
struct ServerState {
    dirs: BTreeSet<String>,
    files: BTreeMap<String, Vec<u8>>,
    requests: Vec<(String, String, Option<String>)>,
    fail_next_manifest: bool,
    fail_manifest_on_nth_put: Option<usize>,
    manifest_put_count: usize,
    drop_once: BTreeSet<(String, String)>,
    delay_files_ms: u64,
    inflight: usize,
    max_inflight: usize,
    hold_put_suffix: Option<String>,
    put_started: Option<Arc<Notify>>,
    release_put: Option<Arc<Notify>>,
}

struct InflightGuard(Arc<Mutex<ServerState>>);

impl Drop for InflightGuard {
    fn drop(&mut self) {
        let mut st = self.0.lock().unwrap();
        st.inflight = st.inflight.saturating_sub(1);
    }
}

struct MockDav {
    endpoint: String,
    state: Arc<Mutex<ServerState>>,
    task: JoinHandle<()>,
}

impl MockDav {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/dav/%E4%BA%91", listener.local_addr().unwrap());
        let state = Arc::new(Mutex::new(ServerState {
            dirs: ["/dav/%E4%BA%91".to_string()].into(),
            ..ServerState::default()
        }));
        let server = state.clone();
        let task = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let state = server.clone();
                tokio::spawn(async move {
                    let _ = respond(stream, state).await;
                });
            }
        });
        Self {
            endpoint,
            state,
            task,
        }
    }

    fn device(&self) -> Device {
        let device = Device::new("device");
        config::save(
            device.path(),
            WebDavConfig {
                endpoint_url: self.endpoint.clone(),
                enabled: true,
                username: "fixture-user".into(),
                password: "fixture-password".into(),
                passphrase: "fixture-passphrase".into(),
                ..WebDavConfig::default()
            },
        )
        .unwrap();
        device
    }

    fn get(&self, path: &str) -> Vec<u8> {
        self.state.lock().unwrap().files[&format!("/dav/%E4%BA%91/Yggdrasill/{path}")].clone()
    }

    fn clear_requests(&self) {
        self.state.lock().unwrap().requests.clear();
    }

    fn requests(&self) -> Vec<(String, String, Option<String>)> {
        self.state.lock().unwrap().requests.clone()
    }
}

impl Drop for MockDav {
    fn drop(&mut self) {
        self.task.abort();
    }
}

struct Device(PathBuf);

impl Device {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(storage::generate_id(&format!("yg-sync-test-{name}")));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn path(&self) -> &str {
        self.0.to_str().unwrap()
    }

    fn work(&self) -> WorldMeta {
        let meta = storage::create_sandbox_world(
            self.path(),
            "测试作品".into(),
            String::new(),
            String::new(),
            String::new(),
        )
        .unwrap();
        self.write(&meta.id, CHAPTER, b"first draft");
        meta
    }

    fn write(&self, id: &str, path: &str, bytes: &[u8]) {
        let file = self.0.join("worlds").join(id).join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, bytes).unwrap();
    }

    fn read(&self, id: &str, path: &str) -> Vec<u8> {
        fs::read(self.0.join("worlds").join(id).join(path)).unwrap()
    }

    async fn sync(&self) -> sync::engine::SyncRunReport {
        sync::run(self.path(), false).await.unwrap()
    }

    fn update_config(&self, change: impl FnOnce(&mut WebDavConfig)) {
        let mut config = config::load(self.path()).unwrap();
        change(&mut config);
        config::save(self.path(), config).unwrap();
    }

    fn save_name(&self, world: &str, name: &str) {
        let dir = storage::world_dir(self.path(), world).unwrap();
        let mut save = storage::read_save_data(&dir, "main").unwrap();
        save.name = name.into();
        storage::write_save_data(&dir, &save).unwrap();
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

async fn respond(mut stream: TcpStream, state: Arc<Mutex<ServerState>>) -> std::io::Result<()> {
    let mut request = Vec::new();
    let mut chunk = [0; 8192];
    let header_end = loop {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            return Ok(());
        }
        request.extend_from_slice(&chunk[..read]);
        if let Some(i) = request.windows(4).position(|window| window == b"\r\n\r\n") {
            break i + 4;
        }
    };
    let header = String::from_utf8_lossy(&request[..header_end]).to_string();
    let mut first = header.lines().next().unwrap().split_whitespace();
    let method = first.next().unwrap();
    let path = first.next().unwrap().trim_end_matches('/');
    let header_value = |name: &str| {
        header
            .lines()
            .filter_map(|line| line.split_once(':'))
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.trim())
    };
    let length = header_value("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    while request.len() - header_end < length {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            return Ok(());
        }
        request.extend_from_slice(&chunk[..read]);
    }
    let parent = path.rsplit_once('/').unwrap().0;
    let depth = header_value("depth");
    let (drop_now, delay_ms, hold_gate, track_inflight) = {
        let mut st = state.lock().unwrap();
        let drop_key = st
            .drop_once
            .iter()
            .find(|(m, suffix)| m == method && path.ends_with(suffix.as_str()))
            .cloned();
        let drop_now = if let Some(key) = drop_key {
            st.drop_once.remove(&key);
            true
        } else {
            false
        };
        let delay_ms =
            if st.delay_files_ms > 0 && (path.contains("/files/") || path.contains("/packs/")) {
                st.delay_files_ms
            } else {
                0
            };
        let hold_gate = if method == "PUT"
            && st
                .hold_put_suffix
                .as_deref()
                .is_some_and(|suffix| path.ends_with(suffix))
        {
            st.put_started.clone().zip(st.release_put.clone())
        } else {
            None
        };
        let track_inflight = path.contains("/files/") || path.contains("/packs/");
        if track_inflight {
            st.inflight += 1;
            if st.inflight > st.max_inflight {
                st.max_inflight = st.inflight;
            }
        }
        (drop_now, delay_ms, hold_gate, track_inflight)
    };
    let _inflight_guard = track_inflight.then(|| InflightGuard(state.clone()));
    if drop_now {
        state
            .lock()
            .unwrap()
            .requests
            .push((method.into(), path.into(), depth.map(String::from)));
        drop(stream);
        return Ok(());
    }
    if let Some((started, release)) = hold_gate {
        started.notify_waiters();
        let _ = tokio::time::timeout(Duration::from_secs(5), release.notified()).await;
    }
    if delay_ms > 0 {
        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
    }
    let (status, body) = {
        let mut state = state.lock().unwrap();
        state
            .requests
            .push((method.into(), path.into(), depth.map(String::from)));
        let mut body = Vec::new();
        let status = if header_value("authorization")
            != Some("Basic Zml4dHVyZS11c2VyOmZpeHR1cmUtcGFzc3dvcmQ=")
        {
            "401 Unauthorized"
        } else {
            match method {
                "OPTIONS" => "200 OK",
                "MKCOL" if !state.dirs.contains(parent) => "409 Conflict",
                "MKCOL" if state.dirs.insert(path.into()) => "201 Created",
                "MKCOL" => "405 Method Not Allowed",
                "PUT" if !state.dirs.contains(parent) => "409 Conflict",
                "PUT" if path.ends_with("/manifest.json") => {
                    state.manifest_put_count += 1;
                    let nth = state.manifest_put_count;
                    if state.fail_next_manifest {
                        state.fail_next_manifest = false;
                        "503 Service Unavailable"
                    } else if state.fail_manifest_on_nth_put == Some(nth) {
                        state.fail_manifest_on_nth_put = None;
                        "503 Service Unavailable"
                    } else {
                        state.files.insert(
                            path.into(),
                            request[header_end..header_end + length].to_vec(),
                        );
                        "201 Created"
                    }
                }
                "PUT"
                    if header_value("if-none-match") == Some("*")
                        && state.files.contains_key(path) =>
                {
                    "412 Precondition Failed"
                }
                "PUT" => {
                    state.files.insert(
                        path.into(),
                        request[header_end..header_end + length].to_vec(),
                    );
                    "201 Created"
                }
                "GET" => match state.files.get(path) {
                    Some(bytes) => {
                        body = bytes.clone();
                        "200 OK"
                    }
                    None => "404 Not Found",
                },
                "DELETE" => {
                    if state.files.remove(path).is_some() || state.dirs.remove(path) {
                        "204 No Content"
                    } else {
                        "404 Not Found"
                    }
                }
                "PROPFIND" if !state.dirs.contains(path) => "404 Not Found",
                "PROPFIND" => {
                    let mut xml = format!("<D:multistatus xmlns:D='DAV:'><D:response><D:href>{path}/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>");
                    if depth == Some("1") {
                        for (name, bytes) in &state.files {
                            if name.rsplit_once('/').unwrap().0 == path {
                                use std::fmt::Write;
                                let _ = write!(xml, "<D:response><D:href>{name}</D:href><D:propstat><D:prop><D:getcontentlength>{}</D:getcontentlength><D:getlastmodified>Thu, 10 Dec 2026 12:00:00 GMT</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>", bytes.len());
                            }
                        }
                    }
                    xml.push_str("</D:multistatus>");
                    body = xml.into_bytes();
                    "207 Multi-Status"
                }
                _ => "501 Not Implemented",
            }
        };
        (status, body)
    };
    stream
        .write_all(
            format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            )
            .as_bytes(),
        )
        .await?;
    stream.write_all(&body).await
}

#[tokio::test]
async fn settings_authentication_and_local_credential_isolation() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let cfg = config::load(a.path()).unwrap();
    for secret in [&cfg.password, &cfg.passphrase] {
        assert!(!format!("{cfg:?}").contains(secret));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(a.0.join("webdav_sync.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    let mut settings = AppSettings::default();
    settings.primary_model.api_key = "fixture-primary-secret".into();
    settings.bookkeeper_model.api_key = "fixture-keeper-secret".into();
    storage::save_settings(a.path(), &settings).unwrap();
    let recent = RecentLocalProject {
        root_path: "/fixture/local/directory".into(),
        title: "private-recent".into(),
        last_opened_at: String::new(),
        file_count: 3,
    };
    storage::save_settings(
        b.path(),
        &AppSettings {
            recent_local_projects: vec![recent.clone()],
            ..AppSettings::default()
        },
    )
    .unwrap();
    assert!(a.sync().await.settings_synced);
    let remote = dav.get("settings.enc.json");
    let parsed: Value = serde_json::from_slice(&remote).unwrap();
    assert_eq!(parsed["envelope"]["format"], "ygg-enc-v1");
    assert_eq!(parsed["envelope"]["iterations"], 210_000);
    for bytes in dav.state.lock().unwrap().files.values() {
        let text = String::from_utf8_lossy(bytes);
        for secret in [
            "fixture-user",
            "fixture-password",
            "fixture-passphrase",
            "fixture-primary-secret",
            "fixture-keeper-secret",
            "recent_local_projects",
            "/fixture/local/directory",
        ] {
            assert!(!text.contains(secret));
        }
    }
    let local = fs::read_to_string(a.0.join("settings.json")).unwrap();
    assert!(
        !local.contains("fixture-password")
            && !local.contains("fixture-passphrase")
            && !local.contains("fixture-user")
    );
    b.sync().await;
    let pulled = storage::load_settings(b.path()).unwrap();
    assert_eq!(pulled.primary_model.api_key, "fixture-primary-secret");
    assert_eq!(pulled.bookkeeper_model.api_key, "fixture-keeper-secret");
    assert_eq!(pulled.recent_local_projects, [recent]);
    b.update_config(|cfg| cfg.passphrase = "wrong".into());
    assert_eq!(
        sync::run(b.path(), false).await.unwrap_err(),
        "sync_authentication_failed"
    );
    b.update_config(|cfg| cfg.passphrase.clear());
    dav.clear_requests();
    assert_eq!(
        sync::run(b.path(), false).await.unwrap_err(),
        "sync_passphrase_required"
    );
    assert!(dav.requests().is_empty());
    b.update_config(|cfg| cfg.passphrase = "fixture-passphrase".into());
    let mut broken = parsed;
    broken["envelope"]["ciphertext"] = json!("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    dav.state.lock().unwrap().files.insert(
        "/dav/%E4%BA%91/Yggdrasill/settings.enc.json".into(),
        serde_json::to_vec(&broken).unwrap(),
    );
    assert_eq!(
        sync::run(b.path(), false).await.unwrap_err(),
        "sync_authentication_failed"
    );
}

#[tokio::test]
async fn increments_both_ways_and_percent_encodes_each_segment() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    sync::test_connection(a.path()).await.unwrap();
    assert!(dav
        .requests()
        .iter()
        .any(|(method, _, depth)| method == "PROPFIND" && depth.as_deref() == Some("0")));
    let work = a.work().id;
    a.sync().await;
    b.sync().await;
    assert_eq!(b.read(&work, CHAPTER), b"first draft");
    let old_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let old_pack = old_manifest[CHAPTER]["pack"].as_str().unwrap().to_string();

    dav.clear_requests();
    b.write(&work, CHAPTER, b"second draft");
    let pushed = b.sync().await;
    let pulled = a.sync().await;
    assert_eq!((pushed.uploaded, pulled.downloaded), (1, 1));
    assert_eq!(a.read(&work, CHAPTER), b"second draft");
    let new_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let new_pack = new_manifest[CHAPTER]["pack"].as_str().unwrap().to_string();
    assert_ne!(new_pack, old_pack);
    assert!(!dav.state.lock().unwrap().files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/{old_pack}"
    )));
    let pack_bytes = dav.get(&format!("works/{work}/{new_pack}"));
    assert_eq!(&pack_bytes[..8], pack::PACK_MAGIC);
    assert_eq!(pack_bytes[8], PackCodec::Deflate as u8);
    let unpacked = pack::decode_pack(&pack_bytes, |_| Ok(())).unwrap();
    assert_eq!(unpacked[CHAPTER], b"second draft");

    let requests = dav.requests();
    let transfers: Vec<_> = requests
        .iter()
        .filter(|(method, path, _)| {
            matches!(method.as_str(), "GET" | "PUT") && path.contains("/packs/")
        })
        .collect();
    assert_eq!(transfers.len(), 2);
    assert!(transfers
        .iter()
        .all(|(_, path, _)| path.ends_with(&format!("/{new_pack}"))));
    assert!(requests
        .iter()
        .all(|(_, path, _)| !path.contains("/files/")));
    assert!(requests.iter().all(|(method, _, _)| method != "PROPFIND"));
}

#[tokio::test]
async fn works_encryption_roundtrip_and_explicit_rewrite() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;
    a.sync().await;
    let plain_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let plain_pack = plain_manifest[CHAPTER]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let plain_bytes = dav.get(&format!("works/{work}/{plain_pack}"));
    assert_eq!(&plain_bytes[..8], pack::PACK_MAGIC);
    assert_eq!(
        pack::decode_pack(&plain_bytes, |_| Ok(())).unwrap()[CHAPTER],
        b"first draft"
    );

    a.update_config(|cfg| cfg.encrypt_works = true);
    a.sync().await;
    let enc_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let enc_pack = enc_manifest[CHAPTER]["pack"].as_str().unwrap().to_string();
    assert_ne!(enc_pack, plain_pack);
    assert!(!dav.state.lock().unwrap().files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/{plain_pack}"
    )));
    let encrypted = dav.get(&format!("works/{work}/{enc_pack}"));
    let enc_json: Value = serde_json::from_slice(&encrypted).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");
    let enc_text = String::from_utf8_lossy(&encrypted);
    assert!(!enc_text.contains("first draft"));
    assert!(!enc_text.contains("涿县"));

    b.sync().await;
    assert_eq!(b.read(&work, CHAPTER), b"first draft");
    assert_eq!(dav.get(&format!("works/{work}/{enc_pack}")), encrypted);

    a.update_config(|cfg| cfg.encrypt_works = false);
    a.sync().await;
    let restored_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let restored_pack = restored_manifest[CHAPTER]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(restored_pack, plain_pack);
    assert!(!dav.state.lock().unwrap().files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/{enc_pack}"
    )));
    assert_eq!(
        pack::decode_pack(&dav.get(&format!("works/{work}/{restored_pack}")), |_| Ok(
            ()
        ))
        .unwrap()[CHAPTER],
        b"first draft"
    );
}

#[tokio::test]
async fn chapter_and_save_conflicts_keep_independent_copies() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;
    a.sync().await;
    b.sync().await;
    a.write(&work, CHAPTER, b"local chapter");
    a.save_name(&work, "local slot");
    b.write(&work, CHAPTER, b"cloud chapter");
    b.save_name(&work, "cloud slot");
    b.sync().await;
    let report = a.sync().await;
    assert_eq!(report.conflicts.len(), 2);
    let chapter = report
        .conflicts
        .iter()
        .find(|conflict| conflict.path == CHAPTER)
        .unwrap()
        .copy_path
        .as_deref()
        .unwrap();
    assert!(chapter.contains(".conflict-"));
    assert_eq!(a.read(&work, CHAPTER), b"local chapter");
    assert_eq!(a.read(&work, chapter), b"cloud chapter");
    let save = report
        .conflicts
        .iter()
        .find(|conflict| conflict.path == SAVE)
        .unwrap()
        .copy_path
        .as_deref()
        .unwrap();
    let raw: Value = serde_json::from_slice(&a.read(&work, save)).unwrap();
    let id = save
        .strip_prefix("saves/")
        .unwrap()
        .strip_suffix(".json")
        .unwrap();
    assert!(id.starts_with("main-conflict-"));
    assert_eq!(raw["save_id"], id);
    assert_eq!(raw["session"]["saveId"], id);
    assert!(raw["name"].as_str().unwrap().starts_with("cloud slot"));
    assert!(
        String::from_utf8_lossy(&a.read(&work, &format!("saves/{id}.chat.jsonl"))).contains(id)
    );
    assert_eq!(storage::list_saves(a.path(), &work).unwrap().len(), 2);
    b.sync().await;
    assert_eq!(b.read(&work, chapter), b"cloud chapter");
    assert_eq!(storage::list_saves(b.path(), &work).unwrap().len(), 2);
}

#[tokio::test]
async fn concurrent_delete_loses_to_local_edit_and_clean_delete_propagates() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;
    a.sync().await;
    b.sync().await;
    let chapter = storage::world_dir(a.path(), &work).unwrap().join(CHAPTER);
    fs::remove_file(&chapter).unwrap();
    a.sync().await;
    b.write(&work, CHAPTER, b"winner");
    b.sync().await;
    a.sync().await;
    assert_eq!(a.read(&work, CHAPTER), b"winner");
    fs::remove_file(&chapter).unwrap();
    a.sync().await;
    b.sync().await;
    assert!(!storage::world_dir(b.path(), &work)
        .unwrap()
        .join(CHAPTER)
        .exists());
    let manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    assert_eq!(manifest[CHAPTER]["deleted"], true);

    storage::delete_world(a.path(), &work).unwrap();
    b.write(&work, WORLD_FILE, b"new world material");
    a.sync().await;
    b.sync().await;
    a.sync().await;
    assert_eq!(a.read(&work, WORLD_FILE), b"new world material");
    assert!(!a.read(&work, SAVE).is_empty());
}

#[tokio::test]
async fn backups_list_and_restore_managed_and_desktop_works() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let project = Device::new("author-project");
    workspace::workspace_init_local_project(a.path(), project.path(), "本地作品").unwrap();
    workspace::workspace_prepare_local_play_session(a.path(), project.path(), false).unwrap();
    fs::create_dir(project.0.join("小说")).unwrap();
    fs::write(project.0.join("小说/章节.md"), "本地章节").unwrap();
    let managed = a.work();
    let name = sync::backup_work(a.path(), Some(&managed.id), None)
        .await
        .unwrap();
    let local_name = sync::backup_work(a.path(), None, Some(project.path()))
        .await
        .unwrap();
    let backups = sync::list_backups(a.path()).await.unwrap();
    assert_eq!(backups.len(), 2);
    assert!(backups
        .iter()
        .all(|backup| backup.size.unwrap() > 0 && backup.modified_at.is_some()));
    assert!(dav
        .requests()
        .iter()
        .filter(|(method, _, _)| method == "PROPFIND")
        .all(|(_, _, depth)| depth.as_deref() == Some("1")));
    let restored = sync::restore_backup(a.path(), &name).await.unwrap();
    let restored_local = sync::restore_backup(a.path(), &local_name).await.unwrap();
    assert_ne!(restored.id, managed.id);
    assert_eq!(a.read(&restored.id, CHAPTER), a.read(&managed.id, CHAPTER));
    assert_eq!(
        a.read(&restored_local.id, "files/小说/章节.md"),
        "本地章节".as_bytes()
    );
    assert_eq!(
        storage::list_saves(a.path(), &restored_local.id)
            .unwrap()
            .len(),
        1
    );
    assert_eq!(storage::list_worlds(a.path()).unwrap().len(), 3);
}

#[tokio::test]
async fn desktop_conversion_leaves_original_and_recovers_interrupted_publish() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let project = Device::new("author-project");
    workspace::workspace_init_local_project(a.path(), project.path(), "本地作品").unwrap();
    workspace::workspace_prepare_local_play_session(a.path(), project.path(), false).unwrap();
    fs::create_dir(project.0.join("小说")).unwrap();
    fs::write(project.0.join("小说/章节.md"), "原稿").unwrap();
    let before = fs::read(project.0.join("小说/章节.md")).unwrap();
    let world = storage::convert_local_to_managed_world(a.path(), project.path()).unwrap();
    assert!(!storage::is_local_world_id(&world.id));
    assert_eq!(a.read(&world.id, "files/小说/章节.md"), before);
    assert_eq!(
        a.read(&world.id, "files/worldbook/overview/overview.txt"),
        fs::read(project.0.join("worldbook/overview/overview.txt")).unwrap()
    );
    assert_eq!(storage::list_saves(a.path(), &world.id).unwrap().len(), 1);
    assert_eq!(fs::read(project.0.join("小说/章节.md")).unwrap(), before);
    assert!(!project.0.join("meta.json").exists());
    dav.state.lock().unwrap().fail_next_manifest = true;
    assert_eq!(
        sync::run(a.path(), false).await.unwrap_err(),
        "sync_webdav_http:503"
    );
    b.sync().await;
    assert_eq!(b.read(&world.id, "files/小说/章节.md"), before);
    assert_eq!(a.sync().await.uploaded, 0);
}

#[tokio::test]
async fn agent_extensions_and_project_agents_md_sync_plaintext_encrypted_and_delete() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();

    // 1. 设备 A 开启允许编辑内置技能，并写入全局 AGENTS.md、自定义技能、内置覆盖与作品级 AGENTS.md
    let mut settings = storage::load_settings(a.path()).unwrap();
    assert!(!settings.allow_edit_builtin_skills);
    settings.allow_edit_builtin_skills = true;
    storage::save_settings(a.path(), &settings).unwrap();

    agent_api::save_instructions(
        a.path(),
        "global",
        None,
        "# 全局规则\n叙事保持克制，禁用现代网络用语。\n",
    )
    .unwrap();
    agent_api::save_custom_skill_file(
        a.path(),
        "my-rhythm",
        "SKILL.md",
        "---\nname: 节奏控制\ndescription: 保持短句紧凑。\n---\n\n# 节奏控制\n正文。\n",
    )
    .unwrap();
    agent_api::save_custom_skill_file(
        a.path(),
        "my-rhythm",
        "references/tips.md",
        "# 技巧\n多用留白。\n",
    )
    .unwrap();
    agent_api::save_builtin_override_file(
        a.path(),
        "ygg-novel",
        "SKILL.md",
        "# 定制小说写作规范\n注重古风白描。\n",
    )
    .unwrap();

    // 同时写入非白名单文件，验证绝不上传到 WebDAV
    fs::write(a.0.join("agent/.DS_Store"), b"junk").unwrap();
    fs::write(a.0.join("agent/skills/my-rhythm/bin.png"), b"\x89PNG").unwrap();
    let evil_dir = a.0.join("agent/skills/ygg-evil");
    fs::create_dir_all(&evil_dir).unwrap();
    fs::write(evil_dir.join("SKILL.md"), b"forbidden").unwrap();

    let work = a.work().id;
    a.write(
        &work,
        "files/AGENTS.md",
        "# 作品指令\n本作品采用汉末编年叙事。\n".as_bytes(),
    );

    // 2. 明文模式双设备同步
    a.sync().await;
    let agent_manifest: Value = serde_json::from_slice(&dav.get("agent/manifest.json")).unwrap();
    let plain_agent_pack = agent_manifest["AGENTS.md"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let remote_agent_pack = dav.get(&format!("agent/{plain_agent_pack}"));
    assert_eq!(&remote_agent_pack[..8], pack::PACK_MAGIC);
    let unpacked_agent = pack::decode_pack(&remote_agent_pack, |_| Ok(())).unwrap();
    assert_eq!(
        String::from_utf8_lossy(&unpacked_agent["AGENTS.md"]),
        "# 全局规则\n叙事保持克制，禁用现代网络用语。\n"
    );
    assert!(!unpacked_agent.keys().any(|k| k.contains(".DS_Store")));
    assert!(!unpacked_agent.keys().any(|k| k.contains("bin.png")));
    assert!(!unpacked_agent.keys().any(|k| k.contains("ygg-evil")));
    {
        let files = dav.state.lock().unwrap().files.clone();
        assert!(!files.keys().any(|k| k.contains(".DS_Store")));
        assert!(!files.keys().any(|k| k.contains("bin.png")));
        assert!(!files.keys().any(|k| k.contains("ygg-evil")));
        assert!(!files.keys().any(|k| k.contains("/agent/files/")));
    }

    b.sync().await;
    let b_settings = storage::load_settings(b.path()).unwrap();
    assert!(b_settings.allow_edit_builtin_skills);
    assert_eq!(
        fs::read_to_string(b.0.join("agent/AGENTS.md")).unwrap(),
        "# 全局规则\n叙事保持克制，禁用现代网络用语。\n"
    );
    assert_eq!(
        fs::read_to_string(b.0.join("agent/skills/my-rhythm/SKILL.md")).unwrap(),
        "---\nname: 节奏控制\ndescription: 保持短句紧凑。\n---\n\n# 节奏控制\n正文。\n"
    );
    assert_eq!(
        fs::read_to_string(b.0.join("agent/skills/my-rhythm/references/tips.md")).unwrap(),
        "# 技巧\n多用留白。\n"
    );
    assert_eq!(
        fs::read_to_string(b.0.join("agent/overrides/ygg-novel/SKILL.md")).unwrap(),
        "# 定制小说写作规范\n注重古风白描。\n"
    );
    assert!(b
        .0
        .join("agent/overrides/ygg-novel/override-meta.json")
        .is_file());
    assert_eq!(
        String::from_utf8(b.read(&work, "files/AGENTS.md")).unwrap(),
        "# 作品指令\n本作品采用汉末编年叙事。\n"
    );

    // 3. 切换加密模式：云端 agent/packs/*.pack 改写为 ygg-enc-v1 整包密文，另一端透明解密
    a.update_config(|cfg| cfg.encrypt_works = true);
    a.sync().await;
    let enc_agent_manifest: Value =
        serde_json::from_slice(&dav.get("agent/manifest.json")).unwrap();
    let enc_agent_pack = enc_agent_manifest["AGENTS.md"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(enc_agent_pack, plain_agent_pack);
    assert!(!dav.state.lock().unwrap().files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/agent/{plain_agent_pack}"
    )));
    let enc_pack_bytes = dav.get(&format!("agent/{enc_agent_pack}"));
    let enc_text = String::from_utf8_lossy(&enc_pack_bytes);
    assert!(!enc_text.contains("叙事保持克制"));
    assert!(!enc_text.contains("节奏控制"));
    assert!(!enc_text.contains("AGENTS.md"));
    assert!(!enc_text.contains("my-rhythm"));
    let enc_json: Value = serde_json::from_slice(&enc_pack_bytes).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");

    // A 在加密模式下再做增量修改，B 解密拉取
    agent_api::save_instructions(a.path(), "global", None, "# 全局规则 v2\n已加密同步。\n")
        .unwrap();
    a.sync().await;
    b.sync().await;
    assert_eq!(
        fs::read_to_string(b.0.join("agent/AGENTS.md")).unwrap(),
        "# 全局规则 v2\n已加密同步。\n"
    );

    // 切回明文模式，云端重写回明文压缩包
    a.update_config(|cfg| cfg.encrypt_works = false);
    a.sync().await;
    let restored_agent_manifest: Value =
        serde_json::from_slice(&dav.get("agent/manifest.json")).unwrap();
    let restored_agent_pack = restored_agent_manifest["AGENTS.md"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let restored_unpacked = pack::decode_pack(
        &dav.get(&format!("agent/{restored_agent_pack}")),
        |_| Ok(()),
    )
    .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&restored_unpacked["AGENTS.md"]),
        "# 全局规则 v2\n已加密同步。\n"
    );

    // 4. 删除传播与空父目录自动清理
    agent_api::delete_custom_skill(a.path(), "my-rhythm").unwrap();
    agent_api::reset_builtin_override(a.path(), "ygg-novel").unwrap();
    a.sync().await;
    b.sync().await;
    assert!(!b.0.join("agent/skills/my-rhythm").exists());
    assert!(!b.0.join("agent/overrides/ygg-novel").exists());
}

#[tokio::test]
async fn agent_extensions_conflicts_and_legacy_settings_cloud_compat() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();

    // 1. 构造不含 allow_edit_builtin_skills 的旧版云端 settings.enc.json，验证向后兼容默认 false
    let mut legacy_portable = serde_json::to_value(AppSettings::default()).unwrap();
    let obj = legacy_portable.as_object_mut().unwrap();
    obj.remove("recent_local_projects");
    obj.remove("allow_edit_builtin_skills");
    obj.remove("theme_preset");
    obj.insert("theme_mode".into(), json!("dark"));
    let legacy_bytes = serde_json::to_vec(&legacy_portable).unwrap();
    let plain_sha256 = {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(&legacy_bytes);
        h.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    };
    let envelope = crypto::encrypt("fixture-passphrase", crypto::SETTINGS, &legacy_bytes).unwrap();
    let cloud_settings = json!({
        "updated_at": "2026-12-13T04:00:00Z",
        "plain_sha256": plain_sha256,
        "envelope": envelope,
    });
    dav.state.lock().unwrap().files.insert(
        "/dav/%E4%BA%91/Yggdrasill/settings.enc.json".into(),
        serde_json::to_vec(&cloud_settings).unwrap(),
    );
    b.sync().await;
    let pulled = storage::load_settings(b.path()).unwrap();
    assert_eq!(pulled.theme_mode, "dark");
    assert_eq!(pulled.theme_preset, "gallery");
    assert!(!pulled.allow_edit_builtin_skills);

    // 验证 theme_preset = "paper" 经 WebDAV 三路字段合并正确推送与拉取
    let mut a_settings = storage::load_settings(a.path()).unwrap();
    a_settings.theme_preset = "paper".to_string();
    storage::save_settings(a.path(), &a_settings).unwrap();
    a.sync().await;
    b.sync().await;
    assert_eq!(
        storage::load_settings(b.path()).unwrap().theme_preset,
        "paper"
    );

    // 远端出现未知 theme_preset 值时归一化为 gallery（不把未知值写入本地设置）
    let mut unknown_remote = serde_json::to_value(AppSettings {
        theme_preset: "unknown".to_string(),
        ..AppSettings::default()
    })
    .unwrap();
    unknown_remote
        .as_object_mut()
        .unwrap()
        .remove("recent_local_projects");
    let unknown_bytes = serde_json::to_vec(&unknown_remote).unwrap();
    let unknown_sha = {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(&unknown_bytes);
        h.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    };
    let unknown_env =
        crypto::encrypt("fixture-passphrase", crypto::SETTINGS, &unknown_bytes).unwrap();
    dav.state.lock().unwrap().files.insert(
        "/dav/%E4%BA%91/Yggdrasill/settings.enc.json".into(),
        serde_json::to_vec(&json!({
            "updated_at": "2026-12-26T00:00:00Z",
            "plain_sha256": unknown_sha,
            "envelope": unknown_env,
        }))
        .unwrap(),
    );
    b.sync().await;
    assert_eq!(
        storage::load_settings(b.path()).unwrap().theme_preset,
        "gallery"
    );

    // 2. 初始化共享基线（全局 AGENTS.md、自定义技能、作品级 AGENTS.md）
    let work = a.work().id;
    agent_api::save_instructions(a.path(), "global", None, "base global").unwrap();
    agent_api::save_custom_skill_file(a.path(), "my-style", "SKILL.md", "# base skill").unwrap();
    a.write(&work, "files/AGENTS.md", b"base project");
    a.sync().await;
    b.sync().await;

    // 3. 并发冲突修改
    agent_api::save_instructions(a.path(), "global", None, "local global").unwrap();
    agent_api::save_custom_skill_file(a.path(), "my-style", "SKILL.md", "# local skill").unwrap();
    a.write(&work, "files/AGENTS.md", b"local project");

    agent_api::save_instructions(b.path(), "global", None, "cloud global").unwrap();
    agent_api::save_custom_skill_file(b.path(), "my-style", "SKILL.md", "# cloud skill").unwrap();
    b.write(&work, "files/AGENTS.md", b"cloud project");

    b.sync().await;
    let report = a.sync().await;
    assert_eq!(report.summary, "conflicts_preserved");
    assert_eq!(
        report.conflicts.len(),
        3,
        "conflicts: {:?}",
        report.conflicts
    );

    let global_conflict = report
        .conflicts
        .iter()
        .find(|c| c.work_id.is_none() && c.path == "agent/AGENTS.md")
        .expect("应报告 agent/AGENTS.md 冲突");
    let global_copy = global_conflict.copy_path.as_deref().unwrap();
    assert!(global_copy.starts_with("agent/AGENTS.conflict-"));
    assert_eq!(
        fs::read_to_string(a.0.join("agent/AGENTS.md")).unwrap(),
        "local global"
    );
    assert_eq!(
        fs::read_to_string(a.0.join(global_copy)).unwrap(),
        "cloud global"
    );

    let skill_conflict = report
        .conflicts
        .iter()
        .find(|c| c.work_id.is_none() && c.path == "agent/skills/my-style/SKILL.md")
        .expect("应报告自定义技能 SKILL.md 冲突");
    let skill_copy = skill_conflict.copy_path.as_deref().unwrap();
    assert!(skill_copy.starts_with("agent/skills/my-style/SKILL.conflict-"));
    assert_eq!(
        fs::read_to_string(a.0.join("agent/skills/my-style/SKILL.md")).unwrap(),
        "# local skill"
    );
    assert_eq!(
        fs::read_to_string(a.0.join(skill_copy)).unwrap(),
        "# cloud skill"
    );

    let project_conflict = report
        .conflicts
        .iter()
        .find(|c| c.work_id.as_deref() == Some(work.as_str()) && c.path == "files/AGENTS.md")
        .expect("应报告作品级 files/AGENTS.md 冲突");
    let project_copy = project_conflict.copy_path.as_deref().unwrap();
    assert!(project_copy.contains("AGENTS.conflict-"));
    assert_eq!(a.read(&work, "files/AGENTS.md"), b"local project");
    assert_eq!(a.read(&work, project_copy), b"cloud project");

    // 冲突副本同步回另一台设备，双端零丢稿
    b.sync().await;
    assert_eq!(
        fs::read_to_string(b.0.join(global_copy)).unwrap(),
        "cloud global"
    );
    assert_eq!(
        fs::read_to_string(b.0.join(skill_copy)).unwrap(),
        "# cloud skill"
    );
    assert_eq!(b.read(&work, project_copy), b"cloud project");
}

#[tokio::test]
async fn maps_dir_plaintext_encrypted_delete_and_conflict_sync() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;

    let svg_v1 = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f7f4ee"/></svg>"##;
    let svg_v2 = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#171614"/></svg>"##;
    let png_v1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x01, 0x02, 0x03, 0x04,
    ];
    let png_v2: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x05, 0x06, 0x07, 0x08,
    ];

    // 1. 明文上传与双端拉取（SVG + PNG 二进制底图）
    a.write(&work, "files/地图/world.svg", svg_v1);
    a.write(&work, "files/地图/terrain.png", png_v1);
    a.sync().await;
    b.sync().await;
    assert_eq!(b.read(&work, "files/地图/world.svg"), svg_v1);
    assert_eq!(b.read(&work, "files/地图/terrain.png"), png_v1);

    // 2. 切换加密模式：云端存储 ygg-enc-v1 整包密文，B 端透明解密同步增量更新
    a.update_config(|cfg| cfg.encrypt_works = true);
    a.write(&work, "files/地图/world.svg", svg_v2);
    a.write(&work, "files/地图/terrain.png", png_v2);
    a.sync().await;
    let enc_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let svg_pack = enc_manifest["files/地图/world.svg"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let png_pack = enc_manifest["files/地图/terrain.png"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(svg_pack, png_pack);
    let enc_pack = dav.get(&format!("works/{work}/{svg_pack}"));
    let enc_json: Value = serde_json::from_slice(&enc_pack).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");
    let enc_text = String::from_utf8_lossy(&enc_pack);
    assert!(!enc_text.contains("world.svg"));
    assert!(!enc_text.contains("terrain.png"));
    assert!(!enc_text.contains("#171614"));

    b.sync().await;
    assert_eq!(b.read(&work, "files/地图/world.svg"), svg_v2);
    assert_eq!(b.read(&work, "files/地图/terrain.png"), png_v2);

    // 3. 切回明文并构造真冲突：A/B 同时修改同一 SVG 与 PNG，保留冲突副本且同步双端
    a.update_config(|cfg| cfg.encrypt_works = false);
    a.sync().await;
    b.sync().await;

    let svg_local = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="20" cy="20" r="5"/></svg>"##;
    let svg_cloud = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="80" cy="80" r="9"/></svg>"##;
    let png_local: &[u8] = &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0xAA, 0xBB];
    let png_cloud: &[u8] = &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0xCC, 0xDD];

    a.write(&work, "files/地图/world.svg", svg_local);
    a.write(&work, "files/地图/terrain.png", png_local);
    b.write(&work, "files/地图/world.svg", svg_cloud);
    b.write(&work, "files/地图/terrain.png", png_cloud);
    b.sync().await;

    let report = a.sync().await;
    assert_eq!(report.summary, "conflicts_preserved");
    let svg_conflict = report
        .conflicts
        .iter()
        .find(|c| c.path == "files/地图/world.svg")
        .expect("应报告 files/地图/world.svg 冲突");
    let png_conflict = report
        .conflicts
        .iter()
        .find(|c| c.path == "files/地图/terrain.png")
        .expect("应报告 files/地图/terrain.png 冲突");
    let svg_copy = svg_conflict.copy_path.as_deref().unwrap();
    let png_copy = png_conflict.copy_path.as_deref().unwrap();
    assert!(
        svg_copy.starts_with("files/地图/world.conflict-")
            || svg_copy.starts_with("files/地图/world-conflict-"),
        "unexpected svg conflict copy: {svg_copy}"
    );
    assert!(svg_copy.ends_with(".svg"));
    assert!(
        png_copy.starts_with("files/地图/terrain.conflict-")
            || png_copy.starts_with("files/地图/terrain-conflict-"),
        "unexpected png conflict copy: {png_copy}"
    );
    assert!(png_copy.ends_with(".png"));
    assert_eq!(a.read(&work, "files/地图/world.svg"), svg_local);
    assert_eq!(a.read(&work, svg_copy), svg_cloud);
    assert_eq!(a.read(&work, "files/地图/terrain.png"), png_local);
    assert_eq!(a.read(&work, png_copy), png_cloud);

    // 4. 删除传播：A 删除 files/地图/terrain.png，B 端同步后删除
    fs::remove_file(
        a.0.join("worlds")
            .join(&work)
            .join("files/地图/terrain.png"),
    )
    .unwrap();
    a.sync().await;
    b.sync().await;
    assert!(
        !b.0.join("worlds")
            .join(&work)
            .join("files/地图/terrain.png")
            .exists(),
        "删除 files/地图/terrain.png 应同步至另一设备"
    );
    assert_eq!(b.read(&work, png_copy), png_cloud);
}

#[tokio::test]
async fn syncs_project_and_global_norms_with_encryption_conflicts_and_deletions() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    a.update_config(|cfg| cfg.encrypt_works = true);
    b.update_config(|cfg| cfg.encrypt_works = true);

    let work = a.work().id;
    let proj_cfg = "文本规范: 净笔\n文风: 冷峻简练\n".as_bytes();
    let proj_preset = b"---\n\xe6\xa0\x87\xe9\xa2\x98: \xe5\x87\x80\xe7\xac\x94\n---\n\n\xe4\xb8\x8d\xe7\x94\xa8\xe7\xa0\xb4\xe6\x8a\x98\xe5\x8f\xb7\xe3\x80\x82\n";
    a.write(&work, "files/规范/配置.yaml", proj_cfg);
    a.write(&work, "files/规范/文本规范/净笔.md", proj_preset);

    let global_rel = "文风/冷白.md";
    let global_path_a = a.0.join("norms").join(global_rel);
    let global_path_b = b.0.join("norms").join(global_rel);
    fs::create_dir_all(global_path_a.parent().unwrap()).unwrap();
    let g_v1 = b"---\n\xe6\xa0\x87\xe9\xa2\x98: \xe5\x86\xb7\xe7\x99\xbd\n---\n\n\xe7\x9f\xad\xe5\x8f\xa5\xe5\x85\x88\xe8\xa1\x8c\xe3\x80\x82\n";
    fs::write(&global_path_a, g_v1).unwrap();

    a.sync().await;
    // 验证云端全局预设已使用整包 AES-256-GCM 封装
    let norms_manifest: Value = serde_json::from_slice(&dav.get("norms/manifest.json")).unwrap();
    let norms_pack = norms_manifest[global_rel]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let remote_enc = dav.get(&format!("norms/{norms_pack}"));
    let enc_json: Value = serde_json::from_slice(&remote_enc).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");
    assert_eq!(enc_json["kdf"], "pbkdf2-sha256");
    let enc_text = String::from_utf8_lossy(&remote_enc);
    assert!(!enc_text.contains("冷白"));
    assert!(!enc_text.contains("短句先行"));

    b.sync().await;
    assert_eq!(b.read(&work, "files/规范/配置.yaml"), proj_cfg);
    assert_eq!(b.read(&work, "files/规范/文本规范/净笔.md"), proj_preset);
    assert_eq!(fs::read(&global_path_b).unwrap(), g_v1);

    // 双端同时修改同一全局预设 -> 保留冲突副本
    let g_a = b"---\n\xe6\xa0\x87\xe9\xa2\x98: \xe5\x86\xb7\xe7\x99\xbdA\n---\n\nA\xe7\x89\x88\xe3\x80\x82\n";
    let g_b = b"---\n\xe6\xa0\x87\xe9\xa2\x98: \xe5\x86\xb7\xe7\x99\xbdB\n---\n\nB\xe7\x89\x88\xe3\x80\x82\n";
    fs::write(&global_path_a, g_a).unwrap();
    fs::write(&global_path_b, g_b).unwrap();
    b.sync().await;
    let report = a.sync().await;
    assert_eq!(report.summary, "conflicts_preserved");
    let conflict = report
        .conflicts
        .iter()
        .find(|c| c.path == "norms/文风/冷白.md")
        .expect("应报告 norms/文风/冷白.md 冲突");
    let copy_rel = conflict.copy_path.as_deref().unwrap();
    assert!(copy_rel.starts_with("norms/文风/冷白.conflict-"));
    assert!(copy_rel.ends_with(".md"));
    assert_eq!(fs::read(&global_path_a).unwrap(), g_a);
    assert_eq!(fs::read(a.0.join(copy_rel)).unwrap(), g_b);

    // 删除传播：A 删除全局预设，B 同步后删除
    fs::remove_file(&global_path_a).unwrap();
    a.sync().await;
    b.sync().await;
    assert!(!global_path_b.exists());
}

fn load_bundled_sanguo_zip() -> Vec<u8> {
    let zip_path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("assets/bundled/sanguo.generated.zip");
    fs::read(&zip_path).unwrap_or_else(|e| panic!("未找到随包三国资产 {}：{e}", zip_path.display()))
}

#[tokio::test]
async fn bundled_sanguo_skips_empty_heals_partial_uploads_on_edit_and_writes_tombstone() {
    let zip_bytes = load_bundled_sanguo_zip();

    // 1. 空云端跳过上传（连续两轮均 0 请求触碰 sanguo-bundled）
    let dav = MockDav::start().await;
    let a = dav.device();
    storage::init_workspace(a.path(), Some(&zip_bytes)).unwrap();
    assert!(a
        .0
        .join("worlds")
        .join(storage::BUNDLED_WORLD_ID)
        .join(storage::BUNDLED_MANIFEST_FILENAME)
        .is_file());

    let first = a.sync().await;
    assert_eq!(first.uploaded, 0);
    assert!(dav
        .requests()
        .iter()
        .all(|(_, path, _)| !path.contains(storage::BUNDLED_WORLD_ID)));
    assert!(!dav
        .state
        .lock()
        .unwrap()
        .files
        .contains_key("/dav/%E4%BA%91/Yggdrasill/index.json"));

    dav.clear_requests();
    let second = a.sync().await;
    assert_eq!(second.uploaded, 0);
    assert!(dav
        .requests()
        .iter()
        .all(|(_, path, _)| !path.contains(storage::BUNDLED_WORLD_ID)));

    // 2. 上次首次上传中断残留自愈（有 index 项、有 pending.json、无 manifest.json）
    let mut fake_pending = serde_json::Map::new();
    for i in 0..50 {
        fake_pending.insert(
            format!("files/世界书/设定/残留-{i}.txt"),
            json!({
                "plain_sha256": "0000000000000000000000000000000000000000000000000000000000000000",
                "encrypted": false,
                "updated_at": "2026-12-28T00:00:00Z",
                "deleted": false
            }),
        );
    }
    {
        let mut st = dav.state.lock().unwrap();
        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill".to_string());
        st.dirs
            .insert("/dav/%E4%BA%91/Yggdrasill/works".to_string());
        st.dirs
            .insert("/dav/%E4%BA%91/Yggdrasill/works/sanguo-bundled".to_string());
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/index.json".to_string(),
            serde_json::to_vec(&json!({
                "sanguo-bundled": {
                    "title": "三国演义",
                    "updated_at": "2026-12-28T00:00:00Z",
                    "deleted": false
                }
            }))
            .unwrap(),
        );
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/works/sanguo-bundled/pending.json".to_string(),
            serde_json::to_vec(&json!({ "entries": fake_pending })).unwrap(),
        );
    }
    dav.clear_requests();
    a.sync().await;
    let heal_reqs = dav.requests();
    assert_eq!(
        heal_reqs
            .iter()
            .filter(|(m, p, _)| m == "GET" && p.contains("/works/sanguo-bundled/files/"))
            .count(),
        0,
        "自愈残留时严禁对 pending 项发起 GET 风暴"
    );
    assert!(heal_reqs
        .iter()
        .any(|(m, p, _)| m == "DELETE" && p.ends_with("/works/sanguo-bundled/pending.json")));
    let healed_index: Value = serde_json::from_slice(&dav.get("index.json")).unwrap();
    assert!(healed_index.get(storage::BUNDLED_WORLD_ID).is_none());
    assert!(!dav
        .state
        .lock()
        .unwrap()
        .files
        .contains_key("/dav/%E4%BA%91/Yggdrasill/works/sanguo-bundled/pending.json"));
    assert!(a
        .0
        .join("worlds")
        .join(storage::BUNDLED_WORLD_ID)
        .join("meta.json")
        .is_file());

    // 3. 微改世界书文件（即使仍为 0 轮）后首次完整压缩打包上传全部文件
    dav.clear_requests();
    let note_path = "files/世界书/世界概况/同步微改.txt";
    a.write(storage::BUNDLED_WORLD_ID, note_path, b"edited");
    a.sync().await;
    let bundled_puts = dav
        .requests()
        .into_iter()
        .filter(|(m, p, _)| m == "PUT" && p.contains("/works/sanguo-bundled/packs/"))
        .count();
    assert!(
        bundled_puts <= 10,
        "内置三国 760+ 文件应聚合打包上传，实际 PUT {bundled_puts} 次"
    );
    let index_after_edit: Value = serde_json::from_slice(&dav.get("index.json")).unwrap();
    assert_eq!(
        index_after_edit[storage::BUNDLED_WORLD_ID]["deleted"],
        json!(false)
    );
    let manifest: Value =
        serde_json::from_slice(&dav.get("works/sanguo-bundled/manifest.json")).unwrap();
    let manifest_map = manifest.as_object().unwrap();
    assert!(
        manifest_map.len() > 700,
        "修改内置示例后应完整上传全部文件，实际 manifest 条数 {}",
        manifest_map.len()
    );
    assert!(manifest_map.contains_key(note_path));
    assert!(manifest_map.contains_key("meta.json"));
    assert!(manifest_map.values().all(|entry| entry["pack"]
        .as_str()
        .is_some_and(|p| p.starts_with("packs/"))));
    let content_pack = manifest_map[note_path]["pack"].as_str().unwrap();
    assert_eq!(
        &dav.get(&format!("works/sanguo-bundled/{content_pack}"))[..8],
        pack::PACK_MAGIC
    );

    let b = dav.device();
    b.sync().await;
    assert_eq!(b.read(storage::BUNDLED_WORLD_ID, note_path), b"edited");

    // 4. 本地删除此前跳过上传的未改动示例，仍写入轻量删除墓碑供新设备让位清理
    let dav2 = MockDav::start().await;
    let a2 = dav2.device();
    storage::init_workspace(a2.path(), Some(&zip_bytes)).unwrap();
    a2.sync().await;
    storage::delete_world(a2.path(), storage::BUNDLED_WORLD_ID).unwrap();
    a2.sync().await;

    let tomb_index: Value = serde_json::from_slice(&dav2.get("index.json")).unwrap();
    assert_eq!(
        tomb_index[storage::BUNDLED_WORLD_ID]["deleted"],
        json!(true)
    );
    let tomb_manifest: Value =
        serde_json::from_slice(&dav2.get("works/sanguo-bundled/manifest.json")).unwrap();
    let tomb_map = tomb_manifest.as_object().unwrap();
    assert_eq!(tomb_map.len(), 1);
    assert_eq!(tomb_map["meta.json"]["deleted"], json!(true));

    let c = dav2.device();
    storage::init_workspace(c.path(), Some(&zip_bytes)).unwrap();
    c.sync().await;
    assert!(!c.0.join("worlds").join(storage::BUNDLED_WORLD_ID).exists());
}

#[tokio::test]
async fn concurrent_subdirs_transient_drop_retry_and_checkpoint_recovery() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;

    let file_count = 70usize;
    for i in 0..file_count {
        let rel = format!(
            "files/世界书/设定/domain-{}/layer-{}/item-{i}.txt",
            i % 7,
            i % 3
        );
        a.write(&work, &rel, format!("payload-{i}").as_bytes());
    }

    {
        let mut st = dav.state.lock().unwrap();
        st.delay_files_ms = 20;
        st.drop_once.insert(("PUT".into(), ".pack".into()));
        // 最终 manifest.json PUT 注入 503 且绝不重试
        st.fail_next_manifest = true;
    }

    let err = sync::run(a.path(), false).await.unwrap_err();
    assert_eq!(err, "sync_webdav_http:503");

    let (max_inflight, manifest_puts, remaining_drops) = {
        let st = dav.state.lock().unwrap();
        (st.max_inflight, st.manifest_put_count, st.drop_once.len())
    };
    assert!(
        max_inflight >= 2,
        "多槽压缩包上传应真实并发，观测到 max_inflight={max_inflight}"
    );
    assert_eq!(manifest_puts, 1, "HTTP 503 不得触发自动重试");
    assert_eq!(remaining_drops, 0, "单次传输层断连应被触发并重试成功");

    let pending: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/pending.json"))).unwrap();
    let pending_packs: BTreeSet<String> = pending["entries"]
        .as_object()
        .unwrap()
        .values()
        .filter_map(|e| e["pack"].as_str().map(str::to_string))
        .collect();
    assert!(pending["entries"].as_object().unwrap().len() > 64);
    assert_eq!(pending_packs.len(), 3);

    // 恢复时按包去重，每个待确认包仅 GET 1 次，绝不对 70 个文件发起逐文件 GET 风暴
    dav.clear_requests();
    {
        let mut st = dav.state.lock().unwrap();
        st.delay_files_ms = 0;
    }
    a.sync().await;
    let recovery_gets = dav
        .requests()
        .into_iter()
        .filter(|(m, p, _)| m == "GET" && p.contains(&format!("/works/{work}/packs/")))
        .count();
    assert_eq!(
        recovery_gets,
        pending_packs.len(),
        "recover_pending 应按包去重校验，仅 GET {} 次",
        pending_packs.len()
    );
    assert!(!dav.state.lock().unwrap().files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/pending.json"
    )));

    // 下载侧同样注入一次传输层断连，验证自动重试并完整拉取全部 70 项
    dav.state
        .lock()
        .unwrap()
        .drop_once
        .insert(("GET".into(), ".pack".into()));
    b.sync().await;
    for i in 0..file_count {
        let rel = format!(
            "files/世界书/设定/domain-{}/layer-{}/item-{i}.txt",
            i % 7,
            i % 3
        );
        assert_eq!(b.read(&work, &rel), format!("payload-{i}").as_bytes());
    }
    assert!(dav.state.lock().unwrap().drop_once.is_empty());
}

#[tokio::test]
async fn active_cancel_aborts_immediately_releases_lock_and_preserves_last_sync() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let work = a.work().id;
    a.sync().await;
    let prev_cfg = config::load(a.path()).unwrap();
    assert!(prev_cfg.last_sync_at.is_some());
    assert!(prev_cfg.last_sync_summary.is_some());

    let started = Arc::new(Notify::new());
    let release = Arc::new(Notify::new());
    {
        let mut st = dav.state.lock().unwrap();
        st.hold_put_suffix = Some(".pack".into());
        st.put_started = Some(started.clone());
        st.release_put = Some(release.clone());
    }
    a.write(&work, "files/小说/cancel-target.md", b"in-flight");

    let app_dir = a.path().to_string();
    let handle = tokio::spawn(async move { sync::run(&app_dir, false).await });

    tokio::time::timeout(Duration::from_secs(5), started.notified())
        .await
        .expect("PUT 请求应启动并进入挂起状态");
    assert!(sync::cancel(a.path()), "运行中 sync::cancel 应返回 true");

    let cancel_res = tokio::time::timeout(Duration::from_secs(5), handle)
        .await
        .expect("取消后 sync::run 应立即返回")
        .unwrap();
    assert_eq!(cancel_res.unwrap_err(), "sync_cancelled");
    assert!(
        !dav.state
            .lock()
            .unwrap()
            .dirs
            .contains("/dav/%E4%BA%91/Yggdrasill/ygg-sync-lock"),
        "取消后必须干净释放远端 ygg-sync-lock"
    );

    let after_cancel_cfg = config::load(a.path()).unwrap();
    assert_eq!(after_cancel_cfg.last_sync_at, prev_cfg.last_sync_at);
    assert_eq!(
        after_cancel_cfg.last_sync_summary,
        prev_cfg.last_sync_summary
    );

    // 释放 mock 挂起门后，下一轮无需 force_unlock 即可直接获锁成功同步
    {
        let mut st = dav.state.lock().unwrap();
        st.hold_put_suffix = None;
        st.put_started = None;
        st.release_put = None;
    }
    release.notify_waiters();
    a.sync().await;
    let final_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let target_pack = final_manifest["files/小说/cancel-target.md"]["pack"]
        .as_str()
        .unwrap();
    let unpacked =
        pack::decode_pack(&dav.get(&format!("works/{work}/{target_pack}")), |_| Ok(())).unwrap();
    assert_eq!(unpacked["files/小说/cancel-target.md"], b"in-flight");
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(bytes);
    h.finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>()
}

fn pct_encode_rel_path(rel: &str) -> String {
    use std::fmt::Write;
    rel.split('/')
        .map(|seg| {
            let mut out = String::new();
            for b in seg.bytes() {
                if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                    out.push(char::from(b));
                } else {
                    let _ = write!(out, "%{b:02X}");
                }
            }
            out
        })
        .collect::<Vec<_>>()
        .join("/")
}

#[tokio::test]
async fn legacy_partial_upload_with_zero_byte_shards_purges_and_skips_quietly() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let work_id = "legacy-partial-work";
    let title = "星海回廊";
    let prefix = format!("/dav/%E4%BA%91/Yggdrasill/works/{work_id}");
    let stamp = "2026-12-29T00:00:00Z";
    let fake_hash = "1111111111111111111111111111111111111111111111111111111111111111";

    let mut manifest = serde_json::Map::new();
    let mut pending_entries = serde_json::Map::new();
    let mut remote_files = Vec::<(String, Vec<u8>)>::new();
    let mut expected_remote_rel_suffixes = BTreeSet::new();

    for i in 0..64 {
        let rel = format!("files/世界书/设定/条目-{i:03}.txt");
        let payload = format!("checkpointed-{i}").into_bytes();
        let entry = json!({
            "plain_sha256": sha256_hex(&payload),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        });
        manifest.insert(rel.clone(), entry.clone());
        pending_entries.insert(rel.clone(), entry);
        let encoded = pct_encode_rel_path(&rel);
        remote_files.push((format!("{prefix}/files/{encoded}"), payload));
        expected_remote_rel_suffixes.insert(encoded);
    }

    // 10 个未进入 Checkpoint 的待传项，包含多个 0 字节残片、截断残片、大体积 cover.png 以及缺失的 meta.json
    for i in 64..74 {
        let rel = format!("files/世界书/设定/条目-{i:03}.txt");
        let expected_payload = format!("full-payload-{i}").into_bytes();
        let shard = if i % 2 == 0 {
            Vec::new()
        } else {
            b"half".to_vec()
        };
        pending_entries.insert(
            rel.clone(),
            json!({
                "plain_sha256": sha256_hex(&expected_payload),
                "encrypted": false,
                "updated_at": stamp,
                "deleted": false,
            }),
        );
        let encoded = pct_encode_rel_path(&rel);
        remote_files.push((format!("{prefix}/files/{encoded}"), shard));
        expected_remote_rel_suffixes.insert(encoded);
    }

    let cover_bytes = vec![0x42u8; 256 * 1024];
    pending_entries.insert(
        "cover.png".into(),
        json!({
            "plain_sha256": sha256_hex(&cover_bytes),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );
    remote_files.push((format!("{prefix}/files/cover.png"), cover_bytes));
    expected_remote_rel_suffixes.insert("cover.png".into());

    pending_entries.insert(
        "meta.json".into(),
        json!({
            "plain_sha256": fake_hash,
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );
    expected_remote_rel_suffixes.insert("meta.json".into());

    {
        let mut st = dav.state.lock().unwrap();
        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill".into());
        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill/works".into());
        st.dirs.insert(prefix.clone());
        st.dirs.insert(format!("{prefix}/files"));
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/index.json".into(),
            serde_json::to_vec(&json!({
                work_id: {
                    "title": title,
                    "updated_at": stamp,
                    "deleted": false,
                }
            }))
            .unwrap(),
        );
        st.files.insert(
            format!("{prefix}/manifest.json"),
            serde_json::to_vec(&Value::Object(manifest)).unwrap(),
        );
        st.files.insert(
            format!("{prefix}/pending.json"),
            serde_json::to_vec(&json!({ "entries": pending_entries })).unwrap(),
        );
        for (path, bytes) in remote_files {
            st.files.insert(path, bytes);
        }
    }

    assert!(!a.0.join("webdav_deleted_works.json").exists());
    assert!(!a.0.join("webdav_sync_state.json").exists());

    // 首次同步：不报错、不复活、不对非 meta.json 数据文件发起任何 GET，并发清理全部残片并落墓碑
    dav.clear_requests();
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    sync::run_with_progress(a.path(), false, move |p| {
        sink.lock().unwrap().push(p);
    })
    .await
    .unwrap();

    assert!(!a.0.join("worlds").join(work_id).exists());
    let reqs = dav.requests();
    let data_gets: Vec<_> = reqs
        .iter()
        .filter(|(m, p, _)| m == "GET" && p.contains(&format!("/works/{work_id}/files/")))
        .collect();
    assert_eq!(
        data_gets.len(),
        1,
        "仅允许 1 次 GET 校验 meta.json，实际：{data_gets:?}"
    );
    assert!(data_gets[0].1.ends_with("/files/meta.json"));

    let deleted_suffixes: BTreeSet<String> = reqs
        .iter()
        .filter_map(|(m, p, _)| {
            (m == "DELETE")
                .then(|| p.strip_prefix(&format!("{prefix}/files/")))
                .flatten()
                .map(str::to_string)
        })
        .collect();
    assert_eq!(deleted_suffixes, expected_remote_rel_suffixes);

    let remaining_remote_files: Vec<_> = dav
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .filter(|k| k.starts_with(&format!("{prefix}/files/")) || k.ends_with("/pending.json"))
        .cloned()
        .collect();
    assert!(
        remaining_remote_files.is_empty(),
        "清理后不得残留任何数据文件或 pending.json：{remaining_remote_files:?}"
    );

    let tomb_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work_id}/manifest.json"))).unwrap();
    assert_eq!(tomb_manifest.as_object().unwrap().len(), 1);
    assert_eq!(tomb_manifest["meta.json"]["deleted"], json!(true));
    let tomb_index: Value = serde_json::from_slice(&dav.get("index.json")).unwrap();
    assert_eq!(tomb_index[work_id]["deleted"], json!(true));

    let purge_progress: Vec<_> = events
        .lock()
        .unwrap()
        .iter()
        .filter(|p| p.phase == "work" && p.label.as_deref() == Some(title) && p.total > 0)
        .cloned()
        .collect();
    assert!(!purge_progress.is_empty(), "应发出清理进度事件");
    let expected_total = expected_remote_rel_suffixes.len() as u32;
    assert!(purge_progress.iter().all(|p| p.total == expected_total));
    let mut prev_completed = 0;
    for p in &purge_progress {
        assert!(p.completed >= prev_completed);
        prev_completed = p.completed;
    }
    assert_eq!(prev_completed, expected_total);

    // 第二次同步：对已归档删除墓碑发起 0 次 HTTP 请求且发出 0 条进度事件
    dav.clear_requests();
    let second_events = Arc::new(Mutex::new(Vec::new()));
    let second_sink = second_events.clone();
    sync::run_with_progress(a.path(), false, move |p| {
        second_sink.lock().unwrap().push(p);
    })
    .await
    .unwrap();

    assert!(dav.requests().iter().all(|(_, p, _)| !p.contains(work_id)));
    assert!(second_events
        .lock()
        .unwrap()
        .iter()
        .all(|p| p.label.as_deref() != Some(title)));
}

#[tokio::test]
async fn local_delete_without_baseline_records_tombstone_and_purges_remote() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let meta = storage::create_sandbox_world(
        a.path(),
        "云端旧稿".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let work_id = meta.id;
    a.write(&work_id, CHAPTER, b"old draft");
    a.sync().await;
    assert!(!a.0.join("webdav_deleted_works.json").exists());

    // 抹除本地 webdav_sync_state.json 中该作品基线，模拟首次上传完成后 state 丢失
    let state_path = a.0.join("webdav_sync_state.json");
    let mut state: Value = serde_json::from_slice(&fs::read(&state_path).unwrap()).unwrap();
    state["works"].as_object_mut().unwrap().remove(&work_id);
    fs::write(&state_path, serde_json::to_vec(&state).unwrap()).unwrap();

    storage::delete_world(a.path(), "local-ephemeral-session").unwrap();
    storage::delete_world(a.path(), &work_id).unwrap();

    let tombstone_path = a.0.join("webdav_deleted_works.json");
    assert!(tombstone_path.is_file());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&tombstone_path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
    let recorded: BTreeSet<String> =
        serde_json::from_slice(&fs::read(&tombstone_path).unwrap()).unwrap();
    assert_eq!(recorded, BTreeSet::from([work_id.clone()]));

    a.sync().await;
    assert!(!a.0.join("worlds").join(&work_id).exists());
    assert!(
        !tombstone_path.exists(),
        "删除传播完成后应自动移除已清空的 webdav_deleted_works.json"
    );

    let tomb_index: Value = serde_json::from_slice(&dav.get("index.json")).unwrap();
    assert_eq!(tomb_index[&work_id]["deleted"], json!(true));
    let tomb_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work_id}/manifest.json"))).unwrap();
    assert_eq!(tomb_manifest.as_object().unwrap().len(), 1);
    assert_eq!(tomb_manifest["meta.json"]["deleted"], json!(true));
    assert!(dav.state.lock().unwrap().files.keys().all(|k| {
        !k.starts_with(&format!("/dav/%E4%BA%91/Yggdrasill/works/{work_id}/files/"))
            && !k.starts_with(&format!("/dav/%E4%BA%91/Yggdrasill/works/{work_id}/packs/"))
    }));

    // 另一设备同步不会复活该作品
    b.sync().await;
    assert!(!b.0.join("worlds").join(&work_id).exists());

    // 重新安装内置示例时自动清除对应删作墓碑
    let zip_bytes = load_bundled_sanguo_zip();
    config::record_deleted_work(a.path(), storage::BUNDLED_WORLD_ID).unwrap();
    assert!(tombstone_path.is_file());
    storage::install_bundled_world(a.path(), &zip_bytes).unwrap();
    assert!(!tombstone_path.exists());
}

#[tokio::test]
async fn active_work_recovery_heals_zero_byte_and_truncated_shards_with_progress() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let c = dav.device();
    let title = "星海回廊";
    let meta = storage::create_sandbox_world(
        a.path(),
        title.into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let work_id = meta.id;
    let prefix = format!("/dav/%E4%BA%91/Yggdrasill/works/{work_id}");
    let stamp = "2026-12-30T01:00:00Z";

    let ok_ckpt = "files/世界书/设定/已确认.txt";
    let ok_pending = "files/世界书/设定/已传完未确认.txt";
    let orphan_zero = "files/世界书/设定/新建零字节.txt";
    let overwrite_trunc = "files/世界书/设定/覆写截断.txt";
    let deleted_trunc = "files/世界书/设定/已删截断.txt";

    a.write(&work_id, ok_ckpt, b"checkpointed-ok");
    a.write(&work_id, overwrite_trunc, b"overwrite-v1-original");
    a.write(&work_id, deleted_trunc, b"deleted-v1-original");
    a.sync().await;

    // 模拟下次同步在写入 pending.json 后、最终提交 manifest.json 前中断：
    // - ok_ckpt 已在 manifest.json 与 pending.json 一致（恢复期应跳过）
    // - ok_pending 远端字节完整但未入 manifest
    // - orphan_zero 新建文件远端留 0 字节残片（prev = None）
    // - overwrite_trunc 覆写文件远端被截断（prev = Some(...)，本地有 v2）
    // - deleted_trunc 既有文件本地已删但有基线，远端被截断（prev = Some(...)）
    let ok_pending_bytes = b"uploaded-pending-intact".to_vec();
    let orphan_bytes = b"orphan-local-complete".to_vec();
    let overwrite_v2_bytes = b"overwrite-v2-complete".to_vec();
    let deleted_v2_expected = b"deleted-v2-interrupted";

    a.write(&work_id, ok_pending, &ok_pending_bytes);
    a.write(&work_id, orphan_zero, &orphan_bytes);
    a.write(&work_id, overwrite_trunc, &overwrite_v2_bytes);
    fs::remove_file(
        storage::world_dir(a.path(), &work_id)
            .unwrap()
            .join(deleted_trunc),
    )
    .unwrap();

    // 将初始远端转化为历史 v1 散文件布局，完整复现 YG-FIX-WEBDAV-02 中断现场并在恢复后自动升级为 v2 压缩包
    let v2_manifest_now: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work_id}/manifest.json"))).unwrap();
    let mut manifest_now = serde_json::Map::new();
    {
        let mut st = dav.state.lock().unwrap();
        st.files
            .retain(|k, _| !k.starts_with(&format!("{prefix}/packs/")));
        st.dirs.insert(format!("{prefix}/files"));
        for (rel, entry) in v2_manifest_now.as_object().unwrap() {
            manifest_now.insert(
                rel.clone(),
                json!({
                    "plain_sha256": entry["plain_sha256"],
                    "encrypted": false,
                    "updated_at": entry["updated_at"],
                    "deleted": false,
                }),
            );
            if let Ok(local_bytes) = fs::read(a.0.join("worlds").join(&work_id).join(rel)) {
                let encoded = pct_encode_rel_path(rel);
                let full_path = format!("{prefix}/files/{encoded}");
                let mut cur = full_path.as_str();
                while let Some((parent, _)) = cur.rsplit_once('/') {
                    if parent.len() < prefix.len() {
                        break;
                    }
                    st.dirs.insert(parent.to_string());
                    cur = parent;
                }
                st.files.insert(full_path, local_bytes);
            }
        }
        st.files.insert(
            format!("{prefix}/manifest.json"),
            serde_json::to_vec(&Value::Object(manifest_now.clone())).unwrap(),
        );
    }
    let mut pending_entries = serde_json::Map::new();
    pending_entries.insert(ok_ckpt.into(), manifest_now[ok_ckpt].clone());
    pending_entries.insert(
        ok_pending.into(),
        json!({
            "plain_sha256": sha256_hex(&ok_pending_bytes),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );
    pending_entries.insert(
        orphan_zero.into(),
        json!({
            "plain_sha256": sha256_hex(&orphan_bytes),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );
    pending_entries.insert(
        overwrite_trunc.into(),
        json!({
            "plain_sha256": sha256_hex(&overwrite_v2_bytes),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );
    pending_entries.insert(
        deleted_trunc.into(),
        json!({
            "plain_sha256": sha256_hex(deleted_v2_expected),
            "encrypted": false,
            "updated_at": stamp,
            "deleted": false,
        }),
    );

    {
        let mut st = dav.state.lock().unwrap();
        st.files.insert(
            format!("{prefix}/pending.json"),
            serde_json::to_vec(&json!({ "entries": pending_entries })).unwrap(),
        );
        st.files.insert(
            format!("{prefix}/files/{}", pct_encode_rel_path(ok_pending)),
            ok_pending_bytes.clone(),
        );
        st.files.insert(
            format!("{prefix}/files/{}", pct_encode_rel_path(orphan_zero)),
            Vec::new(),
        );
        st.files.insert(
            format!("{prefix}/files/{}", pct_encode_rel_path(overwrite_trunc)),
            b"tru".to_vec(),
        );
        st.files.insert(
            format!("{prefix}/files/{}", pct_encode_rel_path(deleted_trunc)),
            b"x".to_vec(),
        );
    }

    dav.clear_requests();
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    sync::run_with_progress(a.path(), false, move |p| {
        sink.lock().unwrap().push(p);
    })
    .await
    .unwrap();

    let reqs = dav.requests();
    let count_method = |method: &str, rel: &str| {
        let suffix = format!("/files/{}", pct_encode_rel_path(rel));
        reqs.iter()
            .filter(|(m, p, _)| m == method && p.ends_with(&suffix))
            .count()
    };
    assert_eq!(count_method("GET", ok_ckpt), 0, "已 Checkpoint 项不得重拉");
    assert_eq!(count_method("PUT", ok_ckpt), 0, "已 Checkpoint 项不得重传");
    assert_eq!(
        count_method("GET", ok_pending),
        1,
        "已传妥未确认项仅校验 1 次"
    );
    assert_eq!(count_method("PUT", ok_pending), 0, "已传妥未确认项不得重传");
    assert_eq!(
        count_method("DELETE", orphan_zero),
        1,
        "0 字节孤儿残片应先 DELETE"
    );
    assert_eq!(
        count_method("PUT", orphan_zero),
        0,
        "0 字节孤儿残片删除后应由 v2 压缩包统一上传，不再写散文件"
    );
    assert_eq!(
        count_method("PUT", overwrite_trunc),
        1,
        "截断覆写项应原位重传修复"
    );
    assert_eq!(
        count_method("DELETE", deleted_trunc),
        1,
        "已删截断项应清理远端残片"
    );

    let recovery_progress: Vec<_> = events
        .lock()
        .unwrap()
        .iter()
        .filter(|p| p.phase == "work" && p.label.as_deref() == Some(title) && p.total == 4)
        .cloned()
        .collect();
    assert!(
        !recovery_progress.is_empty(),
        "恢复阶段应回调 total == 4 的进度"
    );
    let mut prev_completed = 0;
    for p in &recovery_progress {
        assert!(p.completed >= prev_completed);
        prev_completed = p.completed;
    }
    assert_eq!(prev_completed, 4);

    let healed_manifest: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work_id}/manifest.json"))).unwrap();
    assert_eq!(healed_manifest[deleted_trunc]["deleted"], json!(true));
    let orphan_pack = healed_manifest[orphan_zero]["pack"]
        .as_str()
        .expect("0 字节孤儿残片修复后应纳入 v2 pack");
    assert!(orphan_pack.starts_with("packs/"));
    assert_eq!(
        pack::decode_pack(&dav.get(&format!("works/{work_id}/{orphan_pack}")), |_| Ok(
            ()
        ))
        .unwrap()[orphan_zero],
        orphan_bytes
    );
    assert!(!dav
        .state
        .lock()
        .unwrap()
        .files
        .contains_key(&format!("{prefix}/pending.json")));
    assert!(dav
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .all(|k| !k.starts_with(&format!("{prefix}/files/"))));

    // 第二台设备完整同步一致
    b.sync().await;
    assert_eq!(b.read(&work_id, ok_ckpt), b"checkpointed-ok");
    assert_eq!(b.read(&work_id, ok_pending), ok_pending_bytes);
    assert_eq!(b.read(&work_id, orphan_zero), orphan_bytes);
    assert_eq!(b.read(&work_id, overwrite_trunc), overwrite_v2_bytes);
    assert!(!storage::world_dir(b.path(), &work_id)
        .unwrap()
        .join(deleted_trunc)
        .exists());

    // 第三台无本地副本且无基线的设备遇到已提交远端包损坏时仍须报 sync_remote_hash_mismatch
    let committed_pack = healed_manifest[overwrite_trunc]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let next_hash = sha256_hex(b"unreachable-v3");
    {
        let mut st = dav.state.lock().unwrap();
        st.files.insert(
            format!("{prefix}/pending.json"),
            serde_json::to_vec(&json!({
                "entries": {
                    overwrite_trunc: {
                        "plain_sha256": next_hash,
                        "encrypted": false,
                        "updated_at": "2026-12-30T02:00:00Z",
                        "deleted": false,
                        "pack": committed_pack,
                    }
                }
            }))
            .unwrap(),
        );
        st.files
            .insert(format!("{prefix}/{committed_pack}"), b"corrupt".to_vec());
    }
    assert_eq!(
        sync::run(c.path(), false).await.unwrap_err(),
        "sync_remote_hash_mismatch"
    );
}

#[tokio::test]
async fn legacy_v1_loose_files_migrate_to_compressed_packs_and_clean_up() {
    let dav = MockDav::start().await;
    let stamp = "2026-12-20T08:00:00Z";
    let plain_work = "legacy-plain-work";
    let enc_work = "legacy-enc-work";
    let cover_bytes: Vec<u8> = [0x89u8, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
        .into_iter()
        .chain((0u8..=255).cycle().take(1024))
        .collect();
    let origin_card = br#"{"name":"legacy-card"}"#.to_vec();
    let wb_a = "旧版世界书设定条目甲。".repeat(20).into_bytes();
    let wb_b = "旧版世界书设定条目乙。".repeat(20).into_bytes();
    let agent_doc = "# 全局规则\n来自 v1 散文件。\n".as_bytes().to_vec();
    let agent_skill = "---\nname: 旧技能\ndescription: v1 迁移。\n---\n"
        .as_bytes()
        .to_vec();
    let norm_doc = "---\n标题: 素笔\n---\n\n平淡克制。\n".as_bytes().to_vec();

    let make_work_meta = |id: &str, title: &str| {
        serde_json::to_vec_pretty(&WorldMeta {
            id: id.into(),
            title: title.into(),
            subtitle: String::new(),
            source_type: "sandbox".into(),
            cover_path: Some("cover.png".into()),
            created_at: stamp.into(),
            updated_at: stamp.into(),
            active_save_id: "main".into(),
            current_floor: 0,
            current_time: String::new(),
            current_location: String::new(),
            worldline: None,
            pending_growth_count: 0,
            has_origin_card: true,
            novel_chapter_count: 0,
        })
        .unwrap()
    };
    let make_save = || {
        serde_json::to_vec_pretty(&storage::SaveData {
            save_id: "main".into(),
            name: "主存档".into(),
            session: json!({ "saveId": "main" }),
            state: json!({}),
            floors: Vec::new(),
            chat_lines: Vec::new(),
            growth_inbox: Vec::new(),
            updated_at: stamp.into(),
        })
        .unwrap()
    };

    let seed_v1_work = |st: &mut ServerState, id: &str, title: &str, encrypted: bool| {
        let prefix = format!("/dav/%E4%BA%91/Yggdrasill/works/{id}");
        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill".into());
        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill/works".into());
        st.dirs.insert(prefix.clone());
        st.dirs.insert(format!("{prefix}/files"));
        let files = vec![
            ("meta.json", make_work_meta(id, title)),
            ("cover.png", cover_bytes.clone()),
            ("origin_card.json", origin_card.clone()),
            ("saves/main.json", make_save()),
            ("files/世界书/总览/甲.txt", wb_a.clone()),
            ("files/世界书/人物/乙.txt", wb_b.clone()),
        ];
        let mut manifest = serde_json::Map::new();
        for (rel, plain) in files {
            let remote_bytes = if encrypted {
                let aad = format!("{}:{id}/{rel}", crypto::WORK_FILE);
                serde_json::to_vec(&crypto::encrypt("fixture-passphrase", &aad, &plain).unwrap())
                    .unwrap()
            } else {
                plain.clone()
            };
            st.files.insert(
                format!("{prefix}/files/{}", pct_encode_rel_path(rel)),
                remote_bytes,
            );
            manifest.insert(
                rel.into(),
                json!({
                    "plain_sha256": sha256_hex(&plain),
                    "encrypted": encrypted,
                    "updated_at": stamp,
                    "deleted": false,
                }),
            );
        }
        st.files.insert(
            format!("{prefix}/manifest.json"),
            serde_json::to_vec(&Value::Object(manifest)).unwrap(),
        );
    };

    {
        let mut st = dav.state.lock().unwrap();
        seed_v1_work(&mut st, plain_work, "明文旧作", false);
        seed_v1_work(&mut st, enc_work, "密文旧作", true);
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/index.json".into(),
            serde_json::to_vec(&json!({
                plain_work: { "title": "明文旧作", "updated_at": stamp, "deleted": false },
                enc_work: { "title": "密文旧作", "updated_at": stamp, "deleted": false },
            }))
            .unwrap(),
        );

        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill/agent".into());
        st.dirs
            .insert("/dav/%E4%BA%91/Yggdrasill/agent/files".into());
        let mut agent_manifest = serde_json::Map::new();
        for (rel, plain) in [
            ("AGENTS.md", agent_doc.clone()),
            ("skills/my-skill/SKILL.md", agent_skill.clone()),
        ] {
            st.files.insert(
                format!(
                    "/dav/%E4%BA%91/Yggdrasill/agent/files/{}",
                    pct_encode_rel_path(rel)
                ),
                plain.clone(),
            );
            agent_manifest.insert(
                rel.into(),
                json!({
                    "plain_sha256": sha256_hex(&plain),
                    "encrypted": false,
                    "updated_at": stamp,
                    "deleted": false,
                }),
            );
        }
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/agent/manifest.json".into(),
            serde_json::to_vec(&Value::Object(agent_manifest)).unwrap(),
        );

        st.dirs.insert("/dav/%E4%BA%91/Yggdrasill/norms".into());
        st.dirs
            .insert("/dav/%E4%BA%91/Yggdrasill/norms/files".into());
        let norm_rel = "文风/素笔.md";
        let norm_aad = format!("{}:{norm_rel}", crypto::NORMS_FILE);
        let enc_norm = serde_json::to_vec(
            &crypto::encrypt("fixture-passphrase", &norm_aad, &norm_doc).unwrap(),
        )
        .unwrap();
        st.files.insert(
            format!(
                "/dav/%E4%BA%91/Yggdrasill/norms/files/{}",
                pct_encode_rel_path(norm_rel)
            ),
            enc_norm,
        );
        st.files.insert(
            "/dav/%E4%BA%91/Yggdrasill/norms/manifest.json".into(),
            serde_json::to_vec(&json!({
                norm_rel: {
                    "plain_sha256": sha256_hex(&norm_doc),
                    "encrypted": true,
                    "updated_at": stamp,
                    "deleted": false,
                }
            }))
            .unwrap(),
        );
    }

    // 1. 新设备首次拉取并自动迁移为 v2 分层压缩包，同时清空全部旧版 */files/* 散文件
    let a = dav.device();
    let b = dav.device();
    a.sync().await;
    for work_id in [plain_work, enc_work] {
        assert_eq!(a.read(work_id, "cover.png"), cover_bytes);
        assert_eq!(a.read(work_id, "origin_card.json"), origin_card);
        assert_eq!(a.read(work_id, "files/世界书/总览/甲.txt"), wb_a);
        assert_eq!(a.read(work_id, "files/世界书/人物/乙.txt"), wb_b);
        let manifest: Value =
            serde_json::from_slice(&dav.get(&format!("works/{work_id}/manifest.json"))).unwrap();
        assert!(manifest
            .as_object()
            .unwrap()
            .values()
            .all(|e| e["pack"].as_str().is_some_and(|p| p.starts_with("packs/"))));
        let cover_pack = manifest["cover.png"]["pack"].as_str().unwrap();
        if work_id == plain_work {
            assert_eq!(
                dav.get(&format!("works/{work_id}/{cover_pack}"))[8],
                PackCodec::Raw as u8
            );
        } else {
            assert!(manifest["cover.png"]["encrypted"].as_bool().unwrap());
        }
    }
    assert_eq!(fs::read(a.0.join("agent/AGENTS.md")).unwrap(), agent_doc);
    assert_eq!(
        fs::read(a.0.join("agent/skills/my-skill/SKILL.md")).unwrap(),
        agent_skill
    );
    assert_eq!(fs::read(a.0.join("norms/文风/素笔.md")).unwrap(), norm_doc);
    for manifest_path in ["agent/manifest.json", "norms/manifest.json"] {
        let m: Value = serde_json::from_slice(&dav.get(manifest_path)).unwrap();
        assert!(m
            .as_object()
            .unwrap()
            .values()
            .all(|e| e["pack"].as_str().is_some_and(|p| p.starts_with("packs/"))));
    }
    let leftover_v1: Vec<_> = dav
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .filter(|k| k.contains("/files/"))
        .cloned()
        .collect();
    assert!(
        leftover_v1.is_empty(),
        "迁移完成后不得残留任何旧版散文件：{leftover_v1:?}"
    );

    // 第二台设备从升级后的 v2 压缩包完整拉取一致
    b.sync().await;
    for work_id in [plain_work, enc_work] {
        assert_eq!(b.read(work_id, "cover.png"), cover_bytes);
        assert_eq!(b.read(work_id, "files/世界书/总览/甲.txt"), wb_a);
        assert_eq!(b.read(work_id, "files/世界书/人物/乙.txt"), wb_b);
    }
    assert_eq!(fs::read(b.0.join("agent/AGENTS.md")).unwrap(), agent_doc);
    assert_eq!(fs::read(b.0.join("norms/文风/素笔.md")).unwrap(), norm_doc);

    // 2. 原设备已有匹配 v1 哈希的本地文件与基线时，纯格式迁移不得虚增 uploaded/downloaded/deleted
    let dav2 = MockDav::start().await;
    let orig = dav2.device();
    let local_work = orig.work().id;
    orig.write(&local_work, "files/世界书/总览/甲.txt", &wb_a);
    orig.sync().await;
    // 将远端降级回 v1 散文件结构，模拟升级前已完成首次同步的既有云端
    let v2_manifest: Value =
        serde_json::from_slice(&dav2.get(&format!("works/{local_work}/manifest.json"))).unwrap();
    {
        let mut st = dav2.state.lock().unwrap();
        let prefix = format!("/dav/%E4%BA%91/Yggdrasill/works/{local_work}");
        st.files
            .retain(|k, _| !k.starts_with(&format!("{prefix}/packs/")));
        st.dirs.insert(format!("{prefix}/files"));
        let mut v1_manifest = serde_json::Map::new();
        for (rel, entry) in v2_manifest.as_object().unwrap() {
            let local_bytes = orig.read(&local_work, rel);
            st.files.insert(
                format!("{prefix}/files/{}", pct_encode_rel_path(rel)),
                local_bytes,
            );
            v1_manifest.insert(
                rel.clone(),
                json!({
                    "plain_sha256": entry["plain_sha256"],
                    "encrypted": false,
                    "updated_at": entry["updated_at"],
                    "deleted": false,
                }),
            );
        }
        st.files.insert(
            format!("{prefix}/manifest.json"),
            serde_json::to_vec(&Value::Object(v1_manifest)).unwrap(),
        );
    }
    let migrate_report = orig.sync().await;
    assert_eq!(
        (
            migrate_report.uploaded,
            migrate_report.downloaded,
            migrate_report.deleted
        ),
        (0, 0, 0),
        "纯 v1→v2 格式迁移不得虚增逻辑计数：{migrate_report:?}"
    );
    let upgraded_manifest: Value =
        serde_json::from_slice(&dav2.get(&format!("works/{local_work}/manifest.json"))).unwrap();
    assert!(upgraded_manifest
        .as_object()
        .unwrap()
        .values()
        .all(|e| e["pack"].as_str().is_some_and(|p| p.starts_with("packs/"))));
    assert!(dav2
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .all(|k| !k.contains(&format!("/works/{local_work}/files/"))));
}

#[tokio::test]
async fn large_worldbook_2000_files_packs_compactly_and_isolates_save_and_cover_updates() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = storage::create_sandbox_world(
        a.path(),
        "大型世界书测试".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap()
    .id;

    let mut plain_total = 0usize;
    let mut expected_files = Vec::with_capacity(2000);
    for i in 0..2000usize {
        let rel = format!(
            "files/世界书/domain-{}/subdir-{}/entry-{i:04}.txt",
            i % 10,
            i % 5
        );
        let body = format!(
            "词条编号：{i:04}\n所属卷目：卷{}\n通用背景：山川河岳、城池关隘、礼制风物与旧史纪年皆按统一体例编排。\n通用背景：商旅往来、赋税漕运、驿道里程、宗族谱系与典籍校勘亦保持前后一致。\n",
            i % 10
        )
        .repeat(4)
        .into_bytes();
        plain_total += body.len();
        a.write(&work, &rel, &body);
        expected_files.push((rel, body));
    }
    assert!(plain_total >= 1_500_000, "plain_total={plain_total}");

    // 128 KB 伪随机不可压缩封面（PNG 头），验证 cover 包采用 Raw 编码
    let mut cover = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    let mut seed: u64 = 0x9E37_79B9_7F4A_7C15;
    while cover.len() < 128 * 1024 {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        cover.extend_from_slice(&seed.to_le_bytes());
    }
    cover.truncate(128 * 1024);
    a.write(&work, "cover.png", &cover);

    // 1. 首次同步：高压缩率、cover Raw、总 PUT <= 10、0 次 /files/ 请求
    dav.clear_requests();
    let pushed = a.sync().await;
    assert!(pushed.uploaded >= 2002);
    let first_reqs = dav.requests();
    let put_count = first_reqs
        .iter()
        .filter(|(m, p, _)| m == "PUT" && p.contains(&format!("/works/{work}/")))
        .count();
    assert!(
        put_count <= 10,
        "首次同步 PUT 次数应 <= 10，实际 {put_count}"
    );
    assert!(first_reqs
        .iter()
        .all(|(_, p, _)| !p.contains(&format!("/works/{work}/files/"))));

    let manifest_v1: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let content_pack_v1 = manifest_v1[&expected_files[0].0]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let cover_pack = manifest_v1["cover.png"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    let save_pack_v1 = manifest_v1[SAVE]["pack"].as_str().unwrap().to_string();
    let meta_pack_v1 = manifest_v1["meta.json"]["pack"]
        .as_str()
        .unwrap()
        .to_string();

    let content_pack_bytes = dav.get(&format!("works/{work}/{content_pack_v1}"));
    assert_eq!(&content_pack_bytes[..8], pack::PACK_MAGIC);
    assert_eq!(content_pack_bytes[8], PackCodec::Deflate as u8);
    assert!(
        content_pack_bytes.len() * 10 < plain_total * 3,
        "content 包体积 {} 应小于明文总和 {} 的 30%",
        content_pack_bytes.len(),
        plain_total
    );
    let cover_pack_bytes = dav.get(&format!("works/{work}/{cover_pack}"));
    assert_eq!(&cover_pack_bytes[..8], pack::PACK_MAGIC);
    assert_eq!(cover_pack_bytes[8], PackCodec::Raw as u8);

    // 第二台设备一次拉取完整还原全部 2,000+ 文件
    b.sync().await;
    assert_eq!(b.read(&work, "cover.png"), cover);
    for (rel, body) in &expected_files {
        assert_eq!(b.read(&work, rel), *body);
    }

    // 2. 增量存档回合更新：仅修改 saves/main.json 与 meta.json，content/cover 包零 PUT/GET
    let dir = storage::world_dir(a.path(), &work).unwrap();
    let mut save = storage::read_save_data(&dir, "main").unwrap();
    save.name = "回合二".into();
    save.updated_at = "2026-12-30T12:00:00Z".into();
    save.floors.push(json!({ "floor": 1, "summary": "turn" }));
    if let Some(session) = save.session.as_object_mut() {
        session.insert("currentFloor".into(), json!(1));
    }
    storage::write_save_data(&dir, &save).unwrap();
    let mut meta = storage::read_world_meta(&dir).unwrap();
    storage::update_meta_from_save(&mut meta, &save);
    storage::write_world_meta(&dir, &meta).unwrap();

    dav.clear_requests();
    let inc_report = a.sync().await;
    assert_eq!(inc_report.uploaded, 2);
    let inc_reqs = dav.requests();
    assert!(inc_reqs
        .iter()
        .all(|(m, p, _)| !(matches!(m.as_str(), "PUT" | "GET")
            && (p.ends_with(&content_pack_v1) || p.ends_with(&cover_pack)))));
    let manifest_v2: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    let save_pack_v2 = manifest_v2[SAVE]["pack"].as_str().unwrap().to_string();
    let meta_pack_v2 = manifest_v2["meta.json"]["pack"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(save_pack_v2, save_pack_v1);
    assert_ne!(meta_pack_v2, meta_pack_v1);
    assert_eq!(
        manifest_v2["cover.png"]["pack"].as_str().unwrap(),
        cover_pack
    );
    assert_eq!(
        manifest_v2[&expected_files[0].0]["pack"].as_str().unwrap(),
        content_pack_v1
    );
    let server_files = dav.state.lock().unwrap().files.clone();
    assert!(!server_files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/{save_pack_v1}"
    )));
    assert!(!server_files.contains_key(&format!(
        "/dav/%E4%BA%91/Yggdrasill/works/{work}/{meta_pack_v1}"
    )));

    // 3. 整作删除：DELETE 请求 <= 8 即清空远端全部 .pack 并落盘单条 meta.json 墓碑
    storage::delete_world(a.path(), &work).unwrap();
    dav.clear_requests();
    a.sync().await;
    let delete_count = dav
        .requests()
        .into_iter()
        .filter(|(m, p, _)| m == "DELETE" && p.contains(&format!("/works/{work}/")))
        .count();
    assert!(
        delete_count <= 8,
        "整作删除 DELETE 请求应 <= 8，实际 {delete_count}"
    );
    assert!(dav
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .all(|k| !k.starts_with(&format!("/dav/%E4%BA%91/Yggdrasill/works/{work}/packs/"))));
    let tomb: Value =
        serde_json::from_slice(&dav.get(&format!("works/{work}/manifest.json"))).unwrap();
    assert_eq!(tomb.as_object().unwrap().len(), 1);
    assert_eq!(tomb["meta.json"]["deleted"], json!(true));
    assert!(tomb["meta.json"].get("pack").is_none());
}

#[tokio::test]
async fn endpoint_auto_scopes_to_yggdrasill_subdir_idempotently() {
    let dav = MockDav::start().await;
    let dev_root = dav.device();
    let dev_upper = dav.device();
    let dev_lower = dav.device();

    dev_upper.update_config(|cfg| {
        cfg.endpoint_url = format!("{}/Yggdrasill", dav.endpoint);
    });
    dev_lower.update_config(|cfg| {
        cfg.endpoint_url = format!("{}/yggdrasill/", dav.endpoint);
    });

    let work = dev_root.work();
    dev_root.sync().await;

    // 1. 三台设备分别配置父路径、/Yggdrasill、/yggdrasill/，均严格共享同一 /dav/%E4%BA%91/Yggdrasill/ 且无双重嵌套
    let all_keys: Vec<String> = {
        let st = dav.state.lock().unwrap();
        st.files.keys().chain(st.dirs.iter()).cloned().collect()
    };
    assert!(all_keys
        .iter()
        .all(|k| !k.contains("Yggdrasill/Yggdrasill")));
    assert!(all_keys.iter().all(|k| !k.contains("yggdrasill")));
    assert!(dav
        .state
        .lock()
        .unwrap()
        .files
        .contains_key("/dav/%E4%BA%91/Yggdrasill/index.json"));

    dev_upper.sync().await;
    assert_eq!(dev_upper.read(&work.id, CHAPTER), b"first draft");

    dev_lower.sync().await;
    assert_eq!(dev_lower.read(&work.id, CHAPTER), b"first draft");
    dev_lower.write(&work.id, CHAPTER, b"from-lower-endpoint");
    dev_lower.sync().await;

    dev_upper.sync().await;
    assert_eq!(dev_upper.read(&work.id, CHAPTER), b"from-lower-endpoint");

    // 2. 模拟旧版 raw_scope 的本地 webdav_sync_state.json：升级后匹配 raw_scope 并零假冲突平滑迁移至 canonical_scope
    let state_path = dev_root.0.join("webdav_sync_state.json");
    let mut state: Value = serde_json::from_slice(&fs::read(&state_path).unwrap()).unwrap();
    let raw_scope = sha256_hex(format!("{}\nfixture-user", dav.endpoint).as_bytes());
    let canonical_scope =
        sha256_hex(format!("{}/Yggdrasill\nfixture-user", dav.endpoint).as_bytes());
    state["scope"] = json!(raw_scope);
    state.as_object_mut().unwrap().remove("legacy_root_cleaned");
    fs::write(&state_path, serde_json::to_vec(&state).unwrap()).unwrap();

    let report = dev_root.sync().await;
    assert!(
        report.conflicts.is_empty(),
        "旧 raw_scope 平滑升级不得产生假冲突：{:?}",
        report.conflicts
    );
    assert_eq!(dev_root.read(&work.id, CHAPTER), b"from-lower-endpoint");

    let upgraded: Value = serde_json::from_slice(&fs::read(&state_path).unwrap()).unwrap();
    assert_eq!(upgraded["scope"], json!(canonical_scope));
    assert_eq!(upgraded["legacy_root_cleaned"], json!(true));

    let st = dav.state.lock().unwrap();
    assert!(st
        .files
        .keys()
        .chain(st.dirs.iter())
        .all(|k| !k.contains("Yggdrasill/Yggdrasill") && !k.contains("yggdrasill")));
}

#[tokio::test]
async fn legacy_root_spilled_artifacts_migrate_to_yggdrasill_subdir_preserving_user_files() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let stamp = "2026-12-28T09:00:00Z";

    // 本地已有作品（将在迁移后直接由并行 WorkSync 从本机打包上传至 /Yggdrasill/）
    let local_work = storage::create_sandbox_world(
        a.path(),
        "本地书目".into(),
        String::new(),
        String::new(),
        String::new(),
    )
    .unwrap();
    let local_chapter = "files/小说/本地章节.md";
    a.write(&local_work.id, local_chapter, b"local-canonical-text");

    // 远端独有旧作（v1 散文件布局，只存在于旧父根目录）
    let remote_only_id = "remote-only-legacy";
    let remote_chapter = "files/小说/远端独有.md";
    let remote_chapter_bytes = b"remote-only-chapter-body".to_vec();
    let remote_meta_bytes = serde_json::to_vec_pretty(&WorldMeta {
        id: remote_only_id.into(),
        title: "远端旧书".into(),
        subtitle: String::new(),
        source_type: "sandbox".into(),
        cover_path: None,
        created_at: stamp.into(),
        updated_at: stamp.into(),
        active_save_id: "main".into(),
        current_floor: 0,
        current_time: String::new(),
        current_location: String::new(),
        worldline: None,
        pending_growth_count: 0,
        has_origin_card: false,
        novel_chapter_count: 1,
    })
    .unwrap();
    let remote_save_bytes = serde_json::to_vec_pretty(&storage::SaveData {
        save_id: "main".into(),
        name: "主存档".into(),
        session: json!({ "saveId": "main" }),
        state: json!({}),
        floors: Vec::new(),
        chat_lines: Vec::new(),
        growth_inbox: Vec::new(),
        updated_at: stamp.into(),
    })
    .unwrap();

    // 旧 settings.enc.json（仅包含暗色主题与密钥）
    let mut legacy_settings = AppSettings {
        theme_mode: "dark".into(),
        ..AppSettings::default()
    };
    legacy_settings.primary_model.api_key = "legacy-api-key".into();
    let mut legacy_portable = serde_json::to_value(&legacy_settings).unwrap();
    legacy_portable
        .as_object_mut()
        .unwrap()
        .remove("recent_local_projects");
    let legacy_settings_plain = serde_json::to_vec(&legacy_portable).unwrap();
    let legacy_settings_doc = serde_json::to_vec(&json!({
        "updated_at": stamp,
        "plain_sha256": sha256_hex(&legacy_settings_plain),
        "envelope": crypto::encrypt("fixture-passphrase", crypto::SETTINGS, &legacy_settings_plain).unwrap(),
    }))
    .unwrap();

    let agent_doc = b"# legacy global rule\n".to_vec();
    let norm_doc = "---\n标题: 古风\n---\n\n素雅。\n".as_bytes().to_vec();
    let backup_zip = b"PK\x03\x04legacy-backup-zip-payload".to_vec();
    let user_note = b"# My personal notes\nDo not touch.\n".to_vec();
    let user_photo = b"\xFF\xD8\xFF\xE0personal-photo-bytes".to_vec();

    {
        let mut st = dav.state.lock().unwrap();
        let root = "/dav/%E4%BA%91";
        st.dirs.insert(format!("{root}/works"));
        st.dirs.insert(format!("{root}/works/{remote_only_id}"));
        st.dirs
            .insert(format!("{root}/works/{remote_only_id}/files"));
        st.dirs.insert(format!(
            "{root}/works/{remote_only_id}/files/%E5%B0%8F%E8%AF%B4"
        ));
        st.dirs.insert(format!("{root}/works/{}", local_work.id));
        st.dirs
            .insert(format!("{root}/works/{}/files", local_work.id));
        st.dirs.insert(format!("{root}/agent"));
        st.dirs.insert(format!("{root}/agent/files"));
        st.dirs.insert(format!("{root}/norms"));
        st.dirs.insert(format!("{root}/norms/files"));
        st.dirs
            .insert(format!("{root}/norms/files/%E6%96%87%E9%A3%8E"));
        st.dirs.insert(format!("{root}/backups"));
        st.dirs.insert(format!("{root}/ygg-sync-lock"));
        // 非 Yggdrasill 个人文件与目录
        st.dirs.insert(format!("{root}/Documents"));
        st.files
            .insert(format!("{root}/Documents/notes.md"), user_note.clone());
        st.files
            .insert(format!("{root}/photo.jpg"), user_photo.clone());

        st.files
            .insert(format!("{root}/settings.enc.json"), legacy_settings_doc);
        st.files
            .insert(format!("{root}/backups/archive.zip"), backup_zip.clone());
        st.files.insert(
            format!("{root}/ygg-sync-lock/lock.json"),
            serde_json::to_vec(&json!({
                "owner": "stale-owner",
                "acquired_at_ms": 1,
                "ttl_secs": 600
            }))
            .unwrap(),
        );

        let mut remote_manifest = serde_json::Map::new();
        for (rel, bytes) in [
            ("meta.json", remote_meta_bytes),
            ("saves/main.json", remote_save_bytes),
            (remote_chapter, remote_chapter_bytes.clone()),
        ] {
            st.files.insert(
                format!(
                    "{root}/works/{remote_only_id}/files/{}",
                    pct_encode_rel_path(rel)
                ),
                bytes.clone(),
            );
            remote_manifest.insert(
                rel.into(),
                json!({
                    "plain_sha256": sha256_hex(&bytes),
                    "encrypted": false,
                    "updated_at": stamp,
                    "deleted": false,
                }),
            );
        }
        st.files.insert(
            format!("{root}/works/{remote_only_id}/manifest.json"),
            serde_json::to_vec(&Value::Object(remote_manifest)).unwrap(),
        );

        // 本地已有作品在父根目录留有旧散文件（迁移阶段不复制旧文件，清理阶段精准移除）
        let old_local_blob = b"stale-parent-copy".to_vec();
        st.files.insert(
            format!(
                "{root}/works/{}/files/{}",
                local_work.id,
                pct_encode_rel_path(local_chapter)
            ),
            old_local_blob.clone(),
        );
        st.files.insert(
            format!("{root}/works/{}/manifest.json", local_work.id),
            serde_json::to_vec(&json!({
                local_chapter: {
                    "plain_sha256": sha256_hex(&old_local_blob),
                    "encrypted": false,
                    "updated_at": stamp,
                    "deleted": false,
                }
            }))
            .unwrap(),
        );

        st.files.insert(
            format!("{root}/index.json"),
            serde_json::to_vec(&json!({
                remote_only_id: { "title": "远端旧书", "updated_at": stamp, "deleted": false },
                local_work.id.clone(): { "title": "本地书目", "updated_at": stamp, "deleted": false },
            }))
            .unwrap(),
        );

        st.files
            .insert(format!("{root}/agent/files/AGENTS.md"), agent_doc.clone());
        st.files.insert(
            format!("{root}/agent/manifest.json"),
            serde_json::to_vec(&json!({
                "AGENTS.md": {
                    "plain_sha256": sha256_hex(&agent_doc),
                    "encrypted": false,
                    "updated_at": stamp,
                    "deleted": false,
                }
            }))
            .unwrap(),
        );

        let norm_rel = "文风/素笔.md";
        st.files.insert(
            format!("{root}/norms/files/{}", pct_encode_rel_path(norm_rel)),
            norm_doc.clone(),
        );
        st.files.insert(
            format!("{root}/norms/manifest.json"),
            serde_json::to_vec(&json!({
                norm_rel: {
                    "plain_sha256": sha256_hex(&norm_doc),
                    "encrypted": false,
                    "updated_at": stamp,
                    "deleted": false,
                }
            }))
            .unwrap(),
        );
    }

    // 首次同步前 list_backups 应透明回退看到旧根目录备份
    let pre_backups = sync::list_backups(a.path()).await.unwrap();
    assert_eq!(pre_backups.len(), 1);
    assert_eq!(pre_backups[0].name, "archive.zip");

    // 首次同步：完成迁移、并行上传本地作品、并精确清理父根目录旧 Yggdrasill 残留
    a.sync().await;

    assert_eq!(a.read(remote_only_id, remote_chapter), remote_chapter_bytes);
    assert_eq!(
        a.read(&local_work.id, local_chapter),
        b"local-canonical-text"
    );
    assert_eq!(fs::read(a.0.join("agent/AGENTS.md")).unwrap(), agent_doc);
    assert_eq!(fs::read(a.0.join("norms/文风/素笔.md")).unwrap(), norm_doc);
    let merged_settings = storage::load_settings(a.path()).unwrap();
    assert_eq!(merged_settings.theme_mode, "dark");
    assert_eq!(merged_settings.primary_model.api_key, "legacy-api-key");

    // 验证全部迁移至 /dav/%E4%BA%91/Yggdrasill/ 且父目录只剩两份个人文件
    {
        let st = dav.state.lock().unwrap();
        assert_eq!(st.files["/dav/%E4%BA%91/Documents/notes.md"], user_note);
        assert_eq!(st.files["/dav/%E4%BA%91/photo.jpg"], user_photo);
        assert_eq!(
            st.files["/dav/%E4%BA%91/Yggdrasill/backups/archive.zip"],
            backup_zip
        );
        assert!(st
            .files
            .contains_key("/dav/%E4%BA%91/Yggdrasill/settings.enc.json"));
        assert!(st
            .files
            .contains_key("/dav/%E4%BA%91/Yggdrasill/index.json"));
        assert!(st.files.contains_key(&format!(
            "/dav/%E4%BA%91/Yggdrasill/works/{remote_only_id}/manifest.json"
        )));
        assert!(st.files.contains_key(&format!(
            "/dav/%E4%BA%91/Yggdrasill/works/{}/manifest.json",
            local_work.id
        )));
        assert!(st
            .files
            .contains_key("/dav/%E4%BA%91/Yggdrasill/agent/manifest.json"));
        assert!(st
            .files
            .contains_key("/dav/%E4%BA%91/Yggdrasill/norms/manifest.json"));

        let outside_files: BTreeSet<String> = st
            .files
            .keys()
            .filter(|k| !k.starts_with("/dav/%E4%BA%91/Yggdrasill/"))
            .cloned()
            .collect();
        assert_eq!(
            outside_files,
            BTreeSet::from([
                "/dav/%E4%BA%91/Documents/notes.md".to_string(),
                "/dav/%E4%BA%91/photo.jpg".to_string(),
            ]),
            "父根目录除个人文件外不得残留任何 Yggdrasill 文件：{outside_files:?}"
        );
        assert!(!st.dirs.contains("/dav/%E4%BA%91/works"));
        assert!(!st.dirs.contains("/dav/%E4%BA%91/agent"));
        assert!(!st.dirs.contains("/dav/%E4%BA%91/norms"));
        assert!(!st.dirs.contains("/dav/%E4%BA%91/backups"));
        assert!(!st.dirs.contains("/dav/%E4%BA%91/ygg-sync-lock"));
    }

    // 第二次同步对 /dav/%E4%BA%91/Yggdrasill 之外发起 0 次 HTTP 请求
    dav.clear_requests();
    a.sync().await;
    let outside_reqs: Vec<_> = dav
        .requests()
        .into_iter()
        .filter(|(_, p, _)| !p.starts_with("/dav/%E4%BA%91/Yggdrasill"))
        .collect();
    assert!(
        outside_reqs.is_empty(),
        "清理完成后二次同步不得再请求父根目录：{outside_reqs:?}"
    );
}

#[tokio::test]
async fn multiple_works_sync_in_parallel_with_batched_index_and_monotonic_progress() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();

    let mut work_ids = Vec::new();
    for i in 0..8 {
        let meta = storage::create_sandbox_world(
            a.path(),
            format!("并行书目-{i}"),
            String::new(),
            String::new(),
            String::new(),
        )
        .unwrap();
        a.write(
            &meta.id,
            &format!("files/小说/ch-{i}.md"),
            format!("content-{i}").as_bytes(),
        );
        work_ids.push(meta.id);
    }

    {
        let mut st = dav.state.lock().unwrap();
        st.delay_files_ms = 35;
        st.max_inflight = 0;
        st.inflight = 0;
    }
    dav.clear_requests();

    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    sync::run_with_progress(a.path(), false, move |p| {
        sink.lock().unwrap().push(p);
    })
    .await
    .unwrap();

    let max_inflight = dav.state.lock().unwrap().max_inflight;
    assert!(
        max_inflight >= 3,
        "8 部作品并行同步并发度应 >= 3，实际 max_inflight={max_inflight}"
    );

    let index_puts = dav
        .requests()
        .into_iter()
        .filter(|(m, p, _)| m == "PUT" && p == "/dav/%E4%BA%91/Yggdrasill/index.json")
        .count();
    assert!(
        index_puts <= 2,
        "批量合并后 PUT index.json 次数应 <= 2，实际 {index_puts}"
    );

    let recorded = events.lock().unwrap().clone();
    let work_events: Vec<_> = recorded
        .iter()
        .filter(|p| (p.phase == "work" || p.phase == "works_parallel") && p.total == 8)
        .cloned()
        .collect();
    assert!(!work_events.is_empty(), "应回调 total == 8 的并行作品进度");
    let mut prev_completed = 0u32;
    for ev in &work_events {
        assert!(
            ev.completed >= prev_completed,
            "并行进度 completed 不得回跳：{prev_completed} -> {}",
            ev.completed
        );
        prev_completed = ev.completed;
    }
    assert_eq!(prev_completed, 8);
    assert!(
        work_events.iter().any(|ev| {
            ev.phase == "works_parallel"
                && ev
                    .label
                    .as_deref()
                    .and_then(|s| s.lines().next())
                    .and_then(|n| n.parse::<usize>().ok())
                    .is_some_and(|n| n >= 2)
        }),
        "应至少观测到一次 phase == works_parallel 且在途数 >= 2 的事件：{work_events:?}"
    );

    // 第二台设备并行拉取后 8 部作品全部一致
    b.sync().await;
    for (i, id) in work_ids.iter().enumerate() {
        assert_eq!(
            b.read(id, &format!("files/小说/ch-{i}.md")),
            format!("content-{i}").as_bytes()
        );
    }
}
