# Characters

Characters in a Worldbook are organized by **Character Group** (`角色组`), the subject referenced by Session Variables, event participants, and relationship maps. One Character Group may offer multiple **Variants** (`版本`), with one selected at opening. Each variant divides stable traits across stage **Profiles** (`档案`). Abilities are tracked by dimension in Session State and modified by events. On a character's first appearance, **First-Appearance Initialization** populates initial abilities and equipment from the active profile into Session State. This chapter covers Character Groups, Variants, Abilities, Profiles and Profile Resolution, Initialization, and Player modes, ending with examples from *Romance of the Three Kingdoms*. Full field tables live in the [Character Reference (Chinese)](../参考/角色.md).

## Character Groups

Every Character Group occupies `角色/{groupID}/`, containing `角色组.yaml`, a `档案/` folder of stage profiles, and an optional group-level `基本信息.txt`. `角色组.yaml` is tool data: display names and aliases enter context, variant summaries show to players at opening, and remaining fields are tool-only. The group ID comes from the directory name and is not repeated inside the file.

Fields in `角色组.yaml` (omitting empty optional keys) are: `显示名` (display name, defaulting to group ID), `别名` (aliases used for mention detection; duplicates within a group error, cross-group duplicates warn), `角色包` and `分类` (values from `设定/角色分类.yaml`, organizing opening pickers rather than acting as toggles), `默认启用` (default enabled flag), `默认版本` (default variant), `初始化方式` (initialization mode), `初始所在` (initial location), `版本` (variants), and `档案` (profile entries). Enablement and selected variant write into opening setup at sealing; disabled groups never appear, and events requiring them as core participants are excluded. `玩家` is a reserved ID and may never be used as a group ID.

## Variants

Variants represent alternate characters selectable for one Character Group at opening (for example, different genders or divergent paths sharing one slot). Each variant requires `版本ID` and accepts optional `显示名`, `别名` (active only when selected), and `简介` (shown at opening). Context display names resolve in order: selected variant → character group → group ID.

Groups may omit `版本`, implying one variant whose ID equals the group ID (omitting `默认版本` and profile `适用版本`). Once `版本` is declared—even with one entry—both `默认版本` and every profile's `适用版本` become mandatory. `默认版本` must exist in `版本`, variant IDs must be unique, and every variant must have at least one applicable profile.

## Abilities

Abilities represent a Character Group's current capabilities in Session State, organized into dimensions declared in `设定/能力.yaml` (Layer 2) with types, comparisons, and mutations defined by Layer 1.

Three dimension kinds exist:

- **Rank map (`等级映射`)**: Tracks ranks per key under `角色.{groupID}.{dimension}.{key}`, compared by position in the dimension's rank sequence. Keys may be listed flat or grouped into **key groups** (`键组`).
- **Single rank (`单值等级`)**: Tracks one rank under `角色.{groupID}.{dimension}`. At most one single-rank dimension per card may set `综合实力: true` (overall power), read by the `在场实力人数` (present power count) condition independently of other dimensions.
- **Set (`集合`)**: Tracks unordered, unique members (entry library items or free text) under `角色.{groupID}.{dimension}`.

Dimensions are independent and never derive from one another. Dimension names may not collide with Layer 1 skeleton fields (`在场`, `所在`, `装备`, `能力移除记录`, `已初始化`) or Layer 2 character fields.

**Skill availability** (`技能可用`) determines which entries in the skill library are usable by a character, using two shapes: **rank threshold** (the skill's key field points to a rank-map key whose Session State value meets or exceeds the skill's rank field, optionally restricted by key group) or **set membership** (the skill ID sits in a set dimension). Each rule selects covered skills via `适用`; every skill must match **exactly one** rule (zero or multiple matches error). Referenced skill fields must be declared in the skill library.

When reading Session State, the Protocol overlays pending auto-confirmed events onto a draft to produce **Effective State** (`有效本局`), without mutating stored state (see Chapter 4). **Current Abilities** come straight from Effective State (omitting unset rank dimensions; outputting empty sets for empty set dimensions). **Available Skills** derive from Current Abilities in skill-library read order; for player-controlled characters (custom `玩家` or a played Character Group), `开局.玩家`'s `移除技能` and `额外技能` overlay the result (deduplicated in library order).

Gaining, promoting, losing, and restoring abilities all happen via event mutations:

- Rank dimensions support `提升` (**promote**: writes only when unset or strictly higher, safe on repeat confirmation), `设定` (**set**: writes directly, allowing demotion), and `移除` (**remove**: deletes the value and records it in `能力移除记录`). Both `提升` and `设定` clear matching removal records.
- Set dimensions support item-level `新增` (add) and `移除` (remove).
- Equipment writes `角色.{groupID}.装备.{equipmentID}` with status and location. Already-owned items retain existing status and location. For unique items (`唯一: true`), preset `新增` skips if anyone already holds the item, whereas dynamic `新增` and explicit `设定` transfer ownership by stripping it from all other holders automatically.

**Ability Removal Records** (`能力移除记录`) prevent first-appearance initialization from restoring abilities lost before initialization ran. They are engine-maintained only—mutation tables cannot write them, and they do not enter context.

## Profiles

A stage **Profile** describes one variant's stable identity, appearance, and behavior during an era. Each directory under `角色/{groupID}/档案/{profileID}/` holds `角色印象.txt` (Character Voice & Persona) plus basic info in one of two layouts, matching `角色组.yaml`'s `档案` entries one-to-one:

- **Two-layer layout**: Shared facts live in `角色/{groupID}/基本信息.txt`, and per-stage `基本信息.txt` holds deltas only (omit the file entirely when unchanged). Every stage's merged result must satisfy the full basic-info schema.
- **Legacy single-layer layout**: Without a group-level file, each stage supplies a complete `基本信息.txt`.

Merging is deterministic: omitted fields inherit base values, scalars override, nested-field maps merge recursively, ordinary lists replace wholesale, optional lists set to `[]` clear and drop the key, required `能力特征.特征: []` stays an empty list, and `能力特征.技能补充` replaces matching `技能ID` items in place while appending new ones (`[]` clears and keeps the key).

The advisory `文本.长度` budget for basic info defaults to 500 characters, evaluated once on each stage's **merged** state rather than separately on base and delta files.

Profiles describe *how a character acts*, never mutable Session State (relationships, marriage, lineage, official posts, assets, gear, injuries, current clothing, gained/lost abilities, or location). Never mention later people, identities, or events. Split a new profile only when core identity, behavioral principles, value priorities, or stable appearance shifts substantially—not for routine ability growth or gear changes. Profiles applying to multiple variants are **shared profiles**; parallel per-variant stages stored separately are **mirror profiles**.

## Profile Resolution

When a variant has multiple profiles, **Profile Resolution** (`档案解析`) selects the active one on read from Effective State without writing back. Only profiles whose `适用版本` includes the selected variant participate:

- A **default profile** (`默认: true`) omits `生效条件` and always matches (at most one per variant).
- Non-default profiles require `生效条件` (activation condition, using the same syntax as prerequisites).
- `前置档案` (prerequisite profile) orders profiles chronologically within applicable variants (acyclic; expresses sequence, not priority). Any matching profile that is an ancestor along applicable links of another matching profile is superseded.

One remaining match is the active profile. Multiple matches trigger a **profile conflict**; zero matches trigger a **resolution anomaly**—in both cases, the profile is omitted from context. A change in active profile is a **Stage Transition** (`切期`), occurring automatically on read without re-running initialization.

Non-default activation conditions must contain at least one un-negated `事件确认` or `世界线` condition (never time alone). They must not reference abilities/skills/states granted by the profile itself, and must not use sealing-unevaluable conditions. Profiles representing appointments, new identities, or marriages must reference only branches that actually achieve the outcome (verified by the author).

The checker verifies **profile mutual exclusion** during sampling: for each group and variant, it enumerates all state combinations (absent, excluded, each branch) of events referenced by activation conditions at every sampled year (up to 4,096 combinations; exceeding emits a hint and skips that variant). Any conflict errors.

## Initialization

Profile entries also list `初始能力` (initial abilities) and `初始装备` (initial equipment) written once during **First-Appearance Initialization** (`首次登场初始化`):

- `初始能力` inherits along the `前置档案` chain from earliest ancestor to current profile: omitted dimensions inherit, rank maps merge by key, single ranks override, and sets replace wholesale (`[]` clears).
- `初始装备` does **not** inherit implicitly; declare every stage's required items explicitly with equipment ID, status, and location.

`初始所在` in `角色组.yaml` provides the fallback location when Session State has never recorded one.

Initialization fills only unset values: unset rank keys, unset set fields (existing empty sets win), and unowned items (skipping `唯一: true` items already held elsewhere), while never restoring fields in `能力移除记录`. It writes record `初次登场·{groupID}` (branch `初始化`, actual time = Current Time, actual participants = `{groupID}`) and sets `已初始化` true (even for an empty start). Each group initializes at most once; Stage Transitions never re-initialize.

`初始化方式` controls timing (default: `显式确认` explicit confirmation):

- **Explicit confirmation (`显式确认`)**: When enabled, uninitialized, valid-profile, and treated as present, context lists a pending initialization preview awaiting a `确认初始化` command.
- **Automatic on appearance (`出场自动`)**: Automatically initializes inside the same commit when becoming an actual participant of a written event or becoming treated as present afterward.

Conflicts or anomalies skip initialization and log an audit entry. Merely being enabled, mentioned, or listed on candidates never triggers initialization.

A group counts as **appeared** (`出场`) once treated as present, initialized, or recorded as an actual participant of a confirmed event. Marking an unappeared explicit-confirmation group present directly errors until confirmed; already-appeared groups may enter the scene while keeping their pending initialization preview in context.

## Player

**Player Mode** (`玩家模式`) is written at sealing and defaults to `自建` (custom character). Both modes accept four optional customizations under `开局.玩家`: `自定义装备` (custom items with ID-safe `名称` not colliding with Worldbook items, `说明`, `状态`, `位置`), `自定义技能` (`名称`, `说明`, optional `限制`), `额外技能`, and `移除技能` (when a skill library is declared; mutually exclusive, overlaying available skills).

- **Play existing character (`扮演`)**: The player takes over an enabled Character Group. Whenever a current location is set, that group is treated as present, moves with Current Location, carries `玩家扮演: true` in context (so the model never acts or thinks for it), and cannot have its presence overwritten by `写场景`. Optional incremental overrides (`能力覆写`, `移除能力`, `额外装备`, `移除装备`, or `自定义装备`) merge onto the character's post-sealing baseline and set `已初始化` true directly (without creating a `初次登场·` record). The read-only `roleplayBaseline` API supplies this baseline to the opening frontend.
- **Custom character (`自建`)**: Profile fields (`姓名`, `称号`, `性别`, `出生年`, `种族`, `出身`, `稳定体貌`, `穿着习惯`, all optional) live in `开局.玩家.档案`, plus optional `初始能力` and `初始装备`. When any of `初始能力`, `初始装备`, or `自定义装备` is supplied, sealing writes `角色.玩家` and sets `已初始化` true. Custom `玩家` has no ability traits or persona file, sorts last among non-player presence logic in raw protocol storage (first in routed context), and displays `姓名` or `玩家`.

In both modes, sealing enforces single-owner exclusivity for any `唯一: true` item held by the player character, stripping it from all other holders. Writing `玩家` in play-existing mode errors. Preset events and prerequisites may never reference `玩家`; only dynamic events mutate it.

## Sample Walkthrough

*Romance of the Three Kingdoms* defines 37 Character Groups and 45 profiles. Multi-stage groups include `刘备`, `关羽`, `张飞`, `卢植`, `曹操`, and `董卓`; all remaining groups use single-variant, single-profile entries. Multi-variant and explicit-confirmation features are illustrated generically below.

### Liu Bei

`刘备/角色组.yaml` (single variant omits `版本` and `适用版本`):

```yaml
显示名: 刘备
别名:
  - 玄德
角色包: 第一回群像
分类: 结义兄弟
默认启用: true
初始化方式: 出场自动
初始所在: 涿县
档案:
  - 档案ID: 刘备·白身期
    默认: true
    初始能力:
      勇力: 骁勇
  - 档案ID: 刘备·结义起兵期
    前置档案: 刘备·白身期
    生效条件:
      事件确认:
        事件ID: 桃园结义
        分支ID: 结义
  - 档案ID: 刘备·安喜县尉期
    前置档案: 刘备·结义起兵期
    生效条件:
      事件确认:
        事件ID: 微铨安喜县尉
  - 档案ID: 刘备·平原县令期
    前置档案: 刘备·安喜县尉期
    生效条件:
      事件确认:
        事件ID: 赦罪守平原
```

Sealing at `中平001年04月02日` (`榜前长叹`) selects `刘备·白身期`; sealing at `中平001年04月04日` (after `桃园结义:结义` on `04月03日`) transitions to `刘备·结义起兵期`; sealing after `06月02日` and `08月20日` reaches `刘备·安喜县尉期` and `刘备·平原县令期` (`中平002年`–`中平007年`). All later stages inherit `勇力: 骁勇` along the prerequisite chain.

### Shared and Mirror Profiles

For multi-variant cards declaring `版本` (e.g., `版本A` and `版本B`), specify `默认版本` and every profile's `适用版本`:

- **Shared profile**: Set `适用版本: [版本A, 版本B]` on an early stage so both variants share one file.
- **Mirror profiles**: Give divergent stages separate directories with `适用版本: [版本A]` and `适用版本: [版本B]`, gated by event confirmation or `角色版本` conditions.

### Liu Bei: Oath Stage

`刘备·结义起兵期` inherits the group-level `角色/刘备/基本信息.txt` and omits its own `基本信息.txt`:

```yaml
姓名: 刘备
性别: 男
种族: 汉人
出身: 涿县楼桑村人，与母以贩屦织席起家。
稳定体貌:
  体型: 身长七尺五寸。
  特征:
    - 两耳垂肩
    - 双手过膝
    - 目能自顾其耳
    - 面如冠玉
    - 唇如涂脂
能力特征:
  特征: []
  技能补充: []
```

Its `角色印象.txt` supplies core identity (`结义长兄，义军之首`), 3 behavioral principles, 4 value priorities, speech patterns (`自称与称呼: 自称「备」，人常以字「玄德」称之。`), 3 general reactions, and 2 prohibitions. Cards with skill libraries may fill `能力特征.技能补充`; items appear in context only when the skill is currently available.

### Initialization

All 37 groups in *Three Kingdoms* use `初始化方式: 出场自动`. After sealing `榜前长叹` (`中平001年04月02日`) and setting Current Location to `涿县` with `刘备` and `张飞` present, the same commit automatically records `初次登场·刘备` and `初次登场·张飞` (adding `勇力: 骁勇`) while preserving earlier sealed records like `游学师承` (`关系.卢植: 师生`).

In a card using default `显式确认`, marking an unappeared group present directly errors until confirmed; while pending, context lists its initialization preview awaiting `确认初始化`. Groups already recorded as actual participants in sealed events count as appeared and enter the scene with their preview left in context until confirmed.
