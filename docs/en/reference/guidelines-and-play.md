# Creative Guidelines Reference

This document specifies the `<project-dir>/guidelines/` (legacy alias `规范/`) multi-preset pool, three-level inheritance resolution, SillyTavern chat-completion preset import and sanitization, roleplay save layout and `session.json` preferences, and the deterministic trailing action-choice stripping contract. For day-to-day workflows, see the [Creative Guide](../creative-guide.md); for CLI flags, see [`ygg norms`](cli.md#norms) and [`ygg play`](cli.md#play).

Mixing `guidelines/` and `规范/` (or `config.yaml` and `配置.yaml`) inside the same project fails fast with `目录.双语冲突`. Existing legacy Chinese projects remain 100% readable and can be migrated with `ygg migrate <project-dir> --to-english`.

## Directory Layout

`<project-dir>/guidelines/` sits sibling to `worldbook/` and `novel/`. It does not participate in `ygg check` or `ygg pack`, and does not affect the Worldbook hash or SillyTavern program fingerprint.

```text
<project-dir>/guidelines/          # Legacy alias: 规范/
├── config.yaml                    # Project default bindings (legacy: 配置.yaml)
├── rules/                         # Writing Rules presets (legacy: 文本规范/)
│   └── <preset-name>.md
├── styles/                        # Style Presets (legacy: 文风/)
│   └── <preset-name>.md
└── narrators/                     # Narrator presets (legacy: 旁白/)
    └── <preset-name>.md
```

Preset files do not support nested subdirectories. Filenames must end in `.md` and must not contain path separators, control characters, leading or trailing dots, or Windows reserved names (maximum 120 characters). The client also supports a global reusable preset directory; scan priority is **Project > Global > Built-in**.

### `guidelines/config.yaml` Fields

Only the following two top-level keys are permitted; any unknown key raises a parse error:

| Field (English) | Legacy Alias | Legal Values | Default | Description |
|---|---|---|---|---|
| `writing_rules` | `文本规范` | `off` / `builtin` / `<preset-name>` | `off` | Project-level default Writing Rules preset |
| `style` | `文风` | `unrestricted` / `<preset-name>` | `unrestricted` | Project-level default Style Preset |

Project-level `guidelines/config.yaml` may not be set to `inherit`, `follow`, or `跟随作品默认`.

### Reserved Words

Custom preset filenames may not use any of the following reserved words (case-insensitive):

`off`, `关闭`, `inherit`, `跟随作品默认`, `unrestricted`, `不限定`, `builtin`, `内置默认`, `none`, `follow`.

### Preset Frontmatter Fields

Presets in each category use YAML Frontmatter followed by plain-text Markdown prose:

| Category | Directory (English / Legacy) and CLI Aliases | Supported Frontmatter Fields (English / Legacy) |
|---|---|---|
| Writing Rules | `rules/` (`文本规范/`, `text-norms`, `text_norms`, `norms`) | `title` (`标题`), `summary` (`简介`) |
| Style | `styles/` (`文风/`, `style`, `styles`) | `title` (`标题`), `summary` (`简介`), `pov` (`人称`), `length` (`篇幅`) |
| Narrator | `narrators/` (`旁白/`, `narrator`, `narrator-persona`) | `name` (`称呼`), `identity` (`身份`), `personality` (`性格立场`), `tone` (`口吻`) |

### Built-In Read-Only Presets

The core engine ships 9 built-in read-only baseline presets (1 Writing Rules preset, 6 Style Presets, and 2 Narrator presets). To customize one, copy its baseline and save it as a same-named or newly named custom preset.

| Category | Count | Preset Names |
|---|---|---|
| Writing Rules | 1 | `内置默认` (ID `builtin`) |
| Style | 6 | `冷峻简练`, `轻对话感`, `电影感慢节奏`, `古风古典`, `克制悬疑`, `轻松群像` |
| Narrator | 2 | `客观史官`, `场外吐槽役` |

## Three-Level Inheritance Order

When a binding value is empty or equals `inherit` / `follow` / `跟随作品默认`, resolution falls through to the next level. Any referenced preset that cannot be found is recorded in `missingPresets` as `{category, name, scope}`.

| Context | Field | Evaluation Order (Highest to Lowest Priority) |
|---|---|---|
| Writing (`resolveNovelNorms`) | Writing Rules | Transient option `options.textNorms` → branch `branch.yaml` `writing_rules` → book `book.yaml` `writing_rules` → project `guidelines/config.yaml` `writing_rules` → `off` |
| Writing (`resolveNovelNorms`) | Style Preset | Transient option `options.stylePreset` → branch `branch.yaml` `style_preset` → book `book.yaml` `style_preset` → project `guidelines/config.yaml` `style` → `unrestricted` |
| Writing (`resolveNovelNorms`) | Freeform Supplement | `options.writingStyle` → `options.style` → branch `branch.yaml` `default_style` → book `book.yaml` `default_style` (coexists and stacks with the Style Preset) |
| Roleplay (`resolvePlayNorms`) | Writing Rules | Save `preferences.textNorms` → project `guidelines/config.yaml` `writing_rules` → `off` (`preferences.textNormsCustom` is appended after the preset body) |
| Roleplay (`resolvePlayNorms`) | Style | Disabled when `preferences.style.mode` is `off`; uses save settings when `custom`; reads `guidelines/config.yaml` `style` when `inherit` |
| Roleplay (`resolvePlayNorms`) | Narrator | Controlled by save `preferences.narratorPersona.enabled`; enabled only per save and never inherited from project defaults |

## SillyTavern Preset Import Contract

`core/st-preset.mjs` and `ygg norms import-st` parse and sanitize SillyTavern chat-completion preset JSON files.

### Input Limits

- Maximum file size is **16 MB** (`ST_PRESET_MAX_BYTES = 16 * 1024 * 1024`). The input must be a regular JSON file (symlinks are rejected), and the root must be a JSON object.
- Before parsing, the top-level `extensions` field is stripped while recording the stripped byte count and `regex_scripts` count so third-party extension scripts never enter preset parsing.

### Entry Ordering Resolution

- First look up the global order table with `character_id === 100001` in `prompt_order` (when present with a non-empty `order`).
- If `100001` is not found, walk backward and take the last non-empty `prompt_order` entry.
- Determine enabled state by `enabled !== false` for each item in `order`; entries omitted from `order` are treated as disabled. If no valid `prompt_order` exists, fall back directly to `prompts` order and `prompt.enabled !== false`.

### Macro Variable Sanitization

Pure in-memory sanitization runs with a nesting depth cap of 12:

- Remove comment macros `{{//...}}` and trim macros `{{trim}}`.
- Unwrap variable-write values for `setvar`, `addvar`, `setglobalvar`, and `addglobalvar` macros and record the unwrapped variable names.
- Automatically deduplicate subsequent `getvar` / `getglobalvar` references to variables already written by earlier enabled entries.
- Leave all other unknown macros intact and attach risk flags—`hasMacros`, `hasEjs` (contains `<%` and `%>`), `hasHtml`, `hasCoT` (chain-of-thought), and `hasJailbreak`—so Step 1 preview accurately surfaces source preset risks.
- Frontend scripts, slash-command plugins (such as `STscript(...)`, `/sendas`, `/trigger`), clock/status bars, floor-summary templates, four-option menus, image/voice plugins, and short progress-note assembly preambles are classified as `酒馆外壳` with `defaultSelected: false` and skipped by default unless `selectedIds` explicitly includes them or `--include-shell` is passed.
- Each entry is enriched with `extractedMeta` (decoration-stripped, bracket-balanced `cleanName`, explicit `pov`, and normalized `length`) and a mutual-exclusion `switchGroup` (`agency_impersonate`, `agency_strict`, `pov`, `length`, `style`). `detectStPresetConflicts` flags conflicts between impersonation and anti-impersonation, multiple POVs, multiple length targets, and multiple styles within one file.
- During offline merged export (`mergeStPresetEntriesMarkdown`), offline multi-preset splitting (`splitStPresetEntriesDrafts`), and AI-cleanup input block preprocessing, `purifyStPresetBody` strips outer `{ ... }` wrappers, HTML comments, custom pseudo-container tags (such as `<WritingStyle>`, `<request>`, `<Rule>`), full-sentence quotes around list items, stray trailing punctuation, and `\u00a0` indentation; repairs missing-space headings and demotes nested headings when merging multiple entries; and replaces `Role_{{user}}` / `Role_user` / `{{user}}` / `<USER>` with `玩家`, `Role_{{char}}` / `Role_char` / `{{char}}` / `<BOT>` with `角色`, `{latest message}` with `最新一轮输入`, and `User'content'` with `玩家输入`, cleaning up leftover spaces between adjacent Chinese characters (offline merge accepts `preserveRoleMacros: true` to skip placeholder replacement).
- AI draft normalization (`parseStPresetConvertResponse`) applies the same fallback role-macro replacement. During roleplay context assembly, rule bodies and session preferences are appended as literal plain text after the rendered engine protocol template and are not checked as `{{...}}` placeholders.

### Noise Entry Folding

Matching entries are moved automatically into `filteredEntries` for collapsed display and excluded by default from merging and prompt generation:

| `noiseReason` | Condition |
|---|---|
| `marker` | Placeholder entry with `prompt.marker === true` |
| `random_noise` | Contains 5 or more occurrences of `{{random...}}` or `{{roll...}}` |
| `var_reset` | Contains only empty variable writes and decorative divider lines |
| `empty_or_separator` | Empty after sanitization or contains only decorative symbols and wrapped header lines |
| `xml_wrapper` | Fewer than 6 non-whitespace characters remain after stripping XML tags |
| `slot_wrapper` | Entry name is an XML/HTML open/close tag or bare slash delimiter, with at most 72 characters remaining after stripping comments and tags and no multi-item list rules |
| `prefill_stub` | Total length is at most 32 characters and stripping brackets, punctuation, and whitespace leaves only a reply trigger phrase (such as `Reply directly` or `直接回复`) |

### Offline Export Modes

- `splitStPresetEntriesDrafts` (CLI `--save --split`, QuickJS option `splitByCategory: true`) splits each selected style entry into its own Style Preset draft (carrying over or inheriting dedicated `pov` / `length` entry metadata), merges selected narrator entries into 1 Narrator draft, and purifies and merges the remaining general rules entries into 1 baseline Writing Rules draft, returning `{ok, mode: 'split', drafts, conflicts, selectedCount, warnings}`.
- `mergeStPresetEntriesMarkdown` preserves single-file merge behavior, protected by the same purification and default shell-skipping rules.

## Roleplay Save Layout

In the `ygg play` CLI, each save lives in its own directory (with zero-padded 4-digit turn snapshots under `floors/`):

```text
<savesDir>/<saveId>/
├── session.json       # Session metadata and roleplay preferences
├── state.json         # Latest Session State
├── chat.jsonl         # Player and narrative chat history (JSON Lines)
├── floors/
│   ├── 0000.json      # Opening baseline snapshot
│   └── 0001.json      # Turn 1 snapshot (input, prose, commands, state, and warnings)
├── worldbook/         # Isolated Worldbook copy for this save (legacy: 世界书/)
└── guidelines/        # Optional copy of the guidelines directory captured at opening (legacy: 规范/)
```

The client stores roleplay saves under the app-data `saves/` directory for each project: in-app projects use `worlds/<world_id>/saves/`, and local folder projects use `local_play_sessions/<root_hash>/saves/` (see [Creative Guide — Storage Locations](../creative-guide.md#storage-locations)). Each save slot consists of `<saveId>.json` (containing `session`, `state`, turn snapshots, and chat records) and `<saveId>.chat.jsonl`, with `session.preferences` matching the table below.

### `session.json` Top-Level Fields

| Field | Type | Description |
|---|---|---|
| `saveId` | String | Single-segment save directory name |
| `title` | String | Display title of the save |
| `mode` | String | `card` (Worldbook / Character Card opening) or `sandbox` (start from scratch) |
| `living` | Boolean | Whether Background State Update may propose dynamically added characters, locations, factions, or equipment |
| `preferences` | Object | Roleplay preferences (see table below) |
| `currentFloor` | Integer | Current completed turn index (`0` at opening) |
| `createdAt` | String | Creation timestamp (ISO 8601) |
| `updatedAt` | String | Last-updated timestamp (ISO 8601) |

### `preferences` Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `textNorms` | String | `'inherit'` | `inherit` (follow project default) / `off` / `builtin` / custom preset name |
| `textNormsCustom` | String | `''` | Supplemental instructions appended after the active Writing Rules body |
| `style` | Object | `{mode: 'inherit', preset: '', custom: '', pov: '', length: ''}` | `mode` is `inherit` / `off` / `custom`; holds preset name, freeform notes, POV, and per-turn length |
| `narratorPersona` | Object | `{enabled: false, preset: '', name: '', role: '', traits: '', voice: ''}` | Narrator toggle, preset name, and overrides for display name, role, traits/stance, and voice |
| `turnOptions` | Boolean | `true` | Whether to prompt for and strip trailing clickable action-choice buttons |
| `turnOptionsMode` | String | `'text'` | Action-choice delivery mode; legal values are `'text'` or `'native'` |

## Trailing Action-Choice Stripping

Before display, `extractPlayTurnOptions` detects and strips plain-text numbered choices at the end of a reply to render clickable buttons without altering the saved prose. All four conditions must hold:

1. The body text is non-empty, and a standalone divider line (at least 3 consecutive `-`, `*`, or `_` characters) precedes the choice block.
2. After the divider, one optional lead-in line may appear (matched by `OPTION_LEAD_RE` in `core/norms.mjs`):
   - **Chinese lead-ins** (followed by `：` or `:`): `你可以`, `你可以选择`, `你可以尝试`, `行动参考`, `可选行动`, `行动选项`, `可选操作`, `下一步`, `下一步行动`, `你的选择`, `可供参考`.
   - **English lead-ins** (case-insensitive, followed by `:`, `：`, `?`, or `？`): `suggested actions`, `action choices`, `choices`, `available actions`, `possible actions`, `next actions`, `your options`, `your choices`, `what do you do`, `what will you do`, `you may`, `you can`.
3. Choice items must be consecutively numbered starting at `1` (accepting prefixes `1.`, `1、`, `1)`, `（1）`, `(1)`, `【1】`, `[1]`), with **2 to 4 items** in total and non-empty text for each item.
4. If a normal paragraph appears after a blank line following a numbered item, or if a Markdown heading or divider line appears, the block is treated as continuing prose and stripping is canceled, leaving the full reply intact.
