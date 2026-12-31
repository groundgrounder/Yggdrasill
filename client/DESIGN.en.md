<p align="right"><sub><b>English</b> · <a href="DESIGN.md">简体中文</a></sub></p>

# Yggdrasill Client Design Guidelines (`DESIGN.en.md`)

> This document records decisions `D-2026-12-08-04`, `D-2026-12-09-01`, `D-2026-12-09-02`, `D-2026-12-09-03`, `D-2026-12-09-04`, `D-2026-12-09-05`, `D-2026-12-09-06`, `D-2026-12-09-07`, `D-2026-12-10-01`, `D-2026-12-10-05`, `D-2026-12-11-01`, `D-2026-12-11-02`, `D-2026-12-14-02`, `D-2026-12-26-02`, and `D-2026-12-26-03` as the shared baseline for desktop and mobile interfaces under `client/`.

---

## 1. Product Positioning

- **App Positioning**: Yggdrasill is an AI writing and roleplay workbench for creators. Inside the app, the product uses the single name `Yggdrasill` without bilingual stacking or tagline subtitles. Writing, roleplay, and world visualizations carry equal weight.
- **Interaction Principles**:
  - Favor familiar native desktop conventions (integrated titlebar, native menu bar, standard shortcuts, recursive multi-pane tab groups, and a 24 px bottom status bar).
  - **Same action, same shape**: Controls on the same bar share consistent height, corner radius, fill hierarchy, and icon stroke weight; never mix mismatched control styles in one toolbar.
  - **Restrained motion**: State transitions and hover feedback use `150–200 ms` ease-out curves with no decorative entrance animations or glow effects.
  - **Complete interactive states**: Interactive controls provide clear `default / hover / focus / active / disabled` feedback, and empty states offer direct, actionable next steps.

---

## 2. Color System

The interface avoids pure white `#FFFFFF`, pure black `#000000`, default Material 3 purple-tinted surfaces (`surfaceTint` is always `Colors.transparent`), heavy drop shadows, and decorative green or rainbow tags. The app provides two presets—**Gallery White** (default, single-plane `1 px` hairline grid) and **Warm Paper** (second preset, borderless flat book pages)—both using achromatic ink/paper primary accents. Under **Settings → Reading**, **Theme Style** (`Gallery White | Warm Paper`) and **Appearance** (`Light | Dark | System`) switch orthogonally and persist independently (`D-2026-12-26-02`):

- **Surface Strategies**:
  - **Gallery White (`YggThemePreset.gallery`, default)**: Titlebar, left rail, sidebars, and main workspace share a single plane (light `#FAFAF8`, dark `#0D1117`) partitioned by `1 px` `borderSubtle` hairlines (opaque slate `#1E2631` in dark mode). `OutlinedButton` uses a transparent background with a `borderStrong` hairline, `YggCard` draws a `1 px` `borderSubtle` border by default, the selected item in `YggSegmentedControl` adds a `1 px` `borderSubtle` border, and `YggPill` uses sharp `3.5 px` corners.
  - **Warm Paper (`YggThemePreset.paper`, preserved)**: Preserves subtly layered cream paper and deep charcoal planes with borderless flat controls; `hover / focus / active / selected` states use `surfaceSubtle`, `surfaceElevated`, and `accentPrimarySoft`, and `YggPill` stays `999 px` capsule-shaped.
- **Color Ratio Discipline (90-9-1)**:
  - **90% neutral paper and ink ramp**: Welcome and mobile project badges/icons, writing metadata chips (**Initial Storyline** / time / **Perspective**), **Opening**, **Edit | Read** segmented bar, selected state on the 56 px left rail, selected **Event Tree** node border and neutral **Open Source** button, zero-count **What-If Simulation** badges, and the zero-error status dot in the bottom bar all stay in the neutral ramp.
  - **9% primary action buttons (solid ink/paper)**: Reserved strictly for the current screen's primary button (**New Project** on welcome/mobile screens, roleplay send button, dialog primary confirm button), rendered flat (Gallery White light `#141413` / dark `#E6EDF3`; Warm Paper light `#22201D` / dark `#EDEAE2`).
  - **1% real semantic colors**: Reserved strictly for real errors (`semanticError`), dirty/unsaved dots and external edits or review warnings (`semanticWarning`), added lines in change comparisons, and **What-If Simulation** counts greater than 0.
  - **Domain color consolidation**: YAML highlighting (`yamlKey` / `yamlNumber`), error-line soft tint (`semanticErrorSoft`), map surface colors (`mapWater` / `mapLand` / `mapBorder` / `dotGrid`), terminal background (`terminalBackground`), and modal scrim (`scrim`) all live in `YggThemeTokens`. Terminal `xterm.dart` ANSI 16 palettes switch between cool slate ink (Gallery White) and low-saturation paper tones (Warm Paper) with `preset`.
- **Sub-theme Consolidation**: `YggTheme._build` configures `inputDecorationTheme` (all 6 `OutlineInputBorder` states use `tokens.radiusSm`), `dialogTheme` (`tokens.radiusLg`, `1 px` `borderSubtle` border, zero elevation), and `bottomSheetTheme` (top corners `tokens.radiusLg`, zero elevation).

| Token | Gallery White Light (Default) | Gallery White Dark (Default) | Warm Paper Light | Warm Paper Dark | Purpose |
|---|---|---|---|---|---|
| `canvas` / `surface` | `#FAFAF8` | `#0D1117` | `#F7F4EE` / `#FCFBF8` | `#171614` / `#1F1E1B` | Canvas and primary workspace surfaces |
| `surfaceElevated` | `#FAFAF8` | `#0D1117` | `#F3EFE6` | `#2F2C27` | 42 px titlebar and 56 px left rail |
| `surfaceSubtle` | `#F3F2EE` | `#131921` | `#EFECE4` | `#282622` | Secondary surface and segmented-bar track |
| `tagBackground` | `rgba(20,20,19,0.055)` | `rgba(230,237,243,0.086)` | `#EFECE4` | `#282622` | Subtle chip background and Gallery White split-button fill |
| `inkPrimary` | `#141413` | `#E6EDF3` | `#22201D` | `#EDEAE2` | Body text, headings, selected states |
| `inkSecondary` | `#575651` | `#9198A1` | `#6A655D` | `#9C968B` | Secondary copy and unselected icons |
| `inkTertiary` | `#8C8A83` | `#6E7681` | `#8F897F` | `#767066` | Placeholders and auxiliary annotations |
| `borderSubtle` | `rgba(20,20,19,0.09)` | `#1E2631` | `rgba(34,32,29,0.10)` | `#2B2925` | Hairline grid and structural dividers |
| `borderStrong` | `rgba(20,20,19,0.22)` | `rgba(230,237,243,0.26)` | `rgba(34,32,29,0.20)` | `rgba(237,234,226,0.22)` | Focus borders and Gallery White outlined buttons |
| `accentPrimary` | `#141413` | `#E6EDF3` | `#22201D` | `#EDEAE2` | Primary action fill and selected emphasis (`onPrimary` uses opposite surface) |
| `accentPrimarySoft` | `rgba(20,20,19,0.06)` | `rgba(230,237,243,0.09)` | `rgba(34,32,29,0.08)` | `rgba(237,234,226,0.12)` | Hover and drag-target highlight fill |
| `semanticSuccess` | `#2F6A4F` | `#76A989` | `#566E59` | `#88A38B` | Added lines and success states (paired with `semanticSuccessSoft`) |
| `semanticWarning` | `#945D20` | `#CFA05E` | `#A36A2B` | `#CFA05E` | Dirty dots and review warnings (paired with `semanticWarningSoft`) |
| `semanticError` | `#A13A34` | `#DE7670` | `#9E3E37` | `#D97A73` | Validation errors and destructive actions (paired with `semanticErrorSoft`) |
| `semanticInfo` | `#2B506E` | `#8AB0CC` | `#476278` | `#8CA8BC` | Informational diagnostics and reference links (paired with `semanticInfoSoft`) |
| `yamlKey` / `yamlNumber` | `#234866` / `#386360` | `#93B8D4` / `#86B5B1` | `#8E5C38` / `#476278` | `#C99D72` / `#93AFC4` | YAML keys and numeric values |
| `mapLand` / `mapWater` / `mapBorder` | `#FAFAF8` / `#D7E3EC` / `#CFD0C9` | `#131921` / `#1C2D3D` / `#2B3645` | `#EAE3D2` / `#C8D8E4` / `#D8D1C4` | `#24221E` / `#273847` / `#3A362F` | Map SVG base-layer semantic colors |
| `dotGrid` | `rgba(20,20,19,0.10)` | `rgba(230,237,243,0.11)` | `rgba(34,32,29,0.13)` | `rgba(237,234,226,0.14)` | Map dot-grid color |
| `terminalBackground` | `#F6F5F1` | `#0A0E13` | `#FAF7F0` | `#171614` | Terminal background color |
| `scrim` | `rgba(20,20,19,0.35)` | `rgba(0,0,0,0.56)` | `rgba(0,0,0,0.40)` | `rgba(0,0,0,0.40)` | Overlay and modal backdrop |

- **Corner Radius Scale**: Gallery White uses crisp geometric radii (`radiusXs 3 px` / `radiusTag 3.5 px` / `radiusSm 4 px` / `radiusMd 6 px` / `radiusLg 6 px`). Warm Paper preserves softer book radii (`radiusXs 4 px` / `radiusTag 999 px` / `radiusSm 6 px` / `radiusMd 10 px` / `radiusLg 14 px`).
- **Typography**: Fixed desktop type scale (`headline 22–24 px`, `title 15–18 px`, `body 14 px`, `label 11–12 px`); writing and roleplay body prose defaults to `16 pt / lineHeight 1.75 / FontWeight.w400 / maxLineWidth 680 px`. UI and monospace font stacks are platform-specific (`ygg_tokens.dart`, `ygg_theme.dart`): Windows uses `Segoe UI` + `Microsoft YaHei UI` and `Cascadia Mono` / `Consolas` + `Microsoft YaHei UI` (avoiding fallback to SimSun); macOS uses system sans + `PingFang SC` and `SF Mono` + `Menlo`; Linux uses `Noto Sans CJK SC` and `monospace`. The YAML source editor locks line height via `StrutStyle(forceStrutHeight: true)` so mixed CJK/Latin lines stay aligned with line numbers.
- **Spacing Scale**: Follows a `4 / 8 / 16 / 24 / 32 px` grid (`YggSpacing` retains only the active `xs/sm/md/lg/xl` steps).

---

## 3. Desktop Window Layout

1. **Native macOS Window (`client/macos/Runner/MainFlutterWindow.swift`, `D-2026-12-10-01`)**:
   - Enables `.fullSizeContentView`, `titlebarAppearsTransparent = true`, `titleVisibility = .hidden`, `isMovableByWindowBackground = false`, and `.fullScreenPrimary` to remove the system bar above the titlebar.
   - Centers `.closeButton`, `.miniaturizeButton`, and `.zoomButton` vertically on the `42 pt` titlebar midline (`21 pt` down from the top edge), keeping standard macOS horizontal spacing within the `78 px` left safe area; repositions automatically on first show, resize, exit from fullscreen, and titlebar relayout.
   - Registers lightweight `FlutterMethodChannel("yggdrasill/window")` exposing `startDragging` and `toggleMaximize`.
   - Shared `DesktopTitleBar` (42 px tall) reserves the `78 px` macOS traffic-light safe area automatically. Empty regions support primary-click dragging and double-click maximize across the desktop welcome page, main workbench, settings page, and engine diagnostics page. (Back button tooltip is unified to **Back** on desktop settings and diagnostics pages; diagnostics places a borderless theme-toggle icon button on the trailing side. Mobile keeps a minimal `AppBar`.)
2. **Single-Column Welcome Page (`ide_welcome_page.dart`, `D-2026-12-09-04` / `D-2026-12-26-02`)**:
   - The titlebar holds only the traffic-light safe area, draggable space, and trailing theme/settings icon buttons—no app icon and no repeated app name.
   - Content uses a centered single column (max width `820 px`). In **Gallery White**, the header renders a `minHeight 168 px` pixel-matrix world-tree masthead (`36 px w600` `Yggdrasill` + 3 primary actions on the leading side, static `YggParticleTreeMasthead` derived from `docs/assets/hero-light.svg` fading from the left on the trailing side, and a `1 px` `borderSubtle` bottom divider). **Warm Paper** keeps a compact single-name header.
   - Action bar holds exactly 3 buttons: **New Project** (primary), **Open Folder**, and **Import**.
   - Clicking **New Project** opens a single unified creation dialog with direct creative fields (**Project Name**, **World Premise (Optional)**, **Protagonist (Optional)**, **Opening Message (Optional)**), defaulting to an in-app project. On desktop, a collapsed **Advanced** section reveals **Use custom folder** (with **Browse**) to initialize the same fields into a chosen directory and open the desktop workbench.
   - The main body is a single flat **My Projects** list. **Gallery White** drops the rounded gray card frame in favor of a `1 px` `borderStrong` header rule and `1 px` `borderSubtle` row dividers, prefixed with an `11×11` `YggPixelClusterGlyph`. **Warm Paper** preserves the rounded paper list and `YggIcons.work`. Round badges hide at turn 0 and display `Turn N` when greater than 0.
   - The titlebar project switcher (`ide_shell_page.dart`) renders `YggPixelClusterGlyph` in **Gallery White** and `YggIcons.work` in **Warm Paper**, with unified items: **My Projects**, **Open Folder…**, and **Back to Welcome**.
3. **Native Menu Bar & Shortcuts**:
   - Linux (`client/linux/runner/my_application.cc`) removes the redundant `GtkHeaderBar`; Windows uses standard window chrome.
   - `PlatformMenuBar` (App / File / Edit / View / Window) works with `CallbackShortcuts` for unified shortcuts: `⌘P` / `Ctrl+P`, `⌘S` / `Ctrl+S`, `⌘W` / `Ctrl+W`, `⌘\` / `Ctrl+\`, `⌘⇧\` / `Ctrl+Shift+\`, `⌘B` / `Ctrl+B`, `⌘J` / `Ctrl+J`, `⌘I` / `Ctrl+I`, and `⌘,` / `Ctrl+,`. Empty panes and the titlebar display only the current platform's shortcuts without mixing macOS and Windows/Linux glyphs.

---

## 4. Three-Zone Responsibility Matrix

Every global feature exposes a single primary entry point instead of duplicating controls:

| Zone | Dimensions | Allowed Controls | Forbidden Controls |
|---|---|---|---|
| **Integrated Titlebar** | Height `42 px` | Leading side: macOS 78 px safe area and project switcher (`YggIcons.work` + project name). Center: single-platform shortcut command trigger. Trailing side: 5 borderless icon buttons (left sidebar toggle, bottom panel toggle, AI assistant toggle, theme toggle, settings) | In-app brand icon, duplicate file-tree button, diagnostic pill, tools menu, hard mode-switch pill |
| **Left Navigation Rail** | Width `56 px` | 5 linear icons with short labels: **Writing**, **Roleplay**, **World**, **Files**, **Tools**—each mapping uniformly to a persistent left panel | Standalone terminal button, unlabeled abstract icons |
| **Left Panel** | Width `240–280 px` (resizable / collapsible) | **Writing** shows storylines and chapter outline, new storyline, book metadata, adapt from roleplay, and **Roleplay from Chapter**. **Roleplay** header matches **Writing** with title **Roleplay**, refresh, and collapse only; its body pins **Saves** at top (`+` opens **New Save**; row menu has **Rename** and **Delete**), followed below a hairline by read-only state sections: **Current Identity** (**Edit Start** button only at turn 0), **Scene Anchor**, **Characters**, **Session Variables**, **Active Hooks**, and **Recent Updates**. **World** lists the 6 visual views (**Event Tree**, **Relationship Graph**, **Character Profiles**, **What-If**, **Context Preview**, **Map**). **Files** provides the project file tree, filter, and new-setting actions. **Tools** offers validation, batch format, migration, **Import Character Card**, **Import Chat History**, `.png`/`.zip` export, and terminal toggle | Settings or theme buttons duplicating the titlebar; redundant actions in the **Roleplay** sidebar header or footer |
| **Right AI Assistant Sidebar** | Default `360 px` (resizable `300–520 px` / collapsible) | Header: **New Session** (`YggIcons.plus`), **Sessions** (`YggIcons.history`), built-in skills (`YggIcons.skills`), **Change History** (`YggIcons.diff`), and collapse button. Body: quick-start prompts, chat messages, collapsible tool status rows (skills display friendly labels such as **Writing** / **Roleplay**), per-turn file-change cards, and undo buttons. Footer: single rounded paper composite composer (borderless multi-line input above, ghost model and reasoning-effort triggers on the bottom-left, embedded send/stop primary button on the bottom-right) | Duplicate settings form, desktop terminal, raw YAML editor |
| **Bottom Panel** | Resizable height `120–420 px` | Single 34 px header containing **Diagnostics**, **Output**, and **Terminal**. **Diagnostics** uses a borderless flat filter input (`surfaceSubtle`). **Terminal** merges session tab chips, `+` new terminal, and close-current-terminal into the trailing side of the same header above the terminal viewport | Double terminal titlebar, heavily bordered search box |
| **Bottom Status Bar** | Height `24 px` | Leading side: validation summary (`0 errors · N hints`, clicks to toggle bottom diagnostics) and unsaved count. Trailing side: active-pane context and terminal status entry (`Terminal (N)`) | Form inputs, heavy action buttons |

---

## 5. Multi-Pane Workbench

1. **Recursive Binary-Tree Panes (`WorkbenchPaneNode`)**:
   - `PaneLeaf(paneId, tabs, activeTabId)` | `PaneSplit(splitId, axis, ratio, first, second)`.
   - All tab types are equal peers: `novel` (**Writing**), `play` (**Roleplay**), `visual(6)`, and `file(path)`. Any tab can live in any pane with horizontal/vertical splits, cross-pane drag-and-drop (center merges; 25% edge zones preview splits), context menus, and automatic collapse of empty panes.
   - In **Gallery White**, tab strips drop the gray trough and trailing vertical divider; the active tab uses a transparent surface fill with a `1.5 px` `inkPrimary` bottom underline (no accent bar along the pane top). **Warm Paper** keeps the original tab styling.
2. **Equal-Footed Storylines (`D-2026-12-09-01` / `D-2026-12-10-01`)**:
   - Removes any hierarchy between "main chapters" and "parallel spin-offs".
   - The outline panel (`novel_drawer.dart`) renders a flat **Storylines** list: **Initial Storyline** (backed by `branch_id = "main"`) and every created branch storyline sit on equal footing without indentation. On desktop it stays docked in the left **Writing** panel without repeating a toggle button inside the pane.
   - The desktop writing view removes the mobile 6-button bottom bar and consolidates actions into a single `36 px` top toolbar: chapter-anchor chip on the leading side; **Edit | Read** segmented bar, thin vertical divider, and 7 icon buttons (`28×28 px` each with tooltips: **Continue**, **Continuity Check**, **Sync Lore**, **Roleplay from Chapter**, **World Ref**, **Writing Preferences**, **Export**) on the trailing side. All 7 stay directly accessible at normal widths and 50/50 splits, folding progressively into `⋯` only in very narrow panes. Desktop popovers (chapter anchors, **Continuity Check**, **Sync to Worldbook**, **World Ref**) use centered `Dialog` modals instead of mobile bottom sheets. Export dialog title is unified to **Export Manuscript**, confirm button to **Export**, offering **Current Storyline**, **Current Chapter Only**, **All Storylines**, and **Specific Storyline: {title}**.
3. **Writing & Roleplay Links**:
   - **Sync to Worldbook**: Opened from the desktop writing toolbar or mobile bottom bar. The dialog shows a ready state first and invokes model extraction only after clicking **Start Sync**, avoiding accidental token usage. Synced chapters display a neutral **Synced** badge in metadata. Review proposals preview Worldbook validation results (new-entry chips use consistent `library: entry` formatting) before applying updates and marking the chapter synced.
   - **Roleplay from Chapter**: Available in both the writing toolbar and chapter menu; creates and activates a new save using that chapter's time, storyline, perspective, and present cast, switching to the **Roleplay** tab on desktop or **Roleplay** page on mobile.
   - **Desktop Roleplay Workspace (`D-2026-12-10-05` / `D-2026-12-29-07`)**: Mirrors the **Writing** layout. The left **Roleplay** panel header holds only **Roleplay**, refresh, and collapse; its body pins **Saves** at top (`+` opens **New Save**, row menu provides **Rename** and **Delete**), followed below a hairline by **Current Identity** (**Edit Start** only at turn 0), **Scene Anchor**, **Characters**, **Session Variables**, **Active Hooks**, and **Recent Updates**. The pane top uses a matching `36 px` toolbar: save-switcher chip and `+` new-save button on the left; horizontally scrollable state chips in the middle (clicking identity at turn 0 opens **Edit Start**; clicking identity, storyline, or time at turn >=1 expands and focuses the left **Roleplay** panel); only **Lore Updates** (with warm amber badge when pending > 0) and **Roleplay Preferences** icon buttons on the right, folding into `⋯` in very narrow panes. Cross-zone duplicates (**Event Tree**, low-frequency **Export**, and project-level **Import Chat History**) reside in left **World**, left **Tools**, and the command palette. `RoleplayOpeningDialog` strictly separates **New Save** (`replaceActiveIfUnused == false`, shows save-name field, submit **Create Save**) from **Edit Start** (`replaceActiveIfUnused == true`, hides save-name field, submit **Confirm Start**). The bottom composer reuses the same rounded paper composite container as the AI assistant.
4. **Built-In AI Assistant**:
   - **Desktop Right Sidebar**: Toggled by the titlebar icon button, `View → Toggle AI Assistant` menu, or `⌘I` / `Ctrl+I`. Defaults to `360 px` wide, resizable via splitter between `300–520 px`, and narrows gracefully on smaller windows.
   - **Composite Composer**: Combines multi-line input and controls in one rounded paper container (border transitions smoothly to `borderStrong` on focus). Top area holds a borderless input (**Enter instructions…**, Enter sends, `Shift+Enter` inserts newline). Bottom bar holds ghost compact model (with refresh) and reasoning-effort triggers on the left (no redundant prefixes, truncates cleanly when narrow) and an embedded `28×28 px` solid ink/paper send/stop button on the right. Skill-load rows in the activity stream use friendly localized names (e.g., **Writing**, **Roleplay**).
   - **Change Review Cards**: Each file write creates a standalone per-turn card, collapsed to one row inside the chat stream showing `YggIcons.diff`, turn heading, file-count pill, and persistent undo button (disabled **Undone** badge once rolled back; clicking undo never toggles expansion). Expanding lists monospace paths, added/modified/deleted labels, and `+{added} / -{removed}` counts; clicking a path on desktop opens the file. Inside the **Change History** sheet, cards expand by default with short timestamps and collapse on header click.
   - **Cancellation Safety**: Clicking **Stop**, switching projects, or disposing the widget explicitly invokes `agentCancelRun` so background requests never linger.
5. **Settings Auto-Save (`D-2026-12-09-05` / `D-2026-12-09-06`)**:
   - **Auto-Save as You Edit**: No top-bar save button. Text fields save after a short debounce and flush immediately on exit; toggles, radios, sliders, model dropdowns, and reasoning-effort selectors save immediately. The header shows only a muted status label (**Saving…** / **Saved**).
   - **Provider Presets**: Both main and Background Model endpoint fields include a dropdown of common providers that fills the API base URL automatically while leaving the API key for the creator to enter.
   - **Single-Row Model Controls**: Once `API Base URL` and `API Key` are filled, `/models` loads automatically. The main model field embeds a dropdown and refresh button inline, paired on the same row with a borderless reasoning-effort selector (`Default / Low / Medium / High`, wrapping on narrow screens) without repeating model names or extra hint lines. The separate Background Model inside advanced settings uses the same single-row control.

---

## 6. Icon System

- **System App Icon (14×14 pixel-matrix world tree, launcher icon only, `D-2026-12-26-03`)**:
  - Generated deterministically with zero external dependencies by `client/scripts/generate-app-icons.mjs` (supports `--check` byte-for-byte verification), producing 24 icon assets across four platforms. Based on a `1024×1024` reference canvas (`GRID_N = 14`, `CELL_STEP = 50`, `CELL_SIZE = 43`, `GRID_ORIGIN = 165.5`) with 5 opacity tiers across trunk, canopy, and wind-drift pixels (`1.00`, `0.80`, `0.56`, `0.42`, `0.30`), matching Gallery White light (`#FAFAF8` / `#141413`) and dark (`#0D1117` / `#E6EDF3`).
  - **macOS**: `client/macos/Runner/AppIcon.icon/` ships 3 independent glass-layered SVGs (`1-trunk`, `2-canopy`, `3-drift`) and top-level `fill-specializations` light/dark plates, compiled by Xcode (`actool >= 26`) into polymorphic `Assets.car` and `AppIcon.icns`. `AppIcon.appiconset` retains 7 centered `824 / 1024` squircle PNGs (`16, 32, 64, 128, 256, 512, 1024`) as automatic fallback for builds older than Xcode 26.
  - **Linux**: Independently generates `client/linux/packaging/icons/app_icon_{128,256,512}.png` (`94%` full-bleed rounded square, `10.5%` corner radius) without macOS inset margins, copied directly by `package-linux.sh` and Nix builds.
  - **Windows**: `app_icon.ico` embeds 6 matching 32-bit PNG sizes (`16, 32, 48, 64, 128, 256`).
  - **Android**: Legacy 5-density `mipmap-*/ic_launcher.png` (`48, 72, 96, 144, 192`) uses the same `94%` full-bleed rounded square; `mipmap-anydpi-v26/ic_launcher.xml` and `drawable/ic_launcher_{background,foreground,monochrome}.xml` scale foreground and Android 13+ monochrome layers by `0.635` centered inside a `108dp` viewport, keeping all vertices within radius `<= 311.5 < 312.89` inside the `66dp` circular safe zone.
  - **Zero In-App Brand Mark (`D-2026-12-09-04`)**: The system launcher icon is used strictly by OS launchers. No `YggBrandMark` renders inside the app (`ygg_brand_mark.dart` is removed; welcome page, titlebar, mobile bookshelf, settings about card, and engine diagnostics show no app icon).
- **UI Icons (`client/lib/theme/ygg_icons.dart`, `D-2026-12-10-05` / `D-2026-12-26-02`)**: Built on `lucide_icons_flutter` with uniform `1.5–1.75 px` geometric linear strokes. `client/lib/` achieves 100% `YggIcons` coverage with zero residual Material `Icons.*` and zero unused constants. Key semantic mappings: `work` (`bookOpen`), `novel` (`bookOpenText`), `play` (`compass`), `world` (`trees`), `files` (`folderTree`), `importFile` (`download`, arrow into local tray), `exportFile` (`upload`, arrow out of local tray), `sparkles` (`sparkles`), `syncSettings` (`bookCheck`), `skills` (`blocks`), `worldRef` (`bookMarked`), and `playAction` (`play`).

---

## 7. Control Consolidation Baseline

- **Exclusive Choice Consolidation**:
  - **2–3 options**: Flat `YggSegmentedControl` (e.g., `Select Character | New Character`, `YAML | Form | Diff`, `Edit | Read`, `By File | By Level`, `Gallery White | Warm Paper`, `Light | Dark | System`, `Markdown | EPUB 3 | Plain Text`).
  - **4+ options**: Borderless flat `YggCompactDropdown` (e.g., **Event Tree** `Detail: Auto ▾`—`Auto / Minimal / Compact / Standard / Detailed`; **Relationship Graph** `Relation: All ▾`; **Diagnostics** `Level: All ▾`).
- **On-Demand Computation**: **What-If Simulation**, **Context Preview**, and **Sync to Worldbook** open in an idle ready state and execute computations or model calls only after the user clicks the trigger button.
- **Deduplication**:
  - Wide **Event Tree** headers display only `{nodes} events · {edges} links` without repeating zoom percentage next to the zoom group. Detailed nodes hide the duplicate second-line ID whenever `node.id == node.title`.
  - Bottom-left line counts in the YAML editor use l10n (`Line {line} · {total} lines`).
- **Narrow Split Responsiveness (`LayoutBuilder` over `MediaQuery`)**: All 8 sub-views render with `0 RenderFlex overflow` inside a `480×720` split pane.
- **Map View Visual Standards (`D-2026-12-14-02`)**:
  - Top toolbar matches the `36 px` lightweight `surface` bar used by **Writing** and **Roleplay**. Base-map management, position editing, distance measuring, fit-to-canvas, and inspector toggle use `28×28 px` icon buttons with tooltips; zoom controls group inside a single `surfaceSubtle` pill (collapsing to fit-to-canvas only when very narrow).
  - Offline static safe SVGs and local raster base maps project strictly by the current layer's `[west, south, east, north]` physical bounds above the dot grid and beneath channels and location nodes, mapping `--ygg-*` semantic color tokens with the active theme. **Gallery White** uses a `16 px` drafting dot grid (`1.0 px` dot radius, `tokens.dotGrid`); **Warm Paper** retains a `48 px` dot grid with graticule lines. Import, selection, two-point/ruler/manual-bounds calibration, visibility, opacity, unbind, and "Draw Base Map with Assistant" all live inside the single base-map toolbar menu. Missing or invalid base maps show a dismissible top notice without blocking node interactions.
  - Locations are rendered as de-carded geometric nodes strictly centered at physical `(canvasPos.dx, canvasPos.dy)` (solid dot for standard locations, concentric double ring for parents with children, 45° diamond for independent spaces, dashed hollow ring for unpositioned places) with paper-colored halo strokes and restrained 90-9-1 status rings. Single-line labels and tiny top-right count badges sit immediately below; full states and stats live in hover tooltips and the right inspector.

---

## 8. Mobile Boundaries

- Platform routing checks the OS strictly (`isDesktopPlatform`): Android and iOS enter **My Projects (`LibraryPage`) → Roleplay / Writing (`WorldWorkspacePage`)** with no desktop multi-pane layout, left rail, or terminal.
- Mobile `LibraryPage` shows only **My Projects** and theme/settings icons in the header (no app icon, no dual-language subtitle). The action strip drops decorative subtitles and keeps **New Project** (single form without folder option) and **Import**. Book cards omit duplicate source badges, hide round counts at turn 0, and use `YggIcons` throughout.
- Inside a project on mobile, `PlayPage` and `NovelPage` use a two-row header (Option A): Row 1 places back on the left, the **Roleplay | Writing** capsule in the center, and at most 2 buttons on the right; Row 2 holds balanced context info and quick actions at a minimum height of `40 px`.
- Both mobile `PlayPage` and `NovelPage` headers expose the unified **AI Assistant** button opening full-screen `AgentMobileAssistantPage` (including read-only built-in skills catalog, **Change History**, and undo cards), without desktop terminals or raw YAML editors.

---

## 9. Copy Governance Gate (`D-2026-12-09-04` / `D-2026-12-10-01`)

Following global `copy-standards` and shared `ui-copy-guidelines`, a self-contained glossary and automated test guard copy and visual hygiene across the repository:

1. **Machine-Readable Glossary (`client/lib/l10n/copy-glossary.json`)**:
   - Locks preferred domain terms (Chinese canonicals such as `写作`, `扮演`, `作品`, `故事线`, `初始故事线`, `分支推演`, `视角`, `工作台`, `文件`, `设置`, `保存`, `编辑`, `当前状态`, the 6 view names, `第 N 轮` hidden at turn 0, `防吃书`, `冲突`, `重新加载`, `查看改动`, `导入角色卡`, `导入聊天记录`, `同步设定`, `从本章扮演`, `后台模型`, plus English canonicals under the `"en"` section).
   - Combines global forbidden terms and retired engineering/graph jargon, banning bilingual brand names, taglines, self-praising adjectives, widget implementation terms, and legacy units (`KiB / MiB / 磅`).
   - **One concept per label**: Navigation items, titles, groups, buttons, menus, field labels, and short keys express one concept without compound conjunction patterns (`A 与 B`, `A 和 B`, `A 及 B`, `A / B`) or static `·` concatenation.
   - **Diagnostic term scope**: `Rust / QuickJS / rquickjs / rustls / SHA-256 / ms` are permitted strictly inside `bootstrap* / engine* / selfCheck*` diagnostic keys.
2. **Automated Gate (`client/test/copy_governance_test.dart`)**:
   - Runs inside `flutter test`, asserting against `copy-glossary.json`, `app_zh.arb`, and production source files:
     1. Zero forbidden terms, retired synonyms, or leaked diagnostic terms;
     2. Single name `appTitle == "Yggdrasill"`, zero compound short labels, zero static `·` concatenation, and zero handwritten shortcuts in native menu labels;
     3. Zero Chinese curly quotes (`“”`), exclamation marks (`！`), ASCII ellipses (`...` or `……`), nested colons, nested parentheses, half-width `()` mixed in Chinese prose, missing CJK/Latin/digit spaces, trailing periods on short labels, missing terminal punctuation on long sentences, or stale layout directions;
     4. Zero unused l10n keys (100% active reference coverage in `app_zh.arb`);
     5. Zero non-comment hardcoded Chinese UI copy in production widgets, zero in-app `YggBrandMark` references (and `ygg_brand_mark.dart` deleted), and zero residual Material `Icons.*`.

---

## 10. First-Run Onboarding

- On first launch on desktop or mobile, onboarding steps through **Welcome to Yggdrasill**, **Configure Model**, and **Start Creating**.
- During model configuration, creators can pick a common provider, enter an API key, and test the connection, or skip and configure later. The final step lets them open the sample project or enter the workbench.

## 11. Cloud Sync

- **Settings → Cloud Sync** centralizes WebDAV connection fields, sync passphrase, connection testing, sync-on-launch, and manual sync. Settings and API keys are always encrypted with a PBKDF2-derived key and AES-256-GCM. Enabling **Encrypt project contents** also encrypts project prose, Worldbooks, and saves.
- In-app projects sync bidirectionally by change, preserving conflict copies viewable under **Conflict Details**. Local desktop folders offer **Back Up Now** (uploads a ZIP snapshot) and **Enable Sync** (creates a syncable copy). Restoring from **Cloud Backups** always creates a new project.

## 12. Linux Distribution

- Official Releases publish x86_64 `.deb` and `.rpm` installers plus `.tar.gz` archives. `.deb` and `.rpm` share the same layout, installing the client under `/opt/yggdrasill/` with `/usr/bin/yggdrasill` and a desktop entry.
- The Nix Flake default package targets the Linux desktop workbench with the same writing and roleplay entry points as release packages. Run `nix run github:groundgrounder/Yggdrasill` to launch or `nix profile add github:groundgrounder/Yggdrasill` to install.

## 13. Local CLI Agent Integration

- **Dual-Backend Switcher**: Both **Main Model** and the expanded **Separate Background Model** sections in **Settings** feature a flat `YggSegmentedControl` switching between **API** and **Local CLI**, preserving already entered values for the inactive backend. The **Local CLI** panel lists 13 built-in presets (marking detected paths or not installed) plus **Custom Command** (executable path, launch arguments, and `ACP | Codex` protocol toggle), along with cached model dropdown, reasoning effort, three-state proxy mode (**System | Custom Proxy | Direct**), and connection test/refresh. Desktop also includes an **External MCP** card with a read-only toggle and **Copy MCP Config**. Mobile hides these desktop-only controls automatically.
- **Inline Thinking Block**: When the AI assistant receives reasoning deltas, a lightweight collapsible block (`surfaceSubtle` fill, `1 px` `borderSubtle` border) appears above the assistant message.
- **Permission Approval Card**: When a desktop CLI in **Ask Every Time** mode triggers an approval request, an inline flat card renders in the current turn (`semanticWarning` border while pending, `semanticError` outline on deny, solid ink/paper fill on primary allow), switching to a resolved status chip after action or cancellation.
- **Session History List**: The AI assistant header exposes **New Session** (`YggIcons.plus`) and **Sessions** (`YggIcons.history`) on both desktop and mobile. The sheet uses a flat `Dialog` or bottom-sheet container combining keyword search, backend filter segmented control (**All | API | Local CLI**), backend badge, turn count, inline rename, delete protection while running, and delete/bulk-clean confirmations with the **Also clear linked file changes** checkbox. The **Change History** entry (`YggIcons.diff`) and sheet header share the change-comparison icon.
