# SillyTavern Adapter

This chapter is the optional extension specification for SillyTavern (hereafter "SillyTavern") compatibility export; it does not participate in daily writing or roleplay in the Yggdrasill client or CLI. The SillyTavern adapter combines a Worldbook, the Yggdrasill Core Engine, and card-front metadata into a SillyTavern Character Card, and maintains per-turn generation, background updates, Protocol writes, and rollback inside SillyTavern. It never alters the source of truth for events, commands, or Session State. Chapters 1–5 explained how the world itself is organized and run; this chapter explains how those rules actually execute inside SillyTavern.

Adapter source code lives in top-level `adapter/` under version control, organized into modules for runtime, background updates and command conversion, floor records, opening frontend, UI views, compatible upgrades, build manifest, and in-memory filesystem. `pack.mjs` handles Character Card packing and compatibility fingerprint calculation (invoked externally through `ygg pack`), and `smoke.mjs` runs end-to-end smoke tests in a mock host.

## Model Roles

### Responsibility Boundaries

The adapter includes two types of model calls plus one deterministic command-conversion step. They remain separated by responsibility and introduce no extra model role portraying the world or characters.

| Component | Input | Output | Forbidden |
|---|---|---|---|
| Narrative Model | Routed context for the turn, SillyTavern chat history, and player input | This turn's prose | Under default background update, reading/writing card program code, generating background update JSON, directly modifying Session State, or reading failures, commands, and raw background update results from floor records |
| Background Update Call | Session background update rules, pre-prose Session State summary, active event arcs, candidates, pending and upcoming events, recent dynamic events (when needed), active dynamic foreshadowing (when needed), locations, writable fields, this turn's player input, and prose to analyze | One background update JSON object | Writing prose, continuing the chat, selecting state unrelated to the prose, or directly modifying Session State |
| Command Conversion | Background update JSON, Worldbook index, Protocol writable fields, and pre-prose Session State | Command list and conversion errors | Calling any model or bypassing the Protocol to execute state changes |

The Narrative Model is responsible solely for narration. When Background State Update is enabled (the default), it sees the routed Protocol text, World Overview, current state, present characters, relevant entries, experiences, candidates, and pending events (plus matching active dynamic foreshadowing as needed); in this mode, Protocol text instructs it to write prose only without commands, and gives light nudges to advance or pay off due dynamic foreshadowing or threads echoing the active scene. It never sees the background update JSON Schema, raw background update text, per-floor failure logs, or debug panels.

The Background Update Call is responsible solely for converting already-written prose into structured changes. It uses an independent raw generation interface—non-chat generation calls such as `generateRaw` exposed by Tavern Helper. Requests consist of explicit system and user prompts, are not appended as chat floors, and do not share implicit prompt state with the narrative turn. It sees pre-prose Session State, current player input, and prose, plus candidate, pending, and upcoming events, location list, and writable fields required to analyze the prose. It never receives narrative injection blocks, never reads other floors from SillyTavern chat history, and never produces narrative prose for players to read. Configuring a separate **Background Model** swaps only the connection and model used by this background update request, adding no third narrative participant.

After background update results convert into commands, the adapter submits them to the Protocol. Commands remain confirm event (`确认事件`), dynamic event (`动态事件`), dynamic foreshadowing (`动态伏笔`), confirm initialization (`确认初始化`), write scene (`写场景`), and pending item (`待定项`)—plus set checkpoint (`设立存档点`) and trigger rewind (`触发回溯`) when the Worldbook enables `settings/time-loop.yaml`. Command semantics, validation order, serial per-turn execution, and failure boundaries continue to follow Chapter 4.

Cards that enable time rewind use pure-prose narrative guidance under `## 时间回溯` in independent background update mode. When an active rewind subject encounters a fatal crisis or trigger condition, the Narrative Model writes the trigger moment and picks up the rolled-back scene from routing's objective `<回溯锚点>`. The anchor supplies only time, location, and fixed usage guidance; prose must not hint at it beforehand, and checkpoint name and note never enter narrative context. Background State Update takes over rollback, retention, and private memory registration. When background update is disabled, Protocol text retains the legacy command syntax for `设立存档点` and `触发回溯`.

### Optional Preset

The Narrative Model's main prompt and writing style come from a SillyTavern preset. The repository's lightweight **optional Chat Completion preset** [`presets/yggdrasill.json`](../../presets/yggdrasill.json) enables **7 core prompts** by default: 5 in the static prefix (narrator role, fact anti-spoiler, player sovereignty, character autonomy, and natural plain description) and 2 in the tail after chat history (tail steady-state anchor and adaptive length). Optional modules default off, including plot guidance (single-select "follow plot closely" or "free exploration"; balanced when both are off), multi-character scene staging, and anti-summary wrap-up. The preset contains zero empty placeholders and zero regexes, disabled items occupy zero context, and prose outputs story only. By default it clears the English new-chat header, merges adjacent consecutive system messages, and assigns the `user` role to tail recency entries after chat history for compatibility with Gemini, Claude, and strict OpenAI-compatible proxies. See [Preset Notes](../../presets/README.md) for all switches and pairings.

Authors or players who already have a favorite SillyTavern preset may keep using it directly and skip this file. With zero configuration by default, before Background State Update, dynamic opening state update, manual patching, and routing mention scanning, the adapter performs pure in-memory read-only sanitization on prose and user input—stripping common community-preset thinking blocks (including orphaned prefill closing tags), off-screen `<comment>` annotation blocks and malformed trailing tags, action options, summary/status/world-log/parallel-line/collapsible blocks, and HTML clutter, and unwrapping prose containers—with non-empty fallback and without modifying raw chat text or floor fingerprints. At the same time, the background update prompt carries a fallback rule instructing it to ignore preset clutter so original preset narration and prompt workflows remain unaffected. When using third-party presets, disabling hijack, status bar, time box, and heavy request-rewriting plugins is still advised to avoid conflicts with Yggdrasill state maintenance. If Gemini, Claude, or custom OpenAI-compatible proxy channels refuse requests or ignore settings, select "Semi-strict (no tools)" or "Merge consecutive roles" under SillyTavern's "API Connections → Prompt Post-Processing"; for newly opened chats, click "Start Session" in the opening panel to seal before sending messages, and inspect injected content with "Current Turn Context." If third-party community presets still trigger proxy refusals or dropped settings, also disable anti-flag, jailbreak-obfuscation, or heavy request-rewriting modules inside them. Presets never define background update calls, never write Worldbooks, and never replace card scripts; the adapter does not read preset contents either. Authors or players may toggle or rewrite them as preferred without affecting Protocol or checker results.

### Background State Update Modes

Background State Update is controlled by global settings. When no settings have been saved, the default behavior is as follows:

| Behavior | Model Call | Prose Convention | Current Status |
|---|---|---|---|
| Default background update, unsaved settings | Uses SillyTavern's current connection and model, sending one separate background update request | Narrative writes prose only | Background update enabled; response format is prompt-based JSON |
| Same model | Uses SillyTavern's current connection and model, sending one separate background update request | Narrative writes prose only | Implemented |
| Separate model | Background update uses a separately configured connection and model; narrative still uses SillyTavern's current model | Narrative writes prose only | Implemented |
| Background update disabled | No separate background update request | Narrative Model writes `<命令>` at end of prose | Implemented, retained as legacy mode |

"Default background update" is the complete behavior when settings are unsaved, not a separate model role. When the user explicitly chooses "same model," it only reuses the current connection and model; after prose completes, one independent background update request is still sent. What is added here is a background update call, not another model role. "Separate model" allows proxy presets and SillyTavern connection settings; API keys live only in SillyTavern's settings storage and never enter floor records, Character Cards, or logs.

Settings changes affect only floors generated afterward. Already-updated floors replay their stored commands and do not reinterpret prose when switching models or disabling background update later. After disabling background update, if a floor's valid record carries commands, it still replays from that record; only when no valid record exists does it parse legacy commands inside that floor's prose.

## Turn Timing

### Normal Narrative Turn

A normal narrative turn executes in this order:

1. Before generation, wait for any running background update and recompute tasks to finish; check current chat, active swipe, and latest usable prior floor record. When a record is missing, ownership fails, or the runtime manifest is incompatible, block generation and display the reason.
2. Select this turn's Protocol text and corresponding routing according to the background update toggle, and call routing using the latest usable prior floor's Session State as baseline. Pending events compute on Effective State per the Protocol.
3. Inject routed context once under a fixed ID. When background update is disabled, use the command-mode Protocol text; when enabled, use the prose-only Protocol text. This turn's injection must not contain the background update JSON Schema.
4. The Narrative Model generates this turn's prose. Prose is what players read and edit, not a command record.
5. After receiving the assistant floor, place floor index, swipe, prose fingerprint, and task token into the serial queue. When the task actually runs, re-verify these values; stale tasks may not write.
6. When background update is enabled, send the independent background update request using pre-prose Session State. Every retry starts from the same baseline, appending only the previous error note without stacking already-executed commands. When disabled, parse `<命令>` at the end of prose instead.
7. Validate background update JSON against fixed fields and enums first, then deterministically convert into commands. Execute commands serially through the Protocol, recording each success, no-op (`未写入`), and failure.
8. Atomically write pre-prose Session State, final Session State, replayable commands, failures, written items, ownership, background update metadata, and runtime manifest into that floor/swipe's record. Refresh current Session State, floor records, and current-turn context only after the write succeeds.

### Re-Entrancy Guard

During a background update, the same turn's routing injection must never trigger again. If the background update call fires SillyTavern's pre-generation event, the adapter checks its "background update in progress" flag and returns immediately—neither altering injections nor waiting on the queue currently running it. During the call, this turn's narrative injection is temporarily removed and is not re-injected when the call ends; the next narrative generation routes afresh from Session State at that moment.

The queue validates task token, chat ID, floor index, swipe, and prose fingerprint together. If the user edits, deletes, switches swipes, or switches chats before the background update finishes, the old task's result is invalidated and cannot overwrite the new prose's record. Narrative generation must wait for the queue to finish before starting; background update requests themselves must never recursively wait on the queue.

### Trigger Matrix

A "background update task" denotes one logical state update, which may retry per settings without launching concurrently. "Replay" in the table executes only commands stored on floors and never calls a model.

| Trigger | Narrative Model | Background Update Task | Session State and Records |
|---|---|---|---|
| Open an unstarted new chat | Preset/handwritten: 0; auto-generate/expand: 1 | Preset: 0; dynamic first message (auto-generate/expand/handwritten): 1 | Frontend previews and seals; preset runs opening commands, dynamic sets initial location then updates and writes floor 0 record |
| Dynamic first-floor edit, regenerate, or new swipe | Regenerate/new swipe: 1; edit: 0 | When enabled, runs background update once on new first-floor prose; when disabled, parses new prose | Recomputes floor 0 from sealed + initial-location baseline and replays subsequent assistant floors; static `开场命令` first floor stays protected by `开场.重复` |
| Player sends message | Logs message only | 0 | Player floors cannot serve as Session State baselines; any variables copied from elsewhere are ignored |
| Generate new assistant reply | 1 | When default or enabled, runs once after prose completes; 0 when disabled | Executes this floor's commands from prior floor baseline and writes floor record |
| Select existing swipe | 0 | 0 | Replays selected swipe's commands, then replays following floors as needed |
| Create empty swipe or regenerate | 1 | After new prose finishes, calls or parses once per setting | Preserves old swipe's record; new swipe gets an independent record |
| Continue generation | SillyTavern sends one continue request | Re-runs one background update task on the **full** prose; parses full prose when disabled | Old prose's command record is invalidated first; recomputes floor from prior baseline |
| Edit assistant floor prose | 0 | When enabled, runs background update once on full new prose; parses when disabled | Recomputes this floor; subsequent assistant floors replay their own commands |
| Edit player floor prose | 0 | 0 | Player floor's Session State does not participate; subsequent assistant floors replay commands |
| Delete floor | 0 | 0 | Replays retained floors from latest usable Session State before deletion; when in read-only or pending-upgrade state, re-audits remaining floors and unlocks automatically if valid |
| Re-update this floor | 0 | When enabled, calls once; when disabled, re-parses prose | Recomputes this floor and replays subsequent floors; warns only without falsely locking read-only if generating or empty trailing placeholder exists |
| Reload chat, switch chat, or switch to saved swipe | 0 | 0 | Validates ownership and runtime manifest, restores or replays records; excludes only trailing `id > 0` empty placeholder assistant floor, stopping on any other gap |

During regeneration, routing excludes the current assistant floor being replaced so the old reply is not treated as prior context. When multiple swipes exist, every calculation uses only the currently selected swipe and never chains another branch's Session State onto this branch. Opening a chat does not automatically backfill updates, preventing loading actions from incurring unexpected model costs or overwriting history.

## Background State Update Rules

### Background Update Request

The background update request exposes a transport-agnostic interface returning at least system prompt, user prompt, and JSON Schema. The Schema marks declared fields for this turn required and forbids extra keys. The adapter may send it in two ways:

- Structured output: send the Schema as the request's structured-output parameter.
- Prompt-based JSON: write the Schema and the "output a single JSON object only" instruction into the system prompt.

Both yield the same JSON shape and the same Protocol validation. Background update generates rules, facts, and Schema from Worldbook and Session State capabilities: preset-event rules and fields are injected only when preset events exist; event-arc rules and fields are injected only when event arcs exist. Empty preset-event fact lists are omitted; when event arcs are declared but none are currently active, an empty list is still provided. Equipment rules and writable fields appear separately for the equipment library, unique-equipment declarations, and session custom equipment, with written values unified as "status/location." Prompt-based JSON is currently tested and verified; whether a specific endpoint supports structured output is not assumed by this chapter. When an endpoint rejects structured output, it must explicitly report an error or switch to prompt-based JSON per settings, never guessing ordinary prose as JSON. Inside background update facts: `将到的事件` (upcoming events) collects only genuinely `未到` (not yet reached) events (first 15 sorted by earliest start ascending) so large numbers of wide-window `不适用` events do not crowd out slots; events already inside their window yet currently `不适用` appear separately under `窗口内暂不可确认事件` (omitted when empty, up to 8) tagged `当前状态: 不可直接确认（门槛未满足 / 核心参与者已故或退场 / 核心参与者正与玩家同行于别处）`; when Session State already records dynamic events, up to 8 newest `近期动态事件` attach in reverse write order (with `事件ID`, `时间`, `摘要`, and `地点` when present; omitted when none), instructing the background update model not to recreate them or reuse old event IDs; when active `动态伏笔` exist, `活跃动态伏笔` attaches as needed (each holding `伏笔ID`, `内容`, and present `相关角色`/`相关地点`/`预计时间`; omitted when none); when characters with `存亡` equal to `已故` or `退场` exist, a compact `已故或退场角色` list attaches, and `schema().在场`, `facts.在场`, and presence diffs all filter out deceased or departed characters; when characters hold Worldbook `unique: true` (legacy `唯一: true`) equipment, `当前持有唯一装备` attaches as needed (rules distinguish Worldbook unique items auto-stripping prior owners vs custom items requiring explicit remove-then-add); when session custom player equipment is declared, its name, description, and current holder list alongside; and the tail of writable fields includes Layer 1 fields `存亡` and `体貌变化`. Only when the Worldbook enables `settings/time-loop.yaml` (`enabled: true`, legacy `启用: true`) do the background update system prompt and facts additionally attach time-rewind rules and the `时间回溯` fact object (current checkpoint, cumulative rewind count, checkpoint policy, active rewind subjects, and expanded cross-loop retained fields), adding required top-level `时间回溯` to the Schema; when disabled, rewind rules, facts, and fields are omitted.

When prose clearly describes an active rewind subject (including a player-played subject) dying or triggering a rewind condition, as long as prose does not explicitly state the rewind mechanism is permanently disabled, the background update model prioritizes `时间回溯.操作: 触发回溯`. Even if the floor stops right at the death or trigger moment before the next scene unfolds, it still handles it as a rewind, avoiding marking the subject `存亡: 已故` and breaking the rewind flow. It writes a failed-loop summary and submits only cross-loop retained changes within the whitelist.

### Background Update Fields

Background update results fill the active Schema, using empty strings or empty lists for required fields without content:

| Field | Format |
|---|---|
| `时间` | `{方式, 日期}`; `方式` is `不变` or `写日期`; adds `事件ID` and allows `到事件开始` and `越过事件` only when preset events exist |
| `地点` | `{地标, 场景}`; landmark is empty or an ID in the location library, scene is a short phrase |
| `在场` | List of alive, enabled Character Group IDs present at the end of prose, excluding the played Character Group and `玩家` |
| `发生的事件` (when preset events exist) | List of `{事件ID, 分支ID, 显示标题}`, taking only candidate, pending, or upcoming events genuinely depicted as occurring in prose; `显示标题` is an optional 4–14 character spoiler-free short title for the scene (summarized solely from prose and player-visible facts; empty string retains preset title) |
| `新情况` | List of `{事件ID, 摘要, 实际参与者, 结束事件串, 关键词, 变化}`; `实际参与者` lists Worldbook enabled Character Group IDs (including the played group, excluding `玩家`); `结束事件串` appears only when event arcs are declared (empty or an active arc ID); `关键词` is 0–3 brief retrieval words; `变化` is a list of `{路径, 操作, 值}` (`地点` is not exposed in the model Schema and is auto-filled deterministically by command conversion) |
| `动态伏笔` | List of `{操作, 伏笔ID, 内容, 相关角色, 相关地点, 预计时间, 结果}`; `操作` is `新增`, `更新`, or `完结`; registers not-yet-resolved major promises, lurking hazards, covert investigations, or timed countdowns; `相关角色` accepts only Worldbook enabled Character Group IDs (excluding `玩家`) |
| `时间回溯` (conditional) | Appears in Schema only when `settings/time-loop.yaml` has `enabled: true` (`启用: true`): `{操作, 名称, 说明, 摘要, 主体, 保留变化}`; `操作` is `无`, `设立存档点`, or `触发回溯` |

Validation uses the Schema subset actually generated by the background update module: types, required fields, extra keys, closed enums, and list shapes. For historical compatibility and cases where prompt-based JSON omits empty arrays or optional fields, validation accepts omitted `动态伏笔`, `新情况[].关键词`, and `发生的事件[].显示标题` as empty values, yet strictly validates types, enums, and extra keys whenever explicitly provided. References to events, branches, and time events are not rejected as closed enums; command conversion checks them against the Worldbook, keeping "JSON failure" distinct from "conversion error." This is not a complete third-party JSON Schema implementation.

### Command Conversion

Command conversion follows this 10-step order:

1. Character Groups appearing for the first time under `显式确认` queue `确认初始化` first; initialization selects the profile from pre-event state before advancing events.
2. Occurred preset events sort by trigger window start (`触发时间.最早`), breaking ties by event ID codepoint order. If an event's window start is later than Current Time, advance Current Time to that start first; if no later than Current Time, do not move time backward—confirm directly. Ending events and `到事件开始` keep their primary keys unchanged.
3. Process target time. Time may only advance; targeting earlier than pre-prose Session State raises a conversion error. Invalid event IDs or dates emit no corresponding `写场景`.
4. Target time, Current Location, and presence each emit separate `写场景` commands in order: `确认初始化` → event start time and `确认事件` → target time → location → presence. Rejection of any single command by the Protocol affects only that command; remaining valid changes still commit. Location change writes before departure; characters previously present who depart this turn explicitly store the pre-move landmark as `所在` so splitting into two commands never loses them into the new location.
5. For location `写场景`, `场景` follows the phrase supplied by the model. When left blank, reuse the old scene only if the landmark is unchanged; if the landmark changed or the old scene is also empty, set `场景` to the new landmark rather than carrying the old landmark's scene over. If the model leaves `地标` blank yet provides a non-empty `场景` phrase differing from the current scene while the current landmark exists in the location library, reuse the current landmark automatically to emit `写场景`, enabling sub-scene switches within the same landmark.
6. Diff presence against pre-prose state and emit `写场景` only when changed.
7. Convert `新情况` into `动态事件` commands in original order: conversion checks that each `事件ID` is non-empty, does not collide with preset events, existing dynamic events, or earlier `新情况` in the same turn (preventing colliding commands from falling into idempotent no-op branches and silently dropping `变化`), that `摘要` is non-empty, that `实际参与者` contains only Worldbook enabled Character Group IDs (excluding `玩家`), and that non-empty `结束事件串` names an active event arc (invalid items record a conversion error and skip). Empty `变化` lists are allowed and no longer dropped. Deterministically auto-fill dynamic-event `地点` from this turn's valid new landmark (falling back to current landmark), and trim, deduplicate, and cap `关键词` at 3 items.
8. When a mutation path uses `玩家` as Character Group ID, conversion logs an error and drops that mutation. Whether other mutation paths are writable, operations and domains, reference targets, and `初次登场·` naming rules are validated item by item during subsequent Protocol execution; rejection of a single dynamic event or mutation records a Protocol execution failure while remaining valid commands still commit.
9. Convert `动态伏笔` in original order (after `新情况` and before `设立存档点`, so same-turn threads record before checkpoint snapshots): strictly validate non-empty `伏笔ID`, legal operation, `相关角色` limited to Worldbook enabled Character Group IDs (excluding `玩家`), `相关地点` hitting the location library, and `预计时间` passing calendar checks; `新增` requires non-empty content and no collision with active threads, `更新` must match an active `伏笔ID` and passes through only non-empty changed fields (empty strings/lists mean unchanged rather than wiping existing fields; all-empty errors), and `完结` must match an active `伏笔ID` with optional `结果`. Single-item failures log conversion errors and skip without affecting remaining valid commands in the turn.
10. When the Worldbook enables time rewind and `时间回溯.操作` is not `无`: on `触发回溯`, enforce **single-command isolation**—validate non-empty `摘要`, convert `保留变化` using the same type rules as `新情况.变化`, emit only the single `触发回溯` command, and return immediately, completely skipping confirmation initialization, confirm event, write scene, dynamic events, and dynamic foreshadowing on the failed loop; on `设立存档点`, append `设立存档点` after normal commands and dynamic foreshadowing (empty name logs a conversion error without affecting earlier valid normal commands).

Command conversion must never depend on guessing "what roughly happened" from natural language. Background update output supplies only the events, branches, times, and changes corresponding to prose; paths and enums are jointly constrained by Schema, Worldbook index, and Protocol.

### Failure Handling

A floor record must write successfully and pass ownership, record format, and runtime manifest checks to serve as a later baseline. When background update, conversion, or part of the commands fail on a floor, the saved Session State may only be the pre-prose baseline or the partial commit actually confirmed by the Protocol, per the table below. Not every command on a floor must succeed for the record to be usable, and failed items may never be treated as executed.

| Stage | Feedback | State Boundary and Retry |
|---|---|---|
| Routing, sealing, or record check failed | Block this turn's generation and display the reason | Write no new record; retry after fixing selection, record, or compatibility |
| Narrative call failed | SillyTavern displays the call error; prose floor has no valid record | Do not run background update; never fabricate empty prose or state changes |
| Background update call failed | Floor displays "Background update call failed" (with error in debug) | Save Session State as pre-prose baseline with commands `null`; retries start from baseline, retaining any earlier valid partial result as best result |
| JSON parse, missing field, or illegal enum | Floor displays "JSON failure" and attempt count | Save Session State as baseline with commands `null`; next attempt appends prior issue, retaining any earlier valid partial result as best result |
| Conversion or partial Protocol rejects individual items | Show failure count (listing item, command, and error code in debug); while retries remain, run targeted auto-repair carrying sanitized prior JSON and failing command payloads | Remaining valid commands execute normally; rejected items do not enter replayable commands; best valid result wins across attempts with anti-regression |
| Executor exception, unable to determine commit boundary | Floor displays execution failure | Keep pre-prose baseline without saving unconfirmable partial results (falling back to earlier valid partial result if one exists) |
| All succeeded | Floor record shows change summary, or one line per settings | Save final Session State and actually executed commands |

When selecting the best valid result across retries, anti-regression compares written items, scene changes (Current Time, Current Location, presence, location), world variables and plot flags, modified character fields (including `存亡`, `体貌变化`, `装备`, and map sub-keys such as relationships—preventing a retry from keeping a dynamic event ID while wiping its `变化`), pending items, dynamic foreshadowing (overall and per-field by `伏笔ID`), and time-rewind state: if a newer round reverts any change that already succeeded earlier back to baseline, it must never overwrite that best result even with fewer failures; it counts as better only when preserving all previously achieved effects while fixing failures or adding new valid changes. When attempts run out with no better result, save the best result and its unresolved failures marked "partial failure," never overwriting it with empty changes labeled "success."

Background update failures are never handed to the Narrative Model to continue writing. When background update is disabled, legacy prose command failures may prompt the Narrative Model to rewrite under the next-turn command feedback rules; when background update is enabled, failures display only in the player UI, where the player can click "Re-update" or "Patch" on that floor. When continuing generation is allowed, subsequent routing uses only committed Session State and never treats failures as successes. See [Check Rules: Adapter Error Codes](reference/checker-rules.md#adapter-error-codes) for the complete error-code table.

## Packing Mechanism

### Card Structure

An official Character Card consists of three parts:

| Part | Contents | Source |
|---|---|---|
| Worldbook | All runtime files under `worldbook/` plus runtime parameters in `yggdrasill.yaml` | Author's Worldbook project |
| Program | Core Engine, adapter, in-memory filesystem, routing injection, background update, command conversion, floor records, UI scripts, declarative theme engine, and protocol text templates | Built and embedded alongside the card, with no external extension or remote runtime dependency |
| Card Manifest and optional appearance | Name, description, avatar, First Message, default opening choices, opening commands, and optional `<project>/appearance/` declarative card-specific themes (written to `bundle.themes`, excluded from Worldbook hash) | Author's Card Manifest and appearance sources |

Packing inputs are a statically passing card project, Card Manifest source file, optional `<project>/appearance/`, Yggdrasill source code, and fixed-version templates. Packing outputs are an import-ready Character Card JSON or PNG plus the build manifest. Worldbook prose is not stored separately as runtime-replaceable external files; once loaded, the in-memory filesystem supplies the file tree matching the build manifest. Author notes do not belong to the runtime Worldbook and are not packed; the appearance directory validates separately and writes to `bundle.themes`, excluded from the Worldbook hash.

### Packing Steps

The packing tool (`ygg pack`) executes these 7 steps in order:

1. Read and normalize the Card Manifest, rejecting manifests missing required fields and First Messages containing `<命令>`.
2. Run static checks on the Worldbook; stop if any errors exist.
3. Collect and normalize Worldbook files and compute Worldbook hash; if `<project>/appearance/` exists, validate and collect card-specific themes against declarative safety rules in parallel (excluded from Worldbook hash).
4. Collect adapter, Core Engine, and templates; determine program version and compute program fingerprint.
5. Generate the build manifest and embed Worldbook files, card-specific themes (`bundle.themes`), Card Manifest defaults, and per-plan opening specs into the program or Tavern Helper data; templates pack with the program. Seal and dry-run opening commands separately for the top-level default opening and every `按方案` plan; reject packing if any plan fails.
6. Bundle the program into a single script with fixed script ID and local regex ID.
7. Write the Character Card and build manifest; succeed only after verifying embedded script, Worldbook hash, `卡ID`, and manifest agree with zero `/author/` leaks.

### Card Manifest Fields

Minimum Card Manifest source fields are `卡ID`, `卡版本`, `名称`, `描述`, and `开场白`. At the schema level `开局` and `开场命令` may be omitted; playable builds require a default `开局` mapping and fail without it. `开场命令` is optional.

| Field | Purpose | Constraint |
|---|---|---|
| `卡ID` | Identifies consecutive versions of the same card | Stable across versions; must not change with display name |
| `卡版本` | Human-readable manual version for authors | Does not replace hashes and never decides compatibility alone |
| `名称`, `描述` | Card-front display and narrative role description | Do not write command syntax, mode-dependent rules, or long-lived instructions conflicting with current responsibility boundaries; stable role descriptions such as "session state is maintained by the system" are fine |
| `开场白` | First paragraph of prose seen by players | Pure prose; must not contain `<命令>`, JSON Schema, or debug notes |
| `开局` | Default opening time, plan, Character Groups, player, and history choices | Initial values only, not mutable post-sealing state |
| `开场命令` | Command list executed after First Message appears and before first routing | Executed by the adapter; never interpreted by the model as prose |
| `可选在场` | Present Character Groups players may turn off in this plan | Deduplicated Character Group ID list; cannot contain `玩家`; disjoint from `必需角色组`; default `[]` |
| `必需角色组` | Character Groups that must stay enabled in this plan | Deduplicated Character Group ID list; cannot contain `玩家`; disjoint from `可选在场`; default `[]` |
| `按方案` | Per-plan overrides keyed by opening plan ID for `开场白`, `开场命令`, `可选在场`, `必需角色组`, and `玩家` | Keys must exist in `history/opening-plans/`; only these five keys allowed; omitted fields inherit top-level values |

First Message and opening parameters are separated. The First Message describes the scene the player enters; it does not seal the session and does not hide commands to set opening time or character variants. Default `开局` seeds the Opening Frontend; final selections seal through the Protocol into Opening Setup, which governs thereafter. `开场命令` executes only when creating a new chat to initialize the first floor's scene and characters; reloads replay the first-floor record directly.

`按方案` overrides only listed fields, inheriting omitted ones from top level (missing top-level lists default to `[]`). Per-plan `开场白` forbids `<命令>` just like top level, and `开场命令` remains a list of single-key command mappings. Cards without `按方案` behave as single-plan cards with `bundle.planOpenings` set to `{}`. Character Card JSON `first_mes` is always the top-level `开场白`; when `按方案` is configured, plan First Messages distinct from top level (deduplicated in Worldbook plan order) populate `data.alternate_greetings` (or `[]` when all match or unconfigured).

### Opening Command Adjustment

Opening commands adjust for the finally sealed player before execution. Once Current Location is written, the played Character Group is automatically treated as present and moves with Current Location, and the Protocol forbids `写场景` from overwriting it; therefore, after sealing succeeds, the adapter deletes the played Character Group from `在场` and `所在` in every `写场景` (omitting keys left empty, and omitting the entire `写场景` if emptied). The played Character Group's `确认初始化` stays so the player's character keeps opening abilities and equipment.

Characters listed in `可选在场` but disabled by the player are likewise silently pruned: `确认初始化` is omitted whole, and `在场`/`所在` delete that key from `写场景` (omitting emptied `写场景`); time, location, and remaining groups stay untouched. Disabled characters not listed in `可选在场` are not pruned; commands go straight to the Protocol and trigger an explicit failure. `必需角色组` are checked uniformly by the adapter after sealing and opening-command dry-run; if any is disabled, opening is rejected. The first-floor record saves actually executed commands and replays them on reload. Malformed commands are not repaired here and are still rejected by Protocol validation.

### In-Memory Filesystem

Packing maps the Worldbook to "normalized path → UTF-8 text." Paths separate on `/`; the runtime Worldbook root is fixed at `/项目/世界书` and runtime parameters sit at `/项目/yggdrasill.yaml`. Paths may not be OS absolute paths and may not contain `..`, empty segments, or duplicate normalized filenames; symlinks are not followed. The packing manifest records each file's hash and length in path codepoint order.

At runtime, a unified in-memory filesystem supplies `readFile`, `readdir`, `join`, `dirname`, `extname`, and `resolve`. Declaration reads, Worldbook loading, runtime parameter reads, checker, and routing must all mount the same in-memory root—never mixing card files with host disk paths. Missing directories, missing files, or path escapes abort loading and display an error.

### Hash Fingerprints

The **Worldbook Hash** (`世界书哈希`) is computed reproducibly as follows: compute each file's content SHA-256, sort `[normalizedPath, contentSha256]` pairs by path codepoint order into an array, serialize as compact JSON without extra whitespace, and take SHA-256 of the UTF-8 bytes. The algorithm is fixed in the build tool and never varies by OS, directory traversal order, or line-ending conversion.

Script, Core Engine, templates, and Worldbook come from the same build. The build tool accepts repeatable `--compatible <oldProgramFingerprint>` to record explicitly verified legacy program fingerprints in the manifest's `兼容程序`; it never reads or backfills hardcoded legacy values. At runtime, code may never download a replacement core, load another card's Worldbook, or accept arbitrary host paths. The Core Engine locks with the card program and cannot upgrade externally; any change to Core Engine, adapter, or templates produces a new **Program Fingerprint** (`程序指纹`). The card manifest records `卡ID`, `卡版本`, `程序版本`, `记录格式`, `程序指纹`, `世界书哈希`, and `兼容程序`. Program Fingerprint uses the exact same sorting and hashing algorithm as Worldbook Hash over normalized paths and content hashes of Core Engine, adapter, and templates; Worldbook Hash covers the runtime Worldbook. Both are required to identify a build.

## Host Permissions

### Permission Self-Check

Both embedded card scripts and local regexes must receive user permission when imported or enabled in SillyTavern. While the script is actually running, the adapter checks host API completeness, the card script's ID, and enabled field; when background update is disabled, it additionally checks the local regex's ID, `placement`, `disabled`, and `character_allowed_regex`. If any check fails, the UI shows a dedicated "insufficient permissions" notice, clears this turn's injection before generation, and blocks generation; it must never mislabel this as a read-only save or try to bypass it by renaming files, embedding a second script, circumventing SillyTavern APIs, or assuming user approval.

If the script never runs at all, card code cannot self-check and must rely on import instructions and the host's own refusal prompt; documentation and cards never claim a script can detect "I am not running." The local regex exists only to hide legacy inline command blocks in prose when background update is disabled. Its match scope, replacement text, and enabled state stay fixed; it may never rewrite raw chat text, inject commands, or access the network. Default background update prose contains no commands and does not rely on that regex, so local regex issues block generation only when background update is disabled.

### Untrusted Input Boundary

All model output is treated as untrusted input. Background update text passes strictly through JSON parsing, Schema validation, Worldbook indexing, and Protocol validation; commands may never use `eval`, write undeclared object keys, or use `__proto__`, `constructor`, or `prototype` to extend host objects. Generation requests use only the model interfaces supplied by Tavern Helper and connections explicitly configured by the user, launching no external runtime. API keys, raw prompts, and model payloads never enter Card Manifests, ordinary floor records, or reports; raw debug values may stay only in optional debug data for the current chat.

## UI Scope

The adapter supplies the following UI capabilities and declarative theme engine; derived views never write back to Session State, and floor records, Session Panel, debug results, appearance styles, and settings notices never enter narrative or background update prompts and never rewrite raw chat text.

### Player Panel

- **Session Panel (`本局面板`)**: In normal mode, shows only time, location, present characters, known acquaintances, session experiences, and relevant active event arcs the player already knows. The pinned player card uniformly carries the `玩家扮演` tag whether playing an existing character or a custom player. Character cards omit negative ages when birth year is later than Current Time (matching routing), show a corresponding title badge when `存亡` is `已故` or `退场` (hiding default `存续`), render `体貌变化` inside the character card item table, and include `已故`/`退场` enabled characters in the "off-scene" list. Multi-worldline cards display the active worldline in the "Now" section (single-worldline cards hide it). When active `动态伏笔` exist, the Experiences tab renders "Unresolved Threads" item cards (with `伏笔ID`, `已到期` badge, content, and related character/location/due-date pills; omitted with zero DOM change when empty, excluded from "Experiences N" and "Characters" tab counts) plus a pure local **Finish** button: clicking makes zero model calls, passes full state and audit guards to append `{动态伏笔: {操作: '完结', 伏笔ID}}` to the latest assistant floor, saves, and refreshes context (safely refusing with zero writes if latest floor failed background update with `命令 === null`, generating, pending opening, or read-only). Only when the Worldbook enables `settings/time-loop.yaml` (`启用: true`) does the panel render a lightweight status bar below the top state card (showing current checkpoint name, time, landmark, and rewind count) with **Set Checkpoint** and **Rewind to Checkpoint** buttons; after secondary confirmation, they purely locally append the corresponding command to the latest assistant floor, deterministically save, and refresh context and the World Tree fog view (zero model calls; precise error and zero writes when policy or state is invalid). When `私密记忆` exists, the Experiences tab also shows a player-visible **Rewind Memory** section (zero DOM change when time rewind is disabled). The panel splits "Experiences" from "Pre-Start History" read-only at the view layer using opening time (`actualTime.end <= openingTime.start`): "Experiences" and top/tab counts include only events confirmed after play began (dynamic events with `地点` auto-annotate `〔landmark〕`), while sealed pre-start history folds separately into a collapsed-by-default "Pre-Start History" section (inside the Experiences tab, never mixed into Characters; play-existing mode tags self-experienced pre-start events with `〔亲历〕`). "Now → Active Event Arcs" renders as "Occurred" listing only relevant arcs containing live-session confirmed events or player/present participants (filtering unrelated absent-NPC pre-start arcs) and hides raw `事件串ID` for unfinished arcs (dynamically deriving a spoiler-free label from the arc's first confirmed event title; `已结束` still reveals the full `事件串ID`; confirmed preset events prefer dynamic `显示标题` across Experiences, Now, and floor records). The top bar also provides a lazy-loaded read-only **World Tree** tab (computing and caching static graph analysis and reference index on first click, offering event tree, node details with local upstream/downstream edges, character codex, and entry codex): dynamic events pass through `地点` and `关键词` and unlock dynamic-event `地点` inside the location codex; default fog mode reveals only live-session confirmed events plus sealed pre-start events involving the played group in play-existing mode (custom mode and other characters' pre-start history stay hidden in fog), confirmed preset events prefer dynamic `显示标题` across cards/details/local edges, unfinished arcs hide raw `事件串ID` across snapshots/filters/search (completed arcs keep formal names), and the data layer strictly prunes unconfirmed events, hidden pre-start history, unappeared characters, future inactive profiles, and unexplored entries (location/entry codex event-unlock checks scan only fog-visible events and dynamic-event locations). No quick-spoiler toggle sits inside the view—only one faint hint line at the bottom. Enabling "Peek Full Fate" under **Settings → Display** with secondary confirmation reveals the full event tree, all stages, full entry libraries, and live Session State overlay (keeping raw event/arc IDs and preset titles alongside `局内显示标题` comparisons), tagging sealed pre-start events with a `前史` badge. Candidates, upcoming, excluded, and debug data appear only in debug mode (or the World Tree tab with full-view explicitly enabled).
- **Floor Records (`每楼记录`)**: Supports three modes—`bar` (compact bar), `card` (scene header card), and `minimal` (slim strip)—displaying the assistant floor's change summary (including character lifecycle and appearance changes like `存亡 存续→已故` and `体貌变化 +...`, non-rewind-floor foreshadowing changes like `新增伏笔「…」`/`更新伏笔「…」`/`完结伏笔「…」`/`自动归档伏笔「…」`, and time-rewind summaries `设立存档点「…」` and `回溯至「…」（第 N 次）`; rewind floors skip foreshadowing diffing so reverted or restored checkpoint threads are never misreported as concluded or added), failure counts, and failure reasons, expanding to readable written items. Floor 0 computes diffs against the sealed pre-start baseline, summarizing only location, presence, and live changes produced by floor 0 itself without misreporting pre-start history. Assistant floors (excluding static `开场命令` floor 0; dynamic floor 0 and subsequent assistant floors when background update is not disabled) offer **Re-update** and **Patch** buttons.
- **Declarative Theme Engine**: Bundles 4 built-in themes (`modern`, `classic`, `fantasy`, `cyber`) plus card-specific declarative themes supplied by `<project>/appearance/` (zero arbitrary JS, zero external links, isolated scopes). Assistant prose may optionally mount a `.ygg-prose-host` typography layer and pure-DOM dialogue highlighting (wrapping only `“…”` / `「…」` / `『…』` in DOM while skipping `<code>`/`<pre>`/`<a>`, `<details>`/`<summary>`/`<button>`/`<select>`/`<option>`/`<svg>`/`<noscript>`/`<iframe>`, and `role="button"`/`contenteditable="true"`/`data-ygg-ignore` subtrees, never rewriting `chat[i].mes`); the adapter resolves the host main document first for script `iframe` compatibility and keeps prose styling active in pending-opening, pending-upgrade, and read-only states too.
- **Re-update**: Each floor's button recomputes only that floor using its new prose and then replays subsequent floors; the top button targets the latest assistant floor. When background update is disabled, it re-parses prose commands instead.
- **Settings**: Background update mode, response format, same-model or separate-model parameters, temperature, max tokens, retries, floor records, independent "Peek Full Fate" toggle (`世界树全貌`, default off, secondary confirmation on enable, reverts cleanly on cancel, uncoupled from debug), debug toggle, and independent appearance settings (theme picker, floor mode, prose polish/dialogue highlight/first-line indent, font-size and line-height sliders, and sanitized custom CSS capped at 64 KB).

### Manual Patch

Clicking **Patch** on any floor opens a modal displaying that floor's recorded summary and failure list (independent of debug mode's `原始结果`). Outside debug mode, raw command YAML is hidden, showing readable explanations only for background update call failures and JSON parse/Schema failures, while conversion or Protocol failures show only failure counts and guidance hints; enabling **Debug** reveals the full floor command YAML and per-item `stage/code·message` failure details:

- **Submit blank**: Repairs only failing items; sends no request and shows an in-place hint if there are zero failures. Prefers incremental patching on current Session State merged with original commands replayed from the prior baseline; falls back to full re-extraction from the prior baseline verifying prior `已写入` items are not lost when original commands are empty, failures involve scene time/preset events/time-rewind (`触发回溯`/`设立存档点`) reordering, or incremental output yields no new commands (non-scene-time conversion errors such as invalid foreshadowing due dates still allow incremental patching).
- **Submit with a one-line note**: Rewrites from the prior baseline following the note, supporting adding, editing, or retracting recorded items.
- **Zero overwrite on failure**: Call failures, JSON/Schema failures, lingering partial failures, or stale tasks never overwrite the original floor record or downstream floors; non-stale errors display in place inside the modal while preserving user input for retry. Once patching succeeds, subsequent floors replay automatically and context refreshes.

### Debug Information

- **Debug Panel**: Shows fuller event states (dynamic events annotated with landmarks), events seen by the Background Update Call (including candidates, upcoming, and non-empty `暂不可确认`), floor commands, raw background update results, conversion errors, Protocol failures, and raw Session State (including optional `动态伏笔` and `时间回溯`).
- **Current Turn Context**: Shows the exact text and routing audit actually injected before the latest narrative generation; not guaranteed to persist after leaving the chat or re-routing, and never saved as Session State fields.

### Derivative Card Export

**Session → Derivative Export** gives players on desktop and mobile the ability to export derivative new cards purely in memory after validation and packing, never overwriting the current Character Card or chat history in place:

- **Mode A (zero-LLM sequel snapshot)**: Makes no model calls, freezing the latest Effective State into a new opening plan (optionally adopting a custom player into a new Character Group with plan-level default player written to `按方案.<planID>.玩家`, and optionally promoting dynamic events into preset events), combined with state handoff commands to produce a ready-to-play derivative card.
- **Mode B (AI extraction and auto-repair)**: Calls the background update connection in character-budgeted chunks to extract new Character Groups, existing character profiles, new events/branches, and sequel plan, supporting checkbox pruning and local checkpoint staging; when built-in Worldbook checking fails, automatically feeds error summaries into up to 2 targeted repair rounds before exporting.
- **Zero-WASM in-place core swap export**: Locates embedded resource literals inside the original card's packed script and swaps the Worldbook file map, `planOpenings` (including `按方案.<planID>.玩家`), and recomputed Worldbook hash in place, preserving `程序指纹` and theme settings; when fetching the original avatar succeeds, rewrites PNG `chara`/`ccv3` metadata to export an avatar-preserving `.png` derivative card, otherwise falling back to `.json`. Offline refinement of external `.jsonl` merged back into local `worldbook/` is handled by the `ygg-canonize` skill.

## Opening Frontend

### Six-Step Selection

New chats no longer pop open the opening modal automatically; instead they render an **Open Setup** guide card below floor 0, and clicking either that card or top-bar **Open** launches the opening panel. The top of the panel provides a per-`卡ID` isolated "Saved Opening Presets" toolbar supporting save/overwrite, load, delete named presets, and reset to defaults; clicking **Cancel** after editing automatically stashes unsubmitted drafts (zero chat-variable writes), reopening restores them automatically, and submitting clears the stash; loading old presets tolerantly skips deleted or renamed worldlines, plans, locations, Character Groups, abilities, skills, or equipment with a hint.

The Opening Frontend organizes selections in the order **Worldline (multi-worldline cards) → Preset Opening → Opening Time and Location → Player → First Message → Advanced Options (collapsed by default: Character Groups and History Choices) → Effective Preview Summary**, producing the sealing inputs and opening plan:

| Selection | Rule |
|---|---|
| Worldline | Shown only on multi-worldline cards; switching worldline filters Preset Opening to plans belonging to that worldline, automatically switching plans outside the new worldline to "No preset (free opening)" |
| Preset opening | Author-preset combination supplying opening time, opening location, Character Groups, history choices, and plan-level First Message, opening commands, optional present, and mandatory groups; switching plans clears old manual time edits and unlocked location overrides, while switching to "No preset" retains the last valid time if no default time exists |
| Opening time and location | Required when no plan supplies time, validated against the card's declared calendar; when a location library exists, play-existing mode defaults to the character's post-sealing `所在` (including updates from pre-start events, falling back to `初始所在`) with manual override allowed, and custom mode allows freely choosing an initial location |
| Player | Play an existing Character Group or create a custom player; both modes support single Worldbook skill add/remove, custom skills, and custom equipment (whose state changes and transfers are tracked by Background State Update), while unique equipment automatically looks up and displays prior owners and enforces session-wide exclusivity. Custom player expands a structured guided form generated automatically from card declarations (basic profile with opening-age conversion, initial abilities, skills, and equipment editor), with collapsed "Advanced: YAML source" synced at the bottom; play-existing dropdown annotates character age or unborn status at the current opening time, showing a non-blocking warning (allowing confirmation) when picking a character born after opening time, while automatically computing that character's active-era baseline (profile, abilities, available skills, held equipment, default location) for direct editing or reset to era default |
| First Message | Four modes: `预设精修` (available when a preset First Message exists), `AI 自动生成` (auto-generate), `提示扩写` (expand from a one-line player hint), and `玩家手写` (handwritten); shows a deviation notice and quick switch when changing time, location, worldline, or clearing preset on top of a preset |
| Advanced options (Character Groups and History Choices) | Collapsed by default. Character Groups support keyword search plus category/pack filtering; History Choices sort strictly by `触发时间.最晚` ascending, displaying only nodes and branches earlier than current opening time with enabled core participants and passing event/branch prerequisites (omitting `问题` falls back to event title or ID); moving time earlier or switching worldline automatically clears invalidated history overrides |

### Preview Sealing

Whenever a selection changes, the frontend merges current selections onto an in-memory copy and calls Protocol sealing without calling Narrative or Background Update models:

- **Preset mode (`预设精修`)**: Resolves First Message and opening commands for the active plan, adapts commands to current Character Group enablement, and dry-runs them; disabling optional present characters silently prunes their init and presence commands, whereas disabling non-optional or plan-mandatory groups immediately errors in preview.
- **Dynamic First Message modes (`AI 自动生成` / `提示扩写` / `玩家手写`)**: Does not run static `开场命令` and does not force static plan `开场命令`/`必需角色组` onto free openings, keeping only the played Character Group and active history-choice core participants as mandatory dependencies; when a location library exists, dry-runs the initial location write and verifies handwritten prose or expansion hint is non-empty.

`previewNow()` and `prepare()` share this pipeline; failed previews retain the last valid preview and error message without writing chat variables.

### Mandatory Character Dependencies

Character Group rows display tags and reasons from `snapshot().角色组`'s `必选` and `依赖原因`. Preset mode covers plan `必需角色组`, non-optional characters inside opening commands, active history-choice core participants, and the played Character Group; dynamic First Message modes cover only active history-choice core participants and the played Character Group. Disabling any mandatory character immediately blocks via top errors, preview state, and submit validation.

### First-Floor Cover Generation

Floor 0 may act as a pure cover placeholder; clicking **Start Session** first runs all local checks synchronously inside the modal (chat unchanged, floor 0 is an assistant cover with matching fingerprint, chat length is 1, sealing preview, mandatory groups, non-empty hint for `提示扩写`, non-empty prose for `玩家手写`, etc.). On local failure, the modal's error box updates in place and the modal stays open with no model call; once passed, execution branches by mode:

- **Preset mode (`预设精修`)**: No model call; executes atomically on the queue inside the modal close callback, syncing floor 0 First Message when needed and writing `记账.方式 = '开场命令'`; only when the Worldbook enables time rewind and opening commands do not yet include `设立存档点`, automatically appends and executes `{设立存档点: {名称: '开局存档点'}}` at the end of opening commands.
- **Dynamic First Message modes (`AI 自动生成` / `提示扩写` / `玩家手写`)**: After local checks pass, stashes the unsubmitted draft, assigns a submit token, switches floor 0 to a progress state, **closes the opening modal immediately**, and then runs sequentially on the background queue: First Message generation (preferring Tavern Helper `generate` with the active preset when provided, masking floor 0's static cover and injecting opening routing context once; falling back to `generateRaw` otherwise; both follow the host's current streaming toggle without mutating global config and reject thinking-only output with no prose; handwritten mode uses player prose directly) followed by opening state update (`runKeeperLoop` when background update enabled, `<命令>` parsing when disabled), merges initial location plus update commands (auto-appending and executing `{设立存档点: {名称: '开局存档点'}}` when time rewind is enabled and no `当前存档点` exists yet), marks `开场生成` or `开场手写`, syncs floor 0 prose, and writes the record atomically—passing strict replay checks.
  - **First-floor progress guard**: While running in the background, floor 0 displays a pulsing progress card ("Generating First Message…", switching to "Updating opening state…" after generation finishes) without showing the "Open Setup" button; pre-generation events (`GENERATION_AFTER_COMMANDS`) intercept premature messages directly before entering the task queue with a wait hint, and top-bar **Open**, **Session**, **Current Turn Context**, and **Re-update** buttons also show an in-progress notice. Switching chats or deleting floors immediately clears progress state, increments and invalidates the submit token, and aborts remaining background update retries; finishing old tasks exit silently without overwriting the new chat's state or draft.
  - **Failure rollback recovery**: On generation failure, empty prose, background update failure, or save failure, clear progress state, leave pending-opening state and the original floor-0 cover intact, write zero variables, and preserve the stashed draft; floor 0 switches back to a failure recovery card displaying the real failure reason and a "Reconfigure Opening" button that reopens the panel and restores the last draft. Once the full commit succeeds, automatically clear the stashed draft and refresh context.
- **Dynamic first-floor refresh**: After opening, editing, regenerating, creating a new swipe, re-updating, or manually patching an `开场生成` or `开场手写` floor 0 re-routes from sealed opening setup plus initial location baseline, re-runs background update, and replays subsequent floors (auto-creating the initial checkpoint if time rewind is enabled and no `当前存档点` exists after recompute); traditional static `开场命令` floor 0 remains protected by `开场.重复`.

If either prose sync or record write fails, roll back in order to the original prose and original variables; edit events emitted by the host when rewriting prose do not invalidate the pending opening task and are not misread as player edits to replay.

## Floor Records

### Single Source of Truth

Each session has exactly one story-state source of truth: that session's Session State object. Floor `本局` fields are snapshots obtained from committed commands; historical snapshots and the current snapshot belong to the same state, not a second world state. Active profile, current abilities, available skills, effective event state, event arc status, player panels, and prompts never write back to floor variables.

Different swipes of the same floor each hold their own record. When a record becomes invalid, SillyTavern preserves the prose, and the adapter must never rewrite prose to repair state.

### Record Fields

Every assistant floor needing Session State and every valid floor 0 writes one record stored under the fixed message-variable key `世界树` for that floor and swipe; player floors never form usable records even if copied variables arrive on them.

| Key | Required | Contents |
|---|---|---|
| `记录格式` | Yes | Integer version; current official format is version 1 (`1`) |
| `运行清单` | Yes | Only seven compatibility-check fields: `卡ID`, `卡版本`, `程序版本`, `记录格式`, `程序指纹`, `世界书哈希`, and `兼容程序`; per-file details remain inside the build manifest |
| `归属` | Yes | Floor index, character, current swipe, and prose fingerprint; mismatch on any item fails ownership |
| `本局` | Yes | Complete Session State after executing this floor's succeeding commands; on failure, the pre-floor baseline or last confirmable commit |
| `命令` | Yes | Replayable command list, or `null` indicating no reusable commands exist |
| `失败` | Yes | Failure list; each item has at least stage, error code, and message, plus command index and name when applicable |
| `已写入` | Yes | Written summaries returned by the Protocol, in execution order |
| `记账` | Yes | `方式`, `应答格式`, `状态`, and `尝试次数`; optional model name, raw result, and error summary |

Each floor's `运行清单` stores only a copy of those seven fields rather than duplicating per-file details for the Worldbook and program; records in older chats carrying a full build manifest still read under the same runtime-manifest rules without requiring migration. First floors and legacy background-update-disabled turns likewise write `开场命令` or `正文` explicitly inside `记账`, never using missing fields to mean "no model used." An empty list `[]` for `命令` means background update succeeded and produced no commands; `null` means call, parse, or commit-boundary failure with no replayable commands. The two must never be conflated. Raw background update results persist only when debug is enabled and must never contain connection API keys. Both `本局` and replayable commands must satisfy the runtime manifest; an object of identical shape alone never proves compatibility.

### Ownership Verification

The prose fingerprint is the SHA-256 of the prose's UTF-8 bytes. Records also store the floor index; ownership passes only when floor index, character, current swipe, and prose fingerprint all match. Legacy records lacking ownership fields cannot be auto-upgraded into the current format.

## Replay Rules

### Baseline Lookup

When computing floor `n`, search downward before `n` for the latest record usable as a baseline. Only assistant floors or valid floor 0 matching ownership, record format, and runtime manifest are accepted. Player floors, ownership-mismatched records, and manifest-mismatched records can never serve as baselines.

If an intermediate assistant floor lacks a record or holds an invalid record, never skip it to reuse an earlier snapshot, because that would silently drop changes that may have occurred on that floor. When the current floor is newly generated, currently re-updating, or a new swipe, that floor itself may temporarily lack a record; all assistant floors before it must still be intact.

On normal load and chat switch, verify records sequentially from floor 0. Each floor replays its commands against the preceding Session State, and the replayed result must match the record's `本局`; mismatched records are marked invalid. On any gap, preserve existing variables, stop automatic computation and generation, and display "Re-update required" or "Save incompatible."

### Prefix Snapshot Cache

During normal strict audits, verified prefix snapshots are cached in memory per instance, read and written only when Worldbook hash matches the current manifest and ownership checks are active. Each audited assistant floor keys on floor index, ownership (floor index, character, swipe, prose fingerprint), the 7-field runtime manifest, and exact serialized `本局`, `命令`, and `已写入`. Comparing layer by layer against the cache, matching prefixes reuse the verified Session State directly, re-sealing or replaying commands only from the first mismatch onward. Editing any historical floor, switching swipes, deleting floors, switching chats, or completing a Tier B upgrade clears or truncates the cache from the affected floor index; cache-key mismatches trigger full replay from the mismatch and emit the exact same error codes as uncached runs. Caching never weakens ownership, replay, or written-summary validation—it only avoids recomputing verified prefixes.

### Recompute Scenarios

Recomputation rules are:

- **Select existing swipe**: Starting from the latest trusted Session State before this floor, replay this swipe's record, then replay commands of subsequent assistant floors. Zero model calls throughout.
- **Create empty swipe or regenerate**: Empty swipes do not participate in Session State; after generation finishes, derive commands from the new prose. Both old swipe prose and record stay preserved.
- **Continue generation**: This floor's prose changed, invalidating the prior record. Using the previous Session State as baseline, re-derive commands over the full combined prose to avoid running updates only on appended text and duplicating the first half's changes.
- **Edit assistant floor**: Re-derive this floor's commands from the prior Session State baseline, then replay subsequent assistant floors' commands.
- **Edit player floor**: Does not change already-committed assistant commands; replay subsequent floors directly, ignoring any Session State records carried on the player floor.
- **Delete floor**: Starting from the latest trusted Session State before the deleted position, replay retained assistant floors' commands. If deletion causes a record gap, stop instead of passing off an old snapshot.
- **Reload or switch chat**: Validate and replay only; never automatically call models to backfill updates. The currently selected swipe defines the active branch.

Each floor's record is computed completely in memory, then committed via a single variable replacement. If commit fails, keep the old variables and display "unsaved" in the UI. While recomputing, the whole floor displays "Updating…" so routing never reads an uncommitted draft.

After editing, switching swipes, or deleting an earlier floor, replayed downstream commands may become invalid under the new Session State. In that case, keep commands that already succeeded per the Protocol, write partial state and failures, and keep processing remaining commands on that floor per the Protocol without automatically calling a model to rewrite it; stop generating onward from that floor until the player inspects or re-updates it. On normal reload, if a replayed result differs from the saved snapshot, never treat the diff as auto-repairable—mark that floor invalid directly.

### Empty Tail Guard

When generating a new reply, SillyTavern may first create a trailing placeholder assistant floor with empty prose and copied variables from the previous floor. The adapter distinguishes placeholder empty floors from genuine corruption using these boundaries:

| Case | Decision and Handling |
|---|---|
| Trailing floor, `id > 0`, `prose === ""`, and no following assistant floor | Load and routing exclude only this placeholder tail floor; do not lock read-only |
| Clicking **Re-update** or **Patch** while generating or when the empty tail floor above exists | Show a warning asking to wait or delete the empty floor; do not trigger read-only block |
| `MESSAGE_RECEIVED` receives an empty-prose tail floor | Do not send a background update request and do not lock read-only; prompt to regenerate or delete |
| Middle empty assistant floor, floor 0, or non-empty tail floor with mismatched ownership variables | Still strictly block generation as a gap or ownership mismatch and enter read-only |

### Delete Recovery

After entering read-only protection or pending-upgrade state due to a corrupted trailing floor, when the player deletes the offending floor in SillyTavern (`MESSAGE_DELETED`), the adapter re-runs full auditing (including ownership, replay, and compatibility checks) on the remaining floors; as soon as the remaining chain is valid, read-only clears automatically and normal injection and continuation resume.

## Settings Storage

Adapter settings live under fixed keys in SillyTavern global variables; they belong to no single session and do not export with Card Manifests:

- `世界树·记账`: stores background update mode, response format, same-model or separate-model parameters, temperature, max tokens, retries, floor records, World Tree full view (default off, independent of debug), and debug toggle.
- `世界树·外观`: independently stores global and per-`卡ID` overrides (`按卡`) for theme choice (`auto` or specific theme ID), floor mode (`auto` / `bar` / `card` / `minimal`), prose polish, dialogue highlighting, first-line indent, font size, line height, and custom CSS—isolated from background update settings.
- `世界树·开局预设`: isolated per `卡ID`, storing named opening presets and auto-stashed drafts on modal cancel, sharing the serialized write queue with `世界树·记账` and never exporting with Card Manifests or single chats.

Settings writes use one serialized queue. Each change merges first with the latest value in the queue before writing to SillyTavern storage; rapid consecutive edits must not overwrite each other. When closing the settings panel, wait for the queue to finish, then read back the just-written key and value from SillyTavern settings storage; close only when read-back matches. On timeout, read failure, or value mismatch, keep the panel open and display an error—never treating an in-memory value as saved.

Settings never enter the Session State single source of truth and never alter historical floors. Switching chats preserves active settings; switching background update mode or appearance never retroactively recomputes old floors.

## Compatible Upgrades

### Compatibility Check

Card-front version numbers are only for human identification; formal compatibility is decided by the runtime manifest. When loading a chat, compare each floor's `卡ID`, `记录格式`, `程序指纹`, and `世界书哈希` against the current build manifest:

| Condition | Handling |
|---|---|
| `卡ID`, `记录格式`, `程序指纹`, and `世界书哈希` all match | Normal load; verify ownership and replay commands |
| `程序指纹` differs, yet old fingerprint appears in current `兼容程序` list, with matching `卡ID`, format, and `世界书哈希` | Load as compatible program; UI displays a notice showing the program version in use |
| All preceding gates pass, yet at least one floor's `世界书哈希` differs | Enter in-memory read-only trial replay grading: Tier A (zero diff) passes directly; Tier B (pure additive) enters pending-upgrade block state; Tier C (breaking conflict) stays strictly read-only showing per-floor precise diffs |
| `世界书哈希` missing or not 64-char lowercase hex, different `记录格式`, or incompatible `卡ID`/`程序指纹` | Skip Worldbook trial replay; immediately reject using [existing error codes](reference/checker-rules.md#adapter-error-codes) and stay strictly read-only |
| Same chat mixes different `卡ID`, `记录格式`, or mutually incompatible programs | Treat the whole session as inconsistent; stop writing and generation |
| Missing runtime manifest, missing ownership, or legacy unverified record | Treat as legacy record; do not guess field meanings and do not auto-backfill writes |

A program upgrade is confirmed compatible only when the build manifest explicitly lists the old program fingerprint. Merely bumping the card version number, keeping identical file paths, or matching JSON shape alone is never sufficient to prove compatibility; `ygg pack` writes `兼容程序` solely via explicit `--compatible <oldProgramFingerprint>` and never reads or backfills hardcoded legacy values.

### Tiered Strategy

When `卡ID`, `记录格式` (`1`), `程序指纹` (current or compatible), 64-char lowercase hex `世界书哈希`, and every floor's ownership are valid, and at least one floor's `世界书哈希` differs from current, the adapter performs read-only in-memory trial replay of all assistant floors from floor 0 using the current Protocol (modifying zero floor variables):

- **Tier A (auto-compatible)**: All assistant floors replay with 0 failures, matching `已写入`, and replayed snapshot identical to saved `本局` (for example, pure-prose edits to character profiles, World Overview edits, or adding not-yet-due future events). Loading passes directly with zero old-floor rewrites, emitting a one-time light notice on load or chat switch; new turns write the current build manifest, and subsequent reloads, edits, swipe switches, delete propagations, re-updates, and manual patches all pass auditing normally.
- **Tier B (pure-additive pending upgrade)**: All assistant floors replay with 0 failures, matching `已写入`, and every diff falls strictly inside the closed additive whitelist—adding default keys only under `开局.角色组`, `世界.剧情标记`, or (when time rewind is enabled) `时间回溯.当前存档点.世界.剧情标记`, with existing keys and every other Session State field (`事件`, `角色`, `待定项`, `时间回溯.累计回溯次数`/`私密记忆`, and all other checkpoint fields) 100% identical. Loading modifies zero floor variables automatically, removes narrative injection and blocks generation, and displays added Character Group/plot flag details, read-only diff details, and an **Upgrade Save** button; after explicit player confirmation, the serial queue re-checks chat and ownership and writes new snapshots plus the current `运行清单` floor by floor (preserving original `命令`, `归属`, `失败`, `已写入`, and `记账`). If any floor fails to write or the chat switches mid-way, abort immediately with an error rather than fabricating success.
- **Tier C (breaking conflict)**: Any floor throws during replay, fails a command, changes `已写入`, or introduces out-of-whitelist additions, deletions, or edits (such as deleting an existing Character Group or plot flag, adding a pre-start past event altering `事件`, or changing existing field values). Stay strictly read-only (zero writes, strip injection, block generation), displaying precise diff details with floor indices and specific field/command reasons in the read-only notice and "Save unavailable (read-only)" panel.

### Read-Only Protection

On Tier C Worldbook conflicts, different record formats, legacy records, or mixed incompatible versions, the adapter must preserve original floor variables and refuse to perform these operations on the chat: force-overwriting recomputation, automatic updates, committing new commands, or silently deleting failing fields; to continue playing, create a new compatible chat or switch to a valid chat.

## Implementation Status

The table below reflects the current `adapter/` implementation and `smoke.mjs` regression coverage:

| Capability | Status | Verified Scope | Pending |
|---|---|---|---|
| Prose vs background update split, same model, separate model, disabled background update | Verified | Live SillyTavern and mock host; default response format is prompt-based JSON, structured output is an optional interface | — |
| Independent background update request, retry hints, Schema validation, command conversion, and Protocol execution | Verified | Fields, required keys, extra keys, closed enums, and shapes validated against active Schema subset; reference mismatches and partial Protocol failures enter auto-repair inner loop maintaining best result with anti-regression | — |
| Floor variables, prose ownership, command replay, swipe, edit, re-update, and manual patch | Verified | Live SillyTavern main paths, mock host, and isolated runtime regression; per-floor Patch supports blank incremental/fallback plus guided rewrite with zero overwrite on failure; guards against accidental locking while generating or with empty tail and handles empty-prose receipt | — |
| Delete propagation, record gap blocking, and strict reload replay | Verified | Replay from trusted baseline before deletion; automatic re-audit self-healing after deleting bad tail floor; middle empty floors, non-empty mismatched tail floors, and incompatible manifests still strictly block generation | — |
| Verified prefix snapshot cache and incremental replay | Verified | 12-floor long-chat repeat audit adds 0 extra layers, append replays only new tail floor; tampering with `本局`/`命令`/`已写入`/prose matches uncached error codes; chat switch, edit, swipe, delete, and Tier B upgrade invalidate precisely | — |
| Global settings, rapid consecutive saves, and save-before-close | Verified | `世界树·记账`, `世界树·外观` (with per-card overrides), and `世界树·开局预设` independent fixed keys, serialized save queue, and read-back | — |
| Declarative theme engine, prose styling, and card-specific appearance | Verified | 4 built-in themes (`modern`/`classic`/`fantasy`/`cyber`), 3 floor modes (`bar`/`card`/`minimal`), pure-DOM dialogue highlight, `<project>/appearance/` packed into `bundle.themes` (excluded from Worldbook hash), and safety checks | — |
| Embedded script, local regex, in-memory Worldbook, and card bundle | Verified | Imported card script, regex, and in-memory file tree | — |
| Card Manifest split, build manifest, Worldbook hash, and program fingerprint | Verified | Manifest validation, per-plan sealing and opening command dry-run, `alternate_greetings` deduplication, manifest read-back, and card script/local regex ID check; `ygg pack --compatible <oldProgramFingerprint>` explicitly lists compatible programs and passes `smoke.mjs` regression | — |
| Session Panel, read-only World Tree tab, floor records, debug, current-turn context | Verified | Non-debug isolation boundaries and World Tree fog anti-spoiler lines enforced across all panels, patch modal, and hints: "Session → World Tree" lazy-loads and caches static graph analysis, default fog mode strictly prunes unconfirmed events/unappeared characters/future stages/unexplored entries in data layer, and "Settings → Peek Full Fate" reveals full view and live state overlay after secondary confirmation | — |
| Opening frontend | Verified | Floor 0 "Open Setup" manual trigger card, per-card saved opening presets and cancel-stashed drafts, worldline layering, worldline-scoped preset openings and free openings, opening-location derivation and override, structured custom form (with initial abilities/equipment/available skills preview and folded YAML), 4 First Message modes (preset/auto-generate/expand/handwritten) with floor 0 cover/refresh and dynamic floor 0 re-update/patch, real time/prerequisite filtering on history choices, and collapsed advanced section | — |
| Card upgrades and legacy saves | Verified | Tier A auto-compat and mixed-hash continuation, Tier B pure-additive pending upgrade (including `时间回溯.当前存档点.世界.剧情标记` whitelist) and confirmed upgrade transaction, Tier C precise diff read-only; incompatible record formats or legacy unverified records stay strictly read-only | Cross-major-format save migration is outside current version scope |
| Time-rewind SillyTavern adapter | Verified | Auto-saved initial checkpoint on floor 0 for enabled cards (preset/dynamic/re-update/patch), pure-prose rewind guidance and objective anchor, conditional Schema/rules and death-prioritized trigger rewind with single-command isolation, Session Panel checkpoint bar and pure-local zero-LLM manual buttons, per-floor rewind summaries, fog-view restoration, and zero intrusion on disabled cards | — |
| In-card derivative export and plan-level default player | Verified | Desktop/mobile "Session → Derivative Export": Mode A zero-LLM sequel snapshot, Mode B AI extraction export and auto-repair loop (with checkbox pruning and checkpoint staging), zero-WASM in-place core swap preserving avatar `.png`/`.json` export, and `按方案.<planID>.玩家` plan-level default player overrides | — |
| Official release and install flow | Verified | Local `ygg pack` bundling plus GitHub Release Character Card JSON and optional SillyTavern preset distribution flow | — |

Endpoint-specific `json_schema` structured-output compatibility, model parameter tuning, and cross-major-format legacy save migration tools are outside current implementation scope.
