# Worldbook

Yggdrasill began as a Worldbook specification and toolchain supporting SillyTavern Character Cards as well as native writing and roleplay. When building on Yggdrasill, authors write a **Worldbook**: a directory of YAML-syntax files holding world content plus card-declared kinds and value domains, with no executable code. Before SillyTavern play, the Worldbook, the Yggdrasill program bundle, and card metadata (name, avatar, First Message) are combined into a runnable Character Card—a step called **Packing**. Although the name echoes SillyTavern's Lorebook, the meaning differs: a SillyTavern Lorebook injects keyword-triggered entries into prompts, whereas a Yggdrasill Worldbook is an author-maintained source directory from which deterministic code selects context each turn without keyword scanning. Worldbook fields are grouped into five layers with distinct rules and checks. This chapter explains how Worldbooks are read and written at runtime, introduces core terminology, then covers Layers, Declarations, Directories, and a walkthrough using the public-domain sample *Romance of the Three Kingdoms*. Full directory, file, ID, declaration, and template lists live in the [Worldbook Reference (Chinese)](../参考/世界书.md). Authoring conventions live in [Writing Rules](writing-style-rules.md).

## Runtime

This section explains how a Worldbook is read and written during play, how packing and opening work beforehand, and how checking works while authoring so every term is defined before use. A Worldbook has two readers: Yggdrasill's programs read every file, while the **Narrative Model** (the LLM portraying the world and characters and advancing prose) reads only the slice assembled for it each turn—called **Context**. The Narrative Model never reads the Worldbook directly and never mutates state directly. When Background State Update is enabled (the default), it writes only prose and a separate background update call extracts changes from that prose; when disabled, it appends inline `<命令>` blocks after its reply. Commands from either source are validated by code before execution (see Chapter 6).

All active play state—time, location, relationships, abilities, equipment, and occurred events—is collectively called **Session State** (`本局`), stored inside **Session Variables** (`本局变量`). Session State tracks characters by **Character Group** (`角色组`), the subject referenced by variables, event participants, and relationship maps. One Character Group may define multiple **Variants** (`版本`)—alternate selectable characters chosen at opening (see Chapter 2). Derived facts (such as a character's currently active **Profile**, describing stable traits for one era) are computed on read and never written back to Session State.

The basic unit of change is the **Event** (`事件`). Preset events live in the Worldbook with a trigger window (`触发时间`), prerequisites (`门槛`), indispensable core participants (`核心参与者`), and possible branches (`分支`). Prerequisites evaluate to true, false, or unknown. Each branch may declare its own prerequisites and a **Mutation Table** (`变化`) listing path, operation, and value edits to Session State. Authors mark a **Default Branch** (`默认分支`) preferred whenever the engine resolves a branch automatically. An event whose core participants are all enabled, whose trigger window is open, whose prerequisites pass, and which has at least one eligible branch becomes a **Candidate** (`候选`) eligible for narrative confirmation. Its **Confirmation Policy** (`确认策略`) determines whether an auto-confirm event registers automatically once its window closes with passing prerequisites; other policies expire as excluded. Once confirmed, Session State records the chosen branch, actual time, and actual participants (core participants plus any additional enabled groups passed at confirmation), applying that branch's mutations exactly once. Narrative prose may also create **Dynamic Events** (`动态事件`) not pre-written in the Worldbook, registered through Background State Update (or inline commands when disabled). See Chapter 3 for full event rules.

All mutations to Session State go through **Commands** (`命令`). There are five standard commands (`确认事件` confirm event, `动态事件` dynamic event, `确认初始化` confirm initialization, `写场景` write scene, `待定项` pending item), plus two optional time-rewind commands (`设立存档点` set checkpoint and `触发回溯` trigger rewind) when `设定/时间回溯.yaml` is enabled (see Chapter 4). Commands come either from Background State Update conversion or from legacy inline commands when disabled. First-appearance initialization fills initial abilities and equipment for a character's first appearance via explicit confirmation or automatic mode. Pending items record values the model cannot yet determine without overwriting existing fields. Current time, current location, character presence (`在场`), and character location (`所在`) form **Scene State** (`场景状态`), written directly by `写场景` without creating an event. All other persistent state writes require an event. Two engine-maintained records reject command writes: **Ability Removal Record** (`能力移除记录`, preventing initialization from restoring removed abilities) and **Initialized Flag** (`已初始化`).

The runtime code library is the **Core Engine** (`内核`, under `core/`). It reads declarations under `设定/` and the rest of the Worldbook, evaluates conditions, validates mutations, and provides both the **Protocol** (`协议`) and **Routing** (`路由`). The Protocol reads derived state (event states, current abilities) and executes commands without calling any model; every command validates strictly and either commits cleanly or errors with zero partial write. Routing is a read-only per-turn calculation that reads Effective State through the Protocol and assembles context from relevant profiles, events, and **Entries** (`条目`—shared objects such as skills, equipment, and locations grouped into **Entry Libraries**).

**Packing** is performed by the **Adapter Layer** (`适配层`), which integrates Yggdrasill into a host such as SillyTavern. Alongside assembling the Character Card, packing renders **Protocol Text** (`协议文本`): variable update rules, general character constraints, and roleplay guidelines generated from `templates/` by filling placeholders from declarations and the Worldbook (see "Generation" below). Two variants are generated at pack time—one for Background State Update enabled (prose only) and one disabled (inline commands)—and selected each turn by setting. During play, the adapter runs routing before generation, converts background update results (or parses inline commands), executes them via the Protocol, and stores per-floor records for replay (see Chapter 6).

At opening, players use the **Opening Frontend** (`开局前端`) to choose worldline (on multi-worldline cards), preset or free opening, opening time and location, player customization, First Message mode, and optional advanced character groups and history choices. The Protocol then performs **Timeline Sealing** (`封卷`): writing opening setup (`开局设定`) and resolving pre-start history by trigger window and prerequisites. After sealing, Session State changes strictly through commands. See Chapter 6 for verified frontend capabilities and boundaries.

While authoring, every change is validated by the **Checker** (`检查器`), built on the Core Engine so validation matches runtime behavior. It runs in two passes: static checks over directories, declarations, entries, character groups, events, and wording (without running the Protocol); and if zero errors occur, **Sampling** (`抽样`), which exercises the Protocol across sampled opening years and configurations to confirm clean sealing and mutually exclusive profiles. Diagnostics are split into errors (must fix) and hints (for author judgment).

## Layers

Engine-read fields and model-facing text have different constraints: structural values must be legal and resolvable, while prose must follow wording rules and avoid asserting mutable state. Worldbook fields are therefore organized into five layers by governing rules and required checks: **Architecture**, **World Schema**, **Content**, **Universal Writing Rules**, and **Card-Specific Writing Rules** (Layers 1–5). Layers belong to **fields**, not files; one file routinely holds fields from multiple layers. Layers 1 and 4 are fixed by Yggdrasill across all cards; Layers 2 and 5 are declared per card; Layer 3 holds concrete card content. Author notes (`作者资料/`) sit outside all five layers.

### Layer 1: Architecture

Layer 1 defines the fixed engine mechanics: what objects exist (character groups, profiles, events, branches, entry libraries, entries, Session Variables), how they evaluate (profile resolution, three-valued prerequisite logic, effective event states), and how state mutates (commands only after sealing, Scene State via `写场景`, persistent state via events, engine-only removal records and initialized flags). Layer 1 is defined by the Yggdrasill specification and implemented by the Core Engine; cards cannot override it. Changing Layer 1 requires revising the specification and running core and consistency tests.

### Layer 2: World Schema

Layer 2 defines a card's own types and value domains: calendar format, rank sequences, ability dimensions, event categories, entry libraries and their fields, Session Variable fields and bounds, and plot flags. Layer 1 supplies abstract shapes (such as rank maps, single ranks, or sets); Layer 2 declares which dimensions, keys, and rank lists this specific card uses under `设定/`.

Layer 2 edits carry the widest blast radius. Renaming a rank or removing an enum value invalidates every profile initial ability, event mutation, and entry referencing it. Every Layer 2 change requires a full check (static checks plus sampling) and explicit migration of invalidated content—never silent dropping.

### Layer 3: Content

Layer 3 holds concrete instances read by the engine: profile activation conditions, initial abilities and equipment, event windows, prerequisites, branches, mutations, and entry IDs, types, ranks, and hierarchies. Layer 3 authors may reference only types and values already declared in Layer 2; new types require editing Layer 2 first. Layer 3 changes require reference resolution, structural checks, and sampling.

To distinguish Layer 2 from Layer 3, ask what deleting the item removes: removing an equipment *category* deletes a possibility from the world (Layer 2); removing one specific *sword* deletes one instance (Layer 3). Adding new content does not shift layers: adding a skill category or plot flag declaration is still Layer 2, while referencing it inside an event or entry is Layer 3.

### Layer 4: Universal Writing Rules

Layer 4 sets universal prose rules shared across all cards for every **text field** (fields read by the model without engine semantic parsing): use direct in-world narration without implementation jargon like "variable" or "ID"; never assert mutable Session State in static text; follow declared text shapes (phrase lists, situation maps, `不`-prefixed prohibition lists); and avoid em-dashes and cliché phrasing. Summaries like `事件概要` belong to Layer 4 because editing them is constrained solely by wording rules.

In contrast, **Machine Fields** (`机器字段`) are read exclusively by the engine and stripped during context assembly (for example, `门槛`, `确认策略`, `默认分支`, `变化`). Not every engine-read field is a machine field: entry types and ranks stay visible alongside entry body text, and event main types/tags/locations are omitted selectively by routing's fixed output field list rather than blanket stripping.

A subset of text fields called **Narrative Conditions** (`条件文本`—narrative condition, branch condition, intervention condition, trigger situation, trigger restriction) describe when an event or line applies. They are judged by the Narrative Model rather than the Protocol; requirements that cannot be evaluated during Timeline Sealing (such as active scene or present cast) belong here. Editing Narrative Conditions requires verifying unchanged applicability scope alongside wording checks.

### Layer 5: Card-Specific Writing Rules

Layer 5 adds card-specific constraints on top of Layer 4: narrative person, dialogue ratio, banned source-work terms, ID naming rules, and optional extra profile fields. Layer 5 may only tighten or supplement Layer 4, never relax it. Machine-checkable rules live in `设定/文本规范.yaml`; non-checkable style rules live in `扮演准则/` (Roleplay Guidelines). Changing Layer 5 requires re-running format and wording checks over affected text.

## Declarations

All Layer 2 types and value domains, plus machine-checkable Layer 5 rules, live under the fixed root `设定/`. Both the Core Engine and checker read declarations without hardcoding any card's vocabulary, letting one engine run arbitrarily different worlds.

### `设定/`

`设定/` accepts `.yaml` files only, read strictly by tools. Declarations split across up to eleven files:

| File | Declares |
|---|---|
| `纪年.yaml` | Calendar date format |
| `等级.yaml` | Ordered rank sequences |
| `能力.yaml` | Ability dimensions, types, rank lists/members, and skill availability rules |
| `事件分类.yaml` | Main types, tags, event outcomes, and backing Session Variable fields |
| `条目库.yaml` | Entry libraries, organization mode, hierarchy levels, and fields |
| `本局变量.yaml` | Named vocabularies plus Layer 2 character and world fields |
| `剧情标记.yaml` | Plot flags and legal values |
| `角色分类.yaml` | Character packs and categories |
| `文本规范.yaml` | Machine-checkable Layer 5 rules |
| `时间回溯.yaml` | Optional: time-rewind toggle, rewind subjects, cross-loop retained fields, checkpoint policy, and private memory limits |
| `空间.yaml` | Optional: length units, travel speeds, and terrain multipliers |

`纪年.yaml`, `事件分类.yaml`, and `本局变量.yaml` are required; the rest are added as needed (for instance, declaring a skill library requires `能力.yaml`). Starter files live under `defaults/设定/` for new cards to copy and customize (including default event categories and suggested fields such as relationships, affinity, identity, office, and knowledge). Ability and Session Variable declarations are detailed in Chapters 2 and 4; entry libraries appear below.

- **Calendar (`纪年.yaml`)**: Requires four keys: prefix (`前缀`), year digits (`年位数`), months per year (`月数`), and days per month (`每月天数`, uniform integer or per-month list). Dates format as `{prefix}{Y}年` or `{prefix}{Y}年{MM}月{DD}日` (using `前` before the year for pre-era dates; zero year like `前000年` is rejected). Events target a year or a day, never a bare month. Every date represents a half-open interval `[start, end)`: day ends at the next day's start, year ends at the next year's start. Interval A is *before* B when `A.end <= B.start`, and *past* B when `A.start >= B.end`.
- **Rank Sequences (`等级.yaml`)**: Ordered lists from lowest to highest, referenced as `等级.{name}`. Cards may declare multiple sequences; ranks compare by list index.
- **Event Classification (`事件分类.yaml`)**: Declares legal values for main type (`主类型`, single-select), tags (`标签`, multi-select), and event outcomes (`事件结果`, multi-select union across branches), used for indexing and review rather than prerequisite evaluation. Each outcome lists backing Session Variable fields, enabling bidirectional hints between outcomes and mutation tables. `档案切期` is the reserved backing name meaning a branch is referenced by a profile activation condition. Also declares which main type denotes world events.
- **Plot Flags (`剧情标记.yaml`)**: Maps each flag ID to its legal values; the first value is the default written at sealing. Prerequisites test equality/inequality; mutations use `设定` (set).
- **Character Classification (`角色分类.yaml`)**: Flat lists of character packs (`角色包`) and categories (`分类`) used purely to organize opening selection lists, not to toggle packs wholesale.
- **Writing Rules (`文本规范.yaml`)**: Machine-checkable Layer 5 rules: extra banned words, ID naming rules (such as Chinese-only or prefix rules), optional extra profile fields, and tighter advisory length budgets (non-whitespace character counts; exceeding emits a hint only, never an error).
- **Time Rewind (`时间回溯.yaml`)**: Optional declaration enabling card-agnostic checkpoints and loop rewinds. Absent or `启用: false` leaves engine, routing, and protocol text byte-identical. When `启用: true`, `回溯主体` (subject group ID or `玩家`, single or deduplicated list) is required; `跨周目保留字段` (optional, default empty) whitelists paths inherited from failed loops and editable via `保留变化` (supporting `世界.剧情标记.<flagID>`, Layer 2 world fields, and `角色.<target>.<path>` where `<target>` may be a group ID, `玩家`, or dynamic `<主体>`, forbidding skeleton fields `在场`, `所在`, `已初始化`, `能力移除记录`, and `存亡`); `存档点策略` accepts `单向不可逆前移` (default, forward-only) or `自由锚定` (free anchor); `私密记忆上限` accepts `{条数, 字符}` positive integers (default 8 entries / 2,400 chars). Invalid configs report `设定.时间回溯`; `ygg format` normalizes key order idempotently.

### Fields

Entry libraries and Session Variables share one field declaration syntax. Every field declares exactly one kind:

| Kind | Meaning |
|---|---|
| `形态` (shape) | Text field format (see below) |
| `取值` (enum) | Value inside a declared value domain |
| `引用` (reference) | Resolvable entry ID, character group ID, or event ID |
| `子字段` (nested fields) | Fixed sub-keys, each declared with the same syntax |
| `映射` (map) | Arbitrary-key dictionary with declared key and value specs |
| `数值` (numeric) | Bounded integer clamped on overflow (Session Variables only) |
| `集合` (set) | Unordered, deduplicated membership set modified item by item (Session Variables only) |

`取值` and `引用` accept `列表` for lists; entry library fields accept `适用类型` to restrict applicable entry types.

Text shapes (`形态`) come in five forms: `文本` (non-empty single sentence), `文本列表` (list of sentences), `短语列表` (phrases without ending sentence punctuation such as `。！？；`), `情境列表` (single-key maps from context to behavior), and `禁区列表` (each item starting with `不`).

Value domains may be inline lists, rank sequences, ability dimension keys, calendar dates, or named vocabularies (`词表.{name}` under `词表` in `设定/本局变量.yaml`, first value as default). `词表.装备状态` is mandatory because Layer 1 equipment records reference it.

The field kind determines its layer: `取值`, `引用`, and `数值` belong to Layer 3; `形态` belongs to Layers 4–5; `子字段`, `映射`, and `集合` inherit from their members.

### Generation

The model also needs to know declared types and ranges. Because Layer 2 items are declared once under `设定/`, lists shown to the model (rank orderings, relationship values, writable dynamic-event fields) are generated at pack time rather than duplicated by hand.

Generation uses three Layer 1 protocol text templates under `templates/` (variable update rules, general character constraints, and roleplay guidelines) containing exactly five `{{name}}` placeholders: calendar format, single-step numeric delta cap, writable fields (generated from plot flags, Session Variables, and abilities), location list (from the location library with hierarchy and types), and the card's roleplay guideline body text. Any unknown placeholder raises an error. When `设定/时间回溯.yaml` enables time rewind, a conditional Time Rewind section is appended (listing `设立存档点` and `触发回溯` formats, policy, retained fields, and failed-loop memory isolation); when disabled, output is byte-identical.

One declaration therefore drives three places in lockstep: generated model rules, checker validation, and runtime Protocol bounds/comparisons.

## Directories

The Worldbook root contains exactly three directory kinds: fixed roots, text containers, and entry libraries. Author notes live outside `世界书/`.

### Fixed Roots

Three Layer 1 directories have fixed names and layout: `角色/` (one directory per Character Group with `角色组.yaml` and stage `档案/`), `历史/` (events, event arcs, optional worldlines, opening options, and opening plans), and `设定/` (all YAML declarations).

### Text Containers

Two fixed prose directories hold model-facing text: `世界概况/` (World Overview) and `扮演准则/` (Roleplay Guidelines). `世界概况/` stores cross-cutting facts true across the entire playable era, loaded in filename codepoint order; multi-worldline cards may add `世界概况/世界线/{worldlineID}/` appended only when that worldline is selected. `扮演准则/` holds Layer 5 rules that cannot be machine-checked (narrative person, dialogue ratio, style preferences, card-specific write constraints); Layer 1 rules come from templates rather than here.

### Entry Libraries

An Entry Library collects shared entries of one kind (skills, equipment, locations, factions, etc.), declared under `设定/条目库.yaml` and laid out flat directly under `世界书/` without grouping subfolders like "combat" or "economy." Cross-library patterns belong in World Overview. Each library owns its own ID namespace.

Each **Entry** is one `<ID>.txt` file whose ID field is `{library}ID`. Optional `名称` (display name) defaults to ID. Undeclared keys error. After stripping machine fields, all remaining fields constitute the **Entry Body** (`条目正文`).

Libraries organize subdirectories in one of two modes:

- **By category (`按种类`)**: Subdirectory names match declared field values in `分级` order; the checker verifies path-to-field agreement.
- **Hierarchical (`按上下级`)**: Folders represent instances nested to arbitrary depth. A file matching its parent folder name represents that folder's own instance (whose parent is the grandparent folder); other files are children of their containing folder. Libraries declaring `上级类型` (allowed parent types) must declare a `类型` field.

The library root and category folders may include a same-named **Library Notes File** (`.txt`) holding domain-specific prose checked under Layers 4–5 and against system-perspective jargon. Omit it when nothing unique belongs there, and never repeat Layer 2 declarations. In hierarchical libraries, nested same-named files are entries themselves, so only the root file is a notes file. Routing attaches root + category notes for category libraries, and root notes only for hierarchical libraries. Fixed roots do not take notes files.

Locations accept four optional built-in machine fields: `坐标` (offset relative to direct parent; east, north, up positive), `独立空间` (starts a new local origin for this location and its descendants), `通道` (passable connections), and `底图` (base map image and bounds for child locations; root world base map goes in `地点/地点.txt`). Pure numeric coordinates work standalone; real units and travel times use [Spatial Declarations (Chinese)](../参考/世界书.md#空间).

Three libraries—`技能` (skills), `装备` (equipment), and `地点` (locations)—are read directly by the Protocol when declared: `技能` drives skill availability, `装备` keys owned items (optional Layer 1 boolean `唯一: true` enforces single-owner exclusivity across the session), and `地点` (always hierarchical) defines location containment and the **Location Chain** (`地点链`, active landmark upward through ancestors). Cards not needing them may omit them.

### Files

All Worldbook files use YAML syntax; the extension marks the reader, not the parser. `.txt` files hold model-facing content (stripped of machine fields on assembly). `.yaml` files hold tool data, where only specific fields enter context or UI (group/variant display names and aliases, variant summaries, arc overviews, worldline overviews, opening option questions/labels, and opening plan overviews). Wording checks scan `.txt` text fields plus those `.yaml` fields.

IDs match their filenames or directory names for character groups, profiles, preset events, event arcs, worldlines, opening plans, and entries (`.yaml` files omit self-ID). Event and entry `.txt` files keep their ID field so Background State Update or inline commands echo them verbatim; basic info and persona files omit profile ID. ID rules span three layers: Layer 1 enforces safe characters (non-empty, no outer whitespace, no `.`, `/`, `\`, and no reserved words `玩家`, `__proto__`, `constructor`, `prototype`—see the [Worldbook Reference (Chinese)](../参考/世界书.md)); Layer 4 encourages meaningful in-world phrases (hinting above 12 characters); Layer 5 enforces `设定/文本规范.yaml`.

Display names use `名称` (entries), `事件标题` (events)—both defaulting to ID—and `显示名` (character groups and variants, resolved: selected variant → character group → group ID).

Every source file may contain only fields declared in its schema or field table; undeclared keys error. Standalone wrapper tags (such as `<在场角色>`) in source files error because rendering adds them uniformly. Directory-derived lists (indices) are never hand-maintained. YAML formatting style sits outside all five layers and is normalized by `ygg format` (check-only by default; `--write` updates differing files; see [`ygg format` (Chinese)](../参考/命令.md#format)). Dotfiles and dot-directories are ignored.

### Author Notes

A **Project** root contains `世界书/` and `作者资料/`, plus optional `来源资料/` and `yggdrasill.yaml` (runtime parameters controlling per-turn character budgets outside the five layers). Author notes (`作者资料/`) sit outside `世界书/`, never enter context, and belong to no layer:

- `通读/`: Layer 0 reading coordinate ledgers, live glossary, and global ledgers (`init` creates `通读/分卷/`).
- `出处/`: Structured provenance for events and verbatim original lines. The checker validates referenced objects and flags original-line em-dashes as hints rather than errors.
- `暂存/`: Completed drafts awaiting conditions to move into `世界书/`, mirroring eventual layout and indexed in the staging manifest.
- `候选/`: Undecided drafts; `生成/`: tool outputs (do not hand-edit); `归档/`: retired content keeping relative layout.

See [Writing Rules](writing-style-rules.md#author-notes) for conventions. Optional `来源资料/` holds source texts for manual verification; engine code validates `作者资料/出处/` only and does not read `来源资料/`.

## Sample Walkthrough

The public-domain sample *Romance of the Three Kingdoms* (`examples/三国演义/`, Chapters 1–3) demonstrates all five layers, both library modes, and multiple field kinds across 37 character groups, 45 profiles, 150 events, 15 event arcs, and 80 entries (59 locations, 13 equipment, 8 factions). It uses a uniform calendar (`中平`, 3-digit years, 12 months, 30 days/month); variable-length months (such as `每月天数: [91, 91, 91, 92]`) are declared the same way under `设定/纪年.yaml`.

### Layout

```text
examples/三国演义/
├── 世界书/
│   ├── 角色/
│   │   ├── 刘备/
│   │   │   ├── 角色组.yaml
│   │   │   ├── 基本信息.txt
│   │   │   └── 档案/刘备·白身期/角色印象.txt  (plus 3 stage profiles)
│   │   └── 关羽/  张飞/  董卓/  吕布/  曹操/  ...
│   ├── 历史/
│   │   ├── 事件/桃园结义/事件.txt  (plus 149 events)
│   │   ├── 事件串/{榜文聚义.yaml, 回末救卓之变.yaml, ...}  (15 arcs)
│   │   ├── 开局选项.yaml
│   │   └── 开局方案/{榜前长叹.yaml, 温明园盛宴.yaml}
│   ├── 设定/
│   │   └── 纪年 等级 能力 事件分类 条目库 本局变量 剧情标记 角色分类 文本规范（.yaml）
│   ├── 地点/
│   │   └── 幽州/
│   │       ├── 幽州.txt
│   │       └── 涿县/
│   │           ├── 涿县.txt
│   │           └── 楼桑村.txt
│   ├── 装备/
│   │   └── 兵器/双股剑.txt  (plus armor, artifacts, mounts)
│   ├── 势力/
│   │   └── 朝廷/汉廷.txt  (plus volunteer militias, Yellow Turbans, etc.)
│   ├── 世界概况/{天下大势与朝纲.txt, 朝局与宫禁.txt}
│   └── 扮演准则/演义白话.txt
├── 作者资料/出处/{第001回.yaml, 第002回.yaml, 第003回.yaml}
├── 外观/{主题.yaml, 样式.css}
└── 卡面.yaml
```

The three fixed roots (`角色/`, `历史/`, `设定/`) are identical across all cards. `地点/`, `装备/`, and `势力/` are declared in `设定/条目库.yaml`: locations use hierarchical mode; equipment and factions use category mode (`分级: [类型]`). Cards may declare custom libraries (spells, ships, formations, etc.). Optional `外观/` sits outside `世界书/` so theme edits never alter the Worldbook hash.

### Five Layers on Abilities

`设定/等级.yaml` declares `勇力: [常人, 骁勇, 绝伦]`, and `设定/能力.yaml` declares it as a single-rank overall power dimension:

```yaml
维度:
  勇力:
    类型: 单值等级
    等级: 勇力
    综合实力: true
技能可用: []
```

Layer 3 profile initial abilities reference it (`刘备·白身期` sets `勇力: 骁勇`, inherited along prerequisite chains; `张角·太平道期` sets `勇力: 常人`). Cards declaring rank-map dimensions and skill libraries (e.g., `武艺.剑术`) validate keys and rank thresholds against the same Layer 2 declarations. Renaming a rank without migrating Layer 3 causes static checks to report every stale reference and skip sampling.

### Zhang Fei Threatens Dong Zhuo

The event `张飞怒欲杀卓` lives in a `.txt` file containing fields across multiple layers:

```yaml
事件ID: 张飞怒欲杀卓
事件概要: 张飞大怒，声言亲赴血战救卓反受无礼，若不杀之难消其气，便要提刀入帐来杀董卓。
主类型: 结交
标签:
  - 悬置
事件结果:
  - 史笔存照
  - 身份变化
  - 剧情条件变化
触发时间:
  最早: 中平001年05月15日
  最晚: 中平001年05月15日
地点:
  - 董卓军寨（未名）
确认策略: 自动确认
核心参与者:
  - 张飞
  - 董卓
  - 刘备
  - 关羽
门槛:
  事件确认:
    事件ID: 白身受辱
默认分支: 提刀悬置
分支:
  - 分支ID: 提刀悬置
    分支条件: 张飞怒气正炽，提刀便要入帐来杀董卓。
    分支结果: 刀未落，帐前之局悬而未决。
  - 分支ID: 提刀杀卓
    分支条件: 张飞怒不可按，提刀入帐杀董卓。
    分支结果: 董卓死于张飞刀下，帐前大乱。
    变化:
      - 路径: 世界.剧情标记.董卓之命
        操作: 设定
        值: 已死于张飞之手
      - 路径: 角色.董卓.职位.汉廷
        操作: 移除
      - 路径: 角色.董卓.身份
        操作: 新增
        值: 死于张飞刀下之将
```

`事件概要` and `分支结果` are Layer 4–5 text fields; `分支条件` is a Narrative Condition (also checked against *Three Kingdoms*' Layer 5 banned words like `史书`, `译文`, `回目`, `毛本`, `罗贯中`). `主类型`, `标签`, `事件结果`, `触发时间`, `地点`, `核心参与者`, and `分支ID` are Layer 3. `确认策略`, `默认分支`, and `变化` are machine fields stripped at assembly. As a candidate, the model sees event ID, title, summary, impact scope, public info, latest window, and eligible branches' IDs, conditions, and outcomes. Once confirmed, it sees event ID, title, summary, impact scope, actual time, chosen branch outcome, public info, and secret info.

With both `最早` and `最晚` set to `中平001年05月15日`, the window spans that single day. Opening at `中平001年04月02日` (`榜前长叹`) leaves it future/unsealed; opening at `中平006年06月13日` (`温明园盛宴`) seals it under the default branch `提刀悬置` at actual time `中平001年05月15日`.

### Locations

`设定/条目库.yaml` declares the hierarchical location library:

```yaml
地点:
  分法: 按上下级
  字段:
    类型:
      必填: true
      取值: [州郡, 城邑, 宫殿, 官署, 村落, 庄园, 山地, 战场, 道路, 军营, 陵墓]
    概况:
      必填: true
      形态: 文本
```

`地点/幽州/涿县/涿县.txt` matches its parent directory (`涿县`, child of `幽州`); `地点/幽州/涿县/楼桑村.txt` differs from its parent (`楼桑村`, child of `涿县`). When Current Location is `楼桑村`, the Location Chain is `楼桑村` → `涿县` → `幽州` (142 characters total, well inside the 1,500-character default library budget). A condition checking whether Liu Bei is inside `幽州` passes for either `楼桑村` or `涿县`.

### Numeric Session Variable Declaration

A generic affinity field illustrates numeric declarations under `设定/本局变量.yaml`:

```yaml
好感度: {映射: {键: {引用: 角色组}, 值: {数值: [-100, 100]}}}
```

Keys must be character group IDs; values clamp to integers `[-100, 100]` (Layer 3). At pack time, `{{可写字段}}` renders:

```text
角色.<角色组ID>.好感度.<角色组ID>：增加、减少；-100 至 100 的整数
```

A mutation `{路径: 角色.甲.好感度.乙, 操作: 增加, 值: 10}` must use a positive integer up to the single-step delta cap (default 100), with both `甲` and `乙` guaranteed enabled. At runtime, missing values start at `0` and clamp to `[-100, 100]`. Changing the declaration range updates generated rules, checker bounds, and runtime clamping together.
