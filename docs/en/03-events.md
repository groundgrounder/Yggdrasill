# Events

Events are the units of change in Session State. Chapter 1 introduced how preset events declare trigger windows, prerequisites, core participants, branches, mutation tables, and confirmation policies. This chapter details time, prerequisites, branches, mutations, confirmation, classification, Character Perspectives (`角色位置`), Event Trees, Event Arcs, `if` lines, openings, and the `ygg if` view, closing with *Romance of the Three Kingdoms* walkthroughs. Full field tables live in the [Event Reference (Chinese)](../参考/事件.md).

Each preset event sits under `历史/事件/{eventID}/` with model-facing `事件.txt` and per-character perspectives under `角色/`. Event fields fall into three groups:

- **Structural fields**: `事件ID`, `触发时间`, `地点` (location IDs used for scene relevance and preventing live-play physical duplication when a core participant travels with the player elsewhere—never a prerequisite), `确认策略`, `核心参与者`, `门槛`, `默认分支`, `分支` (each containing `变化`), and author-only `关联事件`.
- **Classification fields**: `主类型`, `标签`, and `事件结果` (see "Classification").
- **Text fields**: `事件标题` (title), `事件概要` (one-line summary), `影响范围` (impact scope), `叙事条件` (Narrative Condition), `公开信息` (public info), and `隐秘信息` (secret info, true facts withheld during the candidate stage).

Use neutral, in-world event IDs and titles naming the action, turning point, or outcome rather than one character's POV. Identity shifts belong in branch mutation tables, not standalone events. Static prose never records session confirmation status.

## Time

`触发时间` uses the Layer 2 calendar format (year or day; never bare month) with `最早` (earliest) and required `最晚` (latest). The inclusive interval `[earliest.start, latest.end)` is the event's **trigger window**. Before `earliest`, the event is not yet reached; inside the window, it may become a candidate; past `latest`, auto-confirm events with passing prerequisites and an eligible branch become **pending** (`待登记`), while all others are excluded. Events carry no multi-period duration—spans belong in Event Arcs.

When an event's prerequisites require another event's confirmation, the required event is a **Prerequisite Event** (`前置事件`). Its `latest` cannot fall after the dependent event's `latest`. The checker evaluates every prerequisite path (comparing interval starts, treating years as day 1): if all paths have `prereq.earliest > dependent.latest`, it errors with prerequisite-out-of-window; if all paths have `prereq.latest > dependent.latest`, it reports chronological reversal. For example, in *Three Kingdoms*, `榜前定交` depends on `榜行涿县引刘备` (`中平001年04月01日`). Setting `榜前定交`'s `latest` to bare year `中平001年` fails because its start (`01月01日`) precedes `04月01日`; setting `中平001年04月02日` (or `中平001年12月30日`) passes.

When a later event's mutation satisfies an earlier event's prerequisite, that is **Chronological Reversal** (`倒流`). Sealing raises a chronological conflict; pending registration excludes the event as expired.

## Prerequisites

Prerequisites and profile activation conditions share **Condition** syntax: single-key mappings whose key is either one of 12 Layer 1 condition types or a combinator (`all`, `any`, `none` with non-empty lists). Top-level `门槛` governs the event; branch `门槛` governs the branch (omitted = always true).

| Condition | Parameters | True When |
|---|---|---|
| `角色启用` | `角色组ID` | Group is enabled in this session |
| `角色版本` | `角色组ID`, `版本ID` | Group is enabled with that variant |
| `事件确认` | `事件ID`, optional `分支ID` | Event is confirmed or pending (matching branch if given) |
| `事件串状态` | `事件串ID`, `状态` | Arc status is not started, active, or completed |
| `当前时间` | `比较`, `值` | `<` when `now.end <= value.start`; `>=` when `now.start >= value.start` |
| `剧情标记` | `标记ID`, `比较`, `值` | Flag value equals or does not equal `值` |
| `角色状态` | `角色组ID`, `字段`, `属于` | Declared enum/location field matches any listed value |
| `同处` | `>= 2` `角色组ID`s | All listed groups share the same location |
| `角色已出场` | `角色组ID` | Group has appeared (see Chapter 2) |
| `当前场景` | `地标`, `场景` | Current Location landmark and scene both match |
| `在场实力人数` | `最低实力`, `最少人数`, optional excluded groups | Treated-as-present cast meeting minimum overall power reaches count |
| `世界线` | `世界线ID` | Session uses that worldline |

Evaluation yields **true**, **false**, or **unknown** (three-valued Kleene logic):

- Pre-sealing or missing state evaluates to `unknown`.
- `all`: false if any false; else unknown if any unknown; else true.
- `any`: true if any true; else unknown if any unknown; else false.
- `none`: negation of `any` (`!unknown === unknown`).
- Gates treat `unknown` as false.
- `同处` returns false if any group is disabled, unknown if any location is unknown.
- `在场实力人数` returns unknown when below threshold and someone lacks an overall power value.

`角色状态` accepts declared enum fields or `所在` (checking location containment against listed location IDs), never numeric or free-text fields. Conditions relying on undeclared libraries or dimensions (such as `在场实力人数` without an overall power dimension) are unavailable.

`事件确认` under `none` expresses permanent **exclusion** (`排斥`), not chronological ordering (excluded from prerequisite timing checks). Once event A confirms relying on `none: B`, B may never confirm later (enforced by the pre-commit Exclusion Check, Chapter 4). If A's gate is `any(none(B), C)` and C already confirmed, A no longer depends on excluding B, so B may still confirm. To express "before event X," use `当前时间` or `事件串状态`.

Event confirmations outside `none` (or under an even number of `none` blocks) are **Positive References** (`正向引用`). Prerequisite events, arc starts/dependencies, and candidate prerequisites inspect positive references only.

Because Timeline Sealing runs with no active scene or present cast, `当前场景` and `在场实力人数` are **sealing-unevaluable conditions**; only `仅作候选` events may use them.

## Branches

Each branch carries a unique `分支ID`, optional `门槛`, `分支条件` (Narrative Condition distinguishing branches), `分支结果` (outcome text), and `变化` (mutation table).

Branches may optionally override `事件概要`, `影响范围`, `公开信息`, and `隐秘信息`. Confirmed experiences and pending events use branch overrides when present and fall back to top-level fields otherwise. Candidates **never** expose branch-specific overrides—only top-level text plus each eligible branch's ID, condition, and outcome—preventing unchosen branch leaks.

During play, prose may only confirm branches whose prerequisites evaluate true (never unknown). When selecting a branch automatically (sealing and pending registration), the engine picks `默认分支` if eligible, otherwise the first eligible branch in file order, evaluating at `triggerWindow.latest`.

A branch without prerequisites is a **fallback branch** (`兜底分支`). Any `自动确认` event with at least one gated branch must include a fallback branch, or the checker errors.

## Mutations

Each mutation specifies `路径` (path) and `操作` (operation); every operation except map/rank/equipment `移除` also requires `值` (value). Paths start with `世界.剧情标记.{flagID}`, `世界.{layer2Field}`, or `角色.{groupID}.{field}`:

| Kind | Path Target | Allowed Operations |
|---|---|---|
| Set (e.g., identity, knowledge, set dimension) | Set field | `新增` (add), `移除` (remove) |
| Map (e.g., relationships, office, equipment) | Map key (e.g., `关系.{groupID}`) | `设定` (set), `新增` (only if absent), `移除` (no value) |
| Numeric / numeric-value map (e.g., affinity) | Field or key | `增加` (increment), `减少` (decrement) |
| Rank dimension | Key or single-rank field | `提升` (promote), `设定` (set), `移除` (no value) |
| Single value (e.g., location, plot flag, enum/text) | Field | `设定` (set) |

Sets cannot be replaced wholesale via `设定`. Numeric deltas must be positive integers capped by the declared single-step limit (default 100), starting from `0` if unset and clamping to bounds. Preset mutations may only touch groups that are core participants or guaranteed enabled by event + branch prerequisites, may never reference `玩家`, and may never write `能力移除记录` or `已初始化`. Each event's mutations apply at most once.

## Confirmation

Three `确认策略` modes govern sealing and live play:

| Mode | Sealing | Live Play |
|---|---|---|
| `自动确认` (auto-confirm) | Resolved automatically before opening time | Confirmable by prose; past window with passing gate becomes **pending** |
| `条件确认` (conditional) | Resolved automatically before opening time | Must be confirmed by prose; past window without confirmation becomes **excluded** |
| `仅作候选` (candidate-only) | Excluded from sealing | Must be confirmed by prose; past window without confirmation becomes **excluded** |

Non-`仅作候选` events whose `latest` ends before opening time are **pre-start events** (`开局前事件`), entirely settled by sealing (unresolved ones write status `2`, excluded). Only `仅作候选` events may use sealing-unevaluable conditions in any gate (including inside `none`).

An event becomes a **Candidate** when all core participants are enabled, Current Time sits inside its window, event prerequisites pass, and at least one branch passes. Confirming via Background State Update (or inline command) requires the event to be a candidate with a passing chosen branch; actual participants equal core participants unioned with any extra enabled groups supplied.

**Pending** events are past-due `自动确认` events overlaid on Effective State and committed on the next write; submitting a different branch errors. **Excluded** events cannot confirm again (from disabled core participants, expired windows, sealing misses, or opening `未发生` choices). Repeat confirmation with the same branch is a no-op; conflicting branch or excluded status errors with `协议.事件状态`. In-window events blocked by disabled prerequisites, deceased/departed participants, or a core participant currently traveling with the player elsewhere (preventing physical duplication during live play without restricting off-screen NPCs) are **not applicable** (`不适用`)—recoverable if state changes. Together, **confirmed**, **excluded**, **pending**, **not yet reached**, **candidate**, and **not applicable** form the six **Effective Event States** (precedence in Chapter 4).

Unscripted events enter as **Dynamic Events** (`动态事件`) via `动态事件` commands (ID safe, unique from preset events, not starting with `初次登场·`, required summary, optional mutations, actual participants, ended arc ID, location, and keywords). Dynamic events record branch `完成`, may mutate `玩家`, and feed `角色状态` conditions on preset events.

## Classification

`主类型` (single-select), `标签` (multi-select, `>= 1`), and `事件结果` (multi-select, `>= 1`, union across branches) draw from `设定/事件分类.yaml` for indexing and review only. Backing field declarations let the checker emit bidirectional hints between mutation tables and declared outcomes (`档案切期` marks branches referenced by profile activation conditions). If a world-event main type is declared, world events positively referencing non-world events emit hints.

## Character Perspectives

Each Character Group has at most one perspective per event at `历史/事件/{eventID}/角色/{groupID}.txt`: `事件ID`, `角色组ID`, `角色概要`, `角色定位` (phrase list), optional `适用分支` (stripped at assembly; omitted = all branches), `介入条件` (Narrative Condition), `角色知情` (event knowledge), `主观记忆` (subjective memory), optional `按分支` (per-branch overrides for `角色概要`, `角色定位`, `角色知情`, and `主观记忆`), and `事件触发语料` (Event Trigger Corpus). Never duplicate event prose or mutations here.

During confirmed experiences and pending events, applicable `按分支` entries override top-level `角色概要` and `角色定位` while appending `角色知情` and `主观记忆`. During the candidate stage, only top-level `角色定位`, `介入条件`, and trigger corpora appear for present characters whose `适用分支` intersects eligible branches—no `按分支` fields, no knowledge, and no subjective memory.

Trigger corpora hold `触发情境`, `候选台词` (this character's own lines only; verbatim original lines first, authored lines only when needed), and optional purpose, mood/tone, and trigger restriction. Original-line provenance stays in `作者资料/出处/`. Dialogue never establishes facts absent from event prose or confirmed outcomes.

## Event Tree

All events linked by event and branch prerequisites form one **Event Tree**. Dependent events declare what they require; upstream events never list successors. Authors inspect downstream edges via tooling. During static checking, optimistic reachability checks whether every event, branch, and arc ending can possibly occur; unreachable items emit hints. Cycles of positive prerequisites with no reachable member error.

## Event Arcs

An **Event Arc** (`事件串`) lives in `历史/事件串/{arcID}.yaml` (tool data) with `概述` (one-line overview shown every turn while active), `事件` (unordered member list; each event belongs to at most one arc), and `结局` (ending events with optional `分支ID`). Internal ordering still comes strictly from prerequisites. Start events (members without positive references to other members) are inferred automatically; every arc needs at least one start.

Derived arc status (never written back): **completed** (any ending confirmed, or a dynamic event ends the arc), **active** (any start confirmed), or **not started**. Active arcs enter World State context outside the experience budget, and their candidates receive sorting priority.

## `if` Lines

Every opening without choices yields the **default path**. Any alternate path (skipped event, alternate branch, disabled group) is an **`if` line** in the same Event Tree. Four authoring rules keep `if` lines intact:

1. Encode true causality only, never source-work sequence.
2. List only indispensable core participants (world events usually keep `[]`).
3. Separate world events from individual consequences gated on location, co-location, relationships, and abilities.
4. Give key events multiple branches so downstream events gate on actual outcomes.

Prefer state conditions (`所在`, `同处`, `角色状态`, `剧情标记`, `事件串状态`) at major convergence nodes so dynamic play integrates cleanly with preset Event Trees.

## Openings

Optional **Worldlines** (`历史/世界线/{worldlineID}.yaml`) hold timeline-wide alternate settings (`概述`, optional `默认`, optional `角色组` defaults). Stored in `开局.世界线` at sealing, they gate events, profiles, and worldline-specific overview files.

`历史/开局选项.yaml` declares selectable pre-start events (`事件ID`, optional `问题` falling back to title/ID, `选项` mapping branch ID or `未发生` to concise labels, and `自由组合` defaulting to `false`). Only non-`仅作候选` events ending before opening time appear.

`历史/开局方案/{planID}.yaml` bundles presets (`概述`, optional `世界线`, `开局时间`, `开局地点`, `角色组`, and `历史选择`). Multi-worldline cards require `世界线` on every plan. History choices fix branches or exclude events during sealing; failing a chosen branch raises a history-choice error rather than silently falling back.

## Simulation View

Inspect `if`-line consequences with `ygg if`:

```sh
ygg if <worldbook-dir> [--worldline <worldlineID>] [--plan <planID>] [--exclude <eventID>]... [--branch <eventID>:<branchID>]... [--disable-group <groupID>]... [--json]
```

`ygg if` seals twice at the end of the timeline (after all event windows close)—once with your overrides and once with defaults—and reports dropped events, new events, changed branches, stalled arcs (started with no reachable ending), inputs, anomalies, and **impact surface** (downstream events broken when a single event is absent, inspecting positive `事件确认` references only). Export Markdown trees with `ygg tree` or browse interactively in the client workbench.

## Sample Walkthrough

*Romance of the Three Kingdoms* defines 150 events (`人物` 72, `天下` 61, `结交` 17; all `自动确认`), 15 event arcs (covering 126 events, plus 24 independent events), 1 opening option event, and 2 opening plans.

### Oath Arc (`榜文聚义`)

```yaml
概述: 幽州出榜招军，榜文行到涿县引出刘备；三人定交合流，盟誓聚勇、得资造械之事渐起。
事件:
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
结局:
  - 事件ID: 投效认侄
```

`幽州出榜招军` depends on `三路讨贼之诏` outside the arc, making it the arc's sole start. Sealing at `中平001年04月02日` (`榜前长叹`) confirms `幽州出榜招军` and `榜行涿县引刘备`, putting `榜文聚义` in **active** status, `榜前定交` in **candidate**, and `村店遇关羽` in **not applicable**. After `中平001年04月03日`, `桃园结义:结义` sets mutual `结义` relationships and transitions `刘备` to `刘备·结义起兵期`. All 150 events carry 181 candidate lines total—100% verbatim original lines logged in `作者资料/出处/第001回.yaml`–`第003回.yaml`.

### Exclusion in `回末救卓之变`

`张飞怒欲杀卓` (default `提刀悬置`, `if` branch `提刀杀卓`) ends `回末救卓之变`. Downstream event `董卓应诏起兵` gates on:

```yaml
门槛:
  all:
    - 事件确认:
        事件ID: 暗发密诏
    - none:
        - 事件确认:
            事件ID: 张飞怒欲杀卓
            分支ID: 提刀杀卓
```

Running `ygg if examples/三国演义/世界书 --branch 张飞怒欲杀卓:提刀杀卓` (end of timeline `中平007年`) reports 1 changed branch, 30 dropped events (Dong Zhuo entering the capital, Wenmingyuan banquet, Lu Bu killing Ding Yuan, etc.), 0 new events, and 0 stalled arcs. Separately, single-event impact surface reports 42 downstream dependents for `桃园结义` and 14 positive dependents for `张飞怒欲杀卓`.

### Opening Configuration

`历史/开局选项.yaml`:

```yaml
自由组合: false
选项:
  - 事件ID: 三张决意取天下
    问题: 张角得书聚众之后，是否乘民心取天下？
    选项:
      乘势取天下: 张角与二弟决意乘势举事取天下
      温和传教: 张角守普救世人之诫，止于传教，不举兵
      未发生: 三张未及决意，事局另起
```

The two preset plans are `榜前长叹` (`中平001年04月02日`) and `温明园盛宴` (`中平006年06月13日`). Running `ygg if examples/三国演义/世界书 --branch 三张决意取天下:温和传教` drops 74 downstream events. Sampling seals both plans and all three option branches cleanly.
