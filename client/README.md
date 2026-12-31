<p align="right"><sub><b>English</b> · <a href="README.zh-CN.md">简体中文</a></sub></p>

# Yggdrasill Client (`client/`)

Cross-platform client project for Yggdrasill, built with Flutter and Rust (`flutter_rust_bridge`, `rquickjs`, `rustls`) to provide a unified writing and roleplay workbench on macOS, Linux, Windows, Android, and iOS. For daily creative workflows, see the [Creative Guide](../docs/en/creative-guide.md). For interface and interaction specifications, see [`DESIGN.en.md`](DESIGN.en.md).

## Core Architecture

- **Embedded Pure JS Engine**: At build time, `node client/scripts/prepare-engine.mjs` reuses the root repository's locked `esbuild@0.28.2` to bundle `core/pure.mjs`, generating `client/rust/assets/ygg_pure.generated.js`, `ygg_defaults.generated.json`, `ygg_card_shell.generated.json.gz`, and the sample package `sanguo.generated.zip` without modifying the pure JS kernel source.
- **Bundled Official Skills Library**: At build time, `node client/scripts/prepare-skills.mjs` follows `client/skills-lock.json` to pin [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) (`v0.4.0`, including the optional spatial map skill `ygg-map`) and deterministically packs it into `client/rust/assets/ygg_skills.generated.json.gz` for fully offline verification and on-demand loading by the built-in Agent.
- **Rust Native Runtime (`client/rust/`)**:
  - `src/engine/`: Loads and executes the pure JS engine on a dedicated QuickJS worker thread, providing Worldbook validation, context routing, roleplay, and writing engine capabilities.
  - `src/llm/`: Pure `rustls` OpenAI-compatible SSE client with no OpenSSL dependency, supporting request cancellation, `/models` model-list fetching, reasoning effort (`reasoning_effort`), and `text`, `json_schema`, and `prompt_json` response format switching.
  - `src/agent/`: Built-in dual-track tool-calling AI assistant (native Function Calling with automatic structured-text fallback), supporting progressive skill loading, lightweight Background Model sub-calls, project file reads and writes, read-only access to `reference/` (legacy `来源资料/`; modifications and deletions forbidden), per-turn change summaries, and undo. The client AI assistant hides the `ygg-play` skill and roleplay-turn tools that overlap with the workbench **Roleplay** module, and injects host responsibility boundaries into both the system prompt and new Local CLI sessions.
  - `src/cli_agent/`: Desktop Local CLI Agent dual-protocol runtime (standard ACP and Codex `app-server` protocols), supporting automatic detection of common CLI tools and custom command configuration, connection tests, model-list and reasoning-effort caching, a dedicated user-question channel (separate from tool execution approval; pauses for user input even under "Auto-Allow" and "Read-Only" permission levels, and never persists password answers to session history), three-state proxy settings, and a machine-local config file (`cli_agents.json`, excluded from WebDAV cross-device sync).
  - `src/mcp/` (and `src/bin/yggdrasill_mcp.rs`): Bundled `yggdrasill-mcp` helper exposing stdio read/write tools for Worldbooks, roleplay, writing, creative guidelines, and spatial maps, read-only file inspection tools (`list_files`, `search_files`, `read_file`, with line-paginated reading of `reference/` / legacy `来源资料/` and no generic file-write tool), and read-only resources for the creative guide, project instructions, and skills catalog. It supports `--read-only` mode, `--client-assistant` mode (hides `ygg-play` and roleplay-turn tools and includes host boundary notes in `yggdrasill://guide`), and deferred directory binding. Desktop Local CLI Agents automatically attach `--client-assistant`, while standalone external `yggdrasill-mcp` connections retain the full tool and skill set.
  - `src/api/`: `flutter_rust_bridge` v2 bridge layer.
- **Flutter Workbench UI (`client/lib/`)**:
  - **Desktop Multi-Pane Workbench**: Integrated transparent macOS titlebar with vertically centered traffic lights, recursive multi-pane tab groups, persistent left panels (**Writing**, **Roleplay**, **World**, **Files**, **Tools**), visual views (**Event Tree**, **Relationship Graph**, **Character Profiles**, **What-If**, **Context Preview**, **Map**), and a right-hand built-in AI assistant sidebar. The **Files** panel browses `author/` and read-only `reference/` (legacy `作者资料/` and `来源资料/`; source files over 512 KB preview the first 256 KB), with **Import Source Material** and desktop **Open Containing Folder** actions.
  - **Mobile Dual-Mode UI**: OS-routed **My Projects** bookshelf, dual-mode **Writing** / **Roleplay** workspace, and a full-screen AI assistant.
  - **Theme Visuals**: **Gallery White** (default, single-plane hairline grid and pixel-matrix world-tree welcome masthead) and **Warm Paper** (book-page planes), each with orthogonal light and dark modes selectable in **Settings**.
  - **Model Settings**: Common providers can be chosen from a dropdown. On desktop, both the main model and the separate Background Model can switch between an OpenAI-compatible API endpoint and a Local CLI Agent. Settings auto-save as you edit, with model-list refresh and reasoning-effort controls.
  - **Roleplay Opening**: After picking an opening plan, choose a character from the Worldbook or define a new character identity. Confirming creates the save and opens the **Roleplay** view.
  - **First-Run Onboarding**: On first launch, onboarding walks through the workbench, model configuration, and starting to create, ending with options to open the sample project or enter the workbench.
  - **Multi-Session History**: The AI assistant stores multiple sessions per project in the app data directory (outside the project folder), supporting title and body search, backend filtering, inline rename, delete protection while running, inline permission approval cards, inline interactive question cards (single-select, custom "Other" input, multi-select, yes/no toggle, numeric, and masked password inputs), and continuation across both backends.
  - **Markdown Rendering**: Shared widget `YggMarkdownView` (`lib/widgets/ygg_markdown_view.dart`) offers lightweight native rendering in two modes: `agent` (AI assistant messages and collapsible thinking blocks, with code copy buttons, tables, and relative project-file links) and `prose` (roleplay body with bold/italic, blockquotes, and scene breaks).
  - **Copy Governance Gate**: `lib/l10n/copy-glossary.json` and `test/copy_governance_test.dart` enforce terminology, punctuation, single-point labels, and `YggIcons` linear icon coverage.
- **Four-Platform App Icons**: `node client/scripts/generate-app-icons.mjs` (supports `--check`) deterministically generates the pixel-matrix world-tree launcher icons: macOS 27 layered `AppIcon.icon` bundle and fallback PNGs, full-bleed Linux `hicolor` PNGs, multi-resolution Windows `.ico`, and Android legacy `mipmap`, adaptive, and monochrome icon XMLs.

## Cloud Sync

In **Settings → Cloud Sync**, enter your WebDAV URL, credentials, and sync passphrase, then test the connection. Settings and API keys are always encrypted with a PBKDF2-derived key and AES-256-GCM. Enabling **Encrypt project contents** also encrypts in-app project files. Use the same sync passphrase across all devices.

In-app projects sync bidirectionally by file change, keeping conflict copies when needed. Local desktop folders can upload a directly openable ZIP snapshot via **Back Up Now** or clone into an independent in-app project via **Enable Sync**. Cloud backups can be restored as a new project from **Cloud Backups**.

## Linux Client

With Nix Flakes enabled, Linux users can run or install the desktop client directly:

```sh
nix run github:groundgrounder/Yggdrasill
nix profile add github:groundgrounder/Yggdrasill
```

## Packaging & Distribution

- **Linux Packages**: The release workflow runs `client/linux/packaging/package-linux.sh --arch <x64|arm64>` on `ubuntu-22.04` (`x64`) and `ubuntu-22.04-arm` (`arm64`), producing `*-linux-x64.{deb,rpm,tar.gz}` and `*-linux-arm64.{deb,rpm,tar.gz}`. The `.deb` and `.rpm` packages install the client and bundled `yggdrasill-mcp` helper into `/opt/yggdrasill/` alongside the `/usr/bin/yggdrasill` launcher script, desktop entry, and multi-size icons.
- **Windows Installer**: The Inno Setup 6 script lives at `client/windows/installer/yggdrasill.iss` and accepts `/DArchAllowed=` to target the desired architecture (default `x64compatible`; `arm64` builds pass `arm64`). Release workflows build on `windows-2025` (`x64`) and `windows-11-arm` (`arm64`) to produce standard installers (`*-windows-x64-setup.exe`, `*-windows-arm64-setup.exe`) and portable archives (`*-windows-x64.zip`, `*-windows-arm64.zip`), each bundling matching MSVC CRT DLLs (`x64`: `vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140.dll`; `arm64`: `vcruntime140.dll`, `msvcp140.dll`, plus `vcruntime140_1.dll` if present) and `yggdrasill-mcp.exe`.
- **Android Release Signing**: Uses `--split-per-abi` to build two 64-bit APKs: `*-android-arm64.apk` (`arm64-v8a`) and `*-android-x64.apk` (`x86_64`). `client/android/app/build.gradle.kts` reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` for Release signing, with `ANDROID_REQUIRE_RELEASE_SIGNING=true` failing fast when parameters are missing. `AndroidManifest.xml` sets `android:allowBackup="false"`.
- **macOS Desktop Bundle**: `client/macos/Flutter/Flutter-Release.xcconfig` and `client/macos/Podfile` map the host build architecture (including virtualized `arm64e`) via Xcode conditional `YGG_HOST_ARCH_$(NATIVE_ARCH_ACTUAL)` to a single-architecture `arm64` or `x86_64` build. Release workflows build on `macos-latest` (`arm64`) and `macos-15-intel` (`x64`) to produce `*-macos-arm64.dmg` and `*-macos-x64.dmg`. `client/lib/main.dart` enables `FilePicker.skipEntitlementsChecks()` on desktop for unsandboxed distribution. Release workflows place the helper binary at `Contents/Helpers/yggdrasill-mcp`, applying bundle-level ad-hoc signing and verifying `Release.entitlements` when Developer ID credentials are absent.

## Preparing Build Assets

Run from the repository root:

```sh
npm ci
node client/scripts/prepare-engine.mjs
node client/scripts/prepare-skills.mjs
```

To regenerate the bundled skills lockfile and offline archive after bumping the pinned commit, or to regenerate app icons for all four platforms:

```sh
node client/scripts/prepare-skills.mjs --refresh
node client/scripts/generate-app-icons.mjs
```

## Rust Local Checks

Run inside `client/rust/`:

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo tree -i openssl-sys
cargo test
```

`cargo tree -i openssl-sys` must return no matches, confirming pure `rustls` dependencies. To run the Release-mode Dart FFI smoke test, first run `cargo build --release` in `client/rust/`.

## Flutter Local Checks

Run inside `client/`:

```sh
flutter pub get
flutter gen-l10n
flutter analyze
flutter test -r expanded
YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart -r expanded
```

`flutter test` includes the `copy_governance_test.dart` copy governance gate. `YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart` exercises Dart-to-Rust FFI calls against the Release dynamic library and verifies reading the bundled `yggdrasill-skills` (`v0.4.0`) catalog.
