use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::engine;
use crate::storage::{local_binding_root, world_dir};
use crate::workspace::{
    atomic_write_contained, is_windows_reserved_device_name, resolve_contained_target,
    resolve_project_root, schema,
};

pub const NORMS_CATEGORIES: [&str; 3] = ["文本规范", "文风", "旁白"];
pub const NORMS_CONFIG_REL: &str = "规范/配置.yaml";
pub const GUIDELINES_CONFIG_REL: &str = "guidelines/config.yaml";
pub const ST_PRESET_MAX_BYTES: usize = 16 * 1024 * 1024;

pub(crate) fn is_english_guidelines_dir(dir_name: &str) -> bool {
    dir_name != schema::DIR_GUIDELINES_ZH
}

pub(crate) fn config_rel_for_dir(dir_name: &str) -> &'static str {
    schema::guidelines_config_rel(dir_name)
}

pub(crate) fn preset_rel_for_dir(dir_name: &str, cat_zh: &str, safe_name: &str) -> String {
    let use_en = is_english_guidelines_dir(dir_name);
    let cat_dir = schema::guidelines_category_dir_name(cat_zh, use_en);
    format!("{dir_name}/{cat_dir}/{safe_name}.md")
}

fn norm_binding_to_en(val: &str, is_text_norms: bool) -> String {
    let trimmed = val.trim();
    match (is_text_norms, trimmed) {
        (true, "" | "关闭" | "off" | "none") => "off".to_string(),
        (true, "内置默认" | "builtin") => "builtin".to_string(),
        (false, "" | "不限定" | "unrestricted" | "off" | "none") => "unrestricted".to_string(),
        _ => trimmed.to_string(),
    }
}

pub(crate) fn stringify_config_for_dir(
    dir_name: &str,
    text_norms: &str,
    style_preset: &str,
) -> Result<String, String> {
    if is_english_guidelines_dir(dir_name) {
        let wr = norm_binding_to_en(text_norms, true);
        let st = norm_binding_to_en(style_preset, false);
        let mut map = serde_json::Map::new();
        map.insert("writing_rules".to_string(), Value::String(wr));
        map.insert("style".to_string(), Value::String(st));
        let yaml_raw = engine::novel_stringify_yaml_core(Value::Object(map).to_string())?;
        let yaml = serde_json::from_str::<String>(&yaml_raw).unwrap_or(yaml_raw);
        return Ok(if yaml.ends_with('\n') {
            yaml
        } else {
            format!("{yaml}\n")
        });
    }
    stringify_config_via_engine(text_norms, style_preset)
}

fn map_meta_keys_to_en(meta_json: &str) -> Result<String, String> {
    let parsed: Value = if meta_json.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(meta_json).map_err(|e| format!("解析预设元数据 JSON 失败：{e}"))?
    };
    let Some(obj) = parsed.as_object() else {
        return Ok("{}".to_string());
    };
    let mut out = serde_json::Map::new();
    for (k, v) in obj {
        let mapped = match k.as_str() {
            "标题" => "title",
            "简介" => "summary",
            "人称" => "pov",
            "篇幅" => "length",
            "称呼" => "name",
            "身份" => "identity",
            "性格立场" => "personality",
            "口吻" => "tone",
            other => other,
        };
        out.insert(mapped.to_string(), v.clone());
    }
    serde_json::to_string(&Value::Object(out)).map_err(|e| format!("序列化预设元数据失败：{e}"))
}

pub(crate) fn stringify_preset_for_dir(
    dir_name: &str,
    cat_zh: &str,
    meta_json: &str,
    body: &str,
) -> Result<String, String> {
    if is_english_guidelines_dir(dir_name) {
        let en_meta_raw = map_meta_keys_to_en(meta_json)?;
        let en_meta: serde_json::Map<String, Value> =
            serde_json::from_str(&en_meta_raw).unwrap_or_default();
        let clean_body = body.replace("\r\n", "\n").replace('\r', "\n");
        let clean_body = clean_body.trim();
        let filtered: serde_json::Map<String, Value> = en_meta
            .into_iter()
            .filter(|(_, v)| match v {
                Value::Null => false,
                Value::String(s) => !s.trim().is_empty(),
                _ => true,
            })
            .collect();
        if filtered.is_empty() {
            return Ok(if clean_body.is_empty() {
                String::new()
            } else {
                format!("{clean_body}\n")
            });
        }
        let yaml_raw = engine::novel_stringify_yaml_core(Value::Object(filtered).to_string())?;
        let yaml = serde_json::from_str::<String>(&yaml_raw).unwrap_or(yaml_raw);
        let yaml_trim = yaml.trim_end();
        return Ok(if clean_body.is_empty() {
            format!("---\n{yaml_trim}\n---\n")
        } else {
            format!("---\n{yaml_trim}\n---\n\n{clean_body}\n")
        });
    }
    stringify_preset_via_engine(cat_zh, meta_json, body)
}

pub fn global_norms_root(app_data_dir: &str) -> PathBuf {
    Path::new(app_data_dir).join("norms")
}

pub fn normalize_category(raw: &str) -> Result<&'static str, String> {
    let key = raw.trim();
    let lower = key.to_ascii_lowercase();
    match (key, lower.as_str()) {
        ("文本规范", _)
        | (
            _,
            "text-norms" | "text_norms" | "textnorms" | "norms" | "rules" | "writing_rules"
            | "writing-rules",
        ) => Ok("文本规范"),
        ("文风", _) | (_, "style" | "styles") => Ok("文风"),
        ("旁白", _) | (_, "narrator" | "narrators" | "narrator-persona" | "narratorpersona") => {
            Ok("旁白")
        }
        _ => Err(format!(
            "未知预设分类「{raw}」，可选值：rules / styles / narrators (文本规范 / 文风 / 旁白)"
        )),
    }
}

pub fn is_valid_preset_filename(file_name: &str) -> bool {
    if !file_name.ends_with(".md") && !file_name.ends_with(".MD") {
        return false;
    }
    let stem = &file_name[..file_name.len() - 3];
    !(stem.is_empty()
        || stem.len() > 120
        || stem.starts_with('.')
        || stem.ends_with(['.', ' ', '~'])
        || stem.contains("..")
        || stem.chars().any(|c| {
            c.is_control()
                || matches!(
                    c,
                    '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\u{7f}'
                )
        })
        || is_windows_reserved_device_name(stem))
}

/// 校验同步路径是否为合法的应用级全局预设相对路径：`<分类>/<预设名>.md`（兼容中英文分类目录）。
pub fn supported_global_norms_sync_path(rel: &str) -> bool {
    if rel.contains('\\') || rel.contains('\0') {
        return false;
    }
    let mut parts = rel.split('/');
    let Some(cat) = parts.next() else {
        return false;
    };
    let Some(file) = parts.next() else {
        return false;
    };
    if parts.next().is_some() {
        return false;
    }
    if !NORMS_CATEGORIES.contains(&cat) && !schema::GUIDELINES_CATEGORIES_EN.contains(&cat) {
        return false;
    }
    is_valid_preset_filename(file)
}

fn ensure_not_symlink(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(format!("安全拦截：禁止访问符号链接路径 {}", path.display()));
            }
            Ok(true)
        }
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(false),
        Err(err) => Err(format!("读取路径元数据失败 {}：{err}", path.display())),
    }
}

fn read_utf8_no_symlink(path: &Path) -> Result<Option<String>, String> {
    if !ensure_not_symlink(path)? {
        return Ok(None);
    }
    let meta = fs::symlink_metadata(path).map_err(|e| format!("读取文件元数据失败：{e}"))?;
    if !meta.is_file() {
        return Ok(None);
    }
    let text = fs::read_to_string(path).map_err(|e| format!("读取预设文件失败：{e}"))?;
    Ok(Some(text))
}

fn collect_category_dir(
    dir_root: &Path,
    category: &str,
    prefix: &str,
    out: &mut BTreeMap<String, String>,
) -> Result<(), String> {
    let cat_dir = dir_root.join(category);
    if !ensure_not_symlink(&cat_dir)? {
        return Ok(());
    }
    let meta = fs::symlink_metadata(&cat_dir).map_err(|e| format!("读取预设分类目录失败：{e}"))?;
    if !meta.is_dir() {
        return Ok(());
    }
    let mut entries: Vec<_> = fs::read_dir(&cat_dir)
        .map_err(|e| format!("读取预设分类目录失败：{e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("遍历预设分类目录失败：{e}"))?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if name_str.starts_with('.') || !name_str.to_ascii_lowercase().ends_with(".md") {
            continue;
        }
        let path = entry.path();
        if !ensure_not_symlink(&path)? {
            continue;
        }
        let item_meta =
            fs::symlink_metadata(&path).map_err(|e| format!("读取预设元数据失败：{e}"))?;
        if !item_meta.is_file() {
            continue;
        }
        if !is_valid_preset_filename(name_str) {
            continue;
        }
        if let Ok(content) = fs::read_to_string(&path) {
            let rel = if prefix.is_empty() {
                format!("{category}/{name_str}")
            } else {
                format!("{prefix}/{category}/{name_str}")
            };
            out.insert(rel, content);
        }
    }
    Ok(())
}

/// 读取 `<appDataDir>/norms/`（兼容 `config.yaml` + `{rules,styles,narrators}` 与旧中文 `配置.yaml` + `{文本规范,文风,旁白}`）。
pub fn read_global_norms_files(app_data_dir: &str) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    let root = global_norms_root(app_data_dir);
    if !ensure_not_symlink(&root)? {
        return Ok(out);
    }
    let has_en_cfg = ensure_not_symlink(&root.join("config.yaml"))?;
    let has_zh_cfg = ensure_not_symlink(&root.join("配置.yaml"))?;
    if has_en_cfg && has_zh_cfg {
        return Err(schema::format_file_conflict_err("config.yaml", "配置.yaml"));
    }
    let has_any_en_cat = schema::GUIDELINES_CATEGORIES_EN
        .iter()
        .any(|c| root.join(c).is_dir());
    let has_any_zh_cat = NORMS_CATEGORIES.iter().any(|c| root.join(c).is_dir());
    if has_any_en_cat && has_any_zh_cat {
        return Err(
            "目录.双语冲突：全局 norms 目录同时存在英文分类目录与旧中文分类目录".to_string(),
        );
    }
    let use_en = has_en_cfg || (has_any_en_cat && !has_zh_cfg);
    let prefix = if use_en {
        schema::DIR_GUIDELINES_EN
    } else {
        schema::DIR_GUIDELINES_ZH
    };
    let cfg_name = if use_en { "config.yaml" } else { "配置.yaml" };
    let cfg_rel = config_rel_for_dir(prefix);
    if let Some(config_text) = read_utf8_no_symlink(&root.join(cfg_name))? {
        out.insert(cfg_rel.to_string(), config_text);
    }
    let cats = if use_en {
        schema::GUIDELINES_CATEGORIES_EN
    } else {
        NORMS_CATEGORIES
    };
    for cat in cats {
        collect_category_dir(&root, cat, prefix, &mut out)?;
    }
    Ok(out)
}

/// 读取 `<project_root>/guidelines/` 或 `<project_root>/规范/`（并存时报错）。
pub fn read_project_norms_files(project_root: &Path) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    let Some(dir_name) = schema::resolve_slot_dir(
        project_root,
        schema::DIR_GUIDELINES_EN,
        schema::DIR_GUIDELINES_ZH,
    )?
    else {
        return Ok(out);
    };
    let norms_dir = project_root.join(dir_name);
    if !ensure_not_symlink(&norms_dir)? {
        return Ok(out);
    }
    let meta = fs::symlink_metadata(&norms_dir).map_err(|e| format!("读取规范目录失败：{e}"))?;
    if !meta.is_dir() {
        return Ok(out);
    }
    let use_en = is_english_guidelines_dir(dir_name);
    let cfg_name = if use_en { "config.yaml" } else { "配置.yaml" };
    let cfg_rel = config_rel_for_dir(dir_name);
    let config_path = norms_dir.join(cfg_name);
    if let Some(config_text) = read_utf8_no_symlink(&config_path)? {
        out.insert(cfg_rel.to_string(), config_text);
    }
    if use_en {
        for cat in schema::GUIDELINES_CATEGORIES_EN {
            collect_category_dir(&norms_dir, cat, dir_name, &mut out)?;
        }
        // Also tolerate legacy Chinese category subfolders if someone migrated partially
        for cat in NORMS_CATEGORIES {
            collect_category_dir(&norms_dir, cat, dir_name, &mut out)?;
        }
    } else {
        for cat in NORMS_CATEGORIES {
            collect_category_dir(&norms_dir, cat, dir_name, &mut out)?;
        }
    }
    Ok(out)
}

/// 解析作品级规范目录根（支持应用内世界 `files/` 与桌面本地绑定目录 `<local_root>`）。
pub fn world_norms_base_dir(wdir: &Path) -> PathBuf {
    if let Some(local_root) = local_binding_root(wdir) {
        return local_root;
    }
    wdir.join("files")
}

/// 读取指定作品目录（支持受管世界与本地绑定）下的 `规范/` 文件集合。
pub fn read_world_norms_files(wdir: &Path) -> Result<BTreeMap<String, String>, String> {
    read_project_norms_files(&world_norms_base_dir(wdir))
}

fn resolve_project_root_opt(
    app_data_dir: &str,
    world_id: Option<&str>,
    local_root: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    if let Some(raw_local) = local_root.map(str::trim).filter(|s| !s.is_empty()) {
        return resolve_project_root(raw_local).map(Some);
    }
    if let Some(raw_world) = world_id.map(str::trim).filter(|s| !s.is_empty()) {
        let wdir = world_dir(app_data_dir, raw_world)?;
        let base = world_norms_base_dir(&wdir);
        fs::create_dir_all(&base).map_err(|e| format!("无法准备作品目录：{e}"))?;
        let canonical = base
            .canonicalize()
            .map_err(|e| format!("规范化作品目录失败：{e}"))?;
        return Ok(Some(canonical));
    }
    Ok(None)
}

fn validate_preset_name_via_engine(name: &str) -> Result<String, String> {
    let raw = engine::norms_validate_preset_name(name.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析预设名校验结果失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(raw);
    }
    parsed
        .get("name")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| "预设名校验未返回结果".to_string())
}

fn stringify_config_via_engine(text_norms: &str, style_preset: &str) -> Result<String, String> {
    let cfg = json!({
        "文本规范": text_norms.trim(),
        "文风": style_preset.trim(),
    });
    let raw = engine::norms_stringify_config(cfg.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析规范配置序列化结果失败：{e}"))?;
    parsed
        .get("yaml")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| "规范配置序列化未返回 YAML".to_string())
}

fn stringify_preset_via_engine(
    category: &str,
    meta_json: &str,
    body: &str,
) -> Result<String, String> {
    let safe_meta = if meta_json.trim().is_empty() {
        "{}"
    } else {
        meta_json
    };
    let raw = engine::norms_stringify_preset(
        category.to_string(),
        safe_meta.to_string(),
        body.to_string(),
    )?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析预设 Markdown 序列化结果失败：{e}"))?;
    parsed
        .get("markdown")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| "预设序列化未返回 Markdown".to_string())
}

fn prune_empty_parents(root: &Path, removed: &Path) {
    let mut cur = removed.parent();
    while let Some(dir) = cur {
        if dir == root || !dir.starts_with(root) {
            break;
        }
        match fs::remove_dir(dir) {
            Ok(()) => cur = dir.parent(),
            Err(_) => break,
        }
    }
}

fn build_overview_value(app_data_dir: &str, project_root: Option<&Path>) -> Result<Value, String> {
    let global_files = read_global_norms_files(app_data_dir)?;
    let project_files = match project_root {
        Some(root) => read_project_norms_files(root)?,
        None => BTreeMap::new(),
    };
    let project_json = serde_json::to_string(&project_files)
        .map_err(|e| format!("序列化作品规范文件失败：{e}"))?;
    let global_json =
        serde_json::to_string(&global_files).map_err(|e| format!("序列化全局规范文件失败：{e}"))?;
    let raw = engine::norms_scan_pool(project_json, global_json)?;
    let mut val: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析规范预设池失败：{e}"))?;
    if let Some(obj) = val.as_object_mut() {
        obj.insert(
            "projectScopeAvailable".to_string(),
            Value::Bool(project_root.is_some()),
        );
        obj.insert(
            "globalRoot".to_string(),
            Value::String(
                global_norms_root(app_data_dir)
                    .to_string_lossy()
                    .to_string(),
            ),
        );
        obj.insert(
            "projectConfig".to_string(),
            obj.get("config").cloned().unwrap_or_else(|| json!({})),
        );
        obj.insert(
            "hasProjectConfig".to_string(),
            obj.get("hasConfig").cloned().unwrap_or(Value::Bool(false)),
        );
        obj.insert(
            "hasProjectNormsDir".to_string(),
            obj.get("hasNormsDir")
                .cloned()
                .unwrap_or(Value::Bool(false)),
        );
    }
    Ok(val)
}

pub fn load_overview_json(
    app_data_dir: &str,
    world_id: Option<&str>,
    local_root: Option<&str>,
) -> Result<String, String> {
    let project_root = resolve_project_root_opt(app_data_dir, world_id, local_root)?;
    let val = build_overview_value(app_data_dir, project_root.as_deref())?;
    serde_json::to_string(&val).map_err(|e| format!("序列化规范概览失败：{e}"))
}

#[allow(clippy::too_many_arguments)]
pub fn save_preset(
    app_data_dir: &str,
    scope: &str,
    world_id: Option<&str>,
    local_root: Option<&str>,
    category: &str,
    name: &str,
    meta_json: &str,
    body: &str,
) -> Result<String, String> {
    let norm_scope = scope.trim();
    let cat = normalize_category(category)?;
    let safe_name = validate_preset_name_via_engine(name)?;
    let project_root = resolve_project_root_opt(app_data_dir, world_id, local_root)?;

    let (saved_path, markdown) = match norm_scope {
        "project" => {
            let root = project_root
                .as_deref()
                .ok_or_else(|| "当前未打开作品，无法保存作品级预设".to_string())?;
            let dir_name = schema::resolve_guidelines_dir_for_write(root)?;
            let markdown = stringify_preset_for_dir(dir_name, cat, meta_json, body)?;
            let rel = preset_rel_for_dir(dir_name, cat, &safe_name);
            atomic_write_contained(root, &rel, markdown.as_bytes())?;
            (rel, markdown)
        }
        "global" => {
            let g_root = global_norms_root(app_data_dir);
            ensure_not_symlink(&g_root)?;
            fs::create_dir_all(&g_root).map_err(|e| format!("创建全局规范目录失败：{e}"))?;
            let canonical = g_root
                .canonicalize()
                .map_err(|e| format!("规范化全局规范目录失败：{e}"))?;
            let use_en = !NORMS_CATEGORIES.iter().any(|c| canonical.join(c).is_dir())
                && !canonical.join("配置.yaml").is_file();
            let dir_name = if use_en {
                schema::DIR_GUIDELINES_EN
            } else {
                schema::DIR_GUIDELINES_ZH
            };
            let cat_dir = schema::guidelines_category_dir_name(cat, use_en);
            let markdown = stringify_preset_for_dir(dir_name, cat, meta_json, body)?;
            let rel = format!("{cat_dir}/{safe_name}.md");
            atomic_write_contained(&canonical, &rel, markdown.as_bytes())?;
            (format!("norms/{rel}"), markdown)
        }
        other => {
            return Err(format!(
                "不支持的预设作用域：{other}（仅支持 project / global）"
            ))
        }
    };

    let mut overview = build_overview_value(app_data_dir, project_root.as_deref())?;
    if let Some(obj) = overview.as_object_mut() {
        obj.insert("savedPath".to_string(), Value::String(saved_path));
        obj.insert(
            "savedScope".to_string(),
            Value::String(norm_scope.to_string()),
        );
        obj.insert("savedCategory".to_string(), Value::String(cat.to_string()));
        obj.insert("savedName".to_string(), Value::String(safe_name));
        obj.insert("markdown".to_string(), Value::String(markdown));
    }
    serde_json::to_string(&overview).map_err(|e| format!("序列化保存结果失败：{e}"))
}

pub fn delete_preset(
    app_data_dir: &str,
    scope: &str,
    world_id: Option<&str>,
    local_root: Option<&str>,
    category: &str,
    name: &str,
) -> Result<String, String> {
    let norm_scope = scope.trim();
    let cat = normalize_category(category)?;
    let safe_name = validate_preset_name_via_engine(name)?;
    let project_root = resolve_project_root_opt(app_data_dir, world_id, local_root)?;

    let mut config_reset = false;
    let deleted_path = match norm_scope {
        "project" => {
            let root = project_root
                .as_deref()
                .ok_or_else(|| "当前未打开作品，无法删除作品级预设".to_string())?;
            let dir_name = schema::resolve_slot_dir(
                root,
                schema::DIR_GUIDELINES_EN,
                schema::DIR_GUIDELINES_ZH,
            )?
            .unwrap_or(schema::DIR_GUIDELINES_EN);
            let rel = preset_rel_for_dir(dir_name, cat, &safe_name);
            let target = resolve_contained_target(root, &rel)?;
            if !ensure_not_symlink(&target)? || !target.is_file() {
                return Err(format!("找不到要删除的作品级预设：{rel}"));
            }
            fs::remove_file(&target).map_err(|e| format!("删除预设失败：{e}"))?;
            prune_empty_parents(&root.join(dir_name), &target);

            // 若作品 guidelines/config.yaml 或 规范/配置.yaml 正在引用被删除预设，自动重置为默认值。
            if cat == "文本规范" || cat == "文风" {
                let use_en = is_english_guidelines_dir(dir_name);
                let cfg_name = if use_en { "config.yaml" } else { "配置.yaml" };
                let cfg_rel = config_rel_for_dir(dir_name);
                let config_path = root.join(dir_name).join(cfg_name);
                if let Some(config_text) = read_utf8_no_symlink(&config_path)? {
                    let mut project_files = BTreeMap::new();
                    project_files.insert(cfg_rel.to_string(), config_text);
                    let scan_raw = engine::norms_scan_pool(
                        serde_json::to_string(&project_files).unwrap_or_else(|_| "{}".into()),
                        "{}".to_string(),
                    )?;
                    let scan: Value = serde_json::from_str(&scan_raw)
                        .map_err(|e| format!("解析规范配置失败：{e}"))?;
                    let mut cur_text = scan
                        .pointer("/config/文本规范")
                        .and_then(Value::as_str)
                        .unwrap_or("关闭")
                        .to_string();
                    let mut cur_style = scan
                        .pointer("/config/文风")
                        .and_then(Value::as_str)
                        .unwrap_or("不限定")
                        .to_string();
                    if cat == "文本规范" && cur_text == safe_name {
                        cur_text = "关闭".to_string();
                        config_reset = true;
                    }
                    if cat == "文风" && cur_style == safe_name {
                        cur_style = "不限定".to_string();
                        config_reset = true;
                    }
                    if config_reset {
                        let yaml = stringify_config_for_dir(dir_name, &cur_text, &cur_style)?;
                        atomic_write_contained(root, cfg_rel, yaml.as_bytes())?;
                    }
                }
            }
            rel
        }
        "global" => {
            let g_root = global_norms_root(app_data_dir);
            ensure_not_symlink(&g_root)?;
            if !g_root.exists() {
                return Err(format!("找不到要删除的全局预设：{cat}/{safe_name}.md"));
            }
            let canonical = g_root
                .canonicalize()
                .map_err(|e| format!("规范化全局规范目录失败：{e}"))?;
            let en_rel = format!(
                "{}/{safe_name}.md",
                schema::guidelines_category_dir_name(cat, true)
            );
            let zh_rel = format!("{cat}/{safe_name}.md");
            let rel = if resolve_contained_target(&canonical, &en_rel).is_ok_and(|p| p.is_file()) {
                en_rel
            } else {
                zh_rel
            };
            let target = resolve_contained_target(&canonical, &rel)?;
            if !ensure_not_symlink(&target)? || !target.is_file() {
                return Err(format!("找不到要删除的全局预设：{rel}"));
            }
            fs::remove_file(&target).map_err(|e| format!("删除全局预设失败：{e}"))?;
            prune_empty_parents(&canonical, &target);
            format!("norms/{rel}")
        }
        other => {
            return Err(format!(
                "不支持的预设作用域：{other}（仅支持 project / global）"
            ))
        }
    };

    let mut overview = build_overview_value(app_data_dir, project_root.as_deref())?;
    if let Some(obj) = overview.as_object_mut() {
        obj.insert("deletedPath".to_string(), Value::String(deleted_path));
        obj.insert("configReset".to_string(), Value::Bool(config_reset));
    }
    serde_json::to_string(&overview).map_err(|e| format!("序列化删除结果失败：{e}"))
}

pub fn update_project_config(
    app_data_dir: &str,
    world_id: Option<&str>,
    local_root: Option<&str>,
    text_norms: &str,
    style_preset: &str,
) -> Result<String, String> {
    let project_root = resolve_project_root_opt(app_data_dir, world_id, local_root)?;
    let next_text = if text_norms.trim().is_empty() {
        "关闭"
    } else {
        text_norms.trim()
    };
    let next_style = if style_preset.trim().is_empty() {
        "不限定"
    } else {
        style_preset.trim()
    };
    if let Some(root) = project_root.as_deref() {
        let dir_name = schema::resolve_guidelines_dir_for_write(root)?;
        let cfg_rel = config_rel_for_dir(dir_name);
        let yaml = stringify_config_for_dir(dir_name, next_text, next_style)?;
        atomic_write_contained(root, cfg_rel, yaml.as_bytes())?;
    } else {
        let g_root = global_norms_root(app_data_dir);
        ensure_not_symlink(&g_root)?;
        fs::create_dir_all(&g_root).map_err(|e| format!("创建全局规范目录失败：{e}"))?;
        let canonical = g_root
            .canonicalize()
            .map_err(|e| format!("规范化全局规范目录失败：{e}"))?;
        let use_en = !NORMS_CATEGORIES.iter().any(|c| canonical.join(c).is_dir())
            && !canonical.join("配置.yaml").is_file();
        let dir_name = if use_en {
            schema::DIR_GUIDELINES_EN
        } else {
            schema::DIR_GUIDELINES_ZH
        };
        let cfg_name = if use_en { "config.yaml" } else { "配置.yaml" };
        let yaml = stringify_config_for_dir(dir_name, next_text, next_style)?;
        atomic_write_contained(&canonical, cfg_name, yaml.as_bytes())?;
    }
    let overview = build_overview_value(app_data_dir, project_root.as_deref())?;
    serde_json::to_string(&overview).map_err(|e| format!("序列化规范概览失败：{e}"))
}

pub fn export_builtin_markdown(category: &str, name_or_id: &str) -> Result<String, String> {
    let cat = normalize_category(category)?;
    engine::norms_export_builtin(cat.to_string(), name_or_id.trim().to_string())
}

pub fn extract_turn_options(narration: &str) -> Result<String, String> {
    engine::play_extract_turn_options(narration.to_string())
}

fn format_size_mb(bytes: u64) -> String {
    format!("{:.2} MB", (bytes as f64) / (1024.0 * 1024.0))
}

fn strip_json_ext(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.len() > 5 && trimmed[trimmed.len() - 5..].eq_ignore_ascii_case(".json") {
        trimmed[..trimmed.len() - 5].trim().to_string()
    } else {
        trimmed.to_string()
    }
}

fn read_st_preset_file_bounded(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path)
        .map_err(|e| format!("无法读取酒馆预设文件元数据 {}：{e}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("安全拦截：禁止读取符号链接 {}", path.display()));
    }
    if !meta.is_file() {
        return Err(format!("输入路径不是普通文件：{}", path.display()));
    }
    if meta.len() > ST_PRESET_MAX_BYTES as u64 {
        return Err(format!(
            "酒馆预设文件过大（{}），超过 16 MB 上限",
            format_size_mb(meta.len())
        ));
    }
    let file = fs::File::open(path)
        .map_err(|e| format!("无法打开酒馆预设文件 {}：{e}", path.display()))?;
    let mut buf = Vec::with_capacity(meta.len().min(ST_PRESET_MAX_BYTES as u64) as usize);
    file.take((ST_PRESET_MAX_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("读取酒馆预设文件失败：{e}"))?;
    if buf.len() > ST_PRESET_MAX_BYTES {
        return Err("酒馆预设文件读取时超出 16 MB 上限".to_string());
    }
    Ok(buf)
}

/// 解析 SillyTavern 预设 JSON：强制限制 ≤ 16 MB、禁止符号链接、在送入 QuickJS 前剥离顶层 `extensions`。
pub fn parse_st_preset_source(
    source_path: Option<&str>,
    file_name: Option<&str>,
    raw_bytes: Option<&[u8]>,
) -> Result<String, String> {
    let trimmed_path = source_path.map(str::trim).filter(|s| !s.is_empty());
    let owned_bytes;
    let slice: &[u8] = if let Some(raw_path) = trimmed_path {
        owned_bytes = read_st_preset_file_bounded(Path::new(raw_path))?;
        &owned_bytes
    } else if let Some(bytes) = raw_bytes {
        if bytes.len() > ST_PRESET_MAX_BYTES {
            return Err(format!(
                "酒馆预设内容过大（{}），超过 16 MB 上限",
                format_size_mb(bytes.len() as u64)
            ));
        }
        bytes
    } else {
        return Err("请提供酒馆预设文件路径或 JSON 内容".to_string());
    };

    let text_bytes = slice.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(slice);
    let mut doc: Value =
        serde_json::from_slice(text_bytes).map_err(|e| format!("酒馆预设 JSON 解析失败：{e}"))?;
    let Some(obj) = doc.as_object_mut() else {
        return Err("酒馆预设根节点须为 JSON 对象".to_string());
    };

    let mut has_extensions = false;
    let mut regex_script_count = 0usize;
    let mut stripped_bytes = 0usize;
    if let Some(ext) = obj.remove("extensions") {
        regex_script_count = ext
            .get("regex_scripts")
            .and_then(Value::as_array)
            .map_or(0, Vec::len);
        has_extensions = match &ext {
            Value::Object(map) => !map.is_empty(),
            Value::Null => false,
            _ => true,
        };
        stripped_bytes = serde_json::to_vec(&ext).map_or(0, |b| b.len());
    }

    let source_name = file_name
        .map(strip_json_ext)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            trimmed_path.and_then(|p| {
                Path::new(p)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string)
            })
        })
        .or_else(|| {
            obj.get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
        })
        .unwrap_or_else(|| "酒馆预设".to_string());

    let compact_json =
        serde_json::to_string(&doc).map_err(|e| format!("序列化清洗后预设失败：{e}"))?;
    let options_json = json!({
        "sourceName": source_name,
        "strippedExtensions": {
            "hasExtensions": has_extensions,
            "regexScriptCount": regex_script_count,
            "strippedBytes": stripped_bytes,
        }
    })
    .to_string();
    engine::norms_parse_st_preset(compact_json, options_json)
}

pub fn merge_st_preset_markdown(payload_json: &str) -> Result<String, String> {
    engine::norms_merge_st_preset_markdown(payload_json.to_string())
}

pub fn build_st_convert_prompt(payload_json: &str) -> Result<String, String> {
    engine::norms_build_st_convert_prompt(payload_json.to_string())
}

pub fn parse_st_convert_response(raw_text: &str, options_json: &str) -> Result<String, String> {
    engine::norms_parse_st_convert_response(raw_text.to_string(), options_json.to_string())
}
