# Quickstart

Yggdrasill is an AI writing and roleplay workbench built on an open plain-text Worldbook (*lorebook / story bible*). One Worldbook serves both interactive roleplay and long-form writing. Install the client to begin.

## Download and Install

Download the package for your platform from [Releases](https://github.com/groundgrounder/Yggdrasill/releases).

| Platform | Packages |
|---|---|
| macOS | `arm64`, `x64` `.dmg` |
| Windows | `x64`, `arm64` `-setup.exe` installer, `*.zip` portable archive |
| Linux | `x64`, `arm64` `.deb`, `.rpm`, `.tar.gz` |
| Android | `arm64` (phones and tablets), `x64` (emulators) `.apk` |

For iOS builds and building from source, see the [Client README (Chinese)](../../client/README.md).

<details>
<summary>macOS first-launch prompt and Linux Nix Flake installation</summary>

The macOS bundle uses ad-hoc signing. If Gatekeeper blocks the first launch, open **System Settings → Privacy & Security** and click **Open Anyway**, or run in Terminal:

```bash
xattr -dr com.apple.quarantine /Applications/Yggdrasill.app
```

Linux users can also run or install the desktop client through Nix Flakes:

```bash
nix run github:groundgrounder/Yggdrasill            # Run desktop client
nix profile add github:groundgrounder/Yggdrasill    # Install desktop client
```

</details>

## Connect a Model

After launching the client, connect a model using either option (you can switch later in **Settings**):

- **API Endpoint**: Choose a provider preset and enter an API key. Supports fetching available models and adjusting reasoning effort tiers.
- **Local CLI (Desktop)**: If Antigravity, Claude Code, Codex, OpenCode, Gemini CLI, or another supported tool is already installed and signed in on your machine, switch to **Local CLI** in **Settings** or at the top of the AI assistant and pick the matching preset. No API key or separate CLI install is required.

Once connected, open the bundled public-domain sample *Romance of the Three Kingdoms (Chapters 1–3)* or create a new project. Worldbook entries are routed dynamically for each scene.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/workbench-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/workbench-light.png">
  <img alt="Yggdrasill desktop workbench running the public-domain Three Kingdoms sample" src="../assets/workbench-light.png">
</picture>

The desktop client opens the public-domain sample with writing and roleplay panes side by side in the Gallery White theme. [Light theme](../assets/workbench-light.png) · [Dark theme](../assets/workbench-dark.png)

## Start Creating

- **Roleplay**: Open **Roleplay**, choose an opening plan, or start from scratch. **Roleplay Preferences** controls Writing Rules, Style Preset, Narrator, and Action Choices, including stripping numbered choices at the end of a reply into clickable buttons. **Manage Presets → Import SillyTavern Preset** imports SillyTavern Chat Completion presets.
- **Writing**: Open **Writing** to draft across chapters and branch storylines, then run Continuity Check to catch setting conflicts. Sync new lore back to the Worldbook at the end of a chapter, and export to Markdown, TXT, or EPUB 3.
- **Built-in AI Assistant**: Official skills (`v0.3.5`) ship offline on desktop. When using a Local CLI, the bundled MCP server attaches automatically to help construct Worldbooks, draw spatial maps, or co-author presets. Sessions support inline question prompts, permission confirmations, change review and restore, and searchable per-project history. For cross-device sync, enable WebDAV encryption in **Settings**.

## Next Steps

- Explore the workbench UI, visual views, and feature set: [Overview](overview.md)
- Learn daily writing, roleplay, creative guidelines, and spatial maps: [Creative Guide](creative-guide.md)
- Check where projects, saves, and app data are stored: [Storage Locations](creative-guide.md#storage-locations)
- Build your own Worldbook: [Author Guide (Chinese)](../作者指南.md), [Writing Rules (Chinese)](../写作规范.md)
- Look up CLI flags, writing directories, and guideline fields: [CLI Reference (Chinese)](../参考/命令.md), [Writing Directory Reference (Chinese)](../参考/%E5%B0%8F%E8%AF%B4.md), [Guidelines & Roleplay Reference (Chinese)](../参考/规范与扮演.md)
- Read the engine specifications: [Documentation Index](README.md), [Engine Overview (Chinese)](../00-概述.md)
- Export a SillyTavern Character Card (optional): [SillyTavern Adapter (Chinese)](../06-酒馆适配.md), [Preset Notes (Chinese)](../../presets/README.md)
- Build from source and run local tests: [Client README (Chinese)](../../client/README.md)
- Work from a terminal or external editor without the GUI: [External Integrations](integrations.md)
