use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Cursor, ErrorKind, Write};
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use crate::api::agent::extensions::{
    effective_skills_catalog_with_options, filter_out_play_skills, is_client_hidden_skill_id,
    is_play_tool_name, load_effective_skill_doc_with_options, CLIENT_PLAY_BLOCKED_SKILL_MSG,
    CLIENT_PLAY_BLOCKED_TOOL_MSG,
};
use crate::api::agent::skills::{load_skill_doc, skills_catalog};
use crate::engine;
use crate::norms;
use crate::package::generate_default_cover_png;
use crate::storage::{engine_files_subset, now_iso_utc, validate_rel_path};
use crate::workspace::{
    atomic_write_contained, ensure_managed_rel_path, join_rel_path, resolve_managed_target,
    resolve_project_root, resolve_readable_target, schema, validate_basemap_target_rel,
    validate_safe_svg_bytes, workspace_init_local_project_with_options,
};

const MAX_TOOL_OUTPUT: usize = 48 * 1024;
const MAX_PROJECT_TEXT: usize = 24 * 1024 * 1024;
const MAX_SEARCH_MATCHES: usize = 200;
const DIRECTORIES: &[&str] = schema::ALL_TOP_DIRS;
const TOP_LEVEL_FILES: &[&str] = schema::ALL_TOP_FILES;

type TextFiles = BTreeMap<String, String>;

#[derive(Debug)]
pub enum ToolCallError {
    Rpc { code: i64, message: String },
    Execution(String),
}

struct ToolSpec {
    name: &'static str,
    description: &'static str,
    writable: bool,
    required: &'static [&'static str],
    optional: &'static [&'static str],
}

macro_rules! spec {
    ($name:literal, $desc:literal, $writable:expr, [$($req:literal),*], []) => {
        ToolSpec {
            name: $name,
            description: $desc,
            writable: $writable,
            required: &[$($req),*],
            optional: &["project_dir"],
        }
    };
    ($name:literal, $desc:literal, $writable:expr, [$($req:literal),*], [$($opt:literal),+]) => {
        ToolSpec {
            name: $name,
            description: $desc,
            writable: $writable,
            required: &[$($req),*],
            optional: &[$($opt),+, "project_dir"],
        }
    };
}

const TOOL_SPECS: &[ToolSpec] = &[
    // --- Read-only tools (27) ---
    spec!(
        "read_file",
        "Read a UTF-8 file (supports read-only source materials). Line numbers are 1-based and inclusive.",
        false,
        ["path"],
        ["start_line", "end_line"]
    ),
    spec!(
        "list_files",
        "List managed project files and read-only source materials.",
        false,
        [],
        ["prefix"]
    ),
    spec!(
        "search_files",
        "Search UTF-8 lines by keyword or regex (supports read-only source materials).",
        false,
        ["query"],
        ["prefix", "regex", "limit"]
    ),
    spec!("ygg_check", "Check the current worldbook.", false, [], []),
    spec!(
        "ygg_status",
        "Inspect build progress for the current project.",
        false,
        [],
        ["options"]
    ),
    spec!(
        "ygg_context",
        "Preview worldbook routing context.",
        false,
        [],
        ["options"]
    ),
    spec!("ygg_what_if", "Simulate event branches.", false, [], ["options"]),
    spec!("ygg_tree", "Generate event tree Markdown.", false, [], ["options"]),
    spec!(
        "ygg_map_tree",
        "Query spatial partitions, location coordinates, route topology, and existing basemap bindings.",
        false,
        [],
        []
    ),
    spec!(
        "ygg_map_distance",
        "Query straight-line and shortest-path distances, bearing, elevation delta, and travel time per rate.",
        false,
        ["from_id", "to_id"],
        ["rate"]
    ),
    spec!(
        "ygg_map_slice",
        "Render the spatial slice and nearby character distribution for a focus location.",
        false,
        ["focus_id"],
        ["options"]
    ),
    spec!(
        "ygg_map_canvas",
        "Compute target-layer physical bounds, aspect-preserving viewBox, and pixel lookup tables for locations and routes.",
        false,
        [],
        ["parent_id", "space_id", "width", "height", "padding_ratio"]
    ),
    spec!(
        "ygg_map_validate_svg",
        "Read-only validation ensuring a static SVG is safe (no scripts, external links, or event handlers).",
        false,
        ["svg_content"],
        []
    ),
    spec!(
        "ygg_play_status",
        "Inspect play state summary using the active session or payload.",
        false,
        [],
        ["payload"]
    ),
    spec!(
        "ygg_play_context",
        "Generate play routing context using the active session or payload.",
        false,
        [],
        ["payload"]
    ),
    spec!(
        "ygg_play_bookkeeper_prompt",
        "Generate a standalone play bookkeeper prompt; payload may include input and narration.",
        false,
        [],
        ["payload"]
    ),
    spec!("ygg_novel_list", "Scan novel volumes, chapters, and story branches.", false, [], []),
    spec!(
        "ygg_novel_context",
        "Generate POV context for a novel chapter.",
        false,
        ["chapter_path"],
        ["options"]
    ),
    spec!(
        "ygg_novel_check",
        "Check consistency for a chapter or the entire novel.",
        false,
        [],
        ["chapter_path"]
    ),
    spec!(
        "ygg_novel_review_prompt",
        "Generate an isolated deep review prompt.",
        false,
        ["chapter_path"],
        ["fast_check"]
    ),
    spec!(
        "ygg_novel_sync_prompt",
        "Generate an end-of-chapter bookkeeping proposal prompt.",
        false,
        ["chapter_path"],
        ["options"]
    ),
    spec!(
        "ygg_norms_list",
        "List built-in presets, project norms presets, project defaults, and read-only global presets.",
        false,
        [],
        []
    ),
    spec!(
        "ygg_norms_show",
        "Show the full Markdown content of a preset by category and name.",
        false,
        ["category", "name"],
        []
    ),
    spec!(
        "ygg_norms_parse_st_preset",
        "Read-only parse and sanitize a SillyTavern preset JSON (provide either path or json_text).",
        false,
        [],
        ["path", "json_text", "include_disabled"]
    ),
    spec!("ygg_pack_preview", "Generate a character card packaging preview.", false, [], []),
    spec!(
        "ygg_skills_list",
        "List all currently available skills (built-in and custom).",
        false,
        [],
        []
    ),
    spec!(
        "load_skill",
        "Load a skill's SKILL.md or a reference file under references/ on demand.",
        false,
        ["skill_id"],
        ["reference_path"]
    ),
    // --- Write tools (17, hidden and rejected in --read-only mode) ---
    spec!(
        "ygg_init",
        "Initialize a blank Yggdrasill project structure in the target or default directory.",
        true,
        [],
        ["title", "premise", "protagonist_name", "opening_greeting"]
    ),
    spec!(
        "ygg_format",
        "Format the worldbook; dry_run defaults to true.",
        true,
        [],
        ["options", "dry_run"]
    ),
    spec!(
        "ygg_migrate",
        "Migrate worldbook character profiles; dry_run defaults to true.",
        true,
        [],
        ["options", "dry_run"]
    ),
    spec!(
        "ygg_map_save_svg_basemap",
        "Validate a safe static SVG, atomically write it under maps/ (or legacy Chinese alias), and bind it to the world root or a location.",
        true,
        ["file", "svg_content", "bounds"],
        ["location_id"]
    ),
    spec!(
        "ygg_play_init_sandbox",
        "Create a sandbox play session; writes sandbox files when dry_run is false.",
        true,
        [],
        ["options", "dry_run"]
    ),
    spec!(
        "ygg_play_init_card",
        "Create a play session from the current worldbook.",
        true,
        [],
        ["options"]
    ),
    spec!(
        "ygg_play_commit",
        "Commit a play bookkeeping turn; payload requires narration and keepJson, optionally input.",
        true,
        ["payload"],
        ["dry_run"]
    ),
    spec!(
        "ygg_play_rollback",
        "Roll back play floors; payload requires targetFloor.",
        true,
        ["payload"],
        ["dry_run"]
    ),
    spec!(
        "ygg_play_export",
        "Preview a play continuation export; writes back to the worldbook when dry_run is false.",
        true,
        [],
        ["payload", "dry_run"]
    ),
    spec!(
        "ygg_play_config",
        "Update preferences patch and dynamic world-growth toggle (living) for the active play session.",
        true,
        ["patch"],
        ["living", "payload"]
    ),
    spec!(
        "ygg_novel_sync_apply",
        "Validate and apply an end-of-chapter bookkeeping proposal; dry_run defaults to true.",
        true,
        ["proposal"],
        ["chapter_path", "options", "dry_run"]
    ),
    spec!(
        "ygg_novel_export",
        "Preview or export the novel (output_path must be under novel/exports/ or author/exports/, or legacy Chinese aliases).",
        true,
        [],
        ["format", "scope", "options", "output_path"]
    ),
    spec!(
        "ygg_novel_config",
        "Update norms and style bindings in novel/book.yaml or a branch manifest (or legacy Chinese aliases).",
        true,
        [],
        ["branch_id", "text_norms", "style_preset", "default_style"]
    ),
    spec!(
        "ygg_norms_save",
        "Save or create a preset strictly inside the current project's guidelines/ directory (or legacy Chinese alias).",
        true,
        ["category", "name", "body"],
        ["meta"]
    ),
    spec!(
        "ygg_norms_delete",
        "Delete a project-level preset and reset guidelines/config.yaml (or legacy Chinese alias) if referenced.",
        true,
        ["category", "name"],
        []
    ),
    spec!(
        "ygg_norms_use",
        "Update shared default bindings in guidelines/config.yaml (or legacy Chinese alias).",
        true,
        [],
        ["text_norms", "style_preset"]
    ),
    spec!(
        "ygg_pack",
        "Package a character card; writes to disk only when output_path points to a .png under author/exports/ (or legacy Chinese alias).",
        true,
        [],
        ["output_path"]
    ),
];

fn parameter_schema(name: &str) -> Value {
    match name {
        "project_dir" => json!({
            "type": "string",
            "description": "Optional target project root directory; falls back to --project or the current working directory."
        }),
        "start_line" | "end_line" | "limit" => json!({"type": "integer", "minimum": 1}),
        "width" | "height" => json!({"type": "integer", "minimum": 200, "maximum": 8000}),
        "padding_ratio" => json!({"type": "number", "minimum": 0, "maximum": 1}),
        "bounds" => json!({
            "type": "array",
            "items": {"type": "string"},
            "minItems": 4,
            "maxItems": 4
        }),
        "dry_run" | "living" | "include_disabled" | "regex" => json!({"type": "boolean"}),
        "options" | "payload" | "proposal" | "fast_check" | "meta" | "patch" => {
            json!({"type": "object"})
        }
        "category" => {
            json!({"type": "string", "enum": ["rules", "styles", "narrators", "文本规范", "文风", "旁白"]})
        }
        "format" => json!({"type": "string", "enum": ["md", "txt", "epub", "markdown", "text"]}),
        _ => json!({"type": "string"}),
    }
}

pub fn tool_definitions_for(read_only: bool, client_assistant: bool) -> Vec<Value> {
    TOOL_SPECS
        .iter()
        .filter(|spec| !read_only || !spec.writable)
        .filter(|spec| !client_assistant || !is_play_tool_name(spec.name))
        .map(|spec| {
            let properties: Map<String, Value> = spec
                .required
                .iter()
                .chain(spec.optional)
                .map(|param| ((*param).to_string(), parameter_schema(param)))
                .collect();
            json!({
                "name": spec.name,
                "description": spec.description,
                "inputSchema": {
                    "type": "object",
                    "required": spec.required,
                    "properties": properties,
                    "additionalProperties": false
                }
            })
        })
        .collect()
}

pub fn tool_definitions(read_only: bool) -> Vec<Value> {
    tool_definitions_for(read_only, false)
}

pub struct McpToolContext {
    default_project_dir: Option<PathBuf>,
    app_data_dir: Option<PathBuf>,
    read_only: bool,
    client_assistant: bool,
    play_root: Option<PathBuf>,
    play: Value,
    play_files: Option<TextFiles>,
    play_initial_disk: Option<TextFiles>,
    play_disk_backed: bool,
}

impl McpToolContext {
    pub fn new(
        default_project_dir: Option<PathBuf>,
        app_data_dir: Option<PathBuf>,
        read_only: bool,
    ) -> Self {
        Self {
            default_project_dir,
            app_data_dir,
            read_only,
            client_assistant: false,
            play_root: None,
            play: json!({"floors": [], "chatLines": []}),
            play_files: None,
            play_initial_disk: None,
            play_disk_backed: false,
        }
    }

    pub fn with_client_assistant(mut self, client_assistant: bool) -> Self {
        self.client_assistant = client_assistant;
        self
    }

    pub fn call(&mut self, name: &str, raw_args: &Value) -> Result<Value, ToolCallError> {
        if self.client_assistant && (is_play_tool_name(name) || name.starts_with("ygg_play_")) {
            return Err(ToolCallError::Execution(
                CLIENT_PLAY_BLOCKED_TOOL_MSG.into(),
            ));
        }
        let Some(spec) = TOOL_SPECS.iter().find(|s| s.name == name) else {
            return Err(ToolCallError::Rpc {
                code: -32601,
                message: format!("未知工具：{name}"),
            });
        };
        if self.read_only && spec.writable {
            return Err(ToolCallError::Rpc {
                code: -32602,
                message: format!("只读模式禁止调用写入工具：{name}"),
            });
        }
        let mut args = raw_args.clone();
        validate_args(spec, &mut args).map_err(|message| ToolCallError::Rpc {
            code: -32602,
            message,
        })?;
        self.dispatch(name, &args).map_err(ToolCallError::Execution)
    }

    fn app_data_str(&self) -> Option<&str> {
        self.app_data_dir
            .as_deref()
            .and_then(|p| p.to_str())
            .filter(|s| !s.trim().is_empty())
    }

    fn allow_edit_builtin_skills(&self) -> bool {
        self.app_data_str()
            .and_then(|dir| crate::storage::load_settings(dir).ok())
            .is_some_and(|s| s.allow_edit_builtin_skills)
    }

    fn resolve_project_root_for(&self, args: &Value) -> Result<PathBuf, String> {
        if let Some(raw) = args["project_dir"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return resolve_project_root(raw);
        }
        if let Some(default_dir) = self.default_project_dir.as_deref() {
            let raw = default_dir
                .to_str()
                .ok_or_else(|| "默认作品目录路径不是有效 UTF-8".to_string())?;
            return resolve_project_root(raw);
        }
        let cwd = std::env::current_dir().map_err(|e| format!("无法获取当前工作目录：{e}"))?;
        let raw = cwd
            .to_str()
            .ok_or_else(|| "当前工作目录路径不是有效 UTF-8".to_string())?;
        resolve_project_root(raw)
    }

    fn resolve_init_target(&self, args: &Value) -> Result<PathBuf, String> {
        if let Some(raw) = args["project_dir"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Ok(PathBuf::from(raw));
        }
        if let Some(default_dir) = &self.default_project_dir {
            return Ok(default_dir.clone());
        }
        std::env::current_dir().map_err(|e| format!("无法获取当前工作目录：{e}"))
    }

    fn reset_play_if_switched(&mut self, root: &Path) {
        if self.play_root.as_deref() != Some(root) {
            self.play_root = Some(root.to_path_buf());
            self.play = json!({"floors": [], "chatLines": []});
            self.play_files = None;
            self.play_initial_disk = None;
            self.play_disk_backed = false;
        }
    }

    fn dispatch(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "read_file" => {
                let root = self.resolve_project_root_for(args)?;
                read_project_text(&root, args)
            }
            "list_files" => {
                let root = self.resolve_project_root_for(args)?;
                Ok(json!({
                    "ok": true,
                    "files": list_project_paths(&root, args["prefix"].as_str())?
                }))
            }
            "search_files" => {
                let root = self.resolve_project_root_for(args)?;
                search_project_files(&root, args)
            }
            "ygg_map_validate_svg" => {
                let raw = engine::ide_validate_safe_svg(string_arg(args, "svg_content")?.into())?;
                parse_engine(&raw)
            }
            "ygg_skills_list" => {
                let include_play = !self.client_assistant;
                let catalog = if let Some(dir) = self.app_data_str() {
                    effective_skills_catalog_with_options(
                        dir,
                        self.allow_edit_builtin_skills(),
                        include_play,
                    )?
                } else {
                    let mut cat = skills_catalog()?;
                    if !include_play {
                        filter_out_play_skills(&mut cat);
                    }
                    cat
                };
                serde_json::to_value(catalog).map_err(|e| e.to_string())
            }
            "load_skill" => {
                let skill_id = string_arg(args, "skill_id")?;
                let include_play = !self.client_assistant;
                if !include_play && is_client_hidden_skill_id(skill_id) {
                    return Err(CLIENT_PLAY_BLOCKED_SKILL_MSG.into());
                }
                let reference = args["reference_path"].as_str();
                let doc = if let Some(dir) = self.app_data_str() {
                    load_effective_skill_doc_with_options(
                        dir,
                        self.allow_edit_builtin_skills(),
                        skill_id,
                        reference,
                        include_play,
                    )?
                } else {
                    load_skill_doc(skill_id, reference)?
                };
                serde_json::to_value(doc).map_err(|e| e.to_string())
            }
            "ygg_init" => {
                let target = self.resolve_init_target(args)?;
                let target_str = target
                    .to_str()
                    .ok_or_else(|| "初始化目录路径不是有效 UTF-8".to_string())?;
                let app_data = self.app_data_str().unwrap_or("");
                let title = args["title"].as_str().unwrap_or("");
                let premise = args["premise"].as_str().unwrap_or("");
                let protagonist = args["protagonist_name"].as_str().unwrap_or("");
                let opening = args["opening_greeting"].as_str().unwrap_or("");
                let raw = workspace_init_local_project_with_options(
                    app_data,
                    target_str,
                    title,
                    premise,
                    protagonist,
                    opening,
                )?;
                let parsed: Value =
                    serde_json::from_str(&raw).unwrap_or_else(|_| json!({"ok": true}));
                Ok(json!({
                    "ok": true,
                    "root": target_str,
                    "workspace": parsed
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
                    let root = self.resolve_project_root_for(args)?;
                    let (norm_rel, target) = resolve_managed_target(&root, rel, true)?;
                    let target_str = target
                        .to_str()
                        .ok_or_else(|| "文件路径包含非 UTF-8 字符".to_string())?;
                    let fname = Path::new(&norm_rel).file_name().and_then(|s| s.to_str());
                    norms::parse_st_preset_source(Some(target_str), fname, None)?
                } else {
                    norms::parse_st_preset_source(None, None, raw_text.map(str::as_bytes))?
                };
                format_st_preset_result(
                    &parse_engine(&parsed_raw)?,
                    args["include_disabled"].as_bool().unwrap_or(false),
                )
            }
            "ygg_play_init_sandbox"
            | "ygg_play_init_card"
            | "ygg_play_context"
            | "ygg_play_status"
            | "ygg_play_bookkeeper_prompt"
            | "ygg_play_commit"
            | "ygg_play_rollback"
            | "ygg_play_export"
            | "ygg_play_config" => {
                let root = self.resolve_project_root_for(args)?;
                self.reset_play_if_switched(&root);
                self.run_play(&root, name, args)
            }
            "ygg_norms_list" | "ygg_norms_show" | "ygg_norms_save" | "ygg_norms_delete"
            | "ygg_norms_use" | "ygg_novel_config" => {
                let root = self.resolve_project_root_for(args)?;
                self.run_norms_or_novel_config(&root, name, args)
            }
            _ => {
                let root = self.resolve_project_root_for(args)?;
                self.run_engine(&root, name, args)
            }
        }
    }

    fn run_engine(&self, root: &Path, name: &str, args: &Value) -> Result<Value, String> {
        let files = project_text_files(root)?;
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
                let maps_dir = schema::resolve_maps_dir_for_write(root)?;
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
            apply_changes(root, changes)?;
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
                let existing_binaries = project_binary_basemap_paths(root)?;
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
                    if let Some(global_norms) = self
                        .app_data_str()
                        .and_then(|dir| norms::read_global_norms_files(dir).ok())
                    {
                        if !global_norms.is_empty() {
                            options.insert("globalNormsFiles".into(), json!(global_norms));
                        }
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
                let cover_rel = if resolve_managed_target(root, "appearance/cover.png", true)
                    .is_ok_and(|(_, p)| p.is_file())
                {
                    "appearance/cover.png"
                } else if resolve_managed_target(root, "appearance/封面.png", true)
                    .is_ok_and(|(_, p)| p.is_file())
                {
                    "appearance/封面.png"
                } else {
                    "外观/封面.png"
                };
                let (_, cover) = resolve_managed_target(root, cover_rel, true)?;
                let bytes = if cover.is_file() {
                    fs::read(cover).map_err(|e| format!("无法读取封面：{e}"))?
                } else {
                    generate_default_cover_png(240, 320)
                };
                engine::repack_card_png(
                    json!({
                        "baseCard": shell,
                        "files": engine_files_subset(&files),
                        "avatarPngBase64": STANDARD.encode(bytes),
                        "isTemplateShell": true,
                        "skipSampling": true
                    })
                    .to_string(),
                )
            }
            _ => return Err("未知的引擎工具".into()),
        }?;

        let mut value = parse_engine(&raw)?;
        if value["ok"] == false {
            return Ok(value);
        }
        match name {
            "ygg_format" | "ygg_migrate" if !dry => {
                let changes = patch_from_engine(&value, "updatedFiles")?;
                apply_changes(root, changes)?;
                value["applied"] = json!(true);
            }
            "ygg_novel_sync_apply" if !dry => {
                let mut changes = patch_from_engine(&value, "writtenFiles")?;
                apply_moved_files(&value, root, &mut changes)?;
                if let (Some(path), Some(text)) = (
                    value["updatedChapterPath"].as_str(),
                    value["updatedChapterMarkdown"].as_str(),
                ) {
                    let path = if schema::is_novel_path(path) {
                        path.into()
                    } else {
                        let novel_dir = schema::resolve_novel_dir_for_write(root)?;
                        format!("{novel_dir}/{path}")
                    };
                    changes.insert(path, Some(text.as_bytes().to_vec()));
                }
                apply_changes(root, changes)?;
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
                    apply_changes(root, [(path.clone(), Some(bytes))].into())?;
                    value["output_path"] = json!(path);
                    value["bytes"] = json!(size);
                }
            }
            "ygg_pack" | "ygg_pack_preview" => {
                let fields = value.as_object_mut().ok_or("打包结果无效")?;
                let png = fields.remove("pngBase64").ok_or("打包结果缺少 PNG")?;
                let manifest = fields.remove("manifest").unwrap_or(Value::Null);
                let bytes = STANDARD
                    .decode(png.as_str().ok_or("打包 PNG 类型无效")?)
                    .map_err(|_| "打包 PNG 编码无效")?;
                let size = bytes.len();
                value = json!({
                    "ok": true,
                    "bytes": size,
                    "worldbook_hash": manifest["世界书哈希"],
                    "program_fingerprint": manifest["程序指纹"],
                    "warnings": fields.remove("warnings")
                });
                if name == "ygg_pack" {
                    if let Some(path) = args["output_path"].as_str() {
                        let path = export_path(path, "png", false)?;
                        apply_changes(root, [(path.clone(), Some(bytes))].into())?;
                        value["output_path"] = json!(path);
                    }
                }
            }
            _ => {}
        }
        Ok(value)
    }

    fn run_play(&mut self, root: &Path, name: &str, args: &Value) -> Result<Value, String> {
        let disk = engine_files_subset(&project_text_files(root)?);
        let mut payload = self.play.clone();
        let mut base = self.play_files.clone().unwrap_or_else(|| disk.clone());
        if let Some(previous) = &self.play_initial_disk {
            for (key, text) in &disk {
                if previous.get(key) != Some(text) {
                    base.insert(key.clone(), text.clone());
                }
            }
            for key in previous.keys().filter(|k| !disk.contains_key(*k)) {
                base.remove(key);
            }
        }
        if let Some(user) = args["payload"].as_object() {
            if user.contains_key("files") {
                return Err("游玩文件仅从当前项目读取".into());
            }
            for (key, value) in user {
                payload[key] = value.clone();
            }
        }
        if let Some(session_obj) = payload.get("session").and_then(Value::as_object).cloned() {
            if payload.get("living").is_none() {
                if let Some(living) = session_obj.get("living") {
                    payload["living"] = living.clone();
                }
            }
            if payload.get("preferences").is_none() {
                if let Some(prefs) = session_obj.get("preferences") {
                    payload["preferences"] = prefs.clone();
                }
            }
        }
        if payload.get("recentMessages").is_none() {
            if let Some(lines) = payload.get("chatLines").and_then(Value::as_array) {
                let recent: Vec<Value> = lines
                    .iter()
                    .rev()
                    .take(12)
                    .cloned()
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect();
                payload["recentMessages"] = Value::Array(recent);
            }
        }
        payload["files"] = json!(base);
        payload["nowIso"] = json!(now_iso_utc());

        if name == "ygg_play_config" {
            let Some(session_val) = payload.get("session").cloned().filter(Value::is_object) else {
                return Err("当前尚无进行中的扮演会话，请先调用 ygg_play_init_card / ygg_play_init_sandbox 或通过 payload.session 传入".into());
            };
            let patch = args.get("patch").cloned().unwrap_or_else(|| json!({}));
            let update_raw = engine::play_update_preferences(
                json!({
                    "session": session_val,
                    "patch": patch,
                    "nowIso": now_iso_utc(),
                })
                .to_string(),
            )?;
            let parsed = parse_engine(&update_raw)?;
            if parsed["ok"] != true {
                return Ok(parsed);
            }
            let mut next_session = parsed["session"].clone();
            if let Some(living) = args.get("living").and_then(Value::as_bool) {
                if let Some(obj) = next_session.as_object_mut() {
                    obj.insert("living".into(), Value::Bool(living));
                }
            }
            let project_norms = norms::read_project_norms_files(root).unwrap_or_default();
            let global_norms = self
                .app_data_str()
                .and_then(|dir| norms::read_global_norms_files(dir).ok())
                .unwrap_or_default();
            let resolved_raw = engine::play_resolve_norms(
                json!({
                    "preferences": next_session.get("preferences").cloned().unwrap_or_else(|| json!({})),
                    "normsFiles": project_norms,
                    "globalNormsFiles": global_norms,
                })
                .to_string(),
            )?;
            let resolved = parse_engine(&resolved_raw)?;
            let play = self.play.as_object_mut().expect("play state is an object");
            play.insert("session".into(), next_session.clone());
            if let Some(living) = next_session.get("living").cloned() {
                play.insert("living".into(), living);
            }
            return Ok(json!({
                "ok": true,
                "session": next_session,
                "preferences": parsed["preferences"],
                "living": next_session.get("living").cloned().unwrap_or(Value::Bool(true)),
                "resolvedNorms": resolved,
            }));
        }

        if matches!(name, "ygg_play_context" | "ygg_play_bookkeeper_prompt") {
            let project_norms = norms::read_project_norms_files(root).unwrap_or_default();
            let global_norms = self
                .app_data_str()
                .and_then(|dir| norms::read_global_norms_files(dir).ok())
                .unwrap_or_default();
            payload["normsFiles"] = json!(project_norms);
            payload["globalNormsFiles"] = json!(global_norms);
        }
        let raw_payload = payload.to_string();
        let options = args["options"].as_object().cloned().unwrap_or_default();
        let raw = match name {
            "ygg_play_init_sandbox" => engine::play_init_sandbox(json!(options).to_string()),
            "ygg_play_init_card" => {
                engine::play_init_card(json!(disk).to_string(), json!(options).to_string())
            }
            "ygg_play_context" => engine::play_build_context(raw_payload),
            "ygg_play_status" => engine::play_status(raw_payload),
            "ygg_play_bookkeeper_prompt" => engine::play_build_bookkeeper_prompt(raw_payload),
            "ygg_play_commit" => engine::play_commit_turn(raw_payload),
            "ygg_play_rollback" => engine::play_rollback(raw_payload),
            "ygg_play_export" => engine::play_export_to_canon(raw_payload),
            _ => unreachable!(),
        }?;
        let mut value = parse_engine(&raw)?;
        if value["ok"] == false {
            return Ok(value);
        }
        let mut advance_session = name.starts_with("ygg_play_init_");
        if name == "ygg_play_init_card" {
            self.play_disk_backed = true;
        }
        if let Some(files) = value.as_object_mut().and_then(|v| v.remove("files")) {
            let files: TextFiles =
                serde_json::from_value(files).map_err(|_| "游玩引擎文件表无效")?;
            let session_disk_backed = self.play_disk_backed || self.play_files.is_none();
            let default_dry = match name {
                "ygg_play_commit" | "ygg_play_rollback" => !session_disk_backed,
                _ => true,
            };
            let dry = args["dry_run"].as_bool().unwrap_or(default_dry);
            let write = !dry;
            if write
                && !session_disk_backed
                && matches!(name, "ygg_play_commit" | "ygg_play_rollback")
            {
                return Err(
                    "当前游玩会话为内存沙箱（未落盘），禁止直接覆写项目磁盘文件；请保持 dry_run=true"
                        .into(),
                );
            }
            if write {
                let before = if name == "ygg_play_init_sandbox" {
                    TextFiles::new()
                } else {
                    base.clone()
                };
                let changes = file_diff(&before, &files);
                apply_changes(root, changes)?;
            }
            if name == "ygg_play_init_sandbox" {
                self.play_disk_backed = write;
            }
            advance_session = write
                || name.starts_with("ygg_play_init_")
                || (!session_disk_backed && args.get("dry_run").is_none());
            if name != "ygg_play_export" && advance_session {
                self.play_files = Some(files.clone());
                self.play_initial_disk = Some(if write {
                    engine_files_subset(&project_text_files(root)?)
                } else {
                    disk
                });
            }
            value["file_paths"] = json!(files.keys().collect::<Vec<_>>());
            value["dry_run"] = json!(!write);
        }
        if value["session"].is_object() && name != "ygg_play_export" && advance_session {
            let play = self.play.as_object_mut().expect("play state is an object");
            play.insert("session".into(), value["session"].clone());
            play.insert("state".into(), value["state"].clone());
            match name {
                "ygg_play_init_card" | "ygg_play_init_sandbox" => {
                    play.insert("floors".into(), json!([value["floorRecord"].clone()]));
                    play.insert("chatLines".into(), value["chatLines"].clone());
                }
                "ygg_play_commit" => {
                    if let Some(floors) = play.get_mut("floors").and_then(Value::as_array_mut) {
                        floors.push(value["floorRecord"].clone());
                    }
                    if let (Some(chat), Some(lines)) = (
                        play.get_mut("chatLines").and_then(Value::as_array_mut),
                        value["chatLines"].as_array(),
                    ) {
                        chat.extend(lines.iter().cloned());
                    }
                }
                "ygg_play_rollback" => {
                    let floor = value["session"]["currentFloor"].as_u64().unwrap_or(0);
                    if let Some(floors) = play.get_mut("floors").and_then(Value::as_array_mut) {
                        floors.retain(|entry| entry["floor"].as_u64().is_some_and(|n| n <= floor));
                    }
                    play.insert("chatLines".into(), value["chatLines"].clone());
                }
                _ => {}
            }
        }
        Ok(value)
    }

    fn run_norms_or_novel_config(
        &self,
        root: &Path,
        name: &str,
        args: &Value,
    ) -> Result<Value, String> {
        let project_norms = norms::read_project_norms_files(root)?;
        let global_norms = self
            .app_data_str()
            .and_then(|dir| norms::read_global_norms_files(dir).ok())
            .unwrap_or_default();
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
                let dir_name = schema::resolve_guidelines_dir_for_write(root)?;
                let markdown = norms::stringify_preset_for_dir(dir_name, cat, &meta_json, body)?;
                let rel = norms::preset_rel_for_dir(dir_name, cat, &safe_name);
                let (norm, _) = resolve_managed_target(root, &rel, true)?;
                apply_changes(
                    root,
                    [(norm.clone(), Some(markdown.as_bytes().to_vec()))].into(),
                )?;
                Ok(json!({
                    "ok": true,
                    "scope": "project",
                    "category": cat,
                    "name": safe_name,
                    "path": norm,
                    "markdown": markdown,
                }))
            }
            "ygg_norms_delete" => {
                let cat = norms::normalize_category(string_arg(args, "category")?)?;
                let safe_name = validate_name(string_arg(args, "name")?)?;
                let dir_name = schema::resolve_slot_dir(
                    root,
                    schema::DIR_GUIDELINES_EN,
                    schema::DIR_GUIDELINES_ZH,
                )?
                .unwrap_or(schema::DIR_GUIDELINES_EN);
                let rel = norms::preset_rel_for_dir(dir_name, cat, &safe_name);
                let (norm, target) = resolve_managed_target(root, &rel, true)?;
                if !target.is_file() {
                    return Err(format!("找不到当前作品的预设：{norm}"));
                }
                let mut changes: BTreeMap<String, Option<Vec<u8>>> = BTreeMap::new();
                changes.insert(norm.clone(), None);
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
                apply_changes(root, changes)?;
                Ok(json!({
                    "ok": true,
                    "scope": "project",
                    "deletedPath": norm,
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
                let dir_name = schema::resolve_guidelines_dir_for_write(root)?;
                let yaml = norms::stringify_config_for_dir(dir_name, next_text, next_style)?;
                let rel = norms::config_rel_for_dir(dir_name).to_string();
                let (norm, _) = resolve_managed_target(root, &rel, true)?;
                apply_changes(root, [(norm.clone(), Some(yaml.into_bytes()))].into())?;
                Ok(json!({
                    "ok": true,
                    "path": norm,
                    "config": {"文本规范": next_text, "文风": next_style},
                }))
            }
            "ygg_novel_config" => {
                let files = project_text_files(root)?;
                let novel_files: TextFiles = files
                    .into_iter()
                    .filter(|(k, _)| schema::is_novel_path(k))
                    .collect();
                let novel_dir = schema::resolve_novel_dir_for_write(root)?;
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
                let (norm, _) = resolve_managed_target(root, &rel_path, true)?;
                apply_changes(root, [(norm.clone(), Some(yaml.into_bytes()))].into())?;
                Ok(json!({
                    "ok": true,
                    "path": norm,
                    "meta": obj,
                }))
            }
            _ => unreachable!(),
        }
    }
}

fn format_st_preset_result(parsed: &Value, include_disabled: bool) -> Result<Value, String> {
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
        out["disabledEntries"] = Value::Array(compact(parsed["disabledEntries"].as_array()));
    }
    Ok(out)
}

fn validate_args(spec: &ToolSpec, args: &mut Value) -> Result<(), String> {
    let fields = args.as_object_mut().ok_or("工具参数必须是 JSON 对象")?;
    for key in spec.required {
        if !fields.contains_key(*key) {
            return Err(format!("缺少参数 {key}"));
        }
    }
    for (key, value) in fields.iter() {
        let optional = spec.optional.contains(&key.as_str());
        if !optional && !spec.required.contains(&key.as_str()) {
            return Err(format!("工具 {} 不接受参数 {key}", spec.name));
        }
        if optional && value.is_null() {
            continue;
        }
        let schema = parameter_schema(key);
        let valid = match schema["type"].as_str() {
            Some("integer") => value.as_i64().is_some_and(|v| {
                schema["minimum"].as_i64().is_none_or(|min| v >= min)
                    && schema["maximum"].as_i64().is_none_or(|max| v <= max)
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

fn string_arg<'a>(args: &'a Value, name: &str) -> Result<&'a str, String> {
    args[name]
        .as_str()
        .ok_or_else(|| format!("缺少字符串参数 {name}"))
}

fn map_layer_id<'a>(args: &'a Value, name: &str) -> Option<&'a str> {
    args[name]
        .as_str()
        .map(str::trim)
        .filter(|id| !matches!(*id, "" | "__world__"))
}

fn parse_engine(raw: &str) -> Result<Value, String> {
    serde_json::from_str(raw).map_err(|_| "引擎返回的 JSON 无效".into())
}

fn children(root: &Path, relative: &str, out: &mut Vec<String>) -> Result<(), String> {
    let path = join_rel_path(root, relative);
    let entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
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
        if kind.is_symlink() || resolve_readable_target(root, &item, true, true).is_err() {
            continue;
        }
        if kind.is_dir() {
            children(root, &item, out)?;
        } else if kind.is_file() {
            out.push(item);
        }
    }
    Ok(())
}

fn list_project_paths(root: &Path, prefix: Option<&str>) -> Result<Vec<String>, String> {
    let prefix = prefix
        .filter(|p| !p.is_empty())
        .map(|p| validate_rel_path(p.trim_end_matches(['/', '\\'])))
        .transpose()?;
    if let Some(prefix) = &prefix {
        if !DIRECTORIES.contains(&prefix.as_str()) {
            resolve_readable_target(root, prefix, true, true)?;
        }
    }
    let mut out = Vec::new();
    for dir in DIRECTORIES {
        if resolve_readable_target(root, &format!("{dir}/.gitkeep"), true, true).is_ok()
            && root.join(dir).is_dir()
        {
            children(root, dir, &mut out)?;
        }
    }
    for file in TOP_LEVEL_FILES {
        if resolve_managed_target(root, file, true).is_ok_and(|(_, path)| path.is_file()) {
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

fn usize_arg(args: &Value, name: &str, default: usize) -> usize {
    args[name]
        .as_u64()
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(default)
}

fn truncate(text: &str, max_bytes: usize) -> &str {
    &text[..text.floor_char_boundary(max_bytes.min(text.len()))]
}

fn read_project_text(root: &Path, args: &Value) -> Result<Value, String> {
    let (path, file) = resolve_readable_target(root, string_arg(args, "path")?, true, true)?;
    let start = usize_arg(args, "start_line", 1);
    let end = usize_arg(args, "end_line", usize::MAX);
    if end < start {
        return Err("行范围无效".into());
    }
    if !file.is_file() {
        return Err(format!("目标不是普通文件或不存在：{path}"));
    }
    let mut reader =
        BufReader::new(fs::File::open(&file).map_err(|e| format!("无法打开 {path}：{e}"))?);
    let mut content = String::new();
    let mut line = String::new();
    let mut last = start.saturating_sub(1);
    let mut truncated = false;
    for number in 1..=end {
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
    Ok(json!({
        "ok": true,
        "path": path,
        "start_line": start,
        "end_line": last,
        "content": content,
        "truncated": truncated,
    }))
}

fn search_project_files(root: &Path, args: &Value) -> Result<Value, String> {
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
    for path in list_project_paths(root, args["prefix"].as_str())? {
        let (_, file) = resolve_readable_target(root, &path, true, true)?;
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
            matches.push(json!({
                "path": path,
                "line": number,
                "text": truncate(lines[number - 1], 800),
            }));
            if matches.len() == limit {
                return Ok(json!({"ok": true, "matches": matches, "limit_reached": true}));
            }
        }
    }
    Ok(json!({"ok": true, "matches": matches, "limit_reached": false}))
}

fn project_binary_basemap_paths(root: &Path) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for dir in [schema::DIR_MAPS_EN, schema::DIR_MAPS_ZH] {
        for p in list_project_paths(root, Some(dir))? {
            if schema::is_maps_path(&p) && !p.to_ascii_lowercase().ends_with(".svg") {
                out.push(p);
            }
        }
    }
    Ok(out)
}

fn project_text_files(root: &Path) -> Result<TextFiles, String> {
    let mut files = TextFiles::new();
    let mut bytes = 0;
    for path in list_project_paths(root, None)? {
        if schema::is_author_path(&path)
            || schema::is_reference_path(&path)
            || path == schema::FILE_AGENTS
        {
            continue;
        }
        let (_, file) = resolve_managed_target(root, &path, true)?;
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
            Err(e) if e.kind() == ErrorKind::InvalidData => {}
            Err(e) => return Err(format!("无法读取引擎文件 {path}：{e}")),
        }
    }
    Ok(files)
}

fn apply_changes(root: &Path, changes: BTreeMap<String, Option<Vec<u8>>>) -> Result<(), String> {
    for (rel, content) in changes {
        let (norm, target) = resolve_managed_target(root, &rel, true)?;
        match content {
            Some(bytes) => atomic_write_contained(root, &norm, &bytes)?,
            None => match fs::remove_file(target) {
                Ok(()) => {}
                Err(e) if e.kind() == ErrorKind::NotFound => {}
                Err(e) => return Err(format!("无法删除 {norm}：{e}")),
            },
        }
    }
    Ok(())
}

fn patch_from_engine(
    value: &Value,
    writes: &str,
) -> Result<BTreeMap<String, Option<Vec<u8>>>, String> {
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
    root: &Path,
    changes: &mut BTreeMap<String, Option<Vec<u8>>>,
) -> Result<(), String> {
    for item in value["movedFiles"].as_array().into_iter().flatten() {
        let from = item["from"].as_str().ok_or("引擎迁移源路径类型无效")?;
        let to = item["to"].as_str().ok_or("引擎迁移目标路径类型无效")?;
        let (from_norm, from_path) = resolve_managed_target(root, from, true)?;
        let (to_norm, _) = resolve_managed_target(root, to, true)?;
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

fn file_diff(before: &TextFiles, after: &TextFiles) -> BTreeMap<String, Option<Vec<u8>>> {
    let delete = before
        .keys()
        .filter(|p| !after.contains_key(*p))
        .map(|p| (p.clone(), None));
    let write = after
        .iter()
        .filter(|(p, text)| before.get(*p) != Some(*text))
        .map(|(p, text)| (p.clone(), Some(text.as_bytes().to_vec())));
    delete.chain(write).collect()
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
