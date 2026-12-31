# Reference: Characters

This document lists every declaration and field for abilities, character groups, and profiles. See Chapter 2 ("Characters") for conceptual explanations.

Canonical English paths and YAML keys are shown first alongside their legacy Chinese compatibility aliases. Existing Chinese projects remain fully readable and can be migrated with `ygg migrate <project-dir> --to-english`.

## Ability Dimensions

`settings/abilities.yaml` (legacy `设定/能力.yaml`) has two required keys: `dimensions` (`维度`) and `skill_rules` (`技能可用`). `dimensions` maps dimension names to dimension declarations. Dimension names must not collide with Layer 1 skeleton character fields (`present`, `location`, `equipment`, `ability_removal_records`, `initialized`) or Layer 2 character fields.

| Type (English) | Legacy Alias | Declared Keys | Session Path | Comparison | Mutation Operations |
| --- | --- | --- | --- | --- | --- |
| `rank_map` | `等级映射` | `type`, `rank`, `keys` (all required) | `character.{groupID}.{dimension}.{key}` | By position in the rank sequence | `promote`, `set`, `remove` |
| `single_rank` | `单值等级` | `type`, `rank` required; `overall_power` optional | `character.{groupID}.{dimension}` | By position in the rank sequence | `promote`, `set`, `remove` |
| `set` | `集合` | `type`, `member` (all required) | `character.{groupID}.{dimension}` | Membership check | `add`, `remove` |

| Key (English) | Legacy Alias | Syntax |
| --- | --- | --- |
| `rank` | `等级` | Rank sequence name; see the [Worldbook Reference](worldbook.md) |
| `keys` | `键` | Non-empty, duplicate-free list, or map of key-group name -> key list with keys unique across groups |
| `overall_power` | `综合实力` | Boolean; at most one single-rank dimension may set `true` |
| `member` | `成员` | `text` (`文本`), or `{library: name, where: {field: value, …}}` (`{条目库, 条件}`); `where` is optional and non-empty, and its fields must be declared in that library |

## Skill Availability

`skill_rules` (`技能可用`) is a list of rules. Declaring rules requires a skill library (`skills` / `技能`). Every skill in the skill library must match exactly one rule.

| Rule (English) | Legacy Alias | Key (English) | Legacy Alias | Syntax |
| --- | --- | --- | --- | --- |
| `rank_threshold` | `等级门槛` | `when` | `适用` | Non-empty map: skill field -> value, selecting skills governed by this rule |
| | | `rule` | `规则` | `rank_threshold` |
| | | `dimension` | `维度` | A rank-map dimension |
| | | `key_field` | `键字段` | Skill field whose value must be a key of that dimension |
| | | `rank_field` | `等级字段` | Skill field whose value must exist in that dimension's rank sequence |
| | | `key_group` | `键组` | Optional; key-group name of that dimension; `key_field`'s value must belong to that group |
| `set_member` | `集合持有` | `when` | `适用` | Same as above |
| | | `rule` | `规则` | `set_member` |
| | | `dimension` | `维度` | A set dimension; the skill is available when its `id` is present |

Skill fields referenced by a rule (`when`, `key_field`, and `rank_field`) must be declared in the skill library; `key_field` and `rank_field` are required only for skills that match the rule's `when` filter.

## Mutation Operations

| Target | Operation | Value | Write Behavior |
| --- | --- | --- | --- |
| Rank dimension | `promote` (`提升`) | Rank | Writes when unset or when the new rank is higher; otherwise leaves unchanged. Clears the field's removal record |
| | `set` (`设定`) | Rank | Writes directly (may demote). Clears the field's removal record |
| | `remove` (`移除`) | None | Deletes the key or field and records it in removal records |
| Set dimension | `add` (`新增`), `remove` (`移除`) | Member | Adds or removes one item at a time without creating duplicates; removing an absent member does not error |
| Equipment `equipment.{equipmentID}` | `add` (`新增`) | `{state, position}` (`{状态, 位置}`) | Adds when unowned; keeps existing status and position when already owned. For `unique: true` equipment, preset events skip the write if any character already holds it, while dynamic events automatically remove it from any other holder |
| | `set` (`设定`) | `{state, position}` | Writes directly; for `unique: true` equipment, automatically removes it from any other holder |
| | `remove` (`移除`) | None | Deletes the entry |

Equipment `state` comes from `vocab.equipment_state` (`词表.装备状态`), and `position` is text. In dynamic events, `equipmentID` may also be a name declared in the session's custom equipment. Ability removal records are maintained by the protocol using relative field paths.

## Character Groups

Fields in `characters/{groupID}/group.yaml` (legacy `角色/{角色组ID}/角色组.yaml`), written in the order below. Optional fields with no content omit the entire key.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `display_name` | `显示名` | No | Text; defaults to the character group ID | 4 |
| `aliases` | `别名` | No | Non-empty, duplicate-free list of text | 3 |
| `pack` | `角色包` | Yes | One of the character packs in `settings/character-types.yaml` | 3 |
| `category` | `分类` | Yes | One of the categories in `settings/character-types.yaml` | 3 |
| `enabled_by_default` | `默认启用` | Yes | Boolean | 3 |
| `default_variant` | `默认版本` | Required when `variants` is declared | Variant ID; omit when `variants` is omitted | 3 |
| `init_mode` | `初始化方式` | No | `explicit` (`显式确认`) or `on_appearance` (`出场自动`); defaults to `explicit` | 3 |
| `initial_location` | `初始所在` | No | Location ID | 3 |
| `variants` | `版本` | No | Non-empty list of variants with unique `variant_id`; when omitted, treated as a single variant whose ID equals the character group ID | 3 |
| `profiles` | `档案` | Yes | Non-empty list of profile entries matching subdirectories under `profiles/` 1:1 | 3 |

Aliases must not duplicate within the same group, including variant aliases. Collisions with another character group's alias emit a hint.

## Variants

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `variant_id` | `版本ID` | Yes | Text | 3 |
| `display_name` | `显示名` | No | Text | 4 |
| `aliases` | `别名` | No | Text list; applies only when this variant is selected for the session | 3 |
| `summary` | `简介` | No | Text; shown to the player when choosing a variant at opening | 4 |

## Profile Entries

| Field (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `profile_id` | `档案ID` | Yes | Equals its subdirectory name under `profiles/`; unique |
| `variants` | `适用版本` | Required when group `variants` is declared | Non-empty, duplicate-free list of variant IDs; omit when group `variants` is omitted |
| `default` | `默认` | No | Boolean; at most one default profile per variant |
| `parent_profile` | `前置档案` | No | Profile ID sharing at least one applicable variant with this profile; prerequisite chains must be acyclic |
| `condition` | `生效条件` | Required for non-default profiles | Condition (see the [Event Reference](events.md)); must contain a positive reference to event confirmation or worldline, and must not contain sealing-unevaluable conditions. Omitted on default profiles |
| `initial_abilities` | `初始能力` | No | Non-empty map: dimension name -> initial value. Rank maps write `{key: rank}`, single ranks write a rank, and sets write a duplicate-free member list (`[]` clears inherited values) |
| `initial_equipment` | `初始装备` | No | Non-empty list; each item contains only `equipment_id` (`装备ID`), `state` (`状态`), and `position` (`位置`). `equipment_id` must exist in the equipment library without duplicates, `state` comes from `vocab.equipment_state`, and `position` is text |

Every variant must have at least one applicable profile. All profile entry fields belong to Layer 3.

`initial_abilities` inherits and overrides along the `parent_profile` chain from the earliest prerequisite to the current profile. Rank maps merge by key with later values overriding the same key; single ranks override directly; sets replace wholesale (`[]` clears). Dimensions omitted in later stages inherit earlier values. Each stage's `initial_equipment` is declared independently and explicitly without implicit inheritance; omitting it means that stage has no initial equipment.

## Basic Info

| Mode | `characters/{groupID}/basic-info.txt` | `characters/{groupID}/profiles/{profileID}/basic-info.txt` | Required-Field Check |
| --- | --- | --- | --- |
| Two-layer | Optional group-level baseline; its presence enables two-layer mode | Optional stage delta; may be omitted when fully inheriting | Merged state of each stage |
| Single-layer | Omitted | Required for every stage (legacy format) | Each stage file |

Two-layer mode merges according to the table below; keys omitted in the delta inherit group-level values. Every stage always retains its own independent `persona.txt` (`角色印象.txt`).

| Field Form | Merged Result After Stage Delta |
| --- | --- |
| Scalar | Overridden by the stage value |
| Map with declared subfields | Subfields merged recursively |
| Ordinary list | Replaced wholesale; optional lists write `[]` to clear and remove the key from the merged state |
| Required `abilities.traits` | Replaced wholesale; writing `[]` preserves an empty list |
| `abilities.skill_notes` | Writing `[]` clears the entire list and preserves the key. Otherwise replaces matching `skill_id` items in place, retains unoverridden baseline items, and appends new items in delta order |

The default length budget (`文本.长度`) for `basic_info` is 500 characters. Two-layer mode checks each stage's merged state once; baselines and deltas are not counted separately. Layer 5 may only append optional fields under `extra_profile_fields` (`档案追加字段`) in `settings/text-rules.yaml`.

| Field (English) | Legacy Alias | Required | Syntax | Layer |
| --- | --- | --- | --- | --- |
| `name` | `姓名` | Yes | Text | 4 |
| `titles` | `称号` | No | Phrase list | 4 |
| `gender` | `性别` | Yes | Text | 4 |
| `birth_year` | `出生年` | No | Enum: `calendar` (`纪年`) | 3 |
| `species` | `种族` | Yes | Text | 4 |
| `origin` | `出身` | Yes | Text | 4 |
| `appearance` | `稳定体貌` | Yes | Subfields; write at least one | 4 |
| `attire` | `穿着习惯` | No | Text list | 4 |
| `abilities` | `能力特征` | Yes | Subfields; both subfields are required | 1, 3, 4 |

| Field | Subfield (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- | --- |
| `appearance` | `hair` | `发色发型` | No | Text |
| | `eyes` | `瞳色` | No | Text |
| | `build` | `体型` | No | Text |
| | `features` | `特征` | No | Phrase list |
| `abilities` | `traits` | `特征` | Yes | Text list; may be empty |
| | `skill_notes` | `技能补充` | Yes | List; may be empty. Each item writes `skill_id` (`技能ID`) and at least one of `expression` (`个体表现`) or `limits` (`个体限制`) |

Profiles do not record age; writing explicit age text in prose emits a hint. Profiles do not write `profile_id`, and must not contain keys outside the field tables and declared extra profile fields.

## Character Voice & Persona

All fields in `characters/{groupID}/profiles/{profileID}/persona.txt` (legacy `角色印象.txt`) belong to Layer 4. Exceeding suggested item counts emits a hint only.

| Field (English) | Legacy Alias | Required | Syntax | Suggested Count |
| --- | --- | --- | --- | --- |
| `core_identity` | `核心身份` | Yes | Phrase list | 1–3 |
| `principles` | `行为准则` | Yes | Text list | 2–4 |
| `values` | `价值优先` | Yes | Phrase list, from highest to lowest | 2–4 |
| `speech` | `表达规律` | Yes | Subfields; write at least one | |
| `general_reactions` | `通用反应` | Yes | Situation list | 2–5 |
| `relationship_behavior` | `关系表现` | No | Situation list; for named characters, keys use Layer 2 relationship stages and occasions | 1–5 |
| `taboos` | `表现禁区` | Yes | Prohibition list (`ban_list`) | 1–4 |

| Subfield of `speech` | Legacy Alias | Syntax |
| --- | --- | --- |
| `self_and_address` | `自称与称呼` | Text |
| `sentence_style` | `句式` | Text list |
| `tone_shifts` | `语气变化` | Situation list |
| `situational_variance` | `场合差异` | Situation list |
| `inner_vs_outer` | `内外差` | Text list |
| `verbal_tics` | `口头特征` | Phrase list; at most 8 characters for non-Latin text, or up to 24 characters (3x) when containing Latin letters |

## Custom Player

In custom mode, the player's identity is written under `opening.player.profile` (`开局.玩家.档案`), using a subset of basic info fields (all optional, following the tables above). `opening.player` may also optionally specify `initial_abilities` (`初始能力`) and `initial_equipment` (`初始装备`) plus custom equipment, custom skills, extra skills, and removed skills. Providing initial abilities, initial equipment, or custom equipment causes Timeline Sealing to write `character.player` directly and mark it initialized; omitting all three does not create `character.player`.

| Fields |
| --- |
| `name`, `titles`, `gender`, `birth_year`, `species`, `origin`, `appearance`, `attire` |

## Player Opening Customizations (Custom, Existing, and Existing-Only Overrides)

| Field (Legacy / Internal) | Applicable Modes | Syntax |
| --- | --- | --- |
| `自定义装备` | Custom, existing | Non-empty list; each item contains only `name`, `description`, `state`, and `position`. `name` must be valid, contain no `.`, not collide with Worldbook equipment, and be unique within the list; `state` comes from `vocab.equipment_state` |
| `自定义技能` | Custom, existing | Non-empty list; each item contains only `name`, `description`, and optional `limits`; `name` must be unique |
| `额外技能` | Custom, existing | Non-empty, duplicate-free list of skill IDs (requires a skill library); must not overlap removed skills |
| `移除技能` | Custom, existing | Non-empty, duplicate-free list of skill IDs (requires a skill library); must not overlap extra skills |
| `能力覆写` | Existing | Non-empty map: dimension name -> override value (rank maps override per key; single ranks and sets override wholesale; sets accept `[]`) |
| `移除能力` | Existing | Non-empty, duplicate-free list of relative field paths; must not conflict with overridden paths |
| `额外装备` | Existing | Non-empty list `[{equipment_id, state, position}]`; must not overlap removed equipment |
| `移除装备` | Existing | Non-empty, duplicate-free list of equipment IDs; must not overlap extra equipment |
