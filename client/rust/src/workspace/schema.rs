use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const DIR_WORLDBOOK_EN: &str = "worldbook";
pub const DIR_WORLDBOOK_ZH: &str = "世界书";

pub const DIR_NOVEL_EN: &str = "novel";
pub const DIR_NOVEL_ZH: &str = "小说";

pub const DIR_GUIDELINES_EN: &str = "guidelines";
pub const DIR_GUIDELINES_ZH: &str = "规范";

pub const DIR_MAPS_EN: &str = "maps";
pub const DIR_MAPS_ZH: &str = "地图";

pub const DIR_APPEARANCE_EN: &str = "appearance";
pub const DIR_APPEARANCE_ZH: &str = "外观";

pub const DIR_AUTHOR_EN: &str = "author";
pub const DIR_AUTHOR_ZH: &str = "作者资料";

pub const DIR_REFERENCE_EN: &str = "reference";
pub const DIR_REFERENCE_ZH: &str = "来源资料";

pub const FILE_CARD_EN: &str = "card.yaml";
pub const FILE_CARD_ZH: &str = "卡面.yaml";

pub const FILE_CONFIG: &str = "yggdrasill.yaml";
pub const FILE_AGENTS: &str = "AGENTS.md";

pub const REFERENCE_READONLY_ERR: &str =
    "reference/ (来源资料/) is a read-only reference directory; write notes and worldbuilding output to author/ or worldbook/ (为只读原作参考目录，请将通读与构筑产物写入 author/ 或 worldbook/)";

pub const WORLDBOOK_FIXED_ROOTS_EN: [&str; 3] = ["characters", "history", "settings"];
pub const WORLDBOOK_FIXED_ROOTS_ZH: [&str; 3] = ["角色", "历史", "设定"];

pub const GUIDELINES_CATEGORIES_EN: [&str; 3] = ["rules", "styles", "narrators"];
pub const GUIDELINES_CATEGORIES_ZH: [&str; 3] = ["文本规范", "文风", "旁白"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProjectSlot {
    pub id: &'static str,
    pub en: &'static str,
    pub zh: &'static str,
    pub is_dir: bool,
}

pub const TOP_DIR_SLOTS: &[ProjectSlot] = &[
    ProjectSlot {
        id: "worldbook",
        en: DIR_WORLDBOOK_EN,
        zh: DIR_WORLDBOOK_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "appearance",
        en: DIR_APPEARANCE_EN,
        zh: DIR_APPEARANCE_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "novel",
        en: DIR_NOVEL_EN,
        zh: DIR_NOVEL_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "maps",
        en: DIR_MAPS_EN,
        zh: DIR_MAPS_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "guidelines",
        en: DIR_GUIDELINES_EN,
        zh: DIR_GUIDELINES_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "author",
        en: DIR_AUTHOR_EN,
        zh: DIR_AUTHOR_ZH,
        is_dir: true,
    },
    ProjectSlot {
        id: "reference",
        en: DIR_REFERENCE_EN,
        zh: DIR_REFERENCE_ZH,
        is_dir: true,
    },
];

pub const TOP_FILE_SLOTS: &[ProjectSlot] = &[ProjectSlot {
    id: "card",
    en: FILE_CARD_EN,
    zh: FILE_CARD_ZH,
    is_dir: false,
}];

pub const ALL_TOP_DIRS: &[&str] = &[
    DIR_WORLDBOOK_EN,
    DIR_WORLDBOOK_ZH,
    DIR_APPEARANCE_EN,
    DIR_APPEARANCE_ZH,
    DIR_NOVEL_EN,
    DIR_NOVEL_ZH,
    DIR_MAPS_EN,
    DIR_MAPS_ZH,
    DIR_GUIDELINES_EN,
    DIR_GUIDELINES_ZH,
    DIR_AUTHOR_EN,
    DIR_AUTHOR_ZH,
    DIR_REFERENCE_EN,
    DIR_REFERENCE_ZH,
];

pub const ALL_TOP_FILES: &[&str] = &[FILE_CARD_EN, FILE_CARD_ZH, FILE_CONFIG, FILE_AGENTS];

fn path_exists_no_follow(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

pub fn format_dir_conflict_err(en: &str, zh: &str) -> String {
    format!(
        "目录.双语冲突：同一项目根内同时存在 {en}/ 与 {zh}/ (Bilingual slot conflict: both {en}/ and {zh}/ exist)"
    )
}

pub fn format_file_conflict_err(en: &str, zh: &str) -> String {
    format!(
        "文件.双语冲突：同一项目根内同时存在 {en} 与 {zh} (Bilingual slot conflict: both {en} and {zh} exist)"
    )
}

/// Checks for bilingual slot conflicts across all top-level directories and `card.yaml`/`卡面.yaml`.
pub fn check_top_slot_conflicts(root: &Path) -> Result<(), String> {
    for slot in TOP_DIR_SLOTS {
        if path_exists_no_follow(&root.join(slot.en)) && path_exists_no_follow(&root.join(slot.zh))
        {
            return Err(format_dir_conflict_err(slot.en, slot.zh));
        }
    }
    for slot in TOP_FILE_SLOTS {
        if path_exists_no_follow(&root.join(slot.en)) && path_exists_no_follow(&root.join(slot.zh))
        {
            return Err(format_file_conflict_err(slot.en, slot.zh));
        }
    }
    Ok(())
}

/// Checks for bilingual top-level slot conflicts in an in-memory path map.
pub fn check_top_slot_conflicts_in_map<V>(files: &BTreeMap<String, V>) -> Result<(), String> {
    for slot in TOP_DIR_SLOTS {
        let en_prefix = format!("{}/", slot.en);
        let zh_prefix = format!("{}/", slot.zh);
        let has_en = files
            .keys()
            .any(|k| k == slot.en || k.starts_with(&en_prefix));
        let has_zh = files
            .keys()
            .any(|k| k == slot.zh || k.starts_with(&zh_prefix));
        if has_en && has_zh {
            return Err(format_dir_conflict_err(slot.en, slot.zh));
        }
    }
    for slot in TOP_FILE_SLOTS {
        if files.contains_key(slot.en) && files.contains_key(slot.zh) {
            return Err(format_file_conflict_err(slot.en, slot.zh));
        }
    }
    Ok(())
}

/// Resolves an existing top-level directory slot, failing if both English and Chinese exist.
pub fn resolve_slot_dir(
    root: &Path,
    en: &'static str,
    zh: &'static str,
) -> Result<Option<&'static str>, String> {
    let has_en = path_exists_no_follow(&root.join(en));
    let has_zh = path_exists_no_follow(&root.join(zh));
    if has_en && has_zh {
        return Err(format_dir_conflict_err(en, zh));
    }
    if has_en {
        Ok(Some(en))
    } else if has_zh {
        Ok(Some(zh))
    } else {
        Ok(None)
    }
}

/// Resolves an existing top-level file slot, failing if both English and Chinese exist.
pub fn resolve_slot_file(
    root: &Path,
    en: &'static str,
    zh: &'static str,
) -> Result<Option<&'static str>, String> {
    let has_en = path_exists_no_follow(&root.join(en));
    let has_zh = path_exists_no_follow(&root.join(zh));
    if has_en && has_zh {
        return Err(format_file_conflict_err(en, zh));
    }
    if has_en {
        Ok(Some(en))
    } else if has_zh {
        Ok(Some(zh))
    } else {
        Ok(None)
    }
}

/// Returns true when the project root clearly uses the legacy Chinese layout
/// (no canonical English top-level slots present, and at least one legacy Chinese slot present).
pub fn is_legacy_zh_project(root: &Path) -> bool {
    let has_any_en = TOP_DIR_SLOTS
        .iter()
        .any(|s| path_exists_no_follow(&root.join(s.en)))
        || path_exists_no_follow(&root.join(FILE_CARD_EN));
    if has_any_en {
        return false;
    }
    [
        DIR_WORLDBOOK_ZH,
        DIR_NOVEL_ZH,
        DIR_GUIDELINES_ZH,
        DIR_MAPS_ZH,
        DIR_APPEARANCE_ZH,
        DIR_AUTHOR_ZH,
        DIR_REFERENCE_ZH,
        FILE_CARD_ZH,
    ]
    .iter()
    .any(|name| path_exists_no_follow(&root.join(name)))
}

/// Resolves a top-level directory slot for write operations:
/// - fails on bilingual conflict;
/// - returns the existing slot if present;
/// - otherwise keeps legacy Chinese for legacy Chinese projects, or defaults to canonical English.
pub fn resolve_slot_dir_for_write(
    root: &Path,
    en: &'static str,
    zh: &'static str,
) -> Result<&'static str, String> {
    if let Some(existing) = resolve_slot_dir(root, en, zh)? {
        return Ok(existing);
    }
    if is_legacy_zh_project(root) {
        Ok(zh)
    } else {
        Ok(en)
    }
}

/// Same as [`resolve_slot_dir_for_write`] for top-level file slots (e.g. `card.yaml` / `卡面.yaml`).
pub fn resolve_slot_file_for_write(
    root: &Path,
    en: &'static str,
    zh: &'static str,
) -> Result<&'static str, String> {
    if let Some(existing) = resolve_slot_file(root, en, zh)? {
        return Ok(existing);
    }
    if is_legacy_zh_project(root) {
        Ok(zh)
    } else {
        Ok(en)
    }
}

/// Resolves a top-level directory slot from an in-memory map, failing on conflict.
pub fn resolve_slot_dir_in_map<V>(
    files: &BTreeMap<String, V>,
    en: &'static str,
    zh: &'static str,
) -> Result<Option<&'static str>, String> {
    let en_prefix = format!("{en}/");
    let zh_prefix = format!("{zh}/");
    let has_en = files.keys().any(|k| k == en || k.starts_with(&en_prefix));
    let has_zh = files.keys().any(|k| k == zh || k.starts_with(&zh_prefix));
    if has_en && has_zh {
        return Err(format_dir_conflict_err(en, zh));
    }
    if has_en {
        Ok(Some(en))
    } else if has_zh {
        Ok(Some(zh))
    } else {
        Ok(None)
    }
}

pub fn has_prefix_dir(rel: &str, dir: &str) -> bool {
    rel.starts_with(dir) && rel.as_bytes().get(dir.len()) == Some(&b'/')
}

pub fn strip_slot_prefix<'a>(rel: &'a str, en: &str, zh: &str) -> Option<&'a str> {
    if let Some(rest) = rel.strip_prefix(en).and_then(|s| s.strip_prefix('/')) {
        return Some(rest);
    }
    rel.strip_prefix(zh).and_then(|s| s.strip_prefix('/'))
}

pub fn is_worldbook_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_WORLDBOOK_EN) || has_prefix_dir(rel, DIR_WORLDBOOK_ZH)
}

pub fn is_novel_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_NOVEL_EN) || has_prefix_dir(rel, DIR_NOVEL_ZH)
}

pub fn is_guidelines_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_GUIDELINES_EN) || has_prefix_dir(rel, DIR_GUIDELINES_ZH)
}

pub fn is_maps_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_MAPS_EN) || has_prefix_dir(rel, DIR_MAPS_ZH)
}

pub fn is_appearance_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_APPEARANCE_EN) || has_prefix_dir(rel, DIR_APPEARANCE_ZH)
}

pub fn is_author_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_AUTHOR_EN) || has_prefix_dir(rel, DIR_AUTHOR_ZH)
}

pub fn is_reference_path(rel: &str) -> bool {
    has_prefix_dir(rel, DIR_REFERENCE_EN) || has_prefix_dir(rel, DIR_REFERENCE_ZH)
}

pub fn is_card_file(rel: &str) -> bool {
    rel == FILE_CARD_EN || rel == FILE_CARD_ZH
}

pub fn is_engine_input_path(rel: &str) -> bool {
    is_worldbook_path(rel) || is_card_file(rel) || rel == FILE_CONFIG
}

pub fn is_author_export_path(rel: &str) -> bool {
    rel.starts_with("author/exports/")
        || rel.starts_with("author/export/")
        || rel.starts_with("作者资料/导出/")
}

pub fn is_novel_export_path(rel: &str) -> bool {
    rel.starts_with("novel/exports/")
        || rel.starts_with("novel/export/")
        || rel.starts_with("小说/导出/")
}

pub fn is_managed_top_dir_name(name: &str) -> bool {
    ALL_TOP_DIRS.contains(&name)
}

pub fn is_worldbook_dir_name(name: &str) -> bool {
    name == DIR_WORLDBOOK_EN || name == DIR_WORLDBOOK_ZH
}

pub fn section_for_rel(rel: &str) -> &'static str {
    if is_worldbook_path(rel) {
        DIR_WORLDBOOK_EN
    } else if is_card_file(rel) {
        FILE_CARD_EN
    } else if is_appearance_path(rel) {
        DIR_APPEARANCE_EN
    } else if is_novel_path(rel) {
        DIR_NOVEL_EN
    } else if is_maps_path(rel) {
        DIR_MAPS_EN
    } else if is_guidelines_path(rel) {
        DIR_GUIDELINES_EN
    } else if is_author_path(rel) {
        DIR_AUTHOR_EN
    } else if is_reference_path(rel) {
        DIR_REFERENCE_EN
    } else if rel == FILE_CONFIG {
        FILE_CONFIG
    } else if rel == FILE_AGENTS {
        FILE_AGENTS
    } else {
        "other"
    }
}

pub fn card_face_title_and_desc(
    files: &BTreeMap<String, String>,
) -> (Option<String>, Option<String>) {
    let face_raw = files.get(FILE_CARD_EN).or_else(|| files.get(FILE_CARD_ZH));
    let Some(face_raw) = face_raw else {
        return (None, None);
    };
    let mut title = None;
    let mut desc = None;
    for line in face_raw.lines() {
        let trimmed = line.trim();
        if title.is_none() {
            if let Some(rest) = trimmed
                .strip_prefix("name:")
                .or_else(|| trimmed.strip_prefix("名称:"))
            {
                let v = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                if !v.is_empty() {
                    title = Some(v);
                }
            }
        }
        if desc.is_none() {
            if let Some(rest) = trimmed
                .strip_prefix("description:")
                .or_else(|| trimmed.strip_prefix("描述:"))
            {
                let v = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                if !v.is_empty() && v != "|-" && v != "|" && v != ">" {
                    desc = Some(v);
                }
            }
        }
    }
    (title, desc)
}

pub fn guidelines_config_rel(dir_name: &str) -> &'static str {
    if dir_name == DIR_GUIDELINES_ZH {
        "规范/配置.yaml"
    } else {
        "guidelines/config.yaml"
    }
}

pub fn guidelines_category_dir_name(cat_zh: &str, use_en: bool) -> &'static str {
    if !use_en {
        return match cat_zh {
            "文本规范" => "文本规范",
            "文风" => "文风",
            "旁白" => "旁白",
            _ => "文本规范",
        };
    }
    match cat_zh {
        "文本规范" => "rules",
        "文风" => "styles",
        "旁白" => "narrators",
        _ => "rules",
    }
}

/// Returns `(en_rel, zh_rel)` for the default `maps/` or `地图/` prefix check.
pub fn resolve_maps_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_MAPS_EN, DIR_MAPS_ZH)
}

pub fn resolve_worldbook_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_WORLDBOOK_EN, DIR_WORLDBOOK_ZH)
}

pub fn resolve_novel_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_NOVEL_EN, DIR_NOVEL_ZH)
}

pub fn resolve_guidelines_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_GUIDELINES_EN, DIR_GUIDELINES_ZH)
}

pub fn resolve_appearance_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_APPEARANCE_EN, DIR_APPEARANCE_ZH)
}

pub fn resolve_reference_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_REFERENCE_EN, DIR_REFERENCE_ZH)
}

pub fn resolve_author_dir_for_write(root: &Path) -> Result<&'static str, String> {
    resolve_slot_dir_for_write(root, DIR_AUTHOR_EN, DIR_AUTHOR_ZH)
}
