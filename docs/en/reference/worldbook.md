# Reference: Worldbook

This document lists every directory, file, ID, declaration, and template in a Worldbook. See Chapter 1 ("Worldbook") for conceptual explanations.

New projects use the canonical English disk layout, YAML keys, and built-in enums listed below. Existing v1.0–v1.4.0 Chinese projects remain 100% compatible for reading and validation, and can be converted with `ygg migrate <project-dir> --to-english`. Mixing English and legacy Chinese synonyms for the same slot or key inside one directory or YAML mapping fails fast with `目录.双语冲突` or `字段.双语冲突`.

## Directories

| Kind | Directory (Canonical English) | Legacy Chinese Alias | Layer | Requirement |
| --- | --- | --- | --- | --- |
| Fixed roots | `characters/`, `history/`, `settings/` | `角色/`, `历史/`, `设定/` | 1 | Required |
| Text containers | `overview/`, `roleplay-rules/` | `世界概况/`, `扮演准则/` | 4, 5 | Fixed names; hold prose for the model only, read in filename codepoint order. `overview/` optionally allows `overview/worldlines/{worldlineID}/*.txt` for worldline-specific overviews |
| Entry libraries | Library names declared in `settings/libraries.yaml` | `设定/条目库.yaml` | 2 | Laid out flat under the Worldbook root; undeclared directories raise an error |

Files and directories starting with `.` are not read.

## Fixed Roots

| Path (Canonical English) | Legacy Chinese Alias | Extension | Content |
| --- | --- | --- | --- |
| `characters/{groupID}/group.yaml` | `角色/{角色组ID}/角色组.yaml` | `.yaml` | Character group, variants, and profile entries; see the [Character Reference](characters.md) |
| `characters/{groupID}/basic-info.txt` | `角色/{角色组ID}/基本信息.txt` | `.txt` | Optional group-level basic info baseline; its presence enables two-layer mode |
| `characters/{groupID}/profiles/{profileID}/basic-info.txt` | `角色/{角色组ID}/档案/{档案ID}/基本信息.txt` | `.txt` | Required in single-layer mode with full basic info; holds stage deltas in two-layer mode and may be omitted |
| `characters/{groupID}/profiles/{profileID}/persona.txt` | `角色/{角色组ID}/档案/{档案ID}/角色印象.txt` | `.txt` | Required for every stage; the profile directory allows only this file and `basic-info.txt` |
| `history/events/{eventID}/event.txt` | `历史/事件/{事件ID}/事件.txt` | `.txt` | Preset event; see the [Event Reference](events.md) |
| `history/events/{eventID}/characters/{groupID}.txt` | `历史/事件/{事件ID}/角色/{角色组ID}.txt` | `.txt` | Character Perspective; an event directory contains only `event.txt` and `characters/` |
| `history/arcs/{arcID}.yaml` | `历史/事件串/{事件串ID}.yaml` | `.yaml` | Event arc |
| `history/worldlines/{worldlineID}.yaml` | `历史/世界线/{世界线ID}.yaml` | `.yaml` | Worldline (optional) |
| `history/opening-options.yaml` | `历史/开局选项.yaml` | `.yaml` | Opening options (optional) |
| `history/opening-plans/{planID}.yaml` | `历史/开局方案/{方案ID}.yaml` | `.yaml` | Opening plan |
| `settings/{name}.yaml` | `设定/{声明名}.yaml` | `.yaml` | Declaration; see [Declaration Files](#declaration-files) |

Fixed roots do not contain library notes files.

## Entry Libraries Read by the Protocol

| Library (English) | Legacy Alias | Fields Read by the Protocol | Purpose |
| --- | --- | --- | --- |
| `skills` | `技能` | `id` (or `skills_id` / `技能ID`) and fields referenced by skill availability rules | Computes available skills, expands skill entries, validates skill supplements, and checks skill members in set dimensions |
| `equipment` | `装备` | `id` (or `equipment_id` / `装备ID`), optional built-in boolean field `unique` (`唯一`, default `false`) | Keys equipment in Session State, initial equipment, equipment referenced in mutations, and session-wide exclusive ownership (the entry itself does not record original or current owners) |
| `locations` | `地点` | `id` (or `locations_id` / `地点ID`), parent inferred from directories, optional `coords`, `isolated_space`, `channels`, `basemap` | Landmark of the current location, location chain, `current_scene` condition, and comparisons of character location (`location`) |

All three libraries are optional. The location library (`locations`) must use hierarchical organization (`hierarchy` / `按上下级`). Conditions and fields that depend on a library are unavailable when that library is not declared.

## Extensions

| Extension | Reader | Portion Entering Context or Shown to the Player |
| --- | --- | --- |
| `.txt` | Narrative Model | Text fields after stripping machine fields, selected according to each routing section's rules |
| `.yaml` | Tools | Only: display names and aliases of character groups and variants, variant summaries; event arc overviews, worldline overviews, opening option questions (optional) and option labels, opening plan overviews |

Both file types use YAML syntax. Wording checks scan text fields inside `.txt` files and the listed fields inside `.yaml` files. A mismatch between extension and file kind raises an error.

## ID

| Object | Source of ID | Written Inside the File |
| --- | --- | --- |
| Character group | Directory name | No |
| Variant | `variant_id` (`版本ID`) in `group.yaml` | Yes |
| Profile | Profile directory name; profile items in `group.yaml` write `profile_id` (`档案ID`), matching directories 1:1 | Neither `basic-info.txt` nor `persona.txt` writes it |
| Preset event | Event directory name | `event.txt` writes `event_id` (`事件ID`), which must equal the directory name |
| Branch | `branch_id` (`分支ID`) in the event, unique within the event | Yes |
| Character Perspective | Event directory name and filename | Writes `event_id` and `character_group_id`, which must match |
| Event arc, worldline, opening plan | Filename | No |
| Entry | Filename; for hierarchical libraries, the directory name for directory-backed instances | Writes `id` (also accepts `{library}_id` or `{库名}ID`; do not mix in one file), which must match |
| Dynamic event | Supplied by command | Used as the key in Session State event records |
| First-appearance initialization | `first_appearance:{groupID}` (internal alias `初次登场·{角色组ID}`) | Used as the key in Session State event records |

## Naming

| Rule | Applicable IDs | Layer | Severity |
| --- | --- | --- | --- |
| Non-empty, no leading or trailing whitespace, must not contain `.`, `/`, or `\` | All | 1 | Error |
| Must not use reserved words `player`, `玩家`, `__proto__`, `constructor`, or `prototype` | All | 1 | Error |
| Dynamic event ID must not duplicate a preset event and must not start with `first_appearance:` or `初次登场·` | Dynamic events | 1 | Protocol error |
| Must not look coded (among IDs matching `^[A-Za-z0-9_-]+$`, must not contain `_` or digits, hyphens outside `^[A-Z][a-z]+(?:-[A-Z][a-z]+)+$`, lower camelCase, three-or-more-segment spaceless PascalCase, or all-uppercase codes of 2+ characters) | Character groups, variants, events, entries | 4 | Hint |
| Length limit (at most 12 characters without Latin letters; at most 36 characters with Latin letters) | Character groups, variants, events, entries | 4 | Hint |
| Card-specific naming rules | Per `settings/text-rules.yaml` declarations | 5 | Error |

## Declaration Files

| File (Canonical English) | Legacy Chinese Alias | Required | Declares |
| --- | --- | --- | --- |
| `calendar.yaml` | `纪年.yaml` | Yes | Time formatting |
| `ranks.yaml` | `等级.yaml` | When a rank dimension is declared or `ranks.{name}` is referenced | Rank sequences |
| `abilities.yaml` | `能力.yaml` | When a skill library exists or `abilities.{dimension}` is referenced | Ability dimensions and skill availability rules; see the [Character Reference](characters.md) |
| `event-types.yaml` | `事件分类.yaml` | Yes | Main types, world events, tags, and event outcomes |
| `libraries.yaml` | `条目库.yaml` | When any entry library exists | Each library's organization mode, hierarchy levels, allowed parents, and fields |
| `session-vars.yaml` | `本局变量.yaml` | Yes | Vocabularies, Layer 2 character and world fields, and single-step numeric delta cap; see the [Protocol Reference](protocol.md) |
| `plot-flags.yaml` | `剧情标记.yaml` | When plot flags exist | Plot flags and their allowed values |
| `character-types.yaml` | `角色分类.yaml` | When character groups exist | Character packs and categories |
| `text-rules.yaml` | `文本规范.yaml` | No | Machine-checkable subset of Layer 5 |
| `time-loop.yaml` | `时间回溯.yaml` | No | Time rewind and checkpoints |
| `space.yaml` | `空间.yaml` | No | Lengths, time units, and travel |

`settings/` contains `.yaml` files only. Default declarations live in the Yggdrasill repository at `defaults/settings/` (English) and `defaults/设定/` (legacy Chinese): `event-types.yaml` and `session-vars.yaml`.

## Space

`settings/space.yaml` defines the shared physical scale across the Worldbook. Unit names cannot be purely numeric and cannot contain whitespace or slashes.

| Key (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `base_unit` | `基准单位` | Yes | Unit used for bare numeric lengths, such as `m` or `mile` |
| `unit_conversions` | `单位换算` | Yes | Non-empty map with finite positive multipliers; the base unit's multiplier must be `1`, such as `{m: 1, km: 1000}` |
| `time_unit` | `时间基准` | Yes | Unit for elapsed time, such as `day` |
| `travel_rates` | `行程速率` | Yes | Non-empty map from travel mode name to a positive number with length unit and time unit, such as `{walk: 30 km/day, ride: 8 km/hour}` |
| `default_mode` | `默认行程` | Yes | Declared travel mode name, listed first when comparing travel durations |
| `terrain_factors` | `地形系数` | No | Map from terrain name to finite positive numbers, such as `{road: 0.8, mountain: 1.5}` |

Length units in travel rates must exist in the conversion table. One day converts across both English and legacy Chinese time units:

- **English**: `day` / `days` / `d` (`1`), `hour` / `hours` / `hr` / `hrs` / `h` (`24`), `minute` / `minutes` / `min` / `mins` / `m` (`1440`).
- **Legacy Chinese**: `日` / `天` (`1`), `时辰` (`12`), `小时` / `时` (`24`), `分钟` / `分` (`1440`).

When using a custom time base, the rate denominator must match it.

### Built-in Location Space Fields

The following fields are optional and must not be redeclared in `libraries.yaml`. Lengths may be written as bare numbers or numbers with a declared unit, such as `-180km`.

| Field (English) | Legacy Alias | Syntax and Meaning |
| --- | --- | --- |
| `coords` | `坐标` | `[x, y]` or `[x, y, z]`; east, north, and up are positive, and omitted height defaults to `0`. Offsets accumulate level by level. A node without coordinates is unpositioned; its children accumulate from the nearest positioned ancestor or the origin |
| `isolated_space` | `独立空间` | Boolean, defaulting to `false`. When `true`, starts from a new origin, and its own offset is measured inside that new space |
| `channels` | `通道` | List containing a target location ID or `{target: north-gate, terrain: road, bidirectional: true, mode: ferry}` (legacy keys: `目标`, `地形`, `双向`, `方式`). Only `target` is required. Bidirectional by default; explicit declaration on the opposite end takes precedence. Terrain must be declared |
| `basemap` | `底图` | `{file: city.svg, bounds: [west, south, east, north]}` (legacy keys: `文件`, `范围`), relative to the current layer's origin; west is less than east, south is less than north. The root canvas is written in `locations/locations.txt` |

Basemaps are relative to the project's `maps/` (or legacy `地图/`) directory and support static SVG, PNG, JPG, JPEG, and WebP. If both `maps/` and `地图/` exist at the project root, the checker raises `目录.双语冲突`. Filenames must not contain `..`, backslashes, or null characters. SVGs forbid active elements, event attributes, XML `<!ENTITY>` definitions, and external links; only local fragment references are allowed.

Straight-line distance within the same space is computed in 3D coordinates. Each passage's equivalent distance equals its straight-line distance multiplied by the terrain factor (default `1`). Cross-space passages or passages with an unpositioned endpoint represent reachability only.

## Declaration Keys

| File | Key (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- | --- |
| `ranks.yaml` | `{sequenceName}` | `{序列名}` | | Non-empty, duplicate-free list of ranks from lowest to highest |
| `event-types.yaml` | `main_types` | `主类型` | Yes | Non-empty, duplicate-free list |
| | `world_event` | `世界事件` | No | One item from `main_types` |
| | `tags` | `标签` | Yes | Non-empty, duplicate-free list |
| | `outcomes` | `事件结果` | Yes | Map: outcome name -> list of backing fields (may be empty) |
| `plot-flags.yaml` | `{flagID}` | `{标记ID}` | | Non-empty, duplicate-free list of values; the first is the opening default |
| `character-types.yaml` | `packs` | `角色包` | Yes | Non-empty, duplicate-free list |
| | `categories` | `分类` | Yes | Non-empty, duplicate-free list |

Backing fields for event outcomes draw from Layer 1 skeleton character and world fields (`present` / `在场`, `location` / `所在`, `life_state` / `存亡`, `appearance_changes` / `体貌变化`, `equipment` / `装备`), ability dimensions, Layer 2 character fields, `plot_flags` (`剧情标记`), or the reserved backing name `profile_transition` (`档案切期`).

## Calendar

`settings/calendar.yaml` supports both ISO-style dates (default when English keys are used) and legacy CJK dates (default when Chinese keys are used).

| Key (English) | Legacy Alias | Syntax |
| --- | --- | --- |
| `prefix` | `前缀` | String; may be empty `""` (e.g. `0512-05-01`) or carry a single trailing space (e.g. `"AD "` -> `AD 0512-05-01`, `AR` -> `AR001-04-02`). Leading whitespace and newlines are forbidden |
| `year_digits` | `年位数` | Integer from 1 to 11 |
| `months` | `月数` | Integer from 1 to 99 |
| `days_per_month` | `每月天数` | Integer from 1 to 99, or a list of length equal to `months` with each item an integer from 1 to 99 |
| `format` | `format` | Optional: `iso` (default for English keys) or `cjk` (default for legacy Chinese keys) |

| Precision | ISO Syntax (`format: iso`) | Legacy CJK Syntax (`format: cjk`) | Interval |
| --- | --- | --- | --- |
| Year | `{prefix}{Y}` or `{prefix}-{Y}`, zero-padded to `year_digits` | `{prefix}{Y}年` or `{prefix}前{Y}年` | Full year, from the first day of the first month to the last day of the last month |
| Day | `{prefix}{Y}-{MM}-{DD}` or `{prefix}-{Y}-{MM}-{DD}`, month and day each two digits | `{prefix}{Y}年{MM}月{DD}日` or `{prefix}前{Y}年{MM}月{DD}日` | That single day |

Intervals are half-open (inclusive of start, exclusive of end). Pre-era years follow a continuous negative integer axis (for example, `AR-001` or `前001年` immediately precedes year `000`); all-zero negative years (such as `AR-000` or `前000年`) are forbidden. Event times are written to either year or day precision.

## Entry Library Declarations

Each top-level key in `libraries.yaml` is a library name equal to its directory name under the Worldbook root. Library names must not collide with fixed roots, text containers, or reserved words.

| Key (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `organization` | `分法` | Yes | `category` (`按种类`) or `hierarchy` (`按上下级`); the location library (`locations`) may only use `hierarchy` |
| `levels` | `分级` | Required for `category` | List of field names mapping sequentially to subdirectory levels; each field must be a declared single-value enum field in this library. Forbidden for `hierarchy` |
| `allowed_parents` | `上级类型` | No | Only for `hierarchy`: map from type -> list of allowed parent types; an empty list restricts entries to the library root |
| `fields` | `字段` | Yes | Map from field name -> field declaration (see [Field Syntax](#field-syntax)). Must not declare `name`, `ID`, or this library's `{library}_id`; the `equipment` library also must not redeclare the built-in boolean field `unique` (`唯一`) |

A library that declares `allowed_parents`, or has any field using `applies_to`, must declare a single-value field named `type` (or legacy `类型`) whose value domain is an inline list. Each entry's `id` (or `{library}_id` / `{库名}ID`) is required and must equal its filename. `name` (`名称`) is optional and defaults to the ID. `equipment` entries additionally support the optional built-in boolean field `unique` (`唯一`, default `false`, marking a one-of-a-kind object without recording its original or current owner). All other keys must be declared.

| Organization Mode | Instance Files | Library Notes Files | Parent |
| --- | --- | --- | --- |
| `category` (`按种类`) | All other `.txt` files; each enclosing directory name must equal the corresponding hierarchy-level field value | `.txt` files sharing the name of the library root or any category directory | None |
| `hierarchy` (`按上下级`) | All `.txt` files; a file matching its parent directory name represents that directory's own instance | Only `{library}.txt` at the library root | For a same-named file, the instance of the grandparent directory; otherwise, the instance of the enclosing directory; root-level instances have no parent |

## Field Syntax

Each field declaration uses exactly one of the forms below and may add modifiers.

| Form (English) | Legacy Alias | Meaning | Layer | Allowed In |
| --- | --- | --- | --- | --- |
| `shape: {shape}` | `形态` | Text; see [Text Shapes](#text-shapes) | 4 | Entry libraries, session variables, extra profile fields |
| `values: {domain}` | `取值` | Value must fall within the value domain | 3 | Same as above |
| `ref: {library / character_group / event}` | `引用` | Value must be a resolvable ID (`locations`, `equipment`, `skills`, `character_group`, `event`) | 3 | Same as above |
| `subfields: {subkey: decl, …}` | `子字段` | Fixed subkeys declared using the same field syntax; non-empty | By subfield | Same as above |
| `map: {key: decl, value: decl}` | `映射` | Dictionary with arbitrary keys and uniform value structure | By key and value | Same as above |
| `number: [min, max]` | `数值` | Integer with lower bound `<=` upper bound; results clamp to the range | 3 | Session variables only |
| `set: decl` | `集合` | Unordered, duplicate-free members; can only be added or removed one item at a time | By member | Session variables only |

| Modifier (English) | Legacy Alias | Syntax | Restriction |
| --- | --- | --- | --- |
| `required` | `必填` | Boolean | |
| `list` | `列表` | Boolean (value is a list) | Only for `values` and `ref` |
| `applies_to` | `适用类型` | List of types; only entries of those types may include this field | Only for entry libraries; must reference this library's `type` field |

| Value Domain (English) | Legacy Alias | Meaning |
| --- | --- | --- |
| Inline list | Inline list | Non-empty, duplicate-free list of values |
| `ranks.{name}` | `等级.{名字}` | A rank from a declared rank sequence |
| `abilities.{dimension}` | `能力.{维度}` | A key from a declared rank-map dimension |
| `calendar` | `纪年` | A date written according to the calendar declaration |
| `vocab.{name}` | `词表.{名字}` | A named value table in `settings/session-vars.yaml`; the first value is the default |

## Text Shapes

| Shape (English) | Legacy Alias | Syntax |
| --- | --- | --- |
| `text` | `文本` | One non-empty sentence |
| `text_list` | `文本列表` | One sentence per item |
| `phrase_list` | `短语列表` | One phrase per item, not ending with sentence-terminal punctuation (such as `.`, `!`, `?`, `。`, `！`, `？`, `；`) |
| `situation_list` | `情境列表` | Each item is a single-key map: key is the situation, value is the behavior |
| `ban_list` | `禁区列表` | Each item starts with Chinese `不` or an English negation prefix (`never`, `do not`, `don't`, `must not`, `cannot`, `can't`, `will not`, `won't`, `should not`, `no`, `not`, `avoid`, `refrain`, case-insensitive word boundary) |

Optional fields with no content omit the entire key. Exceptions: `traits` (`特征`) and `skill_notes` (`技能补充`) inside ability traits write an empty list when empty.

## Card-Specific Writing Rules

All keys in `settings/text-rules.yaml` belong to Layer 5 and may only tighten or supplement Layer 4.

| Key (English) | Legacy Alias | Syntax |
| --- | --- | --- |
| `banned_words` | `禁用词` | Additional banned words list; any occurrence raises an error |
| `id_rules` | `ID命名` | Map: namespace -> rule. Namespaces are `all`, `character_group_id`, `variant_id`, `profile_id`, `plot_flag_id`, `ability_key`, `event_id`, or `{library}_id`; `chinese_only: true` (`只用中文: true`) applies to all listed namespaces, and `prefix_field: {field}` (`前缀字段`) applies only to `{library}_id` namespaces |
| `extra_profile_fields` | `档案追加字段` | Map: `basic_info` (`基本信息`) or `persona` (`角色印象`) -> added optional fields using [Field Syntax](#field-syntax); must not collide with existing fields and must not be required |
| `length_budgets` | `长度预算` | Map: target (`same_name_note`, `basic_info`, `persona`, `event`) -> positive integer, no greater than the Layer 4 budget; see [Wording Checks](#wording-checks) |

## Time Loop (`settings/time-loop.yaml`)

`settings/time-loop.yaml` (legacy Chinese `设定/时间回溯.yaml`) declares time rewind, checkpoint strategy, and private memory retention limits.

| Key (English) | Legacy Alias | Required | Syntax |
| --- | --- | --- | --- |
| `enabled` | `启用` | Yes | Boolean; enables time rewind commands and state when `true` |
| `subjects` | `回溯主体` | When enabled | Non-empty, duplicate-free list of Character Group IDs (supports `<subject>` placeholder) |
| `retained_fields` | `跨周目保留字段` | No | Allowlist of English dot-paths permitted in `trigger_rollback.retained_changes` (compatible with legacy Chinese paths and `<subject>` / `<主体>`; forbids `present`, `location`, `initialized`, `ability_removal_records`, and `life_state`) |
| `checkpoint_strategy` | `存档点策略` | No | Enum: `monotonic` (`单向不可逆前移`, default) or `free_anchor` (`自由锚定`) |
| `private_memory_limit` | `私密记忆上限` | No | Map: `{count: <positive int>, chars: <positive int>}` (legacy keys `条数`, `字符`), controlling FIFO pruning of private rewind memories |

## Wording Checks

Wording checks scan: text fields in entries, library notes files, profiles, and text-container `.txt` files; fields other than structural fields in events and Character Perspectives; and the `.yaml` fields listed under [Extensions](#extensions).

| Check | Scope | Content | Severity |
| --- | --- | --- | --- |
| Banned words | All scanned text | `stat_data`, `变量`, `schema`, `索引`, `路由`, `ID`, `状态0`, `状态1`, `状态2`, `状态0/1/2`, `候选事件`, `额外模型`, `冲突队列`, `条目`, `注册`, `挂载`, `加载`, `目录`, `记录规则`, `目录规则`, `统一格式`, `登记规则`, `引用边界`, `记录边界`, `维护`, plus Layer 5 additions | Error |
| System perspective | Library notes files, and directory-named entries in hierarchical libraries | `模块`, `读取`, `登记`, `记录`, `资料`, `写入`, `本文件`, `运行状态`, `定义`, `依据`, `入口` | Error |
| Em-dash | All scanned text | `U+2014`, `U+2015`; emits a hint only when appearing in an original line listed by provenance dialogue records | Error |
| Cliché phrasing | All scanned text | `似乎`, `几乎`, `仿佛`, `如同`, `宛如`, `嘴角微微上扬`, `眼中闪过一丝`, `心湖泛起涟漪`, `万念俱灰` | Hint |
| Length | See table below | Non-whitespace character count exceeds the budget | Hint |

| Length Budget Target (English) | Legacy Alias | Characters |
| --- | --- | --- |
| `same_name_note` (library notes files and directory-named entries in hierarchical libraries) | `同名说明` | 300 |
| `basic_info` (basic info) | `基本信息` | 500 |
| `persona` (Character Voice & Persona) | `角色印象` | 600 |
| `event` (event) | `事件` | 800 |

## Templates

Templates are three Layer 1 text files under `templates/` in the Yggdrasill repository: `变量更新规则.txt`, `角色通用约束.txt`, and `扮演准则.txt`. During packing they are rendered in order and separated by blank lines to form the protocol text. `变量更新规则.txt` is the inline-`<命令>` variant used when Background State Update is disabled; when Background State Update is enabled (the default), the adapter switches to the background-update protocol text variant described in Chapter 6. Only the five placeholders below are allowed; any other placeholder raises an error.

| Placeholder | Output |
| --- | --- |
| `{{纪年格式}}` | Calendar format and days per month (ISO or legacy CJK according to `calendar.yaml`); when months differ in length, lists each month's days |
| `{{单次增减上限}}` | Single-step numeric delta cap declared in Layer 2 |
| `{{可写字段}}` | Fields writable by dynamic events; see [Writable Fields](#writable-fields) |
| `{{地点列表}}` | All locations from the location library, indented hierarchically by two spaces per level, siblings sorted by ID codepoint order; outputs `无` when no location library exists |
| `{{本卡扮演准则}}` | Raw text of each file under `roleplay-rules/` (`扮演准则/`), ordered by filename codepoint order and separated by blank lines; outputs `无` when none exist |

## Writable Fields

Each line in `{{可写字段}}` is written as `{path}: {operations}; {values}` in the order below. Presence (`present` / `在场`), location (`location` / `所在`), ability removal records, and initialized flags are omitted.

| Order | Path (English / Internal) | Operations |
| --- | --- | --- |
| 1 | `world.plot_flags.{flagID}` (`世界.剧情标记.{标记ID}`), in declaration order | `set` (`设定`) |
| 2 | `world.{worldField}` (`世界.{二层世界字段}`) | Per field form |
| 3 | `character.{groupID}.{characterField}` (`角色.<角色组ID>.{二层角色字段}`) | Per field form |
| 4 | `character.{groupID}.{dimension}` (rank maps written as `….<key>`) | Ranks: `promote` (`提升`), `set` (`设定`), `remove` (`移除`); sets: `add` (`新增`), `remove` (`移除`) |
| 5 | `character.{groupID}.equipment.{equipmentID}`, when an equipment library exists | `add` (`新增`), `set` (`设定`), `remove` (`移除`) |

| Field Form | Operations | Value Syntax |
| --- | --- | --- |
| Enum, text, reference | `set` (`设定`) | Enum lists, calendar dates in calendar format, text, or references |
| Map | Path plus `.<key>` or `.<entryID>`; values use `set`, `add`, `remove` | Per value form |
| Bounded integer, including maps with integer values | `delta` (`增减`) or `增加` / `减少` | Integer clamped within `[min, max]` |
| Set | `add` (`新增`), `remove` (`移除`) | Member values; entry-library members write `<entryID>` |
| Subfields | Each subfield expanded onto its own line | Per subfield form |
| Rank dimension | See table above | Ranks used by that dimension; rank maps also list valid keys |

## Provenance Records

YAML files under `author/sources/` (legacy alias `作者资料/出处/`). Each item is one record; file splitting is left to the project.

| Record | Fields | Validation |
| --- | --- | --- |
| Event-level record | `event_id` (`事件ID`), `source` (`来源`) | Event must exist |
| Dialogue record | `event_id`, `character_group_id`, `line` (`台词`), `source` | Event must exist, the event must have a Character Perspective for that character group, and the line must appear in its candidate lines |

No other keys are allowed, and `source` is text. Lines listed in dialogue records are treated as original lines by wording checks. Checking verbatim existence in the source text and verifying speaker-to-Character-Perspective alignment are done manually by the author and are outside automated Yggdrasill tool checks.

## Staging Manifest

`author/staging/manifest.yaml` (legacy `作者资料/暂存/暂存清单.yaml`) registers staged items one by one; remove each entry once moved into place. The checker does not read it.

| Field | Syntax |
| --- | --- |
| `type` (`类型`) | `profile`, `event`, or `entry` |
| `id` (`ID`) | ID of the staged item |
| `target_path` (`接回位置`) | Destination path inside `worldbook/` |
| `target_structure` (`接回结构`) | Structure to write when moved in, such as the profile entry in `group.yaml` |
| `condition` (`接回条件`) | Text describing what must be satisfied first |

## Input Limits

| Object | Limit | On Violation |
| --- | --- | --- |
| YAML files | No duplicate keys, at most 100 aliases, no circular aliases | `目录.YAML错误` (same for declaration files) |
| Runtime parameters file `yggdrasill.yaml` | Contains only the single key `settings` (or legacy `运行参数`) | `运行参数.格式` |

## Legacy Chinese Compatibility and Migration

Existing Chinese Worldbooks (`worldbook/` as `世界书/`, `card.yaml` as `卡面.yaml`, `设定/*.yaml`, CJK dates, etc.) continue to pass `ygg check` and `ygg pack` without edits. To migrate a project deterministically to the canonical English layout and keys:

```sh
ygg migrate <project-dir> --to-english --dry-run
ygg migrate <project-dir> --to-english
```

Pass `--iso-dates` to convert calendar formatting to ISO dates, or `--clean-en-ban-prefix` when normalizing English `ban_list` items.
