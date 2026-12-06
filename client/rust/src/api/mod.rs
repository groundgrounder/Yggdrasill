use flutter_rust_bridge::frb;

use crate::engine;
use crate::frb_generated::StreamSink;
use crate::llm;
use crate::package;
use crate::storage;

pub use crate::engine::EngineInfo;
pub use crate::llm::{
    LlmConnectionTestResult, LlmMessage, LlmResponseMode, LlmStreamEvent, LlmStreamEventKind,
    LlmStreamRequest,
};
pub use crate::package::ExportPackageResult;
pub use crate::storage::{AppSettings, ModelProfile, SaveSlotSummary, WorldMeta};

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

pub fn storage_switch_save(
    app_data_dir: String,
    world_id: String,
    save_id: String,
) -> Result<String, String> {
    storage::switch_save(&app_data_dir, &world_id, &save_id)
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
) -> Result<String, String> {
    storage::rollback_turn(&app_data_dir, &world_id, target_floor)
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
