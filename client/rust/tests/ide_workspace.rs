use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};
use ygg_rust_core::{engine, package, storage, workspace};

const EXPECTED_PROGRAM_FINGERPRINT: &str =
    "a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960";

fn repo_root() -> PathBuf {
    // client/rust -> repo root
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn make_temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "ygg_ide_test_{}_{}_{}",
        label,
        std::process::id(),
        storage::generate_id("t")
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn assert_cli_worldbook_is_clean(worldbook: &Path) {
    let client_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("无法定位 client 目录");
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

fn default_opening_summary(target_dir: &Path) -> String {
    let yaml = fs::read_to_string(target_dir.join("世界书/历史/开局方案/默认开局.yaml"))
        .expect("读取默认开局.yaml 失败");
    yaml.lines()
        .find_map(|line| line.strip_prefix("概述:"))
        .map(|value| value.trim().trim_matches('"').to_string())
        .expect("默认开局.yaml 应包含 概述 字段")
}

fn assert_default_opening_summary_len(target_dir: &Path, label: &str) {
    let summary = default_opening_summary(target_dir);
    let len = summary.chars().count();
    assert!(
        (40..=100).contains(&len),
        "{label} 默认开局.yaml 概述须为 40-100 字：{len} -> {summary}"
    );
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

#[test]
fn quickjs_checks_svg_namespaces_and_external_images() {
    let mut files = storage::read_world_files_dir(&repo_root().join("test/fixtures/雾港")).unwrap();
    files.insert(
        "世界书/地点/地点.txt".into(),
        "底图: {文件: map.svg, 范围: [0, 0, 1, 1]}\n".into(),
    );
    let standard = r##"<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect id="a"/><use xlink:href="#a"/></svg>"##;
    for (svg, safe) in [
        (standard, true),
        (r#"<svg xmlns="http://www.w3.org/1999/xhtml"/>"#, false),
        (
            "<svg><style>.a{background:image-set('//evil.com/a.png' 1x)}</style></svg>",
            false,
        ),
    ] {
        files.insert("地图/map.svg".into(), svg.into());
        let raw = engine::check_worldbook(serde_json::to_string(&files).unwrap()).unwrap();
        let checked: Value = serde_json::from_str(&raw).unwrap();
        let errors = checked["errors"].as_array().unwrap();
        if safe {
            assert!(errors.is_empty(), "{errors:?}");
        } else {
            assert_eq!(errors.len(), 1, "{errors:?}");
            assert_eq!(errors[0]["规则"], "空间.SVG安全");
        }
    }
}

#[test]
fn test_open_real_sanguo_and_wugang_and_ide_inspect() {
    let tmp = make_temp_dir("sanguo_wugang");
    let app_data = tmp.join("app_data");
    fs::create_dir_all(&app_data).unwrap();

    // 1. 复制真实 examples/three-kingdoms/ 副本并从项目根打开
    let sanguo_copy = tmp.join("sanguo_copy");
    copy_dir_recursive(
        &repo_root().join("examples").join("three-kingdoms"),
        &sanguo_copy,
    );

    let opened_raw =
        workspace::workspace_open_local(app_data.to_str().unwrap(), sanguo_copy.to_str().unwrap())
            .expect("打开三国演义副本失败");
    let opened: Value = serde_json::from_str(&opened_raw).unwrap();
    assert_eq!(opened["ok"], Value::Bool(true));
    let files_map = opened["files"].as_object().unwrap();
    let wb_count = files_map
        .keys()
        .filter(|k| k.starts_with("worldbook/"))
        .count();
    assert_eq!(wb_count, 752, "三国演义世界书文件数应为 752");

    let inspect_raw = engine::ide_inspect_project(opened["files"].to_string(), "{}".to_string())
        .expect("三国演义 ideInspectProject 失败");
    let inspect: Value = serde_json::from_str(&inspect_raw).unwrap();
    assert_eq!(inspect["ok"], Value::Bool(true));
    assert_eq!(
        inspect["summary"]["errorCount"].as_u64(),
        Some(0),
        "三国演义检查应 0 错误，实际：{:?}",
        inspect["diagnostics"]
    );
    assert!(
        inspect["symbols"].as_array().unwrap().len() > 100,
        "三国演义应导出完整符号表"
    );
    assert!(
        inspect["references"].as_array().unwrap().len() > 200,
        "三国演义应导出完整引用关系表"
    );

    // 2. 复制真实 test/fixtures/雾港/ 副本并直接打开其 `世界书/` 子目录（自动识别项目根）
    let wugang_copy = tmp.join("wugang_copy");
    copy_dir_recursive(
        &repo_root().join("test").join("fixtures").join("雾港"),
        &wugang_copy,
    );
    let opened_wg_raw = workspace::workspace_open_local(
        app_data.to_str().unwrap(),
        wugang_copy.join("世界书").to_str().unwrap(),
    )
    .expect("直接打开雾港 世界书/ 目录失败");
    let opened_wg: Value = serde_json::from_str(&opened_wg_raw).unwrap();
    assert_eq!(
        PathBuf::from(opened_wg["rootPath"].as_str().unwrap()),
        fs::canonicalize(&wugang_copy).unwrap(),
        "直接打开 世界书/ 应自动识别父目录为项目根"
    );
    let wg_wb_count = opened_wg["files"]
        .as_object()
        .unwrap()
        .keys()
        .filter(|k| k.starts_with("世界书/"))
        .count();
    assert_eq!(wg_wb_count, 87, "雾港世界书文件数应为 87");

    let wg_inspect_raw =
        engine::ide_inspect_project(opened_wg["files"].to_string(), "{}".to_string())
            .expect("雾港 ideInspectProject 失败");
    let wg_inspect: Value = serde_json::from_str(&wg_inspect_raw).unwrap();
    assert_eq!(wg_inspect["summary"]["errorCount"].as_u64(), Some(0));
    assert!(!wg_inspect["symbols"].as_array().unwrap().is_empty());
    assert!(!wg_inspect["references"].as_array().unwrap().is_empty());

    // 3. 验证 recent_local_projects 倒序去重持久化
    let settings = storage::load_settings(app_data.to_str().unwrap()).unwrap();
    assert_eq!(settings.recent_local_projects.len(), 2);
    assert_eq!(settings.recent_local_projects[0].title, "雾港");

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_ide_inspect_project_includes_authoring_hints() {
    let mut files =
        storage::read_world_files_dir(&repo_root().join("test").join("fixtures").join("雾港"))
            .unwrap();
    files.insert(
        "世界书/扮演准则/主角人设.txt".into(),
        "总则: 冷静谨慎。\n".into(),
    );
    let decl = files.get("世界书/设定/条目库.yaml").unwrap().replacen(
        "    简介: {形态: 文本}\n",
        "    简介: {形态: 文本}\n    说明: {形态: 文本}\n",
        1,
    );
    files.insert("世界书/设定/条目库.yaml".into(), decl);
    files.insert(
        "世界书/装备/工具/断水刀.txt".into(),
        "装备ID: 断水刀\n标签: 工具\n装备等级: 学徒\n简介: 刃口有缺的旧刀。\n说明: 秦守随身佩戴的旧刀。\n效果:\n  - 劈砍时省力。\n"
            .into(),
    );
    let basic_key = "世界书/角色/白棠/档案/白棠·少女期/基本信息.txt";
    let basic = files
        .get(basic_key)
        .unwrap()
        .replacen("种族: 人类", "种族: 高阶影魔（异形种）", 1)
        .replacen(
            "出身: 白帆商会会长的独女。",
            "出身: 来历未明（过往起点留白）。",
            1,
        );
    files.insert(basic_key.into(), basic);

    let inspect_raw =
        engine::ide_inspect_project(serde_json::to_string(&files).unwrap(), "{}".to_string())
            .expect("带创作防呆样本的 ideInspectProject 失败");
    let inspect: Value = serde_json::from_str(&inspect_raw).unwrap();
    assert_eq!(inspect["ok"], Value::Bool(true));
    assert_eq!(
        inspect["summary"]["errorCount"].as_u64(),
        Some(0),
        "带创作防呆样本的项目应 0 错误：{:?}",
        inspect["diagnostics"]
    );

    let diagnostics = inspect["diagnostics"].as_array().unwrap();
    let has_hint = |rule: &str, file: &str| {
        diagnostics
            .iter()
            .any(|d| d["severity"] == "hint" && d["rule"] == rule && d["file"] == file)
    };
    assert!(
        has_hint("扮演准则.疑似人设或开局", "世界书/扮演准则/主角人设.txt"),
        "应返回扮演准则防呆提示：{diagnostics:?}"
    );
    assert!(
        has_hint("条目.疑似写死持有者", "世界书/装备/工具/断水刀.txt"),
        "应返回装备写死持有者防呆提示：{diagnostics:?}"
    );
    assert!(
        has_hint("档案.场外括注与开局补丁", basic_key),
        "应返回种族与出身括注防呆提示：{diagnostics:?}"
    );
    let hint_count = diagnostics
        .iter()
        .filter(|d| d["severity"] == "hint")
        .count() as u64;
    assert!(hint_count >= 3, "防呆提示应计入诊断：{inspect:?}");
    assert_eq!(inspect["summary"]["hintCount"].as_u64(), Some(hint_count));
}

#[test]
fn test_workspace_crud_templates_and_security_boundaries() {
    let tmp = make_temp_dir("crud_security");
    let app_data = tmp.join("app_data");
    let project_dir = tmp.join("new_world");
    let outside_dir = tmp.join("outside_secret");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(&outside_dir).unwrap();
    fs::write(outside_dir.join("secret.txt"), "top secret").unwrap();

    // 1. 初始化空项目（必须 0 错误）
    let init_raw = workspace::workspace_init_local_project(
        app_data.to_str().unwrap(),
        project_dir.to_str().unwrap(),
        "青岚纪事",
    )
    .expect("初始化规范空项目失败");
    let init_val: Value = serde_json::from_str(&init_raw).unwrap();
    let root_str = init_val["rootPath"].as_str().unwrap().to_string();

    let check0_raw =
        engine::ide_inspect_project(init_val["files"].to_string(), "{}".to_string()).unwrap();
    let check0: Value = serde_json::from_str(&check0_raw).unwrap();
    assert_eq!(
        check0["summary"]["errorCount"].as_u64(),
        Some(0),
        "新建空项目检查必须 0 错误：{:?}",
        check0["diagnostics"]
    );

    // 2. 创建规范实体模板（事件、角色组、世界线、开局方案、条目）并写入工作区，验证仍 0 错误
    let mut current_files = init_val["files"].clone();
    for (kind, mut payload) in [
        ("事件", json!({"id": "春雨初至", "title": "春雨初至"})),
        ("角色组", json!({"id": "苏青", "name": "苏青"})),
        ("世界线", json!({"id": "北境支线"})),
        ("开局方案", json!({"id": "雨夜启程"})),
        ("条目", json!({"id": "青岚渡", "library": "地点"})),
    ] {
        payload["files"] = current_files.clone();
        let tpl_raw = engine::ide_create_entity_template(kind.to_string(), payload.to_string())
            .unwrap_or_else(|e| panic!("生成 {kind} 模板失败：{e}"));
        let tpl: Value = serde_json::from_str(&tpl_raw).unwrap();
        assert_eq!(tpl["ok"], Value::Bool(true));
        for (rel, content_val) in tpl["files"].as_object().unwrap() {
            let content = content_val.as_str().unwrap();
            workspace::workspace_create_file(&root_str, rel, content)
                .unwrap_or_else(|e| panic!("创建模板文件 {rel} 失败：{e}"));
            current_files[rel] = Value::String(content.to_string());
        }
    }

    let check_after_raw =
        engine::ide_inspect_project(current_files.to_string(), "{}".to_string()).unwrap();
    let check_after: Value = serde_json::from_str(&check_after_raw).unwrap();
    assert_eq!(
        check_after["summary"]["errorCount"].as_u64(),
        Some(0),
        "新建 5 类实体模板后全量检查必须 0 错误：{:?}",
        check_after["diagnostics"]
    );

    // 3. 原子读写、重命名与删除
    workspace::workspace_write_file(
        &root_str,
        "世界书/世界概况/临时笔记.txt",
        "标题: 初稿\n内容: 山间薄雾。\n",
    )
    .expect("原子写入失败");
    let read_back: Value = serde_json::from_str(
        &workspace::workspace_read_file(&root_str, "世界书/世界概况/临时笔记.txt").unwrap(),
    )
    .unwrap();
    assert!(read_back["content"].as_str().unwrap().contains("山间薄雾"));

    workspace::workspace_rename_file(
        &root_str,
        "世界书/世界概况/临时笔记.txt",
        "世界书/世界概况/风物笔记.txt",
    )
    .expect("重命名失败");
    assert!(workspace::workspace_read_file(&root_str, "世界书/世界概况/临时笔记.txt").is_err());
    assert!(workspace::workspace_read_file(&root_str, "世界书/世界概况/风物笔记.txt").is_ok());

    workspace::workspace_delete_file(&root_str, "世界书/世界概况/风物笔记.txt").expect("删除失败");
    assert!(workspace::workspace_read_file(&root_str, "世界书/世界概况/风物笔记.txt").is_err());

    // 4. 安全边界：路径穿越 `..`、绝对路径、越界路径与外部符号链接必须拦截
    assert!(workspace::workspace_read_file(&root_str, "../outside_secret/secret.txt").is_err());
    assert!(workspace::workspace_write_file(&root_str, "世界书/../../escape.txt", "x").is_err());
    assert!(workspace::workspace_read_file(&root_str, "/etc/hosts").is_err());
    assert!(workspace::workspace_write_file(&root_str, "unmanaged.txt", "x").is_err());

    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let link_path = Path::new(&root_str).join("世界书/世界概况/外链.txt");
        symlink(outside_dir.join("secret.txt"), &link_path).unwrap();
        let err = workspace::workspace_read_file(&root_str, "世界书/世界概况/外链.txt")
            .expect_err("指向项目根外的符号链接读取必须被拦截");
        assert!(err.contains("符号链接"), "实际错误：{err}");

        let err_w =
            workspace::workspace_write_file(&root_str, "世界书/世界概况/外链.txt", "hijack")
                .expect_err("指向项目根外的符号链接写入必须被拦截");
        assert!(err_w.contains("符号链接"), "实际错误：{err_w}");
    }

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_workspace_external_change_polling() {
    let tmp = make_temp_dir("poll_changes");
    let app_data = tmp.join("app_data");
    let project_dir = tmp.join("proj");
    fs::create_dir_all(&app_data).unwrap();

    let init_raw = workspace::workspace_init_local_project(
        app_data.to_str().unwrap(),
        project_dir.to_str().unwrap(),
        "风起长林",
    )
    .unwrap();
    let init_val: Value = serde_json::from_str(&init_raw).unwrap();
    let root_str = init_val["rootPath"].as_str().unwrap();
    let known_fp = init_val["fingerprints"].to_string();

    // 无改动时 hasChanges=false
    let poll0: Value =
        serde_json::from_str(&workspace::workspace_poll_changes(root_str, &known_fp).unwrap())
            .unwrap();
    assert_eq!(poll0["hasChanges"], Value::Bool(false));

    // 模拟外部工具/CLI/Git 修改、创建与删除文件
    fs::write(
        Path::new(root_str).join("worldbook/overview/外部新增.txt"),
        "summary: 外部新增风物。\n",
    )
    .unwrap();
    fs::write(
        Path::new(root_str).join("worldbook/roleplay-rules/roleplay-rules.txt"),
        "tone: 外部修订后的白描风格。\n",
    )
    .unwrap();
    fs::remove_file(Path::new(root_str).join("worldbook/locations/locations.txt")).unwrap();

    let poll1: Value =
        serde_json::from_str(&workspace::workspace_poll_changes(root_str, &known_fp).unwrap())
            .unwrap();
    assert_eq!(poll1["hasChanges"], Value::Bool(true));

    let created: Vec<&str> = poll1["created"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let modified: Vec<&str> = poll1["modified"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let deleted: Vec<&str> = poll1["deleted"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();

    assert_eq!(created, vec!["worldbook/overview/外部新增.txt"]);
    assert_eq!(
        modified,
        vec!["worldbook/roleplay-rules/roleplay-rules.txt"]
    );
    assert_eq!(deleted, vec!["worldbook/locations/locations.txt"]);

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_ide_format_migrate_and_form_roundtrip() {
    let tmp = make_temp_dir("fmt_mig_form");
    let app_data = tmp.join("app_data");
    fs::create_dir_all(&app_data).unwrap();

    let wugang_copy = tmp.join("wugang");
    copy_dir_recursive(
        &repo_root().join("test").join("fixtures").join("雾港"),
        &wugang_copy,
    );
    let opened: Value = serde_json::from_str(
        &workspace::workspace_open_local(app_data.to_str().unwrap(), wugang_copy.to_str().unwrap())
            .unwrap(),
    )
    .unwrap();
    let root_str = opened["rootPath"].as_str().unwrap();

    // 1. 故意打乱一个事件文件的键序，测试 ideFormatWorldbook 预览与落盘
    let event_rel = "世界书/历史/事件/拜师/事件.txt";
    let original_event = opened["files"][event_rel].as_str().unwrap();
    let messy_event = format!(
        "默认分支: 拜师\n确认策略: 条件确认\n{}",
        original_event
            .lines()
            .filter(|l| !l.starts_with("默认分支:") && !l.starts_with("确认策略:"))
            .collect::<Vec<_>>()
            .join("\n")
    );
    let mut messy_files = opened["files"].clone();
    messy_files[event_rel] = Value::String(messy_event);

    let fmt_preview: Value = serde_json::from_str(
        &engine::ide_format_worldbook(messy_files.to_string(), json!({"dryRun": true}).to_string())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(fmt_preview["ok"], Value::Bool(true));
    assert_eq!(fmt_preview["dryRun"], Value::Bool(true));
    assert!(fmt_preview["summary"]["changedFiles"].as_u64().unwrap() >= 1);
    assert!(fmt_preview["updatedFiles"].get(event_rel).is_some());

    // 2. 测试 ideMigrateProfiles（雾港档案未分层，应检出新增组级基本信息与改写/删除）
    let mig_preview: Value = serde_json::from_str(
        &engine::ide_migrate_profiles(
            opened["files"].to_string(),
            json!({"dryRun": true}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(mig_preview["ok"], Value::Bool(true));
    assert!(
        !mig_preview["diffs"].as_array().unwrap().is_empty(),
        "雾港档案迁移预览应包含可迁移差异"
    );

    // 批量应用迁移至本地副本并确认 0 错误
    workspace::workspace_apply_batch(
        root_str,
        &mig_preview["updatedFiles"].to_string(),
        &mig_preview["deletedFiles"].to_string(),
    )
    .expect("应用迁移补丁失败");
    let reopened: Value = serde_json::from_str(
        &workspace::workspace_open_local(app_data.to_str().unwrap(), root_str).unwrap(),
    )
    .unwrap();
    let post_mig_inspect: Value = serde_json::from_str(
        &engine::ide_inspect_project(reopened["files"].to_string(), "{}".to_string()).unwrap(),
    )
    .unwrap();
    assert_eq!(
        post_mig_inspect["summary"]["errorCount"].as_u64(),
        Some(0),
        "迁移写入后全量检查必须 0 错误：{:?}",
        post_mig_inspect["diagnostics"]
    );

    // 3. 测试 ideParseEntityForm ↔ ideSerializeEntityForm 无损往返（含未知扩展字段与头部注释）
    let sample_with_extra =
        format!("# 顶部编者注释\n{original_event}\n自定义扩展字段:\n  标记: 保留我\n  数值: 42\n");
    let parsed_form: Value = serde_json::from_str(
        &engine::ide_parse_entity_form(event_rel.to_string(), sample_with_extra, "{}".to_string())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(parsed_form["ok"], Value::Bool(true));
    assert_eq!(parsed_form["supported"], Value::Bool(true));
    assert_eq!(
        parsed_form["headerComment"].as_str(),
        Some("# 顶部编者注释")
    );
    assert_eq!(
        parsed_form["extraFields"]["自定义扩展字段"]["标记"].as_str(),
        Some("保留我")
    );
    assert_eq!(
        parsed_form["extraFields"]["自定义扩展字段"]["数值"].as_i64(),
        Some(42)
    );

    // 修改表单中的事件标题并序列化回 YAML
    let mut edited_form = parsed_form.clone();
    for f in edited_form["fields"].as_array_mut().unwrap() {
        if f["key"] == "事件标题" {
            f["value"] = Value::String("灯塔收徒·修订版".to_string());
        }
    }
    let serialized: Value = serde_json::from_str(
        &engine::ide_serialize_entity_form(event_rel.to_string(), edited_form.to_string()).unwrap(),
    )
    .unwrap();
    assert_eq!(serialized["ok"], Value::Bool(true));
    let next_yaml = serialized["yaml"].as_str().unwrap();
    assert!(next_yaml.starts_with("# 顶部编者注释\n"));
    assert!(next_yaml.contains("灯塔收徒·修订版"));
    assert!(next_yaml.contains("自定义扩展字段:"));
    assert!(next_yaml.contains("保留我"));

    // 非法 YAML 必须明确报错引导留在源码视图修复
    let broken_form: Value = serde_json::from_str(
        &engine::ide_parse_entity_form(
            event_rel.to_string(),
            "事件ID: [未闭合".to_string(),
            "{}".to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(broken_form["ok"], Value::Bool(false));
    assert_eq!(broken_form["supported"], Value::Bool(false));

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn test_local_workspace_export_png_and_zip_roundtrip() {
    let tmp = make_temp_dir("export_roundtrip");
    let wugang_copy = tmp.join("wugang");
    copy_dir_recursive(
        &repo_root().join("test").join("fixtures").join("雾港"),
        &wugang_copy,
    );

    // 1. 本地项目零 WASM 一键导出 .png 成品卡
    let png_out = tmp.join("wugang_card.png");
    let png_res = workspace::workspace_export_card_png(
        wugang_copy.to_str().unwrap(),
        png_out.to_str().unwrap(),
    )
    .expect("本地项目导出 .png 成品卡失败");
    assert!(png_res.bytes > 10_000);
    assert_eq!(
        png_res.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT),
        "导出成品卡的 67 文件酒馆程序指纹必须严格锁死"
    );

    // 从导出的 PNG 提取并导入到新的本地目录，验证往返完整性
    let png_bytes = fs::read(&png_out).unwrap();
    let card_json = package::extract_png_card_json(&png_bytes).expect("提取导出 PNG 卡数据失败");
    assert!(card_json.contains("雾港"));

    let imported_dir = tmp.join("reimported_from_png");
    let imp_raw = workspace::workspace_import_card_into_dir(
        png_out.to_str().unwrap(),
        imported_dir.to_str().unwrap(),
    )
    .expect("从 .png 角色卡拆包到本地目录失败");
    let imp_val: Value = serde_json::from_str(&imp_raw).unwrap();
    assert_eq!(imp_val["ok"], Value::Bool(true));
    assert!(imp_val["fileCount"].as_u64().unwrap() >= 80);

    // 2. 本地项目一键导出 .zip 世界包并验证内容
    let zip_out = tmp.join("wugang_world.zip");
    let zip_res =
        workspace::workspace_export_zip(wugang_copy.to_str().unwrap(), zip_out.to_str().unwrap())
            .expect("本地项目导出 .zip 失败");
    assert!(zip_res.bytes > 5_000);

    let app_data = tmp.join("app_data");
    fs::create_dir_all(&app_data).unwrap();
    let imported_meta =
        package::import_world_zip_file(app_data.to_str().unwrap(), zip_out.to_str().unwrap())
            .expect("重新导入本地导出的 .zip 世界包失败");
    assert_eq!(imported_meta.title, "雾港");

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn init_local_project_with_options_preserves_premise_protagonist_and_opening() {
    let tmp = make_temp_dir("init-with-options");
    let app_data = tmp.join("app_data");
    let proj_dir = tmp.join("tide_lighthouse");
    fs::create_dir_all(&app_data).unwrap();

    let raw = workspace::workspace_init_local_project_with_options(
        app_data.to_str().unwrap(),
        proj_dir.to_str().unwrap(),
        "潮汐灯塔镇",
        "海雾常年不散的群岛港城，旧灯塔每逢满潮都会响起钟声。",
        "林墨",
        "暮色降临，木栈道尽头的铜灯次第亮起。",
    )
    .expect("带创作参数初始化本地目录失败");
    let parsed: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(parsed["ok"], Value::Bool(true));
    assert_eq!(parsed["title"].as_str(), Some("潮汐灯塔镇"));

    let bg = fs::read_to_string(proj_dir.join("worldbook/overview/overview.txt")).unwrap();
    assert!(bg.contains("旧灯塔每逢满潮都会响起钟声"));

    let face = fs::read_to_string(proj_dir.join("card.yaml")).unwrap();
    assert!(face.contains("潮汐灯塔镇"));
    assert!(face.contains("林墨"));
    assert!(face.contains("木栈道尽头的铜灯次第亮起"));

    assert!(face.contains("mode: roleplay"));
    let role = proj_dir.join("worldbook/characters/林墨");
    for file in [
        "group.yaml",
        "basic-info.txt",
        "profiles/林墨-initial/persona.txt",
    ] {
        assert!(role.join(file).is_file(), "{file}");
    }
    let files = storage::read_world_files_dir(&proj_dir).unwrap();
    let checked: Value = serde_json::from_str(
        &engine::check_worldbook(serde_json::to_string(&files).unwrap()).unwrap(),
    )
    .unwrap();
    assert_eq!(checked["summary"]["错误"].as_u64(), Some(0), "{checked}");

    // 校验 0 错误且可直接进入本地扮演会话并正确解析玩家姓名
    let prep_raw = workspace::workspace_prepare_local_play_session(
        app_data.to_str().unwrap(),
        proj_dir.to_str().unwrap(),
        false,
    )
    .expect("本地项目准备扮演会话失败");
    let prep: Value = serde_json::from_str(&prep_raw).unwrap();
    assert_eq!(
        prep["session"]["player_identity"]["display_name"].as_str(),
        Some("林墨")
    );

    assert_eq!(prep["session"]["player_identity"]["mode"], "roleplay");
    assert_eq!(prep["session"]["player_identity"]["role_id"], "林墨");

    let anonymous_dir = tmp.join("anonymous");
    workspace::workspace_init_local_project_with_options(
        app_data.to_str().unwrap(),
        anonymous_dir.to_str().unwrap(),
        "无名世界",
        "",
        " ",
        "",
    )
    .unwrap();
    let anonymous_face = fs::read_to_string(anonymous_dir.join("card.yaml")).unwrap();
    assert!(anonymous_face.contains("mode: custom"), "{anonymous_face}");
    assert!(anonymous_face.contains("profile: {}"), "{anonymous_face}");
    assert_eq!(
        fs::read_dir(anonymous_dir.join("worldbook/characters"))
            .unwrap()
            .count(),
        0
    );

    let invalid_dir = tmp.join("invalid");
    for (name, message) in [("玩家", "保留词"), ("林/墨", "路径字符")] {
        let err = workspace::workspace_init_local_project_with_options(
            app_data.to_str().unwrap(),
            invalid_dir.to_str().unwrap(),
            "未创建",
            "",
            name,
            "",
        )
        .unwrap_err();
        assert!(err.contains(message), "{err}");
        assert!(!invalid_dir.exists());
    }

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn source_materials_and_author_notes_scan_preview_permissions_and_export_isolation() {
    let tmp = make_temp_dir("source_author_iso");
    let app_data = tmp.join("app_data");
    let proj_dir = tmp.join("work");
    fs::create_dir_all(&app_data).unwrap();

    workspace::workspace_init_local_project(
        app_data.to_str().unwrap(),
        proj_dir.to_str().unwrap(),
        "青灯卷",
    )
    .expect("初始化项目失败");

    fs::create_dir_all(proj_dir.join("来源资料")).unwrap();
    fs::create_dir_all(proj_dir.join("作者资料/通读")).unwrap();
    fs::write(
        proj_dir.join("来源资料/第一卷.txt"),
        "第一章 山雨欲来。\n秘密原文。\n",
    )
    .unwrap();
    fs::write(
        proj_dir.join("作者资料/通读/总账.yaml"),
        "私密笔记: 仅作者可见。\n",
    )
    .unwrap();

    // 构造 > 512 KB 的多字节中文文件，验证按 UTF-8 字符边界截取前 256 KB 预览
    let chunk = "潮声拍岸，旧灯塔在薄雾里明灭不定。\n";
    let mut huge = String::new();
    while huge.len() < 600 * 1024 {
        huge.push_str(chunk);
    }
    huge.push_str("尾章暗号：不应出现在界面预览。\n");
    let huge_len = huge.len() as u64;
    fs::write(proj_dir.join("来源资料/大部头.txt"), &huge).unwrap();

    let opened: Value = serde_json::from_str(
        &workspace::workspace_open_local(app_data.to_str().unwrap(), proj_dir.to_str().unwrap())
            .unwrap(),
    )
    .unwrap();
    let root_str = opened["rootPath"].as_str().unwrap();

    let nodes = opened["nodes"].as_array().unwrap();
    let find_node = |p: &str| nodes.iter().find(|n| n["path"] == p).unwrap();
    assert_eq!(find_node("来源资料/第一卷.txt")["section"], "reference");
    assert_eq!(find_node("作者资料/通读/总账.yaml")["section"], "author");
    let big_node = find_node("来源资料/大部头.txt");
    assert_eq!(big_node["size"].as_u64(), Some(huge_len));
    let fp = big_node["fingerprint"].as_str().unwrap();
    assert!(fp.starts_with(&format!("{huge_len}:")));
    assert_eq!(fp.split(':').nth(1).unwrap().len(), 64);

    let preview = opened["files"]["来源资料/大部头.txt"].as_str().unwrap();
    assert!(preview.contains("[文件较大，界面仅预览前 256 KB；AI 助手可通过分页读取完整原文]"));
    assert!(!preview.contains("尾章暗号"));
    assert!(preview.len() < 260 * 1024);

    // workspace_read_file 同步保护 > 512 KB 的 来源资料/
    let read_big: Value = serde_json::from_str(
        &workspace::workspace_read_file(root_str, "来源资料/大部头.txt").unwrap(),
    )
    .unwrap();
    assert_eq!(read_big["truncated"], Value::Bool(true));
    assert_eq!(read_big["bytes"].as_u64(), Some(huge_len));
    assert!(!read_big["content"].as_str().unwrap().contains("尾章暗号"));

    // 作者资料/ 在桌面 IDE 单文件读写可访问，来源资料/ 禁止覆写/创建/重命名/批改但允许单文件删除
    let note_read: Value = serde_json::from_str(
        &workspace::workspace_read_file(root_str, "作者资料/通读/总账.yaml").unwrap(),
    )
    .unwrap();
    assert!(note_read["content"].as_str().unwrap().contains("私密笔记"));
    workspace::workspace_write_file(root_str, "作者资料/通读/总账.yaml", "私密笔记: 已修订。\n")
        .unwrap();

    for err in [
        workspace::workspace_write_file(root_str, "来源资料/第一卷.txt", "篡改").unwrap_err(),
        workspace::workspace_create_file(root_str, "来源资料/新卷.txt", "新建").unwrap_err(),
        workspace::workspace_rename_file(root_str, "来源资料/第一卷.txt", "来源资料/改名.txt")
            .unwrap_err(),
        workspace::workspace_apply_batch(
            root_str,
            &json!({"来源资料/第一卷.txt": "批写"}).to_string(),
            "[]",
        )
        .unwrap_err(),
        workspace::workspace_apply_batch(
            root_str,
            "{}",
            &json!(["来源资料/第一卷.txt"]).to_string(),
        )
        .unwrap_err(),
    ] {
        assert!(
            err.contains("reference/ (来源资料/) is a read-only reference directory"),
            "实际报错：{err}"
        );
    }

    // 导出 ZIP 与 PNG 绝不泄露 作者资料/ 与 来源资料/
    let zip_out = tmp.join("青灯卷.zip");
    workspace::workspace_export_zip(root_str, zip_out.to_str().unwrap()).unwrap();
    let zip_file = fs::File::open(&zip_out).unwrap();
    let mut archive = zip::ZipArchive::new(zip_file).unwrap();
    let mut zip_names = Vec::new();
    for idx in 0..archive.len() {
        zip_names.push(archive.by_index(idx).unwrap().name().to_string());
    }
    assert!(
        !zip_names
            .iter()
            .any(|n| n.starts_with("作者资料/") || n.starts_with("来源资料/")),
        "ZIP 泄露了受保护目录：{zip_names:?}"
    );

    let png_out = tmp.join("青灯卷.png");
    workspace::workspace_export_card_png(root_str, png_out.to_str().unwrap()).unwrap();
    let card_json = package::extract_png_card_json(&fs::read(&png_out).unwrap()).unwrap();
    // 成品卡内嵌 JS 运行时脚本自身含代码字面量，精准校验无 `/作者资料/` 与受保护文件/正文泄露
    assert!(!card_json.contains("/作者资料/"));
    assert!(!card_json.contains("作者资料/通读/总账.yaml"));
    assert!(!card_json.contains("来源资料/"));
    assert!(!card_json.contains("私密笔记"));
    assert!(!card_json.contains("秘密原文"));
    assert!(!card_json.contains("尾章暗号"));

    // 桌面单文件删除允许移除误导的 来源资料/ 文件
    workspace::workspace_delete_file(root_str, "来源资料/第一卷.txt").unwrap();
    assert!(!proj_dir.join("来源资料/第一卷.txt").exists());

    // workspace_open_sandbox_world 同样返回 作者资料/ 与 来源资料/ 节点
    let sandbox_dir = app_data.join("worlds/wb-test-src/files");
    fs::create_dir_all(sandbox_dir.join("来源资料")).unwrap();
    fs::create_dir_all(sandbox_dir.join("作者资料")).unwrap();
    fs::create_dir_all(sandbox_dir.join("世界书")).unwrap();
    fs::write(sandbox_dir.join("来源资料/原稿.txt"), "原作段落\n").unwrap();
    fs::write(sandbox_dir.join("作者资料/笔记.md"), "# 笔记\n").unwrap();
    let sb_opened: Value = serde_json::from_str(
        &workspace::workspace_open_sandbox_world(app_data.to_str().unwrap(), "wb-test-src")
            .unwrap(),
    )
    .unwrap();
    let sb_nodes = sb_opened["nodes"].as_array().unwrap();
    assert!(sb_nodes.iter().any(|n| n["path"] == "来源资料/原稿.txt"));
    assert!(sb_nodes.iter().any(|n| n["path"] == "作者资料/笔记.md"));

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_import_zero_greeting_world_card_creates_fixed_roots_and_checks_clean() {
    let tmp = make_temp_dir("import_zero_greeting");
    let card_path = tmp.join("tidal_ensemble.json");
    let target_dir = tmp.join("tidal_workspace");
    let card = json!({
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": "星塔群像模拟",
            "description": "群像多角色模拟，你扮演gm主持这场沙盒世界。",
            "first_mes": "<cast_opening />",
            "alternate_greetings": ["【主页】"],
            "character_book": {"entries": []}
        }
    });
    fs::write(&card_path, serde_json::to_vec_pretty(&card).unwrap()).unwrap();

    let raw = workspace::workspace_import_card_into_dir(
        card_path.to_str().unwrap(),
        target_dir.to_str().unwrap(),
    )
    .expect("本地目录导入零有效开场白世界卡失败");
    let imported: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(imported["ok"], Value::Bool(true));

    for root in ["世界书/历史", "世界书/角色", "世界书/设定"] {
        assert!(target_dir.join(root).is_dir(), "{root} 固定根目录应存在");
    }
    assert!(
        target_dir
            .join("世界书/历史/开局方案/默认开局.yaml")
            .is_file(),
        "零有效开场白卡应落盘默认开局方案"
    );
    assert_default_opening_summary_len(&target_dir, "星塔群像模拟");
    assert_cli_worldbook_is_clean(&target_dir.join("世界书"));

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_import_short_single_and_empty_world_keep_default_plan_summary_in_range() {
    let tmp = make_temp_dir("import_short_single");
    let cards = [
        (
            "short_single",
            json!({
                "spec": "chara_card_v3",
                "spec_version": "3.0",
                "data": {
                    "name": "守灯人",
                    "description": "守灯人。",
                    "first_mes": "你好。",
                    "character_book": {
                        "entries": [
                            {
                                "uid": 1,
                                "comment": "主城设施_灯港",
                                "content": "# 顶部注释\n位置: 港区东侧\n功能: 夜间引航",
                                "enabled": true
                            }
                        ]
                    }
                }
            }),
        ),
        (
            "empty_world",
            json!({
                "spec": "chara_card_v3",
                "spec_version": "3.0",
                "data": {
                    "name": "空世界测试",
                    "description": "空世界。",
                    "first_mes": "<cast_opening />",
                    "character_book": {"entries": []}
                }
            }),
        ),
    ];
    for (label, card) in cards {
        let card_path = tmp.join(format!("{label}.json"));
        let target_dir = tmp.join(format!("{label}_workspace"));
        fs::write(&card_path, serde_json::to_vec_pretty(&card).unwrap()).unwrap();
        let raw = workspace::workspace_import_card_into_dir(
            card_path.to_str().unwrap(),
            target_dir.to_str().unwrap(),
        )
        .expect("本地目录导入极短开场白或空世界角色卡失败");
        let imported: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(imported["ok"], Value::Bool(true));
        assert!(
            target_dir
                .join("世界书/历史/开局方案/默认开局.yaml")
                .is_file(),
            "{label} 卡应落盘默认开局方案"
        );
        assert_default_opening_summary_len(&target_dir, label);
        if label == "short_single" {
            let location = fs::read_to_string(target_dir.join("世界书/地点/灯港.txt"))
                .expect("带 # 注释 的 YAML 地点条目应正常落盘");
            assert!(location.contains("位置：港区东侧"), "{location}");
            assert!(location.contains("功能：夜间引航"), "{location}");
            assert!(!location.contains("顶部注释"), "{location}");
        }
        assert_cli_worldbook_is_clean(&target_dir.join("世界书"));
    }

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_import_complex_st_card_writes_worldbook_norms_and_source_archive() {
    let tmp = make_temp_dir("import_complex_st");
    let card_path = tmp.join("harbor_sim.json");
    let target_dir = tmp.join("harbor_workspace");
    let complex_card = json!({
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": "北港群像模拟",
            "description": "<故事约束>\n群像多角色模拟，维护条目与变量 ID——不绑定具体人物。",
            "first_mes": "<cast_opening />",
            "alternate_greetings": [
                "<content>\n# 雾灯码头\n晨雾掠过雾灯码头，第一班渡船即将靠岸。\n</content>",
                "<content>\n# 钟楼广场\n钟楼广场石砖微湿，商队正在集结。\n</content>"
            ],
            "character_book": {
                "entries": [
                    {"uid": 1, "comment": "主城设施_雾灯码头", "content": "北港的货运渡口。", "enabled": true},
                    {"uid": 2, "comment": "主城设施_钟楼广场", "content": "城区中央广场。", "enabled": true},
                    {"uid": 3, "comment": "[mvu_plot]陆望舒", "content": "陆望舒:\n  性别: 女\n  核心身份: [港务官]\n  性格: 常驻雾灯码头。", "enabled": true},
                    {"uid": 4, "comment": "[mvu_plot]沈致远", "content": "沈致远:\n  性别: 男\n  核心身份: [钟表师]\n  出身: 守着钟楼广场作坊。", "enabled": true},
                    {"uid": 5, "comment": "[mvu_plot]清简文风", "content": "以动作白描与克制对话推进。", "enabled": true},
                    {"uid": 6, "comment": "[mvu_update]变量更新", "content": "_.set(stat_data, 'flag', true);", "enabled": true}
                ]
            }
        }
    });
    fs::write(
        &card_path,
        serde_json::to_vec_pretty(&complex_card).unwrap(),
    )
    .unwrap();

    let raw = workspace::workspace_import_card_into_dir(
        card_path.to_str().unwrap(),
        target_dir.to_str().unwrap(),
    )
    .expect("本地目录导入复杂酒馆卡失败");
    let imported: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(imported["ok"], Value::Bool(true));

    assert!(target_dir.join("世界书").is_dir());
    assert!(target_dir.join("规范/配置.yaml").is_file());
    assert!(target_dir.join("规范/文风/清简文风.md").is_file());
    assert!(target_dir.join("来源资料/原卡拆包/manifest.json").is_file());
    assert!(
        !target_dir.join("世界书/来源资料").exists(),
        "来源资料/ 不得被误拼进 世界书/ 下"
    );

    let files = storage::read_world_files_dir(&target_dir).unwrap();
    let inspected: Value = serde_json::from_str(
        &engine::ide_inspect_project(serde_json::to_string(&files).unwrap(), "{}".to_string())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(
        inspected["summary"]["errorCount"].as_u64(),
        Some(0),
        "导入工作区静态检查应 0 错误：{:?}",
        inspected["diagnostics"]
    );

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn workspace_preview_and_merge_modes_preserve_saves_and_pass_cli_check() {
    let tmp = make_temp_dir("card_merge_modes");
    let app_data = tmp.join("app_data");
    fs::create_dir_all(&app_data).unwrap();

    let base_card_path = tmp.join("base_card.json");
    let incoming_card_path = tmp.join("incoming_card.json");

    let base_card = json!({
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": "旧港学园",
            "description": "旧港学园群像模拟，多角色按各自设定运转。",
            "first_mes": "<content>\n# 开局1\n清晨海风吹过星图图书馆前的石阶，旧港学园钟声初响。\n</content>",
            "alternate_greetings": [
                "<content>\n# 港务值班\n海港司的灯笼在雾中微明，码头等待第一班船。\n</content>"
            ],
            "character_book": {
                "entries": [
                    {
                        "uid": 1,
                        "comment": "[mvu_plot]苏晚晴",
                        "content": "苏晚晴:\n  性别: 女\n  核心身份: [学生会长]\n  性格: 原版苏晚晴常驻星图图书馆处理会务。",
                        "enabled": true
                    },
                    {
                        "uid": 2,
                        "comment": "[mvu_plot]林旧舟",
                        "content": "林旧舟:\n  性别: 男\n  核心身份: [旧港摆渡人]\n  出身: 长期留守旧港码头。",
                        "enabled": true
                    },
                    {
                        "uid": 3,
                        "comment": "主要地点",
                        "content": serde_json::to_string(&json!({
                            "主要地点": [
                                {"地点": "星图图书馆", "位置": "北坡三号楼", "功能": "原版旧港典籍馆。"}
                            ]
                        })).unwrap(),
                        "enabled": true
                    },
                    {
                        "uid": 4,
                        "comment": "势力_海港司",
                        "content": "旧版官方海港司，负责北港航运审核。",
                        "enabled": true
                    },
                    {
                        "uid": 5,
                        "comment": "校园地理",
                        "content": "旧版校园地理概况，北坡有星图图书馆。",
                        "enabled": true
                    },
                    {
                        "uid": 6,
                        "comment": "旧港历法补充",
                        "content": "旧版独有的潮汐历法笔记。",
                        "enabled": true
                    },
                    {
                        "uid": 7,
                        "comment": "[mvu_plot]现代文风",
                        "content": "原版现代文风，以克制白描为主。",
                        "enabled": true
                    }
                ]
            }
        }
    });

    let incoming_card = json!({
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": "海雾新篇",
            "description": "海雾新篇群像模拟，多角色按各自背景推进。",
            "first_mes": "<content>\n# 开局1\n新卡开局一：星图图书馆廊下飘着细雨。\n</content>",
            "alternate_greetings": [
                "<content>\n# 东区钟楼\n新卡独有开局二：东区钟楼刚敲响七下。\n</content>"
            ],
            "character_book": {
                "entries": [
                    {
                        "uid": 10,
                        "comment": "[mvu_plot]苏晚晴",
                        "content": "苏晚晴:\n  性别: 女\n  核心身份: [天文社长]\n  性格: 新版苏晚晴常驻星图图书馆观星。",
                        "enabled": true
                    },
                    {
                        "uid": 11,
                        "comment": "[mvu_plot]周明远",
                        "content": "周明远:\n  性别: 男\n  核心身份: [摄影社长]\n  性格: 新版周明远常驻观潮长廊取景。",
                        "enabled": true
                    },
                    {
                        "uid": 12,
                        "comment": "主要地点",
                        "content": serde_json::to_string(&json!({
                            "主要地点": [
                                {"地点": "星图图书馆", "位置": "南区高地", "功能": "新版天文星图馆。"},
                                {"地点": "观潮长廊", "位置": "东岸礁石", "功能": "观海摄影长廊。"}
                            ]
                        })).unwrap(),
                        "enabled": true
                    },
                    {
                        "uid": 13,
                        "comment": "势力_海港司",
                        "content": "新版商会组织海港司，协调远洋货队。",
                        "enabled": true
                    },
                    {
                        "uid": 14,
                        "comment": "校园地理",
                        "content": "新版校园地理概况，南区高地建有新馆。",
                        "enabled": true
                    },
                    {
                        "uid": 15,
                        "comment": "[mvu_plot]现代文风",
                        "content": "新版现代文风，强化景物纵深。",
                        "enabled": true
                    }
                ]
            }
        }
    });

    fs::write(
        &base_card_path,
        serde_json::to_vec_pretty(&base_card).unwrap(),
    )
    .unwrap();
    fs::write(
        &incoming_card_path,
        serde_json::to_vec_pretty(&incoming_card).unwrap(),
    )
    .unwrap();

    let base_dir = tmp.join("base_workspace");
    workspace::workspace_import_card_into_dir(
        base_card_path.to_str().unwrap(),
        base_dir.to_str().unwrap(),
    )
    .unwrap();
    assert!(base_dir.join("世界书/势力/官方/海港司.txt").is_file());

    // 建立本地试玩会话，使目标作品具有至少 1 个存档
    workspace::workspace_prepare_local_play_session(
        app_data.to_str().unwrap(),
        base_dir.to_str().unwrap(),
        false,
    )
    .unwrap();

    let before_su =
        fs::read_to_string(base_dir.join("世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt"))
            .unwrap();
    let preview_raw = workspace::workspace_preview_card_import(
        app_data.to_str().unwrap(),
        incoming_card_path.to_str().unwrap(),
        base_dir.to_str().unwrap(),
        None,
    )
    .expect("预检接口失败");
    let preview: Value = serde_json::from_str(&preview_raw).unwrap();
    assert_eq!(preview["ok"], json!(true));
    assert_eq!(preview["isEmptyTarget"], json!(false));
    assert!(
        preview["saveCount"].as_u64().unwrap_or(0) >= 1,
        "应检出已有存档：{preview}"
    );
    assert!(preview["conflicts"]["roles"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "苏晚晴"));
    assert!(preview["conflicts"]["entries"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "地点：星图图书馆"));
    assert!(preview["conflicts"]["entries"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "势力：海港司"));
    assert!(preview["conflicts"]["settings"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "世界背景：校园地理"));
    assert!(preview["conflicts"]["presets"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "文风：现代文风"));
    // 预检不得改写磁盘
    assert_eq!(
        fs::read_to_string(base_dir.join("世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt"))
            .unwrap(),
        before_su
    );
    assert!(!base_dir.join("世界书/角色/周明远").exists());

    // direct 在非空目录必须被拒绝
    assert!(workspace::workspace_import_card_with_mode(
        incoming_card_path.to_str().unwrap(),
        base_dir.to_str().unwrap(),
        r#"{"mode":"direct"}"#,
    )
    .is_err());

    // 1. merge_skip
    let skip_dir = tmp.join("mode_skip");
    copy_dir_recursive(&base_dir, &skip_dir);
    let skip_raw = workspace::workspace_import_card_with_mode(
        incoming_card_path.to_str().unwrap(),
        skip_dir.to_str().unwrap(),
        r#"{"mode":"merge_skip"}"#,
    )
    .expect("merge_skip 失败");
    let skip_res: Value = serde_json::from_str(&skip_raw).unwrap();
    assert_eq!(skip_res["ok"], json!(true));
    assert!(fs::read_to_string(
        skip_dir.join("世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt")
    )
    .unwrap()
    .contains("原版苏晚晴"));
    assert!(skip_dir.join("世界书/角色/周明远/角色组.yaml").is_file());
    assert!(skip_dir.join("世界书/地点/观潮长廊.txt").is_file());
    assert!(skip_dir.join("世界书/势力/官方/海港司.txt").is_file());
    assert!(!skip_dir.join("世界书/势力/组织/海港司.txt").exists());
    assert!(skip_dir.join("来源资料/原卡拆包/manifest.json").is_file());
    assert!(skip_dir
        .join("来源资料/原卡拆包-海雾新篇/manifest.json")
        .is_file());
    assert_cli_worldbook_is_clean(&skip_dir.join("世界书"));

    // 2. merge_rename
    let rename_dir = tmp.join("mode_rename");
    copy_dir_recursive(&base_dir, &rename_dir);
    let rename_raw = workspace::workspace_import_card_with_mode(
        incoming_card_path.to_str().unwrap(),
        rename_dir.to_str().unwrap(),
        r#"{"mode":"merge_rename"}"#,
    )
    .expect("merge_rename 失败");
    let rename_res: Value = serde_json::from_str(&rename_raw).unwrap();
    assert_eq!(rename_res["ok"], json!(true));
    assert!(rename_dir.join("世界书/角色/苏晚晴2/角色组.yaml").is_file());
    assert!(rename_dir.join("世界书/地点/星图图书馆2.txt").is_file());
    assert!(rename_dir.join("世界书/势力/官方/海港司.txt").is_file());
    assert!(rename_dir.join("世界书/势力/组织/海港司2.txt").is_file());
    assert!(rename_dir.join("规范/文风/现代文风-2.md").is_file());
    assert_cli_worldbook_is_clean(&rename_dir.join("世界书"));

    // 3. overwrite
    let overwrite_dir = tmp.join("mode_overwrite");
    copy_dir_recursive(&base_dir, &overwrite_dir);
    let overwrite_raw = workspace::workspace_import_card_with_mode(
        incoming_card_path.to_str().unwrap(),
        overwrite_dir.to_str().unwrap(),
        r#"{"mode":"overwrite"}"#,
    )
    .expect("overwrite 失败");
    let overwrite_res: Value = serde_json::from_str(&overwrite_raw).unwrap();
    assert_eq!(overwrite_res["ok"], json!(true));
    assert!(fs::read_to_string(
        overwrite_dir.join("世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt")
    )
    .unwrap()
    .contains("新版苏晚晴"));
    assert!(overwrite_dir
        .join("世界书/角色/林旧舟/角色组.yaml")
        .is_file());
    assert!(!overwrite_dir.join("世界书/势力/官方/海港司.txt").exists());
    assert!(overwrite_dir.join("世界书/势力/组织/海港司.txt").is_file());
    assert!(
        fs::read_to_string(overwrite_dir.join("世界书/世界概况/世界背景.txt"))
            .unwrap()
            .contains("旧港历法补充")
    );
    assert_cli_worldbook_is_clean(&overwrite_dir.join("世界书"));

    let _ = fs::remove_dir_all(&tmp);
}
