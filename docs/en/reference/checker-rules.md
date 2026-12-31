# Reference: Checker Rules

This document lists the rule names reported by the Checker, error codes for the `ygg` CLI, error codes for the Protocol and Context Routing, and error codes for the SillyTavern Adapter. Every Checker diagnostic records a rule name, severity level, file, and description. Errors must be fixed; hints are left to the Author's judgment. These tables are compiled directly from the rule names and error codes in code; design rationale lives in the specification chapters and companion reference docs.

## Directories

| Rule | Level | Trigger |
|---|---|---|
| `目录.缺少固定根` | Error | Missing a fixed root directory: `characters/` (`角色/`), `history/` (`历史/`), or `settings/` (`设定/`) |
| `目录.未声明目录` | Error | A directory under `worldbook/` (`世界书/`) is not a fixed root, text container, or declared entry library |
| `目录.双语冲突` | Error | Both canonical English and legacy Chinese paths exist for the same slot inside one project root, Worldbook directory, or subdirectory (for example `worldbook/` and `世界书/`, `settings/calendar.yaml` and `设定/纪年.yaml`, `maps/` and `地图/`, `guidelines/` and `规范/`, `novel/` and `小说/`) |
| `字段.双语冲突` | Error | Both canonical English and legacy Chinese YAML keys exist for the same field inside one mapping (for example `event_id` and `事件ID`) |
| `目录.未知文件` | Error | An unspecified file or directory appears under a fixed root or `history/` (`历史/`) and cannot be classified |
| `目录.扩展名不符` | Error | File extension is neither `.txt` nor `.yaml`, or does not match the file kind |
| `目录.包裹标签` | Error | A source file contains a wrapper tag on its own line |
| `目录.空壳说明` | Hint | A library notes file is empty |
| `目录.YAML错误` | Error | YAML parsing failed, or contains duplicate keys, cyclic aliases, or more than 100 aliases |
| `目录.读取失败` | Error | A directory or file cannot be read (reports actual path and error code such as `EACCES`); symlinks and special files are not read |

## Naming

| Rule | Level | Trigger |
|---|---|---|
| `命名.非法字符` | Error | ID is empty, has leading/trailing whitespace, or contains `.`, `/`, or `\` |
| `命名.保留字` | Error | ID uses a reserved word |
| `命名.编码样式` | Hint | ID of a Character Group, variant, event, or entry matches `^[A-Za-z0-9_-]+$` and contains `_` or digits, a hyphen outside title-cased compound proper-name form (`^[A-Z][a-z]+(?:-[A-Z][a-z]+)+$`), lower camelCase (`^[a-z]+[A-Z]`), three-or-more-segment spaceless PascalCase (`^(?:[A-Z][a-z]+){3,}$`), or an all-uppercase code of 2+ characters (`^[A-Z]{2,}$`) |
| `命名.过长` | Hint | ID of a Character Group, variant, event, or entry exceeds 12 characters when containing no Latin letters, or 36 characters when containing Latin letters |
| `命名.本卡规则` | Error | Violates the ID naming rules declared in `settings/text-rules.yaml` (`设定/文本规范.yaml`) |
| `命名.文件名不符` | Error | An entry's `{library}ID` does not match its filename |

## Declarations

| Rule | Level | Trigger |
|---|---|---|
| `设定.缺少文件` | Error | A required declaration file or referenced declaration file is missing, or Character Groups exist without `character-types.yaml` (`角色分类.yaml`) |
| `设定.格式` | Error | Declaration is not a mapping, has unknown keys or missing required keys, contains empty/duplicate lists, or world-event main type is missing from declared main types |
| `设定.纪年` | Error | Calendar declaration does not contain all four required keys, or digit count, months per year, or days per month is invalid |
| `设定.能力` | Error | Ability dimension type, rank sequence, keys, members, or overall-power flag is invalid, or dimension name collides with a character field |
| `设定.技能可用` | Error | Skill availability rule shape, dimension, applicability condition, or referenced skill field is invalid, or rules exist without a skill library |
| `设定.条目库` | Error | Library name, organization mode, hierarchy levels, allowed parents, or applicable types is invalid |
| `设定.字段声明` | Error | Field declaration does not use exactly one shape, referenced value domain or target is missing, modifier is misplaced, numeric/set is used outside session variables, or `装备` redeclares the built-in `唯一` field |
| `设定.本局变量` | Error | Missing `词表.装备状态`, field name collides with the Layer 1 skeleton or ability dimension, or single-step numeric delta cap is not a positive integer |
| `设定.事件结果支撑` | Error | Backing field referenced by an event outcome is undeclared |
| `设定.剧情标记` | Error | Plot flag values are not a non-empty list without duplicates |
| `设定.文本规范` | Error | Layer 5 banned words, ID naming rules, extra profile fields, or length budgets are invalid or relax Layer 4 |
| `设定.空间` | Error | Spatial declaration keys, units, scale factor, time conversion, travel rates, default rate, or terrain multipliers are invalid |
| `设定.时间回溯` | Error | `settings/time-loop.yaml` (`设定/时间回溯.yaml`) has invalid format, is enabled without a rewind subject, references a missing Character Group as rewind subject, lists unknown/out-of-bounds/duplicate paths or forbidden skeleton fields (`present`/`location`/`initialized`/`ability_removal_records`/`life_state`) in cross-loop retained fields, or specifies invalid checkpoint policy or private memory cap |

## Spatial

| Rule | Level | Trigger |
|---|---|---|
| `空间.坐标` | Error | Coordinates are not two or three valid length values |
| `空间.上级缺坐标` | Hint | Direct parent of a positioned location lacks coordinates and does not declare a separate space |
| `空间.独立空间` | Error | Independent-space flag is not a boolean |
| `空间.通道` | Error | Passage list or fields are invalid; target is missing, unknown, duplicated, or self-referential; terrain is undeclared; bidirectional flag is not boolean; or travel mode is not non-empty text |
| `空间.通道冲突` | Hint | Bidirectional passages explicitly declare conflicting terrain values |
| `空间.底图` | Error | Basemap file path, extension, bounds, or keys are invalid |
| `空间.底图文件` | Error | Project map file escapes root, is missing, or is unreadable |
| `空间.SVG安全` | Error | Basemap violates offline static SVG safety restrictions |
| `空间.行程过快` | Hint | Fastest travel between adjacent preset events sharing a core participant exceeds available days |

Windows span from the earliest start of the earlier event to the latest end of the later event, with at least 1 day allowed. Writing checks separately compare adjacent chronological chapters per character in the Initial Storyline and each branch storyline under rule `spatial.travel_too_fast`. Travel checks are skipped when convertible time units are missing, locations lack coordinates, routes cross spaces, or special travel shortcuts exist.

## Entries

Field values are validated against declarations using rule names `条目.{aspect}`, where `{aspect}` is `形态` (shape), `取值` (enum value), `引用` (reference), `子字段或映射` (subfields or map), `缺必填` (missing required), or `适用类型` (applicable types).

| Rule | Level | Trigger |
|---|---|---|
| `条目.形态` | Error | Entry is not a mapping, `名称` is not text, built-in `唯一` on an `装备` entry is not boolean, or a text field violates its shape |
| `条目.未声明字段` | Error | Entry contains an undeclared key |
| `条目.缺必填` | Error | Missing `{library}ID`, required field, or field required by a skill availability rule |
| `条目.重复ID` | Error | Duplicate ID inside the same entry library |
| `条目.分级` | Error | For category-organized libraries, directory path disagrees with hierarchy-level field values or nesting exceeds declared levels |
| `条目.上级类型` | Error | For hierarchical libraries, parent does not exist, parent-child type pairing violates declarations, or an instance directory lacks its same-named entry file |
| `技能.可用规则` | Error | A skill does not match exactly one skill availability rule |
| `技能.门槛取值` | Error | A skill's key field or rank field value falls outside the declared dimension |
| `技能.集合成员` | Error | A governed skill does not satisfy the member declaration of its set dimension |

## Character Groups

| Rule | Level | Trigger |
|---|---|---|
| `角色组.缺文件` | Error | Character Group directory is missing `group.yaml` (`角色组.yaml`) or `profiles/` (`档案/`) |
| `角色组.字段` | Error | Field syntax is invalid |
| `角色组.未知字段` | Error | Character Group or variant contains an unknown field |
| `角色组.角色分类` | Error | Character pack or category is not declared in `settings/character-types.yaml` (`设定/角色分类.yaml`) |
| `角色组.初始所在` | Error | Initial location is not an entry in the location library |
| `角色组.版本` | Error | Variant list, variant ID, or default variant is invalid |
| `角色组.别名重复` | Error | Duplicate alias within the same Character Group |
| `角色组.跨组别名` | Hint | Alias is also used by another Character Group |
| `档案项.目录不符` | Error | Duplicate profile ID, or profile entries do not match subdirectories under `profiles/` (`档案/`) one-to-one |
| `档案项.适用版本` | Error | `适用版本` is invalid, or a single-variant Character Group declares `适用版本` |
| `档案项.默认` | Error | Default profile sets an activation condition, non-default profile omits one, or a variant declares multiple default profiles |
| `档案项.生效条件` | Error | Non-default profile's activation condition contains neither a positive event-confirmation reference nor a positive worldline condition |
| `档案项.前置档案` | Error | Prerequisite profile does not exist, shares no applicable variant, or forms a cycle |
| `档案项.无适用档案` | Error | A variant has no applicable profile |
| `档案项.初始能力` | Error | Initial ability dimension, key, rank, or member is invalid |
| `档案项.初始装备` | Error | Initial equipment ID, status, or location is invalid or duplicated |

## Profiles

| Rule | Level | Trigger |
|---|---|---|
| `档案.缺文件` | Error | Profile directory is missing `persona.txt` (`角色印象.txt`), missing `basic-info.txt` (`基本信息.txt`) in single-layer mode, or contains extra files/subdirectories. Stage basic info may be omitted when group-level basic info exists |
| `档案.形态` | Error | Profile is not a mapping, or a field violates its shape, enum domain, reference, or subfield structure |
| `档案.缺必填` | Error | Missing a required field |
| `档案.未知字段` | Error | Contains a key outside the field table and Layer 5 extra fields |
| `档案.技能补充` | Error | Skill supplement format, skill ID, or individual presentation/restriction field is invalid |
| `档案.出生年` | Error | Birth year is not a valid calendar date |
| `档案.建议条数` | Hint | Number of items in a Character Voice & Persona field exceeds the recommended range |
| `档案.年龄` | Hint | Prose contains explicit age text (`N岁`) |
| `档案.可上提基本信息` | Hint | Group-level basic info is not enabled and at least two stage profiles exist; reported at `角色组.yaml`. Can be lifted with `ygg migrate` |
| `档案.重复基线字段` | Hint | Two-layer stage delta repeats a top-level field, subfield, or complete skill supplement with the same `技能ID` identical to the group baseline |

## Events

| Rule | Level | Trigger |
|---|---|---|
| `事件.缺文件` | Error | Event directory is missing `event.txt` (`事件.txt`) |
| `事件.未知文件` | Error | Event directory contains unspecified files or subdirectories |
| `事件.字段` | Error | Event is not a mapping, or field syntax is invalid |
| `事件.未知字段` | Error | Event contains an unknown field |
| `事件.缺必填` | Error | Missing a required field |
| `事件.ID不符` | Error | Event ID does not match its directory name |
| `事件.分类` | Error | Main type, tags, or event outcomes violate `settings/event-types.yaml` (`设定/事件分类.yaml`) |
| `事件.触发时间` | Error | Trigger-window keys are wrong, or the window is invalid or empty |
| `事件.确认策略` | Error | Confirmation policy is not one of the three valid modes |
| `事件.核心参与者` | Error | Core participants is not a duplicate-free list of existing Character Group IDs, or contains `玩家` |
| `事件.地点` | Error | Locations is not a duplicate-free list of existing location IDs |
| `事件.关联事件` | Error | Related events references something other than an existing distinct event |
| `事件.结果缺支撑` | Hint | Event outcome declares backing fields, but the mutation table contains no mutation backing it |
| `事件.结果遗漏` | Hint | Mutation table writes a backing field for an event outcome that is omitted from declared outcomes |
| `事件.世界依赖个人` | Hint | A world event's prerequisites positively reference an event of another main type |
| `事件.自动确认偏高` | Hint | Total events >= 50, `条件确认` count is 0, and `自动确认` accounts for 90% or more |
| `事件.疑似拼盘` | Hint | Event ID or title contains parallel separators or conjunctions (excluding common fixed non-compound words), suggesting two independently failable occurrences were bundled together |
| `事件.世界事件含核心参与者` | Hint | When `世界事件` main type is declared, a world event specifies non-empty `核心参与者` (disabling any one excludes the entire world event) |
| `分支.格式` | Error | Branch list or branch fields are invalid; branch-specific `事件概要` and `影响范围` must be non-empty text, and `公开信息` and `隐秘信息` must be non-empty duplicate-free single-line text lists |
| `分支.重复ID` | Error | Duplicate branch ID inside the same event |
| `分支.默认分支` | Error | Default branch is not among the event's branch IDs |
| `分支.缺兜底` | Error | An auto-confirm event has conditional branches but no unconditional fallback branch |
| `条件.格式` | Error | Condition is not a single-key mapping, combinator list is empty, or condition is `null` |
| `条件.未知类型` | Error | Condition type does not exist |
| `条件.参数` | Error | Parameters are not a mapping, contain unknown/missing parameters, or have invalid syntax |
| `条件.引用` | Error | Condition references a missing Character Group, variant, event, branch, event arc, plot flag, location, worldline, or enum value |
| `条件.不可用` | Error | Required location library or overall-power dimension is not declared |
| `条件.封卷不可求值` | Error | A non-candidate-only event or a profile activation condition uses current scene or present power count |
| `条件.角色状态字段` | Error | Character state field is neither `所在` nor a Layer 2 character field with a declared enum table |
| `条件.取值无来源` | Hint | Required character-state value is neither written by any preset event mutation nor the first (default) value of its enum table |
| `变化.格式` | Error | Mutations is not a list, or an entry is not a mapping containing path and operation |
| `变化.路径` | Error | Path cannot resolve to a declared field slot |
| `变化.操作` | Error | Operation is invalid for that field type |
| `变化.取值` | Error | Value is missing, extraneous, or outside the declared value domain |
| `变化.映射键` | Error | Map key cannot resolve under declarations, or equipment does not exist (dynamic events also allow names declared in `开局.玩家.自定义装备`) |
| `变化.协议字段` | Error | Writes `能力移除记录` or `已初始化` |
| `变化.玩家` | Error | A preset event writes `玩家` |
| `变化.角色未保证启用` | Error | Mutated Character Group is neither a core participant nor guaranteed enabled by prerequisites |
| `角色位置.形态` | Error | Character Perspective is not a mapping, or a field violates its shape |
| `角色位置.未知字段` | Error | Contains an unknown field |
| `角色位置.缺必填` | Error | Missing a required field |
| `角色位置.ID不符` | Error | Event ID or Character Group ID disagrees with directory/filename, or Character Group does not exist |
| `角色位置.适用分支` | Error | `适用分支` is not a non-empty duplicate-free list of existing branch IDs |
| `角色位置.按分支` | Error | `按分支` is not a mapping, branch ID does not exist or falls outside declared `适用分支`, branch value is not a non-empty mapping, or contains keys other than `角色概要`, `角色定位`, `角色知情`, and `主观记忆` |
| `角色位置.触发语料` | Error | Event trigger corpus format or subfields are invalid |

## Event Tree Rules

| Rule | Level | Trigger |
|---|---|---|
| `事件树.前置超出窗口` | Error | On every path, the prerequisite event's earliest start is later than this event's latest end (comparing start dates; year-only dates use day 1 of that year) |
| `事件树.前置倒流` | Error | On every path, the prerequisite event's latest end is later than this event's latest end (comparing start dates; year-only dates use day 1 of that year) |
| `事件树.前置闭环` | Error | Positive prerequisite references form a cycle with no reachable event inside the cycle |
| `事件树.不可达` | Hint | Under optimistic assumptions, the event's prerequisites can never evaluate to true |
| `事件树.分支不可达` | Hint | Under optimistic assumptions, the branch's prerequisites can never evaluate to true |
| `事件串.格式` | Error | Event arc fields are invalid |
| `事件串.引用` | Error | Member or ending references a missing event or branch, or an ending does not belong to this arc |
| `事件串.重复归属` | Error | An event belongs to two event arcs |
| `事件串.无起点` | Error | The arc has no starting event |
| `事件串.结局不可达` | Hint | Ending is unreachable under optimistic assumptions |
| `事件串.孤立成员` | Hint | Member neither depends on nor is depended upon by any other event in this arc |

## Opening and Provenance Rules

| Rule | Level | Trigger |
|---|---|---|
| `开局.世界线格式` | Error | Worldline file fields are invalid, overview is missing, Character Group format is invalid, or multiple default worldlines exist |
| `开局.世界线引用` | Error | Opening plan or `overview/worldlines/{worldlineID}` (`世界概况/世界线/{worldlineID}`) references a missing worldline, or a single-worldline Worldbook specifies a worldline inside a plan |
| `开局.选项格式` | Error | Opening option fields are invalid (`问题` is optional; when present it must be non-empty text) |
| `开局.选项引用` | Error | Option event is missing or duplicated, is candidate-only, or option key is neither a branch ID of that event nor `未发生` |
| `开局.方案格式` | Error | Opening plan fields are invalid (including missing `世界线` on multi-worldline cards or `开局地点` not in location library) |
| `开局.方案选择` | Error | History choice is undeclared in opening options, or the chosen event does not finish before opening time |
| `出处.格式` | Error | Provenance record fields are invalid |
| `出处.引用` | Error | Record references a missing event, Character Perspective, or line |
| `出处.结构` | Error | During `trace` provenance lookup, a provenance record lacks `来源` text, or a line record lacks `角色组ID` or `台词` |
| `出处.角色位置不符` | Error | During `trace` provenance lookup, `角色组ID` in a line record does not match an actual Character Perspective of its owning event (or the event does not exist) |

## Text

| Rule | Level | Trigger |
|---|---|---|
| `文本.禁用词` | Error | Contains a banned word |
| `文本.系统视角` | Error | A library notes file or a folder-named entry in a hierarchical library uses system-perspective wording |
| `文本.破折号` | Error (Hint in original lines) | Contains an em-dash; original lines are verbatim lines listed in provenance line records |
| `文本.写法` | Hint | Uses stale phrasing; original lines (verbatim lines listed in provenance line records) are exempt |
| `文本.长度` | Hint | Character count exceeds the length budget; two-layer basic info is checked once on its merged per-stage state (default 500 chars), without separately counting group-level or stage files |

## Sampling

| Rule | Level | Trigger |
|---|---|---|
| `抽样.未执行` | Hint | Static checks reported errors, so sampling was skipped |
| `抽样.档案冲突` | Error | Profile conflict occurred during mutual-exclusion or runtime sampling |
| `抽样.档案异常` | Hint | An enabled Character Group failed profile resolution during runtime sampling |
| `抽样.组合过多` | Hint | Profile mutual-exclusion combinations exceeded 4,096 for a variant, so that variant was skipped |
| `抽样.封卷失败` | Error | Timeline Sealing failed during runtime sampling |
| `开局.方案封卷失败` | Error | Timeline Sealing failed for an opening plan |
| `开局.选项不可选` | Hint | An opening-option branch is unselectable under default history |
| `开局.选项封卷失败` | Error | Timeline Sealing failed for an opening option for reasons other than history choices |

## Runtime Parameters

| Rule | Level | Trigger |
|---|---|---|
| `运行参数.格式` | Error | Invalid YAML in `yggdrasill.yaml`, unknown key (including unknown present-character subkeys), or non-negative integer violation |

## Checker

| Rule | Level | Trigger |
|---|---|---|
| `检查.规则失败` | Error | An unexpected exception occurred in a check stage or the outer Checker wrapper; message preserves stage, module, exception constructor name, and message while other stages continue |

## Commands

The CLI exposes 17 subcommands: `check`, `trace`, `if`, `preview`, `context`, `tree`, `status`, `init`, `pack`, `unpack`, `format`, `migrate`, `play`, `novel`, `norms`, `map`, and `mcp`. Failures in arguments, file reads, or sealing exit non-zero with the applicable rule names below. Errors and hints inside check output follow the severity definitions above.

| Rule | Trigger |
|---|---|
| `地图.参数` | Invalid sub-action, positional argument, or option |
| `地图.读取失败` | Worldbook could not be read or compiled |
| `地图.地点库` | No queryable locations exist |
| `地图.地点` | Location ID does not exist |
| `地图.行程` | Specified travel rate is undeclared |
| `地图.本局` | Sealing or session-state file read/validation failed |
| `trace.参数` | Object key is missing its type prefix or ID |
| `trace.未知类型` | Object key type is not one of the 9 kinds: `事件`, `事件串`, `角色组`, `档案`, `条目`, `剧情标记`, `世界线`, `开局选项`, `开局方案` |
| `trace.歧义` | Multiple definitions share the same object key |
| `trace.对象不存在` | Object key is valid but the target object does not exist |
| `trace.读取失败` | Worldbook or declarations could not be read |
| `引用.目标不存在` | Severity Error; while `trace` builds the reference index, a reference points to a missing target object |
| `引用.结构` | Severity Error; while `trace` builds the reference index, a referenced target ID is missing or not text |
| `引用.条件结构` | Severity Error; while `trace` builds the reference index, a prerequisite or activation condition is not a single-key mapping, has an empty combinator list, or uses an unknown condition type |
| `if.参数`, `if.参数冲突` | Invalid or mutually conflicting `if` options |
| `if.方案不存在`, `if.世界线不存在`, `if.事件不存在`, `if.分支不存在`, `if.角色组不存在` | Referenced object does not exist |
| `if.时间轴为空`, `if.纪年`, `if.时间轴` | Cannot determine timeline end from event windows |
| `if.读取失败` | `if` read or Timeline Sealing failed |
| `if.计算失败` | Severity Error; fallback error code when `if` catches an unexpected exception without a known rule code |
| `预览.参数` | Invalid `preview` options, or `--state` combined with `--worldline`, `--time`, or `--plan` |
| `预览.角色组` | Character Group does not exist |
| `预览.世界线` | Worldline does not exist |
| `预览.方案` | Opening plan does not exist |
| `预览.时间轴` | Cannot determine timeline end from event windows |
| `预览.封卷` | Timeline Sealing failed; message preserves original `封卷.*` error code and detail |
| `预览.本局` | Session-state file is unreadable, invalid JSON, not sealed, or contains invalid session variables |
| `预览.读取失败` | Declaration/Worldbook read failed or other unexpected error |
| `上下文.参数` | Invalid `context` options, missing or extra Worldbook directory, `--state` combined with `--worldline`/`--time`/`--plan`, or `--scene` passed alone when session state has no current location |
| `上下文.世界线` | Worldline does not exist |
| `上下文.方案` | Opening plan does not exist |
| `上下文.时间轴` | Cannot determine timeline end from event windows |
| `上下文.本局` | Session-state file is unreadable, invalid JSON, not sealed, or contains invalid session variables |
| `上下文.封卷` | Timeline Sealing failed; message preserves original `封卷.*` error code and detail |
| `上下文.地点` | Landmark does not exist |
| `上下文.角色组` | Character Group does not exist or is disabled; `玩家` may be present only in custom-character mode |
| `上下文.场景` | Simulated presence or scene write rejected by the Protocol (including first-appearance gate under `--no-auto-init`); message preserves original `协议.*` code and detail |
| `上下文.读取失败` | Worldbook or runtime parameter read failed, compilation produced errors, or other unexpected error |
| `事件树导出.参数` | Invalid `tree` options, or missing/extra Worldbook directory |
| `事件树导出.路径` | Output path falls inside the Worldbook directory (including via symlink) |
| `事件树导出.读取失败` | Worldbook compilation produced errors or read failed |
| `事件树导出.写入失败` | Failed to write the output file |
| `状态.参数` | Invalid `status` arguments: extra directory or unknown option |
| `状态.路径` | Target path does not exist, is unreadable, is not a directory, or diagnostics failed |
| `初始化.参数` | Invalid `init` options or invalid calendar parameter combination |
| `初始化.路径` | Target exists and is not a directory, is inaccessible, default declarations failed to load, or directories/files could not be written |
| `初始化.已存在` | `--force` was omitted and target already contains scaffold files; rejected during preflight with zero writes |
| `pack.参数` | Invalid `pack` options, duplicate `--face`, invalid `--compatible` fingerprint, or extra project directory |
| `pack.失败` | Card Manifest read/validation failure (including `optional_present`, `required_groups`, unknown plan in `plan_openings`, unknown keys, `player` redline, duplicates/conflicts, or `<命令>` inside plan First Message), Worldbook compile/check failure, optional `<project-dir>/appearance/` (`外观/`) theme config or security-redline failure, top-level or per-plan opening-command sealing/execution failure, program-dependency validation failure, or missing/failed `esbuild` bundle |
| `unpack.参数` | Invalid `unpack` options, missing card file or `-o/--out`, duplicate options, output directory is filesystem root, or output directory contains the input card file |
| `unpack.已存在` | `--force` was omitted and output directory already exists and is non-empty; rejected during preflight with zero writes |
| `unpack.非世界树卡` | Input lacks embedded Yggdrasill script or `bundle` (such as an ordinary SillyTavern card, standalone Lorebook, or PNG without card data); recommends `ygg-migrate` |
| `unpack.校验失败` | Static `bundle` extraction hit invalid syntax/expressions/dangerous prototype keys, path traversal or non-normalized paths, theme validation failure, or recomputed Worldbook hash mismatch against the manifest |
| `unpack.失败` | Input file is unreadable, a symlink, or not a regular file; JSON or PNG chunks are corrupted; output path is not a directory; or file write failed |
| `migrate.失败` | Directory unreadable or invalid, source YAML unparseable, profile lacks valid basic info, in-memory before/after equivalence check failed, or file write failed. Invalid arguments print usage and exit non-zero; runtime errors under `--json` output `错误` and `目录` |
| `检查.规则失败` | Outer Checker failure; static-check errors additionally emit `抽样.未执行` |

`check` defines no separate command error code. `format` counts issues under `项目.异常` and exits non-zero when diffs or anomalies occur. `trace` errors also include `出处.结构` and `出处.角色位置不符` from the Opening and Provenance table above (both Error severity). `play` sub-actions write structured JSON to `stderr` and exit `2` on argument, staging, validation, or Background State Update commit failures (`play check` exits `1` when check errors occur). `norms` returns `stage: "norms"` (structured JSON on `stderr` under `--json`) with a non-zero exit code on invalid preset names, symlinks, attempts to delete built-in presets, unknown presets, or YAML errors in config. See the [CLI Reference](cli.md#play) and [`ygg norms`](cli.md#norms).

## Protocol Error Codes

When writes or reads fail, the Protocol and Context Routing raise an error and write nothing.

| Error Code | Trigger |
|---|---|
| `协议.参数` | Invalid session variables, command, or read argument; command is not a single-key mapping from a known command name to an argument mapping; scene write specifies a missing Character Group or location, or invalid time, location, presence, or character-location shape/value |
| `协议.未封卷` | Attempted write before Timeline Sealing |
| `协议.事件状态` | Confirmed event is not a candidate, is already excluded, or was confirmed under another branch; selected branch prerequisites fail; pending event changed branch; or ended event arc is not active |
| `协议.变化` | Invalid mutation, Character Group in path is disabled, or `玩家` is written while playing an existing character |
| `协议.参与者` | Actual participant is disabled, or `玩家` is listed while playing an existing character |
| `协议.场景` | Current time moves backward; present flag specifies a disabled group, the played Character Group, `玩家`, or an uninitialized explicit-confirmation character that has never appeared; character location specifies a disabled group or a group still present |
| `协议.初始化` | Target Character Group for initialization confirmation is disabled, or its active profile does not resolve |
| `协议.能力取值` | Ability value in Session State falls outside the dimension's declared range |
| `协议.排斥冲突` | Exclusion check failed |
| `协议.时间回溯` | Under one-way irreversible policy, creating a checkpoint earlier than the current checkpoint time; triggering rewind without a checkpoint or without an enabled valid rewind subject; or a `保留变化` path falls outside the `跨周目保留字段` allowlist |
| `封卷.参数` | Invalid sealing parameter, missing plan, or missing opening time |
| `封卷.历史选择` | History-choice event is not a pre-start event, value is invalid, or specified branch cannot be written |
| `封卷.时间顺序冲突` | Chronological reversal occurred during Timeline Sealing history resolution |
| `封卷.配置冲突` | Exclusion check failed during Timeline Sealing |
| `运行参数.格式` | Invalid runtime parameters |
| `模板.占位符` | Unknown placeholder in a protocol text template |

## Adapter Error Codes

Error codes emitted by the SillyTavern Adapter (`adapter/`) across packing manifests, in-memory filesystem, host permissions, opening setup, floor records, Background State Update, patching, replay, and commit (covering 53 core codes under `开局.*`, `开场.*`, `记录.*`, `归属.*`, `运行清单.*`, `清单.*`, `路径.*`, `权限.*`, `记账.*`, `修补.*`, `重放.*`, and `提交.*`, plus command parsing, routing, execution, and fallback validation codes):

### Opening Stage

| Error Code | Trigger |
|---|---|
| `开局.失败` | Unclassified error during opening preview or commit (such as chat switch, missing/changed First Message, non-first-floor commit, or save/rollback failure) |
| `开局.未完成` | Opening has not finished and is waiting for player confirmation |
| `开局.世界线` | Selected worldline does not exist in the Worldbook, or the Worldbook declares no worldlines |
| `开局.方案` | Selected opening plan does not exist in the Worldbook |
| `开局.地点` | Selected opening location does not exist in the location library |
| `开局.开场白` | Invalid First Message mode, no preset First Message available, or required text missing for prompt-expansion or player-written mode |
| `开局.生成失败` | Dynamic First Message call to the Narrative Model failed or returned empty prose |
| `开局.角色组` | Selected Character Group does not exist, or override config is not a mapping |
| `开局.必需角色组` | Required Character Group for the active plan, character involved in non-optional opening commands, core participant of an active pre-start event, or played Character Group is disabled |
| `开局.玩家` | Player mode is neither `自建` nor `扮演`, or selected played Character Group does not exist |
| `开局.档案` | Custom player profile draft YAML failed to parse or is not a YAML mapping |
| `开局.历史选择` | Attempted to edit history choices while `自由组合` is disabled, or chosen event/branch is undeclared in `开局选项` |
| `开局.封卷` | `开局.已封卷` on floor 0 is not true, or replaying floor-0 sealing threw an exception without a known error code |
| `开场.命令` | Opening commands on floor 0 produced failures during Protocol execution |
| `开场.重复` | Attempted to re-trigger Background State Update on a static `开场命令` floor 0 (static floor 0 never re-executes opening commands; dynamic First Message floor 0 allows re-updating and patching) |

### Record Ownership

| Error Code | Trigger |
|---|---|
| `记录.缺失` | Floor lacks a usable Yggdrasill record (for example, assistant floor has no record, or floor 0 lacks an opening record while later floors exist) |
| `记录.角色` | Record carried on a non-assistant floor (player or system floor) cannot serve as an official assistant record |
| `记录.字段` | Floor record is missing one of the required fields (`本局`, `命令`, `失败`, `已写入`, `记账`) |
| `记录.格式` | `记录格式` is not an integer or disagrees with the supported record format version (`1`) |
| `记录.本局` | `本局` in the record is not a mapping |
| `记录.命令` | `命令` in the record is neither a list nor `null` |
| `记录.失败` | `失败` in the record is not a list, or an item lacks string `阶段`, `错误码`, or `说明` |
| `记录.已写入` | `已写入` in the record is not a string list |
| `记录.记账` | `记账` in the record is not a mapping, lacks string `方式`/`应答格式`/`状态`, or `尝试次数` is not a non-negative integer |
| `记录.空正文` | On incoming message, an intermediate assistant floor (with later assistant floors) has empty prose and cannot be skipped or ignored |
| `记录.当前 swipe` | On swipe switch, an empty swipe has later assistant floors after it and cannot be skipped |
| `归属.格式` | Record lacks `归属` or `归属` is not a mapping |
| `归属.失配` | Record's `归属` (`楼号`, `角色`, `swipe`, or `正文指纹`) disagrees with the current floor message |

### Manifest and Path

| Error Code | Trigger |
|---|---|
| `运行清单.缺失` | Record lacks `运行清单` or `运行清单` is not a mapping |
| `运行清单.当前` | Current card's Build Manifest is missing or not a mapping |
| `运行清单.卡ID` | `运行清单` lacks `卡ID` or disagrees with the current Build Manifest |
| `运行清单.记录格式` | `运行清单` lacks `记录格式` or disagrees with the current Build Manifest |
| `运行清单.程序指纹` | `运行清单` lacks `程序指纹`, or it matches neither the current `程序指纹` nor any entry in `兼容程序` |
| `运行清单.世界书哈希` | `运行清单` lacks `世界书哈希`, value is not 64 lowercase hex characters, mismatches when diffs are disallowed, or trial replay classifies the Worldbook change as Grade B (needs upgrade) or Grade C (breaking conflict) |
| `清单.路径` | Packing discovered an illegal/escaping path, symlink, duplicate path, non-regular file, invalid UTF-8, or missing/invalid Build Manifest field while collecting Worldbook or program dependencies |
| `清单.程序覆盖` | `pack.mjs` (`ygg pack`) found a mismatch between local modules actually bundled by `esbuild` and the program manifest |
| `路径.逃逸` | In-memory filesystem initialization or I/O received an invalid path, a path containing NUL/backslash/`..` escaping `/项目`, or duplicate normalized paths |

Note: Missing any required field among `卡版本`, `程序版本`, or `兼容程序` inside `运行清单` also fails with `运行清单.{field-name}`.

### Permissions, Replay, and Commit

| Error Code | Trigger |
|---|---|
| `权限.脚本` | Required host API is incomplete, or the Character Card is missing or has disabled the corresponding Yggdrasill SillyTavern helper script |
| `权限.正则` | With Background State Update disabled, the Character Card is missing or has disabled the Yggdrasill local regex, `placement` excludes `2` (AI output), or `character_allowed_regex` permission is missing |
| `权限.失败` | Fallback error code when a permission block lacks a more specific permission error code |
| `记账.调用` | Standalone Background State Update model request failed |
| `记账.JSON` | Background Model returned content that is not a valid JSON object or fails the background update JSON Schema subset |
| `记账.结果` | Background update result failed validation during command conversion (such as unknown event or branch, time earlier than current or invalid date, or `新情况` missing non-empty `事件ID`/`摘要` or colliding with a preset event) |
| `修补.无需修补` | Current floor has no failures and no patch instruction was provided |
| `修补.仍有失败` | Manual patch rerun still leaves unresolved partial failures; original record is preserved |
| `修补.重放校验` | Merged incremental patch commands failed replay from baseline or yielded a mismatched snapshot; original record is preserved |
| `修补.丢失已写入` | Blank incremental or full patch dropped items previously recorded in `已写入`; original record is preserved |
| `重放.执行` | Command executor threw an exception while loading or trial-replaying floor commands |
| `重放.命令` | Saved successful commands on floor 0 or a later assistant floor failed during replay |
| `重放.失配` | Replaying saved commands on floor 0 or a later assistant floor produced a snapshot differing from stored `本局` |
| `重放.写入` | Replaying saved commands on floor 0 or a later assistant floor produced a different `已写入` summary |
| `重放.下游失效` | After edit, swipe switch, deletion propagation, Background State Update rerun, or patch, replaying downstream floors encountered command failures (partial state retained and further generation blocked) |
| `提交.失败` | Unhandled exception caught during Adapter serial task-queue execution |
| `命令.解析` | With Background State Update disabled, the inline `<命令>` block is not a valid YAML list or an item is not a valid command |
| `执行.异常` | Command executor threw an exception without a known error code during execution or replay |
| `路由.失败` | Context Routing raised a non-`ProtocolError` exception (`ProtocolError` preserves its original `协议.*` code) |
| `校验.失败` | Fallback error code when a save-blocking prompt lacks a specific error code |
