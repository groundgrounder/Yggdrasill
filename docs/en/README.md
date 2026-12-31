# Yggdrasill Documentation

[简体中文](../README.md)

Yggdrasill is an AI writing and roleplay workbench built on an open plain-text Worldbook (*lorebook / story bible*) and a deterministic world-state engine. Native clients for macOS, Windows, Linux, Android, and iOS, together with the `ygg` CLI, keep long-form writing, interactive roleplay, visual views, and AI assistants aligned on a single project.

The official AI Agent skills library (`v0.4.0`, including the optional spatial map skill `ygg-map`) is maintained separately at [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills).

## Onboarding Guides

For creators getting started and using Yggdrasill for daily writing and roleplay.

| Document | Contents |
|---|---|
| [Overview](overview.md) | Cross-platform workbench UI, writing and roleplay coordination, visual views, AI assistant, and cloud sync |
| [Quickstart](quickstart.md) | Download the client, connect an API or Local CLI model, and finish your first session |
| [Creative Guide](creative-guide.md) | Project layout, writing workflow, roleplay workflow, creative guidelines, spatial maps, and two-way linking |
| [External Integrations](integrations.md) | Install the CLI and official skills in an external AI Agent or terminal and connect the stdio MCP server |

## Worldbook Authoring

For creators building, checking, and maintaining structured Worldbooks over time.

| Document | Contents |
|---|---|
| [Author Guide](authoring-guide.md) | Layered Worldbook authoring workflow, event tree checks, scoped edits, and optional SillyTavern export |
| [Writing Rules](writing-style-rules.md) | Wording rules, entry granularity, character profiles, event structure, and state boundaries |

## Engine Mechanics

For readers who want to understand the deterministic world-state engine and compatibility export layer.

| Document | Contents |
|---|---|
| [Overview / 00](00-architecture.md) | Problems Yggdrasill solves, core design, and current project status |
| [Worldbook / 01](01-worldbook.md) | Runtime reads/writes, five-layer model, declarations, and directory conventions |
| [Characters / 02](02-characters.md) | Character groups, variants, abilities, profiles, initialization, and the player |
| [Events / 03](03-events.md) | Time, prerequisites, branches, mutations, confirmation, event trees, event arcs, `if` lines, and openings |
| [Protocol / 04](04-protocol.md) | Session state, evaluation, history resolution, timeline sealing, writes, commands, exclusions, and sampling |
| [Routing / 05](05-routing.md) | Context assembly, present characters, mentions, entries, experiences, candidates, rendering, and audits |
| [SillyTavern Adapter / 06](06-sillytavern-adapter.md) | Optional SillyTavern export extension (model roles, turn timing, background state updates, packing, openings, floor records, and compatibility upgrades) |

## Reference Manuals

For looking up fields, checker rules, terminology, and CLI arguments.

| Document | Contents |
|---|---|
| [Worldbook Reference](reference/worldbook.md) | Directories, files, IDs, declarations, field syntax, wording checks, templates, provenance records, and staging manifests |
| [Character Reference](reference/characters.md) | Ability dimensions, skill availability, character groups, variants, profile entries, basic info, and Character Voice & Persona |
| [Event Reference](reference/events.md) | Events, branches, conditions, mutations, Character Perspectives, event arcs, opening options, and opening plans |
| [Protocol Reference](reference/protocol.md) | Session skeleton, effective event states, commands, timeline sealing, exclusion checks, and sampling |
| [Routing Reference](reference/routing.md) | Context layout, output fields, audits, runtime parameters, and wrapper tags |
| [Writing Directory Reference](reference/novel.md) | `novel/` layout, natural sorting, YAML frontmatter, comment stripping, and `ygg novel` subcommand contract |
| [Guidelines & Roleplay Reference](reference/guidelines-and-play.md) | `guidelines/` preset pool, three-level inheritance, SillyTavern preset sanitization, save layout, and action-choice stripping |
| [Check Rules](reference/checker-rules.md) | Checker rule names, CLI error codes, protocol codes, and adapter error codes |
| [CLI Reference](reference/cli.md) | `ygg` subcommands ([`ygg play`](reference/cli.md#play), [`ygg novel`](reference/cli.md#novel), [`ygg norms`](reference/cli.md#norms), [`ygg map`](reference/cli.md#map), [`ygg mcp`](reference/cli.md#mcp)), pack/unpack, and scoped edit checklists |
| [Glossary](glossary.md) | Shared terminology and unified wording across specifications, docs, and UI |

## Engineering Notes

For understanding the client architecture, interface guidelines, optional SillyTavern preset, and release history.

| Document | Contents |
|---|---|
| [Client README](../../client/README.md) | Flutter and Rust cross-platform workbench architecture, built-in AI assistant, and local self-checks |
| [Design Guidelines](../../client/DESIGN.en.md) | Desktop and mobile color, typography, layout, interaction standards, and theme baseline |
| [Preset Notes](../../presets/README.md) | Core prompts and optional modules in `presets/yggdrasill.json` (optional Chat Completion preset for SillyTavern) |
| [Changelog](../../CHANGELOG.md) | Public changes, fixes, compatibility fingerprints, and release artifacts |
