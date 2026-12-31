# Author Guide

This guide is for creators building, checking, and maintaining structured Worldbooks with Yggdrasill. A finished Worldbook serves as the shared foundation for both writing and roleplay, and can optionally be packed and exported as a SillyTavern Character Card. Daily authoring usually does not require writing large amounts of YAML by hand: after installing the local `ygg` CLI and the official skills repository [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) (or using the built-in AI assistant in the client), an AI Agent generates content layer by layer while you set direction, decide at key gates, inspect the Event Tree and routed context, and spot-check results during writing or roleplay.

Core mechanics, prose rules, and CLI flags stay in their canonical documents for on-demand lookup:

| Topic | Document |
|---|---|
| Cross-platform client architecture, built-in AI assistant, and local self-checks | [Client README](../../client/README.md) |
| Prose style, state boundaries, and authoring constraints | [Writing Rules](writing-style-rules.md) |
| `ygg` subcommand flags and usage | [CLI Reference](reference/cli.md) |
| Official skill divisions and responsibilities | [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) |
| Core engine mechanics, field tables, and SillyTavern adapter details | [Documentation Index](README.md) |

## Environment Setup

For first-time users, download the cross-platform client directly (it bundles the pure JS engine and offline `yggdrasill-skills v0.4.0`). Installation and initial setup are covered in [Quickstart](quickstart.md). To install the `ygg` CLI (`Node.js >= 20`) and official skills inside an external AI Agent without the client, see [External Integrations](integrations.md). For client architecture and building from source, see [`client/README.md`](../../client/README.md).

To get familiar with tool feedback first, run two read-only commands against the pure-English public-domain sample *The Rise of Camelot* (`examples/camelot/worldbook`; the Chinese sample *Romance of the Three Kingdoms* lives at `examples/three-kingdoms/worldbook`):

```sh
ygg check examples/camelot/worldbook
ygg tree examples/camelot/worldbook --stats-only
```

### Initializing a Project

The recommended way to create a project is clicking **New Project** on the desktop client welcome screen. Expand **Advanced Options** to choose any empty local folder; otherwise, the project is stored in the app data directory. You can open it in your system file manager at any time by clicking **Open Containing Folder** from the top project menu, the welcome-screen project `⋯` menu, or the **Files** panel toolbar in the workbench.

If you work strictly in a terminal or external Agent, initialize a project outside the Yggdrasill repository via CLI:

```sh
ygg init ../my-world-project --era-prefix 中平 --year-digits 3 --months 12 --days-per-month 30
```

`init` creates the standard directory layout and four starter declarations (`calendar.yaml`, `event-types.yaml`, `session-vars.yaml`, and a minimal `libraries.yaml`), which immediately pass `ygg check --static-only`. Consider initializing a Git repository in the project directory so every layer's changes are easy to inspect and revert.

## Choosing a Starting Point

Before starting, pick the entry path matching your source material. All three paths produce the same five global ledgers at Layer 0, after which the workflow is identical.

### Adapting a Source Work

Once your proofread volume or chapter plain-text files (`.txt` or `.md`) are ready, place them into the project's `reference/` directory (and keep the originals frozen) using any of these methods:

1. In the desktop client's **Files** panel toolbar, click **Import Source Material** to copy local chapter files directly into the project; view them under the **Source Material** group in the **Files** panel.
2. Click **Open Containing Folder** from the top project menu, the welcome-screen project `⋯` menu, or the **Files** panel toolbar, then copy your files into the `reference/` subdirectory.
3. If the desktop AI assistant is connected via **Local CLI**, you can give it the local folder path of your source files and ask it to copy them into `reference/` (the built-in **API Endpoint** assistant is confined to the project sandbox and cannot read paths outside the project directory; use method 1 or 2 instead).

Then invoke `ygg-read` ([`ygg-read`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-read/SKILL.md)) in the AI assistant (both **API Endpoint** and **Local CLI** have read-only access to `reference/`) or an external Agent to extract volume coordinates, a live glossary, and the five global ledgers.

### Original World

No source text is required. Invoke `ygg-guide` ([`ygg-guide`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-guide/SKILL.md)) and choose the **original lightweight start**, or invoke `ygg-read` to map out world systems, character stages, event chronologies, and branch concepts through an interview, producing the same five global ledgers.

### Migrating an Existing Card (Optional SillyTavern Extension)

If you already have a SillyTavern Character Card (V1, V2, or V3 PNG/JSON) or standalone Lorebook JSON, invoke `ygg-migrate` ([`ygg-migrate`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-migrate/SKILL.md)). It ships the zero-dependency unpacking script `unpack-card.mjs`, which breaks down the source card, identifies EJS, MVU, and regex features, and outputs a mapping reconciliation table plus the five global ledgers without modifying `worldbook/`.

## Collaboration Mode

When starting a new Worldbook or taking over an existing project, call **`ygg-guide`** ([`ygg-guide`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-guide/SKILL.md)) first. It runs `ygg status` to diagnose which layer the project is at and which files are missing, then dispatches the corresponding layered skill in order.

Tell the Agent which pacing you prefer before starting:

- **Guided mode (default)**: After completing each layer and running its checks, the Agent pauses to report a summary, command output, and open decisions, waiting for your confirmation before moving on.
- **Autonomous mode**: Ask the Agent to advance to a target milestone (for example, "build through the Layer 3 skeleton"), pausing only when blocked by undefined scope, setting conflicts, or missing source text.

## Layered Authoring

A Worldbook is built sequentially from Layer 0 to Layer 5 on the principle of **establishing factual coordinates and the logical skeleton first, confirming the structure, and filling in prose afterward**. For the full per-layer check matrix, see [`tools-and-checks.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/shared/tools-and-checks.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/vis-layers-en-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="../assets/vis-layers-en-light.svg">
  <img alt="Yggdrasill layered Worldbook authoring and scoped revision gates diagram" src="../assets/vis-layers-en-light.svg" width="100%">
</picture>

### Layer 0: Global Ledgers

- **Skill**: `ygg-read` (adaptation or original) or `ygg-migrate` (card migration).
- **Output**: Five global ledgers under `author/reading/` (world systems, full character roster and stage plan, full chronology, branch and opening proposals, and open decisions). Nothing is written to `worldbook/` in this layer.
- **Author gate**: Verify no characters are missing or duplicated, stage split points make sense, and system dimensions cover the entire story; resolve every open ambiguity.

### Layer 1: Foundation

- **Skill**: `ygg-foundation` ([`ygg-foundation`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-foundation/SKILL.md)).
- **Output**: Declarations under `worldbook/settings/`, plus `overview/` (World Overview) and `roleplay-rules/` (Roleplay Guidelines). Declare kinds and value domains exactly once under `settings/`; do not repeat them in prose.
- **Author gate**: Confirm calendar, rank sequences, ability dimensions, plot flag defaults, and style guidelines; confirm `ygg check <worldbook-dir> --static-only` reports zero errors.

### Layer 2: Shared Entries

- **Skill**: `ygg-entries` ([`ygg-entries`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-entries/SKILL.md)).
- **Output**: Shared entry libraries such as locations, factions, skills, and equipment. Keep entries atomic (one item, skill, location, or faction per file), put shared category rules in the library notes file, and mark unique one-of-a-kind equipment with `unique: true` (legacy `唯一: true`).
- **Author gate**: Verify all location, equipment, and skill IDs to be referenced in Layer 3 exist, and confirm entry bodies do not embed mutable states (such as who currently owns or stands at an entry); confirm `ygg check <worldbook-dir> --static-only` reports zero errors.

### Layer 3: Story Skeleton

- **Skill**: `ygg-skeleton` ([`ygg-skeleton`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-skeleton/SKILL.md)).
- **Output**: Complete `group.yaml` roster, minimal valid profile shells, full Event Tree, event arcs, `if` branches, `opening-options.yaml`, opening plans, and event-level provenance records. Keep prose brief placeholder text here to validate structure first.
- **Exit checks**:

```sh
ygg check <worldbook-dir>
ygg if <worldbook-dir> --branch <eventID>:<branchID>
ygg preview <worldbook-dir> <groupID> --plan <planID> --show-state
```

For older Yggdrasill projects, first run `ygg migrate <worldbook-dir> --dry-run` on a copy, review the plan, then run `ygg migrate <worldbook-dir>`. The tool automatically hoists shared group-level basic info and deduplicates inherited initial abilities along prerequisite profile chains so effective state stays equivalent before and after migration. Follow up with full `ygg check` and read-only `ygg format --check` on the same directory. Standard SillyTavern Character Cards still enter via Layer 0 `ygg-migrate`; see [`ygg migrate`](reference/cli.md#migrate).

### Tree Gate

Before filling in Layer 4 prose, inspect the full Event Tree using `ygg tree` and `ygg if` (or the client's **Event Tree** and **What-If Simulation** views):

```sh
ygg tree <worldbook-dir> --out <project-dir>/author/generated/event-tree.md
ygg if <worldbook-dir> --plan <planID>
```

Check three things before proceeding to prose:

1. **Are prerequisites true causes**: Confirm no source-work ordering was mistakenly encoded as a hard prerequisite.
2. **Are stage-transition branches accurate**: Confirm profiles representing appointments, offices, or marriages reference branches that actually achieve that outcome.
3. **Do alternate histories resolve cleanly**: Test key `if` branches with `ygg if` to verify invalidated downstream events prune automatically and every opening plan seals cleanly.

### Layer 4: Character Profiles

- **Skill**: `ygg-profile` ([`ygg-profile`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-profile/SKILL.md)).
- **Output**: For multi-stage characters, write facts shared across all stages into `characters/{groupID}/basic-info.txt`, and record only stage deltas in per-stage `basic-info.txt` (omit the file entirely when there is no delta). Keep `persona.txt` (Character Voice & Persona) for every stage, and check the merged basic info against the 500-character advisory budget.
- **Author gate**: Spot-check two red lines: no era bleeding (earlier profiles must not mention later people or events) and no state leaking (do not hardcode current office, relationships, gear, injuries, or location into persona prose). See [Writing Rules](writing-style-rules.md#profiles) and [`writing-redlines.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/shared/writing-redlines.md).

### Layer 4: Event Prose

- **Skill**: `ygg-scenes` ([`ygg-scenes`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-scenes/SKILL.md)).
- **Output**: Check the source text using Layer 0 coordinates and fill in `event.txt` plus each participant's `characters/{groupID}.txt` (Character Perspective). Copy verbatim original lines into the speaker's own `lines` (`候选台词`) and record provenance under `author/sources/`.
- **Author gate**: Verify original lines are not misattributed (lines spoken *to* a character must not enter their candidate lines) and confirm edited Narrative Conditions keep the same scope. Under `by_branch` (`按分支`, per-branch overrides), `character_summary` (`角色概要`) and `character_role` (`角色定位`) override outer values during confirmed experiences and pending events, while `knowledge` (`角色知情`) and `subjective_memory` (`主观记忆`) append to outer lists; all four are excluded during the candidate stage. Run two read-only checks for coverage and formatting:

```sh
ygg tree <worldbook-dir> --stats-only
ygg format <worldbook-dir> --check
```

### Context Calibration

Once prose is filled in, run real routing on several representative scenes to check per-turn character counts and section budgets:

```sh
ygg context <worldbook-dir> --plan <planID> --location <locationID> --present <groupID>
```

If key experiences or entries are dropped for exceeding budget, create or edit `yggdrasill.yaml` in the project root to tune runtime parameters (see [Routing Reference](reference/routing.md)), or trim overly long text.

### Writing Integration

Once the Worldbook is built, open the **Writing** and **Roleplay** views directly in the client (see [Creative Guide](creative-guide.md)), or invoke the official writing and roleplay skills from a terminal:

- Writing skill: [`ygg-novel`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-novel/SKILL.md).
- Roleplay skill: [`ygg-play`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/SKILL.md).

When blocked on a chapter, run `ygg novel play` to roleplay from the current chapter; once you have a scene worth keeping, convert it into a chapter draft with `ygg novel adapt`, and sync new characters and dynamic events back into the Worldbook with `ygg novel sync-prompt` and `sync-apply`.

### Optional: SillyTavern Export Extension

If you only write and roleplay in the client or CLI, you can stop at the previous step. To export the Worldbook as an enhanced SillyTavern Character Card, run the optional steps below.

#### Theme Customization

- **Skill**: `ygg-theme` ([`ygg-theme`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-theme/SKILL.md)).
- **Output**: Add `<project-dir>/appearance/` (single-theme `theme.yaml` with optional `theme.css`, or multi-theme subdirectories) to customize panels, per-turn status bars, and prose typography using declarative style variables and scoped CSS (see `examples/camelot/appearance/` or `examples/three-kingdoms/appearance/`).
- **Safety check**: Run `scripts/theme-tool.mjs validate` inside `ygg-theme` to verify red lines (no JS, no external URLs, no bare global selectors), and run `preview` to generate an offline single-file HTML preview for checking light/dark themes and narrow screens. `appearance/` sits outside `worldbook/`, so adding or editing themes never changes existing saves' Worldbook hash.

#### Layer 5: Character Card Packing

- **Skill**: `ygg-pack` ([`ygg-pack`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-pack/SKILL.md)).
- **Output**: Finalize `card.yaml` in the project root with a version-stable `card_id` (`卡ID`), `card_version` (`卡版本`), `name` (`名称`), `description` (`描述`), prose-only `greeting` (`开场白`, First Message), default `opening` (`开局`), and `opening_commands` (`开场命令`). Then pack:

```sh
ygg pack <project-dir>
```

Output lands in `adapter/dist/<name>.json`. Confirm four items in the pack log: all opening commands executed cleanly, `card_id` and `card_version` in the manifest are correct, no `/author/` paths leaked into the bundle, and theme validation and embedding succeeded.

## Large Card Audit (Optional)

For larger exported cards (for example, `>= 200` files, `>= 15` character groups, `>= 50` events, multiple worldlines, or public releases), run a Layer 5.5 offline check after packing and before importing into SillyTavern (lightweight single-scene cards can skip this):

- **Skill**: `ygg-playtest` ([`ygg-playtest`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-playtest/SKILL.md)).
- **Method**: Mount the packed Character Card JSON read-only using the bundled zero-dependency script `mount-card.mjs` and test five dimensions not covered by static checks: default-stage spoiler resistance, multi-year persistence after rewriting turning points, experience-budget eviction curves across long campaigns, dependency graphs with protagonists disabled, and adversarial testing of the opening frontend and Background State Update loop.
- **Triage**: Classify findings into card defects, known boundaries, and engine issues; hand card defects to `ygg-edit` for minimal fixes before repacking.

## SillyTavern Playtest (Optional)

With the packed artifact ready, run a live check inside SillyTavern:

1. **Import preset**: Import the optional Chat Completion preset [`presets/yggdrasill.json`](../../presets/yggdrasill.json), which enables only 7 core prompts by default. See [Preset Notes](../../presets/README.md) for usage and optional modules. If keeping your own SillyTavern preset, first disable any prompts telling the model to output variables, status bars, or `<命令>` blocks.
2. **Import Character Card**: Import `adapter/dist/<name>.json` (packed cards contain no native SillyTavern Lorebook). Install Tavern Helper and allow embedded card scripts when opening a chat; if you disable Background State Update in settings to use legacy inline command blocks, also enable the card's local regex.
3. **Opening test**: Start a new chat, click the **Open Setup** card below the first message (or **Opening** in the top bar), and test worldline switching, preset or free openings, playing an existing character or custom player, four-mode First Messages, and saving/loading named opening presets. You can point **Background Model** settings to a separate model (defaulting to prompt-based JSON) and switch between 4 built-in themes, card-specific themes (such as `演义丹青` for *Romance of the Three Kingdoms*), per-turn display modes, and prose styling in appearance settings.

For single-turn manual patching, interrupted empty-tail protection, and delete-based recovery during play, see [Chapter 6: Manual Patch](06-sillytavern-adapter.md#manual-patch) and [Empty Tail Guard](06-sillytavern-adapter.md#empty-tail-guard).

## Scoped Revisions

When making targeted edits to an existing Worldbook, invoke **`ygg-edit`** ([`ygg-edit`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-edit/SKILL.md)). Edits are classified into three tiers by the **fields** touched (mixed edits use the highest tier):

- **Schema tier**: Editing declarations under `settings/`. First apply the edit to a temporary copy and run `ygg check --static-only --json` to gather the impact list, confirm a migration plan, and only then edit real files.
- **Structural tier**: Editing event windows, prerequisites, branches, mutations, event arcs, openings, character groups, profile activation conditions, or entry IDs. Run `ygg trace` first to find every reference, update them all, then run full `check`, `if`, `preview`, and `format --check`.
- **Text tier**: Editing profile prose, event summaries, Narrative Conditions, Character Perspectives, entry bodies, World Overview, or Roleplay Guidelines. Confirm the applicability scope of Narrative Conditions is unchanged before editing, then run `check` and `format --check`.

See the [Scoped Edit Checklist](reference/cli.md#scoped-edit-checklist) for full steps. To denoise, disambiguate, evaluate compatibility, and commit an external SillyTavern chat log (`.jsonl`) back into `worldbook/`, invoke **`ygg-canonize`** ([`ygg-canonize`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-canonize/SKILL.md)).

If you only have a packed Yggdrasill card (JSON or a PNG exported from SillyTavern) without the source project directory, run `ygg unpack <card-file> -o <output-dir>` to statically recover an editable, repackable local project directory (containing `worldbook/`, `card.yaml`, and optional `yggdrasill.yaml`, `appearance/`, and `封面.png`).

## Version Upgrades

After editing a Worldbook or upgrading the Yggdrasill toolchain and repacking, existing chats run compatibility checks when reopened (full contract in [Chapter 6: Compatible Upgrades](06-sillytavern-adapter.md#compatible-upgrades)):

- **Worldbook changes**: As long as `卡ID` and the program fingerprint are compatible, the adapter trial-replays existing turns in memory against the new Worldbook (tiers A, B, and C). Text-only edits or future-only events (**tier A**) pass automatically; adding default keys strictly to opening character groups or plot flags (**tier B**) prompts for upgrade confirmation; removing/modifying existing structures or introducing state diffs (**tier C**) locks the chat read-only and lists conflicting turns.
- **Engine updates**: When upgrading Yggdrasill changes the program fingerprint, explicitly declare compatible legacy fingerprints via repeatable `--compatible` flags after verifying compatibility so existing saves are not rejected:

```sh
ygg pack <project-dir> --compatible <64-char-legacy-program-fingerprint>
```
