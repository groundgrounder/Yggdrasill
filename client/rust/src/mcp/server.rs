use std::io::{BufRead, Write};

use serde_json::{json, Value};

use super::framing::{read_frame, write_frame, FrameError, WireStyle};
use super::tools::{tool_definitions_for, McpToolContext};
use super::McpServerOptions;
use crate::api::agent::extensions::{
    effective_skills_catalog_with_options, filter_out_play_skills, load_instructions,
    read_global_instructions,
};
use crate::api::agent::skills::{skills_catalog, skills_catalog_json};
use crate::api::agent::snapshot::AgentProjectTarget;
use crate::workspace::resolve_project_root;

const SUPPORTED_PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION: &str = "2024-11-05";

const URI_GUIDE: &str = "yggdrasill://guide";
const URI_INSTRUCTIONS: &str = "yggdrasill://instructions";
const URI_SKILLS_CATALOG: &str = "yggdrasill://skills/catalog";

const GUIDE_MARKDOWN: &str = r#"# Yggdrasill 世界树创作与 MCP 工具速查

## 作品目录结构（默认规范英文路径，兼容旧中文别名）

- `worldbook/`（旧中文 `世界书/`）：设定（`settings/`、`设定/`）、角色（`characters/`、`角色/`）、历史（`history/`、`历史/`）、地点（`locations/`、`地点/`）、势力（`factions/`、`势力/`）、装备（`equipment/`、`装备/`）、世界概况（`overview/`、`世界概况/`）与扮演准则（`roleplay-rules/`、`扮演准则/`）。具名主角必须建在 `worldbook/characters/{id}/`（旧中文 `世界书/角色/{角色组ID}/`；保留字 `player` / `玩家` 仅用于无角色组的匿名自建模式）；`roleplay-rules/` / `扮演准则/` 只放全局文风与通用叙事纪律，严禁塞入角色人设或第一幕开局画面。
- `novel/`（旧中文 `小说/`）：书目元信息（`book.yaml`、`书目.yaml`）、主线（`chapters/`、`正文/`）与番外支线（`branches/<id>/branch.yaml`、`番外/<id>/支线.yaml`）、章节 Markdown 与导出产物（`novel/exports/`、`小说/导出/`）。
- `guidelines/`（旧中文 `规范/`）：作品级文本规范（`rules/`）、文风（`styles/`）与旁白预设（`narrators/`），默认绑定保存在 `guidelines/config.yaml`（`规范/配置.yaml`）。
- `maps/`（旧中文 `地图/`）：安全静态 SVG 或位图底图资产。
- `appearance/`（旧中文 `外观/`）：作品封面与主题视觉资源。
- `author/`（旧中文 `作者资料/`）：参考笔记、导入素材及成品卡导出目录（`author/exports/`、`作者资料/导出/`）。
- `reference/`（旧中文 `来源资料/`）：只读原作参考目录（可通过 `list_files`、`search_files`、`read_file` 按行分页读取完整原文，禁止改写或删除，且不参与引擎校验与打包导出）。
- `AGENTS.md`：当前作品级创作指令（与全局指令合并生效）。
- `card.yaml`（旧中文 `卡面.yaml`）/ `yggdrasill.yaml`：作品卡面与项目元信息。`card.yaml` 承载默认 `character_group`（`opening.player` / `开局.玩家`）、第一幕 `greeting`（`开场白`）与可选 `opening_commands`（`开场命令`）（客户端「扮演」模块与酒馆导出共用）。

## 分层编辑准则

1. 优先使用只读工具（`ygg_check`、`ygg_status`、`ygg_context`、`ygg_novel_list`、`ygg_norms_list`、`ygg_map_tree`）核对现状与引用关系。
2. 写入工具（`ygg_format`、`ygg_migrate`、`ygg_novel_sync_apply`、`ygg_play_init_sandbox` 等）支持先以 `dry_run=true` 预览再落盘。
3. 所有受管修改严格限定在作品根目录内，拒绝越界路径、符号链接及向全局预设目录写入。
4. 按需调用 `ygg_skills_list` 与 `load_skill` 读取创作技能规范与参考文档。
"#;

const CLIENT_ASSISTANT_GUIDE_MARKDOWN: &str = r#"# Yggdrasill 客户端「AI 助手」创作与 MCP 工具速查

## 客户端宿主职责边界

当前运行于 Yggdrasill 客户端「AI 助手」面板。互动扮演的开局、多存档槽、每轮互动叙事、动态生长收件箱与「从扮演存档改编成章」均由客户端独立的「扮演」工作台模块负责。

- 严禁在 AI 助手会话中加载宿主全局 `ygg-play` 技能、执行 `ygg play` 命令或在作品目录读写 `saves/` 另起扮演会话。
- 当用户想开始或推进互动扮演时，请直接引导用户切换至工作台「扮演」页面操作。
- AI 助手专注协助构筑 `worldbook/`（`世界书/`）、绘制 `maps/`（`地图/`）底图、打磨 `guidelines/`（`规范/`，含供扮演选用的文风与旁白预设）及共创 `novel/`（`小说/`）章节。

## 作品目录结构（默认规范英文路径，兼容旧中文别名）

- `worldbook/`（旧中文 `世界书/`）：设定（`settings/`、`设定/`）、角色（`characters/`、`角色/`）、历史（`history/`、`历史/`）、地点（`locations/`、`地点/`）、势力（`factions/`、`势力/`）、装备（`equipment/`、`装备/`）、世界概况（`overview/`、`世界概况/`）与扮演准则（`roleplay-rules/`、`扮演准则/`）。具名主角必须建在 `worldbook/characters/{id}/`（旧中文 `世界书/角色/{角色组ID}/`；保留字 `player` / `玩家` 仅用于无角色组的匿名自建模式）；`roleplay-rules/` / `扮演准则/` 只放全局文风与通用叙事纪律，严禁塞入角色人设或第一幕开局画面。
- `novel/`（旧中文 `小说/`）：书目元信息（`book.yaml`、`书目.yaml`）、主线（`chapters/`、`正文/`）与番外支线（`branches/<id>/branch.yaml`、`番外/<id>/支线.yaml`）、章节 Markdown 与导出产物（`novel/exports/`、`小说/导出/`）。
- `guidelines/`（旧中文 `规范/`）：作品级文本规范（`rules/`）、文风（`styles/`）与旁白预设（`narrators/`），默认绑定保存在 `guidelines/config.yaml`（`规范/配置.yaml`）。
- `maps/`（旧中文 `地图/`）：安全静态 SVG 或位图底图资产。
- `appearance/`（旧中文 `外观/`）：作品封面与主题视觉资源。
- `author/`（旧中文 `作者资料/`）：参考笔记、导入素材及成品卡导出目录（`author/exports/`、`作者资料/导出/`）。
- `reference/`（旧中文 `来源资料/`）：只读原作参考目录（可通过 `list_files`、`search_files`、`read_file` 按行分页读取完整原文，禁止改写或删除，且不参与引擎校验与打包导出）。
- `AGENTS.md`：当前作品级创作指令（与全局指令合并生效）。
- `card.yaml`（旧中文 `卡面.yaml`）/ `yggdrasill.yaml`：作品卡面与项目元信息。`card.yaml` 承载默认 `character_group`（`opening.player` / `开局.玩家`）、第一幕 `greeting`（`开场白`）与可选 `opening_commands`（`开场命令`）（客户端「扮演」模块与酒馆导出共用）。

## 分层编辑准则

1. 优先使用只读工具（`ygg_check`、`ygg_status`、`ygg_context`、`ygg_novel_list`、`ygg_norms_list`、`ygg_map_tree`）核对现状与引用关系。
2. 写入工具（`ygg_format`、`ygg_migrate`、`ygg_novel_sync_apply` 等）支持先以 `dry_run=true` 预览再落盘。
3. 所有受管修改严格限定在作品根目录内，拒绝越界路径、符号链接及向全局预设目录写入。
4. 按需调用 `ygg_skills_list` 与 `load_skill` 读取创作技能规范与参考文档。
"#;

pub struct McpServerState {
    options: McpServerOptions,
    tools: McpToolContext,
}

impl McpServerState {
    pub fn new(options: McpServerOptions) -> Self {
        let tools = McpToolContext::new(
            options.project_dir.clone(),
            options.app_data_dir.clone(),
            options.read_only,
        )
        .with_client_assistant(options.client_assistant);
        Self { options, tools }
    }

    pub fn serve(
        &mut self,
        reader: &mut impl BufRead,
        writer: &mut impl Write,
    ) -> Result<(), String> {
        loop {
            let next = match read_frame(reader) {
                Ok(Some(item)) => item,
                Ok(None) => return Ok(()),
                Err(FrameError::Io(e)) => return Err(format!("读取 stdin 失败：{e}")),
                Err(FrameError::Invalid(msg)) => {
                    let err_resp = jsonrpc_error(Value::Null, -32700, &msg);
                    write_frame(writer, WireStyle::Newline, &err_resp)?;
                    continue;
                }
            };
            let (style, message) = next;
            if let Some(response) = self.handle_message(&message) {
                write_frame(writer, style, &response)?;
            }
        }
    }

    pub fn handle_message(&mut self, message: &Value) -> Option<Value> {
        let Some(obj) = message.as_object() else {
            return Some(jsonrpc_error(Value::Null, -32600, "请求必须是 JSON 对象"));
        };
        let has_id = obj.contains_key("id");
        let id = obj.get("id").cloned().unwrap_or(Value::Null);
        let Some(method) = obj.get("method").and_then(Value::as_str) else {
            if has_id {
                return Some(jsonrpc_error(id, -32600, "缺少有效的 method 字段"));
            }
            return None;
        };
        let params = obj.get("params").cloned().unwrap_or_else(|| json!({}));

        // 通知消息无 id，不返回响应。
        if !has_id {
            return None;
        }

        let response = match method {
            "initialize" => self.handle_initialize(id, &params),
            "ping" => jsonrpc_result(id, json!({})),
            "tools/list" => jsonrpc_result(
                id,
                json!({
                    "tools": tool_definitions_for(
                        self.options.read_only,
                        self.options.client_assistant,
                    )
                }),
            ),
            "tools/call" => self.handle_tool_call(id, &params),
            "resources/list" => jsonrpc_result(id, self.resources_list()),
            "resources/read" => self.handle_resource_read(id, &params),
            "prompts/list" => jsonrpc_result(id, json!({ "prompts": [] })),
            other => jsonrpc_error(id, -32601, &format!("不支持的 MCP 方法：{other}")),
        };
        Some(response)
    }

    fn handle_initialize(&self, id: Value, params: &Value) -> Value {
        let requested = params
            .get("protocolVersion")
            .and_then(Value::as_str)
            .unwrap_or(DEFAULT_PROTOCOL_VERSION);
        let protocol_version = if SUPPORTED_PROTOCOL_VERSIONS.contains(&requested) {
            requested
        } else {
            DEFAULT_PROTOCOL_VERSION
        };
        jsonrpc_result(
            id,
            json!({
                "protocolVersion": protocol_version,
                "capabilities": {
                    "tools": { "listChanged": false },
                    "resources": { "listChanged": false }
                },
                "serverInfo": {
                    "name": "yggdrasill-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        )
    }

    fn handle_tool_call(&mut self, id: Value, params: &Value) -> Value {
        let Some(name) = params.get("name").and_then(Value::as_str) else {
            return jsonrpc_error(id, -32602, "tools/call 缺少工具名称 name");
        };
        let args = params
            .get("arguments")
            .cloned()
            .unwrap_or_else(|| json!({}));
        match self.tools.call(name, &args) {
            Ok(payload) => {
                let text =
                    serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
                jsonrpc_result(
                    id,
                    json!({
                        "content": [{ "type": "text", "text": text }],
                        "structuredContent": payload,
                        "isError": false
                    }),
                )
            }
            Err(super::tools::ToolCallError::Rpc { code, message }) => {
                jsonrpc_error(id, code, &message)
            }
            Err(super::tools::ToolCallError::Execution(message)) => jsonrpc_result(
                id,
                json!({
                    "content": [{ "type": "text", "text": message }],
                    "isError": true
                }),
            ),
        }
    }

    fn resources_list(&self) -> Value {
        json!({
            "resources": [
                {
                    "uri": URI_GUIDE,
                    "name": "Yggdrasill Guide",
                    "description": "Project directory layout (worldbook, novel, norms, maps), layered editing guidelines, and MCP tool reference",
                    "mimeType": "text/markdown"
                },
                {
                    "uri": URI_INSTRUCTIONS,
                    "name": "Yggdrasill Instructions",
                    "description": "Effective authoring instructions merged from global and project AGENTS.md",
                    "mimeType": "text/markdown"
                },
                {
                    "uri": URI_SKILLS_CATALOG,
                    "name": "Yggdrasill Skills Catalog",
                    "description": "JSON catalog of currently available skills",
                    "mimeType": "application/json"
                }
            ]
        })
    }

    fn handle_resource_read(&self, id: Value, params: &Value) -> Value {
        let Some(uri) = params.get("uri").and_then(Value::as_str) else {
            return jsonrpc_error(id, -32602, "resources/read 缺少 uri");
        };
        let result = match uri {
            URI_GUIDE => {
                let guide = if self.options.client_assistant {
                    CLIENT_ASSISTANT_GUIDE_MARKDOWN
                } else {
                    GUIDE_MARKDOWN
                };
                Ok(("text/markdown", guide.to_string()))
            }
            URI_INSTRUCTIONS => self
                .read_merged_instructions()
                .map(|text| ("text/markdown", text)),
            URI_SKILLS_CATALOG => self
                .read_skills_catalog_json()
                .map(|text| ("application/json", text)),
            other => {
                return jsonrpc_error(id, -32002, &format!("未知资源 URI：{other}"));
            }
        };
        match result {
            Ok((mime_type, text)) => jsonrpc_result(
                id,
                json!({
                    "contents": [{
                        "uri": uri,
                        "mimeType": mime_type,
                        "text": text
                    }]
                }),
            ),
            Err(message) => jsonrpc_error(id, -32603, &message),
        }
    }

    fn read_merged_instructions(&self) -> Result<String, String> {
        let app_data = self
            .options
            .app_data_dir
            .as_deref()
            .and_then(|p| p.to_str())
            .filter(|s| !s.trim().is_empty());
        let project_root = self
            .options
            .project_dir
            .as_deref()
            .and_then(|p| p.to_str())
            .and_then(|raw| resolve_project_root(raw).ok());

        let (global_text, project_text) = match (app_data, project_root) {
            (Some(dir), Some(root)) => {
                let target = AgentProjectTarget::LocalDirectory {
                    root_path: root.to_string_lossy().into_owned(),
                };
                match load_instructions(dir, Some(&target)) {
                    Ok(snap) => (
                        snap.global_content,
                        snap.project_content.unwrap_or_default(),
                    ),
                    Err(_) => (
                        read_global_instructions(dir).unwrap_or_default(),
                        read_project_agents_md(&root),
                    ),
                }
            }
            (Some(dir), None) => (
                read_global_instructions(dir).unwrap_or_default(),
                String::new(),
            ),
            (None, Some(root)) => (String::new(), read_project_agents_md(&root)),
            (None, None) => (String::new(), String::new()),
        };

        let mut sections = Vec::new();
        if !global_text.trim().is_empty() {
            sections.push(format!("## 全局指令\n\n{}", global_text.trim()));
        }
        if !project_text.trim().is_empty() {
            sections.push(format!("## 当前作品 AGENTS.md\n\n{}", project_text.trim()));
        }
        if sections.is_empty() {
            Ok("当前未配置全局指令或作品级 AGENTS.md。".into())
        } else {
            Ok(sections.join("\n\n"))
        }
    }

    fn read_skills_catalog_json(&self) -> Result<String, String> {
        let include_play = !self.options.client_assistant;
        if let Some(dir) = self
            .options
            .app_data_dir
            .as_deref()
            .and_then(|p| p.to_str())
            .filter(|s| !s.trim().is_empty())
        {
            let allow_edit = crate::storage::load_settings(dir)
                .map(|s| s.allow_edit_builtin_skills)
                .unwrap_or(false);
            if let Ok(catalog) =
                effective_skills_catalog_with_options(dir, allow_edit, include_play)
            {
                return serde_json::to_string_pretty(&catalog).map_err(|e| e.to_string());
            }
        }
        if include_play {
            skills_catalog_json()
        } else {
            let mut catalog = skills_catalog()?;
            filter_out_play_skills(&mut catalog);
            serde_json::to_string_pretty(&catalog).map_err(|e| e.to_string())
        }
    }
}

fn read_project_agents_md(root: &std::path::Path) -> String {
    let Ok(path) = crate::workspace::resolve_contained_target(root, "AGENTS.md") else {
        return String::new();
    };
    if !path.is_file() {
        return String::new();
    }
    std::fs::read_to_string(path).unwrap_or_default()
}

fn jsonrpc_result(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn jsonrpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message
        }
    })
}
