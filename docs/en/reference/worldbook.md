# Reference: Worldbook

This document lists every directory, file, ID, declaration, and template in a Worldbook. See Chapter 1 ("Worldbook") for conceptual explanations.

## Directories

| Kind | Directory | Layer | Requirement |
| --- | --- | --- | --- |
| Fixed roots | `角色`, `历史`, `设定` | 1 | Required |
| Text containers | `世界概况`, `扮演准则` | 4, 5 | Fixed names; hold prose for the model only, read in filename codepoint order. `世界概况/` optionally allows `世界概况/世界线/{世界线ID}/*.txt` for worldline-specific overviews |
| Entry libraries | Library names declared in `设定/条目库.yaml` | 2 | Laid out flat under the Worldbook root; undeclared directories raise an error |

Files and directories starting with `.` are not read.

## Fixed Roots

| Path | Extension | Content |
| --- | --- | --- |
| `角色/{角色组ID}/角色组.yaml` | `.yaml` | Character group, variants, and profile entries; see the [Character Reference](characters.md) |
| `角色/{角色组ID}/基本信息.txt` | `.txt` | Optional group-level basic info baseline; its presence enables two-layer mode |
| `角色/{角色组ID}/档案/{档案ID}/基本信息.txt` | `.txt` | Required in single-layer mode with full basic info; holds stage deltas in two-layer mode and may be omitted |
| `角色/{角色组ID}/档案/{档案ID}/角色印象.txt` | `.txt` | Required for every stage; the profile directory allows only this file and `基本信息.txt` |
| `历史/事件/{事件ID}/事件.txt` | `.txt` | Preset event; see the [Event Reference](events.md) |
| `历史/事件/{事件ID}/角色/{角色组ID}.txt` | `.txt` | Character Perspective; an event directory contains only `事件.txt` and `角色/` |
| `历史/事件串/{事件串ID}.yaml` | `.yaml` | Event arc |
| `历史/世界线/{世界线ID}.yaml` | `.yaml` | Worldline (optional) |
| `历史/开局选项.yaml` | `.yaml` | Opening options (optional) |
| `历史/开局方案/{方案ID}.yaml` | `.yaml` | Opening plan |
| `设定/{声明名}.yaml` | `.yaml` | Declaration; see [Declaration Files](#declaration-files) |

Fixed roots do not contain library notes files.

## Entry Libraries Read by the Protocol

| Library | Fields Read by the Protocol | Purpose |
| --- | --- | --- |
| `技能` | `技能ID` and fields referenced by skill availability rules | Computes available skills, expands skill entries, validates skill supplements, and checks skill members in set dimensions |
| `装备` | `装备ID`, optional built-in boolean field `唯一` (default `false`) | Keys equipment in Session State, initial equipment, equipment referenced in mutations, and session-wide exclusive ownership (the entry itself does not record original or current owners) |
| `地点` | `地点ID`, parent inferred from directories, optional `坐标`, `独立空间`, `通道`, `底图` | Landmark of the current location, location chain, `当前场景` condition, and comparisons of character location (`所在`) |

All three libraries are optional. The location library (`地点`) must use hierarchical organization (`按上下级`). Conditions and fields that depend on a library are unavailable when that library is not declared.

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
| Variant | `版本ID` in `角色组.yaml` | Yes |
| Profile | Profile directory name; profile items in `角色组.yaml` write `档案ID`, matching directories 1:1 | Neither `基本信息.txt` nor `角色印象.txt` writes it |
| Preset event | Event directory name | `事件.txt` writes `事件ID`, which must equal the directory name |
| Branch | `分支ID` in the event, unique within the event | Yes |
| Character Perspective | Event directory name and filename | Writes `事件ID` and `角色组ID`, which must match |
| Event arc, worldline, opening plan | Filename | No |
| Entry | Filename; for hierarchical libraries, the directory name for directory-backed instances | Writes `{库名}ID`, which must match |
| Dynamic event | Supplied by command | Used as the key in Session State event records |
| First-appearance initialization | `初次登场·{角色组ID}` | Used as the key in Session State event records |

## Naming

| Rule | Applicable IDs | Layer | Severity |
| --- | --- | --- | --- |
| Non-empty, no leading or trailing whitespace, must not contain `.`, `/`, or `\` | All | 1 | Error |
| Must not use reserved words `玩家`, `__proto__`, `constructor`, or `prototype` | All | 1 | Error |
| Dynamic event ID must not duplicate a preset event and must not start with `初次登场·` | Dynamic events | 1 | Protocol error |
| Must not look coded (among IDs matching `^[A-Za-z0-9_-]+$`, must not contain `_` or digits, hyphens outside `^[A-Z][a-z]+(?:-[A-Z][a-z]+)+$`, lower camelCase, three-or-more-segment spaceless PascalCase, or all-uppercase codes of 2+ characters) | Character groups, variants, events, entries | 4 | Hint |
| Length limit (at most 12 characters without Latin letters; at most 36 characters with Latin letters) | Character groups, variants, events, entries | 4 | Hint |
| Card-specific naming rules | Per `设定/文本规范.yaml` declarations | 5 | Error |

## Declaration Files

| File | Required | Declares |
| --- | --- | --- |
| `纪年.yaml` | Yes | Time formatting |
| `等级.yaml` | When a rank dimension is declared or `等级.{名字}` is referenced | Rank sequences |
| `能力.yaml` | When a skill library exists or `能力.{维度}` is referenced | Ability dimensions and skill availability rules; see the [Character Reference](characters.md) |
| `事件分类.yaml` | Yes | Main types, world events, tags, and event outcomes |
| `条目库.yaml` | When any entry library exists | Each library's organization mode, hierarchy levels, allowed parents, and fields |
| `本局变量.yaml` | Yes | Vocabularies, Layer 2 character and world fields, and single-step numeric delta cap; see the [Protocol Reference](protocol.md) |
| `剧情标记.yaml` | When plot flags exist | Plot flags and their allowed values |
| `角色分类.yaml` | When character groups exist | Character packs and categories |
| `文本规范.yaml` | No | Machine-checkable subset of Layer 5 |
| `时间回溯.yaml` | No | Time rewind and checkpoints |
| `空间.yaml` | No | Lengths, time units, and travel |

`设定/` contains `.yaml` files only. Default declarations live in the Yggdrasill repository at `defaults/设定/`: `事件分类.yaml` and `本局变量.yaml`.

## Space

`设定/空间.yaml` defines the shared physical scale across the Worldbook. Unit names cannot be purely numeric and cannot contain whitespace or slashes.

| Key | Required | Syntax |
| --- | --- | --- |
| `基准单位` | Yes | Unit used for bare numeric lengths, such as `步` |
| `单位换算` | Yes | Non-empty map with finite positive multipliers; the base unit's multiplier must be `1`, such as `{步: 1, 里: 300}` |
| `时间基准` | Yes | Unit for elapsed time, such as `日` |
| `行程速率` | Yes | Non-empty map from travel mode name to a positive number with length unit and time unit, such as `{步行: 20 里/日, 骑行: 5里/小时}` |
| `默认行程` | Yes | Declared travel mode name, listed first when comparing travel durations |
| `地形系数` | No | Map from terrain name to finite positive numbers, such as `{官道: 0.8, 山路: 1.5}` |

Length units in travel rates must exist in the conversion table. One day converts as `1 日`, `12 时辰`, `24 小时`, or `1440 分钟`; `时` and `分` are aliases for `小时` and `分钟`, respectively. When using a custom time base, the rate denominator must match it.

### Built-in Location Space Fields

The following fields are optional and must not be redeclared in `条目库.yaml`. Lengths may be written as bare numbers or numbers with a declared unit, such as `-180里`.

| Field | Syntax and Meaning |
| --- | --- |
| `坐标` | `[x, y]` or `[x, y, z]`; east, north, and up are positive, and omitted height defaults to `0`. Offsets accumulate level by level. A node without coordinates is unpositioned; its children accumulate from the nearest positioned ancestor or the origin |
| `独立空间` | Boolean, defaulting to `false`. When `true`, starts from a new origin, and its own offset is measured inside that new space |
| `通道` | List containing a target location ID or `{目标: 函谷关, 地形: 官道, 双向: true, 方式: 渡口}`. Only `目标` is required. Bidirectional by default; explicit declaration on the opposite end takes precedence. Terrain must be declared |
| `底图` | `{文件: 城内.svg, 范围: [西, 南, 东, 北]}`, relative to the current layer's origin; west is less than east, south is less than north. The root canvas is written in `地点/地点.txt` |

Basemaps are relative to the project's `地图/` directory and support static SVG, PNG, JPG, JPEG, and WebP. Filenames must not contain `..`, backslashes, or null characters. SVGs forbid active elements, event attributes, XML `<!ENTITY>` definitions, and external links; only local fragment references are allowed.

Straight-line distance within the same space is computed in 3D coordinates. Each passage's equivalent distance equals its straight-line distance multiplied by the terrain factor (default `1`). Cross-space passages or passages with an unpositioned endpoint represent reachability only.

## Declaration Keys

| File | Key | Required | Syntax |
| --- | --- | --- | --- |
| `等级.yaml` | `{序列名}` | | Non-empty, duplicate-free list of ranks from lowest to highest |
| `事件分类.yaml` | `主类型` | Yes | Non-empty, duplicate-free list |
| | `世界事件` | No | One item from `主类型` |
| | `标签` | Yes | Non-empty, duplicate-free list |
| | `事件结果` | Yes | Map: outcome name -> list of backing fields (may be empty) |
| `剧情标记.yaml` | `{标记ID}` | | Non-empty, duplicate-free list of values; the first is the opening default |
| `角色分类.yaml` | `角色包` | Yes | Non-empty, duplicate-free list |
| | `分类` | Yes | Non-empty, duplicate-free list |

Backing fields for event outcomes draw from Layer 1 skeleton character and world fields, ability dimensions, Layer 2 character fields, `剧情标记`, or the reserved backing name `档案切期`.

## Calendar

| Key | Syntax |
| --- | --- |
| `前缀` | Text, no leading or trailing whitespace |
| `年位数` | Integer from 1 to 11 |
| `月数` | Integer from 1 to 99 |
| `每月天数` | Integer from 1 to 99, or a list of length equal to `月数` with each item an integer from 1 to 99 |

All four keys are required, and no other keys are allowed.

| Precision | Syntax | Interval |
| --- | --- | --- |
| Year | `{前缀}{年}年` or `{前缀}前{年}年`, zero-padded to `年位数` | Full year, from the first day of the first month to the last day of the last month |
| Day | `{前缀}{年}年{MM}月{DD}日` or `{前缀}前{年}年{MM}月{DD}日`, month and day each two digits | That single day |

Intervals are half-open (inclusive of start, exclusive of end). Pre-era years follow a continuous negative integer axis (for example, `前001年` immediately precedes `000年`); all-zero years after `前` (such as `前000年` or `前000年01月01日`) are forbidden. Event times are written to either year or day precision.

## Entry Library Declarations

Each top-level key in `条目库.yaml` is a library name equal to its directory name under the Worldbook root. Library names must not collide with fixed roots, text containers, or reserved words.

| Key | Required | Syntax |
| --- | --- | --- |
| `分法` | Yes | `按种类` (by category) or `按上下级` (hierarchical); the location library (`地点`) may only use `按上下级` |
| `分级` | Required for `按种类` | List of field names mapping sequentially to subdirectory levels; each field must be a declared single-value enum field in this library. Forbidden for `按上下级` |
| `上级类型` | No | Only for `按上下级`: map from type -> list of allowed parent types; an empty list restricts entries to the library root |
| `字段` | Yes | Map from field name -> field declaration (see [Field Syntax](#field-syntax)). Must not declare `名称`, `ID`, or this library's `{库名}ID`; the `装备` library also must not redeclare the built-in boolean field `唯一` |

A library that declares `上级类型`, or has any field using `适用类型`, must declare a single-value field named `类型` whose value domain is an inline list. Each entry's `{库名}ID` is required and must equal its filename. `名称` is optional and defaults to the ID. `装备` entries additionally support the optional built-in boolean field `唯一` (default `false`, marking a one-of-a-kind object without recording its original or current owner). All other keys must be declared.

| Organization Mode | Instance Files | Library Notes Files | Parent |
| --- | --- | --- | --- |
| `按种类` | All other `.txt` files; each enclosing directory name must equal the corresponding hierarchy-level field value | `.txt` files sharing the name of the library root or any category directory | None |
| `按上下级` | All `.txt` files; a file matching its parent directory name represents that directory's own instance | Only `{库名}.txt` at the library root | For a same-named file, the instance of the grandparent directory; otherwise, the instance of the enclosing directory; root-level instances have no parent |

## Field Syntax

Each field declaration uses exactly one of the forms below and may add modifiers.

| Form | Meaning | Layer | Allowed In |
| --- | --- | --- | --- |
| `形态: {形态}` | Text; see [Text Shapes](#text-shapes) | 4 | Entry libraries, session variables, extra profile fields |
| `取值: {值域}` | Value must fall within the value domain | 3 | Same as above |
| `引用: {库名 / 角色组 / 事件}` | Value must be a resolvable ID | 3 | Same as above |
| `子字段: {子键: 声明, …}` | Fixed subkeys declared using the same field syntax; non-empty | By subfield | Same as above |
| `映射: {键: 声明, 值: 声明}` | Dictionary with arbitrary keys and uniform value structure | By key and value | Same as above |
| `数值: [下限, 上限]` | Integer with lower bound `<=` upper bound; results clamp to the range | 3 | Session variables only |
| `集合: 声明` | Unordered, duplicate-free members; can only be added or removed one item at a time | By member | Session variables only |

| Modifier | Syntax | Restriction |
| --- | --- | --- |
| `必填` | Boolean | |
| `列表` | Boolean (value is a list) | Only for `取值` and `引用` |
| `适用类型` | List of types; only entries of those types may include this field | Only for entry libraries; must reference this library's `类型` field |

| Value Domain | Meaning |
| --- | --- |
| Inline list | Non-empty, duplicate-free list of values |
| `等级.{名字}` | A rank from a declared rank sequence |
| `能力.{维度}` | A key from a declared rank-map dimension |
| `纪年` | A date written according to the calendar declaration |
| `词表.{名字}` | A named value table in `设定/本局变量.yaml`; the first value is the default |

## Text Shapes

| Shape | Syntax |
| --- | --- |
| `文本` | One non-empty sentence |
| `文本列表` | One sentence per item |
| `短语列表` | One phrase per item, not ending with sentence-terminal punctuation (such as `。！？；`) |
| `情境列表` | Each item is a single-key map: key is the situation, value is the behavior |
| `禁区列表` | Each item starts with `不` |

Optional fields with no content omit the entire key. Exceptions: traits (`特征`) and skill supplements (`技能补充`) inside ability traits write an empty list when empty.

## Card-Specific Writing Rules

All keys in `设定/文本规范.yaml` belong to Layer 5 and may only tighten or supplement Layer 4.

| Key | Syntax |
| --- | --- |
| `禁用词` | Additional banned words list; any occurrence raises an error |
| `ID命名` | Map: namespace -> rule. Namespaces are `全部`, `角色组ID`, `版本ID`, `档案ID`, `剧情标记ID`, `能力键`, `事件ID`, or `{库名}ID`; `只用中文: true` (no Latin letters) applies to all listed namespaces, and `前缀字段: {本库字段}` (ID written as `{field value}·{name}`) applies only to `{库名}ID` namespaces and must reference a field declared in that library |
| `档案追加字段` | Map: `基本信息` or `角色印象` -> added optional fields using [Field Syntax](#field-syntax); must not collide with existing fields and must not be required |
| `长度预算` | Map: target -> positive integer, no greater than the Layer 4 budget; see [Wording Checks](#wording-checks) |

## Wording Checks

Wording checks scan: text fields in entries, library notes files, profiles, and text-container `.txt` files; fields other than structural fields in events and Character Perspectives; and the `.yaml` fields listed under [Extensions](#extensions).

| Check | Scope | Content | Severity |
| --- | --- | --- | --- |
| Banned words | All scanned text | `stat_data`, `变量`, `schema`, `索引`, `路由`, `ID`, `状态0`, `状态1`, `状态2`, `状态0/1/2`, `候选事件`, `额外模型`, `冲突队列`, `条目`, `注册`, `挂载`, `加载`, `目录`, `记录规则`, `目录规则`, `统一格式`, `登记规则`, `引用边界`, `记录边界`, `维护`, plus Layer 5 additions | Error |
| System perspective | Library notes files, and directory-named entries in hierarchical libraries | `模块`, `读取`, `登记`, `记录`, `资料`, `写入`, `本文件`, `运行状态`, `定义`, `依据`, `入口` | Error |
| Em-dash | All scanned text | `U+2014`, `U+2015`; emits a hint only when appearing in an original line listed by provenance dialogue records | Error |
| Cliché phrasing | All scanned text | `似乎`, `几乎`, `仿佛`, `如同`, `宛如`, `嘴角微微上扬`, `眼中闪过一丝`, `心湖泛起涟漪`, `万念俱灰` | Hint |
| Length | See table below | Non-whitespace character count exceeds the budget | Hint |

| Length Budget Target | Characters |
| --- | --- |
| `同名说明` (applies to library notes files and directory-named entries in hierarchical libraries) | 300 |
| `基本信息` (basic info) | 500 |
| `角色印象` (Character Voice & Persona) | 600 |
| `事件` (event) | 800 |

## Templates

Templates are three Layer 1 text files under `templates/` in the Yggdrasill repository: `变量更新规则.txt`, `角色通用约束.txt`, and `扮演准则.txt`. During packing they are rendered in order and separated by blank lines to form the protocol text. `变量更新规则.txt` is the inline-`<命令>` variant used when Background State Update is disabled; when Background State Update is enabled (the default), the adapter switches to the background-update protocol text variant described in Chapter 6. Only the five placeholders below are allowed; any other placeholder raises an error.

| Placeholder | Output |
| --- | --- |
| `{{纪年格式}}` | Calendar format and days per month, for example `中平YYY年或中平YYY年MM月DD日（年份 3 位，每年 12 个月，每月 30 天）`; when months differ in length, lists each month's days (for example `各月 91、91、91、92 天`) |
| `{{单次增减上限}}` | Single-step numeric delta cap declared in Layer 2 |
| `{{可写字段}}` | Fields writable by dynamic events; see [Writable Fields](#writable-fields) |
| `{{地点列表}}` | All locations from the location library, indented hierarchically by two spaces per level, siblings sorted by ID codepoint order, each line formatted as `地点ID（类型）`; outputs `无` when no location library exists |
| `{{本卡扮演准则}}` | Raw text of each file under `扮演准则/`, ordered by filename codepoint order and separated by blank lines; outputs `无` when none exist |

## Writable Fields

Each line in `{{可写字段}}` is written as `{path}: {operations}; {values}` in the order below. Presence (`在场`), location (`所在`), ability removal records (`能力移除记录`), and initialized flags (`已初始化`) are omitted.

| Order | Path | Operations |
| --- | --- | --- |
| 1 | `世界.剧情标记.{标记ID}`, in declaration order | `设定` (set) |
| 2 | `世界.{二层世界字段}` | Per field form |
| 3 | `角色.<角色组ID>.{二层角色字段}` | Per field form |
| 4 | `角色.<角色组ID>.{能力维度}` (rank maps written as `….<键>`) | Ranks: `提升` (promote), `设定` (set), `移除` (remove); sets: `新增` (add), `移除` (remove) |
| 5 | `角色.<角色组ID>.装备.<装备ID>`, when an equipment library exists | `新增` (add), `设定` (set), `移除` (remove) |

| Field Form | Operations | Value Syntax |
| --- | --- | --- |
| Enum, text, reference | `设定` (set) | Enum lists written as `甲 / 乙 / 丙`; calendar dates in calendar format; text as `文本`; references as `<库名ID>` |
| Map | Path plus `.<键>` or `.<库名ID>`; values use `设定`, `新增`, `移除` | Per value form |
| Bounded integer, including maps with integer values | `增加` (increment), `减少` (decrement) | `{lower} 至 {upper} 的整数` |
| Set | `新增` (add), `移除` (remove) | Member values; entry-library members write `<库名ID>`, followed by `（字段为 值）` when a member condition applies |
| Subfields | Each subfield expanded onto its own line | Per subfield form |
| Rank dimension | See table above | Ranks used by that dimension; rank maps also list valid keys |

## Provenance Records

YAML files under `作者资料/出处/`. Each item is one record; file splitting is left to the project.

| Record | Fields | Validation |
| --- | --- | --- |
| Event-level record | `事件ID`, `来源` | Event must exist |
| Dialogue record | `事件ID`, `角色组ID`, `台词`, `来源` | Event must exist, the event must have a Character Perspective for that character group, and the line must appear in its candidate lines |

No other keys are allowed, and `来源` is text. Lines listed in dialogue records are treated as original lines by wording checks. Checking verbatim existence in the source text and verifying speaker-to-Character-Perspective alignment are done manually by the author and are outside automated Yggdrasill tool checks.

## Staging Manifest

`作者资料/暂存/暂存清单.yaml` registers staged items one by one; remove each entry once moved into place. The checker does not read it.

| Field | Syntax |
| --- | --- |
| `类型` | `档案`, `事件`, or `条目` |
| `ID` | ID of the staged item |
| `接回位置` | Destination path inside `世界书/` |
| `接回结构` | Structure to write when moved in, such as the profile entry in `角色组.yaml` |
| `接回条件` | Text describing what must be satisfied first |

## Input Limits

| Object | Limit | On Violation |
| --- | --- | --- |
| YAML files | No duplicate keys, at most 100 aliases, no circular aliases | `目录.YAML错误` (same for declaration files) |
| Runtime parameters file `yggdrasill.yaml` | Contains only the single key `运行参数` | `运行参数.格式` |
