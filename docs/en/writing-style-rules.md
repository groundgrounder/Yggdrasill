# Writing Rules

This document defines how authors write a Worldbook: prose wording, how entries, profiles, and events are structured, how session state is divided, how author notes are maintained, and the steps for editing and building a Worldbook. Engine mechanics live in Chapters 1–6, and field/value lists live in the Reference Manuals. Rules in this document that can be verified programmatically produce checker errors or hints; the rest rely on author judgment and review.

## Principles

Text inside a Worldbook has two readers: the program reads structural fields, and the Narrative Model reads text fields. Every sentence the model sees each turn acts both as factual ground truth and as a style sample it will imitate. Mutable state is written exclusively through events and commands into Session State and presented separately in context each turn. Prose therefore describes only stable facts and behavioral patterns; state moves strictly through events and commands, and the two must not mix.

- Model-facing text introduces things directly from inside the world, never through external source works, authorial commentary, or disabled variants. Card-specific banned source references (such as `原作中`, "in the original novel") are declared in Layer 5.
- Never assert mutable Session State inside static prose. Relationships, marriage, lineage, official posts, assets, inventory, injuries, current clothing, and gained or lost abilities come strictly from event mutations. Character location and Current Location come from Scene Write (`写场景`). Rewriting these states as prose or tucking them under another field name is equally out of bounds.
- Differences between variants appear only in character groups, profiles, and event prerequisites. Other prose neither describes disabled variants nor compares variants.
- Record each piece of information once in the single place best suited to own it. Restating it in different words counts as duplication.
- Declare Layer 2 kinds and value domains exactly once under `settings/`. Never repeat those lists in prose, library notes files, or author notes; lists needed by the model are generated from declarations at pack time.
- Layer 5 may only tighten or supplement Layer 4, never relax it. Machine-checkable rules live in `settings/text-rules.yaml`. Narrative person, dialogue ratio, style preferences, and card-specific write constraints (for example, "do not depict a romance until both sides confess explicitly") live in Roleplay Guidelines (`roleplay-rules/`). Default perspective conventions in Roleplay Guidelines support both custom players and playing any Character Group (narrating from the player's current on-scene viewpoint) rather than locking perspective to one protagonist unless the card intentionally requires a single lead.

## Prose

Every sentence in a text field consumes context and can be imitated by the model, so concise, precise phrasing reduces errors. The rules below apply to all text fields.

- For Chinese Worldbooks checked by the Chinese ruleset, write in Simplified Chinese without Traditional Chinese or Japanese kanji variants.
- Name concrete entities instead of placeholders like `某城市` ("a certain city") or `某组织` ("some organization"). Confirm with the author when unsure rather than inventing details.
- Prefer lists and key-value pairs over essay paragraphs. Each item must stand alone; avoid cross-references like `详见某条` ("see entry X") or `与某条配套` ("paired with entry Y")—put any required key sentence directly in the item.
- Run every sentence through four questions: would the model make a mistake if this were deleted; is it information or decoration; can it become a list item; is it understandable without reading the source text. Write only differentiating details that prevent mistakes, not common sense or subjective judgments the model already knows.
- Replace labels with observable actions and imagery. One idea per sentence; stop once a point is made without restating it.
- Model-facing IDs should be short, meaningful in-world phrases rather than code-like identifiers, because Background State Update results (or legacy inline commands when Background State Update is disabled) must echo them verbatim.

| Avoid | Write |
|---|---|
| `性格温柔善良` ("Gentle and kind personality") | `遇到受伤的小动物会带回家照顾` ("Brings injured small animals home to care for them") |
| `他们关系很好` ("They are very close") | `有记忆起就在一起` ("Together for as long as they can remember") |
| `她很独立` ("She is independent") | `搬进新宿舍那晚，她没让任何人帮忙搬箱子` ("The night she moved into the new dorm, she carried every box alone") |

Avoid the following patterns (Chinese examples illustrate the exact patterns targeted by the checker's fourth- and fifth-layer rules):

| Category | Chinese Example | Revision |
|---|---|---|
| Subjective praise / stacked adjectives | `非常善良`、`精美绝伦的门` | Delete, or retain only concrete traits such as `雕花木门` ("carved wooden door") |
| Vague hedges | `似乎`、`几乎`、`仿佛`、`如同`、`宛如` | Delete empty hedges; show uncertain perception through behavior |
| Cliché metaphors | `心湖泛起涟漪`、`像小兽`、`投石入湖` | Drop the metaphor and state the fact plainly |
| Formulaic micro-expressions / tone tags | `嘴角微微上扬`、`眼中闪过一丝`、`带着…的口吻` | Delete or use a simple action; let dialogue carry tone |
| Exaggerated emotion labels | `陷入极大的恐惧`、`万念俱灰` | Replace with concrete actions or states |
| Negative-turn framing | `她不是冷漠，只是不善表达` | State behavior directly: `她话少，常被当成冷淡` |
| Empty precision numbers | `目光停留 1.5 秒` | Delete |
| False subjects | `一个念头在她心里成形`、`一股烦躁涌了上来` | Name the actual actor or rewrite as action |
| Distant narration | `她感到一阵悲伤`、`她并不知道这个决定将改变一切` | Use action or dialogue; delete foreshadowing tags |
| Translationese | `她是拘谨的`、`对这件事，她始终是回避的` | `她表现得拘谨`、`她一直回避这件事` |
| Meta-narrative | `写作要点`、`戏剧用途`、`本卡独家` | Delete |

- **No em-dashes (`——`)**: If removing the clause after the dash leaves a complete sentence, delete it; otherwise replace with a comma, colon, or ellipsis. Verbatim em-dashes inside source-work original lines are preserved as written.
- Common action words like `笑了` ("smiled"), `皱眉` ("frowned"), or `攥拳` ("clenched a fist") are valid—do not over-correct them.
- Banned words, system-perspective phrasing, and em-dashes produce checker errors (em-dashes inside original lines emit hints only). Cliché patterns emit hints per matched word. Exceeding length budgets emits hints. Full lists and budgets live under Wording Checks in the [Worldbook Reference](reference/worldbook.md). Remaining prose quality rules are judged during author review.

## Entries

Entries and library notes files describe shared objects: skills, equipment, locations, factions, and similar catalogs. They enter context on demand so the model understands what an object is in general, not its status inside one specific session.

- Keep entries atomic: one item, one skill, one location, or one faction per file. There is no artificial cap on total entry count; never bundle multiple independent objects into a single composite file. Routing expands entries on demand via session references, the Location Chain, and the Mention Window (matching entry ID and name verbatim), so atomic entries give character sheets and custom-opening forms clean single selection, higher match precision, and lower per-library budget usage. `skills/` holds only learnable or holdable concrete skills (pure encyclopedia overviews belong in lore libraries, library notes files, or World Overview). `equipment/` holds only independently holdable gear or inseparable personal sets, never massive fixed installations. For unique one-of-a-kind items, add the optional built-in field `unique: true` (legacy `唯一: true`; default `false`) without naming an original owner or current holder in the entry text.
- Describe only the object itself: identity, function, stable traits, natural boundaries, and necessary dynamic range. Express facts that shift with time, experience, location, or relationships in-world as "varies with..." rather than asserting a current state.
- State a boundary at the highest layer where it applies; lower layers do not repeat boundaries already handled above or in protocol text. Entry boundaries record only domain-specific pitfalls where the model is likely to err (for example, `聚军自乡里募勇而出，受州府节制而非经制官军` or `两剑同式，成对携用`). Name this field `边界` consistently across libraries.
- Write a library notes file only when it contributes content unique to that level; never leave empty shells. After splitting atomic entries, lift shared category rules into the library root or category notes file (emitted once even when multiple entries from that category expand), keeping individual entries focused on differences. If a category level has nothing unique to add, consider flattening it into its parent. Notes files never repeat Layer 2 declarations and never use system-perspective phrasing.
- Broad patterns spanning multiple entry libraries (such as the world's overall power balance) belong in World Overview (`overview/`), not inside one library's notes file. Organize both World Overview and Roleplay Guidelines as one file per independent topic rather than cramming multiple topics together to save files (both enter context in full every turn, so splitting keeps total size clear). World Overview states facts valid across the entire playable era; multi-worldline cards may add `overview/worldlines/{worldlineID}/*.txt`, appended only when that worldline is selected.

## Profiles

The active profile of each present character enters context every turn as the model's guide for portraying that person. Profiles describe *how this person acts*, never *what their state is right now*. Field tables and suggested item counts live in the [Character Reference](reference/characters.md).

- For multi-stage characters, put facts shared across all stages into `characters/{groupID}/basic-info.txt`, and record only stage deltas in per-stage `basic-info.txt`. Omit the per-stage file entirely when nothing changes; write `[]` for optional lists to clear inherited values. Every stage is checked against the 500-character advisory budget on its merged form. Write `persona.txt` (Character Voice & Persona) fresh per stage. Initial abilities inherit along the `parent_profile` (`前置档案`) chain (recording changes only); required initial equipment must be declared explicitly per stage.
- Include only facts established by the current stage or earlier—never mention characters, identities, or events that appear later. Never write age; current age is derived from birth year and Current Time.
- Write only the name or alias used in that stage inside `name` (`姓名`); move other forms of address to Character Group `aliases` (`别名`). Put an external title or epithet used in that stage inside `titles` (`称号`; omit if none; never write `无`). Official posts come from events. Omit `birth_year` (`出生年`) when only a vague range is known instead of inventing a year. Put only the species name in `species` (`种族`). Write `origin` (`出身`) as a plain single sentence describing in-world birthplace or starting background (when unknown, write `来历未明。`), without parenthetical notes about current relationships, location, appearance, or out-of-character prohibitions.
- `appearance` (`稳定体貌`) lists traits recognizable even with the name covered—only deviations from the default impression for that species and age, never generic words like `精致` ("delicate") or `白皙` ("fair-skinned"). Record only standout build traits. Move stage-to-stage appearance changes into their respective stage profiles.
- `attire` (`穿着习惯`) states "what the character prefers to wear in which occasion, and why." Preferences are not current attire. When mentioning signature gear, phrase it as `持有并使用某物时……` ("when holding and using X...") so preference does not imply ownership.
- `abilities.traits` (`能力特征`) describes personal differences such as talent, constitution, or stage-specific limits—one sentence per item. `abilities.skill_notes` (`技能补充`) describes how a shared skill manifests on this character and any personal constraints. Never list current ability levels, learned skills, overall power, or shared skill descriptions; declaring a skill supplement does not grant the skill.
- `core_identity` (`核心身份`) sets the character's tone every turn: keep only the most stable era identity as "adjective + identity," excluding romantic inclinations or temporary situations. `principles` (`行为准则`) lists actionable decision sequences rather than adjectives like `善良` ("kind") or `冷静` ("calm"). `values` (`价值优先`) uses noun phrases ordered highest to lowest; earlier entries win on conflict.
- `speech` (`表达规律`) records only deviations from standard narration, sorted into `self_and_address`, `sentence_style`, `tone_shifts`, `situational_variance`, `inner_vs_outer`, and `verbal_tics` (omit missing items). Given a line of dialogue, a reader should be able to tell from each item whether it fits the character. Bare labels like `温柔` ("gentle"), `冷淡` ("aloof"), or `礼貌` ("polite") cannot stand alone—ground them in concrete phrasing. Self-reference/address and sentence structure distinguish voices most sharply; if absent in source material, list them as pending in author notes instead of inventing them.
- Never put full sample lines in profiles; place them inside Event Trigger Corpora under Character Perspectives (`角色位置`). Lines inside a profile enter context every turn and get parroted repeatedly by the model. Put *what the character does* in general reactions and *how they speak* in tone shifts.
- General-reaction keys describe specific situations; values describe specific actions. Reactions belonging solely to one event go inside that event's Character Perspective.
- Relationship-expression keys describe target categories or conditions. For named characters or intimate ties, key by Layer 2 relationship stages and settings, never numeric scores. Keys state only the condition—never assert the current relationship. Combine actions and speech for the same target into one entry without duplicating across fields. Values state concrete triggers and withdrawal cues without vague frequency words like `偶尔` ("occasionally") or `有时` ("sometimes"). For intimate scenes, describe initiative, attitude, and pacing while preserving adult, consensual premises.
- Every `taboos` (`表现禁区`) item starts with `不` ("do not") in Chinese (or a negative prefix such as `never` / `do not` in English) and names a specific drift the model is prone to commit. Rules applying to all characters belong in general character constraints, not repeated in every profile.
- Open a new stage profile when core identity, behavioral principles, value priorities, or stable appearance shifts substantially (such as before/after exile, after marriage, or after revealing an identity). Pure ability growth or equipment changes do not warrant a new profile—write those via events into Session State. Most variants use 1 to 4 profiles; justify higher counts in author notes.
- Editing a shared profile affects every applicable variant. To edit just one variant, split it into mirror profiles first. When editing one mirror profile, compare the matching field in its sibling: consider syncing originally identical text, and leave variant-specific differences untouched.
- Profiles representing appointments, employment, new identities, or marriages must cite only branches that actually achieve that outcome—refusals or deferrals cannot masquerade as gaining the identity. The checker does not inspect branch semantics; the author must confirm them.

## Events

Events are the units of change in a session: source-work plots, author adaptations, and `if` lines are all written as events. Event structure determines whether `if` lines hold up; event text shapes how the model narrates them. Field tables live in the [Event Reference](reference/events.md).

- Use neutral, in-world names for event IDs and titles based on the action, turning point, or outcome—no source prefixes like `原作·` and no single-character POV framing. Identity transitions (such as becoming a bodyguard or tutor) are branch outcomes written into mutation tables, not standalone events or event IDs.
- Keep events atomic: one event represents one causal node that can independently happen or not happen. Never fuse unrelated events A and B into a composite event joined by `与` / `及` / `暨` / `并` / `兼` ("and") to pad chapter counts or quotas (such as merging a promotion with a marriage, or training with a banquet). Split two significant events into two atomic events, or demote a routine detail into a profile or drop it. Do not stuff unrelated new plotlines into branches of an existing event. Test splits using four mechanical veto checks (matching any one requires splitting):
  1. **Counterfactual independence**: Could A happen without B (or B take a different branch) inside the world? If yes, split.
  2. **Role orthogonality**: Would splitting into two events reduce the `core_participants` (`核心参与者`) count of either event? If yes, split.
  3. **Cross-day / cross-location rule**: Two events on different dates or at different locations must never be merged into one event; represent multi-stage spans with an **Event Arc** (`arcs/`).
  4. **Single-focus branch test**: If a summary or branch outcome says "first X, then Y / while also doing Z" and both parts can diverge independently, split.
  Only inseparable single-interaction proper nouns (such as signing a bilateral alliance) are exempt.
- Gate event creation strictly: fixed backstory occurring before a character's appearance belongs in their default profile, not as historical events. Every event must satisfy at least one of three checks: triggers a mutation (`changes` / `变化`) or stage transition; acts as a true causal prerequisite for important downstream events or branches; or represents a signature highlight scene the player can witness or alter. Routine chapter-by-chapter filler without any of the three stays out of the Event Tree.
- Static prose never writes session confirmation status. Event provenance goes in `author/sources/`, never in event prose.
- Prerequisites (`prerequisites` / `门槛`) encode true causality only ("without it, this cannot happen"), never "it came earlier in the source text." Use `trigger_time` (`触发时间`) for chronological order rather than fake `event_confirmed` chains. World- and faction-level events must never depend on personal protagonist errands, so macro history keeps moving even if the player disables core characters or leaves that storyline. `core_participants` (`核心参与者`) drives five hard runtime behaviors: (1) any disabled member excludes the whole event ahead of window and prerequisite checks; (2) governs candidate routing admission and present-cast sorting during play; (3) supplies `actual_participants` for sealing and pending registration, driving appearance, auto-initialization, and experience recall; (4) guarantees enablement for character groups written by mutations; and (5) locks members as mandatory selections in the opening frontend when chosen as a history choice. Include only groups without which the event cannot exist—never bystanders. World events usually keep `core_participants: []`, separating the world event from individual consequences. Give key events multiple branches so downstream events gate on the actual branch taken.
- Use all three `confirmation_policy` (`确认策略`) modes rather than marking every event `auto` (`自动确认`): `auto` is reserved for world events, political shifts, off-screen plots, and major historical anchors that fire on schedule even when the player is absent. Long-form cards should rely heavily on `conditional` (`条件确认`), which still resolves automatically during sealing before opening time, but during active play requires the Narrative Model to depict it—otherwise it expires as excluded once its window closes, making it ideal for personal duels, romances, mentorships, social encounters, and interceptable scenes. `candidate_only` (`仅作候选`) skips sealing entirely and serves optional side routes or hidden scenes triggered only under specific live play conditions.
- Classify `main_type` (`主类型`) by the actual layer affected; do not label personal growth or household matters as `faction` (`势力`). When a source work gives no month or day, record only the year—never invent `01-01` to force ordering.
- Most unscripted live-play events belong in dynamic events (with actual participants and summary) plus character knowledge as soft memory, without fabricating hard prerequisites. For critical nodes where background auto-confirmation could contradict play (such as geographic splits, major character statuses, or storyline turning points), prefer state conditions (`location`, `co_located`, `character_state`, `plot_flag`, or `arc_state`) so dynamic mutations or early-ended arcs connect cleanly back into the preset Event Tree.
- For first-appearance or first-meeting preset events, consider adding `none: [{character_appeared: {character_group_id: ...}}]` to `prerequisites` so meeting the character early prevents repeating a "first meeting" scene without blocking their off-screen progression.
- To express "before event X," use `current_time` (`当前时间`) or `arc_state` (`事件串状态`)—never `none`, which expresses permanent exclusion.
- Requirements that cannot be evaluated during Timeline Sealing (such as requiring a specific scene or present cast) belong in Narrative Conditions, or the event must use `candidate_only` (`仅作候选`).
- While an Event Arc is active, its arc ID and overview enter context every turn outside the experience budget. Describe only what the process is—never spoil or mention how it ends, or the model will rush toward the ending.
- Branch conditions (`branch_conditions` / `分支条件`) must clearly distinguish branches, and branch outcomes (`branch_outcomes` / `分支结果`) must state each branch's actual result. Auto-confirm events with any conditional branch must include a fallback branch with no prerequisites.
- When editing Narrative Conditions (`narrative_conditions`, `branch_conditions`, `entry_conditions`, `situation`, `restrictions`), check that applicability scope remains unchanged in addition to checking wording.
- Character Perspectives (`characters/{groupID}.txt`) never duplicate event prose or mutation tables; state changes stay strictly in mutation tables. Knowledge and subjective memory must match the applicable branches—never leak success memories into failure branches. What a character knows, guesses, hopes, or remembers does not establish world truth.
- Record branch-specific situations and identities under `by_branch` (`按分支`). `character_summary` (`角色概要`) and `character_role` (`角色定位`) override top-level values in confirmed experiences and pending events; `knowledge` (`角色知情`) and `subjective_memory` (`主观记忆`) append only branch-exclusive facts. None of the four appear during the candidate stage—put trigger cues in top-level `entry_conditions` or `trigger_dialogue`.
- Candidate lines (`lines` / `候选台词`) contain only lines spoken *by* this character; words spoken *to* them belong in `knowledge` or `subjective_memory`. Copy verbatim source-work lines for this event or matching situation ahead of author-written lines. Do not invent paraphrased duplicates when a verbatim line already fits. Author new lines (matching the active profile's speech patterns) only when no source line applies, such as new branches, uncovered scenes, or expanded characters.
- Record original-line provenance in author notes, never inline in prose. Dialogue alone cannot establish facts—every referenced fact must already exist in event prose or confirmed outcomes.
- Multi-worldline cards put timeline-wide alternate settings in `history/worldlines/{worldlineID}.yaml`; preset opening plans declare their `世界线` (and optional `开局地点`), separating cleanly from free openings.
- Keep `history/opening-options.yaml` concise and natural: you may omit `问题` (the UI falls back to the event title or ID) or use the event name directly, and write short branch labels for options. Example:

```yaml
- event_id: 三张决意取天下
  choices:
    乘势取天下: 乘势举事取天下
    温和传教: 止于传教，不举兵
    not_occurred: 三张未起事
```

## State

Session State is written by events and commands and shown separately in context each turn. Which field holds a fact determines when it enters context, so choose fields by nature. The table below illustrates default declarations (`身份`, `职位`, and `知识`):

| Content | Field |
|---|---|
| Office tied to a faction | `职位` (office / post) |
| Social identity independent of factions (e.g., boatman, outsider) | `身份` (identity) |
| Long-term facts that shape future behavior | `知识` (knowledge) |
| Plot conditions | `剧情标记` (plot flags) |
| Experiences and memories | Character Perspective `主观记忆` |
| Details relevant only to one event | Character Perspective `角色知情` |

- `知识` enters context every turn for present characters outside the experience budget, so store only durable facts that shape future behavior (for example, `救董卓反遭轻慢，董卓以无官职轻之，不为礼`).
- Do not duplicate facts already recorded in `知识` inside Character Perspective `角色知情`.
- Identity transitions are written via event mutations, never created as standalone events.

## Author Notes

Author notes (`author/`) sit outside `worldbook/`, never enter context, and never run in the engine. Yggdrasill standardizes only the parts tools read or write; projects organize the rest as needed. Exact field schemas for provenance and staging manifests live in the [Worldbook Reference](reference/worldbook.md).

- `reading/`: Layer 0 reading coordinate ledgers, live glossary, and global ledgers (`init` creates `通读/分卷/`).
- `sources/`: Event-level provenance (source chapter, author adaptation, or author original) and verbatim original-line provenance.
- `staging/`: Completed drafts awaiting conditions before moving into `worldbook/`, laid out matching their eventual `worldbook/` paths and indexed in the staging manifest. Delete an entry once integrated.
- `candidates/`: Undecided candidate drafts; move into `worldbook/` and delete here once finalized.
- `generated/`: Tool outputs; do not edit by hand.
- `archive/`: Retired content preserving its relative `worldbook/` layout.
- Creative plans and verification logs are project-defined: record rationale, intent, progress, and todos without copying Layer 2/5 declarations or restating these rules—link instead.

## Editing

Edit tiers depend on the **layer of the fields changed**, not the file. The tier dictates required checks before and after editing.

| Tier | Layer | Scope | Checks |
|---|---|---|---|
| Schema tier | 2 | Layer 2 declarations under `settings/` | Full check. List every invalidated Layer 3 item and migrate after author approval—never drop silently |
| Structural tier | 3 | Engine-read fields: event windows, prerequisites, branches, mutations, arcs, opening options/plans, all `group.yaml` fields, profile activation conditions, entry IDs/values/references | Before editing, list all references, update in sync, then run structural checks and sampling |
| Text tier | 4, 5 | Text fields: profile prose, event summaries and Narrative Conditions, Character Perspectives, entries and library notes files, World Overview, Roleplay Guidelines, `settings/text-rules.yaml` | Format and wording checks; for Narrative Conditions, also verify unchanged applicability scope |

Layer 1 changes only by revising the Yggdrasill specification; cards cannot override it.

- Text-tier edits never grant Session State: do not write "married," "owns X," "holds office," or "mastered technique Y" into prose or another field; do not shift Narrative Condition scope through rewording; do not touch structure, declarations, tests, or the checker. When a fact sits in the wrong place, remove the invalid assertion, keep behavioral phrasing, and flag the gap for a structural-tier edit instead of writing new events yourself.
- Before schema-tier and structural-tier edits, run checks and tests to record baseline failures. Afterward, run the same checks and separate newly introduced failures from pre-existing ones in your handoff.
- Before structural-tier edits, run `ygg trace <worldbook-dir> <object-key>` (for example, `ygg trace examples/camelot/worldbook '事件:The Coronation of Arthur'`) in the project to list every reference before updating them together.
- Never alter tests or the checker just to pass checks. When counts or snapshots change legitimately, report the exact assertion and confirm before updating.
- Event IDs, profile IDs, and similar keys are saved-state references. Before renaming an ID, confirm no compatible saves exist or build an old-to-new migration table.
- Never claim an unrun check passed. In handoffs, state what changed, which tier it belongs to, which checks ran, and their results.
- When upgrading legacy Yggdrasill projects, first run `ygg migrate <worldbook-dir> --dry-run` to review the hoist and deduplication plan, run `ygg migrate <worldbook-dir>` on a copy once confirmed, and then run `ygg check` and `ygg format --check` on the same directory. Migration checks equivalence on merged effective basic info and initial abilities; see [`ygg migrate`](reference/cli.md#migrate).
- YAML formatting style (block vs flow lists, indentation, quotes) lies outside all five layers and never causes checker errors. Run `ygg format <worldbook-dir>` to normalize formatting and key order: check-only by default (lists differing files and exits non-zero); `--write` updates only files that differ. Run without `--write` first on real projects, and test only on copies for bundled `examples/`. See [`ygg format`](reference/cli.md#format).

When building a full Worldbook from a source work or notes, proceed through Layers 0–5 in order (per-layer steps, *Three Kingdoms* examples, and gates live in the [Author Guide](authoring-guide.md); skill entry points live in [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/README.md)):

1. **Layer 0 · Read / Migrate**: Pass 1 of the two-pass read—batch-extract coordinate ledgers and a live glossary, merge five global ledgers into `author/reading/` (original worlds produce the same ledgers via interview; migrating an existing SillyTavern card or Lorebook runs `ygg-migrate`). Advance after author sign-off on roster, stages, and system domains.
2. **Layer 1 · Foundation**: Create `settings/` declarations, `overview/`, and `roleplay-rules/` from the approved ledgers and pass static checks.
3. **Layer 2 · Entries**: Build shared entry libraries describing objects and domain-specific boundaries only.
4. **Layer 3 · Story Skeleton**: Build the full character group roster, Event Tree, event arcs, `if` branches, and openings with brief placeholder prose; advance after full `check`, `if`, and `preview` pass and the author signs off on the skeleton.
5. **Layer 4 · Prose Fill**: Pass 2 of the two-pass read—re-read source passages by coordinate, fill in character profiles, event prose, and Character Perspectives, and copy verbatim original lines with provenance in `author/sources/`. Optional card-specific themes can follow via `ygg-theme` under `<project-dir>/appearance/`.
6. **Layer 5 · Pack (and Optional Layer 5.5 · Audit)**: Finalize `card.yaml` and build the SillyTavern Character Card; for large cards, run `ygg-playtest` for a five-dimension offline audit before importing into SillyTavern.

When testing in SillyTavern, you can import the **optional Chat Completion preset** [`presets/yggdrasill.json`](../../presets/yggdrasill.json). Its 7 default core prompts pair with Background State Update; optional styles and plot guidance are toggled as needed. Card-specific behavioral rules still live in `roleplay-rules/`.

For tool conventions and the minimal per-phase / per-tier check matrix, see [`tools-and-checks.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/shared/tools-and-checks.md).
