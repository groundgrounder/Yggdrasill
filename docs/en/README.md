# Yggdrasill Documentation

[简体中文](../README.md)

Yggdrasill is an AI writing and roleplay workbench built on an open plain-text Worldbook (*lorebook / story bible*) and a deterministic world-state engine. Native clients for macOS, Windows, Linux, Android, and iOS, together with the `ygg` CLI, keep long-form writing, interactive roleplay, visual views, and AI assistants aligned on a single project.

The official AI Agent skills library (`v0.3.5`, including the optional spatial map skill `ygg-map`) is maintained separately at [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills).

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
| [Author Guide (Chinese)](../作者指南.md) | Layered Worldbook authoring workflow, event tree checks, scoped edits, and optional SillyTavern export |
| [Writing Rules (Chinese)](../写作规范.md) | Wording rules, entry granularity, character profiles, event structure, and state boundaries |

## Engine Mechanics

For readers who want to understand the deterministic world-state engine and compatibility export layer.

| Document | Contents |
|---|---|
| [Overview / 00 (Chinese)](../00-概述.md) | Problems Yggdrasill solves, core design, and current project status |
| [Worldbook / 01 (Chinese)](../01-世界书.md) | Runtime reads/writes, five-layer model, declarations, and directory conventions |
| [Characters / 02 (Chinese)](../02-角色.md) | Character groups, variants, abilities, profiles, initialization, and the player |
| [Events / 03 (Chinese)](../03-事件.md) | Time, prerequisites, branches, mutations, confirmation, event trees, event arcs, `if` lines, and openings |
| [Protocol / 04 (Chinese)](../04-协议.md) | Session state, evaluation, history resolution, timeline sealing, writes, commands, exclusions, and sampling |
| [Routing / 05 (Chinese)](../05-路由.md) | Context assembly, present characters, mentions, entries, experiences, candidates, rendering, and audits |
| [SillyTavern Adapter / 06 (Chinese)](../06-酒馆适配.md) | Optional SillyTavern export extension (model roles, turn timing, background state updates, packing, openings, floor records, and compatibility upgrades) |

## Reference Manuals

For looking up fields, checker rules, terminology, and CLI arguments.

| Document | Contents |
|---|---|
| [Worldbook Reference (Chinese)](../参考/世界书.md) | Directories, files, IDs, declarations, field syntax, wording checks, templates, provenance records, and staging manifests |
| [Character Reference (Chinese)](../参考/角色.md) | Ability dimensions, skill availability, character groups, variants, profile entries, basic info, and Character Voice & Persona |
| [Event Reference (Chinese)](../参考/事件.md) | Events, branches, conditions, mutations, Character Perspectives, event arcs, opening options, and opening plans |
| [Protocol Reference (Chinese)](../参考/协议.md) | Session skeleton, effective event states, commands, timeline sealing, exclusion checks, and sampling |
| [Routing Reference (Chinese)](../参考/路由.md) | Context layout, output fields, audits, runtime parameters, and wrapper tags |
| [Writing Directory Reference (Chinese)](../参考/%E5%B0%8F%E8%AF%B4.md) | `小说/` layout, natural sorting, YAML frontmatter, comment stripping, and `ygg novel` subcommand contract |
| [Guidelines & Roleplay Reference (Chinese)](../参考/规范与扮演.md) | `规范/` preset pool, three-level inheritance, SillyTavern preset sanitization, save layout, and action-choice stripping |
| [Check Rules (Chinese)](../参考/检查规则.md) | Checker rule names, CLI error codes, protocol codes, and adapter error codes |
| [CLI Reference (Chinese)](../参考/命令.md) | `ygg` subcommands ([`ygg play`](../参考/命令.md#play), [`ygg novel`](../参考/命令.md#novel), [`ygg norms`](../参考/命令.md#norms), [`ygg map`](../参考/命令.md#map), [`ygg mcp`](../参考/命令.md#mcp)), pack/unpack, and scoped edit checklists |
| [Glossary](glossary.md) | Shared terminology and unified wording across specifications, docs, and UI |

## Engineering Notes

For understanding the client architecture, interface guidelines, optional SillyTavern preset, and release history.

| Document | Contents |
|---|---|
| [Client README (Chinese)](../../client/README.md) | Flutter and Rust cross-platform workbench architecture, built-in AI assistant, and local self-checks |
| [Design Guidelines (Chinese)](../../client/DESIGN.md) | Desktop and mobile color, typography, layout, interaction standards, and theme baseline |
| [Preset Notes (Chinese)](../../presets/README.md) | Core prompts and optional modules in `presets/yggdrasill.json` (optional Chat Completion preset for SillyTavern) |
| [Changelog (Chinese)](../../CHANGELOG.md) | Public changes, fixes, compatibility fingerprints, and release artifacts |
