# Protocol

The **Protocol** (`协议`) is the Core Engine subsystem that reads and writes Session State. Chapters 2 and 3 covered *what* it reads and writes (profile resolution, ability reads, event candidates, and confirmation). This chapter details *how* it executes those rules: Session State layout, condition evaluation, History Resolution, Effective State, Timeline Sealing, writes and commits, the six standard commands plus optional time-rewind commands, the Exclusion Check, and checker sampling, closing with *Romance of the Three Kingdoms* examples. Full checklists live in the [Protocol Reference (Chinese)](../参考/协议.md) and [Check Rules (Chinese)](../参考/检查规则.md). The Protocol never calls a model, reads never mutate state, and writes are pure and atomic (returning a new state on success or throwing with zero change on failure).

## Session State

**Session Variables** (`本局变量`) combine a fixed Layer 1 skeleton shared by every card with Layer 2 custom fields declared in `设定/本局变量.yaml`. The skeleton has five required sections, optional `动态伏笔` (dynamic foreshadowing threads), and `时间回溯` (allowed only when `设定/时间回溯.yaml` is enabled):

| Section | Contents |
|---|---|
| `世界` (world) | Current Time, Current Location (`地标` + `场景`), and plot flags keyed by flag ID |
| `开局` (opening setup) | Read-only sealing metadata: optional worldline, opening time, sealed flag, history choices, plan ID, enablement/variant for all groups, player mode, and played group or custom profile (plus optional customizations) |
| `角色` (characters) | Per-group records: presence (`在场`), location (`所在`), vital status (`存亡`), appearance changes (`体貌变化`), ability dimensions, equipment (`装备`), `能力移除记录`, `已初始化`, and Layer 2 character fields |
| `事件` (events) | Event records keyed by event ID: status (`1` confirmed, `2` excluded), branch, actual time, actual participants, plus dynamic-event summary and optional ended arc ID, location, and keywords |
| `待定项` (pending items) | List of unresolved values awaiting narrative clarification |
| `动态伏笔` (optional) | 1–12 active unresolved threads (omitted when empty): `伏笔ID`, `内容`, `创建时间`, `更新时间`, optional `相关角色`, `相关地点`, and `预计时间` |
| `时间回溯` (optional) | Present only when `设定/时间回溯.yaml` is enabled and a checkpoint exists: `当前存档点` (snapshot of `世界`/`角色`/`事件`/`待定项` and optional `动态伏笔`, never nesting `时间回溯` or `开局`), `累计回溯次数`, and `私密记忆` |

`开局` is read-only after sealing. Cards without time rewind forbid top-level `时间回溯`; enabled cards omit it until the first checkpoint is created so `seal()` stays unchanged. Optional `存亡` accepts `存续` (alive, default when omitted), `已故` (deceased), or `退场` (departed). Optional `体貌变化` lists deduplicated long-term appearance changes conflicting with static `稳定体貌`. Equipment stores status and location keyed by equipment ID or session custom item name. Dynamic-event `地点` and `关键词` persist only when explicitly supplied; for replay compatibility after Worldbook edits, dynamic-event `地点` and foreshadowing `相关地点`/`相关角色` run structural validation only (non-empty, deduplicated, rejecting `玩家` in play-existing mode) rather than checking current Worldbook directories. Custom `玩家` writes under reserved ID `玩家`.

Layer 2 declarations in `设定/本局变量.yaml` cover four items: named `词表` (vocabularies, first entry default; `词表.装备状态` is mandatory), `角色` fields, optional `世界` fields, and optional single-step numeric delta cap (default `100`). Field names may not collide with skeleton fields or ability dimensions. Default declarations recommend `关系`, `好感度`, `身份`, `职位`, and `知识`, though the Core Engine treats none specially.

Character variable objects materialize lazily on first write. Unset enum fields read their vocabulary's first value, unset locations read `初始所在`, and other unset fields read `unknown`. Derived values (active profile, current abilities, available skills, effective event states, arc status) are recomputed on read and never stored. Floor records and replay live in the adapter (Chapter 6).

## Evaluation

Prerequisites and activation conditions read from **Effective State** using Kleene three-valued logic (Chapter 3). Everything evaluates to `unknown` prior to sealing. Leaves inside `none` invert polarity (`!unknown === unknown`).

The active clock for evaluation is the **Time Context** (`时间语境`): Current Time on normal reads, or the target event's `triggerWindow.latest` during History Resolution. Missing Time Context yields `unknown` for `当前时间`.

Character location resolves in order: landmark of Current Location if treated as present (excluding `存亡` = `已故`/`退场`); stored `所在`; `初始所在` in `角色组.yaml`; else `unknown`. `存亡` defaults to `存续`. Other fields read stored value, vocabulary default, or `unknown`. `在场实力人数` returns `unknown` when Current Location is unset; otherwise it counts enabled treated-as-present groups (plus custom `玩家`, excluding listed groups) meeting minimum overall power, returning `unknown` if below threshold while anyone lacks an overall power value (out-of-range stored ranks error).

## History Resolution

**History Resolution** (`历史求解`) powers both Timeline Sealing (over non-`仅作候选` pre-start events minus `未发生` choices) and pending registration (over unrecorded `自动确认` events whose core participants are enabled and whose window closed).

Candidate events sort by `triggerWindow.latest.start`, then event ID codepoint order. Each pass picks the first event that: is unrecorded; is not `仅作候选`; has all core participants enabled and alive (`存亡` not `已故`/`退场`); during live-play pending registration (not sealing), if `地点` is declared and Current Location lies outside the containment hierarchy of all listed locations, has no core participant currently traveling on-scene with the player (preventing live duplication while preserving off-screen autonomy); passes prerequisites with Time Context = `latest`; and resolves an eligible branch. It writes status `1`, chosen branch, actual time = `latest`, actual participants = core participants, applies mutations, and restarts the scan so newly written state can unblock earlier events.

Inside History Resolution, `事件确认` reads only already-written records, while other conditions read current draft state. If a newly matched event's `latest.start` precedes the previous written event's actual-time start, that is **Chronological Reversal**: sealing errors with a time-order conflict, while pending registration skips and excludes that expired event.

## Effective State

Every read overlays pending auto-confirmed events onto a draft copy to form **Effective State** (`有效本局`) without modifying stored Session State (empty pending list before sealing or when Current Time is unset). Every write first registers the exact same pending events before running its command.

**Effective Event State** evaluates in strict precedence:

| State | Rule |
|---|---|
| Confirmed (`已确认`) | Record with status `1` exists |
| Excluded (`已排除`) | Record with status `2` exists |
| Pending (`待登记`) | Present in pending list |
| Not yet reached (`未到`) | Unsealed, or Current Time unset |
| Excluded (`已排除`) | Any core participant disabled |
| Excluded (`已排除`) | `now.start >= latest.end` |
| Not applicable (`不适用`) | Any core participant is `已故` or `退场` (recoverable on revival/rewind) |
| Not yet reached (`未到`) | `now.end <= earliest.start` |
| Not applicable (`不适用`) | `地点` declared, Current Location outside hierarchy, and a core participant is currently on-scene with the player |
| Candidate (`候选`) | Event prerequisites pass and at least one branch passes |
| Not applicable (`不适用`) | Otherwise |

Arc status computes identically on Effective State: **completed** (status `1` ending record with matching branch if specified, or status `1` dynamic event ending the arc), **active** (status `1` start record), else **not started**.

## Timeline Sealing

**Timeline Sealing** (`封卷`) takes optional worldline, opening time (required when no plan is given), plan, character groups, player, and history choices, running ten atomic steps:

1. Resolve worldline on multi-worldline cards (explicit > plan > default > first by codepoint; conflicting explicit + plan errors; reject worldline on single-worldline cards). Merge groups (`角色组.yaml` < worldline < plan < explicit) and history choices (plan < explicit).
2. Fill default enablement and variant for all groups into `开局`.
3. Configure player mode (default `自建`, empty profile; played group must be enabled). Apply optional customizations (`自定义装备`, `自定义技能`, `额外技能`, `移除技能`; custom `初始能力`/`初始装备`; play-existing `能力覆写`/`移除能力`/`额外装备`/`移除装备`).
4. Initialize skeleton: Current Time = opening time, plot flags = first declared value, write `开局`, empty `角色`/`事件`/`待定项`.
5. Gather pre-start events (`latest.end <= opening.start`, not `仅作候选`).
6. Validate every history choice against pre-start events and branch IDs/`未发生`; mark `未发生` as status `2`.
7. Run History Resolution on remaining pre-start events, locking chosen branches.
8. Error if any branch-locked choice failed to write (never fall back); mark remaining unresolved pre-start events as status `2`.
9. Run the Exclusion Check across all written preset events.
10. Save player customization snapshots (setting `已初始化: true`; play-existing validates active profile and merges baseline without writing `初次登场·`) and strip any `唯一: true` equipment held by the player from all other holders.

Sealing never writes Current Location or presence. The read-only `roleplayBaseline(state, groupID)` helper returns `{结果, 档案ID, 能力, 可用技能, 装备, 所在}` for the opening frontend. Sealing errors fall into four codes: invalid parameter, history choice error, chronological conflict, and config conflict.

## Writes and Commits

Standard writes (`确认事件`, `动态事件`, `确认初始化`, `写场景`, `待定项`, `动态伏笔`, and optional `设立存档点`) execute atomically on a draft copy: snapshot confirmed preset events for the Exclusion Check, register pending events, execute the command, auto-initialize eligible `出场自动` groups (actual participants of written events or treated as present afterward), and run the Exclusion Check. On success, return `{state, 已写入}`; any error throws with zero mutation. `触发回溯` takes a dedicated rollback transaction path (see below).

Already-confirmed matching events and already-initialized groups return no-op (`未写入`) while pending registrations and auto-initializations still commit.

Setting `存亡` to `已故` or `退场` automatically clears `在场` (recording the prior landmark in `所在` if unset and Current Location exists); setting back to `存续` restores alive status (re-entering requires `写场景`). `体貌变化` accepts deduplicated `新增` and value-based `移除`. All other mutation types follow Chapter 3 rules, validating against the same logic used by the checker.

## Commands

Six standard commands plus two optional time-rewind commands:

| Command | Parameters |
|---|---|
| `确认事件` (confirm event) | `事件ID`, `分支ID`, optional extra `实际参与者` |
| `动态事件` (dynamic event) | `事件ID`, `摘要`, `变化`, optional `实际参与者`, `结束事件串`, `地点`, `关键词` |
| `确认初始化` (confirm init) | `角色组ID` |
| `写场景` (write scene) | Optional `当前时间`, `当前地点`, `在场`, `所在` |
| `待定项` (pending item) | `操作`, `字段路径`; add requires `候选值`, `事件ID`, `说明` |
| `动态伏笔` (foreshadowing) | `操作` (`新增`/`更新`/`完结`), `伏笔ID`, fields per op |
| `设立存档点` (optional) | `名称`, optional `说明` |
| `触发回溯` (optional) | `摘要`, optional `主体`, `保留变化` |

Key rules per command:

- **`确认事件`**: Requires sealed state, preset event, valid branch. Repeat same-branch confirms no-op; excluded or mismatched branches error (`协议.事件状态`). Pending events must match their resolved branch; otherwise event must be a candidate with a passing branch.
- **`动态事件`**: ID must be safe, distinct from preset events, and not start with `初次登场·`. Summary required; mutations may be empty. Ended arc must exist and be active. Optional `地点` is non-empty text; optional `关键词` is 1–3 unique non-empty strings (stored only when explicitly supplied for byte-identical replay). Records branch `完成`.
- **`确认初始化`**: Group must be enabled with a valid active profile; repeats no-op.
- **`写场景`**: Applies `当前时间` (monotonic; registers newly due pending events immediately before later steps), `当前地点`, `在场` (forbids played group, `玩家`, and setting `已故`/`退场` true; unappeared `显式确认` groups error; leaving scene without explicit `所在` records prior landmark), and `所在` (forbidden for treated-as-present groups).
- **`待定项`**: Valid declared path excluding `在场`/`所在`; add requires non-empty candidate list, confirmed event ID, and note (replaces existing item at same path); remove is idempotent.
- **`动态伏笔`**: Active list soft-capped at 12. On overflow during `新增`, deterministically archives the oldest non-protected item outside the due window (`now.start >= due.start - 7 && now.start < due.end + 7`, falling back to all old items if all 12 are protected), ordered by `更新时间` asc → `创建时间` asc → `伏笔ID` codepoint asc. `更新` accepts empty `[]`/`''` to delete optional fields; `完结` removes the item (deleting `state.动态伏笔` when empty).
- **`设立存档点` / `触发回溯`**: Rejected with `协议.参数` unless time rewind is enabled. `设立存档点` runs standard commit flow, enforces `单向不可逆前移` (no moving earlier than current checkpoint) unless `自由锚定`, and snapshots `世界`, `角色`, `事件`, `待定项`, and optional `动态伏笔`. `触发回溯` skips failed-loop pending registration and Exclusion Check, resolves the active rewind subject, restores the checkpoint snapshot, copies `跨周目保留字段` from the failed loop, validates every `保留变化` strictly against the expanded whitelist (atomic `协议.时间回溯` failure on any violation), increments `累计回溯次数`, appends `{轮次, 回溯前时间, 主体, 摘要}` to `私密记忆`, applies FIFO truncation by `私密记忆上限` (count and JSON codepoint total, always retaining at least the newest 1), validates final state, and returns `{state, 已写入: []}`.

Commands execute serially per turn: each sees the prior command's committed state, and a failing command records its index, name, code, and message without blocking subsequent commands. Background State Update converts JSON into the same command list; disabling it parses legacy inline `<命令>` YAML blocks.

## Exclusion Check

Before committing, the Protocol re-evaluates the event and chosen-branch prerequisites of every preset event confirmed prior to the write (plus newly registered pending events; sealing checks all written preset events), evaluating `事件确认` against post-write records and treating all other conditions as `unknown`. Any `false` result triggers an exclusion conflict and aborts the commit (sealing reports a config conflict). Because records only grow, this catches events confirmed earlier via `none` whose excluded partner tries to confirm later.

## Sampling

When static checks pass with zero errors, the checker runs four Protocol-backed **Sampling** (`抽样`) checks across sampled years (earliest/latest event years plus next year and earliest minus one, clamped `>= 0`):

1. **Profile mutual exclusion**: Enumerates event-state combinations per group/variant (and per worldline) directly via Profile Resolution (cap 4,096 combinations; overflow hints and skips).
2. **Runtime sealing**: Seals default and variant-slice openings (all groups enabled, i-th variant) at every sampled year and worldline; conflicts error, anomalies hint.
3. **Opening plans**: Seals every plan cleanly.
4. **Opening options**: Seals every option branch (including `未发生`) at `latest.year + 1` per worldline; history-choice errors emit hints (unavailable under default history), other failures error.

## Sample Walkthrough

*Romance of the Three Kingdoms* spans `中平000年`–`中平006年`, yielding 8 sampled years (`中平000年`–`中平007年`).

### Sealing

- Sealing at `中平000年` confirms 0 pre-start events, sets all 9 plot flags to defaults (`黄巾之势: 未起`, `董卓之命: 悬而未决`), enables all 37 single-variant groups, and leaves `角色` and `事件` empty.
- Sealing `榜前长叹` (`中平001年04月02日`) resolves 44 confirmed and 0 excluded events, leaving `榜前定交` as candidate, `村店遇关羽` as not applicable, `榜文聚义` active, and `刘备` with `关系.卢植: 师生` and `身份: [汉室宗亲（中山靖王刘胜之后）]` (uninitialized and off-scene).
- Sealing at `中平007年` resolves all 150 events (`刘备` → `刘备·平原县令期`, `董卓` → `董卓·入京专权期`).

### Turn Execution

```yaml
- 写场景: {当前地点: {地标: 涿县, 场景: 张榜处}, 在场: {刘备: true, 张飞: true}}
- 确认事件: {事件ID: 榜前定交, 分支ID: 定交}
- 待定项: {操作: 新增, 字段路径: 角色.刘备.身份, 候选值: [义军首领, 中山靖王后裔], 事件ID: 榜前定交, 说明: 举事名号尚未正式定下}
- 确认事件: {事件ID: 榜前定交, 分支ID: 定交}
```

Command 1 sets location and presence, auto-initializing `刘备` and `张飞` (`勇力: 骁勇`) while keeping `关系.卢植: 师生`. Command 2 confirms `榜前定交:定交`, adding mutual `相识` relationships. Command 3 adds a pending item citing `榜前定交`. Command 4 no-ops. Advancing time to `中平001年04月03日` auto-registers `村店遇关羽` and `庄上聚议` and auto-initializes `关羽`; advancing to `04月04日` registers `桃园结义` and transitions `刘备` to `刘备·结义起兵期`. Rewinding time backward or setting `所在` on a present group errors.

### Exclusion

If `张飞怒欲杀卓:提刀杀卓` confirms first, `董卓应诏起兵` (`中平006年06月05日`) fails its `none` gate and expires excluded. Conversely, confirming an excluded partner after an `any`/`none`-gated event already relied on its absence fails the Exclusion Check (or reports config conflict during sealing).

### Sampling

Across all 8 sampled years, both opening plans, and all 3 branches of `三张决意取天下`, *Three Kingdoms* passes with **0 errors** (54 non-blocking hints: 43 `事件.世界事件含核心参与者`, 1 `事件.自动确认偏高`, and 10 structural/isolated-branch hints).
