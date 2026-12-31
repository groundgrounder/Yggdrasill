<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-en-dark.svg">
    <img alt="Yggdrasill — Create stories, create worlds." src="docs/assets/hero-en-light.svg" width="100%">
  </picture>
</p>

<p align="right"><sub><a href="README.zh-CN.md">简体中文</a></sub></p>

<p align="center">
  <a href="https://groundgrounder.github.io/Yggdrasill/#doc=docs/en/quickstart.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-quickstart-en-dark.svg"><img alt="Quickstart — Install the app, connect models &amp; start" src="docs/assets/card-quickstart-en-light.svg" width="31.8%"></picture></a>&nbsp;<a href="https://groundgrounder.github.io/Yggdrasill/#doc=docs/en/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-docs-en-dark.svg"><img alt="Documentation — Guides, engine mechanics &amp; reference" src="docs/assets/card-docs-en-light.svg" width="31.8%"></picture></a>&nbsp;<a href="https://github.com/groundgrounder/yggdrasill-skills"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-skill-en-dark.svg"><img alt="Skills — Official AI Agent skills library" src="docs/assets/card-skill-en-light.svg" width="31.8%"></picture></a>
</p>

Yggdrasill is a cross-platform AI writing and roleplay workbench for **macOS**, **Windows**, **Linux**, **Android**, and **iOS**. It runs on an open plain-text Worldbook (*lorebook / story bible*) and a deterministic world-state engine so long-form writing, interactive roleplay, visual views, and AI assistants operate on a single source of truth.

## Repository Structure

```text
Yggdrasill/
├── core/              # Deterministic core engine (protocol, condition evaluation, routing, what-if simulation, spatial maps, roleplay, writing, and creative guidelines)
├── checker/           # Static checker and sampling verifier
├── cli/               # ygg CLI tool and stdio MCP server
├── client/            # Cross-platform native client (Flutter + Rust / QuickJS, with desktop Local CLI Agent and bundled MCP)
├── adapter/           # SillyTavern compatibility export extension, pack/unpack, and smoke scripts
├── presets/           # optional Chat Completion preset for SillyTavern
├── examples/camelot/  # Public-domain pure-English sample Worldbook (The Rise of Camelot) and demo SVG maps
├── examples/three-kingdoms/ # Public-domain Chinese sample Worldbook (Romance of the Three Kingdoms) and demo SVG maps
├── docs/              # Quickstart, specification documents, authoring guides, writing rules, and reference tables
└── test/              # Automated test suite
```

## License

This project is released under the [GNU Affero General Public License v3.0 (`AGPL-3.0-only`)](LICENSE). See [NOTICE](NOTICE) for copyright and attribution statements.

- **Open Source Use**: You may use, modify, and distribute this repository under the terms of `AGPL-3.0-only`.
- **Commercial Dual-Licensing**: If you wish to use this repository in closed-source software, closed-source commercial distribution, or a closed-source online service, open an issue or contact the copyright holder (`groundgrounder`) for a written commercial license.
- **Creator Content Copyright Disclaimer**: Novels, Worldbooks, character profiles, event definitions, and other original works created with Yggdrasill belong solely to their creators and are not subject to this repository's `AGPL-3.0-only` license.
- **Historical Versions**: The license change applies to commits made from the license-change commit onward. Earlier commits remain under the Apache-2.0 license under which they were published.
