# Reference: Events

This document lists every field and value for events, conditions, mutations, Character Perspectives, event arcs, and openings. See Chapter 3 ("Events") for conceptual explanations.

## Events

Fields in `历史/事件/{事件ID}/事件.txt`. Keys outside this table are forbidden.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `事件ID` | Yes | Equals the directory name | 3 |
| `事件标题` | No | Text; defaults to `事件ID` | 4 |
| `事件概要` | Yes | Text | 4 |
| `主类型` | Yes | One of the main types in event classification | 3 |
| `标签` | Yes | Non-empty, duplicate-free list drawn from event classification tags | 3 |
| `事件结果` | Yes | Non-empty, duplicate-free list drawn from event classification outcomes | 3 |
| `影响范围` | No | Text | 4 |
| `触发时间` | Yes | `{最早, 最晚}` with only these two keys, written per the calendar declaration; non-empty window | 3 |
| `地点` | No | Duplicate-free list of location IDs | 3 |
| `确认策略` | Yes | `自动确认` (auto-confirm), `条件确认` (conditional), or `仅作候选` (candidate-only) | 3 |
| `核心参与者` | Yes | Duplicate-free list of character group IDs; may be empty; must not contain `玩家` | 3 |
| `门槛` | No | Condition (see [Conditions](#conditions)); omitting means always satisfied | 3 |
| `关联事件` | No | Non-empty, duplicate-free list of other event IDs; for author reference only | 3 |
| `叙事条件` | No | Text (Narrative Condition) | 4 |
| `公开信息` | No | Non-empty, duplicate-free list of text | 4 |
| `隐秘信息` | No | Non-empty, duplicate-free list of text | 4 |
| `默认分支` | Yes | One of the branch IDs | 3 |
| `分支` | Yes | Non-empty list of branches; see [Branches](#branches) | 3 |

## Machine Fields

Ten fields stripped when assembling context.

| Fields | Location |
| --- | --- |
| `门槛`, `确认策略`, `默认分支`, `关联事件` | Event |
| `变化` | Branch (branch `门槛` is also stripped) |
| `前置档案`, `生效条件`, `默认`, `适用版本` | Profile entry in `角色组.yaml` |
| `适用分支` | Character Perspective |

## Branches

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `分支ID` | Yes | Text; unique within the event | 3 |
| `门槛` | No | Condition; omitting means always satisfied | 3 |
| `分支条件` | Yes | Text (Narrative Condition) | 4 |
| `分支结果` | Yes | Text | 4 |
| `事件概要` | No | Text; summary specific to this branch | 4 |
| `影响范围` | No | Text; impact scope specific to this branch | 4 |
| `公开信息` | No | Non-empty, duplicate-free list of text | 4 |
| `隐秘信息` | No | Non-empty, duplicate-free list of text | 4 |
| `变化` | No | List of mutations; see [Mutations](#mutations) | 3 |

Whenever an auto-confirm event has any branch with prerequisites (`门槛`), it must include a fallback branch without prerequisites.

The four text fields inside a branch are all optional; omitting them preserves full compatibility with older Worldbooks. When assembling confirmed experiences and pending events, fields declared on the taken branch override the top-level event fields of the same name, falling back to the top level only when undeclared; text from the two places is not concatenated. Candidate events output no branch-specific text: they output only the top-level `事件概要`, `影响范围`, `叙事条件`, and `公开信息`, plus each available branch's `分支ID`, `分支条件`, and `分支结果`.

## Confirmation Policy

| Confirmation Policy | Timeline Sealing | During Roleplay | Sealing-Unevaluable Conditions | Opening Options |
| --- | --- | --- | --- | --- |
| `自动确认` (auto-confirm) | Resolves pre-start history according to prerequisites | May be confirmed by the Narrative Model; becomes pending if its window closes with satisfied prerequisites and a selectable branch | Forbidden | Allowed |
| `条件确认` (conditional) | Resolves pre-start history according to prerequisites | Must be confirmed by the Narrative Model; excluded if unconfirmed when its window closes | Forbidden | Allowed |
| `仅作候选` (candidate-only) | Does not participate | Must be confirmed by the Narrative Model; excluded if unconfirmed when its window closes | Allowed | Forbidden |

## Conditions

A condition is a single-key map whose key is a combinator or condition type. Combinators `all`, `any`, and `none` take a non-empty list of conditions. Condition types take a parameter map with no extra keys. A condition must not be `null`.

| Condition Type | Parameters | Parameter Syntax | True When | Sealing-Evaluable | Dependency |
| --- | --- | --- | --- | --- | --- |
| `角色启用` (group enabled) | `角色组ID` | Existing character group ID | The session enables this character group | Yes | |
| `角色版本` (group variant) | `角色组ID`, `版本ID` | Variant must belong to that group | Enabled and this variant is selected | Yes | |
| `事件确认` (event confirmed) | `事件ID`, optional `分支ID` | Existing event and its branch | Effective State has a record for that event with status `1` (and matching branch when `分支ID` is given) | Yes | |
| `事件串状态` (arc status) | `事件串ID`, `状态` | Status is `未开始`, `进行中`, or `已结束` | The event arc is in that status | Yes | |
| `当前时间` (current time) | `比较`, `值` | `比较` is `小于` or `大于等于`; `值` uses the calendar declaration | `小于` means the time context's end is no later than the value's start; `大于等于` means the time context's start is no earlier than the value's start | Yes | |
| `剧情标记` (plot flag) | `标记ID`, `比较`, `值` | `比较` is `等于` or `不等于`; `值` is in that flag's value domain | The flag's session value satisfies the comparison; a missing flag evaluates to unknown | Yes | |
| `角色状态` (character state) | `角色组ID`, `字段`, `属于` | `字段` is `所在`, `存亡`, or a Layer 2 character field cell with a value domain (maps specify down to key, subfields down to subkey); `属于` is a non-empty, duplicate-free value list (location IDs for `所在`; `存续`/`已故`/`退场` for `存亡`, defaulting to first value `存续`) | The field's value is in `属于` (for `所在`, being at the listed location or any descendant matches); disabled group evaluates to false | Yes | Location library when `字段` is `所在` |
| `同处` (co-location) | `角色组ID` | At least two unique character group IDs | All listed groups share the same location; any disabled group yields false; any unknown location yields unknown | Yes | Location library |
| `角色已出场` (character appeared) | `角色组ID` | Existing character group ID | Treated as present, initialized, or listed as an actual participant in a record with status `1` | Yes | |
| `当前场景` (current scene) | `地标`, `场景` | `地标` is a location ID; `场景` is text | Current location's landmark and scene both match; missing current location yields unknown | No | Location library |
| `在场实力人数` (present power count) | `最低实力`, `最少人数`, optional `排除角色组` | `最低实力` is a rank from the overall-power dimension; `最少人数` is a positive integer; `排除角色组` is a duplicate-free list of character group IDs | Among those treated as present, the count with overall power at or above `最低实力` reaches `最少人数`; if short while someone lacks overall power, yields unknown; missing current location yields unknown | No | Overall-power dimension |
| `世界线` (worldline) | `世界线ID` | Declared worldline ID | Sealed and session `开局.世界线` equals this worldline ID | Yes | At least one worldline |

| Combinator | True | False | Unknown |
| --- | --- | --- | --- |
| `all` | All true | Any false | Otherwise |
| `any` | Any true | All false | Otherwise |
| `none` | All false | Any true | Otherwise |

Before Timeline Sealing, all conditions evaluate to unknown. Unknown evaluates as false for prerequisites (`门槛`) and activation conditions (`生效条件`). An event confirmation nested under an even number of `none` blocks is a positive reference; under an odd number of `none` blocks it is an exclusion.

## Mutations

Each mutation is a map containing `路径` and `操作`. Set `移除` requires a member `值`; map, rank, and equipment `移除` carry no `值`; all other operations require `值`.

| Path | Targets |
| --- | --- |
| `世界.剧情标记.{标记ID}` | Declared plot flag |
| `世界.{字段}` | Layer 2 world field |
| `角色.{角色组ID}.{字段}`, following field structure down to the target cell | Layer 2 character field, ability dimension, equipment, `所在`, `存亡`, `体貌变化` |

| Target | Operation | Value |
| --- | --- | --- |
| Plot flag | `设定` (set) | One of that flag's declared values |
| Single-value enum, reference, or text field, plus `所在` and `存亡` | `设定` (set) | Per field declaration; location ID for `所在`; `存续`/`已故`/`退场` for `存亡` |
| Set (addressed at the set) and `体貌变化` | `新增` (add), `移除` (remove) | Member (non-empty text for `体貌变化`) |
| Map (addressed at the key) | `设定` (set); `新增` (add, writes only if key is absent); `移除` (remove, no `值`) | Per value declaration |
| Bounded integer and integer-valued map keys | `增加` (increment), `减少` (decrement) | Positive integer not exceeding the single-step delta cap; starts from `0` when unset, clamped within bounds |
| Rank dimension | `提升` (promote), `设定` (set), `移除` (remove) | See the [Character Reference](characters.md) |
| Equipment `装备.{装备ID}` | `新增` (add), `设定` (set), `移除` (remove) | See the [Character Reference](characters.md) |

| Restriction | Rule |
| --- | --- |
| Unwritable | `能力移除记录`, `已初始化` |
| Preset events cannot write `玩家` | Paths, map keys, and referenced character group values must not be `玩家`; prerequisites must not reference it either |
| Character group guaranteed enabled | Character groups in paths and map keys must be core participants, or guaranteed enabled by the event prerequisites and this branch's prerequisites |

## Character Perspectives

Fields in `历史/事件/{事件ID}/角色/{角色组ID}.txt`. Keys outside this table are forbidden.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `事件ID` | Yes | Equals the event directory name | 3 |
| `角色组ID` | Yes | Equals the filename; must be an existing character group | 3 |
| `角色概要` | Yes | Text | 4 |
| `角色定位` | Yes | Non-empty, duplicate-free phrase list | 4 |
| `适用分支` | No | Non-empty, duplicate-free list of branch IDs; omitting applies to all branches | 3 |
| `介入条件` | No | Text (Narrative Condition) | 4 |
| `角色知情` | No | Non-empty, duplicate-free list of text | 4 |
| `主观记忆` | No | Non-empty, duplicate-free list of text | 4 |
| `按分支` | No | Branch ID -> non-empty map allowing four optional keys: `角色概要`, `角色定位`, `角色知情`, `主观记忆`, each with the same shape as at top level. Branch ID must exist and lie inside `适用分支` when declared | 3, 4 |
| `事件触发语料` | No | List; see [Trigger Corpus](#trigger-corpus) | 4 |

| When Entering Context | Fields Used |
| --- | --- |
| Confirmed experience or pending event, applicable to the taken branch | `角色概要`, `角色定位`, `角色知情`, `主观记忆`. Branch-specific `角色概要` and `角色定位` override top-level fields; `角色知情` and `主观记忆` merge and append with outer values |
| Candidate event, applicable branches intersect branches with satisfied prerequisites | Top-level `角色定位`, `介入条件`, and `事件触发语料`. All four `按分支` keys are omitted |

## Trigger Corpus

| Subfield | Required | Syntax |
| --- | --- | --- |
| `触发情境` | Yes | Text (Narrative Condition) |
| `候选台词` | Yes | Non-empty, duplicate-free list of text |
| `表达目的` | No | Text |
| `情绪或语气` | No | Text |
| `触发限制` | No | Non-empty, duplicate-free list of text (Narrative Condition) |

## Event Arcs

Fields in `历史/事件串/{事件串ID}.yaml`. Keys outside this table are forbidden.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `概述` | Yes | Text; enters context while the arc is active | 4 |
| `事件` | Yes | Non-empty, duplicate-free list of event IDs; order does not imply chronology; each event belongs to at most one arc | 3 |
| `结局` | Yes | Non-empty list; each item is `{事件ID}` or `{事件ID, 分支ID}`; events must belong to this arc | 3 |

| Arc Status | Condition |
| --- | --- |
| `已结束` (completed) | An ending has a record with status `1` (and matching branch when specified), or a record with status `1` declares this arc ended |
| `进行中` (active) | Not completed, and a start event has a record with status `1` |
| `未开始` (not started) | Otherwise |

Start events are member events whose prerequisites contain no positive reference to any other member of the same arc. Every arc has at least one.

## Worldlines

Fields in `历史/世界线/{世界线ID}.yaml`. Keys outside this table are forbidden. The `历史/世界线/` directory is optional; single-worldline Worldbooks do not need to create it.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `概述` | Yes | Text; shown to the player | 4 |
| `默认` | No | Boolean; at most one worldline in the entire Worldbook may set `true` | 3 |
| `角色组` | No | Map: character group ID -> `{启用, 版本ID}`; both optional; `启用` is boolean and `版本ID` must belong to that group | 3 |

## Opening Options

Fields in `历史/开局选项.yaml`. Keys outside this table are forbidden.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `自由组合` | No | Boolean; defaults to `false` | 3 |
| `选项` | Yes | List; each item contains `事件ID`, `选项`, and optional `问题` | 3 |

| Option Item Key | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `事件ID` | Yes | Existing event, no duplicates, confirmation policy not `仅作候选` | 3 |
| `问题` | No | Text shown to the player; if omitted, the UI falls back to `事件标题` or `事件ID` | 4 |
| `选项` | Yes | Map: branch ID of that event or `未发生` -> concise branch label shown to the player | Key 3, value 4 |

## Opening Plans

Fields in `历史/开局方案/{方案ID}.yaml`. Keys outside this table are forbidden.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `世界线` | Required in multi-worldline Worldbooks; forbidden in single-worldline Worldbooks | Declared worldline ID | 3 |
| `概述` | Yes | Text; shown to the player | 4 |
| `开局时间` | No | Written per the calendar declaration | 3 |
| `开局地点` | No | Location ID from the location library, recommended in the opening UI | 3 |
| `角色组` | No | Map: character group ID -> `{启用, 版本ID}`; both optional; `启用` is boolean and `版本ID` must belong to that group | 3 |
| `历史选择` | No | Map: event ID -> branch ID or `未发生`; may use only events and options declared in opening options. When `开局时间` is specified, the latest trigger end of each selected event must be no later than the start of `开局时间` | 3 |
