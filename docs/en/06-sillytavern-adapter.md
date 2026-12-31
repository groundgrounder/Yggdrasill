# SillyTavern Adapter

This chapter specifies the **optional** compatibility export extension for SillyTavern; it does not participate in daily writing or roleplay inside the Yggdrasill client or CLI. The adapter bundles a Worldbook, the Yggdrasill Core Engine, and Card Manifest metadata into a SillyTavern Character Card, handling per-turn generation, Background State Update, Protocol writes, and replay inside SillyTavern without altering event, command, or Session State truth. Chapters 1–5 defined how the world works; this chapter defines how those rules run inside SillyTavern.

Adapter sources live under top-level `adapter/`, split into runtime, Background State Update and command conversion, floor records, opening frontend, UI views, compatible upgrades, build manifest, and in-memory filesystem modules. `adapter/pack.mjs` handles packing and fingerprint calculation (invoked via `ygg pack`), and `adapter/smoke.mjs` runs end-to-end smoke checks in a mock host.

## Model Roles

### Responsibility Boundaries

The adapter coordinates two LLM calls plus one deterministic command-conversion step without introducing extra roleplay personas:

| Component | Inputs | Output | Forbidden |
|---|---|---|---|
| **Narrative Model** | Routed context, SillyTavern chat history, player input | Turn prose | Reading/writing card scripts, emitting Background State Update JSON, mutating Session State directly, or reading floor failures/commands/raw update payloads when Background State Update is enabled |
| **Background Update Call** | Update rules, pre-prose state summary, active arcs, candidates, pending/upcoming events, recent dynamic events, active dynamic foreshadowing, locations, writable fields, player input, prose to analyze | One Background State Update JSON object | Writing prose, continuing chat, selecting unrelated state changes, or mutating Session State directly |
| **Command Conversion** | Background update JSON, Worldbook index, writable fields, pre-prose state | Command list + conversion errors | Calling any model or bypassing the Protocol |

When Background State Update is enabled (default), the Narrative Model writes prose only (plus subtle nudges for due dynamic foreshadowing) and never sees the update JSON Schema, raw update payloads, failure logs, or debug panels. The Background Update Call uses an independent raw generation interface (`generateRaw`-style non-chat call) with explicit system and user prompts—never appended to chat history and never sharing narrative injection blocks. Configuring a separate **Background Model** swaps only the endpoint and model used for this call.

Converted commands run through the Protocol identically to Chapter 4 (`确认事件`, `动态事件`, `动态伏笔`, `确认初始化`, `写场景`, `待定项`, plus optional `设立存档点` and `触发回溯` when `设定/时间回溯.yaml` is enabled).

For time-rewind cards with Background State Update enabled, `## 时间回溯` instructs pure-prose narration: when a rewind subject meets a fatal crisis or trigger condition, the model writes the trigger moment and continues from the objective `<回溯锚点>` (time and location only; never hinted beforehand; checkpoint name/notes omitted). Background State Update handles rollback, retention, and private memory. Disabling Background State Update preserves legacy inline `设立存档点` / `触发回溯` command syntax.

### Optional Chat Completion Preset

The Narrative Model's main prompt and style come from a SillyTavern preset. The repository ships a lightweight **optional Chat Completion preset**, [`presets/yggdrasill.json`](../../presets/yggdrasill.json), enabling only **7 core prompts** by default (5 static prefix prompts—narrator role, factual spoiler guard, player agency, character agency, plain description—plus 2 tail prompts—steady-state anchor and adaptive length). Optional modules (plot guidance, multi-character staging, anti-summary) default off with zero context overhead. Empty placeholders and regexes are absent, English new-chat headers are cleared, adjacent system messages merge, and tail recency items use `user` role for Gemini, Claude, and strict OpenAI-compatible proxies. See [Preset Notes (Chinese)](../../presets/README.md) for switches.

Players using their own community preset may skip `presets/yggdrasill.json`: before Background State Update, dynamic-opening state updates, manual patching, and mention scanning, the adapter performs read-only in-memory sanitization (stripping thinking blocks including orphaned closing tags, `<comment>` notes, action choices, summaries/status blocks, parallel lines, `<details>`, and HTML noise without altering chat text or prose fingerprints). Disable hijack, status bar, time box, and heavy request-rewriting plugins to avoid conflicting with Yggdrasill state tracking. For Gemini/Claude/proxy refusals, select **Semi-strict (no tools)** or **Merge consecutive roles** in SillyTavern's prompt post-processing, and ensure you clicked **Start Session** in the opening panel before sending messages.

### Background State Update Modes

Controlled by global settings:

| Mode | Model Calls | Prose Convention | Status |
|---|---|---|---|
| Default (unsaved settings) | Reuses active SillyTavern model in a separate raw call | Prose only | Background Update enabled, prompt-based JSON |
| Same model | Reuses active SillyTavern model in a separate raw call | Prose only | Implemented |
| Separate model | Uses dedicated endpoint and model (API key stays in SillyTavern settings only) | Prose only | Implemented |
| Disabled | No background call | Inline `<命令>` block at end of reply | Implemented (legacy fallback) |

Changing settings affects only future turns; existing turns replay their stored commands.

## Turn Timing

### Normal Narrative Turn

1. Wait for any in-flight Background State Update or replay queue; verify current chat, swipe, and latest valid prior floor record (missing/mismatched/incompatible records block generation with an explicit reason).
2. Select the Protocol Text variant matching the Background State Update toggle and run routing on the latest valid prior floor state.
3. Inject routed context once under a fixed ID (never including Background State Update JSON Schema).
4. Generate narrative prose.
5. Enqueue the assistant floor index, swipe, SHA-256 prose fingerprint, and task token serially; stale tasks abort without writing.
6. When enabled, send the independent Background Update Call against pre-prose state (every retry starts from the same baseline appending only prior error notes); when disabled, parse inline `<命令>`.
7. Validate update JSON against the active Schema subset, convert deterministically to commands, and run them through the Protocol.
8. Atomically store pre-prose state, final state, replayable commands, failures, written items, ownership, update metadata, and runtime manifest on that floor/swipe before refreshing UI and context.

### Re-Entrancy Guard

While a Background Update Call is running, an active-flag guard prevents pre-generation hooks from re-running routing or re-injecting narrative context. Queued tasks validate task token, chat ID, floor index, swipe, and prose fingerprint so edits, deletes, swipe switches, or chat switches discard stale results cleanly.

### Trigger Matrix

Each logical Background Update task may retry per settings without launching concurrently. Replay executes stored commands only and never calls a model.

| Trigger | Narrative Model | Background Update Task | State & Records |
|---|---|---|---|
| Open unstarted chat | Preset/handwritten: 0; auto/expand: 1 | Preset: 0; dynamic first message: 1 | Frontend previews & seals; preset runs opening commands, dynamic sets location then updates floor 0 |
| Dynamic first message edit / regen / new swipe | Regen/new swipe: 1; edit: 0 | Enabled: 1; disabled: parse inline | Recompute floor 0 from sealed base + location, replay subsequent floors |
| Player sends message | Logs message only | 0 | Player floors never act as baselines |
| New assistant reply | 1 | Enabled: 1; disabled: 0 | Execute from prior baseline, write floor record |
| Switch to existing swipe | 0 | 0 | Replay stored commands for selected swipe and subsequent floors |
| New empty swipe / regenerate | 1 | Enabled: 1; disabled: parse | Preserve old swipe record; build independent record for new swipe |
| Continue generation | 1 | Re-run on **full** combined prose | Invalidate old record first to avoid double-applying first half |
| Edit assistant floor | 0 | Re-run on full edited prose | Recompute floor, replay subsequent floors |
| Edit player floor | 0 | 0 | Replay subsequent floors ignoring any copied player-floor state |
| Delete floor | 0 | 0 | Replay retained floors; auto-unlock read-only/pending-upgrade if chain becomes valid |
| Re-update this floor | 0 | Enabled: 1; disabled: re-parse | Recompute floor, replay subsequent floors; warn without locking on empty tail |
| Reload / switch chat / load saved swipe | 0 | 0 | Validate ownership & manifest, replay (skipping only empty `id > 0` trailing placeholder) |

## Background State Update Rules

### Background Update Request

The transport-agnostic request builder produces system prompt, user prompt, and a JSON Schema subset marking active fields required and forbidding extra keys. Supports **structured output** (`json_schema` parameter when supported by the endpoint) and **prompt-based JSON** (default, tested widely). Rules and facts scale dynamically to card capabilities: preset event sections appear only when preset events exist; `将到的事件` lists up to 15 truly not-yet-reached events; `窗口内暂不可确认事件` lists up to 8 in-window not-applicable events; `近期动态事件` lists up to 8 newest dynamic events; `活跃动态伏笔` lists active threads; `已故或退场角色` filters presence schemas and diffs; `当前持有唯一装备` and custom player equipment appear when present; `存亡` and `体貌变化` sit at the tail of writable fields. When `设定/时间回溯.yaml` is enabled, a `时间回溯` object, rules, and facts are added (prioritizing `触发回溯` over marking a rewind subject `已故` when death/trigger prose occurs).

### Background Update Fields

Required fields use empty strings or empty lists when no change occurs:

| Field | Format |
|---|---|
| `时间` | `{方式, 日期}` (`不变`, `写日期`; adds `事件ID`, `到事件开始`, `越过事件` when preset events exist) |
| `地点` | `{地标, 场景}` (empty or valid location ID + phrase) |
| `在场` | Alive, enabled on-scene group IDs (excluding played group and `玩家`) |
| `发生的事件` (if presets exist) | `{事件ID, 分支ID, 显示标题}` (optional 4–14 char spoiler-free display title) |
| `新情况` | `{事件ID, 摘要, 实际参与者, 结束事件串, 关键词, 变化}` (`实际参与者` excludes `玩家`; `地点` auto-filled deterministically by converter) |
| `动态伏笔` | `{操作, 伏笔ID, 内容, 相关角色, 相关地点, 预计时间, 结果}` |
| `时间回溯` (conditional) | `{操作, 名称, 说明, 摘要, 主体, 保留变化}` (`无`, `设立存档点`, `触发回溯`) |

Missing optional/compat fields (`动态伏笔`, `新情况[].关键词`, `发生的事件[].显示标题`) default empty on validation while strict type/enum/extra-key checks apply whenever supplied. Reference ownership checks run in command conversion, separating "JSON failure" from "conversion error."

### Command Conversion

1. Emit `确认初始化` for first-appearance `显式确认` groups before advancing events.
2. Sort occurred preset events by `触发时间.最早` (tie-break: ID codepoint), advancing time to `最早` only if later than Current Time.
3. Validate target time (monotonic only; reject backward targets).
4. Emit separate `写场景` commands in order: init → event start time & confirm → target time → location → presence. Departing characters retain the **pre-move** landmark in `所在`.
5. Keep explicit scene phrase; if blank and landmark unchanged, preserve old scene; if landmark changed, use new landmark; if landmark blank with new scene and valid current landmark, reuse current landmark.
6. Emit presence `写场景` only on diff from pre-prose state.
7. Convert `新情况` to `动态事件` commands (checking non-empty unique ID, non-empty summary, valid enabled participants excluding `玩家`, active ended arc; allowing empty mutations; deterministically filling `地点` and truncating deduplicated `关键词` to 3).
8. Drop mutations targeting `玩家` as conversion error; Protocol validates all remaining paths/values.
9. Convert `动态伏笔` after `新情况` and before `设立存档点` (validating ID, op, enabled roles, location IDs, calendar due date, active target for update/finish).
10. Handle `时间回溯`: `触发回溯` enforces **single-command isolation** (validating summary and `保留变化`, returning *only* `触发回溯`, skipping all failed-loop writes); `设立存档点` appends at the end.

### Failure Handling

| Stage | Feedback | State Boundary & Retry |
|---|---|---|
| Routing / sealing / record check failed | Block turn generation, display reason | No new record written |
| Narrative call failed | Host error; no valid record | No Background Update run |
| Background Update call failed | "Background update call failed" | Keep pre-prose baseline (`命令: null`), or retain prior best valid partial result |
| JSON parse / schema failed | "JSON failure" + attempt count | Keep baseline or best partial result; append error on retry |
| Conversion / partial Protocol failure | Failure count + debug detail; targeted auto-repair retries | Valid commands commit; rejected items excluded from replayable commands |
| Executor exception | Execution failure | Keep baseline or best partial result |
| All succeeded | Summary line / expanded list | Commit final state and replayable commands |

Anti-regression comparison evaluates written items, scene changes, world variables/plot flags, modified character fields (including `存亡`, `体貌变化`, `装备`, map keys), pending items, dynamic foreshadowing (per-ID field check), and time-rewind state. A retry that drops any previously achieved valid change never overwrites a better prior result. Exhausted retries save the best valid result marked "partial failure." Adapter error codes live in [Check Rules (Chinese)](../参考/检查规则.md#适配层错误码).

## Packing Mechanism

### Card Structure

A packed Character Card combines three parts:

| Part | Contents | Source |
|---|---|---|
| Worldbook | Runtime files under `世界书/` + `yggdrasill.yaml` parameters | Author project |
| Program bundle | **66 program files** (`adapter/manifest.mjs`): Core Engine, adapter, in-memory FS, routing, Background State Update, conversion, floor records, UI scripts, declarative theme engine, and protocol templates | Built and embedded offline |
| Card Manifest & optional theme | Name, description, avatar, First Message, default opening, opening commands, and optional `<project>/外观/` declarative themes (`bundle.themes`, excluded from Worldbook hash) | Author manifest and theme sources |

### Packing Steps

`ygg pack` executes 7 steps:

1. Read and normalize `卡面.yaml` (reject missing required fields or `<命令>` inside First Message).
2. Run static Worldbook checks (abort on errors).
3. Collect normalized Worldbook files and compute Worldbook hash; validate and collect optional `外观/` themes separately.
4. Collect all 66 program files (adapter, Core Engine, templates) and compute the program fingerprint.
5. Generate build manifest, embed Worldbook, `bundle.themes`, defaults, and per-plan opening specs; trial-seal and dry-run opening commands for the top-level default and every `按方案` plan (abort if any fails).
6. Bundle into a single script with fixed script ID and local regex ID.
7. Write Character Card and manifest; verify embedded script, Worldbook hash, `卡ID`, program fingerprint, and zero `/作者资料/` leaks.

### Card Manifest Fields (`卡面.yaml`)

Minimum fields: `卡ID`, `卡版本`, `名称`, `描述`, and `开场白`. Playable builds also require default `开局`; `开场命令` is optional.

| Field | Purpose | Constraint |
|---|---|---|
| `卡ID` | Identifies consecutive versions of the same card | Stable across versions; never tied to display name |
| `卡版本` | Human-readable version label | Does not replace hashes or decide compatibility alone |
| `名称`, `描述` | Card display metadata and narrative description | Omit command syntax or mode-dependent rules; stable notes like "session state is maintained by the system" are fine |
| `开场白` | First Message shown to the player | Prose only; no `<命令>`, JSON Schema, or debug notes |
| `开局` | Default opening time, plan, groups, player, and history choices | Initial values only, not post-sealing state |
| `开场命令` | Commands run after First Message and before first routing | Executed by adapter, never interpreted as prose |
| `可选在场` | Present groups players may disable without breaking opening commands | Unique group IDs excluding `玩家`; disjoint from `必需角色组`; default `[]` |
| `必需角色组` | Mandatory enabled groups for this plan | Unique group IDs excluding `玩家`; disjoint from `可选在场`; default `[]` |
| `按方案` | Per-plan overrides for `开场白`, `开场命令`, `可选在场`, `必需角色组`, `玩家` | Keys must exist in `历史/开局方案/`; unset keys inherit top-level values |

First Messages distinct from the top-level `开场白` (deduplicated in plan order) populate `data.alternate_greetings`.

### Opening Command Adjustment

After sealing succeeds, `写场景` strips the played group from `在场`/`所在` (retaining its `确认初始化`). Groups listed in `可选在场` that the player disabled are silently pruned from `确认初始化` and `写场景`. Unlisted disabled groups pass straight to the Protocol and fail explicitly. `必需角色组` are checked post-dry-run.

### In-Memory Filesystem

Packed files map normalized `/`-separated paths (root `/项目/世界书`, params `/项目/yggdrasill.yaml`) to UTF-8 text without symlinks, `..`, or duplicate normalized paths. Runtime reads strictly through the unified in-memory FS (`readFile`, `readdir`, `join`, `dirname`, `extname`, `resolve`).

### Hash Fingerprints

Both **Worldbook Hash** and **Program Fingerprint** compute SHA-256 over a compact JSON array of `[normalizedPath, contentSha256]` sorted by path codepoint order. Currently the program bundle comprises **66 program files** (Core Engine + adapter + templates). Repeatable `ygg pack --compatible <legacy-fingerprint>` adds verified legacy fingerprints to `兼容程序` without hardcoding old values.

## Host Permissions

### Permission Self-Check

Embedded scripts and local regexes require user approval in SillyTavern. Running scripts self-check host API integrity, script ID/enabled state, and (only when Background State Update is disabled) local regex placement/enabled state—showing a dedicated "insufficient permissions" warning instead of mislabeling saves read-only. If the user never enabled scripts, code cannot run to detect itself.

### Untrusted Input Boundary

All model output is untrusted: no `eval`, no undeclared object keys, no `__proto__`/`constructor`/`prototype` pollution. Requests go strictly through Tavern Helper APIs and user-configured endpoints. API keys never enter cards, floor records, or logs.

## UI Scope

Derived views never write back to Session State or rewrite chat prose.

### Player Panel

- **Session Panel (`本局面板`)**: Spoiler-free view of known time, location, present cast (with `玩家扮演` tag, omitting negative age, showing `已故`/`退场` badges and `体貌变化`), active worldline (multi-worldline cards), active dynamic foreshadowing cards with a zero-LLM local **Finish** button, optional time-rewind status bar with zero-LLM **Set Checkpoint** / **Rewind** buttons and private memory section, split live experiences vs collapsed pre-start history, relevant active arcs (masking raw arc IDs until completed; showing dynamic `显示标题`), and a lazy-loaded read-only **World Tree** tab (strict fog-of-war by default; full-view toggle lives under **Settings → Display** with secondary confirmation).
- **Floor Records (`每楼记录`)**: Supports `bar`, `card`, and `minimal` modes showing turn diffs (including vital status, appearance changes, foreshadowing changes, and rewind summaries skipping foreshadowing diffs on rewind floors), failure counts, and per-floor **Re-update** / **Patch** buttons.
- **Declarative Theme Engine**: 4 built-in themes (`modern`, `classic`, `fantasy`, `cyber`) plus card-specific `<project>/外观/` themes (no JS, no external URLs, scoped CSS). Optional pure-DOM dialogue highlighting skips code/link/button/editable subtrees without altering `chat[i].mes`.
- **Settings**: Independent storage for Background State Update, appearance (global + per-card overrides, up to 64 KB sanitized CSS), and opening presets (per-`卡ID` saved presets + auto-stashed drafts).

### Manual Patch

Clicking **Patch** on any assistant floor opens a modal displaying recorded summaries and failures (hiding raw command YAML and conversion/Protocol details outside debug mode):

- **Submit blank**: Repairs failing items only (no-op if zero failures). Prefers incremental patching from current state replayed against prior baseline; falls back to full re-extraction when commands are empty, scene time/preset events/time rewind must re-order, or incremental returns empty.
- **Submit with a note**: Rewrites from the prior baseline per user guidance (add, edit, or retract entries).
- **Zero-overwrite on failure**: Calls, JSON/Schema failures, residual partial errors, or stale tokens never overwrite existing floor records.

### Debug Information

- **Debug Panel**: Full effective states (including dynamic-event landmarks), candidate/upcoming/not-applicable events seen by Background State Update, floor commands, raw update payloads, conversion errors, Protocol failures, and raw Session State (including optional `动态伏笔` and `时间回溯`).
- **Current Turn Context**: Last actually injected context and routing audit (ephemeral; never stored in Session State).

### Derivative Card Export

**Session → Derivative Export** runs purely in memory on desktop and mobile without overwriting the current card or chat:

- **Mode A (zero-LLM sequel snapshot)**: Freezes effective state into a new opening plan (optional player adoption via `按方案.<planID>.玩家` and dynamic-event promotion).
- **Mode B (AI extraction with auto-repair)**: Extracts new groups, profiles, events/branches, and sequel plan in budgeted chunks with checkbox pruning, local checkpoints, and up to 2 auto-repair rounds on checker failures.
- **Zero-WASM in-place bundle swap**: Swaps embedded Worldbook map, `planOpenings`, and recomputed Worldbook hash while preserving program fingerprint, themes, and PNG `chara`/`ccv3` avatar metadata.

## Opening Frontend

### Six-Step Selection

New chats render an **Open Setup** card below floor 0 rather than auto-opening a modal. Top toolbar saves/loads/deletes named presets per `卡ID` and stashes unsubmitted drafts on cancel (tolerantly skipping deleted/renamed references when loading old presets).

| Selection | Rule |
|---|---|
| Worldline | Multi-worldline cards only; filters opening plans to the selected worldline |
| Preset opening | Supplies default time, location, groups, history choices, First Message, opening commands, optional/mandatory groups |
| Opening time and location | Required when no plan supplies time (calendar-validated); play-existing defaults to post-sealing character location |
| Player | Play existing character (auto-computed baseline preview and overrides, age/unborn note) or custom character (declaration-driven form + folded YAML); shared custom gear/skills and single-skill add/remove |
| First Message | Four modes: `预设精修` (preset), `AI 自动生成` (auto-generate), `提示扩写` (expand from hint), `玩家手写` (handwritten) |
| Advanced options (collapsed) | Character groups (search/filter) and history choices (ordered by `latest`, filtered by time, enablement, and passing prerequisites) |

### Preview Sealing

Every change runs `previewNow()` in memory (sharing the `prepare()` pipeline) without calling models. Preset mode dry-runs opening commands and prunes disabled `可选在场` groups; dynamic modes skip static `开场命令`/`必需角色组` and validate location/hint/text. Failed previews retain the last valid preview and error message with zero variable writes.

### Mandatory Character Dependencies

Character group rows mark mandatory status and dependency reasons from `snapshot().角色组`: preset mode covers plan `必需角色组`, non-optional groups in opening commands, active history-choice core participants, and the played group; dynamic modes cover only active history-choice core participants and the played group.

### First-Floor Cover Generation

Clicking **Start Session** validates synchronously inside the modal: preset mode commits immediately (auto-appending `{设立存档点: {名称: '开局存档点'}}` on time-rewind cards if absent); dynamic modes close the modal immediately, show a pulsing progress card on floor 0, generate via `generate` (falling back to `generateRaw`), run state update, merge initial location + checkpoint if enabled, and commit atomically—rolling back cleanly to the cover card with the stashed draft preserved on any error. Editing, regenerating, or swiping dynamic floor 0 re-runs state update and replays subsequent floors; static `开场命令` floor 0 keeps `开场.重复` protection.

## Floor Records

### Single Source of Truth

Each session stores one authoritative Session State object. Floor snapshots capture committed commands rather than a second state copy; derived views never write back. Different swipes maintain separate records, and invalid records never trigger prose rewrites.

### Record Fields

Every valid assistant floor and active floor 0 stores one object under message variable key `世界树` (player floors ignored):

| Key | Required | Contents |
|---|---|---|
| `记录格式` | Yes | Integer version (currently `1`) |
| `运行清单` | Yes | 7 compatibility fields: `卡ID`, `卡版本`, `程序版本`, `记录格式`, `程序指纹`, `世界书哈希`, `兼容程序` |
| `归属` | Yes | Floor index, character name, swipe index, SHA-256 UTF-8 prose fingerprint |
| `本局` | Yes | Full Session State after committed commands (or baseline / last valid partial commit on failure) |
| `命令` | Yes | Replayable command list, or `null` when no reusable commands exist |
| `失败` | Yes | Failures with stage, code, message, and optional command index/name |
| `已写入` | Yes | Protocol written summaries in execution order |
| `记账` | Yes | `方式`, `应答格式`, `状态`, `尝试次数`, plus optional model, raw payload (debug only), and error summary |

### Ownership Verification

The prose fingerprint is the SHA-256 of the prose UTF-8 bytes. Ownership passes only when floor index, character name, active swipe, and prose fingerprint all match; legacy records lacking ownership fields are never auto-upgraded.

## Replay Rules

### Baseline Lookup

Floor `n` finds the latest valid prior assistant floor or floor 0 matching ownership, format, and manifest; gaps stop automatic computation (never silently skip).

### Prefix Snapshot Cache

Normal strict audits cache verified prefix snapshots in memory keyed by floor index, ownership, 7-field manifest, and serialized `本局`/`命令`/`已写入`, invalidating precisely from any edited/swiped/deleted floor or chat switch / tier B upgrade without weakening validation.

### Recompute Scenarios

- **Switch swipe**: Replay selected swipe and subsequent floors (0 model calls).
- **New empty swipe / regenerate**: Build independent record on completion; keep old swipe.
- **Continue generation**: Invalidate old record and re-run on full combined prose.
- **Edit assistant floor**: Recompute edited floor and replay downstream floors.
- **Edit player floor**: Replay downstream floors ignoring any copied player-floor state.
- **Delete floor**: Replay retained floors from prior baseline.
- **Reload / switch chat**: Validate and replay only (never auto-call models).

Downstream replay failures preserve succeeding commands and pause generation until inspected or re-updated.

### Empty Tail Guard

| Case | Action |
|---|---|
| Trailing `id > 0` floor with `""` prose and no following assistant floor | Exclude placeholder on load/routing; do not lock read-only |
| Clicking Re-update / Patch while generating or with empty tail | Warn only; do not lock |
| `MESSAGE_RECEIVED` with empty trailing prose | Skip Background Update; warn to regenerate or delete |
| Middle empty floor or non-empty mismatched floor | Strictly block generation read-only |

### Delete Recovery

Deleting a corrupted trailing floor (`MESSAGE_DELETED`) re-runs full audit on remaining floors; if the chain becomes valid, read-only lifts automatically.

## Settings Storage

Three fixed SillyTavern global keys share a serialized write queue with read-back verification before closing settings: `世界树·记账` (update mode, format, model params, temperature, max tokens, retries, floor display, independent full-view toggle, debug toggle), `世界树·外观` (global + per-card themes, floor display mode, prose styling, font/line-height sliders, custom CSS), and `世界树·开局预设` (per-`卡ID` presets and stashed drafts).

## Compatible Upgrades

### Compatibility Check

| Condition | Handling |
|---|---|
| All 4 identifiers (`卡ID`, `记录格式`, `程序指纹`, `世界书哈希`) match | Normal load, ownership check, replay |
| Program fingerprint in `兼容程序`; others match | Load with version notice |
| Only `世界书哈希` differs (valid 64-char lowercase hex) | In-memory read-only trial replay → Tier A, B, or C |
| Invalid/missing hash, wrong format, incompatible `卡ID` or program fingerprint | Immediately reject read-only with error code |
| Mixed incompatible versions or legacy unverified records | Strict read-only |

### Tiered Upgrade Policy

- **Tier A (auto-compatible)**: Zero failures, identical `已写入`, identical replayed `本局` (e.g., prose edits or future-only events). Loads automatically with a one-time notice; new turns write the current manifest.
- **Tier B (additive pending upgrade)**: Zero failures, identical `已写入`, and all diffs strictly add default keys inside `开局.角色组`, `世界.剧情标记`, or `时间回溯.当前存档点.世界.剧情标记`. Blocks generation without mutating state until the player confirms **Upgrade Save**, which atomically updates snapshots and manifests.
- **Tier C (breaking conflict)**: Any error, failure, `已写入` diff, or non-whitelisted state diff. Remains strictly read-only with per-floor, per-field conflict details.

### Read-Only Protection

On Tier C conflicts, incompatible formats, legacy records, or mixed versions, the adapter preserves raw floor variables and blocks overwrites, auto-updates, new commands, and silent field drops.

## Implementation Status

Current `adapter/` implementation (66 program files) and `smoke.mjs` regression coverage:

| Capability | Status | Verified Scope | Pending |
|---|---|---|---|
| Narrative vs Background Update, same/separate model, disabled fallback | Verified | Live SillyTavern and mock host; default prompt-based JSON, structured output optional | — |
| Independent update request, retries, Schema validation, conversion, Protocol | Verified | Subset Schema validation; reference mismatches and partial Protocol failures enter targeted auto-repair with anti-regression | — |
| Floor records, ownership, replay, swipes, edits, re-update, manual patch | Verified | Live SillyTavern and isolated runtimes; blank incremental/fallback + guided rewrite with zero-overwrite on failure; empty-tail guard | — |
| Delete propagation, gap blocking, strict reload replay | Verified | Replay from prior trusted baseline; delete-based recovery; strict blocking on middle/mismatched floors | — |
| Verified prefix snapshot cache & incremental replay | Verified | 12-turn replay caches 0 extra layers; tail append replays only new floor; tampering matches uncached error codes | — |
| Global settings, rapid saves, read-back | Verified | Serialized queue + read-back for `世界树·记账`, `世界树·外观`, `世界树·开局预设` | — |
| Declarative theme engine, prose styling, card-specific themes | Verified | 4 built-in themes, 3 floor modes, pure-DOM dialogue highlight, `外观/` → `bundle.themes` (outside Worldbook hash), safety checks | — |
| Embedded script, local regex, in-memory Worldbook, card bundle | Verified | Imported card script, regex, and in-memory file tree | — |
| Manifest split, Worldbook hash, 66-file program fingerprint | Verified | Manifest check, per-plan sealing & opening dry-run, `alternate_greetings` deduplication, `ygg pack --compatible` regression | — |
| Session Panel, read-only World Tree tab, floor records, debug, context | Verified | Fog-of-war data pruning by default; lazy static graph analysis; independent full-view toggle with secondary confirmation | — |
| Opening frontend | Verified | Manual **Open Setup** card, per-card presets & stashed drafts, worldlines, plan/free openings, location defaults, structured custom form, 4 First Message modes + floor 0 cover/re-update, filtered history choices | — |
| Compatible upgrades & legacy saves | Verified | Tier A auto-compat, Tier B additive confirmation upgrade (including checkpoint plot flags), Tier C precise read-only diffs | Cross-major-format save migration out of scope |
| Time-rewind adapter | Verified | Auto initial checkpoint, prose guidance & objective anchor, conditional Schema & death-priority single-command isolation, zero-LLM manual buttons, rewind summaries, fog restore | — |
| Derivative card export & per-plan default player | Verified | Mode A zero-LLM snapshot, Mode B AI extraction + 2-round repair, zero-WASM in-place swap keeping PNG avatar, `按方案.<planID>.玩家` | — |
| Release & install flow | Verified | Local `ygg pack` and GitHub Release Character Card JSON + optional preset distribution | — |

Endpoint-specific `json_schema` compatibility, model parameter tuning, and cross-major-format save migration tools are outside current scope.
