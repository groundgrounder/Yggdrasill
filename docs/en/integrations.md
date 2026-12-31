# External Integrations

If you prefer a graphical workspace, use the Yggdrasill desktop client described in [Quickstart](quickstart.md). The desktop client bundles offline skills and an MCP server and connects directly to Local CLI Agents without separate CLI installation. This page covers working directly from a terminal or external editor (such as Antigravity, Claude Code, Codex, Cursor, or scripts) without opening the GUI.

## Setup

The `ygg` CLI requires `Node.js >= 20`. Send this prompt to an external AI Agent to install `ygg` and the official skills repository [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills):

```text
Read INSTALL.md in https://github.com/groundgrounder/yggdrasill-skills and install the official Yggdrasill skills and ygg CLI for me.
```

To install only a subset, append your focus (for example, writing and roleplay skills only, writing only, worldbuilding only, or including SillyTavern adapter skills). Full steps and rollback instructions live in [`INSTALL.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/INSTALL.md).

<details>
<summary>Manual CLI installation</summary>

```bash
npm install -g github:groundgrounder/Yggdrasill        # Install CLI globally with npm
nix profile add github:groundgrounder/Yggdrasill#ygg   # Install CLI with Nix
npx skills add groundgrounder/yggdrasill-skills        # Install official skills for AI Agents
```

</details>

## Prompt-Driven Workflows

Once the official skills and `ygg` CLI are installed, send any of these prompts to your external AI Agent:

```text
Use ygg play to start a Three Kingdoms roleplay from scratch with me playing Liu Bei.
Use ygg novel to initialize a new fantasy book and draft chapter 1.
Convert my existing setting notes or SillyTavern character card into a standard Worldbook and check it.
```

## Connecting MCP

Run [`ygg mcp`](reference/cli.md#mcp) (or click **Copy MCP Config** in desktop **Settings** to reuse the bundled `yggdrasill-mcp`) to expose Worldbook read/write tools and read-only resources over stdio. The server supports `--read-only` isolation and deferred directory binding for external tools and review workflows.

## Common Commands

| Command | Purpose |
|---|---|
| [`ygg play`](reference/cli.md#play) | Start from scratch or load Worldbooks and Character Cards with multi-save and export support |
| [`ygg novel`](reference/cli.md#novel) | Manage volumes, chapters, branch storylines, Continuity Check, lore sync, and export |
| [`ygg norms`](reference/cli.md#norms) | Manage the `guidelines/` multi-preset pool and import SillyTavern presets |
| [`ygg map`](reference/cli.md#map) | Inspect location trees, compute distances and travel times, extract spatial slices, and validate SVGs |
| [`ygg mcp`](reference/cli.md#mcp) | Run the stdio MCP server with optional read-only isolation and deferred directory binding |
| [`ygg check`](reference/cli.md#check), [`ygg if`](reference/cli.md#if), [`ygg context`](reference/cli.md#context) | Validate Worldbooks, simulate branch impacts, and audit single-turn context budgets |
| [`ygg pack`](reference/cli.md#pack), [`ygg unpack`](reference/cli.md#unpack) | Export or unpack enhanced SillyTavern Character Cards |

See the [CLI Reference](reference/cli.md) for the full parameter dictionary and [Creative Guide](creative-guide.md) for daily workflows.
