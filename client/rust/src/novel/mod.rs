use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::engine;
use crate::storage::{
    engine_files_subset, generate_id, novel_dir_for_world, novel_worldbook_root, now_iso_utc,
    read_save_data, read_world_files_dir, read_world_meta, validate_safe_id, world_dir,
    write_world_meta,
};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NovelAnchor {
    pub worldline_id: Option<String>,
    pub anchor_time: Option<String>,
    pub anchor_event_id: Option<String>,
    pub pov_group_id: Option<String>,
    pub target_event_id: Option<String>,
    #[serde(default)]
    pub scene_outline: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelChapterMeta {
    pub id: String,
    pub title: String,
    pub branch_id: String,
    #[serde(default)]
    pub volume_title: String,
    pub order: u32,
    pub status: String,
    #[serde(default)]
    pub anchor: NovelAnchor,
    pub source_save_id: Option<String>,
    pub source_from_floor: Option<u32>,
    pub source_to_floor: Option<u32>,
    pub word_count: u32,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelManifest {
    pub book_title: String,
    #[serde(default)]
    pub author_note: String,
    #[serde(default)]
    pub default_style: String,
    #[serde(default)]
    pub chapters: Vec<NovelChapterMeta>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelWhatIfBranch {
    pub id: String,
    pub title: String,
    pub base_worldline_id: Option<String>,
    pub base_anchor_time: Option<String>,
    pub base_anchor_event_id: Option<String>,
    #[serde(default)]
    pub premise: String,
    #[serde(default)]
    pub history_choices: BTreeMap<String, String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelExportResult {
    pub output_path: String,
    pub format: String,
    pub scope: String,
    pub chapter_count: u32,
    pub bytes: u64,
}

fn novel_root(wdir: &Path) -> PathBuf {
    novel_dir_for_world(wdir)
}

fn manifest_path(wdir: &Path) -> PathBuf {
    novel_root(wdir).join("manifest.json")
}

fn branches_path(wdir: &Path) -> PathBuf {
    novel_root(wdir).join("branches.json")
}

fn chapters_dir(wdir: &Path) -> PathBuf {
    novel_root(wdir).join("chapters")
}

fn chapter_file_path(wdir: &Path, chapter_id: &str) -> Result<PathBuf, String> {
    validate_safe_id(chapter_id)?;
    Ok(chapters_dir(wdir).join(format!("{chapter_id}.md")))
}

pub fn count_novel_words(text: &str) -> u32 {
    text.chars().filter(|c| !c.is_whitespace()).count() as u32
}

pub fn normalize_chapter_status(raw: &str) -> String {
    match raw.trim() {
        "polishing" => "polishing".to_string(),
        "final" => "final".to_string(),
        _ => "draft".to_string(),
    }
}

pub fn sanitize_export_filename(raw: &str, fallback: &str) -> String {
    let mut cleaned = String::new();
    let mut prev_space = false;
    for ch in raw.chars() {
        if ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>') {
            if !cleaned.ends_with('_') {
                cleaned.push('_');
            }
            prev_space = false;
        } else if ch.is_whitespace() {
            if !prev_space && !cleaned.is_empty() {
                cleaned.push(' ');
                prev_space = true;
            }
        } else {
            cleaned.push(ch);
            prev_space = false;
        }
    }
    let trimmed =
        cleaned.trim_matches(|c: char| c.is_whitespace() || c == '.' || c == '_' || c == '-');
    let candidate = if trimmed.is_empty() {
        fallback
    } else {
        trimmed
    };
    let truncated: String = candidate.chars().take(80).collect();
    let final_str =
        truncated.trim_matches(|c: char| c.is_whitespace() || c == '.' || c == '_' || c == '-');
    if final_str.is_empty() {
        fallback.to_string()
    } else {
        final_str.to_string()
    }
}

fn read_manifest_or_default(wdir: &Path, fallback_title: &str) -> Result<NovelManifest, String> {
    let path = manifest_path(wdir);
    if !path.is_file() {
        return Ok(NovelManifest {
            book_title: fallback_title.to_string(),
            author_note: String::new(),
            default_style: "温润细腻的长篇叙事".to_string(),
            chapters: Vec::new(),
            updated_at: now_iso_utc(),
        });
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取小说目录失败：{e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析小说 manifest.json 失败：{e}"))
}

fn write_manifest(wdir: &Path, manifest: &NovelManifest) -> Result<(), String> {
    let root = novel_root(wdir);
    fs::create_dir_all(chapters_dir(wdir)).map_err(|e| format!("创建小说目录失败：{e}"))?;
    let json_text = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("序列化小说 manifest.json 失败：{e}"))?;
    fs::write(root.join("manifest.json"), format!("{json_text}\n"))
        .map_err(|e| format!("写入小说 manifest.json 失败：{e}"))?;

    if let Ok(mut meta) = read_world_meta(wdir) {
        meta.novel_chapter_count = manifest.chapters.len() as u32;
        meta.updated_at = now_iso_utc();
        let _ = write_world_meta(wdir, &meta);
    }
    Ok(())
}

fn read_branches_or_empty(wdir: &Path) -> Result<Vec<NovelWhatIfBranch>, String> {
    let path = branches_path(wdir);
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取番外分支配置失败：{e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 branches.json 失败：{e}"))
}

fn write_branches(wdir: &Path, branches: &[NovelWhatIfBranch]) -> Result<(), String> {
    let root = novel_root(wdir);
    fs::create_dir_all(&root).map_err(|e| format!("创建小说目录失败：{e}"))?;
    let json_text = serde_json::to_string_pretty(branches)
        .map_err(|e| format!("序列化 branches.json 失败：{e}"))?;
    fs::write(root.join("branches.json"), format!("{json_text}\n"))
        .map_err(|e| format!("写入 branches.json 失败：{e}"))
}

fn read_chapter_content(wdir: &Path, chapter_id: &str) -> Result<String, String> {
    let path = chapter_file_path(wdir, chapter_id)?;
    if !path.is_file() {
        return Ok(String::new());
    }
    fs::read_to_string(&path).map_err(|e| format!("读取章节正文失败：{e}"))
}

fn write_chapter_content(wdir: &Path, chapter_id: &str, content: &str) -> Result<(), String> {
    fs::create_dir_all(chapters_dir(wdir)).map_err(|e| format!("创建章节目录失败：{e}"))?;
    let path = chapter_file_path(wdir, chapter_id)?;
    fs::write(&path, content).map_err(|e| format!("写入章节正文失败：{e}"))
}

fn sort_manifest_chapters(manifest: &mut NovelManifest) {
    manifest.chapters.sort_by(|a, b| {
        a.branch_id
            .cmp(&b.branch_id)
            .then(a.order.cmp(&b.order))
            .then(a.id.cmp(&b.id))
    });
}

fn build_workspace_payload(
    wdir: &Path,
    world_id: &str,
    world_title: &str,
    manifest: &NovelManifest,
    branches: &[NovelWhatIfBranch],
    active_chapter_id: Option<&str>,
) -> Result<String, String> {
    let resolved_active = active_chapter_id
        .filter(|id| manifest.chapters.iter().any(|c| c.id == *id))
        .map(ToString::to_string)
        .or_else(|| {
            manifest
                .chapters
                .iter()
                .find(|c| c.branch_id == "main")
                .or_else(|| manifest.chapters.first())
                .map(|c| c.id.clone())
        });

    let active_content = match resolved_active.as_deref() {
        Some(cid) => read_chapter_content(wdir, cid)?,
        None => String::new(),
    };

    let payload = json!({
        "world_id": world_id,
        "world_title": world_title,
        "manifest": manifest,
        "branches": branches,
        "active_chapter_id": resolved_active,
        "active_content": active_content,
    });
    serde_json::to_string(&payload).map_err(|e| format!("序列化写作工作区失败：{e}"))
}

pub fn load_workspace_json(app_data_dir: &str, world_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    sort_manifest_chapters(&mut manifest);
    let branches = read_branches_or_empty(&wdir)?;
    build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)
}

pub fn update_book_meta(
    app_data_dir: &str,
    world_id: &str,
    book_title: String,
    author_note: String,
    default_style: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    if !book_title.trim().is_empty() {
        manifest.book_title = book_title.trim().to_string();
    }
    manifest.author_note = author_note.trim().to_string();
    manifest.default_style = default_style.trim().to_string();
    manifest.updated_at = now_iso_utc();
    write_manifest(&wdir, &manifest)?;
    let branches = read_branches_or_empty(&wdir)?;
    build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)
}

#[allow(clippy::too_many_arguments)]
pub fn create_chapter(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
    title: String,
    anchor_json: String,
    initial_content: String,
    source_save_id: Option<String>,
    source_from_floor: Option<u32>,
    source_to_floor: Option<u32>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;

    let clean_branch = if branch_id.trim().is_empty() {
        "main".to_string()
    } else {
        branch_id.trim().to_string()
    };
    if clean_branch != "main" && !branches.iter().any(|b| b.id == clean_branch) {
        return Err(format!("番外分支不存在：{clean_branch}"));
    }

    let mut anchor: NovelAnchor = if anchor_json.trim().is_empty() {
        NovelAnchor::default()
    } else {
        serde_json::from_str(&anchor_json).map_err(|e| format!("解析章节锚点 JSON 失败：{e}"))?
    };

    // 默认填充世界当前锚点或番外分支基准锚点
    if anchor
        .anchor_time
        .as_deref()
        .unwrap_or("")
        .trim()
        .is_empty()
    {
        if let Some(br) = branches.iter().find(|b| b.id == clean_branch) {
            if br
                .base_anchor_time
                .as_deref()
                .is_some_and(|s| !s.is_empty())
            {
                anchor.anchor_time = br.base_anchor_time.clone();
            }
            if anchor.worldline_id.is_none() {
                anchor.worldline_id = br.base_worldline_id.clone();
            }
            if anchor.anchor_event_id.is_none() {
                anchor.anchor_event_id = br.base_anchor_event_id.clone();
            }
        }
        if anchor
            .anchor_time
            .as_deref()
            .unwrap_or("")
            .trim()
            .is_empty()
            && !meta.current_time.is_empty()
        {
            anchor.anchor_time = Some(meta.current_time.clone());
        }
    }
    if anchor.worldline_id.is_none() && meta.worldline.is_some() {
        anchor.worldline_id = meta.worldline.clone();
    }

    let next_order = manifest
        .chapters
        .iter()
        .filter(|c| c.branch_id == clean_branch)
        .map(|c| c.order)
        .max()
        .map(|m| m + 1)
        .unwrap_or(1);

    let resolved_title = if title.trim().is_empty() {
        format!("第 {next_order} 章")
    } else {
        title.trim().to_string()
    };

    let chapter_id = generate_id("chap");
    let now = now_iso_utc();
    let chapter = NovelChapterMeta {
        id: chapter_id.clone(),
        title: resolved_title,
        branch_id: clean_branch,
        volume_title: String::new(),
        order: next_order,
        status: "draft".to_string(),
        anchor,
        source_save_id,
        source_from_floor,
        source_to_floor,
        word_count: count_novel_words(&initial_content),
        updated_at: now.clone(),
    };

    write_chapter_content(&wdir, &chapter_id, &initial_content)?;
    manifest.chapters.push(chapter);
    sort_manifest_chapters(&mut manifest);
    manifest.updated_at = now;
    write_manifest(&wdir, &manifest)?;

    build_workspace_payload(
        &wdir,
        world_id,
        &meta.title,
        &manifest,
        &branches,
        Some(&chapter_id),
    )
}

pub fn read_chapter_json(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let chapter = manifest
        .chapters
        .iter()
        .find(|c| c.id == chapter_id)
        .ok_or_else(|| format!("章节不存在：{chapter_id}"))?;
    let content = read_chapter_content(&wdir, chapter_id)?;
    let payload = json!({
        "chapter": chapter,
        "content": content,
    });
    serde_json::to_string(&payload).map_err(|e| format!("序列化章节数据失败：{e}"))
}

pub fn save_chapter(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: String,
    title: Option<String>,
    status: Option<String>,
    anchor_json: Option<String>,
    content: Option<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;

    let idx = manifest
        .chapters
        .iter()
        .position(|c| c.id == chapter_id)
        .ok_or_else(|| format!("章节不存在：{chapter_id}"))?;

    let now = now_iso_utc();
    if let Some(new_title) = title {
        if !new_title.trim().is_empty() {
            manifest.chapters[idx].title = new_title.trim().to_string();
        }
    }
    if let Some(new_status) = status {
        manifest.chapters[idx].status = normalize_chapter_status(&new_status);
    }
    if let Some(raw_anchor) = anchor_json {
        if !raw_anchor.trim().is_empty() {
            let parsed: NovelAnchor = serde_json::from_str(&raw_anchor)
                .map_err(|e| format!("解析章节锚点 JSON 失败：{e}"))?;
            manifest.chapters[idx].anchor = parsed;
        }
    }
    if let Some(new_content) = content {
        write_chapter_content(&wdir, &chapter_id, &new_content)?;
        manifest.chapters[idx].word_count = count_novel_words(&new_content);
    }
    manifest.chapters[idx].updated_at = now.clone();
    manifest.updated_at = now;
    write_manifest(&wdir, &manifest)?;

    build_workspace_payload(
        &wdir,
        world_id,
        &meta.title,
        &manifest,
        &branches,
        Some(&chapter_id),
    )
}

pub fn reorder_chapters(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
    ordered_chapter_ids: Vec<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;

    let order_map: HashMap<String, u32> = ordered_chapter_ids
        .iter()
        .enumerate()
        .map(|(i, id)| (id.clone(), (i + 1) as u32))
        .collect();
    let mut fallback_order = (ordered_chapter_ids.len() + 1) as u32;

    for ch in &mut manifest.chapters {
        if ch.branch_id != branch_id {
            continue;
        }
        if let Some(&pos) = order_map.get(&ch.id) {
            ch.order = pos;
        } else {
            ch.order = fallback_order;
            fallback_order += 1;
        }
    }
    sort_manifest_chapters(&mut manifest);
    manifest.updated_at = now_iso_utc();
    write_manifest(&wdir, &manifest)?;

    build_workspace_payload(
        &wdir,
        world_id,
        &meta.title,
        &manifest,
        &branches,
        ordered_chapter_ids.first().map(String::as_str),
    )
}

pub fn delete_chapter(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;

    let before = manifest.chapters.len();
    manifest.chapters.retain(|c| c.id != chapter_id);
    if manifest.chapters.len() == before {
        return Err(format!("章节不存在：{chapter_id}"));
    }

    let path = chapter_file_path(&wdir, &chapter_id)?;
    if path.is_file() {
        let _ = fs::remove_file(&path);
    }

    // 重排同分支序号
    let mut per_branch: HashMap<String, u32> = HashMap::new();
    sort_manifest_chapters(&mut manifest);
    for ch in &mut manifest.chapters {
        let counter = per_branch.entry(ch.branch_id.clone()).or_insert(0);
        *counter += 1;
        ch.order = *counter;
    }
    manifest.updated_at = now_iso_utc();
    write_manifest(&wdir, &manifest)?;

    build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)
}

#[allow(clippy::too_many_arguments)]
pub fn create_branch(
    app_data_dir: &str,
    world_id: &str,
    title: String,
    base_worldline_id: Option<String>,
    base_anchor_time: Option<String>,
    base_anchor_event_id: Option<String>,
    premise: String,
    history_choices_json: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let mut branches = read_branches_or_empty(&wdir)?;

    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err("What-If 番外分支标题不能为空".to_string());
    }
    let history_choices: BTreeMap<String, String> = if history_choices_json.trim().is_empty() {
        BTreeMap::new()
    } else {
        serde_json::from_str(&history_choices_json)
            .map_err(|e| format!("解析分支历史选择 JSON 失败：{e}"))?
    };

    let now = now_iso_utc();
    let branch_id = format!("whatif:{}", generate_id("br"));
    let branch = NovelWhatIfBranch {
        id: branch_id.clone(),
        title: clean_title.to_string(),
        base_worldline_id: base_worldline_id.filter(|s| !s.trim().is_empty()),
        base_anchor_time: base_anchor_time.filter(|s| !s.trim().is_empty()),
        base_anchor_event_id: base_anchor_event_id.filter(|s| !s.trim().is_empty()),
        premise: premise.trim().to_string(),
        history_choices,
        created_at: now.clone(),
        updated_at: now,
    };
    branches.push(branch);
    write_branches(&wdir, &branches)?;

    let workspace_raw =
        build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)?;
    let mut parsed: Value =
        serde_json::from_str(&workspace_raw).map_err(|e| format!("解析工作区 JSON 失败：{e}"))?;
    if let Some(obj) = parsed.as_object_mut() {
        obj.insert("created_branch_id".to_string(), Value::String(branch_id));
    }
    serde_json::to_string(&parsed).map_err(|e| format!("序列化分支创建结果失败：{e}"))
}

#[allow(clippy::too_many_arguments)]
pub fn update_branch(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
    title: String,
    base_worldline_id: Option<String>,
    base_anchor_time: Option<String>,
    base_anchor_event_id: Option<String>,
    premise: String,
    history_choices_json: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let mut branches = read_branches_or_empty(&wdir)?;

    let target = branches
        .iter_mut()
        .find(|b| b.id == branch_id)
        .ok_or_else(|| format!("番外分支不存在：{branch_id}"))?;
    if !title.trim().is_empty() {
        target.title = title.trim().to_string();
    }
    target.base_worldline_id = base_worldline_id.filter(|s| !s.trim().is_empty());
    target.base_anchor_time = base_anchor_time.filter(|s| !s.trim().is_empty());
    target.base_anchor_event_id = base_anchor_event_id.filter(|s| !s.trim().is_empty());
    target.premise = premise.trim().to_string();
    if !history_choices_json.trim().is_empty() {
        target.history_choices = serde_json::from_str(&history_choices_json)
            .map_err(|e| format!("解析分支历史选择 JSON 失败：{e}"))?;
    }
    target.updated_at = now_iso_utc();
    write_branches(&wdir, &branches)?;

    build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)
}

pub fn delete_branch(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
) -> Result<String, String> {
    if branch_id == "main" {
        return Err("不能删除主线分支".to_string());
    }
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let mut branches = read_branches_or_empty(&wdir)?;

    let before = branches.len();
    branches.retain(|b| b.id != branch_id);
    if branches.len() == before {
        return Err(format!("番外分支不存在：{branch_id}"));
    }

    let removed_ids: Vec<String> = manifest
        .chapters
        .iter()
        .filter(|c| c.branch_id == branch_id)
        .map(|c| c.id.clone())
        .collect();
    manifest.chapters.retain(|c| c.branch_id != branch_id);
    for cid in removed_ids {
        if let Ok(path) = chapter_file_path(&wdir, &cid) {
            if path.is_file() {
                let _ = fs::remove_file(&path);
            }
        }
    }

    manifest.updated_at = now_iso_utc();
    write_branches(&wdir, &branches)?;
    write_manifest(&wdir, &manifest)?;

    build_workspace_payload(&wdir, world_id, &meta.title, &manifest, &branches, None)
}

fn build_merged_anchor_json(chapter: &NovelChapterMeta, branches: &[NovelWhatIfBranch]) -> Value {
    let branch = branches.iter().find(|b| b.id == chapter.branch_id);
    let worldline = chapter
        .anchor
        .worldline_id
        .clone()
        .or_else(|| branch.and_then(|b| b.base_worldline_id.clone()));
    let anchor_time = chapter
        .anchor
        .anchor_time
        .clone()
        .or_else(|| branch.and_then(|b| b.base_anchor_time.clone()));
    let anchor_event = chapter
        .anchor
        .anchor_event_id
        .clone()
        .or_else(|| branch.and_then(|b| b.base_anchor_event_id.clone()));
    let premise = branch.map(|b| b.premise.clone()).unwrap_or_default();
    let history_choices = branch
        .map(|b| b.history_choices.clone())
        .unwrap_or_default();

    json!({
        "worldlineId": worldline,
        "anchorTime": anchor_time,
        "anchorEventId": anchor_event,
        "povGroupId": chapter.anchor.pov_group_id,
        "targetEventId": chapter.anchor.target_event_id,
        "sceneOutline": chapter.anchor.scene_outline,
        "whatIfPremise": premise,
        "historyChoices": history_choices,
    })
}

pub fn prepare_pov_context(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    instruction: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;
    let chapter = manifest
        .chapters
        .iter()
        .find(|c| c.id == chapter_id)
        .ok_or_else(|| format!("章节不存在：{chapter_id}"))?;

    let engine_files = engine_files_subset(&read_world_files_dir(&novel_worldbook_root(&wdir))?);
    let files_json =
        serde_json::to_string(&engine_files).map_err(|e| format!("序列化世界书失败：{e}"))?;

    // 汇总同分支前文摘要（至多前 3 章）
    let mut prev_chapters: Vec<&NovelChapterMeta> = manifest
        .chapters
        .iter()
        .filter(|c| c.branch_id == chapter.branch_id && c.order < chapter.order)
        .collect();
    prev_chapters.sort_by_key(|c| c.order);
    let mut prev_parts = Vec::new();
    for prev in prev_chapters.iter().rev().take(3).rev() {
        let snippet = if !prev.anchor.scene_outline.trim().is_empty() {
            prev.anchor.scene_outline.trim().to_string()
        } else {
            let body = read_chapter_content(&wdir, &prev.id).unwrap_or_default();
            body.chars().take(120).collect::<String>()
        };
        if !snippet.is_empty() {
            prev_parts.push(format!("《{}》：{}", prev.title, snippet));
        }
    }

    let body = read_chapter_content(&wdir, &chapter.id)?;
    let tail_chars: Vec<char> = body.chars().collect();
    let tail_start = tail_chars.len().saturating_sub(1200);
    let chapter_tail: String = tail_chars[tail_start..].iter().collect();

    let branch_title = branches
        .iter()
        .find(|b| b.id == chapter.branch_id)
        .map(|b| format!("What-If 番外 · {}", b.title))
        .unwrap_or_else(|| "主线".to_string());

    let anchor_val = build_merged_anchor_json(chapter, &branches);
    let draft_val = json!({
        "chapterTitle": chapter.title,
        "branchTitle": branch_title,
        "previousSummary": prev_parts.join("\n"),
        "chapterTail": chapter_tail,
        "writingStyle": manifest.default_style,
        "instruction": instruction,
    });

    engine::build_novel_pov_context(files_json, anchor_val.to_string(), draft_val.to_string())
}

pub fn check_chapter_consistency(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    chapter_text: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let manifest = read_manifest_or_default(&wdir, &meta.title)?;
    let branches = read_branches_or_empty(&wdir)?;
    let chapter = manifest
        .chapters
        .iter()
        .find(|c| c.id == chapter_id)
        .ok_or_else(|| format!("章节不存在：{chapter_id}"))?;

    let engine_files = engine_files_subset(&read_world_files_dir(&novel_worldbook_root(&wdir))?);
    let files_json =
        serde_json::to_string(&engine_files).map_err(|e| format!("序列化世界书失败：{e}"))?;
    let anchor_val = build_merged_anchor_json(chapter, &branches);
    let options_val = json!({
        "chapterTitle": chapter.title,
    });

    engine::check_novel_consistency(
        files_json,
        anchor_val.to_string(),
        chapter_text,
        options_val.to_string(),
    )
}

#[allow(clippy::too_many_arguments)]
pub fn prepare_play_adaptation(
    app_data_dir: &str,
    world_id: &str,
    save_id: Option<String>,
    from_floor: Option<u32>,
    to_floor: Option<u32>,
    style: String,
    pov_group_id: Option<String>,
    target_section_index: Option<u32>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let target_save_id = save_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(meta.active_save_id);
    let save = read_save_data(&wdir, &target_save_id)?;

    let engine_files = engine_files_subset(&read_world_files_dir(&novel_worldbook_root(&wdir))?);
    let files_json =
        serde_json::to_string(&engine_files).map_err(|e| format!("序列化世界书失败：{e}"))?;
    let session_json =
        serde_json::to_string(&save).map_err(|e| format!("序列化游玩存档失败：{e}"))?;
    let options = json!({
        "fromFloor": from_floor,
        "toFloor": to_floor,
        "style": style,
        "povGroupId": pov_group_id,
        "targetSectionIndex": target_section_index,
    });

    engine::build_play_to_novel_prompt(files_json, session_json, options.to_string())
}

fn xml_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

fn markdown_to_xhtml_body(md: &str) -> String {
    let mut html = String::new();
    let mut para_lines: Vec<String> = Vec::new();

    let flush_para = |buf: &mut Vec<String>, out: &mut String| {
        if buf.is_empty() {
            return;
        }
        let joined = buf.join("<br/>");
        out.push_str("  <p>");
        out.push_str(&joined);
        out.push_str("</p>\n");
        buf.clear();
    };

    for raw_line in md.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            flush_para(&mut para_lines, &mut html);
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("### ") {
            flush_para(&mut para_lines, &mut html);
            html.push_str(&format!("  <h3>{}</h3>\n", xml_escape(rest.trim())));
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            flush_para(&mut para_lines, &mut html);
            html.push_str(&format!("  <h2>{}</h2>\n", xml_escape(rest.trim())));
        } else if let Some(rest) = trimmed.strip_prefix("# ") {
            flush_para(&mut para_lines, &mut html);
            html.push_str(&format!("  <h2>{}</h2>\n", xml_escape(rest.trim())));
        } else if let Some(rest) = trimmed.strip_prefix("> ") {
            flush_para(&mut para_lines, &mut html);
            html.push_str(&format!(
                "  <blockquote><p>{}</p></blockquote>\n",
                xml_escape(rest.trim())
            ));
        } else if trimmed == "---" || trimmed == "***" {
            flush_para(&mut para_lines, &mut html);
            html.push_str("  <hr/>\n");
        } else {
            para_lines.push(xml_escape(trimmed));
        }
    }
    flush_para(&mut para_lines, &mut html);

    if html.is_empty() {
        html.push_str("  <p>（本章尚无正文）</p>\n");
    }
    html
}

fn strip_markdown_for_txt(md: &str) -> String {
    let mut lines = Vec::new();
    for line in md.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("### ") {
            lines.push(rest.trim().to_string());
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            lines.push(rest.trim().to_string());
        } else if let Some(rest) = trimmed.strip_prefix("# ") {
            lines.push(rest.trim().to_string());
        } else if let Some(rest) = trimmed.strip_prefix("> ") {
            lines.push(format!("「{}」", rest.trim()));
        } else {
            lines.push(line.trim_end().to_string());
        }
    }
    lines.join("\n")
}

/// 导出小说成稿：支持 `md` / `txt` / 标准 EPUB 3 `epub`，范围支持 `main` / `branch:<id>` / `whatif:<id>` / `chapter:<id>` / `all`。
pub fn export_book(
    app_data_dir: &str,
    world_id: &str,
    format: String,
    scope: String,
    output_path: String,
) -> Result<NovelExportResult, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let mut manifest = read_manifest_or_default(&wdir, &meta.title)?;
    sort_manifest_chapters(&mut manifest);
    let branches = read_branches_or_empty(&wdir)?;

    let clean_format = format.trim().to_ascii_lowercase();
    if !matches!(clean_format.as_str(), "md" | "txt" | "epub") {
        return Err(format!(
            "不支持的小说导出格式：{format}（支持 md / txt / epub）"
        ));
    }

    let clean_scope = if scope.trim().is_empty() {
        "main".to_string()
    } else {
        scope.trim().to_string()
    };

    let (scope_label, branch_premise, selected_chapters): (
        String,
        Option<String>,
        Vec<NovelChapterMeta>,
    ) = if clean_scope == "main" {
        let list = manifest
            .chapters
            .iter()
            .filter(|c| c.branch_id == "main")
            .cloned()
            .collect();
        ("主线正文".to_string(), None, list)
    } else if clean_scope == "all" {
        (
            "全书（含番外）".to_string(),
            None,
            manifest.chapters.clone(),
        )
    } else if let Some(cid) = clean_scope.strip_prefix("chapter:") {
        let found = manifest
            .chapters
            .iter()
            .find(|c| c.id == cid)
            .cloned()
            .ok_or_else(|| format!("待导出章节不存在：{cid}"))?;
        (found.title.clone(), None, vec![found])
    } else {
        let branch_key = clean_scope.strip_prefix("branch:").unwrap_or(&clean_scope);
        let branch = branches.iter().find(|b| b.id == branch_key);
        let label = branch
            .map(|b| format!("What-If 番外 · {}", b.title))
            .unwrap_or_else(|| branch_key.to_string());
        let premise = branch
            .map(|b| b.premise.clone())
            .filter(|p| !p.trim().is_empty());
        let list = manifest
            .chapters
            .iter()
            .filter(|c| c.branch_id == branch_key)
            .cloned()
            .collect();
        (label, premise, list)
    };

    if selected_chapters.is_empty() {
        return Err("所选导出范围内暂无章节可导出".to_string());
    }

    let mut chapter_bodies: Vec<(NovelChapterMeta, String)> =
        Vec::with_capacity(selected_chapters.len());
    for ch in selected_chapters {
        let body = read_chapter_content(&wdir, &ch.id)?;
        chapter_bodies.push((ch, body));
    }

    let out_file = Path::new(&output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }

    let book_title = if manifest.book_title.trim().is_empty() {
        meta.title.clone()
    } else {
        manifest.book_title.clone()
    };

    match clean_format.as_str() {
        "md" => {
            let mut md = String::new();
            md.push_str(&format!("# {book_title}\n\n"));
            md.push_str(&format!("> 导出范围：{scope_label}\n"));
            if let Some(premise) = &branch_premise {
                md.push_str(&format!("> 平行分支前提：{premise}\n"));
            }
            if !manifest.author_note.trim().is_empty() {
                md.push_str(&format!("> 作者注：{}\n", manifest.author_note.trim()));
            }
            md.push('\n');
            if chapter_bodies.len() > 1 {
                md.push_str("## 目录\n\n");
                for (i, (ch, _)) in chapter_bodies.iter().enumerate() {
                    md.push_str(&format!("{}. {}\n", i + 1, ch.title));
                }
                md.push_str("\n---\n\n");
            }
            for (ch, body) in &chapter_bodies {
                md.push_str(&format!("## {}\n\n", ch.title));
                if let Some(t) = ch.anchor.anchor_time.as_deref().filter(|s| !s.is_empty()) {
                    md.push_str(&format!("*时间锚点：{t}*\n\n"));
                }
                md.push_str(body.trim());
                md.push_str("\n\n");
            }
            fs::write(out_file, md).map_err(|e| format!("写入 Markdown 失败：{e}"))?;
        }
        "txt" => {
            let mut txt = String::new();
            txt.push_str(&format!("{book_title}\n"));
            txt.push_str(&format!("导出范围：{scope_label}\n"));
            if let Some(premise) = &branch_premise {
                txt.push_str(&format!("平行分支前提：{premise}\n"));
            }
            if !manifest.author_note.trim().is_empty() {
                txt.push_str(&format!("作者注：{}\n", manifest.author_note.trim()));
            }
            txt.push_str("========================================\n\n");
            for (ch, body) in &chapter_bodies {
                txt.push_str(&format!("{}\n", ch.title));
                txt.push_str("----------------------------------------\n\n");
                txt.push_str(strip_markdown_for_txt(body).trim());
                txt.push_str("\n\n\n");
            }
            fs::write(out_file, txt).map_err(|e| format!("写入纯文本失败：{e}"))?;
        }
        "epub" => {
            write_epub3_file(
                out_file,
                world_id,
                &book_title,
                &scope_label,
                branch_premise.as_deref(),
                &manifest.author_note,
                &chapter_bodies,
            )?;
        }
        _ => unreachable!(),
    }

    let bytes = fs::metadata(out_file).map(|m| m.len()).unwrap_or_default();
    Ok(NovelExportResult {
        output_path,
        format: clean_format,
        scope: clean_scope,
        chapter_count: chapter_bodies.len() as u32,
        bytes,
    })
}

fn write_epub3_file(
    out_file: &Path,
    world_id: &str,
    book_title: &str,
    scope_label: &str,
    branch_premise: Option<&str>,
    author_note: &str,
    chapters: &[(NovelChapterMeta, String)],
) -> Result<(), String> {
    let file = fs::File::create(out_file).map_err(|e| format!("创建 EPUB 文件失败：{e}"))?;
    let mut writer = ZipWriter::new(file);

    // 1. EPUB 规范硬性要求：mimetype 必须是首个条目且无压缩（Stored），不含多余字段
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    writer
        .start_file("mimetype", stored)
        .map_err(|e| format!("写入 EPUB mimetype 失败：{e}"))?;
    writer
        .write_all(b"application/epub+zip")
        .map_err(|e| format!("写入 EPUB mimetype 内容失败：{e}"))?;

    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // 2. META-INF/container.xml
    let container_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"#;
    writer
        .start_file("META-INF/container.xml", deflated)
        .map_err(|e| format!("写入 container.xml 失败：{e}"))?;
    writer
        .write_all(container_xml.as_bytes())
        .map_err(|e| format!("写入 container.xml 内容失败：{e}"))?;

    // 3. OEBPS/style.css（温润编辑部阅读排版样式）
    let style_css = r#"body {
  font-family: "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif;
  line-height: 1.82;
  color: #26231F;
  background-color: #FAF8F3;
  margin: 1.4em 1.2em;
}
h1, h2, h3 {
  font-weight: 600;
  color: #1F4536;
  line-height: 1.4;
  margin-top: 1.2em;
  margin-bottom: 0.7em;
}
.meta-note {
  font-size: 0.88em;
  color: #6B655D;
  border-left: 3px solid #B07B32;
  padding-left: 0.8em;
  margin: 0.8em 0 1.4em 0;
}
p {
  text-indent: 2em;
  margin: 0.65em 0;
}
blockquote {
  margin: 1em 0;
  padding: 0.5em 0.9em;
  border-left: 3px solid #2F5D4B;
  background-color: #F2EFE7;
  color: #3D3831;
}
blockquote p {
  text-indent: 0;
}
hr {
  border: none;
  border-top: 1px solid #D8D0C2;
  margin: 1.4em 0;
}
nav ol {
  padding-left: 1.4em;
}
nav li {
  margin: 0.45em 0;
}
"#;
    writer
        .start_file("OEBPS/style.css", deflated)
        .map_err(|e| format!("写入 style.css 失败：{e}"))?;
    writer
        .write_all(style_css.as_bytes())
        .map_err(|e| format!("写入 style.css 内容失败：{e}"))?;

    // 4. 逐章 XHTML
    let mut manifest_items = String::new();
    let mut spine_items = String::new();
    let mut nav_items = String::new();
    let mut ncx_points = String::new();

    for (idx, (ch, body)) in chapters.iter().enumerate() {
        let num = idx + 1;
        let file_name = format!("chapter_{num:03}.xhtml");
        let item_id = format!("chap_{num:03}");
        let escaped_title = xml_escape(&ch.title);

        let mut meta_note = String::new();
        if idx == 0 {
            let mut notes = vec![format!("范围：{}", xml_escape(scope_label))];
            if let Some(p) = branch_premise {
                notes.push(format!("前提：{}", xml_escape(p)));
            }
            if !author_note.trim().is_empty() {
                notes.push(format!("作者注：{}", xml_escape(author_note.trim())));
            }
            meta_note = format!("  <div class=\"meta-note\">{}</div>\n", notes.join(" · "));
        } else if let Some(t) = ch.anchor.anchor_time.as_deref().filter(|s| !s.is_empty()) {
            meta_note = format!(
                "  <div class=\"meta-note\">时间锚点：{}</div>\n",
                xml_escape(t)
            );
        }

        let xhtml_body = markdown_to_xhtml_body(body);
        let chapter_xhtml = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh" lang="zh">
<head>
  <meta charset="UTF-8"/>
  <title>{escaped_title}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1>{escaped_title}</h1>
{meta_note}{xhtml_body}</body>
</html>
"#
        );

        writer
            .start_file(format!("OEBPS/{file_name}"), deflated)
            .map_err(|e| format!("写入章节 {file_name} 失败：{e}"))?;
        writer
            .write_all(chapter_xhtml.as_bytes())
            .map_err(|e| format!("写入章节 {file_name} 内容失败：{e}"))?;

        manifest_items.push_str(&format!(
            "    <item id=\"{item_id}\" href=\"{file_name}\" media-type=\"application/xhtml+xml\"/>\n"
        ));
        spine_items.push_str(&format!("    <itemref idref=\"{item_id}\"/>\n"));
        nav_items.push_str(&format!(
            "      <li><a href=\"{file_name}\">{escaped_title}</a></li>\n"
        ));
        ncx_points.push_str(&format!(
            "    <navPoint id=\"navPoint-{num}\" playOrder=\"{num}\">\n      <navLabel><text>{escaped_title}</text></navLabel>\n      <content src=\"{file_name}\"/>\n    </navPoint>\n"
        ));
    }

    // 5. OEBPS/nav.xhtml (EPUB 3 Navigation Document)
    let escaped_book_title = xml_escape(book_title);
    let nav_xhtml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh" lang="zh">
<head>
  <meta charset="UTF-8"/>
  <title>{escaped_book_title} · 目录</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>
{nav_items}    </ol>
  </nav>
</body>
</html>
"#
    );
    writer
        .start_file("OEBPS/nav.xhtml", deflated)
        .map_err(|e| format!("写入 nav.xhtml 失败：{e}"))?;
    writer
        .write_all(nav_xhtml.as_bytes())
        .map_err(|e| format!("写入 nav.xhtml 内容失败：{e}"))?;

    // 6. OEBPS/toc.ncx (EPUB 2 兼容目录)
    let book_uid = format!("urn:yggdrasill:novel:{}", xml_escape(world_id));
    let toc_ncx = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="{book_uid}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>{escaped_book_title}</text></docTitle>
  <navMap>
{ncx_points}  </navMap>
</ncx>
"#
    );
    writer
        .start_file("OEBPS/toc.ncx", deflated)
        .map_err(|e| format!("写入 toc.ncx 失败：{e}"))?;
    writer
        .write_all(toc_ncx.as_bytes())
        .map_err(|e| format!("写入 toc.ncx 内容失败：{e}"))?;

    // 7. OEBPS/content.opf
    let modified = now_iso_utc();
    let content_opf = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">{book_uid}</dc:identifier>
    <dc:title>{escaped_book_title}</dc:title>
    <dc:language>zh</dc:language>
    <dc:creator>Yggdrasill NovelWriter</dc:creator>
    <meta property="dcterms:modified">{modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
{manifest_items}  </manifest>
  <spine toc="ncx">
{spine_items}  </spine>
</package>
"#
    );
    writer
        .start_file("OEBPS/content.opf", deflated)
        .map_err(|e| format!("写入 content.opf 失败：{e}"))?;
    writer
        .write_all(content_opf.as_bytes())
        .map_err(|e| format!("写入 content.opf 内容失败：{e}"))?;

    writer
        .finish()
        .map_err(|e| format!("封包 EPUB 文件失败：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod unit_tests {
    use super::sanitize_export_filename;

    #[test]
    fn test_sanitize_export_filename_illegal_path_and_control_chars() {
        assert_eq!(
            sanitize_export_filename("a/b\\c:d*e?f\"g<h>i", "fallback"),
            "a_b_c_d_e_f_g_h_i"
        );
        assert_eq!(
            sanitize_export_filename("章节\0标题\n第二行\t内容", "fallback"),
            "章节_标题_第二行_内容"
        );
        assert_eq!(
            sanitize_export_filename("../../../etc/passwd", "fallback"),
            "etc_passwd"
        );
    }

    #[test]
    fn test_sanitize_export_filename_whitespace_and_fallback() {
        assert_eq!(sanitize_export_filename("   ", "novel"), "novel");
        assert_eq!(sanitize_export_filename("...___---", "novel"), "novel");
        assert_eq!(
            sanitize_export_filename("  三国   演义  ", "novel"),
            "三国 演义"
        );
        assert_eq!(sanitize_export_filename("", "default_book"), "default_book");
    }

    #[test]
    fn test_sanitize_export_filename_cjk_emoji_and_truncation() {
        assert_eq!(
            sanitize_export_filename("桃园结义🌳✨：第1回", "fallback"),
            "桃园结义🌳✨：第1回"
        );
        let long_cjk = "桃园结义🌳".repeat(30);
        let sanitized = sanitize_export_filename(&long_cjk, "fallback");
        assert!(sanitized.chars().count() <= 80);
        assert!(sanitized.starts_with("桃园结义🌳"));
    }
}
