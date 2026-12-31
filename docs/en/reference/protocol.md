# Reference: Protocol

This document lists the session skeleton, effective event states, commands, Timeline Sealing, exclusion checks, and sampling. See Chapter 4 ("Protocol") for conceptual explanations.

## Session Skeleton

Layer 1 skeleton is identical across all cards. The "Written By" column identifies what writes each path. Derived values computed on read are not stored in Session State.

| Path | Syntax | Written By |
| --- | --- | --- |
| `世界.当前时间` | Calendar format; may only advance | Sealing, write scene |
| `世界.当前地点` | `{地标: 地点ID, 场景: 文本}` | Write scene |
| `世界.剧情标记.{标记ID}` | One of that flag's declared values | Sealing (opening default), event mutations |
| `世界.{二层世界字段}` | Per declaration | Event mutations |
| `开局.世界线` | Worldline ID (written only for multi-worldline Worldbooks) | Sealing |
| `开局.开局时间` | Calendar format | Sealing |
| `开局.已封卷` | Boolean | Sealing |
| `开局.历史选择` | Map: event ID -> branch ID or `未发生` | Sealing |
| `开局.方案` | Plan ID (optional) | Sealing |
| `开局.角色组.{角色组ID}` | `{启用: 布尔, 版本ID}` for all character groups | Sealing |
| `开局.玩家` | Custom mode: `{模式: 自建, 档案, 初始能力?, 初始装备?, 自定义装备?, 自定义技能?, 额外技能?, 移除技能?}`; existing mode: `{模式: 扮演, 扮演角色组, 自定义装备?, 自定义技能?, 额外技能?, 移除技能?, 能力覆写?, 移除能力?, 额外装备?, 移除装备?}` | Sealing |
| `角色.{角色组ID}.在场` | Boolean | Write scene (automatically set `false` when `存亡` becomes `已故` or `退场`) |
| `角色.{角色组ID}.所在` | Location ID | Write scene, event mutations |
| `角色.{角色组ID}.存亡` | `存续`, `已故`, `退场` (optional; omitting equals `存续`) | Event mutations |
| `角色.{角色组ID}.体貌变化` | Duplicate-free list of non-empty text (optional; key deleted when cleared) | Event mutations |
| `角色.{角色组ID}.{能力维度}` | See the [Character Reference](characters.md) | Event mutations, initialization, opening customizations |
| `角色.{角色组ID}.装备.{装备ID}` | `{状态, 位置}` (`装备ID` is a Worldbook equipment ID, or a session custom equipment name written dynamically or saved at opening) | Event mutations, initialization, opening customizations |
| `角色.{角色组ID}.能力移除记录` | List of relative field paths | Protocol |
| `角色.{角色组ID}.已初始化` | Boolean | Protocol |
| `角色.{角色组ID}.{二层角色字段}` | Per declaration | Event mutations |
| `事件.{事件ID}` | Event record; see table below | Sealing, commands |
| `待定项` | List of pending items; see table below | Pending item command |
| `动态伏笔` | Optional; 1 to 12 active dynamic foreshadowing entries (omitted by default; key deleted when cleared); see table below | Dynamic foreshadowing command |
| `时间回溯` | Optional; allowed only for cards enabling `设定/时间回溯.yaml`; see table below | Set checkpoint and trigger rewind commands |

For custom players, character variables are stored at `角色.玩家`. Character variables are created lazily on first write.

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
| `字段路径` | Path following mutation path rules, pointing to a declared field cell; must not be `在场` or `所在` |
| `候选值` | Non-empty list |
| `事件ID` | Event with status `1` in Session State |
| `说明` | Text |

| Dynamic Foreshadowing Key | Syntax |
| --- | --- |
| `伏笔ID` | Non-empty text complying with Layer 1 ID rules; unique within the active list |
| `内容` | Non-empty text |
| `创建时间` | Calendar format |
| `更新时间` | Calendar format |
| `相关角色` | Optional; non-empty, duplicate-free list of text (in existing-character mode, must not contain `玩家`; core engine validates structure only for replay compatibility across Worldbook revisions; omitted when unset) |
| `相关地点` | Optional; non-empty, duplicate-free list of text (core engine validates structure only; omitted when unset) |
| `预计时间` | Optional; calendar format (omitted when unset) |

| Time Rewind Key | Syntax |
| --- | --- |
| `当前存档点` | Map: `{名称, 说明?, 时间, 地点?, 轮次, 世界, 角色, 事件, 待定项, 动态伏笔?}`. `轮次` is a non-negative integer; `世界`, `角色`, `事件`, `待定项`, and optional `动态伏笔` hold a full state snapshot (excluding `时间回溯` and `开局`), validated by the session validator |
| `累计回溯次数` | Non-negative integer |
| `私密记忆` | List; each item allows only the required keys `{轮次, 回溯前时间, 主体, 摘要}` (`轮次` is a positive integer, `回溯前时间` is a valid calendar date, `主体` and `摘要` are non-empty text) |

## Layer 2 Fields

All keys in `设定/本局变量.yaml` belong to Layer 2.

| Key | Required | Syntax |
| --- | --- | --- |
| `词表` | Yes | Map: vocabulary name -> non-empty, duplicate-free value list; first value is default; must include `装备状态` |
| `角色` | Yes | Map: field name -> field declaration (see the [Worldbook Reference](worldbook.md)); must not collide with Layer 1 skeleton character fields or ability dimensions |
| `世界` | No | Map: field name -> field declaration; must not collide with Layer 1 skeleton world fields |
| `单次增减上限` | No | Positive integer; defaults to `100` |

Contents of the default declaration `defaults/设定/本局变量.yaml`:

| Entry | Declaration |
| --- | --- |
| `词表.关系阶段` | `[陌生, 相识, 友好, 信任, 疏远]` |
| `词表.装备状态` | `[完好, 破损, 报废]` |
| `角色.关系` | Map: character group -> `词表.关系阶段` |
| `角色.好感度` | Map: character group -> integer `[-100, 100]` |
| `角色.身份` | Set of text |
| `角色.职位` | Map: faction -> text (requires a faction library `势力`) |
| `角色.知识` | Set of text |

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
| 7 | `不适用` (not applicable) | In Effective State, a core participant is `已故` or `退场` (reason: `核心参与者已故或退场`) |
| 8 | `未到` (not yet reached) | Current time's end is no later than the earliest trigger start |
| 9 | `候选` (candidate) | Event prerequisites hold, and at least one branch's prerequisites hold |
| 10 | `不适用` (not applicable) | Otherwise |

## Commands

| Command | Parameters | Required | Preconditions | No-Op When |
| --- | --- | --- | --- | --- |
| `确认事件` (confirm event) | `事件ID`, `分支ID`, optional `实际参与者` | First two | Sealed; preset event; branch belongs to it; when pending, branch must match; otherwise must be candidate with selected branch's prerequisites satisfied; all actual participants enabled | Session State already has a record for this event |
| `动态事件` (dynamic event) | `事件ID`, `摘要`, `变化`, optional `实际参与者`, `结束事件串`, `地点`, `关键词` | First three | Sealed; valid `事件ID` not colliding with preset events or starting with `初次登场·`; `变化` is a list (may be empty); `结束事件串` exists and is active; `地点` is non-empty text; `关键词` is 1–3 non-empty, duplicate-free text items | Session State already has a record for this event |
| `确认初始化` (confirm initialization) | `角色组ID` | Yes | Sealed; character group enabled; active profile resolves | Already initialized |
| `写场景` (write scene) | `当前时间`, `当前地点`, `在场`, `所在` | All optional | Sealed; see table below | |
| `待定项` (pending item) | `操作`, `字段路径`; adding also requires `候选值`, `事件ID`, `说明` | See left | Sealed; `操作` is `新增` or `移除`; `字段路径` follows mutation path rules | |
| `动态伏笔` (dynamic foreshadowing) | `操作`, `伏笔ID`, optional `内容`, `相关角色`, `相关地点`, `预计时间`, `结果` | `操作`, `伏笔ID` (adding also requires `内容`) | Sealed; `操作` is `新增`, `更新`, or `完结`; valid `伏笔ID`; adding forbids `结果` and duplicates (when exceeding 12 items, deterministically archives the oldest non-due item); updating forbids `结果`, must match an existing item, and must change at least one field (`[]`/`''` clears the corresponding optional key); completing allows only optional `结果`, must match an existing item, and deletes the list key when emptied | |
| `设立存档点` (set checkpoint) | `名称`, optional `说明` | `名称` | Sealed and Worldbook enables `设定/时间回溯.yaml` (otherwise `协议.参数`); under `单向不可逆前移`, current time's start must be no earlier than the existing checkpoint time's start | |
| `触发回溯` (trigger rewind) | `摘要`, optional `主体`, `保留变化` | `摘要` | Sealed and Worldbook enables `设定/时间回溯.yaml` (otherwise `协议.参数`); a current checkpoint and valid rewind subject exist; all `保留变化` paths match the expanded `跨周目保留字段` whitelist; executes as an isolated rollback transaction without triggering failed-loop pending registration or exclusion checks | |

| Write Scene Parameter | Syntax | Rules |
| --- | --- | --- |
| `当前时间` | Calendar format | Start no earlier than the previous start; writing registers newly due pending events |
| `当前地点` | `{地标: 地点ID, 场景: 文本}` | |
| `在场` | Map: character group ID -> boolean | Group enabled; played group and `玩家` cannot be written; setting a `已故` or `退场` character to `true` raises `协议.场景` (writing `false` is an idempotent no-op); when a never-appeared character turns `true`, explicit confirmation errors while automatic-on-appearance initializes during this commit; turning from `true` to `false` without specifying `所在` stores the landmark from before the write |
| `所在` | Map: character group ID -> location ID | Group enabled; cannot write for characters treated as present after the write |

| Command Envelope | Syntax |
| --- | --- |
| Turn commands | List executed sequentially; each item is an independent write |
| Single command | Single-key map: command name -> parameter map; unknown command names or parameters are forbidden |
| Default (Background State Update enabled) | Narrative prose contains no commands; background update JSON is converted by the adapter into the same command list |
| Background State Update disabled | `<命令>` tag at the end of the reply containing a YAML list |
| Turn result | Final Session State, ordered list of committed writes, and list of failures (each recording index, command name, error code, and message) |

## Timeline Sealing

| Input | Syntax | Default |
| --- | --- | --- |
| `世界线` | Worldline ID (multi-worldline Worldbooks only; errors if conflicting with plan) | Inherits plan, else default worldline or first by codepoint |
| `开局时间` | Calendar format | From plan; required when no plan is supplied |
| `方案` | Plan ID | |
| `角色组` | Map: character group ID -> `{启用, 版本ID}`, merged per key as `worldline < plan < input` | Default enablement and default variant |
| `玩家` | Custom mode: `{模式: 自建, 档案, 初始能力?, 初始装备?, 自定义装备?, 自定义技能?, 额外技能?, 移除技能?}`; existing mode: `{模式: 扮演, 扮演角色组, 自定义装备?, 自定义技能?, 额外技能?, 移除技能?, 能力覆写?, 移除能力?, 额外装备?, 移除装备?}`. Custom mode with `初始能力`/`初始装备`/`自定义装备`, or existing mode with `能力覆写`/`移除能力`/`额外装备`/`移除装备`/`自定义装备`, saves directly during sealing and sets `已初始化: true`; at the end of sealing, any other holders of `唯一: true` equipment held by the player are cleared | Custom mode with empty profile |
| `历史选择` | Map: pre-start event -> branch ID or `未发生`, merged with plan by event ID | |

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
| Evaluation | Re-evaluates each target's event prerequisites and taken-branch prerequisites against the post-write records; `事件确认` evaluates against records respecting polarity; all other conditions evaluate to unknown |
| Failure | Result is false. Raises `协议.排斥冲突` on write and `封卷.配置冲突` on sealing |

## Sampling

Sampling runs only when static checks report zero errors; otherwise emits hint `抽样.未执行`.

| Item | Detail |
| --- | --- |
| Sampled years | For every event's earliest and latest trigger dates, takes that year and the next year, plus the year prior to the earliest year (clamped at `>= 0`), deduplicated and sorted ascending |

| Check | Samples | Opening Times | On Failure |
| --- | --- | --- | --- |
| Profile mutual exclusion | Every variant of every character group (bucketed per worldline on multi-worldline Worldbooks): all state combinations of events referenced in activation conditions (absent, status `2`, status `1` per branch), resolved against a post-sealing state containing only those records without running sealing or registering pending events | Each sampled year | Conflict errors `抽样.档案冲突`; exceeding 4096 combinations emits hint `抽样.组合过多` and skips that variant |
| Runtime sampling | Default opening with all groups enabled, selecting variant `i` from `1` to the maximum variant count across groups (groups with fewer variants use their default variant; covers every worldline on multi-worldline Worldbooks) | Each sampled year | Sealing failure errors `抽样.封卷失败`; enabled group profile conflict errors `抽样.档案冲突`; resolution anomaly emits hint `抽样.档案异常` |
| Opening plans | Every plan | Plan's opening time; if omitted, the year after the latest trigger year among selected events, or the last sampled year if no events are selected | `开局.方案封卷失败` |
| Opening options | Every branch of every option (including `未发生`), combining the default opening with that single history choice (tries every worldline on multi-worldline Worldbooks; hints only if unavailable on all) | The year after that event's latest trigger year | History choice failure hints `开局.选项不可选`; other failures error `开局.选项封卷失败` |

## Invalid Worldbook Event Data

If a preset event has an invalid trigger time, reads and writes raise `协议.参数`; if a branch mutation is invalid, they raise `协议.变化`. Messages include the event ID and are not disguised as `封卷.*`. Timeline Sealing and Effective State resolution fail immediately on such events rather than skipping auto-confirm events. Routing candidate enumeration isolates `ProtocolError` per event, recording `事件异常` and the event ID in audit anomalies while processing other events normally.

## Input Limits

| Object | Limit | On Violation |
| --- | --- | --- |
| Session variables | Composed of maps, lists, text, booleans, finite numbers, and `null`; acyclic; sealed states contain only Layer 1 skeleton and declared Layer 2 fields | `协议.参数` |
| Map keys in Session State | Must not be `__proto__`, `constructor`, or `prototype` | `协议.参数` |
| Ability values in Session State | Within the dimension's rank sequence or member domain | `协议.能力取值` |
| Writes | Must already be sealed | `协议.未封卷` |
