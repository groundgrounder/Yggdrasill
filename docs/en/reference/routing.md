# Reference: Routing

This document lists every context section, output field, audit record, runtime parameter, and wrapper tag. See Chapter 5 ("Context Routing") for conceptual explanations.

The table below applies only to pre-generation context for the Narrative Model. Independent Background State Update calls use their own system and user prompts, do not run routing, and neither merge nor reuse this context (see Chapter 6).

## Context

| Order | Section | Content | Budget |
| --- | --- | --- | --- |
| 1 | Protocol text | Variable update rules, general character constraints, and roleplay guidelines generated from templates; selects the variant matching the Background State Update toggle | Unlimited |
| 2 | World Overview | Raw text of top-level files under `overview/` (legacy `世界概况/`) in filename codepoint order; for multi-worldline cards, `overview/worldlines/{worldlineID}/*.txt` (if present) appends after the shared overview | Unlimited |
| 3 | Current world state | See [Output Fields](#output-fields) | Unlimited |
| 4 | Present characters | Characters treated as present; the player-controlled character ranks first when present, followed by remaining groups in ID codepoint order | Full headcount and character budget; steps down per character to compact or minimal when exceeded |
| 5 | Mentioned characters | Enabled, off-scene character groups mentioned within the mention window, ordered by first occurrence | Unlimited |
| 6 | Entries | Grouped in entry-library declaration order; within each library, ordered by selection order | Characters per library |
| 7 | Events | Confirmed experiences, pending events, candidates, dynamic foreshadowing (when matched), and pending initializations | Counts and characters for experiences, candidates, and dynamic foreshadowing; unlimited for pending events and pending initializations |
| 8 | Rewind anchor | Optional: emitted when time rewind is enabled and the checkpoint provides time or location | Unlimited |
| 9 | Rewind memory | Optional: emitted only when time rewind (`settings/time-loop.yaml`) is enabled and private memories exist for present subjects | Unlimited (FIFO-trimmed on write by `private_memory_limit` / `私密记忆上限`) |

Empty sections are omitted. Character counts equal the number of Unicode code points after JSON serialization; section usage is the sum of included items.

## Output Fields

| Section | Per-Item Output | Ordering | When Over Budget |
| --- | --- | --- | --- |
| Current world state | Current time, current location, player character (when non-empty, outputs `{角色组ID, 显示名}` placed after current location and before plot flags, or after current time when current location is absent), plot flags, populated Layer 2 world fields (never exposes `时间回溯.当前存档点`), active event arcs relevant to the session (matching any of: a confirmed event has the player or a present character as an actual participant, a confirmed event occurred during this session, a confirmed coreless world event belongs to it, a selected candidate or pending event belongs to it, or the mention window references the arc ID or a member event), each with its overview and confirmed events formatted as `事件标题：分支结果` (preferring record `显示标题`; omits raw `事件串ID` in independent background update mode), and pending items verbatim | Arcs by ID codepoint order; events within each arc by actual time | |
| Present character: full | Character group ID, display name, age, active profile's basic info (merged group baseline and stage delta, or stage file directly in single-layer mode) and Character Voice & Persona, current abilities, available skills (players also include `自定义技能`), session state (plus descriptions of currently held session `自定义装备`); player-controlled characters (custom or existing) always set `玩家扮演: true` | See [Context](#context) | Steps down when full headcount is reached or characters do not fit |
| Present character: compact | Character group ID, display name, age, `玩家扮演`, session state, current abilities, available skills (players also include `自定义技能` and descriptions of currently held `自定义装备`); profile keeps only `姓名`, `称号`, `性别`, `种族` from basic info and `核心身份`, `表现禁区` from Character Voice & Persona (empty submaps omitted) | See [Context](#context) | Steps down to minimal if characters still do not fit |
| Present character: minimal | Character group ID, display name, age, `玩家扮演`, session state; omits profile, current abilities, available skills, custom skills, and custom equipment descriptions | See [Context](#context) | Always keeps present identity |
| Present character: profile conflict or anomaly | Character group ID, display name (still sets `玩家扮演: true` if player-controlled) | See [Context](#context) | |
| Present character: custom player | Group ID `玩家`, display name, age, `玩家扮演: true`, player profile from opening setup, current abilities, available skills, `自定义技能`, session state, and descriptions of currently held `自定义装备`; compact mode keeps only `姓名`, `称号`, `性别`, `种族` (omits if empty after trimming) | 1st | |
| Mentioned character | Character group ID, display name, aliases | First occurrence | |
| Entry | Entry body; category-based libraries attach library notes files from each enclosing directory level (library root notes first, each emitted once); hierarchical libraries attach root notes only | Selection order | Skips the whole entry and tries the next |
| Confirmed experience | Event ID (preset events omit it in independent background update mode; dynamic events keep it), event title (preferring record `显示标题`), event summary, impact scope, actual time, branch outcome of the taken branch, public info, Character Perspectives of present characters; secret info is emitted only when an actual participant is present or a present character has an applicable Character Perspective; the four text fields override from the taken branch and fall back to top level when undeclared. Dynamic events emit event ID, summary, actual time, `地点` (when present), and `实际参与者` (when non-empty) | Admitted by priority; emitted by actual time ascending, then event ID codepoint order | Drops Character Perspectives first; skips whole item if still over budget |
| Pending event | Same full shape as confirmed experience (secret info similarly omitted when no actual participant is present and no present character has a Character Perspective; independent background update mode similarly prefers `显示标题` and omits preset `事件ID`), additionally marked as already occurred | Resolution order | Unlimited |
| Candidate | Event ID, event title, event summary, impact scope, Narrative Condition, public info, latest trigger time, `分支ID`/`分支条件`/`分支结果` for each branch whose prerequisites pass, and Character Perspectives of present characters; reads top-level event text only (no branch-specific text). In independent background update mode (`bookkeeping: true`), additionally strips `事件ID`, `事件标题`, `分支[].分支ID`, and `分支[].分支结果` (retaining `事件概要` and `分支[].分支条件`) | See [Candidate Ordering](#candidate-ordering) | Skips the whole entry |
| Dynamic foreshadowing | `伏笔ID`, `内容`, plus non-empty `相关角色`, `相关地点`, and `预计时间`; additionally marks `状态: 已到期` when inside the due window; placed after candidates and before pending initializations; omitted when no active or matched items exist | See [Dynamic Foreshadowing Selection Ordering](#dynamic-foreshadowing-selection-ordering) | Skips the whole entry |
| Pending initialization | Character group ID, profile ID, previewed initial abilities and equipment | Order of present characters | Unlimited |
| Rewind anchor | Fixed narrative guidance `说明`, `回溯锚点时间`, and `回溯锚点地点` (landmark, scene), outputting time and location only when set. Checkpoint `名称` and `说明` are never passed through. Narrative prose uses the anchor only when rewind triggers | | Unlimited |
| Rewind memory | `说明`, `累计回溯次数`, `记忆` (keeps only items whose `主体` is present); omitted entirely when disabled or when no visible items exist | By turn order (matching `私密记忆` storage order) | Unlimited (FIFO-controlled by `私密记忆上限`) |

| Field | Derivation |
| --- | --- |
| Age | Current time year minus birth year; omitted when either birth year or current time is absent |
| Session state | Layer 2 character fields, equipment, non-empty `体貌变化`, and non-default (not `存续`) `存亡` |
| Display name | Checks selected variant's display name, then character group's display name, then character group ID; custom players use profile `姓名`, defaulting to `玩家` |
| Pending initialization | Lists only present characters using explicit-confirmation initialization that have a pending initialization preview |
| Character Perspective | Confirmed experiences and pending events apply the taken branch's `按分支`, overriding top-level `角色概要` and `角色定位`, and merging/appending `角色知情` and `主观记忆`. Candidates read only top-level `角色定位`, `介入条件`, and `事件触发语料`; all four branch subfields are omitted |

## Entry Sources

| Order | Source | Content |
| --- | --- | --- |
| 1 | Session-state references | Values and map keys in present characters' session state and set dimensions that reference an entry library per declarations (session `自定义装备` does not look up the equipment library), ordered by present character, field declaration, and value |
| 2 | Location chain | Landmark of the current location and each enclosing ancestor upward |
| 3 | Mentions | Entries whose ID or name appears in the mention window, ordered by first occurrence |

Each entry is selected once, credited to the earliest matching source. Skills must additionally be available to at least one present character.

### Space Slice

Location entries omit the four space fields (`coords`, `isolated_space`, `channels`, `basemap`), and root notes omit `basemap`. When space is declared or any location carries `coords` or `channels`, routing attempts to append `{空间切片: …}` at the end of `条目.地点`, centered on the current direct landmark. The current location chain runs from root to focus. Nearby nodes and passages list up to six entries by equivalent path distance or straight-line distance, expanding direct children one level. Character distribution lists only nearby enabled, living (`alive` / `存续`) characters, excluding present characters. Writing only `isolated_space` or `basemap` does not trigger a space slice.

## Confirmed Experience Reasons

The candidate pool consists of preset and dynamic events with status `1` in Effective State, excluding first-appearance initialization records and pending events.

| Priority | Reason | Condition |
| --- | --- | --- |
| 1 | Mentioned (`点名`) | Mention window contains the event ID, preset event title, confirmed preset event `显示标题`, or a dynamic event keyword |
| 2 | Candidate prerequisite (`候选前置`) | Positively referenced on a satisfied path of a selected candidate's prerequisites |
| 3 | Recent dynamic (`近期动态`) | Did not match mentioned or candidate prerequisite, and is a dynamic event from this session with at least one present actual participant or no specific participants (world-level); capped at `min(2, floor(经历.条数 / 2))` items |
| 4 | Current location (`当前地点`) | Preset event locations include the current direct landmark (does not propagate to ancestors), or dynamic event `地点` equals the current direct landmark |
| 5 | Shared experience (`共同经历`) | At least two actual participants are present |
| 6 | Present character experience (`在场者经历`) | At least one actual participant is present |
| 7 | Mentioned character experience (`提及角色经历`) | Dynamic events only: actual participants include an enabled, off-scene character group mentioned in the mention window |

Within the same reason: mentioned orders by first occurrence; recent dynamic orders by actual time descending, then having present participants before participant-free world-level dynamic events, then reverse write order (newer writes first), then present actual participant count descending, then event ID codepoint order (recent-dynamic quota uses this same order; older dynamic events beyond the cap fall back to current location, shared experience, present character experience, or mentioned character experience); all other reasons order by present actual participant count descending, then actual time descending, then event ID codepoint order.

## Candidate Ordering

The candidate pool consists of preset events whose effective status is candidate. Events qualify if a core participant is present, locations intersect the location chain, or they have no core participants.

| Order | Criterion |
| --- | --- |
| 1 | Belongs to an active event arc first |
| 2 | Locations intersect the location chain first |
| 3 | Number of present core participants descending |
| 4 | Latest trigger time ascending |
| 5 | Event ID codepoint order |

## Dynamic Foreshadowing Selection Ordering

Runs only when Effective State contains a non-empty `动态伏笔` list; when no active foreshadowing exists, neither context nor audit includes the `动态伏笔` key.

| Priority | Reason | Condition | Tie-Breaking |
| --- | --- | --- | --- |
| 1 | Due window (`到期窗口`) | Has `预计时间` with `当前时间起点 >= 预计时间起点` and `< 预计时间终点 + 7` (exits automatically starting day 8 overdue to prevent permanent occupation) | `预计时间` start ascending -> `伏笔ID` codepoint |
| 2 | Mentioned (`点名`) | Mention window contains `伏笔ID` | First mention position ascending -> `伏笔ID` codepoint |
| 3 | Current location (`当前地点`) | `相关地点` contains the current direct landmark (first item of the location chain) | `更新时间` descending -> `伏笔ID` codepoint |
| 4 | Present character (`在场角色`) | At least one character in `相关角色` is present | Present hit count descending -> `更新时间` descending -> `伏笔ID` codepoint |
| 5 | Mentioned character (`提及角色`) | At least one character in `相关角色` is an enabled, off-scene character group mentioned in the mention window | Earliest mention position of the character ascending -> `更新时间` descending -> `伏笔ID` codepoint |

## Audit

| Section | Included | Skip Reasons | Other |
| --- | --- | --- | --- |
| Experiences | Event ID, reason, form (full or summary with Character Perspectives dropped), characters | Unrelated, over count, over characters | Character usage, budget |
| Candidates | Event ID, reason, form, characters | Unrelated, over count, over characters | Character usage, budget |
| Dynamic foreshadowing (only when active items exist) | `伏笔ID`, reason, form, characters | Unrelated, over count, over characters | Character usage, budget; key omitted from audit when none are active |
| Entries, per library | Entry ID, reason, characters | Missing entry, unavailable, empty body, over characters | Character usage, budget |
| Present characters | Per character in final output order: character group ID, form (full, compact, minimal, anomaly), characters | | Character usage, full headcount and character budgets |
| Mentions | Character groups, entries, and events (each with first occurrence position), plus mentioned but disabled character groups | | |
| Anomalies | | | Profile conflicts, profile anomalies, current location absent from location library, event anomalies (with event ID) |
| Rewind memory (enabled cards only) | Included count | | Total count; key omitted from audit when time rewind is disabled |

Space slices count toward `条目字符.地点` (using the default budget when unset). When over budget, routing drops `角色分布` and retries. On success, `审计.条目.地点.选入` records entry ID and reason `空间切片` with actual character count and adds to usage. If still over budget, `略过` records entry ID `空间切片` with reason `超出字符`.

## Runtime Parameters

Stored in `yggdrasill.yaml` at the project root, containing only the single key `settings` (or legacy alias `运行参数`). Defaults apply when omitted. Values must be non-negative integers; unknown keys raise an error.

| Key (English) | Legacy Alias | Default | Purpose |
| --- | --- | --- | --- |
| `settings.experiences.count` | `经历.条数` | 6 | Maximum number of confirmed experiences |
| `settings.experiences.chars` | `经历.字符` | 3000 | Character budget for confirmed experiences |
| `settings.candidates.count` | `候选.条数` | 4 | Maximum number of candidate events |
| `settings.candidates.chars` | `候选.字符` | 4000 | Character budget for candidate events |
| `settings.foreshadowing.count` | `动态伏笔.条数` | 4 | Maximum number of dynamic foreshadowing entries |
| `settings.foreshadowing.chars` | `动态伏笔.字符` | 1500 | Character budget for dynamic foreshadowing entries |
| `settings.present_characters.full_count` | `在场角色.完整人数` | 6 | Maximum number of present characters allowed in full form (player prioritized) |
| `settings.present_characters.chars` | `在场角色.字符` | 12000 | Character budget for present characters; steps down per character to compact or minimal when exceeded |
| `settings.entry_chars.default` | `条目字符.默认` | 1500 | Default character budget per entry library |
| `settings.entry_chars.{library}` | `条目字符.{库名}` | Same as default | Character budget for a specific library (must be a declared entry library) |
| `settings.mention_window` | `提及窗口` | 2 | Number of recent messages scanned for mentions |

## Wrapper Tags

| Section | Default Tag | Content Format |
| --- | --- | --- |
| Protocol text | `<协议>` | Raw text |
| World Overview | `<世界概况>` | Raw text |
| Current world state | `<世界状态>` | YAML |
| Present characters | `<在场角色>` | YAML |
| Mentioned characters | `<被提及角色>` | YAML |
| Entries | `<条目>` | YAML |
| Events | `<事件>` | YAML |
| Rewind anchor | `<回溯锚点>` | YAML (emitted only when time rewind is enabled and an objective anchor is available) |
| Rewind memory | `<回溯记忆>` | YAML (emitted only when time rewind is enabled and visible private memories exist) |

Sections are separated by blank lines. Tag names may be replaced by an adapter.
