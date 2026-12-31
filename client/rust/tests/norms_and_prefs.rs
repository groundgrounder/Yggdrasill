use std::fs;
use std::io::Read;
use std::path::PathBuf;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use ygg_rust_core::api::agent::{
    rollback_turn_snapshot, run_turn, AgentProjectTarget, AgentRunRequest, AgentStreamEvent,
    AgentToolProtocol,
};
use ygg_rust_core::{mcp, norms, novel, package, storage, workspace};

const EXPECTED_FINGERPRINT: &str =
    "a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960";

struct TempEnv {
    root: PathBuf,
    app: PathBuf,
}

impl TempEnv {
    fn new(label: &str) -> Self {
        let root = std::env::temp_dir().join(storage::generate_id(&format!(
            "ygg-norms-{label}-{}",
            std::process::id()
        )));
        let app = root.join("app");
        fs::create_dir_all(&app).unwrap();
        Self { root, app }
    }

    fn app_str(&self) -> &str {
        self.app.to_str().unwrap()
    }
}

impl Drop for TempEnv {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn read_png_chara_json(png_bytes: &[u8]) -> Value {
    assert_eq!(&png_bytes[..8], b"\x89PNG\r\n\x1a\n");
    let mut pos = 8usize;
    while pos + 8 <= png_bytes.len() {
        let len = u32::from_be_bytes(png_bytes[pos..pos + 4].try_into().unwrap()) as usize;
        let kind = &png_bytes[pos + 4..pos + 8];
        let data = &png_bytes[pos + 8..pos + 8 + len];
        if kind == b"tEXt" {
            if let Some(nul) = data.iter().position(|&b| b == 0) {
                let keyword = &data[..nul];
                if keyword == b"chara" {
                    let b64 = std::str::from_utf8(&data[nul + 1..]).unwrap();
                    let raw = B64.decode(b64).unwrap();
                    return serde_json::from_slice(&raw).unwrap();
                }
            }
        }
        pos += 12 + len;
    }
    panic!("PNG missing tEXt chara chunk");
}

fn card_bundle_literal(card_json: &Value) -> String {
    card_json.to_string()
}

#[test]
fn norms_crud_layering_config_reset_and_security() {
    let env = TempEnv::new("crud");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "雾港纪事".into(),
        "潮湿的港口城市。".into(),
        "林岚".into(),
        "汽笛响起。".into(),
    )
    .unwrap();

    // 初始概览含 1 套文本规范 + 6 套文风 + 2 套旁白
    let ov: Value = serde_json::from_str(
        &norms::load_overview_json(env.app_str(), Some(&world.id), None).unwrap(),
    )
    .unwrap();
    assert_eq!(ov["presets"]["文本规范"].as_array().unwrap().len(), 1);
    assert_eq!(ov["presets"]["文风"].as_array().unwrap().len(), 6);
    assert_eq!(ov["presets"]["旁白"].as_array().unwrap().len(), 2);

    // 导出内置底稿
    let builtin_raw = norms::export_builtin_markdown("文本规范", "内置默认").unwrap();
    let builtin: Value = serde_json::from_str(&builtin_raw).unwrap();
    assert_eq!(builtin["ok"], true);
    assert!(builtin["markdown"].as_str().unwrap().contains("破折号"));

    // 剥离结尾行动选项
    let ext_raw = norms::extract_turn_options(
        "雨停了，栈桥边只剩一盏灯。\n\n---\n你可以选择：\n1. 走向灯塔\n2. 回船舱整理行李\n3. 在桥头等待",
    )
    .unwrap();
    let ext: Value = serde_json::from_str(&ext_raw).unwrap();
    assert_eq!(ext["extracted"], true);
    assert_eq!(ext["cleanNarration"], "雨停了，栈桥边只剩一盏灯。");
    assert_eq!(ext["options"].as_array().unwrap().len(), 3);

    // 保存全局预设与同名作品预设，验证 project > global 覆盖
    norms::save_preset(
        env.app_str(),
        "global",
        Some(&world.id),
        None,
        "文本规范",
        "港湾规矩",
        &json!({"标题": "全局版", "简介": "全局复用"}).to_string(),
        "全局禁用比喻。",
    )
    .unwrap();
    norms::save_preset(
        env.app_str(),
        "project",
        Some(&world.id),
        None,
        "文本规范",
        "港湾规矩",
        &json!({"标题": "作品版", "简介": "本作覆写"}).to_string(),
        "作品禁止拖腔。",
    )
    .unwrap();
    let ov_layered: Value = serde_json::from_str(
        &norms::load_overview_json(env.app_str(), Some(&world.id), None).unwrap(),
    )
    .unwrap();
    let found = ov_layered["presets"]["文本规范"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "港湾规矩")
        .unwrap();
    assert_eq!(found["source"], "project");
    assert_eq!(found["meta"]["标题"], "作品版");

    // 绑定作品默认并删除作品预设 -> 自动重置 规范/配置.yaml
    norms::update_project_config(env.app_str(), Some(&world.id), None, "港湾规矩", "冷峻简练")
        .unwrap();
    let del: Value = serde_json::from_str(
        &norms::delete_preset(
            env.app_str(),
            "project",
            Some(&world.id),
            None,
            "文本规范",
            "港湾规矩",
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(del["configReset"], true);
    assert_eq!(del["config"]["文本规范"], "关闭");
    assert_eq!(del["config"]["文风"], "冷峻简练");

    // 拒绝非法路径穿越与保留名
    assert!(norms::save_preset(
        env.app_str(),
        "project",
        Some(&world.id),
        None,
        "文本规范",
        "../越界",
        "{}",
        "bad"
    )
    .is_err());
    assert!(norms::save_preset(
        env.app_str(),
        "global",
        None,
        None,
        "文本规范",
        "内置默认",
        "{}",
        "bad"
    )
    .is_err());

    // 拒绝符号链接越界读取
    #[cfg(unix)]
    {
        let secret = env.root.join("outside.md");
        fs::write(&secret, "SECRET").unwrap();
        let cat_dir = env.app.join("norms/文本规范");
        fs::create_dir_all(&cat_dir).unwrap();
        std::os::unix::fs::symlink(&secret, cat_dir.join("软链.md")).unwrap();
        assert!(norms::load_overview_json(env.app_str(), Some(&world.id), None).is_err());
    }
}

#[test]
fn storage_novel_three_tier_inheritance_and_png_excludes_norms() {
    let env = TempEnv::new("inherit");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "长川志".into(),
        "沿江小镇。".into(),
        "许舟".into(),
        "江水拍岸。".into(),
    )
    .unwrap();

    // 全局文风预设 + 作品自定义文本规范与默认绑定
    norms::save_preset(
        env.app_str(),
        "global",
        Some(&world.id),
        None,
        "文风",
        "江风散笔",
        &json!({"标题": "江风散笔", "人称": "第三人称", "篇幅": "约 500 字"}).to_string(),
        "写景疏朗，少用堆砌。",
    )
    .unwrap();
    norms::save_preset(
        env.app_str(),
        "project",
        Some(&world.id),
        None,
        "文本规范",
        "净笔",
        &json!({"标题": "净笔"}).to_string(),
        "禁用破折号与八股微表情。",
    )
    .unwrap();
    norms::save_preset(
        env.app_str(),
        "project",
        Some(&world.id),
        None,
        "旁白",
        "渡口说书",
        &json!({"称呼": "老渡", "身份": "江边说书人", "性格立场": "促狭克制", "口吻": "平实老练"})
            .to_string(),
        "只在转场时点评一句。",
    )
    .unwrap();
    norms::update_project_config(env.app_str(), Some(&world.id), None, "净笔", "江风散笔").unwrap();

    // 开局自定义 living=false + preferences
    let opened_raw = storage::create_save_with_opening(
        env.app_str(),
        &world.id,
        "净笔线".into(),
        json!({
            "living": false,
            "preferences": {
                "textNorms": "inherit",
                "turnOptions": true,
                "style": {"mode": "inherit"},
                "narratorPersona": {"enabled": true, "preset": "渡口说书"}
            }
        })
        .to_string(),
    )
    .unwrap();
    let opened: Value = serde_json::from_str(&opened_raw).unwrap();
    assert_eq!(opened["living"], false);
    assert_eq!(
        opened["preferences"]["narratorPersona"]["preset"],
        "渡口说书"
    );

    // 验证扮演上下文与后台提示词均注入三级规范与旁白隔离
    let ctx_raw =
        storage::prepare_turn_context(env.app_str(), &world.id, "望向江面。".into()).unwrap();
    let ctx: Value = serde_json::from_str(&ctx_raw).unwrap();
    let rendered = ctx["rendered"].as_str().unwrap();
    assert!(rendered.contains("禁用破折号与八股微表情。"), "{rendered}");
    assert!(rendered.contains("写景疏朗，少用堆砌。"), "{rendered}");
    assert!(rendered.contains("老渡"), "{rendered}");

    let keeper_raw = storage::prepare_bookkeeper_prompt(
        env.app_str(),
        &world.id,
        "望向江面。".into(),
        "江风吹动帆布。".into(),
    )
    .unwrap();
    let keeper: Value = serde_json::from_str(&keeper_raw).unwrap();
    assert_eq!(keeper["living"], false);
    assert!(keeper["system"].as_str().unwrap().contains("老渡"));

    // 更新存档偏好
    let updated_raw = storage::update_save_preferences(
        env.app_str(),
        &world.id,
        json!({"textNorms": "off", "turnOptions": false}).to_string(),
        Some(true),
    )
    .unwrap();
    let updated: Value = serde_json::from_str(&updated_raw).unwrap();
    assert_eq!(updated["living"], true);
    assert_eq!(updated["preferences"]["textNorms"], "off");
    assert_eq!(updated["preferences"]["turnOptions"], false);

    // 写作书目与故事线三级继承
    let ws0: Value =
        serde_json::from_str(&novel::load_workspace_json(env.app_str(), &world.id).unwrap())
            .unwrap();
    assert_eq!(ws0["manifest"]["text_norms"], "跟随作品默认");
    assert_eq!(
        ws0["manifest"]["effective_norms"]["textNorms"]["active"],
        "净笔"
    );
    assert_eq!(
        ws0["manifest"]["effective_norms"]["style"]["active"],
        "江风散笔"
    );

    let br_raw = novel::create_branch(
        env.app_str(),
        &world.id,
        "夜渡番外".into(),
        None,
        None,
        None,
        "改写雨夜渡江。".into(),
        "{}".into(),
    )
    .unwrap();
    let br_ws: Value = serde_json::from_str(&br_raw).unwrap();
    let branch_id = br_ws["created_branch_id"].as_str().unwrap().to_string();

    novel::update_norms_binding(
        env.app_str(),
        &world.id,
        None,
        Some("内置默认".into()),
        Some("冷峻简练".into()),
    )
    .unwrap();
    let bound_raw = novel::update_norms_binding(
        env.app_str(),
        &world.id,
        Some(branch_id.clone()),
        Some("关闭".into()),
        Some("古风古典".into()),
    )
    .unwrap();
    let bound: Value = serde_json::from_str(&bound_raw).unwrap();
    assert_eq!(bound["manifest"]["text_norms"], "builtin");
    assert_eq!(bound["manifest"]["style_preset"], "冷峻简练");
    let br = bound["branches"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == branch_id)
        .unwrap();
    assert_eq!(br["text_norms"], "off");
    assert_eq!(br["style_preset"], "古风古典");
    assert_eq!(br["effective_norms"]["textNorms"]["enabled"], false);
    assert_eq!(br["effective_norms"]["style"]["active"], "古风古典");

    // 章节 POV 上下文命中书目规范
    let ch_raw = novel::create_chapter(
        env.app_str(),
        &world.id,
        "main".into(),
        "初泊".into(),
        "{}".into(),
        "船靠码头。".into(),
        None,
        None,
        None,
    )
    .unwrap();
    let ch: Value = serde_json::from_str(&ch_raw).unwrap();
    let ch_id = ch["active_chapter_id"].as_str().unwrap().to_string();
    let pov_raw =
        novel::prepare_pov_context(env.app_str(), &world.id, &ch_id, "续写".into()).unwrap();
    let pov: Value = serde_json::from_str(&pov_raw).unwrap();
    assert!(pov["messages"][0]["content"]
        .as_str()
        .unwrap()
        .contains("冷峻简练"));
    assert!(pov["messages"][0]["content"]
        .as_str()
        .unwrap()
        .contains("破折号"));

    // 扮演转章改编注入书目规范
    let adapt_raw = novel::prepare_play_adaptation(
        env.app_str(),
        &world.id,
        None,
        None,
        None,
        "".into(),
        None,
        None,
    )
    .unwrap();
    let adapt: Value = serde_json::from_str(&adapt_raw).unwrap();
    assert!(adapt["messages"][0]["content"]
        .as_str()
        .unwrap()
        .contains("冷峻简练"));

    // ZIP 导出/导入保留 规范/，.png 导出严格排除 规范/ 且程序指纹不变
    let zip_path = env.root.join("world.zip");
    package::export_world_zip(env.app_str(), &world.id, zip_path.to_str().unwrap()).unwrap();
    let mut archive = zip::ZipArchive::new(fs::File::open(&zip_path).unwrap()).unwrap();
    let mut has_norms_in_zip = false;
    for i in 0..archive.len() {
        if archive
            .by_index(i)
            .unwrap()
            .name()
            .starts_with("guidelines/")
        {
            has_norms_in_zip = true;
            break;
        }
    }
    assert!(has_norms_in_zip, "ZIP export must include guidelines/");

    let png_path = env.root.join("card.png");
    let png_res =
        package::export_world_card_png(env.app_str(), &world.id, png_path.to_str().unwrap())
            .unwrap();
    assert_eq!(
        png_res.program_fingerprint.as_deref(),
        Some(EXPECTED_FINGERPRINT)
    );
    let card_json = read_png_chara_json(&fs::read(&png_path).unwrap());
    let bundle_text = card_bundle_literal(&card_json);
    assert!(!bundle_text.contains("禁用破折号与八股微表情。"));
    assert!(!bundle_text.contains("规范/文本规范/净笔.md"));

    // 桌面本地工作区导出 .png 同样严格排除 规范/
    let local_png = env.root.join("local-card.png");
    let local_dir = storage::world_dir(env.app_str(), &world.id)
        .unwrap()
        .join("files");
    let local_res = workspace::workspace_export_card_png(
        local_dir.to_str().unwrap(),
        local_png.to_str().unwrap(),
    )
    .unwrap();
    assert_eq!(
        local_res.program_fingerprint.as_deref(),
        Some(EXPECTED_FINGERPRINT)
    );
    let local_card_json = read_png_chara_json(&fs::read(&local_png).unwrap());
    let local_bundle_text = card_bundle_literal(&local_card_json);
    assert!(!local_bundle_text.contains("规范/文本规范/净笔.md"));
    assert!(!local_bundle_text.contains("禁用破折号与八股微表情。"));
}

struct ScriptedMockLlm {
    endpoint: String,
    task: JoinHandle<()>,
}

impl ScriptedMockLlm {
    async fn start(replies: Vec<Value>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            for reply in replies {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 65536];
                let mut total = 0usize;
                loop {
                    let n = stream.read(&mut buf[total..]).await.unwrap();
                    if n == 0 {
                        break;
                    }
                    total += n;
                    if let Some(hdr_end) = buf[..total].windows(4).position(|w| w == b"\r\n\r\n") {
                        let headers = String::from_utf8_lossy(&buf[..hdr_end]);
                        let content_len = headers
                            .lines()
                            .find_map(|l| {
                                let (k, v) = l.split_once(':')?;
                                if k.eq_ignore_ascii_case("content-length") {
                                    v.trim().parse::<usize>().ok()
                                } else {
                                    None
                                }
                            })
                            .unwrap_or(0);
                        if total >= hdr_end + 4 + content_len {
                            break;
                        }
                    }
                }
                let body = format!("data: {reply}\n\ndata: [DONE]\n\n");
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                let _ = stream.shutdown().await;
            }
        });
        Self { endpoint, task }
    }
}

impl Drop for ScriptedMockLlm {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn tool_call_reply(calls: Vec<(&str, Value)>) -> Value {
    let items: Vec<Value> = calls
        .into_iter()
        .enumerate()
        .map(|(i, (name, args))| {
            json!({
                "index": i,
                "id": format!("call_{i}"),
                "type": "function",
                "function": {"name": name, "arguments": args.to_string()}
            })
        })
        .collect();
    json!({
        "choices": [{
            "index": 0,
            "delta": {"role": "assistant", "tool_calls": items},
            "finish_reason": "tool_calls"
        }]
    })
}

fn final_text_reply(text: &str) -> Value {
    json!({
        "choices": [{
            "index": 0,
            "delta": {"role": "assistant", "content": text},
            "finish_reason": "stop"
        }]
    })
}

#[tokio::test]
async fn agent_norms_tools_respect_project_boundary_and_snapshot_rollback() {
    let env = TempEnv::new("agent");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "青灯夜".into(),
        "古庙夜雨。".into(),
        "顾言".into(),
        "檐漏滴答。".into(),
    )
    .unwrap();
    let files_dir = storage::world_dir(env.app_str(), &world.id)
        .unwrap()
        .join("files");

    // 预置小说书目.yaml
    novel::load_workspace_json(env.app_str(), &world.id).unwrap();

    // 预置全局只读可见预设
    norms::save_preset(
        env.app_str(),
        "global",
        None,
        None,
        "文本规范",
        "全局只读规范",
        "{}",
        "全局内容不可被助手删除。",
    )
    .unwrap();

    let server = ScriptedMockLlm::start(vec![
        tool_call_reply(vec![
            ("ygg_norms_list", json!({})),
            (
                "ygg_norms_show",
                json!({"category": "文本规范", "name": "全局只读规范"}),
            ),
            (
                "ygg_norms_save",
                json!({
                    "category": "文本规范",
                    "name": "助手共创",
                    "meta": {"标题": "助手共创"},
                    "body": "少用形容词。"
                }),
            ),
            (
                "ygg_norms_save",
                json!({
                    "category": "文本规范",
                    "name": "越界测试",
                    "scope": "global",
                    "body": "should fail"
                }),
            ),
            (
                "ygg_norms_use",
                json!({"text_norms": "助手共创", "style_preset": "冷峻简练"}),
            ),
            (
                "ygg_novel_config",
                json!({"text_norms": "助手共创", "style_preset": "克制悬疑"}),
            ),
        ]),
        final_text_reply("已完成规范共创与绑定。"),
    ])
    .await;

    let req = AgentRunRequest {
        run_id: "run-norms-1".into(),
        app_data_dir: env.app_str().into(),
        target: AgentProjectTarget::ManagedWorld {
            app_data_dir: env.app_str().into(),
            world_id: world.id.clone(),
        },
        user_prompt: "帮我新建助手共创规范并绑定。".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: server.endpoint.clone(),
            model: "mock".into(),
            api_key: "mock-key".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::Native),
        max_steps: Some(6),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };

    let mut events = Vec::new();
    run_turn(req, |ev| {
        events.push(ev);
    })
    .await;

    let tool_results: Vec<(String, bool)> = events
        .iter()
        .filter_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished { name, ok, .. } => Some((name.clone(), *ok)),
            _ => None,
        })
        .collect();
    assert!(tool_results
        .iter()
        .any(|(n, ok)| n == "ygg_norms_list" && *ok));
    assert!(tool_results
        .iter()
        .any(|(n, ok)| n == "ygg_norms_show" && *ok));
    assert!(tool_results
        .iter()
        .any(|(n, ok)| n == "ygg_norms_use" && *ok));
    assert!(tool_results
        .iter()
        .any(|(n, ok)| n == "ygg_novel_config" && *ok));
    // 带 scope: "global" 的写调用必须被拦截
    assert_eq!(
        tool_results
            .iter()
            .filter(|(n, ok)| n == "ygg_norms_save" && !*ok)
            .count(),
        1
    );
    // 确认全局目录绝未被写入 越界测试.md，也未被删掉 全局只读规范.md
    assert!(!env.app.join("norms/rules/越界测试.md").exists());
    assert!(env.app.join("norms/rules/全局只读规范.md").is_file());
    // 确认作品级写入已生效
    let saved_file = files_dir.join("guidelines/rules/助手共创.md");
    assert!(saved_file.is_file());
    assert!(files_dir.join("guidelines/config.yaml").is_file());
    let book_yaml = fs::read_to_string(files_dir.join("novel/book.yaml")).unwrap();
    assert!(book_yaml.contains("助手共创"), "{book_yaml}");

    // 回合快照撤销：作品级预设与配置回滚干净，全局目录毫发无损
    let snapshot_id = events
        .iter()
        .find_map(|ev| match ev {
            AgentStreamEvent::TurnChangesReady { summary } => Some(summary.snapshot_id.clone()),
            _ => None,
        })
        .expect("turn snapshot id");
    rollback_turn_snapshot(
        env.app_str(),
        &AgentProjectTarget::ManagedWorld {
            app_data_dir: env.app_str().into(),
            world_id: world.id.clone(),
        },
        &snapshot_id,
    )
    .unwrap();
    assert!(!saved_file.exists());
    assert!(!files_dir.join("guidelines/config.yaml").exists());
    assert!(env.app.join("norms/rules/全局只读规范.md").is_file());

    // 确认引擎仍可读取刚写回的世界书并保持洁净
    let raw_zip = env.root.join("check-clean.zip");
    package::export_world_zip(env.app_str(), &world.id, raw_zip.to_str().unwrap()).unwrap();
    let mut z = zip::ZipArchive::new(fs::File::open(&raw_zip).unwrap()).unwrap();
    let mut names = Vec::new();
    for i in 0..z.len() {
        let mut f = z.by_index(i).unwrap();
        let mut s = String::new();
        let _ = f.read_to_string(&mut s);
        names.push(f.name().to_string());
    }
    assert!(!names.iter().any(|n| n.contains("助手共创")));
}

fn synthetic_st_preset_value(big_ext_bytes: usize) -> Value {
    let mut ext = json!({
        "regex_scripts": [
            {"scriptName": "s1", "findRegex": "/a/g", "replaceString": "b"}
        ]
    });
    if big_ext_bytes > 0 {
        ext["blob"] = Value::String("X".repeat(big_ext_bytes));
    }
    json!({
        "temperature": 0.9,
        "openai_max_tokens": 2048,
        "prompts": [
            {
                "identifier": "p-style",
                "name": "文风主条",
                "role": "system",
                "content": "{{// comment}}{{trim}}{{setvar::v_style::写景疏朗，多用短句。}}"
            },
            {
                "identifier": "p-norm",
                "name": "去八股",
                "role": "system",
                "content": "{{setglobalvar::v_norm::不用破折号与翻案句式。}}"
            },
            {
                "identifier": "p-asm",
                "name": "重复总装",
                "role": "system",
                "content": "{{getvar::v_style}}\n{{getglobalvar::v_norm}}"
            },
            {
                "identifier": "p-marker",
                "name": "Chat History",
                "marker": true,
                "role": "system",
                "content": ""
            },
            {
                "identifier": "p-off",
                "name": "可选旁白",
                "role": "system",
                "content": "以史官口吻旁观记事。"
            }
        ],
        "prompt_order": [
            {
                "character_id": 100001,
                "order": [
                    {"identifier": "p-style", "enabled": true},
                    {"identifier": "p-norm", "enabled": true},
                    {"identifier": "p-asm", "enabled": true},
                    {"identifier": "p-marker", "enabled": true},
                    {"identifier": "p-off", "enabled": false}
                ]
            }
        ],
        "extensions": ext
    })
}

#[test]
fn st_preset_strip_extensions_limit_symlink_and_convert_roundtrip() {
    let env = TempEnv::new("st-preset");

    // 1) 2+ MB extensions 剥离并正确解析
    let big_path = env.root.join("big-preset.json");
    let big_val = synthetic_st_preset_value(2 * 1024 * 1024 + 2048);
    fs::write(&big_path, serde_json::to_vec(&big_val).unwrap()).unwrap();
    let parsed_raw = norms::parse_st_preset_source(
        Some(big_path.to_str().unwrap()),
        Some("big-preset.json"),
        None,
    )
    .unwrap();
    let parsed: Value = serde_json::from_str(&parsed_raw).unwrap();
    assert_eq!(parsed["ok"], true);
    assert_eq!(parsed["summary"]["hasExtensions"], true);
    assert_eq!(parsed["summary"]["regexScriptCount"], 1);
    assert!(
        parsed["summary"]["strippedExtensionsBytes"]
            .as_u64()
            .unwrap()
            > 2 * 1024 * 1024
    );
    assert_eq!(parsed["summary"]["enabledCount"], 2);
    assert_eq!(parsed["summary"]["disabledCount"], 1);
    assert_eq!(parsed["summary"]["filteredCount"], 2);
    assert_eq!(parsed["sampling"]["temperature"], 0.9);
    assert_eq!(parsed["sampling"]["maxTokens"], 2048);

    // 2) >16 MB 拒收（文件与内存 bytes 双路径）
    let huge_path = env.root.join("huge.json");
    let f = fs::File::create(&huge_path).unwrap();
    f.set_len((norms::ST_PRESET_MAX_BYTES + 1024) as u64)
        .unwrap();
    assert!(norms::parse_st_preset_source(Some(huge_path.to_str().unwrap()), None, None).is_err());
    let huge_mem = vec![b' '; norms::ST_PRESET_MAX_BYTES + 1];
    assert!(norms::parse_st_preset_source(None, None, Some(&huge_mem)).is_err());

    // 3) 防符号链接
    #[cfg(unix)]
    {
        let link_path = env.root.join("link.json");
        std::os::unix::fs::symlink(&big_path, &link_path).unwrap();
        assert!(
            norms::parse_st_preset_source(Some(link_path.to_str().unwrap()), None, None).is_err()
        );
    }

    // 4) 仓库真实基线 presets/yggdrasill.json 解析
    let repo_preset =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../presets/yggdrasill.json");
    let ygg_raw =
        norms::parse_st_preset_source(Some(repo_preset.to_str().unwrap()), None, None).unwrap();
    let ygg: Value = serde_json::from_str(&ygg_raw).unwrap();
    assert_eq!(ygg["summary"]["totalPrompts"], 55);
    assert_eq!(ygg["summary"]["enabledCount"], 7);

    // 5) 离线合并、AI 整理提示词与 JSON 响应解析
    let merged_raw = norms::merge_st_preset_markdown(
        &json!({
            "parsed": parsed,
            "options": {"category": "文本规范", "name": "离线直合", "selectedIds": ["p-norm"]}
        })
        .to_string(),
    )
    .unwrap();
    let merged: Value = serde_json::from_str(&merged_raw).unwrap();
    assert_eq!(merged["ok"], true);
    assert!(merged["markdown"]
        .as_str()
        .unwrap()
        .contains("不用破折号与翻案句式。"));

    let prompt_raw = norms::build_st_convert_prompt(
        &json!({"parsed": parsed, "options": {"selectedIds": ["p-style", "p-norm"]}}).to_string(),
    )
    .unwrap();
    let prompt: Value = serde_json::from_str(&prompt_raw).unwrap();
    assert_eq!(prompt["selectedCount"], 2);

    let llm_out = "```json\n{\"textNorms\":{\"enabled\":true,\"name\":\"清简禁区\",\"title\":\"清简禁区\",\"summary\":\"去套话\",\"body\":\"不用破折号。\"},\"style\":{\"enabled\":true,\"name\":\"疏朗短句\",\"title\":\"疏朗短句\",\"summary\":\"写景\",\"pov\":\"第三人称\",\"length\":\"约 500 字\",\"body\":\"写景疏朗。\"},\"narrator\":{\"enabled\":false,\"name\":\"\",\"title\":\"\",\"role\":\"\",\"traits\":\"\",\"voice\":\"\",\"body\":\"\"},\"droppedNotes\":[\"跳过扩展\"]}\n```";
    let conv_raw =
        norms::parse_st_convert_response(llm_out, &json!({"baseName": "合成"}).to_string())
            .unwrap();
    let conv: Value = serde_json::from_str(&conv_raw).unwrap();
    assert_eq!(conv["drafts"]["textNorms"]["name"], "清简禁区");
    assert_eq!(conv["drafts"]["style"]["name"], "疏朗短句");
    assert_eq!(conv["drafts"]["narrator"]["enabled"], false);
}

#[tokio::test]
async fn agent_ygg_norms_parse_st_preset_tool_works() {
    let env = TempEnv::new("agent-st");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "听风阁".into(),
        "山地书院。".into(),
        "沈青".into(),
        "松风吹过窗棂。".into(),
    )
    .unwrap();
    let files_dir = storage::world_dir(env.app_str(), &world.id)
        .unwrap()
        .join("files");
    let ref_dir = files_dir.join("作者资料");
    fs::create_dir_all(&ref_dir).unwrap();
    let preset_val = synthetic_st_preset_value(128 * 1024);
    fs::write(
        ref_dir.join("sample-st.json"),
        serde_json::to_vec(&preset_val).unwrap(),
    )
    .unwrap();

    let server = ScriptedMockLlm::start(vec![
        tool_call_reply(vec![
            (
                "ygg_norms_parse_st_preset",
                json!({"path": "作者资料/sample-st.json", "include_disabled": true}),
            ),
            (
                "ygg_norms_parse_st_preset",
                json!({"json_text": preset_val.to_string()}),
            ),
        ]),
        final_text_reply("已完成酒馆预设解析。"),
    ])
    .await;

    let req = AgentRunRequest {
        run_id: "run-st-parse-1".into(),
        app_data_dir: env.app_str().into(),
        target: AgentProjectTarget::ManagedWorld {
            app_data_dir: env.app_str().into(),
            world_id: world.id.clone(),
        },
        user_prompt: "请帮我解析 sample-st.json。".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: server.endpoint.clone(),
            model: "mock".into(),
            api_key: "mock-key".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::Native),
        max_steps: Some(4),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };

    let mut events = Vec::new();
    run_turn(req, |ev| events.push(ev)).await;
    let calls: Vec<(String, bool)> = events
        .iter()
        .filter_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished { name, ok, .. } => Some((name.clone(), *ok)),
            _ => None,
        })
        .collect();
    assert_eq!(
        calls
            .iter()
            .filter(|(n, ok)| n == "ygg_norms_parse_st_preset" && *ok)
            .count(),
        2,
        "{calls:?}"
    );
}

#[test]
fn prepare_turn_context_allows_st_macro_literals_and_converts_role_macros() {
    let env = TempEnv::new("st-macro-e2e");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "宏隔离测试".into(),
        "海港夜色。".into(),
        "林岚".into(),
        "灯塔亮起。".into(),
    )
    .unwrap();

    // 1) 直接保存含 {{user}} / {{char}} 的规范并绑定，prepare_turn_context 零报错且保留字面量
    norms::save_preset(
        env.app_str(),
        "project",
        Some(&world.id),
        None,
        "文本规范",
        "含宏规范",
        &json!({"标题": "含宏规范"}).to_string(),
        "尊重 {{user}} 与 {{char}} 的选择，保留 $& 与 {{未知占位符}}。",
    )
    .unwrap();
    norms::update_project_config(env.app_str(), Some(&world.id), None, "含宏规范", "不限定")
        .unwrap();

    let ctx_raw =
        storage::prepare_turn_context(env.app_str(), &world.id, "望向灯塔。".into()).unwrap();
    let ctx: Value = serde_json::from_str(&ctx_raw).unwrap();
    let rendered = ctx["rendered"].as_str().unwrap();
    assert!(
        rendered.contains("尊重 {{user}} 与 {{char}} 的选择，保留 $& 与 {{未知占位符}}。"),
        "{rendered}"
    );

    // 2) 酒馆预设导入离线合并自动转换 {{user}} / <USER> / {{char}} / <BOT>
    let preset_json = json!({
        "name": "builtin:v1..2",
        "prompts": [
            {
                "identifier": "p1",
                "name": "边界",
                "role": "system",
                "content": "请尊重 {{user}} 与 <USER>，让 {{char}} 与 <BOT> 自主行动。"
            }
        ]
    });
    let parsed_raw = norms::parse_st_preset_source(
        None,
        Some("builtin:v1..2.json"),
        Some(&serde_json::to_vec(&preset_json).unwrap()),
    )
    .unwrap();
    let parsed: Value = serde_json::from_str(&parsed_raw).unwrap();
    let merged_raw = norms::merge_st_preset_markdown(
        &json!({
            "parsed": parsed,
            "options": {"category": "文本规范", "selectedIds": ["p1"]}
        })
        .to_string(),
    )
    .unwrap();
    let merged: Value = serde_json::from_str(&merged_raw).unwrap();
    assert_eq!(merged["name"], "builtinv1.2");
    assert_eq!(merged["body"], "请尊重玩家与玩家，让角色与角色自主行动。");
    assert!(!merged["warnings"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn agent_and_mcp_ygg_novel_context_read_global_norms_and_adapt_accepts_json_style() {
    let env = TempEnv::new("global-novel-ctx");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "风涛录".into(),
        "沿海驿站。".into(),
        "苏白".into(),
        "海雾未散。".into(),
    )
    .unwrap();
    let files_dir = storage::world_dir(env.app_str(), &world.id)
        .unwrap()
        .join("files");

    // 仅在 global 作用域保存文本规范与文风（含人称与篇幅），作品级 规范/配置.yaml 引用二者
    norms::save_preset(
        env.app_str(),
        "global",
        None,
        None,
        "文本规范",
        "全局去腔",
        &json!({"标题": "全局去腔"}).to_string(),
        "全局硬规：禁用八股感叹与破折号拖腔。",
    )
    .unwrap();
    norms::save_preset(
        env.app_str(),
        "global",
        None,
        None,
        "文风",
        "全局海风",
        &json!({"标题": "全局海风", "人称": "第三人称限知", "篇幅": "约 900 字"}).to_string(),
        "全局文风正文：以海风与潮汐声铺底。",
    )
    .unwrap();
    norms::update_project_config(env.app_str(), Some(&world.id), None, "全局去腔", "全局海风")
        .unwrap();

    // 创建未锁定角色 POV 的章节，验证人称与篇幅同时注入
    let ch_raw = novel::create_chapter(
        env.app_str(),
        &world.id,
        "main".into(),
        "雾港初醒".into(),
        "{}".into(),
        "码头的木栈道湿漉漉的。".into(),
        None,
        None,
        None,
    )
    .unwrap();
    let ch: Value = serde_json::from_str(&ch_raw).unwrap();
    let ch_id = ch["active_chapter_id"].as_str().unwrap().to_string();

    // 1) MCP ygg_novel_context 读取全局预设
    let mut mcp_ctx =
        mcp::tools::McpToolContext::new(Some(files_dir.clone()), Some(env.app.clone()), false);
    let mcp_res = mcp_ctx
        .call("ygg_novel_context", &json!({"chapter_path": ch_id}))
        .expect("mcp ygg_novel_context");
    assert_eq!(mcp_res["norms"]["textNorms"]["missing"], false);
    assert_eq!(mcp_res["norms"]["style"]["missing"], false);
    let mcp_sys = mcp_res["messages"][0]["content"].as_str().unwrap();
    assert!(
        mcp_sys.contains("全局硬规：禁用八股感叹与破折号拖腔。"),
        "{mcp_sys}"
    );
    assert!(
        mcp_sys.contains("全局文风正文：以海风与潮汐声铺底。"),
        "{mcp_sys}"
    );
    assert!(mcp_sys.contains("建议叙事人称：第三人称限知"), "{mcp_sys}");
    assert!(mcp_sys.contains("建议篇幅：约 900 字"), "{mcp_sys}");

    // 2) 内置 Agent ygg_novel_context 读取全局预设
    let server = ScriptedMockLlm::start(vec![
        tool_call_reply(vec![("ygg_novel_context", json!({"chapter_path": ch_id}))]),
        final_text_reply("上下文已就绪。"),
    ])
    .await;
    let req = AgentRunRequest {
        run_id: "run-global-novel-ctx".into(),
        app_data_dir: env.app_str().into(),
        target: AgentProjectTarget::ManagedWorld {
            app_data_dir: env.app_str().into(),
            world_id: world.id.clone(),
        },
        user_prompt: "读取本章上下文。".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: server.endpoint.clone(),
            model: "mock".into(),
            api_key: "mock-key".into(),
            ..Default::default()
        }),
        bookkeeper_model: None,
        separate_bookkeeper: None,
        protocol: Some(AgentToolProtocol::Native),
        max_steps: Some(4),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };
    let mut events = Vec::new();
    run_turn(req, |ev| events.push(ev)).await;
    let agent_out = events
        .iter()
        .find_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished {
                name,
                ok: true,
                output_json,
                ..
            } if name == "ygg_novel_context" => Some(output_json.clone()),
            _ => None,
        })
        .expect("agent ygg_novel_context result");
    let agent_json: Value = serde_json::from_str(&agent_out).expect("parse agent tool output");
    assert_eq!(agent_json["norms"]["textNorms"]["missing"], false);
    assert_eq!(agent_json["norms"]["style"]["missing"], false);
    let agent_sys = agent_json["messages"][0]["content"].as_str().unwrap();
    assert!(
        agent_sys.contains("全局硬规：禁用八股感叹与破折号拖腔。"),
        "{agent_sys}"
    );
    assert!(
        agent_sys.contains("全局文风正文：以海风与潮汐声铺底。"),
        "{agent_sys}"
    );
    assert!(
        agent_sys.contains("建议叙事人称：第三人称限知"),
        "{agent_sys}"
    );
    assert!(agent_sys.contains("建议篇幅：约 900 字"), "{agent_sys}");

    // 3) prepare_play_adaptation 支持 JSON style 载荷传入 stylePreset 与 branchId，并兼容纯文本
    let json_adapt_raw = novel::prepare_play_adaptation(
        env.app_str(),
        &world.id,
        None,
        None,
        None,
        json!({
            "style": "节奏再紧一点",
            "stylePreset": "全局海风",
            "branchId": "main"
        })
        .to_string(),
        None,
        None,
    )
    .unwrap();
    let json_adapt: Value = serde_json::from_str(&json_adapt_raw).unwrap();
    let adapt_sys = json_adapt["messages"][0]["content"].as_str().unwrap();
    assert!(adapt_sys.contains("【文风指引：全局海风】"), "{adapt_sys}");
    assert!(adapt_sys.contains("建议篇幅：约 900 字"), "{adapt_sys}");
    assert!(
        adapt_sys.contains("建议叙事人称：第三人称限知"),
        "{adapt_sys}"
    );
    assert!(adapt_sys.contains("补充：节奏再紧一点"), "{adapt_sys}");

    let plain_adapt_raw = novel::prepare_play_adaptation(
        env.app_str(),
        &world.id,
        None,
        None,
        None,
        "古风白话".into(),
        None,
        None,
    )
    .unwrap();
    let plain_adapt: Value = serde_json::from_str(&plain_adapt_raw).unwrap();
    let plain_sys = plain_adapt["messages"][0]["content"].as_str().unwrap();
    assert!(plain_sys.contains("补充：古风白话"), "{plain_sys}");
    assert!(plain_sys.contains("全局海风"), "{plain_sys}");
}

#[test]
fn global_norms_config_persists_and_is_inherited_by_projects_without_override() {
    let env = TempEnv::new("global-config");
    let world = storage::create_sandbox_world(
        env.app_str(),
        "全局继承测试".into(),
        "海雾小镇。".into(),
        "林岚".into(),
        "潮声渐近。".into(),
    )
    .unwrap();

    // 初始无全局配置，保持关闭 / 不限定
    let ov0: Value = serde_json::from_str(
        &norms::load_overview_json(env.app_str(), Some(&world.id), None).unwrap(),
    )
    .unwrap();
    assert_eq!(ov0["hasGlobalConfig"], false);
    assert_eq!(ov0["config"]["文本规范"], "关闭");
    assert_eq!(ov0["config"]["文风"], "不限定");

    // world_id 与 local_root 均为空时写入 <appDataDir>/norms/配置.yaml
    let updated_raw =
        norms::update_project_config(env.app_str(), None, None, "内置默认", "冷峻简练").unwrap();
    let updated: Value = serde_json::from_str(&updated_raw).unwrap();
    assert_eq!(updated["hasGlobalConfig"], true);
    assert_eq!(updated["globalConfig"]["文本规范"], "内置默认");
    assert_eq!(updated["globalConfig"]["文风"], "冷峻简练");
    assert!(env.app.join("norms/config.yaml").is_file());

    // 未建作品级 规范/配置.yaml 的作品自动继承全局默认
    let ov_inherited: Value = serde_json::from_str(
        &norms::load_overview_json(env.app_str(), Some(&world.id), None).unwrap(),
    )
    .unwrap();
    assert_eq!(ov_inherited["hasGlobalConfig"], true);
    assert_eq!(ov_inherited["hasProjectConfig"], false);
    assert_eq!(ov_inherited["config"]["文本规范"], "内置默认");
    assert_eq!(ov_inherited["config"]["文风"], "冷峻简练");

    // 作品级 规范/配置.yaml 存在时优先覆盖
    norms::update_project_config(env.app_str(), Some(&world.id), None, "关闭", "古风古典").unwrap();
    let ov_override: Value = serde_json::from_str(
        &norms::load_overview_json(env.app_str(), Some(&world.id), None).unwrap(),
    )
    .unwrap();
    assert_eq!(ov_override["hasProjectConfig"], true);
    assert_eq!(ov_override["globalConfig"]["文本规范"], "内置默认");
    assert_eq!(ov_override["globalConfig"]["文风"], "冷峻简练");
    assert_eq!(ov_override["config"]["文本规范"], "关闭");
    assert_eq!(ov_override["config"]["文风"], "古风古典");
}
