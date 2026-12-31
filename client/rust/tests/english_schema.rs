use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};
use ygg_rust_core::workspace::{self, schema};
use ygg_rust_core::{engine, norms, novel, package, storage};

const SAFE_SVG: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="var(--ygg-paper)"/></svg>"#;

struct TempDir(PathBuf);

impl TempDir {
    fn new(label: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "ygg-en-schema-{label}-{}-{}",
            std::process::id(),
            storage::generate_id("t")
        ));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn str(&self) -> &str {
        self.0.to_str().unwrap()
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

#[test]
fn pure_english_project_full_lifecycle_and_reference_readonly() {
    let app = TempDir::new("en-app");
    let proj = TempDir::new("en-proj");

    // 1. Initialize pure English project
    let snap_raw = workspace::workspace_init_local_project_with_options(
        app.str(),
        proj.str(),
        "Rise of Camelot",
        "A misty island kingdom awaiting its rightful ruler.",
        "arthur",
        "Dawn breaks over the stone courtyard.",
    )
    .expect("init pure English project");
    let snap: Value = serde_json::from_str(&snap_raw).unwrap();
    assert_eq!(snap["ok"], true);
    assert_eq!(snap["title"], "Rise of Camelot");

    assert!(proj.0.join("worldbook/settings/calendar.yaml").is_file());
    assert!(proj.0.join("worldbook/settings/event-types.yaml").is_file());
    assert!(proj
        .0
        .join("worldbook/settings/session-vars.yaml")
        .is_file());
    assert!(proj.0.join("worldbook/settings/libraries.yaml").is_file());
    assert!(proj
        .0
        .join("worldbook/characters/arthur/group.yaml")
        .is_file());
    assert!(proj.0.join("card.yaml").is_file());
    assert!(!proj.0.join("世界书").exists());
    assert!(!proj.0.join("卡面.yaml").exists());

    // 2. Engine check returns 0 errors on pure English scaffold
    let files = storage::engine_files_subset(&storage::read_world_files_dir(&proj.0).unwrap());
    let check_raw = engine::check_worldbook(serde_json::to_string(&files).unwrap()).unwrap();
    let check: Value = serde_json::from_str(&check_raw).unwrap();
    assert_eq!(check["errors"], json!([]), "errors: {check}");

    // 3. Add reference/ + author/ + appearance/ + maps/
    fs::create_dir_all(proj.0.join("reference")).unwrap();
    fs::write(
        proj.0.join("reference/chronicle.txt"),
        "Old chronicle text.\n",
    )
    .unwrap();
    fs::create_dir_all(proj.0.join("author")).unwrap();
    fs::write(proj.0.join("author/notes.md"), "Draft notes.\n").unwrap();
    fs::create_dir_all(proj.0.join("appearance")).unwrap();
    fs::write(
        proj.0.join("appearance/theme.yaml"),
        "id: camelot\nname: Camelot\n",
    )
    .unwrap();

    let bm_res: Value = serde_json::from_str(
        &workspace::workspace_import_basemap(
            proj.str(),
            None,
            Some(SAFE_SVG.as_bytes()),
            "maps/realm.svg",
        )
        .expect("import English SVG basemap"),
    )
    .unwrap();
    assert_eq!(bm_res["ok"], true);
    assert_eq!(bm_res["path"], "maps/realm.svg");

    // 4. Write guidelines preset & config -> must land in guidelines/ with English keys
    let norms_saved: Value = serde_json::from_str(
        &norms::save_preset(
            app.str(),
            "project",
            None,
            Some(proj.str()),
            "rules",
            "tight-prose",
            r#"{"title":"Tight Prose","summary":"Crisp narrative"}"#,
            "Keep sentences concise.",
        )
        .expect("save English guidelines preset"),
    )
    .unwrap();
    assert_eq!(norms_saved["savedPath"], "guidelines/rules/tight-prose.md");
    let preset_md = fs::read_to_string(proj.0.join("guidelines/rules/tight-prose.md")).unwrap();
    assert!(preset_md.contains("title: Tight Prose"));
    assert!(preset_md.contains("summary: Crisp narrative"));

    norms::update_project_config(
        app.str(),
        None,
        Some(proj.str()),
        "tight-prose",
        "unrestricted",
    )
    .expect("update guidelines config");
    let cfg_yaml = fs::read_to_string(proj.0.join("guidelines/config.yaml")).unwrap();
    assert!(cfg_yaml.contains("writing_rules: tight-prose"));
    assert!(cfg_yaml.contains("style: unrestricted"));
    assert!(!proj.0.join("规范").exists());

    // 5. Prepare local play session and create English novel chapter & branch
    let prep: Value = serde_json::from_str(
        &workspace::workspace_prepare_local_play_session(app.str(), proj.str(), false)
            .expect("prepare English play session"),
    )
    .unwrap();
    let world_id = prep["worldId"].as_str().unwrap().to_string();
    let ws: Value = serde_json::from_str(
        &novel::create_chapter(
            app.str(),
            &world_id,
            "main".to_string(),
            "Sword in the Stone".to_string(),
            json!({"anchor_time": "ER0001-01-01"}).to_string(),
            "Snow drifted across the abbey square.".to_string(),
            None,
            None,
            None,
        )
        .expect("create English chapter"),
    )
    .unwrap();
    let ch_id = ws["active_chapter_id"].as_str().unwrap().to_string();
    assert!(ch_id.starts_with("chapters/"));
    assert!(proj.0.join("novel/book.yaml").is_file());
    let book_yaml = fs::read_to_string(proj.0.join("novel/book.yaml")).unwrap();
    assert!(book_yaml.contains("title:"));
    let ch_md = fs::read_to_string(proj.0.join(format!("novel/{ch_id}"))).unwrap();
    assert!(ch_md.contains("title: Sword in the Stone"));
    assert!(ch_md.contains("synced: false"));
    assert!(!proj.0.join("小说").exists());

    // 6. Verify workspace_open_local sections and reference/ read-only protection
    let opened: Value =
        serde_json::from_str(&workspace::workspace_open_local(app.str(), proj.str()).unwrap())
            .unwrap();
    let nodes = opened["nodes"].as_array().unwrap();
    let section_of = |p: &str| {
        nodes
            .iter()
            .find(|n| n["path"] == p)
            .unwrap_or_else(|| panic!("missing node {p}"))["section"]
            .as_str()
            .unwrap()
            .to_string()
    };
    assert_eq!(section_of("worldbook/settings/calendar.yaml"), "worldbook");
    assert_eq!(section_of("card.yaml"), "card.yaml");
    assert_eq!(section_of("appearance/theme.yaml"), "appearance");
    assert_eq!(section_of("maps/realm.svg"), "maps");
    assert_eq!(section_of("guidelines/config.yaml"), "guidelines");
    assert_eq!(section_of(&format!("novel/{ch_id}")), "novel");
    assert_eq!(section_of("author/notes.md"), "author");
    assert_eq!(section_of("reference/chronicle.txt"), "reference");

    // Read OK, mutations blocked
    assert!(workspace::workspace_read_file(proj.str(), "reference/chronicle.txt").is_ok());
    assert_eq!(
        workspace::workspace_write_file(proj.str(), "reference/chronicle.txt", "overwrite")
            .unwrap_err(),
        schema::REFERENCE_READONLY_ERR
    );
    assert_eq!(
        workspace::workspace_create_file(proj.str(), "reference/new.txt", "nope").unwrap_err(),
        schema::REFERENCE_READONLY_ERR
    );
    assert_eq!(
        workspace::workspace_rename_file(proj.str(), "reference/chronicle.txt", "author/moved.txt")
            .unwrap_err(),
        schema::REFERENCE_READONLY_ERR
    );
    assert_eq!(
        workspace::workspace_apply_batch(
            proj.str(),
            &json!({"reference/chronicle.txt": "bad"}).to_string(),
            "[]"
        )
        .unwrap_err(),
        schema::REFERENCE_READONLY_ERR
    );

    // 7. Export and re-import pure English ZIP world package
    let zip_path = app.0.join("camelot.zip");
    let exp = workspace::workspace_export_zip(proj.str(), zip_path.to_str().unwrap())
        .expect("export English zip");
    assert!(exp.bytes > 0);
    let imported = package::import_world_zip_file(app.str(), zip_path.to_str().unwrap())
        .expect("re-import English zip");
    assert_eq!(imported.title, "Rise of Camelot");
}

#[test]
fn rejects_bilingual_slot_conflicts() {
    let app = TempDir::new("conflict-app");
    let pairs = [
        ("worldbook", "世界书", true),
        ("novel", "小说", true),
        ("guidelines", "规范", true),
        ("maps", "地图", true),
        ("appearance", "外观", true),
        ("author", "作者资料", true),
        ("reference", "来源资料", true),
        ("card.yaml", "卡面.yaml", false),
    ];

    for (en, zh, is_dir) in pairs {
        let proj = TempDir::new(&format!("conflict-{en}"));
        if is_dir {
            fs::create_dir_all(proj.0.join(en)).unwrap();
            fs::create_dir_all(proj.0.join(zh)).unwrap();
        } else {
            fs::write(proj.0.join(en), "name: En\n").unwrap();
            fs::write(proj.0.join(zh), "名称: Zh\n").unwrap();
        }
        let err = workspace::workspace_open_local(app.str(), proj.str()).unwrap_err();
        assert!(
            err.contains("双语冲突") && err.contains(en) && err.contains(zh),
            "expected bilingual conflict for ({en}, {zh}), got: {err}"
        );
    }
}

#[test]
fn legacy_chinese_fixture_preserves_chinese_write_layout() {
    let fixture = repo_root().join("test/fixtures/雾港");
    let app = TempDir::new("zh-app");
    let proj = TempDir::new("zh-proj");
    fs::create_dir_all(proj.0.join("世界书")).unwrap();

    // Copy fixture into proj/世界书
    fn copy_dir(src: &std::path::Path, dst: &std::path::Path) {
        fs::create_dir_all(dst).unwrap();
        for entry in fs::read_dir(src).unwrap() {
            let entry = entry.unwrap();
            let src_path = entry.path();
            let dst_path = dst.join(entry.file_name());
            if src_path.is_dir() {
                copy_dir(&src_path, &dst_path);
            } else {
                fs::copy(&src_path, &dst_path).unwrap();
            }
        }
    }
    copy_dir(&fixture, &proj.0.join("世界书"));

    let opened: Value =
        serde_json::from_str(&workspace::workspace_open_local(app.str(), proj.str()).unwrap())
            .unwrap();
    assert_eq!(opened["ok"], true);

    // Saving a guidelines preset on a legacy Chinese project writes into 规范/ (no bilingual mix)
    let saved: Value = serde_json::from_str(
        &norms::save_preset(
            app.str(),
            "project",
            None,
            Some(proj.str()),
            "文本规范",
            "雾港体例",
            r#"{"标题":"雾港体例"}"#,
            "保持冷峻海雾氛围。",
        )
        .expect("save preset on legacy Chinese project"),
    )
    .unwrap();
    assert_eq!(saved["savedPath"], "规范/文本规范/雾港体例.md");
    assert!(!proj.0.join("guidelines").exists());
    assert!(proj.0.join("规范/文本规范/雾港体例.md").is_file());
}
