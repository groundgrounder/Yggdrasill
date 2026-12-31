# Characters

Characters in a Worldbook are organized by **Character Group** (`角色组`), the subject referenced by Session Variables, event participants, and relationships. One Character Group may have different **Variants** (`版本`), with one selected at opening. Each variant divides its **Profiles** (`档案`) by era, recording stable settings for each period. A character's abilities are stored in Session State by dimension and written by events. When a character appears for the first time, the initial abilities and initial equipment carried by their profile are filled into Session State by initialization. This chapter covers Character Groups, Variants, Abilities, Profiles and Profile Resolution, Initialization, and Player modes in order, closing with real Character Groups from the sample *Romance of the Three Kingdoms* alongside generic syntax illustrations. Complete field tables for abilities, Character Groups, and profiles live in the [Character Reference](reference/characters.md).

## Character Groups

A Character Group is the subject referenced by Session Variables, event participants, and relationships: Session State tracks character state by Character Group, events list core participants by Character Group, and map fields keyed by Character Group use it as their key. A Character Group's directory is `characters/{groupID}/`, containing `group.yaml`, a `profiles/` directory holding each stage profile, and an optional group-level `basic-info.txt`. `group.yaml` is tool data: the display names and aliases of the Character Group and its variants enter context, variant summaries are displayed to players, and the remaining fields are read only by tools. The Character Group ID comes from the directory name and is not repeated inside the file.

Fields in `group.yaml` are, in order (legacy Chinese keys shown in parentheses): `display_name` (`显示名`), `aliases` (`别名`), `pack` (`角色包`), `category` (`分类`), `enabled_by_default` (`默认启用`), `default_variant` (`默认版本`), `init_mode` (`初始化方式`: `explicit` or `on_appearance`), `initial_location` (`初始所在`), `variants` (`版本`), and `profiles` (`档案`); optional fields without content omit the entire key. Display name is how the Character Group is addressed in context, defaulting to the Character Group ID when omitted. Aliases are alternate names used to detect when the character is mentioned; aliases must not duplicate within the same Character Group (including variant aliases). When two different Character Groups share an alias, the checker emits a hint rather than failing. `pack` and `category` each take one value from `settings/character-types.yaml`, used solely to organize selectable characters at opening rather than as whole-pack toggles. `enabled_by_default` determines whether a Character Group participates in the session when not explicitly specified at opening. Enablement and selected variant are written into Opening Setup during Timeline Sealing; disabled Character Groups never appear, and events listing any disabled group among their core participants are excluded. Variants and profiles are covered below; `init_mode` and `initial_location` are covered under "Initialization." `player` (`玩家`) is a reserved ID and may not be used by any Character Group.

## Variants

Variants are alternate characters selectable for the same Character Group at opening, with one chosen per session. Each variant requires `variant_id` (`版本ID`) and accepts optional `display_name` (`显示名`), `aliases` (`别名`), and `summary` (`简介`): a variant's aliases take effect only when that variant is selected, and its summary is shown to players when selecting variants at opening. The display name entering context resolves in order: selected variant's `display_name`, then Character Group's `display_name`, then Character Group ID.

A Character Group may omit `variants`, which is treated as having a single variant whose `variant_id` equals the Character Group ID, with both `default_variant` and each profile's `variants` omitted. A Character Group that declares `variants`—even with only one item—must also declare `default_variant` and every profile's `variants`. `default_variant` must be one of the declared variants, and variant IDs must not duplicate. Differences between variants reside in profiles, and each variant must have at least one applicable profile (see "Profiles" and "Profile Resolution").

## Abilities

Abilities represent a Character Group's current ability state in Session State, recorded by **Ability Dimension** (`能力维度`). Layer 1 defines dimension types, comparisons, and mutation operations. Layer 2 declares in `settings/abilities.yaml` which dimensions this card has, which rank sequence or member set each uses, and the rules governing which skills a character can use.

Ability dimensions come in three types. A **Rank Map** (`等级映射`) records ranks per key, where keys are the categories dividing the dimension; values are stored at `character.{groupID}.{dimension}.{key}` (legacy `角色.{groupID}.{dimension}.{key}`), and ranks compare by their position in the dimension's rank sequence. A **Single Rank** (`单值等级`) records only one rank at `character.{groupID}.{dimension}` (legacy `角色.{groupID}.{dimension}`). A **Set** (`集合`) records unordered, unique members at `character.{groupID}.{dimension}` (legacy `角色.{groupID}.{dimension}`), where members may be qualifying entries from an entry library or free text, compared by membership. Dimensions are mutually independent and never derive from one another: maxing out a rank in one category does not raise other categories. Dimension names must not collide with Layer 1 skeleton character fields (`present`, `location`, `equipment`, `ability_removal_records`, `initialized`; legacy `在场`, `所在`, `装备`, `能力移除记录`, `已初始化`) or Layer 2 declared character fields.

Keys of a rank map may be listed flat or grouped; group names and members are declared in Layer 2, and those groups are called **Key Groups** (`键组`). **Overall Power** (`综合实力`) is a single-rank dimension marked `overall_power: true` (legacy `综合实力: true`) in the ability declaration; each card may declare at most one. The `present_power_count` (legacy `在场实力人数`) condition reads it, counting how many present characters have overall power at or above a specified rank. Like other dimensions, overall power is assessed independently rather than derived from category ranks. Cards without an overall-power dimension cannot use that condition.

**Skill Availability** (`skill_rules`, legacy `技能可用`) defines the rules deciding whether a skill from the skill library is usable by a given Character Group, in two shapes. **Rank threshold** (`rank_threshold`, legacy `等级门槛`): the skill's key field points to a key in a rank-map dimension that already has a value in Session State at or above the skill's rank field; the rule may use a key group to restrict scope to one group of keys. **Set membership** (`set_member`, legacy `集合持有`): the skill ID belongs to the specified set dimension. Each rule selects the skills it governs via `when` (legacy `适用`) matching skill field values. Every skill must match exactly one rule; any skill matching zero rules or multiple rules triggers a checker error. Skill fields referenced by a rule must be declared in the skill library: the `when` condition selects which skills a rule governs, and for rank-threshold rules the key field and rank field are required only for skills governed by that rule; the key field's value must be a key of the dimension, and the rank field's value must belong to the dimension's rank sequence.

When the Protocol reads Session State, it first writes past-due events that should be registered automatically by code—called **Pending Events** (`待登记事件`)—in order onto a draft of Session State, yielding **Effective State** (`有效本局`). All reads compute against Effective State without writing back to Session State (see Chapter 4). Abilities read by the Protocol from Effective State are called **Current Abilities** (`当前能力`), never re-merged from profiles: rank dimensions without a value are omitted, and set dimensions without members output an empty set. Skills computed from Current Abilities by skill-availability rules are called **Available Skills** (`可用技能`), output in the skill library's read order; for player-controlled characters (custom `player` [legacy `玩家`] or the played Character Group in play-existing mode), opening player customizations (runtime internal keys `开局.玩家`'s `移除技能` and `额外技能`) are additionally overlaid (deduplicated in skill-library order).

Gaining, promoting, losing, and restoring abilities are all written directly to Session State by event mutations. Rank dimensions support three operations: `promote` (legacy `提升`) writes when unset or when the new value is strictly higher, otherwise leaving the value unchanged—both acquisition and promotion use it so repeat confirmation never demotes; `set` (legacy `设定`) writes directly and may demote, used for explicit demotion or override; and `remove` (legacy `移除`) takes no value, deleting that key or field and recording it in `ability_removal_records` (legacy `能力移除记录`). Set dimensions add or remove members item by item. Acquiring equipment writes an `add` (legacy `新增`) mutation at `character.{groupID}.equipment.{equipmentID}` (legacy `角色.{groupID}.装备.{equipmentID}`) with `state` and `position`. When the character already holds that item, existing status and location are retained; if the equipment declares `unique: true` (legacy `唯一: true`) in the equipment library, session-wide exclusive ownership applies: preset event `add` skips without seizing the item if any character in the session already holds it, whereas dynamic event `add` and explicit `set` automatically remove it from all other holders when writing it to the target character. Both `promote` and `set` clear the field's entry in `ability_removal_records` when writing.

`ability_removal_records` (legacy `能力移除记录`) exists because initialization fills only what Session State has not yet recorded: if an ability lost before initialization were not recorded, later initialization would restore it from the profile. Fields in `ability_removal_records` are never restored by initialization. It is maintained solely by the Protocol, cannot be written by mutation tables, and never enters context.

## Profiles

A stage **Profile** (`时期档案`) describes one variant's stable identity, appearance, and behavioral patterns during one era. Every profile has a `persona.txt` (Character Voice & Persona) under `characters/{groupID}/profiles/{profileID}/`, plus basic info stored in one of the modes below. Profile ID comes from the directory name. Profile selection conditions and first-appearance initial values are registered together in `group.yaml`'s `profiles` (legacy `档案`) list, matching stage directories one-to-one.

- **Two-layer mode**: Shared baseline facts live in `characters/{groupID}/basic-info.txt`, and per-stage `characters/{groupID}/profiles/{profileID}/basic-info.txt` holds only this stage's deltas. When a stage uses the baseline completely unchanged, omit that stage's entire `basic-info.txt`. Both group-level and stage files may specify only partial fields, provided each stage's merged state satisfies the full basic-info field constraints.
- **Legacy single-layer mode**: When the group-level file is omitted, each stage still supplies a complete `basic-info.txt`, allowing existing Worldbooks to keep their original layout.

Group-level baseline and stage deltas merge in a deterministic order. Omitted fields inherit the baseline; scalars are overridden by the stage delta; maps with declared sub-fields merge recursively. Ordinary lists replace wholesale, and setting an optional list to `[]` clears it and removes the key from the merged result. Required `abilities.traits` (`能力特征.特征`) set to `[]` retains the empty list. `abilities.skill_notes` (`能力特征.技能补充`) set to `[]` clears the list while retaining the key; when populated, entries with matching `skill_id` (`技能ID`) replace the baseline entry in place while preserving remaining baseline entries, and new entries append in delta order. Stage basic info overlays directly onto the group-level baseline.

The `文本.长度` advisory budget for basic info defaults to 500 characters. Under two-layer mode, each stage's merged state is checked once as a whole; group-level and delta files are not budgeted separately, and splitting files does not increase the budget.

Basic info records the identity and stable appearance already established in this stage. Titles use external address for that period, and current age is calculated from birth year and current time. Ability traits describe individual differences such as talents, constitution, and personal limits; a **Skill Supplement** (`技能补充`) enters context only when that skill is available on the current turn. **Character Voice & Persona** (`角色印象`) records executable behavioral order for the period, trade-offs in conflict, speech habits, and common reactions. Full verbatim dialogue lines belong in events, and concrete behaviors toward related characters must also fit the relationship stage already established in that period. Fields, required conditions, and Layer 5 extra rules are listed in [Character Reference: Basic Info](reference/characters.md#basic-info).

A profile describes *how this person acts*, never *what state they are currently in*. Relationships, marriage, lineage, official posts, assets, possessions, injuries, current clothing, and gained or lost abilities come only from event mutations. Character location (`location`, legacy `所在`) and Current Location (`current_location`, legacy `当前地点`) belong to Scene State and are written by `write_scene` (legacy `写场景`). A profile writes only facts already established in or before its era, never mentioning people, identities, or events that appear only later. Open a separate profile when core identity, behavioral principles, value priorities, or stable appearance changes noticeably. Routine ability growth or equipment changes do not open a new profile; event mutations write them into Session State.

A profile whose `variants` (legacy `适用版本`) includes multiple variants is called a **Shared Profile** (`共享档案`), read identically by those variants. Separate profiles written independently for different variants covering the same era are called **Mirror Profiles** (`镜像档案`); their contents may partially overlap, but they are stored separately.

## Profile Resolution

A variant typically has profiles for several eras; which one applies on a given turn is decided by **Profile Resolution** (`档案解析`). The `default` (legacy `默认`), `condition` (legacy `生效条件`), and `parent_profile` (legacy `前置档案`) fields on a profile entry govern this. A **Default Profile** (`默认档案`) omits `condition` and always matches; each variant may have at most one. All other profiles must declare `condition`, stating the conditions under which the profile applies. Its syntax matches prerequisites—usually the confirmation of an event, such as a profile holding only after a given event is confirmed on a given branch. Full condition syntax is covered in Chapter 3. `parent_profile` names a profile of the same variant that precedes this profile, expressing chronological order rather than priority. Prerequisite chains must be acyclic, and the prerequisite profile's `variants` must intersect this profile's `variants`.

Profile Resolution runs on every read by the Protocol against Effective State without writing back to Session State. Only profiles whose `variants` includes the selected variant are considered. The default profile always matches; other profiles match when their activation condition evaluates to true. If a matching profile is an ancestor on another matching profile's prerequisite chain, it is superseded—tracing the prerequisite chain follows only profiles applicable to the current variant and stops immediately upon encountering an inapplicable profile. If one profile remains, it is the active profile. If multiple remain, it is a **profile conflict** (`档案冲突`); if none remain, it is a **resolution anomaly** (`解析异常`). In both failure cases, no profile enters context. Shifting from one active profile to another is called a **Stage Transition** (`切期`). Transitions are not registered separately: after Session State changes, the truth value of activation conditions changes, and the next read resolves a different active profile. Transitions are typically triggered by confirming an event referenced in an activation condition. A Stage Transition never triggers initialization.

Activation conditions carry several additional requirements. Every non-default profile's activation condition must contain an un-negated `event_confirmed` (legacy `事件确认`) or `worldline` (legacy `世界线`) condition (at least one of the two; see Chapter 3 "Prerequisites") and may not rely on time alone: it may either combine event confirmation and worldline with `all` to diverge into worldline-specific stages after a key turning point, or use worldline plus prerequisite profile to override the initial profile of a specific worldline. A profile representing an appointment, employment, new identity, or marriage must reference only branches that actually achieve that outcome; declining or deferring branches cannot stand in for gaining the identity. An activation condition must not reference ranks, skills, or states granted by the profile itself, and must not contain conditions that cannot be evaluated during Timeline Sealing, because pre-start history must also resolve profiles. The checker validates condition structure and references, the event-confirmation/worldline requirement, and seal-time evaluability. Whether a referenced branch genuinely achieves the outcome depends on the meaning of the branch and profile, and is verified by the author.

Under any opening time and event combination, each variant may have at most one active profile—a property called **profile mutual exclusion** (`档案互斥`). The checker verifies this during sampling: for each variant of each Character Group, it collects the events referenced by profile activation conditions, enumerates all state combinations of those events (absent, excluded, and confirmed on each branch) at every sampled year, and resolves profiles directly on a Session State holding only those records. Any conflict raises an error; if combinations exceed 4,096, the checker emits a hint and skips that variant. The remaining sampling checks are described in Chapter 4.

## Initialization

Besides indicating when a profile applies, each profile entry writes the abilities and equipment the character already possesses during that era. When opening time falls after some events, the abilities and equipment a Character Group already had before first appearing in this session are written once from the active profile's `initial_abilities` (`初始能力`) and `initial_equipment` (`初始装备`)—a step called **First-Appearance Initialization** (`首次登场初始化`). `initial_abilities` inherits and overrides step by step along the `parent_profile` (`前置档案`) chain from the earliest ancestor to the active profile. Omitted dimensions inherit the prerequisite's value, `rank_map` (`等级映射`) merges key by key (same key overrides), `single_rank` (`单值等级`) overrides directly, and `set` (`集合`) replaces wholesale (explicit `[]` clears the prerequisite's set). Each stage need only register initial abilities that changed.

`initial_equipment` (`初始装备`) does **not** inherit implicitly. Every stage's required initial equipment must be explicitly listed on that stage's profile entry; omitting it means that stage has no initial equipment. Each item specifies `equipment_id`, `state`, and `position`.

`initial_location` (`初始所在`) in `group.yaml` takes a location ID and is used when Session State has never recorded that Character Group's location. All these values are validated against declarations.

Initialization fills only what Session State has not yet recorded: rank dimensions fill only keys that have no value yet; set dimensions write only when Session State lacks that field entirely (an existing set, including an empty set, wins); equipment adds only when not yet held in Session State, and equipment declaring `unique: true` (`唯一: true`) is skipped without issuing if already held by another character; fields in `ability_removal_records` (`能力移除记录`) are not restored. Initialization writes record `first_appearance:{groupID}` (`初次登场·{groupID}`) with branch `初始化`, actual time equal to Current Time, and actual participants equal to that Character Group, and sets `initialized` (`已初始化`) to true. An empty start that fills nothing is still marked initialized. Each Character Group initializes only once; Stage Transitions never re-initialize, and Timeline Sealing does not initialize Character Groups without saved opening customization.

When initialization runs is determined by `init_mode` (`初始化方式`) in `group.yaml`, defaulting to `explicit` (`显式确认`). Both modes initialize only Character Groups that are enabled, not yet initialized, and have a valid active profile. A Character Group is **treated as present** (`视为在场`) when its `present` (`在场`) is true in Session State. For a Character Group using `explicit`, when treated as present and meeting the prerequisites above, context lists its pending initialization preview—the abilities and equipment computed by the rules above—to be written by the Narrative Model with the `confirm_init` (`确认初始化`) command. For a Character Group using `on_appearance` (`出场自动`), when it becomes an actual participant of a write or is treated as present after a write, it initializes automatically within the same commit. When a profile conflict or resolution anomaly occurs, initialization is skipped and routing logs it in the audit record (the per-turn record kept for authors that does not enter context; see Chapter 5). Being enabled, mentioned, or becoming a candidate never triggers initialization.

A Character Group counts as having **appeared** (`出场`) once treated as present, initialized, or recorded as an actual participant of a confirmed event. When marking a never-appeared Character Group present, `explicit` (legacy `显式确认`) requires confirming initialization first, whereas `on_appearance` (legacy `出场自动`) completes initialization within that commit. An already-appeared Character Group—for example, an actual participant of an event filled in during sealing—is not blocked from being marked present while uninitialized; its pending initialization preview stays in context until confirmed by the Narrative Model.

## Player

How the player participates in a session is governed by **Player Mode** (`玩家模式`), written at sealing and defaulting to `custom` (legacy `自建`, custom character). Both `custom` and `roleplay` (legacy `扮演`, play existing character) modes accept four optional general customizations under opening player configuration (runtime internal key `开局.玩家`): custom equipment (runtime internal key `自定义装备`, each item with `name`/`名称`, `note`/`说明`, `state`/`状态`, and `position`/`位置`; name must satisfy ID rules and not collide with Worldbook equipment names, and dynamic events may update its status/location, remove it, or transfer it to others via equipment paths), custom skills (runtime internal key `自定义技能`, each with `name`/`名称`, `note`/`说明`, and optional limit `限制`), extra skills (runtime internal key `额外技能`), and removed skills (runtime internal key `移除技能`; available when the Worldbook declares a skill library, mutually exclusive, directly overlaid onto the player-controlled character's available skills).

In **play-existing mode (`roleplay`, legacy `扮演`)**, the player portrays an enabled Character Group, called the played Character Group. Once Current Location is written, the played Character Group is treated as present, moves with Current Location, and initializes under the same initialization mode as other present Character Groups. Context marks it as player-controlled so the Narrative Model does not decide its words, actions, or thoughts. Its presence cannot be overwritten by `write_scene` (legacy `写场景`). Play-existing mode additionally supports optional incremental customization on top of the automatic baseline (runtime internal keys): ability overrides (`能力覆写`), removed abilities (`移除能力`), extra equipment (`额外装备`), and removed equipment (`移除装备`). When any of those four or custom equipment (`自定义装备`) is supplied, sealing merges the character's active profile initial abilities and initial equipment after pre-start history resolution, overlays the saved player customizations, and sets `initialized` (legacy `已初始化`) directly to true (without creating a `first_appearance:` / legacy `初次登场·` record, so subsequent initialization skips idempotently); when none of those five options is supplied, sealing does not initialize early and preserves standard sealing behavior. The Protocol also provides the read-only `roleplayBaseline` interface so the Opening Frontend can fetch the active profile, abilities, available skills, equipment, and location baseline of a specified Character Group for the chosen worldline, time, and history.

In **custom-character mode (`custom`, legacy `自建`)**, the player's identity is written in `opening.player.profile` (runtime internal key `开局.玩家.档案`), taking a subset of basic-info fields: `name` (legacy `姓名`), `titles` (legacy `称号`), `gender` (legacy `性别`), `birth_year` (legacy `出生年`), `species` (legacy `种族`), `origin` (legacy `出身`), `appearance` (legacy `稳定体貌`), and `attire` (legacy `穿着习惯`) (all optional). `opening.player` may also optionally specify `initial_abilities` (legacy `初始能力`) and `initial_equipment` (legacy `初始装备`), using the same syntax and legality requirements as profile entries. When no player block is given at sealing, it defaults to custom-character mode with an empty profile; when any of `initial_abilities`, `initial_equipment`, or custom equipment (runtime internal key `自定义装备`) is supplied, sealing writes them directly into `character.player` (runtime internal key `角色.玩家`) and sets `initialized` (legacy `已初始化`) to true, and otherwise keeps `character` (legacy `角色`) empty. A custom player has no ability traits and no Character Voice & Persona because the player decides their own words and actions and all abilities come from Session State. The custom player's Session State sits under the reserved Character Group ID `player` (legacy/runtime ID `玩家`). Once Current Location is written, it is treated as present, appears after other present characters in context, and uses `name` (legacy `姓名`) from its profile as its display name (or `玩家` when omitted).

In both modes, at the end of sealing, session-wide exclusive ownership cleanup runs for any `unique: true` (legacy `唯一: true`) equipment held by the player-controlled character, automatically removing that equipment from all other characters.

`player` (legacy/runtime ID `玩家`) is writable only in custom-character mode; writing it in play-existing mode raises an error. Neither preset events nor prerequisites may reference `player`: who the player is cannot be known until opening, so preset content has no way to refer to them. Player state is written solely by dynamic events during roleplay.

## Sample Walkthrough

The following real Character Groups from the sample *Romance of the Three Kingdoms*, supplemented with brief generic syntax examples, illustrate how these rules take shape. *Romance of the Three Kingdoms* contains 37 Character Groups and 45 profiles; `刘备`, `关羽`, `张飞`, `卢植`, `曹操`, and `董卓` have multiple stage profiles, while the remaining groups are single-variant, single-profile. Multi-variant and explicit-confirmation mechanics not used in the main sample are illustrated with generic examples afterward.

### Liu Bei (`group.yaml` Canonical English Schema)

`刘备`'s `group.yaml` uses canonical English keys (legacy Chinese keys remain 100% compatible); single-variant groups omit `variants` and each profile's `variants`:

```yaml
display_name: 刘备
aliases:
  - 玄德
pack: 第一回群像
category: 结义兄弟
enabled_by_default: true
init_mode: on_appearance
initial_location: 涿县
profiles:
  - profile_id: 刘备·白身期
    default: true
    initial_abilities:
      勇力: 骁勇
  - profile_id: 刘备·结义起兵期
    parent_profile: 刘备·白身期
    condition:
      event_confirmed:
        event_id: 桃园结义
        branch_id: 结义
  - profile_id: 刘备·安喜县尉期
    parent_profile: 刘备·结义起兵期
    condition:
      event_confirmed:
        event_id: 微铨安喜县尉
  - profile_id: 刘备·平原县令期
    parent_profile: 刘备·安喜县尉期
    condition:
      event_confirmed:
        event_id: 赦罪守平原
```

`display_name` (`显示名`) is `刘备` and `aliases` (`别名`) is `[玄德]`; `玄德` detects whether recent messages mention Liu Bei. `initial_location` (`初始所在`) is `涿县`. `刘备·白身期` is the default profile, and the other three advance in sequence along the prerequisite chain: confirming `桃园结义` on branch `结义` transitions to `刘备·结义起兵期`, confirming `微铨安喜县尉` transitions to `刘备·安喜县尉期`, and confirming `赦罪守平原` transitions to `刘备·平原县令期`. All three later stages inherit `勇力: 骁勇` from `白身期` along the prerequisite chain.

With all other choices left at default, sealing at different timestamps produces: at `中平001年04月02日` (opening plan `榜前长叹`), `桃园结义` has not happened yet, so Liu Bei's active profile is `刘备·白身期`; at `中平001年04月04日`, `桃园结义` on `中平001年04月03日` has been filled in, so `刘备·结义起兵期` supersedes its prerequisite and becomes active; after `中平001年06月02日` and `中平001年08月20日`, `微铨安喜县尉` and `赦罪守平原` have been filled in sequentially, so sealing anywhere from `中平002年` through `中平007年` yields `刘备·平原县令期`. During profile-mutual-exclusion sampling, the checker enumerates combinations of events referenced by those conditions—far below the 4,096 limit—with no conflicts in any sampled year.

### Multi-Variant Shared and Mirror Profiles

All Character Groups in *Romance of the Three Kingdoms* are single-variant. For works needing selectable protagonists or divergent routes at opening, declare `variants` (`版本`) in `group.yaml`. For example, a protagonist Character Group with `版本A` and `版本B` (or male and female variants) must declare both `default_variant` (`默认版本`) and every profile's `variants` (`适用版本`):

- **Shared profile**: If both variants share early experiences, set `variants: [版本A, 版本B]` on the default-era profile so both openings read the same early profile.
- **Mirror profiles**: Once storylines diverge, give separate profiles `variants: [版本A]` and `variants: [版本B]`, branching via events referenced in their respective activation conditions or `character_variant` (`角色版本`) conditions with no conflict.

### Liu Bei: Oath Stage

This stage uses the group-level baseline in `characters/刘备/basic-info.txt` and omits `basic-info.txt` from the stage directory (canonical English keys shown; legacy Chinese keys remain compatible):

```yaml
name: 刘备
gender: 男
species: 汉人
origin: 涿县楼桑村人，与母以贩屦织席起家。
appearance:
  build: 身长七尺五寸。
  features:
    - 两耳垂肩
    - 双手过膝
    - 目能自顾其耳
    - 面如冠玉
    - 唇如涂脂
abilities:
  traits: []
  skill_notes: []
```

The file omits profile ID, which comes from the directory name. The same era's `persona.txt` records `core_identity` (`结义长兄，义军之首`), three behavioral principles, four value priorities, speech patterns (`self_and_address: 自称「备」，人常以字「玄德」称之。`), three general reactions, and two behavioral prohibitions. If a card declares a skill library, a set dimension (such as `功法`), and `skill_rules` (`技能可用`), profiles may also record individual presentation and personal restrictions for a specific skill under `abilities.skill_notes` (`能力特征.技能补充`); each entry enters context alongside the profile only when that skill is currently available in Session State.

### Initialization

All 37 Character Groups in *Romance of the Three Kingdoms* set `init_mode: on_appearance` (legacy `初始化方式: 出场自动`). After sealing `榜前长叹` (`中平001年04月02日`) and using `write_scene` (`写场景`) to set Current Location to `涿县` with `刘备` and `张飞` present, the same commit automatically writes `first_appearance:刘备` (`初次登场·刘备`) and `first_appearance:张飞` (branch `初始化`), filling initial ability `勇力: 骁勇` from each active profile while preserving earlier sealed records such as `游学师承` (which writes `关系.卢植: 师生`).

If another card omits `init_mode` on a Character Group (using default `explicit` / `显式确认`), attempting to mark that never-appeared group present directly raises a Protocol error stating that the Character Group must confirm initialization first; while present and pending initialization, the events section of context lists its pending initialization preview so narrative prose can emit a `confirm_init` (`确认初始化`) command to complete it. Actual participants of events filled in during sealing count as already appeared, so marking them present before initialization is not blocked, and their pending initialization preview likewise remains in context awaiting confirmation.
