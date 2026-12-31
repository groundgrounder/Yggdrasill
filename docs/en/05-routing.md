# Routing

**Context Routing** (`路由`) is a read-only per-turn calculation inside the Core Engine that assembles context immediately before the Narrative Model generates a reply. Chapter 4 explained how it reads **Effective State** once per turn via the Protocol. This chapter covers context sections, present characters, mention detection, entry bodies, confirmed experiences, candidates, dynamic foreshadowing, rendering, and audits, ending with a single-turn *Romance of the Three Kingdoms* walkthrough. Exact output fields, audit keys, and runtime parameters live in the [Routing Reference (Chinese)](../参考/路由.md). Routing never mutates state; identical Worldbook, Session State, messages, and parameters always yield identical context. Independent Background State Update calls use their own prompts and do not invoke routing (see Chapter 6).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/vis-routing-en-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="../assets/vis-routing-en-light.svg">
  <img alt="Yggdrasill single-turn context routing and three-level preset inheritance pipeline diagram" src="../assets/vis-routing-en-light.svg" width="100%">
</picture>

## Context Layout

Routing takes three inputs: Session Variables, recent messages (oldest to newest), and runtime parameters. It emits two outputs: **Context** (for the model) and **Audit** (author-only). Context has seven standard sections plus two conditional time-rewind sections (empty sections omitted):

| # | Section | Budget |
|---|---|---|
| 1 | Protocol text | Unlimited |
| 2 | World Overview | Unlimited |
| 3 | Current World State | Unlimited |
| 4 | Present Characters | Full headcount and character budget (steps down full → compact → minimal) |
| 5 | Mentioned Characters | Unlimited |
| 6 | Entries | Per-library character budget |
| 7 | Events: confirmed experiences, pending, candidates, dynamic foreshadowing, pending initialization | Count and character budgets on experiences, candidates, and foreshadowing; pending and pending init unlimited |
| 8 | Rewind Anchor (optional) | Unlimited |
| 9 | Rewind Memory (optional) | Unlimited (FIFO-truncated on write by `私密记忆上限`) |

- **Protocol text**: Selected verbatim from the two pack-time rendered variants (Background State Update on vs off), ordered variable rules → general character constraints → roleplay guidelines (plus conditional Time Rewind rules when enabled).
- **World Overview**: Top-level `世界概况/*.txt` in filename codepoint order, followed by `世界概况/世界线/{worldlineID}/*.txt` when applicable.
- **Current World State**: Current Time, Current Location, player identity (`{角色组ID, 显示名}` when non-empty), plot flags, populated Layer 2 world fields, **active event arcs** relevant to this session (containing a player/present participant, a live-session confirmed event, a world-level event, a selected candidate/pending event, or a mention hit; ordered by arc ID codepoint with overview and confirmed events written `title: branch outcome`, preferring dynamic `显示标题`; omits raw `事件串ID` under independent `bookkeeping: true` to avoid title spoilers), and pending items. Never exposes `时间回溯.当前存档点`.
- **Rewind Anchor (`<回溯锚点>`)**: Emitted only when time rewind is enabled and a checkpoint provides time or location; exposes objective `回溯锚点时间` and `回溯锚点地点` plus fixed narrative guidance without leaking checkpoint name or notes.
- **Rewind Memory (`回溯记忆`)**: Emitted only when time rewind is enabled, `私密记忆` is non-empty, and at least one memory's subject is currently on-scene.

**Runtime parameters** sit outside all five layers under `运行参数` in `<project>/yggdrasill.yaml` (unknown keys or non-integer/negative values error):

- Confirmed experiences: `6` items / `3,000` chars
- Candidates: `4` items / `4,000` chars
- Dynamic foreshadowing: `4` items / `1,500` chars
- Present characters: `6` full / `12,000` chars
- Entries: `1,500` chars per library (overridable per library)
- Mention Window: `2` messages

Budgets measure JSON-serialized Unicode code points (not tokens) per section, never capping the whole prompt.

## Present Cast

Lists enabled Character Groups treated as present plus custom `玩家`. The player-controlled character (custom `玩家` or played group) always outputs **first**, followed by others in group ID codepoint order.

Full entries include: `角色组ID`, `显示名`, derived age (omitted if missing or negative), merged active profile (`基本信息` + `角色印象`, machine fields stripped, keeping skill supplements only for available skills), current abilities, available skills (plus `自定义技能` for player), session state (Layer 2 fields, equipment, non-empty `体貌变化`, non-default `存亡`; excludes presence, location, ability dimensions, removal records, and initialized flag), and held `自定义装备` descriptions. Player-controlled characters carry `玩家扮演: true` so the model never decides their words or actions.

Headcount and character budgets fill in priority order: player first, then mentioned on-scene groups (by first mention), then remaining groups by codepoint order. When over budget, characters step down **full** → **compact** (identity, age, `玩家扮演`, state, abilities/skills, `姓名`/`称号`/`性别`/`种族`, `核心身份`, `表现禁区`) → **minimal** (`角色组ID`, `显示名`, age, `玩家扮演`, state), never dropping anyone off-scene. Profile conflicts/anomalies emit ID and display name only (plus `玩家扮演: true` if player) and log an audit error. Explicit-confirmation groups with initialization previews also appear under pending initialization in Events.

## Mention Detection

Within the last N messages (`提及窗口`, default 2), routing performs verbatim substring scans (no tokenization) for:

- Character groups: group and selected-variant display names and aliases
- Entries: ID and `名称`
- Preset events: event ID, `事件标题`, and optional confirmed `显示标题`
- Dynamic events: event ID and optional `关键词`
- Active dynamic foreshadowing: `伏笔ID`

Enabled off-scene mentioned groups enter **Mentioned Characters** with ID, display name, and aliases only (sorted by first mention). Disabled mentioned groups are logged in audit and skipped.

## Entries

Relevant entry bodies draw from three sources in order (deduplicated, first source wins):

1. **Session-state references** from present characters (equipment, faction offices, talent skills—skipping custom player equipment IDs so no bogus missing-entry audit fires).
2. **Location Chain**: active landmark upward through ancestors.
3. **Mentions** within the Mention Window (by first mention).

Skills must be available to at least one present character. Category libraries prepend root + category notes files once each; hierarchical libraries prepend root notes only (notes share the library budget). Overflowing items skip whole without truncation.

### Spatial Slice

Routing strips `坐标`, `独立空间`, `通道`, and `底图` from location entries (and `底图` from `地点/地点.txt`). Whenever `设定/空间.yaml` exists or any location defines coordinates/routes and the active landmark is in the location library, routing appends a **spatial slice** summarizing current hierarchy, nearby exits, child areas, and character distribution (directions, distances, travel times). Under tight location budgets, character distribution drops first, then the whole slice. Cards without spatial data remain byte-identical.

## Confirmed Experiences

Routing selects **confirmed experiences** (preset and dynamic events with status `1`, excluding `初次登场·` and pending events) after selecting candidates, ranking each event by its highest matching reason:

| Priority | Reason | Condition |
|---|---|---|
| 1 | Mentioned | Event ID, preset title, confirmed `显示标题`, or dynamic keyword appears in Mention Window |
| 2 | Candidate prerequisite | Positive reference on a satisfied prerequisite path of a selected candidate |
| 3 | Recent dynamic | Up to `min(2, floor(maxItems / 2))` newest dynamic events with a present participant or no specific participants (world-level dynamic) |
| 4 | Current location | Preset `地点` includes the direct active landmark (no ancestor bleed), or dynamic `地点` matches it |
| 5 | Shared experience | `>= 2` actual participants are present |
| 6 | Present-cast experience | `>= 1` actual participant is present |
| 7 | Mentioned-cast dynamic | Dynamic event involving an enabled, mentioned, off-scene group |

Tie-breakers: mentions by first appearance; recent dynamic by actual time desc → has present cast → write order desc → present count desc → ID codepoint; others by present count desc → actual time desc → ID codepoint. Items exceeding count cap skip. Items exceeding character budget drop Character Perspectives first, then skip whole. Selected experiences output sorted chronologically (`actualTime` asc, ID codepoint).

Preset experiences emit ID (omitted in `bookkeeping: true` mode), title (preferring `显示标题`), summary, impact scope, actual time, branch outcome, public info, applicable on-scene Character Perspectives (with `按分支` overrides applied), and secret info only when at least one actual participant or applicable perspective owner is present. Dynamic events emit ID, summary, actual time, optional `地点`, and non-empty `实际参与者`. All pending events output in full under **Pending** (`待登记`) outside budgets.

## Candidates

Preset events in **candidate** state qualify if they have a present core participant, intersect the Location Chain, or have no core participants. They sort by: active arc membership → Location Chain intersection → present core count desc → `latest` asc → ID codepoint. Overflow skips whole without dropping perspectives.

Each candidate outputs ID, title, summary, impact scope, Narrative Condition, public info, `latest`, eligible branches (ID, condition, outcome), and on-scene top-level Character Perspectives (`角色定位`, `介入条件`, trigger corpus). Under `bookkeeping: true`, candidates additionally strip `事件ID`, `事件标题`, `分支[].分支ID`, and `分支[].分支结果` to prevent pre-spoiling preset titles or unchosen endings. Secret info, `按分支` overrides, top-level knowledge, and subjective memory never appear on candidates.

## Dynamic Foreshadowing

When `动态伏笔` is non-empty, routing selects active threads by highest matching reason:

| Priority | Reason | Condition | Tie-breaker |
|---|---|---|---|
| 1 | Due window | `预计时间` set and `now.start >= due.start && now.start < due.end + 7` | Due start asc → ID codepoint |
| 2 | Mentioned | `伏笔ID` appears in Mention Window | First mention asc → ID codepoint |
| 3 | Current location | `相关地点` contains direct landmark | Updated desc → ID codepoint |
| 4 | Present cast | `>= 1` `相关角色` present | Present count desc → updated desc → ID codepoint |
| 5 | Mentioned cast | `>= 1` `相关角色` enabled, mentioned, off-scene | First mention asc → updated desc → ID codepoint |

Selected threads fit within `动态伏笔` budget (default `4` / `1,500` chars), skipping whole on overflow and emitting `状态: 已到期` when in the due window. When no active threads exist, the `动态伏笔` key is omitted from both context and audit.

## Rendering

Rendering wraps sections with default tags (`<协议>`, `<世界状态>`, `<在场角色>`, `<条目>`, `<事件>`, plus conditional `<回溯锚点>` and `<回溯记忆>`). Protocol text and World Overview render verbatim; structured sections render as YAML with explicit names/IDs. Adapters may swap tag names via a centralized table. Standalone wrapper tags in source files error during checking.

## Audit

The author-only **Audit** records per section: selected items and reasons (plus full vs stripped-perspective form), skipped items and reasons (unrelated, over count, over chars, skill unavailable, missing entry), usage vs budget totals, per-character present-cast form (`完整`/`精简`/`最小`/`异常`) and char count, mention hits (including disabled groups), anomalies (profile conflicts, missing landmarks), and conditional `回溯记忆` / `动态伏笔` keys.

## Sample Walkthrough

### Input

Sealing *Romance of the Three Kingdoms* at `榜前长叹` (`中平001年04月02日`), setting Current Location to `涿县` / `张榜处` with `刘备` and `张飞` present (auto-initialized via `出场自动`), and passing these two recent messages:

```text
玄德公且看此榜，关云长适才在店中相候。
城外涿县义军已备齐干粮，只待公与翼德赴张飞庄一议。
```

Under default runtime parameters, all seven standard sections render to **9,567 characters** (including wrapper tags and newlines): Protocol text `4,371`, World Overview `473`, Current World State `329`, Present Cast `1,561`, Mentioned Characters `71`, Entries `282`, and Events `2,468`. Budgeted usage: experiences `1,283 / 3,000` (6 items), candidates `697 / 4,000` (1 item), locations `127 / 1,500`, factions `116 / 1,500`, equipment `0`.

### Scene and Characters

Current World State emits `中平001年04月02日`, location `涿县` / `张榜处`, player `{角色组ID: 玩家, 显示名: 玩家}`, 9 plot flags, active arc `榜文聚义` (with overview and confirmed events `幽州出榜招军` and `榜行涿县引刘备`), and no pending items.

Present Cast emits `玩家` first (`玩家扮演: true`, empty custom profile, no Session State), `刘备` (`勇力: 骁勇`, `关系.卢植: 师生`, `身份: [汉室宗亲（中山靖王刘胜之后）]`), and `张飞` (`勇力: 绝伦`). In the Mention Window, `关云长` matches off-scene enabled `关羽` (emitted under Mentioned Characters with ID, display name, and aliases only), while `玄德` and `翼德` match already-present `刘备` and `张飞`.

### Entries

The location library pulls `涿县` (`44` chars) and parent `幽州` (`38` chars) from the Location Chain, plus `张飞庄` (`45` chars) from mention (`127` chars total). The faction library pulls `涿县义军` (`116` chars) from mention. The second mention of `涿县` deduplicates against the Location Chain. Session-state references (such as held equipment) would precede both; in cards with a skill library, only skills available to at least one present character expand.

### Event Budgets

One candidate (`榜前定交`, `697` chars) qualifies because core participants `刘备` and `张飞` are present, carrying branch `定交` plus Zhang Fei's (3 items) and Liu Bei's (1 item) roles and trigger corpora—omitting knowledge and subjective memory.

Out of 44 confirmed events in the pool: `榜行涿县引刘备` (`227` chars) enters via **candidate prerequisite**; `宗支遗涿` (`178` chars) enters via **current location** (`涿县`); `游学师承` (`213` chars), `童言异兆` (`244` chars), `桑树之兆` (`215` chars), and `家世孤幼` (`206` chars) enter via **present-cast experience**; the remaining 38 are skipped as unrelated. Tightening the experience character budget drops Character Perspectives before skipping an entire item.
