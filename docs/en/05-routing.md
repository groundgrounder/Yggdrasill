# Routing

**Context Routing** (`路由`) is a read-only per-turn calculation in the Core Engine that assembles context for a turn solely before the Narrative Model generates. Chapter 4 explained the read it relies on: it reads **Effective State** (`有效本局`) through the Protocol, solving only once per turn. This chapter explains which sections compose context; how present characters, mentioned characters, entries, confirmed experiences, and candidates are each selected and sorted; how budgets constrain selection; how context is rendered into text; what the audit records; and finally ties everything together with a single turn of context from the sample *Romance of the Three Kingdoms*. Complete item-by-item lists of output fields per context section, audit fields, and runtime parameters live in the [Routing Reference](reference/routing.md). Routing is strictly read-only and writes no variables. Given identical Worldbook, Session State, messages, and runtime parameters, it yields identical context. Independent Background State Update calls use their own prompts, do not invoke routing, and no longer merge this turn's context into the background update request (see Chapter 6).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/vis-routing-en-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="../assets/vis-routing-en-light.svg">
  <img alt="Yggdrasill single-turn context routing and three-level preset inheritance pipeline diagram" src="../assets/vis-routing-en-light.svg" width="100%">
</picture>

## Context Layout

Routing takes three inputs: Session Variables; recent messages, meaning a list of texts ordered from oldest to newest; and runtime parameters. It emits two outputs: **Context** (`上下文`), and **Audit** (`审计`), which is only for authors to inspect. All reads go through the Protocol against Effective State, so pending events are treated as having already occurred and all state they write is visible. Context is first assembled as structured data, then written out as text by rendering.

Context normally consists of seven sections. When time rewind is enabled, `回溯锚点` (rewind anchor) and `回溯记忆` (rewind memory) append conditionally at the end.

| # | Section | Budget |
|---|---|---|
| 1 | Protocol text (`协议文本`) | Unlimited |
| 2 | World Overview (`世界概况`) | Unlimited |
| 3 | Current World State (`世界当前状态`) | Unlimited |
| 4 | Present Characters (`在场角色`) | Full headcount and character budget; steps down per character to compact or minimal when exceeded |
| 5 | Mentioned Characters (`被提及角色`) | Unlimited |
| 6 | Entries (`条目`) | Separate character budget per entry library |
| 7 | Events (`事件`): confirmed experiences, pending, candidates, dynamic foreshadowing, pending initialization | Separate count and character budgets on experiences, candidates, and dynamic foreshadowing; pending and pending initialization unlimited |
| 8 | Rewind Anchor (`回溯锚点`, optional) | Unlimited |
| 9 | Rewind Memory (`回溯记忆`, optional) | Unlimited (FIFO-trimmed on write by `private_memory_limit` / `私密记忆上限`) |

Empty sections are omitted. Protocol text is generated from templates during packing, one variant each for Background State Update enabled and disabled; each turn selects one variant verbatim according to the active setting, ordered variable update rules, general character constraints, and roleplay guidelines separated by blank lines (see Chapter 1 "Generation" and Chapter 6); when time rewind is enabled, the Time Rewind rules subsection appends conditionally at the end. World Overview consists of the verbatim text of top-level `.txt` files under `overview/` in filename codepoint order; if a worldline is selected in this session and `overview/worldlines/{worldlineID}/*.txt` exists, those files append after the shared overview separated by blank lines in filename codepoint order. Current World State contains Current Time, Current Location, player character (when player identity is non-empty, outputs `{character_group_id, display_name}` / legacy `{角色组ID, 显示名}` placed after Current Location and before plot flags—or after Current Time when there is no Current Location—with display name matching Present Characters), plot flags, and populated Layer 2 world fields. World state never outputs `时间回溯.当前存档点` (current checkpoint snapshot). Active event arcs output only items relevant to the current session (satisfying at least one of: at least one confirmed event inside the arc has actual participants including the player or any present character; at least one confirmed event in the arc occurred during live play in this session; at least one confirmed event in the arc is a world-level event with no core participants; a candidate or pending event selected this turn belongs to the arc; or the mention window mentions the arc ID or any member event), ordered by arc ID codepoint, each with its overview plus status-`1` events in the arc written as "event title: branch result" (preferring optional `display_title` / `显示标题` on confirmed preset event records when present), ordered chronologically by actual time; in independent Background State Update mode (`bookkeeping: true`), raw arc ID (`事件串ID`) is additionally omitted to prevent title spoilers (legacy command mode and CLI keep arc ID). Pending items also appear verbatim. Active event arcs therefore bypass experience selection and are exempt from the experience budget.

When time rewind is enabled and the current checkpoint supplies an available time or location, routing outputs a separate `<回溯锚点>` after Events. Aside from fixed narrative guidance, it exposes only objective `回溯锚点时间` (anchor time) and `回溯锚点地点` (anchor location, taking landmark and scene), outputting each only when populated. The checkpoint's `名称` (name) and `说明` (note) never enter narrative context. The anchor lets the narrator pick up the rolled-back scene when rewind triggers; before triggering, no character knows the anchor's location or advancement, and prose may neither mention nor hint at it early.

Only when the Worldbook enables time rewind, `时间回溯.私密记忆` is non-empty, and at least one memory's `主体` (subject) is currently in the present list does routing output the `回溯记忆` block at the end of context (containing memory-isolation `说明`, `累计回溯次数`, and the filtered visible `记忆` list). When the corresponding rewind subject is not currently present or time rewind is disabled, the entire `回溯记忆` block is omitted so nothing from failed loops leaks to the Narrative Model.

**Runtime Parameters** (`settings` / `运行参数`) control context size, belong to no layer, and live in `<project>/yggdrasill.yaml`, which holds only a single `settings` mapping (legacy Chinese `运行参数` remains compatible; defaults apply when omitted): `experiences.count` / `chars` (`6` / `3,000`), `candidates.count` / `chars` (`4` / `4,000`), `foreshadowing.count` / `chars` (`4` / `1,500`), `present_characters.full_count` / `chars` (`6` / `12,000`), `entry_chars.default` (`1,500` per library, overridable per library name), and `mention_window` (`提及窗口`, default `2` messages). Unknown keys or values that are not non-negative integers raise errors.

Budgets limit individual sections of context, not the entire prompt. An item's character count is the number of Unicode code points in its JSON serialization. A section's usage is the sum of its selected items. Character counts are not token counts. Experiences, candidates, dynamic foreshadowing, present characters, and entries are constrained by budgets.

## Present Cast

The Present Characters section lists **present characters** (`在场者`): enabled Character Groups treated as present plus the custom player. When the player-controlled character (whether custom `玩家` or the played Character Group) is present, it always outputs first (position 1), and all remaining present characters sort by Character Group ID codepoint order. A full entry outputs: Character Group ID and display name; age (Current Time's year minus birth year, omitted when birth year or Current Time is missing or birth year is later than Current Time); active profile's basic info and Character Voice & Persona (basic info takes the merged group baseline plus current stage delta—or the current stage directly in single-layer mode—then strips machine fields and keeps skill supplements only for available skills); current abilities and available skills (plus `自定义技能` immediately after available skills for player-controlled characters configured with them); Session State (Layer 2 fields, equipment, non-empty `体貌变化`, and non-default `存亡` other than `存续`, excluding presence, location, ability dimensions, ability removal records, and initialized flag—so when there are no appearance changes and vital status is default `存续`, output is identical to omitting both); and when Session State holds session `自定义装备`, outputs `自定义装备` (containing only currently held items and their descriptions). Whether custom or play-existing, the player-controlled character is always marked `玩家扮演: true` so the Narrative Model never decides its words, actions, or thoughts; other non-player characters omit the `玩家扮演` key.

Present characters share a full headcount and character budget (default `6` characters and `12,000` chars), allocated in this priority order: the player first (counting custom `玩家` or the played Character Group); next, present characters mentioned inside the Mention Window, ordered by first appearance; then all remaining groups by Character Group ID codepoint order. Each character first tries **full** form; if full slots are full or characters do not fit, it drops to **compact** (`精简`); if compact still does not fit, it drops to **minimal** (`最小`). Stepping down compresses only profile and ability details and never removes a present character from context. Final output order still places the player-controlled character first when present, followed by others in Character Group ID codepoint order, independent of allocation order.

Compact form retains Character Group ID, display name, age, `玩家扮演`, Session State, current abilities, available skills, player `自定义技能`, and currently held `自定义装备`; for the profile it keeps only `姓名`, `称号`, `性别`, and `种族` from basic info plus `核心身份` and `表现禁区` from Character Voice & Persona (omitting empty sub-mappings). A custom player in compact form keeps only `姓名`, `称号`, `性别`, and `种族`, omitting the profile block if empty after compression. Minimal form retains only Character Group ID, display name, age, `玩家扮演`, and Session State—omitting profile, current abilities, available skills, custom skills, and custom equipment descriptions—ensuring the Narrative Model still sees who is present.

A Character Group experiencing a profile conflict or resolution anomaly outputs only Character Group ID and display name (still carrying `玩家扮演: true` if player-controlled), records the reason in audit, and still counts as present. A custom player outputs Character Group ID `玩家`, display name, age, `玩家扮演: true`, the player profile from Opening Setup, current abilities, available skills, and Session State. Its display name takes `姓名` from the profile, or `玩家` when absent.

Among present characters, any Character Group using `显式确认` (explicit confirmation) with a pending initialization preview is also output under Pending Initialization (`待初始化`) in the Events section with Character Group ID, profile ID, and preview (listing empty starts as well), awaiting a `确认初始化` command from prose. `出场自动` groups are omitted there because they initialize automatically on write.

## Mention Detection

Whether off-scene Character Groups, entries, and events enter context depends on whether recent messages mention them. Routing inspects only the last N recent messages, where N is set by runtime parameter `提及窗口` (Mention Window). Within that window, routing scans for mentioned Character Groups, entries, and events: Character Groups match by display name and aliases (including the selected variant's display name and aliases); entries match by ID and `名称`; preset events match by event ID, `事件标题`, and optional `显示标题` on confirmed records; dynamic events match by event ID and optional `关键词`; and active dynamic foreshadowing scans by `伏笔ID`. Matching is verbatim substring matching with no tokenization—a name appearing inside a longer word still counts as a mention. Each hit records its first appearance position (which message index, which character offset).

Enabled off-scene Character Groups that are mentioned enter **Mentioned Characters** (`被提及角色`) with Character Group ID, display name, and aliases only (no profile), sorted by first appearance. Disabled mentioned Character Groups do not enter context and are logged in audit. Mentioned entries form one source for Entries, and mentioned events form the highest-priority reason for Experiences (see below).

## Entries

Present characters, the Location Chain, and mentions jointly decide which entries enter the Entries section, outputting their **Entry Bodies** (`条目正文`). Entries are selected from three sources in order; the same entry is selected only once, attributed to the first source that picked it:

1. **Session-state references**: Values and map keys inside present characters' Session State and set dimensions that, per declarations, reference an entry library—such as held Worldbook equipment, factions of held offices, or skills inside talents (keys belonging to session `自定义装备` do not query the equipment library and produce no bogus missing-entry audit). Ordered by present-character order, field declaration order, and value order.
2. **Location Chain** (`地点链`): Current Location's landmark and each enclosing ancestor upward from the landmark (see Chapter 1 "Entry Libraries").
3. **Mentions**: Entries whose ID or `名称` appears in the Mention Window, ordered by first appearance.

Skills must additionally be available to at least one present character; unavailable skills are not expanded and are logged in audit. In category-mode libraries, each entry is preceded by the library notes files of its containing directories (library root notes first), with each notes file output only once. In hierarchical libraries, only the root notes file attaches. Notes files count toward the library budget alongside entries.

Each entry library has its own character budget. Entries are added in selection order; any entry that does not fit is skipped whole (never truncated), and routing proceeds to the next item. Output groups entries in library declaration order, keeping selection order within each group.

### Spatial Slice

Routing strips `coords` (`坐标`), `isolated_space` (`独立空间`), `channels` (`通道`), and `basemap` (`底图`) from location entries and strips `basemap` from `locations/locations.txt` (legacy `地点/地点.txt`), omitting empty notes. Whenever `settings/space.yaml` exists or any location defines coordinates or channels and the active landmark exists in the location library, routing tries to append a `空间切片` (spatial slice) at the end of location entries. The slice organizes current position chain, nearby and exits, subordinate areas, and character distribution, describing surroundings by bearing, distance, and travel time. When the location budget is tight, character distribution drops first; if it still does not fit, the entire slice is skipped.

When spatial declarations are absent and no location declares spatial fields, context, audit, and rendered text remain byte-identical.

## Confirmed Experiences

The Events section contains five subsections: confirmed experiences (`已确认经历`), pending (`待登记`), candidates (`候选`), dynamic foreshadowing (`动态伏笔`, emitted only when active matching threads exist), and pending initialization (`待初始化`). Confirmed experiences—simply **experiences** (`经历`)—select from preset and dynamic events with status `1` in Effective State, excluding `初次登场·` initialization records and pending events. An event must have at least one of these reasons to qualify, ranked by its highest matching reason:

| Priority | Reason | Condition |
|---|---|---|
| 1 | Mentioned (`点名`) | Event ID, preset event title, confirmed preset event's `显示标题`, or dynamic event keyword appears in the Mention Window |
| 2 | Candidate prerequisite (`候选前置`) | A selected candidate's prerequisites positively reference it (see below) |
| 3 | Recent dynamic (`近期动态`) | Did not hit Mentioned or Candidate prerequisite, and either has at least one present actual participant or is a session world-level dynamic event with no specific participants (latest few items; see below) |
| 4 | Current location (`当前地点`) | Preset event's `地点` contains Current Location's direct landmark (first item of `地点链`, not bleeding upward to region/continent), or dynamic event's `地点` equals the direct landmark |
| 5 | Shared experience (`共同经历`) | At least two actual participants are present |
| 6 | Present-cast experience (`在场者经历`) | At least one actual participant is present |
| 7 | Mentioned-cast experience (`提及角色经历`) | Dynamic events only: actual participants include an enabled, mentioned, off-scene Character Group |

Candidate prerequisites recognize only references along **satisfied paths** (`成立的路径`). A satisfied path runs downward from a prerequisite tree's root visiting only nodes that evaluate to true. Only positive references along those paths count; references under negation do not. Branch prerequisites attached to a candidate count too, inspecting only branches whose prerequisites hold. Candidate prerequisites are therefore the confirmed events on which a candidate's eligibility rests; candidate selection is covered in the next section.

Recent dynamic reserves limited priority slots for dynamic events the player just lived through, preventing high-traffic locations hosting many local preset events from crowding them out of the budget. The slot cap is `min(2, floor(经历.条数 / 2))` (at most `2` at default `6` items, `1` for `2`–`3` items, `0` below `2`). The candidate pool collects two kinds of confirmed dynamic events that missed Mentioned and Candidate prerequisite: those with at least one present actual participant, and session world-level dynamic events with no specific participants (empty `实际参与者`; off-scene personal dynamic events naming non-present participants still stay out of the pool). Within the pool, items sort by actual time desc → has present participants ahead of participant-less world-level dynamic → same-day/same-class write order desc (later-written first) → present actual-participant count desc → event ID codepoint order, taking the top slots. Older dynamic events exceeding the cap do not lose eligibility; they still compete under Current location, Shared experience, Present-cast experience, or Mentioned-cast experience.

Within the same reason: Mentioned sorts by first appearance; Recent dynamic sorts by actual time desc → has present participants ahead of participant-less world-level dynamic → write order desc (later-written first) → present actual-participant count desc → event ID codepoint order; all other reasons sort by present actual-participant count desc → actual time desc → event ID codepoint order. Experiences enter in this order: items exceeding the count cap are skipped. When exceeding the character budget, routing first drops Character Perspectives; if the entry still does not fit, it skips the whole item and tries the next. Selected experiences output in ascending actual-time order, breaking ties by event ID codepoint order.

Each preset experience outputs: event ID (omitted for preset events in independent Background State Update mode, while dynamic events retain `事件ID`), event title (preferring optional `显示标题` on confirmed preset events), event summary, impact scope, actual time, taken branch's result, public information, and present characters' Character Perspectives (with the taken branch's `角色概要` and `角色定位` overriding top-level fields, and `角色知情` and `主观记忆` appending after outer lists; see Chapter 3 "Character Perspectives"). Secret information outputs only when at least one actual participant is present or at least one present character has an applicable Character Perspective; when no informed character or participant is present, secret information is omitted (pending events use the exact same trimming rule). Event summary, impact scope, public information, and secret information resolve per taken branch: using the branch's text when declared, falling back to the event top level only when undeclared—never mixing facts from another branch or the default top-level storyline. That secret information is true yet known only to informed characters is explained to the Narrative Model by general character constraints. Dynamic events output event ID, summary, and actual time, passing through `地点` when recorded and passing through non-empty `实际参与者` when recorded (so the Narrative Model can distinguish who witnessed and knows it; omitted on participant-less records).

All pending events output under Pending (`待登记`) in resolution order, each in the same full form as an experience, marked as having already occurred, and exempt from budgets.

## Candidates

Because candidate prerequisites depend on which candidates are selected, routing selects candidates first and then experiences. Candidates come from preset events whose effective state is `候选`. An event qualifies if it satisfies at least one of: a core participant is present; the event's `地点` intersects the Location Chain; or the event has no core participants. Events satisfying none are logged in audit and excluded from context.

Candidates sort in order by: belonging to an active event arc first → `地点` intersecting the Location Chain first → present core-participant count desc → `最晚` trigger time asc → event ID codepoint order. Items enter in this order; any item exceeding the count cap or character budget is skipped whole without dropping Character Perspectives.

Each candidate outputs `event_id` (`事件ID`), `title` (`事件标题`), `summary` (`事件概要`), `scope` (`影响范围`), `narrative_conditions` (`叙事条件`), `public_info` (`公开信息`), `trigger_time.latest` (`触发时间最晚`), each branch whose prerequisites hold (with `branch_id`, `branch_conditions`, and `branch_outcomes`), and present characters' Character Perspectives keeping only top-level `character_role`, `entry_conditions`, and `trigger_dialogue` (with `applies_to_branches` intersecting those branches). In independent Background State Update mode (`bookkeeping: true`), to avoid spoiling preset titles and untaken outcomes early, candidates additionally strip `event_id`, `title`, `branches[].branch_id`, and `branches[].branch_outcomes` (internal rendered keys `事件ID`/`事件标题`/`分支[].分支ID`/`分支[].分支结果`), keeping `summary`, `scope`, `narrative_conditions`, `public_info`, `trigger_time.latest`, each branch's `branch_conditions`, and present characters' Character Perspectives (legacy command mode and CLI keep full fields unchanged). Candidates never output `secret_info`, the four `by_branch` (`按分支`) fields, or top-level `knowledge` and `subjective_memory`. Branch-specific overrides for event summary, impact scope, public information, and secret information are never output on candidates—only event top-level fields are read—preventing early leaks from untaken branches.

## Dynamic Foreshadowing

Only when Effective State holds a non-empty `动态伏笔` list does routing run foreshadowing selection and attach `audit.动态伏笔`; when there are no active threads, neither `context.事件` nor `audit` contains a `动态伏笔` key, keeping output clean.

Each active foreshadowing thread is evaluated across five priority levels for its highest matching reason (threads matching none are skipped and logged in audit as `无关联`):

| Priority | Reason | Condition | Tie-Breaker |
|---|---|---|---|
| 1 | Due window (`到期窗口`) | Has `预计时间`, and `now.start >= due.start && now.start < due.end + 7` (due day through 7 days overdue; drops off from overdue day 8 to avoid occupying slots permanently) | `预计时间` start asc → `伏笔ID` codepoint |
| 2 | Mentioned (`点名`) | `伏笔ID` appears in Mention Window | First mention position asc → `伏笔ID` codepoint |
| 3 | Current location (`当前地点`) | `相关地点` contains the direct active landmark (first item of `地点链`) | `更新时间` desc → `伏笔ID` codepoint |
| 4 | Present cast (`在场角色`) | At least one character in `相关角色` is present | Present hit count desc → `更新时间` desc → `伏笔ID` codepoint |
| 5 | Mentioned cast (`提及角色`) | At least one character in `相关角色` is enabled, mentioned in Mention Window, and off-scene | Earliest mention offset asc → `更新时间` desc → `伏笔ID` codepoint |

Sorted threads enter one by one within runtime parameter `动态伏笔 {条数, 字符}` (default `4` items, `1,500` chars); items exceeding count or character cap are skipped whole without truncation and logged in audit. Each output entry includes `伏笔ID`, `内容`, plus `相关角色`, `相关地点`, and `预计时间` whenever non-empty, and adds `状态: 已到期` when matching `到期窗口`. When non-empty, the selected list mounts at `context.事件.动态伏笔`, placed after `候选` and before `待初始化`.

## Rendering

Assembled context is written out as text by rendering. Default rendering uses each section's name as its wrapper tag—for example `<协议>`, `<世界状态>`, `<在场角色>`, `<条目>`, and `<事件>`, plus conditional `<回溯锚点>` and `<回溯记忆>`. Protocol text and World Overview render verbatim; all other sections render as YAML with each item carrying its own name or ID. Tag names live in a single table so adapters may replace them. Machine fields have already been stripped during assembly. Standalone wrapper tags appearing on their own line in source files are rejected by the checker to prevent confusion with rendering boundaries (see Chapter 1 "Files").

## Audit

Inclusions and skips across all sections above are logged in **Audit** (`审计`), a per-turn author-only record that never enters context. Audit records, section by section: selected items and reasons (experiences, candidates, and dynamic foreshadowing also record form: full or perspectives dropped); skipped items and reasons (such as unrelated, over count, over chars, skill unavailable, or missing entry); and usage alongside budget for budgeted sections (experiences, candidates, dynamic foreshadowing when active, present characters, and each entry library). Present characters list each character in final output order with Character Group ID, form (`完整`, `精简`, `最小`, or `异常`), and character count alongside total vs budget so authors can see immediately who stepped down. Audit also records mention results (including disabled mentioned groups) and anomalies (such as profile conflicts, resolution anomalies, or Current Location missing from the location library). When time rewind is enabled, audit additionally attaches `回溯记忆` (`选入` and `总计` counts); cards without time rewind omit that key, and cards without active foreshadowing omit `动态伏笔`, leaving both context and audit byte-identical. Authors use audit logs to trace why any item entered or missed context.

## Sample Walkthrough

The following single turn from the sample *Romance of the Three Kingdoms* illustrates these rules.

### Input

Sealing with opening plan `榜前长叹` (`中平001年04月02日`), setting Current Location to `涿县` / `张榜处` via `写场景`, and marking `刘备` and `张飞` present (both initialize via `出场自动`), with these two recent messages:

```text
玄德公且看此榜，关云长适才在店中相候。
城外涿县义军已备齐干粮，只待公与翼德赴张飞庄一议。
```

Runtime parameters use defaults. All seven standard sections are populated, rendering to 9,567 characters total (including wrapper tags and newlines): Protocol text `4,371`, World Overview `473`, Current World State `329`, Present Characters `1,561`, Mentioned Characters `71`, Entries `282`, and Events `2,468`. Among budgeted sections, experiences use `1,283` of `3,000` chars (`6` items), candidates use `697` of `4,000` chars (`1` item), locations use `127` of `1,500`, factions use `116` of `1,500`, and equipment uses `0`.

### Scene and Characters Example

Current World State writes Current Time `中平001年04月02日`, Current Location `涿县` / `张榜处`, player character `{角色组ID: 玩家, 显示名: 玩家}`, 9 plot flags, and active event arc `榜文聚义` (with its overview and two confirmed events `幽州出榜招军` and `榜行涿县引刘备`). There are no pending items.

Present Characters list `玩家`, `刘备`, and `张飞` in order. `玩家` uses an empty custom profile, sits first marked `玩家扮演: true` with display name `玩家`, and has no Session State; `刘备` has just auto-initialized with current ability `勇力: 骁勇` and Session State `关系.卢植: 师生` plus `身份: [汉室宗亲（中山靖王刘胜之后）]`; `张飞` has current ability `勇力: 绝伦`. The Mention Window covers both messages: `关云长` in message 1 is an alias of `关羽`, who is enabled and off-scene, so `关羽` enters Mentioned Characters with only Character Group ID, display name, and aliases; `玄德` in message 1 and `翼德` in message 2 refer to already-present `刘备` and `张飞` and are not listed separately.

### Entries

The location library selects `涿县` (`44` chars) and parent `幽州` (`38` chars) via the Location Chain, plus `张飞庄` (`45` chars) mentioned in message 2, totaling `127` chars; the faction library selects `涿县义军` (`116` chars) mentioned in message 2, totaling `116` chars. The word `涿县` appearing in message 2 was already selected via the Location Chain and is not double-counted. If Session State held equipment or referenced entries, those would be selected ahead of both the Location Chain and mentions; in a card declaring a skill library, only skill entries available to at least one present character expand, while unavailable ones are logged in audit and skipped.

### Event Budget Example

One candidate (`榜前定交`) qualifies because core participants `刘备` and `张飞` are present, attaching eligible branch `定交` plus Zhang Fei's (3 trigger-corpus items) and Liu Bei's (1 trigger-corpus item) roles and trigger corpora (`697` chars total), omitting character knowledge and subjective memory.

The confirmed-experience pool contains 44 events. `榜行涿县引刘备` (`227` chars) enters at top priority **candidate prerequisite** because candidate `榜前定交`'s prerequisites require it; `宗支遗涿` (`178` chars) enters via **current location** (`涿县`); `游学师承` (`213` chars), `童言异兆` (`244` chars), `桑树之兆` (`215` chars), and `家世孤幼` (`206` chars) enter via **present-cast experience**; the remaining 38 confirmed events are skipped as unrelated. Tightening the experience character budget drops an experience's Character Perspectives first before trying again; if it still does not fit, the whole item is skipped and logged in audit.
