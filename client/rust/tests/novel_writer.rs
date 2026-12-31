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
    "a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960";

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

    // 创建分支故事线并写入支线章节（标准 小说/番外/<ID>/支线.yaml）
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
    .expect("创建故事线分支失败");
    let br_val: Value = serde_json::from_str(&br_raw).unwrap();
    let branch_id = br_val["created_branch_id"].as_str().unwrap().to_string();
    assert!(branch_id.starts_with("br-"));

    let br_ch_raw = novel::create_chapter(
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
    .expect("创建支线章失败");
    let br_ch: Value = serde_json::from_str(&br_ch_raw).unwrap();
    let br_ch_id = br_ch["active_chapter_id"].as_str().unwrap().to_string();
    assert!(br_ch_id.starts_with(&format!("branches/{branch_id}/")));

    // 核实文件确实按标准 novel/ 格式落盘且 WorldMeta 统计准确
    let wdir = storage::world_dir(&app_dir, &sanguo.id).unwrap();
    assert!(wdir.join("files/novel/book.yaml").is_file());
    assert!(wdir
        .join(format!("files/novel/branches/{branch_id}/branch.yaml"))
        .is_file());
    assert!(wdir.join(format!("files/novel/{ch1_id}")).is_file());
    let ch1_raw_md = fs::read_to_string(wdir.join(format!("files/novel/{ch1_id}"))).unwrap();
    assert!(ch1_raw_md.starts_with("---\n"));
    assert!(ch1_raw_md.contains("title: 第一章 · 涿县榜文"));
    assert!(ch1_raw_md.contains("pov: 刘备"));
    assert!(ch1_raw_md.contains("synced: false"));
    assert!(!wdir.join("files/novel/manifest.json").exists());
    let listed = storage::list_worlds(&app_dir).unwrap();
    assert_eq!(listed[0].novel_chapter_count, 3);

    // 1. check_worldbook 必须 0 错误且不受 novel/ 影响
    let engine_files =
        storage::engine_files_subset(&storage::read_world_files_dir(&wdir.join("files")).unwrap());
    assert!(
        !engine_files
            .keys()
            .any(|k| k.starts_with("novel/") || k.starts_with("小说/")),
        "engine_files_subset 绝不能包含 novel/ 或 小说/ 前缀"
    );
    let checked_raw = engine::check_worldbook_with_options(
        serde_json::to_string(&engine_files).unwrap(),
        r#"{"checkBasemapFiles":false}"#.to_string(),
    )
    .unwrap();
    let checked: Value = serde_json::from_str(&checked_raw).unwrap();
    assert_eq!(checked["errors"].as_array().unwrap().len(), 0);

    // 2. 导出 PNG 成品卡：世界书哈希与 67 文件指纹严格不变，且拆包不含 小说/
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
            .any(|k| k.starts_with("novel/") || k.starts_with("小说/")),
        "PNG 成品卡绝不能被 novel/ 或 小说/ 污染"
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

/// ② 基于真实《三国演义》验证 `novel::prepare_pov_context` POV 零剧透过滤；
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
            .any(|i| i["rule"].as_str() == Some("spoiler.future_event")
                && i["matchedText"].as_str() == Some(future_event_title.as_str())),
        "确定性规则快检应命中未来事件「{future_event_title}」：{issues:?}"
    );
    assert!(
        issues
            .iter()
            .any(|i| i["rule"].as_str() == Some("timeline.future_date")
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
        reasoning_effort: None,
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
    assert!(txt_text.contains("英雄初会，乱世之局自此开端。"));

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

    // 严格核验 EPUB 3 ZIP 规范结构与 XML 转义（由 core/novel-export.mjs 单源生成）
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
    assert!(opf.contains("ch-0001.xhtml"));

    let nav = read_zip_text(&mut archive, "OEBPS/nav.xhtml");
    assert!(nav.contains("epub:type=\"toc\""));
    assert!(nav.contains("ch-0001.xhtml"));

    let ncx = read_zip_text(&mut archive, "OEBPS/toc.ncx");
    assert!(ncx.contains("navPoint-1"));

    let css = read_zip_text(&mut archive, "OEBPS/style.css");
    assert!(css.contains("line-height"));

    let chap1 = read_zip_text(&mut archive, "OEBPS/ch-0001.xhtml");
    assert!(chap1.contains("xmlns=\"http://www.w3.org/1999/xhtml\""));
    // 验证 & < > " 已被严格 XML 转义，防止破坏 XHTML 解析
    assert!(chap1.contains("&amp; &lt;市声鼎沸&gt;"));
    assert!(chap1.contains("&quot;大丈夫不为国出力"));
}

/// ⑥ 旧版 `manifest.json` + `branches.json` + `chapters/*.md` 自动一次性无损迁移为标准 `小说/` 格式。
#[test]
fn test_legacy_manifest_auto_migration_to_standard_novel_format() {
    let tmp = TempGuard(temp_test_dir("legacy-migrate"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    let wdir = storage::world_dir(&app_dir, &sanguo.id).unwrap();
    let legacy_root = wdir.join("files/小说");
    fs::create_dir_all(legacy_root.join("chapters")).unwrap();
    fs::write(
        legacy_root.join("branches.json"),
        serde_json::to_string_pretty(&json!([
            {
                "id": "whatif:br-old",
                "title": "楼桑旧梦",
                "base_worldline_id": null,
                "base_anchor_time": "中平001年04月02日",
                "base_anchor_event_id": null,
                "premise": "刘备未曾出城。",
                "history_choices": {},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-01-01T00:00:00Z"
            }
        ]))
        .unwrap(),
    )
    .unwrap();
    fs::write(
        legacy_root.join("manifest.json"),
        serde_json::to_string_pretty(&json!({
            "book_title": "三国旧稿",
            "author_note": "迁移验证书目备注",
            "default_style": "简练古风",
            "chapters": [
                {
                    "id": "chap-legacy-1",
                    "title": "旧稿第一章",
                    "branch_id": "main",
                    "volume_title": "",
                    "order": 1,
                    "status": "polishing",
                    "anchor": {
                        "anchor_time": "中平001年04月02日",
                        "pov_group_id": "刘备",
                        "scene_outline": "旧稿梗概"
                    },
                    "source_save_id": null,
                    "source_from_floor": null,
                    "source_to_floor": null,
                    "word_count": 12,
                    "updated_at": "2026-01-01T00:00:00Z"
                },
                {
                    "id": "chap-legacy-2",
                    "title": "旧稿支线章",
                    "branch_id": "whatif:br-old",
                    "volume_title": "",
                    "order": 1,
                    "status": "final",
                    "anchor": {
                        "anchor_time": "中平001年04月02日",
                        "pov_group_id": "刘备",
                        "scene_outline": "支线梗概"
                    },
                    "source_save_id": null,
                    "source_from_floor": null,
                    "source_to_floor": null,
                    "word_count": 10,
                    "updated_at": "2026-01-01T00:00:00Z"
                }
            ],
            "updated_at": "2026-01-01T00:00:00Z"
        }))
        .unwrap(),
    )
    .unwrap();
    fs::write(
        legacy_root.join("chapters/chap-legacy-1.md"),
        "旧稿第一章正文内容完整保留。",
    )
    .unwrap();
    fs::write(
        legacy_root.join("chapters/chap-legacy-2.md"),
        "旧稿支线章正文内容完整保留。",
    )
    .unwrap();

    // 首次加载自动迁移为标准 小说/ 目录结构
    let ws_raw = novel::load_workspace_json(&app_dir, &sanguo.id).expect("加载并迁移旧版小说失败");
    let ws: Value = serde_json::from_str(&ws_raw).unwrap();
    assert_eq!(ws["manifest"]["book_title"], "三国旧稿");
    assert_eq!(ws["manifest"]["author_note"], "迁移验证书目备注");
    assert_eq!(ws["manifest"]["default_style"], "简练古风");
    assert_eq!(ws["manifest"]["chapters"].as_array().unwrap().len(), 2);
    assert_eq!(ws["branches"].as_array().unwrap().len(), 1);
    assert_eq!(ws["branches"][0]["title"], "楼桑旧梦");
    assert!(ws["active_content"]
        .as_str()
        .unwrap()
        .contains("旧稿第一章正文内容完整保留"));

    // 核实旧文件已清理，标准 书目.yaml / 正文/*.md / 番外/*/支线.yaml 已落盘
    assert!(legacy_root.join("书目.yaml").is_file());
    assert!(!legacy_root.join("manifest.json").exists());
    assert!(!legacy_root.join("branches.json").exists());
    assert!(!legacy_root.join("chapters").exists());
    assert_eq!(storage::count_novel_chapters(&wdir), 2);
}

/// ⑦ 章末记账回写世界书（`dry_run` 预览 + 原子写入 + 章节 Frontmatter `已记账: true` + `check_worldbook` 0 错）。
#[test]
fn test_novel_sync_prompt_dry_run_and_apply_roundtrip() {
    let tmp = TempGuard(temp_test_dir("sync-roundtrip"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    let ws_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        "第一章 · 涿县酒肆".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "刘备在涿县东市新开的一处茶肆小憩。"
        })
        .to_string(),
        "中平元年四月，刘备于涿县街角一间名为「望柳茶肆」的小店饮茶听雨。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建测试章失败");
    let ws: Value = serde_json::from_str(&ws_raw).unwrap();
    let chap_id = ws["active_chapter_id"].as_str().unwrap().to_string();
    assert_eq!(ws["manifest"]["chapters"][0]["accounted"], false);

    // 1. 生成章末记账提示词与 Schema
    let prompt_raw =
        novel::prepare_sync_prompt(&app_dir, &sanguo.id, &chap_id).expect("生成章末记账提示词失败");
    let prompt_val: Value = serde_json::from_str(&prompt_raw).unwrap();
    assert_eq!(prompt_val["ok"], true);
    assert_eq!(prompt_val["messages"].as_array().unwrap().len(), 2);
    assert!(prompt_val["schema"]["properties"]["newEntries"].is_object());

    // 2. 构造合法增量提案（在已有地点下新增一处市井茶肆），先 dry_run 预览
    let known_locs = prompt_val["knownIds"]["libraries"]["地点"]
        .as_array()
        .unwrap();
    let parent_loc = known_locs
        .iter()
        .filter_map(Value::as_str)
        .find(|s| s.contains("涿"))
        .or_else(|| known_locs.first().and_then(Value::as_str))
        .unwrap_or("幽州")
        .to_string();

    let proposal = json!({
        "newRoles": [],
        "newEntries": [
            {
                "库名": "地点",
                "id": "望柳茶肆",
                "名称": "望柳茶肆",
                "上级": parent_loc,
                "字段": {
                    "类型": "庄园",
                    "概况": "涿县街角临柳而设的简朴茶肆，往来商旅常在此歇脚议事。"
                }
            }
        ],
        "dynamicEvents": [],
        "confirmEvents": []
    });

    let dry_raw =
        novel::apply_sync_proposal(&app_dir, &sanguo.id, &chap_id, proposal.to_string(), true)
            .expect("章末记账 dry_run 失败");
    let dry_val: Value = serde_json::from_str(&dry_raw).unwrap();
    assert_eq!(dry_val["ok"], true, "dry_run 应通过校验：{dry_val}");
    assert_eq!(dry_val["dryRun"], true);
    assert!(!dry_val["writtenFiles"].as_object().unwrap().is_empty());

    // dry_run 不应修改磁盘章节 已记账 状态
    let wdir = storage::world_dir(&app_dir, &sanguo.id).unwrap();
    let md_before = fs::read_to_string(wdir.join(format!("files/novel/{chap_id}"))).unwrap();
    assert!(md_before.contains("synced: false"));

    // 3. 真实写入（dry_run = false）
    let apply_raw =
        novel::apply_sync_proposal(&app_dir, &sanguo.id, &chap_id, proposal.to_string(), false)
            .expect("章末记账真实写入失败");
    let apply_val: Value = serde_json::from_str(&apply_raw).unwrap();
    assert_eq!(apply_val["ok"], true, "真实回写应成功：{apply_val}");
    assert_eq!(apply_val["dryRun"], false);

    // 验证章节 Frontmatter 已更新为 synced: true 且新地点文件落盘且世界书 0 错误
    let md_after = fs::read_to_string(wdir.join(format!("files/novel/{chap_id}"))).unwrap();
    assert!(md_after.contains("synced: true"));
    let reloaded_ws: Value =
        serde_json::from_str(&novel::load_workspace_json(&app_dir, &sanguo.id).unwrap()).unwrap();
    assert_eq!(reloaded_ws["manifest"]["chapters"][0]["accounted"], true);

    let engine_files =
        storage::engine_files_subset(&storage::read_world_files_dir(&wdir.join("files")).unwrap());
    assert!(engine_files.keys().any(|k| k.ends_with("望柳茶肆.txt")));
    let check_raw = engine::check_worldbook_with_options(
        serde_json::to_string(&engine_files).unwrap(),
        r#"{"checkBasemapFiles":false}"#.to_string(),
    )
    .unwrap();
    let check_val: Value = serde_json::from_str(&check_raw).unwrap();
    assert_eq!(check_val["errors"].as_array().unwrap().len(), 0);
}

#[test]
fn test_sanguo_sync_filters_existing_entries_and_invalid_event_changes() {
    let tmp = TempGuard(temp_test_dir("sanguo-sync-hardening"));
    let app_dir = tmp.0.to_string_lossy();
    let world = init_sanguo_workspace(&app_dir);
    let time = "中平001年04月03日";
    let workspace = novel::create_chapter(
        &app_dir,
        &world.id,
        "main".to_string(),
        "桃园相议".to_string(),
        json!({"anchor_time": time, "pov_group_id": "刘备"}).to_string(),
        "刘备与张飞在桃园相议。".to_string(),
        None,
        None,
        None,
    )
    .unwrap();
    let workspace: Value = serde_json::from_str(&workspace).unwrap();
    let chapter_id = workspace["active_chapter_id"].as_str().unwrap();
    let directory = storage::world_dir(&app_dir, &world.id)
        .unwrap()
        .join("files");
    let original = storage::read_world_files_dir(&directory).unwrap();
    let peach = original
        .iter()
        .find(|(key, _)| key.ends_with("/桃园.txt"))
        .unwrap();
    let proposal = json!({
        "newEntries": [{"库名": "地点", "id": "桃园", "名称": "其他"}],
        "dynamicEvents": [{
            "id": "桃园相议",
            "事件概要": "刘备与张飞在桃园商议。",
            "变化": [
                {"路径": "角色.刘备.关系.张飞", "操作": "设定", "值": "知交"},
                {"路径": "角色.刘备.关系.张飞", "操作": "设定", "值": "结义"}
            ]
        }]
    });
    let result =
        novel::apply_sync_proposal(&app_dir, &world.id, chapter_id, proposal.to_string(), false)
            .unwrap();
    let result: Value = serde_json::from_str(&result).unwrap();
    assert_eq!(result["ok"], true, "{result}");
    let warnings = result["warnings"].to_string();
    assert!(warnings.contains("桃园") && warnings.contains("角色.刘备.关系.张飞"));
    let after = storage::read_world_files_dir(&directory).unwrap();
    assert_eq!(after.get(peach.0), Some(peach.1));
    assert!(after.keys().any(|key| key.ends_with("/桃园相议/event.txt")));
    let engine_files = storage::engine_files_subset(&after);
    let check = engine::check_worldbook_with_options(
        serde_json::to_string(&engine_files).unwrap(),
        r#"{"checkBasemapFiles":false}"#.to_string(),
    )
    .unwrap();
    let check: Value = serde_json::from_str(&check).unwrap();
    assert_eq!(check["errors"], json!([]));
}

/// ⑧ 从本章开始扮演：在 `saves/` 创建锚定该章时间/世界线/视角的新存档并激活。
#[test]
fn test_novel_start_play_from_chapter_creates_and_activates_save() {
    let tmp = TempGuard(temp_test_dir("start-play"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let sanguo = init_sanguo_workspace(&app_dir);

    let ws_raw = novel::create_chapter(
        &app_dir,
        &sanguo.id,
        "main".to_string(),
        "第一章 · 榜前相见".to_string(),
        json!({
            "anchor_time": "中平001年04月02日",
            "pov_group_id": "刘备",
            "scene_outline": "刘备立于涿县招军榜文前，准备结识张飞。"
        })
        .to_string(),
        "四月微风掠过涿县城门，刘备望着招军榜文思绪万千。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建测试章失败");
    let ws: Value = serde_json::from_str(&ws_raw).unwrap();
    let chap_id = ws["active_chapter_id"].as_str().unwrap().to_string();

    let custom_raw = novel::start_play_from_chapter(
        &app_dir,
        &sanguo.id,
        &chap_id,
        Some("榜前相见存档".to_string()),
    )
    .unwrap();
    let custom: Value = serde_json::from_str(&custom_raw).unwrap();
    assert_eq!(custom["save_name"], "榜前相见存档");

    let res_raw = novel::start_play_from_chapter(&app_dir, &sanguo.id, &chap_id, None)
        .expect("从章节开始扮演失败");
    let res: Value = serde_json::from_str(&res_raw).unwrap();
    assert_eq!(res["ok"], true);
    let new_save_id = res["save_id"].as_str().unwrap().to_string();
    assert_eq!(res["save_name"], "扮演 · 第一章 · 榜前相见");
    assert_eq!(res["seed"]["roleplay"], "刘备");
    assert_eq!(res["seed"]["time"], "中平001年04月02日");

    // 核实新存档已落盘且已成为世界当前激活存档
    let wdir = storage::world_dir(&app_dir, &sanguo.id).unwrap();
    let meta = storage::read_world_meta(&wdir).unwrap();
    assert_eq!(meta.active_save_id, new_save_id);
    assert_eq!(meta.current_time, "中平001年04月02日");

    let saves = storage::list_saves(&app_dir, &sanguo.id).unwrap();
    assert!(saves
        .iter()
        .any(|s| s.save_id == new_save_id && s.is_active));

    let session_raw = storage::load_world_session_json(&app_dir, &sanguo.id).unwrap();
    let session: Value = serde_json::from_str(&session_raw).unwrap();
    assert_eq!(session["save"]["save_id"], new_save_id);
    let narration = session["save"]["floors"][0]["narration"].as_str().unwrap();
    assert!(narration.contains("来源章节：第一章 · 榜前相见"));
    assert!(!session["save"]["chat_lines"].as_array().unwrap().is_empty());
    for text in [
        res["save_name"].to_string(),
        narration.to_string(),
        session["save"]["chat_lines"].to_string(),
    ] {
        assert!(!text.contains("试戏") && !text.contains("游玩"), "{text}");
    }
}

/// ⑨ 章末记账遇非法提案（违禁字段/未声明取值）原子拒写，磁盘世界书与章节 `已记账: false` 保持原样。
#[test]
fn test_novel_sync_rejects_invalid_proposal_without_touching_disk() {
    let tmp = TempGuard(temp_test_dir("sync-reject"));
    let app_dir = tmp.0.to_string_lossy().to_string();
    let world = storage::create_sandbox_world(
        &app_dir,
        "拒写验证".to_string(),
        "海雾小镇".to_string(),
        "林墨".to_string(),
        "海雾漫过石堤。".to_string(),
    )
    .expect("创建沙盒世界失败");

    let ws_raw = novel::create_chapter(
        &app_dir,
        &world.id,
        "main".to_string(),
        "第一章 · 潮声".to_string(),
        json!({"anchor_time": "ER0001-01-01"}).to_string(),
        "潮声轻拍石堤。".to_string(),
        None,
        None,
        None,
    )
    .expect("创建章节失败");
    let ws: Value = serde_json::from_str(&ws_raw).unwrap();
    let chap_id = ws["active_chapter_id"].as_str().unwrap().to_string();

    let bad_proposal = json!({
        "newRoles": [],
        "newEntries": [
            {
                "库名": "不存在的库",
                "id": "非法条目"
            }
        ],
        "dynamicEvents": [],
        "confirmEvents": []
    });
    let res_raw = novel::apply_sync_proposal(
        &app_dir,
        &world.id,
        &chap_id,
        bad_proposal.to_string(),
        false,
    )
    .expect("调用章末记账失败");
    let res: Value = serde_json::from_str(&res_raw).unwrap();
    assert_eq!(res["ok"], false);
    assert!(!res["errors"].as_array().unwrap().is_empty());

    // 确认磁盘章节依然为 synced: false
    let wdir = storage::world_dir(&app_dir, &world.id).unwrap();
    let md_after = fs::read_to_string(wdir.join(format!("files/novel/{chap_id}"))).unwrap();
    assert!(md_after.contains("synced: false"));
}
