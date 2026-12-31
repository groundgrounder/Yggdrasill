use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use ygg_rust_core::api::agent::{
    rollback_turn_snapshot, run_turn, AgentProjectTarget, AgentRunRequest, AgentStreamEvent,
    AgentToolProtocol,
};
use ygg_rust_core::{engine, storage, workspace};

const VALID_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
];

const VALID_JPEG: &[u8] = &[
    0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0xFF, 0xD9,
];

const VALID_WEBP: &[u8] = &[
    b'R', b'I', b'F', b'F', 0x14, 0x00, 0x00, 0x00, b'W', b'E', b'B', b'P', b'V', b'P', b'8', b' ',
    0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
];

const SAFE_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="var(--ygg-paper, #f7f4ee)"/><path d="M 100 400 Q 600 200 1100 400" stroke="var(--ygg-water, #c8d8e4)" stroke-width="18" fill="none"/><text x="600" y="380" font-size="24">长河</text></svg>"##;

const DANGEROUS_SVG_SCRIPT: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script></svg>"#;

struct TempDir(PathBuf);

impl TempDir {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(storage::generate_id(&format!(
            "ygg-{prefix}-{}",
            std::process::id()
        )));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn write(&self, rel: &str, bytes: impl AsRef<[u8]>) -> PathBuf {
        let path = self.0.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, bytes).unwrap();
        path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn spatial_worldbook_files() -> BTreeMap<String, String> {
    let mut files = storage::read_world_files_dir(&repo_root().join("test/fixtures/雾港")).unwrap();
    files.insert(
        "世界书/设定/空间.yaml".into(),
        concat!(
            "基准单位: 步\n",
            "单位换算:\n",
            "  步: 1\n",
            "  里: 300\n",
            "时间基准: 时辰\n",
            "行程速率:\n",
            "  步行: 10里/时辰\n",
            "  骑行: 30里/时辰\n",
            "默认行程: 步行\n",
            "地形系数:\n",
            "  官道: 1.0\n",
            "  水路: 0.8\n",
        )
        .into(),
    );
    files.insert(
        "世界书/地点/北湾/北湾.txt".into(),
        concat!(
            "地点ID: 北湾\n",
            "类型: 海域\n",
            "坐标: [0里, 0里]\n",
            "通道:\n",
            "  - 目标: 南湾\n",
            "    地形: 水路\n",
            "概况: 两岬环抱的冷水海湾，湾口暗礁在落潮时露出水面。\n",
        )
        .into(),
    );
    files.insert(
        "世界书/地点/南湾/南湾.txt".into(),
        concat!(
            "地点ID: 南湾\n",
            "类型: 海域\n",
            "坐标: [100里, 20里]\n",
            "概况: 商船云集的暖水锚地。\n",
        )
        .into(),
    );
    files
}

#[test]
fn maps_workspace_scan_import_and_security_guards() {
    let tmp = TempDir::new("maps-ws-sec");
    let app = tmp.0.join("app");
    let project = tmp.0.join("project");
    fs::create_dir_all(&app).unwrap();
    fs::create_dir_all(&project).unwrap();
    for (k, v) in spatial_worldbook_files() {
        let p = project.join(&k);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, v).unwrap();
    }

    let root_str = project.to_str().unwrap();
    let app_str = app.to_str().unwrap();

    // 1. 合法 SVG / PNG / JPEG / WebP 均可通过 bytes 或 source_path 成功导入 地图/
    let svg_res: Value = serde_json::from_str(
        &workspace::workspace_import_basemap(
            root_str,
            None,
            Some(SAFE_SVG.as_bytes()),
            "地图/world.svg",
        )
        .expect("合法 SVG 应允许导入"),
    )
    .unwrap();
    assert_eq!(svg_res["ok"], true);
    assert_eq!(svg_res["mapFile"], "world.svg");
    assert_eq!(svg_res["kind"], "svg");

    let src_png = tmp.write("incoming/terrain.png", VALID_PNG);
    let png_res: Value = serde_json::from_str(
        &workspace::workspace_import_basemap(
            root_str,
            Some(src_png.to_str().unwrap()),
            None,
            "地图/terrain.png",
        )
        .expect("合法 PNG 应允许导入"),
    )
    .unwrap();
    assert_eq!(png_res["kind"], "bitmap");
    assert_eq!(png_res["mapFile"], "terrain.png");

    let jpg_res: Value = serde_json::from_str(
        &workspace::workspace_import_basemap(root_str, None, Some(VALID_JPEG), "地图/photo.jpg")
            .expect("合法 JPEG 应允许导入"),
    )
    .unwrap();
    assert_eq!(jpg_res["kind"], "bitmap");

    let webp_res: Value = serde_json::from_str(
        &workspace::workspace_import_basemap(root_str, None, Some(VALID_WEBP), "地图/tile.webp")
            .expect("合法 WebP 应允许导入"),
    )
    .unwrap();
    assert_eq!(webp_res["kind"], "bitmap");

    // 2. workspace_open_local 识别 地图/ 分区：SVG 进入文本 files，位图仅进入 nodes 与 fingerprints
    let snap: Value =
        serde_json::from_str(&workspace::workspace_open_local(app_str, root_str).unwrap()).unwrap();
    assert!(snap["files"]["地图/world.svg"].is_string());
    assert!(snap["files"].get("地图/terrain.png").is_none());
    assert!(snap["fingerprints"]["地图/terrain.png"].is_string());
    let nodes = snap["nodes"].as_array().unwrap();
    let png_node = nodes
        .iter()
        .find(|n| n["path"] == "地图/terrain.png")
        .expect("nodes 应列出位图底图");
    assert_eq!(png_node["section"], "maps");

    // 3. workspace_read_binary_file 正常读取与安全拦截
    assert_eq!(
        workspace::workspace_read_binary_file(root_str, "地图/terrain.png").unwrap(),
        VALID_PNG
    );
    assert!(workspace::workspace_read_binary_file(root_str, "../outside.png").is_err());
    assert!(workspace::workspace_read_binary_file(root_str, "未受管/secret.bin").is_err());

    // 4. 危险 SVG、伪造魔数、越界路径、隐藏段、Windows 保留名、超限体积、符号链接全部拒绝
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(DANGEROUS_SVG_SCRIPT.as_bytes()),
        "地图/evil.svg",
    )
    .is_err());
    assert!(!project.join("地图/evil.svg").exists());

    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(b"not a real png header at all"),
        "地图/fake.png",
    )
    .is_err());
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(b"not a real jpeg"),
        "地图/fake.jpg",
    )
    .is_err());
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(b"RIFF\x00\x00\x00\x00FAKE"),
        "地图/fake.webp",
    )
    .is_err());
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(VALID_PNG),
        "世界书/wrong_dir.png",
    )
    .is_err());
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(VALID_PNG),
        "地图/../escape.png",
    )
    .is_err());
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(VALID_PNG),
        "地图/.hidden.png",
    )
    .is_err());
    assert!(
        workspace::workspace_import_basemap(root_str, None, Some(VALID_PNG), "地图/CON.png",)
            .is_err()
    );

    // 超限 SVG (> 2 MB) 与超限位图 (> 16 MB) 拒绝
    let huge_svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\"><!--{}--></svg>",
        "a".repeat(2 * 1024 * 1024 + 64)
    );
    assert!(workspace::workspace_import_basemap(
        root_str,
        None,
        Some(huge_svg.as_bytes()),
        "地图/huge.svg",
    )
    .is_err());
    let mut huge_png = VALID_PNG.to_vec();
    huge_png.resize(16 * 1024 * 1024 + 32, 0);
    assert!(
        workspace::workspace_import_basemap(root_str, None, Some(&huge_png), "地图/huge.png",)
            .is_err()
    );

    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let outside_file = tmp.write("outside_real.png", VALID_PNG);
        let src_link = tmp.0.join("incoming/link.png");
        symlink(&outside_file, &src_link).unwrap();
        assert!(workspace::workspace_import_basemap(
            root_str,
            Some(src_link.to_str().unwrap()),
            None,
            "地图/from_link.png",
        )
        .is_err());

        let dst_link = project.join("地图/sym_read.png");
        symlink(&outside_file, &dst_link).unwrap();
        assert!(workspace::workspace_read_binary_file(root_str, "地图/sym_read.png").is_err());
    }
}

#[test]
fn quickjs_basemap_canvas_validate_calibrate_and_visuals() {
    let mut files = spatial_worldbook_files();
    files.insert("地图/world.svg".into(), SAFE_SVG.into());
    let files_json = serde_json::to_string(&files).unwrap();

    // 1. ide_map_basemap_canvas 返回精确像素对照表
    let canvas: Value = serde_json::from_str(
        &engine::ide_map_basemap_canvas(
            files_json.clone(),
            json!({"width": 1200, "height": 800}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(canvas["ok"], true);
    assert_eq!(canvas["viewBox"]["attr"], "0 0 1200 800");
    let nodes = canvas["nodes"].as_array().unwrap();
    assert!(nodes
        .iter()
        .any(|n| n["id"] == "北湾" && n["svgPos"][0].is_number() && n["svgPos"][1].is_number()));
    assert!(nodes
        .iter()
        .any(|n| n["id"] == "南湾" && n["svgPos"][0].is_number() && n["svgPos"][1].is_number()));

    // 2. ide_validate_safe_svg 正确放行安全 SVG 并拦截危险 SVG
    let ok_svg: Value =
        serde_json::from_str(&engine::ide_validate_safe_svg(SAFE_SVG.into()).unwrap()).unwrap();
    assert_eq!(ok_svg["ok"], true);
    let bad_svg: Value =
        serde_json::from_str(&engine::ide_validate_safe_svg(DANGEROUS_SVG_SCRIPT.into()).unwrap())
            .unwrap();
    assert_eq!(bad_svg["ok"], false);

    // 3. ide_calibrate_basemap_bounds 两点校准与标尺校准
    let calib_two: Value = serde_json::from_str(
        &engine::ide_calibrate_basemap_bounds(
            json!({
                "mode": "two_points",
                "imageWidth": 1000,
                "imageHeight": 500,
                "anchorA": {"px": 0, "py": 500, "worldX": 0, "worldY": 0},
                "anchorB": {"px": 1000, "py": 0, "worldX": 30000, "worldY": 15000}
            })
            .to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(calib_two["ok"], true);
    let b_two: Vec<f64> = calib_two["boundsBase"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    assert_eq!(b_two, vec![0.0, 0.0, 30000.0, 15000.0]);

    let calib_ruler: Value = serde_json::from_str(
        &engine::ide_calibrate_basemap_bounds(
            json!({
                "mode": "ruler",
                "imageWidth": 800,
                "imageHeight": 400,
                "pointA": {"px": 200, "py": 200},
                "pointB": {"px": 600, "py": 200},
                "knownDistanceBase": 4000,
                "centerWorldX": 0,
                "centerWorldY": 0
            })
            .to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(calib_ruler["ok"], true);
    let b_ruler: Vec<f64> = calib_ruler["boundsBase"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    assert_eq!(b_ruler, vec![-4000.0, -2000.0, 4000.0, 2000.0]);

    // 4. ide_update_location_spatial(setBasemap / clearBasemap) + ide_build_world_visuals 透出 rootBasemap
    let set_res: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            files_json,
            json!({
                "action": "setBasemap",
                "file": "terrain.png",
                "bounds": ["-20里", "-20里", "120里", "60里"]
            })
            .to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(set_res["ok"], true);
    let out_file = set_res["file"].as_str().unwrap().to_string();
    let out_content = set_res["content"].as_str().unwrap().to_string();
    files.insert(out_file.clone(), out_content);

    let visuals: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(serde_json::to_string(&files).unwrap(), "{}".into())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(visuals["worldMap"]["rootBasemap"]["file"], "terrain.png");
    assert_eq!(visuals["worldMap"]["rootBasemap"]["valid"], true);

    // 5. ide_inspect_project 透传 existingBinaryPaths：存在合法位图时 0 错，缺失位图精准报错
    let inspect_missing: Value = serde_json::from_str(
        &engine::ide_inspect_project(serde_json::to_string(&files).unwrap(), "{}".into()).unwrap(),
    )
    .unwrap();
    assert!(
        inspect_missing["summary"]["errorCount"].as_u64().unwrap() > 0,
        "缺失位图时应报底图缺失错误：{inspect_missing}"
    );

    let inspect_present: Value = serde_json::from_str(
        &engine::ide_inspect_project(
            serde_json::to_string(&files).unwrap(),
            json!({"existingBinaryPaths": ["地图/terrain.png"]}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(
        inspect_present["summary"]["errorCount"].as_u64(),
        Some(0),
        "提供 existingBinaryPaths 后应 0 错误：{inspect_present}"
    );

    // 解除绑定 clearBasemap 后 rootBasemap 为 null
    let clear_res: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            serde_json::to_string(&files).unwrap(),
            json!({"action": "clearBasemap"}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(clear_res["ok"], true);
    files.insert(
        clear_res["file"].as_str().unwrap().to_string(),
        clear_res["content"].as_str().unwrap().to_string(),
    );
    let visuals_cleared: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(serde_json::to_string(&files).unwrap(), "{}".into())
            .unwrap(),
    )
    .unwrap();
    assert!(visuals_cleared["worldMap"]["rootBasemap"].is_null());
}

struct MockReply {
    body: String,
}

impl MockReply {
    fn sse(frames: Vec<Value>) -> Self {
        let mut body = frames
            .into_iter()
            .map(|frame| format!("data: {frame}\r\n\r\n"))
            .collect::<String>();
        body.push_str("data: [DONE]\r\n\r\n");
        Self { body }
    }

    fn blocks(calls: &[(&str, Value)]) -> Self {
        let content = calls
            .iter()
            .map(|(name, args)| {
                let call = json!({"name": name, "arguments": args});
                format!("<ygg_tool_call>{call}</ygg_tool_call>")
            })
            .collect::<String>();
        Self::text(&content)
    }

    fn text(msg: &str) -> Self {
        Self::sse(vec![json!({"choices": [{"delta": {"content": msg}}]})])
    }
}

async fn start_mock_llm(replies: Vec<MockReply>) -> (String, JoinHandle<Vec<Value>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
    let handle = tokio::spawn(async move {
        let mut requests = Vec::new();
        for reply in replies {
            let (mut socket, _) = tokio::time::timeout(Duration::from_secs(30), listener.accept())
                .await
                .unwrap()
                .unwrap();
            let mut req = Vec::new();
            let mut buf = [0u8; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                req.extend_from_slice(&buf[..n]);
                if let Some(pos) = req.windows(4).position(|w| w == b"\r\n\r\n") {
                    break pos + 4;
                }
            };
            let headers = String::from_utf8_lossy(&req[..body_start]);
            let content_len: usize = headers
                .lines()
                .find_map(|line| {
                    let (k, v) = line.split_once(':')?;
                    k.eq_ignore_ascii_case("content-length")
                        .then(|| v.trim().parse().unwrap())
                })
                .unwrap_or(0);
            while req.len() < body_start + content_len {
                let n = socket.read(&mut buf).await.unwrap();
                if n == 0 {
                    break;
                }
                req.extend_from_slice(&buf[..n]);
            }
            requests
                .push(serde_json::from_slice(&req[body_start..body_start + content_len]).unwrap());
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                reply.body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(reply.body.as_bytes()).await.unwrap();
        }
        requests
    });
    (endpoint, handle)
}

#[tokio::test]
async fn deepseek_reasoning_replays_across_map_canvas_and_atomic_svg_save() {
    const ROOT: &str = "世界书/地点/地点.txt";
    const MAP: &str = "地图/deepseek.svg";
    let tmp = TempDir::new("deepseek-map");
    let project = tmp.0.join("project");
    let app = tmp.0.join("app");
    fs::create_dir_all(&app).unwrap();
    let files = spatial_worldbook_files();
    for (path, content) in &files {
        tmp.write(&format!("project/{path}"), content);
    }
    let original = fs::read(project.join(ROOT)).unwrap();
    let expected_canvas: Value = serde_json::from_str(
        &engine::ide_map_basemap_canvas(
            serde_json::to_string(&files).unwrap(),
            json!({"width": 1200, "height": 800}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(expected_canvas["ok"], true);

    let canvas_args = json!({"parent_id":"__world__","width":1200,"height":800});
    let save_args = json!({
        "file":"deepseek.svg","location_id":"__world__",
        "svg_content":SAFE_SVG,"bounds":expected_canvas["boundsFormatted"]
    });
    let call = |id, name, args: &Value| {
        json!({
            "index":0,"id":id,"type":"function",
            "function":{"name":name,"arguments":args.to_string()}
        })
    };
    let finish = json!({"choices":[{"delta":{},"finish_reason":"tool_calls"}]});
    let (endpoint, server) = start_mock_llm(vec![
        MockReply::sse(vec![
            json!({"choices":[{"delta":{"reasoning_content":"先确认范围，"}}]}),
            json!({"choices":[{"delta":{
                "reasoning_content":"再按坐标绘制。", "reasoning":"ignored alias",
                "tool_calls":[call("canvas", "ygg_map_canvas", &canvas_args)]
            }}]}),
            finish.clone(),
        ]),
        MockReply::sse(vec![
            json!({"choices":[{"delta":{
                "reasoning_content":"", "tool_calls":[call("save", "ygg_map_save_svg_basemap", &save_args)]
            }}]}),
            finish,
        ]),
        MockReply::text("底图已保存。"),
    ]).await;
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };
    let request = AgentRunRequest {
        run_id: storage::generate_id("run-deepseek-map"),
        app_data_dir: app.to_str().unwrap().into(),
        target: target.clone(),
        user_prompt: "绘制一张 SVG 底图".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: endpoint,
            model: "deepseek-flash".into(),
            reasoning_effort: Some("high".into()),
            api_key: "mock-deepseek-key".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::Native),
        max_steps: None,
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };
    let mut events = Vec::new();
    run_turn(request, |event| events.push(event)).await;
    assert!(
        matches!(events.last(), Some(AgentStreamEvent::Done { steps: 3, summary, .. })
        if summary == "底图已保存。"),
        "{events:?}"
    );
    let requests = server.await.unwrap();
    let system = requests[0]["messages"][0]["content"].as_str().unwrap();
    let (canvas_instruction, save_instruction) =
        system.split_once("ygg_map_save_svg_basemap").unwrap();
    for field in [
        "ygg_map_canvas",
        "viewBox",
        "boundsFormatted",
        "nodes[].svgPos",
        "themeTokens",
        "var(--ygg-paper)",
        "var(--ygg-land)",
        "var(--ygg-water)",
        "var(--ygg-ink)",
        "var(--ygg-ink-muted)",
        "var(--ygg-accent)",
        "var(--ygg-border)",
        "严禁硬编码浅色或白色背景",
        "#F7F4EE",
        "#FFFFFF",
        "暗色主题",
        "只画地理底图本身",
        "不要重复绘制",
        "指北针",
        "比例尺",
        "地点圆点",
        "图例框",
        "原始坐标",
    ] {
        assert!(canvas_instruction.contains(field), "{field}");
    }
    assert!(save_instruction.contains("boundsFormatted"));
    assert!(save_instruction.contains("自动绑定"));
    assert_eq!(requests[0]["reasoning_effort"], "high");
    let definitions: Vec<_> = requests[0]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| &tool["function"])
        .filter(|tool| tool["name"].as_str().unwrap().starts_with("ygg_map_"))
        .collect();
    assert_eq!(definitions.len(), 5);
    for tool in definitions {
        let properties = tool["parameters"]["properties"].as_object().unwrap();
        for (name, property) in properties {
            assert!(
                property["description"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty()),
                "{}: {name}",
                tool["name"]
            );
        }
        if tool["name"] == "ygg_map_save_svg_basemap" {
            let bounds = &properties["bounds"];
            assert_eq!(bounds["items"], json!({"type":"string"}));
            assert_eq!(bounds["minItems"], 4);
            assert_eq!(bounds["maxItems"], 4);
            assert!(bounds["description"]
                .as_str()
                .unwrap()
                .contains("boundsFormatted"));
        }
    }
    let messages = &requests[1]["messages"];
    assert_eq!(
        messages[2]["reasoning_content"],
        "先确认范围，再按坐标绘制。"
    );
    assert!(messages[2].get("reasoning").is_none());
    assert_eq!(messages[3]["tool_call_id"], "canvas");
    let canvas: Value = serde_json::from_str(messages[3]["content"].as_str().unwrap()).unwrap();
    assert_eq!(canvas["ok"], true);
    assert_eq!(canvas["boundsFormatted"], save_args["bounds"]);
    assert_eq!(canvas["viewBox"]["attr"], "0 0 1200 800");
    assert!(canvas["nodes"].as_array().unwrap().iter().any(|n| {
        n["svgPos"]
            .as_array()
            .is_some_and(|coords| coords.len() == 2)
    }));
    assert_eq!(canvas["themeTokens"], expected_canvas["themeTokens"]);
    assert_eq!(requests[2]["messages"][4]["reasoning_content"], "");

    assert_eq!(fs::read_to_string(project.join(MAP)).unwrap(), SAFE_SVG);
    assert!(fs::read_to_string(project.join(ROOT))
        .unwrap()
        .contains("deepseek.svg"));
    let summary = events
        .iter()
        .find_map(|event| match event {
            AgentStreamEvent::TurnChangesReady { summary } => Some(summary),
            _ => None,
        })
        .unwrap();
    assert_eq!(summary.files.len(), 2);
    for path in [ROOT, MAP] {
        assert!(summary.files.iter().any(|file| file.path == path));
    }
    let rollback =
        rollback_turn_snapshot(app.to_str().unwrap(), &target, &summary.snapshot_id).unwrap();
    assert!(rollback.rolled_back);
    assert!(!project.join(MAP).exists());
    assert_eq!(fs::read(project.join(ROOT)).unwrap(), original);
}

#[tokio::test]
async fn agent_map_tools_end_to_end_and_atomic_rollback() {
    let tmp = TempDir::new("agent-map-e2e");
    let app = tmp.0.join("app");
    let project = tmp.0.join("project");
    fs::create_dir_all(&app).unwrap();
    fs::create_dir_all(&project).unwrap();
    for (k, v) in spatial_worldbook_files() {
        let p = project.join(&k);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, v).unwrap();
    }
    // 额外在 北湾 绑定一张合法本地 PNG 位图底图，测试 ygg_check 感知位图 + SVG 双底图 0 误报
    fs::create_dir_all(project.join("地图")).unwrap();
    fs::write(project.join("地图/city.png"), VALID_PNG).unwrap();
    fs::write(
        project.join("世界书/地点/北湾/北湾.txt"),
        concat!(
            "地点ID: 北湾\n",
            "类型: 海域\n",
            "坐标: [0里, 0里]\n",
            "通道:\n",
            "  - 目标: 南湾\n",
            "    地形: 水路\n",
            "底图:\n",
            "  文件: city.png\n",
            "  范围: [-10里, -10里, 10里, 10里]\n",
            "概况: 两岬环抱的冷水海湾，湾口暗礁在落潮时露出水面。\n",
        ),
    )
    .unwrap();

    let original_root_loc = fs::read_to_string(project.join("世界书/地点/地点.txt")).unwrap();

    let replies = vec![
        // 第 1 步：只读 4 工具（树、测距、切片、画布对照表）
        MockReply::blocks(&[
            ("ygg_map_tree", json!({})),
            (
                "ygg_map_distance",
                json!({"from_id": "北湾", "to_id": "南湾"}),
            ),
            ("ygg_map_slice", json!({"focus_id": "北湾"})),
            (
                "ygg_map_canvas",
                json!({"width": 1200, "height": 800, "parent_id": null}),
            ),
        ]),
        // 第 2 步：恶意 SVG 拦截（save_svg_basemap 与 write_file 均必须拒写不落盘）
        MockReply::blocks(&[
            (
                "ygg_map_save_svg_basemap",
                json!({
                    "file": "evil.svg",
                    "bounds": ["-20里", "-20里", "120里", "60里"],
                    "svg_content": DANGEROUS_SVG_SCRIPT
                }),
            ),
            (
                "write_file",
                json!({
                    "path": "地图/unsafe-direct.svg",
                    "content": DANGEROUS_SVG_SCRIPT
                }),
            ),
        ]),
        // 第 3 步：合法保存世界根层 SVG 底图 + 校验 edit_file 拒写危险事件属性 + ygg_check 0 错误
        MockReply::blocks(&[
            (
                "ygg_map_save_svg_basemap",
                json!({
                    "file": "world-basemap.svg",
                    "bounds": [-6000, -6000, 36000, 18000],
                    "location_id": null,
                    "svg_content": SAFE_SVG
                }),
            ),
            (
                "edit_file",
                json!({
                    "path": "地图/world-basemap.svg",
                    "old_text": "<rect ",
                    "new_text": "<rect onload=\"alert(1)\" "
                }),
            ),
            ("ygg_check", json!({})),
            (
                "ygg_map_save_svg_basemap",
                json!({
                    "file":null,"svg_content":SAFE_SVG,"bounds":["-10", "-10", "10", "10"]
                }),
            ),
        ]),
        MockReply::text("已完成世界底图绘制并通过校验。"),
    ];

    let (endpoint, server) = start_mock_llm(replies).await;
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };
    let request = AgentRunRequest {
        run_id: storage::generate_id("run-map"),
        app_data_dir: app.to_str().unwrap().into(),
        target: target.clone(),
        user_prompt: "请查看地图并绘制世界根层底图".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: endpoint,
            model: "mock-map".into(),
            api_key: "sk-mock".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::PromptFallback),
        max_steps: Some(8),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };

    let mut events = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(60),
        run_turn(request, |ev| events.push(ev)),
    )
    .await
    .unwrap();
    server.await.unwrap();

    assert!(
        matches!(events.last(), Some(AgentStreamEvent::Done { .. })),
        "末尾事件应为 Done：{:?}",
        events.last()
    );

    let tool_results: Vec<(String, bool, Value)> = events
        .iter()
        .filter_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished {
                name,
                ok,
                output_json,
                ..
            } => Some((
                name.clone(),
                *ok,
                serde_json::from_str(output_json).unwrap_or_else(|_| json!({"raw": output_json})),
            )),
            _ => None,
        })
        .collect();

    assert_eq!(tool_results.len(), 10, "工具调用结果：{tool_results:?}");
    // 1..4 只读地图工具全部成功
    assert!(
        tool_results[0].0 == "ygg_map_tree" && tool_results[0].1,
        "{:?}",
        tool_results[0]
    );
    assert!(
        tool_results[1].0 == "ygg_map_distance" && tool_results[1].1,
        "{:?}",
        tool_results[1]
    );
    assert!(
        tool_results[2].0 == "ygg_map_slice" && tool_results[2].1,
        "{:?}",
        tool_results[2]
    );
    assert!(
        tool_results[3].0 == "ygg_map_canvas" && tool_results[3].1,
        "{:?}",
        tool_results[3]
    );
    assert_eq!(tool_results[3].2["viewBox"]["attr"], "0 0 1200 800");

    // 5..6 恶意 SVG 被拒且不落盘
    assert!(tool_results[4].0 == "ygg_map_save_svg_basemap" && !tool_results[4].1);
    assert!(tool_results[5].0 == "write_file" && !tool_results[5].1);
    assert!(!project.join("地图/evil.svg").exists());
    assert!(!project.join("地图/unsafe-direct.svg").exists());

    // 7 合法保存 SVG 底图成功并同时写盘两个文件
    assert!(tool_results[6].0 == "ygg_map_save_svg_basemap" && tool_results[6].1);
    assert!(project.join("地图/world-basemap.svg").is_file());
    let updated_root_loc = fs::read_to_string(project.join("世界书/地点/地点.txt")).unwrap();
    assert!(updated_root_loc.contains("world-basemap.svg"));

    // 8 edit_file 注入事件属性被拒且不破坏原文件
    assert!(tool_results[7].0 == "edit_file" && !tool_results[7].1);
    assert_eq!(
        fs::read_to_string(project.join("地图/world-basemap.svg")).unwrap(),
        SAFE_SVG
    );

    // 9 ygg_check 面对合法位图 city.png + 合法 SVG world-basemap.svg 返回 0 错误
    assert!(tool_results[8].0 == "ygg_check" && tool_results[8].1);
    assert_eq!(
        tool_results[8].2["summary"]["错误"].as_u64(),
        Some(0),
        "ygg_check 应为 0 错误：{}",
        tool_results[8].2
    );
    assert!(!tool_results[9].1);
    assert_eq!(tool_results[9].2["error"], "参数 file 的类型或范围无效");

    // 验证同一 TurnSnapshot 包含双文件且一键原子撤销干净还原
    let summary = events
        .iter()
        .find_map(|ev| match ev {
            AgentStreamEvent::TurnChangesReady { summary } => Some(summary.clone()),
            _ => None,
        })
        .expect("应产出 TurnChangesReady 摘要");
    let changed_paths: Vec<&str> = summary.files.iter().map(|f| f.path.as_str()).collect();
    assert!(
        changed_paths.contains(&"地图/world-basemap.svg")
            && changed_paths.contains(&"世界书/地点/地点.txt"),
        "单轮快照应同时记录 SVG 与地点绑定文件：{changed_paths:?}"
    );

    let rollback =
        rollback_turn_snapshot(app.to_str().unwrap(), &target, &summary.snapshot_id).unwrap();
    assert!(rollback.restored_paths.len() >= 2);
    assert!(
        !project.join("地图/world-basemap.svg").exists(),
        "撤销后新增的 SVG 底图应被移除"
    );
    assert_eq!(
        fs::read_to_string(project.join("世界书/地点/地点.txt")).unwrap(),
        original_root_loc,
        "撤销后 地点/地点.txt 应精确还原"
    );

    // 删除已绑定的位图 city.png 并放入恶意 SVG 绑定后，验证 Agent 的 ygg_check 精准报错
    fs::remove_file(project.join("地图/city.png")).unwrap();
    fs::write(project.join("地图/bad.svg"), DANGEROUS_SVG_SCRIPT).unwrap();
    fs::write(
        project.join("世界书/地点/地点.txt"),
        "底图:\n  文件: bad.svg\n  范围: [0里, 0里, 10里, 10里]\n说明: 测试危险底图。\n",
    )
    .unwrap();
    let (ep2, srv2) = start_mock_llm(vec![
        MockReply::blocks(&[("ygg_check", json!({}))]),
        MockReply::text("检查完毕。"),
    ])
    .await;
    let req2 = AgentRunRequest {
        run_id: storage::generate_id("run-map-err"),
        app_data_dir: app.to_str().unwrap().into(),
        target: target.clone(),
        user_prompt: "校验当前项目".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: ep2,
            model: "mock-map".into(),
            api_key: "sk-mock".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::PromptFallback),
        max_steps: Some(4),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };
    let mut events2 = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(30),
        run_turn(req2, |ev| events2.push(ev)),
    )
    .await
    .unwrap();
    srv2.await.unwrap();
    let check_out: Value = events2
        .iter()
        .find_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished {
                name, output_json, ..
            } if name == "ygg_check" => Some(serde_json::from_str(output_json).unwrap()),
            _ => None,
        })
        .expect("应返回 ygg_check 结果");
    let err_count = check_out["summary"]["错误"].as_u64().unwrap_or(0);
    assert!(
        err_count >= 2,
        "缺失位图 city.png 与恶意 SVG bad.svg 均应被 ygg_check 精准报出：{check_out}"
    );
    let err_text = check_out.to_string();
    assert!(err_text.contains("city.png"), "应报出缺失位图：{err_text}");
    assert!(err_text.contains("bad.svg"), "应报出危险 SVG：{err_text}");
}
