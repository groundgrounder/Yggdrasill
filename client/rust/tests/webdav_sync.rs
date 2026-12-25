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
    api::agent as agent_api,
    storage::{self, AppSettings, RecentLocalProject, WorldMeta},
    sync::{
        self,
        config::{self, WebDavConfig},
        crypto,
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
        "/dav/%E4%BA%91/settings.enc.json".into(),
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
    let remote_agents = dav.get("agent/files/AGENTS.md");
    assert_eq!(
        String::from_utf8_lossy(&remote_agents),
        "# 全局规则\n叙事保持克制，禁用现代网络用语。\n"
    );
    {
        let files = dav.state.lock().unwrap().files.clone();
        assert!(!files.keys().any(|k| k.contains(".DS_Store")));
        assert!(!files.keys().any(|k| k.contains("bin.png")));
        assert!(!files.keys().any(|k| k.contains("ygg-evil")));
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

    // 3. 切换加密模式：云端 agent/files/** 改写为 ygg-enc-v1 密文，另一端透明解密
    a.update_config(|cfg| cfg.encrypt_works = true);
    a.sync().await;
    let enc_agents = dav.get("agent/files/AGENTS.md");
    let enc_skill = dav.get("agent/files/skills/my-rhythm/SKILL.md");
    assert!(!String::from_utf8_lossy(&enc_agents).contains("叙事保持克制"));
    assert!(!String::from_utf8_lossy(&enc_skill).contains("节奏控制"));
    let enc_json: Value = serde_json::from_slice(&enc_agents).unwrap();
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

    // 切回明文模式，云端重写回明文
    a.update_config(|cfg| cfg.encrypt_works = false);
    a.sync().await;
    assert_eq!(
        String::from_utf8_lossy(&dav.get("agent/files/AGENTS.md")),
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
        "/dav/%E4%BA%91/settings.enc.json".into(),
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
        "/dav/%E4%BA%91/settings.enc.json".into(),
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

    // 2. 切换加密模式：云端存储 ygg-enc-v1 密文，B 端透明解密同步增量更新
    a.update_config(|cfg| cfg.encrypt_works = true);
    a.write(&work, "files/地图/world.svg", svg_v2);
    a.write(&work, "files/地图/terrain.png", png_v2);
    a.sync().await;
    let enc_svg = dav.get(&format!(
        "works/{work}/files/files/%E5%9C%B0%E5%9B%BE/world.svg"
    ));
    let enc_png = dav.get(&format!(
        "works/{work}/files/files/%E5%9C%B0%E5%9B%BE/terrain.png"
    ));
    let enc_svg_json: Value = serde_json::from_slice(&enc_svg).unwrap();
    let enc_png_json: Value = serde_json::from_slice(&enc_png).unwrap();
    assert_eq!(enc_svg_json["format"], "ygg-enc-v1");
    assert_eq!(enc_png_json["format"], "ygg-enc-v1");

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
    // 验证云端全局预设已使用 AES-256-GCM 封装
    let remote_enc = dav.get("norms/files/%E6%96%87%E9%A3%8E/%E5%86%B7%E7%99%BD.md");
    let enc_json: Value = serde_json::from_slice(&remote_enc).unwrap();
    assert_eq!(enc_json["format"], "ygg-enc-v1");
    assert_eq!(enc_json["kdf"], "pbkdf2-sha256");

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
