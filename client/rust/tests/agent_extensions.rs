use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use ygg_rust_core::api::agent::{
    delete_custom_skill, delete_custom_skill_reference, effective_skills_catalog,
    extensions_overview, import_custom_skill, load_effective_skill_doc, load_instructions,
    load_skill_doc, read_skill_file, reset_builtin_override, rollback_turn_snapshot, run_turn,
    save_builtin_override_file, save_custom_skill_file, save_instructions, AgentProjectTarget,
    AgentRunRequest, AgentStreamEvent, AgentToolProtocol,
};
use ygg_rust_core::{package, storage, workspace};

const EXPECTED_PROGRAM_FINGERPRINT: &str =
    "a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960";

struct TempDir(PathBuf);

impl TempDir {
    fn new(label: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "ygg-ext-test-{label}-{}-{}",
            std::process::id(),
            storage::generate_id("t")
        ));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn make_zip(entries: &[(&str, &[u8], Option<u32>)]) -> Vec<u8> {
    let mut writer = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes, mode) in entries {
        let mut opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        if let Some(m) = mode {
            opts = opts.unix_permissions(*m);
        }
        writer.start_file(*name, opts).unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

#[test]
fn custom_skill_crud_and_safe_import_all_sources() {
    let tmp = TempDir::new("crud-import");
    let app = tmp.path().join("app");
    fs::create_dir_all(&app).unwrap();
    let app_str = app.to_str().unwrap();

    // 1. CRUD：新建含 frontmatter 的自定义技能与参考文件
    let skill_md = "---\nname: 叙事节奏助手\ndescription: 控制章节起承转合与留白节奏。\n---\n\n# 叙事节奏\n\n正文章节正文。\n";
    save_custom_skill_file(app_str, "narrative-pace", "SKILL.md", skill_md).unwrap();
    save_custom_skill_file(
        app_str,
        "narrative-pace",
        "references/rhythm.md",
        "# 节奏清单\n短句收束。\n",
    )
    .unwrap();

    let overview = extensions_overview(app_str).unwrap();
    let custom = overview
        .skills
        .iter()
        .find(|s| s.id == "narrative-pace")
        .expect("应扫描到自定义技能");
    assert_eq!(custom.source, "custom");
    assert_eq!(custom.category, "custom");
    assert_eq!(custom.display_name, "叙事节奏助手");
    assert_eq!(custom.summary, "控制章节起承转合与留白节奏。");
    assert_eq!(custom.references, vec!["references/rhythm.md".to_string()]);

    let doc = load_effective_skill_doc(
        app_str,
        false,
        "narrative-pace",
        Some("references/rhythm.md"),
    )
    .unwrap();
    assert!(doc.content.contains("短句收束"));

    // 2. 无 frontmatter 的自定义技能：缺省 name 取 skill-id，description 取去标题首段（≤120 字符）
    let long_para = "字".repeat(160);
    let plain_md = format!("# 标题\n\n{long_para}\n\n第二段。\n");
    save_custom_skill_file(app_str, "plain-skill", "SKILL.md", &plain_md).unwrap();
    let overview2 = extensions_overview(app_str).unwrap();
    let plain = overview2
        .skills
        .iter()
        .find(|s| s.id == "plain-skill")
        .unwrap();
    assert_eq!(plain.display_name, "plain-skill");
    assert_eq!(plain.summary.chars().count(), 120);

    // 3. 删除参考文档与删除整项自定义技能
    delete_custom_skill_reference(app_str, "narrative-pace", "references/rhythm.md").unwrap();
    assert!(read_skill_file(app_str, "narrative-pace", None, false)
        .unwrap()
        .references
        .is_empty());
    delete_custom_skill(app_str, "plain-skill").unwrap();
    assert!(load_effective_skill_doc(app_str, false, "plain-skill", None).is_err());

    // 4. 文件夹导入（忽略隐藏文件与非文本/脚本杂项）
    let src_dir = tmp.path().join("dialogue-polish");
    fs::create_dir_all(src_dir.join("references")).unwrap();
    fs::create_dir_all(src_dir.join("scripts")).unwrap();
    fs::write(
        src_dir.join("SKILL.md"),
        "---\nname: 对白润色\ndescription: 强化人物口吻差异。\n---\n\n正文。\n",
    )
    .unwrap();
    fs::write(src_dir.join("references/samples.txt"), "示例一\n").unwrap();
    fs::write(src_dir.join(".DS_Store"), b"junk").unwrap();
    fs::write(src_dir.join("scripts/run.sh"), b"#!/bin/sh\necho nope\n").unwrap();

    let dir_res = import_custom_skill(
        app_str,
        Some(src_dir.to_str().unwrap()),
        None,
        None,
        None,
        false,
    )
    .unwrap();
    assert_eq!(dir_res.skill_id, "dialogue-polish");
    assert_eq!(dir_res.file_count, 2);
    assert_eq!(dir_res.references_count, 1);
    assert_eq!(dir_res.skipped_count, 2);
    assert!(!app
        .join("agent/skills/dialogue-polish/scripts/run.sh")
        .exists());

    // 同名未开启 overwrite 应报错，开启后允许覆盖
    assert!(import_custom_skill(
        app_str,
        Some(src_dir.to_str().unwrap()),
        None,
        None,
        None,
        false,
    )
    .is_err());
    let overwritten = import_custom_skill(
        app_str,
        Some(src_dir.to_str().unwrap()),
        None,
        None,
        None,
        true,
    )
    .unwrap();
    assert!(overwritten.overwritten);

    // 5. 单 .md 文件导入（磁盘路径 + 移动端纯字节流两种通道）
    let single_md_path = tmp.path().join("scene-mood.md");
    fs::write(
        &single_md_path,
        "---\nname: 氛围描写\n---\n\n用光影和气味呈现场景。\n",
    )
    .unwrap();
    let md_res = import_custom_skill(
        app_str,
        Some(single_md_path.to_str().unwrap()),
        None,
        None,
        None,
        false,
    )
    .unwrap();
    assert_eq!(md_res.skill_id, "scene-mood");
    assert_eq!(md_res.file_count, 1);

    let bytes_md_res = import_custom_skill(
        app_str,
        None,
        Some("mobile-note.md"),
        Some(b"# Mobile\n\nFrom content URI bytes.\n"),
        None,
        false,
    )
    .unwrap();
    assert_eq!(bytes_md_res.skill_id, "mobile-note");

    // 6. .zip 导入（自动剥离单层包裹目录，跳过 __MACOSX 与非文本脚本）
    let zip_bytes = make_zip(&[
        (
            "wrapped-skill/SKILL.md",
            b"---\nname: \xe5\x8c\x85\xe8\xa3\xb9\xe6\x8a\x80\xe8\x83\xbd\n---\n\nZIP body.\n",
            None,
        ),
        ("wrapped-skill/references/guide.yaml", b"tone: calm\n", None),
        ("__MACOSX/wrapped-skill/._SKILL.md", b"apple", None),
        ("wrapped-skill/payload.exe", b"MZ\x00\x00", None),
    ]);
    let zip_res = import_custom_skill(
        app_str,
        None,
        Some("bundle.zip"),
        Some(&zip_bytes),
        None,
        false,
    )
    .unwrap();
    assert_eq!(zip_res.skill_id, "wrapped-skill");
    assert_eq!(zip_res.file_count, 2);
    assert_eq!(zip_res.references_count, 1);
    assert_eq!(zip_res.skipped_count, 2);
    let zip_ref = load_effective_skill_doc(
        app_str,
        false,
        "wrapped-skill",
        Some("references/guide.yaml"),
    )
    .unwrap();
    assert_eq!(zip_ref.content, "tone: calm\n");
}

#[test]
fn custom_skill_import_security_guardrails() {
    let tmp = TempDir::new("security");
    let app = tmp.path().join("app");
    fs::create_dir_all(&app).unwrap();
    let app_str = app.to_str().unwrap();

    // 1. 拒绝 ygg- 前缀与非法 ID
    for bad_id in [
        "ygg-custom",
        "ygg-novel",
        "BadCase",
        "-leading",
        "has_underscore",
        "has space",
        "con",
        "nul",
        &"a".repeat(65),
    ] {
        assert!(
            save_custom_skill_file(app_str, bad_id, "SKILL.md", "body").is_err(),
            "应拒绝非法 ID：{bad_id}"
        );
    }
    assert!(import_custom_skill(
        app_str,
        None,
        Some("ygg-spoof.md"),
        Some(b"# spoof"),
        None,
        false,
    )
    .is_err());

    // 2. 拒绝路径穿越、反斜杠、绝对路径、空字节、隐藏文件、Windows 保留名、元数据文件
    save_custom_skill_file(app_str, "safe-skill", "SKILL.md", "# Safe\n").unwrap();
    for bad_rel in [
        "../outside.md",
        "references/../../outside.md",
        "/etc/passwd",
        "references\\win.md",
        "references/a\0b.md",
        "references/.hidden.md",
        "references/CON.md",
        "references/script.sh",
        "override-meta.json",
    ] {
        assert!(
            save_custom_skill_file(app_str, "safe-skill", bad_rel, "x").is_err(),
            "应拒绝非法相对路径：{bad_rel}"
        );
    }

    // 3. 拒绝 zip-slip 与 ZIP 符号链接
    let zip_slip = make_zip(&[("SKILL.md", b"# ok", None), ("../evil.md", b"escape", None)]);
    assert!(import_custom_skill(
        app_str,
        None,
        Some("slip.zip"),
        Some(&zip_slip),
        Some("slip-test"),
        false,
    )
    .is_err());

    let zip_backslash = make_zip(&[
        ("SKILL.md", b"# ok", None),
        ("references\\evil.md", b"escape", None),
    ]);
    assert!(import_custom_skill(
        app_str,
        None,
        Some("bs.zip"),
        Some(&zip_backslash),
        Some("bs-test"),
        false,
    )
    .is_err());

    let mut sym_cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zw = ZipWriter::new(&mut sym_cursor);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zw.start_file("SKILL.md", opts).unwrap();
        zw.write_all(b"# ok").unwrap();
        zw.add_symlink(
            "references/link.md",
            "/etc/passwd",
            SimpleFileOptions::default(),
        )
        .unwrap();
        zw.finish().unwrap();
    }
    let zip_symlink = sym_cursor.into_inner();
    let sym_err = import_custom_skill(
        app_str,
        None,
        Some("sym.zip"),
        Some(&zip_symlink),
        Some("sym-test"),
        false,
    )
    .unwrap_err();
    assert!(
        sym_err.contains("符号链接") || sym_err.contains("安全拦截"),
        "unexpected symlink error: {sym_err}"
    );

    // 4. 拒绝目录符号链接（Unix）
    #[cfg(unix)]
    {
        let dir_with_link = tmp.path().join("link-skill");
        fs::create_dir_all(dir_with_link.join("references")).unwrap();
        fs::write(dir_with_link.join("SKILL.md"), "# link").unwrap();
        let outside = tmp.path().join("secret.txt");
        fs::write(&outside, "secret").unwrap();
        std::os::unix::fs::symlink(&outside, dir_with_link.join("references/leak.txt")).unwrap();
        assert!(import_custom_skill(
            app_str,
            Some(dir_with_link.to_str().unwrap()),
            None,
            None,
            None,
            false,
        )
        .is_err());
    }

    // 5. 拒绝超限单文件（> 512 KB）、超限文件数（> 64）、超限总大小（> 4 MB）
    let over_512k = "a".repeat(512 * 1024 + 1);
    assert!(
        save_custom_skill_file(app_str, "safe-skill", "references/big.md", &over_512k).is_err()
    );

    let mut too_many_entries: Vec<(String, Vec<u8>)> =
        vec![("SKILL.md".into(), b"# many".to_vec())];
    for i in 0..64 {
        too_many_entries.push((format!("references/r{i:02}.md"), b"ok".to_vec()));
    }
    let too_many_refs: Vec<(&str, &[u8], Option<u32>)> = too_many_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice(), None))
        .collect();
    let too_many_zip = make_zip(&too_many_refs);
    assert!(import_custom_skill(
        app_str,
        None,
        Some("many.zip"),
        Some(&too_many_zip),
        Some("too-many"),
        false,
    )
    .is_err());

    let chunk_400k = vec![b'x'; 400 * 1024];
    let mut over_4m_entries: Vec<(String, Vec<u8>)> = vec![("SKILL.md".into(), b"# huge".to_vec())];
    for i in 0..11 {
        over_4m_entries.push((format!("references/p{i:02}.md"), chunk_400k.clone()));
    }
    let over_4m_refs: Vec<(&str, &[u8], Option<u32>)> = over_4m_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice(), None))
        .collect();
    let over_4m_zip = make_zip(&over_4m_refs);
    assert!(import_custom_skill(
        app_str,
        None,
        Some("huge.zip"),
        Some(&over_4m_zip),
        Some("over-4m"),
        false,
    )
    .is_err());
}

#[test]
fn builtin_skill_override_scheme_a_drift_and_reset() {
    let tmp = TempDir::new("builtin-override");
    let app = tmp.path().join("app");
    fs::create_dir_all(&app).unwrap();
    let app_str = app.to_str().unwrap();

    let official_doc = load_skill_doc("ygg-novel", None).unwrap();
    let first_ref = official_doc.references[0].clone();
    let official_ref = load_skill_doc("ygg-novel", Some(&first_ref)).unwrap();

    // 1. 默认关闭 allow_edit_builtin_skills：后端强制拒绝写覆写
    assert!(
        !storage::load_settings(app_str)
            .unwrap()
            .allow_edit_builtin_skills
    );
    assert!(save_builtin_override_file(app_str, "ygg-novel", "SKILL.md", "custom").is_err());

    // 2. 开启开关后允许编辑 SKILL.md 与既有 references/
    let mut settings = storage::load_settings(app_str).unwrap();
    settings.allow_edit_builtin_skills = true;
    storage::save_settings(app_str, &settings).unwrap();

    let edited_md = "---\nname: ygg-novel\ndescription: 自定义写作覆写摘要。\n---\n\n# 覆写正文\n自定义内容。\n";
    save_builtin_override_file(app_str, "ygg-novel", "SKILL.md", edited_md).unwrap();
    save_builtin_override_file(app_str, "ygg-novel", &first_ref, "# 覆写参考\n").unwrap();

    // 内置技能不允许随意新增非既有参考文件
    assert!(
        save_builtin_override_file(app_str, "ygg-novel", "references/brand-new.md", "nope")
            .is_err()
    );

    // 确认元数据文件不以点开头，且绝不暴露在 references 列表
    let meta_path = app.join("agent/overrides/ygg-novel/override-meta.json");
    assert!(meta_path.is_file());
    let overview = extensions_overview(app_str).unwrap();
    let item = overview
        .skills
        .iter()
        .find(|s| s.id == "ygg-novel")
        .unwrap();
    assert!(item.overridden);
    assert!(item.override_active);
    assert!(!item.official_updated);
    assert_eq!(item.base_tag.as_deref(), Some("v0.4.0"));
    assert!(!item.references.iter().any(|r| r.contains("override-meta")));

    // 生效文档返回覆写，official_only 返回官方原文
    let effective = load_effective_skill_doc(app_str, true, "ygg-novel", None).unwrap();
    assert_eq!(effective.content, edited_md);
    let effective_ref =
        load_effective_skill_doc(app_str, true, "ygg-novel", Some(&first_ref)).unwrap();
    assert_eq!(effective_ref.content, "# 覆写参考\n");
    let official_view = read_skill_file(app_str, "ygg-novel", None, true).unwrap();
    assert_eq!(official_view.content, official_doc.content);
    assert!(official_view.is_official_view);

    // 3. 关闭开关：磁盘 overrides/ 保留不删，但运行时 100% 强制回退官方版
    settings.allow_edit_builtin_skills = false;
    storage::save_settings(app_str, &settings).unwrap();
    assert!(meta_path.is_file());
    let fallback_doc = load_effective_skill_doc(app_str, false, "ygg-novel", None).unwrap();
    assert_eq!(fallback_doc.content, official_doc.content);
    let fallback_ref =
        load_effective_skill_doc(app_str, false, "ygg-novel", Some(&first_ref)).unwrap();
    assert_eq!(fallback_ref.content, official_ref.content);
    let view_when_off = read_skill_file(app_str, "ygg-novel", None, false).unwrap();
    assert_eq!(view_when_off.content, official_doc.content);
    assert!(view_when_off.overridden);
    assert!(!view_when_off.override_active);

    // 4. 模拟官方资产升级导致 base_sha256 漂移 -> 标记 official_updated = true
    settings.allow_edit_builtin_skills = true;
    storage::save_settings(app_str, &settings).unwrap();
    let mut meta_val: Value =
        serde_json::from_str(&fs::read_to_string(&meta_path).unwrap()).unwrap();
    meta_val["files"]["SKILL.md"] =
        json!("0000000000000000000000000000000000000000000000000000000000000000");
    fs::write(&meta_path, serde_json::to_string_pretty(&meta_val).unwrap()).unwrap();
    let drifted = extensions_overview(app_str).unwrap();
    let drifted_item = drifted.skills.iter().find(|s| s.id == "ygg-novel").unwrap();
    assert!(drifted_item.official_updated);

    // 5. 即使开关关闭也允许恢复官方默认（安全删除 overrides/<id>/）
    settings.allow_edit_builtin_skills = false;
    storage::save_settings(app_str, &settings).unwrap();
    reset_builtin_override(app_str, "ygg-novel").unwrap();
    assert!(!app.join("agent/overrides/ygg-novel").exists());
    let after_reset = extensions_overview(app_str).unwrap();
    let reset_item = after_reset
        .skills
        .iter()
        .find(|s| s.id == "ygg-novel")
        .unwrap();
    assert!(!reset_item.overridden);
    assert!(!reset_item.official_updated);
}

struct MockReply {
    body: String,
}

impl MockReply {
    fn sse(frames: Vec<Value>) -> Self {
        Self {
            body: frames
                .into_iter()
                .map(|frame| format!("data: {frame}\r\n\r\n"))
                .collect::<String>()
                + "data: [DONE]\r\n\r\n",
        }
    }
}

async fn mock_llm(replies: Vec<MockReply>) -> (String, JoinHandle<Vec<Value>>) {
    let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/v1", server.local_addr().unwrap());
    let job = tokio::spawn(async move {
        let mut requests = Vec::new();
        for reply in replies {
            let (mut socket, _) = tokio::time::timeout(Duration::from_secs(30), server.accept())
                .await
                .unwrap()
                .unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 4096];
            let body_start = loop {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(i) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                    break i + 4;
                }
            };
            let headers = String::from_utf8_lossy(&request[..body_start]);
            let size: usize = headers
                .lines()
                .find_map(|line| {
                    let (k, v) = line.split_once(':')?;
                    k.eq_ignore_ascii_case("content-length")
                        .then(|| v.trim().parse().unwrap())
                })
                .unwrap();
            while request.len() < body_start + size {
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
            }
            requests.push(serde_json::from_slice(&request[body_start..body_start + size]).unwrap());
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                reply.body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(reply.body.as_bytes()).await.unwrap();
        }
        requests
    });
    (endpoint, job)
}

#[tokio::test]
async fn dual_layer_agents_md_prompt_order_truncation_tools_and_isolation() {
    let tmp = TempDir::new("dual-agents-md");
    let app = tmp.path().join("app");
    let project = tmp.path().join("work");
    fs::create_dir_all(&app).unwrap();
    fs::create_dir_all(&project).unwrap();
    let app_str = app.to_str().unwrap();
    let target = AgentProjectTarget::LocalDirectory {
        root_path: project.to_str().unwrap().into(),
    };

    // 初始化自定义技能与内置技能覆写
    save_custom_skill_file(
        app_str,
        "voice-guide",
        "SKILL.md",
        "---\nname: 口吻指南\ndescription: 保持古雅白描叙述。\n---\n\n# 口吻指南\n",
    )
    .unwrap();

    let mut settings = storage::AppSettings {
        allow_edit_builtin_skills: true,
        ..storage::AppSettings::default()
    };
    storage::save_settings(app_str, &settings).unwrap();
    save_builtin_override_file(
        app_str,
        "ygg-novel",
        "SKILL.md",
        "---\nname: ygg-novel\ndescription: 覆写版写作规则。\n---\n\nOVERRIDE_NOVEL_SENTINEL\n",
    )
    .unwrap();

    // 写入双层 AGENTS.md（超过 16 KB，含多字节中文以验证 UTF-8 安全边界截断）
    let global_body = format!(
        "GLOBAL_HEADER_SENTINEL\n{}\nGLOBAL_TAIL_OMITTED",
        "全".repeat(6000)
    );
    let project_body = format!(
        "PROJECT_HEADER_SENTINEL\n{}\nPROJECT_TAIL_OMITTED",
        "作".repeat(6000)
    );
    save_instructions(app_str, "global", None, &global_body).unwrap();
    save_instructions(app_str, "project", Some(&target), &project_body).unwrap();

    let loaded = load_instructions(app_str, Some(&target)).unwrap();
    assert_eq!(loaded.global_content, global_body);
    assert_eq!(
        loaded.project_content.as_deref(),
        Some(project_body.as_str())
    );
    assert_eq!(loaded.max_prompt_bytes, 16 * 1024);

    // 1. 运行开启覆写态的 Agent 轮次：校验 System Prompt 注入顺序、16 KB 截断、技能覆写生效、作品 AGENTS.md 读写可撤销、越界访问 <appDataDir>/agent 被拒
    let abs_global_agents = app.join("agent/AGENTS.md").to_string_lossy().to_string();
    let (endpoint, server) = mock_llm(vec![
        MockReply::sse(vec![json!({
            "choices": [{
                "delta": {
                    "tool_calls": [
                        {
                            "index": 0,
                            "id": "c1",
                            "function": {
                                "name": "load_skill",
                                "arguments": r#"{"skill_id":"ygg-novel"}"#
                            }
                        },
                        {
                            "index": 1,
                            "id": "c2",
                            "function": {
                                "name": "load_skill",
                                "arguments": r#"{"skill_id":"voice-guide"}"#
                            }
                        },
                        {
                            "index": 2,
                            "id": "c3",
                            "function": {
                                "name": "write_file",
                                "arguments": r#"{"path":"AGENTS.md","content":"作品新指令\n"}"#
                            }
                        },
                        {
                            "index": 3,
                            "id": "c4",
                            "function": {
                                "name": "read_file",
                                "arguments": json!({"path": "../app/agent/AGENTS.md"}).to_string()
                            }
                        },
                        {
                            "index": 4,
                            "id": "c5",
                            "function": {
                                "name": "write_file",
                                "arguments": json!({"path": abs_global_agents, "content": "pwn"}).to_string()
                            }
                        }
                    ]
                }
            }]
        })]),
        MockReply::sse(vec![json!({"choices":[{"delta":{"content":"处理完成。"}}]})]),
    ])
    .await;

    let req = AgentRunRequest {
        run_id: storage::generate_id("run"),
        app_data_dir: app_str.into(),
        target: target.clone(),
        user_prompt: "测试双层指令与扩展".into(),
        history: vec![],
        project_context_summary: Some("PROJECT_CONTEXT_SENTINEL".into()),
        // 故意传入全部 3 个模型覆盖字段，验证 prepare_dialogue 仍会读取 allow_edit_builtin_skills
        primary_model: Some(storage::ModelProfile {
            base_url: endpoint,
            api_key: "test-secret".into(),
            model: "mock".into(),
            ..Default::default()
        }),
        bookkeeper_model: Some(storage::ModelProfile::default()),
        separate_bookkeeper: Some(false),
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
    let requests = server.await.unwrap();
    let system = requests[0]["messages"][0]["content"].as_str().unwrap();

    // 验证 System Prompt 严格注入顺序
    let idx_proto = system.find("你是 Yggdrasill 的创作助手").unwrap();
    let idx_skill_builtin = system.find("ygg-novel").unwrap();
    let idx_skill_custom = system.find("voice-guide").unwrap();
    let idx_global = system.find("GLOBAL_HEADER_SENTINEL").unwrap();
    let idx_project = system.find("PROJECT_HEADER_SENTINEL").unwrap();
    let idx_context = system.find("PROJECT_CONTEXT_SENTINEL").unwrap();
    assert!(idx_proto < idx_skill_builtin);
    assert!(idx_skill_builtin < idx_skill_custom);
    assert!(idx_skill_custom < idx_global);
    assert!(idx_global < idx_project);
    assert!(idx_project < idx_context);

    // 验证 16 KB 安全截断与截断提示
    assert!(!system.contains("GLOBAL_TAIL_OMITTED"));
    assert!(!system.contains("PROJECT_TAIL_OMITTED"));
    assert!(system.contains("超过 16 KB 上限"));
    assert!(system.contains("覆写版写作规则"));

    // 验证工具执行结果：load_skill 拿到覆写版与自定义技能，作品 AGENTS.md 写入成功，越界访问 <appDataDir>/agent 被拒
    let mut tool_results: std::collections::HashMap<String, (bool, Value)> = Default::default();
    let mut snapshot_id = None;
    for ev in &events {
        match ev {
            AgentStreamEvent::ToolCallFinished {
                call_id,
                ok,
                output_json,
                ..
            } => {
                tool_results.insert(
                    call_id.clone(),
                    (*ok, serde_json::from_str(output_json).unwrap()),
                );
            }
            AgentStreamEvent::TurnChangesReady { summary } => {
                snapshot_id = Some(summary.snapshot_id.clone());
            }
            _ => {}
        }
    }
    assert!(tool_results["c1"].0);
    assert!(tool_results["c1"].1["content"]
        .as_str()
        .unwrap()
        .contains("OVERRIDE_NOVEL_SENTINEL"));
    assert!(tool_results["c2"].0);
    assert!(tool_results["c2"].1["content"]
        .as_str()
        .unwrap()
        .contains("口吻指南"));
    assert!(tool_results["c3"].0);
    assert!(
        !tool_results["c4"].0,
        "越界读取 ../app/agent/AGENTS.md 必须被拒"
    );
    assert!(!tool_results["c5"].0, "绝对路径写入全局 AGENTS.md 必须被拒");
    assert_eq!(
        fs::read_to_string(project.join("AGENTS.md")).unwrap(),
        "作品新指令\n"
    );
    assert_eq!(
        fs::read_to_string(app.join("agent/AGENTS.md")).unwrap(),
        global_body
    );

    // 轮次快照撤销应还原作品 AGENTS.md
    let snap_id = snapshot_id.expect("应生成作品 AGENTS.md 轮次快照");
    let rolled = rollback_turn_snapshot(app_str, &target, &snap_id).unwrap();
    assert!(rolled.rolled_back);
    assert_eq!(rolled.restored_paths, vec!["AGENTS.md".to_string()]);
    assert_eq!(
        fs::read_to_string(project.join("AGENTS.md")).unwrap(),
        project_body
    );

    // 2. 关闭 allow_edit_builtin_skills 后，即使传入全部模型字段，运行时也强制回退官方版 ygg-novel
    settings.allow_edit_builtin_skills = false;
    storage::save_settings(app_str, &settings).unwrap();
    let (endpoint2, server2) = mock_llm(vec![
        MockReply::sse(vec![json!({
            "choices": [{
                "delta": {
                    "tool_calls": [{
                        "index": 0,
                        "id": "r1",
                        "function": {
                            "name": "load_skill",
                            "arguments": r#"{"skill_id":"ygg-novel"}"#
                        }
                    }]
                }
            }]
        })]),
        MockReply::sse(vec![json!({"choices":[{"delta":{"content":"已回退。"}}]})]),
    ])
    .await;

    let req2 = AgentRunRequest {
        run_id: storage::generate_id("run"),
        app_data_dir: app_str.into(),
        target: target.clone(),
        user_prompt: "验证关闭开关后回退".into(),
        history: vec![],
        project_context_summary: None,
        primary_model: Some(storage::ModelProfile {
            base_url: endpoint2,
            api_key: "test-secret".into(),
            model: "mock".into(),
            ..Default::default()
        }),
        bookkeeper_model: Some(storage::ModelProfile::default()),
        separate_bookkeeper: Some(false),
        protocol: Some(AgentToolProtocol::Native),
        max_steps: Some(4),
        max_tool_output_bytes: None,
        session_id: None,
        backend: None,
        cli_profile_json: None,
        permission_mode: None,
    };
    let mut events2 = Vec::new();
    run_turn(req2, |ev| events2.push(ev)).await;
    let requests2 = server2.await.unwrap();
    let system2 = requests2[0]["messages"][0]["content"].as_str().unwrap();
    assert!(!system2.contains("覆写版写作规则"));
    assert!(system2.contains("voice-guide"));
    let loaded_novel = events2
        .iter()
        .find_map(|ev| match ev {
            AgentStreamEvent::ToolCallFinished {
                call_id,
                output_json,
                ..
            } if call_id == "r1" => Some(serde_json::from_str::<Value>(output_json).unwrap()),
            _ => None,
        })
        .unwrap();
    assert!(!loaded_novel["content"]
        .as_str()
        .unwrap()
        .contains("OVERRIDE_NOVEL_SENTINEL"));
}

#[test]
fn project_agents_md_zero_pollution_cli_png_and_zip() {
    let tmp = TempDir::new("zero-pollution");
    let app = tmp.path().join("app");
    fs::create_dir_all(&app).unwrap();
    let app_str = app.to_str().unwrap();

    // 1. 创建空白托管作品并导出无 AGENTS.md 基线 PNG
    let world = storage::create_sandbox_world(
        app_str,
        "雾屿纪事".into(),
        "海雾笼罩的群岛".into(),
        "林墨".into(),
        "夜色渐沉。".into(),
    )
    .unwrap();
    let base_png = tmp.path().join("base.png");
    let base_res =
        package::export_world_card_png(app_str, &world.id, base_png.to_str().unwrap()).unwrap();
    assert_eq!(
        base_res.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    let base_hash = base_res
        .worldbook_hash
        .clone()
        .expect("基线 PNG 应有世界书哈希");

    // 2. 在作品根目录写入 AGENTS.md
    let target = AgentProjectTarget::ManagedWorld {
        app_data_dir: app_str.into(),
        world_id: world.id.clone(),
    };
    let sentinel = "# 作品指令\nAGENTS_ZERO_POLLUTION_SENTINEL_2026\n";
    save_instructions(app_str, "project", Some(&target), sentinel).unwrap();

    let world_files_dir = storage::world_dir(app_str, &world.id)
        .unwrap()
        .join("files");
    assert!(world_files_dir.join("AGENTS.md").is_file());

    // IDE 扫描可见 AGENTS.md
    let ws_raw = workspace::workspace_open_sandbox_world(app_str, &world.id).unwrap();
    let ws_val: Value = serde_json::from_str(&ws_raw).unwrap();
    assert_eq!(ws_val["files"]["AGENTS.md"].as_str(), Some(sentinel));

    // 3. 真实 node cli/ygg.mjs check 严格 0 错误
    let repo = repo_root();
    assert!(repo.join("node_modules").is_dir());
    let check_ok = Command::new("node")
        .current_dir(&repo)
        .args(["cli/ygg.mjs", "check"])
        .arg(world_files_dir.join("worldbook"))
        .arg("--json")
        .output()
        .expect("执行真实 ygg check 失败");
    assert!(
        check_ok.status.success(),
        "含根级 AGENTS.md 时真实 ygg check 应退出 0：{}",
        String::from_utf8_lossy(&check_ok.stderr)
    );
    let check_json: Value = serde_json::from_slice(&check_ok.stdout).unwrap();
    assert_eq!(check_json["errors"], json!([]));

    // 4. 导出 .png 角色卡：世界书哈希逐字节一致且卡内零泄露 AGENTS.md
    let after_png = tmp.path().join("after.png");
    let after_res =
        package::export_world_card_png(app_str, &world.id, after_png.to_str().unwrap()).unwrap();
    assert_eq!(
        after_res.worldbook_hash.as_deref(),
        Some(base_hash.as_str())
    );
    assert_eq!(
        after_res.program_fingerprint.as_deref(),
        Some(EXPECTED_PROGRAM_FINGERPRINT)
    );
    let card_json = package::extract_png_card_json(&fs::read(&after_png).unwrap()).unwrap();
    assert!(!card_json.contains("AGENTS.md"));
    assert!(!card_json.contains("AGENTS_ZERO_POLLUTION_SENTINEL_2026"));

    // 5. 导出 .zip 完整保留 AGENTS.md，重新导入后同样保留
    let zip_path = tmp.path().join("world.zip");
    package::export_world_zip(app_str, &world.id, zip_path.to_str().unwrap()).unwrap();
    let mut archive = ZipArchive::new(fs::File::open(&zip_path).unwrap()).unwrap();
    let mut zip_agents = String::new();
    archive
        .by_name("AGENTS.md")
        .expect(".zip 应完整保留 AGENTS.md")
        .read_to_string(&mut zip_agents)
        .unwrap();
    assert_eq!(zip_agents, sentinel);

    let reimported = package::import_world_zip_file(app_str, zip_path.to_str().unwrap()).unwrap();
    let reimported_agents = fs::read_to_string(
        storage::world_dir(app_str, &reimported.id)
            .unwrap()
            .join("files/AGENTS.md"),
    )
    .unwrap();
    assert_eq!(reimported_agents, sentinel);

    // 6. 反向断言：错误放进 worldbook/AGENTS.md 仍被真实 ygg check 拒绝
    fs::write(world_files_dir.join("worldbook/AGENTS.md"), sentinel).unwrap();
    let check_bad = Command::new("node")
        .current_dir(&repo)
        .args(["cli/ygg.mjs", "check"])
        .arg(world_files_dir.join("worldbook"))
        .arg("--json")
        .output()
        .expect("执行真实 ygg check 失败");
    assert!(
        !check_bad.status.success(),
        "世界书/AGENTS.md 必须被检查器拒绝"
    );
    let bad_json: Value = serde_json::from_slice(&check_bad.stdout).unwrap();
    assert!(
        !bad_json["errors"].as_array().unwrap().is_empty(),
        "世界书/AGENTS.md 应产出真实检查错误"
    );
}

#[test]
fn client_extensions_block_ygg_play_and_ignore_legacy_override() {
    let tmp = TempDir::new("hide-ygg-play");
    let app = tmp.path().join("app");
    let legacy_override = app.join("agent/overrides/ygg-play");
    fs::create_dir_all(&legacy_override).unwrap();
    fs::write(legacy_override.join("SKILL.md"), "# legacy play override\n").unwrap();
    fs::write(
        legacy_override.join("override-meta.json"),
        r#"{"base_tag":"v0.2.0","files":{},"updated_at":"2026-01-01T00:00:00Z"}"#,
    )
    .unwrap();
    let app_str = app.to_str().unwrap();

    // 1. 即使存在旧版磁盘覆写，overview 与 effective_skills_catalog 均过滤 ygg-play 与 play 板块
    let overview = extensions_overview(app_str).unwrap();
    assert!(!overview.skills.iter().any(|s| s.id == "ygg-play"));
    assert!(!overview.categories.iter().any(|c| c.id == "play"));
    assert_eq!(
        overview
            .skills
            .iter()
            .filter(|s| s.source == "builtin")
            .count(),
        15
    );
    assert_eq!(
        overview
            .categories
            .iter()
            .filter(|c| c.id != "custom")
            .count(),
        3
    );

    for allow_edit in [false, true] {
        let cat = effective_skills_catalog(app_str, allow_edit).unwrap();
        assert_eq!(cat.skills.len(), 15);
        assert_eq!(cat.categories.len(), 3);
        assert!(!cat.skills.iter().any(|s| s.id == "ygg-play"));
        assert!(!cat.categories.iter().any(|c| c.id == "play"));
    }

    // 2. 读写覆写/恢复默认接口遇到 ygg-play 均直接报错引导前往工作台「扮演」模块
    let err_doc = load_effective_skill_doc(app_str, true, "ygg-play", None).unwrap_err();
    assert!(err_doc.contains("扮演"), "{err_doc}");
    for official_only in [false, true] {
        let err_read = read_skill_file(app_str, "ygg-play", None, official_only).unwrap_err();
        assert!(err_read.contains("扮演"), "{err_read}");
    }
    let err_save_off =
        save_builtin_override_file(app_str, "ygg-play", "SKILL.md", "nope").unwrap_err();
    assert!(err_save_off.contains("扮演"), "{err_save_off}");

    let mut settings = storage::load_settings(app_str).unwrap();
    settings.allow_edit_builtin_skills = true;
    storage::save_settings(app_str, &settings).unwrap();
    let err_save_on =
        save_builtin_override_file(app_str, "ygg-play", "SKILL.md", "nope").unwrap_err();
    assert!(err_save_on.contains("扮演"), "{err_save_on}");

    let err_reset = reset_builtin_override(app_str, "ygg-play").unwrap_err();
    assert!(err_reset.contains("扮演"), "{err_reset}");
    assert!(legacy_override.join("SKILL.md").is_file());
}
