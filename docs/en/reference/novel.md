# Reference: Writing Directory (`novel/`)

This document defines the standard directory layout under `<project-dir>/novel/` (legacy alias `小说/`), natural sorting rules, chapter YAML Frontmatter fields, author-note stripping rules, and the deterministic contracts for the zero-`node:*` writing core (`core/novel*.mjs`) and the 12 `ygg novel` sub-actions. For the CLI overview, see the [CLI Reference](cli.md#novel).

Mixing English and legacy Chinese directory/file synonyms inside the same project or writing directory fails fast with `目录.双语冲突`. Existing legacy Chinese projects remain 100% readable and can be migrated with `ygg migrate <project-dir> --to-english`.

## Directory Layout

`novel/` sits next to `worldbook/` in the project root directory. `ygg check` and `ygg pack` read only `worldbook/` and `yggdrasill.yaml`. They exclude `novel/`, so editing manuscripts never changes the Worldbook hash or the SillyTavern program fingerprint.

```text
<project-dir>/
├── worldbook/                     # Deterministic world schema and Event Tree
└── novel/                         # Legacy alias: 小说/
    ├── book.yaml                  # Optional book metadata and sort overrides (legacy: 书目.yaml)
    ├── chapters/                  # Initial Storyline manuscripts (legacy: 正文/)
    │   ├── vol-01-opening/
    │   │   ├── 001-prologue.md
    │   │   └── 002-the-oath/      # Promote large chapters to a chapter folder as needed
    │   │       ├── chapter.yaml   # Optional chapter-level metadata (legacy: 章节.yaml)
    │   │       ├── 01-tavern.md
    │   │       └── 02-garden.md
    │   └── 003-short-chapter.md   # Short or medium works may place chapter .md files directly
    ├── branches/                  # What-If alternate worldlines or branch storylines (legacy: 番外/)
    │   └── <branchID>/
    │       ├── branch.yaml        # Branch metadata and history choices (legacy: 支线.yaml)
    │       └── 001-alt-open.md
    └── notes/                     # Optional outlines, foreshadowing memos, and note fragments (legacy: 笔记/)
```

## Filesystem as Ordering Source of Truth

Directories and filenames are ordered by **natural numeric order plus code-point order** (for example, `001` < `002` < `010`, `vol-01` < `vol-02` < `vol-10`). When an Author or AI Agent adds or removes `.md` files directly, the change is picked up automatically with no separate index file to maintain.

When `book.yaml` (or `volume.yaml`, `chapter.yaml`, `branch.yaml`) defines an optional `order` (`排序`) list:

- Listed items appear first in the order specified in `order`.
- Unlisted new files or directories are appended automatically in natural order and are never dropped.

## Metadata Files

### `book.yaml` (Optional)

| Field (English) | Legacy Alias | Description |
|---|---|---|
| `title` | `书名` | Work title, used as the main title on export and EPUB `dc:title` |
| `author` | `作者` | Author credit, used as the author line on export and EPUB `dc:creator` |
| `description` | `简介` | Whole-book synopsis |
| `default_style` | `默认文风` | Freeform prose-style notes attached by default to writing context (coexists and stacks with `style_preset`) |
| `writing_rules` | `文本规范` | Optional book-level Writing Rules binding: `inherit` (default) / `off` / `builtin` / `<preset-name>` (inheritance order: `branch.yaml` → `book.yaml` → `guidelines/config.yaml`) |
| `style_preset` | `文风预设` | Optional book-level Style Preset binding: `inherit` (default) / `unrestricted` / `<preset-name>` (coexists and stacks with `default_style`) |
| `export` | `导出` | Export settings, for example `{language: en-US}` (`{语言: zh-CN}`) |
| `order` | `排序` | Optional sort-override list (relative paths, directory names, or filenames) |

### `branches/<branchID>/branch.yaml`

| Field (English) | Legacy Alias | Description |
|---|---|---|
| `title` | `标题` | Display name of the branch storyline |
| `description` | `简介` | Premise and background summary for the branch |
| `base_worldline` | `基准世界线` | Corresponding worldline ID |
| `base_time` | `基准时间` | Default time anchor for the branch (must conform to `settings/calendar.yaml`) |
| `anchor_event` | `锚点事件` | Single event ID or list of event IDs |
| `history_choices` | `历史选择` | Mapping `{<eventID>: <branchID or not_occurred>}`, applied during Timeline Sealing and What-If Simulation |
| `order` | `排序` | Optional branch chapter sort-override list |
| `writing_rules` | `文本规范` | Optional branch-level Writing Rules override: `inherit` / `off` / `builtin` / `<preset-name>` |
| `style_preset` | `文风预设` | Optional branch-level Style Preset override: `inherit` / `unrestricted` / `<preset-name>` |
| `default_style` | `默认文风` | Optional branch-level freeform prose-style notes |

## Chapter YAML Frontmatter

Chapter and scene `.md` files support standard YAML Frontmatter matching the Worldbook YAML style. **All keys are optional**; plain `.md` files without Frontmatter are read with graceful fallback.

| Field (English) | Legacy Alias | Type | Default | Description |
|---|---|---|---|---|
| `title` | `标题` | Text | Filename without leading numeric prefix | Chapter or scene title |
| `status` | `状态` | Text | `draft` | Recommended values: `draft` / `polishing` / `final` (`草稿` / `润色` / `定稿`); custom values are allowed |
| `synopsis` | `梗概` | Text | Empty | Chapter summary used as the previous-chapter recap and current-chapter context anchor |
| `time` | `时间` | Calendar text | Inherited from branch / anchor / opening | Chapter time anchor; must conform to `settings/calendar.yaml` |
| `worldline` | `世界线` | Text | Inherited from branch / default worldline | Worldline ID for this chapter |
| `location` | `地点` | Text | None | Current scene landmark ID (must be registered under `worldbook/locations/`) |
| `scene` | `场景` | Text | Same as `location` | Specific scene phrase within the landmark |
| `pov` | `视角` | Text | None (omniscient POV) | POV Character Group ID; when set, context automatically filters out private and secret details belonging to other characters |
| `cast` | `出场` | List | `[]` | List of Character Group IDs appearing in this chapter |
| `anchor_event` | `锚点事件` | Text or list | `[]` | Already-occurred event IDs anchored by this chapter |
| `target_event` | `目标事件` | Text or list | `[]` | Target event IDs planned to advance in this chapter |
| `narrative_order` | `叙事顺序` | Text | `chronological` | `chronological` (`顺叙`) / `flashback` (`倒叙`) / `intercut` (`插叙`); `flashback` and `intercut` are exempt from cross-chapter chronological reversal warnings |
| `source_save` | `来源存档` | Mapping | None | Roleplay-to-chapter provenance: `{save_id: <saveId>, floors: [start, end]}` |
| `synced` | `已记账` | Boolean | `false` | Set to `true` after end-of-chapter facts are extracted and successfully written back to the Worldbook |

## Author Beat-Comment Stripping

HTML comments `<!-- ... -->` in chapter prose serve as author beat notes and private memos:

- Kept intact and included inside `ygg novel context` writing context.
- Stripped automatically during word counting (`countNovelWords`) and book exports (`md` / `txt` / `epub`), so they never appear in finished books.

## The 12 `ygg novel` Sub-Actions

| Sub-Action | Purpose |
|---|---|
| `init` | Create the `book.yaml`, `chapters/`, `branches/`, and `notes/` skeleton under `<project-dir>/novel/` |
| `list` | Scan the `novel/` directory tree and report volumes, chapters, multi-scene folders, branch storylines (`branches/`), notes, statuses, and word counts |
| `new` | Create a new volume chapter, multi-scene file, or branch storyline chapter `.md` using natural numbering and prefilled standard Frontmatter |
| `branch` | Create `novel/branches/<branchID>/branch.yaml`, validating the worldline, calendar date, and history choices |
| `context` | Run Timeline Sealing and deterministic Context Routing at the chapter anchor, stripping future events after the anchor and enforcing POV privacy filtering |
| `check` | Run Layer 1 deterministic Continuity Check across 5 categories (references, calendar and chronological reversals, character lifecycle, future and mutual-exclusion spoilers, and branch choices); `--deep-prompt` appends the Layer 2 spoiler-free deep-review prompt and Schema |
| `sync-prompt` | Generate the end-of-chapter fact-extraction prompt and 4-category proposal Schema (`newRoles`/`newEntries`/`dynamicEvents`/`confirmEvents`) |
| `sync-apply` | Validate a proposal and write incremental files back using legal Worldbook YAML rules, re-run in-memory `checkWorldbookCore` to confirm 0 new errors, save, and mark the chapter `synced: true`; `--dry-run` previews without writing to disk |
| `play` | Derive an opening seed from the chapter anchor and its branch history choices and initialize a resumable `ygg play` save |
| `adapt` | Read a real `ygg play` save and floor range, strip system commands/comments, and emit an adaptation prompt plus a standard chapter `.md` tagged with `source_save` |
| `export` | Export `md`, `txt`, or zero-dependency compliant EPUB 3 (first entry uncompressed `Stored` `mimetype` + `container.xml` + `content.opf` + `nav.xhtml` + `toc.ncx` + chapter XHTML files), supporting `main`/`all`/`branch:<ID>`/`chapter:<path>` |
| `config` | Inspect or atomically update `writing_rules`, `style_preset`, and `default_style` in `book.yaml` or `branch.yaml` (with `--branch <branchID>`), and return the resolved three-level inheritance result |
