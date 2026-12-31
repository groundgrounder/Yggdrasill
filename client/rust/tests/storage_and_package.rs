use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as B64_STD;
use base64::Engine;
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use ygg_rust_core::engine;
use ygg_rust_core::llm::{
    stream_chat_completion, test_connection, LlmMessage, LlmResponseMode, LlmStreamEventKind,
    LlmStreamRequest,
};
use ygg_rust_core::package;
use ygg_rust_core::storage;

const EXPECTED_PROGRAM_FINGERPRINT: &str =
    "a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960";

fn client_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("无法定位 client 目录")
        .to_path_buf()
}

fn temp_test_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "ygg-client-test-{label}-{}-{}",
        std::process::id(),
        storage::generate_id("t")
    ));
    fs::create_dir_all(&dir).expect("创建临时测试目录失败");
    dir
}

fn assert_cli_worldbook_is_clean(worldbook: &Path) {
    let client_dir = client_root();
    let repo_root = client_dir.parent().expect("无法定位仓库根目录");
    assert!(
        repo_root.join("node_modules").is_dir(),
        "真实 CLI 交叉断言需要先在仓库根目录执行 npm ci"
    );
    let output = Command::new("node")
        .current_dir(repo_root)
        .args(["cli/ygg.mjs", "check"])
        .arg(worldbook)
        .arg("--json")
        .output()
        .expect("启动真实 ygg check CLI 失败");
    assert!(
        output.status.success(),
        "真实 ygg check 应退出 0：{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let result: Value = serde_json::from_slice(&output.stdout).expect("解析 ygg check JSON 失败");
    assert_eq!(result["errors"], json!([]), "真实 ygg check 不应有错误");
}

struct TempGuard(PathBuf);
impl Drop for TempGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

async fn read_http_request_body(socket: &mut tokio::net::TcpStream) -> String {
    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let header_end;
    loop {
        let n = socket.read(&mut buf).await.unwrap();
        if n == 0 {
            return String::new();
        }
        raw.extend_from_slice(&buf[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
    }
    let headers_str = String::from_utf8_lossy(&raw[..header_end]);
    let content_length: usize = headers_str
        .lines()
        .find_map(|line| {
            let (k, v) = line.split_once(':')?;
            if k.eq_ignore_ascii_case("content-length") {
                v.trim().parse().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);

    while raw.len() < header_end + content_length {
        let n = socket.read(&mut buf).await.unwrap();
        if n == 0 {
            break;
        }
        raw.extend_from_slice(&buf[..n]);
    }
    String::from_utf8_lossy(&raw[header_end..header_end + content_length]).to_string()
}

#[test]
fn test_default_output_limit_and_legacy_settings() {
    let defaults = storage::AppSettings::default();
    assert_eq!(defaults.primary_model.max_tokens, None);
    assert_eq!(defaults.bookkeeper_model.max_tokens, None);

    let mut legacy = serde_json::to_value(defaults).unwrap();
    legacy["primary_model"]["max_tokens"] = json!(4096);
    legacy["bookkeeper_model"]["max_tokens"] = json!(1536);
    let restored: storage::AppSettings = serde_json::from_value(legacy).unwrap();
    assert_eq!(restored.primary_model.max_tokens, Some(4096));
    assert_eq!(restored.bookkeeper_model.max_tokens, Some(1536));
}

#[tokio::test]
async fn test_unset_output_limit_is_omitted_from_chat_request() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        for limit in [None, Some(4096)] {
            let (mut socket, _) = listener.accept().await.unwrap();
            let body = read_http_request_body(&mut socket).await;
            let body: Value = serde_json::from_str(&body).unwrap();
            assert_eq!(
                body.get("max_tokens"),
                limit.map(|value| json!(value)).as_ref()
            );
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: [DONE]\n\n")
                .await
                .unwrap();
        }
    });
    for (attempt, max_tokens) in [None, Some(4096)].into_iter().enumerate() {
        let mut done = false;
        stream_chat_completion(
            LlmStreamRequest {
                request_id: format!("output-limit-{attempt}"),
                endpoint_url: format!("http://{addr}/v1"),
                api_key: String::new(),
                model: "test-model".to_string(),
                messages: vec![LlmMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                }],
                temperature: None,
                max_tokens,
                reasoning_effort: None,
                response_mode: LlmResponseMode::Text,
                json_schema_name: None,
                json_schema_json: None,
                extra_headers: vec![],
            },
            |event| {
                done |= event.kind == LlmStreamEventKind::Done;
                Ok(())
            },
        )
        .await
        .unwrap();
        assert!(done);
    }
    server.await.unwrap();
}

#[test]
fn test_bundled_sanguo_init_and_world_graph() {
    let tmp = TempGuard(temp_test_dir("sanguo"));
    let app_dir = tmp.0.to_string_lossy().to_string();

    let sanguo_zip_path = client_root().join("assets/bundled/sanguo.generated.zip");
    let zip_bytes = fs::read(&sanguo_zip_path)
        .unwrap_or_else(|e| panic!("未找到随包三国资产 {}：{e}", sanguo_zip_path.display()));

    let worlds =
        storage::init_workspace(&app_dir, Some(&zip_bytes)).expect("首次初始化随包三国演义失败");
    assert_eq!(worlds.len(), 1);
    let sanguo = &worlds[0];
    assert_eq!(sanguo.source_type, "bundled");
    assert!(sanguo.title.contains("三国演义"));
    assert_eq!(sanguo.current_floor, 0);
    assert!(sanguo.current_time.contains("中平"));

    // 只读世界图谱查询
    let graph_raw =
        storage::inspect_world_graph(&app_dir, &sanguo.id).expect("查询三国世界图谱失败");
    let graph: Value = serde_json::from_str(&graph_raw).unwrap();
    assert_eq!(graph["ok"].as_bool(), Some(true));
    let events = graph["events"].as_array().expect("缺少 events");
    let characters = graph["characters"].as_array().expect("缺少 characters");
    let locations = graph["locations"].as_array().expect("缺少 locations");
    assert!(events.len() >= 10, "三国演义应含多个历史事件");
    assert!(characters.len() >= 10, "三国演义应含多个角色组");
    assert!(locations.len() >= 10, "三国演义应含多个地点");
    assert!(
        graph["stateSnapshot"]["presentIds"]
            .as_array()
            .is_some_and(|a| a.iter().any(|v| v.as_str() == Some("刘备"))),
        "开局在场角色应包含刘备"
    );
}

#[test]
fn test_zip_world_roundtrip_with_novel_passthrough_and_zip_slip_blocking() {
    let tmp = TempGuard(temp_test_dir("zip-roundtrip"));
    let app_dir = tmp.0.to_string_lossy().to_string();

    let world = storage::create_sandbox_world(
        &app_dir,
        "雾港纪行".to_string(),
        "海雾笼罩的群岛商港。".to_string(),
        "林墨".to_string(),
        "钟声在码头响起。".to_string(),
    )
    .expect("创建沙盒世界失败");

    // 写入波次 3 预留的 `小说/` 目录文件，验证 .zip 往返无损透传
    let novel_file = tmp
        .0
        .join("worlds")
        .join(&world.id)
        .join("files/小说/第一章-潮汐.md");
    fs::create_dir_all(novel_file.parent().unwrap()).unwrap();
    fs::write(&novel_file, "# 第一章 潮汐\n\n灯塔在雾中亮起。\n").unwrap();

    let exported_zip = tmp.0.join("export-wugang.zip");
    let export_res =
        package::export_world_zip(&app_dir, &world.id, exported_zip.to_string_lossy().as_ref())
            .expect("导出 .zip 世界包失败");
    assert!(export_res.bytes > 200);

    // 重新导入到另一个隔离目录
    let tmp2 = TempGuard(temp_test_dir("zip-reimport"));
    let app_dir2 = tmp2.0.to_string_lossy().to_string();
    let imported =
        package::import_world_zip_file(&app_dir2, exported_zip.to_string_lossy().as_ref())
            .expect("导入 .zip 世界包失败");
    assert_eq!(imported.title, "雾港纪行");
    assert_eq!(imported.source_type, "imported_zip");

    let imported_novel = tmp2
        .0
        .join("worlds")
        .join(&imported.id)
        .join("files/小说/第一章-潮汐.md");
    let novel_text = fs::read_to_string(&imported_novel).expect("导入后应无损保留 小说/ 目录文件");
    assert!(novel_text.contains("灯塔在雾中亮起。"));
    let imported_files = tmp2.0.join("worlds").join(&imported.id).join("files");
    for root in ["characters", "history", "settings"] {
        assert!(imported_files.join("worldbook").join(root).is_dir());
    }
    assert_cli_worldbook_is_clean(&imported_files.join("worldbook"));

    // 安全拦截测试：构造包含 `../`、绝对路径、反斜杠与符号链接的恶意 ZIP
    for (label, evil_name) in [
        ("dotdot", "../escape.txt"),
        ("abs", "/etc/passwd"),
        ("backslash", "世界书\\evil.txt"),
    ] {
        let mut cursor = std::io::Cursor::new(Vec::new());
        {
            let mut zw = ZipWriter::new(&mut cursor);
            let opts = SimpleFileOptions::default().unix_permissions(0o644);
            zw.start_file(evil_name, opts).unwrap();
            zw.write_all(b"evil").unwrap();
            zw.finish().unwrap();
        }
        let err = package::import_world_zip_bytes(&app_dir2, cursor.get_ref(), None, None)
            .expect_err(&format!("恶意 ZIP ({label}: {evil_name}) 必须被拦截"));
        assert!(
            err.contains("安全拦截"),
            "错误消息应明确提示安全拦截（{label}）：{err}"
        );
    }

    // 符号链接 ZIP 条目拦截测试
    {
        let mut cursor = std::io::Cursor::new(Vec::new());
        {
            let mut zw = ZipWriter::new(&mut cursor);
            zw.add_symlink(
                "世界书/link.txt",
                "/etc/passwd",
                SimpleFileOptions::default(),
            )
            .unwrap();
            zw.finish().unwrap();
        }
        let err = package::import_world_zip_bytes(&app_dir2, cursor.get_ref(), None, None)
            .expect_err("符号链接恶意 ZIP 必须被拦截");
        assert!(
            err.contains("安全拦截"),
            "错误消息应明确提示安全拦截（symlink）：{err}"
        );
    }
}

#[test]
fn sandbox_protagonist_creates_worldbook_role_or_anonymous_opening() {
    let tmp = TempGuard(temp_test_dir("sandbox-protagonist"));
    let app_dir = tmp.0.to_str().unwrap();
    let create = |name: &str| {
        storage::create_sandbox_world(
            app_dir,
            "雾港".to_string(),
            String::new(),
            name.to_string(),
            String::new(),
        )
    };

    let world = create("  林砚  ").unwrap();
    let assert_role_world = |id: &str| {
        let root = tmp.0.join("worlds").join(id).join("files");
        let role = root.join("worldbook/characters/林砚");
        for file in [
            "group.yaml",
            "basic-info.txt",
            "profiles/林砚-initial/persona.txt",
        ] {
            assert!(role.join(file).is_file(), "{file}");
        }
        for fixed_root in ["characters", "history", "settings"] {
            assert!(root.join("worldbook").join(fixed_root).is_dir());
        }
        let face = fs::read_to_string(root.join("card.yaml")).unwrap();
        assert!(
            face.contains("mode: roleplay") && face.contains("roleplay_group:"),
            "{face}"
        );
        let files = storage::read_world_files_dir(&root).unwrap();
        let checked: Value = serde_json::from_str(
            &engine::check_worldbook(serde_json::to_string(&files).unwrap()).unwrap(),
        )
        .unwrap();
        assert_eq!(checked["summary"]["错误"].as_u64(), Some(0), "{checked}");
        assert_cli_worldbook_is_clean(&root.join("worldbook"));
        let session: Value =
            serde_json::from_str(&storage::load_world_session_json(app_dir, id).unwrap()).unwrap();
        assert_eq!(session["player_identity"]["mode"], "roleplay");
        assert_eq!(session["player_identity"]["role_id"], "林砚");
        assert_eq!(session["player_identity"]["display_name"], "林砚");
    };
    assert_role_world(&world.id);

    let png = tmp.0.join("wugang.png");
    let exported =
        package::export_world_card_png(app_dir, &world.id, png.to_str().unwrap()).unwrap();
    assert_eq!(
        exported.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    let imported = package::import_card_file(app_dir, png.to_str().unwrap()).unwrap();
    assert_role_world(&imported.id);

    let anonymous = create("  ").unwrap();
    let anonymous_root = tmp.0.join("worlds").join(&anonymous.id).join("files");
    for fixed_root in ["characters", "history", "settings"] {
        assert!(anonymous_root.join("worldbook").join(fixed_root).is_dir());
    }
    assert_cli_worldbook_is_clean(&anonymous_root.join("worldbook"));
    let raw = storage::load_world_session_json(app_dir, &anonymous.id).unwrap();
    let session: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(
        session["save"]["state"]["开局"]["玩家"],
        json!({"模式": "自建", "档案": {}})
    );
    assert!(session["save"]["state"]["开局"]["角色组"]
        .as_object()
        .unwrap()
        .is_empty());

    for name in ["玩家", "__proto__", "constructor", "prototype"] {
        assert!(create(name).unwrap_err().contains("保留词"));
    }
    for name in ["林/砚", "林.砚", "林\\砚", "林\0砚", "林\t砚"] {
        assert!(create(name).unwrap_err().contains("路径字符或控制字符"));
    }
}

#[test]
fn test_png_card_zero_wasm_export_and_reimport_source_a_and_b() {
    let tmp = TempGuard(temp_test_dir("png-repack"));
    let app_dir = tmp.0.to_string_lossy().to_string();

    // 1. 来源 B：零预设热生长世界 → 基于内置空白卡壳零 WASM 导出 .png 成品卡
    let sandbox = storage::create_sandbox_world(
        &app_dir,
        "星港漂流".to_string(),
        "群星边缘的一座旧轨道中转站。".to_string(),
        "沈澜".to_string(),
        "气闸门缓缓开启，远处舷窗映出淡淡星尘。".to_string(),
    )
    .expect("创建热生长世界失败");
    let png_b_path = tmp.0.join("sandbox-export.png");
    let export_b = package::export_world_card_png(
        &app_dir,
        &sandbox.id,
        png_b_path.to_string_lossy().as_ref(),
    )
    .expect("来源 B 零 WASM 导出 .png 成品卡失败");

    assert_eq!(export_b.source_kind, "template_shell");
    assert_eq!(
        export_b.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT),
        "导出成品卡必须严格保持 67 文件酒馆程序指纹不变"
    );
    let hash_b = export_b.worldbook_hash.clone().expect("应返回世界书哈希");
    assert_eq!(hash_b.len(), 64);

    // 2. 将导出的 .png 重新无损导入，确认被识别为世界树成品卡并保留 origin_card.json
    let reimported = package::import_card_file(&app_dir, png_b_path.to_string_lossy().as_ref())
        .expect("重新导入 .png 成品卡失败");
    assert_eq!(reimported.title, "星港漂流");
    assert!(
        reimported.has_origin_card,
        "导入世界树成品卡后应保存 origin_card.json"
    );
    assert!(
        reimported.cover_path.is_some(),
        "导入 PNG 应保存封面 cover.png"
    );

    // 3. 来源 A：基于原卡结构（origin_card.json）原地零 WASM 回打导出 .png，校验哈希与指纹完全一致
    let png_a_path = tmp.0.join("origin-reexport.png");
    let export_a = package::export_world_card_png(
        &app_dir,
        &reimported.id,
        png_a_path.to_string_lossy().as_ref(),
    )
    .expect("来源 A 原地回打 .png 成品卡失败");
    assert_eq!(export_a.source_kind, "origin_card");
    assert_eq!(
        export_a.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    assert_eq!(
        export_a.worldbook_hash.as_deref(),
        Some(hash_b.as_str()),
        "无损往返前后世界书哈希必须严格一致"
    );

    // 4. 校验普通 SillyTavern v2 JSON 角色卡静态导入
    let st_card = json!({
        "spec": "chara_card_v2",
        "spec_version": "2.0",
        "data": {
            "name": "艾琳",
            "description": "守望钟楼的年轻钟表匠，熟悉齿轮与历法。",
            "personality": "沉静克制，讲话干脆利落。",
            "scenario": "秋雨中的旧城钟楼工坊。",
            "first_mes": "雨点敲在天窗上，她放下铜镊子抬头看了你一眼。"
        }
    });
    let st_bytes = serde_json::to_vec(&st_card).unwrap();
    let st_imported = package::import_card_bytes(&app_dir, "erin.json", &st_bytes)
        .expect("导入普通 SillyTavern JSON 角色卡失败");
    assert_eq!(st_imported.title, "艾琳");
    assert!(!st_imported.has_origin_card);

    // 5. 校验复杂酒馆群像/多开局合成卡经 package::import_card_bytes 导入后落盘与图谱识别
    let complex_card = json!({
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": "北港群像模拟",
            "description": "<故事约束>\n群像多角色主持，负责维护世界秩序与条目变量 ID——严禁越权。",
            "first_mes": "<cast_opening />",
            "alternate_greetings": [
                "<content>\n# 雾灯码头\n晨雾掠过雾灯码头，第一班渡船即将靠岸。\n</content>",
                "<content>\n# 钟楼广场\n钟楼广场石砖微湿，商队正在集结。\n</content>"
            ],
            "character_book": {
                "entries": [
                    {"uid": 1, "comment": "主城设施_雾灯码头", "content": "北港的货运渡口。", "enabled": true},
                    {"uid": 2, "comment": "主城设施_钟楼广场", "content": "城区中央的议事与集市广场。", "enabled": true},
                    {"uid": 3, "comment": "[mvu_plot]陆望舒", "content": "陆望舒:\n  性别: 女\n  核心身份: [港务官]\n  性格: 常驻雾灯码头，处事周全。", "enabled": true},
                    {"uid": 4, "comment": "[mvu_plot]沈致远", "content": "沈致远:\n  性别: 男\n  核心身份: [钟表师]\n  出身: 在钟楼广场守着祖传作坊。", "enabled": true},
                    {"uid": 5, "comment": "[mvu_plot]清简文风", "content": "以白描动作与克制对白推进场景。", "enabled": true},
                    {"uid": 6, "comment": "[mvu_update]变量更新", "content": "_.set(stat_data, 'flag', true);", "enabled": true}
                ]
            }
        }
    });
    let complex_bytes = serde_json::to_vec(&complex_card).unwrap();
    let complex_meta = package::import_card_bytes(&app_dir, "north_port.json", &complex_bytes)
        .expect("导入复杂群像多开局合成卡失败");
    assert_eq!(complex_meta.title, "北港群像模拟");
    assert!(!complex_meta.has_origin_card);
    assert!(
        !complex_meta.subtitle.contains("<故事约束>"),
        "副标题不应露出原始标签：{}",
        complex_meta.subtitle
    );
    let complex_root = tmp.0.join("worlds").join(&complex_meta.id).join("files");
    assert!(complex_root.join("世界书").is_dir());
    assert!(complex_root.join("规范/配置.yaml").is_file());
    assert!(complex_root
        .join("来源资料/原卡拆包/manifest.json")
        .is_file());
    assert!(!complex_root.join("世界书/角色/北港群像模拟").exists());
    assert_cli_worldbook_is_clean(&complex_root.join("世界书"));

    let graph_raw = storage::inspect_world_graph(&app_dir, &complex_meta.id)
        .expect("复杂合成卡世界图谱查询失败");
    let graph: Value = serde_json::from_str(&graph_raw).unwrap();
    assert_eq!(graph["openingPlans"].as_array().map(Vec::len), Some(2));
    assert!(!graph["defaultGreeting"]
        .as_str()
        .unwrap_or("")
        .contains("<cast_opening"));

    // 校验 PNG tEXt 读取器可从刚导出的成品卡直接提取合法 JSON
    let png_raw = fs::read(&png_a_path).unwrap();
    let extracted_json = package::extract_png_card_json(&png_raw).expect("解析 PNG chara 区块失败");
    let parsed_card: Value = serde_json::from_str(&extracted_json).unwrap();
    assert_eq!(parsed_card["data"]["name"].as_str(), Some("星港漂流"));

    // 确认 default cover PNG 与 Base64 正常
    let default_cover = package::generate_default_cover_png(120, 160);
    assert_eq!(&default_cover[..8], b"\x89PNG\r\n\x1a\n");
    assert!(!B64_STD.encode(&default_cover).is_empty());
}

#[test]
fn test_external_jsonl_canonize_preview_and_apply() {
    let tmp = TempGuard(temp_test_dir("canonize"));
    let app_dir = tmp.0.to_string_lossy().to_string();

    let world = storage::create_sandbox_world(
        &app_dir,
        "青石古镇".to_string(),
        "群山环抱的石板古镇。".to_string(),
        "周明".to_string(),
        "暮色降临，茶馆点亮了纸灯笼。".to_string(),
    )
    .expect("创建世界失败");

    let jsonl = [
        json!({"user_name": "周明", "character_name": "青石古镇"}).to_string(),
        json!({"is_user": false, "name": "青石古镇", "mes": "暮色降临，茶馆点亮了纸灯笼。"}).to_string(),
        json!({"is_user": true, "name": "周明", "mes": "我走进茶馆，向掌柜打听山道近况。"}).to_string(),
        json!({"is_user": false, "name": "青石古镇", "mes": "掌柜擦着茶壶低声道：昨夜北岭起了大雾，商队改道了。"}).to_string(),
    ]
    .join("\n");

    let preview_raw = package::canonize_chat_jsonl(
        &app_dir,
        &world.id,
        jsonl.clone(),
        false,
        Some("续章·茶馆夜谈".to_string()),
    )
    .expect("外部 .jsonl 合流预览失败");
    let preview: Value = serde_json::from_str(&preview_raw).unwrap();
    assert_eq!(preview["ok"].as_bool(), Some(true), "预览应成功：{preview}");
    assert_eq!(preview["applied"].as_bool(), Some(false));
    assert_eq!(preview["floorCount"].as_u64(), Some(3));
    assert_eq!(preview["planID"].as_str(), Some("续章·茶馆夜谈"));
    assert!(
        preview["patchedFiles"]
            .as_array()
            .is_some_and(|arr| !arr.is_empty()),
        "预览应列出待新增的续章开局方案文件"
    );

    let applied_raw = package::canonize_chat_jsonl(
        &app_dir,
        &world.id,
        jsonl,
        true,
        Some("续章·茶馆夜谈".to_string()),
    )
    .expect("应用外部 .jsonl 合流失败");
    let applied: Value = serde_json::from_str(&applied_raw).unwrap();
    assert_eq!(applied["ok"].as_bool(), Some(true));
    assert_eq!(applied["applied"].as_bool(), Some(true));

    // 确认新开局方案文件已落盘且整库检查 0 错误
    let plan_path = tmp
        .0
        .join("worlds")
        .join(&world.id)
        .join("files/worldbook/history/opening-plans/续章·茶馆夜谈.yaml");
    assert!(plan_path.exists(), "合流后的开局方案文件应落盘");
    let files =
        storage::read_world_files_dir(&tmp.0.join("worlds").join(&world.id).join("files")).unwrap();
    let checked_raw = engine::check_worldbook(serde_json::to_string(&files).unwrap()).unwrap();
    let checked: Value = serde_json::from_str(&checked_raw).unwrap();
    assert_eq!(checked["summary"]["错误"].as_u64(), Some(0));
}

#[tokio::test]
async fn test_dual_model_play_turn_growth_review_and_rollback() {
    let tmp = TempGuard(temp_test_dir("dual-play"));
    let app_dir = tmp.0.to_string_lossy().to_string();

    let world = storage::create_sandbox_world(
        &app_dir,
        "潮汐灯塔".to_string(),
        "位于冷海礁石上的古老灯塔镇。".to_string(),
        "苏航".to_string(),
        "潮水退去，灯塔的铜钟敲响第一下。".to_string(),
    )
    .expect("创建热生长世界失败");

    let files_root = tmp.0.join("worlds").join(&world.id).join("files");
    let sentinel_novel = files_root.join("小说/sentinel.md");
    let sentinel_theme = files_root.join("外观/theme.css");
    fs::create_dir_all(sentinel_novel.parent().unwrap()).unwrap();
    fs::create_dir_all(sentinel_theme.parent().unwrap()).unwrap();
    fs::write(&sentinel_novel, "sentinel novel\n").unwrap();
    fs::write(&sentinel_theme, ":root { color: red; }\n").unwrap();
    let sentinel_novel_bytes = fs::read(&sentinel_novel).unwrap();
    let sentinel_theme_bytes = fs::read(&sentinel_theme).unwrap();
    assert_cli_worldbook_is_clean(&files_root.join("worldbook"));

    // 启动本地 mock 双模型 SSE 服务器：
    // 请求 1: 主力叙事模型（故意跨分片切开 3 字节汉字）
    // 请求 2: 独立记账模型（无聊天历史，返回包含新增角色 + 新增地点 + 动态事件的 JSON）
    // 请求 3: 最小连通性测试
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        // 1. 叙事流式请求
        {
            let (mut socket, _) = listener.accept().await.unwrap();
            let req_body = read_http_request_body(&mut socket).await;
            assert!(req_body.contains("<协议>"), "叙事上下文应含协议标签");

            let head =
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n";
            socket.write_all(head.as_bytes()).await.unwrap();

            // 故意拆开 3 字节汉字 "灯" ([0xE7, 0x81, 0xAF]) 跨 TCP 分片发送
            let full_frame = "data: {\"choices\":[{\"delta\":{\"content\":\"次日清晨，守灯人阿澄在石阶旁迎上前来，递出一盏黄铜提灯。\"}}]}\n\n";
            let bytes = full_frame.as_bytes();
            let split_at = full_frame.find('灯').unwrap() + 1;
            socket.write_all(&bytes[..split_at]).await.unwrap();
            socket.flush().await.unwrap();
            tokio::time::sleep(Duration::from_millis(10)).await;
            socket.write_all(&bytes[split_at..]).await.unwrap();
            socket.write_all(b"data: [DONE]\n\n").await.unwrap();
            socket.flush().await.unwrap();
        }

        // 2. 独立记账请求
        {
            let (mut socket, _) = listener.accept().await.unwrap();
            let req_body = read_http_request_body(&mut socket).await;
            let parsed_req: Value = serde_json::from_str(&req_body).unwrap();
            assert!(
                parsed_req.get("response_format").is_none(),
                "默认 PromptJson 模式不应发送 response_format"
            );
            assert!(req_body.contains("守灯人阿澄"));
            let system_prompt = parsed_req["messages"][0]["content"].as_str().unwrap();
            assert!(system_prompt.contains("## 输出 JSON 格式"));
            assert!(!system_prompt.contains("additionalProperties"));

            let keep_payload = json!({
                "时间": { "方式": "写日期", "日期": "ER0001-01-02" },
                "地点": { "地标": "灯塔石阶", "场景": "塔门前" },
                "在场": ["阿澄"],
                "新情况": [
                    {
                        "事件ID": "初遇守灯人",
                        "摘要": "玩家次日清晨登上灯塔石阶并结识守灯人阿澄。",
                        "实际参与者": ["苏航", "阿澄"],
                        "变化": [
                            { "路径": "角色.阿澄.knowledge", "操作": "新增", "值": "苏航来访" }
                        ]
                    }
                ],
                "世界扩展": {
                    "新增地点": [
                        {
                            "id": "灯塔石阶",
                            "name": "灯塔石阶",
                            "type": "region",
                            "summary": "通往灯塔顶层的石砌阶梯。"
                        }
                    ],
                    "新增角色": [
                        {
                            "id": "阿澄",
                            "显示名": "守灯人阿澄",
                            "性别": "女",
                            "种族": "人类",
                            "出身": "世代看守潮汐灯塔的孤僻守灯人。",
                            "核心身份": ["守灯人"]
                        }
                    ]
                }
            });
            let content_escaped = serde_json::to_string(&keep_payload.to_string()).unwrap();
            let sse = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {{\"choices\":[{{\"delta\":{{\"content\":{content_escaped}}},\"finish_reason\":\"stop\"}}]}}\n\ndata: [DONE]\n\n"
            );
            socket.write_all(sse.as_bytes()).await.unwrap();
            socket.flush().await.unwrap();
        }

        // 3. 连通性测试请求
        {
            let (mut socket, _) = listener.accept().await.unwrap();
            let _ = read_http_request_body(&mut socket).await;
            let sse = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"OK\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
            socket.write_all(sse.as_bytes()).await.unwrap();
            socket.flush().await.unwrap();
        }
    });

    // Step 1: 组装确定性上下文并流式生成叙事
    let player_input = "我沿着湿滑的石阶走向灯塔大门。".to_string();
    let ctx_raw = storage::prepare_turn_context(&app_dir, &world.id, player_input.clone())
        .expect("组装上下文失败");
    let ctx: Value = serde_json::from_str(&ctx_raw).unwrap();
    let rendered_ctx = ctx["rendered"].as_str().unwrap().to_string();

    let mut narration = String::new();
    stream_chat_completion(
        LlmStreamRequest {
            request_id: "dual-narr-1".to_string(),
            endpoint_url: format!("http://{addr}/v1"),
            api_key: "sk-secret-key-do-not-leak".to_string(),
            model: "narrator-model".to_string(),
            messages: vec![
                LlmMessage {
                    role: "system".to_string(),
                    content: rendered_ctx,
                },
                LlmMessage {
                    role: "user".to_string(),
                    content: player_input.clone(),
                },
            ],
            temperature: Some(0.8),
            max_tokens: Some(512),
            reasoning_effort: None,
            response_mode: LlmResponseMode::Text,
            json_schema_name: None,
            json_schema_json: None,
            extra_headers: vec![],
        },
        |ev| {
            if ev.kind == LlmStreamEventKind::Delta {
                narration.push_str(&ev.delta);
            }
            Ok(())
        },
    )
    .await
    .expect("叙事流式生成失败");
    assert_eq!(
        narration,
        "次日清晨，守灯人阿澄在石阶旁迎上前来，递出一盏黄铜提灯。"
    );
    assert!(!narration.contains('\u{FFFD}'));

    // Step 2: 独立记账模型（不带历史）生成结构化 JSON
    let keeper_raw = storage::prepare_bookkeeper_prompt(
        &app_dir,
        &world.id,
        player_input.clone(),
        narration.clone(),
    )
    .expect("构建记账提示词失败");
    let keeper: Value = serde_json::from_str(&keeper_raw).unwrap();
    let guide = keeper["promptGuide"].as_str().expect("缺少紧凑格式指南");
    assert!(guide.starts_with("## 输出 JSON 格式"));
    assert!(guide.chars().count() <= 950);

    let mut keep_json_text = String::new();
    stream_chat_completion(
        LlmStreamRequest {
            request_id: "dual-keep-1".to_string(),
            endpoint_url: format!("http://{addr}/v1"),
            api_key: "sk-keeper-key".to_string(),
            model: "bookkeeper-mini".to_string(),
            messages: vec![
                LlmMessage {
                    role: "system".to_string(),
                    content: format!("{}\n\n{guide}", keeper["system"].as_str().unwrap()),
                },
                LlmMessage {
                    role: "user".to_string(),
                    content: keeper["user"].as_str().unwrap().to_string(),
                },
            ],
            temperature: Some(0.0),
            max_tokens: Some(1024),
            reasoning_effort: None,
            response_mode: LlmResponseMode::PromptJson,
            json_schema_name: Some("bookkeeper".to_string()),
            json_schema_json: None,
            extra_headers: vec![],
        },
        |ev| {
            if ev.kind == LlmStreamEventKind::Delta {
                keep_json_text.push_str(&ev.delta);
            }
            Ok(())
        },
    )
    .await
    .expect("独立记账流式请求失败");

    // Step 3: 提交回合并核验热生长收件箱角标卡片（角色 + 地点 + 动态事件）
    let commit_raw = storage::commit_turn(
        &app_dir,
        &world.id,
        player_input,
        narration.clone(),
        keep_json_text,
        false,
    )
    .expect("提交回合失败");
    let commit: Value = serde_json::from_str(&commit_raw).unwrap();
    assert_eq!(commit["meta"]["current_floor"].as_u64(), Some(1));
    let inbox = commit["new_growth_items"].as_array().unwrap();
    assert!(inbox.iter().all(|item| item["kind"] != "state_change"));
    assert_eq!(
        inbox.len(),
        3,
        "应生成 角色+地点+事件 共 3 张热生长审阅卡片"
    );

    let role_item_id = inbox
        .iter()
        .find(|i| i["kind"].as_str() == Some("role"))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let loc_item_id = inbox
        .iter()
        .find(|i| i["kind"].as_str() == Some("location"))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let ev_item_id = inbox
        .iter()
        .find(|i| i["kind"].as_str() == Some("event"))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let role_item = inbox.iter().find(|i| i["id"] == role_item_id).unwrap();
    let role_paths: Vec<PathBuf> = role_item["file_paths"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .map(|path| files_root.join(path))
        .collect();
    let location_item = inbox.iter().find(|i| i["id"] == loc_item_id).unwrap();
    let location_paths: Vec<PathBuf> = location_item["file_paths"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .map(|path| files_root.join(path))
        .collect();

    // 3a. 接受动态事件卡片
    let after_accept: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            &app_dir,
            &world.id,
            ev_item_id,
            "accept".to_string(),
            String::new(),
        )
        .expect("接受卡片失败"),
    )
    .unwrap();
    assert_eq!(
        after_accept["meta"]["pending_growth_count"].as_u64(),
        Some(2)
    );

    // 3b. 轻改地点卡片（修改名称与概况并校验世界书 0 错误）
    let after_edit: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            &app_dir,
            &world.id,
            loc_item_id,
            "edit".to_string(),
            json!({
                "title": "灯塔海雾石阶",
                "summary": "潮湿石阶盘旋直抵灯塔铜门。"
            })
            .to_string(),
        )
        .expect("轻改地点卡片失败"),
    )
    .unwrap();
    assert_eq!(after_edit["meta"]["pending_growth_count"].as_u64(), Some(1));
    let loc_yaml = fs::read_to_string(
        tmp.0
            .join("worlds")
            .join(&world.id)
            .join("files/worldbook/locations/灯塔石阶.txt"),
    )
    .unwrap();
    assert!(loc_yaml.contains("灯塔海雾石阶"));

    // 3c. 丢弃新增角色卡片（移除角色文件与状态条目，保留主叙事与其余有效变更）
    let after_discard: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            &app_dir,
            &world.id,
            role_item_id,
            "discard".to_string(),
            String::new(),
        )
        .expect("丢弃角色卡片失败"),
    )
    .unwrap();
    assert_eq!(
        after_discard["meta"]["pending_growth_count"].as_u64(),
        Some(0)
    );
    assert!(
        !tmp.0
            .join("worlds")
            .join(&world.id)
            .join("files/worldbook/characters/阿澄/group.yaml")
            .exists(),
        "丢弃后应删除该角色新增文件"
    );
    for path in &role_paths {
        assert!(!path.exists(), "丢弃后角色文件应删除：{}", path.display());
    }
    assert!(!files_root.join("worldbook/characters/阿澄").exists());
    assert!(!files_root
        .join("worldbook/characters/阿澄/profiles")
        .exists());
    assert_cli_worldbook_is_clean(&files_root.join("worldbook"));
    assert_eq!(
        after_discard["save"]["floors"][1]["narration"].as_str(),
        Some(narration.as_str()),
        "丢弃热生长条目后必须保留主叙事正文"
    );

    // Step 4: 回退一楼至第 0 楼，验证文件与状态干净还原
    let after_rollback: Value = serde_json::from_str(
        &storage::rollback_turn(&app_dir, &world.id, 0).expect("回退至 0 楼失败"),
    )
    .unwrap();
    assert_eq!(after_rollback["meta"]["current_floor"].as_u64(), Some(0));
    assert_eq!(
        after_rollback["save"]["floors"].as_array().unwrap().len(),
        1
    );
    assert!(
        !tmp.0
            .join("worlds")
            .join(&world.id)
            .join("files/worldbook/locations/灯塔石阶.txt")
            .exists(),
        "回退至 0 楼后新增地点文件应被移除"
    );
    for path in &location_paths {
        assert!(!path.exists(), "回退后地点文件应删除：{}", path.display());
    }
    assert!(files_root
        .join("worldbook/locations/locations.txt")
        .is_file());
    assert_eq!(fs::read(&sentinel_novel).unwrap(), sentinel_novel_bytes);
    assert_eq!(fs::read(&sentinel_theme).unwrap(), sentinel_theme_bytes);
    for fixed_root in ["characters", "history", "settings"] {
        assert!(files_root.join("worldbook").join(fixed_root).is_dir());
    }
    assert_cli_worldbook_is_clean(&files_root.join("worldbook"));

    // Step 5: 最小连通性测试
    let ping = test_connection(
        format!("http://{addr}/v1"),
        "sk-test-secret".to_string(),
        "mock-model".to_string(),
    )
    .await;
    assert!(ping.ok, "连通性测试应成功：{ping:?}");
    assert_eq!(ping.preview, "OK");

    server.await.unwrap();
}

#[test]
fn roleplay_opening_plans_and_player_identity_switch() {
    let tmp = TempGuard(temp_test_dir("roleplay-opening"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo_zip = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();

    let worlds = storage::init_workspace(&app_dir, Some(&sanguo_zip)).expect("初始化三国世界失败");
    let world_id = worlds[0].id.clone();

    // 1. inspect_world_graph 透出 openingPlans（含榜前长叹与温明园盛宴）与角色列表
    let graph_raw = storage::inspect_world_graph(&app_dir, &world_id).expect("图谱解析失败");
    let graph: Value = serde_json::from_str(&graph_raw).unwrap();
    let plans = graph["openingPlans"]
        .as_array()
        .expect("openingPlans 应为数组");
    assert!(plans.len() >= 2, "三国示例应至少包含 2 个开局方案");
    assert!(plans.iter().any(|p| p["id"].as_str() == Some("榜前长叹")));
    assert!(plans.iter().any(|p| p["id"].as_str() == Some("温明园盛宴")));

    // 2. 在 0 楼原地重置为扮演刘备（replaceActiveIfUnused = true 不产生废档）
    let rp_raw = storage::create_save_with_opening(
        &app_dir,
        &world_id,
        "刘备开局".to_string(),
        json!({
            "planId": "榜前长叹",
            "playerMode": "roleplay",
            "roleId": "刘备",
            "replaceActiveIfUnused": true
        })
        .to_string(),
    )
    .expect("扮演刘备开局失败");
    let rp_bundle: Value = serde_json::from_str(&rp_raw).unwrap();
    assert_eq!(rp_bundle["saves"].as_array().unwrap().len(), 1);
    assert_eq!(
        rp_bundle["player_identity"]["mode"].as_str(),
        Some("roleplay")
    );
    assert_eq!(
        rp_bundle["player_identity"]["role_id"].as_str(),
        Some("刘备")
    );
    assert_eq!(
        rp_bundle["player_identity"]["display_name"].as_str(),
        Some("刘备")
    );
    assert_eq!(
        rp_bundle["player_identity"]["configured"].as_bool(),
        Some(true)
    );
    assert_eq!(
        rp_bundle["save"]["state"]["开局"]["玩家"]["模式"].as_str(),
        Some("扮演")
    );
    assert_eq!(
        rp_bundle["save"]["state"]["开局"]["玩家"]["扮演角色组"].as_str(),
        Some("刘备")
    );

    // 验证 chat.jsonl 头部 user_name 已更新为「刘备」
    let rp_save_id = rp_bundle["meta"]["active_save_id"].as_str().unwrap();
    let rp_jsonl = fs::read_to_string(
        tmp.0
            .join("worlds")
            .join(&world_id)
            .join("saves")
            .join(format!("{rp_save_id}.chat.jsonl")),
    )
    .unwrap();
    let rp_header: Value = serde_json::from_str(rp_jsonl.lines().next().unwrap()).unwrap();
    assert_eq!(rp_header["user_name"].as_str(), Some("刘备"));

    // 3. 新建自建角色存档（林渊 + 身份简介 + 外貌 + 温明园盛宴方案）
    let custom_raw = storage::create_save_with_opening(
        &app_dir,
        &world_id,
        "林渊洛阳行".to_string(),
        json!({
            "planId": "温明园盛宴",
            "playerMode": "custom",
            "customProfile": {
                "name": "林渊",
                "bio": "游学洛阳的寒门士子",
                "appearance": "青衫束发，目光沉静。"
            },
            "openingGreeting": "洛阳城外鼓角微闻，林渊整衣步入温明园。",
            "replaceActiveIfUnused": false
        })
        .to_string(),
    )
    .expect("自建角色林渊开局失败");
    let custom_bundle: Value = serde_json::from_str(&custom_raw).unwrap();
    assert_eq!(custom_bundle["saves"].as_array().unwrap().len(), 2);
    assert_eq!(
        custom_bundle["player_identity"]["mode"].as_str(),
        Some("custom")
    );
    assert_eq!(
        custom_bundle["player_identity"]["display_name"].as_str(),
        Some("林渊")
    );
    assert_eq!(
        custom_bundle["player_identity"]["bio"].as_str(),
        Some("游学洛阳的寒门士子")
    );
    assert_eq!(
        custom_bundle["player_identity"]["appearance"].as_str(),
        Some("青衫束发，目光沉静。")
    );
    assert_eq!(
        custom_bundle["opening_plan_id"].as_str(),
        Some("温明园盛宴")
    );
    assert_eq!(
        custom_bundle["save"]["floors"][0]["narration"].as_str(),
        Some("洛阳城外鼓角微闻，林渊整衣步入温明园。")
    );

    let custom_save_id = custom_bundle["meta"]["active_save_id"].as_str().unwrap();
    let custom_jsonl = fs::read_to_string(
        tmp.0
            .join("worlds")
            .join(&world_id)
            .join("saves")
            .join(format!("{custom_save_id}.chat.jsonl")),
    )
    .unwrap();
    let custom_header: Value = serde_json::from_str(custom_jsonl.lines().next().unwrap()).unwrap();
    assert_eq!(custom_header["user_name"].as_str(), Some("林渊"));
}

#[test]
fn test_allow_edit_builtin_skills_legacy_settings_and_agents_md_package_isolation() {
    let tmp = TempGuard(temp_test_dir("settings-agents-pkg"));
    let app_dir = tmp.0.to_str().unwrap();

    // 1. 缺省 allow_edit_builtin_skills 的旧版 settings.json 向后兼容为 false
    let mut legacy_json = serde_json::to_value(storage::AppSettings::default()).unwrap();
    legacy_json
        .as_object_mut()
        .unwrap()
        .remove("allow_edit_builtin_skills");
    legacy_json.as_object_mut().unwrap().remove("theme_preset");
    fs::write(
        tmp.0.join("settings.json"),
        serde_json::to_string_pretty(&legacy_json).unwrap(),
    )
    .unwrap();

    let loaded = storage::load_settings(app_dir).unwrap();
    assert!(!loaded.allow_edit_builtin_skills);
    assert_eq!(loaded.theme_preset, "gallery");

    let mut updated = loaded.clone();
    updated.allow_edit_builtin_skills = true;
    updated.theme_preset = "paper".to_string();
    storage::save_settings(app_dir, &updated).unwrap();
    let reloaded = storage::load_settings(app_dir).unwrap();
    assert!(reloaded.allow_edit_builtin_skills);
    assert_eq!(reloaded.theme_preset, "paper");
    let raw_saved: Value =
        serde_json::from_str(&fs::read_to_string(tmp.0.join("settings.json")).unwrap()).unwrap();
    assert_eq!(raw_saved["allow_edit_builtin_skills"], json!(true));
    assert_eq!(raw_saved["theme_preset"], json!("paper"));

    // 未知值与空串在保存与加载时均归一化为 gallery
    let mut unknown = reloaded.clone();
    unknown.theme_preset = "sepia".to_string();
    storage::save_settings(app_dir, &unknown).unwrap();
    assert_eq!(
        storage::load_settings(app_dir).unwrap().theme_preset,
        "gallery"
    );
    let mut raw_unknown = raw_saved.clone();
    raw_unknown["theme_preset"] = json!("");
    fs::write(
        tmp.0.join("settings.json"),
        serde_json::to_string_pretty(&raw_unknown).unwrap(),
    )
    .unwrap();
    assert_eq!(
        storage::load_settings(app_dir).unwrap().theme_preset,
        "gallery"
    );

    // 2. 作品级 AGENTS.md 不进入引擎文件子集或 .png 成品卡，但随 .zip 无损往返
    let world = storage::create_sandbox_world(
        app_dir,
        "沧海记".to_string(),
        "群岛古国".to_string(),
        "陆沉".to_string(),
        "潮声拍岸。".to_string(),
    )
    .unwrap();
    let files_dir = tmp.0.join("worlds").join(&world.id).join("files");
    let png_before = tmp.0.join("before.png");
    let exp_before =
        package::export_world_card_png(app_dir, &world.id, png_before.to_str().unwrap()).unwrap();

    fs::write(files_dir.join("AGENTS.md"), "# 作品指令\n避免剧透。").unwrap();
    let raw_files = storage::read_world_files_dir(&files_dir).unwrap();
    assert!(raw_files.contains_key("AGENTS.md"));
    let engine_files = storage::engine_files_subset(&raw_files);
    assert!(!engine_files.contains_key("AGENTS.md"));

    let png_after = tmp.0.join("after.png");
    let exp_after =
        package::export_world_card_png(app_dir, &world.id, png_after.to_str().unwrap()).unwrap();
    assert_eq!(
        exp_after.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    assert_eq!(exp_after.worldbook_hash, exp_before.worldbook_hash);

    let zip_path = tmp.0.join("canghai.zip");
    package::export_world_zip(app_dir, &world.id, zip_path.to_str().unwrap()).unwrap();
    let tmp2 = TempGuard(temp_test_dir("settings-agents-pkg-reimport"));
    let reimported =
        package::import_world_zip_file(tmp2.0.to_str().unwrap(), zip_path.to_str().unwrap())
            .unwrap();
    assert_eq!(
        fs::read_to_string(
            tmp2.0
                .join("worlds")
                .join(&reimported.id)
                .join("files/AGENTS.md")
        )
        .unwrap(),
        "# 作品指令\n避免剧透。"
    );
}

#[test]
fn test_maps_dir_zip_and_convert_roundtrip_and_png_zero_pollution() {
    let tmp = TempGuard(temp_test_dir("maps-pkg-isolation"));
    let app_dir = tmp.0.to_str().unwrap();

    let world = storage::create_sandbox_world(
        app_dir,
        "山海图志".to_string(),
        "群山河谷".to_string(),
        "纪行".to_string(),
        "晨雾漫过山岭。".to_string(),
    )
    .unwrap();
    let files_dir = tmp.0.join("worlds").join(&world.id).join("files");

    let png_before = tmp.0.join("before_maps.png");
    let exp_before =
        package::export_world_card_png(app_dir, &world.id, png_before.to_str().unwrap()).unwrap();

    // 写入合法 SVG 与合法 PNG 至 地图/
    let maps_dir = files_dir.join("地图");
    fs::create_dir_all(&maps_dir).unwrap();
    let svg_text = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#f7f4ee"/><circle cx="400" cy="300" r="16" fill="#22201d"/></svg>"##;
    let png_bytes: Vec<u8> = vec![
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];
    fs::write(maps_dir.join("world.svg"), svg_text).unwrap();
    fs::write(maps_dir.join("terrain.png"), &png_bytes).unwrap();

    // 1. 引擎文件子集与 .png 角色卡导出必须零污染排除 地图/，且世界书哈希与 67 文件指纹零变化
    let raw_files = storage::read_world_files_dir(&files_dir).unwrap();
    let engine_files = storage::engine_files_subset(&raw_files);
    assert!(!engine_files.keys().any(|k| k.starts_with("地图/")));

    let png_after = tmp.0.join("after_maps.png");
    let exp_after =
        package::export_world_card_png(app_dir, &world.id, png_after.to_str().unwrap()).unwrap();
    assert_eq!(
        exp_after.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    assert_eq!(exp_after.worldbook_hash, exp_before.worldbook_hash);

    // 2. .zip 导出与重新导入无损保留 地图/ 下的 SVG 与 PNG
    let zip_path = tmp.0.join("shanhai.zip");
    package::export_world_zip(app_dir, &world.id, zip_path.to_str().unwrap()).unwrap();
    let tmp2 = TempGuard(temp_test_dir("maps-pkg-reimport"));
    let reimported =
        package::import_world_zip_file(tmp2.0.to_str().unwrap(), zip_path.to_str().unwrap())
            .unwrap();
    let reimported_files = tmp2.0.join("worlds").join(&reimported.id).join("files");
    assert_eq!(
        fs::read_to_string(reimported_files.join("地图/world.svg")).unwrap(),
        svg_text
    );
    assert_eq!(
        fs::read(reimported_files.join("地图/terrain.png")).unwrap(),
        png_bytes
    );

    // 3. convert_local_to_managed_world 完整保留 地图/ 下全部底图资产
    let tmp3 = TempGuard(temp_test_dir("maps-convert-local"));
    let converted = storage::convert_local_to_managed_world(
        tmp3.0.to_str().unwrap(),
        files_dir.to_str().unwrap(),
    )
    .unwrap();
    let converted_files = tmp3.0.join("worlds").join(&converted.id).join("files");
    assert_eq!(
        fs::read_to_string(converted_files.join("地图/world.svg")).unwrap(),
        svg_text
    );
    assert_eq!(
        fs::read(converted_files.join("地图/terrain.png")).unwrap(),
        png_bytes
    );
}

fn strip_maps_from_zip(raw_zip: &[u8]) -> Vec<u8> {
    use std::io::Read;
    let reader = std::io::Cursor::new(raw_zip);
    let mut archive = zip::ZipArchive::new(reader).expect("打开源 ZIP 失败");
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut cursor);
        let opts =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).expect("读取 ZIP 条目失败");
            let name = entry.name().to_string();
            if entry.is_dir() || name.starts_with("地图/") || name.starts_with("maps/") {
                continue;
            }
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf).expect("解压 ZIP 条目失败");
            writer.start_file(&name, opts).expect("写入 ZIP 条目失败");
            writer.write_all(&buf).expect("写入 ZIP 数据失败");
        }
        writer.finish().expect("结束 ZIP 写入失败");
    }
    cursor.into_inner()
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

#[test]
fn test_bundled_sanguo_auto_upgrade_legacy_and_idempotent() {
    let tmp = TempGuard(temp_test_dir("bundled-auto-upgrade"));
    let app_dir = tmp.0.to_str().unwrap();
    let new_zip = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();
    let old_zip = strip_maps_from_zip(&new_zip);
    assert_ne!(sha256_hex(&old_zip), sha256_hex(&new_zip));

    // 先以旧版无 地图/ 包初始化并模拟 v1.0.0 遗留目录（无 .bundled_manifest.json）
    storage::init_workspace(app_dir, Some(&old_zip)).expect("旧版示例初始化失败");
    let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
    let manifest_path = bundled_dir.join(storage::BUNDLED_MANIFEST_FILENAME);
    assert!(
        manifest_path.is_file(),
        "安装内置示例应生成 .bundled_manifest.json"
    );
    assert!(
        !bundled_dir.join("files/maps").exists(),
        "旧版包应不含 maps/"
    );

    fs::remove_file(&manifest_path).unwrap();
    // 同时创建另一个用户作品，确认存在其他作品时仍会升级未改动示例且不影响他人
    let other_world = storage::create_sandbox_world(
        app_dir,
        "青冥记".to_string(),
        "独立作品背景".to_string(),
        "顾言".to_string(),
        "微风拂过石阶。".to_string(),
    )
    .unwrap();

    let worlds = storage::init_workspace(app_dir, Some(&new_zip)).expect("自动升级失败");
    assert_eq!(worlds.len(), 2);
    assert!(
        worlds.iter().any(|w| w.id == other_world.id),
        "自动升级不得影响其他用户作品"
    );
    assert!(
        bundled_dir.join("files/maps/天下.svg").is_file(),
        "无清单的未改动旧版示例应自动升级并包含 maps/天下.svg"
    );
    assert!(
        manifest_path.is_file(),
        "升级后应写入新 .bundled_manifest.json"
    );

    let manifest: storage::BundledManifest =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    assert_eq!(manifest.zip_sha256, sha256_hex(&new_zip));
    assert!(manifest.files.contains_key("maps/天下.svg"));
    assert_eq!(
        manifest.files.get("maps/天下.svg").map(String::as_str),
        Some(sha256_hex(&fs::read(bundled_dir.join("files/maps/天下.svg")).unwrap()).as_str())
    );

    // 确认导出 .zip 不混入 .bundled_manifest.json
    let exported_zip = tmp.0.join("exported-bundled.zip");
    package::export_world_zip(
        app_dir,
        storage::BUNDLED_WORLD_ID,
        exported_zip.to_str().unwrap(),
    )
    .unwrap();
    let exported_archive =
        zip::ZipArchive::new(fs::File::open(&exported_zip).unwrap()).expect("打开导出 ZIP 失败");
    for i in 0..exported_archive.len() {
        assert!(
            !exported_archive
                .name_for_index(i)
                .unwrap_or_default()
                .contains(storage::BUNDLED_MANIFEST_FILENAME),
            "导出 ZIP 不得包含隐藏元数据清单"
        );
    }

    // 再次以同一 new_zip 调用 init_workspace 必须幂等不重装（meta.json 原文不变）
    let meta_path = bundled_dir.join("meta.json");
    let meta_before = fs::read_to_string(&meta_path).unwrap();
    let manifest_before = fs::read_to_string(&manifest_path).unwrap();
    std::thread::sleep(Duration::from_millis(20));
    storage::init_workspace(app_dir, Some(&new_zip)).expect("幂等二次初始化失败");
    assert_eq!(fs::read_to_string(&meta_path).unwrap(), meta_before);
    assert_eq!(fs::read_to_string(&manifest_path).unwrap(), manifest_before);

    // 用户显式删除示例作品后，init_workspace 不得自动复活
    storage::delete_world(app_dir, storage::BUNDLED_WORLD_ID).unwrap();
    let after_delete = storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
    assert_eq!(after_delete.len(), 1);
    assert_eq!(after_delete[0].id, other_world.id);
}

#[test]
fn test_deleting_all_worlds_including_bundled_does_not_reseed_on_restart() {
    let tmp = TempGuard(temp_test_dir("bundled-no-reseed-empty"));
    let app_dir = tmp.0.to_str().unwrap();
    let zip_bytes = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();

    // 1. 全新空工作区首次初始化自动装入 sanguo-bundled 并落盘 .bundled_seeded 标记
    let initial = storage::init_workspace(app_dir, Some(&zip_bytes)).unwrap();
    assert_eq!(initial.len(), 1);
    assert_eq!(initial[0].id, storage::BUNDLED_WORLD_ID);
    assert!(tmp.0.join(".bundled_seeded").is_file());

    // 2. 删空全部作品（含 sanguo-bundled）使 worlds/ 为空，重启再次 init_workspace 绝不自动复活示例
    storage::delete_world(app_dir, storage::BUNDLED_WORLD_ID).unwrap();
    assert!(storage::list_worlds(app_dir).unwrap().is_empty());
    let after_restart = storage::init_workspace(app_dir, Some(&zip_bytes)).unwrap();
    assert!(
        after_restart.is_empty(),
        "删空全部作品后重启不得自动重装内置示例：{after_restart:?}"
    );

    // 3. 显式调用 install_bundled_world 仍可正常安装
    let reinstalled = storage::install_bundled_world(app_dir, &zip_bytes).unwrap();
    assert_eq!(reinstalled.id, storage::BUNDLED_WORLD_ID);
    assert_eq!(storage::list_worlds(app_dir).unwrap().len(), 1);

    // 4. 模拟旧版已存在作品但无标记文件：init_workspace 应补写标记，随后删空全部作品也不复活
    let legacy = TempGuard(temp_test_dir("bundled-legacy-marker"));
    let legacy_dir = legacy.0.to_str().unwrap();
    let custom = storage::create_sandbox_world(
        legacy_dir,
        "自有作品".to_string(),
        "背景".to_string(),
        String::new(),
        String::new(),
    )
    .unwrap();
    assert!(!legacy.0.join(".bundled_seeded").exists());
    let loaded = storage::init_workspace(legacy_dir, Some(&zip_bytes)).unwrap();
    assert_eq!(loaded.len(), 1);
    assert!(legacy.0.join(".bundled_seeded").is_file());
    storage::delete_world(legacy_dir, &custom.id).unwrap();
    let empty_again = storage::init_workspace(legacy_dir, Some(&zip_bytes)).unwrap();
    assert!(empty_again.is_empty());
}

#[test]
fn test_bundled_sanguo_auto_upgrade_protects_user_changes() {
    let new_zip = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();
    let old_zip = strip_maps_from_zip(&new_zip);

    // 1. 有清单但用户修改过 files/ 中文件
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-edit"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        let face_path = bundled_dir.join("files/card.yaml");
        let modified = format!(
            "{}\n# 用户自定义注释\n",
            fs::read_to_string(&face_path).unwrap()
        );
        fs::write(&face_path, &modified).unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "已编辑文件时不得自动覆盖"
        );
        assert_eq!(fs::read_to_string(&face_path).unwrap(), modified);
    }

    // 2. 有清单但用户新增了 files/小说/正文/001.md
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-novel"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        let chapter_path = bundled_dir.join("files/小说/正文/001.md");
        fs::create_dir_all(chapter_path.parent().unwrap()).unwrap();
        fs::write(&chapter_path, "# 第一回\n\n用户正文。").unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "存在写作章节时不得自动覆盖"
        );
        assert!(chapter_path.is_file());
    }

    // 3. 有清单但用户删除了 files/ 中某文件
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-delete"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        let target = bundled_dir.join("files/card.yaml");
        fs::remove_file(&target).unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "用户删除文件时不得自动覆盖"
        );
        assert!(!target.exists());
    }

    // 4. 有清单但用户推进了游玩楼层（current_floor > 0）
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-floor"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        storage::commit_narration_only(
            app_dir,
            storage::BUNDLED_WORLD_ID,
            "我走上前细看榜文。".to_string(),
            "人群低声议论着幽州募兵的消息。".to_string(),
            "test".to_string(),
        )
        .unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        let meta = storage::read_world_meta(&bundled_dir).unwrap();
        assert_eq!(meta.current_floor, 1, "已游玩楼层必须完整保留");
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "已游玩时不得自动覆盖"
        );
    }

    // 5. 有清单但存在额外存档槽
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-save-slot"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        let main_json = fs::read_to_string(bundled_dir.join("saves/main.json")).unwrap();
        fs::write(bundled_dir.join("saves/slot2.json"), main_json).unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "存在自定义存档槽时不得自动覆盖"
        );
    }

    // 6. 老版本无清单但存在 AGENTS.md / 规范/ / 小说/草稿.md 时均不自动覆盖
    for (label, rel_path, content) in [
        ("agents", "files/AGENTS.md", "# 自定义指令"),
        ("norms", "files/规范/文风/自定义.md", "自定义文风"),
        ("novel-md", "files/小说/草稿.md", "# 草稿"),
    ] {
        let tmp = TempGuard(temp_test_dir(&format!("bundled-legacy-protect-{label}")));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        fs::remove_file(bundled_dir.join(storage::BUNDLED_MANIFEST_FILENAME)).unwrap();
        let marker = bundled_dir.join(rel_path);
        fs::create_dir_all(marker.parent().unwrap()).unwrap();
        fs::write(&marker, content).unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "老版本存在 {rel_path} 时不得自动覆盖"
        );
        assert_eq!(fs::read_to_string(&marker).unwrap(), content);
    }

    // 7. 清单文件损坏时不盲目覆盖
    {
        let tmp = TempGuard(temp_test_dir("bundled-protect-bad-manifest"));
        let app_dir = tmp.0.to_str().unwrap();
        storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
        let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
        fs::write(
            bundled_dir.join(storage::BUNDLED_MANIFEST_FILENAME),
            "{broken-json",
        )
        .unwrap();

        storage::init_workspace(app_dir, Some(&new_zip)).unwrap();
        assert!(
            !bundled_dir.join("files/maps").exists(),
            "清单损坏时应保护现场"
        );
    }
}

#[test]
fn test_dual_bundled_examples_coexist_upgrade_and_reset() {
    let tmp = TempGuard(temp_test_dir("dual-bundled-examples"));
    let app_dir = tmp.0.to_str().unwrap();
    let sanguo_zip = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();
    let camelot_zip = fs::read(client_root().join("assets/bundled/camelot.generated.zip")).unwrap();
    let camelot_old = strip_maps_from_zip(&camelot_zip);
    assert_ne!(sha256_hex(&camelot_old), sha256_hex(&camelot_zip));

    assert_eq!(
        storage::detect_bundled_world_id(&sanguo_zip).unwrap(),
        storage::BUNDLED_WORLD_ID
    );
    assert_eq!(
        storage::detect_bundled_world_id(&camelot_zip).unwrap(),
        storage::BUNDLED_CAMELOT_WORLD_ID
    );

    // 1. 英文环境首启仅装入 camelot-bundled，并写入独立 .bundled_manifest.json
    let first = storage::init_workspace(app_dir, Some(&camelot_old)).unwrap();
    assert_eq!(first.len(), 1);
    assert_eq!(first[0].id, storage::BUNDLED_CAMELOT_WORLD_ID);
    assert_eq!(first[0].source_type, storage::BUNDLED_SOURCE_TYPE);
    let camelot_dir = tmp.0.join("worlds").join(storage::BUNDLED_CAMELOT_WORLD_ID);
    let camelot_manifest = camelot_dir.join(storage::BUNDLED_MANIFEST_FILENAME);
    assert!(camelot_manifest.is_file());
    assert!(!camelot_dir.join("files/maps").exists());

    // 2. 再次以 sanguo_zip 调用 init_workspace 不覆盖 camelot 也不重复自动装入
    let after_other_init = storage::init_workspace(app_dir, Some(&sanguo_zip)).unwrap();
    assert_eq!(after_other_init.len(), 1);
    assert_eq!(after_other_init[0].id, storage::BUNDLED_CAMELOT_WORLD_ID);

    // 3. 显式安装 sanguo-bundled，验证双内置示例共存且各有 .bundled_manifest.json
    let sanguo_meta = storage::install_bundled_world(app_dir, &sanguo_zip).unwrap();
    assert_eq!(sanguo_meta.id, storage::BUNDLED_WORLD_ID);
    assert_eq!(sanguo_meta.source_type, storage::BUNDLED_SOURCE_TYPE);
    let sanguo_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
    let sanguo_manifest = sanguo_dir.join(storage::BUNDLED_MANIFEST_FILENAME);
    assert!(sanguo_manifest.is_file());
    assert_eq!(storage::list_worlds(app_dir).unwrap().len(), 2);

    // 4. 修改 sanguo-bundled 后升级 camelot-bundled：仅升级未改动的 camelot，不影响 sanguo
    let sanguo_card_path = if sanguo_dir.join("files/card.yaml").is_file() {
        sanguo_dir.join("files/card.yaml")
    } else {
        sanguo_dir.join("files/卡面.yaml")
    };
    let sanguo_modified = format!(
        "{}\n# user edit in sanguo\n",
        fs::read_to_string(&sanguo_card_path).unwrap()
    );
    fs::write(&sanguo_card_path, &sanguo_modified).unwrap();

    let upgraded = storage::init_workspace(app_dir, Some(&camelot_zip)).unwrap();
    assert_eq!(upgraded.len(), 2);
    assert!(camelot_dir.join("files/maps/Britain.svg").is_file());
    let cm: storage::BundledManifest =
        serde_json::from_str(&fs::read_to_string(&camelot_manifest).unwrap()).unwrap();
    assert_eq!(cm.zip_sha256, sha256_hex(&camelot_zip));
    assert_eq!(
        fs::read_to_string(&sanguo_card_path).unwrap(),
        sanguo_modified
    );

    // 5. 独立重置 camelot-bundled 不影响已编辑的 sanguo-bundled
    let camelot_note = camelot_dir.join("files/novel/chapters/001.md");
    fs::create_dir_all(camelot_note.parent().unwrap()).unwrap();
    fs::write(&camelot_note, "# Chapter 1\n\nCustom draft.\n").unwrap();
    storage::install_bundled_world(app_dir, &camelot_zip).unwrap();
    assert!(!camelot_note.exists());
    assert_eq!(
        fs::read_to_string(&sanguo_card_path).unwrap(),
        sanguo_modified
    );

    // 6. 独立重置 sanguo-bundled 后恢复原始内容
    storage::install_bundled_world(app_dir, &sanguo_zip).unwrap();
    assert_ne!(
        fs::read_to_string(&sanguo_card_path).unwrap(),
        sanguo_modified
    );
}

#[test]
fn test_install_bundled_world_force_reset_and_atomic_failure() {
    let tmp = TempGuard(temp_test_dir("bundled-force-reset"));
    let app_dir = tmp.0.to_str().unwrap();
    let new_zip = fs::read(client_root().join("assets/bundled/sanguo.generated.zip")).unwrap();
    let old_zip = strip_maps_from_zip(&new_zip);

    storage::init_workspace(app_dir, Some(&old_zip)).unwrap();
    let bundled_dir = tmp.0.join("worlds").join(storage::BUNDLED_WORLD_ID);
    let novel_path = bundled_dir.join("files/小说/正文/001.md");
    fs::create_dir_all(novel_path.parent().unwrap()).unwrap();
    fs::write(&novel_path, "# 玩家自写章节\n").unwrap();
    storage::commit_narration_only(
        app_dir,
        storage::BUNDLED_WORLD_ID,
        "行动".to_string(),
        "旁白".to_string(),
        "test".to_string(),
    )
    .unwrap();

    // 损坏包调用 install_bundled_world 必须失败且保留原目录不损坏
    assert!(storage::install_bundled_world(app_dir, b"not-a-valid-zip").is_err());
    assert!(novel_path.is_file(), "失败重置不得删除旧示例作品");
    assert_eq!(
        storage::read_world_meta(&bundled_dir)
            .unwrap()
            .current_floor,
        1
    );

    // 显式使用有效新版包调用 install_bundled_world 强制重置并刷新清单
    let reset_meta = storage::install_bundled_world(app_dir, &new_zip).expect("强制重置失败");
    assert_eq!(reset_meta.id, storage::BUNDLED_WORLD_ID);
    assert_eq!(reset_meta.source_type, storage::BUNDLED_SOURCE_TYPE);
    assert_eq!(reset_meta.current_floor, 0);
    assert_eq!(reset_meta.novel_chapter_count, 0);
    assert!(!novel_path.exists());
    assert!(bundled_dir.join("files/maps/天下.svg").is_file());

    let manifest: storage::BundledManifest = serde_json::from_str(
        &fs::read_to_string(bundled_dir.join(storage::BUNDLED_MANIFEST_FILENAME)).unwrap(),
    )
    .unwrap();
    assert_eq!(manifest.zip_sha256, sha256_hex(&new_zip));
}

#[test]
fn test_rollback_turn_with_options_keep_and_remove_growth() {
    let make_keep = || {
        json!({
            "时间": { "方式": "不变", "日期": "", "事件ID": "" },
            "地点": { "地标": "灯塔石阶", "场景": "塔门前" },
            "在场": ["阿澄"],
            "发生的事件": [],
            "新情况": [
                {
                    "事件ID": "初遇守灯人",
                    "摘要": "玩家登上灯塔石阶并结识阿澄。",
                    "实际参与者": ["苏航", "阿澄"],
                    "变化": [
                        { "路径": "角色.阿澄.knowledge", "操作": "新增", "值": "苏航来访" }
                    ]
                }
            ],
            "动态伏笔": [],
            "世界扩展": {
                "新增地点": [
                    {
                        "id": "灯塔石阶",
                        "name": "灯塔石阶",
                        "type": "region",
                        "summary": "通往灯塔顶层的石砌阶梯。"
                    }
                ],
                "新增角色": [
                    {
                        "id": "阿澄",
                        "显示名": "守灯人阿澄",
                        "性别": "女",
                        "种族": "人类",
                        "出身": "看守灯塔的守灯人。",
                        "核心身份": ["守灯人"]
                    }
                ],
                "新增势力": [],
                "新增装备": []
            }
        })
        .to_string()
    };

    // 场景 1：rollback_growth = false 保留文件与文件类条目、重锚定 floor 并移除纯 event，随后可正常丢弃保留条目
    let tmp1 = TempGuard(temp_test_dir("rollback-keep-growth"));
    let app_dir1 = tmp1.0.to_str().unwrap();
    let world1 = storage::create_sandbox_world(
        app_dir1,
        "回退保留验证".to_string(),
        "海雾灯塔。".to_string(),
        "苏航".to_string(),
        "风声掠过石阶。".to_string(),
    )
    .expect("创建沙盒世界 1 失败");
    let files_root1 = tmp1.0.join("worlds").join(&world1.id).join("files");

    let commit1: Value = serde_json::from_str(
        &storage::commit_turn(
            app_dir1,
            &world1.id,
            "走向灯塔石阶".to_string(),
            "阿澄提灯迎出。".to_string(),
            make_keep(),
            false,
        )
        .expect("提交第 1 轮失败"),
    )
    .unwrap();
    let inbox1 = commit1["new_growth_items"].as_array().unwrap();
    assert_eq!(inbox1.len(), 3);
    let role_id1 = inbox1
        .iter()
        .find(|i| i["kind"].as_str() == Some("role"))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let kept: Value = serde_json::from_str(
        &storage::rollback_turn_with_options(app_dir1, &world1.id, 0, false)
            .expect("保留设定回退失败"),
    )
    .unwrap();
    assert_eq!(kept["meta"]["current_floor"].as_u64(), Some(0));
    assert!(files_root1
        .join("worldbook/characters/阿澄/group.yaml")
        .is_file());
    assert!(files_root1
        .join("worldbook/locations/灯塔石阶.txt")
        .is_file());
    assert_eq!(
        kept["save"]["state"]["开局"]["角色组"]["阿澄"]["启用"].as_bool(),
        Some(true)
    );
    assert!(kept["save"]["state"]["事件"]["初遇守灯人"].is_null());

    let kept_inbox = kept["save"]["growth_inbox"].as_array().unwrap();
    assert_eq!(
        kept_inbox.len(),
        2,
        "纯 event 条目应被移除，保留 2 项文件类条目"
    );
    assert!(kept_inbox
        .iter()
        .all(|it| it["kind"].as_str() != Some("event")));
    assert!(kept_inbox.iter().all(|it| it["floor"].as_u64() == Some(0)));

    let floor0 = &kept["save"]["floors"][0];
    assert!(floor0["expansions"]["新增角色"]
        .as_array()
        .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some("阿澄"))));
    assert!(floor0["createdFiles"].as_array().is_some_and(|arr| arr
        .iter()
        .any(|v| v.as_str() == Some("worldbook/locations/灯塔石阶.txt"))));
    assert_cli_worldbook_is_clean(&files_root1.join("worldbook"));

    // 保留下来的角色条目仍可正常丢弃
    let after_discard: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            app_dir1,
            &world1.id,
            role_id1,
            "discard".to_string(),
            String::new(),
        )
        .expect("丢弃保留角色条目失败"),
    )
    .unwrap();
    assert!(!files_root1.join("worldbook/characters/阿澄").exists());
    assert!(files_root1
        .join("worldbook/locations/灯塔石阶.txt")
        .is_file());
    assert!(after_discard["save"]["state"]["开局"]["角色组"]["阿澄"].is_null());
    assert_cli_worldbook_is_clean(&files_root1.join("worldbook"));

    // 场景 2：已丢弃条目在 rollback_growth = false 时被清理
    let tmp2 = TempGuard(temp_test_dir("rollback-prune-discarded"));
    let app_dir2 = tmp2.0.to_str().unwrap();
    let world2 = storage::create_sandbox_world(
        app_dir2,
        "废项清理验证".to_string(),
        "海雾灯塔。".to_string(),
        "苏航".to_string(),
        "风声掠过石阶。".to_string(),
    )
    .expect("创建沙盒世界 2 失败");
    let commit2: Value = serde_json::from_str(
        &storage::commit_turn(
            app_dir2,
            &world2.id,
            "走向灯塔石阶".to_string(),
            "阿澄提灯迎出。".to_string(),
            make_keep(),
            false,
        )
        .expect("提交第 1 轮失败"),
    )
    .unwrap();
    let role_id2 = commit2["new_growth_items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["kind"].as_str() == Some("role"))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    storage::resolve_growth_item(
        app_dir2,
        &world2.id,
        role_id2,
        "discard".to_string(),
        String::new(),
    )
    .expect("丢弃角色失败");
    let kept2: Value = serde_json::from_str(
        &storage::rollback_turn_with_options(app_dir2, &world2.id, 0, false)
            .expect("废项清理回退失败"),
    )
    .unwrap();
    let kept2_inbox = kept2["save"]["growth_inbox"].as_array().unwrap();
    assert_eq!(kept2_inbox.len(), 1);
    assert_eq!(kept2_inbox[0]["kind"].as_str(), Some("location"));
    assert_eq!(kept2_inbox[0]["floor"].as_u64(), Some(0));

    // 场景 3：rollback_growth = true 完整删除新增文件与设定变更条目
    let tmp3 = TempGuard(temp_test_dir("rollback-remove-growth"));
    let app_dir3 = tmp3.0.to_str().unwrap();
    let world3 = storage::create_sandbox_world(
        app_dir3,
        "全量撤回验证".to_string(),
        "海雾灯塔。".to_string(),
        "苏航".to_string(),
        "风声掠过石阶。".to_string(),
    )
    .expect("创建沙盒世界 3 失败");
    let files_root3 = tmp3.0.join("worlds").join(&world3.id).join("files");
    storage::commit_turn(
        app_dir3,
        &world3.id,
        "走向灯塔石阶".to_string(),
        "阿澄提灯迎出。".to_string(),
        make_keep(),
        false,
    )
    .expect("提交第 1 轮失败");
    let full_rollback: Value = serde_json::from_str(
        &storage::rollback_turn_with_options(app_dir3, &world3.id, 0, true)
            .expect("带设定全量回退失败"),
    )
    .unwrap();
    assert_eq!(full_rollback["meta"]["current_floor"].as_u64(), Some(0));
    assert!(full_rollback["save"]["growth_inbox"]
        .as_array()
        .unwrap()
        .is_empty());
    assert!(!files_root3.join("worldbook/characters/阿澄").exists());
    assert!(!files_root3
        .join("worldbook/locations/灯塔石阶.txt")
        .exists());
    assert_cli_worldbook_is_clean(&files_root3.join("worldbook"));
}

#[test]
fn test_creative_prefs_auto_approve_accept_all_and_post_accept_edit_discard() {
    let tmp = TempGuard(temp_test_dir("creative-prefs"));
    let app_dir = tmp.0.to_str().unwrap();

    // 默认值验证
    let defaults = storage::load_creative_prefs(app_dir).unwrap();
    assert!(!defaults.auto_approve_growth);
    assert!(defaults.default_living);
    assert!(defaults.default_turn_options);

    // 写入自定义全局创作偏好
    let custom = storage::CreativePreferences {
        auto_approve_growth: true,
        default_living: false,
        default_turn_options: false,
    };
    storage::save_creative_prefs(app_dir, &custom).unwrap();
    assert_eq!(storage::load_creative_prefs(app_dir).unwrap(), custom);
    assert!(tmp.0.join("creative_prefs.json").is_file());

    // create_sandbox_world 继承 default_living & default_turn_options
    let world = storage::create_sandbox_world(
        app_dir,
        "创作偏好验证".to_string(),
        "雨夜栈桥。".to_string(),
        "林岚".to_string(),
        "海浪拍打木柱。".to_string(),
    )
    .unwrap();
    let sess0: Value =
        serde_json::from_str(&storage::load_world_session_json(app_dir, &world.id).unwrap())
            .unwrap();
    assert_eq!(sess0["living"], false);
    assert_eq!(sess0["preferences"]["turnOptions"], false);

    // create_save_with_opening 默认同样继承全局创作偏好
    let sess1: Value = serde_json::from_str(
        &storage::create_save_with_opening(app_dir, &world.id, "第二存档".into(), "{}".into())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(sess1["living"], false);
    assert_eq!(sess1["preferences"]["turnOptions"], false);

    // workspace_prepare_local_play_session 同样继承全局创作偏好（复用已创建的合法世界书目录）
    fn copy_dir_recursive(src: &Path, dst: &Path) {
        fs::create_dir_all(dst).unwrap();
        for entry in fs::read_dir(src).unwrap() {
            let entry = entry.unwrap();
            let path = entry.path();
            let target = dst.join(entry.file_name());
            if path.is_dir() {
                copy_dir_recursive(&path, &target);
            } else {
                fs::copy(&path, &target).unwrap();
            }
        }
    }
    let local_root = tmp.0.join("local-project");
    copy_dir_recursive(
        &tmp.0.join("worlds").join(&world.id).join("files/worldbook"),
        &local_root.join("worldbook"),
    );
    let local_res: Value = serde_json::from_str(
        &ygg_rust_core::workspace::workspace_prepare_local_play_session(
            app_dir,
            local_root.to_str().unwrap(),
            false,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(local_res["session"]["living"], false);
    assert_eq!(local_res["session"]["preferences"]["turnOptions"], false);

    // 显式开启当前存档动态设定，验证 auto_approve_growth=true 时 commit_turn 自动通过
    storage::update_save_preferences(app_dir, &world.id, "{}".to_string(), Some(true)).unwrap();

    let keep_with_growth = |role_id: &str, loc_id: &str| {
        json!({
            "时间变化": {"模式": "推进", "时": 1},
            "地点变化": {"模式": "保持"},
            "在场变化": [],
            "状态变化": [],
            "新情况": [],
            "世界扩展": {
                "新增角色": [{
                    "id": role_id,
                    "显示名": role_id,
                    "性别": "女",
                    "种族": "人族",
                    "出身": "守灯人",
                    "体型或外貌": "提着旧铜灯。"
                }],
                "新增地点": [{
                    "id": loc_id,
                    "type": "region",
                    "name": loc_id,
                    "summary": "海边的石阶。"
                }]
            }
        })
        .to_string()
    };

    // 1) auto_approve_growth = true：commit_turn 自动将新增设定标为 accepted + auto_approved=true 且 pending_growth_count==0
    let commit_auto: Value = serde_json::from_str(
        &storage::commit_turn(
            app_dir,
            &world.id,
            "踏上栈桥".to_string(),
            "阿澄提灯出现。".to_string(),
            keep_with_growth("阿澄", "栈桥石阶"),
            false,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(commit_auto["meta"]["pending_growth_count"], 0);
    let auto_items = commit_auto["new_growth_items"].as_array().unwrap();
    assert_eq!(auto_items.len(), 2);
    for item in auto_items {
        assert_eq!(item["status"], "accepted");
        assert_eq!(item["auto_approved"], true);
    }

    // 2) 对已接受条目仍可执行 edit 与 discard，且 edit 将 auto_approved 置为 false
    let role_item_id = auto_items.iter().find(|i| i["kind"] == "role").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let loc_item_id = auto_items.iter().find(|i| i["kind"] == "location").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let after_edit: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            app_dir,
            &world.id,
            role_item_id.clone(),
            "edit".to_string(),
            json!({"title": "守灯阿澄", "summary": "夜巡守灯人。"}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    let edited_role = after_edit["save"]["growth_inbox"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == role_item_id)
        .unwrap();
    assert_eq!(edited_role["status"], "edited");
    assert_eq!(edited_role["auto_approved"], false);
    assert_eq!(edited_role["title"], "守灯阿澄");

    let after_discard: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            app_dir,
            &world.id,
            loc_item_id.clone(),
            "discard".to_string(),
            String::new(),
        )
        .unwrap(),
    )
    .unwrap();
    let discarded_loc = after_discard["save"]["growth_inbox"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == loc_item_id)
        .unwrap();
    assert_eq!(discarded_loc["status"], "discarded");

    // 3) 关闭 auto_approve_growth 后，新增待审项可通过 accept_all 一次原子全部接受（auto_approved = false）
    storage::save_creative_prefs(
        app_dir,
        &storage::CreativePreferences {
            auto_approve_growth: false,
            default_living: true,
            default_turn_options: true,
        },
    )
    .unwrap();
    let commit_pending: Value = serde_json::from_str(
        &storage::commit_turn(
            app_dir,
            &world.id,
            "前往渡口".to_string(),
            "沈舟在雾中候船。".to_string(),
            keep_with_growth("沈舟", "渡口木屋"),
            false,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(commit_pending["meta"]["pending_growth_count"], 2);
    let after_accept_all: Value = serde_json::from_str(
        &storage::resolve_growth_item(
            app_dir,
            &world.id,
            "*".to_string(),
            "accept_all".to_string(),
            String::new(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(after_accept_all["meta"]["pending_growth_count"], 0);
    for item in after_accept_all["save"]["growth_inbox"].as_array().unwrap() {
        assert_ne!(item["status"], "pending");
        if item["entity_id"] == "沈舟" || item["entity_id"] == "渡口木屋" {
            assert_eq!(item["status"], "accepted");
            assert_eq!(item["auto_approved"], false);
        }
    }
}

#[test]
fn prepare_opening_prompt_adapts_to_english_works() {
    let tmp = TempGuard(temp_test_dir("opening-prompt-en"));
    let app_dir = tmp.0.to_str().unwrap();
    let world = storage::create_sandbox_world(
        app_dir,
        "Lantern Harbor".to_string(),
        "A foggy coastal town lit by old brass beacons.".to_string(),
        "Rowan".to_string(),
        String::new(),
    )
    .unwrap();

    let raw = storage::prepare_opening_prompt(
        app_dir,
        &world.id,
        "Begin on the rainy pier at midnight.".to_string(),
    )
    .unwrap();
    let parsed: Value = serde_json::from_str(&raw).unwrap();
    let user_prompt = parsed["user"].as_str().unwrap();
    assert!(
        user_prompt.contains("Write the opening scene (Act I) directly"),
        "expected English opening prompt, got: {user_prompt}"
    );
    assert!(user_prompt.contains("Creator opening hint: Begin on the rainy pier at midnight."));
    assert!(user_prompt.contains("Output the opening scene prose directly in English"));
    for line in user_prompt.lines() {
        if line.starts_with("Current time:") {
            continue;
        }
        assert!(
            !line.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)),
            "English opening prompt instruction line should not contain CJK: {line}"
        );
    }

    // Chinese works keep the existing Chinese opening instruction
    let zh_world = storage::create_sandbox_world(
        app_dir,
        "雾港灯塔".to_string(),
        "海雾笼罩的旧港口。".to_string(),
        "林岚".to_string(),
        String::new(),
    )
    .unwrap();
    let zh_raw =
        storage::prepare_opening_prompt(app_dir, &zh_world.id, "从雨夜入城写起".to_string())
            .unwrap();
    let zh_parsed: Value = serde_json::from_str(&zh_raw).unwrap();
    let zh_user = zh_parsed["user"].as_str().unwrap();
    assert!(zh_user.contains("请直接描写第一幕开场场景正文。"));
    assert!(zh_user.contains("创作者开场提示：从雨夜入城写起"));
}
