# Reference: Events

This document lists every field and value for events, conditions, mutations, Character Perspectives, event arcs, and openings. See Chapter 3 ("Events") for conceptual explanations.

Canonical English paths and YAML keys are shown first alongside their legacy Chinese compatibility aliases. Existing Chinese projects remain fully readable and can be migrated with `ygg migrate <project-dir> --to-english`.

## Events

Fields in `history/events/{eventID}/event.txt` (legacy `历史/事件/{事件ID}/事件.txt`). Keys outside this table are forbidden.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `event_id` | `事件ID` | Yes | Equals the directory name | 3 |
| `title` | `事件标题` | No | Text; defaults to `event_id` | 4 |
| `summary` | `事件概要` | Yes | Text | 4 |
| `main_type` | `主类型` | Yes | One of `main_types` in `settings/event-types.yaml` | 3 |
| `tags` | `标签` | Yes | Non-empty, duplicate-free list drawn from `tags` | 3 |
| `outcomes` | `事件结果` | Yes | Non-empty, duplicate-free list drawn from `outcomes` | 3 |
| `scope` | `影响范围` | No | Text | 4 |
| `trigger_time` | `触发时间` | Yes | `{earliest, latest}` (legacy `{最早, 最晚}`) with only these two keys, written per `settings/calendar.yaml`; non-empty window | 3 |
| `location` | `地点` | No | Duplicate-free list of location IDs | 3 |
| `confirmation_policy` | `确认策略` | Yes | `auto` (`自动确认`), `conditional` (`条件确认`), or `candidate_only` (`仅作候选`) | 3 |
| `core_participants` | `核心参与者` | Yes | Duplicate-free list of character group IDs; may be empty; must not contain `player` (`玩家`) | 3 |
| `prerequisites` | `门槛` | No | Condition (see [Conditions](#conditions)); omitting means always satisfied | 3 |
| `related_events` | `关联事件` | No | Non-empty, duplicate-free list of other event IDs; for author reference only | 3 |
| `narrative_conditions` | `叙事条件` | No | Text (Narrative Condition) | 4 |
| `public_info` | `公开信息` | No | Non-empty, duplicate-free list of text | 4 |
| `secret_info` | `隐秘信息` | No | Non-empty, duplicate-free list of text | 4 |
| `default_branch` | `默认分支` | Yes | One of the branch IDs | 3 |
| `branches` | `分支` | Yes | Non-empty list of branches; see [Branches](#branches) | 3 |

## Machine Fields

Ten fields stripped when assembling context.

| Fields (English / Legacy) | Location |
| --- | --- |
| `prerequisites`, `confirmation_policy`, `default_branch`, `related_events` | `event.txt` |
| `changes` (`变化`; branch `prerequisites` is also stripped) | Branch |
| `parent_profile`, `condition`, `default`, `variants` | Profile entry in `group.yaml` |
| `applies_to_branches` (`适用分支`) | Character Perspective |

## Branches

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `branch_id` | `分支ID` | Yes | Text; unique within the event | 3 |
| `prerequisites` | `门槛` | No | Condition; omitting means always satisfied | 3 |
| `branch_conditions` | `分支条件` | Yes | Text (Narrative Condition) | 4 |
| `branch_outcomes` | `分支结果` | Yes | Text | 4 |
| `summary` | `事件概要` | No | Text; summary specific to this branch | 4 |
| `scope` | `影响范围` | No | Text; impact scope specific to this branch | 4 |
| `public_info` | `公开信息` | No | Non-empty, duplicate-free list of text | 4 |
| `secret_info` | `隐秘信息` | No | Non-empty, duplicate-free list of text | 4 |
| `changes` | `变化` | No | List of mutations; see [Mutations](#mutations) | 3 |

Whenever an `auto` event has any branch with prerequisites, it must include a fallback branch without prerequisites.

The four text fields inside a branch are all optional; omitting them preserves full compatibility with older Worldbooks. When assembling confirmed experiences and pending events, fields declared on the taken branch override the top-level event fields of the same name, falling back to the top level only when undeclared; text from the two places is not concatenated. Candidate events output no branch-specific text: they output only the top-level `summary`, `scope`, `narrative_conditions`, and `public_info`, plus each available branch's `branch_id`, `branch_conditions`, and `branch_outcomes`.

## Confirmation Policy

| Confirmation Policy (English) | Legacy Alias | Timeline Sealing | During Roleplay | Sealing-Unevaluable Conditions | Opening Options |
| --- | --- | --- | --- | --- | --- |
| `auto` | `自动确认` | Resolves pre-start history according to prerequisites | May be confirmed by the Narrative Model; becomes pending if its window closes with satisfied prerequisites and a selectable branch | Forbidden | Allowed |
| `conditional` | `条件确认` | Resolves pre-start history according to prerequisites | Must be confirmed by the Narrative Model; excluded if unconfirmed when its window closes | Forbidden | Allowed |
| `candidate_only` | `仅作候选` | Does not participate | Must be confirmed by the Narrative Model; excluded if unconfirmed when its window closes | Allowed | Forbidden |

## Conditions

A condition is a single-key map whose key is a combinator or condition type. Combinators `all`, `any`, and `none` take a non-empty list of conditions. Condition types take a parameter map with no extra keys. A condition must not be `null`.

| Condition Type (English) | Legacy Alias | Parameters (English) | True When | Sealing-Evaluable | Dependency |
| --- | --- | --- | --- | --- | --- |
| `character_enabled` | `角色启用` | `character_group_id` | The session enables this character group | Yes | |
| `character_variant` | `角色版本` | `character_group_id`, `variant_id` | Enabled and this variant is selected | Yes | |
| `event_confirmed` | `事件确认` | `event_id`, optional `branch_id` | Effective State has a record for that event with status `1` (and matching branch when `branch_id` is given) | Yes | |
| `arc_state` | `事件串状态` | `arc_id`, `state` (`not_started` / `in_progress` / `ended`) | The event arc is in that status | Yes | |
| `current_time` | `当前时间` | `op` (`lt` / `gte`), `time` (calendar date) | `lt` means time context's end <= value's start; `gte` means start >= value's start | Yes | |
| `plot_flag` | `剧情标记` | `flag`, `op` (`eq` / `ne`), `value` | The flag's session value satisfies the comparison; a missing flag evaluates to unknown | Yes | |
| `character_state` | `角色状态` | `character_group_id`, `path`, `value` (or list) | `path` is `location`, `life_state` (`alive` / `deceased` / `departed`), or a Layer 2 character field with a value domain; disabled group evaluates to false | Yes | Location library when `path` is `location` |
| `co_located` | `同处` | `others` (or group IDs) | All listed groups share the same location; any disabled group yields false; any unknown location yields unknown | Yes | Location library |
| `character_appeared` | `角色已出场` | `character_group_id` | Treated as present, initialized, or listed as an actual participant in a record with status `1` | Yes | |
| `current_scene` | `当前场景` | `location`, `scene` | Current location's landmark and scene both match; missing current location yields unknown | No | Location library |
| `present_power_count` | `在场实力人数` | `rank`, `min_count`, optional `exclude_groups` | Among those treated as present, the count with overall power >= `rank` reaches `min_count` | No | Overall-power dimension |
| `worldline` | `世界线` | `worldline_id` | Sealed and session opening worldline equals `worldline_id` | Yes | At least one worldline |

| Combinator | True | False | Unknown |
| --- | --- | --- | --- |
| `all` | All true | Any false | Otherwise |
| `any` | Any true | All false | Otherwise |
| `none` | All false | Any true | Otherwise |

Before Timeline Sealing, all conditions evaluate to unknown. Unknown evaluates as false for prerequisites and activation conditions. An event confirmation nested under an even number of `none` blocks is a positive reference; under an odd number of `none` blocks it is an exclusion.

## Mutations

Each mutation is a map containing `path` (`路径`) and `op` (`操作`). Set `remove` requires a member `value` (`值`); map, rank, and equipment `remove` carry no `value`; all other operations require `value`.

| Path (English) | Legacy Alias | Targets |
| --- | --- | --- |
| `world.plot_flags.{flagID}` | `世界.剧情标记.{标记ID}` | Declared plot flag |
| `world.{field}` | `世界.{字段}` | Layer 2 world field |
| `character.{groupID}.{field}` | `角色.{角色组ID}.{字段}` | Layer 2 character field, ability dimension, `equipment`, `location`, `life_state`, `appearance_changes` |

| Target | Operation (English) | Legacy Alias | Value |
| --- | --- | --- | --- |
| Plot flag | `set` | `设定` | One of that flag's declared values |
| Single-value enum, reference, or text field, plus `location` and `life_state` | `set` | `设定` | Per field declaration; location ID for `location`; `alive` / `deceased` / `departed` (`存续` / `已故` / `退场`) for `life_state` |
| Set (addressed at the set) and `appearance_changes` | `add`, `remove` | `新增`, `移除` | Member (non-empty text for `appearance_changes`) |
| Map (addressed at the key) | `set`, `add`, `remove` | `设定`, `新增`, `移除` | Per value declaration (`remove` omits `value`) |
| Bounded integer and integer-valued map keys | `delta` (or `add` / `remove`) | `增减` (`增加` / `减少`) | Integer delta within the single-step delta cap; starts from `0` when unset, clamped within bounds |
| Rank dimension | `promote`, `set`, `remove` | `提升`, `设定`, `移除` | See the [Character Reference](characters.md) |
| Equipment `equipment.{equipmentID}` | `add`, `set`, `remove` | `新增`, `设定`, `移除` | `{state, position}` (see the [Character Reference](characters.md)) |

| Restriction | Rule |
| --- | --- |
| Unwritable | `ability_removal_records` (`能力移除记录`), `initialized` (`已初始化`) |
| Preset events cannot write `player` | Paths, map keys, and referenced character group values must not be `player` (`玩家`); prerequisites must not reference it either |
| Character group guaranteed enabled | Character groups in paths and map keys must be core participants, or guaranteed enabled by the event prerequisites and this branch's prerequisites |

## Character Perspectives

Fields in `history/events/{eventID}/characters/{groupID}.txt` (legacy `历史/事件/{事件ID}/角色/{角色组ID}.txt`). Keys outside this table are forbidden.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `event_id` | `事件ID` | Yes | Equals the event directory name | 3 |
| `character_group_id` | `角色组ID` | Yes | Equals the filename; must be an existing character group | 3 |
| `character_summary` | `角色概要` | Yes | Text | 4 |
| `character_role` | `角色定位` | Yes | Non-empty, duplicate-free phrase list | 4 |
| `applies_to_branches` | `适用分支` | No | Non-empty, duplicate-free list of branch IDs; omitting applies to all branches | 3 |
| `entry_conditions` | `介入条件` | No | Text (Narrative Condition) | 4 |
| `knowledge` | `角色知情` | No | Non-empty, duplicate-free list of text | 4 |
| `subjective_memory` | `主观记忆` | No | Non-empty, duplicate-free list of text | 4 |
| `by_branch` | `按分支` | No | Branch ID -> non-empty map allowing `character_summary`, `character_role`, `knowledge`, `subjective_memory` | 3, 4 |
| `trigger_dialogue` | `事件触发语料` | No | List; see [Trigger Corpus](#trigger-corpus) | 4 |

| When Entering Context | Fields Used |
| --- | --- |
| Confirmed experience or pending event, applicable to the taken branch | `character_summary`, `character_role`, `knowledge`, `subjective_memory`. Branch-specific summary and role override top-level fields; knowledge and subjective memory merge and append with outer values |
| Candidate event, applicable branches intersect branches with satisfied prerequisites | Top-level `character_role`, `entry_conditions`, and `trigger_dialogue`. All four `by_branch` keys are omitted |

## Trigger Corpus

| Subfield (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `situation` | `触发情境` | Yes | Text (Narrative Condition) |
| `lines` | `候选台词` | Yes | Non-empty, duplicate-free list of text |
| `purpose` | `表达目的` | No | Text |
| `emotion` | `情绪或语气` | No | Text |
| `restrictions` | `触发限制` | No | Non-empty, duplicate-free list of text (Narrative Condition) |

## Event Arcs

Fields in `history/arcs/{arcID}.yaml` (legacy `历史/事件串/{事件串ID}.yaml`). Keys outside this table are forbidden.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `summary` | `概述` | Yes | Text; enters context while the arc is active | 4 |
| `events` | `事件` | Yes | Non-empty, duplicate-free list of event IDs; order does not imply chronology; each event belongs to at most one arc | 3 |
| `endings` | `结局` | Yes | Non-empty list; each item is `{event_id}` or `{event_id, branch_id}`; events must belong to this arc | 3 |

| Arc Status | Condition |
| --- | --- |
| `ended` (`已结束`) | An ending has a record with status `1` (and matching branch when specified), or a record with status `1` declares this arc ended |
| `in_progress` (`进行中`) | Not completed, and a start event has a record with status `1` |
| `not_started` (`未开始`) | Otherwise |

Start events are member events whose prerequisites contain no positive reference to any other member of the same arc. Every arc has at least one.

## Worldlines

Fields in `history/worldlines/{worldlineID}.yaml` (legacy `历史/世界线/{世界线ID}.yaml`). Keys outside this table are forbidden. The `history/worldlines/` directory is optional; single-worldline Worldbooks do not need to create it.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `summary` | `概述` | Yes | Text; shown to the player | 4 |
| `default` | `默认` | No | Boolean; at most one worldline in the entire Worldbook may set `true` | 3 |
| `character_groups` | `角色组` | No | Map: character group ID -> `{enabled, variant_id}`; both optional | 3 |

## Opening Options

Fields in `history/opening-options.yaml` (legacy `历史/开局选项.yaml`). Keys outside this table are forbidden.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `free_combination` | `自由组合` | No | Boolean; defaults to `false` | 3 |
| `options` | `选项` | Yes | List; each item contains `event_id`, `choices`, and optional `question` | 3 |

| Option Item Key (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `event_id` | `事件ID` | Yes | Existing event, no duplicates, confirmation policy not `candidate_only` | 3 |
| `question` | `问题` | No | Text shown to the player; if omitted, the UI falls back to `title` or `event_id` | 4 |
| `choices` | `选项` | Yes | Map: branch ID of that event or `not_occurred` (`未发生`) -> concise branch label shown to the player | Key 3, value 4 |

## Opening Plans

Fields in `history/opening-plans/{planID}.yaml` (legacy `历史/开局方案/{方案ID}.yaml`). Keys outside this table are forbidden.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `worldline` | `世界线` | Required in multi-worldline Worldbooks; forbidden in single-worldline Worldbooks | Declared worldline ID | 3 |
| `summary` | `概述` | Yes | Text; shown to the player | 4 |
| `start_time` | `开局时间` | No | Written per `settings/calendar.yaml` | 3 |
| `start_location` | `开局地点` | No | Location ID from the location library, recommended in the opening UI | 3 |
| `character_groups` | `角色组` | No | Map: character group ID -> `{enabled, variant_id}` (`{启用, 版本ID}`); both optional | 3 |
| `history_choices` | `历史选择` | No | Map: event ID -> branch ID or `not_occurred` (`未发生`); may use only events and options declared in opening options. When `start_time` is specified, the latest trigger end of each selected event must be no later than the start of `start_time` | 3 |
