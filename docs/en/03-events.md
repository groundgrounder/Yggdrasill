# Events

Changes to Session State happen in units of **Events** (`事件`). Chapter 1 explained that preset events specify their trigger window, prerequisites, core participants, and branches, where each branch writes to Session State through a mutation table and the confirmation policy decides who confirms the event. This chapter explains those rules in order: time, prerequisites, branches, mutations, confirmation, and classification; then a character's personal viewpoint inside an event, called a **Character Perspective** (`角色位置`); then how events connect via prerequisites into an **Event Tree** (`事件树`), how processes inside the tree are named as **Event Arcs** (`事件串`), how `if` lines are authored inside the Event Tree, how openings select pre-start history, and how authors inspect `if`-line consequences; finally it ties these rules together with several event groups from the sample *Romance of the Three Kingdoms*. Complete field tables for events, conditions, mutations, Character Perspectives, event arcs, and openings live in the [Event Reference](reference/events.md).

Each preset event sits under `history/events/{eventID}/` with a model-visible `event.txt`, while Character Perspectives live under `characters/` in the same directory. Event fields fall into three groups (canonical English keys shown; legacy Chinese aliases in parentheses). Structural fields read by code are: `event_id` (`事件ID`), `trigger_time` (`触发时间`), `location` (`地点`), `confirmation_policy` (`确认策略`: `auto` | `conditional` | `candidate_only`), `core_participants` (`核心参与者`), `prerequisites` (`门槛`), `default_branch` (`默认分支`), and `branches` (`分支`), with mutation tables (`changes`) written inside each branch. `location` is a list of location IDs used both to pick events relevant to the current location and, during roleplay, together with presence state to prevent physical duplication when a core participant travels with the player elsewhere; it is not a prerequisite. `related_events` (`关联事件`) lists related event IDs for author reference only. Fields used for classification are `main_type` (`主类型`), `tags` (`标签`), and `outcomes` (`事件结果`); see "Classification."

Text fields read by the model are: `title` (`事件标题`), `summary` (`事件概要`), `scope` (`影响范围`), `narrative_conditions` (`叙事条件`), `public_info` (`公开信息`), and `secret_info` (`隐秘信息`). Event summary captures what the event is about in one sentence. Impact scope describes the scope affected by the event. Narrative condition is a Narrative Condition text field stating requirements that prerequisites cannot express and that must be judged by the Narrative Model. Public information contains facts widely known. Secret information is true, yet known only to those in the know, and does not enter context while the event is a candidate.

Event IDs and event titles use neutral, in-world names based on the action, turning point, or outcome rather than a single character's viewpoint. Identity transitions—such as becoming a bodyguard or becoming a private tutor—are outcomes of branches written in mutation tables; they do not become standalone events and are not written into event IDs. Static prose never writes the session's confirmation status.

## Time

`trigger_time` (legacy `触发时间`) is written using the Layer 2 calendar, to the year or to the day, divided into `earliest` (legacy `最早`) and `latest` (legacy `最晚`); `latest` may not be omitted. The span during which an event may occur is called its **window**, running from the start of `earliest` to the end of `latest`, with both the earliest and latest day (or year) inside the window. When Current Time is earlier than `earliest`, the event is **not yet reached** (`未到`). When Current Time falls inside the window, the event may become a candidate. When Current Time is past `latest` and the event remains unconfirmed, an auto-confirm event whose prerequisites pass and for which a branch can be selected becomes **pending** (`待登记`), while all other events are excluded. Events themselves have no multi-period span; cross-period processes are expressed by event arcs.

When an event's prerequisites require another event to be confirmed, the latter is called a **Prerequisite Event** (`前置事件`) of the former. A prerequisite event's `latest` trigger time may not be later than the dependent event's `latest` trigger time. Prerequisites often contain more than one path—for instance, accepting any one of several events (see "Prerequisites"). The checker compares times along each path: when `earliest` of prerequisite events is later than `latest` of the dependent event on every path, the dependent event can never happen, and the checker reports **prerequisite out of window** (`前置超出窗口`). When `latest` of prerequisite events is later than `latest` of the dependent event on every path, it reports **prerequisite reversal** (`前置倒流`). Both comparisons use interval starts, treating a year-level date as the first day of that year. Taking *Romance of the Three Kingdoms* as an example, `榜前定交` depends on `榜行涿县引刘备`, whose window is the single day `中平001年04月01日`. If `榜前定交`'s `latest` is written as `中平001年`, its start `中平001年01月01日` is earlier than the prerequisite's `earliest`, so the checker reports prerequisite out of window; writing `中平001年04月02日` (or year-end `中平001年12月30日`) avoids the error. To widen a window to the end of a year, `latest` must be written as that last day of the year. The checker runs this check separately on event-level prerequisites and on each branch's prerequisites.

When a mutation from a later event makes an earlier event's prerequisites pass, that situation is called **Chronological Reversal** (`倒流`). Timeline Sealing confirms pre-start events in chronological order so later events read state written by earlier ones. When an event relies on state written by an even later event to hold, sealing reports a **chronological order conflict** (`时间顺序冲突`). When chronological reversal occurs while registering pending events during roleplay, that event is not written and is excluded because its window has passed.

## Prerequisites

Event prerequisites and profile activation conditions share the same syntax, called a **Condition** (`条件`). A condition is a single-key mapping whose key is either a condition type or a combinator: `all` requires every item to be true, `any` requires at least one item to be true, and `none` requires every item to be false; combinator lists cannot be empty. Event-level prerequisites sit at the top level of the event; branch prerequisites sit inside the branch; omitting them means always true. Condition types belong to Layer 1, twelve in total:

| Condition Type (English / Legacy) | Parameters (English) | True When |
|---|---|---|
| `character_enabled` (`角色启用`) | `character_group_id` | The Character Group is enabled in this session |
| `character_variant` (`角色版本`) | `character_group_id`, `variant_id` | Enabled and the specified variant is selected |
| `event_confirmed` (`事件确认`) | `event_id`, optional `branch_id` | The event is confirmed or pending; when `branch_id` is given, the taken branch matches |
| `arc_state` (`事件串状态`) | `arc_id`, `state` | The event arc is `unstarted` (`未开始`), `in_progress` (`进行中`), or `ended` (`已结束`) |
| `current_time` (`当前时间`) | `op`, `value` | `op: lt` (`小于`) or `gte` (`大于等于`) against `value` |
| `plot_flag` (`剧情标记`) | `flag`, `op`, `value` | `op: eq` (`等于`) or `neq` (`不等于`) against `value` |
| `character_state` (`角色状态`) | `character_group_id`, `path`, `in` | The field's value in Session State is among the values listed in `in` |
| `co_located` (`同处`) | At least two `character_group_id`s | All listed Character Groups share the same location (`location`) |
| `character_appeared` (`角色已出场`) | `character_group_id` | The Character Group has already appeared |
| `current_scene` (`当前场景`) | `location`, `scene` | Current Location's landmark and scene both match |
| `present_power_count` (`在场实力人数`) | `rank`, `min_count`, optional `exclude_groups` | Among those treated as present, the count whose overall power is at or above `rank` reaches `min_count` |
| `worldline` (`世界线`) | `worldline_id` | The session selected that worldline |

Evaluation produces one of three results: **true**, **false**, or **unknown**. Before sealing, every condition evaluates to unknown. Whenever state read by a condition is missing—for example, Current Location has not yet been written, or a Character Group's location has never been written and has no initial location—it evaluates to unknown. Under combinators: `all` is false if any item is false, otherwise unknown if any item is unknown, otherwise true; `any` is true if any item is true, otherwise unknown if any item is unknown, otherwise false; `none` is the negation of `any`, and negating unknown remains unknown. Gates and activation conditions treat unknown as false. `co_located` (legacy `同处`) is false if any listed Character Group is disabled, and unknown if any location is unknown. `present_power_count` (legacy `在场实力人数`) is unknown when the count is short while some present character has no value for overall power.

`character_state` (legacy `角色状态`) lets prerequisites read state recorded in Session State so outcomes written by dynamic events can connect back to preset events. The field must be a Layer 2 field declared with a value list—such as a relationship valued by a vocabulary—or `location` (legacy `所在`). Numeric fields and free-text fields may not be used, and every value listed under `in` (legacy `属于`) must belong to that field's value list. When the field is `location`, `in` lists location IDs, and the condition is true when the character's location is one of those locations or a descendant beneath it. Location reads follow this fallback order: if treated as present and Current Location is written, use Current Location's landmark; otherwise use `location` recorded in Session State; if still unset, use `initial_location` (legacy `初始所在`). Other fields that have never been written take the first value of their value list. `character_state` reads only discrete values written by events, never naturally fluctuating numeric values. When no preset event writes a value required by a prerequisite, the checker emits only a hint, because a dynamic event might still write it. Conditions depending on an entry library or ability dimension are unavailable when the card does not declare that dependency—for instance, a card without an overall-power dimension cannot use `present_power_count`.

`event_confirmed` (legacy `事件确认`) inside `none` expresses **exclusion** (`排斥`), not a prerequisite, and does not participate in prerequisite chronological-order checks. Exclusion is permanent: once an event is confirmed, later confirmations may never make its prerequisites false. Thus if event A's prerequisites must exclude B via `none` to hold, once A is confirmed, B can never be confirmed. If A's prerequisites are `any(none(B), C)` and C is already confirmed, A no longer relies on excluding B, so B may still be confirmed. Before every commit, the Protocol guards this with the Exclusion Check (see Chapter 4). To express only "before it," use `current_time` (legacy `当前时间`) or `arc_state` (legacy `事件串状态`), not `none`.

An `event_confirmed` not under negation—outside `none`, or nested under an even number of `none` layers—is called a **Positive Reference** (`正向引用`). Prerequisite events, event arc starts and dependencies, and routing's selection of confirmed events relied upon by a candidate all recognize positive references only.

Because Timeline Sealing fills in pre-start history behind the scenes with no active scene and no present cast, the two conditions `current_scene` (legacy `当前场景`) and `present_power_count` (legacy `在场实力人数`) cannot be evaluated during sealing and are called **sealing-unevaluable conditions** (`封卷不可求值的条件`). The remaining ten can all be evaluated during sealing. Which events may use these two conditions is determined by confirmation policy (see "Confirmation").

## Branches

Branches are an event's possible outcomes. Each branch has a `branch_id` (`分支ID`) unique within the event. `prerequisites` (`门槛`) is optional; omitting it means always true. `branch_conditions` (`分支条件`) is a Narrative Condition stating under what circumstances the branch occurs; branches must be distinguishable from one another. `branch_outcomes` (`分支结果`) is a text field stating the branch's outcome. `changes` (`变化`, the mutation table) lists the changes the branch writes to Session State.

A branch may additionally declare `summary` (`事件概要`), `scope` (`影响范围`), `public_info` (`公开信息`), and `secret_info` (`隐秘信息`), all four optional. They describe only the case where that specific branch actually occurs and are not concatenated with the event's top-level fields of the same name. When assembling confirmed experiences and pending events, fields declared on the taken branch override the top-level fields of the same name, falling back to the top level only when undeclared. While an event is still a candidate, no branch-specific text is output—only the top-level summary, impact scope, narrative condition, and public information, plus the ID, condition, and outcome of each eligible branch—so branch-specific text never prematurely leaks facts from untaken branches.

Event prerequisites decide whether the event can occur; branch prerequisites decide whether that branch can be taken. During roleplay, narrative prose may choose only among branches whose prerequisites evaluate to true; branches whose prerequisites evaluate to unknown may not be chosen. On confirmation, the Protocol validates the selected branch's prerequisites. When an event becomes a candidate, only branches whose prerequisites are true are attached. If event prerequisites pass but no branch's prerequisites are true, the event does not become a candidate.

When code chooses a branch on an event's behalf, it picks `default_branch` (legacy `默认分支`) if its prerequisites are true; otherwise it scans in file order and picks the first branch whose prerequisites are true; if none pass, no branch can be selected. Both Timeline Sealing (filling pre-start events) and Protocol registration of pending events follow this rule, evaluating with `trigger_time.latest` as Current Time. An event that cannot select a branch during sealing is excluded.

A branch with no prerequisites is called a **fallback branch** (`兜底分支`). Any `auto` (legacy `自动确认`) event with even one gated branch must include a fallback branch, or the checker errors: without a fallback branch, if all branch prerequisites fail, the event would be excluded and its expected consequences would vanish. The checker verifies prerequisite chronological order separately for each branch. Branch reachability is covered under "Event Tree."

## Mutations

Each mutation specifies `path` (legacy `路径`) and `op` (legacy `操作`); except for `remove` (legacy `移除`) on maps, ranks, and equipment (which carry no value), all other operations (including `remove` on sets) must supply `value` (legacy `值`). Paths have three roots: `world.plot_flags.{flagID}` (legacy `世界.剧情标记.{flagID}`), `world.{layer2WorldField}` (legacy `世界.{layer2WorldField}`), and `character.{groupID}.{field}` (legacy `角色.{groupID}.{field}`). Every path points down to the exact cell being modified, and the operation is governed by that cell's kind:

| Kind | Path | Operation |
|---|---|---|
| Set—e.g., identity, knowledge, and set dimensions | Path to the set; value is the member | `add` (legacy `新增`), `remove` (legacy `移除`) |
| Map—e.g., relationships, office, and equipment | Path to the key, e.g., `character.{groupID}.关系.{otherID}` | `set` (legacy `设定`); `add` (write only if key absent); `remove` (no value) |
| Numeric, and maps with numeric values—e.g., affinity | Path to the key | `increase` (legacy `增加`), `decrease` (legacy `减少`) |
| Rank | Path to the key; for single-rank, path to the dimension | `promote` (legacy `提升`), `set` (legacy `设定`), `remove` (no value; see Chapter 2 "Abilities") |
| Single value—e.g., location, plot flags, and Layer 2 enum or text fields | Path to that field | `set` (legacy `设定`) |

Sets cannot be replaced wholesale with `set`. Values for `increase` and `decrease` are positive integers not exceeding the single-step cap declared in Layer 2. When Session State holds no value yet, calculation starts from `0`, and results are clamped inside the value domain. Enum values are validated against Layer 2 declarations, and map keys resolve per declarations—for example, relationship keys are Character Group IDs and office keys are faction IDs. Equipment keys are equipment IDs, a rule set by Layer 1. `location` (legacy `所在`) belongs to Scene State—normally written by `write_scene` (legacy `写场景`), though event mutations may also set it.

Every Character Group written by a mutation must be guaranteed enabled: inside a branch's mutations, every Character Group ID appearing in paths or map keys must either be a core participant or be guaranteed enabled jointly by the event's prerequisites and that branch's prerequisites. The checker tests this by treating the group as disabled: every condition involving it (`character_enabled`, `character_variant`, `character_appeared`, `character_state`, and `co_located`) evaluates to false, and all other conditions evaluate to unknown. If the combined evaluation result is anything other than false, the checker errors. Preset events never write `player` (legacy/runtime ID `玩家`): neither paths, nor map keys, nor Character-Group-reference values may name it (see Chapter 2 "Player"). `ability_removal_records` (legacy `能力移除记录`) and `initialized` (legacy `已初始化`) are maintained by the Protocol and cannot be written by mutation tables. When an event record already exists for an event, its mutations are not applied again; the same event's mutations write only once.

## Confirmation

`confirmation_policy` (legacy `确认策略`) governs how an event is confirmed during sealing and live roleplay, with three options:

| Confirmation Policy | Sealing | During Roleplay |
|---|---|---|
| `auto` (legacy `自动确认`) | Filled into pre-start history per prerequisites | Confirmable by narrative prose; if still unconfirmed when the window ends while prerequisites pass and a branch can be selected, becomes pending and is registered by the Protocol |
| `conditional` (legacy `条件确认`) | Filled into pre-start history per prerequisites | Must be confirmed by narrative prose; excluded if still unconfirmed when the window ends |
| `candidate_only` (legacy `仅作候选`) | Does not participate in sealing | Must be confirmed by narrative prose; excluded if still unconfirmed when the window ends |

Events whose `latest` trigger time is earlier than opening time and whose confirmation policy is not `candidate_only` are called **pre-start events** (`开局前事件`). Sealing fills in pre-start events by prerequisites and default branches, marking unfilled ones as excluded. Only `candidate_only` events skip sealing, so only they may use sealing-unevaluable conditions. Neither event prerequisites nor any branch prerequisites of other events—including inside `none`—may contain either condition; otherwise, when opening time falls later than those events, sealing would silently exclude them and their dependents, so the checker errors. Such requirements can be changed to `candidate_only`, or requirements about location and presence can be moved into Narrative Conditions for the Narrative Model to judge.

An event whose core participants are all enabled, with Current Time inside its window, event prerequisites true, and at least one branch's prerequisites true, is a **Candidate** (`候选`). The Narrative Model narrates whether the candidate occurs in prose. When Background State Update is enabled (the default), the background update call extracts the event and branch from prose and the adapter converts it into a confirm command; when disabled, the Narrative Model writes the confirm command directly. Both supply event ID and branch ID and may optionally list extra participating Character Groups. The Protocol verifies that the event is a candidate on Effective State and that the selected branch's prerequisites hold, then writes the event record: status confirmed, chosen branch, actual time equal to Current Time, and mutations from that branch applied to Session State.

Core participants are Character Groups without which the event cannot hold; if any is disabled, the event is excluded, so list only truly indispensable groups. Participants recorded on the event record are called **Actual Participants** (`实际参与者`): for events filled in during sealing or registered by the Protocol when pending, actual participants equal core participants; for events confirmed by narrative prose, actual participants are the union of core participants and any additional Character Groups listed by the confirm command, all of which must be enabled. Actual participants govern whether a character has appeared and whose confirmed experiences include the event thereafter.

Pending events are `auto` events whose window has passed, whose prerequisites pass, for which a branch can be selected, and which have no record in Session State yet. When reading, the Protocol writes them in order onto Effective State so they count as confirmed in other conditions. On the next write, they are registered inside the same commit as that write. Because a pending event's branch has already been chosen, any confirm command submitted before registration must specify the same branch, or it errors.

Once excluded, an event can no longer be confirmed. Exclusion has three sources: a disabled core participant; an expired window where the event is neither confirmed nor pending; or pre-start events not filled in during sealing plus events designated `not_occurred` (legacy `未发生`) at opening (see "Openings"). Sealing exclusions write an excluded record; roleplay exclusions are computed on read and not written to Session State. When Session State already holds a confirmed record matching the chosen branch, confirming again does not rewrite it or its mutations, while pending registrations and `on_appearance` (legacy `出场自动`) initializations in the same commit still proceed normally. When Session State already holds an excluded record, or a confirmed record with a different branch, confirming errors with code `协议.事件状态`. Unrecorded yet excluded events are not candidates, so confirming them also errors. When Current Time is inside the window and all core participants are enabled, yet a core participant is deceased or departed (`deceased` / `departed`, legacy `已故` / `退场`), a core participant is currently traveling with the player outside the event's location range (live-play anti-physical-duplication: blocks becoming a candidate and blocks background auto-confirmation past the window, intercepting only characters currently present with the player—once off-scene, characters are not locked down by `location` [legacy `所在`], preserving full off-screen autonomy), or event prerequisites fail or no branch's prerequisites hold, the event is **not applicable** (`不适用`). Unlike exclusion, once state changes, a not-applicable event may still become a candidate. These event states in Session State—confirmed (`已确认`), excluded (`已排除`), pending (`待登记`), not yet reached (`未到`), candidate (`候选`), and not applicable (`不适用`)—are collectively called **Effective Event States** (`事件有效状态`), computed on every read; precedence is listed in Chapter 4.

Narrative prose may describe events not pre-written in the Worldbook; Background State Update results (or inline prose commands when Background State Update is disabled) register them as **Dynamic Events** (`动态事件`). Dynamic events have no prerequisites or branches; the command supplies `event_id`, `summary`, `participants`, and `changes`. Event ID must follow Layer 1 rules, not collide with any preset event, and not start with `first_appearance:` (legacy `初次登场·`); `summary` is required; `changes` may be empty, with each validated by mutation rules. A dynamic event's record stores branch `完成` (runtime completion literal), actual time equal to Current Time, and the summary. It may also declare that an active event arc ends here (see "Event Arcs"). `player` (legacy/runtime ID `玩家`) state may be written only by dynamic events. State written by dynamic events can likewise be read by conditions such as `character_state` (legacy `角色状态`), letting preset events connect to changes occurring during roleplay.

## Classification

Main type (`main_type`, legacy `主类型`), tags (`tags`, legacy `标签`), and event outcomes (`outcomes`, legacy `事件结果`) draw values declared in Layer 2 under `settings/event-types.yaml` (see Chapter 1 "`settings/`"). Main type is single-select. Tags are multi-select with at least one item. Event outcomes are multi-select with at least one item, taking the union of long-term outcomes actually written across all branches. All three serve indexing and author review only; they do not participate in prerequisite evaluation and are never used to infer abilities or outcomes.

Event classification declares backing Session Variable fields for each event outcome, enabling bidirectional hints between event outcomes and mutation tables: a field is written in a mutation table while its corresponding event outcome is missing, or an event outcome is declared while no mutation backs it. Only fields listed in some backing list participate in this check—for example, `present` (legacy `在场`) appears in no backing list, so writing it emits no hint. Event outcomes with no declared backing fields are not checked and are left to author judgment. The backing name `profile_transition` (legacy `档案切期`) indicates that one of the event's branches is referenced by a profile's activation condition.

When event classification declares which main type represents world events, the checker emits a hint whenever a world event's prerequisites positively reference an event of another main type. World events happen on schedule and should not depend on personal experiences. When undeclared, this check is skipped.

## Character Perspectives

A **Character Perspective** (`角色位置`) records one Character Group's personal viewpoint, knowledge, memory, and lines within an event, located at `history/events/{eventID}/characters/{groupID}.txt`, visible to the model. Each Character Group has at most one perspective per event. It never duplicates event prose or mutation tables; state changes live strictly in mutation tables.

Fields on a Character Perspective are: `event_id` (`事件ID`) and `character_group_id` (`角色组ID`), matching directory name and filename respectively; `character_summary` (`角色概要`), describing this person's situation in the event in one sentence; `character_role` (`角色定位`), a phrase list naming this person's role in the event; `applies_to_branches` (`适用分支`), listing the branch IDs to which it applies (omitted = all branches; stripped during assembly); `entry_conditions` (`介入条件`), a Narrative Condition describing under what circumstances the person intervenes; `knowledge` (`角色知情`), recording what this person knows; `subjective_memory` (`主观记忆`), recording what this person remembers of the event; plus `by_branch` (`按分支`, per-branch overrides) and `trigger_dialogue` (`事件触发语料`, Event Trigger Corpus). Character knowledge and subjective memory must match applicable branches—never writing a memory of success into a failure branch. What a character knows, guesses, hopes, or remembers does not mean it has become true in the world.

Shared content goes at the top level; branch-specific content goes under `by_branch.{branchID}` (`按分支.{branchID}`). Each `branchID` must exist, and when `applies_to_branches` is declared it must also appear in that list. Each branch entry is a non-empty mapping accepting only the four optional sub-fields `character_summary`, `character_role`, `knowledge`, and `subjective_memory`.

**Event Trigger Corpus** (`trigger_dialogue`, legacy `事件触发语料`) supplies dialogue material for the Narrative Model. Each item specifies `situation` (legacy `触发情境`) and `lines` (legacy `候选台词`), plus optional `purpose` (legacy `表达目的`), `emotion` (legacy `情绪或语气`), and `restrictions` (legacy `触发限制`), all belonging to Layer 4. Candidate lines include only lines spoken by this character themselves; words others spoke to them go into `knowledge` (legacy `角色知情`) or `subjective_memory` (legacy `主观记忆`). Lines from the source work spoken by this person in this event or a similar situation—called **Original Lines** (`原台词`)—are recorded verbatim ahead of author-written lines. When the source work already supplies an applicable line, do not write a synonymous line alongside it. Author lines only when the source work has no suitable line, matching the active profile's speech patterns. Provenance of original lines goes into Author Notes, never annotated in event prose. Lines alone cannot confirm facts; facts referenced by lines must already appear in event prose or confirmed outcomes.

How Character Perspectives enter context alongside an event depends on event state. Each turn, routing selects several confirmed events—called **experiences** (`经历`)—based on reasons such as being mentioned in recent messages, occurring at the current location, or involving present characters. Both experiences and pending events read only perspectives of present characters applicable to the taken branch. That branch's `character_summary` (legacy `角色概要`) and `character_role` (legacy `角色定位`) override the top-level fields of the same name, while `knowledge` (legacy `角色知情`) and `subjective_memory` (legacy `主观记忆`) append after the top-level lists. Pending events are listed separately and marked as having already occurred. At the candidate stage, routing takes only perspectives of present characters whose `applies_to_branches` (legacy `适用分支`) intersects branches with passing prerequisites, outputting top-level `character_role`, `entry_conditions` (legacy `介入条件`), and `trigger_dialogue`; none of the four fields inside `by_branch` (legacy `按分支`) are output. Selection reasons, sorting, and budgets for experiences and candidates are covered in Chapter 5.

## Event Tree

The whole graph formed by connecting all events through event prerequisites and branch prerequisites is called the **Event Tree** (`事件树`): an event may have several branches, one branch may lead to later events, and several paths may converge on a later event whose prerequisites accept any of them via `any`. Source-work trajectories, author adaptations, and `if` lines have no structural difference; all are paths inside the Event Tree. `default_branch` (legacy `默认分支`) only specifies which side sealing takes when nothing else decides.

Event Tree structure comes strictly from prerequisites. Downstream events declare what they require; upstream events never declare what follows them. Which events can follow a given event is reverse-queried from prerequisites by author tools (tools for browsing and editing Worldbooks that do not participate in runtime). The checker uses optimistic assumptions to judge whether events and branches are **reachable** (`可达`): a positively referenced event or branch that is itself reachable and can chronologically precede the referencing event is treated as possibly true; an event arc status is treated as possibly true when that arc has a reachable start; all other conditions are treated as possibly true. Under these generous assumptions, if an event's prerequisites still cannot hold, the checker hints that the event is unreachable. If a branch's prerequisites together with its event prerequisites still cannot hold, it hints that the branch is unreachable. When events form a cycle of positive prerequisite references with no reachable event inside the cycle, none of them can ever occur, and the checker errors.

## Event Arcs

An **Event Arc** (`事件串`) is a named span inside the Event Tree representing a process with a beginning and an ending—such as a rescue or an apprenticeship. Each arc corresponds to `history/arcs/{arcID}.yaml` (tool data) with three fields: `summary` (legacy `概述`), describing the process in one sentence and entering context while the arc is active; `events` (legacy `事件`), listing member event IDs whose list order does not imply chronological order; and `endings` (legacy `结局`), listing the arc's endpoints, each an `event_id` with optional `branch_id` (legacy `分支ID`)—confirming that event or branch completes the arc.

Event arcs do not prescribe structure. Internal sequencing and branching still come strictly from prerequisites. Event arcs only name processes and declare endings so code can derive whether a process is active. Each event belongs to at most one event arc; events belonging to no arc are called **independent events** (`独立事件`) and do not need an arc created for them. Arc boundaries are drawn by the author rather than auto-computed from prerequisites, and cross-arc dependencies remain written in prerequisites. Starts are not written explicitly: any member event whose event prerequisites contain no positive reference to another member of the same arc is a **start** (`起点`), and every arc must have at least one start. The checker emits hints for unreachable endings and for member events that neither depend on nor are depended upon by any other member of the same arc (where dependency means a positive reference in event or branch prerequisites).

An event arc's status is derived from confirmed events without being written back to Session State, with three values: **completed** (`ended`, legacy `已结束`) when any ending is confirmed or a dynamic event declares the arc ended; otherwise **active** (`in_progress`, legacy `进行中`) when any start is confirmed; otherwise **not started** (`unstarted`, legacy `未开始`). When a process terminates outside preset endings—such as resigning midway—narrative prose writes the termination, and Background State Update results (or inline commands when disabled) register a dynamic event declaring the arc ended. Prerequisites read arc status via the `arc_state` (legacy `事件串状态`) condition. Active arcs enter context as part of Current World State with their overview and confirmed member events, exempt from the experience budget, and candidates belonging to active arcs receive sorting priority. An event arc whose start confirmed during sealing while no ending has confirmed starts the session already active.

## `if` Lines

Taking no choices at opening and filling events by default rules yields the **default path** (`默认路径`). An **`if` line** is any path differing from the default path: at opening or during play, some event does not occur, takes a different branch, or some Character Group is disabled, and the downstream world adjusts accordingly. An `if` line is not another kind of event and does not build a separate Event Tree; it is simply another path through the same Event Tree. Enabling `if` lines is a primary goal of Yggdrasill.

Whether an `if` line holds depends on how events are authored, so Yggdrasill sets four principles:

1. Prerequisites encode only true causality—meaning "without this, that cannot happen"—never "it came earlier in the source work." Chaining events into a single line by source-work order causes any single deviation to wipe out the entire downstream chain.
2. Core participants list only Character Groups without which the event cannot hold; world events typically have no core participants.
3. Separate world events from personal consequences: world events happen on schedule and write only world-level changes; consequences for each person are written as separate events called **personal consequences** (`个人后果`), gated on the world event being confirmed, with branch prerequisites reading the character's state at the time—such as location, relationships, and abilities.
4. Write multiple branches on key events so downstream events gate on whichever branch was actually taken.

These four principles rest on mechanisms introduced earlier. A Character Group's `initial_location` (legacy `初始所在`) and Session State `location` (legacy `所在`) let personal consequences diverge by where people are. Scene State is written directly by `write_scene` (legacy `写场景`) commands emitted from prose so location shifts with the story during roleplay. Conditions `co_located` (legacy `同处`) and `character_state` (legacy `角色状态`) read location and other state. Auto-confirm events use fallback branches so consequences always land somewhere.

In freeform roleplay, most experiences outside preset events can simply use dynamic events (with actual participants and summary) plus character knowledge as soft memory, without forcing hard prerequisites. However, at key nodes prone to continuity breaks during background auto-confirmation (such as spatial divergence, major states of core characters, or storyline turning-point prerequisites), prefer gating on state conditions (`location`, `co_located`, `character_state`, `plot_flag`, `arc_state`) so state rewritten by dynamic events or arcs ended early connect naturally back into the preset Event Tree.

## Openings

Most `if`-line forks happen before opening. At opening, key branches in pre-start history are preset by the author or selected by the player; parallel timelines taking effect across the entire timeline are declared in `history/worldlines/{worldlineID}.yaml`.

**Worldlines** (`世界线`) are a top-level dimension independent of opening time and in-session forks. The `history/worldlines/` directory is optional; single-worldline Worldbooks do not need to create it. Each worldline specifies `summary` (legacy `概述`), optional `default` (legacy `默认`, boolean; at most one true across the whole book), and optional `character_groups` (legacy `角色组`, default Character Group overrides for that worldline). Worldlines are written into `opening.worldline` (runtime internal key `开局.世界线`) during sealing and remain active across the entire timeline: both event prerequisites and profile activation conditions may directly reference the `worldline` (legacy `世界线`) condition, so a character opening before a key event and advancing to it during play still transitions profiles or triggers exclusive events according to their selected worldline.

Which events may be chosen at opening is declared in `history/opening-options.yaml` (tool data), called **Opening Options** (`开局选项`). Each entry specifies `event_id` (legacy `事件ID`), optional `question` (legacy `问题`; omitted falls back to event title or event ID), and `choices` (legacy `选项`), whose keys are branch IDs of that event or `not_occurred` (legacy `未发生`) and whose values are concise branch labels shown to players. Keep phrasing restrained, concise, objective, and natural: write the event name directly (or omit `question`) at forks and write branch names directly for options. `candidate_only` (legacy `仅作候选`) events do not participate in sealing and cannot become opening options. Given an opening time, events whose latest window ends after opening time are not pre-start events: the frontend does not offer them, and sealing reports a history-choice error. History choices may use only events and branches declared in Opening Options. Options are ordered chronologically by trigger window: when an earlier choice invalidates a later event's prerequisites, that later item disappears, and branches whose prerequisites fail cannot be chosen; each time the player picks an option, the Opening Frontend previews sealing through the Protocol. Events left unchosen fill in by default rules. `free_combination` (legacy `自由组合`) defaults to false, meaning players choose only between default history and opening plans while Opening Options serve only opening plans; when true, players may also adjust individual options on top of a plan.

**Opening Plans** (`开局方案`) are author-preset opening combinations, each stored in `history/opening-plans/{planID}.yaml` (tool data), specifying `summary` (legacy `概述`) and optional `worldline` (legacy `世界线`), `start_time` (legacy `开局时间`), `start_location` (legacy `开局地点`), `character_groups` (legacy `角色组`), and `history_choices` (legacy `历史选择`). In multi-worldline Worldbooks, every opening plan must declare its `worldline`; Worldbooks without declared worldlines may not write `worldline`. `start_location` is a location ID from the location library suggested by the opening UI. Overviews are displayed alongside plans to players. History choices may use only events and options declared in Opening Options.

Branches or `not_occurred` (legacy `未发生`) assigned to pre-start events at opening are called **History Choices** (`历史选择`). During sealing, an event assigned a branch may take only that branch; if its event prerequisites or branch prerequisites fail, sealing reports a history-choice error and does not fall back to the default branch. Events assigned `not_occurred` are recorded as excluded. Remaining events fill in by default rules. History choices and the selected plan are written into Opening Setup. The checker seals every opening plan once and requires success. Sampling separately seals every branch of every opening option once (see Chapter 4).

## Simulation View

Consequences of `if` lines are inspected using the author tool `ygg if`:

```sh
ygg if <worldbook-dir> [--worldline <worldlineID>] [--plan <planID>] [--exclude <eventID>]... [--branch <eventID>:<branchID>]... [--disable-group <groupID>]... [--json]
```

The author selects an opening plan, or temporarily excludes an event, forces a branch, or disables a Character Group. `ygg if` takes no `--time` option; it fixes opening time to the end of the timeline after all event windows close, sealing twice—once with the author's selections and once with default branches. Flags stack, with explicit excludes, branches, and disabled groups overriding matching items from the plan. The comparison lists four categories: **dropped events** (events occurring on the default path that did not occur on this path—these are `if`-line gaps for the author to judge whether to write replacements); **new events** (events absent on the default path that occurred on this path); **changed branches** (events taking different branches); and **stalled event arcs** (arcs that started yet have no reachable ending).

Output additionally includes inputs, anomalies, and **impact surface** (`影响面`). Impact surface lists, per event, downstream events that can no longer occur if that event is absent, citing prerequisite locations via the unified reference index. Calculation inspects only `event_confirmed` (legacy `事件确认`) inside event prerequisites: when a referenced event is missing, positive references become false while all other conditions impose no restriction. Events whose prerequisites therefore necessarily become false join the impact surface and propagate onward as missing events. Events with large impact surfaces hint that downstream prerequisites may be written too rigidly. Human-readable output includes all sections above; `--json` emits fixed top-level keys of the same names, returning empty lists for empty diffs and exiting non-zero with explicit diagnostics on unknown objects or conflicting configs.

The Event Tree can also be exported as Markdown with candidate-line statistics via `ygg tree`, or inspected visually in the Yggdrasill client workbench (`client/`).

## Sample Walkthrough

The following examples from *Romance of the Three Kingdoms* illustrate these rules. *Romance of the Three Kingdoms* has 150 events: 72 of main type `人物`, 61 of `天下`, and 17 of `结交`, all with confirmation policy `auto` (legacy `自动确认`). There are 15 event arcs covering 126 events, with the remaining 24 events as independent events. Opening Options declares 1 event, and there are 2 opening plans.

### Oath Arc (`榜文聚义`)

Event arc `榜文聚义` reads:

```yaml
summary: 幽州出榜招军，榜文行到涿县引出刘备；三人定交合流，盟誓聚勇、得资造械之事渐起。
events:
  - 幽州出榜招军
  - 榜行涿县引刘备
  - 榜前定交
  - 村店遇关羽
  - 庄上聚议
  - 桃园结义
  - 桃园聚勇
  - 二客赶马投庄
  - 二客赠资
  - 打造兵器
  - 投效认侄
endings:
  - event_id: 投效认侄
```

`幽州出榜招军`'s prerequisites reference `三路讨贼之诏` (outside this arc), so it contains no positive reference to another member inside this arc and is the arc's sole start; the remaining 10 events all positively reference upstream members inside the arc, ultimately leading to the ending `投效认侄`. When sealing at `中平001年04月02日` (opening plan `榜前长叹`), starts `幽州出榜招军` and `榜行涿县引刘备` are confirmed while ending `投效认侄` has not occurred, so `榜文聚义` is **active** (`进行中`); on `中平001年04月02日`, `榜前定交` is a **candidate** (`候选`), whereas `村店遇关羽` is **not applicable** (`不适用`) because it depends on the not-yet-confirmed `榜前定交` (becoming a candidate once `榜前定交` confirms). After `中平001年04月03日`, branch `结义` of `桃园结义` writes mutual `结义` relationships among `刘备`, `关羽`, and `张飞` and advances `刘备` to `刘备·结义起兵期`, while `打造兵器` adds `双股剑`, `青龙偃月刀`, `丈八点钢矛`, and `全身铠甲` for the three brothers.

Event trigger corpora and Character Perspectives appear in events such as `桃园结义` and `榜前定交`: for instance, `桃园结义` holds three perspectives (`刘备`, `关羽`, and `张飞`), each carrying verbatim original lines excerpted from the source work (3 lines in this event; across all 150 events in *Romance of the Three Kingdoms*, there are 181 candidate lines total—100% original lines, with all provenance logged in `author/sources/第001回.yaml` through `第003回.yaml`).

### Exclusion Example in `回末救卓之变`

Event arc `回末救卓之变` ends with `张飞怒欲杀卓`. That event (shown in Chapter 1) defines default branch `提刀悬置` and `if` branch `提刀杀卓`: `提刀杀卓` sets world plot flag `董卓之命` to `已死于张飞之手`, removes Dong Zhuo's Han-court office, and adds identity `死于张飞刀下之将`.

Downstream events link to it via `none`. For example, the Chapter 3 event `董卓应诏起兵` uses these prerequisites:

```yaml
prerequisites:
  all:
    - event_confirmed:
        event_id: 暗发密诏
    - none:
        - event_confirmed:
            event_id: 张飞怒欲杀卓
            branch_id: 提刀杀卓
```

Running `ygg if examples/three-kingdoms/worldbook --branch 张飞怒欲杀卓:提刀杀卓` inspects the `if`-line consequences at timeline end `中平007年`: path comparison lists 1 changed branch (`张飞怒欲杀卓` shifting from `提刀悬置` to `提刀杀卓`), 30 dropped events (covering Dong Zhuo entering the capital and seizing power, the Wenmingyuan deposition council, Lu Bu killing Ding Yuan, the palace deposition, and the rest of that storyline), 0 new events, and 0 stalled event arcs. Separately, in `ygg if`'s single-event impact surface calculation, `桃园结义` has 42 direct/indirect downstream dependents and `张飞怒欲杀卓` has a positive impact surface of 14 events, while downstream effects cut off via `none` exclusion and plot flags appear separately in the path comparison.

### Opening Configuration Example

*Romance of the Three Kingdoms*' `history/opening-options.yaml` reads:

```yaml
free_combination: false
options:
  - event_id: 三张决意取天下
    question: 张角得书聚众之后，是否乘民心取天下？
    choices:
      乘势取天下: 张角与二弟决意乘势举事取天下
      温和传教: 张角守普救世人之诫，止于传教，不举兵
      not_occurred: 三张未及决意，事局另起
```

With `free_combination` (legacy `自由组合`) set to `false`, players mainly choose between default history and the two opening plans:

- `榜前长叹` (`start_time: 中平001年04月02日`): the Yellow Turbans have risen and the three-route punitive edict has issued; Liu Bei waits in Zhuo County to see the notice and raise troops.
- `温明园盛宴` (`start_time: 中平006年06月13日`): the Ten Attendants are dead and the Young Emperor has returned to the capital; Dong Zhuo camps outside Luoyang as officials gather at the Wenmingyuan banquet.

Testing the alternate fork in Opening Options via `ygg if examples/three-kingdoms/worldbook --branch 三张决意取天下:温和传教` shows against default history that because the Way of Supreme Peace limits itself to preaching and relief without raising arms, 74 downstream events do not occur. During sampling, the checker seals `榜前长叹`, `温明园盛宴`, and all three option branches of `三张决意取天下`, and all pass; for non-pre-start timestamps or `candidate_only` (legacy `仅作候选`) events, if prerequisites include sealing-unevaluable conditions such as `current_scene` (legacy `当前场景`) or `present_power_count` (legacy `在场实力人数`), the checker likewise emits clear validation results.
