# Reference: Characters

This document lists every declaration and field for abilities, character groups, and profiles. See Chapter 2 ("Characters") for conceptual explanations.

## Ability Dimensions

`设定/能力.yaml` has two required keys: `维度` and `技能可用`. `维度` maps dimension names to dimension declarations. Dimension names must not collide with Layer 1 skeleton character fields (`在场`, `所在`, `装备`, `能力移除记录`, `已初始化`) or Layer 2 character fields.

| Type | Declared Keys | Session Path | Comparison | Mutation Operations |
| --- | --- | --- | --- | --- |
| `等级映射` (rank map) | `类型`, `等级`, `键` (all required) | `角色.{角色组ID}.{维度}.{键}` | By position in the rank sequence | `提升` (promote), `设定` (set), `移除` (remove) |
| `单值等级` (single rank) | `类型`, `等级` required; `综合实力` optional | `角色.{角色组ID}.{维度}` | By position in the rank sequence | `提升` (promote), `设定` (set), `移除` (remove) |
| `集合` (set) | `类型`, `成员` (all required) | `角色.{角色组ID}.{维度}` | Membership check | `新增` (add), `移除` (remove) |

| Key | Syntax |
| --- | --- |
| `等级` | Rank sequence name; see the [Worldbook Reference](worldbook.md) |
| `键` | Non-empty, duplicate-free list, or map of key-group name -> key list with keys unique across groups |
| `综合实力` | Boolean; at most one single-rank dimension may set `true` |
| `成员` | `文本`, or `{条目库: 库名, 条件: {字段: 值, …}}`; `条件` is optional and non-empty, and its fields must be declared in that library |

## Skill Availability

`技能可用` is a list of rules. Declaring rules requires a skill library (`技能`). Every skill in the skill library must match exactly one rule.

| Rule | Key | Syntax |
| --- | --- | --- |
| `等级门槛` (rank gate) | `适用` | Non-empty map: skill field -> value, selecting skills governed by this rule |
| | `规则` | `等级门槛` |
| | `维度` | A rank-map dimension |
| | `键字段` | Skill field whose value must be a key of that dimension |
| | `等级字段` | Skill field whose value must exist in that dimension's rank sequence |
| | `键组` | Optional; key-group name of that dimension; `键字段`'s value must belong to that group |
| `集合持有` (set membership) | `适用` | Same as above |
| | `规则` | `集合持有` |
| | `维度` | A set dimension; the skill is available when its `技能ID` is present |

Skill fields referenced by a rule (fields in `适用`, `键字段`, and `等级字段`) must be declared in the skill library; `键字段` and `等级字段` are required only for skills that match the rule's `适用` filter.

## Mutation Operations

| Target | Operation | Value | Write Behavior |
| --- | --- | --- | --- |
| Rank dimension | `提升` (promote) | Rank | Writes when unset or when the new rank is higher; otherwise leaves unchanged. Clears the field's ability removal record |
| | `设定` (set) | Rank | Writes directly (may demote). Clears the field's ability removal record |
| | `移除` (remove) | None | Deletes the key or field and records it in `能力移除记录` |
| Set dimension | `新增` (add), `移除` (remove) | Member | Adds or removes one item at a time without creating duplicates; removing an absent member does not error |
| Equipment `装备.{装备ID}` | `新增` (add) | `{状态, 位置}` | Adds when unowned; keeps existing status and location when already owned. For `唯一: true` equipment, preset events skip the write if any character already holds it, while dynamic events automatically remove it from any other holder |
| | `设定` (set) | `{状态, 位置}` | Writes directly; for `唯一: true` equipment, automatically removes it from any other holder |
| | `移除` (remove) | None | Deletes the entry |

Equipment status comes from `词表.装备状态`, and location is text. In dynamic events, `装备ID` may also be a name declared in the session's `开局.玩家.自定义装备`. Ability removal records are maintained by the protocol using relative field paths, such as `武艺.剑术` or `勇力`.

## Character Groups

Fields in `角色/{角色组ID}/角色组.yaml`, written in the order below. Optional fields with no content omit the entire key.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `显示名` | No | Text; defaults to the character group ID | 4 |
| `别名` | No | Non-empty, duplicate-free list of text | 3 |
| `角色包` | Yes | One of the character packs in `设定/角色分类.yaml` | 3 |
| `分类` | Yes | One of the categories in `设定/角色分类.yaml` | 3 |
| `默认启用` | Yes | Boolean | 3 |
| `默认版本` | Required when `版本` is declared | Variant ID; omit when `版本` is omitted | 3 |
| `初始化方式` | No | `显式确认` (explicit confirmation) or `出场自动` (automatic on appearance); defaults to `显式确认` | 3 |
| `初始所在` | No | Location ID | 3 |
| `版本` | No | Non-empty list of variants with unique `版本ID`; when omitted, treated as a single variant whose ID equals the character group ID | 3 |
| `档案` | Yes | Non-empty list of profile entries matching subdirectories under `档案/` 1:1 | 3 |

Aliases must not duplicate within the same group, including variant aliases. Collisions with another character group's alias emit a hint.

## Variants

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `版本ID` | Yes | Text | 3 |
| `显示名` | No | Text | 4 |
| `别名` | No | Text list; applies only when this variant is selected for the session | 3 |
| `简介` | No | Text; shown to the player when choosing a variant at opening | 4 |

## Profile Entries

| Field | Required | Syntax |
| --- | --- | --- |
| `档案ID` | Yes | Equals its subdirectory name under `档案/`; unique |
| `适用版本` | Required when `版本` is declared | Non-empty, duplicate-free list of variant IDs; omit when `版本` is omitted |
| `默认` | No | Boolean; at most one default profile per variant |
| `前置档案` | No | Profile ID sharing at least one applicable variant with this profile; prerequisite chains must be acyclic |
| `生效条件` | Required for non-default profiles | Condition (see the [Event Reference](events.md)); must contain a positive reference to event confirmation or worldline, and must not contain sealing-unevaluable conditions. Omitted on default profiles |
| `初始能力` | No | Non-empty map: dimension name -> initial value. Rank maps write `{键: 等级}`, single ranks write a rank, and sets write a duplicate-free member list (`[]` clears inherited values) |
| `初始装备` | No | Non-empty list; each item contains only `装备ID`, `状态`, and `位置`. `装备ID` must exist in the equipment library without duplicates, `状态` comes from `词表.装备状态`, and `位置` is text |

Every variant must have at least one applicable profile. All profile entry fields belong to Layer 3.

`初始能力` inherits and overrides along the `前置档案` chain from the earliest prerequisite to the current profile. Rank maps merge by key with later values overriding the same key; single ranks override directly; sets replace wholesale (`[]` clears). Dimensions omitted in later stages inherit earlier values. Each stage's `初始装备` is declared independently and explicitly without implicit inheritance; omitting it means that stage has no initial equipment.

## Basic Info

| Mode | `角色/{角色组ID}/基本信息.txt` | `角色/{角色组ID}/档案/{档案ID}/基本信息.txt` | Required-Field Check |
| --- | --- | --- | --- |
| Two-layer | Optional group-level baseline; its presence enables two-layer mode | Optional stage delta; may be omitted when fully inheriting | Merged state of each stage |
| Single-layer | Omitted | Required for every stage (legacy card format) | Each stage file |

Two-layer mode merges according to the table below; keys omitted in the delta inherit group-level values. Every stage always retains its own independent `角色印象.txt`.

| Field Form | Merged Result After Stage Delta |
| --- | --- |
| Scalar | Overridden by the stage value |
| Map with declared subfields | Subfields merged recursively |
| Ordinary list | Replaced wholesale; optional lists write `[]` to clear and remove the key from the merged state |
| Required `能力特征.特征` | Replaced wholesale; writing `[]` preserves an empty list |
| `能力特征.技能补充` | Writing `[]` clears the entire list and preserves the key. Otherwise replaces matching `技能ID` items in place, retains unoverridden baseline items, and appends new items in delta order |

The default length budget (`文本.长度`) for basic info is 500 characters. Two-layer mode checks each stage's merged state once; baselines and deltas are not counted separately. The field tables below apply to both modes. Layer 5 may only append optional fields under `档案追加字段` in `设定/文本规范.yaml`.

| Field | Required | Syntax | Layer |
| --- | --- | --- | --- |
| `姓名` | Yes | Text | 4 |
| `称号` | No | Phrase list | 4 |
| `性别` | Yes | Text | 4 |
| `出生年` | No | Enum: `纪年` | 3 |
| `种族` | Yes | Text | 4 |
| `出身` | Yes | Text | 4 |
| `稳定体貌` | Yes | Subfields; write at least one | 4 |
| `穿着习惯` | No | Text list | 4 |
| `能力特征` | Yes | Subfields; both subfields are required | 1, 3, 4 |

| Field | Subfield | Required | Syntax |
| --- | --- | --- | --- |
| `稳定体貌` | `发色发型` | No | Text |
| | `瞳色` | No | Text |
| | `体型` | No | Text |
| | `特征` | No | Phrase list |
| `能力特征` | `特征` | Yes | Text list; may be empty |
| | `技能补充` | Yes | List; may be empty. Each item writes `技能ID` and at least one of `个体表现` or `个体限制` (both non-empty text lists). `技能ID` must exist in the skill library without duplicates |

Profiles do not record age; writing `N岁` in prose emits a hint. Profiles do not write `档案ID`, and must not contain keys outside the field tables and declared extra profile fields.

## Character Voice & Persona

All fields in `角色/{角色组ID}/档案/{档案ID}/角色印象.txt` belong to Layer 4. Exceeding suggested item counts emits a hint only.

| Field | Required | Syntax | Suggested Count |
| --- | --- | --- | --- |
| `核心身份` | Yes | Phrase list | 1–3 |
| `行为准则` | Yes | Text list | 2–4 |
| `价值优先` | Yes | Phrase list, from highest to lowest | 2–4 |
| `表达规律` | Yes | Subfields; write at least one | |
| `通用反应` | Yes | Situation list | 2–5 |
| `关系表现` | No | Situation list; for named characters, keys use Layer 2 relationship stages and occasions | 1–5 |
| `表现禁区` | Yes | Prohibition list | 1–4 |

| Subfield of `表达规律` | Syntax |
| --- | --- |
| `自称与称呼` | Text |
| `句式` | Text list |
| `语气变化` | Situation list |
| `场合差异` | Situation list |
| `内外差` | Text list |
| `口头特征` | Phrase list; at most 8 characters per item |

## Custom Player

In custom mode, the player's identity is written under `开局.玩家.档案`, using a subset of basic info fields (all optional, following the tables above). `开局.玩家` may also optionally specify `初始能力` and `初始装备` (same shapes and validation rules as profile entries; custom players take only explicitly provided initial values) plus the dual-mode fields `自定义装备`, `自定义技能`, `额外技能`, and `移除技能`. Providing any of `初始能力`, `初始装备`, or `自定义装备` causes Timeline Sealing to write `角色.玩家` directly and set `已初始化` to `true`; omitting all three does not create `角色.玩家`.

| Fields |
| --- |
| `姓名`, `称号`, `性别`, `出生年`, `种族`, `出身`, `稳定体貌`, `穿着习惯` |

## Player Opening Customizations (Custom, Existing, and Existing-Only Overrides)

| Field | Applicable Modes | Syntax |
| --- | --- | --- |
| `自定义装备` | Custom, existing | Non-empty list; each item contains only `名称`, `说明`, `状态`, and `位置`. `名称` must be valid, contain no `.`, not collide with Worldbook equipment, and be unique within the list; `状态` comes from `词表.装备状态` |
| `自定义技能` | Custom, existing | Non-empty list; each item contains only `名称`, `说明`, and optional `限制`; `名称` must be unique |
| `额外技能` | Custom, existing | Non-empty, duplicate-free list of skill IDs (requires a skill library); must not overlap `移除技能` |
| `移除技能` | Custom, existing | Non-empty, duplicate-free list of skill IDs (requires a skill library); must not overlap `额外技能` |
| `能力覆写` | Existing | Non-empty map: dimension name -> override value (rank maps override per key; single ranks and sets override wholesale; sets accept `[]`) |
| `移除能力` | Existing | Non-empty, duplicate-free list of relative field paths (same format as `能力移除记录`); must not conflict with paths overridden by `能力覆写` |
| `额外装备` | Existing | Non-empty list `[{装备ID, 状态, 位置}]` (same syntax as `初始装备`); must not overlap `移除装备` |
| `移除装备` | Existing | Non-empty, duplicate-free list of equipment IDs; must not overlap `额外装备` |
