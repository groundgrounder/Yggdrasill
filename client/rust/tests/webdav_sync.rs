use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    task::JoinHandle,
};
use ygg_rust_core::{
    storage::{self, AppSettings, RecentLocalProject, WorldMeta},
    sync::{
        self,
        config::{self, WebDavConfig},
    },
    workspace,
};

const CHAPTER: &str = "files/小说/001-涿县 榜文 #1.md";
const WORLD_FILE: &str = "files/世界书/世界概况/世界概况.txt";
const SAVE: &str = "saves/main.json";
const REMOTE_CHAPTER: &str =
    "files/%E5%B0%8F%E8%AF%B4/001-%E6%B6%BF%E5%8E%BF%20%E6%A6%9C%E6%96%87%20%231.md";

#[derive(Default)]
struct ServerState {
    dirs: BTreeSet<String>,
    files: BTreeMap<String, Vec<u8>>,
    requests: Vec<(String, String, Option<String>)>,
    fail_next_manifest: bool,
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
        self.state.lock().unwrap().files[&format!("/dav/%E4%BA%91/{path}")].clone()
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
        sync::run(self.path()).await.unwrap()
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
                "PUT" if state.fail_next_manifest && path.ends_with("/manifest.json") => {
                    state.fail_next_manifest = false;
                    "503 Service Unavailable"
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
        sync::run(b.path()).await.unwrap_err(),
        "sync_authentication_failed"
    );
    b.update_config(|cfg| cfg.passphrase.clear());
    dav.clear_requests();
    assert_eq!(
        sync::run(b.path()).await.unwrap_err(),
        "sync_passphrase_required"
    );
    assert!(dav.requests().is_empty());
    b.update_config(|cfg| cfg.passphrase = "fixture-passphrase".into());
    let mut broken = parsed;
    broken["envelope"]["ciphertext"] = json!("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    dav.state.lock().unwrap().files.insert(
        "/dav/%E4%BA%91/settings.enc.json".into(),
        serde_json::to_vec(&broken).unwrap(),
    );
    assert_eq!(
        sync::run(b.path()).await.unwrap_err(),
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
    dav.clear_requests();
    b.write(&work, CHAPTER, b"second draft");
    let pushed = b.sync().await;
    let pulled = a.sync().await;
    assert_eq!((pushed.uploaded, pulled.downloaded), (1, 1));
    assert_eq!(a.read(&work, CHAPTER), b"second draft");
    let requests = dav.requests();
    let transfers: Vec<_> = requests
        .iter()
        .filter(|(method, path, _)| {
            matches!(method.as_str(), "GET" | "PUT") && path.contains("/files/")
        })
        .collect();
    assert_eq!(transfers.len(), 2);
    assert!(transfers
        .iter()
        .all(|(_, path, _)| path.ends_with(REMOTE_CHAPTER)));
    assert!(requests.iter().all(|(method, _, _)| method != "PROPFIND"));
}

#[tokio::test]
async fn works_encryption_roundtrip_and_explicit_rewrite() {
    let dav = MockDav::start().await;
    let a = dav.device();
    let b = dav.device();
    let work = a.work().id;
    let path = format!("works/{work}/files/{REMOTE_CHAPTER}");
    a.sync().await;
    assert_eq!(dav.get(&path), b"first draft");
    a.update_config(|cfg| cfg.encrypt_works = true);
    a.sync().await;
    let encrypted = dav.get(&path);
    assert!(!String::from_utf8_lossy(&encrypted).contains("first draft"));
    b.sync().await;
    assert_eq!(b.read(&work, CHAPTER), b"first draft");
    assert_eq!(dav.get(&path), encrypted);
    a.update_config(|cfg| cfg.encrypt_works = false);
    a.sync().await;
    assert_eq!(dav.get(&path), b"first draft");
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
        a.read(&world.id, WORLD_FILE),
        fs::read(project.0.join("世界书/世界概况/世界概况.txt")).unwrap()
    );
    assert_eq!(storage::list_saves(a.path(), &world.id).unwrap().len(), 1);
    assert_eq!(fs::read(project.0.join("小说/章节.md")).unwrap(), before);
    assert!(!project.0.join("meta.json").exists());
    dav.state.lock().unwrap().fail_next_manifest = true;
    assert_eq!(
        sync::run(a.path()).await.unwrap_err(),
        "sync_webdav_http:503"
    );
    b.sync().await;
    assert_eq!(b.read(&world.id, "files/小说/章节.md"), before);
    assert_eq!(a.sync().await.uploaded, 0);
}
