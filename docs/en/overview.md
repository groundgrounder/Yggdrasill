# Overview

Yggdrasill is a cross-platform creative application for long-form writing and interactive roleplay. It runs on macOS, Windows, Linux, Android, and iOS under the `AGPL-3.0-only` license. Built on a local, open plain-text Worldbook (*lorebook / story bible*), its deterministic world-state engine manages timelines, stage-based character profiles, event causality, and spatial coordinates so chapter writing and branching roleplay share one set of facts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/workbench-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/workbench-light.png">
  <img alt="Yggdrasill desktop workbench in Gallery White theme with split writing and roleplay panes" src="../assets/workbench-light.png">
</picture>

The desktop client defaults to the Gallery White theme. The screenshot shows side-by-side writing and roleplay panes open on the public-domain sample *Romance of the Three Kingdoms (Chapters 1–3)*.

## Workbench Interface

The client adapts its layout to each operating system so the same project stays readable across screen sizes.

- **Desktop**: Five persistent left-rail panels cover **Writing**, **Roleplay**, **World**, **Files**, and **Tools**. The **Files** panel displays `author/` (author notes) and read-only `reference/` (source material), with actions to import source material and open the containing folder. The center workspace splits horizontally or vertically into tabbed panes so chapters, roleplay sessions, visual views, and Worldbook files can sit side by side. A collapsible AI assistant occupies the right side. Appearance defaults to the Gallery White theme, with Warm Paper available as a light/dark-orthogonal alternative.
- **Mobile**: Launches into the **My Works** bookshelf. Opening a project switches between writing and roleplay views, while the AI assistant opens full screen for continuing chapters or advancing turns on phones and tablets.

## Long-Form Writing

The writing module stores manuscripts as plain-text directories and trims Worldbook context around each chapter anchor before calling a model.

- **Storylines**: The Initial Storyline and any branch storylines sit at the same level, each storing its own base time, base worldline, history choices, and guideline overrides. You can maintain multiple plot branches on top of the same Worldbook.
- **Chapter Anchors**: Each chapter can declare a time, worldline, location, anchor event, and Point of View (POV) character. During context assembly, the engine reads only facts that occurred up to that point and hides future events plus private knowledge belonging to other characters. HTML comments in the body record author Chapter Beats for generation only and are stripped on export.
- **Continuity Check**: Built-in deterministic checks catch broken references, chronological reversals (exempting flashbacks and interludes), character lifecycle conflicts, premature future or mutually exclusive events, and mismatches against branch history choices. When spatial scales and travel speeds are declared, it also flags implausibly fast travel between chapters.
- **Sync to Worldbook**: After drafting new characters, items, or events, extract lore update proposals from the chapter, preview them through validation to confirm zero new errors, write them back to the Worldbook, and mark the chapter as synced.
- **Manuscript Export**: Export the current chapter, current storyline, a chosen branch, or all storylines as Markdown, TXT, or EPUB 3.

## Interactive Roleplay

The roleplay module lets the narrative model focus solely on prose each turn while the background model and engine maintain state.

- **Opening Paths**: Start from a Worldbook preset plan (taking over an existing character or creating a new identity), start from scratch by filling in a brief setting and protagonist without building a Worldbook first, or import a standard SillyTavern Character Card (JSON or PNG) and convert it before playing.
- **State Maintenance**: After each prose reply, the Background Model independently extracts structured state changes so command tags never leak into the story. **Undo Turn** reverts the turn's prose, world state, and corresponding lore updates together. The **Current State** sidebar shows only facts known to the active character and hides future events. **Roleplay Preferences** lets each save adjust style, turn length, narrative person, and narrator, and strip numbered action choices at the end of replies into clickable buttons.
- **Writing Integration**: From any writing chapter, **Roleplay from Chapter** creates a save anchored to that chapter's time, worldline, POV, location, and branch history choices to test alternate directions. Satisfactory turn ranges can be adapted back into standard chapter drafts or exported as a sequel project.

## Visual Views

The desktop **World** panel provides read-only inspection and interactive editing views over complex world data.

- **Event Tree**: Shows causal prerequisite paths, branch flows, and event time windows with switchable display densities.
- **Relationship Graph**: Maps connections between characters for reviewing factions and ties.
- **Character Profiles**: Compares a character's profile changes across stages in chronological order to catch cross-stage drift.
- **What-If Simulation**: Compares downstream outcomes when switching opening choices or event branches to measure ripple effects.
- **Context Preview**: Displays the exact context assembled for a scene, character counts per section, and budget evictions.
- **Map**: Plots location hierarchies, spatial coordinates, and routes on a validated offline static-safe SVG or local bitmap base map, with drag-to-adjust coordinates, two-point calibration, and ruler calibration.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/map-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/map-light.png">
  <img alt="Yggdrasill desktop Map view in Gallery White theme" src="../assets/map-light.png">
</picture>

The desktop **Map** view displays the layered static-safe SVG terrain base map, coordinates, and routes from the public-domain sample *Romance of the Three Kingdoms (Chapters 1–3)*.

## AI Assistant

The built-in AI assistant handles authoring support and Worldbook maintenance, kept distinct from interactive roleplay.

- **Model Connections**: Configure OpenAI-compatible API endpoints and keys for common providers, or switch on desktop to a locally installed and signed-in CLI Agent (such as Antigravity, Claude Code, Codex, OpenCode, or Gemini CLI) with the bundled MCP server attached automatically and no extra API key entry.
- **Bundled Skills**: Official authoring skills (`v0.4.1`) ship offline inside the client, covering Worldbook construction, spatial map drafting, creative guideline presets, and writing collaboration. Roleplay turns stay in the **Roleplay** module.
- **Multi-Session History**: Conversations are saved per project with keyword search, backend filtering, inline question cards, tool permission prompts, and per-turn change review and restore.

## Cloud Sync

For multi-device use, configure a self-hosted WebDAV endpoint under **Settings → Cloud Sync**. Settings, API keys, and optional project data are encrypted end to end with a PBKDF2-derived key and `AES-256-GCM` using one sync passphrase. In-app projects sync bidirectionally on file changes and preserve conflict copies when edited on multiple devices. Local folder projects on desktop can upload cloud backup snapshots or convert into synced projects for restoration elsewhere.

## Open Format

Every project is a plain-text directory separating Worldbook data, manuscripts, creative guideline presets, saves, and static base maps, ready for external text editors or Git. The `ygg` CLI, standard stdio MCP server, and official skills repository let external terminals and editors work on the same folder. SillyTavern Character Card packing and unpacking are available when you need compatibility with that ecosystem.

## Next Steps

- Install the client, connect a model, and try the sample project: [Quickstart](quickstart.md)
- Learn the project layout, writing, roleplay, creative guidelines, and maps: [Creative Guide](creative-guide.md)
- Build a structured Worldbook layer by layer: [Author Guide](authoring-guide.md)
- Connect the CLI, skills, and MCP server from a terminal or external Agent: [External Integrations](integrations.md)
- Understand the deterministic engine design and status: [Engine Overview](00-architecture.md)
