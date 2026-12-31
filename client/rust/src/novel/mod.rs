use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::engine;
use crate::storage::{
    engine_files_subset, generate_id, local_binding_root, novel_dir_for_world,
    novel_worldbook_root, now_iso_utc, read_save_data, read_world_files_dir, read_world_meta,
    sync_engine_files_to_disk, update_meta_from_save, validate_rel_path, validate_safe_id,
    world_dir, write_save_data, write_world_meta, SaveData,
};
use crate::workspace::{atomic_write_contained, resolve_managed_target, schema};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NovelAnchor {
    pub worldline_id: Option<String>,
    pub anchor_time: Option<String>,
    pub anchor_event_id: Option<String>,
    pub pov_group_id: Option<String>,
    pub target_event_id: Option<String>,
    #[serde(default)]
    pub scene_outline: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub present: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub narrative_order: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelChapterMeta {
    pub id: String,
    #[serde(default)]
    pub file_path: String,
    pub title: String,
    pub branch_id: String,
    #[serde(default)]
    pub volume_title: String,
    pub order: u32,
    pub status: String,
    #[serde(default)]
    pub accounted: bool,
    #[serde(default)]
    pub is_multi_scene: bool,
    #[serde(default)]
    pub anchor: NovelAnchor,
    pub source_save_id: Option<String>,
    pub source_from_floor: Option<u32>,
    pub source_to_floor: Option<u32>,
    pub word_count: u32,
    pub updated_at: String,
}

fn default_follow_project() -> String {
    "跟随作品默认".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NovelManifest {
    pub book_title: String,
    #[serde(default)]
    pub author_note: String,
    #[serde(default)]
    pub default_style: String,
    #[serde(default = "default_follow_project")]
    pub text_norms: String,
    #[serde(default = "default_follow_project")]
    pub style_preset: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effective_norms: Option<Value>,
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
    #[serde(default = "default_follow_project")]
    pub text_norms: String,
    #[serde(default = "default_follow_project")]
    pub style_preset: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effective_norms: Option<Value>,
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

// ---------- 旧版 manifest.json / branches.json 平滑迁移反序列化结构 ----------

#[derive(Debug, Deserialize)]
struct LegacyNovelManifest {
    #[serde(default)]
    book_title: String,
    #[serde(default)]
    author_note: String,
    #[serde(default)]
    default_style: String,
    #[serde(default)]
    chapters: Vec<LegacyNovelChapterMeta>,
}

#[derive(Debug, Deserialize)]
struct LegacyNovelChapterMeta {
    id: String,
    title: String,
    #[serde(default = "default_main_branch")]
    branch_id: String,
    #[serde(default)]
    order: u32,
    #[serde(default)]
    status: String,
    #[serde(default)]
    anchor: NovelAnchor,
    source_save_id: Option<String>,
    source_from_floor: Option<u32>,
    source_to_floor: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct LegacyNovelBranch {
    id: String,
    title: String,
    base_worldline_id: Option<String>,
    base_anchor_time: Option<String>,
    base_anchor_event_id: Option<String>,
    #[serde(default)]
    premise: String,
    #[serde(default)]
    history_choices: BTreeMap<String, String>,
}

fn default_main_branch() -> String {
    "main".to_string()
}

#[derive(Clone, Copy)]
struct NovelLayout {
    dir_name: &'static str,
    is_en: bool,
    book_file: &'static str,
    chapters_dir: &'static str,
    branches_dir: &'static str,
    branch_meta_file: &'static str,
    chapter_meta_file: &'static str,
}

impl NovelLayout {
    fn for_world(wdir: &Path) -> Self {
        let root = novel_root(wdir);
        let is_zh = root.file_name().and_then(|s| s.to_str()) == Some(schema::DIR_NOVEL_ZH);
        if is_zh {
            Self {
                dir_name: schema::DIR_NOVEL_ZH,
                is_en: false,
                book_file: "书目.yaml",
                chapters_dir: "正文",
                branches_dir: "番外",
                branch_meta_file: "支线.yaml",
                chapter_meta_file: "章节.yaml",
            }
        } else {
            Self {
                dir_name: schema::DIR_NOVEL_EN,
                is_en: true,
                book_file: "book.yaml",
                chapters_dir: "chapters",
                branches_dir: "branches",
                branch_meta_file: "branch.yaml",
                chapter_meta_file: "chapter.yaml",
            }
        }
    }
}

fn novel_root(wdir: &Path) -> PathBuf {
    novel_dir_for_world(wdir)
}

fn book_meta_path(wdir: &Path) -> PathBuf {
    let layout = NovelLayout::for_world(wdir);
    novel_root(wdir).join(layout.book_file)
}

fn main_dir(wdir: &Path) -> PathBuf {
    let root = novel_root(wdir);
    let layout = NovelLayout::for_world(wdir);
    let preferred = root.join(layout.chapters_dir);
    if preferred.is_dir() {
        return preferred;
    }
    let has_book_yaml = root.join("book.yaml").is_file() || root.join("书目.yaml").is_file();
    let is_legacy_manifest =
        !layout.is_en && root.join("manifest.json").is_file() && !has_book_yaml;
    if !is_legacy_manifest {
        let alt = root.join(if layout.is_en { "正文" } else { "chapters" });
        if alt.is_dir() {
            return alt;
        }
    }
    preferred
}

fn branches_dir(wdir: &Path) -> PathBuf {
    let root = novel_root(wdir);
    let layout = NovelLayout::for_world(wdir);
    let preferred = root.join(layout.branches_dir);
    if preferred.is_dir() {
        return preferred;
    }
    let alt = root.join(if layout.is_en { "番外" } else { "branches" });
    if alt.is_dir() {
        alt
    } else {
        preferred
    }
}

fn validate_branch_id(branch_id: &str) -> Result<String, String> {
    let trimmed = branch_id.trim();
    validate_safe_id(trimmed)?;
    if trimmed.contains(':') || trimmed == "main" || trimmed.starts_with('.') {
        return Err(format!("非法支线标识符：{branch_id}"));
    }
    Ok(trimmed.to_string())
}

fn branch_dir(wdir: &Path, branch_id: &str) -> Result<PathBuf, String> {
    let safe = validate_branch_id(branch_id)?;
    Ok(branches_dir(wdir).join(safe))
}

fn branch_meta_path(bdir: &Path, layout: &NovelLayout) -> PathBuf {
    let preferred = bdir.join(layout.branch_meta_file);
    if preferred.is_file() {
        return preferred;
    }
    let alt = bdir.join(if layout.is_en {
        "支线.yaml"
    } else {
        "branch.yaml"
    });
    if alt.is_file() {
        alt
    } else {
        preferred
    }
}

fn normalize_chapter_rel_path(chapter_id: &str) -> Result<String, String> {
    let trimmed = chapter_id.trim().replace('\\', "/");
    let stripped = schema::strip_slot_prefix(&trimmed, schema::DIR_NOVEL_EN, schema::DIR_NOVEL_ZH)
        .unwrap_or(&trimmed)
        .trim_start_matches('/');
    validate_rel_path(stripped)
}

pub fn normalize_chapter_status(raw: &str) -> String {
    match raw.trim() {
        "polishing" | "润色" => "polishing".to_string(),
        "final" | "定稿" => "final".to_string(),
        _ => "draft".to_string(),
    }
}

fn status_to_zh(raw: &str) -> &'static str {
    match raw.trim() {
        "polishing" | "润色" => "润色",
        "final" | "定稿" => "定稿",
        _ => "草稿",
    }
}

pub fn sanitize_export_filename(raw: &str, fallback: &str) -> String {
    let mut cleaned = String::new();
    let mut prev_space = false;
    for ch in raw.chars() {
        if ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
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
    let resolved = if final_str.is_empty() {
        fallback.to_string()
    } else {
        final_str.to_string()
    };
    if crate::workspace::is_windows_reserved_device_name(&resolved) {
        format!("_{resolved}")
    } else {
        resolved
    }
}

fn sanitize_chapter_segment(title: &str) -> String {
    let seg = sanitize_export_filename(title, "未命名");
    let short: String = seg.chars().take(48).collect();
    let trimmed =
        short.trim_matches(|c: char| c.is_whitespace() || c == '.' || c == '_' || c == '-');
    if trimmed.is_empty() {
        "未命名".to_string()
    } else {
        trimmed.to_string()
    }
}

fn sanitize_branch_dir_id(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else if (ch == ':' || ch.is_whitespace()) && !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches(|c: char| c == '-' || c == '_' || c == '.');
    if trimmed.is_empty() || trimmed == "main" {
        generate_id("br")
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn next_numbered_prefix(dir: &Path) -> u32 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 1;
    };
    let mut max_num = 0u32;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let digits: String = name.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() {
            continue;
        }
        let rest = &name[digits.len()..];
        if rest.starts_with(['-', '_', '.', ' ']) {
            if let Ok(n) = digits.parse::<u32>() {
                if n > max_num {
                    max_num = n;
                }
            }
        }
    }
    max_num + 1
}

fn unique_chapter_filename(dir: &Path, order: u32, title: &str) -> String {
    let base = sanitize_chapter_segment(title);
    let candidate = format!("{order:03}-{base}.md");
    if !dir.join(&candidate).exists() {
        return candidate;
    }
    for suffix in 2u32..1000 {
        let next = format!("{order:03}-{base}-{suffix}.md");
        if !dir.join(&next).exists() {
            return next;
        }
    }
    format!("{order:03}-{}.md", generate_id("ch"))
}

fn file_mtime_iso(path: &Path) -> String {
    let Ok(meta) = fs::metadata(path) else {
        return now_iso_utc();
    };
    let Ok(modified) = meta.modified() else {
        return now_iso_utc();
    };
    let Ok(dur) = modified.duration_since(UNIX_EPOCH) else {
        return now_iso_utc();
    };
    let secs = dur.as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

/// 统计标准 `小说/` 目录中的章节数（兼容旧版 `manifest.json` 未迁移前的回退）。
pub fn count_chapters_in_novel_dir(novel_dir: &Path) -> u32 {
    if !novel_dir.is_dir() {
        return 0;
    }

    fn is_volume_dir_name(name: &str) -> bool {
        let lower = name.to_ascii_lowercase();
        if lower.starts_with("vol") {
            return true;
        }
        let has_num_prefix = {
            let d: String = name.chars().take_while(|c| c.is_ascii_digit()).collect();
            !d.is_empty() && name[d.len()..].starts_with(['-', '_', '.', ' '])
        };
        if has_num_prefix {
            return false;
        }
        name.chars().any(|c| matches!(c, '卷' | '部' | '篇' | '幕'))
    }

    fn count_chapter_container(dir: &Path) -> u32 {
        let Ok(entries) = fs::read_dir(dir) else {
            return 0;
        };
        let mut count = 0u32;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_file() && name.to_ascii_lowercase().ends_with(".md") {
                count += 1;
            } else if meta.is_dir() {
                let has_scene_or_meta = fs::read_dir(&path)
                    .ok()
                    .map(|it| {
                        it.flatten().any(|sub| {
                            let sn = sub.file_name().to_string_lossy().to_string();
                            !sn.starts_with('.')
                                && (sn == "章节.yaml"
                                    || sn == "chapter.yaml"
                                    || sn.to_ascii_lowercase().ends_with(".md"))
                        })
                    })
                    .unwrap_or(false);
                if has_scene_or_meta {
                    count += 1;
                }
            }
        }
        count
    }

    let has_book_yaml =
        novel_dir.join("书目.yaml").is_file() || novel_dir.join("book.yaml").is_file();
    let is_legacy_manifest_layout = novel_dir.join("manifest.json").is_file() && !has_book_yaml;
    if is_legacy_manifest_layout {
        let legacy = novel_dir.join("manifest.json");
        let Ok(raw) = fs::read_to_string(&legacy) else {
            return 0;
        };
        let Ok(val) = serde_json::from_str::<Value>(&raw) else {
            return 0;
        };
        return val
            .get("chapters")
            .and_then(Value::as_array)
            .map(|arr| arr.len() as u32)
            .unwrap_or(0);
    }

    let mut total = 0u32;
    for main_name in ["chapters", "正文"] {
        let main = novel_dir.join(main_name);
        if main.is_dir() {
            if let Ok(entries) = fs::read_dir(&main) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') {
                        continue;
                    }
                    let path = entry.path();
                    let Ok(meta) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if meta.file_type().is_symlink() {
                        continue;
                    }
                    if meta.is_file() && name.to_ascii_lowercase().ends_with(".md") {
                        total += 1;
                    } else if meta.is_dir() {
                        let has_chapter_yaml =
                            path.join("章节.yaml").is_file() || path.join("chapter.yaml").is_file();
                        let has_vol_yaml =
                            path.join("卷.yaml").is_file() || path.join("volume.yaml").is_file();
                        let has_child_dir = fs::read_dir(&path)
                            .ok()
                            .map(|it| {
                                it.flatten().any(|sub| {
                                    !sub.file_name().to_string_lossy().starts_with('.')
                                        && fs::symlink_metadata(sub.path())
                                            .map(|m| !m.file_type().is_symlink() && m.is_dir())
                                            .unwrap_or(false)
                                })
                            })
                            .unwrap_or(false);
                        let is_volume = !has_chapter_yaml
                            && (has_vol_yaml || has_child_dir || is_volume_dir_name(&name));
                        if is_volume {
                            total += count_chapter_container(&path);
                        } else {
                            let has_scene_or_meta = has_chapter_yaml
                                || fs::read_dir(&path)
                                    .ok()
                                    .map(|it| {
                                        it.flatten().any(|sub| {
                                            let sn = sub.file_name().to_string_lossy().to_string();
                                            !sn.starts_with('.')
                                                && sn.to_ascii_lowercase().ends_with(".md")
                                        })
                                    })
                                    .unwrap_or(false);
                            if has_scene_or_meta {
                                total += 1;
                            }
                        }
                    }
                }
            }
        }
    }

    for br_name in ["branches", "番外", "storylines", "剧情线"] {
        let branches = novel_dir.join(br_name);
        if branches.is_dir() {
            if let Ok(entries) = fs::read_dir(&branches) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') {
                        continue;
                    }
                    let path = entry.path();
                    let Ok(meta) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if !meta.file_type().is_symlink() && meta.is_dir() {
                        total += count_chapter_container(&path);
                    }
                }
            }
        }
    }

    if total > 0 || novel_dir.join("书目.yaml").is_file() || novel_dir.join("book.yaml").is_file()
    {
        return total;
    }

    // 尚未迁移的旧版目录回退读取 manifest.json
    let legacy = novel_dir.join("manifest.json");
    let Ok(raw) = fs::read_to_string(&legacy) else {
        return 0;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return 0;
    };
    val.get("chapters")
        .and_then(Value::as_array)
        .map(|arr| arr.len() as u32)
        .unwrap_or(0)
}

fn resolve_novel_target(wdir: &Path, norm_rel: &str) -> Result<PathBuf, String> {
    let root = novel_root(wdir);
    if !root.exists() {
        return Err(format!("章节不存在：{norm_rel}"));
    }
    let canonical_root = fs::canonicalize(&root).map_err(|e| format!("无法规范化写作目录：{e}"))?;
    crate::workspace::resolve_contained_target(&canonical_root, norm_rel)
}

fn write_yaml_file(path: &Path, value: &Value) -> Result<(), String> {
    let yaml_text = engine::novel_stringify_yaml_core(value.to_string())?;
    let out = if yaml_text.ends_with('\n') {
        yaml_text
    } else {
        format!("{yaml_text}\n")
    };
    crate::workspace::atomic_write_path_with_mode(path, out.as_bytes(), false)
        .map_err(|e| format!("写入 YAML 文件失败：{e}"))
}

fn write_markdown_file(path: &Path, frontmatter: &Value, body: &str) -> Result<(), String> {
    let md_text = engine::novel_stringify_markdown_core(frontmatter.to_string(), body.to_string())?;
    crate::workspace::atomic_write_path_with_mode(path, md_text.as_bytes(), false)
        .map_err(|e| format!("写入章节文件失败：{e}"))
}

#[allow(clippy::too_many_arguments)]
fn build_chapter_frontmatter_for_layout(
    layout: &NovelLayout,
    title: &str,
    status: &str,
    anchor: &NovelAnchor,
    source_save_id: Option<&str>,
    source_from_floor: Option<u32>,
    source_to_floor: Option<u32>,
    accounted: bool,
) -> Value {
    if !layout.is_en {
        return build_chapter_frontmatter(
            title,
            status,
            anchor,
            source_save_id,
            source_from_floor,
            source_to_floor,
            accounted,
        );
    }
    let mut map = Map::new();
    map.insert("title".to_string(), Value::String(title.to_string()));
    map.insert(
        "status".to_string(),
        Value::String(normalize_chapter_status(status)),
    );
    if !anchor.scene_outline.trim().is_empty() {
        map.insert(
            "synopsis".to_string(),
            Value::String(anchor.scene_outline.trim().to_string()),
        );
    }
    if let Some(t) = anchor
        .anchor_time
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("time".to_string(), Value::String(t.to_string()));
    }
    if let Some(wl) = anchor
        .worldline_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("worldline".to_string(), Value::String(wl.to_string()));
    }
    if let Some(loc) = anchor
        .location
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("location".to_string(), Value::String(loc.to_string()));
    }
    if let Some(sc) = anchor
        .scene
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("scene".to_string(), Value::String(sc.to_string()));
    }
    if let Some(pov) = anchor
        .pov_group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("pov".to_string(), Value::String(pov.to_string()));
    }
    if !anchor.present.is_empty() {
        map.insert(
            "cast".to_string(),
            Value::Array(
                anchor
                    .present
                    .iter()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| Value::String(s.trim().to_string()))
                    .collect(),
            ),
        );
    }
    if let Some(ev) = anchor
        .anchor_event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("anchor_event".to_string(), Value::String(ev.to_string()));
    }
    if let Some(ev) = anchor
        .target_event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("target_event".to_string(), Value::String(ev.to_string()));
    }
    if let Some(order) = anchor
        .narrative_order
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert(
            "narrative_order".to_string(),
            Value::String(order.to_string()),
        );
    }
    if let Some(save_id) = source_save_id.map(str::trim).filter(|s| !s.is_empty()) {
        let mut src = Map::new();
        src.insert("save_id".to_string(), Value::String(save_id.to_string()));
        if let (Some(f), Some(t)) = (source_from_floor, source_to_floor) {
            src.insert("floors".to_string(), json!([f, t]));
        }
        map.insert("source_save".to_string(), Value::Object(src));
    }
    map.insert("synced".to_string(), Value::Bool(accounted));
    Value::Object(map)
}

fn build_chapter_frontmatter(
    title: &str,
    status: &str,
    anchor: &NovelAnchor,
    source_save_id: Option<&str>,
    source_from_floor: Option<u32>,
    source_to_floor: Option<u32>,
    accounted: bool,
) -> Value {
    let mut map = Map::new();
    map.insert("标题".to_string(), Value::String(title.to_string()));
    map.insert(
        "状态".to_string(),
        Value::String(status_to_zh(status).to_string()),
    );
    if !anchor.scene_outline.trim().is_empty() {
        map.insert(
            "梗概".to_string(),
            Value::String(anchor.scene_outline.trim().to_string()),
        );
    }
    if let Some(t) = anchor
        .anchor_time
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("时间".to_string(), Value::String(t.to_string()));
    }
    if let Some(wl) = anchor
        .worldline_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("世界线".to_string(), Value::String(wl.to_string()));
    }
    if let Some(loc) = anchor
        .location
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("地点".to_string(), Value::String(loc.to_string()));
    }
    if let Some(sc) = anchor
        .scene
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("场景".to_string(), Value::String(sc.to_string()));
    }
    if let Some(pov) = anchor
        .pov_group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("视角".to_string(), Value::String(pov.to_string()));
    }
    if !anchor.present.is_empty() {
        map.insert(
            "出场".to_string(),
            Value::Array(
                anchor
                    .present
                    .iter()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| Value::String(s.trim().to_string()))
                    .collect(),
            ),
        );
    }
    if let Some(ev) = anchor
        .anchor_event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("锚点事件".to_string(), Value::String(ev.to_string()));
    }
    if let Some(ev) = anchor
        .target_event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("目标事件".to_string(), Value::String(ev.to_string()));
    }
    if let Some(order) = anchor
        .narrative_order
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        map.insert("叙事顺序".to_string(), Value::String(order.to_string()));
    }
    if let Some(save_id) = source_save_id.map(str::trim).filter(|s| !s.is_empty()) {
        let mut src = Map::new();
        src.insert("存档ID".to_string(), Value::String(save_id.to_string()));
        if let (Some(f), Some(t)) = (source_from_floor, source_to_floor) {
            src.insert("楼层".to_string(), json!([f, t]));
        }
        map.insert("来源存档".to_string(), Value::Object(src));
    }
    map.insert("已记账".to_string(), Value::Bool(accounted));
    Value::Object(map)
}

/// 若检测到旧版 `manifest.json` / `branches.json` / `chapters/*.md` 且尚无标准 `小说/` 目录，
/// 自动一次性无损迁移为标准 YAML Frontmatter `.md` 与 `书目.yaml` / `番外/<ID>/支线.yaml`。
fn ensure_standard_novel_layout(wdir: &Path, fallback_title: &str) -> Result<(), String> {
    let root = novel_root(wdir);
    let legacy_manifest_path = root.join("manifest.json");
    let legacy_branches_path = root.join("branches.json");
    let legacy_chapters_dir = root.join("chapters");

    if !legacy_manifest_path.is_file() && !legacy_branches_path.is_file() {
        return Ok(());
    }
    if book_meta_path(wdir).is_file() {
        return Ok(());
    }
    if main_dir(wdir).is_dir() && !legacy_manifest_path.is_file() {
        // 标准正文已存在时不再触发迁移
        let has_standard_md = fs::read_dir(main_dir(wdir))
            .ok()
            .map(|it| {
                it.flatten()
                    .any(|e| !e.file_name().to_string_lossy().starts_with('.'))
            })
            .unwrap_or(false);
        if has_standard_md {
            return Ok(());
        }
    }

    let legacy_manifest: LegacyNovelManifest = if legacy_manifest_path.is_file() {
        let raw = fs::read_to_string(&legacy_manifest_path)
            .map_err(|e| format!("读取旧版小说 manifest.json 失败：{e}"))?;
        serde_json::from_str(&raw).map_err(|e| format!("解析旧版 manifest.json 失败：{e}"))?
    } else {
        LegacyNovelManifest {
            book_title: fallback_title.to_string(),
            author_note: String::new(),
            default_style: String::new(),
            chapters: Vec::new(),
        }
    };

    let legacy_branches: Vec<LegacyNovelBranch> = if legacy_branches_path.is_file() {
        let raw = fs::read_to_string(&legacy_branches_path)
            .map_err(|e| format!("读取旧版 branches.json 失败：{e}"))?;
        serde_json::from_str(&raw).map_err(|e| format!("解析旧版 branches.json 失败：{e}"))?
    } else {
        Vec::new()
    };

    let layout = NovelLayout::for_world(wdir);
    let target_main_dir = root.join(layout.chapters_dir);
    let target_branches_dir = root.join(layout.branches_dir);
    fs::create_dir_all(&target_main_dir).map_err(|e| format!("创建标准正文目录失败：{e}"))?;

    // 1. 迁移支线并记录旧 ID -> 新安全目录 ID 映射
    let mut branch_id_map: HashMap<String, String> = HashMap::new();
    let mut used_ids: Vec<String> = Vec::new();
    for br in &legacy_branches {
        let mut candidate = sanitize_branch_dir_id(&br.id);
        let mut suffix = 2u32;
        while used_ids.contains(&candidate) {
            candidate = format!("{}-{suffix}", sanitize_branch_dir_id(&br.id));
            suffix += 1;
        }
        used_ids.push(candidate.clone());
        branch_id_map.insert(br.id.clone(), candidate.clone());

        let mut meta = Map::new();
        meta.insert("标题".to_string(), Value::String(br.title.clone()));
        meta.insert("简介".to_string(), Value::String(br.premise.clone()));
        if let Some(wl) = br
            .base_worldline_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            meta.insert("基准世界线".to_string(), Value::String(wl.to_string()));
        }
        if let Some(t) = br
            .base_anchor_time
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            meta.insert("基准时间".to_string(), Value::String(t.to_string()));
        }
        if let Some(ev) = br
            .base_anchor_event_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            meta.insert("锚点事件".to_string(), Value::String(ev.to_string()));
        }
        if !br.history_choices.is_empty() {
            let choices: Map<String, Value> = br
                .history_choices
                .iter()
                .map(|(k, v)| (k.clone(), Value::String(v.clone())))
                .collect();
            meta.insert("历史选择".to_string(), Value::Object(choices));
        }
        let bdir = target_branches_dir.join(&candidate);
        write_yaml_file(&bdir.join("支线.yaml"), &Value::Object(meta))?;
    }

    // 2. 迁移所有章节至标准 YAML Frontmatter .md
    let mut by_branch: BTreeMap<String, Vec<&LegacyNovelChapterMeta>> = BTreeMap::new();
    for ch in &legacy_manifest.chapters {
        by_branch.entry(ch.branch_id.clone()).or_default().push(ch);
    }

    for (orig_branch, mut chaps) in by_branch {
        chaps.sort_by(|a, b| a.order.cmp(&b.order).then(a.id.cmp(&b.id)));
        let target_dir = if orig_branch == "main" {
            target_main_dir.clone()
        } else {
            let mapped = branch_id_map
                .get(&orig_branch)
                .cloned()
                .unwrap_or_else(|| sanitize_branch_dir_id(&orig_branch));
            target_branches_dir.join(mapped)
        };
        fs::create_dir_all(&target_dir).map_err(|e| format!("创建迁移目标目录失败：{e}"))?;

        for (idx, ch) in chaps.iter().enumerate() {
            let order = (idx + 1) as u32;
            let body = if validate_safe_id(&ch.id).is_ok() {
                fs::read_to_string(legacy_chapters_dir.join(format!("{}.md", ch.id)))
                    .unwrap_or_default()
            } else {
                String::new()
            };
            let fm = build_chapter_frontmatter(
                &ch.title,
                &ch.status,
                &ch.anchor,
                ch.source_save_id.as_deref(),
                ch.source_from_floor,
                ch.source_to_floor,
                false,
            );
            let file_name = unique_chapter_filename(&target_dir, order, &ch.title);
            write_markdown_file(&target_dir.join(file_name), &fm, &body)?;
        }
    }

    // 3. 写入标准 书目.yaml
    let resolved_title = if legacy_manifest.book_title.trim().is_empty() {
        fallback_title.to_string()
    } else {
        legacy_manifest.book_title.trim().to_string()
    };
    let mut book = Map::new();
    book.insert("书名".to_string(), Value::String(resolved_title));
    book.insert("作者".to_string(), Value::String(String::new()));
    book.insert(
        "简介".to_string(),
        Value::String(legacy_manifest.author_note.trim().to_string()),
    );
    if !legacy_manifest.default_style.trim().is_empty() {
        book.insert(
            "默认文风".to_string(),
            Value::String(legacy_manifest.default_style.trim().to_string()),
        );
    }
    book.insert(
        "导出".to_string(),
        json!({"格式": ["md", "txt", "epub"], "语言": "zh-CN"}),
    );
    write_yaml_file(&book_meta_path(wdir), &Value::Object(book))?;

    // 4. 清理旧版文件避免双份冲突
    if legacy_manifest_path.is_file() {
        let _ = fs::remove_file(&legacy_manifest_path);
    }
    if legacy_branches_path.is_file() {
        let _ = fs::remove_file(&legacy_branches_path);
    }
    if legacy_chapters_dir.is_dir() {
        let _ = fs::remove_dir_all(&legacy_chapters_dir);
    }

    sync_meta_chapter_count(wdir);
    Ok(())
}

fn sync_meta_chapter_count(wdir: &Path) {
    if let Ok(mut meta) = read_world_meta(wdir) {
        meta.novel_chapter_count = count_chapters_in_novel_dir(&novel_root(wdir));
        meta.updated_at = now_iso_utc();
        let _ = write_world_meta(wdir, &meta);
    }
}

fn read_novel_files_map(wdir: &Path) -> Result<BTreeMap<String, String>, String> {
    let root = novel_root(wdir);
    if !root.is_dir() {
        return Ok(BTreeMap::new());
    }
    let layout = NovelLayout::for_world(wdir);
    let raw = read_world_files_dir(&root)?;
    let mut out = BTreeMap::new();
    for (rel, content) in raw {
        if rel.starts_with("导出/") || rel.starts_with("exports/") || rel.starts_with("export/") {
            continue;
        }
        out.insert(format!("{}/{rel}", layout.dir_name), content);
    }
    Ok(out)
}

fn read_combined_project_files(wdir: &Path) -> Result<BTreeMap<String, String>, String> {
    let wb_root = novel_worldbook_root(wdir);
    let mut all = engine_files_subset(&read_world_files_dir(&wb_root)?);
    for (k, v) in read_novel_files_map(wdir)? {
        all.insert(k, v);
    }
    Ok(all)
}

fn scan_novel_tree_value(wdir: &Path) -> Result<Value, String> {
    let novel_files = read_novel_files_map(wdir)?;
    let files_json =
        serde_json::to_string(&novel_files).map_err(|e| format!("序列化小说文件映射失败：{e}"))?;
    let raw = engine::novel_scan_tree(files_json)?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 scanNovelTree 返回失败：{e}"))
}

fn opt_str_val(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn first_str_or_list(v: Option<&Value>) -> Option<String> {
    match v {
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .find(|s| !s.is_empty())
            .map(ToString::to_string),
        _ => None,
    }
}

fn string_list_val(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                Vec::new()
            } else {
                vec![t.to_string()]
            }
        }
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect(),
        _ => Vec::new(),
    }
}

fn parse_source_save(fm: &Value) -> (Option<String>, Option<u32>, Option<u32>) {
    match fm.get("来源存档").or_else(|| fm.get("source_save")) {
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                (None, None, None)
            } else {
                (Some(t.to_string()), None, None)
            }
        }
        Some(Value::Object(obj)) => {
            let save_id = opt_str_val(
                obj.get("存档ID")
                    .or_else(|| obj.get("存档"))
                    .or_else(|| obj.get("save_id")),
            );
            let floors = obj
                .get("楼层")
                .or_else(|| obj.get("floors"))
                .and_then(Value::as_array);
            let from = floors
                .and_then(|arr| arr.first())
                .and_then(Value::as_u64)
                .map(|n| n as u32)
                .or_else(|| {
                    obj.get("起始楼层")
                        .and_then(Value::as_u64)
                        .map(|n| n as u32)
                });
            let to = floors
                .and_then(|arr| arr.get(1))
                .and_then(Value::as_u64)
                .map(|n| n as u32)
                .or_else(|| {
                    obj.get("结束楼层")
                        .and_then(Value::as_u64)
                        .map(|n| n as u32)
                });
            (save_id, from, to)
        }
        _ => (None, None, None),
    }
}

fn chapter_meta_from_tree_node(
    wdir: &Path,
    node: &Value,
    branch_id: &str,
    order: u32,
) -> NovelChapterMeta {
    let rel_path = node["path"].as_str().unwrap_or_default().to_string();
    let title = node["title"].as_str().unwrap_or("未命名").to_string();
    let volume_title = node["volume"].as_str().unwrap_or_default().to_string();
    let status = normalize_chapter_status(node["status"].as_str().unwrap_or("草稿"));
    let accounted = node["accounted"].as_bool().unwrap_or(false);
    let is_multi_scene = node["isMultiScene"].as_bool().unwrap_or(false);
    let words = node["words"].as_u64().unwrap_or(0) as u32;
    let fm = node
        .get("effectiveFrontmatter")
        .or_else(|| node.get("frontmatter"))
        .unwrap_or(&Value::Null);

    let layout = NovelLayout::for_world(wdir);
    let anchor = NovelAnchor {
        worldline_id: opt_str_val(fm.get("世界线").or_else(|| fm.get("worldline"))),
        anchor_time: opt_str_val(fm.get("时间").or_else(|| fm.get("time"))),
        anchor_event_id: first_str_or_list(fm.get("锚点事件").or_else(|| fm.get("anchor_event"))),
        pov_group_id: opt_str_val(fm.get("视角").or_else(|| fm.get("pov"))),
        target_event_id: first_str_or_list(fm.get("目标事件").or_else(|| fm.get("target_event"))),
        scene_outline: opt_str_val(fm.get("梗概").or_else(|| fm.get("synopsis")))
            .unwrap_or_default(),
        location: opt_str_val(fm.get("地点").or_else(|| fm.get("location"))),
        scene: opt_str_val(fm.get("场景").or_else(|| fm.get("scene"))),
        present: string_list_val(fm.get("出场").or_else(|| fm.get("cast"))),
        narrative_order: opt_str_val(fm.get("叙事顺序").or_else(|| fm.get("narrative_order"))),
    };
    let (source_save_id, source_from_floor, source_to_floor) = parse_source_save(fm);
    let full_path = crate::workspace::join_rel_path(&novel_root(wdir), &rel_path);

    NovelChapterMeta {
        id: rel_path.clone(),
        file_path: format!("{}/{rel_path}", layout.dir_name),
        title,
        branch_id: branch_id.to_string(),
        volume_title,
        order,
        status,
        accounted,
        is_multi_scene,
        anchor,
        source_save_id,
        source_from_floor,
        source_to_floor,
        word_count: words,
        updated_at: file_mtime_iso(&full_path),
    }
}

fn workspace_from_tree(
    wdir: &Path,
    fallback_title: &str,
    tree: &Value,
) -> (
    NovelManifest,
    Vec<NovelWhatIfBranch>,
    HashMap<String, String>,
) {
    let layout = NovelLayout::for_world(wdir);
    let book = tree.get("book").unwrap_or(&Value::Null);
    let book_title = opt_str_val(book.get("书名").or_else(|| book.get("title")))
        .unwrap_or_else(|| fallback_title.to_string());
    let author_note = opt_str_val(
        book.get("简介")
            .or_else(|| book.get("作者注"))
            .or_else(|| book.get("description")),
    )
    .unwrap_or_default();
    let default_style = opt_str_val(book.get("默认文风").or_else(|| book.get("default_style")))
        .unwrap_or_else(|| "克制流畅的长篇叙事".to_string());
    let text_norms = opt_str_val(book.get("文本规范").or_else(|| book.get("writing_rules")))
        .unwrap_or_else(default_follow_project);
    let style_preset = opt_str_val(book.get("文风预设").or_else(|| book.get("style_preset")))
        .unwrap_or_else(default_follow_project);

    let mut chapters = Vec::new();
    let mut bodies = HashMap::new();

    if let Some(main_list) = tree.get("mainChapters").and_then(Value::as_array) {
        for (idx, node) in main_list.iter().enumerate() {
            let meta = chapter_meta_from_tree_node(wdir, node, "main", (idx + 1) as u32);
            bodies.insert(
                meta.id.clone(),
                node["body"].as_str().unwrap_or_default().to_string(),
            );
            chapters.push(meta);
        }
    }

    let mut branches = Vec::new();
    if let Some(br_list) = tree.get("branches").and_then(Value::as_array) {
        for br in br_list {
            let id = br["id"].as_str().unwrap_or_default().to_string();
            if id.is_empty() {
                continue;
            }
            let title = br["title"].as_str().unwrap_or(&id).to_string();
            let meta = br.get("meta").unwrap_or(&Value::Null);
            let premise = opt_str_val(
                meta.get("前提")
                    .or_else(|| meta.get("简介"))
                    .or_else(|| meta.get("description")),
            )
            .unwrap_or_default();
            let br_text_norms =
                opt_str_val(meta.get("文本规范").or_else(|| meta.get("writing_rules")))
                    .unwrap_or_else(default_follow_project);
            let br_style_preset =
                opt_str_val(meta.get("文风预设").or_else(|| meta.get("style_preset")))
                    .unwrap_or_else(default_follow_project);
            let mut history_choices = BTreeMap::new();
            if let Some(obj) = meta
                .get("历史选择")
                .or_else(|| meta.get("history_choices"))
                .and_then(Value::as_object)
            {
                for (k, v) in obj {
                    if let Some(vs) = v.as_str() {
                        history_choices.insert(k.clone(), vs.to_string());
                    }
                }
            }
            let yaml_path = branch_meta_path(&branches_dir(wdir).join(&id), &layout);
            let ts = file_mtime_iso(&yaml_path);
            branches.push(NovelWhatIfBranch {
                id: id.clone(),
                title,
                base_worldline_id: opt_str_val(
                    meta.get("基准世界线")
                        .or_else(|| meta.get("base_worldline")),
                ),
                base_anchor_time: opt_str_val(
                    meta.get("基准时间").or_else(|| meta.get("base_time")),
                ),
                base_anchor_event_id: first_str_or_list(
                    meta.get("锚点事件").or_else(|| meta.get("anchor_event")),
                ),
                premise,
                text_norms: br_text_norms,
                style_preset: br_style_preset,
                effective_norms: None,
                history_choices,
                created_at: ts.clone(),
                updated_at: ts,
            });

            if let Some(br_chaps) = br.get("chapters").and_then(Value::as_array) {
                for (idx, node) in br_chaps.iter().enumerate() {
                    let ch_meta = chapter_meta_from_tree_node(wdir, node, &id, (idx + 1) as u32);
                    bodies.insert(
                        ch_meta.id.clone(),
                        node["body"].as_str().unwrap_or_default().to_string(),
                    );
                    chapters.push(ch_meta);
                }
            }
        }
    }

    let updated_at = if book_meta_path(wdir).is_file() {
        file_mtime_iso(&book_meta_path(wdir))
    } else {
        now_iso_utc()
    };

    let manifest = NovelManifest {
        book_title,
        author_note,
        default_style,
        text_norms,
        style_preset,
        effective_norms: None,
        chapters,
        updated_at,
    };
    (manifest, branches, bodies)
}

fn resolve_novel_effective_norms(
    tree: &Value,
    branch_id: Option<&str>,
    norms_files: &BTreeMap<String, String>,
    global_norms_files: &BTreeMap<String, String>,
) -> Option<Value> {
    let payload = json!({
        "novelTree": tree,
        "branchId": branch_id,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
    });
    let raw = engine::novel_resolve_norms(payload.to_string()).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    if val.get("ok").and_then(Value::as_bool) == Some(true) {
        Some(val)
    } else {
        None
    }
}

fn build_workspace_payload_with_app(
    app_data_dir: Option<&str>,
    wdir: &Path,
    world_id: &str,
    world_title: &str,
    active_chapter_id: Option<&str>,
) -> Result<String, String> {
    let tree = scan_novel_tree_value(wdir)?;
    let (mut manifest, mut branches, bodies) = workspace_from_tree(wdir, world_title, &tree);

    let norms_files = crate::norms::read_world_norms_files(wdir).unwrap_or_default();
    let global_norms_files = app_data_dir
        .and_then(|dir| crate::norms::read_global_norms_files(dir).ok())
        .unwrap_or_default();
    manifest.effective_norms =
        resolve_novel_effective_norms(&tree, None, &norms_files, &global_norms_files);
    for branch in &mut branches {
        branch.effective_norms = resolve_novel_effective_norms(
            &tree,
            Some(&branch.id),
            &norms_files,
            &global_norms_files,
        );
    }

    let resolved_active = active_chapter_id
        .and_then(|raw| normalize_chapter_rel_path(raw).ok())
        .filter(|id| manifest.chapters.iter().any(|c| c.id == *id))
        .or_else(|| {
            manifest
                .chapters
                .iter()
                .find(|c| c.branch_id == "main")
                .or_else(|| manifest.chapters.first())
                .map(|c| c.id.clone())
        });

    let active_content = resolved_active
        .as_deref()
        .and_then(|cid| bodies.get(cid))
        .cloned()
        .unwrap_or_default();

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

fn ensure_book_yaml_exists(wdir: &Path, fallback_title: &str) -> Result<(), String> {
    let layout = NovelLayout::for_world(wdir);
    let path = book_meta_path(wdir);
    if path.is_file() {
        return Ok(());
    }
    let book = if layout.is_en {
        json!({
            "title": fallback_title,
            "author": "",
            "description": "",
            "default_style": "Restrained, lucid long-form prose",
            "export": {"formats": ["md", "txt", "epub"], "language": "en"}
        })
    } else {
        json!({
            "书名": fallback_title,
            "作者": "",
            "简介": "",
            "默认文风": "克制流畅的长篇叙事",
            "导出": {"格式": ["md", "txt", "epub"], "语言": "zh-CN"}
        })
    };
    write_yaml_file(&path, &book)
}

pub fn load_workspace_json(app_data_dir: &str, world_id: &str) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;
    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
}

fn normalize_novel_binding_value(raw: &str, is_text_norms: bool) -> Result<Option<String>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let lower = trimmed.to_ascii_lowercase();
    if matches!(trimmed, "跟随作品默认") || matches!(lower.as_str(), "inherit" | "follow") {
        return Ok(None);
    }
    if is_text_norms {
        if matches!(trimmed, "关闭") || matches!(lower.as_str(), "off" | "none") {
            return Ok(Some("关闭".to_string()));
        }
        if matches!(trimmed, "内置默认") || lower == "builtin" {
            return Ok(Some("内置默认".to_string()));
        }
    } else if matches!(trimmed, "不限定") || matches!(lower.as_str(), "off" | "none") {
        return Ok(Some("不限定".to_string()));
    }
    let check_raw = engine::norms_validate_preset_name(trimmed.to_string())?;
    let parsed: Value =
        serde_json::from_str(&check_raw).map_err(|e| format!("解析预设名校验结果失败：{e}"))?;
    let valid_name = parsed
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| "非法预设名".to_string())?;
    Ok(Some(valid_name.to_string()))
}

pub fn update_norms_binding(
    app_data_dir: &str,
    world_id: &str,
    branch_id: Option<String>,
    text_norms: Option<String>,
    style_preset: Option<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let layout = NovelLayout::for_world(&wdir);
    let tree = scan_novel_tree_value(&wdir)?;
    let target_branch = branch_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "main");

    let wr_key = if layout.is_en {
        "writing_rules"
    } else {
        "文本规范"
    };
    let sp_key = if layout.is_en {
        "style_preset"
    } else {
        "文风预设"
    };
    let map_val = |v: String, is_text: bool| -> String {
        if !layout.is_en {
            return v;
        }
        match (is_text, v.as_str()) {
            (true, "关闭") => "off".to_string(),
            (true, "内置默认") => "builtin".to_string(),
            (false, "不限定") => "unrestricted".to_string(),
            _ => v,
        }
    };

    if let Some(bid) = target_branch {
        let safe_id = validate_branch_id(bid)?;
        let bdir = branch_dir(&wdir, &safe_id)?;
        if !bdir.is_dir() {
            return Err(format!("故事线不存在：{bid}"));
        }
        let mut bmeta = tree
            .get("branches")
            .and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|b| b["id"].as_str() == Some(&safe_id)))
            .and_then(|b| b.get("meta"))
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();

        if layout.is_en {
            for (zh, en) in [
                ("标题", "title"),
                ("简介", "description"),
                ("前提", "description"),
                ("基准世界线", "base_worldline"),
                ("基准时间", "base_time"),
                ("锚点事件", "anchor_event"),
                ("历史选择", "history_choices"),
                ("文本规范", "writing_rules"),
                ("文风预设", "style_preset"),
                ("排序", "order"),
            ] {
                if let Some(val) = bmeta.remove(zh) {
                    bmeta.entry(en.to_string()).or_insert(val);
                }
            }
        }

        if let Some(raw_tn) = text_norms.as_deref() {
            if layout.is_en {
                bmeta.remove("文本规范");
            }
            match normalize_novel_binding_value(raw_tn, true)? {
                Some(v) => {
                    bmeta.insert(wr_key.to_string(), Value::String(map_val(v, true)));
                }
                None => {
                    bmeta.remove(wr_key);
                }
            }
        }
        if let Some(raw_sp) = style_preset.as_deref() {
            if layout.is_en {
                bmeta.remove("文风预设");
            }
            match normalize_novel_binding_value(raw_sp, false)? {
                Some(v) => {
                    bmeta.insert(sp_key.to_string(), Value::String(map_val(v, false)));
                }
                None => {
                    bmeta.remove(sp_key);
                }
            }
        }
        write_yaml_file(&branch_meta_path(&bdir, &layout), &Value::Object(bmeta))?;
    } else {
        let mut book_obj = tree
            .get("book")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        if let Some(raw_tn) = text_norms.as_deref() {
            if layout.is_en {
                book_obj.remove("文本规范");
            }
            match normalize_novel_binding_value(raw_tn, true)? {
                Some(v) => {
                    book_obj.insert(wr_key.to_string(), Value::String(map_val(v, true)));
                }
                None => {
                    book_obj.remove(wr_key);
                }
            }
        }
        if let Some(raw_sp) = style_preset.as_deref() {
            if layout.is_en {
                book_obj.remove("文风预设");
            }
            match normalize_novel_binding_value(raw_sp, false)? {
                Some(v) => {
                    book_obj.insert(sp_key.to_string(), Value::String(map_val(v, false)));
                }
                None => {
                    book_obj.remove(sp_key);
                }
            }
        }
        if layout.is_en {
            let remap = [
                ("书名", "title"),
                ("作者", "author"),
                ("简介", "description"),
                ("作者注", "description"),
                ("默认文风", "default_style"),
                ("文本规范", "writing_rules"),
                ("文风预设", "style_preset"),
                ("排序", "order"),
            ];
            for (zh, en) in remap {
                if let Some(val) = book_obj.remove(zh) {
                    book_obj.entry(en.to_string()).or_insert(val);
                }
            }
            book_obj.remove("导出");
            book_obj
                .entry("title".to_string())
                .or_insert_with(|| Value::String(meta.title.clone()));
            book_obj
                .entry("export".to_string())
                .or_insert_with(|| json!({"formats": ["md", "txt", "epub"], "language": "en"}));
        } else {
            book_obj
                .entry("书名".to_string())
                .or_insert_with(|| Value::String(meta.title.clone()));
            book_obj
                .entry("导出".to_string())
                .or_insert_with(|| json!({"格式": ["md", "txt", "epub"], "语言": "zh-CN"}));
        }
        write_yaml_file(&book_meta_path(&wdir), &Value::Object(book_obj))?;
    }

    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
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
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let layout = NovelLayout::for_world(&wdir);
    let tree = scan_novel_tree_value(&wdir)?;
    let mut book_obj = tree
        .get("book")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();

    let resolved_title = if book_title.trim().is_empty() {
        opt_str_val(book_obj.get("书名").or_else(|| book_obj.get("title")))
            .unwrap_or_else(|| meta.title.clone())
    } else {
        book_title.trim().to_string()
    };
    if layout.is_en {
        book_obj.remove("书名");
        book_obj.remove("作者");
        book_obj.remove("简介");
        book_obj.remove("作者注");
        book_obj.remove("默认文风");
        book_obj.remove("导出");
        book_obj.insert("title".to_string(), Value::String(resolved_title));
        book_obj
            .entry("author".to_string())
            .or_insert_with(|| Value::String(String::new()));
        book_obj.insert(
            "description".to_string(),
            Value::String(author_note.trim().to_string()),
        );
        if default_style.trim().is_empty() {
            book_obj.remove("default_style");
        } else {
            book_obj.insert(
                "default_style".to_string(),
                Value::String(default_style.trim().to_string()),
            );
        }
        book_obj
            .entry("export".to_string())
            .or_insert_with(|| json!({"formats": ["md", "txt", "epub"], "language": "en"}));
    } else {
        book_obj.insert("书名".to_string(), Value::String(resolved_title));
        book_obj
            .entry("作者".to_string())
            .or_insert_with(|| Value::String(String::new()));
        book_obj.insert(
            "简介".to_string(),
            Value::String(author_note.trim().to_string()),
        );
        book_obj.remove("作者注");
        if default_style.trim().is_empty() {
            book_obj.remove("默认文风");
        } else {
            book_obj.insert(
                "默认文风".to_string(),
                Value::String(default_style.trim().to_string()),
            );
        }
        book_obj
            .entry("导出".to_string())
            .or_insert_with(|| json!({"格式": ["md", "txt", "epub"], "语言": "zh-CN"}));
    }

    write_yaml_file(&book_meta_path(&wdir), &Value::Object(book_obj))?;
    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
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
    ensure_standard_novel_layout(&wdir, &meta.title)?;
    ensure_book_yaml_exists(&wdir, &meta.title)?;

    let tree = scan_novel_tree_value(&wdir)?;
    let (_, branches, _) = workspace_from_tree(&wdir, &meta.title, &tree);

    let clean_branch = if branch_id.trim().is_empty() {
        "main".to_string()
    } else {
        branch_id.trim().to_string()
    };

    let layout = NovelLayout::for_world(&wdir);
    let (target_dir, rel_prefix) = if clean_branch == "main" {
        (main_dir(&wdir), layout.chapters_dir.to_string())
    } else {
        let safe_id = validate_branch_id(&clean_branch)?;
        let dir = branch_dir(&wdir, &safe_id)?;
        if !dir.is_dir() && !branches.iter().any(|b| b.id == safe_id) {
            return Err(format!("故事线分支不存在：{clean_branch}"));
        }
        (dir, format!("{}/{safe_id}", layout.branches_dir))
    };

    let mut anchor: NovelAnchor = if anchor_json.trim().is_empty() {
        NovelAnchor::default()
    } else {
        serde_json::from_str(&anchor_json).map_err(|e| format!("解析章节锚点 JSON 失败：{e}"))?
    };

    // 默认继承支线或世界当前锚点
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

    fs::create_dir_all(&target_dir).map_err(|e| format!("创建章节目录失败：{e}"))?;
    let next_order = next_numbered_prefix(&target_dir);
    let resolved_title = if title.trim().is_empty() {
        format!("第 {next_order} 章")
    } else {
        title.trim().to_string()
    };

    let file_name = unique_chapter_filename(&target_dir, next_order, &resolved_title);
    let chapter_rel_path = format!("{rel_prefix}/{file_name}");
    let fm = build_chapter_frontmatter_for_layout(
        &layout,
        &resolved_title,
        "draft",
        &anchor,
        source_save_id.as_deref(),
        source_from_floor,
        source_to_floor,
        false,
    );
    write_markdown_file(&target_dir.join(&file_name), &fm, &initial_content)?;
    sync_meta_chapter_count(&wdir);

    build_workspace_payload_with_app(
        Some(app_data_dir),
        &wdir,
        world_id,
        &meta.title,
        Some(&chapter_rel_path),
    )
}

pub fn read_chapter_json(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let norm_id = normalize_chapter_rel_path(chapter_id)?;
    let tree = scan_novel_tree_value(&wdir)?;
    let (manifest, _, bodies) = workspace_from_tree(&wdir, &meta.title, &tree);

    let chapter = manifest
        .chapters
        .iter()
        .find(|c| c.id == norm_id)
        .ok_or_else(|| format!("章节不存在：{chapter_id}"))?;
    let content = bodies.get(&chapter.id).cloned().unwrap_or_default();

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
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let norm_id = normalize_chapter_rel_path(&chapter_id)?;
    let target = resolve_novel_target(&wdir, &norm_id)?;
    if !target.exists() {
        return Err(format!("章节不存在：{chapter_id}"));
    }

    let layout = NovelLayout::for_world(&wdir);
    if target.is_dir() {
        if content.as_deref().is_some_and(|c| !c.is_empty()) {
            return Err(
                "多场景目录章节不支持直接保存聚合正文，请分别编辑各场景子文件（仅允许更新标题、状态与锚点元数据）"
                    .to_string(),
            );
        }
        // 多场景章节目录：更新 chapter.yaml / 章节.yaml 元数据（不破坏场景拆分子文件）
        let meta_file = {
            let preferred = target.join(layout.chapter_meta_file);
            if preferred.is_file() {
                preferred
            } else {
                let alt = target.join(if layout.is_en {
                    "章节.yaml"
                } else {
                    "chapter.yaml"
                });
                if alt.is_file() {
                    alt
                } else {
                    preferred
                }
            }
        };
        let existing_tree = scan_novel_tree_value(&wdir)?;
        let mut fm = existing_tree["chaptersByPath"][&norm_id]["frontmatter"]
            .as_object()
            .cloned()
            .unwrap_or_default();
        if let Some(new_title) = title.filter(|s| !s.trim().is_empty()) {
            if layout.is_en {
                fm.remove("标题");
                fm.insert(
                    "title".to_string(),
                    Value::String(new_title.trim().to_string()),
                );
            } else {
                fm.insert(
                    "标题".to_string(),
                    Value::String(new_title.trim().to_string()),
                );
            }
        }
        if let Some(new_status) = status {
            if layout.is_en {
                fm.remove("状态");
                fm.insert(
                    "status".to_string(),
                    Value::String(normalize_chapter_status(&new_status)),
                );
            } else {
                fm.insert(
                    "状态".to_string(),
                    Value::String(status_to_zh(&new_status).to_string()),
                );
            }
        }
        if let Some(raw_anchor) = anchor_json.filter(|s| !s.trim().is_empty()) {
            let parsed: NovelAnchor = serde_json::from_str(&raw_anchor)
                .map_err(|e| format!("解析章节锚点 JSON 失败：{e}"))?;
            apply_anchor_to_frontmatter_for_layout(&mut fm, &parsed, layout.is_en);
        }
        write_yaml_file(&meta_file, &Value::Object(fm))?;
        return build_workspace_payload_with_app(
            Some(app_data_dir),
            &wdir,
            world_id,
            &meta.title,
            Some(&norm_id),
        );
    }

    let raw_md = fs::read_to_string(&target).map_err(|e| format!("读取章节文件失败：{e}"))?;
    let parsed_raw = engine::novel_parse_markdown_core(raw_md)?;
    let parsed: Value =
        serde_json::from_str(&parsed_raw).map_err(|e| format!("解析章节 Frontmatter 失败：{e}"))?;

    let mut fm = parsed["frontmatter"]
        .as_object()
        .cloned()
        .unwrap_or_default();
    let existing_body = parsed["body"].as_str().unwrap_or_default().to_string();

    if let Some(new_title) = title.filter(|s| !s.trim().is_empty()) {
        if layout.is_en {
            fm.remove("标题");
            fm.insert(
                "title".to_string(),
                Value::String(new_title.trim().to_string()),
            );
        } else {
            fm.insert(
                "标题".to_string(),
                Value::String(new_title.trim().to_string()),
            );
        }
    }
    if let Some(new_status) = status {
        if layout.is_en {
            fm.remove("状态");
            fm.insert(
                "status".to_string(),
                Value::String(normalize_chapter_status(&new_status)),
            );
        } else {
            fm.insert(
                "状态".to_string(),
                Value::String(status_to_zh(&new_status).to_string()),
            );
        }
    }
    if let Some(raw_anchor) = anchor_json.filter(|s| !s.trim().is_empty()) {
        let parsed_anchor: NovelAnchor = serde_json::from_str(&raw_anchor)
            .map_err(|e| format!("解析章节锚点 JSON 失败：{e}"))?;
        apply_anchor_to_frontmatter_for_layout(&mut fm, &parsed_anchor, layout.is_en);
    }

    let next_body = content.unwrap_or(existing_body);
    write_markdown_file(&target, &Value::Object(fm), &next_body)?;
    sync_meta_chapter_count(&wdir);

    build_workspace_payload_with_app(
        Some(app_data_dir),
        &wdir,
        world_id,
        &meta.title,
        Some(&norm_id),
    )
}

fn apply_anchor_to_frontmatter_for_layout(
    fm: &mut Map<String, Value>,
    anchor: &NovelAnchor,
    is_en: bool,
) {
    if !is_en {
        apply_anchor_to_frontmatter(fm, anchor);
        return;
    }
    let set_opt = |m: &mut Map<String, Value>, key: &str, zh_key: &str, val: Option<&str>| {
        m.remove(zh_key);
        if let Some(s) = val.map(str::trim).filter(|s| !s.is_empty()) {
            m.insert(key.to_string(), Value::String(s.to_string()));
        } else {
            m.remove(key);
        }
    };
    set_opt(fm, "worldline", "世界线", anchor.worldline_id.as_deref());
    set_opt(fm, "time", "时间", anchor.anchor_time.as_deref());
    set_opt(
        fm,
        "anchor_event",
        "锚点事件",
        anchor.anchor_event_id.as_deref(),
    );
    set_opt(fm, "pov", "视角", anchor.pov_group_id.as_deref());
    set_opt(
        fm,
        "target_event",
        "目标事件",
        anchor.target_event_id.as_deref(),
    );
    fm.remove("梗概");
    if anchor.scene_outline.trim().is_empty() {
        fm.remove("synopsis");
    } else {
        fm.insert(
            "synopsis".to_string(),
            Value::String(anchor.scene_outline.trim().to_string()),
        );
    }
    set_opt(fm, "location", "地点", anchor.location.as_deref());
    set_opt(fm, "scene", "场景", anchor.scene.as_deref());
    fm.remove("出场");
    let clean_present: Vec<Value> = anchor
        .present
        .iter()
        .filter(|s| !s.trim().is_empty())
        .map(|s| Value::String(s.trim().to_string()))
        .collect();
    if clean_present.is_empty() {
        fm.remove("cast");
    } else {
        fm.insert("cast".to_string(), Value::Array(clean_present));
    }
    set_opt(
        fm,
        "narrative_order",
        "叙事顺序",
        anchor.narrative_order.as_deref(),
    );
}

fn apply_anchor_to_frontmatter(fm: &mut Map<String, Value>, anchor: &NovelAnchor) {
    let set_opt = |m: &mut Map<String, Value>, key: &str, val: Option<&str>| {
        if let Some(s) = val.map(str::trim).filter(|s| !s.is_empty()) {
            m.insert(key.to_string(), Value::String(s.to_string()));
        } else {
            m.remove(key);
        }
    };
    set_opt(fm, "世界线", anchor.worldline_id.as_deref());
    set_opt(fm, "时间", anchor.anchor_time.as_deref());
    set_opt(fm, "锚点事件", anchor.anchor_event_id.as_deref());
    set_opt(fm, "视角", anchor.pov_group_id.as_deref());
    set_opt(fm, "目标事件", anchor.target_event_id.as_deref());
    if anchor.scene_outline.trim().is_empty() {
        fm.remove("梗概");
    } else {
        fm.insert(
            "梗概".to_string(),
            Value::String(anchor.scene_outline.trim().to_string()),
        );
    }
    set_opt(fm, "地点", anchor.location.as_deref());
    set_opt(fm, "场景", anchor.scene.as_deref());
    let clean_present: Vec<Value> = anchor
        .present
        .iter()
        .filter(|s| !s.trim().is_empty())
        .map(|s| Value::String(s.trim().to_string()))
        .collect();
    if clean_present.is_empty() {
        fm.remove("出场");
    } else {
        fm.insert("出场".to_string(), Value::Array(clean_present));
    }
    set_opt(fm, "叙事顺序", anchor.narrative_order.as_deref());
}

pub fn reorder_chapters(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
    ordered_chapter_ids: Vec<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;
    ensure_book_yaml_exists(&wdir, &meta.title)?;

    let normalized_ids: Vec<String> = ordered_chapter_ids
        .iter()
        .filter_map(|id| normalize_chapter_rel_path(id).ok())
        .collect();
    let layout = NovelLayout::for_world(&wdir);
    let tree = scan_novel_tree_value(&wdir)?;

    if branch_id.trim().is_empty() || branch_id.trim() == "main" {
        let mut book_obj = tree
            .get("book")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        if layout.is_en {
            for (zh, en) in [
                ("书名", "title"),
                ("作者", "author"),
                ("简介", "description"),
                ("作者注", "description"),
                ("默认文风", "default_style"),
                ("文本规范", "writing_rules"),
                ("文风预设", "style_preset"),
                ("排序", "order"),
            ] {
                if let Some(val) = book_obj.remove(zh) {
                    book_obj.entry(en.to_string()).or_insert(val);
                }
            }
            book_obj.remove("导出");
            book_obj
                .entry("title".to_string())
                .or_insert_with(|| Value::String(meta.title.clone()));
            book_obj
                .entry("export".to_string())
                .or_insert_with(|| json!({"formats": ["md", "txt", "epub"], "language": "en"}));
            book_obj.insert(
                "order".to_string(),
                Value::Array(normalized_ids.iter().cloned().map(Value::String).collect()),
            );
        } else {
            book_obj
                .entry("书名".to_string())
                .or_insert_with(|| Value::String(meta.title.clone()));
            book_obj.insert(
                "排序".to_string(),
                Value::Array(normalized_ids.iter().cloned().map(Value::String).collect()),
            );
        }
        write_yaml_file(&book_meta_path(&wdir), &Value::Object(book_obj))?;
    } else {
        let safe_id = validate_branch_id(&branch_id)?;
        let bdir = branch_dir(&wdir, &safe_id)?;
        let existing_meta = tree
            .get("branches")
            .and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|b| b["id"].as_str() == Some(&safe_id)))
            .and_then(|b| b.get("meta"))
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let mut next_meta = existing_meta;
        if layout.is_en {
            for (zh, en) in [
                ("标题", "title"),
                ("简介", "description"),
                ("前提", "description"),
                ("基准世界线", "base_worldline"),
                ("基准时间", "base_time"),
                ("锚点事件", "anchor_event"),
                ("历史选择", "history_choices"),
                ("文本规范", "writing_rules"),
                ("文风预设", "style_preset"),
                ("排序", "order"),
            ] {
                if let Some(val) = next_meta.remove(zh) {
                    next_meta.entry(en.to_string()).or_insert(val);
                }
            }
            next_meta.insert(
                "order".to_string(),
                Value::Array(normalized_ids.iter().cloned().map(Value::String).collect()),
            );
        } else {
            next_meta.insert(
                "排序".to_string(),
                Value::Array(normalized_ids.iter().cloned().map(Value::String).collect()),
            );
        }
        write_yaml_file(&branch_meta_path(&bdir, &layout), &Value::Object(next_meta))?;
    }

    build_workspace_payload_with_app(
        Some(app_data_dir),
        &wdir,
        world_id,
        &meta.title,
        normalized_ids.first().map(String::as_str),
    )
}

pub fn delete_chapter(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let norm_id = normalize_chapter_rel_path(&chapter_id)?;
    if matches!(
        norm_id.as_str(),
        "正文"
            | "番外"
            | "书目.yaml"
            | "卷.yaml"
            | "支线.yaml"
            | "章节.yaml"
            | "chapters"
            | "branches"
            | "storylines"
            | "book.yaml"
            | "volume.yaml"
            | "branch.yaml"
            | "chapter.yaml"
    ) {
        return Err(format!("禁止删除写作目录或元数据保留路径：{chapter_id}"));
    }
    let existing_tree = scan_novel_tree_value(&wdir)?;
    let (manifest, _, _) = workspace_from_tree(&wdir, &meta.title, &existing_tree);
    if !manifest.chapters.iter().any(|c| c.id == norm_id) {
        return Err(format!("仅允许删除章节树中的合法章节：{chapter_id}"));
    }
    let target = resolve_novel_target(&wdir, &norm_id)?;
    let target_meta =
        fs::symlink_metadata(&target).map_err(|_| format!("章节不存在：{chapter_id}"))?;
    if target_meta.file_type().is_symlink() {
        return Err(format!("安全拦截：禁止删除符号链接目标 {chapter_id}"));
    }
    if target_meta.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| format!("删除章节目录失败：{e}"))?;
    } else {
        fs::remove_file(&target).map_err(|e| format!("删除章节文件失败：{e}"))?;
    }

    // 若 book.yaml / 书目.yaml 的 order / 排序 中包含已删章节，顺手清理
    if book_meta_path(&wdir).is_file() {
        if let Ok(tree) = scan_novel_tree_value(&wdir) {
            if let Some(mut book_obj) = tree.get("book").and_then(Value::as_object).cloned() {
                let mut changed = false;
                for key in ["排序", "order"] {
                    if let Some(arr) = book_obj.get_mut(key).and_then(Value::as_array_mut) {
                        let before_len = arr.len();
                        arr.retain(|v| v.as_str() != Some(norm_id.as_str()));
                        if arr.len() != before_len {
                            changed = true;
                        }
                    }
                }
                if changed {
                    let _ = write_yaml_file(&book_meta_path(&wdir), &Value::Object(book_obj));
                }
            }
        }
    }

    sync_meta_chapter_count(&wdir);
    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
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
    ensure_standard_novel_layout(&wdir, &meta.title)?;
    ensure_book_yaml_exists(&wdir, &meta.title)?;

    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err("故事线标题不能为空".to_string());
    }
    let history_choices: BTreeMap<String, String> = if history_choices_json.trim().is_empty() {
        BTreeMap::new()
    } else {
        serde_json::from_str(&history_choices_json)
            .map_err(|e| format!("解析故事线历史选择 JSON 失败：{e}"))?
    };

    let layout = NovelLayout::for_world(&wdir);
    let branch_id = generate_id("br");
    let bdir = branch_dir(&wdir, &branch_id)?;
    let mut bmeta = Map::new();
    if layout.is_en {
        bmeta.insert("title".to_string(), Value::String(clean_title.to_string()));
        bmeta.insert(
            "description".to_string(),
            Value::String(premise.trim().to_string()),
        );
        if let Some(wl) = base_worldline_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("base_worldline".to_string(), Value::String(wl.to_string()));
        }
        if let Some(t) = base_anchor_time
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("base_time".to_string(), Value::String(t.to_string()));
        }
        if let Some(ev) = base_anchor_event_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("anchor_event".to_string(), Value::String(ev.to_string()));
        }
        if !history_choices.is_empty() {
            let map: Map<String, Value> = history_choices
                .into_iter()
                .map(|(k, v)| (k, Value::String(v)))
                .collect();
            bmeta.insert("history_choices".to_string(), Value::Object(map));
        }
    } else {
        bmeta.insert("标题".to_string(), Value::String(clean_title.to_string()));
        bmeta.insert(
            "简介".to_string(),
            Value::String(premise.trim().to_string()),
        );
        if let Some(wl) = base_worldline_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("基准世界线".to_string(), Value::String(wl.to_string()));
        }
        if let Some(t) = base_anchor_time
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("基准时间".to_string(), Value::String(t.to_string()));
        }
        if let Some(ev) = base_anchor_event_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("锚点事件".to_string(), Value::String(ev.to_string()));
        }
        if !history_choices.is_empty() {
            let map: Map<String, Value> = history_choices
                .into_iter()
                .map(|(k, v)| (k, Value::String(v)))
                .collect();
            bmeta.insert("历史选择".to_string(), Value::Object(map));
        }
    }

    write_yaml_file(&branch_meta_path(&bdir, &layout), &Value::Object(bmeta))?;

    let workspace_raw =
        build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)?;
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
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let layout = NovelLayout::for_world(&wdir);
    let safe_id = validate_branch_id(&branch_id)?;
    let bdir = branch_dir(&wdir, &safe_id)?;
    if !bdir.is_dir() {
        return Err(format!("故事线不存在：{branch_id}"));
    }

    let tree = scan_novel_tree_value(&wdir)?;
    let mut bmeta = tree
        .get("branches")
        .and_then(Value::as_array)
        .and_then(|arr| arr.iter().find(|b| b["id"].as_str() == Some(&safe_id)))
        .and_then(|b| b.get("meta"))
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();

    if layout.is_en {
        bmeta.remove("标题");
        bmeta.remove("简介");
        bmeta.remove("前提");
        bmeta.remove("基准世界线");
        bmeta.remove("基准时间");
        bmeta.remove("锚点事件");
        bmeta.remove("历史选择");
        if !title.trim().is_empty() {
            bmeta.insert("title".to_string(), Value::String(title.trim().to_string()));
        }
        bmeta.insert(
            "description".to_string(),
            Value::String(premise.trim().to_string()),
        );
        if let Some(wl) = base_worldline_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("base_worldline".to_string(), Value::String(wl.to_string()));
        } else {
            bmeta.remove("base_worldline");
        }
        if let Some(t) = base_anchor_time
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("base_time".to_string(), Value::String(t.to_string()));
        } else {
            bmeta.remove("base_time");
        }
        if let Some(ev) = base_anchor_event_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("anchor_event".to_string(), Value::String(ev.to_string()));
        } else {
            bmeta.remove("anchor_event");
        }
        if !history_choices_json.trim().is_empty() {
            let choices: BTreeMap<String, String> = serde_json::from_str(&history_choices_json)
                .map_err(|e| format!("解析故事线历史选择 JSON 失败：{e}"))?;
            if choices.is_empty() {
                bmeta.remove("history_choices");
            } else {
                let map: Map<String, Value> = choices
                    .into_iter()
                    .map(|(k, v)| (k, Value::String(v)))
                    .collect();
                bmeta.insert("history_choices".to_string(), Value::Object(map));
            }
        }
    } else {
        if !title.trim().is_empty() {
            bmeta.insert("标题".to_string(), Value::String(title.trim().to_string()));
        }
        bmeta.insert(
            "简介".to_string(),
            Value::String(premise.trim().to_string()),
        );
        bmeta.remove("前提");

        if let Some(wl) = base_worldline_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("基准世界线".to_string(), Value::String(wl.to_string()));
        } else {
            bmeta.remove("基准世界线");
        }
        if let Some(t) = base_anchor_time
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("基准时间".to_string(), Value::String(t.to_string()));
        } else {
            bmeta.remove("基准时间");
        }
        if let Some(ev) = base_anchor_event_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bmeta.insert("锚点事件".to_string(), Value::String(ev.to_string()));
        } else {
            bmeta.remove("锚点事件");
        }
        if !history_choices_json.trim().is_empty() {
            let choices: BTreeMap<String, String> = serde_json::from_str(&history_choices_json)
                .map_err(|e| format!("解析故事线历史选择 JSON 失败：{e}"))?;
            if choices.is_empty() {
                bmeta.remove("历史选择");
            } else {
                let map: Map<String, Value> = choices
                    .into_iter()
                    .map(|(k, v)| (k, Value::String(v)))
                    .collect();
                bmeta.insert("历史选择".to_string(), Value::Object(map));
            }
        }
    }

    write_yaml_file(&branch_meta_path(&bdir, &layout), &Value::Object(bmeta))?;
    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
}

pub fn delete_branch(
    app_data_dir: &str,
    world_id: &str,
    branch_id: String,
) -> Result<String, String> {
    if branch_id.trim() == "main" {
        return Err("不能删除初始故事线".to_string());
    }
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let safe_id = validate_branch_id(&branch_id)?;
    let bdir = branch_dir(&wdir, &safe_id)?;
    if !bdir.is_dir() {
        return Err(format!("故事线不存在：{branch_id}"));
    }
    fs::remove_dir_all(&bdir).map_err(|e| format!("删除故事线目录失败：{e}"))?;
    sync_meta_chapter_count(&wdir);
    build_workspace_payload_with_app(Some(app_data_dir), &wdir, world_id, &meta.title, None)
}

// ---------- 单源调用 core/novel* 引擎 ----------

pub fn prepare_pov_context(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    instruction: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let chapter_path = normalize_chapter_rel_path(chapter_id)?;
    let combined = read_combined_project_files(&wdir)?;
    let norms_files = crate::norms::read_world_norms_files(&wdir)?;
    let global_norms_files = crate::norms::read_global_norms_files(app_data_dir)?;
    let files_json =
        serde_json::to_string(&combined).map_err(|e| format!("序列化项目文件失败：{e}"))?;
    let opts = json!({
        "instruction": instruction,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
    });
    let raw = engine::novel_build_context_core(files_json, chapter_path, opts.to_string())?;
    let mut val: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析 POV 上下文结果失败：{e}"))?;

    // 兼容既有客户端读取 anchor.povGroupId / anchor.anchorTime 字段
    if let Some(anchor) = val.get_mut("anchor").and_then(Value::as_object_mut) {
        if let Some(pov) = anchor.get("pov").cloned() {
            anchor.entry("povGroupId".to_string()).or_insert(pov);
        }
        if let Some(t) = anchor.get("time").cloned() {
            anchor.entry("anchorTime".to_string()).or_insert(t);
        }
    }
    serde_json::to_string(&val).map_err(|e| format!("序列化 POV 上下文失败：{e}"))
}

pub fn check_chapter_consistency(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    chapter_text: String,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let chapter_path = normalize_chapter_rel_path(chapter_id)?;
    let mut combined = read_combined_project_files(&wdir)?;
    let layout = NovelLayout::for_world(&wdir);
    let map_key = format!("{}/{chapter_path}", layout.dir_name);

    // 将当前未保存正文叠加到内存章节（保留既有 Frontmatter）供单源规则引擎校对
    if let Some(existing_md) = combined.get(&map_key).cloned() {
        let parsed_raw = engine::novel_parse_markdown_core(existing_md)?;
        let parsed: Value = serde_json::from_str(&parsed_raw)
            .map_err(|e| format!("解析章节 Frontmatter 失败：{e}"))?;
        let fm = parsed
            .get("frontmatter")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let overlaid = engine::novel_stringify_markdown_core(fm.to_string(), chapter_text)?;
        combined.insert(map_key, overlaid);
    }

    let files_json =
        serde_json::to_string(&combined).map_err(|e| format!("序列化项目文件失败：{e}"))?;
    let fast_raw = engine::novel_check_consistency_core(files_json.clone(), chapter_path.clone())?;
    let review_raw =
        engine::novel_build_review_prompt_core(files_json, chapter_path.clone(), fast_raw.clone())?;

    let fast: Value =
        serde_json::from_str(&fast_raw).map_err(|e| format!("解析快检结果失败：{e}"))?;
    let review: Value =
        serde_json::from_str(&review_raw).map_err(|e| format!("解析深校提示词失败：{e}"))?;

    let issues = fast
        .get("issues")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let error_count = fast
        .pointer("/stats/errorCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let warning_count = fast
        .pointer("/stats/warningCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let excluded_future = review
        .pointer("/anchor/excludedFutureEventCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let checked_chars = review
        .pointer("/messages/0/content")
        .and_then(Value::as_str)
        .map(|s| s.matches("（ID:").count() as u64)
        .unwrap_or(0);

    let merged = json!({
        "ok": true,
        "hasErrors": error_count > 0,
        "chapterPath": chapter_path,
        "anchorTime": review.pointer("/anchor/time").cloned().unwrap_or(Value::String(String::new())),
        "worldlineId": review.pointer("/anchor/worldline").cloned().unwrap_or(Value::Null),
        "povGroupId": review.pointer("/anchor/pov").cloned().unwrap_or(Value::Null),
        "deterministicIssues": issues,
        "issues": fast.get("issues").cloned().unwrap_or_else(|| json!([])),
        "stats": {
            "chapters": fast.pointer("/stats/chapters").and_then(Value::as_u64).unwrap_or(1),
            "errorCount": error_count,
            "warningCount": warning_count,
            "byCategory": fast.pointer("/stats/byCategory").cloned().unwrap_or_else(|| json!({})),
            "checkedFutureEvents": excluded_future,
            "checkedCharacters": checked_chars,
        },
        "deepCheckMessages": review.get("messages").cloned().unwrap_or_else(|| json!([])),
        "deepCheckSchema": review.get("schema").cloned().unwrap_or_else(|| json!({})),
    });
    serde_json::to_string(&merged).map_err(|e| format!("序列化校对结果失败：{e}"))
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
    let norms_files = crate::norms::read_world_norms_files(&wdir)?;
    let global_norms_files = crate::norms::read_global_norms_files(app_data_dir)?;
    let novel_tree = scan_novel_tree_value(&wdir).ok();
    let files_json =
        serde_json::to_string(&engine_files).map_err(|e| format!("序列化世界书失败：{e}"))?;
    let session_json =
        serde_json::to_string(&save).map_err(|e| format!("序列化扮演存档失败：{e}"))?;
    let mut options = json!({
        "fromFloor": from_floor,
        "toFloor": to_floor,
        "style": "",
        "povGroupId": pov_group_id,
        "targetSectionIndex": target_section_index,
        "normsFiles": norms_files,
        "globalNormsFiles": global_norms_files,
        "novelTree": novel_tree,
    });
    let trimmed_style = style.trim();
    if trimmed_style.starts_with('{') {
        if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(trimmed_style) {
            if let Some(obj) = options.as_object_mut() {
                if let Some(note) = map.get("style").and_then(Value::as_str) {
                    obj.insert("style".into(), json!(note));
                }
                if let Some(preset) = map.get("stylePreset").and_then(Value::as_str) {
                    obj.insert("stylePreset".into(), json!(preset));
                }
                if let Some(branch) = map.get("branchId").and_then(Value::as_str) {
                    obj.insert("branchId".into(), json!(branch));
                }
            }
        } else if let Some(obj) = options.as_object_mut() {
            obj.insert("style".into(), json!(style));
        }
    } else if let Some(obj) = options.as_object_mut() {
        obj.insert("style".into(), json!(style));
    }

    engine::build_play_to_novel_prompt(files_json, session_json, options.to_string())
}

// ---------- 双向通道 1：章末记账回写世界书 ----------

pub fn prepare_sync_prompt(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let chapter_path = normalize_chapter_rel_path(chapter_id)?;
    let combined = read_combined_project_files(&wdir)?;
    let files_json =
        serde_json::to_string(&combined).map_err(|e| format!("序列化项目文件失败：{e}"))?;
    engine::novel_build_sync_prompt_core(files_json, chapter_path, "{}".to_string())
}

pub fn apply_sync_proposal(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    proposal_json: String,
    dry_run: bool,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let chapter_path = normalize_chapter_rel_path(chapter_id)?;
    let combined = read_combined_project_files(&wdir)?;
    let files_json =
        serde_json::to_string(&combined).map_err(|e| format!("序列化项目文件失败：{e}"))?;
    let options = json!({
        "dryRun": dry_run,
        "chapterPath": chapter_path,
    });

    let raw =
        engine::novel_apply_sync_proposal_core(files_json, proposal_json, options.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析章末记账结果失败：{e}"))?;

    if dry_run || parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        return Ok(raw);
    }

    // 真实写入：先全量校验所有目标路径均在受管目录内，再原子写入世界书与章节 Frontmatter
    let wb_root = novel_worldbook_root(&wdir);
    fs::create_dir_all(&wb_root).map_err(|e| format!("准备项目根目录失败：{e}"))?;
    let canonical_root =
        fs::canonicalize(&wb_root).map_err(|e| format!("规范化项目根目录失败：{e}"))?;

    let mut writes: Vec<(String, PathBuf, String)> = Vec::new();
    if let Some(obj) = parsed.get("writtenFiles").and_then(Value::as_object) {
        for (rel, val) in obj {
            let text = val
                .as_str()
                .ok_or_else(|| format!("待写入文件内容类型无效：{rel}"))?;
            let (norm, target) = resolve_managed_target(&canonical_root, rel, false)?;
            writes.push((norm, target, text.to_string()));
        }
    }

    let mut deletes: Vec<(String, PathBuf)> = Vec::new();
    if let Some(arr) = parsed.get("deletedFiles").and_then(Value::as_array) {
        for item in arr {
            if let Some(rel) = item.as_str() {
                let (norm, target) = resolve_managed_target(&canonical_root, rel, false)?;
                deletes.push((norm, target));
            }
        }
    }

    let mut moves: Vec<(String, PathBuf, String, PathBuf)> = Vec::new();
    if let Some(arr) = parsed.get("movedFiles").and_then(Value::as_array) {
        for item in arr {
            if let (Some(from), Some(to)) = (
                item.get("from").and_then(Value::as_str),
                item.get("to").and_then(Value::as_str),
            ) {
                let (from_norm, from_path) = resolve_managed_target(&canonical_root, from, false)?;
                let (to_norm, to_path) = resolve_managed_target(&canonical_root, to, false)?;
                moves.push((from_norm, from_path, to_norm, to_path));
            }
        }
    }

    let updated_chapter = if let (Some(rel), Some(md)) = (
        parsed.get("updatedChapterPath").and_then(Value::as_str),
        parsed.get("updatedChapterMarkdown").and_then(Value::as_str),
    ) {
        let full_rel = if schema::is_novel_path(rel) {
            rel.to_string()
        } else {
            let layout = NovelLayout::for_world(&wdir);
            format!("{}/{rel}", layout.dir_name)
        };
        let (norm, target) = resolve_managed_target(&canonical_root, &full_rel, false)?;
        Some((norm, target, md.to_string()))
    } else {
        None
    };

    // 事务前快照：记录所有涉及路径的原始内容，任一步移动/删除/写入失败时全量还原，避免残留重复副本
    let mut backups: BTreeMap<String, (PathBuf, Option<Vec<u8>>)> = BTreeMap::new();
    let mut record_backup = |norm: &str, path: &Path| -> Result<(), String> {
        if backups.contains_key(norm) {
            return Ok(());
        }
        let existing = if path.is_file() {
            Some(fs::read(path).map_err(|e| format!("读取回滚快照失败 {norm}：{e}"))?)
        } else {
            None
        };
        backups.insert(norm.to_string(), (path.to_path_buf(), existing));
        Ok(())
    };
    for (from_norm, from_path, to_norm, to_path) in &moves {
        record_backup(from_norm, from_path)?;
        record_backup(to_norm, to_path)?;
    }
    for (del_norm, del_path) in &deletes {
        record_backup(del_norm, del_path)?;
    }
    for (norm, target, _) in &writes {
        record_backup(norm, target)?;
    }
    if let Some((chap_norm, chap_path, _)) = &updated_chapter {
        record_backup(chap_norm, chap_path)?;
    }

    let apply_res: Result<(), String> = (|| {
        // 执行移动：先写目标位置，再强制校验旧位置删除结果（绝不吞错导致双份残留）
        for (from_norm, from_path, to_norm, to_path) in &moves {
            if from_path.is_file() && !to_path.exists() {
                let bytes = fs::read(from_path)
                    .map_err(|e| format!("读取迁移文件失败 {from_norm}：{e}"))?;
                atomic_write_contained(&canonical_root, to_norm, &bytes)?;
            }
            if from_path.is_file() {
                fs::remove_file(from_path)
                    .map_err(|e| format!("删除迁移源文件失败 {from_norm}：{e}"))?;
            }
        }

        for (del_norm, del_path) in &deletes {
            if del_path.is_file() {
                fs::remove_file(del_path).map_err(|e| format!("删除文件失败 {del_norm}：{e}"))?;
            }
        }

        for (norm, _, text) in &writes {
            atomic_write_contained(&canonical_root, norm, text.as_bytes())?;
        }

        if let Some((chap_norm, _, chap_md)) = &updated_chapter {
            atomic_write_contained(&canonical_root, chap_norm, chap_md.as_bytes())?;
        }
        Ok(())
    })();

    if let Err(err) = apply_res {
        for (norm, (path, original)) in backups {
            match original {
                Some(bytes) => {
                    let _ = atomic_write_contained(&canonical_root, &norm, &bytes);
                }
                None => {
                    if path.is_file() {
                        let _ = fs::remove_file(&path);
                    }
                }
            }
        }
        return Err(err);
    }

    // 若为本地目录项目，同步刷新隔离试玩快照目录
    if local_binding_root(&wdir).is_some() {
        let refreshed = engine_files_subset(&read_world_files_dir(&canonical_root)?);
        if !refreshed.is_empty() {
            sync_engine_files_to_disk(&wdir.join("files"), &refreshed)?;
        }
    }

    Ok(raw)
}

// ---------- 双向通道 2：从章节开始扮演 ----------

pub fn start_play_from_chapter(
    app_data_dir: &str,
    world_id: &str,
    chapter_id: &str,
    save_name: Option<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let chapter_path = normalize_chapter_rel_path(chapter_id)?;
    let combined = read_combined_project_files(&wdir)?;
    let files_json =
        serde_json::to_string(&combined).map_err(|e| format!("序列化项目文件失败：{e}"))?;

    let save_id = generate_id("save");
    let now = now_iso_utc();
    let opts = json!({
        "saveId": save_id,
        "nowIso": now,
        "bookTitle": meta.title,
        "living": true,
    });
    let raw =
        engine::novel_build_play_seed_core(files_json, chapter_path.clone(), opts.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析章节扮演开局种子失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let errs = parsed
            .get("errors")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join("；")
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| raw.clone());
        return Err(format!("从章节开始扮演失败：{errs}"));
    }

    let chapter_title = parsed
        .pointer("/seed/title")
        .and_then(Value::as_str)
        .unwrap_or(&chapter_path);
    let resolved_name = save_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| format!("扮演 · {chapter_title}"));

    fn normalize_play_opening_text(val: &mut Value) {
        if let Some(s) = val.as_str() {
            if s.trim().is_empty() {
                *val = Value::String("开始扮演".to_string());
                return;
            }
            let cleaned = s
                .replace("试戏来源章节：", "来源章节：")
                .replace("开局试戏", "开始扮演")
                .replace("开始游玩", "开始扮演");
            if cleaned != s {
                *val = Value::String(cleaned);
            }
        }
    }

    let mut floor_record = parsed["floorRecord"].clone();
    if let Some(obj) = floor_record.as_object_mut() {
        if let Some(narration) = obj.get_mut("narration") {
            normalize_play_opening_text(narration);
        }
    }
    let mut chat_lines = parsed["chatLines"].as_array().cloned().unwrap_or_default();
    for line in &mut chat_lines {
        if let Some(obj) = line.as_object_mut() {
            for field in ["text", "content", "mes", "narration"] {
                if let Some(v) = obj.get_mut(field) {
                    normalize_play_opening_text(v);
                }
            }
        }
    }

    let save = SaveData {
        save_id: save_id.clone(),
        name: resolved_name.clone(),
        session: parsed["session"].clone(),
        state: parsed["state"].clone(),
        floors: vec![floor_record],
        chat_lines,
        growth_inbox: Vec::new(),
        updated_at: now,
    };

    // 若为本地目录项目，同步刷新试玩快照以防世界书刚有改动
    if let Some(local_root) = local_binding_root(&wdir) {
        let refreshed = engine_files_subset(&read_world_files_dir(&local_root)?);
        if !refreshed.is_empty() {
            sync_engine_files_to_disk(&wdir.join("files"), &refreshed)?;
        }
    }

    write_save_data(&wdir, &save)?;
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;

    let response = json!({
        "ok": true,
        "save_id": save_id,
        "save_name": resolved_name,
        "chapter_path": parsed["chapterPath"],
        "seed": parsed["seed"],
        "summary": parsed["summary"],
        "warnings": parsed["warnings"],
    });
    serde_json::to_string(&response).map_err(|e| format!("序列化扮演开局结果失败：{e}"))
}

// ---------- 成书导出（单源调用 core/novel-export.mjs） ----------

/// 导出小说成稿：单源复用 `core/novel-export.mjs`，支持 `md` / `txt` / 标准 EPUB 3 `epub`，
/// 范围支持 `main` / `branch:<id>` / `chapter:<path>` / `all`。
pub fn export_book(
    app_data_dir: &str,
    world_id: &str,
    format: String,
    scope: String,
    output_path: String,
) -> Result<NovelExportResult, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    ensure_standard_novel_layout(&wdir, &meta.title)?;

    let clean_format = format.trim().to_ascii_lowercase();
    if !matches!(clean_format.as_str(), "md" | "txt" | "epub") {
        return Err(format!(
            "不支持的小说导出格式：{format}（支持 md / txt / epub）"
        ));
    }

    let raw_scope = scope.trim();
    let clean_scope = if raw_scope.is_empty() || raw_scope == "main" {
        "main".to_string()
    } else if raw_scope == "all"
        || raw_scope.starts_with("branch:")
        || raw_scope.starts_with("chapter:")
    {
        raw_scope.to_string()
    } else {
        format!("branch:{raw_scope}")
    };

    let novel_files = read_novel_files_map(&wdir)?;
    let files_json =
        serde_json::to_string(&novel_files).map_err(|e| format!("序列化小说文件失败：{e}"))?;
    let options = json!({
        "format": clean_format,
        "scope": clean_scope,
        "bookId": format!("urn:yggdrasill:novel:{world_id}"),
        "modifiedIso": now_iso_utc(),
    });
    let raw = engine::novel_export_core(files_json, options.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析小说导出结果失败：{e}"))?;

    let chapter_count = parsed
        .pointer("/stats/chapters")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    if chapter_count == 0 {
        return Err("所选导出范围内暂无章节可导出".to_string());
    }

    let out_file = Path::new(&output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }

    match clean_format.as_str() {
        "md" | "txt" => {
            let content = parsed["content"]
                .as_str()
                .ok_or_else(|| "导出引擎未返回正文内容".to_string())?;
            fs::write(out_file, content).map_err(|e| format!("写入导出文件失败：{e}"))?;
        }
        "epub" => {
            let entries = parsed["entries"]
                .as_array()
                .ok_or_else(|| "导出引擎未返回 EPUB 文档条目".to_string())?;
            write_epub_entries_to_file(out_file, entries)?;
        }
        _ => unreachable!(),
    }

    let bytes = fs::metadata(out_file).map(|m| m.len()).unwrap_or_default();
    Ok(NovelExportResult {
        output_path,
        format: clean_format,
        scope: clean_scope,
        chapter_count,
        bytes,
    })
}

fn write_epub_entries_to_file(out_file: &Path, entries: &[Value]) -> Result<(), String> {
    let file = fs::File::create(out_file).map_err(|e| format!("创建 EPUB 文件失败：{e}"))?;
    let mut writer = ZipWriter::new(file);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for entry in entries {
        let name = entry["name"]
            .as_str()
            .ok_or_else(|| "EPUB 条目缺少名称".to_string())?;
        let content = entry["content"]
            .as_str()
            .ok_or_else(|| format!("EPUB 条目 {name} 缺少内容"))?;
        let is_store = entry["store"].as_bool().unwrap_or(false);
        writer
            .start_file(name, if is_store { stored } else { deflated })
            .map_err(|e| format!("写入 EPUB 条目 {name} 失败：{e}"))?;
        writer
            .write_all(content.as_bytes())
            .map_err(|e| format!("写入 EPUB 条目内容 {name} 失败：{e}"))?;
    }

    writer
        .finish()
        .map_err(|e| format!("封包 EPUB 文件失败：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod unit_tests {
    use super::{fs, generate_id, json, sanitize_export_filename, SaveData};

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

    #[test]
    fn test_write_save_chat_mirror_with_uncanonicalized_root() {
        let world = std::env::temp_dir().join(generate_id("yg-chat-mirror"));
        let saves = world.join("saves");
        fs::create_dir_all(&saves).unwrap();
        let chat_line = json!({ "name": "玩家", "mes": "继续探索" });
        let save = SaveData {
            save_id: "main".into(),
            name: "路径测试".into(),
            session: json!({ "title": "路径测试" }),
            state: json!({}),
            floors: vec![],
            chat_lines: vec![chat_line.clone()],
            growth_inbox: vec![],
            updated_at: "2026-01-01T00:00:00Z".into(),
        };

        let written = crate::storage::write_save_chat_mirror(&saves.join(".."), &save);
        let mirror = fs::read_to_string(saves.join("main.chat.jsonl"));
        fs::remove_dir_all(world).unwrap();

        written.unwrap();
        let mirror = mirror.unwrap();
        let mut lines = mirror.lines();
        let header: serde_json::Value = serde_json::from_str(lines.next().unwrap()).unwrap();
        assert_eq!(header["chat_metadata"]["save_id"], "main");
        assert_eq!(lines.next().unwrap(), chat_line.to_string());
        assert_eq!(lines.next(), None);
    }

    #[test]
    fn test_all_write_apis_preserve_global_norms_in_effective_norms() {
        use super::{
            create_branch, create_chapter, delete_branch, delete_chapter, reorder_chapters,
            save_chapter, update_book_meta, update_branch, update_norms_binding,
        };
        use serde_json::Value;
        let app_dir = std::env::temp_dir().join(generate_id("yg-novel-global-norms"));
        fs::create_dir_all(&app_dir).unwrap();
        let app_str = app_dir.to_str().unwrap();

        let world = crate::storage::create_sandbox_world(
            app_str,
            "规范保留测试".into(),
            String::new(),
            String::new(),
            String::new(),
        )
        .unwrap();
        let preset_name = "全局极简规范";
        let preset_body = "每句不超过二十字。";
        crate::norms::save_preset(
            app_str,
            "global",
            None,
            None,
            "文本规范",
            preset_name,
            "{}",
            preset_body,
        )
        .unwrap();
        update_norms_binding(app_str, &world.id, None, Some(preset_name.into()), None).unwrap();

        let assert_has_global_norm = |label: &str, raw_json: &str| {
            let v: Value = serde_json::from_str(raw_json).unwrap();
            let eff = v
                .pointer("/manifest/effective_norms")
                .unwrap_or_else(|| panic!("{label}: 缺少 manifest.effective_norms"));
            let text_name = eff
                .pointer("/textNorms/active")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let text_body = eff
                .pointer("/textNorms/content")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let text_source = eff
                .pointer("/textNorms/source")
                .and_then(Value::as_str)
                .unwrap_or_default();
            assert_eq!(text_name, preset_name, "{label}: 丢失全局预设名");
            assert_eq!(text_source, "global", "{label}: 全局预设来源漂移");
            assert!(
                text_body.contains(preset_body),
                "{label}: 丢失全局预设正文：{eff}"
            );
        };

        // 1. update_book_meta
        let res = update_book_meta(
            app_str,
            &world.id,
            "规范书".into(),
            "简介".into(),
            "简练".into(),
        )
        .unwrap();
        assert_has_global_norm("update_book_meta", &res);

        // 2. create_chapter (两章以便测试 reorder 与 delete)
        let res = create_chapter(
            app_str,
            &world.id,
            "main".into(),
            "第一章".into(),
            String::new(),
            "内容一".into(),
            None,
            None,
            None,
        )
        .unwrap();
        assert_has_global_norm("create_chapter", &res);
        let ch1_id = serde_json::from_str::<Value>(&res).unwrap()["active_chapter_id"]
            .as_str()
            .unwrap()
            .to_string();

        let res2 = create_chapter(
            app_str,
            &world.id,
            "main".into(),
            "第二章".into(),
            String::new(),
            "内容二".into(),
            None,
            None,
            None,
        )
        .unwrap();
        let ch2_id = serde_json::from_str::<Value>(&res2).unwrap()["active_chapter_id"]
            .as_str()
            .unwrap()
            .to_string();

        // 3. save_chapter
        let res = save_chapter(
            app_str,
            &world.id,
            ch1_id.clone(),
            Some("第一章改".into()),
            None,
            None,
            Some("更新内容".into()),
        )
        .unwrap();
        assert_has_global_norm("save_chapter", &res);

        // 4. reorder_chapters
        let res = reorder_chapters(
            app_str,
            &world.id,
            "main".into(),
            vec![ch2_id.clone(), ch1_id.clone()],
        )
        .unwrap();
        assert_has_global_norm("reorder_chapters", &res);

        // 5. delete_chapter
        let res = delete_chapter(app_str, &world.id, ch2_id).unwrap();
        assert_has_global_norm("delete_chapter", &res);

        // 6. create_branch
        let res = create_branch(
            app_str,
            &world.id,
            "支线甲".into(),
            None,
            None,
            None,
            "前提".into(),
            String::new(),
        )
        .unwrap();
        assert_has_global_norm("create_branch", &res);
        let branch_id = serde_json::from_str::<Value>(&res).unwrap()["created_branch_id"]
            .as_str()
            .unwrap()
            .to_string();

        // 7. update_branch
        let res = update_branch(
            app_str,
            &world.id,
            branch_id.clone(),
            "支线甲改".into(),
            None,
            None,
            None,
            "新前提".into(),
            String::new(),
        )
        .unwrap();
        assert_has_global_norm("update_branch", &res);

        // 8. delete_branch
        let res = delete_branch(app_str, &world.id, branch_id).unwrap();
        assert_has_global_norm("delete_branch", &res);

        let _ = fs::remove_dir_all(app_dir);
    }
}
