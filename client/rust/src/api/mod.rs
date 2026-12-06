use flutter_rust_bridge::frb;

use crate::engine;
use crate::frb_generated::StreamSink;
use crate::llm;

pub use crate::engine::EngineInfo;
pub use crate::llm::{
    LlmMessage, LlmResponseMode, LlmStreamEvent, LlmStreamEventKind, LlmStreamRequest,
};

#[frb(init)]
pub fn init_app() {
    flutter_rust_bridge::setup_default_user_utils();
}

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
