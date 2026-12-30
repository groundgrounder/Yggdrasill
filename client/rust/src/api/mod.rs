use flutter_rust_bridge::frb;

#[path = "../agent/mod.rs"]
pub mod agent;

use crate::engine;
use crate::frb_generated::StreamSink;
use crate::llm;
use crate::norms;
use crate::novel;
use crate::package;
use crate::storage;
use crate::terminal;
use crate::workspace;

pub use crate::engine::EngineInfo;
pub use crate::llm::{
    LlmConnectionTestResult, LlmMessage, LlmResponseMode, LlmStreamEvent, LlmStreamEventKind,
    LlmStreamRequest,
};
pub use crate::novel::NovelExportResult;
pub use crate::package::ExportPackageResult;
pub use crate::storage::{
    AppSettings, ModelProfile, RecentLocalProject, SaveSlotSummary, WorldMeta,
};
pub use crate::terminal::{TerminalOutputEvent, TerminalOutputEventKind};
pub use agent::{
    AgentFileChange, AgentFileChangeKind, AgentProjectTarget, AgentRollbackResult, AgentRunRequest,
    AgentSkillCategory, AgentSkillDoc, AgentSkillSummary, AgentSkillsCatalog, AgentStreamEvent,
    AgentToolProtocol, AgentTurnChangeSummary,
};

#[frb(init)]
pub fn init_app() {
    flutter_rust_bridge::setup_default_user_utils();
}

// ---------- 纯 JS 引擎直接桥接 API ----------

pub fn engine_info() -> Result<EngineInfo, String> {
    engine::engine_info()
}

pub fn check_worldbook(files_json: String) -> Result<String, String> {
    engine::check_worldbook(files_json)
}

pub fn compile_and_route(
    files_json: String,
    state_json: String,
    input_text: String,
    options_json: String,
) -> Result<String, String> {
    engine::compile_and_route(files_json, state_json, input_text, options_json)
}

pub fn play_init_sandbox(options_json: String) -> Result<String, String> {
    engine::play_init_sandbox(options_json)
}

pub fn play_init_card(files_json: String, options_json: String) -> Result<String, String> {
    engine::play_init_card(files_json, options_json)
}

pub fn play_build_context(payload_json: String) -> Result<String, String> {
    engine::play_build_context(payload_json)
}

pub fn play_build_bookkeeper_prompt(payload_json: String) -> Result<String, String> {
    engine::play_build_bookkeeper_prompt(payload_json)
}

pub fn play_commit_turn(payload_json: String) -> Result<String, String> {
    engine::play_commit_turn(payload_json)
}

pub fn play_rollback(payload_json: String) -> Result<String, String> {
    engine::play_rollback(payload_json)
}

pub fn play_export_to_canon(payload_json: String) -> Result<String, String> {
    engine::play_export_to_canon(payload_json)
}

pub fn inspect_world_graph(
    files_json: String,
    state_json: String,
    options_json: String,
) -> Result<String, String> {
    engine::inspect_world_graph(files_json, state_json, options_json)
}

pub fn extract_and_canonize_chat(
    files_json: String,
    chat_jsonl_text: String,
    options_json: String,
) -> Result<String, String> {
    engine::extract_and_canonize_chat(files_json, chat_jsonl_text, options_json)
}

pub fn unpack_card_json(card_json_text: String) -> Result<String, String> {
    engine::unpack_card_json(card_json_text)
}

pub fn repack_card_png(payload_json: String) -> Result<String, String> {
    engine::repack_card_png(payload_json)
}

// ---------- rustls 流式 LLM 代理 API ----------

pub async fn llm_stream_chat(
    request: LlmStreamRequest,
    sink: StreamSink<LlmStreamEvent>,
) -> Result<(), String> {
    llm::stream_chat_completion(request, |event| {
        sink.add(event)
            .map_err(|e| format!("向 Flutter StreamSink 推送事件失败：{e}"))
    })
    .await
}

pub fn llm_cancel_stream(request_id: String) -> bool {
    llm::cancel_request(&request_id)
}

pub async fn llm_test_connection(
    endpoint_url: String,
    api_key: String,
    model: String,
) -> LlmConnectionTestResult {
    llm::test_connection(endpoint_url, api_key, model).await
}

pub async fn llm_list_models(endpoint_url: String, api_key: String) -> Result<Vec<String>, String> {
    llm::list_models(&endpoint_url, &api_key).await
}

// ---------- 本地工作区存储与游玩会话持久化 API ----------

pub fn storage_init_workspace(
    app_data_dir: String,
    bundled_sanguo_zip: Option<Vec<u8>>,
) -> Result<Vec<WorldMeta>, String> {
    storage::init_workspace(&app_data_dir, bundled_sanguo_zip.as_deref())
}

pub fn storage_install_bundled_world(
    app_data_dir: String,
    bundled_sanguo_zip: Vec<u8>,
) -> Result<WorldMeta, String> {
    storage::install_bundled_world(&app_data_dir, &bundled_sanguo_zip)
}

pub fn storage_load_settings(app_data_dir: String) -> Result<AppSettings, String> {
    storage::load_settings(&app_data_dir)
}

pub fn storage_save_settings(app_data_dir: String, settings: AppSettings) -> Result<(), String> {
    storage::save_settings(&app_data_dir, &settings)
}

pub fn storage_list_worlds(app_data_dir: String) -> Result<Vec<WorldMeta>, String> {
    storage::list_worlds(&app_data_dir)
}

pub fn storage_create_sandbox_world(
    app_data_dir: String,
    title: String,
    premise: String,
    protagonist_name: String,
    opening_greeting: String,
) -> Result<WorldMeta, String> {
    storage::create_sandbox_world(
        &app_data_dir,
        title,
        premise,
        protagonist_name,
        opening_greeting,
    )
}

pub fn storage_delete_world(app_data_dir: String, world_id: String) -> Result<(), String> {
    storage::delete_world(&app_data_dir, &world_id)
}

pub fn storage_load_world_session(
    app_data_dir: String,
    world_id: String,
) -> Result<String, String> {
    storage::load_world_session_json(&app_data_dir, &world_id)
}

pub fn storage_list_saves(
    app_data_dir: String,
    world_id: String,
) -> Result<Vec<SaveSlotSummary>, String> {
    storage::list_saves(&app_data_dir, &world_id)
}

pub fn storage_create_save(
    app_data_dir: String,
    world_id: String,
    save_name: String,
) -> Result<String, String> {
    storage::create_new_save(&app_data_dir, &world_id, save_name)
}

pub fn storage_create_save_with_opening(
    app_data_dir: String,
    world_id: String,
    save_name: String,
    opening_options_json: String,
) -> Result<String, String> {
    storage::create_save_with_opening(&app_data_dir, &world_id, save_name, opening_options_json)
}

pub fn storage_switch_save(
    app_data_dir: String,
    world_id: String,
    save_id: String,
) -> Result<String, String> {
    storage::switch_save(&app_data_dir, &world_id, &save_id)
}

pub fn storage_rename_save(
    app_data_dir: String,
    world_id: String,
    save_id: String,
    save_name: String,
) -> Result<String, String> {
    storage::rename_save(&app_data_dir, &world_id, &save_id, save_name)
}

pub fn storage_delete_save(
    app_data_dir: String,
    world_id: String,
    save_id: String,
) -> Result<String, String> {
    storage::delete_save(&app_data_dir, &world_id, &save_id)
}

pub fn storage_prepare_opening_prompt(
    app_data_dir: String,
    world_id: String,
    hint: String,
) -> Result<String, String> {
    storage::prepare_opening_prompt(&app_data_dir, &world_id, hint)
}

pub fn storage_commit_opening_narration(
    app_data_dir: String,
    world_id: String,
    narration: String,
) -> Result<String, String> {
    storage::commit_opening_narration(&app_data_dir, &world_id, narration)
}

pub fn storage_prepare_turn_context(
    app_data_dir: String,
    world_id: String,
    input: String,
) -> Result<String, String> {
    storage::prepare_turn_context(&app_data_dir, &world_id, input)
}

pub fn storage_prepare_bookkeeper_prompt(
    app_data_dir: String,
    world_id: String,
    input: String,
    narration: String,
) -> Result<String, String> {
    storage::prepare_bookkeeper_prompt(&app_data_dir, &world_id, input, narration)
}

pub fn storage_commit_turn(
    app_data_dir: String,
    world_id: String,
    input: String,
    narration: String,
    keep_json_text: String,
    allow_partial: bool,
) -> Result<String, String> {
    storage::commit_turn(
        &app_data_dir,
        &world_id,
        input,
        narration,
        keep_json_text,
        allow_partial,
    )
}

pub fn storage_commit_narration_only(
    app_data_dir: String,
    world_id: String,
    input: String,
    narration: String,
    warning: String,
) -> Result<String, String> {
    storage::commit_narration_only(&app_data_dir, &world_id, input, narration, warning)
}

pub fn storage_rollback_turn(
    app_data_dir: String,
    world_id: String,
    target_floor: u32,
    rollback_growth: bool,
) -> Result<String, String> {
    storage::rollback_turn_with_options(&app_data_dir, &world_id, target_floor, rollback_growth)
}

pub fn storage_resolve_growth_item(
    app_data_dir: String,
    world_id: String,
    item_id: String,
    action: String,
    edits_json: String,
) -> Result<String, String> {
    storage::resolve_growth_item(&app_data_dir, &world_id, item_id, action, edits_json)
}

pub fn storage_load_creative_prefs(app_data_dir: String) -> Result<String, String> {
    let prefs = storage::load_creative_prefs(&app_data_dir)?;
    serde_json::to_string(&prefs).map_err(|e| format!("序列化创作偏好失败：{e}"))
}

pub fn storage_save_creative_prefs(
    app_data_dir: String,
    prefs_json: String,
) -> Result<String, String> {
    let prefs: storage::CreativePreferences =
        serde_json::from_str(&prefs_json).map_err(|e| format!("解析创作偏好失败：{e}"))?;
    storage::save_creative_prefs(&app_data_dir, &prefs)?;
    serde_json::to_string(&prefs).map_err(|e| format!("序列化创作偏好失败：{e}"))
}

pub fn storage_inspect_world_graph(
    app_data_dir: String,
    world_id: String,
) -> Result<String, String> {
    storage::inspect_world_graph(&app_data_dir, &world_id)
}

// ---------- 显式导入 / 导出与 .jsonl 合流 API ----------

pub fn package_import_world_zip(
    app_data_dir: String,
    zip_path: String,
) -> Result<WorldMeta, String> {
    package::import_world_zip_file(&app_data_dir, &zip_path)
}

pub fn package_export_world_zip(
    app_data_dir: String,
    world_id: String,
    output_path: String,
) -> Result<ExportPackageResult, String> {
    package::export_world_zip(&app_data_dir, &world_id, &output_path)
}

pub fn package_import_card(app_data_dir: String, file_path: String) -> Result<WorldMeta, String> {
    package::import_card_file(&app_data_dir, &file_path)
}

pub fn package_export_card_png(
    app_data_dir: String,
    world_id: String,
    output_path: String,
) -> Result<ExportPackageResult, String> {
    package::export_world_card_png(&app_data_dir, &world_id, &output_path)
}

pub fn package_canonize_chat(
    app_data_dir: String,
    world_id: String,
    chat_jsonl_text: String,
    apply: bool,
    plan_id: Option<String>,
) -> Result<String, String> {
    package::canonize_chat_jsonl(&app_data_dir, &world_id, chat_jsonl_text, apply, plan_id)
}

// ---------- NovelWriter 写作态 API（全部稿件严格落盘在 files/小说/） ----------

pub fn novel_load_workspace(app_data_dir: String, world_id: String) -> Result<String, String> {
    novel::load_workspace_json(&app_data_dir, &world_id)
}

pub fn novel_update_book_meta(
    app_data_dir: String,
    world_id: String,
    book_title: String,
    author_note: String,
    default_style: String,
) -> Result<String, String> {
    novel::update_book_meta(
        &app_data_dir,
        &world_id,
        book_title,
        author_note,
        default_style,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn novel_create_chapter(
    app_data_dir: String,
    world_id: String,
    branch_id: String,
    title: String,
    anchor_json: String,
    initial_content: String,
    source_save_id: Option<String>,
    source_from_floor: Option<u32>,
    source_to_floor: Option<u32>,
) -> Result<String, String> {
    novel::create_chapter(
        &app_data_dir,
        &world_id,
        branch_id,
        title,
        anchor_json,
        initial_content,
        source_save_id,
        source_from_floor,
        source_to_floor,
    )
}

pub fn novel_read_chapter(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
) -> Result<String, String> {
    novel::read_chapter_json(&app_data_dir, &world_id, &chapter_id)
}

pub fn novel_save_chapter(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
    title: Option<String>,
    status: Option<String>,
    anchor_json: Option<String>,
    content: Option<String>,
) -> Result<String, String> {
    novel::save_chapter(
        &app_data_dir,
        &world_id,
        chapter_id,
        title,
        status,
        anchor_json,
        content,
    )
}

pub fn novel_reorder_chapters(
    app_data_dir: String,
    world_id: String,
    branch_id: String,
    ordered_chapter_ids: Vec<String>,
) -> Result<String, String> {
    novel::reorder_chapters(&app_data_dir, &world_id, branch_id, ordered_chapter_ids)
}

pub fn novel_delete_chapter(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
) -> Result<String, String> {
    novel::delete_chapter(&app_data_dir, &world_id, chapter_id)
}

#[allow(clippy::too_many_arguments)]
pub fn novel_create_branch(
    app_data_dir: String,
    world_id: String,
    title: String,
    base_worldline_id: Option<String>,
    base_anchor_time: Option<String>,
    base_anchor_event_id: Option<String>,
    premise: String,
    history_choices_json: String,
) -> Result<String, String> {
    novel::create_branch(
        &app_data_dir,
        &world_id,
        title,
        base_worldline_id,
        base_anchor_time,
        base_anchor_event_id,
        premise,
        history_choices_json,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn novel_update_branch(
    app_data_dir: String,
    world_id: String,
    branch_id: String,
    title: String,
    base_worldline_id: Option<String>,
    base_anchor_time: Option<String>,
    base_anchor_event_id: Option<String>,
    premise: String,
    history_choices_json: String,
) -> Result<String, String> {
    novel::update_branch(
        &app_data_dir,
        &world_id,
        branch_id,
        title,
        base_worldline_id,
        base_anchor_time,
        base_anchor_event_id,
        premise,
        history_choices_json,
    )
}

pub fn novel_delete_branch(
    app_data_dir: String,
    world_id: String,
    branch_id: String,
) -> Result<String, String> {
    novel::delete_branch(&app_data_dir, &world_id, branch_id)
}

pub fn novel_prepare_pov_context(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
    instruction: String,
) -> Result<String, String> {
    novel::prepare_pov_context(&app_data_dir, &world_id, &chapter_id, instruction)
}

pub fn novel_check_chapter_consistency(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
    chapter_text: String,
) -> Result<String, String> {
    novel::check_chapter_consistency(&app_data_dir, &world_id, &chapter_id, chapter_text)
}

#[allow(clippy::too_many_arguments)]
pub fn novel_prepare_play_adaptation(
    app_data_dir: String,
    world_id: String,
    save_id: Option<String>,
    from_floor: Option<u32>,
    to_floor: Option<u32>,
    style: String,
    pov_group_id: Option<String>,
    target_section_index: Option<u32>,
) -> Result<String, String> {
    novel::prepare_play_adaptation(
        &app_data_dir,
        &world_id,
        save_id,
        from_floor,
        to_floor,
        style,
        pov_group_id,
        target_section_index,
    )
}

pub fn novel_export_book(
    app_data_dir: String,
    world_id: String,
    format: String,
    scope: String,
    output_path: String,
) -> Result<NovelExportResult, String> {
    novel::export_book(&app_data_dir, &world_id, format, scope, output_path)
}

pub fn novel_prepare_sync_prompt(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
) -> Result<String, String> {
    novel::prepare_sync_prompt(&app_data_dir, &world_id, &chapter_id)
}

pub fn novel_apply_sync_proposal(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
    proposal_json: String,
    dry_run: bool,
) -> Result<String, String> {
    novel::apply_sync_proposal(
        &app_data_dir,
        &world_id,
        &chapter_id,
        proposal_json,
        dry_run,
    )
}

pub fn novel_start_play_from_chapter(
    app_data_dir: String,
    world_id: String,
    chapter_id: String,
    save_name: Option<String>,
) -> Result<String, String> {
    novel::start_play_from_chapter(&app_data_dir, &world_id, &chapter_id, save_name)
}

// ---------- 桌面世界树 IDE：纯 JS 语义桥接与本地项目工作区 API ----------

pub fn ide_inspect_project(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_inspect_project(files_json, options_json)
}

pub fn ide_format_worldbook(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_format_worldbook(files_json, options_json)
}

pub fn ide_migrate_profiles(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_migrate_profiles(files_json, options_json)
}

pub fn ide_create_entity_template(
    entity_kind: String,
    payload_json: String,
) -> Result<String, String> {
    engine::ide_create_entity_template(entity_kind, payload_json)
}

pub fn ide_parse_entity_form(
    file_path: String,
    content: String,
    options_json: String,
) -> Result<String, String> {
    engine::ide_parse_entity_form(file_path, content, options_json)
}

pub fn ide_serialize_entity_form(file_path: String, form_json: String) -> Result<String, String> {
    engine::ide_serialize_entity_form(file_path, form_json)
}

pub fn workspace_open_local(app_data_dir: String, root_path: String) -> Result<String, String> {
    workspace::workspace_open_local(&app_data_dir, &root_path)
}

pub fn workspace_open_sandbox_world(
    app_data_dir: String,
    world_id: String,
) -> Result<String, String> {
    workspace::workspace_open_sandbox_world(&app_data_dir, &world_id)
}

pub fn workspace_init_local_project(
    app_data_dir: String,
    root_path: String,
    title: String,
) -> Result<String, String> {
    workspace::workspace_init_local_project(&app_data_dir, &root_path, &title)
}

pub fn workspace_init_local_project_with_options(
    app_data_dir: String,
    root_path: String,
    title: String,
    premise: String,
    protagonist_name: String,
    opening_greeting: String,
) -> Result<String, String> {
    workspace::workspace_init_local_project_with_options(
        &app_data_dir,
        &root_path,
        &title,
        &premise,
        &protagonist_name,
        &opening_greeting,
    )
}

pub fn workspace_read_file(root_path: String, rel_path: String) -> Result<String, String> {
    workspace::workspace_read_file(&root_path, &rel_path)
}

pub fn workspace_read_binary_file(root_path: String, rel_path: String) -> Result<Vec<u8>, String> {
    workspace::workspace_read_binary_file(&root_path, &rel_path)
}

pub fn workspace_import_basemap(
    root_path: String,
    source_path: Option<String>,
    bytes: Option<Vec<u8>>,
    target_rel_path: String,
) -> Result<String, String> {
    workspace::workspace_import_basemap(
        &root_path,
        source_path.as_deref(),
        bytes.as_deref(),
        &target_rel_path,
    )
}

pub fn workspace_write_file(
    root_path: String,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    workspace::workspace_write_file(&root_path, &rel_path, &content)
}

pub fn workspace_create_file(
    root_path: String,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    workspace::workspace_create_file(&root_path, &rel_path, &content)
}

pub fn workspace_rename_file(
    root_path: String,
    old_rel_path: String,
    new_rel_path: String,
) -> Result<String, String> {
    workspace::workspace_rename_file(&root_path, &old_rel_path, &new_rel_path)
}

pub fn workspace_delete_file(root_path: String, rel_path: String) -> Result<String, String> {
    workspace::workspace_delete_file(&root_path, &rel_path)
}

pub fn workspace_apply_batch(
    root_path: String,
    writes_json: String,
    deletes_json: String,
) -> Result<String, String> {
    workspace::workspace_apply_batch(&root_path, &writes_json, &deletes_json)
}

pub fn workspace_poll_changes(
    root_path: String,
    known_fingerprint_map_json: String,
) -> Result<String, String> {
    workspace::workspace_poll_changes(&root_path, &known_fingerprint_map_json)
}

pub fn workspace_export_card_png(
    root_path: String,
    output_path: String,
) -> Result<ExportPackageResult, String> {
    workspace::workspace_export_card_png(&root_path, &output_path)
}

pub fn workspace_export_zip(
    root_path: String,
    output_path: String,
) -> Result<ExportPackageResult, String> {
    workspace::workspace_export_zip(&root_path, &output_path)
}

pub fn workspace_preview_card_import(
    app_data_dir: String,
    card_path: String,
    target_dir: String,
    world_id: Option<String>,
) -> Result<String, String> {
    workspace::workspace_preview_card_import(
        &app_data_dir,
        &card_path,
        &target_dir,
        world_id.as_deref(),
    )
}

pub fn workspace_import_card_with_mode(
    card_path: String,
    target_dir: String,
    options_json: String,
) -> Result<String, String> {
    workspace::workspace_import_card_with_mode(&card_path, &target_dir, &options_json)
}

pub fn workspace_import_card_into_dir(
    card_path: String,
    target_dir: String,
) -> Result<String, String> {
    workspace::workspace_import_card_into_dir(&card_path, &target_dir)
}

pub fn workspace_prepare_local_play_session(
    app_data_dir: String,
    root_path: String,
    reload_worldbook: bool,
) -> Result<String, String> {
    workspace::workspace_prepare_local_play_session(&app_data_dir, &root_path, reload_worldbook)
}

// ---------- 第 4B 波：桌面可视化全家桶、推演路由预览与内置多终端 PTY API ----------

pub fn ide_build_world_visuals(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_build_world_visuals(files_json, options_json)
}

pub fn ide_run_what_if(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_run_what_if(files_json, options_json)
}

pub fn ide_preview_context(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_preview_context(files_json, options_json)
}

pub fn ide_query_spatial_distance(
    files_json: String,
    from_id: String,
    to_id: String,
    options_json: String,
) -> Result<String, String> {
    engine::ide_query_spatial_distance(files_json, from_id, to_id, options_json)
}

pub fn ide_render_location_slice(
    files_json: String,
    focus_id: String,
    options_json: String,
) -> Result<String, String> {
    engine::ide_render_location_slice(files_json, focus_id, options_json)
}

pub fn ide_update_location_spatial(
    files_json: String,
    payload_json: String,
) -> Result<String, String> {
    engine::ide_update_location_spatial(files_json, payload_json)
}

pub fn ide_map_basemap_canvas(files_json: String, options_json: String) -> Result<String, String> {
    engine::ide_map_basemap_canvas(files_json, options_json)
}

pub fn ide_validate_safe_svg(svg_text: String) -> Result<String, String> {
    engine::ide_validate_safe_svg(svg_text)
}

pub fn ide_calibrate_basemap_bounds(payload_json: String) -> Result<String, String> {
    engine::ide_calibrate_basemap_bounds(payload_json)
}

pub fn terminal_spawn(
    session_id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    shell_override: Option<String>,
    sink: StreamSink<TerminalOutputEvent>,
) -> Result<(), String> {
    terminal::terminal_spawn_with_callback(session_id, cwd, cols, rows, shell_override, move |ev| {
        sink.add(ev)
            .map_err(|e| format!("向 Flutter 推送终端输出事件失败：{e}"))
    })
}

pub fn terminal_write(session_id: String, data: String) -> Result<(), String> {
    terminal::terminal_write(&session_id, &data)
}

pub fn terminal_resize(session_id: String, cols: u16, rows: u16) -> Result<(), String> {
    terminal::terminal_resize(&session_id, cols, rows)
}

pub fn terminal_kill(session_id: String) -> Result<bool, String> {
    terminal::terminal_kill(&session_id)
}

// ---------- 内置创作 Agent ----------

pub fn agent_skills_catalog() -> Result<AgentSkillsCatalog, String> {
    agent::skills_catalog()
}

pub fn agent_load_skill_doc(
    skill_id: String,
    reference_path: Option<String>,
) -> Result<AgentSkillDoc, String> {
    agent::load_skill_doc(&skill_id, reference_path.as_deref())
}

pub async fn agent_run_turn(
    request: AgentRunRequest,
    sink: StreamSink<AgentStreamEvent>,
) -> Result<(), String> {
    let run_id = request.run_id.clone();
    agent::run_turn(request, |event| {
        if sink.add(event).is_err() {
            let _ = agent::cancel_run(&run_id);
        }
    })
    .await;
    Ok(())
}

pub fn agent_cancel_run(run_id: String) -> bool {
    agent::cancel_run(&run_id)
}

pub fn agent_respond_approval(
    run_id: String,
    approval_id: String,
    option_id: String,
) -> Result<bool, String> {
    agent::respond_approval(&run_id, &approval_id, &option_id)
}

pub fn agent_respond_user_input(
    run_id: String,
    request_id: String,
    response_json: String,
) -> Result<bool, String> {
    agent::respond_user_input(&run_id, &request_id, &response_json)
}

pub fn agent_list_sessions(
    app_data_dir: String,
    target: AgentProjectTarget,
    query: Option<String>,
    backend_filter: Option<String>,
) -> Result<String, String> {
    let sessions = agent::list_sessions(
        &app_data_dir,
        &target,
        query.as_deref(),
        backend_filter.as_deref(),
    )?;
    serde_json::to_string(&sessions).map_err(|e| format!("会话列表序列化失败：{e}"))
}

pub fn agent_create_session(
    app_data_dir: String,
    target: AgentProjectTarget,
    options_json: Option<String>,
) -> Result<String, String> {
    let options: agent::AgentCreateSessionOptions = match options_json
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => serde_json::from_str(raw).map_err(|e| format!("解析会话选项失败：{e}"))?,
        None => agent::AgentCreateSessionOptions::default(),
    };
    let created = agent::create_session(&app_data_dir, &target, options)?;
    serde_json::to_string(&created).map_err(|e| format!("会话摘要序列化失败：{e}"))
}

pub fn agent_load_session(
    app_data_dir: String,
    target: AgentProjectTarget,
    session_id: String,
) -> Result<String, String> {
    let transcript = agent::load_session(&app_data_dir, &target, &session_id)?;
    serde_json::to_string(&transcript).map_err(|e| format!("会话详情序列化失败：{e}"))
}

pub fn agent_rename_session(
    app_data_dir: String,
    target: AgentProjectTarget,
    session_id: String,
    title: String,
) -> Result<String, String> {
    let updated = agent::rename_session(&app_data_dir, &target, &session_id, &title)?;
    serde_json::to_string(&updated).map_err(|e| format!("会话摘要序列化失败：{e}"))
}

pub fn agent_delete_session(
    app_data_dir: String,
    target: AgentProjectTarget,
    session_id: String,
    delete_snapshots: bool,
) -> Result<String, String> {
    let result = agent::delete_session(&app_data_dir, &target, &session_id, delete_snapshots)?;
    serde_json::to_string(&result).map_err(|e| format!("清理结果序列化失败：{e}"))
}

pub fn agent_clear_finished_sessions(
    app_data_dir: String,
    target: AgentProjectTarget,
    delete_snapshots: bool,
) -> Result<String, String> {
    let result = agent::clear_finished_sessions(&app_data_dir, &target, delete_snapshots)?;
    serde_json::to_string(&result).map_err(|e| format!("清理结果序列化失败：{e}"))
}

// ---------- 本机 CLI Agent 配置、探测与外部 MCP 配置导出 ----------

pub fn cli_agent_load_config(app_data_dir: String) -> Result<String, String> {
    let cfg = crate::cli_agent::load_cli_agents_config(&app_data_dir)?;
    serde_json::to_string(&cfg).map_err(|e| format!("序列化 CLI 配置失败：{e}"))
}

pub fn cli_agent_save_config(app_data_dir: String, config_json: String) -> Result<(), String> {
    let cfg: crate::cli_agent::CliAgentsConfig =
        serde_json::from_str(&config_json).map_err(|e| format!("解析 CLI 配置失败：{e}"))?;
    crate::cli_agent::save_cli_agents_config(&app_data_dir, &cfg)
}

pub fn cli_agent_discover_presets() -> Result<String, String> {
    let discovered = crate::cli_agent::discover_cli_presets();
    serde_json::to_string(&discovered).map_err(|e| format!("序列化 CLI 探测结果失败：{e}"))
}

pub async fn cli_agent_test_connection(
    profile_json: String,
    cwd: Option<String>,
) -> Result<String, String> {
    let profile: crate::cli_agent::CliAgentProfile =
        serde_json::from_str(&profile_json).map_err(|e| format!("解析 CLI 配置失败：{e}"))?;
    let cwd_path = cwd
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    let result = tokio::task::spawn_blocking(move || {
        crate::cli_agent::test_cli_connection(&profile, cwd_path.as_deref(), None)
    })
    .await
    .map_err(|e| format!("CLI 连接测试任务异常：{e}"))?;
    serde_json::to_string(&result).map_err(|e| format!("序列化 CLI 测试结果失败：{e}"))
}

pub fn mcp_build_client_config(
    app_data_dir: String,
    project_dir: Option<String>,
    read_only: bool,
) -> Result<String, String> {
    let project_trimmed = project_dir
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    let app_trimmed = {
        let t = app_data_dir.trim();
        (!t.is_empty()).then(|| t.to_owned())
    };
    let (source, command, args, config_json) =
        if let Some(binary) = crate::mcp::resolve_bundled_mcp_binary() {
            let mut args = Vec::new();
            if let Some(ref project) = project_trimmed {
                args.push("--project".to_owned());
                args.push(project.clone());
            }
            if let Some(ref app) = app_trimmed {
                args.push("--app-data-dir".to_owned());
                args.push(app.clone());
            }
            if read_only {
                args.push("--read-only".to_owned());
            }
            let config_json = crate::mcp::format_mcp_client_config_json(
                &binary,
                project_trimmed.as_deref().map(std::path::Path::new),
                app_trimmed.as_deref().map(std::path::Path::new),
                read_only,
            );
            (
                "bundled",
                binary.to_string_lossy().into_owned(),
                args,
                config_json,
            )
        } else {
            let mut args = vec!["mcp".to_owned()];
            if let Some(ref project) = project_trimmed {
                args.push("--project".to_owned());
                args.push(project.clone());
            }
            if read_only {
                args.push("--read-only".to_owned());
            }
            let payload = serde_json::json!({
                "mcpServers": {
                    "yggdrasill": {
                        "command": "ygg",
                        "args": args,
                    }
                }
            });
            let config_json = serde_json::to_string_pretty(&payload)
                .map_err(|e| format!("序列化 MCP 配置失败：{e}"))?;
            ("ygg_cli", "ygg".to_owned(), args, config_json)
        };
    let parsed_config: serde_json::Value =
        serde_json::from_str(&config_json).unwrap_or_else(|_| serde_json::json!({}));
    let out = serde_json::json!({
        "ok": true,
        "source": source,
        "command": command,
        "args": args,
        "config_json": config_json,
        "mcpServers": parsed_config.get("mcpServers").cloned().unwrap_or_else(|| serde_json::json!({})),
    });
    serde_json::to_string(&out).map_err(|e| format!("序列化 MCP 配置响应失败：{e}"))
}

pub fn agent_list_turn_snapshots(
    app_data_dir: String,
    target: AgentProjectTarget,
) -> Result<Vec<AgentTurnChangeSummary>, String> {
    agent::list_turn_snapshots(&app_data_dir, &target)
}

pub fn agent_rollback_turn(
    app_data_dir: String,
    target: AgentProjectTarget,
    snapshot_id: String,
) -> Result<AgentRollbackResult, String> {
    agent::rollback_turn_snapshot(&app_data_dir, &target, &snapshot_id)
}

pub fn agent_extensions_overview(app_data_dir: String) -> Result<String, String> {
    agent::extensions_overview_json(&app_data_dir)
}

pub fn agent_read_skill_file(
    app_data_dir: String,
    skill_id: String,
    reference_path: Option<String>,
    official_only: bool,
) -> Result<String, String> {
    agent::read_skill_file_json(
        &app_data_dir,
        &skill_id,
        reference_path.as_deref(),
        official_only,
    )
}

pub fn agent_save_custom_skill_file(
    app_data_dir: String,
    skill_id: String,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    agent::save_custom_skill_file(&app_data_dir, &skill_id, &rel_path, &content)
}

pub fn agent_delete_custom_skill(app_data_dir: String, skill_id: String) -> Result<(), String> {
    agent::delete_custom_skill(&app_data_dir, &skill_id)
}

pub fn agent_delete_custom_skill_reference(
    app_data_dir: String,
    skill_id: String,
    reference_path: String,
) -> Result<(), String> {
    agent::delete_custom_skill_reference(&app_data_dir, &skill_id, &reference_path)
}

pub fn agent_import_custom_skill(
    app_data_dir: String,
    source_path: Option<String>,
    file_name: Option<String>,
    bytes: Option<Vec<u8>>,
    skill_id_override: Option<String>,
    overwrite: bool,
) -> Result<String, String> {
    agent::import_custom_skill_json(
        &app_data_dir,
        source_path.as_deref(),
        file_name.as_deref(),
        bytes.as_deref(),
        skill_id_override.as_deref(),
        overwrite,
    )
}

pub fn agent_save_builtin_override_file(
    app_data_dir: String,
    skill_id: String,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    agent::save_builtin_override_file(&app_data_dir, &skill_id, &rel_path, &content)
}

pub fn agent_reset_builtin_override(app_data_dir: String, skill_id: String) -> Result<(), String> {
    agent::reset_builtin_override(&app_data_dir, &skill_id)
}

pub fn agent_load_instructions(
    app_data_dir: String,
    target: Option<AgentProjectTarget>,
) -> Result<String, String> {
    agent::load_instructions_json(&app_data_dir, target.as_ref())
}

pub fn agent_save_instructions(
    app_data_dir: String,
    scope: String,
    target: Option<AgentProjectTarget>,
    content: String,
) -> Result<String, String> {
    agent::save_instructions(&app_data_dir, &scope, target.as_ref(), &content)
}

pub fn sync_load_config(app_data_dir: String) -> Result<String, String> {
    let config = crate::sync::config::load(&app_data_dir)?;
    serde_json::to_string(&config).map_err(|_| "sync_local_json_invalid".into())
}

pub fn sync_save_config(app_data_dir: String, config_json: String) -> Result<(), String> {
    let config = serde_json::from_str(&config_json).map_err(|_| "sync_local_json_invalid")?;
    crate::sync::config::save(&app_data_dir, config)
}

pub async fn sync_test_connection(app_data_dir: String) -> Result<(), String> {
    crate::sync::test_connection(&app_data_dir).await
}

pub async fn sync_run(app_data_dir: String, force_unlock: bool) -> Result<String, String> {
    let report = crate::sync::run(&app_data_dir, force_unlock)
        .await
        .map_err(|err| crate::sync::user_error(&err).to_string())?;
    serde_json::to_string(&report).map_err(|_| "sync_local_json_invalid".into())
}

pub async fn sync_run_with_progress(
    app_data_dir: String,
    force_unlock: bool,
    sink: StreamSink<String>,
) -> Result<(), String> {
    let progress_sink = sink.clone();
    let result = crate::sync::run_with_progress(&app_data_dir, force_unlock, move |progress| {
        if let Ok(payload) = serde_json::to_string(&serde_json::json!({
            "type": "progress",
            "phase": progress.phase,
            "label": progress.label,
            "completed": progress.completed,
            "total": progress.total,
        })) {
            let _ = progress_sink.add(payload);
        }
    })
    .await;
    let final_payload = match result {
        Ok(report) => serde_json::json!({
            "type": "done",
            "report": report,
        }),
        Err(err) => serde_json::json!({
            "type": "error",
            "error": crate::sync::user_error(&err),
        }),
    };
    let _ = sink.add(serde_json::to_string(&final_payload).map_err(|_| "sync_local_json_invalid")?);
    Ok(())
}

pub fn sync_cancel(app_data_dir: String) -> bool {
    crate::sync::cancel(&app_data_dir)
}

pub async fn sync_backup_work(
    app_data_dir: String,
    work_id: Option<String>,
    local_root: Option<String>,
) -> Result<String, String> {
    crate::sync::backup_work(&app_data_dir, work_id.as_deref(), local_root.as_deref())
        .await
        .map_err(|err| crate::sync::user_error(&err).to_string())
}

pub async fn sync_list_backups(app_data_dir: String) -> Result<String, String> {
    let entries = crate::sync::list_backups(&app_data_dir).await?;
    serde_json::to_string(&entries).map_err(|_| "sync_remote_json_invalid".into())
}

pub async fn sync_restore_backup(app_data_dir: String, name: String) -> Result<WorldMeta, String> {
    crate::sync::restore_backup(&app_data_dir, &name)
        .await
        .map_err(|err| crate::sync::user_error(&err).to_string())
}

pub fn storage_convert_local_to_managed(
    app_data_dir: String,
    root_path: String,
) -> Result<WorldMeta, String> {
    storage::convert_local_to_managed_world(&app_data_dir, &root_path)
        .map_err(|err| crate::sync::user_error(&err).to_string())
}

// ---------- 创作规范多预设与扮演/写作偏好 API ----------

pub fn storage_update_save_preferences(
    app_data_dir: String,
    world_id: String,
    patch_json: String,
    living: Option<bool>,
) -> Result<String, String> {
    storage::update_save_preferences(&app_data_dir, &world_id, patch_json, living)
}

pub fn novel_update_norms_binding(
    app_data_dir: String,
    world_id: String,
    branch_id: Option<String>,
    text_norms: Option<String>,
    style_preset: Option<String>,
) -> Result<String, String> {
    novel::update_norms_binding(
        &app_data_dir,
        &world_id,
        branch_id,
        text_norms,
        style_preset,
    )
}

pub fn norms_load_overview(
    app_data_dir: String,
    world_id: Option<String>,
    local_root: Option<String>,
) -> Result<String, String> {
    norms::load_overview_json(&app_data_dir, world_id.as_deref(), local_root.as_deref())
}

#[allow(clippy::too_many_arguments)]
pub fn norms_save_preset(
    app_data_dir: String,
    scope: String,
    world_id: Option<String>,
    local_root: Option<String>,
    category: String,
    name: String,
    meta_json: String,
    body: String,
) -> Result<String, String> {
    norms::save_preset(
        &app_data_dir,
        &scope,
        world_id.as_deref(),
        local_root.as_deref(),
        &category,
        &name,
        &meta_json,
        &body,
    )
}

pub fn norms_delete_preset(
    app_data_dir: String,
    scope: String,
    world_id: Option<String>,
    local_root: Option<String>,
    category: String,
    name: String,
) -> Result<String, String> {
    norms::delete_preset(
        &app_data_dir,
        &scope,
        world_id.as_deref(),
        local_root.as_deref(),
        &category,
        &name,
    )
}

pub fn norms_update_project_config(
    app_data_dir: String,
    world_id: Option<String>,
    local_root: Option<String>,
    text_norms: String,
    style_preset: String,
) -> Result<String, String> {
    norms::update_project_config(
        &app_data_dir,
        world_id.as_deref(),
        local_root.as_deref(),
        &text_norms,
        &style_preset,
    )
}

pub fn norms_export_builtin_markdown(
    category: String,
    name_or_id: String,
) -> Result<String, String> {
    norms::export_builtin_markdown(&category, &name_or_id)
}

pub fn play_extract_turn_options(narration: String) -> Result<String, String> {
    norms::extract_turn_options(&narration)
}

pub fn norms_parse_st_preset(
    source_path: Option<String>,
    file_name: Option<String>,
    raw_bytes: Option<Vec<u8>>,
) -> Result<String, String> {
    norms::parse_st_preset_source(
        source_path.as_deref(),
        file_name.as_deref(),
        raw_bytes.as_deref(),
    )
}

pub fn norms_merge_st_preset_markdown(payload_json: String) -> Result<String, String> {
    norms::merge_st_preset_markdown(&payload_json)
}

pub fn norms_build_st_convert_prompt(payload_json: String) -> Result<String, String> {
    norms::build_st_convert_prompt(&payload_json)
}

pub fn norms_parse_st_convert_response(
    raw_text: String,
    options_json: String,
) -> Result<String, String> {
    norms::parse_st_convert_response(&raw_text, &options_json)
}
