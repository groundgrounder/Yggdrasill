# Creative Guide

This guide covers daily writing, interactive roleplay, creative guideline presets, and spatial maps in the Yggdrasill client and CLI. For installation see [Quickstart](quickstart.md). For layered Worldbook authoring see the [Author Guide](authoring-guide.md). For exact field schemas see the [Writing Directory Reference](reference/novel.md) and [Guidelines & Roleplay Reference](reference/guidelines-and-play.md).

## Project Layout

A complete Yggdrasill project lives in a single root directory `<project>/` with sibling subdirectories divided by role. New projects use canonical English directory names and YAML keys (legacy Chinese directory names and keys remain 100% compatible for reading and validation; migrate with `ygg migrate <project> --to-english`):

```text
<project>/
├── worldbook/           # Worldbook: structured lore, profiles, event tree, openings, spatial schema
├── novel/             # Writing manuscripts, book config, branch storylines, and notes
│   ├── book.yaml     # Optional metadata, custom ordering, and default guideline bindings
│   ├── chapters/         # Initial Storyline (volume dirs, single-file chapters, or multi-scene dirs)
│   ├── branches/         # Branch storylines (one subdir per branch containing branch.yaml)
│   └── notes/         # Outlines and memos (excluded from book export)
├── guidelines/             # Project-level creative guideline preset pool and defaults
│   ├── config.yaml     # Default Writing Rules and Style Preset bindings
│   ├── rules/          # Custom Writing Rules presets (.md)
│   ├── styles/         # Custom Style Preset files (.md)
│   └── narrators/         # Custom Narrator presets (.md)
├── author/         # Author working notes, reading ledgers, default card export directory
├── reference/         # Optional read-only source chapters (excluded from pack, export, and checks)
├── saves/            # CLI roleplay saves (client saves live in app data)
├── maps/             # Static-safe SVG or local bitmap base maps
├── appearance/             # Optional SillyTavern export theme
├── card.yaml         # Optional SillyTavern Character Card manifest
└── yggdrasill.yaml   # Optional routing and runtime parameter overrides
```

Boundary rules:

- `ygg check` and `ygg pack` read only `worldbook/` and `yggdrasill.yaml` (plus `card.yaml` and optional `appearance/` when packing). They ignore `author/`, `reference/`, `novel/`, `guidelines/`, and `saves/`, so editing drafts, presets, or saves never changes the Worldbook hash or program fingerprint.
- `guidelines/` is shared by both writing and roleplay, while each mode stores its active bindings independently.
- `maps/` holds static base-map assets only. Coordinates and routes remain governed by `worldbook/settings/space.yaml` (legacy Chinese `设定/空间.yaml`) and `worldbook/locations/`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/vis-flywheel-en-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="../assets/vis-flywheel-en-light.svg">
  <img alt="Yggdrasill project layout and dual-engine creative loop diagram" src="../assets/vis-flywheel-en-light.svg" width="100%">
</picture>

### Storage Locations

Application data directories vary by platform:

| Platform | App Data Directory |
|---|---|
| macOS | `~/Library/Application Support/dev.groundgrounder.yggdrasillClient/` |
| Windows | `%APPDATA%\dev.groundgrounder\Yggdrasill\` |
| Linux | `~/.local/share/dev.groundgrounder.yggdrasill_client/` |
| Android / iOS | Private app data directory (in-app projects and saves sync across devices via **Settings → Cloud Sync** using encrypted WebDAV) |

- **In-app Projects**: Projects created in the client without picking a local folder, or imported into the client. Project files live in `<app-data>/worlds/<world_id>/files/` (**Open Containing Folder** on desktop opens this directory), and roleplay saves live in `<app-data>/worlds/<world_id>/saves/`. WebDAV sync covers both.
- **Local Folder Projects**: Projects opened from or created inside a chosen desktop folder. Project text stays directly in that folder. To keep local repositories clean, client roleplay saves are stored separately under `<app-data>/local_play_sessions/<folder-hash>/saves/` (with `binding.json` recording the bound path). When using `ygg play` in a terminal, saves default to `<project>/saves/` unless `--saves-dir` is passed.
- **Chat History**: AI assistant sessions are saved per project under `<app-data>/agent_sessions/` and never written into the project folder.

## Writing Workflow

Open a project on desktop or mobile and switch to **Writing** to draft by storyline and chapter. The CLI equivalent is [`ygg novel`](reference/cli.md#novel).

### Equal-Footed Storylines

The client sidebar lists the Initial Storyline (backed by `chapters/`) alongside branch storylines (backed by `branches/<branch-id>/`) as peers with no primary/secondary hierarchy. Each branch storyline stores its own base worldline, base time, history choices, and guideline overrides inside `branch.yaml`.

CLI examples:

```sh
ygg novel init <project> --title "Book Title" --author "Author"
ygg novel new <project> --title "Oath in the Peach Garden" --time "中平01年03月01日" --pov "刘备"
ygg novel branch <project> "no-oath" --title "Separate Paths" --choice "桃园结义:未发生"
ygg novel list <project>
```

### Chapter Anchors

Optional YAML frontmatter at the top of each chapter (or scene) Markdown file accepts canonical English keys (legacy Chinese keys remain supported): `title` (`标题`), `status` (`状态`), `synopsis` (`梗概`), `time` (`时间`), `worldline` (`世界线`), `location` (`地点`), `scene` (`场景`), `pov` (`视角`), `cast` (`出场`), `anchor_event` (`锚点事件`), `target_event` (`目标事件`), and `narrative_order` (`叙事顺序`).

- Setting `time`, `worldline`, and `anchor_event` limits context routing to facts that occurred up to that point so later events do not leak into earlier chapters.
- Setting `pov` to a Character Group ID filters out private knowledge and subjective memories held only by other characters. Leaving it blank uses an omniscient POV.
- HTML comments (`<!-- ... -->`) in chapter text hold author Chapter Beats: they are sent to the model during generation and stripped from word counts and exports.

### Continuity Check

Click **Continuity Check** in the writing toolbar, or run `ygg novel check <project>`, to run five deterministic checks: reference validity, chronological reversal (exempting `flashback`/`倒叙` and `intercut`/`插叙`), character lifecycles, premature future or mutually exclusive events, and branch history-choice consistency. Add `--deep-prompt` to emit a prompt for model-assisted narrative review.

### Sync to Worldbook

After writing new characters, items, or events, click **Sync to Worldbook** (requests fire only after clicking **Start Sync**) to extract lore update proposals from the chapter, preview and validate them, and write approved updates into `worldbook/`. The chapter is then marked with `synced: true` (`已记账: true`) on disk (displayed as **Synced** in the UI). CLI equivalents:

```sh
ygg novel sync-prompt <project> <chapter-rel-path> --out proposal-prompt.txt
ygg novel sync-apply <project> <chapter-rel-path> --proposal proposal.json --dry-run
```

Run `--dry-run` first to review the proposed changes and validation results, then rerun without `--dry-run` to save.

### Export Manuscript

Click **Export** in the writing pane to choose `Markdown`, `TXT`, or `EPUB 3`, scoped to the current storyline, current chapter, all storylines, or a specific branch. CLI equivalent:

```sh
ygg novel export <project> --format epub --scope main --out dist/book.epub
```

## Roleplay Workflow

Open **Roleplay** in the client to start interactive storytelling. The CLI equivalent is [`ygg play`](reference/cli.md#play).

### Three Opening Paths

- **Preset Plan**: Start from an opening plan defined in the Worldbook, choosing either an existing Character Group or a newly created identity.
- **Start from Scratch**: Begin without authoring a Worldbook first by entering a project name, optional setting notes, protagonist, and First Message, with an option to allow dynamic lore additions. CLI: `ygg play sandbox-init <saveId> --spec spec.json`.
- **Import SillyTavern Character Card**: Inspect and convert a standard SillyTavern card (JSON or PNG) with `ygg play inspect <card-file> --out <output-dir>` before starting a session.

### State Maintenance

- **Background State Update**: After each prose reply, the Background Model extracts structured updates separately so command tags stay out of narrative prose.
- **Undo Turn**: Click **Undo Turn** in the client, or run `ygg play undo <saveId> --to <turn>`, to revert the turn's prose, world state, and corresponding lore updates together.
- **Current State Panel**: Displays only facts already known to the active character and hides untriggered events. CLI equivalents: `ygg play status <saveId>` and `ygg play cast <saveId> --present`.
- **Export Sequel Project**: Convert a roleplay save into an editable Worldbook or continuation draft with `ygg play export <saveId> --out <dir>`, adding `--adopt-player`, `--promote-events`, or `--pack` as needed.

## Creative Guidelines

`<project>/guidelines/` stores reusable creative guideline presets shared by writing and roleplay without modifying `worldbook/`.

### Multi-Preset Pool

The pool has three categories with nine built-in read-only baselines (1 Writing Rules, 6 Style Presets, 2 Narrators):

| Category | Built-in Read-Only Presets |
|---|---|
| Writing Rules (`rules/`) | `builtin` (`内置默认`, built-in default) |
| Style Preset (`styles/`) | `冷峻简练` (spare/cool), `轻对话感` (dialogue-light), `电影感慢节奏` (slow cinematic), `古风古典` (classical), `克制悬疑` (restrained suspense), `轻松群像` (light ensemble) |
| Narrator (`narrators/`) | `客观史官` (objective chronicler), `场外吐槽役` (off-stage commentator) |

You can also save **project presets** (`<project>/guidelines/<category>/<name>.md`) and client-wide **global presets**. When names collide, precedence is **project > global > built-in**. Built-in presets are read-only; use **Duplicate Base** in **Manage Presets** to create an editable copy.

### Three-Level Inheritance

Bindings cascade with explicit fallback:

- **Writing**: Project default `guidelines/config.yaml` → book config `novel/book.yaml` → storyline `branches/<branch-id>/branch.yaml`.
- **Roleplay**: Project default `guidelines/config.yaml` → save preferences inside `session.json` (`preferences`).

Setting any binding to `inherit` (shown as **Follow project default**) falls back to the parent level. See [Guidelines & Roleplay Reference](reference/guidelines-and-play.md) for all keys and values.

### Co-Authoring Presets

Describe your preferred style, banned phrasing, narrator tone, or turn pacing to the built-in AI assistant or an external AI Agent, then save and bind the result:

```sh
ygg norms list <project>
ygg norms save <project> 文风 短句白描 --file style.md
ygg norms use <project> --text-norms 内置默认 --style 短句白描
```

### Importing SillyTavern Presets

Open **Manage Presets → Import SillyTavern Preset** to load a SillyTavern Chat Completion preset JSON up to 16 MB. The importer strips top-level `extensions`, unwraps macro variables, and collapses empty placeholders and noise entries, then offers two paths:

1. **AI Cleanup**: Generates a cleanup prompt over the selected entries so a model splits them into `writing_rules` (`文本规范`), `style` (`文风`), and optional `narrator` (`旁白`) drafts for review before saving.
2. **Offline Direct Merge**: Merges selected entries in order directly into a Markdown preset with no model call. CLI equivalent: `ygg norms import-st <project> --file preset.json --save --category 文本规范 --name 自定义规范`.

### Roleplay Preferences

Open **Roleplay Preferences** (CLI: `ygg play config <saveId>`) to adjust per-save settings:

- **Turn Length**: Target word or character count per reply (for example `约 600 字`).
- **Narrative Person**: Perspective such as third person (`第三人称`).
- **Allow Dynamic Lore Additions**: Lets the Background Model propose new characters, locations, or items for confirmation.
- **Show Action Choices**: Strips 2–4 numbered action suggestions after a divider at the end of a reply into clickable buttons above the input box, keeping them out of saved prose.

## Spatial Maps

When a project needs geography, distance calculations, or spatial awareness, declare physical scale in `worldbook/settings/space.yaml` (legacy Chinese `设定/空间.yaml`) using `base_unit`, `unit_conversions`, `time_unit`, `travel_rates`, `default_mode`, and optional `terrain_factors`. Then add 3D `coords`, `channels`, optional `isolated_space`, and optional `basemap` fields under `worldbook/locations/`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/map-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/map-light.png">
  <img alt="Yggdrasill desktop Map view in Gallery White theme" src="../assets/map-light.png">
</picture>

The screenshot shows the layered `天下.svg` base map from *Romance of the Three Kingdoms (Chapters 1–3)* with regional landmarks, routes, scale bar, coordinates, and neighborhood overview.

### Spatial Queries

[`ygg map`](reference/cli.md#map) provides five read-only subcommands:

```sh
ygg map tree <worldbook-dir>
ygg map distance <worldbook-dir> <from-location-id> <to-location-id> --rate <rate-name>
ygg map slice <worldbook-dir> <focus-location-id>
ygg map canvas <worldbook-dir> [parent-location-id]
ygg map validate-svg <svg-file-path>
```

When spatial declarations are present, routing injects the active Location Chain and nearby exits automatically, and Continuity Check flags implausibly fast travel when time units can be converted.

### Base Map Calibration

Inside the client **Map** view, drag location nodes directly to update coordinates and manage offline static-safe SVG or local bitmap base maps stored in `<project>/maps/`. Both two-point calibration, ruler calibration, and manual `[west, south, east, north]` bounds are supported. Run `validate-svg` before saving to verify an SVG contains no scripts, event handlers, or external links.

## Two-Way Linking

Writing and roleplay share one `worldbook/` directory and connect through two commands:

1. **Roleplay from Chapter**: When brainstorming alternate paths, click **Roleplay from Chapter** or run `ygg novel play <project> <chapter-rel-path> --save <saveId>`. It creates a playable save anchored to that chapter's time, worldline, POV, location, and branch history choices.
2. **Adapt from Roleplay**: After reaching a useful scene in roleplay, run **Adapt from Roleplay** or `ygg novel adapt <project> --save <saveId> --from <start-turn> --to <end-turn> --out-chapter <chapter-rel-path>`. Commands and comments are stripped to produce a standard chapter draft tagged with `source_save` (`来源存档`) provenance, ready for review and **Sync to Worldbook**.
