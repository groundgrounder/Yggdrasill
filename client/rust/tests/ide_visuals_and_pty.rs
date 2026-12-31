use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use ygg_rust_core::{engine, novel, storage, terminal, workspace};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn make_temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "ygg_4b_test_{}_{}_{}",
        label,
        std::process::id(),
        storage::generate_id("t")
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn copy_dir_recursive(src: &Path, dst: &Path) {
    fs::create_dir_all(dst).unwrap();
    for entry in fs::read_dir(src).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let meta = fs::symlink_metadata(entry.path()).unwrap();
        if meta.file_type().is_symlink() {
            continue;
        }
        let target = dst.join(&name);
        if meta.is_dir() {
            copy_dir_recursive(&entry.path(), &target);
        } else if meta.is_file() {
            fs::copy(entry.path(), &target).unwrap();
        }
    }
}

fn load_project_files_json(dir: &Path) -> String {
    let files = storage::read_world_files_dir(dir).expect("读取目录文件失败");
    serde_json::to_string(&files).unwrap()
}

#[test]
fn test_visuals_what_if_and_context_preview_on_sanguo_and_wugang() {
    // 1. 真三国（752 文件）
    let sanguo_dir = repo_root().join("examples").join("three-kingdoms");
    let sanguo_json = load_project_files_json(&sanguo_dir);

    let sanguo_vis_raw = engine::ide_build_world_visuals(sanguo_json.clone(), "{}".to_string())
        .expect("三国 ideBuildWorldVisuals 失败");
    let sanguo_vis: Value = serde_json::from_str(&sanguo_vis_raw).unwrap();
    assert_eq!(sanguo_vis["ok"], Value::Bool(true));

    let sg_tree_nodes = sanguo_vis["worldTree"]["nodes"].as_array().unwrap();
    let sg_tree_edges = sanguo_vis["worldTree"]["edges"].as_array().unwrap();
    assert!(
        sg_tree_nodes.len() >= 100,
        "三国演义事件树节点应 >= 100，实际 {}",
        sg_tree_nodes.len()
    );
    assert!(!sg_tree_edges.is_empty(), "三国演义事件树应包含因果边");
    assert!(
        sg_tree_nodes[0]["column"].as_u64().is_some()
            && sg_tree_nodes[0]["row"].as_u64().is_some()
            && !sg_tree_nodes[0]["file"].as_str().unwrap_or("").is_empty(),
        "事件节点应预计算 column/row 并含源文件路径"
    );

    let sg_rel_nodes = sanguo_vis["relationGraph"]["nodes"].as_array().unwrap();
    let sg_rel_edges = sanguo_vis["relationGraph"]["edges"].as_array().unwrap();
    assert!(sg_rel_nodes.len() >= 20, "三国关系图应包含丰富实体节点");
    assert!(!sg_rel_edges.is_empty(), "三国关系图应包含关系边");

    let sg_profiles = sanguo_vis["characterProfiles"].as_array().unwrap();
    assert!(sg_profiles.len() >= 10, "三国角色分期档案应包含主要角色组");
    let has_multi_period = sg_profiles.iter().any(|g| {
        g["profiles"]
            .as_array()
            .map(|p| p.len() >= 2)
            .unwrap_or(false)
    });
    assert!(has_multi_period, "三国角色应存在多分期档案与增量对比");

    let locations = sanguo_vis["meta"]["locations"].as_array().unwrap();
    assert!(locations.iter().any(|location| location["id"] == "涿县"));
    for id in ["刘备", "张飞"] {
        assert!(sg_profiles.iter().any(|profile| profile["groupId"] == id));
    }

    let late_roles_options = json!({
        "plan": "榜前长叹",
        "location": "涿县",
        "presentGroups": ["刘备", "张飞"],
    });
    let late_roles: Value = serde_json::from_str(
        &engine::ide_preview_context(sanguo_json.clone(), late_roles_options.to_string()).unwrap(),
    )
    .unwrap();
    assert_eq!(late_roles["ok"], true);
    assert_eq!(late_roles["input"]["plan"], "榜前长叹");
    assert_eq!(late_roles["input"]["location"], "涿县");
    for id in ["刘备", "张飞"] {
        assert!(late_roles["hitCharacters"]
            .as_array()
            .unwrap()
            .iter()
            .any(|hit| {
                hit["groupId"] == id
                    && hit["form"] == "完整"
                    && hit["file"].as_str().is_some_and(|p| !p.is_empty())
            }));
    }
    assert!(late_roles["hitEntries"]
        .as_array()
        .unwrap()
        .iter()
        .any(|hit| { hit["id"] == "涿县" && hit["library"] == "地点" }));
    assert_eq!(late_roles["totalChars"], 10118);
    println!(
        "榜前长叹 / 涿县 / 刘备、张飞：{} 字符",
        late_roles["totalChars"]
    );

    // 选一个三国演义前置事件做 What-If 排除，验证产生明确分岔 Diff
    let sample_event_id = sg_tree_edges
        .iter()
        .find(|e| e["negative"] != Value::Bool(true))
        .and_then(|e| e["from"].as_str())
        .unwrap_or_else(|| sg_tree_nodes[0]["id"].as_str().unwrap())
        .to_string();

    let sg_what_if_opts = json!({
        "excludedEvents": [sample_event_id],
    });
    let sg_wi_raw = engine::ide_run_what_if(sanguo_json.clone(), sg_what_if_opts.to_string())
        .expect("三国 ideRunWhatIf 失败");
    let sg_wi: Value = serde_json::from_str(&sg_wi_raw).unwrap();
    assert_eq!(
        sg_wi["ok"],
        Value::Bool(true),
        "三国 What-If 应成功：{sg_wi}"
    );
    assert!(
        sg_wi["removed"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["id"].as_str() == Some(sample_event_id.as_str())),
        "排除的事件应出现在 removed 清单中"
    );

    // 三国上下文路由预览（常规 + 记账双模式）
    let sg_ctx_opts = json!({
        "inputText": "刘备与关羽在涿县商议起兵平定黄巾之乱。",
        "bookkeeping": false,
    });
    let sg_ctx_raw = engine::ide_preview_context(sanguo_json.clone(), sg_ctx_opts.to_string())
        .expect("三国 idePreviewContext 失败");
    let sg_ctx: Value = serde_json::from_str(&sg_ctx_raw).unwrap();
    assert_eq!(sg_ctx["ok"], Value::Bool(true));
    assert!(
        sg_ctx["totalChars"].as_u64().unwrap_or(0) > 500,
        "三国上下文预览总字符应显著大于 500"
    );
    let sg_sections = sg_ctx["sections"].as_array().unwrap();
    assert!(!sg_sections.is_empty(), "应返回各 <标签> 分块字符占比");
    assert!(
        !sg_ctx["rendered"].as_str().unwrap_or("").is_empty(),
        "应返回完整渲染正文"
    );

    let sg_bk_raw = engine::ide_preview_context(
        sanguo_json,
        json!({
            "inputText": "张飞挥矛迎战黄巾军。",
            "bookkeeping": true,
        })
        .to_string(),
    )
    .expect("三国记账模式 idePreviewContext 失败");
    let sg_bk: Value = serde_json::from_str(&sg_bk_raw).unwrap();
    assert_eq!(sg_bk["ok"], Value::Bool(true));
    assert_eq!(sg_bk["input"]["bookkeeping"], Value::Bool(true));
    assert!(sg_bk["totalChars"].as_u64().unwrap_or(0) > 500);

    // 2. 雾港（87 文件全语法夹具）
    let wugang_dir = repo_root().join("test").join("fixtures").join("雾港");
    let wugang_json = load_project_files_json(&wugang_dir);

    let wg_vis_raw = engine::ide_build_world_visuals(wugang_json.clone(), "{}".to_string())
        .expect("雾港 ideBuildWorldVisuals 失败");
    let wg_vis: Value = serde_json::from_str(&wg_vis_raw).unwrap();
    assert_eq!(wg_vis["ok"], Value::Bool(true));
    let wg_nodes = wg_vis["worldTree"]["nodes"].as_array().unwrap();
    assert!(!wg_nodes.is_empty(), "雾港应包含事件节点");
    assert!(
        !wg_vis["relationGraph"]["nodes"]
            .as_array()
            .unwrap()
            .is_empty(),
        "雾港关系图不应为空"
    );
    assert!(
        !wg_vis["characterProfiles"].as_array().unwrap().is_empty(),
        "雾港角色分期档案不应为空"
    );

    // 雾港 What-If：寻找一个含非默认分支的事件改分支，验证 branchChanged
    let mut branch_override_event: Option<(String, String)> = None;
    for node in wg_nodes {
        let default_br = node["defaultBranch"].as_str().unwrap_or("");
        if let Some(branches) = node["branches"].as_array() {
            for br in branches {
                let bid = br["id"].as_str().unwrap_or("");
                if !bid.is_empty() && bid != default_br {
                    branch_override_event =
                        Some((node["id"].as_str().unwrap().to_string(), bid.to_string()));
                    break;
                }
            }
        }
        if branch_override_event.is_some() {
            break;
        }
    }
    if let Some((ev_id, alt_branch)) = branch_override_event {
        let wg_wi_raw = engine::ide_run_what_if(
            wugang_json.clone(),
            json!({
                "branches": { ev_id.clone(): alt_branch.clone() }
            })
            .to_string(),
        )
        .expect("雾港改分支 ideRunWhatIf 失败");
        let wg_wi: Value = serde_json::from_str(&wg_wi_raw).unwrap();
        assert_eq!(wg_wi["ok"], Value::Bool(true), "雾港改分支应成功：{wg_wi}");
        let changed = wg_wi["branchChanged"].as_array().unwrap();
        assert!(
            changed
                .iter()
                .any(|item| item["id"].as_str() == Some(ev_id.as_str())
                    && item["ifBranch"].as_str() == Some(alt_branch.as_str())),
            "改分支事件应出现在 branchChanged 中：{wg_wi}"
        );
    }

    let wg_ctx_raw = engine::ide_preview_context(
        wugang_json,
        json!({ "inputText": "在雾港码头巡视。" }).to_string(),
    )
    .expect("雾港 idePreviewContext 失败");
    let wg_ctx: Value = serde_json::from_str(&wg_ctx_raw).unwrap();
    assert_eq!(wg_ctx["ok"], Value::Bool(true));
    assert!(wg_ctx["totalChars"].as_u64().unwrap_or(0) > 100);
}

#[test]
fn test_real_portable_pty_spawn_utf8_resize_and_kill() {
    let tmp = make_temp_dir("pty_real");

    // 校验非法目录拦截
    let bad_res = terminal::terminal_spawn_with_callback(
        "bad-term".to_string(),
        tmp.join("does-not-exist").to_string_lossy().to_string(),
        80,
        24,
        None,
        |_| Ok(()),
    );
    assert!(bad_res.is_err(), "不存在的 cwd 应被拒绝");

    let collected = Arc::new(Mutex::new(String::new()));
    let exited = Arc::new(Mutex::new(false));
    let collected_cb = Arc::clone(&collected);
    let exited_cb = Arc::clone(&exited);

    let session_id = storage::generate_id("pty");
    let shell = if cfg!(windows) {
        None
    } else {
        Some("/bin/sh".to_string())
    };

    terminal::terminal_spawn_with_callback(
        session_id.clone(),
        tmp.to_string_lossy().to_string(),
        80,
        24,
        shell,
        move |ev| {
            match ev.kind {
                terminal::TerminalOutputEventKind::Output => {
                    collected_cb.lock().unwrap().push_str(&ev.data);
                }
                terminal::TerminalOutputEventKind::Exited => {
                    *exited_cb.lock().unwrap() = true;
                }
                terminal::TerminalOutputEventKind::Error => {}
            }
            Ok(())
        },
    )
    .expect("启动真实 PTY 终端失败");

    // 调整终端尺寸
    terminal::terminal_resize(&session_id, 120, 40).expect("PTY resize 失败");

    // 写入确定性命令，包含 ASCII 标记与多字节中文 UTF-8 字符
    let cmd = if cfg!(windows) {
        "echo YGG_PTY_OK 世界树内置终端\r\n"
    } else {
        "printf 'YGG_PTY_OK_世界树内置终端\\n'\n"
    };
    terminal::terminal_write(&session_id, cmd).expect("PTY write 失败");

    let deadline = Instant::now() + Duration::from_secs(6);
    let mut saw_marker = false;
    while Instant::now() < deadline {
        let snapshot = collected.lock().unwrap().clone();
        if snapshot.contains("YGG_PTY_OK_世界树内置终端")
            || (cfg!(windows) && snapshot.contains("YGG_PTY_OK"))
        {
            saw_marker = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }

    let output = collected.lock().unwrap().clone();
    assert!(
        saw_marker,
        "PTY 应在超时前输出预期标记，实际输出：\n{output}"
    );
    assert!(
        !output.contains('\u{FFFD}'),
        "PTY 中文 UTF-8 输出不得出现替换符 U+FFFD：\n{output}"
    );

    // 干净终止子进程并回收读线程（零僵尸）
    let killed = terminal::terminal_kill(&session_id).expect("PTY kill 失败");
    assert!(killed, "首次 kill 应返回 true");

    let exit_deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < exit_deadline {
        if *exited.lock().unwrap() {
            break;
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    assert!(
        *exited.lock().unwrap(),
        "PTY kill 后后台读线程应干净退出并触发 Exited 事件"
    );
    assert!(
        !terminal::terminal_kill(&session_id).unwrap(),
        "重复 kill 已关闭会话应安全返回 false"
    );

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_local_project_play_hot_reload_and_direct_novel_isolation() {
    let tmp = make_temp_dir("local_three_modes");
    let app_data = tmp.join("app_data");
    let local_proj = tmp.join("wugang_local");
    fs::create_dir_all(&app_data).unwrap();
    copy_dir_recursive(
        &repo_root().join("test").join("fixtures").join("雾港"),
        &local_proj,
    );

    // 记录原始 本地 世界书/ 完整文件快照
    let wb_before: BTreeMap<String, String> =
        storage::read_world_files_dir(&local_proj.join("世界书")).unwrap();
    assert!(!wb_before.is_empty());

    // 1. 为本地项目准备隔离试玩会话
    let prep_raw = workspace::workspace_prepare_local_play_session(
        app_data.to_str().unwrap(),
        local_proj.to_str().unwrap(),
        false,
    )
    .expect("准备本地试玩会话失败");
    let prep: Value = serde_json::from_str(&prep_raw).unwrap();
    assert_eq!(prep["ok"], Value::Bool(true));
    let world_id = prep["worldId"].as_str().unwrap().to_string();
    assert!(
        world_id.starts_with("local-"),
        "本地试玩会话 worldId 应使用 local- 前缀"
    );
    let session_dir = PathBuf::from(prep["sessionDir"].as_str().unwrap());
    assert!(
        session_dir.starts_with(app_data.join("local_play_sessions")),
        "本地试玩存档必须持久化在 app_data/local_play_sessions/<root_hash>/"
    );
    assert!(
        session_dir.join("saves").join("save-1.json").is_file(),
        "应创建独立持久化存档文件"
    );

    // 确认不会污染移动端书架 worlds 列表
    let shelf = storage::list_worlds(app_data.to_str().unwrap()).unwrap();
    assert!(
        shelf.iter().all(|w| w.id != world_id),
        "本地 IDE 试玩会话不得混入移动端书架列表"
    );

    // 2. 在 IDE 修改本地卡面.yaml 后热重载试玩会话
    let face_content = [
        "卡ID: yggdrasill.wugang.local.test",
        "卡版本: 1.0.0",
        "名称: 雾港热重载测试版",
        "描述: 雾港测试描述。",
        "开局:",
        "  开局时间: 潮历001年01月01日",
        "  玩家:",
        "    模式: 自建",
        "    档案: {}",
        "开场白: 热重载后的全新雾港开场白。",
        "",
    ]
    .join("\n");
    workspace::workspace_write_file(local_proj.to_str().unwrap(), "卡面.yaml", &face_content)
        .expect("写入卡面.yaml 失败");

    let reload_raw = workspace::workspace_prepare_local_play_session(
        app_data.to_str().unwrap(),
        local_proj.to_str().unwrap(),
        true,
    )
    .expect("热重载本地试玩会话失败");
    let reloaded: Value = serde_json::from_str(&reload_raw).unwrap();
    assert_eq!(reloaded["ok"], Value::Bool(true));
    assert_eq!(reloaded["reloaded"], Value::Bool(true));
    assert_eq!(reloaded["title"].as_str(), Some("雾港热重载测试版"));
    assert_eq!(
        reloaded["session"]["meta"]["title"].as_str(),
        Some("雾港热重载测试版")
    );

    // 3. 写作态直连本地 <root_path>/小说/ 读写，并与 世界书/ 严格隔离
    let novel_ws_raw = novel::load_workspace_json(app_data.to_str().unwrap(), &world_id)
        .expect("加载本地项目写作态失败");
    let novel_ws: Value = serde_json::from_str(&novel_ws_raw).unwrap();
    assert_eq!(novel_ws["world_id"].as_str(), Some(world_id.as_str()));

    let created_raw = novel::create_chapter(
        app_data.to_str().unwrap(),
        &world_id,
        "main".to_string(),
        "第一章 · 雾港晨钟".to_string(),
        "{}".to_string(),
        "晨雾漫过灯塔石阶，港口的铜钟敲响了第一声。".to_string(),
        None,
        None,
        None,
    )
    .expect("本地项目创建小说章节失败");
    let created: Value = serde_json::from_str(&created_raw).unwrap();
    let chapter_id = created["active_chapter_id"].as_str().unwrap().to_string();

    // 验证稿件真实按标准 小说/ 格式落在 <local_root>/小说/
    assert!(
        local_proj.join("小说").join("书目.yaml").is_file(),
        "书目.yaml 应直接落在本地项目 小说/ 下"
    );
    assert!(
        local_proj.join("小说").join(&chapter_id).is_file(),
        "章节正文应直接落在本地项目 小说/{chapter_id} 下"
    );
    assert!(
        chapter_id.starts_with("正文/") && chapter_id.ends_with(".md"),
        "标准章节 ID 应为相对路径 正文/*.md：{chapter_id}"
    );

    // 验证 POV 上下文构建直读实时本地世界书成功
    let pov_raw = novel::prepare_pov_context(
        app_data.to_str().unwrap(),
        &world_id,
        &chapter_id,
        "续写一段雾港码头见闻。".to_string(),
    )
    .expect("本地项目 POV 续写上下文构建失败");
    let pov: Value = serde_json::from_str(&pov_raw).unwrap();
    assert_eq!(pov["ok"], Value::Bool(true));

    // 最终红线验证：本地项目 世界书/ 100% 未被写入任何临时文件或存档垃圾
    let wb_after: BTreeMap<String, String> =
        storage::read_world_files_dir(&local_proj.join("世界书")).unwrap();
    assert_eq!(
        wb_before, wb_after,
        "本地试玩与写作态操作后，本地项目 世界书/ 必须保持 100% 字节不变"
    );
    assert!(
        !local_proj.join("saves").exists(),
        "本地项目根目录不得生成 saves 临时目录"
    );

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_world_map_visuals_on_sanguo_and_wugang_unmodified() {
    // 1. 示范《三国演义》：含 settings/space.yaml 与示范底图字段
    let sanguo_dir = repo_root().join("examples").join("three-kingdoms");
    let sanguo_json = load_project_files_json(&sanguo_dir);
    let sanguo_vis: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(sanguo_json, "{}".to_string())
            .expect("三国 ide_build_world_visuals 失败"),
    )
    .unwrap();
    assert_eq!(sanguo_vis["ok"], Value::Bool(true));

    let sg_map = &sanguo_vis["worldMap"];
    assert_eq!(sg_map["hasSpatialConfig"], Value::Bool(true));
    assert_eq!(sg_map["hasAnySpatialFields"], Value::Bool(true));
    assert!(!sg_map["spatial"].is_null());
    let sg_spaces = sg_map["spaces"].as_array().unwrap();
    assert!(
        sg_spaces
            .iter()
            .any(|s| s["id"].as_str() == Some("__world__") && s["name"].as_str() == Some("世界")),
        "三国演义应包含默认根空间「世界」"
    );
    let sg_nodes = sg_map["nodes"].as_array().unwrap();
    assert!(
        sg_nodes.iter().any(|n| n["id"].as_str() == Some("涿县")),
        "三国演义地图节点应包含涿县"
    );
    assert!(
        !sg_map["timelinePoints"].as_array().unwrap().is_empty(),
        "三国演义应提取纪年时间轴刻度"
    );
    assert!(
        !sg_map["characters"].as_array().unwrap().is_empty(),
        "三国演义应包含人物所在地点列表"
    );

    // 2. 未修改的雾港全语法夹具：保留层级地点结构
    let wugang_dir = repo_root().join("test").join("fixtures").join("雾港");
    let wugang_json = load_project_files_json(&wugang_dir);
    let wg_vis: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(wugang_json, "{}".to_string())
            .expect("雾港 ide_build_world_visuals 失败"),
    )
    .unwrap();
    assert_eq!(wg_vis["ok"], Value::Bool(true));

    let wg_map = &wg_vis["worldMap"];
    assert_eq!(wg_map["hasSpatialConfig"], Value::Bool(false));
    let wg_nodes = wg_map["nodes"].as_array().unwrap();
    for expected_id in ["北湾", "雾港", "上城", "码头区", "灯塔", "商会馆"] {
        assert!(
            wg_nodes
                .iter()
                .any(|n| n["id"].as_str() == Some(expected_id)),
            "雾港地图节点应包含 {expected_id}"
        );
    }
    let shanghui = wg_nodes
        .iter()
        .find(|n| n["id"].as_str() == Some("商会馆"))
        .unwrap();
    assert_eq!(shanghui["parentId"].as_str(), Some("上城"));
    assert_eq!(shanghui["positioned"], Value::Bool(false));
}

#[test]
fn test_spatial_distance_slice_and_update_with_checker_roundtrip() {
    let wugang_dir = repo_root().join("test").join("fixtures").join("雾港");
    let base_files = storage::read_world_files_dir(&wugang_dir).expect("读取雾港夹具失败");

    // A. 验证 3 套空间预设初始化（ancient / modern / scifi）与 check_worldbook 0 错误闭环
    let base_json = serde_json::to_string(&base_files).unwrap();
    for preset in ["ancient", "modern", "scifi"] {
        let init_raw = engine::ide_update_location_spatial(
            base_json.clone(),
            json!({
                "action": "initSpatialConfig",
                "preset": preset,
            })
            .to_string(),
        )
        .expect("initSpatialConfig 调用失败");
        let init_val: Value = serde_json::from_str(&init_raw).unwrap();
        assert_eq!(
            init_val["ok"],
            Value::Bool(true),
            "预设 {preset} 初始化应成功：{init_val}"
        );
        let cfg_file = init_val["file"].as_str().unwrap().to_string();
        assert_eq!(cfg_file, "世界书/设定/空间.yaml");
        let cfg_content = init_val["content"].as_str().unwrap().to_string();

        let mut with_preset = base_files.clone();
        with_preset.insert(cfg_file, cfg_content);
        let check_raw = engine::check_worldbook(serde_json::to_string(&with_preset).unwrap())
            .expect("check_worldbook 失败");
        let check_val: Value = serde_json::from_str(&check_raw).unwrap();
        assert_eq!(
            check_val["errors"]
                .as_array()
                .map(|a| a.len())
                .unwrap_or(99),
            0,
            "预设 {preset} 写入后 check_worldbook 应 0 错误：{check_val}"
        );
    }

    // B. 无 设定/空间.yaml 的旧世界书直接 setCoord -> 纯数字坐标且 0 错误
    let legacy_set_raw = engine::ide_update_location_spatial(
        base_json.clone(),
        json!({
            "action": "setCoord",
            "locationId": "灯塔",
            "offset": [120, -45],
        })
        .to_string(),
    )
    .expect("旧世界书 setCoord 失败");
    let legacy_set: Value = serde_json::from_str(&legacy_set_raw).unwrap();
    assert_eq!(legacy_set["ok"], Value::Bool(true), "{legacy_set}");
    assert_eq!(legacy_set["formattedCoord"], json!([120, -45]));
    let mut with_legacy_coord = base_files.clone();
    with_legacy_coord.insert(
        legacy_set["file"].as_str().unwrap().to_string(),
        legacy_set["content"].as_str().unwrap().to_string(),
    );
    let legacy_check: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&with_legacy_coord).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        legacy_check["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "纯数字坐标写入后应 0 错误：{legacy_check}"
    );

    // C. 构造完整增强空间世界书：相对坐标、多 z 楼层、独立空间、双向/单向通道
    let mut spatial_files = base_files.clone();
    let ancient_init: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            base_json.clone(),
            json!({ "action": "initSpatialConfig", "preset": "ancient" }).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    spatial_files.insert(
        ancient_init["file"].as_str().unwrap().to_string(),
        ancient_init["content"].as_str().unwrap().to_string(),
    );

    // 写入层级坐标与通道
    spatial_files.insert(
        "世界书/地点/北湾/北湾.txt".to_string(),
        "地点ID: 北湾\n类型: 海域\n概况: 两岬环抱的冷水海湾，湾口暗礁在落潮时露出水面。\n坐标: [0里, 0里]\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/雾港.txt".to_string(),
        "地点ID: 雾港\n类型: 港镇\n概况: 沿湾坡建起的港镇，吊货架与屋顶风向标隔街相望。\n主管势力: 港务署\n坐标: [10里, 5里]\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/上城/上城.txt".to_string(),
        "地点ID: 上城\n类型: 街区\n概况: 陡坡上的石砌街区，窄巷挡风，屋檐设有接雨水的槽。\n相邻: [码头区]\n坐标: [0里, 2里]\n通道:\n  - 目标: 码头区\n    地形: 官道\n    双向: true\n  - 目标: 灯塔\n    地形: 山路\n    双向: false\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/码头区/码头区.txt".to_string(),
        "地点ID: 码头区\n类型: 街区\n概况: 栈桥之间夹着晒网场，石阶旁的潮痕能看出水位。\n相邻: [上城]\n坐标: [3里, 0里]\n通道:\n  - 目标: 灯塔\n    地形: 水路\n    双向: true\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/灯塔/灯塔.txt".to_string(),
        "地点ID: 灯塔\n类型: 地标\n概况: 灰石塔立在东岬，旋梯通向装有遮光板的灯室。\n坐标: [6里, 2里]\n通道:\n  - 目标: 雾境裂隙\n    方式: 潮汐秘门\n    双向: true\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/上城/商会馆/商会馆.txt".to_string(),
        "地点ID: 商会馆\n类型: 地标\n概况: 厚墙院落围着称货厅，门廊足以容下卸货用的手推车。\n坐标: [20步, 10步, 0步]\n"
            .to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/上城/称货厅/称货厅.txt".to_string(),
        "地点ID: 称货厅\n类型: 地标\n概况: 一层称货大厅。\n坐标: [0步, 0步, 0步]\n".to_string(),
    );
    spatial_files.insert(
        "世界书/地点/北湾/雾港/上城/议事阁/议事阁.txt".to_string(),
        "地点ID: 议事阁\n类型: 地标\n概况: 二层议事木阁。\n坐标: [5步, 0步, 2丈]\n".to_string(),
    );
    spatial_files.insert(
        "世界书/地点/雾境裂隙/雾境裂隙.txt".to_string(),
        "地点ID: 雾境裂隙\n类型: 海域\n概况: 隐在海雾深处的独立秘境。\n独立空间: true\n坐标: [0里, 0里]\n"
            .to_string(),
    );

    let spatial_json = serde_json::to_string(&spatial_files).unwrap();
    let spatial_check: Value =
        serde_json::from_str(&engine::check_worldbook(spatial_json.clone()).unwrap()).unwrap();
    assert_eq!(
        spatial_check["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "增强空间世界书 check_worldbook 应 0 错误：{spatial_check}"
    );

    // 1) ide_build_world_visuals worldMap 验证
    let vis: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(spatial_json.clone(), "{}".to_string()).unwrap(),
    )
    .unwrap();
    assert_eq!(vis["ok"], Value::Bool(true));
    let wm = &vis["worldMap"];
    assert_eq!(wm["hasSpatialConfig"], Value::Bool(true));
    assert_eq!(wm["hasAnySpatialFields"], Value::Bool(true));
    assert_eq!(wm["spatial"]["baseUnit"].as_str(), Some("步"));
    let spaces = wm["spaces"].as_array().unwrap();
    assert!(spaces
        .iter()
        .any(|s| s["id"].as_str() == Some("__world__") && s["name"].as_str() == Some("世界")));
    assert!(spaces.iter().any(|s| s["id"].as_str() == Some("雾境裂隙")));

    let nodes = wm["nodes"].as_array().unwrap();
    let yishige = nodes
        .iter()
        .find(|n| n["id"].as_str() == Some("议事阁"))
        .unwrap();
    assert_eq!(yishige["positioned"], Value::Bool(true));
    assert!(
        (yishige["zLevel"].as_f64().unwrap_or(0.0) - 4.0).abs() < 1e-6,
        "2丈 应换算为 4步：{yishige}"
    );

    let edges = wm["edges"].as_array().unwrap();
    assert!(
        edges.iter().any(|e| {
            e["from"].as_str() == Some("上城")
                && e["to"].as_str() == Some("码头区")
                && e["bidirectional"] == Value::Bool(true)
        }),
        "上城<->码头区 应合并为一条双向边：{edges:?}"
    );
    assert!(
        edges.iter().any(|e| {
            e["from"].as_str() == Some("上城")
                && e["to"].as_str() == Some("灯塔")
                && e["bidirectional"] == Value::Bool(false)
        }),
        "上城->灯塔 单向山路应保持 bidirectional=false"
    );
    assert!(
        edges.iter().any(|e| {
            ((e["from"].as_str() == Some("灯塔") && e["to"].as_str() == Some("雾境裂隙"))
                || (e["from"].as_str() == Some("雾境裂隙") && e["to"].as_str() == Some("灯塔")))
                && e["crossSpace"] == Value::Bool(true)
        }),
        "灯塔<->雾境裂隙 应标记 crossSpace=true"
    );

    // 2) ide_query_spatial_distance 同空间测距 & 跨空间测距
    let dist_same: Value = serde_json::from_str(
        &engine::ide_query_spatial_distance(
            spatial_json.clone(),
            "上城".to_string(),
            "灯塔".to_string(),
            "{}".to_string(),
        )
        .expect("同空间测距失败"),
    )
    .unwrap();
    assert_eq!(dist_same["ok"], Value::Bool(true));
    assert_eq!(dist_same["sameSpace"], Value::Bool(true));
    assert!(
        dist_same["straight"]["distanceBase"]
            .as_f64()
            .unwrap_or(0.0)
            > 0.0,
        "直线距离应大于 0：{dist_same}"
    );
    assert_eq!(dist_same["route"]["reachable"], Value::Bool(true));
    assert!(
        !dist_same["route"]["travelTimes"]
            .as_array()
            .unwrap()
            .is_empty(),
        "应返回各行程速率耗时表：{dist_same}"
    );

    let dist_cross: Value = serde_json::from_str(
        &engine::ide_query_spatial_distance(
            spatial_json.clone(),
            "上城".to_string(),
            "雾境裂隙".to_string(),
            "{}".to_string(),
        )
        .expect("跨空间测距失败"),
    )
    .unwrap();
    assert_eq!(dist_cross["ok"], Value::Bool(true));
    assert_eq!(dist_cross["sameSpace"], Value::Bool(false));
    assert!(
        dist_cross["straight"].is_null(),
        "跨独立空间 straight 应为 null：{dist_cross}"
    );
    assert_eq!(dist_cross["route"]["reachable"], Value::Bool(true));
    assert_eq!(dist_cross["route"]["crossSpace"], Value::Bool(true));

    // 3) ide_render_location_slice 焦点切片
    let slice_val: Value = serde_json::from_str(
        &engine::ide_render_location_slice(
            spatial_json.clone(),
            "上城".to_string(),
            json!({ "maxNearby": 6 }).to_string(),
        )
        .expect("焦点切片渲染失败"),
    )
    .unwrap();
    assert_eq!(slice_val["ok"], Value::Bool(true));
    assert_eq!(slice_val["focusId"].as_str(), Some("上城"));
    assert!(
        slice_val["slice"]["当前位置链"]
            .as_str()
            .unwrap_or("")
            .contains("雾港"),
        "当前位置链应包含上级雾港：{slice_val}"
    );
    assert!(
        !slice_val["slice"]["邻近与出口"]
            .as_array()
            .unwrap()
            .is_empty(),
        "邻近与出口不应为空：{slice_val}"
    );

    // 4) 带空间声明的 setCoord 格式化写回 + check_worldbook 0 错误
    let upd_val: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": [1800, 900],
            })
            .to_string(),
        )
        .expect("setCoord 调用失败"),
    )
    .unwrap();
    assert_eq!(upd_val["ok"], Value::Bool(true), "{upd_val}");
    assert_eq!(upd_val["formattedCoord"], json!(["6里", "3里"]));
    let mut after_upd = spatial_files.clone();
    after_upd.insert(
        upd_val["file"].as_str().unwrap().to_string(),
        upd_val["content"].as_str().unwrap().to_string(),
    );
    let upd_check: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&after_upd).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        upd_check["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "带单位坐标写回后 check_worldbook 应 0 错误：{upd_check}"
    );

    // 4b) 3D 混合量级 setCoord（无 preferUnit）逐轴独立选单位 + check_worldbook 0 错误 + 往返 0 漂移
    let upd_3d_val: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": [1800, 900, 4],
            })
            .to_string(),
        )
        .expect("3D 混合量级 setCoord 调用失败"),
    )
    .unwrap();
    assert_eq!(upd_3d_val["ok"], Value::Bool(true), "{upd_3d_val}");
    assert_eq!(
        upd_3d_val["formattedCoord"],
        json!(["6里", "3里", "2丈"]),
        "无 preferUnit 时各轴应独立选最可读单位避免 z=4步 漂移：{upd_3d_val}"
    );
    let mut after_upd_3d = spatial_files.clone();
    after_upd_3d.insert(
        upd_3d_val["file"].as_str().unwrap().to_string(),
        upd_3d_val["content"].as_str().unwrap().to_string(),
    );
    let after_upd_3d_json = serde_json::to_string(&after_upd_3d).unwrap();
    let upd_3d_check: Value =
        serde_json::from_str(&engine::check_worldbook(after_upd_3d_json.clone()).unwrap()).unwrap();
    assert_eq!(
        upd_3d_check["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "3D 混合量级坐标写回后 check_worldbook 应 0 错误：{upd_3d_check}"
    );
    let vis_3d: Value = serde_json::from_str(
        &engine::ide_build_world_visuals(after_upd_3d_json, "{}".to_string())
            .expect("3D 往返 ide_build_world_visuals 失败"),
    )
    .unwrap();
    let lighthouse_3d = vis_3d["worldMap"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"].as_str() == Some("灯塔"))
        .expect("应包含灯塔节点");
    let lh_offset = lighthouse_3d["offset"].as_array().unwrap();
    assert!((lh_offset[0].as_f64().unwrap() - 1800.0).abs() < 1e-9);
    assert!((lh_offset[1].as_f64().unwrap() - 900.0).abs() < 1e-9);
    assert!(
        (lh_offset[2].as_f64().unwrap() - 4.0).abs() < 1e-9,
        "z 轴往返应严格等于 4 步零漂移：{lighthouse_3d}"
    );
    assert!(
        (lighthouse_3d["zLevel"].as_f64().unwrap() - 4.0).abs() < 1e-9,
        "zLevel 往返应严格等于 4 步零漂移：{lighthouse_3d}"
    );

    // 验证 0 水平分量沿用水平主单位、负小量级 z 轴保持精确单位
    let upd_zero_neg: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": [1800, 0, -1],
            })
            .to_string(),
        )
        .expect("含零与负 z 分量 setCoord 失败"),
    )
    .unwrap();
    assert_eq!(upd_zero_neg["ok"], Value::Bool(true), "{upd_zero_neg}");
    assert_eq!(
        upd_zero_neg["formattedCoord"],
        json!(["6里", "0里", "-1步"])
    );

    // 5) 非法输入必须返回结构化 {ok: false, error} 而不崩溃
    for bad_payload in [
        json!({ "action": "setCoord", "locationId": "不存在地点", "offset": [10, 20] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": [10] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": [1e15, 0] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": ["6里", "3里", "5英尺"] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": ["abc", "0里"] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": ["", "0里"] }),
        json!({ "action": "setCoord", "locationId": "灯塔", "offset": ["6里", "3里", ""] }),
        json!({ "action": "initSpatialConfig", "preset": "unknown_preset" }),
        json!({ "action": "unknownAction" }),
    ] {
        let bad_val: Value = serde_json::from_str(
            &engine::ide_update_location_spatial(spatial_json.clone(), bad_payload.to_string())
                .expect("非法输入应返回结构化 JSON 而非引擎 panic"),
        )
        .unwrap();
        assert_eq!(
            bad_val["ok"],
            Value::Bool(false),
            "非法输入应返回 ok=false：{bad_payload} -> {bad_val}"
        );
        assert!(
            !bad_val["error"].as_str().unwrap_or("").is_empty(),
            "非法输入应携带明确 error 说明：{bad_val}"
        );
    }
}

#[test]
fn test_spatial_set_coord_unit_strings_and_resolved_offset() {
    let wugang_dir = repo_root().join("test").join("fixtures").join("雾港");
    let base_files = storage::read_world_files_dir(&wugang_dir).expect("读取雾港夹具失败");
    let base_json = serde_json::to_string(&base_files).unwrap();

    // 1. 无 设定/空间.yaml：接受纯数字字符串，z="0" 归一化为 2D，拒绝带单位字符串
    let legacy_num_str: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            base_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": ["12.5", "-3.25", "0"],
            })
            .to_string(),
        )
        .expect("无空间声明纯数字字符串 setCoord 失败"),
    )
    .unwrap();
    assert_eq!(legacy_num_str["ok"], Value::Bool(true), "{legacy_num_str}");
    assert_eq!(legacy_num_str["formattedCoord"], json!([12.5, -3.25]));
    assert_eq!(legacy_num_str["resolvedOffset"], json!([12.5, -3.25, 0]));

    let legacy_unit_err: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            base_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": ["12.5", "-3.25", "2丈"],
            })
            .to_string(),
        )
        .expect("无空间声明带单位字符串应返回结构化错误"),
    )
    .unwrap();
    assert_eq!(legacy_unit_err["ok"], Value::Bool(false));
    assert!(!legacy_unit_err["error"].as_str().unwrap_or("").is_empty());

    // 2. 带古风空间设定：字符串分量经 core/spatial.mjs::parseLengthValue 单一事实源解析
    let mut spatial_files = base_files.clone();
    let ancient_init: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            base_json,
            json!({ "action": "initSpatialConfig", "preset": "ancient" }).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    spatial_files.insert(
        ancient_init["file"].as_str().unwrap().to_string(),
        ancient_init["content"].as_str().unwrap().to_string(),
    );
    let spatial_json = serde_json::to_string(&spatial_files).unwrap();

    // 2a) 正高度 ["6里", "-3里", "2丈"] -> resolvedOffset [1800, -900, 4] + check_worldbook 0 错误
    let pos_3d: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": ["6里", "-3里", "2丈"],
            })
            .to_string(),
        )
        .expect("带单位 3D setCoord 失败"),
    )
    .unwrap();
    assert_eq!(pos_3d["ok"], Value::Bool(true), "{pos_3d}");
    assert_eq!(pos_3d["formattedCoord"], json!(["6里", "-3里", "2丈"]));
    let pos_resolved = pos_3d["resolvedOffset"].as_array().unwrap();
    assert_eq!(pos_resolved.len(), 3);
    assert!((pos_resolved[0].as_f64().unwrap() - 1800.0).abs() < 1e-9);
    assert!((pos_resolved[1].as_f64().unwrap() - (-900.0)).abs() < 1e-9);
    assert!((pos_resolved[2].as_f64().unwrap() - 4.0).abs() < 1e-9);
    let mut files_pos = spatial_files.clone();
    files_pos.insert(
        pos_3d["file"].as_str().unwrap().to_string(),
        pos_3d["content"].as_str().unwrap().to_string(),
    );
    let check_pos: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&files_pos).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        check_pos["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "带单位 3D 写回 check_worldbook 应 0 错误：{check_pos}"
    );

    // 2b) 负高度 ["0步", "0步", "-1丈"] -> resolvedOffset [0, 0, -2] + check_worldbook 0 错误
    let neg_z: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": ["0步", "0步", "-1丈"],
            })
            .to_string(),
        )
        .expect("负高度 setCoord 失败"),
    )
    .unwrap();
    assert_eq!(neg_z["ok"], Value::Bool(true), "{neg_z}");
    assert_eq!(neg_z["formattedCoord"], json!(["0步", "0步", "-1丈"]));
    let neg_resolved = neg_z["resolvedOffset"].as_array().unwrap();
    assert!((neg_resolved[0].as_f64().unwrap() - 0.0).abs() < 1e-9);
    assert!((neg_resolved[1].as_f64().unwrap() - 0.0).abs() < 1e-9);
    assert!((neg_resolved[2].as_f64().unwrap() - (-2.0)).abs() < 1e-9);
    let mut files_neg = spatial_files.clone();
    files_neg.insert(
        neg_z["file"].as_str().unwrap().to_string(),
        neg_z["content"].as_str().unwrap().to_string(),
    );
    let check_neg: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&files_neg).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        check_neg["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "负高度写回 check_worldbook 应 0 错误：{check_neg}"
    );

    // 2c) z = "0步" 归一化为 2D 写盘，且 resolvedOffset 补齐 3 元 [1800, 900, 0]
    let zero_z: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": ["6里", "3里", "0步"],
            })
            .to_string(),
        )
        .expect("z=0步 归一化 setCoord 失败"),
    )
    .unwrap();
    assert_eq!(zero_z["ok"], Value::Bool(true), "{zero_z}");
    assert_eq!(zero_z["formattedCoord"], json!(["6里", "3里"]));
    let zero_resolved = zero_z["resolvedOffset"].as_array().unwrap();
    assert_eq!(zero_resolved.len(), 3);
    assert!((zero_resolved[0].as_f64().unwrap() - 1800.0).abs() < 1e-9);
    assert!((zero_resolved[1].as_f64().unwrap() - 900.0).abs() < 1e-9);
    assert!((zero_resolved[2].as_f64().unwrap() - 0.0).abs() < 1e-9);
    let mut files_zero = spatial_files.clone();
    files_zero.insert(
        zero_z["file"].as_str().unwrap().to_string(),
        zero_z["content"].as_str().unwrap().to_string(),
    );
    let check_zero: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&files_zero).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        check_zero["errors"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(99),
        0,
        "z=0步 归一化写回 check_worldbook 应 0 错误：{check_zero}"
    );

    // 2d) 有空间声明时也兼容纯数字字符串与混合数字+字符串输入
    let mixed_in: Value = serde_json::from_str(
        &engine::ide_update_location_spatial(
            spatial_json.clone(),
            json!({
                "action": "setCoord",
                "locationId": "灯塔",
                "offset": [1800, "900", "2 丈"],
            })
            .to_string(),
        )
        .expect("混合数字与字符串 setCoord 失败"),
    )
    .unwrap();
    assert_eq!(mixed_in["ok"], Value::Bool(true), "{mixed_in}");
    assert_eq!(mixed_in["formattedCoord"], json!(["6里", "3里", "2丈"]));
    assert_eq!(mixed_in["resolvedOffset"], json!([1800, 900, 4]));

    // 2e) 非法字符串分量（未声明单位 "5英尺"、非数字 "abc"、空串 ""、越界 "1e15步"）返回结构化错误
    for bad_offset in [
        json!(["6里", "3里", "5英尺"]),
        json!(["abc", "3里", "0步"]),
        json!(["", "3里"]),
        json!(["6里", "   ", "0步"]),
        json!(["1e15步", "0步"]),
    ] {
        let bad_res: Value = serde_json::from_str(
            &engine::ide_update_location_spatial(
                spatial_json.clone(),
                json!({
                    "action": "setCoord",
                    "locationId": "灯塔",
                    "offset": bad_offset,
                })
                .to_string(),
            )
            .expect("非法字符串分量应返回结构化 JSON"),
        )
        .unwrap();
        assert_eq!(
            bad_res["ok"],
            Value::Bool(false),
            "{bad_offset} -> {bad_res}"
        );
        assert!(
            !bad_res["error"].as_str().unwrap_or("").is_empty(),
            "应返回清晰 error 说明：{bad_res}"
        );
    }
}
