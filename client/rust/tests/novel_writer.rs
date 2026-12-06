use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zip::{CompressionMethod, ZipArchive};

use ygg_rust_core::engine;
use ygg_rust_core::llm::{
    stream_chat_completion, LlmMessage, LlmResponseMode, LlmStreamEventKind, LlmStreamRequest,
};
use ygg_rust_core::novel;
use ygg_rust_core::package;
use ygg_rust_core::storage;

const EXPECTED_PROGRAM_FINGERPRINT: &str =
    "e429981c0e152c4f07d66e99260f04bc05d73161baa85e028deea40271414b5a";

fn client_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("无法定位 client 目录")
        .to_path_buf()
}

fn temp_test_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "ygg-novel-test-{label}-{}-{}",
        std::process::id(),
        storage::generate_id("n")
    ));
    fs::create_dir_all(&dir).expect("创建临时测试目录失败");
    dir
}

struct TempGuard(PathBuf);
impl Drop for TempGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn init_sanguo_workspace(app_dir: &str) -> storage::WorldMeta {
    let sanguo_zip_path = client_root().join("assets/bundled/sanguo.generated.zip");
    let zip_bytes = fs::read(&sanguo_zip_path)
        .unwrap_or_else(|e| panic!("未找到随包三国资产 {}：{e}", sanguo_zip_path.display()));
    let worlds =
        storage::init_workspace(app_dir, Some(&zip_bytes)).expect("初始化随包三国演义失败");
    worlds.into_iter().next().expect("应存在三国世界")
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

/// ① `小说/` 写入多章与 What-If 番外后，原世界 `check_worldbook` 0 错误、世界书哈希不变、
/// 零 WASM `.png` 成品卡导出不受 `小说/` 污染，且 `.zip` 导出→再导入完整保留 `小说/`。
#[test]
fn test_novel_isolation_check_png_and_zip_roundtrip() {
    let tmp = TempGuard(temp_test_dir("isolation"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    // 写入前导出一次基准 PNG 以锁定世界书哈希
    let base_png = tmp.0.join("base-sanguo.png");
    let base_export =
        package::export_world_card_png(&app_dir, &sanguo.id, base_png.to_str().unwrap())
            .expect("基准 PNG 导出失败");
    let base_wb_hash = base_export
        .worldbook_hash
        .clone()
        .expect("基准 PNG 应包含世界书哈希");
    assert_eq!(
        base_export.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );

    // 在 小说/ 下创建主线两章 + What-If 番外分支及番外章
    let ws1_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        "第一章 · 涿县榜文".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "刘备于涿县招军榜文前驻足叹息。"
        })
        .to_string(),
        "中平元年四月，涿县城中风尘微起。\n\n刘备立于招军榜文之下，长叹一声。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建主线第一章失败");
    let ws1: Value = serde_json::from_str(&ws1_raw).unwrap();
    let ch1_id = ws1["active_chapter_id"].as_str().unwrap().to_string();

    let ws2_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        "第二章 · 酒肆逢豪杰".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "茶肆酒家之中与张飞、关羽初识。"
        })
        .to_string(),
        "市井酒肆灯火渐明，玄德推门而入。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建主线第二章失败");
    let ws2: Value = serde_json::from_str(&ws2_raw).unwrap();
    let ch2_id = ws2["active_chapter_id"].as_str().unwrap().to_string();

    // 调序验证
    let reordered_raw = novel::reorder_chapters(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        vec![ch2_id.clone(), ch1_id.clone()],
    )
    .expect("调序失败");
    let reordered: Value = serde_json::from_str(&reordered_raw).unwrap();
    assert_eq!(reordered["manifest"]["chapters"][0]["id"], ch2_id);
    // 恢复正常顺序
    novel::reorder_chapters(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        vec![ch1_id.clone(), ch2_id.clone()],
    )
    .expect("恢复顺序失败");

    // 创建 What-If 平行分支并写入番外章
    let br_raw = novel::create_branch(
        &app_dir,
        &sanguo.id,
        "假如玄德未曾赴涿县看榜".to_string(),
        None,
        Some("中平001年04月02日".to_string()),
        None,
        "刘备因母疾留守楼桑村，三日后才进城，城中局势已变。".to_string(),
        "{}".to_string(),
    )
    .expect("创建 What-If 分支失败");
    let br_val: Value = serde_json::from_str(&br_raw).unwrap();
    let branch_id = br_val["created_branch_id"].as_str().unwrap().to_string();
    assert!(branch_id.starts_with("whatif:"));

    novel::create_chapter(
        &app_dir,
        &sanguo.id,
        branch_id.clone(),
        "番外一 · 楼桑夜雨".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "细雨绵绵，刘备在桑树下织席思索天下大势。"
        })
        .to_string(),
        "楼桑村夜雨如丝，灯芯轻爆。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建番外章失败");

    // 核实文件确实落盘在 files/小说/ 且 WorldMeta 统计准确
    let wdir = storage::world_dir(&app_dir, &sanguo.id).unwrap();
    assert!(wdir.join("files/小说/manifest.json").is_file());
    assert!(wdir.join("files/小说/branches.json").is_file());
    assert!(wdir
        .join(format!("files/小说/chapters/{ch1_id}.md"))
        .is_file());
    let listed = storage::list_worlds(&app_dir).unwrap();
    assert_eq!(listed[0].novel_chapter_count, 3);

    // 1. check_worldbook 必须 0 错误且不受 小说/ 影响
    let engine_files =
        storage::engine_files_subset(&storage::read_world_files_dir(&wdir.join("files")).unwrap());
    assert!(
        !engine_files.keys().any(|k| k.starts_with("小说/")),
        "engine_files_subset 绝不能包含 小说/ 前缀"
    );
    let checked_raw =
        engine::check_worldbook(serde_json::to_string(&engine_files).unwrap()).unwrap();
    let checked: Value = serde_json::from_str(&checked_raw).unwrap();
    assert_eq!(checked["errors"].as_array().unwrap().len(), 0);

    // 2. 导出 PNG 成品卡：世界书哈希与 64 文件指纹严格不变，且拆包不含 小说/
    let after_png = tmp.0.join("after-novel-sanguo.png");
    let after_export =
        package::export_world_card_png(&app_dir, &sanguo.id, after_png.to_str().unwrap())
            .expect("含小说目录后导出 PNG 失败");
    assert_eq!(
        after_export.worldbook_hash.as_deref(),
        Some(base_wb_hash.as_str()),
        "写入 小说/ 后世界书哈希必须严格不变"
    );
    assert_eq!(
        after_export.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    let png_bytes = fs::read(&after_png).unwrap();
    let card_json = package::extract_png_card_json(&png_bytes).unwrap();
    let unpacked: Value =
        serde_json::from_str(&engine::unpack_card_json(card_json).unwrap()).unwrap();
    assert!(
        !unpacked["files"]
            .as_object()
            .unwrap()
            .keys()
            .any(|k| k.starts_with("小说/")),
        "PNG 成品卡绝不能被 小说/ 污染"
    );

    // 3. 导出 .zip 完整世界包并再导入：必须 100% 无损保留 小说/
    let zip_path = tmp.0.join("full-world-with-novel.zip");
    package::export_world_zip(&app_dir, &sanguo.id, zip_path.to_str().unwrap())
        .expect("导出完整 ZIP 失败");
    let imported = package::import_world_zip_file(&app_dir, zip_path.to_str().unwrap())
        .expect("再导入完整 ZIP 失败");
    assert_eq!(imported.novel_chapter_count, 3);

    let reimported_ws_raw = novel::load_workspace_json(&app_dir, &imported.id).unwrap();
    let reimported_ws: Value = serde_json::from_str(&reimported_ws_raw).unwrap();
    assert_eq!(
        reimported_ws["manifest"]["chapters"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(reimported_ws["branches"].as_array().unwrap().len(), 1);
    assert_eq!(reimported_ws["branches"][0]["id"], branch_id);
    let ch1_read_raw = novel::read_chapter_json(&app_dir, &imported.id, &ch1_id).unwrap();
    let ch1_read: Value = serde_json::from_str(&ch1_read_raw).unwrap();
    assert!(ch1_read["content"]
        .as_str()
        .unwrap()
        .contains("涿县城中风尘微起"));
}

/// ② 基于真实《三国演义》验证 `buildNovelPovContext` POV 零剧透过滤；
/// ③ 验证确定性防吃书规则快检命中未来事件、超前纪年日期及 What-If 排除事件，并输出深度校对提示词。
#[test]
fn test_sanguo_pov_zero_spoiler_and_consistency_check() {
    let tmp = TempGuard(temp_test_dir("pov-check"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    // 查出三国演义真实世界图谱中的未来事件列表
    let graph_raw = storage::inspect_world_graph(&app_dir, &sanguo.id).unwrap();
    let graph: Value = serde_json::from_str(&graph_raw).unwrap();
    let events = graph["events"].as_array().unwrap();
    let future_candidate = events
        .iter()
        .find(|ev| {
            ev["status"].as_str() == Some("upcoming")
                && ev["title"].as_str().is_some_and(|t| t.chars().count() >= 3)
        })
        .expect("三国演义应存在未发生的未来事件");
    let future_event_id = future_candidate["id"].as_str().unwrap().to_string();
    let future_event_title = future_candidate["title"].as_str().unwrap().to_string();

    // 在开局时间点创建以刘备为 POV 的章节
    let ws_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        "序章 · 榜前长叹".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "刘备在涿县招军榜文前感慨时局。"
        })
        .to_string(),
        "春风吹过榜栏，刘备凝望榜文上的朱砂大字。".to_string(),
        None,
        None,
        None,
    )
    .unwrap();
    let ws: Value = serde_json::from_str(&ws_raw).unwrap();
    let chapter_id = ws["active_chapter_id"].as_str().unwrap().to_string();

    // ② POV 零剧透上下文验证
    let pov_raw = novel::prepare_pov_context(
        &app_dir,
        &sanguo.id,
        &chapter_id,
        "请从刘备视点续写一段内心的忧虑与街市见闻。".to_string(),
    )
    .expect("构建三国 POV 上下文失败");
    let pov: Value = serde_json::from_str(&pov_raw).unwrap();
    assert_eq!(pov["ok"].as_bool(), Some(true));
    let excluded_count = pov["excludedFutureEventCount"].as_u64().unwrap_or(0);
    assert!(
        excluded_count > 0,
        "开局锚点必须排除未来事件，实际 excludedFutureEventCount={excluded_count}"
    );
    let excluded_ids: Vec<&str> = pov["excludedFutureEventIds"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    assert!(
        excluded_ids.contains(&future_event_id.as_str()),
        "未来事件 {future_event_id} 应在排除列表中"
    );

    let messages = pov["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2);
    let combined_prompt = format!(
        "{}\n{}",
        messages[0]["content"].as_str().unwrap(),
        messages[1]["content"].as_str().unwrap()
    );
    assert!(
        !combined_prompt.contains(&future_event_title),
        "零剧透校验失败：未来事件「{future_event_title}」不应出现在续写提示词中"
    );
    assert_eq!(pov["visibleFacts"]["povMode"].as_str(), Some("pov"));
    assert_eq!(pov["anchor"]["povGroupId"].as_str(), Some("刘备"));

    // ③ 确定性防吃书规则快检：故意写入未来事件标题 + 明显超前纪年日期
    let bad_draft = format!(
        "刘备站在榜文前，忽然想起后来发生的{future_event_title}，又听路人提起中平003年08月15日的战报。"
    );
    let check_raw = novel::check_chapter_consistency(&app_dir, &sanguo.id, &chapter_id, bad_draft)
        .expect("运行防吃书校对失败");
    let check: Value = serde_json::from_str(&check_raw).unwrap();
    assert_eq!(check["ok"].as_bool(), Some(true));
    let issues = check["deterministicIssues"].as_array().unwrap();
    assert!(
        issues
            .iter()
            .any(|i| i["category"].as_str() == Some("future_event")
                && i["matchedText"].as_str() == Some(future_event_title.as_str())),
        "确定性规则快检应命中未来事件「{future_event_title}」：{issues:?}"
    );
    assert!(
        issues
            .iter()
            .any(|i| i["category"].as_str() == Some("future_date")
                && i["matchedText"].as_str() == Some("中平003年08月15日")),
        "确定性规则快检应命中超前纪年日期「中平003年08月15日」：{issues:?}"
    );
    assert_eq!(check["deepCheckMessages"].as_array().unwrap().len(), 2);
    assert!(check["deepCheckSchema"]["properties"]["issues"].is_object());

    // 干净文本应 0 错误
    let clean_draft = "春风拂过涿县长街，刘备负手立于招军榜文前，眉头微锁，思量着乱世安身之计。";
    let clean_raw = novel::check_chapter_consistency(
        &app_dir,
        &sanguo.id,
        &chapter_id,
        clean_draft.to_string(),
    )
    .unwrap();
    let clean_check: Value = serde_json::from_str(&clean_raw).unwrap();
    assert_eq!(clean_check["stats"]["errorCount"].as_u64(), Some(0));
}

/// ④ 游玩存档 → `buildPlayToNovelPrompt` + loopback mock SSE 流式改编成章入库；
/// ⑤ 多格式导出 `.md`、`.txt`、`.epub`（含标准 EPUB 3 zip 与 XHTML 转义实证）。
#[tokio::test]
async fn test_play_to_novel_streaming_adaptation_and_book_exports() {
    let tmp = TempGuard(temp_test_dir("adapt-export"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    // 先推进一楼游玩记录，让存档包含多楼层（0 楼开场白 + 1 楼玩家行动与叙事）
    storage::commit_narration_only(
        &app_dir,
        &sanguo.id,
        "走近招军榜文细看，向身旁大汉拱手致意。".to_string(),
        "身旁燕颔虎须的壮汉见你气度不凡，朗声笑道：大丈夫不为国家出力，何故长叹？<命令>隐藏系统标记</命令>".to_string(),
        String::new(),
    )
    .expect("写入模拟游玩楼层失败");

    // 准备游玩改编草案与 LLM messages
    let adapt_raw = novel::prepare_play_adaptation(
        &app_dir,
        &sanguo.id,
        None,
        Some(0),
        Some(1),
        "古典白话兼现代文学质感".to_string(),
        Some("刘备".to_string()),
        None,
    )
    .expect("生成游玩改编计划失败");
    let adapt: Value = serde_json::from_str(&adapt_raw).unwrap();
    assert_eq!(adapt["ok"].as_bool(), Some(true));
    assert!(!adapt["plan"].as_array().unwrap().is_empty());
    let prompt_msgs = adapt["messages"].as_array().unwrap();
    assert_eq!(prompt_msgs.len(), 2);
    assert!(
        !prompt_msgs[1]["content"]
            .as_str()
            .unwrap()
            .contains("<命令>"),
        "改编提示词应剥离系统 <命令> 标签"
    );

    // 启动本地 loopback mock SSE 服务器模拟流式改编输出（含 XML 特殊字符测试 EPUB 转义）
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let body = read_http_request_body(&mut socket).await;
        assert!(body.contains("招军榜文"));
        let chunks = [
            "中平元年四月，涿县长街风尘微起。\n\n",
            "刘备近前细观榜文，身旁一名豹头环眼的壮汉朗声发问：\"大丈夫不为国出力，何必长叹？\" & <市声鼎沸>。\n\n",
            "> 英雄初会，乱世之局自此开端。",
        ];
        let mut resp = String::from(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        );
        for piece in chunks {
            let line = json!({"choices":[{"delta":{"content": piece}}]});
            resp.push_str(&format!("data: {line}\n\n"));
        }
        resp.push_str("data: [DONE]\n\n");
        socket.write_all(resp.as_bytes()).await.unwrap();
        let _ = socket.shutdown().await;
    });

    let llm_req = LlmStreamRequest {
        request_id: "adapt-sse-1".to_string(),
        endpoint_url: format!("http://{addr}/v1"),
        api_key: "sk-local-test".to_string(),
        model: "mock-writer".to_string(),
        messages: prompt_msgs
            .iter()
            .map(|m| LlmMessage {
                role: m["role"].as_str().unwrap().to_string(),
                content: m["content"].as_str().unwrap().to_string(),
            })
            .collect(),
        temperature: Some(0.6),
        max_tokens: Some(512),
        response_mode: LlmResponseMode::Text,
        json_schema_name: None,
        json_schema_json: None,
        extra_headers: vec![],
    };

    let mut adapted_prose = String::new();
    let mut saw_done = false;
    stream_chat_completion(llm_req, |ev| {
        match ev.kind {
            LlmStreamEventKind::Delta => adapted_prose.push_str(&ev.delta),
            LlmStreamEventKind::Done => saw_done = true,
            _ => {}
        }
        Ok(())
    })
    .await
    .expect("mock SSE 改编流式调用失败");
    tokio::time::timeout(Duration::from_secs(3), server)
        .await
        .unwrap()
        .unwrap();
    assert!(saw_done);
    assert!(adapted_prose.contains("英雄初会"));

    // 将改编成稿入库为新章
    let created_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        adapt["selectedSection"]["title"]
            .as_str()
            .unwrap()
            .to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "由游玩记录第 0–1 楼润色改编。"
        })
        .to_string(),
        adapted_prose.clone(),
        Some("main".to_string()),
        Some(0),
        Some(1),
    )
    .expect("改编章节入库失败");
    let created: Value = serde_json::from_str(&created_raw).unwrap();
    assert_eq!(created["manifest"]["chapters"][0]["source_save_id"], "main");
    assert_eq!(created["manifest"]["chapters"][0]["source_from_floor"], 0);
    assert_eq!(created["manifest"]["chapters"][0]["source_to_floor"], 1);

    // ⑤ 导出 Markdown / 纯文本 / 标准 EPUB 3 并逐项校验
    let md_path = tmp.0.join("book.md");
    let md_res = novel::export_book(
        &app_dir,
        &sanguo.id,
        "md".to_string(),
        "main".to_string(),
        md_path.to_str().unwrap().to_string(),
    )
    .expect("导出 Markdown 失败");
    assert_eq!(md_res.chapter_count, 1);
    let md_text = fs::read_to_string(&md_path).unwrap();
    assert!(md_text.starts_with("# "));
    assert!(md_text.contains("英雄初会"));

    let txt_path = tmp.0.join("book.txt");
    let txt_res = novel::export_book(
        &app_dir,
        &sanguo.id,
        "txt".to_string(),
        "main".to_string(),
        txt_path.to_str().unwrap().to_string(),
    )
    .expect("导出纯文本失败");
    assert_eq!(txt_res.chapter_count, 1);
    let txt_text = fs::read_to_string(&txt_path).unwrap();
    assert!(txt_text.contains("「英雄初会，乱世之局自此开端。」"));

    let epub_path = tmp.0.join("book.epub");
    let epub_res = novel::export_book(
        &app_dir,
        &sanguo.id,
        "epub".to_string(),
        "main".to_string(),
        epub_path.to_str().unwrap().to_string(),
    )
    .expect("导出 EPUB 3 失败");
    assert_eq!(epub_res.chapter_count, 1);
    assert!(epub_res.bytes > 500);

    // 严格核验 EPUB 3 ZIP 规范结构与 XML 转义
    let epub_file = fs::File::open(&epub_path).unwrap();
    let mut archive = ZipArchive::new(epub_file).expect("EPUB 不是合法 ZIP");
    assert!(archive.len() >= 6);

    // 首条目必须是无压缩 Stored 的 mimetype
    {
        let mut entry0 = archive.by_index(0).unwrap();
        assert_eq!(entry0.name(), "mimetype");
        assert_eq!(entry0.compression(), CompressionMethod::Stored);
        let mut mime = String::new();
        entry0.read_to_string(&mut mime).unwrap();
        assert_eq!(mime, "application/epub+zip");
    }

    let read_zip_text = |arch: &mut ZipArchive<fs::File>, name: &str| -> String {
        let mut f = arch
            .by_name(name)
            .unwrap_or_else(|e| panic!("EPUB 缺少条目 {name}：{e}"));
        let mut s = String::new();
        f.read_to_string(&mut s).unwrap();
        s
    };

    let container = read_zip_text(&mut archive, "META-INF/container.xml");
    assert!(container.contains("OEBPS/content.opf"));

    let opf = read_zip_text(&mut archive, "OEBPS/content.opf");
    assert!(opf.contains("version=\"3.0\""));
    assert!(opf.contains("properties=\"nav\""));
    assert!(opf.contains("chapter_001.xhtml"));

    let nav = read_zip_text(&mut archive, "OEBPS/nav.xhtml");
    assert!(nav.contains("epub:type=\"toc\""));
    assert!(nav.contains("chapter_001.xhtml"));

    let ncx = read_zip_text(&mut archive, "OEBPS/toc.ncx");
    assert!(ncx.contains("navPoint-1"));

    let css = read_zip_text(&mut archive, "OEBPS/style.css");
    assert!(css.contains("line-height"));

    let chap1 = read_zip_text(&mut archive, "OEBPS/chapter_001.xhtml");
    assert!(chap1.contains("xmlns=\"http://www.w3.org/1999/xhtml\""));
    // 验证 & < > " 已被严格 XML 转义，防止破坏 XHTML 解析
    assert!(chap1.contains("&amp; &lt;市声鼎沸&gt;"));
    assert!(chap1.contains("&quot;大丈夫不为国出力"));
    assert!(chap1.contains("<blockquote><p>英雄初会，乱世之局自此开端。</p></blockquote>"));
}
