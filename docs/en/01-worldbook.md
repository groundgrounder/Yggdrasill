# Worldbook

Yggdrasill is the specification and toolchain created for SillyTavern (hereafter "SillyTavern") Character Cards. When building a Character Card on Yggdrasill, authors write a **Worldbook**: a directory of YAML-syntax files holding the card's world content as well as the kinds and value domains declared by the card itself, with no executable code. Before roleplay, the Worldbook is combined with the Yggdrasill program bundle plus the card-front metadata required by SillyTavern—such as card name, avatar, and First Message—to produce a Character Card; this step is called **Packing**. Although the name Worldbook carries over from SillyTavern, its meaning differs: a SillyTavern Lorebook consists of entries triggered by keywords and injected into prompts, whereas a Yggdrasill Worldbook is an author-written source directory from which code selects what the model reads each turn, without keyword scanning. Worldbook content is divided by field into five layers, each with its own owner, authoring rules, and required checks. This chapter first explains how a Worldbook is read and written during authoring and roleplay—introducing the needed terminology along the way—then covers Layers, Declarations, and Directories in turn, and closes with a walkthrough using the sample *Romance of the Three Kingdoms*. Complete item-by-item lists of directories, files, IDs, declarations, and templates live in the [Worldbook Reference](reference/worldbook.md). Authoring conventions live in [Writing Rules](writing-style-rules.md).

## Runtime

This section first explains how a Worldbook is read and written during roleplay, then how packing and opening work beforehand, and finally how checking works while writing a card, so that every term is explained before it is used. A Worldbook has two kinds of readers. Yggdrasill's programs read every file. The **Narrative Model**—the language model that portrays the world and characters and advances the story—reads only the slice selected for it by code. The Narrative Model never reads the Worldbook directly and never mutates state directly: each turn, code assembles input for it, called **Context**. When Background State Update is enabled (the default), the Narrative Model writes only prose, and the adapter layer's background update call extracts state changes from that prose; when Background State Update is disabled, the Narrative Model writes commands directly at the end of its reply. Commands from both sources are validated by code before execution (see Chapter 6).

All state during roleplay—including time and location, relationships among characters, abilities and equipment, and events that have occurred—is collectively called **Session State** (`本局`), stored inside **Session Variables** (`本局变量`). Session State records character state by **Character Group** (`角色组`): a Character Group is the subject referenced by Session Variables, event participants, and relationships. One Character Group may have different **Variants** (`版本`), meaning different selectable characters for a session, with one selected at opening (see Chapter 2). Anything derivable from stored state—such as a character's currently active **Profile**, meaning the character's stable settings during a given era—is computed on read and never written back to Session State.

The basic unit that changes Session State is the **Event** (`事件`). Preset events are written in the Worldbook and specify the time span during which they may occur, called the **Trigger Window** (`触发时间`); their preconditions, called **Prerequisites** (`门槛`); the Character Groups without which they cannot hold, called **Core Participants** (`核心参与者`); and the various **Branches** (`分支`) they may follow. Prerequisites are evaluated by code to one of three results: true, false, or unknown. Each branch may also carry its own prerequisites governing whether that branch can be taken. The changes a branch writes to Session State are listed in a **Mutation Table** (`变化表`), where each change states its path, operation, and value—that is, which field to change, which operation to apply, and what value to write. The author designates a **Default Branch** (`默认分支`) for each event, which code prefers when selecting an outcome on the event's behalf. An event whose core participants are all in the session, whose trigger window is open, whose prerequisites evaluate to true, and which has at least one branch that can be taken becomes a **Candidate** (`候选`) eligible to be confirmed by narrative prose. Each event also declares a **Confirmation Policy** (`确认策略`): an event with confirmation policy auto-confirm (`自动确认`) is registered automatically by code once its trigger window has passed with its prerequisites satisfied and it remains unconfirmed; all other events are excluded once their trigger window has passed. Once an event is confirmed, Session State records the chosen branch, actual time, and **Actual Participants** (`实际参与者`)—the core participants plus any additional Character Groups listed when confirmed by prose—and writes that branch's mutations; the same event is written only once. Narrative prose may also produce events not pre-written in the Worldbook, which are registered as **Dynamic Events** (`动态事件`) from Background State Update results or from inline prose commands when Background State Update is disabled. Full event rules are covered in Chapter 3.

All writes to Session State go through **Commands** (`命令`), of which there are five standard kinds: confirm event (`确认事件`), dynamic event (`动态事件`), confirm initialization (`确认初始化`), write scene (`写场景`), and pending item (`待定项`); cards that enable the optional `settings/time-loop.yaml` additionally support two time-rewind commands, set checkpoint (`设立存档点`) and trigger rewind (`触发回溯`) (see Chapter 4). Commands may be converted from Background State Update results or come from legacy inline commands written by the Narrative Model when Background State Update is disabled. The first two confirm candidate events and register dynamic events, respectively. Initialization writes the initial abilities and initial equipment carried by a character's profile into Session State on first appearance, filling in the abilities and equipment the character already possessed before appearing in this session; depending on the Character Group's setting, it is either confirmed by command or completed automatically. Pending items record values the Narrative Model cannot yet determine, to be written once the story makes them clear. Current time, current location, whether a character is in the active scene (**Present**, `在场`), and where a character is located (**Character Location**, `所在`) are collectively called **Scene State** (`场景状态`), written directly by the write scene (`写场景`) command without registering an event. All persistent state outside Scene State is written by events. Two additional records are maintained exclusively by code and cannot be written by commands: **Ability Removal Record** (`能力移除记录`), recording ability fields that were removed so initialization will not restore them; and **Initialized Flag** (`已初始化`), recording whether a Character Group has completed initialization.

The part of the program that executes these reads and writes belongs to Yggdrasill's runtime library, called the **Core Engine** (`内核`). The Core Engine reads the card's declarations—the kinds and value domains written by the card under `settings/` (see "Declarations")—along with the rest of the Worldbook. It evaluates conditions, validates mutations, and includes both the **Protocol** (`协议`) and **Routing** (`路由`) that run during roleplay. The Protocol reads and writes Session State: on read it computes event states and each character's current abilities; on write it executes commands. It reads only Session State and the Worldbook, never calls a model, validates every command first, and if even one check fails, raises an error and writes nothing. Routing is a read-only per-turn calculation: it reads Session State through the Protocol, selects relevant profiles, events, and entries for the current scene, and assembles them into context. **Entries** (`条目`) are shared objects such as skills, equipment, and locations; a collection of entries of the same kind is called an **Entry Library** (`条目库`) (see "Entry Libraries").

**Packing** is performed by the **Adapter Layer** (`适配层`), the layer that connects a Yggdrasill card to a concrete host runtime such as SillyTavern. During packing, in addition to assembling the Character Card, the adapter generates **Protocol Text** (`协议文本`), the rules sent to the Narrative Model: variable update rules, general character constraints, and roleplay guidelines. Protocol text is generated from Yggdrasill's templates, whose placeholders are filled from the card's declarations and corresponding Worldbook content (see "Generation"). Two protocol text variants are generated—one with Background State Update enabled and one with it disabled: the former asks only for prose, while the latter keeps inline prose commands. Both are generated at pack time, and one is chosen each turn according to the active setting. During roleplay, the adapter calls routing every turn; by default it runs Background State Update and generates commands from the prose, and when Background State Update is disabled it parses inline commands from the prose—passing either to the Protocol for execution. The adapter also saves Session State and commands per floor and handles replay (see Chapter 6).

At opening, the player uses the **Opening Frontend** (`开局前端`)—the opening UI supplied by the adapter layer—to select a worldline (for multi-worldline cards), preset or free opening, opening time and location, player customization, First Message mode, and, expanded as needed, advanced character groups and history choices. The Protocol then performs **Timeline Sealing** (`封卷`): it writes these selections into Session State as **Opening Setup** (`开局设定`) and fills in the history that already occurred before opening based on event trigger windows and prerequisites. After sealing, Session State is written only via commands. The Opening Frontend has implemented and verified six categories of selections, preview, atomic sealing, and failure without writing a half-populated Session State; legacy save migration across major record-format versions is outside the scope of the current version. See Chapter 6 for preview, final sealing, and implementation status of each capability.

While writing a card, the author submits every change to the Worldbook to the **Checker** (`检查器`). Built on top of the Core Engine and sharing the exact same validation logic as the Protocol, the checker runs in two steps: first static checks verifying directories, declarations, entries, character groups, events, and wording without running the Protocol; and if zero errors are found, **Sampling** (`抽样`), which tests the Worldbook with the Protocol to confirm that it can seal across several opening times and opening configurations and that every Character Group matches at most one active profile. Check diagnostics have two levels: errors (must be fixed) and hints (left to the author's judgment).

## Layers

Fields read by code and text read by the model have different requirements: the former must use legal values and resolvable references, while the latter must follow prescribed phrasing and must not assert state on behalf of events. Worldbook fields are therefore classified into five layers according to the rules governing edits and the checks required: **Architecture**, **World Schema**, **Content**, **Universal Writing Rules**, and **Card-Specific Writing Rules**, called Layers 1 through 5 in order. A layer is an attribute of a field, not of a file: the same file often contains fields from several layers. Each file's field table in the reference docs marks the layer of every field in a "Layer" column; when an entire table belongs to one layer, the table states so beforehand. Classification depends on which layer's rules constrain editing the field and which checks must run afterward, not on who wrote its value. Across the five layers, Layers 1 and 4 are defined by Yggdrasill and identical for all cards. Layers 2 and 5 are declared by each card. Layer 3 is the card's concrete content. Working materials kept by the author for personal use belong to no layer (see "Author Notes").

### Layer 1: Architecture

Layer 1 is **Architecture**, the mechanics on which Yggdrasill runs. It defines which objects compose a Worldbook: character groups and profiles, events and branches, entry libraries and entries, and Session Variables. It defines how those objects evaluate: how profiles resolve to the currently active one, how prerequisites evaluate under three-valued logic, and what effective state an event is in. It also defines how state is written: Session State is written solely via commands after sealing, Scene State is written directly by write scene, all other persistent state is written by event mutations, and ability removal records and initialized flags are maintained exclusively by the Protocol. Layer 1 is specified by Yggdrasill and implemented in the Core Engine; it is identical across all cards and cannot be overridden by a card. Changing Layer 1 can only be done by revising the specification and running core and consistency tests.

### Layer 2: World Schema

Layer 2 is **World Schema**, the card's own kinds and value domains: calendar, meaning how time is written; which rank sequences exist and how each orders from lowest to highest; which dimensions divide character abilities; which types and tags classify events; which entry libraries exist and what fields each library has; which states Session State records for characters and the world and what values each takes; and which named world-scoped states—called **Plot Flags** (`剧情标记`)—exist and what values each takes. Layer 1 defines only abstract shapes: for example, an ability dimension may record one rank per category (rank map, `等级映射`), record a single rank (single rank, `单值等级`), or record a set of members (set, `集合`). Layer 2 declares which dimensions this card has, what categories each contains, and which rank sequences each uses. Layer 2 is declared by each card's author under `settings/`.

Layer 2 edits carry the widest impact. After renaming a rank or deleting a value, every place that uses it—such as a profile's initial ability, an event's mutation, or an entry's rank—becomes invalid. After changing Layer 2, a full check must be run, meaning static checks plus sampling over all content. Invalidated references must be migrated explicitly and must never be silently dropped.

### Layer 3: Content

Layer 3 is **Content**, the concrete instances read by code: under what conditions a character uses which profile, and what initial abilities and equipment they carry on first appearance; in what window an event occurs, what its prerequisites are, what branches it has, and what each branch writes; and an entry's identifier (ID), kind, rank, and parent-child relationships. Layer 3 is written by the author and may reference only kinds and value domains already declared in Layer 2; when a new kind is needed, Layer 2 must be edited first. A Layer 3 change affects only itself and places referencing it; after editing, reference resolution, structural checks, and sampling must be run.

Both Layers 2 and 3 are filled in by the author; the way to tell them apart is to ask whether deleting an item removes a *possibility* from the card or a *concrete thing*. Deleting an equipment category leaves items of that kind with nowhere to go so the world can no longer contain that kind of equipment—that is Layer 2. Deleting one specific piece of equipment leaves the world merely missing that one item—that is Layer 3. Growing content does not change its layer: cultivation systems and skill categories expand as content grows, yet each newly added category is a Layer 2 change even if added solely to write one new skill. Plot flags often come to mind only while writing an event, yet declaring the flag and its legal values belongs to Layer 2, whereas reading or writing that flag in an event belongs to Layer 3.

### Layer 4: Universal Writing Rules

Layer 4 is **Universal Writing Rules**, the writing rules shared by all cards. It constrains every **text field**—fields read by the model whose meaning code does not parse: prose uses direct in-world narration without implementation jargon such as "variable" or "ID"; prose never asserts mutable Session State because state is written solely by events and commands; fields follow their prescribed format, such as phrase lists, situation maps, and prohibition lists starting with `不`; and prose avoids em-dashes and a set of cliché phrasings. Layer 4 is defined by Yggdrasill and identical across all cards. Text fields constrained by Layer 4 are marked Layer 4 in field tables. After editing these fields, format and wording checks must be run. Although an event summary (`事件概要`) is written by the author, editing it is constrained solely by writing rules and undergoes only format and wording checks, so it belongs to Layer 4.

Opposed to text fields are **Machine Fields** (`机器字段`), fields read exclusively by code and stripped during context assembly—for example, prerequisites (`门槛`), confirmation policy (`确认策略`), default branch (`默认分支`), and mutation tables (`变化`). Not every field read by code is a machine field: Layer 3 entry fields such as type and rank enter context alongside the entry and are readable by the model. Event main types, tags, and locations are not stripped either, yet routing selects only specified fields when assembling events, so the model does not read them.

Among text fields, a class that determines under what circumstances an event or line applies is called **Narrative Conditions** (`条件文本`)—for example, narrative condition (`叙事条件`), branch condition (`分支条件`), and trigger situation (`触发情境`). Narrative Conditions are written under the writing rules and evaluated by the Narrative Model, dividing labor with prerequisites: prerequisites are evaluated by the Protocol, while requirements that cannot be evaluated during Timeline Sealing—such as requiring an event to happen in a specific scene or with certain people present—belong in Narrative Conditions. When modifying a Narrative Condition, besides running wording checks, the author must also verify that its applicability scope has not changed as a result.

### Layer 5: Card-Specific Writing Rules

Layer 5 is **Card-Specific Writing Rules**, a card's additions on top of Layer 4: narrative person, ratio of dialogue to description, banned source-work terms specific to this card, ID naming rules, and optional extra profile fields. Layer 5 is set by each card's author and may only tighten or supplement Layer 4, never relax it. The machine-checkable portion is declared in `settings/text-rules.yaml` and verified by the checker. Style requirements that cannot be machine-checked are written in Roleplay Guidelines (see "Text Containers") and followed by the Narrative Model. After modifying Layer 5, format and wording checks must be re-run on the text constrained by it.

## Declarations

All Layer 2 kinds and value domains, plus the machine-checkable portion of Layer 5, are declared by the card itself. Declarations are written inside the fixed root `settings/`, where a fixed root is a directory whose name and structure are defined by Layer 1 (see "Fixed Roots"). The Core Engine and checker read only declarations and never hardcode any card's kinds or value domains, allowing the same program to run cards of widely different genres.

### `settings/`

`settings/` contains only `.yaml` files and is read solely by tools. Declarations are divided by content into eleven files:

| File | What It Declares |
|---|---|
| `calendar.yaml` | How time is written |
| `ranks.yaml` | Each ordered rank sequence |
| `abilities.yaml` | Ability dimensions, their types, rank sequences or members used, and rules governing which skills a character can use |
| `event-types.yaml` | Main types, tags, event outcomes, and which fields back each outcome |
| `libraries.yaml` | Which entry libraries exist, plus each library's organization mode, hierarchy levels, and fields |
| `session-vars.yaml` | Named value lists plus Layer 2 fields recorded for characters and the world |
| `plot-flags.yaml` | Plot flags and their legal values |
| `character-types.yaml` | Character packs and categories |
| `text-rules.yaml` | Machine-checkable portion of Layer 5 |
| `time-loop.yaml` | Optional: time-rewind switch, rewind subjects, cross-loop retained fields, checkpoint policy, and private memory limits |
| `space.yaml` | Optional: length units, travel speeds, and terrain multipliers |

`calendar.yaml`, `event-types.yaml`, and `session-vars.yaml` are required; the remaining files are needed only when used—for example, having a skill library requires an ability declaration. Yggdrasill ships a set of **Default Declarations** (`默认声明`) under `defaults/settings/` (legacy `defaults/设定/`)—the default event classification list, plus recommended Session Variable fields such as relationships, affinity, identity, office, and knowledge—for new cards to copy into their own `settings/` and customize. Once copied, they become that card's own declarations. Ability and Session Variable declaration syntax are explained in Chapters 2 and 4 respectively; entry library declarations are covered under "Entry Libraries." The remaining files are described below.

`calendar.yaml` (calendar) declares prefix (`前缀`), year digits (`年位数`), months per year (`月数`), and days per month (`每月天数`); all four are required. Time is written as `{prefix}{Y}年` or `{prefix}{Y}年{MM}月{DD}日`; pre-era years add `前` before the year, written as `{prefix}前{Y}年` or `{prefix}前{Y}年{MM}月{DD}日` (all-zero years after `前`, such as `前000年`, are forbidden). Years are zero-padded to the declared digit count, and months and days are two digits each. Event dates are written to the year or to the day, never to the month alone. Every date represents an interval: a date written to the day denotes that single day, while a date written to the year denotes the whole year from the first day of the first month to the last day of the last month. Intervals are half-open, including the start and excluding the end: a day's end is the start of the next day, and a year's end is the start of the first day of the next year. When the first interval's end is no later than the second's start, the first is **before** (`早于`) the second. When the first interval's start is no earlier than the second's end, the first is **past** (`已过`) the second. Whether an event has arrived, has passed, or belongs before opening is judged by these two relations.

A **Rank Sequence** (`等级序列`) is a list of ranks ordered from lowest to highest, referenced as `等级.{name}`. A card may declare several rank sequences for different fields. Each value in the sequence is called a rank, and ranks compare by their position in the sequence.

`event-types.yaml` (event classification) declares legal values for three items: `main_types` (single-select primary object changed by an event; legacy `主类型`), `tags` (multi-select form or theme; legacy `标签`), and `outcomes` (multi-select long-term results written across branches; legacy `事件结果`). These three are used solely for indexing and author review and do not participate in prerequisite evaluation. Each outcome also declares backing Session Variable fields, enabling bidirectional checker hints. `profile_transition` (`档案切期`) is a reserved backing name indicating a branch is referenced by a profile's activation condition. `world_event` (`世界事件`) declares which main type represents world events that happen on schedule and write only world-level changes (see Chapter 3).

`plot-flags.yaml` (plot flags) lists all legal values for each flag; the first value is the opening value written during Timeline Sealing. Prerequisites compare flags by equality (`eq`) or inequality (`neq`), and event mutations write new values with `set` (`设定`).

`character-types.yaml` (character classification) declares two flat lists: `packs` (`角色包`) and `categories` (`分类`). Each Character Group belongs to one pack and one category, used solely to list selectable characters at opening rather than acting as a whole-pack toggle.

`text-rules.yaml` (writing rules declaration) declares the machine-checkable portion of Layer 5: `banned_words` (`禁用词`), `id_rules` (`ID命名`), `extra_profile_fields` (`档案追加字段`), and tightened `length_budgets` (`长度预算`). Length budgets are advisory thresholds for Worldbook prose length counted in non-whitespace characters; exceeding a threshold emits a hint only, never an error. Layer 5 may only tighten them.

`time-loop.yaml` (time rewind) is an optional declaration enabling a work-agnostic, general time-rewind and checkpoint mechanism. When absent or declaring `enabled: false` (`启用: false`), the Core Engine, routing, and protocol text are unaffected. When declaring `enabled: true`: `subjects` (`回溯主体`) is required (a single ID or deduplicated list where each item is a Character Group ID or `player`/`玩家`); `retained_fields` (`跨周目保留字段`, optional, defaulting to empty) declares a whitelist of fields inherited from failed loops and modifiable via `retained_changes` (supporting `world.plot_flags.<flagID>`, declared Layer 2 world field paths, and `character.<target>.<fieldPath>`, where `<target>` may be a concrete Character Group ID, `player`, or `<subject>`/`<主体>`; the five skeleton fields `present`, `location`, `initialized`, `ability_removal_records`, and `life_state` are strictly forbidden); `checkpoint_strategy` (`存档点策略`) accepts `monotonic` (`单向不可逆前移`, default) or `free_anchor` (`自由锚定`); and `private_memory_limit` (`私密记忆上限`) accepts a map `{count, chars}` (legacy `{条数, 字符}`) of positive integers (default 8 entries / 2,400 characters). The checker validates every declaration rule and cross-directory reference, reporting any error under `设定.时间回溯`; `ygg format` normalizes key order idempotently.

### Fields

Entry libraries and Session Variables both declare fields using the same syntax. Every field declares exactly one kind (legacy Chinese aliases shown in parentheses):

| Kind | Meaning |
|---|---|
| `shape` (`形态`) | Text field; writing formats are listed below |
| `values` (`取值`) | Value must lie inside a declared value domain (legal range) |
| `ref` (`引用`) | Value must be a resolvable entry ID, `character_group`, or `event` ID |
| `subfields` (`子字段`) | Composed of fixed sub-keys, each declared with the same syntax |
| `map` (`映射`) | Dictionary with arbitrary keys and uniform structure (`key` / `value`) |
| `number` (`数值`) | Bounded integer clamped on overflow (Session Variables only) |
| `set` (`集合`) | Unordered, deduplicated members added or removed item by item (Session Variables only) |

`values` and `ref` may add `list` (`列表`) to indicate a group of values. Entry library fields may add `applies_to` (`适用类型`) to restrict which entry types may carry the field.

**Text Shape** (`shape` / `形态`) defines five forms: `text` (`文本`), `text_list` (`文本列表`), `phrase_list` (`短语列表`), `situation_list` (`情境列表`), and `ban_list` (`禁区列表`, accepting Chinese `不` prefix or English negative prefixes such as `never` / `do not` / `don't` / `must not` / `cannot`).

A **Value Domain** (`values` / `值域`) may be an inline list of values, `ranks.{name}` (`等级.{name}`), `abilities.{dimension}` (`能力.{dimension}`), `calendar` (`纪年`), or `vocab.{name}` (`词表.{name}`). A vocabulary is declared under `vocab` in `settings/session-vars.yaml`, with its first value as the default. `vocab.equipment_state` (`词表.装备状态`) must be declared because Layer 1 equipment records reference it.

The declaration kind also determines the field's layer. Fields using `values`, `ref`, or `number` belong to Layer 3; the checker verifies every value is inside its domain and every reference resolves. Fields using `shape` are text fields constrained by Layers 4 and 5. `subfields`, `map`, and `set` inherit their layer from their members. Declaring a field in Layer 2 therefore also specifies how the checker treats its values.

### Generation

The model also needs to know the kinds and value domains declared by the card. Each Layer 2 kind and value domain is declared once under `settings/`, and lists the model needs to know—such as rank ordering, legal relationship values, and which fields dynamic events may write—are generated from declarations at pack time. Neither Worldbook prose nor protocol text repeats them by hand, and author working notes do not copy them either.

Generation runs through **Templates** (`模板`). Under `templates/` in the Yggdrasill repository sit three protocol text templates: variable update rules, general character constraints, and roleplay guidelines; they belong to Layer 1 and are identical across all cards. **Placeholders** (`占位符`) in templates are written `{{name}}` and come in only five forms, each with a distinct source. Calendar format, single-step numeric delta cap (the maximum amount a numeric field may increase or decrease in one step), and writable fields are generated from declarations. Writable fields list every field a dynamic event may write—each line giving path, operation, and value range—generated from plot flag, Session Variable, and ability declarations. The location list is generated from entries in the location library, listing all locations with their parent-child hierarchy and types. The card's roleplay guideline text is taken verbatim from `roleplay-rules/`. Any other placeholder appearing in a template raises an error. When a Worldbook enables time rewind in `settings/time-loop.yaml`, protocol text generation conditionally appends a Time Rewind subsection at the end (listing `设立存档点` and `触发回溯` command formats, the card's policy, the cross-loop retained-field list, and failed-loop memory isolation rules); when not enabled, the output is byte-identical.

One single declaration therefore drives three places at once: the rule text generated at pack time, the checker's validation scope, and the basis on which the Protocol clamps numbers and compares ranks during roleplay. Change one declaration and all three update together without manual synchronization.

## Directories

Declarations themselves are files inside the Worldbook. Under the Worldbook root sit only three kinds of directories: fixed roots, text containers, and entry libraries. Author working materials live outside the Worldbook (see "Author Notes").

### Fixed Roots

**Fixed Roots** (`固定根`) are the three directories whose names and structures are defined by Layer 1: `characters/` (characters), `history/` (history), and `settings/` (declarations). They are identical across all cards so tools know where to find Character Groups, events, and declarations. Under `characters/`, each Character Group has its own directory holding `group.yaml` and stage profiles. Under `history/`, there are events, event arcs, optional worldlines, opening options, and opening plans: an **Event Arc** (`事件串`) is a named sequence with a start and an ending composed of several events; **Worldlines** (`世界线`) express parallel timelines active across the whole timeline; and **Opening Options** (`开局选项`) are pre-start event branches that may be overridden at opening. Under `settings/` live all declarations.

### Text Containers

**Text Containers** (`文本容器`) are two directories with fixed names holding only model-facing prose: `overview/` (World Overview) and `roleplay-rules/` (Roleplay Guidelines). `overview/` holds world content that spans entry libraries and stays true across the entire playable era—such as power dynamics, calendars, and ancient history—split into topic files that enter context in filename order. Multi-worldline cards may also place worldline-specific `.txt` files under `overview/worldlines/{worldlineID}/`, appended after the shared overview in filename codepoint order only when that worldline is selected. `roleplay-rules/` holds the portion of Layer 5 that cannot be machine-checked: narrative person, dialogue ratio, style preferences, and card-specific write constraints. Roleplay rules derived from Layer 1 are not written here; they are generated from templates. The verbatim body of the card's roleplay guidelines is inserted at the end of the roleplay-guidelines template via its placeholder.

### Entry Libraries

An **Entry Library** (`条目库`) is a collection of shared entries of one kind, such as skills, equipment, locations, or factions. Which libraries a card has, how each organizes subdirectories, and what fields each has are all declared in Layer 2 under `settings/libraries.yaml`; the specification pre-sets none of them. All entry libraries sit flat directly under the Worldbook root, never grouped inside wrapper directories such as "combat" or "economy." Cross-library patterns—such as the world's overall balance of power—belong in World Overview. Each library forms its own ID namespace: IDs are unique within a library, and references elsewhere resolve against the specific library.

An **Entry** (`条目`) is a concrete instance inside an entry library, one `.txt` file per entry whose filename equals its ID. Its ID field is named `{library}ID`. `名称` (display name) is optional and defaults to the ID when omitted. All other fields must be declared in the library's declaration; any undeclared key raises an error. All fields of an entry after stripping machine fields constitute the **Entry Body** (`条目正文`), which is what context emits when expanding the entry.

Subdirectories inside a library use one of two **Organization Modes** (`分法`):

- **By category (`按种类`)**: Each level of directory name equals the value of one field on the entry; which fields correspond in order is specified by `分级` (hierarchy levels) in the declaration. The checker verifies that each entry's directory path matches its field values.
- **Hierarchical (`按上下级`)**: Directories *are* instances, and directory nesting *is* the parent-child relationship to arbitrary depth. When a file shares the name of its containing directory, it is the entry representing that directory's instance, and its parent is the instance represented by the enclosing directory above. When it has a different name, its parent is the instance represented by its containing directory. Instances directly under the library root have no parent. A hierarchical library may declare `上级类型` (allowed parents) specifying which types each type may sit under, and the checker verifies every pairing. A library declaring `上级类型` must have a field named `类型`.

The library root and each category directory (in category mode) may contain a same-named **Library Notes File** (`说明文件`, `.txt`) holding world content unique to that library or category. Notes files are constrained by Layers 4 and 5 and additionally forbid a set of system-perspective phrases. Omit the notes file when there is nothing unique to write, and do not repeat kinds or value domains declared in Layer 2. In hierarchical libraries, a file sharing a subdirectory's name is that instance's own entry, so only the file sharing the library root's name is a notes file. When routing expands an entry, a category-mode library attaches the root notes plus the notes of each containing category directory; a hierarchical library attaches only the root notes. Fixed roots do not hold notes files.

Locations support four optional built-in machine fields: `coords` (`坐标`) gives the offset relative to the direct parent (east, north, and up positive); `isolated_space` (`独立空间`) lets a location and its descendants share a new local origin; `channels` (`通道`) connects passable locations (`target`, `terrain`, `bidirectional`, `mode`); and `basemap` (`底图`, `{file, bounds}`) assigns an image and coverage bounds for child locations, with the root world base map placed in `locations/locations.txt` (legacy `地点/地点.txt`). Pure numeric coordinates work standalone; length units (`base_unit`, `unit_conversions`, `time_unit`, `travel_rates`, `default_mode`, `terrain_factors`) and travel times depend on [Spatial Declarations](reference/worldbook.md#space).

Three libraries—skills (`技能`), equipment (`装备`), and locations (`地点`)—are read directly by the Protocol, with their names and certain fields defined by Layer 1: the skill library lets the Protocol compute a character's available skills; Session State records held equipment by equipment ID; and the location library supplies location parent-child relationships. Equipment entries also support an optional Layer 1 built-in boolean field `唯一` (default `false`) marking a one-of-a-kind artifact; the entry itself still does not record an original owner or current ownership state, while the Protocol enforces session-wide exclusive ownership from it (see Chapters 2 and 4). The location library is always organized hierarchically. **Current Location** (`当前地点`) consists of a landmark (`地标`) and a scene (`场景`), where the landmark is a location in the location library. The Protocol uses parent-child relationships to decide whether one location lies beneath another; Routing uses this to derive the **Location Chain** (`地点链`)—the current landmark and each enclosing ancestor location—so entries on the Location Chain, along with confirmed events and candidates occurring at those locations, enter context. Cards that do not use these three libraries may omit them.

### Files

Every file in a Worldbook uses YAML syntax; the file extension indicates only the reader, not the syntax. `.txt` files are read by the model, with text fields entering context after machine fields are stripped. `.yaml` files are tool data, where only specified fields enter context or display to players: display names (`显示名`, the name used in context) and aliases (`别名`, the names used to detect mentions of a character) on Character Groups and variants; variant summaries (`简介`); event arc overviews; worldline overviews; opening option questions (optional) and option labels; and opening plan overviews. All other fields are read solely by tools. Wording checks scan text fields in `.txt` files plus those specified fields in `.yaml` files.

An **ID** is an object's identifier. For Character Groups, profiles, preset events, event arcs, worldlines, opening plans, and entries, the ID is also the filename or directory name, so `.yaml` files do not repeat their own ID. Event and entry `.txt` files retain their ID field because Background State Update results (or inline prose commands when Background State Update is disabled) echo it verbatim; the checker verifies that it matches the filename or directory name. Basic info and Character Voice & Persona files omit profile ID because the directory name supplies it. ID rules span three layers. Layer 1 enforces character safety: non-empty, no leading or trailing whitespace, no `.`, `/`, or `\`, and no reserved words (`玩家`, `__proto__`, `constructor`, `prototype`; full list in the [Worldbook Reference](reference/worldbook.md)). Because mutation-table paths split on dots, an ID containing a dot would make paths unparseable. Layer 4 asks that IDs be meaningful in-world phrases rather than coded identifiers (among IDs using only ASCII letters, digits, `_`, or `-`, those containing `_` or digits, hyphens outside title-cased compound proper-name form such as `Saint-Denis`, lower camelCase, three-or-more-segment spaceless PascalCase, or all-uppercase codes of 2+ characters emit a hint), hinting above 12 characters when containing no Latin letters and above 36 characters when containing Latin letters. Layer 5 reports errors according to the naming rules declared in `settings/text-rules.yaml`.

Display names are the readable labels for objects. Entries call it `名称` and events call it `事件标题`; both default to the ID when omitted. Character Groups and variants call it `显示名`; the display name entering context resolves in order: selected variant's `显示名`, then Character Group's `显示名`, then Character Group ID.

Every source file writes only the fields listed in its field table. `.txt` files carry structural fields read by code plus text fields read by the model—for example, events carry event ID, trigger window, prerequisites, branches, and event summary; entries carry `{library}ID`, name, and fields declared by the library; and profile basic info carries identity and appearance, mergeable from a group-level baseline plus optional stage delta. Every stage profile has its own Character Voice & Persona file recording behavioral patterns for that era. `.yaml` files carry declarations, or tool data such as Character Groups, event arcs, opening options, and opening plans. Keys outside the field table or declaration trigger checker errors. World Overview, Roleplay Guidelines, and library notes files contain prose under author-chosen keys, likewise subject to wording checks. Wrapper tags around each context section—such as `<在场角色>`—are added uniformly during rendering (writing assembled context out as text). Standalone wrapper tags appearing on their own line inside source files trigger checker errors. Lists such as which Character Groups or events exist are called **Indices** (`索引`), derived by tools reading directories rather than hand-maintained. YAML formatting style—such as block vs flow lists, indentation, and quoting—belongs to no layer and is normalized with key ordering by `ygg format`. By default it only checks and lists differing files; it writes files only with explicit `--write`. The checker never errors on formatting style. See [`ygg format`](reference/cli.md#format). Files and directories starting with `.` are not read.

### Author Notes

A **Project** is a card's working directory, containing `worldbook/` and `author/`, plus optional `reference/` and `yggdrasill.yaml`. Only the Worldbook and the **Runtime Parameters** (`运行参数`) in `yggdrasill.yaml`—controlling context size, such as per-section item counts and character limits called **Budgets** (`预算`)—participate in runtime execution. Everything else required by a Character Card (such as card-front metadata) is defined by the adapter layer. **Author Notes** (`作者资料`) are working materials kept by the author for personal use, placed outside the Worldbook under `author/`; they never enter context, never participate in execution, and belong to no layer.

Yggdrasill defines only the parts of Author Notes read or written by tools. `reading/` stores Layer 0 reading-pass coordinate ledgers, live glossaries, and global ledgers (`init` pre-creates `通读/分卷/`). `sources/` holds structured provenance records of two kinds: event-level records documenting event sources, and quote records documenting the source of each verbatim source-work line included in events. The checker verifies that referenced events and quotes exist and uses quote records to identify which lines in events come verbatim from the source work; em-dashes in those lines are kept as written and emit hints only. `staging/` mirrors the relative layout inside `worldbook/` to hold finished drafts awaiting conditions to move into the Worldbook, recording each item's target location, structure, and conditions in a manifest. `candidates/` holds undecided drafts, `generated/` holds tool outputs (not hand-edited), and `archive/` holds retired content keeping its relative layout inside `worldbook/`. For the full directory table see [Writing Rules (Author Notes)](writing-style-rules.md#author-notes); all other author materials—such as verification logs and creative plans—use project-defined formats and locations, recording only design rationale, progress, and todos without copying declarations or specification rules.

`reference/` is an optional directory of source materials for authors to verify original texts manually. Code validates only records and referenced objects under `author/sources/`; it neither reads nor verifies the contents of `reference/`.

## Sample Walkthrough

The primary English sample *The Rise of Camelot* (`examples/camelot/`) is a 100% English-schema, zero-CJK Worldbook with 21 Character Groups, 32 profiles, 56 events, 10 event arcs, and 52 entries across 4 entry libraries (23 locations, 7 equipment, 10 factions, 12 skills), ISO dates (`AD498-01-01`), 3 SVG maps (`Britain.svg`, `Logres.svg`, `London.svg`), and an appearance theme. The Chinese public-domain sample *Romance of the Three Kingdoms* (`examples/three-kingdoms/`) illustrates how these rules apply to a Chinese literary work (preserving `format: cjk` traditional era dates, Chinese literary prose, Chinese entity IDs, and Chinese custom fields), supplemented with neutral generic examples for a few syntax features unused by the main sample. Built from the public-domain Wikisource text of Chapters 1–3 of *Romance of the Three Kingdoms*, it contains 37 Character Groups, 45 profiles, 150 events, 15 event arcs, and 80 entries across 3 entry libraries (59 locations, 13 equipment, 8 factions), exercising both organization modes, multiple field kinds, and all five layers. It uses a uniform calendar: `中平` with 3-digit years, 12 months per year, and 30 days per month. A card with uneven month lengths (such as a four-season calendar `days_per_month: [91, 91, 91, 92]`, legacy Chinese `每月天数`) lists each month's days the same way in `settings/calendar.yaml`.

### Layout

The *Romance of the Three Kingdoms* project directory looks like this (listing only a sample of repeated file kinds):

```text
examples/three-kingdoms/
├── worldbook/
│   ├── characters/
│   │   ├── 刘备/
│   │   │   ├── group.yaml
│   │   │   ├── basic-info.txt
│   │   │   └── profiles/刘备·白身期/persona.txt  (plus 3 other stage profiles)
│   │   └── 关羽/  张飞/  董卓/  吕布/  曹操/  ...
│   ├── history/
│   │   ├── events/桃园结义/event.txt  (plus 149 other events)
│   │   ├── arcs/{榜文聚义.yaml, 回末救卓之变.yaml, ...}  (15 arcs total)
│   │   ├── opening-options.yaml
│   │   └── opening-plans/{榜前长叹.yaml, 温明园盛宴.yaml}
│   ├── settings/
│   │   └── calendar  ranks  abilities  event-types  libraries  session-vars  plot-flags  character-types  text-rules  time-loop  space (.yaml)
│   ├── locations/
│   │   └── 幽州/
│   │       ├── 幽州.txt
│   │       └── 涿县/
│   │           ├── 涿县.txt
│   │           └── 楼桑村.txt
│   ├── equipment/
│   │   └── 兵器/双股剑.txt  (plus armor, artifacts, mounts, etc.)
│   ├── 势力/
│   │   └── 朝廷/汉廷.txt  (plus volunteer militias, Yellow Turbans, relatives, eunuchs, warlords, etc.)
│   ├── overview/{天下大势与朝纲.txt, 朝局与宫禁.txt}
│   └── roleplay-rules/演义白话.txt
├── author/sources/{第001回.yaml, 第002回.yaml, 第003回.yaml}
├── appearance/{theme.yaml, theme.css}
└── card.yaml
```

The three fixed roots (`characters/`, `history/`, `settings/`) are identical across all cards (legacy Chinese layout uses `角色/`, `历史/`, and `设定/{纪年,等级,能力,事件分类,条目库,本局变量,剧情标记,角色分类,文本规范,时间回溯,空间}.yaml` without mixing English and Chinese paths). The three entry libraries (`locations/`, `equipment/`, `势力/`) are declared by *Romance of the Three Kingdoms* in `settings/libraries.yaml`: locations use hierarchical mode, while equipment and factions use category mode (`levels: [type]`, legacy Chinese `分级: [类型]`). Beyond locations, equipment, factions, and skills, cards may define custom entry libraries as needed—such as spells, ships, or formations. There are two World Overview files and one Roleplay Guidelines file. Author notes sit outside the Worldbook, storing provenance records by chapter; the optional `appearance/` directory likewise sits outside the Worldbook, holding card-specific declarative themes (excluded from the Worldbook hash).

### Five Layers on Abilities

`勇力` (combat prowess) is one ability dimension in *Romance of the Three Kingdoms*, illustrating how a Layer 2 declaration runs through Layers 3 through 5. `settings/ranks.yaml` declares the rank sequence `勇力: [常人, 骁勇, 绝伦]`, and `settings/abilities.yaml` declares it as a single-rank overall-power dimension:

```yaml
# Canonical English schema (legacy Chinese keys remain compatible)
dimensions:
  勇力:
    type: single_rank
    rank: 勇力
    overall_power: true
skill_rules: []
```

Layer 3 profile initial abilities and event mutations reference this declaration—for example, `刘备` in `白身期` writes `勇力: 骁勇` (inherited by later stages along the prerequisite chain), and `张角·太平道期` writes `勇力: 常人`. If another card declares a rank-map ability dimension and a skill library (for example, declaring a `武艺` dimension with keys such as `剑术` and `骑射`, and requiring in `skill_rules` [`技能可用`] that a skill needs `武艺.剑术` at a specified rank), the checker validates both key names and rank domains against the same Layer 2 declaration.

When a Layer 2 declaration changes, every Layer 3 reference not migrated in sync breaks: for instance, renaming one rank in a rank sequence and running a full check on a temporary copy lists every profile, entry, and event mutation still naming the old rank. Changing the declaration alone without explicit migration causes static checks to error and prevents sampling from running.

### Zhang Fei Threatens Dong Zhuo

The file for the event `张飞怒欲杀卓` is a `.txt` file, part of which the model reads:

```yaml
event_id: 张飞怒欲杀卓
summary: 张飞大怒，声言亲赴血战救卓反受无礼，若不杀之难消其气，便要提刀入帐来杀董卓。
main_type: 结交
tags:
  - 悬置
outcomes:
  - 史笔存照
  - 身份变化
  - 剧情条件变化
trigger_time:
  earliest: 中平001年05月15日
  latest: 中平001年05月15日
location:
  - 董卓军寨（未名）
confirmation_policy: auto
core_participants:
  - 张飞
  - 董卓
  - 刘备
  - 关羽
prerequisites:
  event_confirmed:
    event_id: 白身受辱
default_branch: 提刀悬置
branches:
  - branch_id: 提刀悬置
    branch_conditions: 张飞怒气正炽，提刀便要入帐来杀董卓。
    branch_outcomes: 刀未落，帐前之局悬而未决。
  - branch_id: 提刀杀卓
    branch_conditions: 张飞怒不可按，提刀入帐杀董卓。
    branch_outcomes: 董卓死于张飞刀下，帐前大乱。
    changes:
      - path: world.plot_flags.董卓之命
        op: set
        value: 已死于张飞之手
      - path: character.董卓.职位.汉廷
        op: remove
      - path: character.董卓.身份
        op: add
        value: 死于张飞刀下之将
```

Fields from several layers coexist inside the same file. `summary` (`事件概要`) and `branch_outcomes` (`分支结果`) are text fields, and `branch_conditions` (`分支条件`) is a Narrative Condition; all are constrained by Layers 4 and 5: the checker scans them for banned words, em-dashes, and cliché phrasing, and *Romance of the Three Kingdoms* adds Layer 5 banned words in `settings/text-rules.yaml` (such as `史书`, `译文`, `回目`, `毛本`, and `罗贯中`). `main_type` (`主类型`), `tags` (`标签`), `outcomes` (`事件结果`), `trigger_time` (`触发时间`), `location` (`地点`), `core_participants` (`核心参与者`), and `branch_id` (`分支ID`) belong to Layer 3: the trigger window must match the `中平` calendar format, the location `董卓军寨（未名）` must exist in the location library, and main type, tags, and event outcomes must exist in the event classification declaration. Every mutation's path, operation, and value must conform to Layer 2: `董卓之命` is a plot flag declared in `settings/plot-flags.yaml`, `职位` and `身份` are character fields declared in `settings/session-vars.yaml`, and `已死于张飞之手` is in `董卓之命`'s legal value list. `confirmation_policy` (`确认策略`), `default_branch` (`默认分支`), and `changes` (`变化`) are machine fields stripped during assembly. What the model reads are the specific fields routing picks for events: as a candidate, event ID, title, summary, impact scope, public information, latest trigger window, and the ID, branch condition, and branch result of each branch whose prerequisites hold; after confirmation, event ID, title, summary, impact scope, actual time, the taken branch's result, public information, and secret information. Although `main_type`, `tags`, and `location` are not stripped, the model does not read them.

Because both earliest and latest trigger times are `中平001年05月15日`, the event's trigger window is that single day. Opening at `中平001年04月02日` (opening plan `榜前长叹`), this window is not before the opening time, so the event does not belong before opening and sealing does not add it. Opening at `中平006年06月13日` (opening plan `温明园盛宴`), this window is before the opening time, so sealing fills it in under the default branch `提刀悬置`, recording it as confirmed on branch `提刀悬置` at actual time `中平001年05月15日`.

### Locations

A hierarchical location library is declared in `settings/libraries.yaml` using `organization: hierarchy` and `fields` (legacy Chinese `分法: 按上下级`, `字段`, `必填`, `取值`, `形态`):

```yaml
locations:
  organization: hierarchy
  fields:
    type:
      required: true
      values: [province, city, palace, office, village, manor, mountain, battlefield, road, camp, tomb]
    summary:
      required: true
      shape: text
```

`locations/youzhou/zhuoxian/zhuoxian.txt` (legacy Chinese example: `地点/幽州/涿县/涿县.txt`) shares the name of its containing directory, so it is the entry for `zhuoxian`, whose parent is `youzhou`. `locations/youzhou/zhuoxian/lousang-village.txt` differs from its containing directory's name, so its parent is `zhuoxian`. If a card additionally declares `allowed_parents` (`上级类型`), the checker also validates parent-child pairings.

After the Narrative Model writes Current Location as `lousang-village`, routing produces the Location Chain `lousang-village`, `zhuoxian`, `youzhou`. The condition "Liu Bei's location belongs to `youzhou`" holds whether Liu Bei is in `lousang-village` or `zhuoxian`, because both lie beneath `youzhou`.

### Numeric Session Variable Declaration

Numeric Session Variable syntax in `settings/session-vars.yaml` uses `map`, `key`, `ref`, `value`, and `number` (legacy Chinese keys: `映射`, `键`, `引用`, `值`, `数值`):

```yaml
affinity:
  map:
    key: {ref: character_group}
    value: {number: [-100, 100]}
```

That declaration establishes that `affinity` is tracked per Character Group with values clamped to `[-100, 100]`. A branch mutation writes `{path: character.alice.affinity.bob, op: increase, value: 10}` (legacy Chinese `{路径, 操作: 增加, 值: 10}`), validated against `max_step_delta` (default `100`).
