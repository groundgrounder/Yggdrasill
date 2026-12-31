# Reference: CLI Commands

This document is the full reference for the Yggdrasill CLI tool `ygg` (including the `ygg pack` packing subcommand), the scoped edit checklist, and current tool boundaries. For hands-on tutorials, see the [Author Guide](../authoring-guide.md); for detailed error codes and rule names, see [Reference: Checker Rules](checker-rules.md#commands).

## Invocation Overview

The commands below can be run from any project directory, passing `<worldbook-dir>` relative to the current directory. `ygg` is the executable alias for `cli/ygg.mjs` in `package.json`; if the CLI is not linked onto `PATH`, replace `ygg` with `node <yggdrasill-repo>/cli/ygg.mjs` (or `node cli/ygg.mjs` inside the repository):

```sh
ygg check <worldbook-dir> [--static-only] [--json]
ygg trace <worldbook-dir> <object-key> [--json]
ygg if <worldbook-dir> [--worldline <worldlineID>] [--plan <planID>] [--exclude <eventID>]... [--branch <eventID>:<branchID>]... [--disable-group <groupID>]... [--json]
ygg preview <worldbook-dir> <groupID> [--worldline <worldlineID>] [--time <date>] [--plan <planID>] [--state <session-json>] [--show-state] [--json]
ygg context <worldbook-dir> [--worldline <worldlineID>] [--time <date>] [--plan <planID>] [--state <session-json>] [--location <landmarkID>] [--scene <scene-text>] [--present <groupID>]... [--message <text>]... [--no-auto-init] [--raw] [--json]
ygg tree <worldbook-dir> [--out <file-path>] [--stats-only] [--json]
ygg status [project-dir-or-worldbook-dir] [--json]
ygg init <project-dir> [--era-prefix <prefix>] [--year-digits <int>] [--months <int>] [--days-per-month <int>] [--legacy-zh] [--force] [--json]
ygg pack [project-dir] [--face <card-manifest>] [--prepare-only] [--compatible <64-hex-fingerprint>]...
ygg unpack <card-file> -o <out-dir> [--force] [--json]
ygg format <worldbook-dir> [--check] [--write] [--json]
ygg migrate <worldbook-dir> [--dry-run] [--multi-only] [--json]
ygg migrate <project-dir-or-worldbook-dir> --to-english [--dry-run] [--iso-dates] [--clean-en-ban-prefix] [--json]
ygg play <sub-action> [--help]
ygg map <sub-action> [--help]
ygg novel <sub-action> [--help]
ygg norms <sub-action> [--help]
ygg mcp [--project <project-dir>] [--skills-dir <skills-dir>] [--read-only] [--help]
```

Default directory rules:

- `check` defaults to `worldbook/` (or legacy `世界书/`) under the current directory when `<worldbook-dir>` is omitted.
- `trace`, `if`, `preview`, `context`, `tree`, `map`, `format`, and `migrate` require an explicit Worldbook directory (or project directory for `migrate --to-english`).
- `status` diagnoses the current directory when omitted.
- `pack` resolves `[project-dir]` and `--face` relative to `cwd`; project directory defaults to `cwd`, and `--face` defaults to `<project-dir>/card.yaml` (or legacy `卡面.yaml`).
- `unpack` requires a packed Yggdrasill Character Card (JSON or PNG) and an output directory via `-o` / `--out`.
- `init` takes the new project directory to create.

Read-only vs write boundaries:

- `check`, `trace`, `if`, `preview`, `context`, `tree`, `map`, and `status` are read-only (`tree` writes a Markdown file only when `--out` is passed).
- `init` writes a layered skeleton only into the target directory; if scaffold files already exist, preflight rejects the run unless `--force` is passed.
- `format` is check-only by default and writes files only with explicit `--write`.
- `migrate` writes character profiles in the specified Worldbook by default; pass `--dry-run` to preview without writing (see [`migrate`](#migrate) below).
- `pack` writes build outputs to `adapter/bundle.generated.json` and `adapter/dist/` without modifying Worldbook source files.
- `unpack` statically parses packed cards (zero code execution), verifies the Worldbook hash, and restores `worldbook/`, `card.yaml` (or legacy equivalents), plus optional `yggdrasill.yaml`, `appearance/`, and `cover.png` into `-o`. Non-empty directories are rejected by default; `--force` safely clears only `worldbook/` and `appearance/` (and legacy aliases) inside the target and overwrites restored files while preserving unrelated files.
- None of these commands calls the Narrative Model.

Parameter and runtime error codes are documented in [Reference: Checker Rules](checker-rules.md#commands). The top-level CLI supports `ygg --help` / `-h` (prints full usage to `stdout`) and `ygg --version` / `-v` (prints the version to `stdout`). All 17 subcommands support `--help` / `-h` (prints subcommand usage to `stdout`). All help/version invocations exit `0`; unknown flags, missing required arguments, or invalid arguments write to `stderr` and exit non-zero.

## check

`check` is the everyday validation entry point. It first runs static checks across directories, declarations, entries, Character Groups, events, Character Perspectives, event arcs, openings, provenance, and text. When static checks report zero errors, it runs Protocol sampling.

| Usage | Purpose |
|---|---|
| `ygg check <worldbook-dir>` | Full check: run sampling after static checks pass |
| `ygg check <worldbook-dir> --static-only` | Static checks only; skip Timeline Sealing and sampling |
| `ygg check <worldbook-dir> --json` | Emit machine-readable errors, hints, and summary |

Sampling tests the Worldbook via the Protocol without calling a model and primarily verifies:

- At most one profile applies per variant (profile mutual exclusion).
- Timeline Sealing succeeds across sampled years with default settings, and again with all Character Groups enabled rotating through variant indices.
- Each opening plan seals cleanly on its own.
- Each branch of every opening option (including `未发生`) seals cleanly when added to default opening settings.

When static checks produce errors, the full check skips sampling and emits a `抽样.未执行` hint. Diagnostics have two levels: errors (must fix) and hints (for Author judgment). Exit code is non-zero only when errors exist; hint-only results still exit `0`. Do not ignore hints solely because the exit code is `0`.

Before making edits, run the check once and record existing errors and hints. Re-run the same command afterward and report pre-existing issues separately from newly introduced ones. Never claim an unrun check passed.

Examples:

```sh
ygg check examples/camelot/worldbook
ygg check examples/camelot/worldbook --static-only
```

## trace

`trace` locates an object across the entire Worldbook: what references it, what it references, its provenance, and any anomalies found during lookup. It builds a single read-only reference index without modifying the Worldbook.

There are nine object key kinds:

| Kind | Object Key Syntax | Example | Description |
|---|---|---|---|
| Event | `事件:<eventID>` | `事件:桃园结义` | Preset event; dynamic events are outside the Worldbook reference index |
| Event Arc | `事件串:<arcID>` | `事件串:榜文聚义` | Arc members and endings |
| Character Group | `角色组:<groupID>` | `角色组:刘备` | Variants, profile entries, and referencing conditions or mutations |
| Profile | `档案:<groupID>:<profileID>` | `档案:刘备:刘备·白身期` | Profile entry, activation condition, and prose references |
| Entry | `条目:<library>:<entryID>` | `条目:装备:双股剑` | Entry keys must include the library name |
| Plot Flag | `剧情标记:<flagID>` | `剧情标记:董卓之命` | Declared plot flag |
| Worldline | `世界线:<worldlineID>` | `世界线:正史` | Timeline-wide worldline plus Character Group overrides, conditions, and plan references |
| Opening Option | `开局选项:<index>` | `开局选项:1` | The Nth entry in the opening options file and its event references |
| Opening Plan | `开局方案:<planID>` | `开局方案:榜前长叹` | Plan worldline, opening location, history choices, Character Groups, and play settings |

Output has five sections:

- `对象`: Object key, kind, ID, and defining file.
- `引用它`: Every object, file, and field referencing it, tagged with reference kind and polarity.
- `它引用`: Objects referenced by this object.
- `出处`: Matching records under `author/sources/` (legacy `作者资料/出处/`).
- `异常`: Missing reference targets, key ambiguity, missing object, and similar issues.

Always run `trace` before structural edits and list every file and field under `引用它` so they stay synchronized. Negations (`none`) in event or branch prerequisites are tagged as exclusions so they are never confused with positive prerequisites. `trace` lists direct references only and does not compute impact surfaces; use `if` for impact analysis.

Variants and Character Perspectives have no standalone `trace` key; inspect their owning `角色组:` or `事件:` instead. Object references inside mutation values are indexed too: set-ability members and set-variable members register under `变化.声明引用`, map keys register under `变化.映射键`, and legal valueless `移除` operations do not trigger false positives. Any Error-severity anomaly (including `引用.目标不存在`, `引用.结构`, `出处.结构`) causes `trace` to exit non-zero; hint-only anomalies (such as `事件树.不可达`) still exit `0`.

Examples:

```sh
ygg trace examples/camelot/worldbook '事件:The Coronation of Arthur'
ygg trace examples/camelot/worldbook '角色组:Arthur'
```

## if

`if` seals the timeline twice using the end of the timeline (after all event windows close) as the opening clock: once with default rules, and once with the supplied plan and overrides. It has no `--time` flag; to shift opening time, use an opening plan or adjust event windows on a copy.

| Option | Purpose |
|---|---|
| `--worldline <worldlineID>` | Start the `if` path from the specified worldline and compare full-timeline differences against the default worldline; when combined with `--plan`, must match the plan's worldline |
| `--plan <planID>` | Start the `if` path from `history/opening-plans/<planID>.yaml` |
| `--exclude <eventID>` | Exclude an event from occurring; repeatable |
| `--branch <eventID>:<branchID>` | Force an event onto the specified branch; repeatable |
| `--disable-group <groupID>` | Disable a Character Group; repeatable |
| `--json` | Emit machine-readable output with fixed top-level keys |

Explicit exclusions, branches, and disabled groups override matching plan settings. Options may be combined.

Output compares four diff categories:

| Section | Meaning |
|---|---|
| 没发生 | Events occurring in the default path that do not occur on this `if` path (potential gaps for the Author to evaluate) |
| 新发生 | Events absent from the default path that occur on this `if` path |
| 分支不同 | Events occurring on both paths with different selected branches, showing both default and `if` branches |
| 停住的事件串 | Event arcs that started but have no reachable ending |

Two additional sections are included:

- `影响面`: Lists downstream events that can no longer occur per event, along with reference locations. Evaluates only event-confirmation nodes inside event prerequisites (a missing event invalidates positive references; all other conditions are unconstrained). A large impact surface suggests revisiting whether prerequisites over-encoded source-text order; it is a hint, not a gate.
- `异常`: Read, plan, event, branch, Character Group, or sealing errors. Non-empty errors cause a non-zero exit code.

Example:

```sh
ygg if examples/camelot/worldbook --branch 'Ector Kneels to Arthur:Arthur Refuses the Crown'
```

This switches `Ector Kneels to Arthur` from its default branch to `Arthur Refuses the Crown`, causing 38 downstream events not to occur (0 new events, 0 stalled arcs) at timeline end `AD502`. After editing events or branches, first run the default path to confirm no unintended changes, then run affected plans, exclusions, or branches to verify only expected path shifts.

`if` compares preset events and branches only; First-Appearance Initialization and dynamic events are excluded. It inspects structural paths, not narrative quality.

## preview

`preview` performs one read-only Timeline Sealing and calls the Protocol's `initializationPreview` to report the profile, abilities, and equipment written on a Character Group's first appearance. Passing `--show-state` also prints the Character Group's full state after sealing (or from `--state`). It writes nothing, calls no model, and reuses the real Protocol resolution.

| Option | Purpose |
|---|---|
| `--worldline <worldlineID>` | Seal under the specified worldline; cannot be combined with `--state` |
| `--time <date>` | Specify opening time; defaults to timeline end (after all event windows close), matching `if` |
| `--plan <planID>` | Seal with `history/opening-plans/<planID>.yaml`; when `--time` is omitted, timeline end is still used and plan `start_time` does not override it |
| `--state <session-json>` | Read an already-sealed session JSON instead of sealing; cannot be combined with `--worldline`, `--time`, or `--plan` |
| `--show-state` | Also output the full state of the target Character Group after sealing (or from `--state`), including `所在`, `职位`, `身份`, `关系`, abilities, and equipment; human-readable output adds a `状态` block between `预览` and `异常` |
| `--json` | Emit fixed top-level keys `角色组`, `开局`, `方案`, `预览`, `原因`, `异常`; with `--show-state`, emits 7 keys adding `状态` after `原因` |

`预览` has the shape `{档案ID, 能力, 装备}`; when no initialization is needed it is `null`, with `原因` set to `未启用`, `已初始化`, or `当前档案不成立`. `--state` verifies existing session state (already-initialized groups report `预览: null` and `原因: 已初始化`). With `--show-state`, even `未启用` or `已初始化` groups still return their state object (`{}` if nothing has been written yet); `状态` is `null` if a prerequisite step fails.

Examples:

```sh
ygg preview examples/camelot/worldbook Arthur --time AD498-01-01 --show-state
ygg preview examples/camelot/worldbook Arthur --plan "New Year's Morning in London" --json
ygg preview examples/camelot/worldbook 'Sir Kay' --show-state --json
ygg preview examples/camelot/worldbook Arthur --state /tmp/session.json
```

`preview` checks only First-Appearance Initialization and post-sealing character state; it does not evaluate narrative quality or replace `check` sampling. Sealing failures, missing Character Groups or plans, or indeterminate timelines exit non-zero using the error codes in [Reference: Checker Rules](checker-rules.md#commands).

## context

`context` performs a read-only sealing (or loads `--state`), simulates a scene as requested, runs current Context Routing, and prints total character count, per-section counts, and budget usage for experiences, candidates, and entry libraries. It writes nothing and calls no model.

| Option | Purpose |
|---|---|
| `--worldline <worldlineID>` | Seal under the specified worldline and load worldline-specific overview files; cannot be combined with `--state` |
| `--time <date>` | Specify opening time; defaults to the plan's `开局时间`, then timeline end |
| `--plan <planID>` | Seal using `history/opening-plans/<planID>.yaml`; cannot be combined with `--state` |
| `--state <session-json>` | Load an already-sealed session JSON instead of sealing |
| `--location <landmarkID>` | Simulate current location; if `--scene` is omitted, scene defaults to the landmark ID |
| `--scene <scene-text>` | Simulate scene text inside current location; when passed alone, the session must already have a current location |
| `--present <groupID>` | Simulate a present Character Group; repeatable, sorted by code point |
| `--message <text>` | Recent message for Mention detection; repeatable |
| `--no-auto-init` | Skip pre-initializing unappeared present Character Groups; triggers `上下文.场景` if gated |
| `--raw` | Output the full rendered context text directly |
| `--json` | Emit fixed top-level keys `输入`, `汇总`, `预算`, `审计`, `正文`, `异常` |

Unless `--no-auto-init` is passed, unappeared Character Groups listed via `--present` automatically undergo Protocol First-Appearance Initialization (recorded under `输入.模拟初始化`) so simulated scenes are not blocked by the first-appearance gate. `汇总` counts total and per-section characters by Unicode code point; `审计` records inclusion/skip reasons for experiences and candidates plus used characters and budgets per library, matching live routing output. It does not evaluate narrative quality or replace `check`.

Example:

```sh
ygg context examples/camelot/worldbook --plan "New Year's Morning in London" --location 'The Tourney Field' --present Arthur --present 'Sir Kay'
```

## tree

`tree` performs a read-only export of a deterministic Markdown Event Tree plus static dialogue-line statistics. It does not read `reference/` (legacy `来源资料/`); original lines are identified strictly by exact match against `author/sources/` (`作者资料/出处/`) line records. Verbatim accuracy against source texts is verified manually by the Author.

| Usage | Purpose |
|---|---|
| `ygg tree <worldbook-dir>` | Print the full Markdown Event Tree to stdout; repeated runs are byte-for-byte identical |
| `ygg tree <worldbook-dir> --stats-only` | Print only the Event Tree and dialogue-line statistics summary |
| `ygg tree <worldbook-dir> --out <file-path>` | Write Markdown output (overwrites by default), suited for `author/generated/event-tree.md` |
| `ygg tree <worldbook-dir> --json` | Emit `世界书`, `摘要`, `事件串`, `独立事件`, `台词统计`, `markdown`, `输出文件`, `异常` |

Output paths are validated: targeting anywhere inside `<worldbook-dir>` (including the directory itself) fails with `事件树导出.路径` and exits non-zero without creating any file. Body output includes event trigger windows, classification, confirmation policy, core participants, locations, positive prerequisites and exclusions, reachability, branches (default flag and mutation count), and line counts, plus event arc structure, per-group line totals, Character Perspectives lacking lines, and structural anomalies.

Examples:

```sh
ygg tree examples/camelot/worldbook --stats-only
ygg tree examples/camelot/worldbook --out /tmp/camelot-event-tree.md
```

## map

Read-only queries for Worldbook locations, layer basemap canvas pixel lookup tables, and offline static SVG validation. All sub-actions support `--help` / `-h`.

```sh
ygg map tree <worldbook-dir> [--json]
ygg map distance <worldbook-dir> <from-locationID> <to-locationID> [--rate <rate-name>] [--json]
ygg map slice <worldbook-dir> <focus-locationID> [--worldline <worldlineID>] [--time <date>] [--plan <planID>] [--state <session-json>] [--present <groupID>]... [--max-nearby <positive-int>] [--json]
ygg map canvas <worldbook-dir> [parent-locationID] [--width <positive-int>] [--height <positive-int>] [--padding <non-negative>] [--json]
ygg map validate-svg <svg-file-path> [--json]
```

- `tree` displays hierarchy, relative and global coordinates, independent spaces, passages, and basemaps grouped by space partition. JSON includes `空间配置`, `根底图`, `空间分区`, `节点`, and `通道边`.
- `distance` reports straight-line bearing, distance, elevation delta, and travel time. Shortest paths through passages use equivalent distance, breaking ties by hop count and then location ID code point. Cross-space pairs omit straight-line metrics; routes containing unmeasured segments omit total duration. `--rate` limits output to one rate; otherwise the default rate is listed first followed by alternates. JSON includes `起点`, `终点`, `同空间`, `直线`, `通道路径`, and `摘要`.
- `slice` lists the active Location Chain, nearby locations and exits, direct children, and character distribution. Defaults to initial locations. `--worldline`, `--time`, and `--plan` run read-only sealing and cannot be combined with `--state`. Repeat `--present` to exclude present characters. `--max-nearby` caps nearby/exit counts (default 6). JSON includes `焦点地点`, `切片`, and `文本`.
- `canvas` computes physical bounds, proportional `viewBox`, and pre-converted `(svgX, svgY)` pixel coordinates for locations and same-layer passages (`x` east positive, `y` north positive, `svgY` inverted downward) for the world root or `[parent-locationID]`. `--width` defaults to `1000` (range `200` to `8000`); omitting `--height` rounds automatically from physical aspect ratio; `--padding` defaults to `0.15` (range `0` to `1`). JSON includes `targetLocationId`, `targetFile`, `spaceId`, `boundsBase`, `boundsFormatted`, `viewBox`, `scale`, `nodes`, `edges`, and optional `themeTokens`.
- `validate-svg` checks a `.svg` file offline against the static safety subset (blocks scripts, active elements, event attributes, external links, XML `<!ENTITY>` definitions, etc.). Passes exit `0`; failures list all errors and exit `1`. JSON includes `文件`, `合法`, `错误`, and `异常`.

Successful JSON also contains `世界书` (`文件` for `validate-svg`) and an empty `异常` array. Failures exit non-zero, write errors to `stderr`, and include `异常` on `stdout` when `--json` is passed.

## status

`status` performs a read-only inventory of Layers 0–5 for a project root (or `worldbook/` directory; legacy `世界书/` supported): reading ledgers, declarations and global prose, entry counts per library, Character Groups and event skeletons (including one read-only static check), Character Perspectives and line counts, staging/candidate file counts, and the Card Manifest. It reports `当前阶段`, concrete `缺口`, and `推荐skill`.

| Usage | Purpose |
|---|---|
| `ygg status [project-dir-or-worldbook-dir]` | Defaults to the current directory; accepts either project root or its `worldbook/` (or legacy `世界书/`) |
| `ygg status <dir> --json` | Emit `项目`, `各层`, `计数`, `台词统计`, `静态检查`, `当前阶段`, `缺口`, `推荐skill`, `异常` |

Static-check errors are recorded in the result without changing the exit code; only missing paths or diagnostic failures exit non-zero. It modifies nothing and does not replace per-layer exit gates.

Example:

```sh
ygg status examples/camelot
```

## init

`init` creates a new project's canonical English layered skeleton by default: 9 directories under `worldbook/`, 6 directories under `author/`, and `reference/`. It writes `settings/calendar.yaml` (ISO format) from flags, copies default `event-types.yaml` and `session-vars.yaml`, and creates a minimal `libraries.yaml` (declaring `locations` and `factions`). Pass `--legacy-zh` to scaffold the legacy Chinese layout (`世界书/`, `作者资料/`, `来源资料/`). The generated scaffold passes `check --static-only` immediately.

| Option | Purpose |
|---|---|
| `--era-prefix <prefix>` | Calendar prefix (default `AR` in English mode; `纪元` with `--legacy-zh`) |
| `--year-digits`, `--months`, `--days-per-month` | Calendar parameters (defaults `4`, `12`, `30`); `--year-digits` must be an integer `1`–`11`, `--months` and `--days-per-month` must be integers `1`–`99` |
| `--legacy-zh` | Generate the legacy Chinese directory and YAML schema instead of the canonical English layout |
| `--force` | Overwrite the four existing scaffold files; does not delete or overwrite any other files |
| `--json` | Emit `项目目录`, `世界书目录`, `纪年`, `已创建目录`, `已写入文件`, `跳过或覆盖说明`, `异常` |

Without `--force`, all target files are preflight-checked first; if any exists, `初始化.已存在` is raised and the command exits non-zero without writing partial files.

Example:

```sh
ygg init ../my-world --era-prefix AR --year-digits 3 --months 12 --days-per-month 30
ygg init ../legacy-world --legacy-zh --era-prefix 中平 --year-digits 3 --months 12 --days-per-month 30
```

## format

`format` standardizes YAML formatting without altering Worldbook content or semantics. Formatting choices (block vs flow style, indentation, quotes) sit outside all five layers and never trigger Checker errors; run `format` whenever you want uniform layout.

| Usage | Behavior |
|---|---|
| `ygg format <worldbook-dir>` | Check-only by default; lists differing files and exits non-zero if diffs exist |
| `ygg format <worldbook-dir> --check` | Explicit check mode, identical to default |
| `ygg format <worldbook-dir> --write` | Rewrite only files with actual formatting differences |
| `ygg format <worldbook-dir> --json` | Emit `项目`, `文件`, `异常`, `已写入` |

`--check` and `--write` are mutually exclusive.

Formatting uses 2-space indentation and LF line endings, block style for non-empty mappings and sequences, and `{}` / `[]` for empty collections. Known keys follow reference-table ordering; unknown keys follow sorted by code point. List ordering, field values, prose, comments, aliases, and merges are preserved. Duplicate keys, cyclic aliases, and parse errors prevent writes. Only recognized `.yaml` and `.txt` Worldbook files are processed; symlinks are skipped, and writes replace files atomically via same-directory temporary files while preserving permissions.

`format` is not a Checker and does not validate structure, references, or wording; always run `check` afterward. On real projects, run without `--write` first to review diffs before writing; test repository samples (`examples/`) only on copies.

Example:

```sh
ygg format examples/camelot/worldbook --check
```

## migrate

`migrate` supports two workflows:

1. **Full-project schema migration (`--to-english`)**: deterministically migrates a legacy Chinese project (`世界书/`, `小说/`, `规范/`, `地图/`, `外观/`, `卡面.yaml`, `作者资料/`, `来源资料/`) and its YAML keys, built-in enums, and optional dates to the canonical English disk protocol. Fails fast with `目录.双语冲突` if English and legacy Chinese synonyms already coexist.
2. **Profile baseline lifting (default)**: lifts single-layer basic info in an existing Worldbook into group-level baselines plus stage deltas, and removes duplicate initial abilities inheritable along `parent_profile` (`前置档案`) chains. Character Voice & Persona, initial equipment, and all other profile settings keep their existing semantics.

| Usage | Behavior |
|---|---|
| `ygg migrate <project-dir> --to-english --dry-run` | Read-only preview of all directory renames, file rewrites, and empty-dir removals |
| `ygg migrate <project-dir> --to-english` | Execute the lossless migration to the canonical English schema |
| `ygg migrate <project-dir> --to-english --iso-dates` | Also convert calendar formatting to ISO dates (`YYYY-MM-DD`) |
| `ygg migrate <project-dir> --to-english --clean-en-ban-prefix` | Normalize English `ban_list` items by removing redundant Chinese `不` prefixes |
| `ygg migrate <worldbook-dir>` | Write profile baseline lifting in place for Character Groups with profiles |
| `ygg migrate <worldbook-dir> --dry-run` | Read-only preview listing planned additions, rewrites, and deletions |
| `ygg migrate <worldbook-dir> --multi-only` | Process only Character Groups with at least two profiles; combinable with `--dry-run` |
| `ygg migrate <dir> --json` | Combinable with the flags above; emits structured JSON change summary |

`--to-english` cannot be combined with `--multi-only`; `--iso-dates` and `--clean-en-ban-prefix` require `--to-english`. Before writing, the tool validates in memory; any conflict or mismatch aborts with zero disk writes. Re-running `migrate` on an already migrated project is strictly idempotent.

```sh
ygg migrate ./my-legacy-project --to-english --dry-run
ygg migrate ./my-legacy-project --to-english
ygg check ./my-legacy-project/worldbook
ygg format ./my-legacy-project/worldbook --check
```

## pack

`ygg pack` compiles a Worldbook that passes static checks together with the Yggdrasill runtime, protocol text templates, Card Manifest, and optional `<project-dir>/appearance/` (legacy `外观/`) theme pack into a SillyTavern-ready Character Card JSON with a Build Manifest. See [Chapter 6 — Packing Mechanism](../06-sillytavern-adapter.md#packing-mechanism).

```sh
ygg pack [project-dir] [--face <card-manifest>] [--prepare-only] [--compatible <64-hex-fingerprint>]...
```

| Option | Resolution and Purpose |
|---|---|
| `[project-dir]` | Resolved relative to `cwd`; defaults to `cwd` |
| `--face <card-manifest>` | Resolved relative to `cwd`; defaults to `<project-dir>/card.yaml` (or legacy `卡面.yaml`) |
| `--prepare-only` | Run validation and opening rehearsal and generate `adapter/bundle.generated.json` without invoking `esbuild` |
| `--compatible <64-hex-fingerprint>` | Repeatable 64-character lowercase hex legacy program fingerprint added to `兼容程序` in the Build Manifest |

Packing validates required Card Manifest fields (`card_id`, `card_version`, `name`, `description`, `greeting`), default `opening` mapping, and optional `opening_commands`; rejects `<命令>` inside `greeting`; executes static Worldbook checks and a rehearsal run of opening commands; validates and bundles optional `<project-dir>/appearance/` themes under declarative security redlines into `bundle.themes` (excluded from Worldbook hash); verifies bundled modules via local `esbuild` against the program manifest; and confirms `/author/` (`/作者资料/`) is excluded. Output card files are written to `adapter/dist/<name>.json`.

Examples:

```sh
ygg pack examples/camelot
# Or specify the project path from any directory
node cli/ygg.mjs pack examples/camelot --prepare-only
```

## unpack

`unpack` statically restores a packed Yggdrasill JSON card or SillyTavern-exported PNG Character Card (detected by the 8-byte PNG magic signature; supports `tEXt`, `zTXt`, and `iTXt`, preferring `ccv3` and falling back to `chara`) back into an editable, repackable local project directory. Parsing runs with **zero code execution**, recomputing `世界书哈希` byte-for-byte against the manifest and writing nothing if verification fails.

```sh
ygg unpack <card-file> -o <out-dir> [--force] [--json]
```

| Option | Resolution and Purpose |
|---|---|
| `<card-file>` | Required packed Yggdrasill card (JSON or PNG); rejects symlinks and non-regular files |
| `-o, --out <dir>` | Required output directory (rejects filesystem root and ancestors containing the input card file) |
| `-f, --force` | When the output directory exists and is non-empty, safely clears only `worldbook/` and `appearance/` (and legacy aliases) and overwrites restored files while keeping unrelated files; otherwise fails with `unpack.已存在` and zero writes |
| `--json` | Emit fixed top-level keys `来源`, `格式`, `卡信息`, `输出目录`, `世界书文件数`, `含运行参数`, `主题数`, `已提取封面`, `世界书哈希`, `已写入文件`, `异常` |

Restored output includes:

- `<out-dir>/worldbook/`: all Worldbook files at their original paths (legacy cards restore `世界书/`).
- `<out-dir>/card.yaml`: Card Manifest restored in `pack` allowlist key order.
- `<out-dir>/yggdrasill.yaml`: restored verbatim when runtime parameters are present.
- `<out-dir>/appearance/`: restored `theme.yaml` and optional `theme.css` when card-specific themes are present.
- `<out-dir>/cover.png`: original cover image extracted from PNG cards (never placed inside `worldbook/`).

For ordinary SillyTavern cards or standalone Lorebooks not packed by Yggdrasill, `unpack` returns `unpack.非世界树卡` and recommends `ygg-migrate` in [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills).

Examples:

```sh
ygg unpack ./三国演义.png -o ./三国演义-本地
ygg unpack ./三国演义.json -o ./三国演义-本地 --force --json
```

## play

`play` manages local roleplay saves. Every sub-action supports `--help` / `-h` and `--saves-dir <dir>`. The saves directory resolves in order: explicit flag, `YGG_PLAY_SAVES_DIR`, then `saves/` under the current directory. File arguments resolve relative to `cwd`.

```sh
ygg play inspect <source-dir-or-card-file> [--lorebook <lorebook-file>] [--out <out-dir>] [--force]
ygg play sandbox-init <saveId> --spec <spec.json> [--prefs <json-or-file>] [--force]
ygg play card-init <saveId> --source <dir-or-JSON/PNG> [--plan <ID>] [--worldline <ID>] [--time <date>] [--roleplay <groupID>] [--player-spec <json>] [--prefs <json-or-file>] [--living] [--force]
ygg play context <saveId> [--input <text> | --input-file <file>] [--json]
ygg play stage <saveId> (--narration-file <file> [--input <text> | --input-file <file>] [--force] | --clear)
ygg play keep-prompt <saveId> (--narration-file <file> [--input-file <file>] | --pending) [--hint-file <file>] [--out <file>]
ygg play commit <saveId> (--narration-file <file> [--input-file <file>] | --pending) --keep-file <file> [--allow-partial]
ygg play status <saveId>
ygg play cast <saveId> [--role <roleID-or-display-name>] [--present] [--json]
ygg play config <saveId> [--text-norms <inherit|off|builtin|preset-name>] [--text-norms-custom <text>] [--clear-text-norms] [--options on|off] [--options-mode text|native] [--style-mode inherit|off|custom] [--style <text>] [--style-preset <preset>] [--pov <pov>] [--length <length>] [--clear-style] [--narrator on|off] [--narrator-preset <preset>] [--narrator-name <name>] [--narrator-role <role>] [--narrator-traits <traits>] [--narrator-voice <voice>] [--clear-narrator] [--living on|off] [--prefs <json-or-file>]
ygg play undo <saveId> [--to <floor>]
ygg play check <saveId>
ygg play list
ygg play export <saveId> --out <out-project-dir> [--plan-id <ID>] [--adopt-player] [--promote-events] [--pack] [--force]
```

- `inspect` statically probes external sources (zero code execution, never modifies source directories), distinguishing three kinds: Yggdrasill project or Worldbook directory (`kind: "yggdrasill-project"`), packed Yggdrasill card `.png`/`.json` (`kind: "yggdrasill-card"`, statically verifying Worldbook hash in memory), and ordinary SillyTavern card `.png`/`.json` or standalone Lorebook `.json` (`kind: "sillytavern"`, reusing unpack support to extract core description, First Message, and Lorebook index/preview). Yggdrasill sources return `worldlines`, `plans`, `roles`, and `defaultOpening`; ordinary SillyTavern cards accept `--lorebook <lorebook-file>` to attach a standalone Lorebook and `--out <out-dir>` to unpack and save (non-empty target requires `--force`, and output must not overlap input). Passing `--lorebook`/`--out` on Yggdrasill sources, or `--force` without `--out`, exits `2` with zero writes.
- `sandbox-init` generates a Lore-Updates Worldbook with zero preset events following the [Sandbox Spec](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/references/sandbox-spec.md). Opening writes `session.json`, `state.json`, `floors/0000.json`, and `chat.jsonl`. Reads initial roleplay preferences from `spec.游玩偏好` and `--prefs <json-or-file>` (the latter overrides the former; stored only in `session.json` without touching `worldbook/`).
- `card-init` mounts a project directory, Worldbook directory, or packed Yggdrasill card. Local Worldbooks are mounted read-only by default; passing `--living` creates an isolated copy inside the save. Packed cards are always statically unpacked as a save copy. `--roleplay` and `--player-spec` are mutually exclusive (`--player-spec` accepts a JSON object or path to one). `--prefs <json-or-file>` writes initial roleplay preferences to `session.json` only. When card defaults are absent, supply an opening plan or valid opening date. Rebuilding an existing save with `--force` also cleans `<saves-dir>/.tmp/<saveId>/`.
- `context` prints narrative context text by default (injecting roleplay instructions and current preference block); `--json` also returns `preferences`, audit, and floor number. Input flags are mutually exclusive. If an unsettled `pending` floor exists, `context` refuses to advance with exit code `2` (`stage: "pending"`).
- `stage` records a pending floor inside the isolated temp directory `<saves-dir>/.tmp/<saveId>/` (`pending.json` and `floor-NNNN/` working files) without modifying the save directory or appearing in `list`. If a `pending` floor already exists without `--force`, exits `2`; `--force` clears the old temp directory before overwriting; `--clear` deletes the temp directory and is mutually exclusive with staging flags; blank prose exits `2` with zero writes.
- `keep-prompt` outputs the standalone Background State Update prompt and Schema (saving to file with `--out`). When a Narrator is enabled, isolation rules are appended to `system` so the background model does not mistakenly create profiles or events for the Narrator. `--pending` is mutually exclusive with `--narration-file` / `--input-file`, reads staged input/prose, validates baseline floor, and automatically attaches `pending.lastError` if `--hint-file` is omitted after a failed attempt.
- `commit` accepts Background State Update JSON (optionally wrapped in a fenced JSON block). It validates extension entries and Worldbook integrity before validating core state mutations and executing the Protocol. Failures write structured errors to `stderr` and exit `2`, leaving the save at its previous floor. `--pending` is mutually exclusive with `--narration-file` / `--input-file`: failures preserve staging, increment `attempts`, and record `lastError`; success atomically publishes the floor and clears staging (`pendingCleared: true`). Running synchronous `commit` without `--pending` while `pending` exists also exits `2` (`stage: "pending"`). `--allow-partial` commits succeeding Protocol commands while reporting failing ones (JSON, Schema, and Worldbook checks must still pass).
- `status` and `list` emit JSON status summaries (including normalized `preferences` and any active `pending` summary with a `stale` flag). `undo` rolls back one turn by default, or to `--to <floor>` between `0` and `currentFloor - 1`; it restores dynamically added files, state, and chat history while preserving `session.json` preferences and cleaning `<saves-dir>/.tmp/<saveId>/` (`clearedPending: true` if a pending floor was cleared). `check` runs static checks and sampling and exits `1` on errors.
- `cast` read-only inspects live dynamic state for the player, present characters, and appeared characters (active profile stage, age, multi-level Location Chain, alive/deceased status, appearance changes, abilities, available skills, equipment, and non-empty session variables) without modifying the save or temp files; works even with unsettled `pending` (emitting a notice). Prints a readable panel by default or JSON with `--json`; `--present` filters to the player and present characters; `--role <roleID-or-display-name>` matches one appeared character by ID, display name, or alias. Enforces strict anti-spoiler boundaries: unappeared characters never appear in lists, and querying an unappeared or missing character exits `2` (`stage: "cast"`) without leaking information.
- `config` views or partially updates roleplay preferences (`textNorms`, `textNormsCustom`, `turnOptions`, `turnOptionsMode` defaulting to `text` with optional `native`, `style` including `mode: inherit|off|custom`, and `narratorPersona` including `preset`) plus the Lore Updates toggle `--living on|off` (`--living on` is permitted only for saves with an isolated `worldbook/` copy; read-only mounted Worldbooks exit `2` with `stage: "preferences"`, while disabling is always allowed). Atomically updates only `session.json` without modifying `worldbook/`, `state.json`, `chat.jsonl`, `floors/*`, or `.tmp/`, and is **never blocked by unsettled `pending`**. With no mutation flags, returns `{ok: true, saveId, updated: false, living, preferences, resolvedNorms}`. `--prefs <json-or-file>` serves as base with explicit flags overriding it (setting `--narrator-preset`/`name`/`role`/`traits`/`voice` without `--narrator off` auto-enables the Narrator). `--options`, `--narrator`, and `--living` accept only `on`/`off`/`true`/`false` (case-insensitive); `--options-mode` accepts `text`/`native`; `--style-mode` accepts `inherit`/`off`/`custom`. Conflicts between `--clear-text-norms`/`--clear-style`/`--clear-narrator` and matching fields (or non-empty fields inside `--prefs`), or invalid structures, exit `2` (`stage: "preferences"`).
- `export` produces a standalone Worldbook project with a new opening plan, merging into `plan_openings` when a Card Manifest exists. If the source project has `guidelines/` (or legacy `规范/`), it is copied to the exported project root without mixing into `worldbook/` or packing into cards. Refuses export when unsettled `pending` exists (exit `2`, `stage: "pending"`). `--adopt-player` absorbs a custom player character; `--promote-events` promotes dynamic events to preset events; `--pack` additionally builds the packed JSON Character Card. Both init commands and `export` require `--force` to replace an existing target directory.

## norms

`norms` manages the creative guidelines multi-preset pool (`rules/`, `styles/`, `narrators/`) and project default bindings (`guidelines/config.yaml`) under `<project-dir>/guidelines/` (legacy `规范/`), sibling to `worldbook/` and `novel/` without affecting the Worldbook hash. All 6 sub-actions support `--help` / `-h` and `--json`, reject symlinks and path traversal, forbid saving reserved words (`off`, `关闭`, `inherit`, `跟随作品默认`, `unrestricted`, `不限定`, `builtin`, `内置默认`), and refuse to delete read-only built-in presets.

```sh
ygg norms list [project-dir] [--category <rules|styles|narrators>] [--json]
ygg norms show [project-dir] <category> <preset-name> [--raw] [--json]
ygg norms save [project-dir] <category> <preset-name> (--file <file> | --content <text>) [--title <title>] [--summary <summary>] [--force] [--json]
ygg norms delete [project-dir] <category> <preset-name> [--json]
ygg norms use [project-dir] [--text-norms <off|builtin|preset-name>] [--style <unrestricted|preset-name>] [--json]
ygg norms import-st [project-dir] --file <st-preset.json> [--all] [--split] [--include-shell] [--category <rules|styles|narrators>] [--name <preset-name>] [--title <title>] [--summary <summary>] [--prompt-only] [--save] [--force] [--json]
```

- `list` shows built-in read-only baselines (1 Writing Rules preset `builtin`, 6 Style Presets, 2 Narrator baselines) alongside project custom presets (tagged with `source` and `readonly`) plus current `guidelines/config.yaml` bindings. Category accepts `rules`/`text-norms`, `styles`/`style`, and `narrators`/`narrator` (and legacy Chinese names).
- `show` displays preset details; `--raw` prints the full plain-text Markdown source with YAML Frontmatter ready to reuse as a custom preset template.
- `save` atomically writes `<project-dir>/guidelines/<category>/<preset-name>.md` from `--file` or `--content` (`--force` required to overwrite). Optional `--title` and `--summary` override metadata (mapping to `name` and `identity` for `narrators`).
- `delete` removes a project custom preset (refuses read-only built-ins). If `guidelines/config.yaml` references the deleted preset, it resets that binding to its default (`off` or `unrestricted`) and reports it under `resetBindings`.
- `use` views or atomically updates `<project-dir>/guidelines/config.yaml`, verifying the target preset exists in the pool before writing.
- `import-st` reads and parses a SillyTavern preset JSON (up to 16 MB; rejects symlinks and non-regular files; counts and strips top-level `extensions` before parsing). Runs macro unwrapping/cleanup (`setvar`/`addvar`/`setglobalvar`/`addglobalvar`, `getvar` deduplication, `{{//}}` and `{{trim}}` removal), body purification (strips outer single-brace wrappers, HTML comments, pseudo-container tags, and stray punctuation; fixes malformed headings and demotes nested headings; normalizes role placeholders and cleans extra spaces between Chinese characters), 7-category noise filtering, and mutual-exclusion conflict detection. Enabled entries flagged as `酒馆外壳` are skipped by default (`--include-shell` includes them). `--prompt-only` emits the AI cleanup prompt and JSON Schema (`--all` includes disabled optional entries). `--save --split` requires no `--category` (optional `--name` sets the base Writing Rules preset name) and splits out 1 baseline `文本规范` preset plus multiple standalone `文风` presets (with POV/length metadata) and optional `旁白` preset. Legacy `--save --category <category> --name <preset-name>` remains supported for single-file offline merge (`--force` required to overwrite).

## novel

`novel` is the writing CLI peer to `play`, built around `<project-dir>/novel/` (legacy `小说/`; see [Writing Directory Reference](novel.md)). Across 12 sub-actions with English flags, it provides initialization, tree listing, chapter/storyline creation, creative-guidelines binding configuration, POV-sealed Context Routing, deterministic Continuity Check (including optional travel hints), Sync to Worldbook write-back, Roleplay from Chapter, Adapt from Roleplay, and multi-format export (Markdown, TXT, EPUB 3).

```sh
ygg novel init [project-dir] [--title <title>] [--author <author>] [--style <style>] [--force] [--json]
ygg novel list [project-dir] [--branch <branchID>] [--json]
ygg novel new [project-dir] --title <title> [--volume <volume-dir>] [--branch <branchID>] [--chapter-dir <chapter-dir>] [--time <date>] [--location <landmarkID>] [--pov <groupID>] [--present <ID,ID>] [--json]
ygg novel branch [project-dir] <branchID> --title <branch-title> [--worldline <ID>] [--time <date>] [--premise <premise>] [--choice <eventID>:<branchID-or-not_occurred>]... [--json]
ygg novel context [project-dir] <chapter-rel-path> [--json]
ygg novel check [project-dir] [chapter-rel-path] [--deep-prompt] [--json]
ygg novel sync-prompt [project-dir] <chapter-rel-path> [--out <file>] [--json]
ygg novel sync-apply [project-dir] <chapter-rel-path> --proposal <proposal-json-file> [--dry-run] [--json]
ygg novel play [project-dir] <chapter-rel-path> --save <saveId> [--saves-dir <dir>] [--living] [--force] [--json]
ygg novel adapt [project-dir] --save <saveId> [--saves-dir <dir>] [--from <start-floor>] [--to <end-floor>] [--out-chapter <chapter-rel-path>] [--prompt-only] [--json]
ygg novel export [project-dir] --format <md|txt|epub> --out <out-file> [--scope <main|all|branch:<ID>|chapter:<path>>] [--json]
ygg novel config [project-dir] [--branch <branchID>] [--text-norms <inherit|off|builtin|preset-name>] [--style-preset <inherit|unrestricted|preset-name>] [--style <note>] [--clear-style] [--json]
```

- `init`, `list`, `new`, and `branch` manage `book.yaml`, `chapters/` (volumes, chapters, and multi-scene folders), `branches/<branchID>/branch.yaml`, and `notes/` under `<project-dir>/novel/`. Natural numeric ordering applies automatically; optional `order` lists in `book.yaml` place listed items first and append unlisted items afterward.
- `context` combines chapter YAML Frontmatter and branch history choices to run deterministic Timeline Sealing and routing, automatically reading `<project-dir>/guidelines/` with `branch.yaml` → `book.yaml` → `guidelines/config.yaml` three-level inheritance to inject Writing Rules and Style Presets (output stays unchanged when none are configured). Future events past the anchor are strictly stripped (`excludedFutureEventCount`, `excludedFutureEventIds`); setting `pov` filters out private and secret fields belonging to non-POV characters.
- `check` runs Layer 1 deterministic Continuity Check (including optional travel hints) covering reference validity, calendar legality and cross-chapter non-flashback chronological reversals, `倒叙`/`插叙` exemptions, character lifecycle conflicts, future/cross-worldline/branch-simulation mutual-exclusion spoilers, and branch history-choice validity. Exits non-zero on errors. `--deep-prompt` appends the Layer 2 spoiler-free deep-review prompt and JSON Schema.
- `sync-prompt` generates the end-of-chapter fact-extraction prompt and 4-category proposal Schema (`newRoles`, `newEntries`, `dynamicEvents`, `confirmEvents`). `sync-apply` validates the proposal, confirms 0 new Worldbook errors via in-memory `checkWorldbookCore`, writes to `worldbook/`, and marks the chapter `synced: true` (invalid proposals are rejected; `--dry-run` previews without writing).
- `play` derives an opening seed from the chapter anchor and initializes a real resumable `ygg play` save ready for `status`/`context`. `adapt` extracts clean plot from a real `ygg play` save and floor range, generates a polishing prompt honoring `<project-dir>/guidelines/` and `book.yaml` bindings, and writes a standard chapter `.md` tagged with `source_save`.
- `export` produces `md`, `txt`, or zero-dependency compliant EPUB 3 across `main`, `all`, `branch:<ID>`, or `chapter:<rel-path>`, automatically stripping Frontmatter and `<!-- ... -->` author comments while excluding `notes/`.
- `config` views or atomically updates `writing_rules`, `style_preset`, and `default_style` (supplemental notes; clearable with `--clear-style`) in `novel/book.yaml` or `novel/branches/<branchID>/branch.yaml`, verifying referenced presets exist and returning the three-level inheritance result.

## mcp

`ygg mcp` exposes a zero-runtime-dependency MCP (JSON-RPC 2.0) server over stdio. It defaults to newline-delimited JSON-RPC frames and also supports `Content-Length:` framed messages. All protocol responses go to `stdout`; diagnostics go solely to `stderr`.

| Option | Purpose |
|---|---|
| `--project <dir>` | Default project directory or its `worldbook/` (or legacy `世界书/`) subdirectory; when omitted, binds lazily while handshake, tool listing, and skill discovery remain active |
| `--skills-dir <dir>` | Explicit skills root directory, taking priority over `YGG_SKILLS_DIR`, sibling `../yggdrasill-skills`, and `~/.agents/skills` |
| `--read-only` | Read-only mode: hides all write tools from `tools/list` and blocks write calls in `tools/call` |
| `--help`, `-h` | Print help to `stdout` and exit `0` without touching the filesystem |
| `--version`, `-v` | Print version to `stdout` and exit `0` |

Example stdio MCP configuration for standard clients or external AI Agents:

```json
{
  "mcpServers": {
    "yggdrasill": {
      "command": "ygg",
      "args": ["mcp", "--project", "<project-dir>"]
    }
  }
}
```

To attach an external AI Agent in read-only mode, append `"--read-only"` to `args`. If `ygg` is not linked on `PATH`, set `"command"` to `"node"` and prepend `"<yggdrasill-repo>/cli/ygg.mjs"` to `args`.

### Tool Inventory

Every project-scoped tool accepts an optional `project_dir` argument resolved in order: `args.project_dir` → `--project` → launch working directory (passing `<project>/世界书` automatically resolves the project root).

- **Always-on read-only tools (24)**:
  - Worldbook and spatial: `ygg_check`, `ygg_status`, `ygg_context`, `ygg_what_if`, `ygg_tree`, `ygg_map_tree`, `ygg_map_distance`, `ygg_map_slice`, `ygg_map_canvas`, `ygg_map_validate_svg`
  - Roleplay and writing read-only: `ygg_play_status`, `ygg_play_context`, `ygg_play_bookkeeper_prompt`, `ygg_novel_list`, `ygg_novel_context`, `ygg_novel_check`, `ygg_novel_review_prompt`, `ygg_novel_sync_prompt`
  - Guidelines and packing preview: `ygg_norms_list`, `ygg_norms_show`, `ygg_norms_parse_st_preset`, `ygg_pack_preview`
  - Skill discovery and reading: `ygg_skills_list`, `load_skill` (reads `SKILL.md` and relative paths under `references/` in directory order, rejecting traversal paths and symlinks)
- **Write tools (17, exposed only without `--read-only`)**:
  - Worldbook and basemap: `ygg_init`, `ygg_format`, `ygg_migrate`, `ygg_map_save_svg_basemap`
  - Roleplay saves and preferences: `ygg_play_init_sandbox`, `ygg_play_init_card`, `ygg_play_commit`, `ygg_play_rollback`, `ygg_play_export`, `ygg_play_config`
  - Writing sync, export, and guidelines management: `ygg_novel_sync_apply`, `ygg_novel_export`, `ygg_novel_config`, `ygg_norms_save`, `ygg_norms_delete`, `ygg_norms_use`, `ygg_pack`

### Read-Only Resources

- `yggdrasill://guide`: Layered project structure, writing and roleplay conventions, and MCP tool quick reference.
- `yggdrasill://instructions`: Read-only view of the active project's root `AGENTS.md`, if present.
- `yggdrasill://skills/catalog`: JSON catalog of discovered skills.

## Scoped Edit Checklist

During card authoring, advance through the layered exit gates detailed in [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/README.md).
Afterward, edit by tier according to the tier definitions and minimal check matrix in [`tools-and-checks.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/shared/tools-and-checks.md). The steps below explain how to execute each tier without introducing separate rules.

### Shared Prerequisites

1. Run `check --static-only --json` first and save existing errors and hints as your baseline; also run full `check` when sampling is needed.
2. Record the files, fields, object keys, and expected outcomes for this edit; for Narrative Conditions, also record the five-slot applicability scope.

### Schema Tier (Layer 2)

Before editing:

- Locate the target declaration file and key, and read all legal values and reference rules.
- Run `trace` for declarations with object keys: `剧情标记:<ID>` for plot flags, `条目:<library>:<ID>` for entries. Object references inside mutation values appear too; enum values of plot flags, ranks, and vocabularies are not object references and must be gathered via reverse checklists and text search.
- Rank sequences, abilities, entry libraries, and vocabularies lack object keys: delete or rename the target value on a disposable temp copy, run `check --static-only --json`, and record every reported file, rule, and message as the reverse checklist, then discard the copy.
- Search plain-text mentions with `grep -rn '<old-value>' <worldbook-dir> <author-notes>` and record each hit with its disposition: migrate, keep as ID/display name, or delete.
- List every Layer 3 field still referencing the old value as `file → field → current value → migrated value`; mark items with no replacement as `proposed delete` for Author confirmation.

After editing:

- Update declarations first, then migrate Layer 3 content per the checklist; never silently drop values or leave stale values in unresolvable fields.
- Run static checks and full `check`; compare against the baseline and take responsibility for any new errors.
- When event prerequisites, mutations, event arcs, or openings are affected, run `if` for affected plans, exclusions, or branches and reconcile every diff against the migration checklist.
- Report old vs new declaration values, the reverse checklist and text-hit list, disposition of each item, and `check` / `if` results.

### Structural Tier (Layer 3)

Before editing:

- Run `trace` on the target object (`事件串:<ID>` for event arcs, `角色组:<ID>` for Character Groups, `档案:<groupID>:<profileID>` for profiles).
- List every source object, file, and field under `引用它`; each must stay synchronized after editing.

After editing:

- Update all references and affected prose. If an ID changes, confirm no saves require compatibility or write an old-to-new ID migration table.
- Run static checks and full `check`. For event, branch, event-arc, or opening edits, run affected `if` comparisons and verify only intended path shifts appear; run `preview` if First-Appearance Initialization changes.
- Re-run `format --check --json`; edited files should not enter the diff set, and any change in diff count must be explained by added or deleted files.
- Report the object key, before/after reference list, `if` path diffs, static and full check results, and unresolved items.

### Text Tier (Layers 4–5)

Before editing:

- Record the target file, field, and current text; distinguish ordinary text from Narrative Conditions (narrative condition, branch condition, intervention condition, trigger situation, and trigger restriction; branch outcome is ordinary text).
- For Narrative Conditions, write down the five-slot applicability scope: subject, location, time, branch, and trigger situation (see [`writing-redlines.md`](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/shared/writing-redlines.md)).

After editing:

- Edit text fields only; do not bundle structural, declaration, test, or Checker edits.
- Re-verify Narrative Conditions slot by slot; if scope shifted, revert or split out a structural-tier change. `check` and `if` do not judge semantic scope—this requires manual review.
- Run `check` and `format --check --json`; edited files should not enter the diff set. Pure text edits do not require `if` comparisons.
- When editing `settings/text-rules.yaml` (`设定/文本规范.yaml`), confirm Layer 5 does not relax Layer 4.
- Report files and fields edited, ordinary text vs Narrative Condition, before/after five-slot comparison, manual review notes, and check results.

For every tier, the report must record at minimum: what changed, which tier it belongs to, which checks ran and their results, pre-existing issues, and newly introduced issues. Never claim an unrun check passed. Passing `check` does not prove state assertions or condition scopes stayed unchanged. Never alter tests, the Checker, or declarations merely to silence a failure.

## Current Tool Boundaries

This reference describes only accepted tools and workflows. Respect the following boundaries and unshipped entry points rather than assuming commands or UI views that do not exist:

- **`preview` checks first appearance only**: It prints the profile, abilities, and equipment written on a Character Group's first appearance after sealing; it does not display routing context, evaluate narrative quality, or replace `check` sampling. Returns `null` with a reason when already initialized, disabled, or profile resolution fails.
- **`trace` object-key scope**: `trace` has no standalone keys for variants or Character Perspectives; opening options and opening plans are queried directly with `开局选项:<index>` and `开局方案:<planID>`; variants go through `角色组:`, and Character Perspectives go through `事件:`.
- **`trace` mutation-table reference scope**: Set-ability and set-variable members register under `变化.声明引用`; map keys register under `变化.映射键`; legal valueless `移除` operations do not emit false positives. Rank and vocabulary values are not object references and still require the schema-tier reverse checklist.
- **CLI read/write boundaries**: `check`, `trace`, `if`, `preview`, `context`, `tree`, `map`, and `status` are read-only; `init` writes only new project skeletons (`--force` overwrites scaffold files); `format --write` and `migrate` write files. Do not expect non-existent automatic extraction entry points.
- **`check` sampling scope**: It seals via the Protocol to verify profile mutual exclusion, runtime sealing, opening plans, and opening options; it does not evaluate prose style, narrative quality, or live model roleplay. Text quality still requires Author and reviewer judgment.
- **`format` responsibility**: It standardizes YAML layout only and does not validate fields, references, conditions, or wording; run `check` afterward.
- **Provenance verbatim verification**: The Checker confirms referenced events, Character Perspectives, and lines exist; whether lines match source texts verbatim and belong to the right speaker requires manual Author verification.
- **Long-form migration samples**: This manual does not ship a full migration case study; see [Overview — Current Status](../00-architecture.md#current-status). Do not treat your own project as a verified large-scale migration sample.
- **Worldbook vs Character Card differences**: Packing and SillyTavern adaptation (opening frontend, Background State Update, patching and non-debug isolation, floor replay, A/B/C upgrade compatibility, and local packing vs Release distribution; legacy save migration across major record-format versions is not yet in scope for the current release) need to be understood alongside [Chapter 6 — Implementation Status](../06-sillytavern-adapter.md#implementation-status).

Keep your boundaries while authoring: work directly on real projects only after confirming git or backup protection; test repository samples (`examples/`) and destructive probes (such as schema-tier reverse-checklist probes) only on disposable temp copies. When you discover specification gaps, report them to maintainers rather than patching skills, CLI, Protocol, Checker, or presets to bypass the problem.
