# Reference: Protocol

This document lists the session skeleton, effective event states, commands, Timeline Sealing, exclusion checks, and sampling. See Chapter 4 ("Protocol") for conceptual explanations.

Canonical English paths, YAML keys, and command names are shown alongside their legacy Chinese internal equivalents. Existing Chinese projects remain 100% compatible for reading and validation, and can be migrated with `ygg migrate <project-dir> --to-english`.

## Session Skeleton

Layer 1 skeleton is identical across all cards. The "Written By" column identifies what writes each path. Derived values computed on read are not stored in Session State.

| Path (English / Internal) | Syntax | Written By |
| --- | --- | --- |
| `世界.当前时间` | Calendar format (ISO or legacy CJK); may only advance | Sealing, write scene |
| `世界.当前地点` | `{地标: locationID, 场景: text}` | Write scene |
| `世界.剧情标记.{flagID}` (`world.plot_flags.{flagID}`) | One of that flag's declared values | Sealing (opening default), event mutations |
| `世界.{worldField}` (`world.{field}`) | Per declaration | Event mutations |
| `开局.世界线` | Worldline ID (written only for multi-worldline Worldbooks) | Sealing |
| `开局.开局时间` | Calendar format | Sealing |
| `开局.已封卷` | Boolean | Sealing |
| `开局.历史选择` | Map: event ID -> branch ID or `not_occurred` (`未发生`) | Sealing |
| `开局.方案` | Plan ID (optional) | Sealing |
| `开局.角色组.{groupID}` | `{启用: bool, 版本ID}` for all character groups | Sealing |
| `开局.玩家` | Custom mode (`custom` / `自建`) or existing mode (`roleplay` / `扮演`) | Sealing |
| `角色.{groupID}.在场` (`present`) | Boolean | Write scene (automatically set `false` when `life_state` becomes `deceased` or `departed`) |
| `角色.{groupID}.所在` (`location`) | Location ID | Write scene, event mutations |
| `角色.{groupID}.存亡` (`life_state`) | `alive` (`存续`), `deceased` (`已故`), `departed` (`退场`) (optional; omitting equals `alive`) | Event mutations |
| `角色.{groupID}.体貌变化` (`appearance_changes`) | Duplicate-free list of non-empty text (optional; key deleted when cleared) | Event mutations |
| `角色.{groupID}.{dimension}` | See the [Character Reference](characters.md) | Event mutations, initialization, opening customizations |
| `角色.{groupID}.装备.{equipmentID}` (`equipment`) | `{state, position}` (`{状态, 位置}`) | Event mutations, initialization, opening customizations |
| `角色.{groupID}.能力移除记录` | List of relative field paths | Protocol |
| `角色.{groupID}.已初始化` | Boolean | Protocol |
| `角色.{groupID}.{characterField}` | Per declaration | Event mutations |
| `事件.{eventID}` | Event record; see table below | Sealing, commands |
| `待定项` | List of pending items; see table below | Pending item command |
| `动态伏笔` | Optional; 1 to 12 active dynamic foreshadowing entries (omitted by default; key deleted when cleared); see table below | Dynamic foreshadowing command |
| `时间回溯` | Optional; allowed only for cards enabling `settings/time-loop.yaml` (`设定/时间回溯.yaml`); see table below | Set checkpoint and trigger rewind commands |

For custom players, character variables are stored at `角色.玩家` (English alias `character.player`). Character variables are created lazily on first write.

| Event Record Key | Syntax |
| --- | --- |
| `状态` | `1` for confirmed, `2` for excluded; absence means neither confirmed nor excluded |
| `分支` | Branch ID; `完成` for dynamic events, `初始化` for first-appearance initialization |
| `实际时间` | Calendar format |
| `实际参与者` | List of character group IDs |
| `摘要` | Text; required for dynamic events |
| `结束事件串` | Event arc ID; optional for dynamic events |
| `地点` | Non-empty text; optional for dynamic events only (written only when explicitly supplied by the command; the core engine validates structure only to keep replay compatible across Worldbook revisions) |
| `关键词` | 1 to 3 non-empty, duplicate-free text items; optional for dynamic events only (written only when explicitly supplied by the command) |

Exclusion records written during Timeline Sealing contain only `状态`.

| Pending Item Key | Syntax |
| --- | --- |
| `字段路径` | Path following mutation path rules, pointing to a declared field cell; must not be `present` or `location` |
| `候选值` | Non-empty list |
| `事件ID` | Event with status `1` in Session State |
| `说明` | Text |

| Dynamic Foreshadowing Key | Syntax |
| --- | --- |
| `伏笔ID` | Non-empty text complying with Layer 1 ID rules; unique within the active list |
| `内容` | Non-empty text |
| `创建时间` | Calendar format |
| `更新时间` | Calendar format |
| `相关角色` | Optional; non-empty, duplicate-free list of text (in existing-character mode, must not contain `player` / `玩家`; omitted when unset) |
| `相关地点` | Optional; non-empty, duplicate-free list of text (omitted when unset) |
| `预计时间` | Optional; calendar format (omitted when unset) |

| Time Rewind Key | Syntax |
| --- | --- |
| `当前存档点` | Map: `{名称, 说明?, 时间, 地点?, 轮次, 世界, 角色, 事件, 待定项, 动态伏笔?}`. `轮次` is a non-negative integer; snapshot validated by the session validator |
| `累计回溯次数` | Non-negative integer |
| `私密记忆` | List; each item allows only `{轮次, 回溯前时间, 主体, 摘要}` |

See [Worldbook Reference — Time Loop](worldbook.md#time-loop-settingstime-loopyaml) for the full `settings/time-loop.yaml` declaration table (`enabled`, `subjects`, `retained_fields`, `checkpoint_strategy` [`monotonic` | `free_anchor`], and `private_memory_limit` [`count`, `chars`]).

## Layer 2 Fields

All keys in `settings/session-vars.yaml` (legacy `设定/本局变量.yaml`) belong to Layer 2.

| Key (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `vocab` | `词表` | Yes | Map: vocabulary name -> non-empty, duplicate-free value list; first value is default; must include `equipment_state` (`装备状态`) |
| `character` | `角色` | Yes | Map: field name -> field declaration (see the [Worldbook Reference](worldbook.md)); must not collide with Layer 1 skeleton character fields or ability dimensions |
| `world` | `世界` | No | Map: field name -> field declaration; must not collide with Layer 1 skeleton world fields |
| `max_step_delta` | `单次增减上限` | No | Positive integer; defaults to `100` |

Default declarations live in `defaults/settings/session-vars.yaml` (English) and `defaults/设定/本局变量.yaml` (legacy Chinese).

## Effective Event State

Evaluated in order; the first matching rule wins. Prerequisites for candidate and not-applicable checks evaluate against Effective State with time context set to current time.

| Order | State | Condition |
| --- | --- | --- |
| 1 | `已确认` (confirmed) | Session State has a record for this event with status `1` |
| 2 | `已排除` (excluded) | Session State has a record for this event with status `2` |
| 3 | `待登记` (pending) | Present in the pending list |
| 4 | `未到` (not yet reached) | Not yet sealed, or current time is missing |
| 5 | `已排除` (excluded) | Any core participant is disabled |
| 6 | `已排除` (excluded) | Current time's start is no earlier than the latest trigger end |
| 7 | `不适用` (not applicable) | In Effective State, a core participant is `deceased` or `departed` (`已故` or `退场`) |
| 8 | `未到` (not yet reached) | Current time's end is no later than the earliest trigger start |
| 9 | `候选` (candidate) | Event prerequisites hold, and at least one branch's prerequisites hold |
| 10 | `不适用` (not applicable) | Otherwise |

## Commands

Both English command names and legacy Chinese command names are accepted in command envelopes and normalized at the boundary.

| Command (English) | Legacy Alias | Parameters | Required | Preconditions | No-Op When |
| --- | --- | --- | --- | --- | --- |
| `confirm_event` | `确认事件` | `event_id`, `branch_id`, optional `participants` | First two | Sealed; preset event; branch belongs to it; when pending, branch must match; otherwise must be candidate with selected branch's prerequisites satisfied | Session State already has a record for this event |
| `dynamic_event` | `动态事件` | `event_id`, `summary`, `changes`, optional `participants`, `end_arc`, `location`, `keywords` | First three | Sealed; valid `event_id` not colliding with preset events or starting with `first_appearance:` / `初次登场·` | Session State already has a record for this event |
| `confirm_init` | `确认初始化` | `character_group_id` | Yes | Sealed; character group enabled; active profile resolves | Already initialized |
| `write_scene` | `写场景` | `current_time`, `current_location`, `present`, `location` | All optional | Sealed; see table below | |
| `pending_item` | `待定项` | `op`, `path`; adding also requires `candidates`, `event_id`, `note` | See left | Sealed; `op` is `add` or `remove`; `path` follows mutation path rules | |
| `foreshadowing` | `动态伏笔` | `op`, `id`, optional `content`, `characters`, `locations`, `due_time`, `result` | `op`, `id` (adding also requires `content`) | Sealed; `op` is `add`, `update`, or `resolve`; valid ID | |
| `set_checkpoint` | `设立存档点` | `name`, optional `note` | `name` | Sealed and Worldbook enables `settings/time-loop.yaml`; under `monotonic`, current time must not move backward relative to existing checkpoint | |
| `trigger_rollback` | `触发回溯` | `summary`, optional `subject`, `retained_changes` | `summary` | Sealed and Worldbook enables `settings/time-loop.yaml`; valid checkpoint and rewind subject exist; `retained_changes` paths match `retained_fields` | |

| Write Scene Parameter | Syntax | Rules |
| --- | --- | --- |
| `current_time` (`当前时间`) | Calendar format | Start no earlier than the previous start; writing registers newly due pending events |
| `current_location` (`当前地点`) | `{landmark: locationID, scene: text}` | |
| `present` (`在场`) | Map: character group ID -> boolean | Group enabled; played group and `player` cannot be written; setting a `deceased` or `departed` character to `true` raises `协议.场景`; turning from `true` to `false` without specifying `location` stores the landmark from before the write |
| `location` (`所在`) | Map: character group ID -> location ID | Group enabled; cannot write for characters treated as present after the write |

| Command Envelope | Syntax |
| --- | --- |
| Turn commands | List executed sequentially; each item is an independent write |
| Single command | Single-key map: command name -> parameter map; unknown command names or parameters are forbidden |
| Default (Background State Update enabled) | Narrative prose contains no commands; background update JSON is converted by the adapter into the same command list |
| Background State Update disabled | `<命令>` tag at the end of the reply containing a YAML list |
| Turn result | Final Session State, ordered list of committed writes, and list of failures (each recording index, command name, error code, and message) |

## Timeline Sealing

| Input (English / Legacy) | Syntax | Default |
| --- | --- | --- |
| `worldline` (`世界线`) | Worldline ID (multi-worldline Worldbooks only; errors if conflicting with plan) | Inherits plan, else default worldline or first by codepoint |
| `start_time` (`开局时间`) | Calendar format | From plan; required when no plan is supplied |
| `plan` (`方案`) | Plan ID | |
| `character_groups` (`角色组`) | Map: character group ID -> `{enabled, variant_id}`, merged per key as `worldline < plan < input` | Default enablement and default variant |
| `player` (`玩家`) | Custom mode (`custom` / `自建`) or existing mode (`roleplay` / `扮演`) | Custom mode with empty profile |
| `history_choices` (`历史选择`) | Map: pre-start event -> branch ID or `not_occurred` (`未发生`), merged with plan by event ID | |

| Failure | Error Code |
| --- | --- |
| Invalid parameters, missing plan, missing opening time, or non-serializable values in player profile | `封卷.参数` |
| Selected event is not a pre-start event, invalid value, or chosen branch could not be written | `封卷.历史选择` |
| Chronological reversal during history resolution | `封卷.时间顺序冲突` |
| Exclusion check failed | `封卷.配置冲突` |

## Exclusion Check

| Aspect | Detail |
| --- | --- |
| Timing | Before every commit, and as the final step of Timeline Sealing |
| Targets | Preset events already confirmed in Effective State prior to the write plus pending events registered by this write; during sealing, all written preset events |
| Evaluation | Re-evaluates each target's event prerequisites and taken-branch prerequisites against the post-write records; `event_confirmed` evaluates against records respecting polarity; all other conditions evaluate to unknown |
| Failure | Result is false. Raises `协议.排斥冲突` on write and `封卷.配置冲突` on sealing |

## Sampling

Sampling runs only when static checks report zero errors; otherwise emits hint `抽样.未执行`.

| Item | Detail |
| --- | --- |
| Sampled years | For every event's earliest and latest trigger dates, takes that year and the next year, plus the year prior to the earliest year (clamped at `>= 0`), deduplicated and sorted ascending |

| Check | Samples | Opening Times | On Failure |
| --- | --- | --- | --- |
| Profile mutual exclusion | Every variant of every character group (bucketed per worldline on multi-worldline Worldbooks): all state combinations of events referenced in activation conditions | Each sampled year | Conflict errors `抽样.档案冲突`; exceeding 4096 combinations emits hint `抽样.组合过多` and skips that variant |
| Runtime sampling | Default opening with all groups enabled, selecting variant `i` from `1` to the maximum variant count across groups | Each sampled year | Sealing failure errors `抽样.封卷失败`; enabled group profile conflict errors `抽样.档案冲突`; resolution anomaly emits hint `抽样.档案异常` |
| Opening plans | Every plan | Plan's opening time; if omitted, the year after the latest trigger year among selected events, or the last sampled year | `开局.方案封卷失败` |
| Opening options | Every branch of every option (including `not_occurred`), combining the default opening with that single history choice | The year after that event's latest trigger year | History choice failure hints `开局.选项不可选`; other failures error `开局.选项封卷失败` |

## Invalid Worldbook Event Data

If a preset event has an invalid trigger time, reads and writes raise `协议.参数`; if a branch mutation is invalid, they raise `协议.变化`. Messages include the event ID and are not disguised as `封卷.*`. Timeline Sealing and Effective State resolution fail immediately on such events rather than skipping auto-confirm events. Routing candidate enumeration isolates `ProtocolError` per event, recording `事件异常` and the event ID in audit anomalies while processing other events normally.

## Input Limits

| Object | Limit | On Violation |
| --- | --- | --- |
| Session variables | Composed of maps, lists, text, booleans, finite numbers, and `null`; acyclic; sealed states contain only Layer 1 skeleton and declared Layer 2 fields | `协议.参数` |
| Map keys in Session State | Must not be `__proto__`, `constructor`, or `prototype` | `协议.参数` |
| Ability values in Session State | Within the dimension's rank sequence or member domain | `协议.能力取值` |
| Writes | Must already be sealed | `协议.未封卷` |
