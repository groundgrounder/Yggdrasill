use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Cursor, Write};
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use super::extensions::{
    effective_skills_catalog, load_effective_skill_doc, CLIENT_PLAY_BLOCKED_TOOL_MSG,
};
use super::snapshot::{Project, TurnSnapshot};
use crate::engine;
use crate::norms;
use crate::package::generate_default_cover_png;
use crate::storage::{engine_files_subset, validate_rel_path};
use crate::workspace::{
    ensure_managed_rel_path, join_rel_path, resolve_readable_target, schema,
    validate_basemap_target_rel, validate_safe_svg_bytes, SOURCE_MATERIALS_READONLY_ERR,
};

pub(super) const MAX_TOOL_OUTPUT: usize = 48 * 1024;
const MAX_PROJECT_TEXT: usize = 24 * 1024 * 1024;
const MAX_SEARCH_MATCHES: usize = 200;
const DIRECTORIES: &[&str] = schema::ALL_TOP_DIRS;
const TOP_LEVEL_FILES: &[&str] = schema::ALL_TOP_FILES;

type TextFiles = BTreeMap<String, String>;

struct Tool {
    name: &'static str,
    description: &'static str,
    required: &'static [&'static str],
    optional: &'static [&'static str],
}

macro_rules! tool {
    ($name:literal, $description:literal, [$($required:literal),*], [$($optional:literal),*]) => {
        Tool {name: $name, description: $description, required: &[$($required),*], optional: &[$($optional),*]}
    };
}

const TOOLS: &[Tool] = &[
    tool!(
        "read_file",
        "Read a UTF-8 file; line numbers are 1-based and inclusive.",
        ["path"],
        ["start_line", "end_line"]
    ),
    tool!(
        "write_file",
        "Write a full UTF-8 file, recording a turn snapshot when overwriting.",
        ["path", "content"],
        []
    ),
    tool!(
        "edit_file",
        "Replace old_text only when it matches exactly once.",
        ["path", "old_text", "new_text"],
        []
    ),
    tool!("delete_file", "Delete a managed file.", ["path"], []),
    tool!(
        "list_files",
        "List managed project files and read-only source materials.",
        [],
        ["prefix"]
    ),
    tool!(
        "search_files",
        "Search UTF-8 lines by keyword or regex.",
        ["query"],
        ["prefix", "regex", "limit"]
    ),
    tool!(
        "list_skills",
        "List all currently available skills (built-in and custom).",
        [],
        []
    ),
    tool!(
        "load_skill",
        "Load instructions and reference list for the specified skill.",
        ["skill_id"],
        []
    ),
    tool!(
        "load_skill_reference",
        "Load a reference document for the specified skill.",
        ["skill_id", "reference_path"],
        []
    ),
    tool!("ygg_check", "Check the current worldbook.", [], []),
    tool!(
        "ygg_map_tree",
        "Query spatial partitions, location coordinates, route topology, and existing basemap bindings.",
        [],
        []
    ),
    tool!(
        "ygg_map_distance",
        "Query straight-line and shortest-path distances, bearing, elevation delta, and travel time per rate.",
        ["from_id", "to_id"],
        ["rate"]
    ),
    tool!(
        "ygg_map_slice",
        "Render the spatial slice and nearby character distribution for a focus location.",
        ["focus_id"],
        ["options"]
    ),
    tool!(
        "ygg_map_canvas",
        "Compute target-layer physical bounds, aspect-preserving viewBox, (svgX, svgY) pixel lookup tables, and optional semantic theme variables.",
        [],
        ["parent_id", "space_id", "width", "height", "padding_ratio"]
    ),
    tool!(
        "ygg_map_save_svg_basemap",
        "Validate a safe static SVG, atomically write it under maps/ (or legacy Chinese alias), and bind it to the world root or a location in one undoable snapshot.",
        ["file", "svg_content", "bounds"],
        ["location_id"]
    ),
    tool!("ygg_status", "Inspect build progress for the current project.", [], ["options"]),
    tool!("ygg_context", "Preview worldbook routing context.", [], ["options"]),
    tool!("ygg_what_if", "Simulate event branches.", [], ["options"]),
    tool!("ygg_tree", "Generate event tree Markdown.", [], ["options"]),
    tool!(
        "ygg_format",
        "Format the worldbook; dry_run defaults to true.",
        [],
        ["options", "dry_run"]
    ),
    tool!(
        "ygg_migrate",
        "Migrate worldbook character profiles; dry_run defaults to true.",
        [],
        ["options", "dry_run"]
    ),
    tool!("ygg_novel_list", "Scan novel volumes, chapters, and story branches.", [], []),
    tool!(
        "ygg_novel_context",
        "Generate POV context for a novel chapter.",
        ["chapter_path"],
        ["options"]
    ),
    tool!(
        "ygg_novel_check",
        "Check consistency for a chapter or the entire novel.",
        [],
        ["chapter_path"]
    ),
    tool!(
        "ygg_novel_review_prompt",
        "Generate an isolated deep review prompt.",
        ["chapter_path"],
        ["fast_check"]
    ),
    tool!(
        "ygg_novel_sync_prompt",
        "Generate an end-of-chapter bookkeeping proposal prompt.",
        ["chapter_path"],
        ["options"]
    ),
    tool!(
        "ygg_novel_sync_apply",
        "Validate a bookkeeping proposal; dry_run defaults to true.",
        ["proposal"],
        ["chapter_path", "options", "dry_run"]
    ),
    tool!(
        "ygg_novel_export",
        "Preview book export. Provide output_path under novel/exports/ or author/exports/ (or legacy Chinese aliases) to write to disk.",
        [],
        ["format", "scope", "options", "output_path"]
    ),
    tool!(
        "ygg_norms_list",
        "List built-in presets, project norms presets, project defaults, and read-only global presets.",
        [],
        []
    ),
    tool!(
        "ygg_norms_show",
        "Show full Markdown content of a preset by category and name (supports built-in, project, and read-only global presets).",
        ["category", "name"],
        []
    ),
    tool!(
        "ygg_norms_save",
        "Save or create a preset strictly inside the current project's guidelines/ directory (or legacy Chinese alias; undoable via turn snapshot; global writes disallowed).",
        ["category", "name", "body"],
        ["meta"]
    ),
    tool!(
        "ygg_norms_delete",
        "Delete a project-level preset and reset guidelines/config.yaml (or legacy Chinese alias) if referenced (undoable via turn snapshot; global deletes disallowed).",
        ["category", "name"],
        []
    ),
    tool!(
        "ygg_norms_use",
        "Update shared default bindings in guidelines/config.yaml (or legacy Chinese alias; undoable via turn snapshot).",
        [],
        ["text_norms", "style_preset"]
    ),
    tool!(
        "ygg_norms_parse_st_preset",
        "Read-only parse and sanitize a SillyTavern preset JSON (managed workspace path or pasted text, strips extensions, unwraps macros, max 16 MB).",
        [],
        ["path", "json_text", "include_disabled"]
    ),
    tool!(
        "ygg_novel_config",
        "Update text norms, style preset, and default style note in the project book manifest or a branch manifest (undoable via turn snapshot).",
        [],
        ["branch_id", "text_norms", "style_preset", "default_style"]
    ),
    tool!("ygg_pack_preview", "Generate a character card packaging preview.", [], []),
    tool!(
        "ygg_pack",
        "Preview packaging. Writes to disk only when output_path points to a PNG under author/exports/ (or legacy Chinese alias).",
        [],
        ["output_path"]
    ),
    tool!(
        "run_isolated_subcall",
        "Run an isolated model request with response_mode set to text, prompt_json, or json_schema.",
        ["system_prompt", "user_prompt", "response_mode"],
        ["json_schema"]
    ),
];

fn parameter_schema(name: &str) -> Value {
    match name {
        "start_line" | "end_line" | "limit" => json!({"type":"integer","minimum":1}),
        "width" | "height" => json!({
            "type":"integer","minimum":200,"maximum":8000,
            "description": if name == "width" { "Canvas width in pixels" } else { "Canvas height in pixels" }
        }),
        "padding_ratio" => json!({
            "type":"number","minimum":0,"maximum":1,"description":"Margin padding as a fraction of the coordinate span"
        }),
        "bounds" => json!({
            "type": "array",
            "items": {"type": "string"},
            "minItems": 4,
            "maxItems": 4,
            "description": "Physical bounds ordered as [west, south, east, north]. Can reuse boundsFormatted from ygg_map_canvas."
        }),
        "file" => {
            json!({"type":"string","description":"Relative filename inside maps/ (or legacy Chinese alias), must end with .svg"})
        }
        "svg_content" => {
            json!({"type":"string","description":"Complete static SVG markup using the viewBox returned by ygg_map_canvas"})
        }
        "location_id" => {
            json!({"type":"string","description":"Location ID to bind the basemap to; omit or pass __world__ for the world root layer"})
        }
        "parent_id" => {
            json!({"type":"string","description":"Parent location ID for the sub-canvas; omit or pass __world__ for the world root layer"})
        }
        "space_id" => {
            json!({"type":"string","description":"Target space ID; inferred from parent_id or world space when omitted"})
        }
        "from_id" => {
            json!({"type":"string","description":"Origin location ID for distance calculation"})
        }
        "to_id" => {
            json!({"type":"string","description":"Destination location ID for distance calculation"})
        }
        "rate" => {
            json!({"type":"string","description":"Travel rate name used to convert distance to time (e.g., walking)"})
        }
        "focus_id" => {
            json!({"type":"string","description":"Focus location ID for the spatial slice"})
        }
        "regex" | "dry_run" | "include_disabled" => json!({"type":"boolean"}),
        "json_text" => {
            json!({"type":"string","description":"Pasted SillyTavern preset JSON text (mutually exclusive with path)"})
        }
        "options" | "proposal" | "fast_check" | "json_schema" | "meta" => {
            json!({"type":"object"})
        }
        "category" => {
            json!({"type":"string","enum":["rules","styles","narrators","文本规范","文风","旁白"]})
        }
        "name" => json!({"type":"string","description":"Preset name"}),
        "body" => json!({"type":"string","description":"Preset Markdown body"}),
        "text_norms" => {
            json!({"type":"string","description":"Text norms binding value: off / builtin / follow project default / preset name"})
        }
        "style_preset" => {
            json!({"type":"string","description":"Style preset binding value: unset / follow project default / preset name"})
        }
        "branch_id" => {
            json!({"type":"string","description":"Story branch ID; omit or pass main for book-level defaults"})
        }
        "default_style" => {
            json!({"type":"string","description":"Supplemental default style note for the book or branch"})
        }
        "response_mode" => json!({"type":"string","enum":["text","prompt_json","json_schema"]}),
        "format" => json!({"type":"string","enum":["md","txt","epub","markdown","text"]}),
        _ => json!({"type":"string"}),
    }
}

pub(super) fn native_definitions() -> Vec<Value> {
    TOOLS.iter().map(|tool| {
        let properties: Map<_, _> = tool.required.iter().chain(tool.optional)
            .map(|name| {
                let mut schema = parameter_schema(name);
                if tool.name == "ygg_map_slice" && *name == "options" {
                    schema["description"] = json!("Optional rendering options for the spatial slice");
                }
                (name.to_string(), schema)
            }).collect();
        json!({"type":"function","function":{
            "name":tool.name, "description":tool.description,
            "parameters":{"type":"object","required":tool.required,"properties":properties,"additionalProperties":false}
        }})
    }).collect()
}

pub(super) fn prompt_definitions() -> String {
    TOOLS
        .iter()
        .map(|tool| {
            format!(
                "- {}({}) {}",
                tool.name,
                tool.required
                    .iter()
                    .map(|name| name.to_string())
                    .chain(tool.optional.iter().map(|name| format!("{name}?")))
                    .collect::<Vec<_>>()
                    .join(", "),
                tool.description,
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub(super) fn string_arg<'a>(args: &'a Value, name: &str) -> Result<&'a str, String> {
    args[name]
        .as_str()
        .ok_or_else(|| format!("缺少字符串参数 {name}"))
}

fn usize_arg(args: &Value, name: &str, default: usize) -> usize {
    args[name]
        .as_u64()
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(default)
}

pub(super) fn validate_args(name: &str, args: &mut Value) -> Result<(), String> {
    if name.starts_with("ygg_play_") {
        return Err(CLIENT_PLAY_BLOCKED_TOOL_MSG.into());
    }
    let tool = TOOLS
        .iter()
        .find(|tool| tool.name == name)
        .ok_or("未知的工具名称")?;
    let fields = args.as_object_mut().ok_or("工具参数必须是 JSON 对象")?;
    for key in tool.required {
        if !fields.contains_key(*key) {
            return Err(format!("缺少参数 {key}"));
        }
    }
    for (key, value) in fields.iter() {
        let optional = tool.optional.contains(&key.as_str());
        if !optional && !tool.required.contains(&key.as_str()) {
            return Err(format!("工具不接受参数 {key}"));
        }
        if optional && value.is_null() {
            continue;
        }
        let schema = parameter_schema(key);
        let valid = match schema["type"].as_str() {
            Some("integer") => value.as_i64().is_some_and(|v| {
                let min_ok = schema["minimum"].as_i64().is_none_or(|min| v >= min);
                let max_ok = schema["maximum"].as_i64().is_none_or(|max| v <= max);
                min_ok && max_ok
            }),
            Some("number") => value.as_f64().is_some_and(|v| {
                v.is_finite()
                    && schema["minimum"].as_f64().is_none_or(|min| v >= min)
                    && schema["maximum"].as_f64().is_none_or(|max| v <= max)
            }),
            Some("array") => value.as_array().is_some_and(|items| {
                let min_ok = schema["minItems"]
                    .as_u64()
                    .is_none_or(|min| items.len() >= min as usize);
                let max_ok = schema["maxItems"]
                    .as_u64()
                    .is_none_or(|max| items.len() <= max as usize);
                let elems_ok = if key == "bounds" {
                    items.iter().all(|item| {
                        item.as_f64().is_some_and(f64::is_finite)
                            || item.as_str().is_some_and(|s| !s.trim().is_empty())
                    })
                } else {
                    true
                };
                min_ok && max_ok && elems_ok
            }),
            Some("boolean") => value.is_boolean(),
            Some("object") => value.is_object(),
            _ => value.is_string(),
        };
        if !valid {
            return Err(format!("参数 {key} 的类型或范围无效"));
        }
    }
    fields.retain(|_, value| !value.is_null());
    Ok(())
}

fn map_layer_id<'a>(args: &'a Value, name: &str) -> Option<&'a str> {
    args[name]
        .as_str()
        .map(str::trim)
        .filter(|id| !matches!(*id, "" | "__world__"))
}

pub(super) fn truncate(text: &str, max_bytes: usize) -> &str {
    &text[..text.floor_char_boundary(max_bytes.min(text.len()))]
}

pub(super) fn bounded_output(value: Value, max_bytes: usize) -> Value {
    let serialized = value.to_string();
    if serialized.len() <= max_bytes {
        return value;
    }
    // 保留合法外层 JSON，按编码后的字节预算截取预览。
    let mut result = json!({
        "ok": value["ok"].as_bool().unwrap_or(true),
        "truncated": true,
        "original_bytes": serialized.len(),
    });
    if let Some(object) = value.as_object() {
        for key in [
            "format",
            "scope",
            "meta",
            "stats",
            "output_path",
            "skill_id",
            "reference_path",
            "references",
            "path",
            "start_line",
            "end_line",
            "dry_run",
        ] {
            if let Some(field) = object.get(key) {
                if result.to_string().len() + field.to_string().len() + key.len() + 8
                    < max_bytes / 2
                {
                    result[key] = field.clone();
                }
            }
        }
    }
    let (field, source) = value["content"]
        .as_str()
        .map_or(("preview", serialized.as_str()), |body| ("content", body));
    let mut preview = String::new();
    let mut remaining = max_bytes.saturating_sub(result.to_string().len() + field.len() + 8);
    for ch in source.chars() {
        let cost = match ch {
            '"' | '\\' | '\n' | '\r' | '\t' | '\u{8}' | '\u{c}' => 2,
            c if c <= '\u{1f}' => 6,
            c => c.len_utf8(),
        };
        if cost > remaining {
            break;
        }
        remaining -= cost;
        preview.push(ch);
    }
    result[field] = json!(preview);
    result
}

pub(super) struct TurnTools {
    pub(super) snapshot: TurnSnapshot,
    app_data_dir: String,
    allow_edit_builtin_skills: bool,
}

impl TurnTools {
    pub(super) fn new(app_data_dir: String, allow_edit_builtin_skills: bool) -> Self {
        Self {
            snapshot: TurnSnapshot::new(),
            app_data_dir,
            allow_edit_builtin_skills,
        }
    }

    pub(super) fn run(
        &mut self,
        project: &Project,
        name: &str,
        args: &Value,
        cancel: &CancellationToken,
    ) -> Result<Value, String> {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        match name {
            "read_file" => read_text(project, args, cancel),
            "write_file" | "edit_file" | "delete_file" => {
                self.change_file(project, name, args, cancel)
            }
            "list_files" => {
                Ok(json!({"ok": true, "files": list_paths(project, args["prefix"].as_str())?}))
            }
            "search_files" => search(project, args, cancel),
            "list_skills" => serde_json::to_value(effective_skills_catalog(
                &self.app_data_dir,
                self.allow_edit_builtin_skills,
            )?)
            .map_err(|e| e.to_string()),
            "load_skill" | "load_skill_reference" => {
                let id = string_arg(args, "skill_id")?;
                let reference = args["reference_path"].as_str();
                serde_json::to_value(load_effective_skill_doc(
                    &self.app_data_dir,
                    self.allow_edit_builtin_skills,
                    id,
                    reference,
                )?)
                .map_err(|e| e.to_string())
            }
            n if n.starts_with("ygg_play_") => Err(CLIENT_PLAY_BLOCKED_TOOL_MSG.into()),
            "ygg_norms_list"
            | "ygg_norms_show"
            | "ygg_norms_save"
            | "ygg_norms_delete"
            | "ygg_norms_use"
            | "ygg_norms_parse_st_preset"
            | "ygg_novel_config" => self.run_norms_or_novel_config(project, name, args, cancel),
            _ => self.run_engine(project, name, args, cancel),
        }
    }

    fn apply(
        &mut self,
        project: &Project,
        changes: BTreeMap<String, Option<Vec<u8>>>,
        cancel: &CancellationToken,
    ) -> Result<(), String> {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        self.snapshot.apply(project, changes)
    }

    fn change_file(
        &mut self,
        project: &Project,
        tool: &str,
        args: &Value,
        cancel: &CancellationToken,
    ) -> Result<Value, String> {
        let raw_path = string_arg(args, "path")?;
        if let Ok(norm) = validate_rel_path(raw_path) {
            if schema::is_reference_path(&norm) {
                return Err(SOURCE_MATERIALS_READONLY_ERR.into());
            }
        }
        let (path, target) = project.resolve(raw_path)?;
        let next = match tool {
            "write_file" => Some(string_arg(args, "content")?.as_bytes().to_vec()),
            "edit_file" => {
                let before = fs::read_to_string(&target)
                    .map_err(|e| format!("无法读取 UTF-8 文件 {path}：{e}"))?;
                let old = string_arg(args, "old_text")?;
                if old.is_empty() {
                    return Err("待替换文本不能为空".into());
                }
                let start = before.find(old).ok_or("找不到待替换文本")?;
                let next_char = start + before[start..].chars().next().map_or(0, char::len_utf8);
                if before[next_char..].contains(old) {
                    return Err("待替换文本出现多处，需缩小匹配范围".into());
                }
                Some(
                    before
                        .replacen(old, string_arg(args, "new_text")?, 1)
                        .into_bytes(),
                )
            }
            "delete_file" => {
                if !target.is_file() {
                    return Err(format!("没有可删除的文件：{path}"));
                }
                None
            }
            _ => unreachable!(),
        };
        if let Some(bytes) = next.as_deref() {
            if schema::is_maps_path(&path) && path.to_ascii_lowercase().ends_with(".svg") {
                validate_safe_svg_bytes(bytes)?;
            }
        }
        self.apply(project, [(path.clone(), next)].into(), cancel)?;
        Ok(json!({"ok": true, "path": path}))
    }

    fn run_engine(
        &mut self,
        project: &Project,
        name: &str,
        args: &Value,
        cancel: &CancellationToken,
    ) -> Result<Value, String> {
        let files = project_text_files(project, cancel)?;
        let files_json = serde_json::to_string(&files).map_err(|e| e.to_string())?;
        let mut options = args["options"].as_object().cloned().unwrap_or_default();
        let dry = args["dry_run"].as_bool().unwrap_or(true);
        let chapter = || string_arg(args, "chapter_path").map(str::to_owned);
        if matches!(name, "ygg_format" | "ygg_migrate" | "ygg_novel_sync_apply") {
            options.insert("dryRun".into(), json!(dry));
        }
        let opts = Value::Object(options.clone()).to_string();
        if name == "ygg_map_save_svg_basemap" {
            let raw_file = string_arg(args, "file")?.trim();
            if raw_file.is_empty()
                || raw_file.contains('\\')
                || raw_file.contains('\0')
                || raw_file.starts_with('/')
            {
                return Err(format!("安全拦截：非法底图相对路径 {raw_file}"));
            }
            let rel_with_dir = if schema::is_maps_path(raw_file) {
                raw_file.to_string()
            } else {
                let maps_dir = schema::resolve_maps_dir_for_write(&project.root)?;
                format!("{maps_dir}/{raw_file}")
            };
            let (svg_rel_path, map_file, ext_lower) = validate_basemap_target_rel(&rel_with_dir)?;
            if ext_lower != "svg" {
                return Err("ygg_map_save_svg_basemap 仅允许保存 .svg 文件".into());
            }
            let svg_content = string_arg(args, "svg_content")?;
            validate_safe_svg_bytes(svg_content.as_bytes())?;
            let location_id = map_layer_id(args, "location_id");
            let update_payload = json!({
                "action": "setBasemap",
                "locationId": location_id,
                "file": map_file,
                "bounds": args["bounds"],
            });
            let update_raw =
                engine::ide_update_location_spatial(files_json, update_payload.to_string())?;
            let update_val = parse_engine(&update_raw)?;
            if update_val["ok"] != true {
                let err_msg = update_val["error"]
                    .as_str()
                    .unwrap_or("更新地点底图绑定失败");
                return Err(err_msg.to_string());
            }
            let location_file = update_val["file"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or("引擎未返回目标地点路径")?
                .to_string();
            let location_content = update_val["content"]
                .as_str()
                .ok_or("引擎未返回更新后的地点内容")?
                .to_string();
            let mut changes = BTreeMap::new();
            changes.insert(svg_rel_path.clone(), Some(svg_content.as_bytes().to_vec()));
            changes.insert(
                location_file.clone(),
                Some(location_content.as_bytes().to_vec()),
            );
            self.apply(project, changes, cancel)?;
            return Ok(json!({
                "ok": true,
                "svg_path": svg_rel_path,
                "map_file": map_file,
                "location_file": location_file,
                "bytes": svg_content.len(),
                "basemap": update_val["basemap"],
            }));
        }

        let raw = match name {
            "ygg_check" => {
                let existing_binaries = project_binary_basemap_paths(project)?;
                engine::check_worldbook_with_options(
                    files_json,
                    json!({"existingBinaryPaths": existing_binaries}).to_string(),
                )
            }
            "ygg_map_tree" => {
                let raw_vis = engine::ide_build_world_visuals(files_json, "{}".into())?;
                let parsed = parse_engine(&raw_vis)?;
                if parsed["ok"] == false {
                    return Ok(parsed);
                }
                let wm = &parsed["worldMap"];
                let nodes: Vec<Value> = wm["nodes"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|n| {
                        json!({
                            "id": n["id"],
                            "name": n["name"],
                            "type": n["type"],
                            "parentId": n["parentId"],
                            "spaceId": n["spaceId"],
                            "independent": n["independent"],
                            "positioned": n["positioned"],
                            "offset": n["offset"],
                            "rawCoord": n["rawCoord"],
                            "globalCoord": n["globalCoord"],
                            "zLevel": n["zLevel"],
                            "basemap": n["basemap"],
                            "file": n["file"],
                        })
                    })
                    .collect();
                return Ok(json!({
                    "ok": true,
                    "hasSpatialConfig": wm["hasSpatialConfig"],
                    "hasAnySpatialFields": wm["hasAnySpatialFields"],
                    "spatial": wm["spatial"],
                    "rootBasemap": wm["rootBasemap"],
                    "spaces": wm["spaces"],
                    "nodes": nodes,
                    "edges": wm["edges"],
                }));
            }
            "ygg_map_distance" => {
                let from_id = string_arg(args, "from_id")?.to_owned();
                let to_id = string_arg(args, "to_id")?.to_owned();
                let mut dist_opts = Map::new();
                if let Some(rate) = args["rate"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    dist_opts.insert("rate".into(), json!(rate));
                }
                engine::ide_query_spatial_distance(
                    files_json,
                    from_id,
                    to_id,
                    Value::Object(dist_opts).to_string(),
                )
            }
            "ygg_map_slice" => {
                let focus_id = string_arg(args, "focus_id")?.to_owned();
                engine::ide_render_location_slice(files_json, focus_id, opts)
            }
            "ygg_map_canvas" => {
                let mut canvas_opts = Map::new();
                if let Some(parent_id) = map_layer_id(args, "parent_id") {
                    canvas_opts.insert("parentId".into(), json!(parent_id));
                }
                if let Some(space_id) = args["space_id"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    canvas_opts.insert("spaceId".into(), json!(space_id));
                }
                if let Some(width) = args["width"].as_i64() {
                    canvas_opts.insert("width".into(), json!(width));
                }
                if let Some(height) = args["height"].as_i64() {
                    canvas_opts.insert("height".into(), json!(height));
                }
                if let Some(padding_ratio) = args["padding_ratio"].as_f64() {
                    canvas_opts.insert("paddingRatio".into(), json!(padding_ratio));
                }
                engine::ide_map_basemap_canvas(files_json, Value::Object(canvas_opts).to_string())
            }
            "ygg_status" => engine::inspect_project_status(files_json, opts),
            "ygg_context" => engine::ide_preview_context(files_json, opts),
            "ygg_what_if" => engine::ide_run_what_if(files_json, opts),
            "ygg_tree" => engine::export_event_tree_md(files_json, opts),
            "ygg_format" => engine::ide_format_worldbook(files_json, opts),
            "ygg_migrate" => engine::ide_migrate_profiles(files_json, opts),
            "ygg_novel_list" => engine::novel_scan_tree(files_json),
            "ygg_novel_context" => {
                if !options.contains_key("globalNormsFiles") {
                    let global_norms = norms::read_global_norms_files(&self.app_data_dir)?;
                    if !global_norms.is_empty() {
                        options.insert("globalNormsFiles".into(), json!(global_norms));
                    }
                }
                engine::novel_build_context_core(
                    files_json,
                    chapter()?,
                    Value::Object(options).to_string(),
                )
            }
            "ygg_novel_check" => engine::novel_check_consistency_core(
                files_json,
                args["chapter_path"].as_str().unwrap_or("").into(),
            ),
            "ygg_novel_review_prompt" => engine::novel_build_review_prompt_core(
                files_json,
                chapter()?,
                args["fast_check"].to_string(),
            ),
            "ygg_novel_sync_prompt" => {
                engine::novel_build_sync_prompt_core(files_json, chapter()?, opts)
            }
            "ygg_novel_sync_apply" => {
                if let Some(path) = args["chapter_path"].as_str() {
                    options.insert("chapterPath".into(), json!(path));
                }
                engine::novel_apply_sync_proposal_core(
                    files_json,
                    args["proposal"].to_string(),
                    json!(options).to_string(),
                )
            }
            "ygg_novel_export" => {
                for key in ["format", "scope"] {
                    if let Some(value) = args.get(key) {
                        options.insert(key.into(), value.clone());
                    }
                }
                engine::novel_export_core(files_json, json!(options).to_string())
            }
            "ygg_pack" | "ygg_pack_preview" => {
                let shell: Value = serde_json::from_str(engine::blank_card_shell_json()?)
                    .map_err(|_| "内置卡壳 JSON 无效")?;
                let cover_rel = if project
                    .resolve("appearance/cover.png")
                    .is_ok_and(|(_, p)| p.is_file())
                {
                    "appearance/cover.png"
                } else if project
                    .resolve("appearance/封面.png")
                    .is_ok_and(|(_, p)| p.is_file())
                {
                    "appearance/封面.png"
                } else {
                    "外观/封面.png"
                };
                let cover = project.resolve(cover_rel)?.1;
                let bytes = if cover.is_file() {
                    fs::read(cover).map_err(|e| format!("无法读取封面：{e}"))?
                } else {
                    generate_default_cover_png(240, 320)
                };
                engine::repack_card_png(json!({
                    "baseCard": shell, "files": engine_files_subset(&files),
                    "avatarPngBase64": STANDARD.encode(bytes), "isTemplateShell": true, "skipSampling": true
                }).to_string())
            }
            _ => return Err("未知的引擎工具".into()),
        }?;
        let mut value = parse_engine(&raw)?;
        if value["ok"] == false {
            return Ok(value);
        }
        match name {
            "ygg_format" | "ygg_migrate" if !dry => {
                let changes = patch(&value, "updatedFiles")?;
                self.apply(project, changes, cancel)?;
                value["applied"] = json!(true);
            }
            "ygg_novel_sync_apply" if !dry => {
                let mut changes = patch(&value, "writtenFiles")?;
                apply_moved_files(&value, project, &mut changes)?;
                if let (Some(path), Some(text)) = (
                    value["updatedChapterPath"].as_str(),
                    value["updatedChapterMarkdown"].as_str(),
                ) {
                    let path = if schema::is_novel_path(path) {
                        path.into()
                    } else {
                        let novel_dir = schema::resolve_novel_dir_for_write(&project.root)?;
                        format!("{novel_dir}/{path}")
                    };
                    changes.insert(path, Some(text.as_bytes().to_vec()));
                }
                self.apply(project, changes, cancel)?;
            }
            "ygg_novel_export" => {
                if let Some(path) = args["output_path"].as_str() {
                    let format = value["format"].as_str().ok_or("小说导出缺少格式")?;
                    let path = export_path(path, format, true)?;
                    let bytes = if format == "epub" {
                        epub_bytes(&value["entries"])?
                    } else {
                        string_arg(&value, "content")?.as_bytes().to_vec()
                    };
                    let size = bytes.len();
                    self.apply(project, [(path.clone(), Some(bytes))].into(), cancel)?;
                    value["output_path"] = json!(path);
                    value["bytes"] = json!(size);
                }
            }
            "ygg_pack" | "ygg_pack_preview" => {
                let fields = value.as_object_mut().ok_or("打包结果无效")?;
                let png = fields.remove("pngBase64").ok_or("打包结果缺少 PNG")?;
                // 大型卡壳与 PNG 留在本地，向模型返回校验摘要。
                let manifest = fields.remove("manifest").unwrap_or(Value::Null);
                let bytes = STANDARD
                    .decode(png.as_str().ok_or("打包 PNG 类型无效")?)
                    .map_err(|_| "打包 PNG 编码无效")?;
                let size = bytes.len();
                value = json!({"ok": true, "bytes": size, "worldbook_hash": manifest["世界书哈希"],
                    "program_fingerprint": manifest["程序指纹"], "warnings": fields.remove("warnings")});
                if name == "ygg_pack" {
                    if let Some(path) = args["output_path"].as_str() {
                        let path = export_path(path, "png", false)?;
                        self.apply(project, [(path.clone(), Some(bytes))].into(), cancel)?;
                        value["output_path"] = json!(path);
                    }
                }
            }
            _ => {}
        }
        Ok(value)
    }

    fn run_norms_or_novel_config(
        &mut self,
        project: &Project,
        name: &str,
        args: &Value,
        cancel: &CancellationToken,
    ) -> Result<Value, String> {
        let project_norms = norms::read_project_norms_files(&project.root)?;
        let global_norms = norms::read_global_norms_files(&self.app_data_dir)?;
        let scan_pool = || -> Result<Value, String> {
            let raw = engine::norms_scan_pool(
                serde_json::to_string(&project_norms).map_err(|e| e.to_string())?,
                serde_json::to_string(&global_norms).map_err(|e| e.to_string())?,
            )?;
            parse_engine(&raw)
        };
        let validate_name = |raw_name: &str| -> Result<String, String> {
            let raw = engine::norms_validate_preset_name(raw_name.to_string())?;
            let parsed = parse_engine(&raw)?;
            parsed["name"]
                .as_str()
                .map(ToString::to_string)
                .ok_or_else(|| "非法预设名".to_string())
        };
        match name {
            "ygg_norms_list" => {
                let mut pool = scan_pool()?;
                if let Some(obj) = pool.as_object_mut() {
                    obj.insert("projectWriteScope".into(), json!("project-only"));
                }
                Ok(pool)
            }
            "ygg_norms_show" => {
                let cat = norms::normalize_category(string_arg(args, "category")?)?;
                let preset_name = string_arg(args, "name")?.trim();
                let pool = scan_pool()?;
                let Some(found) = pool
                    .pointer(&format!("/presets/{cat}"))
                    .and_then(Value::as_array)
                    .and_then(|arr| {
                        arr.iter().find(|item| {
                            item["name"].as_str() == Some(preset_name)
                                || item["id"].as_str() == Some(preset_name)
                        })
                    })
                    .cloned()
                else {
                    return Err(format!("找不到{cat}预设：{preset_name}"));
                };
                let markdown = if found["source"].as_str() == Some("builtin") {
                    let raw = engine::norms_export_builtin(cat.into(), preset_name.into())?;
                    parse_engine(&raw)?["markdown"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string()
                } else {
                    let meta_json =
                        serde_json::to_string(&found["meta"]).unwrap_or_else(|_| "{}".into());
                    let body = found["body"].as_str().unwrap_or_default().to_string();
                    let raw = engine::norms_stringify_preset(cat.into(), meta_json, body)?;
                    parse_engine(&raw)?["markdown"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string()
                };
                Ok(json!({
                    "ok": true,
                    "category": cat,
                    "name": found["name"],
                    "source": found["source"],
                    "readonly": found["readonly"],
                    "meta": found["meta"],
                    "body": found["body"],
                    "markdown": markdown,
                }))
            }
            "ygg_norms_save" => {
                let cat = norms::normalize_category(string_arg(args, "category")?)?;
                let safe_name = validate_name(string_arg(args, "name")?)?;
                let body = string_arg(args, "body")?;
                let meta_json = args
                    .get("meta")
                    .map(Value::to_string)
                    .unwrap_or_else(|| "{}".into());
                let dir_name = schema::resolve_guidelines_dir_for_write(&project.root)?;
                let markdown = norms::stringify_preset_for_dir(dir_name, cat, &meta_json, body)?;
                let rel = norms::preset_rel_for_dir(dir_name, cat, &safe_name);
                let _ = project.resolve(&rel)?;
                self.apply(
                    project,
                    [(rel.clone(), Some(markdown.as_bytes().to_vec()))].into(),
                    cancel,
                )?;
                Ok(json!({
                    "ok": true,
                    "scope": "project",
                    "category": cat,
                    "name": safe_name,
                    "path": rel,
                    "markdown": markdown,
                }))
            }
            "ygg_norms_delete" => {
                let cat = norms::normalize_category(string_arg(args, "category")?)?;
                let safe_name = validate_name(string_arg(args, "name")?)?;
                let dir_name = schema::resolve_slot_dir(
                    &project.root,
                    schema::DIR_GUIDELINES_EN,
                    schema::DIR_GUIDELINES_ZH,
                )?
                .unwrap_or(schema::DIR_GUIDELINES_EN);
                let rel = norms::preset_rel_for_dir(dir_name, cat, &safe_name);
                let (_, target) = project.resolve(&rel)?;
                if !target.is_file() {
                    return Err(format!("找不到当前作品的预设：{rel}"));
                }
                let mut changes: BTreeMap<String, Option<Vec<u8>>> = BTreeMap::new();
                changes.insert(rel.clone(), None);
                let mut config_reset = false;
                let cfg_rel = norms::config_rel_for_dir(dir_name);
                if (cat == "文本规范" || cat == "文风") && project_norms.contains_key(cfg_rel)
                {
                    let pool = scan_pool()?;
                    let mut cur_text = pool
                        .pointer("/config/文本规范")
                        .and_then(Value::as_str)
                        .unwrap_or("关闭")
                        .to_string();
                    let mut cur_style = pool
                        .pointer("/config/文风")
                        .and_then(Value::as_str)
                        .unwrap_or("不限定")
                        .to_string();
                    if cat == "文本规范" && cur_text == safe_name {
                        cur_text = "关闭".into();
                        config_reset = true;
                    }
                    if cat == "文风" && cur_style == safe_name {
                        cur_style = "不限定".into();
                        config_reset = true;
                    }
                    if config_reset {
                        let yaml =
                            norms::stringify_config_for_dir(dir_name, &cur_text, &cur_style)?;
                        changes.insert(cfg_rel.into(), Some(yaml.into_bytes()));
                    }
                }
                self.apply(project, changes, cancel)?;
                Ok(json!({
                    "ok": true,
                    "scope": "project",
                    "deletedPath": rel,
                    "configReset": config_reset,
                }))
            }
            "ygg_norms_use" => {
                let pool = scan_pool()?;
                let cur_text = pool
                    .pointer("/config/文本规范")
                    .and_then(Value::as_str)
                    .unwrap_or("关闭");
                let cur_style = pool
                    .pointer("/config/文风")
                    .and_then(Value::as_str)
                    .unwrap_or("不限定");
                let next_text = args["text_norms"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(cur_text);
                let next_style = args["style_preset"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(cur_style);
                let dir_name = schema::resolve_guidelines_dir_for_write(&project.root)?;
                let yaml = norms::stringify_config_for_dir(dir_name, next_text, next_style)?;
                let rel = norms::config_rel_for_dir(dir_name).to_string();
                let _ = project.resolve(&rel)?;
                self.apply(
                    project,
                    [(rel.clone(), Some(yaml.as_bytes().to_vec()))].into(),
                    cancel,
                )?;
                Ok(json!({
                    "ok": true,
                    "path": rel,
                    "config": {"文本规范": next_text, "文风": next_style},
                }))
            }
            "ygg_norms_parse_st_preset" => {
                let raw_path = args["path"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let raw_text = args["json_text"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                if raw_path.is_some() == raw_text.is_some() {
                    return Err(
                        "ygg_norms_parse_st_preset 必须且只能提供 path 或 json_text 之一".into(),
                    );
                }
                let parsed_raw = if let Some(rel) = raw_path {
                    let (norm_rel, target) = project.resolve(rel)?;
                    let target_str = target
                        .to_str()
                        .ok_or_else(|| "文件路径包含非 UTF-8 字符".to_string())?;
                    let fname = Path::new(&norm_rel).file_name().and_then(|s| s.to_str());
                    norms::parse_st_preset_source(Some(target_str), fname, None)?
                } else {
                    norms::parse_st_preset_source(None, None, raw_text.map(str::as_bytes))?
                };
                let parsed = parse_engine(&parsed_raw)?;
                let include_disabled = args["include_disabled"].as_bool().unwrap_or(false);
                let compact = |items: Option<&Vec<Value>>| -> Vec<Value> {
                    items
                        .into_iter()
                        .flatten()
                        .map(|e| {
                            json!({
                                "id": e["id"],
                                "name": e["name"],
                                "role": e["role"],
                                "categoryHint": e["categoryHint"],
                                "defaultSelected": e["defaultSelected"],
                                "switchGroup": e["switchGroup"],
                                "extractedMeta": e["extractedMeta"],
                                "charCount": e["charCount"],
                                "unwrappedVars": e["unwrappedVars"],
                                "dedupedVars": e["dedupedVars"],
                                "flags": e["flags"],
                                "cleanedContent": e["cleanedContent"],
                            })
                        })
                        .collect()
                };
                let mut out = json!({
                    "ok": true,
                    "summary": parsed["summary"],
                    "sampling": parsed["sampling"],
                    "filteredBreakdown": parsed["filteredBreakdown"],
                    "conflicts": parsed["conflicts"],
                    "enabledEntries": compact(parsed["enabledEntries"].as_array()),
                });
                if include_disabled {
                    out["disabledEntries"] =
                        Value::Array(compact(parsed["disabledEntries"].as_array()));
                }
                Ok(out)
            }
            "ygg_novel_config" => {
                let files = project_text_files(project, cancel)?;
                let novel_files: BTreeMap<String, String> = files
                    .into_iter()
                    .filter(|(k, _)| schema::is_novel_path(k))
                    .collect();
                let novel_dir = schema::resolve_novel_dir_for_write(&project.root)?;
                let is_en_novel = novel_dir == schema::DIR_NOVEL_EN;
                let tree = parse_engine(&engine::novel_scan_tree(
                    serde_json::to_string(&novel_files).map_err(|e| e.to_string())?,
                )?)?;
                let branch = args["branch_id"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && *s != "main");
                let (rel_path, mut obj) = if let Some(bid) = branch {
                    let Some(meta) = tree
                        .get("branches")
                        .and_then(Value::as_array)
                        .and_then(|arr| arr.iter().find(|b| b["id"].as_str() == Some(bid)))
                        .and_then(|b| b.get("meta"))
                        .and_then(Value::as_object)
                        .cloned()
                    else {
                        return Err(format!("故事线不存在：{bid}"));
                    };
                    let rel = if is_en_novel {
                        format!("novel/branches/{bid}/branch.yaml")
                    } else {
                        format!("小说/番外/{bid}/支线.yaml")
                    };
                    (rel, meta)
                } else {
                    let meta = tree
                        .get("book")
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    let rel = if is_en_novel {
                        "novel/book.yaml".to_string()
                    } else {
                        "小说/书目.yaml".to_string()
                    };
                    (rel, meta)
                };
                let apply_binding = |map: &mut Map<String, Value>,
                                     key: &str,
                                     zh_key: &str,
                                     raw: &str,
                                     is_text: bool|
                 -> Result<(), String> {
                    if is_en_novel {
                        map.remove(zh_key);
                    }
                    let t = raw.trim();
                    let lower = t.to_ascii_lowercase();
                    if t.is_empty()
                        || t == "跟随作品默认"
                        || matches!(lower.as_str(), "inherit" | "follow")
                    {
                        map.remove(key);
                    } else if is_text && (t == "关闭" || matches!(lower.as_str(), "off" | "none"))
                    {
                        map.insert(
                            key.into(),
                            Value::String(if is_en_novel { "off" } else { "关闭" }.into()),
                        );
                    } else if is_text && (t == "内置默认" || lower == "builtin") {
                        map.insert(
                            key.into(),
                            Value::String(
                                if is_en_novel {
                                    "builtin"
                                } else {
                                    "内置默认"
                                }
                                .into(),
                            ),
                        );
                    } else if !is_text
                        && (t == "不限定"
                            || matches!(lower.as_str(), "off" | "none" | "unrestricted"))
                    {
                        map.insert(
                            key.into(),
                            Value::String(
                                if is_en_novel {
                                    "unrestricted"
                                } else {
                                    "不限定"
                                }
                                .into(),
                            ),
                        );
                    } else {
                        let valid = validate_name(t)?;
                        map.insert(key.into(), Value::String(valid));
                    }
                    Ok(())
                };
                if let Some(tn) = args["text_norms"].as_str() {
                    let k = if is_en_novel {
                        "writing_rules"
                    } else {
                        "文本规范"
                    };
                    apply_binding(&mut obj, k, "文本规范", tn, true)?;
                }
                if let Some(sp) = args["style_preset"].as_str() {
                    let k = if is_en_novel {
                        "style_preset"
                    } else {
                        "文风预设"
                    };
                    apply_binding(&mut obj, k, "文风预设", sp, false)?;
                }
                if let Some(ds) = args["default_style"].as_str() {
                    let k = if is_en_novel {
                        "default_style"
                    } else {
                        "默认文风"
                    };
                    if is_en_novel {
                        obj.remove("默认文风");
                    }
                    let trimmed = ds.trim();
                    if trimmed.is_empty() {
                        obj.remove(k);
                    } else {
                        obj.insert(k.into(), Value::String(trimmed.into()));
                    }
                }
                let yaml_raw =
                    engine::novel_stringify_yaml_core(Value::Object(obj.clone()).to_string())?;
                let yaml = serde_json::from_str::<String>(&yaml_raw).unwrap_or(yaml_raw);
                let _ = project.resolve(&rel_path)?;
                self.apply(
                    project,
                    [(rel_path.clone(), Some(yaml.into_bytes()))].into(),
                    cancel,
                )?;
                Ok(json!({
                    "ok": true,
                    "path": rel_path,
                    "meta": obj,
                }))
            }
            _ => unreachable!(),
        }
    }
}

fn resolve_readable(project: &Project, rel: &str) -> Result<(String, std::path::PathBuf), String> {
    resolve_readable_target(&project.root, rel, true, true)
}

fn children(project: &Project, relative: &str, out: &mut Vec<String>) -> Result<(), String> {
    let path = join_rel_path(&project.root, relative);
    let entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("无法列出目录 {relative}：{e}")),
    };
    for entry in entries {
        let entry = entry.map_err(|e| format!("无法读取目录项：{e}"))?;
        let kind = entry
            .file_type()
            .map_err(|e| format!("无法检查目录项：{e}"))?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.starts_with('.') && name != ".gitkeep" {
            continue;
        }
        let item = format!("{relative}/{name}");
        if kind.is_symlink() || resolve_readable(project, &item).is_err() {
            continue;
        }
        if kind.is_dir() {
            children(project, &item, out)?;
        } else if kind.is_file() {
            out.push(item);
        }
    }
    Ok(())
}

pub(super) fn list_paths(project: &Project, prefix: Option<&str>) -> Result<Vec<String>, String> {
    let prefix = prefix
        .filter(|p| !p.is_empty())
        .map(|p| validate_rel_path(p.trim_end_matches(['/', '\\'])))
        .transpose()?;
    if let Some(prefix) = &prefix {
        if !DIRECTORIES.contains(&prefix.as_str()) {
            resolve_readable(project, prefix)?;
        }
    }
    let mut out = Vec::new();
    for dir in DIRECTORIES {
        if resolve_readable(project, &format!("{dir}/.gitkeep")).is_ok()
            && project.root.join(dir).is_dir()
        {
            children(project, dir, &mut out)?;
        }
    }
    for file in TOP_LEVEL_FILES {
        if project.resolve(file).is_ok_and(|(_, path)| path.is_file()) {
            out.push((*file).into());
        }
    }
    if let Some(prefix) = prefix {
        let segment = format!("{prefix}/");
        out.retain(|path| path == &prefix || path.starts_with(&segment));
    }
    out.sort();
    Ok(out)
}

fn read_text(project: &Project, args: &Value, cancel: &CancellationToken) -> Result<Value, String> {
    let (path, file) = resolve_readable(project, string_arg(args, "path")?)?;
    let start = usize_arg(args, "start_line", 1);
    let end = usize_arg(args, "end_line", usize::MAX);
    if end < start {
        return Err("行范围无效".into());
    }
    let mut reader = BufReader::new(open_regular(&file, &path)?);
    let mut content = String::new();
    let mut line = String::new();
    let mut last = start.saturating_sub(1);
    let mut truncated = false;
    for number in 1..=end {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        line.clear();
        if reader
            .read_line(&mut line)
            .map_err(|e| format!("无法读取 UTF-8 文件 {path}：{e}"))?
            == 0
        {
            break;
        }
        if number < start {
            continue;
        }
        last = number;
        let remaining = MAX_TOOL_OUTPUT - content.len();
        content.push_str(truncate(&line, remaining));
        if line.len() > remaining {
            truncated = true;
            break;
        }
    }
    Ok(
        json!({"ok": true, "path":path, "start_line":start, "end_line":last, "content":content, "truncated":truncated}),
    )
}

fn open_regular(path: &Path, label: &str) -> Result<fs::File, String> {
    if !path.is_file() {
        return Err(format!("目标不是普通文件或不存在：{label}"));
    }
    fs::File::open(path).map_err(|e| format!("无法打开 {label}：{e}"))
}

fn search(project: &Project, args: &Value, cancel: &CancellationToken) -> Result<Value, String> {
    let query = string_arg(args, "query")?;
    if query.is_empty() || query.len() > 512 {
        return Err("检索词长度须在 1 到 512 字节之间".into());
    }
    let regex = args["regex"] == true;
    let limit = usize_arg(args, "limit", 50).min(MAX_SEARCH_MATCHES);
    let mut matches = Vec::new();
    if regex {
        engine::search_text_lines("[]".into(), query.into())?;
    }
    for path in list_paths(project, args["prefix"].as_str())? {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        let (_, file) = resolve_readable(project, &path)?;
        let Ok(text) = fs::read_to_string(file) else {
            continue;
        };
        let lines: Vec<_> = text.lines().collect();
        let indices = if regex {
            let raw = engine::search_text_lines(json!(lines).to_string(), query.into())?;
            serde_json::from_str::<Vec<usize>>(&raw).map_err(|_| "正则检索结果无效")?
        } else {
            lines
                .iter()
                .enumerate()
                .filter_map(|(i, line)| line.contains(query).then_some(i + 1))
                .collect()
        };
        for number in indices {
            matches.push(
                json!({"path": path, "line": number, "text": truncate(lines[number - 1], 800)}),
            );
            if matches.len() == limit {
                return Ok(json!({"ok": true, "matches": matches, "limit_reached": true}));
            }
        }
    }
    Ok(json!({"ok": true, "matches": matches, "limit_reached": false}))
}

fn project_binary_basemap_paths(project: &Project) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for dir in [schema::DIR_MAPS_EN, schema::DIR_MAPS_ZH] {
        for p in list_paths(project, Some(dir))? {
            if schema::is_maps_path(&p) && !p.to_ascii_lowercase().ends_with(".svg") {
                out.push(p);
            }
        }
    }
    Ok(out)
}

fn project_text_files(project: &Project, cancel: &CancellationToken) -> Result<TextFiles, String> {
    let mut files = TextFiles::new();
    let mut bytes = 0;
    for path in list_paths(project, None)? {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        // 引擎仅消费世界书、卡面、外观配置、地图 SVG 与小说文稿；跳过作者资料、只读参考资料、作品指令 AGENTS.md 及非文本位图/字体资产
        if schema::is_author_path(&path)
            || schema::is_reference_path(&path)
            || path == schema::FILE_AGENTS
        {
            continue;
        }
        let (_, file) = project.resolve(&path)?;
        let metadata = fs::metadata(&file).map_err(|e| format!("无法检查引擎文件 {path}：{e}"))?;
        if (schema::is_appearance_path(&path) || schema::is_maps_path(&path))
            && Path::new(&path)
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| {
                    matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "png"
                            | "jpg"
                            | "jpeg"
                            | "webp"
                            | "gif"
                            | "bmp"
                            | "ico"
                            | "psd"
                            | "ttf"
                            | "otf"
                            | "woff"
                            | "woff2"
                    )
                })
        {
            continue;
        }
        if metadata.len() > (MAX_PROJECT_TEXT - bytes) as u64 {
            return Err("项目引擎输入超过大小上限".into());
        }
        match fs::read_to_string(file) {
            Ok(content) => {
                bytes += content.len();
                if bytes > MAX_PROJECT_TEXT {
                    return Err("项目引擎输入超过大小上限".into());
                }
                files.insert(path, content);
            }
            Err(e) if e.kind() == std::io::ErrorKind::InvalidData => {}
            Err(e) => return Err(format!("无法读取引擎文件 {path}：{e}")),
        }
    }
    Ok(files)
}

fn parse_engine(raw: &str) -> Result<Value, String> {
    serde_json::from_str(raw).map_err(|_| "引擎返回的 JSON 无效".into())
}

fn patch(value: &Value, writes: &str) -> Result<BTreeMap<String, Option<Vec<u8>>>, String> {
    let mut changes = BTreeMap::new();
    for path in value["deletedFiles"].as_array().into_iter().flatten() {
        changes.insert(path.as_str().ok_or("引擎删除路径类型无效")?.into(), None);
    }
    for (path, text) in value[writes].as_object().into_iter().flatten() {
        changes.insert(
            path.clone(),
            Some(
                text.as_str()
                    .ok_or("引擎写入内容类型无效")?
                    .as_bytes()
                    .to_vec(),
            ),
        );
    }
    Ok(changes)
}

fn apply_moved_files(
    value: &Value,
    project: &Project,
    changes: &mut BTreeMap<String, Option<Vec<u8>>>,
) -> Result<(), String> {
    for item in value["movedFiles"].as_array().into_iter().flatten() {
        let from = item["from"].as_str().ok_or("引擎迁移源路径类型无效")?;
        let to = item["to"].as_str().ok_or("引擎迁移目标路径类型无效")?;
        let (from_norm, from_path) = project.resolve(from)?;
        let (to_norm, _) = project.resolve(to)?;
        if from_norm == to_norm {
            continue;
        }
        if !changes.contains_key(&to_norm) && from_path.is_file() {
            let bytes =
                fs::read(&from_path).map_err(|e| format!("读取迁移源文件失败 {from_norm}：{e}"))?;
            changes.insert(to_norm, Some(bytes));
        }
        changes.insert(from_norm, None);
    }
    Ok(())
}

fn export_path(raw: &str, format: &str, allow_novel: bool) -> Result<String, String> {
    let path = ensure_managed_rel_path(raw, true)?;
    let allowed = schema::is_author_export_path(&path)
        || (allow_novel && schema::is_novel_export_path(&path));
    if !allowed || Path::new(&path).extension().and_then(|s| s.to_str()) != Some(format) {
        return Err(format!("请使用受管导出目录下的 .{format} 文件路径"));
    }
    Ok(path)
}

#[derive(Deserialize)]
struct EpubEntry {
    name: String,
    content: String,
    #[serde(default)]
    store: bool,
}

fn epub_bytes(entries: &Value) -> Result<Vec<u8>, String> {
    let entries: Vec<EpubEntry> =
        serde_json::from_value(entries.clone()).map_err(|_| "EPUB 文档条目无效")?;
    if !entries
        .first()
        .is_some_and(|e| e.name == "mimetype" && e.content == "application/epub+zip" && e.store)
    {
        return Err("EPUB 首条须为未压缩的 mimetype".into());
    }
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for entry in entries {
        let method = if entry.store {
            CompressionMethod::Stored
        } else {
            CompressionMethod::Deflated
        };
        zip.start_file(
            entry.name,
            SimpleFileOptions::default().compression_method(method),
        )
        .map_err(|e| format!("无法写入 EPUB 条目：{e}"))?;
        zip.write_all(entry.content.as_bytes())
            .map_err(|e| format!("无法写入 EPUB：{e}"))?;
    }
    zip.finish()
        .map(Cursor::into_inner)
        .map_err(|e| format!("无法完成 EPUB：{e}"))
}

#[cfg(test)]
mod unit_tests {
    use super::*;
    use crate::api::agent::AgentProjectTarget;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_project(label: &str) -> (PathBuf, Project) {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("ygg-tools-{label}-{nanos}"));
        let work = root.join("work");
        fs::create_dir_all(&work).unwrap();
        let project = Project::open(
            root.to_str().unwrap(),
            &AgentProjectTarget::LocalDirectory {
                root_path: work.to_str().unwrap().to_string(),
            },
        )
        .unwrap();
        (root, project)
    }

    #[test]
    fn test_apply_moved_files_moves_and_removes_source() {
        let (root, project) = make_temp_project("moved-files");
        let old_rel = "世界书/地点/洛阳.txt";
        let new_rel = "世界书/地点/洛阳/洛阳.txt";
        let old_path = project.root.join(old_rel);
        fs::create_dir_all(old_path.parent().unwrap()).unwrap();
        fs::write(&old_path, "名称: 洛阳\n").unwrap();

        // 1. 目标未出现在 writtenFiles 时，从旧源路径读取迁移内容并删除旧源路径
        let mut changes = BTreeMap::new();
        let value = json!({
            "movedFiles": [{ "from": old_rel, "to": new_rel }]
        });
        apply_moved_files(&value, &project, &mut changes).unwrap();
        assert_eq!(changes.get(old_rel), Some(&None));
        assert_eq!(
            changes.get(new_rel),
            Some(&Some("名称: 洛阳\n".as_bytes().to_vec()))
        );

        let mut tools = TurnTools::new(root.to_str().unwrap().to_string(), false);
        tools
            .apply(&project, changes, &CancellationToken::new())
            .unwrap();
        assert!(!project.root.join(old_rel).exists());
        assert_eq!(
            fs::read_to_string(project.root.join(new_rel)).unwrap(),
            "名称: 洛阳\n"
        );

        // 2. 目标已出现在 writtenFiles 时，保留目标新内容并删除旧源路径
        let old_rel_2 = "世界书/角色/曹操.txt";
        let new_rel_2 = "世界书/角色/曹操/曹操.txt";
        let old_path_2 = project.root.join(old_rel_2);
        fs::create_dir_all(old_path_2.parent().unwrap()).unwrap();
        fs::write(&old_path_2, "名称: 旧曹操\n").unwrap();

        let mut changes_2 = BTreeMap::new();
        changes_2.insert(
            new_rel_2.to_string(),
            Some("名称: 新曹操\n".as_bytes().to_vec()),
        );
        let value_2 = json!({
            "movedFiles": [{ "from": old_rel_2, "to": new_rel_2 }]
        });
        apply_moved_files(&value_2, &project, &mut changes_2).unwrap();
        assert_eq!(changes_2.get(old_rel_2), Some(&None));
        assert_eq!(
            changes_2.get(new_rel_2),
            Some(&Some("名称: 新曹操\n".as_bytes().to_vec()))
        );
        tools
            .apply(&project, changes_2, &CancellationToken::new())
            .unwrap();
        assert!(!project.root.join(old_rel_2).exists());
        assert_eq!(
            fs::read_to_string(project.root.join(new_rel_2)).unwrap(),
            "名称: 新曹操\n"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn test_source_materials_readonly_access_and_engine_exclusion() {
        let (root, project) = make_temp_project("source-readonly");
        let source_path = project.root.join("来源资料/第一卷.txt");
        let author_path = project.root.join("作者资料/通读/总账.yaml");
        let wb_path = project.root.join("世界书/设定/纪年.yaml");
        fs::create_dir_all(source_path.parent().unwrap()).unwrap();
        fs::create_dir_all(author_path.parent().unwrap()).unwrap();
        fs::create_dir_all(wb_path.parent().unwrap()).unwrap();

        let mut large_source = String::new();
        for idx in 1..=20000 {
            large_source.push_str(&format!("第{idx:05}行 山雾漫过长阶，石灯微微摇曳。\n"));
        }
        large_source.push_str("卷末秘辛：旧钟在满潮时自鸣。\n");
        assert!(large_source.len() > 512 * 1024);

        fs::write(&source_path, &large_source).unwrap();
        fs::write(&author_path, "卷次: 第一卷\n").unwrap();
        fs::write(&wb_path, "前缀: 纪元\n").unwrap();

        let mut tools = TurnTools::new(root.to_str().unwrap().to_string(), false);
        let cancel = CancellationToken::new();

        let listed = tools
            .run(
                &project,
                "list_files",
                &json!({"prefix": "来源资料"}),
                &cancel,
            )
            .unwrap();
        assert_eq!(listed["files"], json!(["来源资料/第一卷.txt"]));

        let searched = tools
            .run(
                &project,
                "search_files",
                &json!({"query": "卷末秘辛", "prefix": "来源资料"}),
                &cancel,
            )
            .unwrap();
        assert_eq!(searched["matches"].as_array().unwrap().len(), 1);
        assert_eq!(searched["matches"][0]["line"], 20001);

        let tail = tools
            .run(
                &project,
                "read_file",
                &json!({"path": "来源资料/第一卷.txt", "start_line": 20001, "end_line": 20001}),
                &cancel,
            )
            .unwrap();
        assert_eq!(tail["content"], "卷末秘辛：旧钟在满潮时自鸣。\n");

        // project_text_files 跳过 作者资料/ 与 来源资料/
        let engine_inputs = project_text_files(&project, &cancel).unwrap();
        assert!(!engine_inputs.keys().any(|k| k.starts_with("来源资料/")));
        assert!(!engine_inputs.keys().any(|k| k.starts_with("作者资料/")));
        assert!(engine_inputs.contains_key("世界书/设定/纪年.yaml"));

        // write_file / edit_file / delete_file 明确拒绝修改或删除 来源资料/
        for (tool, args) in [
            (
                "write_file",
                json!({"path": "来源资料/第一卷.txt", "content": "覆写"}),
            ),
            (
                "edit_file",
                json!({"path": "来源资料/第一卷.txt", "old_text": "卷末秘辛", "new_text": "改写"}),
            ),
            ("delete_file", json!({"path": "来源资料/第一卷.txt"})),
        ] {
            let err = tools.run(&project, tool, &args, &cancel).unwrap_err();
            assert_eq!(err, SOURCE_MATERIALS_READONLY_ERR, "工具 {tool} 报错不符");
        }
        assert!(source_path.is_file());

        let _ = fs::remove_dir_all(root);
    }
}
