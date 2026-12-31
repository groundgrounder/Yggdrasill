# Glossary

This glossary defines the shared terminology used across Yggdrasill documentation. Entries are organized into nine domain groups, moving from foundational concepts to derived ones. Each entry provides a definition and notes the specification chapter or guide where it is covered, with clarifications where meanings differ from SillyTavern or neighboring terms. Field names and enum values are folded into their owning entries. Card-specific fields declared in Layer 2 are omitted except as illustrative references to the public-domain sample *Romance of the Three Kingdoms*. The closing table summarizes unified wording across docs, UI, and underlying disk contracts.

## Runtime

**SillyTavern** (酒馆): An open-source LLM roleplay frontend and the optional compatibility target for exported Yggdrasill cards. SillyTavern uses Character Cards to carry descriptions, opening messages, and embedded Lorebooks, extended with regexes and scripts. Yggdrasill cards connect to SillyTavern through the adapter layer (see Chapter 6).

**Character Card** (角色卡): A PNG or JSON file imported into SillyTavern carrying a character description, First Message, and optional embedded Lorebook, regexes, and scripts. A card built from Yggdrasill is packed by the adapter into three parts: the author's Worldbook; the Yggdrasill program bundle (core engine, adapter script, and local regexes); and Card Manifest metadata such as title, avatar, First Message, and default opening. Input, output, and versioning rules for all three parts are defined by the adapter (see Chapter 6).

**Card** (卡): Shorthand for a Character Card built on Yggdrasill. "This card" contrasts card-specific declarations with rules shared by all cards (see Chapter 1).

**Yggdrasill** (世界树): The Worldbook specification and toolchain, comprising the specification docs, deterministic core engine, static checker, `ygg` CLI, protocol text templates, author tools, and official skills. The specification lives under `docs/` (Chapters 1–6, references, writing rules, author guide, and glossary), while `README.md` serves as the index.

*Distinction*: "Yggdrasill" refers to the full specification, engine, and workbench project, not a single UI view. The Event Tree is the graph of all events inside a Worldbook, not part of the Yggdrasill toolchain itself.

**Project** (项目 / 作品): A work's root directory containing `worldbook/`, `author/`, and optional `reference/` and `yggdrasill.yaml`. Only the Worldbook and runtime parameters participate in engine execution. Other assets required for Character Cards (such as the Card Manifest) are governed by the adapter (see Chapters 1 and 6).

**Worldbook** (世界书): The author-written source directory `worldbook/` inside a project, holding world content and declarations without executable code. Its root contains three directory kinds: fixed roots, entry libraries, and text containers (see Chapter 1).

*Distinction*: In SillyTavern, a Lorebook is a set of keyword-triggered entries injected into prompts. Yggdrasill uses **Worldbook** for its structured source directory; what the model sees each turn is decided by deterministic Context Routing, not keyword scanning.

**Author** (作者): The creator building a Worldbook or project. Authors declare Layers 2 and 5 and write Layer 3 content plus prose constrained by Layers 4 and 5. Layers 1 and 4 are fixed by Yggdrasill and cannot be overridden (see Chapter 1).

**Narrative Model** (叙事模型): The language model that portrays the world and characters and advances prose. It never reads the Worldbook directly; it sees only the context assembled by routing each turn and cannot mutate Session State directly. When Background State Update is enabled (the default), it writes only prose and a separate Background Model produces state updates; when disabled, it appends `<命令>` tags after the reply (see Chapters 4–6).

**Player** (玩家): The person interacting with the Narrative Model, configured via player mode. `玩家` is also a reserved word and may not be used as any ID (see Chapter 1).

**Core Engine** (内核): The runtime library under `core/`. It parses declarations and Worldbooks, evaluates conditions, validates mutations, and implements both the protocol and routing. The checker builds directly on top of the core engine so validation matches runtime behavior (see Chapter 4).

**Checker** (检查器): The program invoked via `ygg check`. It runs static checks first, and if zero errors occur, runs sampling checks. Diagnostics are split into errors (must fix) and warnings/hints (for author judgment) (see Chapter 4).

**`ygg`**: The CLI tool exposing 17 subcommands: `check`, `trace`, `if`, `preview`, `context`, `tree`, `status`, `init`, `pack`, `unpack`, `format`, `migrate`, `play`, `novel`, `norms`, `map`, and `mcp`. See the [CLI Reference](reference/cli.md) and [Writing Directory Reference](reference/novel.md).

**Writing Directory (`novel/`)** (写作目录): The plain-text writing directory sibling to `worldbook/` under `<project>/novel/`, containing optional `book.yaml`, `chapters/` (Initial Storyline volumes, chapters, and scenes), `branches/<branch-id>/` (branch storylines with `branch.yaml`), and optional `notes/` (notes). Natural numeric filesystem order defines the default chapter order. Neither `ygg check` nor `ygg pack` reads this directory (see the [Writing Directory Reference](reference/novel.md)).

**Author Tools** (作者工具): Tools used to inspect, analyze, format, write, and review Worldbooks without participating in runtime execution: the 17 `ygg` CLI subcommands, the official skills in [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills), and the cross-platform Yggdrasill client (`client/`). Note that `ygg tree` computes static line statistics only; verbatim accuracy of canonical quotes against source texts is verified manually by the author (see Chapters 1 and 3).

**Skill** (技能): Procedural instructions for AI Agents, bundled offline in the client at build time. All 16 official skills fall into four groups: 9 worldbuilding skills (`ygg-guide`, `ygg-read`, `ygg-foundation`, `ygg-entries`, `ygg-skeleton`, `ygg-profile`, `ygg-scenes`, `ygg-edit`, optional `ygg-map`), 1 roleplay skill (`ygg-play`), 1 writing skill (`ygg-novel`), and 5 optional SillyTavern adapter skills (`ygg-migrate`, `ygg-theme`, `ygg-pack`, `ygg-playtest`, `ygg-canonize`). Current release: `v0.4.0` in [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills).

**Adapter Layer** (适配层): The layer integrating Yggdrasill Worldbooks into a host runtime such as SillyTavern. It handles packing, pre-generation routing and injection, coordinating narrative and background update calls, command conversion and execution, floor records, replay, settings, and upgrade gates. Wrapper tags and command transport may be replaced by an adapter, while command semantics must stay identical (see Chapters 4–6).

**Background State Update** (后台状态更新, legacy protocol term `记账`): The adapter step that translates narrative prose into structured Session State mutations. When enabled, a separate non-narrative model call returns JSON changes that code converts into commands. It can share the narrative model, use an independent Background Model, or be turned off to fall back to inline `<命令>` blocks (see Chapter 6).

**Background Update Call** (后台更新调用): One independent generation, validation, retry, and conversion call when Background State Update is enabled. It is not a narrative turn, does not read SillyTavern chat history, does not invoke routing, and emits no story prose. Configuring a separate Background Model swaps only the endpoint and model used for this call (see Chapter 6).

**Opening Frontend** (开局前端): The adapter UI where players choose worldlines (for multi-worldline cards), preset or free openings, starting time and location, player customization, four-mode First Messages, and optional advanced character groups and history choices. Each choice previews Timeline Sealing through the protocol; final submission re-seals atomically so failures never write half a session (see Chapters 3 and 6).

**Packing** (打包): The adapter step compiling a Worldbook, Yggdrasill runtime bundle, and Card Manifest into a runnable Character Card with a build manifest. Normalized Worldbook paths are placed into an in-memory map, and two protocol text variants are generated (Background State Update on and off) (see Chapters 1 and 6).

**Build Manifest** (构建清单): Version metadata embedded in a packed Character Card recording card ID, card version, program version, record format, program fingerprint, Worldbook hash, and compatible program fingerprints. Used to decide whether existing floor records remain compatible with an updated card (see Chapter 6).

**Program Fingerprint** (程序指纹): A fixed hash over the exact runtime code and templates packed into a card build. Card version numbers do not substitute for the program fingerprint (see Chapter 6).

**Worldbook Hash** (世界书哈希): A fixed hash over the normalized paths and bytes of the packed Worldbook. Changing the Worldbook prevents old chats from inheriting state silently (see Chapter 6).

**Templates** (模板): The three protocol text templates under `templates/` (variable update rules, general character constraints, and roleplay guidelines). Templates belong to Layer 1, are identical for all cards, ship with the program bundle, and enter the program fingerprint (see Chapter 1).

**Placeholders** (占位符): Five fixed `{{name}}` slots filled into templates during packing: calendar format, single-step numeric delta cap, writable fields (from declarations), location list (from the location library), and the card's roleplay guideline body text. Any unknown placeholder raises an error (see Chapter 1).

**Protocol Text** (协议文本): The rules sent as the first section of context, rendered from the three templates with declarations and roleplay guidelines filled in. Separate versions exist for Background State Update enabled vs disabled (see Chapters 1, 5, and 6).

**Sample** (示例): The pure-English public-domain sample Worldbook *The Rise of Camelot* (`examples/camelot/`) and the Chinese sample *Romance of the Three Kingdoms* (`examples/three-kingdoms/`), used to illustrate conventions and tools. Automated test fixtures live separately under `test/fixtures/雾港/`.

## Layers

**Layer** (层): One of five categories dividing fields by edit rules and required checks: Architecture, World Schema, Content, Universal Writing Rules, and Card-Specific Writing Rules. Layers apply to fields rather than files; one file may hold fields from multiple layers. Layers 1 and 4 are fixed by Yggdrasill; Layers 2 and 5 are declared per card; Layer 3 holds concrete content (see Chapter 1).

**Layer 1 — Architecture** (第一层): The fixed engine mechanics defining object types, evaluation rules, and mutation semantics. Changing Layer 1 requires revising the specification and running core and consistency tests (see Chapter 1).

**Layer 2 — World Schema** (第二层): Card-specific types and value domains declared under `settings/`, such as calendar formatting, rank sequences, ability dimensions, event categories, entry libraries and fields, session variable fields and bounds, and plot flags. Removing a Layer 2 item removes a category of possibility rather than a single instance. Changes require a full check and explicit migration of any invalidated Layer 3 content (see Chapter 1).

**Layer 3 — Content** (第三层): Concrete instances read by the engine: character groups, profile structural fields, event windows, prerequisites, branches, mutations, entry IDs, values, and references. Layer 3 may only reference types and values declared in Layer 2. Changes require reference resolution, structural checks, and sampling (see Chapter 1).

**Layer 4 — Universal Writing Rules** (第四层): Prose rules shared across all cards covering all text fields. Prohibits implementation jargon and author-maintenance phrasing, forbids asserting mutable Session State inside static text, enforces required shapes, and restricts em-dash clutter and clichés. Changes require format and wording checks, plus scope checks on Narrative Conditions (see Chapter 1 and Writing Rules).

**Layer 5 — Card-Specific Writing Rules** (第五层): Per-card additions on top of Layer 4 that may only tighten or supplement rules, never relax them. Machine-checkable rules live in `settings/text-rules.yaml`; the rest live in roleplay guidelines (see Chapter 1).

**Machine Fields** (机器字段): Fields read exclusively by the engine and stripped during context assembly: `prerequisites` (`门槛`), `confirmation_policy` (`确认策略`), `default_branch` (`默认分支`), `changes` (`变化`), `parent_profile` (`前置档案`), `condition` (`生效条件`), `default` (`默认`), `applies_to_branches` (`适用分支`), `variants` (`适用版本`), and `related_events` (`关联事件`) (see Chapters 3 and 5).

*Distinction*: Not every engine-read field is a machine field. Entry types, categories, and skill ranks enter context alongside entry body text. Event main types, tags, and locations are not stripped automatically either, though routing includes only the specified event fields.

**Text Fields** (文本字段): Fields written for the model to read (marked Layer 4 in field tables or declared with a text shape). The engine checks shape and wording without parsing semantics (see Chapters 1 and 2).

**Narrative Conditions** (条件文本): Text fields describing when an event or line applies (narrative condition, branch condition, intervention condition, trigger situation, trigger restriction). Evaluated by the Narrative Model rather than the engine and checked for wording and unchanged scope on edit (see Chapter 1).

*Distinction*: Prerequisites (`门槛`) are evaluated deterministically by the protocol; Narrative Conditions are judged by the Narrative Model. Requirements that cannot be evaluated during Timeline Sealing (such as active scene or present characters) belong in Narrative Conditions.

**Edit Tier** (编辑分级): Classifies edits by layer: schema-level (Layer 2), structural (Layer 3), or text-level (Layers 4–5). Determines which checks run before and after editing (see Writing Rules).

## Declarations

**Declaration** (声明): Rules stored in `settings/` defining Layer 2 schemas and the machine-checkable subset of Layer 5. Both the core engine and checker read declarations without hardcoding any card's vocabulary (see Chapter 1).

**Single Source of Truth** (单一来源): Every Layer 2 type and value domain is declared exactly once under `settings/`. Lists needed by the model (such as rank ordering, relationship stages, or writable fields) are generated at pack time rather than duplicated in prose or notes. Changing one declaration updates rendered rules, checker validation, and protocol bounds together (see Chapter 1).

**Default Declarations** (默认声明): Starter Layer 2 YAML files under `defaults/settings/` (legacy `defaults/设定/`) that new cards copy into their own `settings/` directory (including default event categories and suggested session variable fields such as relationships, affinity, identity, title, and knowledge) (see Chapter 1).

**Calendar** (纪年): Time format declared in `settings/calendar.yaml` with four required keys: prefix, year digits, months per year, and days per month. Dates render as `{prefix}{Y}年` or `{prefix}{Y}年{MM}月{DD}日`, using `前` before the year for pre-era dates (zero year like `前000年` is rejected). Events target either a year or a day, never a bare month. Every date represents a half-open interval `[start, end)` (see Chapters 1, 3, and 4).

**Rank Sequence** (等级序列): An ordered list of ranks from lowest to highest declared in `settings/ranks.yaml` and referenced as `等级.{name}`. Cards may declare multiple sequences (for example, *Three Kingdoms* declares `勇力`, combat prowess). Ranks compare by position in the sequence (see Chapter 1).

**Event Classification** (事件分类): Valid values for event main type (single-select), tags (multi-select), and event outcomes (multi-select union across branches), declared in `settings/event-types.yaml`. Used for indexing and review rather than prerequisite evaluation. Each outcome names the session variable fields backing it; `档案切期` (Stage Transition) is the reserved backing name for branch references used in profile activation conditions. Also declares which main type represents world events (see Chapters 1 and 3).

**Plot Flag** (剧情标记): World-scoped named state declared in `settings/plot-flags.yaml`, mapping flag IDs to valid values. The first value is the default written during Timeline Sealing. Prerequisites test equality/inequality; mutations use set operations (see Chapter 1).

**Character Classification** (角色分类): Flat lists of character packs and categories declared in `settings/character-types.yaml`, used to organize opening selection lists rather than toggling whole packs (see Chapter 1).

**Writing Rules Declaration** (文本规范声明): `settings/text-rules.yaml`, holding machine-checkable Layer 5 rules such as extra banned words, ID naming rules (Chinese-only or prefix requirements), extra optional profile fields, and tighter length budgets (see Chapter 1).

**Length Budget** (长度预算): Advisory non-whitespace character thresholds for Worldbook prose: readme notes 300, basic info 500, Character Voice & Persona 600, events 800. Exceeding a threshold emits a hint only, never an error or truncation. Layer 5 may only tighten budgets (see Chapter 1).

**Field Declaration** (字段声明): Shared syntax for entry library and session variable fields. Each field declares exactly one kind: shape (text), enum (`取值`), reference (`引用`), nested fields (`子字段`), map (`映射`), bounded integer (`数值`, session variables only), or set (`集合`, session variables only). Enum and reference fields may accept lists; entry library fields may restrict applicable types (`适用类型`). The kind also determines the field's layer (see Chapters 1 and 4).

**Text Shape** (形态): One of five formats for text fields: single sentence (`文本`), sentence list (`文本列表`), phrase list without ending sentence punctuation (`短语列表`), situation map (`情境列表`, one-key mappings from context to behavior), and prohibition list (`禁区列表`, each item starting with `不`) (see Chapter 2).

**Value Domain** (值域): The legal range of an enum field: an inline list, a rank sequence, an ability dimension's keys, a calendar date, or a named vocabulary (see Chapter 1).

**Vocabulary** (词表): A named value list under `词表` in `settings/session-vars.yaml`, referenced as `词表.{name}` with the first entry as default. `词表.装备状态` (equipment status) is mandatory because the Layer 1 skeleton references it (see Chapter 4).

*Distinction*: A value domain is any finite legal range; a vocabulary specifically refers to a named list under `词表`.

## Directories

**Fixed Roots** (固定根): Three Layer 1 directories under `worldbook/` with fixed names and layout: `characters/` (characters), `history/` (history: events, event arcs, optional worldlines, opening options, and opening plans), and `settings/` (declarations, YAML only). Fixed roots do not contain library readme notes (see Chapter 1).

**Entry Library** (条目库): A collection of shared entries of one kind (such as skills, equipment, locations, or factions), laid out flat under `worldbook/` and declared in `settings/libraries.yaml`. Each library defines its own ID namespace. The `技能` (skills), `装备` (equipment), and `地点` (locations) libraries are read directly by the protocol when declared (see Chapter 1).

**Entry** (条目): One concrete instance inside an entry library, stored as `<ID>.txt`. Its ID field is `{library}ID`; optional `名称` (display name) defaults to the ID. Undeclared keys raise an error (see Chapter 1).

*Distinction*: In Yggdrasill, **Entry** refers strictly to items in an Entry Library, not keyword entries in a SillyTavern Lorebook.

**Entry Body** (条目正文): All fields of an entry after stripping machine fields; identical across all libraries (not a literal field named "body") (see Chapter 1).

**Organization Mode** (分法): How an entry library arranges subdirectories: **by category** (directory names match declared field values in `分级` order) or **hierarchical** (nested directories represent parent-child instances to arbitrary depth, where a file matching its parent folder name represents that folder's own instance). Locations always use hierarchical mode so location containment checks work (see Chapters 1 and 3).

**Hierarchy Levels** (分级): The ordered list of field names mapping subdirectory levels for category-based libraries (for example, `[类型]` yields `装备/{type}/{equipmentID}.txt`) (see Chapter 1).

*Distinction*: Hierarchy Levels govern entry directory nesting, unrelated to Edit Tiers.

**Allowed Parents** (上级类型): Parent-child type constraints declared for hierarchical libraries (an empty list restricts entries to the root). Libraries declaring allowed parents or applicable types must define an inline-enum `类型` field (see Chapter 1).

**Library Notes File** (说明文件): A `.txt` file sharing the name of an entry library root or category directory, holding domain prose constrained by Layers 4–5 and checked against system-perspective jargon. Omit it when there is nothing unique to add rather than repeating Layer 2 declarations. In hierarchical libraries, only the root file is a notes file; nested same-named files are entries themselves (see Chapters 1 and 5).

**Text Containers** (文本容器): The two fixed prose directories `overview/` (World Overview) and `roleplay-rules/` (Roleplay Guidelines) (see Chapter 1).

**World Overview** (世界概况): Cross-cutting lore true across the entire playable era, split by topic files loaded in filename order. Multi-worldline cards may add `overview/worldlines/{worldlineID}/` appended only when that worldline is selected (see Chapters 1 and 5).

**Roleplay Guidelines** (扮演准则): Layer 5 rules that cannot be machine-checked (narrative person, dialogue ratio, style preferences, card-specific write guidance). Layer 1 rules are generated by templates instead of written here (see Chapter 1).

**ID**: An object's identifier, matching its filename or directory name for character groups, profiles, preset events, event arcs, opening plans, and entries. Layer 1 requires non-empty strings without leading/trailing whitespace, `.`, `/`, `\`, or reserved words (`玩家`, `__proto__`, `constructor`, `prototype`). Layer 4 encourages meaningful in-world phrases rather than coded identifiers (among IDs using only ASCII letters, digits, `_`, or `-`, hinting on `_`, digits, hyphens outside title-cased compound proper-name form such as `Saint-Denis`, lower camelCase, three-or-more-segment spaceless PascalCase, or all-uppercase codes of 2+ characters) and hints above 12 characters without Latin letters or 36 characters with Latin letters. Layer 5 enforces rules from `settings/text-rules.yaml` (see Chapters 1–3).

**Display Name** (`display_name` / 名称 / 显示名): Human-readable labels: `name` (`名称`) on entries, `title` (`事件标题`) on events (both defaulting to ID), and `display_name` (`显示名`) on character groups and variants (resolved in order: selected variant, character group, group ID) (see Chapters 1–3 and 5).

**Extension Convention** (扩展名约定): `.txt` files hold model-facing content (stripped of machine fields before routing). `.yaml` files hold tool data, with only specific user- or model-facing fields checked for wording and injected (group display names/aliases, variant display names/aliases/summaries, arc overviews, opening option questions/labels, opening plan overviews). Both extensions use YAML syntax; the extension marks the reader, not the parser (see Chapter 1).

**Wrapper Tags** (包裹标签): XML-like section wrappers such as `<在场角色>` added during rendering and replaceable by adapters. Source files must not include standalone wrapper tags (see Chapters 1 and 5).

**Index** (索引): Lists derivable directly from directory contents (such as available character groups or events). Never maintained manually; read from disk and generated at pack time as needed (see Chapter 1).

**Formatting Style** (书写风格): YAML formatting choices (indentation, block vs flow style, quotes). Outside all five layers; standardized by `ygg format` (check-only by default, writes with `--write`) (see Chapter 1 and the [CLI Reference](reference/cli.md#format)).

**Author Notes** (作者资料): Author-only working files outside `worldbook/`, never routed or packed: reading ledgers (`reading/`), provenance (`sources/`), staging (`staging/`), candidate drafts (`candidates/`), generated outputs (`generated/`), and archives (`archive/`). See [Writing Rules](writing-style-rules.md#author-notes).

**Provenance** (出处): Structured records under `author/sources/` tracking event sources and verbatim quote sources. The checker validates referenced IDs and uses quote records to mark canonical lines (see Chapter 1).

**Staging** (暂存): Drafted content held under `author/staging/` mirroring its eventual `worldbook/` path and indexed with type, ID, target path, structure, and activation condition (see Chapter 1).

**Verification Log / Creative Plan** (核定日志 / 创作规划): Optional author-managed logs recording source checks, decisions, rationale, and todos without duplicating declarations or specification rules (see Chapter 1).

**Source Material** (来源): Original texts kept under `reference/` (or a configured path) for manual quote verification. Engine code validates `author/sources/` only and does not read `reference/` (see Chapter 1).

**Original Line** (原台词): Verbatim lines spoken by a character in source text, listed ahead of author-written lines inside event trigger corpora. Original em-dashes are kept as written (emitted as hints only) (see Chapters 1 and 3).

## Characters

**Character Group** (角色组): Core subject referenced by session variables, events, and relationships. Stored under `characters/{groupID}/group.yaml` with display name, aliases, pack/category, default enabled flag, default variant, initialization mode, initial location, variants, and profiles (see Chapter 2).

*Distinction*: Prose says "character" for the person depicted; wherever IDs, variables, or references apply, the technical subject is the Character Group.

**Variant** (版本): Alternate characters selectable for one Character Group at opening (for example, two protagonist choices sharing one group). Each variant defines an ID, display name, aliases, and summary. Single-variant groups may omit variants, making the variant ID equal to the group ID; once any variant is declared, default variant and profile `适用版本` become mandatory (see Chapter 2).

**Enabled** (启用): Whether a Character Group participates in the session, resolved at Timeline Sealing from opening choices or defaults. Disabled groups never appear, and events requiring them as core participants are excluded (see Chapters 2 and 4).

**Alias** (别名): Alternate names used to detect mentions of a character, declared at group or variant level (variant aliases apply only when that variant is selected). Duplicate aliases within one group are errors; duplicates across groups emit warnings (see Chapter 2).

**Profile / Stage Profile** (档案 / 时期档案): Stable facts and behavioral patterns for a variant during one era. Each profile directory under `characters/{groupID}/profiles/{profileID}/` holds Character Voice & Persona (`persona.txt`) and optional stage basic info (`basic-info.txt`, deltas only when group-level basic info exists). Structural metadata (`variants`, `default`, `parent_profile`, `condition`, `initial_abilities`, `initial_equipment`; legacy Chinese `适用版本`, `默认`, `前置档案`, `生效条件`, `初始能力`, `初始装备`) lives in `group.yaml`. Profiles describe how a character acts, never mutable session states like current affinity, office, inventory, wounds, or location (see Chapter 2).

**Profile Entry** (档案项): One item in `group.yaml`'s profile list, matching subdirectories under `profiles/` one-to-one (see Chapter 2).

**Basic Info** (基本信息): Identity and appearance fields: name, title, gender, birth year, species, origin, stable appearance, clothing habits, and ability traits (traits plus skill supplements). Stores birth year rather than age so current age derives from the session clock (see Chapter 2).

**Character Voice & Persona** (角色印象): Behavioral profile fields: core identity, behavioral principles, value priorities, speech patterns, general reactions, relationship expressions, and behavioral prohibitions. Speech patterns break down into self-reference/address, sentence structure, tone shifts, situational variance, inner-vs-outer gap, and verbal traits (see Chapter 2).

**Skill Supplement** (技能补充): Individual flavor and constraints for a shared skill inside ability traits. Declaring a supplement does not grant the skill; routing keeps only supplements for skills currently available to the character (see Chapters 2 and 5).

**Default Profile** (默认档案): A profile with no activation condition (always valid). Each variant may declare at most one (see Chapter 2).

**Prerequisite Profile** (`parent_profile` / 前置档案): Defines temporal ordering between profiles of the same variant (acyclic). If two matching profiles sit in an ancestor-descendant chain, the descendant supersedes the ancestor. Prerequisites express chronology, not priority (see Chapter 2).

**Activation Condition** (生效条件): Condition required for a non-default profile to apply. Must contain at least one positive reference to event confirmation or worldline, must not rely solely on time, must not cite state granted by the profile itself, and must not use sealing-unevaluable conditions (see Chapters 2 and 3).

**Profile Resolution** (档案解析): Per-turn calculation selecting the active profile for a Character Group. Filters to profiles applicable to the chosen variant, keeps those matching their activation conditions (or default), and drops any overridden along prerequisite chains. Exactly one result yields the active profile; multiple results trigger a profile conflict; zero results trigger a resolution anomaly. Resolution is never written back to Session State (see Chapters 2 and 4).

**Stage Transition** (切期): When a character's active profile shifts to another stage as Session State changes (typically after confirming a referenced event). Transitions happen automatically on read and never re-run initialization (see Chapters 2 and 4).

**Shared Profile / Mirror Profiles** (共享档案 / 镜像档案): Shared profiles apply to multiple variants from one directory. Mirror profiles store parallel stages separately per variant (see Chapter 2).

**Initial Abilities / Initial Equipment** (初始能力 / 初始装备): Starting abilities (inheriting along prerequisite chains) and equipment (declared explicitly per stage) written once during first-appearance initialization (see Chapter 2).

**Initial Location** (初始所在): Fallback location ID from `group.yaml` used when Session State has never recorded a location for the character (see Chapters 2 and 4).

**Appearance** (出场): A Character Group counts as having appeared when marked present, initialized, or recorded as an actual participant in a confirmed event. Merely being enabled, mentioned, or listed on candidate/excluded events does not count (see Chapters 3 and 4).

*Distinction*: **Present** (`在场`) is transient scene state; **Appeared** (`出场`) persists once initialized or recorded in a confirmed event.

**First-Appearance Initialization** (首次登场初始化): One-time write populating a character's initial abilities and equipment into Session State under record `初次登场·{groupID}` (branch `初始化`). Fills only unset values, skips already-owned or unique equipment held elsewhere, and never restores removed abilities. Runs once per group (see Chapters 2 and 4).

**Initialization Mode** (初始化方式): Declared in `group.yaml`, defaulting to explicit confirmation (enters context as pending initialization preview when present and waits for a confirmation command) or automatic on appearance (initialized during the same commit when becoming present or participating in a written event) (see Chapters 2 and 4).

**Player Mode** (玩家模式): Determines how the player participates: **custom character** (default, stored under reserved ID `玩家` with profile, initial abilities, and initial equipment from `开局.玩家`) or **play existing character** (taking over an enabled Character Group with optional incremental overrides). Both modes support custom equipment, custom skills, extra skills, and removed skills, enforcing unique-equipment exclusivity at the end of sealing (see Chapters 2–4).

## Events

**Event** (事件): The basic unit of history, either preset (`预设事件`, under `history/events/{eventID}/` with `event.txt` and `characters/` perspectives) or dynamic (`动态事件`, created at runtime during roleplay via Background State Update or inline command without prerequisites or branches) (see Chapters 3 and 4).

**Confirmation Policy** (`confirmation_policy` / 确认策略): Machine field with three modes: **`auto`** (`自动确认`, confirmed during sealing or queued as pending when its window closes with satisfied prerequisites and a selectable branch), **`conditional`** (`条件确认`, eligible during sealing, requires narrative confirmation during roleplay, excluded once its window closes), and **`candidate_only`** (`仅作候选`, excluded from sealing; confirmed only during live roleplay) (see Chapters 3 and 4).

**Trigger Window** (`trigger_time` / 触发时间): Required `{earliest, latest}` range during which an event may occur (both endpoints inclusive; `latest` is required). Events have no multi-period duration; spans belong in event arcs. Prerequisite events must end no later than dependent events (see Chapter 3).

**Core Participants** (`core_participants` / 核心参与者): Character Groups required for an event to exist. If any is disabled, the event is excluded. World events typically have none (see Chapters 3 and 4).

**Actual Participants** (实际参与者): Participants stored in the event record. Equals core participants for sealed/pending events, or core participants unioned with explicitly added participants during narrative confirmation (see Chapter 4).

**Prerequisites** (门槛): Deterministic conditions evaluated by the protocol at event level (whether the event can occur) or branch level (whether a branch can be taken). Encode causal requirements only, not mere source-text order (see Chapter 3).

**Condition** (条件): One-key mapping inside prerequisites or activation conditions: one of 12 Layer 1 condition types (group enabled, group variant, event confirmed, arc status, current time, plot flag, character state, co-location, character appeared, current scene, present power count, worldline) or combinators `all`, `any`, and `none` (see Chapter 3).

**Three-Valued Logic** (三值): Evaluation produces **true**, **false**, or **unknown** (missing variable or pre-sealing read). Standard Kleene logic applies; unknown treats as false at prerequisite and activation gates (see Chapters 3 and 4).

**Exclusion** (排斥): Negated event confirmation inside prerequisites (under `none`). Exclusions are permanent: confirming event A while requiring `none: B` forbids confirming B later. Checked before every commit (see Chapters 3 and 4).

**Positive Reference** (正向引用): Event confirmations not under negation (outside `none`, or nested under an even number of `none` blocks). Arc starts, dependencies, and candidate prerequisites consider positive references only (see Chapters 3 and 5).

**Prerequisite Event** (前置事件): An event required via positive reference. Its latest window cannot fall after dependent events; violations trigger window-order or reversal diagnostics (see Chapter 3).

**Sealing-Unevaluable Conditions** (封卷不可求值的条件): **Current scene** and **present power count**. Sealing runs before play begins with no scene or present cast, so non-candidate-only events and profile activation conditions may not use them (see Chapter 3).

**Branch** (分支): Possible outcome of an event with ID, optional prerequisites, Narrative Condition, outcome summary, and mutations. Branches may optionally override `事件概要`, `影响范围`, `公开信息`, and `隐秘信息` (applied to confirmed experiences and pending events, omitted from candidates) (see Chapters 3–5).

**Default Branch / Fallback Branch** (默认分支 / 兜底分支): Default branch is chosen during sealing when prerequisites pass and no override specifies another branch. A fallback branch carries no prerequisites; auto-confirm events with conditional branches must include one so the event cannot silently vanish (see Chapter 3).

**Mutation Table** (变化表): List of Session State changes attached to a branch or dynamic event. Paths start with `世界.剧情标记.{flagID}`, `世界.{layer2Field}`, or `角色.{groupID}.{field}`. Supported operations match field types: set, increment/decrement (positive integers capped by delta limit, clamped to bounds), map set/add/remove, rank promote/set/remove, and set add/remove (see Chapters 2 and 3).

**Promote** (提升): Rank-dimension mutation that writes only when unset or strictly higher, clearing any removal record. Use **set** for explicit demotions (see Chapter 2).

**Public / Secret Information** (公开信息 / 隐秘信息): Public facts enter both candidates and confirmed experiences. Secret facts enter confirmed experiences only and are visible solely to characters whose Character Perspective records awareness or subjective memory (see Chapters 3 and 5).

**Character Perspective** (角色位置): Per-character view of an event at `history/events/{eventID}/characters/{groupID}.txt`, holding summary, role, applicable branches, intervention condition, character knowledge, subjective memory, per-branch overrides (`按分支`), and trigger corpus. Never duplicates event prose or mutations (see Chapters 3 and 5).

*Distinction*: **Character Perspective** names a character's narrative viewpoint inside an event, not their geographic coordinate or location (`所在`).

**Event Trigger Corpus** (事件触发语料): Dialogue material inside a Character Perspective with required trigger situation and candidate lines, plus optional purpose, mood/tone, and restriction. Original lines appear before author-written lines. Entered into context for present characters while the event is a candidate (see Chapters 3 and 5).

**Event Tree** (事件树): The causal graph linking all events via event and branch prerequisites. Canonical arcs, adaptations, and `if` lines share the exact same structure (see Chapter 3).

**Reachable** (可达): Optimistic static check determining whether an event or branch can possibly occur under favorable assumptions. Unreachable items emit hints (see Chapter 3).

**Event Arc** (事件串): Named multi-event progression defined in `history/arcs/{arcID}.yaml` with overview, member events, and ending triggers. Internal ordering still comes strictly from prerequisites. Events belong to at most one arc; events in no arc are independent events (see Chapter 3).

**Arc Start / Ending / Status** (起点 / 结局 / 事件串状态): Start events (no positive references to other members) are inferred automatically. Ending events declare completion. Derived status evaluates to **completed**, **active**, or **not started** without writing back to Session State. Active arcs enter world state context (see Chapters 3 and 4).

**What-If Line (`if` line)** (if 线): Any alternate path through the same Event Tree (omitted event, alternate branch, disabled Character Group) (see Chapter 3).

**World Event / Personal Consequence** (世界事件 / 个人后果): World events represent world-level milestones (usually without core participants) that happen on schedule. Personal consequences are separate downstream events gated on the world event (see Chapter 3).

**Chronological Reversal** (倒流): When a later event's mutation satisfies an earlier event's prerequisite. Reported as a conflict during sealing; excluded as expired when pending (see Chapters 3 and 4).

**Worldline** (世界线): Timeline-wide alternate setting declared in optional `history/worldlines/{worldlineID}.yaml` with overview and optional default/character-group overrides. Stored in `开局.世界线` during sealing and referenceable by events, profiles, and worldline-specific overview files (see Chapters 1–3).

**Opening Options / Opening Plans / History Choices** (开局选项 / 开局方案 / 历史选择): `history/opening-options.yaml` declares selectable pre-start events whose latest window falls before opening time. `history/opening-plans/{planID}.yaml` bundles presets (overview, optional worldline, time, location, character groups, and history choices). History choices fix branches or exclude events during sealing; failing a chosen branch raises an error rather than silently falling back (see Chapters 3 and 4).

**What-If Simulation** (「如果」视图 / 分支推演 / `ygg if`): Path comparison shared between `ygg if` and the desktop **What-If Simulation** view (`core/what-if.mjs`). Seals the timeline twice (default vs modified plan, exclusions, branches, or disabled groups) and reports dropped events, new events, changed branches, stalled arcs, impact surface, and anomalies (see Chapter 3 and the [CLI Reference](reference/cli.md#if)).

**Impact Surface** (影响面): Output of `ygg if` showing which downstream events become impossible if a single event does not occur (considering positive confirmation references only) (see Chapter 3).

## Session State

**Session State** (本局): All mutable runtime state of an active session. Timeline Sealing writes opening setup and pre-start history; subsequent edits occur solely through commands. Derived values (active profile, current abilities, effective event state, arc status) are recomputed each turn rather than stored (see Chapters 4 and 6).

**Session Variables** (本局变量): Storage structure split into the fixed Layer 1 skeleton (`世界`, `开局`, `角色`, `事件`, `待定项`) and Layer 2 custom fields from `settings/session-vars.yaml` (default numeric delta cap: 100) (see Chapter 4).

**Opening Setup** (开局设定): Read-only `开局` section written at sealing: optional worldline, opening time, sealed flag, history choices, plan ID, per-group enablement/variant, player mode, and player customizations (see Chapter 4).

**Character Variables** (角色变量): Per-group entry under `角色.{groupID}` storing presence, location, ability dimensions, equipment, removal records, initialized flag, and Layer 2 fields. Created lazily on first write (see Chapter 4).

**Event Record** (事件记录): Entry under `事件.{eventID}` storing status (`1` confirmed, `2` excluded), branch, actual time, actual participants, plus optional summary and ended-arc ID for dynamic events (see Chapter 4).

**Pending Item** (待定项): Recorded when prose cannot yet resolve a field's value without overwriting the existing value. Stores path, candidate value, confirmed event ID, and note. Cleared once resolved; presence and location may not be pending (see Chapter 4).

**Floor Record / Ownership / Prose Fingerprint / Command Replay** (楼层记录 / 归属 / 正文指纹 / 命令重放): Adapter mechanisms storing per-assistant-turn, per-swipe snapshots and replayable commands. Ownership verifies turn index, character, swipe, and SHA-256 prose fingerprint so edits, deletes, swipe switches, reloads, and reruns rebuild state cleanly without re-calling the model (see Chapter 6).

**Scene State** (场景状态): Four transient fields written directly via the scene-write command: current time (monotonic), current location (landmark ID + scene description), present flags, and character locations (see Chapter 4).

**Current Time** (当前时间): The session clock, written in the declared calendar format. It can only advance, never move backward. After time advances, newly due events awaiting registration are registered with it (see Chapter 4).

**Current Location** (当前地点): Composed of a landmark and a scene. The landmark is a location ID; the scene is text describing the surroundings, such as the landmark `涿县` and scene `张榜处` in the *Romance of the Three Kingdoms* sample. Current Location determines the location chain (see Chapters 4 and 5).

*Distinction*: "Scene" (`场景`) has three uses: the `场景` subfield of Current Location, Scene State as the collective name for the four fields, and the `当前场景` condition, which compares the landmark and scene of Current Location.

**Present / Treated as Present** (在场 / 视为在场): Present flags indicate characters currently in the scene. Treated as present includes characters flagged present plus the active player character (or custom `玩家`) whenever a current location is set (see Chapter 4).

**Character Location** (所在): The location ID of a Character Group, present only when the card declares a location library. For a present Character Group, its location is treated as the landmark of Current Location. A group that leaves the scene without a written location stores the landmark from before the write. If location has never been written, it takes `初始所在` (Initial Location), or remains unknown when no initial location is defined (see Chapter 4).

**Ability / Ability Dimension / Key / Key Group / Overall Power** (能力 / 能力维度 / 键 / 键组 / 综合实力): Current ability state recorded independently across three dimension kinds: rank map (`等级映射`, organized by keys and optional key groups), single rank (`单值等级`), and set (`集合`). At most one single-rank dimension may be marked `综合实力: true` for present-power-count conditions (see Chapter 2).

**Skill / Skill Availability** (技能 / 技能可用): Public entries in the skill library. Whether a character can use a skill derives strictly from current ability values via Layer 2 availability rules (rank threshold or set membership), never from skill entries or profile supplements alone (see Chapters 1 and 2).

*Distinction*: **Ability** is session state. **Available Skills** are derived from abilities by rules. **Skill** entries describe shared effects. **Skill Supplements** describe only individual presentation and restrictions and do not grant skills.

**Current Abilities** (当前能力): Abilities read by the protocol from Effective State, never re-merged from profiles. Rank dimensions with no value are omitted; a set with no members outputs an empty set (see Chapters 2 and 4).

**Available Skills** (可用技能): Skills derived from Current Abilities by the skill availability rules, output in the skill library's read order (see Chapters 2 and 4).

**Equipment** (装备): Owned items under `角色.{groupID}.装备` keyed by equipment ID (or custom session item name), carrying status from `词表.装备状态` and location. Items marked `唯一: true` enforce single-owner exclusivity across the session (see Chapters 1, 2, and 4).

**Ability Removal Record / Initialized Flag** (能力移除记录 / 已初始化): Protocol-maintained metadata preventing initialization from restoring removed abilities or initializing a character twice. Neither can be written by mutation tables (see Chapters 2 and 4).

## Protocol

**Protocol** (协议): The engine subsystem responsible for reading derived state and writing commits. Never calls a model; writes are pure and atomic, returning a new state on success or raising an error with no partial mutation (see Chapter 4).

*Distinction*: **Protocol** is executable code; **Protocol Text** is the rendered prompt text sent to the model.

**Effective State** (有效本局): Session State overlaid with pending auto-confirmed events in resolution order. All reads evaluate against Effective State so newly due events appear confirmed immediately (see Chapter 4).

**Time Context** (时间语境): Effective clock used during condition evaluation: current session time on normal reads, or the target event's latest trigger endpoint during history resolution (see Chapter 4).

**Effective Event State** (事件有效状态): Computed per read without writing back: **confirmed**, **excluded**, **pending**, **not yet reached**, **candidate**, or **not applicable** (see Chapter 4).

**Pending / Candidate / Not Applicable** (待登记 / 候选 / 不适用): Pending events are past-due auto-confirm events resolved and committed on the next write. Candidates are in-window events with satisfied prerequisites awaiting narrative confirmation. Not applicable events are in-window events whose prerequisites may still become true if state changes (see Chapter 4).

*Distinction*: `author/candidates/` holds author drafts, and candidate lines sit inside trigger corpora; neither relates to the event state **candidate**.

**History Resolution** (历史求解): Shared loop used by sealing and pending registration. Orders eligible events by latest trigger start (then codepoint ID), repeatedly confirming the first event whose prerequisites pass and whose branch resolves, applying its mutations, and restarting until stable (see Chapter 4).

**Branch Selection** (分支的选择): Chooses a specified branch if supplied, otherwise the default branch if its prerequisites pass, otherwise the first branch in file order whose prerequisites pass (unknown counts as false) (see Chapters 3 and 4).

**Timeline Sealing** (*pre-start history resolution*, 封卷): Atomic opening write that stores opening setup, sets initial clock and plot flags, resolves pre-start events, and marks unresolved pre-start events excluded. Does not write current location or presence and does not initialize characters (see Chapters 3 and 4).

**Pre-Start Event** (开局前事件): Non-candidate-only events whose latest window ends before opening time, entirely settled by Timeline Sealing (see Chapter 4).

**Exclusion Check** (排斥检查): Pre-commit verification re-evaluating event and chosen-branch prerequisites of already-confirmed preset events (treating `事件确认` from records and other conditions as unknown). Rejects the commit if any becomes false (see Chapter 4).

**Write / Commit** (写入 / 提交): Writes register pending events, apply the command, run auto-initialization, and perform the exclusion check. Commits return a new state only if all steps succeed; duplicate confirmations become no-ops while pending registrations and initializations still commit (see Chapter 4).

**Commands** (命令): Five dedicated state-write operations: confirm event, dynamic event, confirm initialization, write scene, and pending item. Each executes independently in order; failures skip only the failing command (see Chapters 4 and 6).

**Scene Write** (写场景): Updates current time, current location, present flags, and locations in order. Advancing time registers newly due pending events first (see Chapter 4).

**Full Check / Sampling** (检查 / 抽样): Static checks inspect files, declarations, references, profiles, events, openings, text, and provenance without running the protocol. If zero errors occur, sampling runs four dynamic checks using the protocol: profile mutual exclusion (up to 4096 combinations per version), runtime sealing across sampled years and variants, every opening plan, and every opening option branch (see Chapter 4).

*Distinction*: **Check** refers to the checker's overall inspection of a Worldbook; **Validation** refers to the protocol's and checker's determination of whether a single value or command is legal.

## Context

**Context Routing** (路由): Per-turn read-only calculation taking Effective State, recent messages, and runtime parameters to emit assembled context and an audit log without mutating variables (see Chapter 5).

**Context** (上下文): Structured prompt input assembled for the Narrative Model in fixed Layer 1 order: protocol text, World Overview, current world state, present characters, mentioned characters, relevant entry bodies, and events (empty sections omitted) (see Chapter 5).

*Distinction*: Context is only one portion of the final prompt; chat history and frontend framing sit outside Yggdrasill budgets.

**Enter Context** (进入上下文): Content selected by routing, assembled, and rendered so that it becomes part of the context read by the model (see Chapter 5).

**Assembly / Rendering / Audit** (组装 / 渲染 / 审计): Assembly collects items and strips machine fields. Rendering serializes sections with wrapper tags (YAML for structured sections). Audit records included/skipped items, reasons, character counts, budgets, and anomalies for the author without entering context (see Chapter 5).

**Runtime Parameters** (`settings` / 运行参数): Optional budget overrides under `settings` (legacy `运行参数`) in `<project>/yggdrasill.yaml`. Defaults: 6 experiences / 3,000 chars, 4 candidates / 4,000 chars, 6 full present characters / 12,000 chars, 1,500 chars per entry library, Mention Window 2 messages (see Chapter 5).

**Current World State** (世界当前状态): Third context section containing current time, current location, plot flags, populated Layer 2 world fields, active event arcs (with confirmed events in chronological order), and pending items (see Chapter 5).

**Present Cast** (在场者): Enabled Character Groups treated as present (sorted by ID, custom `玩家` last), showing display name, age, active profile, current abilities, available skills, and session variables. Profiles in conflict or anomaly emit ID and display name only (see Chapter 5).

**Mention / Mention Window** (提及 / 提及窗口): Matches group display names/aliases, entry IDs/names, and event IDs/titles within the last N messages (default 2). Mentioned off-scene groups emit ID, display name, and aliases only (see Chapter 5).

**Character Budget** (预算): Per-section count, headcount, or JSON-serialized Unicode code-point limits (not tokens). Entries and candidates are skipped whole if over budget; confirmed experiences drop Character Perspectives before skipping; present characters step down from full to compact to minimal without dropping anyone. Content is never truncated mid-item (see Chapter 5).

*Distinction*: Runtime **Character Budget** controls context inclusion; **Length Budget** gives advisory prose-size hints on Worldbook source files.

**Relevant Entry Bodies** (相关条目正文): Selected from three sources in order without duplicates: session-state references from present characters, the Location Chain, and mentions. Skills must also be available to at least one present character (see Chapter 5).

**Location Chain** (地点链): Active landmark followed by its enclosing ancestor locations upward, driving both location entry inclusion and event relevance matching (see Chapter 5).

**Confirmed Experiences** (已确认经历): Confirmed preset and dynamic events (excluding initialization records and pending events) selected by priority: mentioned, candidate prerequisite, active location, shared present cast (2+), or single present character. Sorted by time ascending for output (see Chapter 5).

**Satisfied Path** (成立的路径): Downward path through a prerequisite tree visiting only nodes evaluating to true, used to identify candidate prerequisites (see Chapter 5).

**Candidate Selection** (候选的选入): Includes candidates with a present core participant, intersecting location chain, or no core participants. Ordered by active arc membership, location relevance, present core count, earliest latest-window, and ID. Attaches only satisfied branches and present characters' roles, intervention conditions, and trigger corpora (never secret info, knowledge, or subjective memory) (see Chapter 5).

**Pending Initialization** (待初始化): Explicit-confirmation characters present in the scene with initialization previews ready to confirm (see Chapters 4 and 5).

## Unified Terminology

External UI and documentation follow [`client/lib/l10n/copy-glossary.json`](../../client/lib/l10n/copy-glossary.json). Underlying Chinese directory names, YAML keys, and CLI arguments remain unchanged on disk.

| Avoid / Do Not Use | Preferred Term | Underlying Contract (Unchanged) |
|---|---|---|
| world book | Worldbook (*lorebook / story bible* on first intro) | `worldbook/` |
| IDE | Workbench | `client/` |
| dream-making tool, one-prompt world | AI writing and roleplay workbench | — |
| anti-eat-book, anti-retcon | Continuity Check | `ygg novel check` |
| hot growth | Lore Updates | Dynamic lore changes (`--living`) |
| end-of-chapter bookkeeping, background bookkeeping | Sync to Worldbook / Sync Lore (Background State Update in SillyTavern adapter) | Chapter field `已记账`, `ygg novel sync-prompt`, `ygg novel sync-apply` |
| bookkeeper model | Background Model | Independent background model config |
| main route, spin-off route | Storyline / Initial Storyline / Branch Storyline | `chapters/`, `branches/`, `branch_id = "main"` |
| character position | Character Perspective | `history/events/{id}/characters/{groupID}.txt` |
| character impression | Character Voice & Persona | `persona.txt` |
| text norms | Writing Rules (CLI literal stays `ygg norms`) | `guidelines/rules/`, `ygg norms` |
| novel writing, novel directory | Writing (or manuscript) | `novel/`, `ygg novel` |
| immersive play, gaming | Roleplay | `ygg play` |
| local project, experience world, world directory | Project (`Work` in copyright/bookshelf contexts) | Project root directory |
| What-If deduction | What-If Simulation | `ygg if` |
| POV viewpoint | Point of View (POV) | Frontmatter `视角` |
| master event tree | Event Tree | `ygg tree` |
| playtest from chapter | Roleplay from Chapter | `ygg novel play` |
| merge chat, dialogue confluence | Import Chat History | `ygg-canonize` |
| unpack old card | Import Character Card | `ygg-migrate` |
| flush to disk, atomic persist | Save | Atomic file write |
| designer, card writer | Author | — |
| debut (as general concept) | Appearance (`First-Appearance Initialization` kept as proper term) | — |
| canon novel | Source work (`原作`) | — |
| inject, send (for routing) | Enter context (`output` for routing output; `load` for reading files) | — |
| runtime protocol | Protocol | `core/` |
| Layer 1 template | Protocol text template | `templates/` |
| author fields | Machine fields | — |
| degrade to summary | Drop Character Perspective | — |
| value range | Value domain | — |
| verify (general checker term) | Check (full suite); validate (single value/command) | `ygg check` |
| full verification | Full check | `ygg check` |
| orphan event | Independent event | — |
| sampled sealing | Sampling | — |
| era profile (after first intro) | Profile | `profiles/` |
| registered skill | Skill in entry library | `skills/` |
| late opening | Opening time after some events | — |
| set of ranks | Rank sequence | `settings/ranks.yaml` |
| sample world | Sample *The Rise of Camelot* / *Romance of the Three Kingdoms* | `examples/camelot/` / `examples/three-kingdoms/` |
| category / type (generic) | Kind (`type`/`category` kept for specific fields) | — |
| same-named readme | Library notes file (YAML key stays `同名说明`) | `长度预算.同名说明` |
