use std::io::Read;
use std::sync::{mpsc, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use flate2::read::GzDecoder;
use rquickjs::{CatchResultExt, Context, Function, Runtime};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const EMBEDDED_PURE_JS: &str = include_str!("../../assets/ygg_pure.generated.js");
pub const EMBEDDED_DEFAULTS_JSON: &str = include_str!("../../assets/ygg_defaults.generated.json");
pub const EMBEDDED_CARD_SHELL_GZ: &[u8] =
    include_bytes!("../../assets/ygg_card_shell.generated.json.gz");

static CARD_SHELL_JSON: OnceLock<Result<String, String>> = OnceLock::new();

pub fn blank_card_shell_json() -> Result<&'static str, String> {
    let loaded = CARD_SHELL_JSON.get_or_init(|| {
        let mut decoder = GzDecoder::new(EMBEDDED_CARD_SHELL_GZ);
        let mut out = String::new();
        decoder
            .read_to_string(&mut out)
            .map_err(|e| format!("解压内置空白卡壳模板失败：{e}"))?;
        Ok(out)
    });
    match loaded {
        Ok(s) => Ok(s.as_str()),
        Err(e) => Err(e.clone()),
    }
}

const QUICKJS_THREAD_STACK_BYTES: usize = 16 * 1024 * 1024;
const QUICKJS_MAX_STACK_BYTES: usize = 8 * 1024 * 1024;
const QUICKJS_MEMORY_LIMIT_BYTES: usize = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineInfo {
    pub engine_version: String,
    pub bundle_sha256: String,
    pub bundle_bytes: u64,
    pub quickjs_ready: bool,
}

enum WorkerRequest {
    Info {
        reply: mpsc::Sender<Result<EngineInfo, String>>,
    },
    Invoke {
        method: String,
        args: Vec<String>,
        reply: mpsc::Sender<Result<String, String>>,
    },
}

struct EngineHandle {
    tx: mpsc::Sender<WorkerRequest>,
}

static ENGINE_HANDLE: OnceLock<Result<EngineHandle, String>> = OnceLock::new();
static BUNDLE_SHA256: OnceLock<String> = OnceLock::new();

pub fn bundle_sha256_hex() -> String {
    BUNDLE_SHA256
        .get_or_init(|| {
            let mut hasher = Sha256::new();
            hasher.update(EMBEDDED_PURE_JS.as_bytes());
            let digest = hasher.finalize();
            let mut hex = String::with_capacity(digest.len() * 2);
            for byte in digest {
                use std::fmt::Write;
                let _ = write!(&mut hex, "{byte:02x}");
            }
            hex
        })
        .clone()
}

fn spawn_worker() -> Result<EngineHandle, String> {
    let (tx, rx) = mpsc::channel::<WorkerRequest>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();

    thread::Builder::new()
        .name("ygg-quickjs-worker".to_string())
        .stack_size(QUICKJS_THREAD_STACK_BYTES)
        .spawn(move || {
            let runtime = match Runtime::new() {
                Ok(rt) => rt,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("QuickJS Runtime 初始化失败：{err}")));
                    return;
                }
            };
            runtime.set_max_stack_size(QUICKJS_MAX_STACK_BYTES);
            runtime.set_memory_limit(QUICKJS_MEMORY_LIMIT_BYTES);

            let context = match Context::full(&runtime) {
                Ok(ctx) => ctx,
                Err(err) => {
                    let _ = ready_tx.send(Err(format!("QuickJS Context 初始化失败：{err}")));
                    return;
                }
            };

            let init_res: Result<String, String> = context.with(|ctx| {
                let globals = ctx.globals();
                globals
                    .set("__YGG_DEFAULTS_RAW__", EMBEDDED_DEFAULTS_JSON)
                    .map_err(|e| format!("注入默认资产字符串失败：{e}"))?;
                ctx.eval::<(), _>(
                    "globalThis.__YGG_DEFAULTS__ = JSON.parse(globalThis.__YGG_DEFAULTS_RAW__); delete globalThis.__YGG_DEFAULTS_RAW__;",
                )
                .catch(&ctx)
                .map_err(|e| format!("解析默认资产 JSON 失败：{e}"))?;

                ctx.eval::<(), _>(EMBEDDED_PURE_JS)
                    .catch(&ctx)
                    .map_err(|e| format!("加载 ygg_pure.generated.js 失败：{e}"))?;

                let version: String = ctx
                    .eval("String(globalThis.__ygg?.version ?? '')")
                    .catch(&ctx)
                    .map_err(|e| format!("读取 __ygg.version 失败：{e}"))?;
                if version.is_empty() {
                    return Err("未检测到 globalThis.__ygg.version".to_string());
                }
                Ok(version)
            });

            let engine_version = match init_res {
                Ok(v) => {
                    let _ = ready_tx.send(Ok(()));
                    v
                }
                Err(err) => {
                    let _ = ready_tx.send(Err(err));
                    return;
                }
            };

            let bundle_sha256 = bundle_sha256_hex();
            let bundle_bytes = EMBEDDED_PURE_JS.len() as u64;

            while let Ok(req) = rx.recv() {
                match req {
                    WorkerRequest::Info { reply } => {
                        let _ = reply.send(Ok(EngineInfo {
                            engine_version: engine_version.clone(),
                            bundle_sha256: bundle_sha256.clone(),
                            bundle_bytes,
                            quickjs_ready: true,
                        }));
                    }
                    WorkerRequest::Invoke {
                        method,
                        args,
                        reply,
                    } => {
                        let res = execute_invoke(
                            &runtime,
                            &context,
                            &method,
                            &args,
                            quickjs_timeout_for(&method),
                        );
                        let _ = reply.send(res);
                    }
                }
            }
        })
        .map_err(|e| format!("创建 QuickJS 工作线程失败：{e}"))?;

    match ready_rx.recv() {
        Ok(Ok(())) => Ok(EngineHandle { tx }),
        Ok(Err(err)) => Err(err),
        Err(err) => Err(format!("等待 QuickJS 工作线程就绪失败：{err}")),
    }
}

const DEFAULT_QUICKJS_TIMEOUT: Duration = Duration::from_secs(30);
const SEARCH_TEXT_QUICKJS_TIMEOUT: Duration = Duration::from_secs(2);

struct InterruptGuard<'a>(&'a Runtime);

impl Drop for InterruptGuard<'_> {
    fn drop(&mut self) {
        self.0.set_interrupt_handler(None);
    }
}

fn quickjs_timeout_for(method: &str) -> Duration {
    if method == "searchTextLines" {
        SEARCH_TEXT_QUICKJS_TIMEOUT
    } else {
        DEFAULT_QUICKJS_TIMEOUT
    }
}

fn execute_invoke(
    runtime: &Runtime,
    context: &Context,
    method: &str,
    args: &[String],
    timeout: Duration,
) -> Result<String, String> {
    let deadline = Instant::now() + timeout;
    runtime.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));
    let _guard = InterruptGuard(runtime);
    run_js_invoke(context, method, args)
}

fn run_js_invoke(context: &Context, method: &str, args: &[String]) -> Result<String, String> {
    let args_json = serde_json::to_string(args).map_err(|e| format!("序列化调用参数失败：{e}"))?;

    context.with(|ctx| {
        let res = (|| -> Result<String, String> {
            let invoke_fn: Function = ctx
                .eval("(function(m, raw) { globalThis.__ygg.invoke(m, JSON.parse(raw)); })")
                .catch(&ctx)
                .map_err(|e| format!("获取调用包装器失败：{e}"))?;
            invoke_fn
                .call::<_, ()>((method, args_json))
                .catch(&ctx)
                .map_err(|e| format!("触发引擎方法 {method} 失败：{e}"))?;

            ctx.drain_jobs()
                .map_err(|e| format!("QuickJS 微任务执行异常（{method}）：{e:?}"))?;

            let pending: bool = ctx
                .eval("Boolean(globalThis.__ygg_pending)")
                .catch(&ctx)
                .map_err(|e| format!("检查异步状态失败：{e}"))?;
            if pending {
                return Err(format!("引擎方法 {method} 未在微任务队列内完成"));
            }
            let err_msg: Option<String> = ctx
                .eval("globalThis.__ygg_error ?? null")
                .catch(&ctx)
                .map_err(|e| format!("读取错误状态失败：{e}"))?;
            let result: Option<String> = ctx
                .eval("globalThis.__ygg_result ?? null")
                .catch(&ctx)
                .map_err(|e| format!("读取调用结果失败：{e}"))?;
            if let Some(message) = err_msg {
                return Err(message);
            }
            result.ok_or_else(|| format!("引擎方法 {method} 返回空结果"))
        })();
        let _ = ctx.eval::<(), _>(
            "globalThis.__ygg_result = null; globalThis.__ygg_error = null; globalThis.__ygg_pending = false;",
        );
        res
    })
}

fn handle() -> Result<&'static EngineHandle, String> {
    match ENGINE_HANDLE.get_or_init(spawn_worker) {
        Ok(h) => Ok(h),
        Err(err) => Err(err.clone()),
    }
}

pub fn engine_info() -> Result<EngineInfo, String> {
    let (reply_tx, reply_rx) = mpsc::channel();
    handle()?
        .tx
        .send(WorkerRequest::Info { reply: reply_tx })
        .map_err(|e| format!("发送引擎信息请求失败：{e}"))?;
    reply_rx
        .recv()
        .map_err(|e| format!("接收引擎信息响应失败：{e}"))?
}

fn invoke(method: &str, args: Vec<String>) -> Result<String, String> {
    let (reply_tx, reply_rx) = mpsc::channel();
    handle()?
        .tx
        .send(WorkerRequest::Invoke {
            method: method.to_string(),
            args,
            reply: reply_tx,
        })
        .map_err(|e| format!("发送引擎调用请求失败：{e}"))?;
    reply_rx
        .recv()
        .map_err(|e| format!("接收引擎调用响应失败：{e}"))?
}

pub fn inspect_project_status(files_json: String, options_json: String) -> Result<String, String> {
    invoke("inspectProjectStatus", vec![files_json, options_json])
}

pub fn export_event_tree_md(files_json: String, options_json: String) -> Result<String, String> {
    invoke("exportEventTreeMd", vec![files_json, options_json])
}

pub fn novel_scan_tree(files_json: String) -> Result<String, String> {
    invoke("novelScanTree", vec![files_json])
}

pub fn novel_build_context_core(
    files_json: String,
    chapter_path: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "novelBuildContextCore",
        vec![files_json, chapter_path, options_json],
    )
}

pub fn novel_check_consistency_core(
    files_json: String,
    chapter_path: String,
) -> Result<String, String> {
    invoke("novelCheckConsistencyCore", vec![files_json, chapter_path])
}

pub fn novel_build_review_prompt_core(
    files_json: String,
    chapter_path: String,
    fast_check_json: String,
) -> Result<String, String> {
    invoke(
        "novelBuildReviewPromptCore",
        vec![files_json, chapter_path, fast_check_json],
    )
}

pub fn novel_build_sync_prompt_core(
    files_json: String,
    chapter_path: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "novelBuildSyncPromptCore",
        vec![files_json, chapter_path, options_json],
    )
}

pub fn novel_apply_sync_proposal_core(
    files_json: String,
    proposal_json: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "novelApplySyncProposalCore",
        vec![files_json, proposal_json, options_json],
    )
}

pub fn novel_export_core(files_json: String, options_json: String) -> Result<String, String> {
    invoke("novelExportCore", vec![files_json, options_json])
}

pub fn novel_build_play_seed_core(
    files_json: String,
    chapter_path: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "novelBuildPlaySeedCore",
        vec![files_json, chapter_path, options_json],
    )
}

pub fn novel_stringify_markdown_core(
    frontmatter_json: String,
    body: String,
) -> Result<String, String> {
    invoke("novelStringifyMarkdownCore", vec![frontmatter_json, body])
}

pub fn novel_parse_markdown_core(markdown_text: String) -> Result<String, String> {
    invoke("novelParseMarkdownCore", vec![markdown_text])
}

pub fn novel_stringify_yaml_core(value_json: String) -> Result<String, String> {
    invoke("novelStringifyYamlCore", vec![value_json])
}

pub fn play_status(payload_json: String) -> Result<String, String> {
    invoke("playStatus", vec![payload_json])
}

pub fn search_text_lines(lines_json: String, pattern: String) -> Result<String, String> {
    invoke("searchTextLines", vec![lines_json, pattern])
}

pub fn check_worldbook(files_json: String) -> Result<String, String> {
    invoke("checkWorldbook", vec![files_json])
}

pub fn check_worldbook_with_options(
    files_json: String,
    options_json: String,
) -> Result<String, String> {
    invoke("checkWorldbook", vec![files_json, options_json])
}

pub fn compile_and_route(
    files_json: String,
    state_json: String,
    input_text: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "compileAndRoute",
        vec![files_json, state_json, input_text, options_json],
    )
}

pub fn play_init_sandbox(options_json: String) -> Result<String, String> {
    invoke("playInitSandbox", vec![options_json])
}

pub fn play_init_card(files_json: String, options_json: String) -> Result<String, String> {
    invoke("playInitCard", vec![files_json, options_json])
}

pub fn play_build_context(payload_json: String) -> Result<String, String> {
    invoke("playBuildContext", vec![payload_json])
}

pub fn play_build_bookkeeper_prompt(payload_json: String) -> Result<String, String> {
    invoke("playBuildBookkeeperPrompt", vec![payload_json])
}

pub fn play_commit_turn(payload_json: String) -> Result<String, String> {
    invoke("playCommitTurn", vec![payload_json])
}

pub fn play_rollback(payload_json: String) -> Result<String, String> {
    invoke("playRollback", vec![payload_json])
}

pub fn play_export_to_canon(payload_json: String) -> Result<String, String> {
    invoke("playExportToCanon", vec![payload_json])
}

pub fn inspect_world_graph(
    files_json: String,
    state_json: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "inspectWorldGraph",
        vec![files_json, state_json, options_json],
    )
}

pub fn extract_and_canonize_chat(
    files_json: String,
    chat_jsonl_text: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "extractAndCanonizeChat",
        vec![files_json, chat_jsonl_text, options_json],
    )
}

pub fn unpack_card_json(card_json_text: String) -> Result<String, String> {
    invoke("unpackCardJson", vec![card_json_text])
}

pub fn repack_card_png(payload_json: String) -> Result<String, String> {
    invoke("repackCardPng", vec![payload_json])
}

pub fn apply_growth_edit(payload_json: String) -> Result<String, String> {
    invoke("applyGrowthEdit", vec![payload_json])
}

pub fn discard_growth_item(payload_json: String) -> Result<String, String> {
    invoke("discardGrowthItem", vec![payload_json])
}

pub fn build_novel_pov_context(
    files_json: String,
    anchor_json: String,
    draft_context_json: String,
) -> Result<String, String> {
    invoke(
        "buildNovelPovContext",
        vec![files_json, anchor_json, draft_context_json],
    )
}

pub fn check_novel_consistency(
    files_json: String,
    anchor_json: String,
    chapter_text: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "checkNovelConsistency",
        vec![files_json, anchor_json, chapter_text, options_json],
    )
}

pub fn build_play_to_novel_prompt(
    files_json: String,
    play_session_json: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "buildPlayToNovelPrompt",
        vec![files_json, play_session_json, options_json],
    )
}

pub fn ide_inspect_project(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideInspectProject", vec![files_json, options_json])
}

pub fn ide_format_worldbook(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideFormatWorldbook", vec![files_json, options_json])
}

pub fn ide_migrate_profiles(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideMigrateProfiles", vec![files_json, options_json])
}

pub fn ide_create_entity_template(
    entity_kind: String,
    payload_json: String,
) -> Result<String, String> {
    invoke("ideCreateEntityTemplate", vec![entity_kind, payload_json])
}

pub fn ide_parse_entity_form(
    file_path: String,
    content: String,
    options_json: String,
) -> Result<String, String> {
    invoke("ideParseEntityForm", vec![file_path, content, options_json])
}

pub fn ide_serialize_entity_form(file_path: String, form_json: String) -> Result<String, String> {
    invoke("ideSerializeEntityForm", vec![file_path, form_json])
}

pub fn ide_build_world_visuals(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideBuildWorldVisuals", vec![files_json, options_json])
}

pub fn ide_run_what_if(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideRunWhatIf", vec![files_json, options_json])
}

pub fn ide_preview_context(files_json: String, options_json: String) -> Result<String, String> {
    invoke("idePreviewContext", vec![files_json, options_json])
}

pub fn ide_query_spatial_distance(
    files_json: String,
    from_id: String,
    to_id: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "ideQuerySpatialDistance",
        vec![files_json, from_id, to_id, options_json],
    )
}

pub fn ide_render_location_slice(
    files_json: String,
    focus_id: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "ideRenderLocationSlice",
        vec![files_json, focus_id, options_json],
    )
}

pub fn ide_update_location_spatial(
    files_json: String,
    payload_json: String,
) -> Result<String, String> {
    invoke("ideUpdateLocationSpatial", vec![files_json, payload_json])
}

pub fn ide_map_basemap_canvas(files_json: String, options_json: String) -> Result<String, String> {
    invoke("ideMapBasemapCanvas", vec![files_json, options_json])
}

pub fn ide_validate_safe_svg(svg_text: String) -> Result<String, String> {
    invoke("ideValidateSafeSvg", vec![svg_text])
}

pub fn ide_calibrate_basemap_bounds(payload_json: String) -> Result<String, String> {
    invoke("ideCalibrateBasemapBounds", vec![payload_json])
}

pub fn norms_scan_pool(
    norms_files_json: String,
    global_norms_files_json: String,
) -> Result<String, String> {
    invoke(
        "normsScanPool",
        vec![norms_files_json, global_norms_files_json],
    )
}

pub fn norms_export_builtin(category: String, name_or_id: String) -> Result<String, String> {
    invoke("normsExportBuiltin", vec![category, name_or_id])
}

pub fn norms_stringify_config(config_json: String) -> Result<String, String> {
    invoke("normsStringifyConfig", vec![config_json])
}

pub fn norms_validate_preset_name(name: String) -> Result<String, String> {
    invoke("normsValidatePresetName", vec![name])
}

pub fn norms_parse_preset(
    markdown_text: String,
    category: String,
    name: String,
) -> Result<String, String> {
    invoke("normsParsePreset", vec![markdown_text, category, name])
}

pub fn norms_stringify_preset(
    category: String,
    meta_json: String,
    body: String,
) -> Result<String, String> {
    invoke("normsStringifyPreset", vec![category, meta_json, body])
}

pub fn norms_parse_st_preset(preset_json: String, options_json: String) -> Result<String, String> {
    invoke("normsParseStPreset", vec![preset_json, options_json])
}

pub fn norms_merge_st_preset_markdown(payload_json: String) -> Result<String, String> {
    invoke("normsMergeStPresetMarkdown", vec![payload_json])
}

pub fn norms_build_st_convert_prompt(payload_json: String) -> Result<String, String> {
    invoke("normsBuildStConvertPrompt", vec![payload_json])
}

pub fn norms_parse_st_convert_response(
    raw_text: String,
    options_json: String,
) -> Result<String, String> {
    invoke("normsParseStConvertResponse", vec![raw_text, options_json])
}

pub fn play_update_preferences(payload_json: String) -> Result<String, String> {
    invoke("playUpdatePreferences", vec![payload_json])
}

pub fn play_resolve_norms(payload_json: String) -> Result<String, String> {
    invoke("playResolveNorms", vec![payload_json])
}

pub fn play_extract_turn_options(narration: String) -> Result<String, String> {
    invoke("playExtractTurnOptions", vec![narration])
}

pub fn novel_resolve_norms(payload_json: String) -> Result<String, String> {
    invoke("novelResolveNorms", vec![payload_json])
}

pub fn novel_build_play_to_novel_draft(
    play_session_json: String,
    chat_entries_json: String,
    options_json: String,
) -> Result<String, String> {
    invoke(
        "novelBuildPlayToNovelDraft",
        vec![play_session_json, chat_entries_json, options_json],
    )
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn test_runtime_and_context() -> (Runtime, Context) {
        let runtime = Runtime::new().unwrap();
        let context = Context::full(&runtime).unwrap();
        context.with(|ctx| {
            ctx.eval::<(), _>(
                r#"
                globalThis.__ygg = {
                    invoke(method, args) {
                        if (method === "spin") {
                            while (true) {}
                        }
                        if (method === "pendingFail") {
                            globalThis.__ygg_result = "stale-secret";
                            globalThis.__ygg_pending = true;
                            return;
                        }
                        if (method === "ok") {
                            globalThis.__ygg_result = "ok:" + (args[0] ?? "");
                            return;
                        }
                        globalThis.__ygg_error = "unknown:" + method;
                    }
                };
                "#,
            )
            .unwrap();
        });
        (runtime, context)
    }

    #[test]
    fn test_quickjs_timeout_and_global_cleanup() {
        let (runtime, context) = test_runtime_and_context();

        let started = Instant::now();
        let spin_res = execute_invoke(&runtime, &context, "spin", &[], Duration::from_millis(80));
        assert!(spin_res.is_err());
        assert!(started.elapsed() < Duration::from_secs(2));

        // 确认中断处理器已清除，后续正常调用可立即成功
        let ok_res = execute_invoke(
            &runtime,
            &context,
            "ok",
            &["hello".into()],
            Duration::from_secs(2),
        );
        assert_eq!(ok_res.as_deref(), Ok("ok:hello"));

        // 确认早返回时 __ygg_result / __ygg_error / __ygg_pending 均已清理
        let pending_res = execute_invoke(
            &runtime,
            &context,
            "pendingFail",
            &[],
            Duration::from_secs(2),
        );
        assert!(pending_res.is_err());
        context.with(|ctx| {
            let result_val: Option<String> = ctx.eval("globalThis.__ygg_result ?? null").unwrap();
            let err_val: Option<String> = ctx.eval("globalThis.__ygg_error ?? null").unwrap();
            let pending_val: bool = ctx.eval("Boolean(globalThis.__ygg_pending)").unwrap();
            assert_eq!(result_val, None);
            assert_eq!(err_val, None);
            assert!(!pending_val);
        });
        assert_eq!(
            quickjs_timeout_for("searchTextLines"),
            Duration::from_secs(2)
        );
        assert_eq!(
            quickjs_timeout_for("inspectProjectStatus"),
            Duration::from_secs(30)
        );
    }
}
