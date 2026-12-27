use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{Cursor, ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};
use serde_json::json;
use zip::ZipArchive;

use super::skills::{
    builtin_catalog_ref, builtin_skill_file_sha256, builtin_skill_references, is_builtin_skill_id,
    load_skill_doc, AgentSkillCategory, AgentSkillDoc, AgentSkillSummary, AgentSkillsCatalog,
};
use super::snapshot::{AgentProjectTarget, Project};
use crate::storage::{load_settings, now_iso_utc, validate_rel_path};
use crate::workspace::{
    atomic_write_contained, is_windows_reserved_device_name, resolve_contained_target,
};

pub const MAX_INSTRUCTIONS_PROMPT_BYTES: usize = 16 * 1024;
pub const MAX_INSTRUCTIONS_FILE_BYTES: usize = 512 * 1024;
pub const MAX_SKILL_FILE_BYTES: usize = 512 * 1024;
pub const MAX_SKILL_TOTAL_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_SKILL_FILE_COUNT: usize = 64;
const MAX_ZIP_SCAN_ENTRIES: usize = 2048;
pub const OVERRIDE_META_FILE: &str = "override-meta.json";
const CUSTOM_CATEGORY_ID: &str = "custom";
const ALLOWED_TEXT_EXTS: &[&str] = &["md", "txt", "yaml", "yml", "json"];
pub(crate) const CLIENT_HIDDEN_SKILL_IDS: &[&str] = &["ygg-play"];
pub(crate) const CLIENT_PLAY_BLOCKED_SKILL_MSG: &str =
    "客户端已内置独立的「扮演」模块，AI 助手不提供 ygg-play 技能；请切换至工作台「扮演」页面开始或继续扮演。";
pub(crate) const CLIENT_PLAY_BLOCKED_TOOL_MSG: &str =
    "客户端已内置独立的「扮演」模块，AI 助手不提供扮演会话工具；请切换至工作台「扮演」页面开始或继续扮演。";
pub(crate) const PLAY_TOOL_NAMES: &[&str] = &[
    "ygg_play_init_sandbox",
    "ygg_play_init_card",
    "ygg_play_context",
    "ygg_play_status",
    "ygg_play_bookkeeper_prompt",
    "ygg_play_commit",
    "ygg_play_rollback",
    "ygg_play_export",
    "ygg_play_config",
];

pub(crate) fn is_client_hidden_skill_id(skill_id: &str) -> bool {
    CLIENT_HIDDEN_SKILL_IDS.contains(&skill_id)
}

pub(crate) fn is_play_tool_name(name: &str) -> bool {
    PLAY_TOOL_NAMES.contains(&name)
}

pub(crate) fn filter_out_play_skills(catalog: &mut AgentSkillsCatalog) {
    catalog.skills.retain(|s| !is_client_hidden_skill_id(&s.id));
    let active_cats: BTreeSet<String> = catalog.skills.iter().map(|s| s.category.clone()).collect();
    catalog.categories.retain(|c| active_cats.contains(&c.id));
}

static IMPORT_SEQ: AtomicU64 = AtomicU64::new(1);

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuiltinOverrideMeta {
    pub base_tag: String,
    pub files: BTreeMap<String, String>,
    pub updated_at: String,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentExtensionSkillItem {
    pub id: String,
    pub category: String,
    pub display_name: String,
    pub summary: String,
    pub optional: bool,
    pub source: String,
    pub overridden: bool,
    pub override_active: bool,
    pub official_updated: bool,
    pub references: Vec<String>,
    pub base_tag: Option<String>,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentExtensionsOverview {
    pub allow_edit_builtin_skills: bool,
    pub tag: String,
    pub commit: String,
    pub bundle_sha256: String,
    pub categories: Vec<AgentSkillCategory>,
    pub skills: Vec<AgentExtensionSkillItem>,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillFileView {
    pub skill_id: String,
    pub source: String,
    pub path: String,
    pub reference_path: Option<String>,
    pub content: String,
    pub references: Vec<String>,
    pub overridden: bool,
    pub override_active: bool,
    pub official_updated: bool,
    pub allow_edit_builtin_skills: bool,
    pub is_official_view: bool,
    pub base_tag: Option<String>,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillImportResult {
    pub skill_id: String,
    pub display_name: String,
    pub summary: String,
    pub file_count: usize,
    pub references_count: usize,
    pub skipped_count: usize,
    pub skipped_files: Vec<String>,
    pub overwritten: bool,
}

#[flutter_rust_bridge::frb(ignore)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentInstructionsSnapshot {
    pub global_content: String,
    pub global_bytes: usize,
    pub project_content: Option<String>,
    pub project_bytes: usize,
    pub max_prompt_bytes: usize,
}

#[flutter_rust_bridge::frb(ignore)]
pub fn validate_custom_skill_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("技能 ID 长度须在 1 到 64 个字符之间".into());
    }
    let bytes = id.as_bytes();
    if !(bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit()) {
        return Err("技能 ID 须以小写字母或数字开头".into());
    }
    if !bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
    {
        return Err("技能 ID 仅允许小写字母、数字与连字符 -".into());
    }
    if id.starts_with("ygg-") {
        return Err("自定义技能 ID 禁止使用官方保留前缀 ygg-".into());
    }
    if is_windows_reserved_device_name(id) {
        return Err(format!("技能 ID 不能使用系统保留名：{id}"));
    }
    Ok(())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn is_allowed_text_ext(rel_path: &str) -> bool {
    Path::new(rel_path)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            let lower = ext.to_ascii_lowercase();
            ALLOWED_TEXT_EXTS.contains(&lower.as_str())
        })
}

fn check_safe_path_segment(seg: &str, raw: &str) -> Result<(), String> {
    if seg.is_empty()
        || seg == "."
        || seg == ".."
        || seg.starts_with('.')
        || seg.ends_with([' ', '.'])
        || seg
            .chars()
            .any(|c| c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        || is_windows_reserved_device_name(seg)
    {
        return Err(format!("路径包含非法段：{raw}"));
    }
    Ok(())
}

fn validate_raw_strict_rel_path(raw: &str) -> Result<String, String> {
    if raw.is_empty()
        || raw.contains('\0')
        || raw.contains('\\')
        || raw.starts_with('/')
        || raw.ends_with('/')
    {
        return Err(format!("非法相对路径：{raw}"));
    }
    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(format!("禁止盘符路径：{raw}"));
    }
    let mut parts = Vec::new();
    for seg in raw.split('/') {
        check_safe_path_segment(seg, raw)?;
        parts.push(seg);
    }
    Ok(parts.join("/"))
}

#[flutter_rust_bridge::frb(ignore)]
pub fn validate_skill_rel_path(raw: &str, allow_skill_md: bool) -> Result<String, String> {
    let norm = validate_raw_strict_rel_path(raw)?;
    if norm == "SKILL.md" {
        if allow_skill_md {
            return Ok(norm);
        }
        return Err("参考文档路径必须位于 references/ 下".into());
    }
    if norm == OVERRIDE_META_FILE || norm.starts_with("override-meta.") {
        return Err("不允许操作内部元数据文件".into());
    }
    let Some(rest) = norm.strip_prefix("references/") else {
        return Err(format!(
            "仅允许 SKILL.md 或 references/ 下的文本文件：{raw}"
        ));
    };
    if rest.is_empty() || !is_allowed_text_ext(rest) {
        return Err(format!(
            "仅支持 .md/.txt/.yaml/.yml/.json 纯文本参考文件：{raw}"
        ));
    }
    Ok(norm)
}

fn normalize_reference_arg(raw: &str) -> Result<String, String> {
    if raw.contains('\0') || raw.contains('\\') || raw.starts_with('/') {
        return Err(format!("非法参考路径：{raw}"));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("参考路径不能为空".into());
    }
    let mut candidate = trimmed.to_string();
    while let Some(rest) = candidate.strip_prefix("./") {
        candidate = rest.to_string();
    }
    let bytes = candidate.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(format!("禁止盘符路径：{raw}"));
    }
    let with_prefix = if candidate.starts_with("references/") {
        candidate
    } else {
        format!("references/{candidate}")
    };
    validate_skill_rel_path(&with_prefix, false)
}

fn unquote_yaml_scalar(raw: &str) -> String {
    let s = raw.trim();
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')))
    {
        let inner = &s[1..s.len() - 1];
        if s.starts_with('"') {
            return inner.replace("\\\"", "\"").replace("\\\\", "\\");
        }
        return inner.replace("''", "'");
    }
    s.to_string()
}

fn parse_skill_markdown(content: &str) -> (Option<String>, String) {
    let clean = content.strip_prefix('\u{feff}').unwrap_or(content);
    let lines: Vec<&str> = clean.lines().collect();
    let mut fm_name: Option<String> = None;
    let mut fm_desc: Option<String> = None;
    let mut body_start = 0usize;

    if lines.first().is_some_and(|line| line.trim() == "---") {
        if let Some(close_rel) = lines
            .iter()
            .skip(1)
            .position(|line| matches!(line.trim(), "---" | "..."))
        {
            let fm_lines = &lines[1..1 + close_rel];
            body_start = 2 + close_rel;
            let mut idx = 0;
            while idx < fm_lines.len() {
                let line = fm_lines[idx];
                if line.starts_with(' ') || line.starts_with('\t') || line.trim().is_empty() {
                    idx += 1;
                    continue;
                }
                if let Some((key, val)) = line.split_once(':') {
                    let key = key.trim();
                    let raw_val = val.trim();
                    if matches!(key, "name" | "description") {
                        let parsed = if matches!(raw_val, "|" | "|-" | "|+" | ">" | ">-" | ">+") {
                            let mut block = Vec::new();
                            idx += 1;
                            while idx < fm_lines.len() {
                                let sub = fm_lines[idx];
                                if sub.starts_with(' ') || sub.starts_with('\t') {
                                    block.push(sub.trim());
                                    idx += 1;
                                } else if sub.trim().is_empty() {
                                    block.push("");
                                    idx += 1;
                                } else {
                                    break;
                                }
                            }
                            block
                                .into_iter()
                                .filter(|s| !s.is_empty())
                                .collect::<Vec<_>>()
                                .join(" ")
                        } else {
                            idx += 1;
                            unquote_yaml_scalar(raw_val)
                        };
                        let trimmed = parsed.trim().to_string();
                        if !trimmed.is_empty() {
                            if key == "name" {
                                fm_name = Some(trimmed);
                            } else {
                                fm_desc = Some(trimmed);
                            }
                        }
                        continue;
                    }
                }
                idx += 1;
            }
        }
    }

    let description = if let Some(desc) = fm_desc {
        desc.split_whitespace().collect::<Vec<_>>().join(" ")
    } else {
        let mut para = Vec::new();
        let mut in_comment = false;
        for line in &lines[body_start..] {
            let trimmed = line.trim();
            if in_comment {
                if trimmed.contains("-->") {
                    in_comment = false;
                }
                continue;
            }
            if trimmed.starts_with("<!--") {
                if !trimmed.contains("-->") {
                    in_comment = true;
                }
                continue;
            }
            if trimmed.is_empty() {
                if !para.is_empty() {
                    break;
                }
                continue;
            }
            if trimmed.starts_with('#')
                || trimmed == "---"
                || trimmed == "***"
                || trimmed == "___"
                || trimmed.starts_with("```")
            {
                if !para.is_empty() {
                    break;
                }
                continue;
            }
            para.push(trimmed);
        }
        let joined = para.join(" ");
        let collapsed = joined.split_whitespace().collect::<Vec<_>>().join(" ");
        collapsed.chars().take(120).collect()
    };

    (fm_name, description)
}

fn ensure_agent_root_for_write(app_data_dir: &str) -> Result<PathBuf, String> {
    if app_data_dir.trim().is_empty() {
        return Err("应用数据目录不能为空".into());
    }
    let app_path = Path::new(app_data_dir);
    fs::create_dir_all(app_path).map_err(|e| format!("无法创建应用数据目录：{e}"))?;
    let canonical_app =
        fs::canonicalize(app_path).map_err(|e| format!("应用数据目录不可读：{e}"))?;
    let agent_dir = resolve_contained_target(&canonical_app, "agent")?;
    fs::create_dir_all(&agent_dir).map_err(|e| format!("无法创建扩展目录：{e}"))?;
    let canonical_agent =
        fs::canonicalize(&agent_dir).map_err(|e| format!("扩展目录不可读：{e}"))?;
    if !canonical_agent.starts_with(&canonical_app) {
        return Err("安全拦截：扩展目录越界".into());
    }
    Ok(canonical_agent)
}

fn agent_root_if_exists(app_data_dir: &str) -> Result<Option<PathBuf>, String> {
    if app_data_dir.trim().is_empty() {
        return Ok(None);
    }
    let app_path = Path::new(app_data_dir);
    if !app_path.exists() {
        return Ok(None);
    }
    let canonical_app =
        fs::canonicalize(app_path).map_err(|e| format!("应用数据目录不可读：{e}"))?;
    let agent_dir = resolve_contained_target(&canonical_app, "agent")?;
    match fs::symlink_metadata(&agent_dir) {
        Ok(meta) if meta.file_type().is_symlink() => Err("安全拦截：扩展目录不能为符号链接".into()),
        Ok(meta) if meta.is_dir() => Ok(Some(
            fs::canonicalize(&agent_dir).map_err(|e| format!("扩展目录不可读：{e}"))?,
        )),
        Ok(_) => Err("扩展目录路径不是文件夹".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("无法检查扩展目录：{e}")),
    }
}

fn read_utf8_limited(path: &Path, max_bytes: usize, label: &str) -> Result<String, String> {
    let meta = fs::symlink_metadata(path).map_err(|e| format!("无法读取 {label}：{e}"))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(format!("安全拦截：目标不是普通文件 {label}"));
    }
    if meta.len() > max_bytes as u64 {
        return Err(format!("文件超过大小上限（{max_bytes} 字节）：{label}"));
    }
    let bytes = fs::read(path).map_err(|e| format!("无法读取 {label}：{e}"))?;
    if bytes.len() > max_bytes {
        return Err(format!("文件超过大小上限（{max_bytes} 字节）：{label}"));
    }
    String::from_utf8(bytes).map_err(|_| format!("文件不是有效 UTF-8 文本：{label}"))
}

fn collect_skill_references_on_disk(skill_dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    let refs_dir = skill_dir.join("references");
    let meta = match fs::symlink_metadata(&refs_dir) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("无法读取 references 目录：{e}")),
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Ok(());
    }
    fn walk(base: &Path, current: &Path, out: &mut Vec<String>) -> Result<(), String> {
        let mut entries: Vec<_> = fs::read_dir(current)
            .map_err(|e| format!("无法遍历参考目录：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("无法读取参考目录项：{e}"))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            if name_str.starts_with('.') || name_str == OVERRIDE_META_FILE {
                continue;
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| format!("无法检查文件：{e}"))?;
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                walk(base, &path, out)?;
            } else if meta.is_file() {
                let rel = path
                    .strip_prefix(base)
                    .map_err(|_| "计算参考相对路径失败")?
                    .to_string_lossy()
                    .replace('\\', "/");
                if validate_skill_rel_path(&rel, false).is_ok() {
                    out.push(rel);
                }
            }
        }
        Ok(())
    }
    walk(skill_dir, &refs_dir, out)?;
    out.sort();
    Ok(())
}

struct CustomSkillEntry {
    id: String,
    display_name: String,
    summary: String,
    references: Vec<String>,
}

fn scan_custom_skills(app_data_dir: &str) -> Result<Vec<CustomSkillEntry>, String> {
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Ok(Vec::new());
    };
    let skills_root = resolve_contained_target(&agent_root, "skills")?;
    let meta = match fs::symlink_metadata(&skills_root) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("无法读取自定义技能目录：{e}")),
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Ok(Vec::new());
    }
    let mut entries: Vec<_> = fs::read_dir(&skills_root)
        .map_err(|e| format!("无法遍历自定义技能目录：{e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("无法读取自定义技能目录项：{e}"))?;
    entries.sort_by_key(|e| e.file_name());

    let mut out = Vec::new();
    for entry in entries {
        let name = entry.file_name();
        let Some(id) = name.to_str() else { continue };
        if id.starts_with('.') || validate_custom_skill_id(id).is_err() {
            continue;
        }
        let dir = entry.path();
        let dir_meta = match fs::symlink_metadata(&dir) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
            continue;
        }
        let skill_md = dir.join("SKILL.md");
        let Ok(content) = read_utf8_limited(&skill_md, MAX_SKILL_FILE_BYTES, "SKILL.md") else {
            continue;
        };
        let (fm_name, summary) = parse_skill_markdown(&content);
        let display_name = fm_name.unwrap_or_else(|| id.to_string());
        let mut references = Vec::new();
        let _ = collect_skill_references_on_disk(&dir, &mut references);
        out.push(CustomSkillEntry {
            id: id.to_string(),
            display_name,
            summary,
            references,
        });
    }
    Ok(out)
}

struct BuiltinOverrideStatus {
    overridden: bool,
    official_updated: bool,
    base_tag: Option<String>,
    override_skill_md: Option<String>,
}

fn inspect_builtin_override(
    app_data_dir: &str,
    skill_id: &str,
) -> Result<BuiltinOverrideStatus, String> {
    let empty = BuiltinOverrideStatus {
        overridden: false,
        official_updated: false,
        base_tag: None,
        override_skill_md: None,
    };
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Ok(empty);
    };
    let dir_rel = format!("overrides/{skill_id}");
    let override_dir = resolve_contained_target(&agent_root, &dir_rel)?;
    let dir_meta = match fs::symlink_metadata(&override_dir) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(empty),
        Err(e) => return Err(format!("无法检查覆写目录：{e}")),
    };
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Ok(empty);
    }

    let official_refs = builtin_skill_references(skill_id)?;
    let mut present_files: Vec<String> = Vec::new();
    let mut override_skill_md: Option<String> = None;

    let skill_md_path = override_dir.join("SKILL.md");
    if let Ok(meta) = fs::symlink_metadata(&skill_md_path) {
        if !meta.file_type().is_symlink() && meta.is_file() {
            if let Ok(text) = read_utf8_limited(&skill_md_path, MAX_SKILL_FILE_BYTES, "SKILL.md") {
                present_files.push("SKILL.md".to_string());
                override_skill_md = Some(text);
            }
        }
    }

    for rel in &official_refs {
        if let Ok(target) = resolve_contained_target(&override_dir, rel) {
            if let Ok(meta) = fs::symlink_metadata(&target) {
                if !meta.file_type().is_symlink() && meta.is_file() {
                    present_files.push(rel.clone());
                }
            }
        }
    }

    if present_files.is_empty() {
        return Ok(empty);
    }

    let meta_path = override_dir.join(OVERRIDE_META_FILE);
    let parsed_meta: Option<BuiltinOverrideMeta> = fs::symlink_metadata(&meta_path)
        .ok()
        .filter(|m| !m.file_type().is_symlink() && m.is_file())
        .and_then(|_| fs::read_to_string(&meta_path).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok());

    let mut official_updated = false;
    match &parsed_meta {
        None => {
            official_updated = true;
        }
        Some(meta) => {
            for rel in &present_files {
                let current_sha = builtin_skill_file_sha256(skill_id, rel)?;
                if meta.files.get(rel).map(String::as_str) != Some(current_sha.as_str()) {
                    official_updated = true;
                    break;
                }
            }
        }
    }

    Ok(BuiltinOverrideStatus {
        overridden: true,
        official_updated,
        base_tag: parsed_meta.map(|m| m.base_tag),
        override_skill_md,
    })
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn effective_skills_catalog_with_options(
    app_data_dir: &str,
    allow_edit_builtin_skills: bool,
    include_play: bool,
) -> Result<AgentSkillsCatalog, String> {
    let mut catalog = builtin_catalog_ref()?.clone();
    if !include_play {
        filter_out_play_skills(&mut catalog);
    }
    if allow_edit_builtin_skills {
        for skill in &mut catalog.skills {
            if let Ok(status) = inspect_builtin_override(app_data_dir, &skill.id) {
                if let Some(override_md) = status.override_skill_md {
                    let (_, desc) = parse_skill_markdown(&override_md);
                    if !desc.is_empty() {
                        skill.summary = desc;
                    }
                }
            }
        }
    }

    let custom_skills = scan_custom_skills(app_data_dir)?;
    if !custom_skills.is_empty() {
        catalog.categories.push(AgentSkillCategory {
            id: CUSTOM_CATEGORY_ID.into(),
            display_name: "自定义技能".into(),
            description: "由创作者在应用内创建或导入的自定义技能。".into(),
            optional: false,
        });
        for item in custom_skills {
            catalog.skills.push(AgentSkillSummary {
                id: item.id,
                category: CUSTOM_CATEGORY_ID.into(),
                display_name: item.display_name,
                summary: item.summary,
                optional: false,
            });
        }
    }
    Ok(catalog)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn effective_skills_catalog(
    app_data_dir: &str,
    allow_edit_builtin_skills: bool,
) -> Result<AgentSkillsCatalog, String> {
    effective_skills_catalog_with_options(app_data_dir, allow_edit_builtin_skills, false)
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn load_effective_skill_doc_with_options(
    app_data_dir: &str,
    allow_edit_builtin_skills: bool,
    skill_id: &str,
    reference_path: Option<&str>,
    include_play: bool,
) -> Result<AgentSkillDoc, String> {
    if !include_play && is_client_hidden_skill_id(skill_id) {
        return Err(CLIENT_PLAY_BLOCKED_SKILL_MSG.into());
    }
    if is_builtin_skill_id(skill_id) {
        let mut doc = load_skill_doc(skill_id, reference_path)?;
        if allow_edit_builtin_skills {
            if let Some(agent_root) = agent_root_if_exists(app_data_dir)? {
                let target_rel = doc.reference_path.as_deref().unwrap_or("SKILL.md");
                let rel = format!("overrides/{skill_id}/{target_rel}");
                if let Ok(override_path) = resolve_contained_target(&agent_root, &rel) {
                    if let Ok(meta) = fs::symlink_metadata(&override_path) {
                        if !meta.file_type().is_symlink() && meta.is_file() {
                            doc.content = read_utf8_limited(
                                &override_path,
                                MAX_SKILL_FILE_BYTES,
                                target_rel,
                            )?;
                        }
                    }
                }
            }
        }
        return Ok(doc);
    }

    if validate_custom_skill_id(skill_id).is_ok() {
        let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
            return Err("未知 Skill ID".into());
        };
        let skill_dir = resolve_contained_target(&agent_root, &format!("skills/{skill_id}"))?;
        let skill_md_path = resolve_contained_target(&skill_dir, "SKILL.md")?;
        if !skill_md_path.is_file() {
            return Err("未知 Skill ID".into());
        }
        let mut references = Vec::new();
        collect_skill_references_on_disk(&skill_dir, &mut references)?;
        let normalized_ref = reference_path.map(normalize_reference_arg).transpose()?;
        let target_rel = normalized_ref.as_deref().unwrap_or("SKILL.md");
        if let Some(ref ref_p) = normalized_ref {
            if !references.contains(ref_p) {
                return Err("未知 Skill 参考资料".into());
            }
        }
        let target_path = resolve_contained_target(&skill_dir, target_rel)?;
        let content = read_utf8_limited(&target_path, MAX_SKILL_FILE_BYTES, target_rel)?;
        return Ok(AgentSkillDoc {
            skill_id: skill_id.into(),
            reference_path: normalized_ref,
            content,
            references,
        });
    }

    Err("未知 Skill ID".into())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn load_effective_skill_doc(
    app_data_dir: &str,
    allow_edit_builtin_skills: bool,
    skill_id: &str,
    reference_path: Option<&str>,
) -> Result<AgentSkillDoc, String> {
    load_effective_skill_doc_with_options(
        app_data_dir,
        allow_edit_builtin_skills,
        skill_id,
        reference_path,
        false,
    )
}

#[flutter_rust_bridge::frb(ignore)]
pub fn extensions_overview(app_data_dir: &str) -> Result<AgentExtensionsOverview, String> {
    let settings = load_settings(app_data_dir).unwrap_or_default();
    let allow_edit = settings.allow_edit_builtin_skills;
    let builtin = builtin_catalog_ref()?;
    let visible_builtin_skills: Vec<&AgentSkillSummary> = builtin
        .skills
        .iter()
        .filter(|s| !is_client_hidden_skill_id(&s.id))
        .collect();
    let active_builtin_cats: BTreeSet<&str> = visible_builtin_skills
        .iter()
        .map(|s| s.category.as_str())
        .collect();

    let mut categories = vec![AgentSkillCategory {
        id: CUSTOM_CATEGORY_ID.into(),
        display_name: "自定义技能".into(),
        description: "创作者自建或导入的技能包。".into(),
        optional: false,
    }];
    categories.extend(
        builtin
            .categories
            .iter()
            .filter(|c| active_builtin_cats.contains(c.id.as_str()))
            .cloned(),
    );

    let mut skills = Vec::new();
    for item in scan_custom_skills(app_data_dir)? {
        skills.push(AgentExtensionSkillItem {
            id: item.id,
            category: CUSTOM_CATEGORY_ID.into(),
            display_name: item.display_name,
            summary: item.summary,
            optional: false,
            source: "custom".into(),
            overridden: false,
            override_active: false,
            official_updated: false,
            references: item.references,
            base_tag: None,
        });
    }

    for skill in visible_builtin_skills {
        let status = inspect_builtin_override(app_data_dir, &skill.id)?;
        let refs = builtin_skill_references(&skill.id)?;
        let summary = if allow_edit {
            status
                .override_skill_md
                .as_deref()
                .map(parse_skill_markdown)
                .map(|(_, desc)| desc)
                .filter(|d| !d.is_empty())
                .unwrap_or_else(|| skill.summary.clone())
        } else {
            skill.summary.clone()
        };
        skills.push(AgentExtensionSkillItem {
            id: skill.id.clone(),
            category: skill.category.clone(),
            display_name: skill.display_name.clone(),
            summary,
            optional: skill.optional,
            source: "builtin".into(),
            overridden: status.overridden,
            override_active: status.overridden && allow_edit,
            official_updated: status.official_updated,
            references: refs,
            base_tag: status.base_tag,
        });
    }

    Ok(AgentExtensionsOverview {
        allow_edit_builtin_skills: allow_edit,
        tag: builtin.tag.clone(),
        commit: builtin.commit.clone(),
        bundle_sha256: builtin.bundle_sha256.clone(),
        categories,
        skills,
    })
}

#[flutter_rust_bridge::frb(ignore)]
pub fn extensions_overview_json(app_data_dir: &str) -> Result<String, String> {
    serde_json::to_string(&extensions_overview(app_data_dir)?).map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn read_skill_file(
    app_data_dir: &str,
    skill_id: &str,
    reference_path: Option<&str>,
    official_only: bool,
) -> Result<AgentSkillFileView, String> {
    if is_client_hidden_skill_id(skill_id) {
        return Err(CLIENT_PLAY_BLOCKED_SKILL_MSG.into());
    }
    let settings = load_settings(app_data_dir).unwrap_or_default();
    let allow_edit = settings.allow_edit_builtin_skills;

    if is_builtin_skill_id(skill_id) {
        let status = inspect_builtin_override(app_data_dir, skill_id)?;
        let doc = if official_only || !allow_edit {
            load_skill_doc(skill_id, reference_path)?
        } else {
            load_effective_skill_doc(app_data_dir, true, skill_id, reference_path)?
        };
        let path = doc
            .reference_path
            .clone()
            .unwrap_or_else(|| "SKILL.md".into());
        return Ok(AgentSkillFileView {
            skill_id: skill_id.into(),
            source: "builtin".into(),
            path,
            reference_path: doc.reference_path,
            content: doc.content,
            references: doc.references,
            overridden: status.overridden,
            override_active: status.overridden && allow_edit,
            official_updated: status.official_updated,
            allow_edit_builtin_skills: allow_edit,
            is_official_view: official_only || !allow_edit || !status.overridden,
            base_tag: status.base_tag,
        });
    }

    if official_only {
        return Err("仅内置技能支持查看官方版本".into());
    }

    let doc = load_effective_skill_doc(app_data_dir, allow_edit, skill_id, reference_path)?;
    let path = doc
        .reference_path
        .clone()
        .unwrap_or_else(|| "SKILL.md".into());
    Ok(AgentSkillFileView {
        skill_id: skill_id.into(),
        source: "custom".into(),
        path,
        reference_path: doc.reference_path,
        content: doc.content,
        references: doc.references,
        overridden: false,
        override_active: false,
        official_updated: false,
        allow_edit_builtin_skills: allow_edit,
        is_official_view: false,
        base_tag: None,
    })
}

#[flutter_rust_bridge::frb(ignore)]
pub fn read_skill_file_json(
    app_data_dir: &str,
    skill_id: &str,
    reference_path: Option<&str>,
    official_only: bool,
) -> Result<String, String> {
    serde_json::to_string(&read_skill_file(
        app_data_dir,
        skill_id,
        reference_path,
        official_only,
    )?)
    .map_err(|e| e.to_string())
}

fn check_custom_skill_budget(
    skill_dir: &Path,
    next_rel: &str,
    next_bytes_len: usize,
) -> Result<(), String> {
    if next_bytes_len > MAX_SKILL_FILE_BYTES {
        return Err(format!("单文件大小超过 512 KB 上限：{next_rel}"));
    }
    let mut existing: BTreeMap<String, usize> = BTreeMap::new();
    let skill_md = skill_dir.join("SKILL.md");
    if let Ok(meta) = fs::symlink_metadata(&skill_md) {
        if !meta.file_type().is_symlink() && meta.is_file() {
            existing.insert("SKILL.md".into(), meta.len() as usize);
        }
    }
    let mut refs = Vec::new();
    if skill_dir.is_dir() {
        collect_skill_references_on_disk(skill_dir, &mut refs)?;
    }
    for rel in refs {
        if let Ok(path) = resolve_contained_target(skill_dir, &rel) {
            if let Ok(meta) = fs::symlink_metadata(&path) {
                if !meta.file_type().is_symlink() && meta.is_file() {
                    existing.insert(rel, meta.len() as usize);
                }
            }
        }
    }
    existing.insert(next_rel.to_string(), next_bytes_len);
    if existing.len() > MAX_SKILL_FILE_COUNT {
        return Err(format!("单个技能文件数超过 {MAX_SKILL_FILE_COUNT} 个上限"));
    }
    let total: usize = existing.values().sum();
    if total > MAX_SKILL_TOTAL_BYTES {
        return Err("单个技能总大小超过 4 MB 上限".into());
    }
    Ok(())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn save_custom_skill_file(
    app_data_dir: &str,
    skill_id: &str,
    rel_path: &str,
    content: &str,
) -> Result<String, String> {
    validate_custom_skill_id(skill_id)?;
    let norm = validate_skill_rel_path(rel_path, true)?;
    let agent_root = ensure_agent_root_for_write(app_data_dir)?;
    let skill_dir = resolve_contained_target(&agent_root, &format!("skills/{skill_id}"))?;
    if norm != "SKILL.md" && !skill_dir.join("SKILL.md").is_file() {
        return Err("请先创建并保存技能主文档 SKILL.md".into());
    }
    check_custom_skill_budget(&skill_dir, &norm, content.len())?;
    let target_rel = format!("skills/{skill_id}/{norm}");
    atomic_write_contained(&agent_root, &target_rel, content.as_bytes())?;

    let mut references = Vec::new();
    collect_skill_references_on_disk(&skill_dir, &mut references)?;
    serde_json::to_string(&json!({
        "ok": true,
        "skill_id": skill_id,
        "path": norm,
        "references": references,
    }))
    .map_err(|e| e.to_string())
}

fn prune_empty_dirs_up_to(stop_root: &Path, start_dir: Option<&Path>) {
    let mut cur = start_dir;
    while let Some(dir) = cur {
        if dir == stop_root || !dir.starts_with(stop_root) {
            break;
        }
        match fs::remove_dir(dir) {
            Ok(()) => cur = dir.parent(),
            Err(_) => break,
        }
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub fn delete_custom_skill_reference(
    app_data_dir: &str,
    skill_id: &str,
    reference_path: &str,
) -> Result<(), String> {
    validate_custom_skill_id(skill_id)?;
    let norm = normalize_reference_arg(reference_path)?;
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Err("自定义技能不存在".into());
    };
    let skill_dir = resolve_contained_target(&agent_root, &format!("skills/{skill_id}"))?;
    let target = resolve_contained_target(&skill_dir, &norm)?;
    if !target.is_file() {
        return Err(format!("参考文档不存在：{norm}"));
    }
    fs::remove_file(&target).map_err(|e| format!("无法删除参考文档：{e}"))?;
    prune_empty_dirs_up_to(&skill_dir, target.parent());
    Ok(())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn delete_custom_skill(app_data_dir: &str, skill_id: &str) -> Result<(), String> {
    validate_custom_skill_id(skill_id)?;
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Ok(());
    };
    let skill_dir = resolve_contained_target(&agent_root, &format!("skills/{skill_id}"))?;
    match fs::symlink_metadata(&skill_dir) {
        Ok(meta) if meta.file_type().is_symlink() => Err("安全拦截：禁止删除符号链接目录".into()),
        Ok(meta) if meta.is_dir() => {
            fs::remove_dir_all(&skill_dir).map_err(|e| format!("无法删除自定义技能：{e}"))
        }
        Ok(_) => Err("目标不是自定义技能目录".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("无法检查自定义技能目录：{e}")),
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub fn save_builtin_override_file(
    app_data_dir: &str,
    skill_id: &str,
    rel_path: &str,
    content: &str,
) -> Result<String, String> {
    if is_client_hidden_skill_id(skill_id) {
        return Err(CLIENT_PLAY_BLOCKED_SKILL_MSG.into());
    }
    let settings = load_settings(app_data_dir)?;
    if !settings.allow_edit_builtin_skills {
        return Err("未开启「允许编辑内置技能」设置，禁止修改内置技能".into());
    }
    if !is_builtin_skill_id(skill_id) {
        return Err("未知内置 Skill ID".into());
    }
    let norm = validate_skill_rel_path(rel_path, true)?;
    let official_refs = builtin_skill_references(skill_id)?;
    if norm != "SKILL.md" && !official_refs.contains(&norm) {
        return Err(format!("内置技能仅支持编辑既有文档：{norm}"));
    }
    if content.len() > MAX_SKILL_FILE_BYTES {
        return Err("单文件大小超过 512 KB 上限".into());
    }

    let official_sha = builtin_skill_file_sha256(skill_id, &norm)?;
    let official_tag = builtin_catalog_ref()?.tag.clone();
    let agent_root = ensure_agent_root_for_write(app_data_dir)?;
    let target_rel = format!("overrides/{skill_id}/{norm}");
    atomic_write_contained(&agent_root, &target_rel, content.as_bytes())?;

    let meta_rel = format!("overrides/{skill_id}/{OVERRIDE_META_FILE}");
    let meta_path = resolve_contained_target(&agent_root, &meta_rel)?;
    let mut meta: BuiltinOverrideMeta = fs::read_to_string(&meta_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_else(|| BuiltinOverrideMeta {
            base_tag: official_tag.clone(),
            files: BTreeMap::new(),
            updated_at: now_iso_utc(),
        });
    meta.base_tag = official_tag.clone();
    meta.files.insert(norm.clone(), official_sha);
    meta.updated_at = now_iso_utc();
    let meta_json =
        serde_json::to_string_pretty(&meta).map_err(|e| format!("序列化覆写元数据失败：{e}"))?;
    atomic_write_contained(&agent_root, &meta_rel, format!("{meta_json}\n").as_bytes())?;

    serde_json::to_string(&json!({
        "ok": true,
        "skill_id": skill_id,
        "path": norm,
        "base_tag": official_tag,
    }))
    .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn reset_builtin_override(app_data_dir: &str, skill_id: &str) -> Result<(), String> {
    if is_client_hidden_skill_id(skill_id) {
        return Err(CLIENT_PLAY_BLOCKED_SKILL_MSG.into());
    }
    if !is_builtin_skill_id(skill_id) {
        return Err("未知内置 Skill ID".into());
    }
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Ok(());
    };
    let override_dir = resolve_contained_target(&agent_root, &format!("overrides/{skill_id}"))?;
    match fs::symlink_metadata(&override_dir) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err("安全拦截：禁止删除符号链接覆写目录".into())
        }
        Ok(meta) if meta.is_dir() => {
            fs::remove_dir_all(&override_dir).map_err(|e| format!("无法恢复默认技能：{e}"))
        }
        Ok(_) => Err("覆写目标不是目录".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("无法检查覆写目录：{e}")),
    }
}

fn validate_zip_import_entry_name(
    raw_name: &str,
    unix_mode: Option<u32>,
) -> Result<String, String> {
    if let Some(mode) = unix_mode {
        if (mode & 0o170000) == 0o120000 {
            return Err(format!("安全拦截：ZIP 包含符号链接 {raw_name}"));
        }
    }
    if raw_name.contains('\0') {
        return Err("安全拦截：路径包含空字节".into());
    }
    if raw_name.starts_with('/') || raw_name.starts_with('\\') {
        return Err(format!("安全拦截：禁止绝对路径 {raw_name}"));
    }
    if raw_name.contains('\\') {
        return Err(format!("安全拦截：禁止反斜杠路径 {raw_name}"));
    }
    let trimmed = raw_name.trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(format!("安全拦截：禁止盘符路径 {raw_name}"));
    }
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(format!("安全拦截：路径包含越界或空段 {raw_name}"));
        }
    }
    Ok(trimmed.to_string())
}

fn is_ignored_import_path(rel: &str) -> bool {
    rel.starts_with("__MACOSX/")
        || rel == "__MACOSX"
        || rel.split('/').any(|seg| seg.starts_with('.'))
}

fn check_case_collisions(paths: impl Iterator<Item = String>) -> Result<(), String> {
    let mut seen: BTreeMap<String, String> = BTreeMap::new();
    for path in paths {
        let folded = path.to_ascii_lowercase();
        if let Some(prev) = seen.insert(folded, path.clone()) {
            return Err(format!(
                "安全拦截：存在仅大小写不同的重名文件（{prev} / {path}）"
            ));
        }
    }
    Ok(())
}

fn install_staged_custom_skill(
    app_data_dir: &str,
    skill_id: &str,
    files: BTreeMap<String, String>,
    skipped_files: Vec<String>,
    overwrite: bool,
) -> Result<AgentSkillImportResult, String> {
    validate_custom_skill_id(skill_id)?;
    let skill_md = files
        .get("SKILL.md")
        .ok_or_else(|| "导入内容缺少 SKILL.md 主文档".to_string())?;
    if files.len() > MAX_SKILL_FILE_COUNT {
        return Err(format!("单个技能文件数超过 {MAX_SKILL_FILE_COUNT} 个上限"));
    }
    let total_bytes: usize = files.values().map(String::len).sum();
    if total_bytes > MAX_SKILL_TOTAL_BYTES {
        return Err("单个技能总大小超过 4 MB 上限".into());
    }
    check_case_collisions(files.keys().cloned())?;

    let (fm_name, summary) = parse_skill_markdown(skill_md);
    let display_name = fm_name.unwrap_or_else(|| skill_id.to_string());

    let agent_root = ensure_agent_root_for_write(app_data_dir)?;
    let skills_root = resolve_contained_target(&agent_root, "skills")?;
    fs::create_dir_all(&skills_root).map_err(|e| format!("无法创建自定义技能目录：{e}"))?;

    let dest = resolve_contained_target(&agent_root, &format!("skills/{skill_id}"))?;
    let already_exists = fs::symlink_metadata(&dest).is_ok();
    if already_exists && !overwrite {
        return Err(format!(
            "skill_already_exists: 自定义技能 {skill_id} 已存在"
        ));
    }

    let seq = IMPORT_SEQ.fetch_add(1, Ordering::Relaxed);
    let stage_name = format!(".import-stage-{}-{seq}", std::process::id());
    let stage_dir = skills_root.join(&stage_name);
    fs::create_dir_all(&stage_dir).map_err(|e| format!("无法创建导入暂存目录：{e}"))?;

    let stage_result: Result<(), String> = (|| {
        let canonical_stage =
            fs::canonicalize(&stage_dir).map_err(|e| format!("暂存目录不可读：{e}"))?;
        for (rel, content) in &files {
            atomic_write_contained(&canonical_stage, rel, content.as_bytes())?;
        }
        if already_exists {
            let meta =
                fs::symlink_metadata(&dest).map_err(|e| format!("无法检查目标技能目录：{e}"))?;
            if meta.file_type().is_symlink() {
                return Err("安全拦截：目标技能目录不能为符号链接".into());
            }
            fs::remove_dir_all(&dest).map_err(|e| format!("无法替换已有自定义技能：{e}"))?;
        }
        fs::rename(&stage_dir, &dest).map_err(|e| format!("无法提交导入的自定义技能：{e}"))?;
        Ok(())
    })();

    if let Err(err) = stage_result {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err(err);
    }

    let file_count = files.len();
    let references_count = files
        .keys()
        .filter(|k| k.starts_with("references/"))
        .count();
    Ok(AgentSkillImportResult {
        skill_id: skill_id.to_string(),
        display_name,
        summary,
        file_count,
        references_count,
        skipped_count: skipped_files.len(),
        skipped_files,
        overwritten: already_exists,
    })
}

fn infer_skill_id(
    override_id: Option<&str>,
    container_hint: Option<&str>,
    skill_md_content: &str,
) -> Result<String, String> {
    if let Some(id) = override_id.map(str::trim).filter(|s| !s.is_empty()) {
        validate_custom_skill_id(id)?;
        return Ok(id.to_string());
    }
    let mut hint_err: Option<String> = None;
    if let Some(hint) = container_hint.map(str::trim).filter(|s| !s.is_empty()) {
        if hint.to_ascii_lowercase().starts_with("ygg-") {
            return Err("自定义技能 ID 禁止使用官方保留前缀 ygg-".into());
        }
        if !hint.eq_ignore_ascii_case("skill") {
            match validate_custom_skill_id(hint) {
                Ok(()) => return Ok(hint.to_string()),
                Err(err) => hint_err = Some(err),
            }
        }
    }
    let (fm_name, _) = parse_skill_markdown(skill_md_content);
    if let Some(name) = fm_name {
        validate_custom_skill_id(&name)?;
        return Ok(name);
    }
    if let Some(err) = hint_err {
        return Err(err);
    }
    Err("请提供合法的技能 ID（小写字母、数字与连字符，不得以 ygg- 开头）".into())
}

fn import_from_zip_bytes(
    app_data_dir: &str,
    zip_bytes: &[u8],
    zip_file_stem: Option<&str>,
    skill_id_override: Option<&str>,
    overwrite: bool,
) -> Result<AgentSkillImportResult, String> {
    let mut archive =
        ZipArchive::new(Cursor::new(zip_bytes)).map_err(|e| format!("无效的 ZIP 压缩包：{e}"))?;
    if archive.len() > MAX_ZIP_SCAN_ENTRIES {
        return Err("安全拦截：ZIP 条目数量超过上限".into());
    }

    let mut raw_indices: Vec<(String, usize)> = Vec::new();
    let mut skipped_files: Vec<String> = Vec::new();

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("读取 ZIP 条目失败：{e}"))?;
        let raw_name = entry.name().to_string();
        if entry.is_symlink() {
            return Err(format!("安全拦截：ZIP 包含符号链接 {raw_name}"));
        }
        let clean = validate_zip_import_entry_name(&raw_name, entry.unix_mode())?;
        if entry.is_dir() || clean.is_empty() {
            continue;
        }
        if is_ignored_import_path(&clean) {
            skipped_files.push(clean);
            continue;
        }
        for seg in clean.split('/') {
            if is_windows_reserved_device_name(seg) {
                return Err(format!("安全拦截：路径包含系统保留名 {raw_name}"));
            }
        }
        raw_indices.push((clean, i));
    }

    if raw_indices.is_empty() {
        return Err("ZIP 压缩包中没有可导入的文件".into());
    }

    // 自动剥离单层顶层包裹目录
    let has_root_skill_md = raw_indices.iter().any(|(p, _)| p == "SKILL.md");
    let mut wrapper_dir: Option<String> = None;
    let normalized_indices: Vec<(String, usize)> = if !has_root_skill_md {
        let roots: BTreeSet<&str> = raw_indices
            .iter()
            .filter_map(|(p, _)| p.split('/').next())
            .collect();
        if roots.len() == 1 && raw_indices.iter().all(|(p, _)| p.contains('/')) {
            let root = roots.into_iter().next().unwrap().to_string();
            let prefix = format!("{root}/");
            wrapper_dir = Some(root);
            raw_indices
                .into_iter()
                .filter_map(|(p, idx)| p.strip_prefix(&prefix).map(|rest| (rest.to_string(), idx)))
                .collect()
        } else {
            raw_indices
        }
    } else {
        raw_indices
    };

    let mut files: BTreeMap<String, String> = BTreeMap::new();
    let mut total_bytes: usize = 0;

    for (rel, idx) in normalized_indices {
        let Ok(valid_rel) = validate_skill_rel_path(&rel, true) else {
            skipped_files.push(rel);
            continue;
        };
        if files.len() >= MAX_SKILL_FILE_COUNT {
            return Err(format!("单个技能文件数超过 {MAX_SKILL_FILE_COUNT} 个上限"));
        }
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("读取 ZIP 条目失败：{e}"))?;
        if entry.size() > MAX_SKILL_FILE_BYTES as u64 {
            return Err(format!("单文件超过 512 KB 上限：{valid_rel}"));
        }
        let mut buf = Vec::new();
        entry
            .take((MAX_SKILL_FILE_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|e| format!("解压 ZIP 文件失败 {valid_rel}：{e}"))?;
        if buf.len() > MAX_SKILL_FILE_BYTES {
            return Err(format!("解压后单文件超过 512 KB 上限：{valid_rel}"));
        }
        total_bytes = total_bytes.saturating_add(buf.len());
        if total_bytes > MAX_SKILL_TOTAL_BYTES {
            return Err("单个技能总大小超过 4 MB 上限".into());
        }
        let text = String::from_utf8(buf)
            .map_err(|_| format!("文件不是合法 UTF-8 纯文本：{valid_rel}"))?;
        if files.insert(valid_rel.clone(), text).is_some() {
            return Err(format!("ZIP 中存在重复路径：{valid_rel}"));
        }
    }

    let skill_md = files
        .get("SKILL.md")
        .ok_or_else(|| "ZIP 压缩包中未找到 SKILL.md".to_string())?;
    let hint = wrapper_dir.as_deref().or(zip_file_stem);
    let skill_id = infer_skill_id(skill_id_override, hint, skill_md)?;
    install_staged_custom_skill(app_data_dir, &skill_id, files, skipped_files, overwrite)
}

fn import_from_markdown_bytes(
    app_data_dir: &str,
    md_bytes: &[u8],
    file_stem: Option<&str>,
    skill_id_override: Option<&str>,
    overwrite: bool,
) -> Result<AgentSkillImportResult, String> {
    if md_bytes.len() > MAX_SKILL_FILE_BYTES {
        return Err("单文件大小超过 512 KB 上限".into());
    }
    let text = String::from_utf8(md_bytes.to_vec())
        .map_err(|_| "文件不是合法 UTF-8 纯文本".to_string())?;
    let skill_id = infer_skill_id(skill_id_override, file_stem, &text)?;
    let mut files = BTreeMap::new();
    files.insert("SKILL.md".to_string(), text);
    install_staged_custom_skill(app_data_dir, &skill_id, files, Vec::new(), overwrite)
}

fn import_from_directory(
    app_data_dir: &str,
    dir_path: &Path,
    skill_id_override: Option<&str>,
    overwrite: bool,
) -> Result<AgentSkillImportResult, String> {
    let root_meta = fs::symlink_metadata(dir_path).map_err(|e| format!("无法读取导入目录：{e}"))?;
    if root_meta.file_type().is_symlink() {
        return Err("安全拦截：导入目录不能为符号链接".into());
    }
    if !root_meta.is_dir() {
        return Err("目标路径不是目录".into());
    }
    let canonical_src =
        fs::canonicalize(dir_path).map_err(|e| format!("无法规范化导入目录：{e}"))?;

    let mut raw_paths: Vec<(String, PathBuf)> = Vec::new();
    let mut skipped_files: Vec<String> = Vec::new();

    fn walk_import_dir(
        base: &Path,
        current: &Path,
        raw_paths: &mut Vec<(String, PathBuf)>,
        skipped: &mut Vec<String>,
        visited_count: &mut usize,
    ) -> Result<(), String> {
        let mut entries: Vec<_> = fs::read_dir(current)
            .map_err(|e| format!("无法读取目录：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("无法遍历目录项：{e}"))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            *visited_count += 1;
            if *visited_count > MAX_ZIP_SCAN_ENTRIES {
                return Err("安全拦截：导入目录条目数超过上限".into());
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| format!("无法检查目录项：{e}"))?;
            if meta.file_type().is_symlink() {
                return Err(format!(
                    "安全拦截：导入目录包含符号链接 {}",
                    path.file_name().and_then(|s| s.to_str()).unwrap_or("")
                ));
            }
            let rel = path
                .strip_prefix(base)
                .map_err(|_| "计算相对路径失败")?
                .to_string_lossy()
                .replace('\\', "/");
            if is_ignored_import_path(&rel) {
                skipped.push(rel);
                continue;
            }
            for seg in rel.split('/') {
                if is_windows_reserved_device_name(seg) {
                    return Err(format!("安全拦截：路径包含系统保留名 {rel}"));
                }
            }
            if meta.is_dir() {
                walk_import_dir(base, &path, raw_paths, skipped, visited_count)?;
            } else if meta.is_file() {
                raw_paths.push((rel, path));
            }
        }
        Ok(())
    }

    let mut visited = 0usize;
    walk_import_dir(
        &canonical_src,
        &canonical_src,
        &mut raw_paths,
        &mut skipped_files,
        &mut visited,
    )?;

    if raw_paths.is_empty() {
        return Err("导入目录为空".into());
    }

    let has_root_skill_md = raw_paths.iter().any(|(p, _)| p == "SKILL.md");
    let mut wrapper_dir: Option<String> = None;
    let normalized_paths: Vec<(String, PathBuf)> = if !has_root_skill_md {
        let roots: BTreeSet<&str> = raw_paths
            .iter()
            .filter_map(|(p, _)| p.split('/').next())
            .collect();
        if roots.len() == 1 && raw_paths.iter().all(|(p, _)| p.contains('/')) {
            let root = roots.into_iter().next().unwrap().to_string();
            let prefix = format!("{root}/");
            wrapper_dir = Some(root);
            raw_paths
                .into_iter()
                .filter_map(|(p, full)| {
                    p.strip_prefix(&prefix).map(|rest| (rest.to_string(), full))
                })
                .collect()
        } else {
            raw_paths
        }
    } else {
        raw_paths
    };

    let mut files: BTreeMap<String, String> = BTreeMap::new();
    let mut total_bytes: usize = 0;

    for (rel, full_path) in normalized_paths {
        let Ok(valid_rel) = validate_skill_rel_path(&rel, true) else {
            skipped_files.push(rel);
            continue;
        };
        if files.len() >= MAX_SKILL_FILE_COUNT {
            return Err(format!("单个技能文件数超过 {MAX_SKILL_FILE_COUNT} 个上限"));
        }
        let text = read_utf8_limited(&full_path, MAX_SKILL_FILE_BYTES, &valid_rel)?;
        total_bytes = total_bytes.saturating_add(text.len());
        if total_bytes > MAX_SKILL_TOTAL_BYTES {
            return Err("单个技能总大小超过 4 MB 上限".into());
        }
        files.insert(valid_rel, text);
    }

    let skill_md = files
        .get("SKILL.md")
        .ok_or_else(|| "所选目录中未找到 SKILL.md".to_string())?;
    let dir_name = canonical_src.file_name().and_then(|s| s.to_str());
    let hint = wrapper_dir.as_deref().or(dir_name);
    let skill_id = infer_skill_id(skill_id_override, hint, skill_md)?;
    install_staged_custom_skill(app_data_dir, &skill_id, files, skipped_files, overwrite)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn import_custom_skill(
    app_data_dir: &str,
    source_path: Option<&str>,
    file_name: Option<&str>,
    bytes: Option<&[u8]>,
    skill_id_override: Option<&str>,
    overwrite: bool,
) -> Result<AgentSkillImportResult, String> {
    if let Some(raw_bytes) = bytes {
        let name = file_name.unwrap_or("").trim();
        let lower = name.to_ascii_lowercase();
        let is_zip =
            lower.ends_with(".zip") || (raw_bytes.len() >= 4 && &raw_bytes[..4] == b"PK\x03\x04");
        let stem = Path::new(name).file_stem().and_then(|s| s.to_str());
        return if is_zip {
            import_from_zip_bytes(app_data_dir, raw_bytes, stem, skill_id_override, overwrite)
        } else {
            if !lower.is_empty() && !lower.ends_with(".md") {
                return Err("仅支持导入 .md 或 .zip 技能文件".into());
            }
            import_from_markdown_bytes(app_data_dir, raw_bytes, stem, skill_id_override, overwrite)
        };
    }

    let raw_path = source_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "请提供待导入的文件夹、.md 或 .zip 文件".to_string())?;
    if raw_path.contains('\0') {
        return Err("安全拦截：导入路径包含空字节".into());
    }
    let path = Path::new(raw_path);
    let meta = fs::symlink_metadata(path).map_err(|e| format!("无法访问导入路径：{e}"))?;
    if meta.file_type().is_symlink() {
        return Err("安全拦截：禁止导入符号链接".into());
    }
    if meta.is_dir() {
        return import_from_directory(app_data_dir, path, skill_id_override, overwrite);
    }
    if !meta.is_file() {
        return Err("导入目标必须是文件夹、.md 或 .zip 文件".into());
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let stem = path.file_stem().and_then(|s| s.to_str());
    match ext.as_str() {
        "zip" => {
            if meta.len() > (MAX_SKILL_TOTAL_BYTES as u64) * 2 {
                return Err("ZIP 压缩包体积超过导入上限".into());
            }
            let data = fs::read(path).map_err(|e| format!("读取 ZIP 文件失败：{e}"))?;
            import_from_zip_bytes(app_data_dir, &data, stem, skill_id_override, overwrite)
        }
        "md" => {
            if meta.len() > MAX_SKILL_FILE_BYTES as u64 {
                return Err("单文件大小超过 512 KB 上限".into());
            }
            let data = fs::read(path).map_err(|e| format!("读取 Markdown 文件失败：{e}"))?;
            // 若直接选择某目录下的 SKILL.md，尝试用其父目录名作候选 ID
            let hint = if stem.is_some_and(|s| s.eq_ignore_ascii_case("skill")) {
                path.parent()
                    .and_then(|p| p.file_name())
                    .and_then(|s| s.to_str())
            } else {
                stem
            };
            import_from_markdown_bytes(app_data_dir, &data, hint, skill_id_override, overwrite)
        }
        _ => Err("仅支持导入文件夹、.md 或 .zip 技能包".into()),
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub fn import_custom_skill_json(
    app_data_dir: &str,
    source_path: Option<&str>,
    file_name: Option<&str>,
    bytes: Option<&[u8]>,
    skill_id_override: Option<&str>,
    overwrite: bool,
) -> Result<String, String> {
    serde_json::to_string(&import_custom_skill(
        app_data_dir,
        source_path,
        file_name,
        bytes,
        skill_id_override,
        overwrite,
    )?)
    .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn read_global_instructions(app_data_dir: &str) -> Result<String, String> {
    let Some(agent_root) = agent_root_if_exists(app_data_dir)? else {
        return Ok(String::new());
    };
    let path = resolve_contained_target(&agent_root, "AGENTS.md")?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err("安全拦截：全局 AGENTS.md 不能为符号链接".into())
        }
        Ok(meta) if meta.is_file() => {
            read_utf8_limited(&path, MAX_INSTRUCTIONS_FILE_BYTES, "AGENTS.md")
        }
        Ok(_) => Err("全局 AGENTS.md 不是普通文件".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("无法读取全局 AGENTS.md：{e}")),
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn read_project_instructions(project: &Project) -> Result<String, String> {
    let (_, path) = project.resolve("AGENTS.md")?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err("安全拦截：作品 AGENTS.md 不能为符号链接".into())
        }
        Ok(meta) if meta.is_file() => {
            read_utf8_limited(&path, MAX_INSTRUCTIONS_FILE_BYTES, "AGENTS.md")
        }
        Ok(_) => Err("作品 AGENTS.md 不是普通文件".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("无法读取作品 AGENTS.md：{e}")),
    }
}

#[flutter_rust_bridge::frb(ignore)]
pub fn truncate_instructions_for_prompt(raw: &str) -> Option<String> {
    if raw.trim().is_empty() {
        return None;
    }
    if raw.len() <= MAX_INSTRUCTIONS_PROMPT_BYTES {
        return Some(raw.to_string());
    }
    let end = raw.floor_char_boundary(MAX_INSTRUCTIONS_PROMPT_BYTES);
    Some(format!(
        "{}\n\n[提示：指令内容超过 16 KB 上限，已按 UTF-8 字符边界截断。]",
        &raw[..end]
    ))
}

#[flutter_rust_bridge::frb(ignore)]
pub fn load_instructions(
    app_data_dir: &str,
    target: Option<&AgentProjectTarget>,
) -> Result<AgentInstructionsSnapshot, String> {
    let global_content = read_global_instructions(app_data_dir)?;
    let global_bytes = global_content.len();
    let project_content = match target {
        Some(t) => {
            let project = Project::open(app_data_dir, t)?;
            Some(read_project_instructions(&project)?)
        }
        None => None,
    };
    let project_bytes = project_content.as_deref().map_or(0, str::len);
    Ok(AgentInstructionsSnapshot {
        global_content,
        global_bytes,
        project_content,
        project_bytes,
        max_prompt_bytes: MAX_INSTRUCTIONS_PROMPT_BYTES,
    })
}

#[flutter_rust_bridge::frb(ignore)]
pub fn load_instructions_json(
    app_data_dir: &str,
    target: Option<&AgentProjectTarget>,
) -> Result<String, String> {
    serde_json::to_string(&load_instructions(app_data_dir, target)?).map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn save_instructions(
    app_data_dir: &str,
    scope: &str,
    target: Option<&AgentProjectTarget>,
    content: &str,
) -> Result<String, String> {
    if content.len() > MAX_INSTRUCTIONS_FILE_BYTES {
        return Err("指令文件超过 512 KB 大小上限".into());
    }
    match scope {
        "global" => {
            if content.trim().is_empty() {
                if let Some(agent_root) = agent_root_if_exists(app_data_dir)? {
                    let path = resolve_contained_target(&agent_root, "AGENTS.md")?;
                    match fs::remove_file(&path) {
                        Ok(()) => {}
                        Err(e) if e.kind() == ErrorKind::NotFound => {}
                        Err(e) => return Err(format!("无法清理全局 AGENTS.md：{e}")),
                    }
                }
            } else {
                let agent_root = ensure_agent_root_for_write(app_data_dir)?;
                atomic_write_contained(&agent_root, "AGENTS.md", content.as_bytes())?;
            }
        }
        "project" => {
            let target = target.ok_or("未指定当前作品")?;
            let project = Project::open(app_data_dir, target)?;
            let _lock = project.lock()?;
            let (_, path) = project.resolve("AGENTS.md")?;
            if content.trim().is_empty() {
                match fs::remove_file(&path) {
                    Ok(()) => {}
                    Err(e) if e.kind() == ErrorKind::NotFound => {}
                    Err(e) => return Err(format!("无法清理作品 AGENTS.md：{e}")),
                }
            } else {
                atomic_write_contained(&project.root, "AGENTS.md", content.as_bytes())?;
            }
        }
        _ => return Err(format!("不支持的指令作用域：{scope}")),
    }

    let _ = validate_rel_path("AGENTS.md");
    serde_json::to_string(&json!({
        "ok": true,
        "scope": scope,
        "bytes": content.len(),
        "max_prompt_bytes": MAX_INSTRUCTIONS_PROMPT_BYTES,
    }))
    .map_err(|e| e.to_string())
}

/// 供 WebDAV 同步模块校验 `<appDataDir>/agent/` 下的相对路径白名单。
#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn supported_agent_sync_path(path: &str) -> bool {
    if path.is_empty() || path.contains('\\') || path.contains('\0') {
        return false;
    }
    if path.split('/').any(|name| {
        name.is_empty()
            || name.starts_with('.')
            || name.ends_with(['~', ' ', '.'])
            || name.ends_with(".tmp")
            || name
                .chars()
                .any(|c| c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
            || is_windows_reserved_device_name(name)
    }) {
        return false;
    }
    if is_exact_or_conflict_name(path, "AGENTS", "md") {
        return true;
    }
    if let Some(rest) = path.strip_prefix("skills/") {
        let Some((skill_id, inner)) = rest.split_once('/') else {
            return false;
        };
        if validate_custom_skill_id(skill_id).is_err() {
            return false;
        }
        if is_exact_or_conflict_name(inner, "SKILL", "md") {
            return true;
        }
        if let Some(ref_tail) = inner.strip_prefix("references/") {
            return !ref_tail.is_empty() && is_allowed_text_ext(ref_tail);
        }
        return false;
    }
    if let Some(rest) = path.strip_prefix("overrides/") {
        let Some((skill_id, inner)) = rest.split_once('/') else {
            return false;
        };
        if !is_builtin_skill_id(skill_id) {
            return false;
        }
        if is_exact_or_conflict_name(inner, "SKILL", "md")
            || is_exact_or_conflict_name(inner, "override-meta", "json")
        {
            return true;
        }
        if let Some(ref_tail) = inner.strip_prefix("references/") {
            return !ref_tail.is_empty() && is_allowed_text_ext(ref_tail);
        }
        return false;
    }
    false
}

fn is_exact_or_conflict_name(name: &str, stem: &str, ext: &str) -> bool {
    if name.contains('/') {
        return false;
    }
    if name == format!("{stem}.{ext}") {
        return true;
    }
    let prefix = format!("{stem}.conflict-");
    let suffix = format!(".{ext}");
    let Some(mid) = name
        .strip_prefix(&prefix)
        .and_then(|rest| rest.strip_suffix(&suffix))
    else {
        return false;
    };
    is_valid_conflict_stamp(mid)
}

fn is_valid_conflict_stamp(raw: &str) -> bool {
    let parts: Vec<&str> = raw.split('-').collect();
    match parts.as_slice() {
        [date, time] => {
            date.len() == 8
                && time.len() == 6
                && date.bytes().chain(time.bytes()).all(|b| b.is_ascii_digit())
        }
        [date, time, seq] => {
            date.len() == 8
                && time.len() == 6
                && !seq.is_empty()
                && seq.len() <= 4
                && date
                    .bytes()
                    .chain(time.bytes())
                    .chain(seq.bytes())
                    .all(|b| b.is_ascii_digit())
        }
        _ => false,
    }
}
