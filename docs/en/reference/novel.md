# Reference: Writing Directory (`小说/`)

This document defines the standard directory layout under `<project-dir>/小说/`, natural sorting rules, chapter YAML Frontmatter fields, author-note stripping rules, and the deterministic contracts for the zero-`node:*` writing core (`core/novel*.mjs`) and the 12 `ygg novel` sub-actions. For the CLI overview, see the [CLI Reference](cli.md#novel).

## Directory Layout

`小说/` sits next to `世界书/` in the project root directory. `ygg check` and `ygg pack` read only `世界书/` and `yggdrasill.yaml`. They exclude `小说/`, so editing manuscripts never changes the Worldbook hash or the 66-file SillyTavern program fingerprint.

```text
<project-dir>/
├── 世界书/                        # Deterministic world schema and Event Tree
└── 小说/
    ├── 书目.yaml                  # Optional book metadata and sort overrides
    ├── 正文/                      # Initial Storyline manuscripts (volumes, single-file chapters, or multi-scene chapter folders)
    │   ├── 第01卷-乱世初起/
    │   │   ├── 001-榜前长叹.md
    │   │   └── 002-桃园结义/      # Promote large chapters to a chapter folder as needed
    │   │       ├── 章节.yaml      # Optional chapter-level metadata and scene sort overrides
    │   │       ├── 01-酒肆相遇.md
    │   │       └── 02-桃园结盟.md
    │   └── 003-短篇直放章.md       # Short or medium works may place chapter .md files directly
    ├── 番外/                      # What-If alternate worldlines or branch storylines
    │   └── <branchID>/
    │       ├── 支线.yaml          # Branch metadata and history-choice overrides
    │       └── 001-支线开篇.md
    └── 笔记/                      # Optional outlines, foreshadowing memos, and note fragments (excluded from book exports)
```

## Filesystem as Ordering Source of Truth

Directories and filenames are ordered by **natural numeric order plus code-point order** (for example, `001` < `002` < `010`, `第01卷` < `第02卷` < `第10卷`). When an Author or AI Agent adds or removes `.md` files directly, the change is picked up automatically with no separate index file to maintain.

When `书目.yaml` (or `卷.yaml`, `章节.yaml`, `支线.yaml`) defines an optional `排序` list:

- Listed items appear first in the order specified in `排序`.
- Unlisted new files or directories are appended automatically in natural order and are never dropped.

## Metadata Files

### `书目.yaml` (Optional)

| Field | Description |
|---|---|
| `书名` | Work title, used as the main title on export and EPUB `dc:title` |
| `作者` | Author credit, used as the author line on export and EPUB `dc:creator` |
| `简介` | Whole-book synopsis |
| `默认文风` | Freeform prose-style notes attached by default to writing context (coexists and stacks with `文风预设`) |
| `文本规范` | Optional book-level Writing Rules binding: `跟随作品默认` (default) / `关闭` / `内置默认` / `<preset-name>` (inheritance order: `支线.yaml` → `书目.yaml` → `规范/配置.yaml`) |
| `文风预设` | Optional book-level Style Preset binding: `跟随作品默认` (default) / `不限定` / `<preset-name>` (coexists and stacks with `默认文风`) |
| `导出` | Export settings, for example `{格式: [md, txt, epub], 语言: zh-CN}` |
| `排序` | Optional sort-override list (relative paths, directory names, or filenames) |

### `番外/<branchID>/支线.yaml`

| Field | Description |
|---|---|
| `标题` | Display name of the branch storyline |
| `简介` | Premise and background summary for the branch |
| `基准世界线` | Corresponding worldline ID |
| `基准时间` | Default time anchor for the branch (must conform to `设定/纪年.yaml`) |
| `锚点事件` | Single event ID or list of event IDs |
| `历史选择` | Mapping `{<eventID>: <branchID or 未发生>}`, applied during Timeline Sealing and What-If Simulation |
| `排序` | Optional branch chapter sort-override list |
| `文本规范` | Optional branch-level Writing Rules override: `跟随作品默认` (default) / `关闭` / `内置默认` / `<preset-name>` |
| `文风预设` | Optional branch-level Style Preset override: `跟随作品默认` (default) / `不限定` / `<preset-name>` |
| `默认文风` | Optional branch-level freeform prose-style notes |

## Chapter YAML Frontmatter

Chapter and scene `.md` files support standard YAML Frontmatter matching the Worldbook YAML style. **All keys are optional**; plain `.md` files without Frontmatter are read with graceful fallback.

| Field | Type | Default | Description |
|---|---|---|---|
| `标题` | Text | Filename without leading numeric prefix | Chapter or scene title |
| `状态` | Text | `草稿` | Recommended values: `草稿` / `润色` / `定稿`; custom values are allowed |
| `梗概` | Text | Empty | Chapter summary used as the previous-chapter recap and current-chapter context anchor |
| `时间` | Calendar text | Inherited from branch / anchor / opening | Chapter time anchor; must conform to `设定/纪年.yaml` |
| `世界线` | Text | Inherited from branch / default worldline | Worldline ID for this chapter |
| `地点` | Text | None | Current scene landmark ID (must be registered under `世界书/地点/`) |
| `场景` | Text | Same as `地点` | Specific scene phrase within the landmark |
| `视角` | Text | None (omniscient POV) | POV Character Group ID; when set, context automatically filters out private and secret details belonging to other characters |
| `出场` | List | `[]` | List of Character Group IDs appearing in this chapter |
| `锚点事件` | Text or list | `[]` | Already-occurred event IDs anchored by this chapter |
| `目标事件` | Text or list | `[]` | Target event IDs planned to advance in this chapter |
| `叙事顺序` | Text | `顺叙` | `顺叙` (chronological) / `倒叙` (flashback-frame) / `插叙` (interlude); `倒叙` and `插叙` are exempt from cross-chapter chronological reversal warnings |
| `来源存档` | Mapping | None | Roleplay-to-chapter provenance: `{存档ID: <saveId>, 楼层: [start, end]}` |
| `已记账` | Boolean | `false` | Set to `true` after end-of-chapter facts are extracted and successfully written back to the Worldbook |

## Author Beat-Comment Stripping

HTML comments `<!-- ... -->` in chapter prose serve as author beat notes and private memos:

- Kept intact and included inside `ygg novel context` writing context.
- Stripped automatically during word counting (`countNovelWords`) and book exports (`md` / `txt` / `epub`), so they never appear in finished books.

## The 12 `ygg novel` Sub-Actions

| Sub-Action | Purpose |
|---|---|
| `init` | Create the `书目.yaml`, `正文/`, `番外/`, and `笔记/` skeleton under `<project-dir>/小说/` |
| `list` | Scan the `小说/` directory tree and report volumes, chapters, multi-scene folders, branch storylines (`番外/`), notes, statuses, and word counts |
| `new` | Create a new volume chapter, multi-scene file, or branch storyline chapter `.md` using natural numbering and prefilled standard Frontmatter |
| `branch` | Create `小说/番外/<branchID>/支线.yaml`, validating the worldline, calendar date, and history choices |
| `context` | Run Timeline Sealing and deterministic Context Routing at the chapter anchor, stripping future events after the anchor and enforcing POV privacy filtering |
| `check` | Run Layer 1 deterministic Continuity Check across 5 categories (references, calendar and chronological reversals, character lifecycle, future and mutual-exclusion spoilers, and branch choices); `--deep-prompt` appends the Layer 2 spoiler-free deep-review prompt and Schema |
| `sync-prompt` | Generate the end-of-chapter fact-extraction prompt and 4-category proposal Schema (`newRoles`/`newEntries`/`dynamicEvents`/`confirmEvents`) |
| `sync-apply` | Validate a proposal and write incremental files back using legal Worldbook YAML rules, re-run in-memory `checkWorldbookCore` to confirm 0 new errors, save, and mark the chapter `已记账: true`; `--dry-run` previews without writing to disk |
| `play` | Derive an opening seed from the chapter anchor and its branch history choices and initialize a resumable `ygg play` save |
| `adapt` | Read a real `ygg play` save and floor range, strip system commands/comments, and emit an adaptation prompt plus a standard chapter `.md` tagged with `来源存档` |
| `export` | Export `md`, `txt`, or zero-dependency compliant EPUB 3 (first entry uncompressed `Stored` `mimetype` + `container.xml` + `content.opf` + `nav.xhtml` + `toc.ncx` + chapter XHTML files), supporting `main`/`all`/`branch:<ID>`/`chapter:<path>` |
| `config` | Inspect or atomically update `文本规范`, `文风预设`, and `默认文风` in `书目.yaml` or `支线.yaml` (with `--branch <branchID>`), and return the resolved three-level inheritance result |
