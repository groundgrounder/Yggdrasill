use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Cursor, Write};
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use super::extensions::{effective_skills_catalog, load_effective_skill_doc};
use super::snapshot::{Project, TurnSnapshot};
use crate::engine;
use crate::norms;
use crate::package::generate_default_cover_png;
use crate::storage::{engine_files_subset, now_iso_utc, validate_rel_path};
use crate::workspace::{
    ensure_managed_rel_path, join_rel_path, validate_basemap_target_rel, validate_safe_svg_bytes,
};

pub(super) const MAX_TOOL_OUTPUT: usize = 48 * 1024;
const MAX_PROJECT_TEXT: usize = 24 * 1024 * 1024;
const MAX_SEARCH_MATCHES: usize = 200;
const DIRECTORIES: &[&str] = &["世界书", "外观", "小说", "地图", "规范", "作者资料"];
const TOP_LEVEL_FILES: &[&str] = &["卡面.yaml", "yggdrasill.yaml", "AGENTS.md"];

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
        "读取 UTF-8 文件，行号从 1 开始，首尾均包含。",
        ["path"],
        ["start_line", "end_line"]
    ),
    tool!(
        "write_file",
        "写入完整 UTF-8 文件，覆盖时会记录轮次快照。",
        ["path", "content"],
        []
    ),
    tool!(
        "edit_file",
        "仅替换恰好出现一次的旧文本。",
        ["path", "old_text", "new_text"],
        []
    ),
    tool!("delete_file", "删除受管文件。", ["path"], []),
    tool!("list_files", "列出项目内受管文件。", [], ["prefix"]),
    tool!(
        "search_files",
        "按关键词或正则检索 UTF-8 行。",
        ["query"],
        ["prefix", "regex", "limit"]
    ),
    tool!(
        "list_skills",
        "列出当前可用的全部 Skill（含内置与自定义技能）。",
        [],
        []
    ),
    tool!(
        "load_skill",
        "读取指定 Skill 的操作说明及参考清单。",
        ["skill_id"],
        []
    ),
    tool!(
        "load_skill_reference",
        "读取指定 Skill 的参考资料。",
        ["skill_id", "reference_path"],
        []
    ),
    tool!("ygg_check", "检查当前世界书。", [], []),
    tool!(
        "ygg_map_tree",
        "查询空间分区、地点坐标、通道拓扑与既有底图绑定概况。",
        [],
        []
    ),
    tool!(
        "ygg_map_distance",
        "查询两地直线与通道最短路距离、方位、高差与各速率耗时。",
        ["from_id", "to_id"],
        ["rate"]
    ),
    tool!(
        "ygg_map_slice",
        "渲染指定焦点地点的空间切片与周边角色分布。",
        ["focus_id"],
        ["options"]
    ),
    tool!(
        "ygg_map_canvas",
        "计算目标层物理覆盖范围、等比 viewBox 及各地点/通道的 (svgX, svgY) 像素对照表与可选主题语义变量。",
        [],
        ["parent_id", "space_id", "width", "height", "padding_ratio"]
    ),
    tool!(
        "ygg_map_save_svg_basemap",
        "校验静态安全 SVG 并原子写入 地图/<file> 且更新世界根或指定地点的 底图 绑定（同一快照支持整体撤销）。",
        ["file", "svg_content", "bounds"],
        ["location_id"]
    ),
    tool!("ygg_status", "盘点当前项目的构筑进度。", [], ["options"]),
    tool!("ygg_context", "预览世界书路由上下文。", [], ["options"]),
    tool!("ygg_what_if", "推演事件分支。", [], ["options"]),
    tool!("ygg_tree", "生成事件树 Markdown。", [], ["options"]),
    tool!(
        "ygg_format",
        "格式化世界书，dry_run 默认 true。",
        [],
        ["options", "dry_run"]
    ),
    tool!(
        "ygg_migrate",
        "迁移世界书角色档案，dry_run 默认 true。",
        [],
        ["options", "dry_run"]
    ),
    tool!(
        "ygg_play_init_sandbox",
        "创建沙盒游玩会话。可用 dry_run=false 写入沙盒文件。",
        [],
        ["options", "dry_run"]
    ),
    tool!(
        "ygg_play_init_card",
        "从当前世界书创建游玩会话。",
        [],
        ["options"]
    ),
    tool!(
        "ygg_play_context",
        "生成游玩路由上下文，使用当前会话或 payload。",
        [],
        ["payload"]
    ),
    tool!(
        "ygg_play_status",
        "查看游玩状态摘要，使用当前会话或 payload。",
        [],
        ["payload"]
    ),
    tool!(
        "ygg_play_bookkeeper_prompt",
        "生成独立游玩记账提示词，payload 可含 input 和 narration。",
        [],
        ["payload"]
    ),
    tool!(
        "ygg_play_commit",
        "提交游玩记账。payload 含 narration、keepJson，可含 input。dry_run 默认 false。",
        ["payload"],
        ["dry_run"]
    ),
    tool!(
        "ygg_play_rollback",
        "回退游玩层数。payload 含 targetFloor。dry_run 默认 false。",
        ["payload"],
        ["dry_run"]
    ),
    tool!(
        "ygg_play_export",
        "预览游玩续章，可用 dry_run=false 写回世界书。",
        [],
        ["payload", "dry_run"]
    ),
    tool!("ygg_novel_list", "扫描卷章与故事线。", [], []),
    tool!(
        "ygg_novel_context",
        "生成小说章节 POV 上下文。",
        ["chapter_path"],
        ["options"]
    ),
    tool!(
        "ygg_novel_check",
        "检查指定章节或全书的一致性。",
        [],
        ["chapter_path"]
    ),
    tool!(
        "ygg_novel_review_prompt",
        "生成隔离深校提示词。",
        ["chapter_path"],
        ["fast_check"]
    ),
    tool!(
        "ygg_novel_sync_prompt",
        "生成章末记账提案提示词。",
        ["chapter_path"],
        ["options"]
    ),
    tool!(
        "ygg_novel_sync_apply",
        "验证记账提案，dry_run 默认 true。",
        ["proposal"],
        ["chapter_path", "options", "dry_run"]
    ),
    tool!(
        "ygg_novel_export",
        "预览成书。指定 小说/导出/ 或 作者资料/导出/ 下的 output_path 可落盘。",
        [],
        ["format", "scope", "options", "output_path"]
    ),
    tool!(
        "ygg_norms_list",
        "列出内置预设、当前作品 规范/ 预设、作品默认配置与全局只读可见预设。",
        [],
        []
    ),
    tool!(
        "ygg_norms_show",
        "查看指定分类与名称的预设完整 Markdown 内容（支持内置、作品级与全局只读查看）。",
        ["category", "name"],
        []
    ),
    tool!(
        "ygg_norms_save",
        "仅在当前作品 规范/{分类}/{名称}.md 保存或新建预设（纳入回合快照可撤销，禁止写全局目录）。",
        ["category", "name", "body"],
        ["meta"]
    ),
    tool!(
        "ygg_norms_delete",
        "仅删除当前作品 规范/{分类}/{名称}.md 并在引用时重置 规范/配置.yaml（纳入回合快照可撤销，禁止删全局预设）。",
        ["category", "name"],
        []
    ),
    tool!(
        "ygg_norms_use",
        "更新当前作品 规范/配置.yaml 的共用默认绑定（纳入回合快照可撤销）。",
        [],
        ["text_norms", "style_preset"]
    ),
    tool!(
        "ygg_norms_parse_st_preset",
        "只读解析并清洗 SillyTavern 预设 JSON（支持受管工作区路径如 作者资料/xxx.json 或粘贴文本，自动剥离顶层 extensions、解包宏变量并过滤噪声，最高 16 MB）。",
        [],
        ["path", "json_text", "include_disabled"]
    ),
    tool!(
        "ygg_play_config",
        "配置当前扮演会话的偏好补丁与动态新增设定开关（living）。",
        ["patch"],
        ["living", "payload"]
    ),
    tool!(
        "ygg_novel_config",
        "更新当前作品 小说/书目.yaml 或指定故事线 支线.yaml 的文本规范、文风预设与默认文风（纳入回合快照可撤销）。",
        [],
        ["branch_id", "text_norms", "style_preset", "default_style"]
    ),
    tool!("ygg_pack_preview", "生成成品卡打包预览。", [], []),
    tool!(
        "ygg_pack",
        "预览打包。仅 output_path 指定 作者资料/导出/ 下 PNG 时落盘。",
        [],
        ["output_path"]
    ),
    tool!(
        "run_isolated_subcall",
        "使用独立模型请求，响应模式为 text、prompt_json 或 json_schema。",
        ["system_prompt", "user_prompt", "response_mode"],
        ["json_schema"]
    ),
];

fn parameter_schema(name: &str) -> Value {
    match name {
        "start_line" | "end_line" | "limit" => json!({"type":"integer","minimum":1}),
        "width" | "height" => json!({
            "type":"integer","minimum":200,"maximum":8000,
            "description": if name == "width" { "画布宽度（像素）" } else { "画布高度（像素）" }
        }),
        "padding_ratio" => json!({
            "type":"number","minimum":0,"maximum":1,"description":"画布边缘留白占坐标跨度的比例"
        }),
        "bounds" => json!({
            "type": "array",
            "items": {"type": "string"},
            "minItems": 4,
            "maxItems": 4,
            "description": "按西、南、东、北排列的四边物理坐标。可直接使用 ygg_map_canvas 返回的 boundsFormatted。"
        }),
        "file" => json!({"type":"string","description":"地图目录内的相对文件名，须以 .svg 结尾"}),
        "svg_content" => {
            json!({"type":"string","description":"完整的静态 SVG 文本，使用目标画布返回的 viewBox"})
        }
        "location_id" => {
            json!({"type":"string","description":"绑定底图的地点 ID，省略或传 __world__ 表示世界根层"})
        }
        "parent_id" => {
            json!({"type":"string","description":"要绘制子画布的父地点 ID，省略或传 __world__ 表示世界根层"})
        }
        "space_id" => {
            json!({"type":"string","description":"目标空间 ID，省略时按父地点推断空间或使用世界空间"})
        }
        "from_id" => json!({"type":"string","description":"测距起点的地点 ID"}),
        "to_id" => json!({"type":"string","description":"测距终点的地点 ID"}),
        "rate" => json!({"type":"string","description":"用于换算耗时的行程速率名称，如步行"}),
        "focus_id" => json!({"type":"string","description":"作为空间切片焦点的地点 ID"}),
        "regex" | "dry_run" | "living" | "include_disabled" => json!({"type":"boolean"}),
        "json_text" => {
            json!({"type":"string","description":"粘贴的 SillyTavern 预设 JSON 文本（与 path 二选一）"})
        }
        "options" | "payload" | "proposal" | "fast_check" | "json_schema" | "meta" | "patch" => {
            json!({"type":"object"})
        }
        "category" => json!({"type":"string","enum":["文本规范","文风","旁白"]}),
        "name" => json!({"type":"string","description":"预设名称"}),
        "body" => json!({"type":"string","description":"预设正文 Markdown"}),
        "text_norms" => {
            json!({"type":"string","description":"文本规范绑定值：关闭 / 内置默认 / 跟随作品默认 / 预设名"})
        }
        "style_preset" => {
            json!({"type":"string","description":"文风预设绑定值：不限定 / 跟随作品默认 / 预设名"})
        }
        "branch_id" => json!({"type":"string","description":"故事线 ID，省略或 main 表示书目默认"}),
        "default_style" => json!({"type":"string","description":"书目默认文风补充说明"}),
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
                    schema["description"] = json!("空间切片的渲染选项，可省略以使用默认设置");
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
    play: Value,
    play_files: Option<TextFiles>,
    play_initial_disk: Option<TextFiles>,
    play_disk_backed: bool,
}

impl TurnTools {
    pub(super) fn new(app_data_dir: String, allow_edit_builtin_skills: bool) -> Self {
        Self {
            snapshot: TurnSnapshot::new(),
            app_data_dir,
            allow_edit_builtin_skills,
            play: json!({"floors": [], "chatLines": []}),
            play_files: None,
            play_initial_disk: None,
            play_disk_backed: false,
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
            "ygg_play_init_sandbox"
            | "ygg_play_init_card"
            | "ygg_play_context"
            | "ygg_play_status"
            | "ygg_play_bookkeeper_prompt"
            | "ygg_play_commit"
            | "ygg_play_rollback"
            | "ygg_play_export"
            | "ygg_play_config" => self.run_play(project, name, args, cancel),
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
        let (path, target) = project.resolve(string_arg(args, "path")?)?;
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
            if path.starts_with("地图/") && path.to_ascii_lowercase().ends_with(".svg") {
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
            let rel_with_dir = if raw_file.starts_with("地图/") {
                raw_file.to_string()
            } else {
                format!("地图/{raw_file}")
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
            "ygg_novel_context" => engine::novel_build_context_core(files_json, chapter()?, opts),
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
                let cover = project.resolve("外观/封面.png")?.1;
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
                    let path = if path.starts_with("小说/") {
                        path.into()
                    } else {
                        format!("小说/{path}")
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

    fn run_play(
        &mut self,
        project: &Project,
        name: &str,
        args: &Value,
        cancel: &CancellationToken,
    ) -> Result<Value, String> {
        let disk = engine_files_subset(&project_text_files(project, cancel)?);
        let mut payload = self.play.clone();
        let mut base = self.play_files.clone().unwrap_or_else(|| disk.clone());
        // 项目文件在游玩工具之间被正常编辑时，合并新的磁盘文件。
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
        // 透传会话顶层 living / preferences / recentMessages，避免热生长与上下文路由丢失配置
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
            let project_norms = norms::read_project_norms_files(&project.root).unwrap_or_default();
            let global_norms =
                norms::read_global_norms_files(&self.app_data_dir).unwrap_or_default();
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
            let project_norms = norms::read_project_norms_files(&project.root).unwrap_or_default();
            let global_norms =
                norms::read_global_norms_files(&self.app_data_dir).unwrap_or_default();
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
                    "当前游玩会话为内存沙箱（未落盘），禁止直接覆写项目磁盘文件；请保持 dry_run=true 或先落盘初始化"
                        .into(),
                );
            }
            if write {
                // 使用与当前游玩会话一致的基线做 diff，避免沙箱游玩写盘时误删项目原有世界书文件
                let before = if name == "ygg_play_init_sandbox" {
                    TextFiles::new()
                } else {
                    base.clone()
                };
                let changes = file_diff(&before, &files);
                self.apply(project, changes, cancel)?;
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
                    engine_files_subset(&project_text_files(project, cancel)?)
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
                let raw = engine::norms_stringify_preset(cat.into(), meta_json, body.into())?;
                let markdown = parse_engine(&raw)?["markdown"]
                    .as_str()
                    .ok_or("预设序列化失败")?
                    .to_string();
                let rel = format!("规范/{cat}/{safe_name}.md");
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
                let rel = format!("规范/{cat}/{safe_name}.md");
                let (_, target) = project.resolve(&rel)?;
                if !target.is_file() {
                    return Err(format!("找不到当前作品的预设：{rel}"));
                }
                let mut changes: BTreeMap<String, Option<Vec<u8>>> = BTreeMap::new();
                changes.insert(rel.clone(), None);
                let mut config_reset = false;
                if (cat == "文本规范" || cat == "文风")
                    && project_norms.contains_key(norms::NORMS_CONFIG_REL)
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
                        let raw = engine::norms_stringify_config(
                            json!({"文本规范": cur_text, "文风": cur_style}).to_string(),
                        )?;
                        let yaml = parse_engine(&raw)?["yaml"]
                            .as_str()
                            .ok_or("规范配置序列化失败")?
                            .to_string();
                        changes.insert(norms::NORMS_CONFIG_REL.into(), Some(yaml.into_bytes()));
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
                let raw = engine::norms_stringify_config(
                    json!({"文本规范": next_text, "文风": next_style}).to_string(),
                )?;
                let yaml = parse_engine(&raw)?["yaml"]
                    .as_str()
                    .ok_or("规范配置序列化失败")?
                    .to_string();
                let rel = norms::NORMS_CONFIG_REL.to_string();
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
                    .filter(|(k, _)| k.starts_with("小说/"))
                    .collect();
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
                    (format!("小说/番外/{bid}/支线.yaml"), meta)
                } else {
                    let meta = tree
                        .get("book")
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    ("小说/书目.yaml".to_string(), meta)
                };
                let apply_binding = |map: &mut Map<String, Value>,
                                     key: &str,
                                     raw: &str,
                                     is_text: bool|
                 -> Result<(), String> {
                    let t = raw.trim();
                    let lower = t.to_ascii_lowercase();
                    if t.is_empty()
                        || t == "跟随作品默认"
                        || matches!(lower.as_str(), "inherit" | "follow")
                    {
                        map.remove(key);
                    } else if is_text && (t == "关闭" || matches!(lower.as_str(), "off" | "none"))
                    {
                        map.insert(key.into(), Value::String("关闭".into()));
                    } else if is_text && (t == "内置默认" || lower == "builtin") {
                        map.insert(key.into(), Value::String("内置默认".into()));
                    } else if !is_text
                        && (t == "不限定" || matches!(lower.as_str(), "off" | "none"))
                    {
                        map.insert(key.into(), Value::String("不限定".into()));
                    } else {
                        let valid = validate_name(t)?;
                        map.insert(key.into(), Value::String(valid));
                    }
                    Ok(())
                };
                if let Some(tn) = args["text_norms"].as_str() {
                    apply_binding(&mut obj, "文本规范", tn, true)?;
                }
                if let Some(sp) = args["style_preset"].as_str() {
                    apply_binding(&mut obj, "文风预设", sp, false)?;
                }
                if let Some(ds) = args["default_style"].as_str() {
                    let trimmed = ds.trim();
                    if trimmed.is_empty() {
                        obj.remove("默认文风");
                    } else {
                        obj.insert("默认文风".into(), Value::String(trimmed.into()));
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
        if kind.is_symlink() || project.resolve(&item).is_err() {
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
            project.resolve(prefix)?;
        }
    }
    let mut out = Vec::new();
    for dir in DIRECTORIES {
        if project.resolve(&format!("{dir}/.gitkeep")).is_ok() && project.root.join(dir).is_dir() {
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
    let (path, file) = project.resolve(string_arg(args, "path")?)?;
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
        let (_, file) = project.resolve(&path)?;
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
    let paths = list_paths(project, Some("地图"))?;
    Ok(paths
        .into_iter()
        .filter(|p| p.starts_with("地图/") && !p.to_ascii_lowercase().ends_with(".svg"))
        .collect())
}

fn project_text_files(project: &Project, cancel: &CancellationToken) -> Result<TextFiles, String> {
    let mut files = TextFiles::new();
    let mut bytes = 0;
    for path in list_paths(project, None)? {
        if cancel.is_cancelled() {
            return Err("轮次已取消".into());
        }
        // 引擎仅消费世界书、卡面、外观配置、地图 SVG 与小说文稿；跳过作者资料、作品指令 AGENTS.md 及非文本位图/字体资产
        if path.starts_with("作者资料/") || path == "AGENTS.md" {
            continue;
        }
        let (_, file) = project.resolve(&path)?;
        let metadata = fs::metadata(&file).map_err(|e| format!("无法检查引擎文件 {path}：{e}"))?;
        if (path.starts_with("外观/") || path.starts_with("地图/"))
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
    let allowed =
        path.starts_with("作者资料/导出/") || (allow_novel && path.starts_with("小说/导出/"));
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
}
