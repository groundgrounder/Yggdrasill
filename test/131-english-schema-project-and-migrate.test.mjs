import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {packCard} from '../adapter/pack.mjs';
import {validateThemeEntry} from '../adapter/themes.mjs';
import {inspectCard, unpackCard} from '../adapter/unpack.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {migrateProjectToEnglish} from '../core/migrate.mjs';
import {
  exportBuiltinPresetMarkdown,
  extractNormsFiles,
  parseNormPresetMarkdown,
  parseNormsConfig,
  resolvePlayNorms,
  scanNormsPool,
  stringifyNormPreset,
  stringifyNormsConfig,
} from '../core/norms.mjs';
import {
  applyNovelSyncProposal,
  buildNovelContext,
  checkNovelConsistency,
  parseNovelMarkdown,
  scanNovelTree,
  stringifyNovelMarkdown,
} from '../core/novel.mjs';
import {buildPlayContext, exportPlayToCanon, initCardSession} from '../core/play.mjs';
import {inspectProjectStatusCore, StatusError} from '../core/project-status-core.mjs';
import {
  convertDateToIso,
  denormalizeCardToEnglish,
  denormalizeThemeToEnglish,
  normalizeCard,
  normalizeGuidelinesConfig,
  normalizeNovelFrontmatter,
  normalizeThemeConfig,
  resolveProjectSlot,
} from '../core/schema-i18n.mjs';
import {createTempPackRepo} from './helpers.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const sanguoDir = path.join(repo, 'examples/三国演义');

async function makeTempDir(t, prefix = 'ygg-en-schema-02a-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function writeFiles(root, table) {
  for (const [rel, content] of Object.entries(table)) {
    const full = path.join(root, ...rel.split('/'));
    await fs.mkdir(path.dirname(full), {recursive: true});
    await fs.writeFile(full, content, 'utf8');
  }
}

async function exists(target) {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function listAllFiles(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listAllFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

function makeEnglishWorldbookFiles({includeAuthorSecret = false} = {}) {
  const files = {
    'yggdrasill.yaml': `settings:
  experiences:
    count: 6
    chars: 1200
  candidates:
    count: 4
    chars: 600
  present_characters:
    full_count: 3
    chars: 1200
  entry_chars:
    default: 400
    locations: 500
  mention_window: 2
`,
    'card.yaml': `card_id: test.camelot.en-02a
card_version: 1.0.0
name: Camelot Mini
description: A minimal English-schema worldbook for integration tests.
opening:
  start_time: AR001-04-02
  plan: arrival
greeting: |-
  Dawn breaks over the stone gate of Camelot.
opening_commands:
  - confirm_init:
      character_group_id: arthur
  - write_scene:
      current_location:
        landmark: camelot
        scene: Courtyard Gate
      present:
        arthur: true
`,
    'appearance/theme.yaml': `id: camelot-slate
name: Camelot Slate
description: Stone slate and brass theme.
default: true
base: classic
css_file: theme.css
layout:
  floor_variant: card
  prose_enhance: true
  dialogue_highlight: true
  first_line_indent: false
tokens:
  --ygg-accent: "#b58d3d"
`,
    'appearance/theme.css': `[data-ygg-theme="camelot-slate"] .ygg-panel {\n  letter-spacing: 0.02em;\n}\n`,
    'maps/realm.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#eee"/></svg>\n`,
    'guidelines/config.yaml': `writing_rules: builtin
style: crisp_en
narrator: chronicler_en
`,
    'guidelines/rules/clean_en.md': `---
title: Clean English Prose
summary: Keep sentences direct and grounded.
---

Avoid cliches and omniscient hints.
`,
    'guidelines/styles/crisp_en.md': `---
title: Crisp English
summary: Short sentences and concrete verbs.
pov: third-person limited
length: medium
---

Favor strong verbs and quiet pacing.
`,
    'guidelines/narrators/chronicler_en.md': `---
name: Chronicler
identity: Royal court archivist
personality: Calm and observant
tone: Measured and concise
---

Record visible facts only.
`,
    'worldbook/settings/calendar.yaml': `prefix: AR
year_digits: 3
months: 12
days_per_month: 30
format: iso
`,
    'worldbook/settings/ranks.yaml': `combat: [novice, knight, champion]
`,
    'worldbook/settings/abilities.yaml': `dimensions:
  martial:
    type: single_rank
    rank: combat
    overall_power: true
skill_rules: []
`,
    'worldbook/settings/event-types.yaml': `main_types: [world, personal]
world_event: world
tags: [court, oath]
outcomes:
  status_change: [present, location, profile_transition]
  plot_change: [plot_flags]
  gear_change: [equipment]
`,
    'worldbook/settings/libraries.yaml': `locations:
  organization: hierarchy
  fields:
    type:
      required: true
      values: [citadel, hall]
    summary:
      required: true
      shape: text
equipment:
  organization: category
  levels: [type]
  fields:
    type:
      required: true
      values: [sword]
    summary:
      required: true
      shape: text
`,
    'worldbook/settings/session-vars.yaml': `vocab:
  equipment_state: [intact, damaged, destroyed]
character:
  loyalty:
    number: [0, 100]
`,
    'worldbook/settings/plot-flags.yaml': `gate_opened: [closed, open]
`,
    'worldbook/settings/character-types.yaml': `packs: [main]
categories: [ruler]
`,
    'worldbook/settings/space.yaml': `base_unit: km
unit_conversions:
  km: 1
time_unit: day
travel_rates:
  ride: 40km/day
default_mode: ride
terrain_factors:
  road: 1
`,
    'worldbook/overview/world.txt': `summary: The citadel of Camelot stands above the western valley.\n`,
    'worldbook/roleplay-rules/conduct.txt': `tone: Keep narration restrained and grounded in physical detail.\n`,
    'worldbook/locations/locations.txt': `basemap:
  file: realm.svg
  bounds: [0km, 0km, 100km, 100km]
`,
    'worldbook/locations/camelot.txt': `id: camelot
name: Camelot
type: citadel
summary: White stone citadel guarding the western pass.
coords: [50km, 50km]
`,
    'worldbook/equipment/sword/excalibur.txt': `id: excalibur
name: Excalibur
type: sword
unique: true
summary: Ceremonial blade drawn from the stone.
`,
    'worldbook/characters/arthur/group.yaml': `display_name: Arthur
aliases: [King Arthur]
pack: main
category: ruler
enabled_by_default: true
default_variant: arthur
init_mode: explicit
initial_location: camelot
variants:
  - variant_id: arthur
    display_name: Arthur
    aliases: [Young King]
    summary: Newly crowned sovereign of Camelot.
profiles:
  - profile_id: arthur_youth
    variants: [arthur]
    default: true
    initial_abilities:
      martial: knight
    initial_equipment:
      - equipment_id: excalibur
        state: intact
        position: belt
`,
    'worldbook/characters/arthur/basic-info.txt': `name: Arthur
titles: [King of the Britons]
gender: male
birth_year: AR-018
species: human
origin: Raised in the quiet shires before claiming the crown.
appearance:
  hair: Short dark brown hair
  eyes: Clear gray eyes
  build: Lean and steady frame
  features: [Calloused sword hand]
attire: [Wool cloak fastened with brass pin]
abilities:
  traits: [Steady footing in formation]
  skill_notes: []
`,
    'worldbook/characters/arthur/profiles/arthur_youth/persona.txt': `core_identity: [Reluctant young king]
principles: [Keep oaths spoken before the gate., Listen before drawing steel.]
values: [Honor, Duty]
speech:
  self_and_address: Plain royal pronouns
  sentence_style: [Direct and measured]
  tone_shifts:
    - Under threat: Firmer and briefer.
  situational_variance:
    - With trusted friends: Softer and more open.
  inner_vs_outer: [Calm exterior hides doubt]
  verbal_tics: [Hold the line]
general_reactions:
  - When challenged: Answers quietly and stands ground.
  - When thanked: Nods briefly and turns to the next task.
relationship_behavior:
  - With loyal knights: Values loyalty proven by deed.
taboos:
  - Never break an oath
  - Do not mock the fallen
`,
    'worldbook/history/worldlines/main.yaml': `summary: The founding chronicle of Camelot.
default: true
character_groups:
  arthur:
    enabled: true
    variant_id: arthur
`,
    'worldbook/history/opening-options.yaml': `free_combination: true
options:
  - event_id: coronation
    question: Was Arthur already crowned?
    choices:
      crowned: He took the crown at dawn.
      not_occurred: He has not yet been crowned.
`,
    'worldbook/history/opening-plans/arrival.yaml': `worldline: main
summary: Arrival at Camelot gate after the oath.
start_time: AR001-04-02
start_location: camelot
character_groups:
  arthur:
    enabled: true
    variant_id: arthur
history_choices:
  coronation: not_occurred
`,
    'worldbook/history/arcs/founding.yaml': `summary: Founding of Camelot.
events: [coronation]
endings:
  - event_id: coronation
    branch_id: crowned
`,
    'worldbook/history/events/coronation/event.txt': `event_id: coronation
title: Coronation at the Gate
summary: Arthur swears the founding oath before the assembled knights.
main_type: world
tags: [court, oath]
outcomes: [plot_change]
scope: The whole realm hears the oath.
trigger_time:
  earliest: AR001-03-01
  latest: AR001-03-10
location: [camelot]
confirmation_policy: conditional
core_participants: [arthur]
public_info: [Arthur stands before the white stone gate.]
default_branch: crowned
branches:
  - branch_id: crowned
    branch_conditions: Knights kneel and affirm the oath.
    branch_outcomes: The gate opens and the reign begins.
    changes:
      - path: world.plot_flags.gate_opened
        op: set
        value: open
`,
    'worldbook/history/events/coronation/characters/arthur.txt': `event_id: coronation
character_group_id: arthur
character_summary: Arthur accepts the burden of the crown.
character_role: [central oath-taker]
applies_to_branches: [crowned]
entry_conditions: Present at the gate.
knowledge: [Knows the pact struck with the wardens.]
subjective_memory: [The morning air tasted of iron and rain.]
trigger_dialogue:
  - situation: Speaking before the knights
    lines: [The stone holds no crown without service.]
    purpose: Anchor the oath in duty.
    emotion: Steady and solemn
    restrictions: [Only before the gate opens.]
`,
    'novel/book.yaml': `title: Rise of Camelot
author: Test Author
description: Chronicles of the first spring.
writing_rules: builtin
style_preset: crisp_en
export:
  language: en
`,
    'novel/outline.md': `# Outline\n\nSpring arrives at Camelot.\n`,
    'novel/chapters/01-gate.md': `---
title: The White Gate
status: draft
synopsis: Dawn breaks at Camelot before the oath.
time: AR001-04-02
worldline: main
location: camelot
scene: Courtyard Gate
pov: arthur
cast: [arthur]
anchor_event: coronation
narrative_order: chronological
synced: false
---

Arthur stood quietly before the white stone gate of Camelot.
`,
    'novel/storylines/alt_dawn/storyline.yaml': `title: Alternate Dawn
base_worldline: main
base_time: AR001-04-02
history_choices:
  coronation: not_occurred
`,
    'novel/storylines/alt_dawn/01-delay.md': `---
title: Delayed Oath
status: polishing
time: AR001-04-02
location: camelot
pov: arthur
cast: [arthur]
narrative_order: flashback
synced: false
---

The wind crossed the ramparts in silence.
`,
  };
  if (includeAuthorSecret) {
    files['author/notes.md'] = 'TOP_SECRET_AUTHOR_MARKER_DO_NOT_LEAK\n';
    files['author/sources/ch1.yaml'] = `- event_id: coronation\n  character_group_id: arthur\n  line: The stone holds no crown without service.\n  source: Chronicle ch.1\n`;
  }
  return files;
}

test('schema-i18n: project slots, card/theme/guidelines/novel roundtrips, and ISO date conversion', () => {
  assert.deepEqual(resolveProjectSlot(['worldbook', 'card.yaml'], 'worldbook'), {
    en: 'worldbook', zh: '世界书', found: 'worldbook', locale: 'en', conflict: false,
  });
  assert.equal(resolveProjectSlot(['worldbook', '世界书'], 'worldbook').conflict, true);

  assert.equal(convertDateToIso('中平001年04月02日', {前缀: '中平', 年位数: 3, 月数: 12, 每月天数: 30}), '中平001-04-02');
  assert.equal(convertDateToIso('AR前018年', {prefix: 'AR', year_digits: 3, months: 12, days_per_month: 30}), 'AR-018');
  assert.equal(convertDateToIso('AD 0050年01月05日', {prefix: 'AD ', year_digits: 4, months: 12, days_per_month: 30}), 'AD 0050-01-05');

  const cardNorm = normalizeCard({
    card_id: 'cid', card_version: '1.0', name: 'Name', description: 'Desc',
    opening: {start_time: 'AR001-01-01', plan: 'p1'},
    greeting: 'Hi',
    opening_commands: [{confirm_init: {character_group_id: 'arthur'}}],
  });
  assert.equal(cardNorm.issues.length, 0);
  assert.equal(cardNorm.value.卡ID, 'cid');
  assert.equal(cardNorm.value.开局.开局时间, 'AR001-01-01');
  assert.deepEqual(cardNorm.value.开场命令, [{确认初始化: {角色组ID: 'arthur'}}]);
  const cardEn = denormalizeCardToEnglish(cardNorm.value);
  assert.equal(cardEn.card_id, 'cid');
  assert.equal(cardEn.opening.start_time, 'AR001-01-01');

  const themeNorm = normalizeThemeConfig({
    id: 'my-theme', name: 'My Theme', css_file: 'theme.css',
    layout: {floor_variant: 'card', prose_enhance: true, dialogue_highlight: false, first_line_indent: true},
  });
  assert.equal(themeNorm.issues.length, 0);
  assert.equal(themeNorm.value.样式文件, 'theme.css');
  assert.equal(themeNorm.value.布局.每楼形态, 'card');
  assert.equal(denormalizeThemeToEnglish(themeNorm.value).layout.floor_variant, 'card');

  assert.ok(validateThemeEntry({
    id: 'valid-en-theme', name: 'Valid EN Theme', base: 'modern',
    layout: {floor_variant: 'minimal', prose_enhance: true},
  }).layout.每楼形态 === 'minimal');
  assert.throws(() => validateThemeEntry({
    id: 'conflict-theme', name: 'Conflict', layout: {floor_variant: 'card', 每楼形态: 'bar'},
  }), /双语冲突/u);
});

test('norms: English guidelines/ full flow and bilingual conflict interception', () => {
  const files = {
    'guidelines/config.yaml': `writing_rules: builtin\nstyle: crisp_en\nnarrator: chronicler_en\n`,
    'guidelines/rules/custom_en.md': `---\ntitle: Custom Rule\nsummary: Keep prose crisp.\n---\nNo fillers.\n`,
    'guidelines/styles/crisp_en.md': `---\ntitle: Crisp EN\nsummary: Direct style.\npov: third-person\nlength: short\n---\nUse active verbs.\n`,
    'guidelines/narrators/chronicler_en.md': `---\nname: Archivist\nidentity: Court keeper\npersonality: Objective\ntone: Calm\n---\nObserve without judging.\n`,
    'worldbook/overview/world.txt': `summary: hello\n`,
  };
  const {normsFiles, restFiles} = extractNormsFiles(files);
  assert.equal(Object.keys(normsFiles).length, 4);
  assert.equal(Object.keys(restFiles).length, 1);

  const pool = scanNormsPool(normsFiles);
  assert.equal(pool.schemaLocale, 'en');
  assert.equal(pool.rootDir, 'guidelines');
  assert.equal(pool.config.文本规范, '内置默认');
  assert.equal(pool.config.文风, 'crisp_en');
  assert.equal(pool.config.旁白, 'chronicler_en');
  assert.equal(pool.byCategory.文风.crisp_en.path, 'guidelines/styles/crisp_en.md');
  assert.equal(pool.byCategory.文风.crisp_en.meta.人称, 'third-person');

  const resolved = resolvePlayNorms(null, pool);
  assert.equal(resolved.textNorms.enabled, true);
  assert.equal(resolved.style.enabled, true);
  assert.equal(resolved.style.pov, 'third-person');

  const cfgEn = stringifyNormsConfig(pool.config, {locale: 'en'});
  assert.match(cfgEn, /writing_rules: builtin/u);
  assert.match(cfgEn, /style: crisp_en/u);
  assert.match(cfgEn, /narrator: chronicler_en/u);
  assert.equal(parseNormsConfig(cfgEn).旁白, 'chronicler_en');

  const presetMd = stringifyNormPreset('style', {title: 'Test Style', pov: 'first-person'}, 'Body line.', {locale: 'en'});
  assert.match(presetMd, /^---\ntitle: Test Style\npov: first-person\n---/u);
  assert.equal(parseNormPresetMarkdown(presetMd, 'style', 'test').meta.人称, 'first-person');

  const builtinEn = exportBuiltinPresetMarkdown('rules', 'builtin', {locale: 'en'});
  assert.match(builtinEn, /title: Built-in Default/u);

  // Conflicts must fail fast
  assert.throws(() => extractNormsFiles({'guidelines/config.yaml': '', '规范/配置.yaml': ''}), /双语冲突/u);
  assert.throws(() => scanNormsPool({'guidelines/config.yaml': '', '规范/配置.yaml': ''}), /双语冲突/u);
  assert.throws(() => scanNormsPool({'guidelines/rules/a.md': 'x', 'guidelines/文本规范/b.md': 'y'}), /双语冲突/u);
  assert.throws(() => parseNormsConfig('writing_rules: off\n文本规范: 关闭\n'), /双语冲突/u);
  assert.equal(normalizeGuidelinesConfig({style: 'off', 文风: '关闭'}).issues[0].规则, '字段.双语冲突');
});

test('novel: English novel/ scanning, frontmatter roundtrip, context, consistency, sync, and conflict interception', async () => {
  const files = makeEnglishWorldbookFiles();
  const tree = scanNovelTree(files);
  assert.equal(tree.schemaLocale, 'en');
  assert.equal(tree.rootDir, 'novel');
  assert.equal(tree.book.书名, 'Rise of Camelot');
  assert.ok(tree.outline?.includes('Spring arrives'));
  assert.equal(tree.mainChapters.length, 1);
  assert.equal(tree.mainChapters[0].status, '草稿');
  assert.equal(tree.mainChapters[0].narrativeOrder, '顺叙');
  assert.equal(tree.branches.length, 1);
  assert.equal(tree.branches[0].id, 'alt_dawn');
  assert.equal(tree.branches[0].chapters[0].status, '润色');
  assert.equal(tree.branches[0].chapters[0].narrativeOrder, '倒叙');

  const enMd = stringifyNovelMarkdown({title: 'Ch 1', status: 'final', narrative_order: 'intercut', synced: true}, 'Prose.');
  assert.match(enMd, /^title: Ch 1/mu);
  assert.match(enMd, /^status: final/mu);
  assert.match(enMd, /^narrative_order: intercut/mu);
  assert.match(enMd, /^synced: true/mu);
  assert.equal(parseNovelMarkdown(enMd).frontmatter.状态, '定稿');
  assert.equal(parseNovelMarkdown(enMd).frontmatter.叙事顺序, '插叙');

  const ctx = await buildNovelContext(files, tree, 'novel/chapters/01-gate.md');
  assert.equal(ctx.ok, true);
  assert.equal(ctx.norms.style.active, 'crisp_en');
  assert.equal(ctx.anchor.pov, 'arthur');

  const check = await checkNovelConsistency(files, tree, 'all');
  assert.equal(check.stats.errorCount, 0, JSON.stringify(check.issues));

  const syncRes = await applyNovelSyncProposal(files, {
    newRoles: [],
    newEntries: [],
    dynamicEvents: [{
      id: 'gate_watch',
      事件标题: 'Gate Watch',
      事件概要: 'Arthur inspects the dawn watch.',
      主类型: 'world',
      标签: ['court'],
      事件结果: ['plot_change'],
      触发时间: {最早: 'AR001-04-02', 最晚: 'AR001-04-02'},
      地点: ['camelot'],
      核心参与者: ['arthur'],
      变化: [],
    }],
    confirmEvents: [],
  }, {chapterText: files['novel/chapters/01-gate.md'], chapterPath: 'chapters/01-gate.md'});
  assert.equal(syncRes.ok, true, JSON.stringify(syncRes.errors));
  assert.ok(syncRes.writtenFiles['worldbook/history/events/gate_watch/event.txt']);
  assert.match(syncRes.updatedChapterMarkdown, /synced: true/u);

  // Conflicts must fail fast
  assert.throws(() => scanNovelTree({'novel/book.yaml': 'title: A\n', '小说/书目.yaml': '书名: B\n'}), /双语冲突/u);
  assert.throws(() => scanNovelTree({'novel/chapters/1.md': 'a', 'novel/正文/2.md': 'b'}), /双语冲突/u);
  assert.throws(() => scanNovelTree({'novel/storylines/s/1.md': 'a', 'novel/剧情线/s/2.md': 'b'}), /双语冲突/u);
  assert.equal(normalizeNovelFrontmatter({title: 'A', 标题: 'B'}).issues[0].规则, '字段.双语冲突');
});

test('project-status-core & play/* operate on pure English project and reject bilingual conflicts', async t => {
  const tmp = await makeTempDir(t);
  const files = makeEnglishWorldbookFiles({includeAuthorSecret: true});
  await writeFiles(tmp, files);

  const status = await inspectProjectStatusCore(tmp, {fs, path});
  assert.equal(status.静态检查.错误, 0);
  assert.equal(status.各层.第1层.完成, true);
  assert.equal(status.各层.第2层.完成, true);
  assert.equal(status.各层.第3层.完成, true);
  assert.equal(status.各层.第5层.完成, true);
  assert.deepEqual(status.各层.第5层.卡面文件, ['card.yaml']);

  const session = await initCardSession({files});
  assert.equal(session.ok, true, JSON.stringify(session.errors));
  assert.equal(session.session.title, 'Camelot Mini');
  const playCtx = await buildPlayContext({files: session.files, state: session.state, input: 'Look at the gate.'});
  assert.match(playCtx.rendered, /Camelot/u);
  assert.match(playCtx.rendered, /crisp_en/u);

  const exported = await exportPlayToCanon({files: session.files, session: session.session, state: session.state, chatLines: session.chatLines});
  assert.equal(exported.ok, true, JSON.stringify(exported.errors));
  assert.ok(exported.files['card.yaml']);
  assert.equal(exported.files['卡面.yaml'], undefined);

  // Conflict rejection
  await fs.writeFile(path.join(tmp, '卡面.yaml'), '卡ID: dup\n', 'utf8');
  await assert.rejects(
    () => inspectProjectStatusCore(tmp, {fs, path}),
    err => err instanceof StatusError && err.code === '目录.双语冲突',
  );
});

test('adapter pack + unpack roundtrip pure English project with zero author leak and conflict rejection', async t => {
  const tmpProject = await makeTempDir(t, 'ygg-en-pack-src-');
  const tmpRepo = await createTempPackRepo(t);
  const outDir = await makeTempDir(t, 'ygg-en-pack-out-');
  const unpackedDir = await makeTempDir(t, 'ygg-en-unpacked-');

  await writeFiles(tmpProject, makeEnglishWorldbookFiles({includeAuthorSecret: true}));
  const quiet = {write: () => {}};
  const packed = await packCard({
    projectDir: tmpProject,
    faceFile: path.join(tmpProject, 'card.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    outputDir: outDir,
    stdout: quiet,
    stderr: quiet,
  });
  assert.equal(packed.prepareOnly, false);
  const cardText = await fs.readFile(packed.cardFile, 'utf8');
  assert.ok(!cardText.includes('TOP_SECRET_AUTHOR_MARKER_DO_NOT_LEAK'));
  assert.ok(!cardText.includes('/author/'));
  assert.ok(!cardText.includes('/作者资料/'));

  const inspected = await inspectCard(packed.cardFile);
  assert.equal(inspected.bundle.root, '/项目/worldbook');
  assert.equal(inspected.cardInfo.主题数, 1);

  const unpacked = await unpackCard(packed.cardFile, unpackedDir);
  assert.equal(unpacked.异常.length, 0);
  assert.equal(await exists(path.join(unpackedDir, 'card.yaml')), true);
  assert.equal(await exists(path.join(unpackedDir, 'worldbook/settings/calendar.yaml')), true);
  assert.equal(await exists(path.join(unpackedDir, 'appearance/theme.yaml')), true);
  assert.equal(await exists(path.join(unpackedDir, 'appearance/theme.css')), true);
  assert.equal(await exists(path.join(unpackedDir, '卡面.yaml')), false);
  assert.equal(await exists(path.join(unpackedDir, '世界书')), false);
  assert.equal(await exists(path.join(unpackedDir, 'author')), false);

  const checkUnpacked = await checkWorldbookCore(path.join(unpackedDir, 'worldbook'), {fs, path, checkBasemapFiles: false});
  assert.equal(checkUnpacked.errors.length, 0, JSON.stringify(checkUnpacked.errors));

  // Conflict rejection in packCard
  await fs.mkdir(path.join(tmpProject, '世界书'), {recursive: true});
  await assert.rejects(
    () => packCard({
      projectDir: tmpProject,
      faceFile: path.join(tmpProject, 'card.yaml'),
      repo: tmpRepo,
      adapterDir: path.join(tmpRepo, 'adapter'),
      outputDir: outDir,
      stdout: quiet,
      stderr: quiet,
    }),
    /双语冲突/u,
  );
});

test('migrateProjectToEnglish: migrates examples/三国演义 copy cleanly (dry-run + write + check + pack)', async t => {
  const copyDir = await makeTempDir(t, 'ygg-migrate-sanguo-');
  const tmpRepo = await createTempPackRepo(t);
  const outDir = await makeTempDir(t, 'ygg-migrate-sanguo-out-');
  await fs.cp(sanguoDir, copyDir, {recursive: true});
  const beforeFiles = await listAllFiles(copyDir);

  const dry = await migrateProjectToEnglish(copyDir, {write: false});
  assert.equal(dry.ok, true);
  assert.equal(dry.mode, 'dry-run');
  assert.ok(dry.summary.totalChanges > 0);
  assert.deepEqual(await listAllFiles(copyDir), beforeFiles, 'dry-run must not modify any file');

  const applied = await migrateProjectToEnglish(copyDir, {write: true});
  assert.equal(applied.ok, true);
  assert.equal(applied.mode, 'write');
  assert.equal(await exists(path.join(copyDir, 'worldbook')), true);
  assert.equal(await exists(path.join(copyDir, 'card.yaml')), true);
  assert.equal(await exists(path.join(copyDir, 'appearance/theme.yaml')), true);
  assert.equal(await exists(path.join(copyDir, 'appearance/theme.css')), true);
  assert.equal(await exists(path.join(copyDir, 'maps')), true);
  assert.equal(await exists(path.join(copyDir, 'author')), true);
  assert.equal(await exists(path.join(copyDir, '世界书')), false);
  assert.equal(await exists(path.join(copyDir, '卡面.yaml')), false);
  assert.equal(await exists(path.join(copyDir, '外观')), false);
  assert.equal(await exists(path.join(copyDir, '地图')), false);
  assert.equal(await exists(path.join(copyDir, '作者资料')), false);

  const check = await checkWorldbook(path.join(copyDir, 'worldbook'));
  assert.equal(check.errors.length, 0, JSON.stringify(check.errors));

  const quiet = {write: () => {}};
  const packed = await packCard({
    projectDir: copyDir,
    faceFile: path.join(copyDir, 'card.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    outputDir: outDir,
    stdout: quiet,
    stderr: quiet,
  });
  const cardText = await fs.readFile(packed.cardFile, 'utf8');
  assert.ok(!cardText.includes('/作者资料/'));
  assert.ok(!cardText.includes('/author/'));
});

test('migrateProjectToEnglish: full synthetic project with isoDates and cleanEnglishBanPrefix', async t => {
  const projDir = await makeTempDir(t, 'ygg-migrate-full-');
  const tmpRepo = await createTempPackRepo(t);
  const outDir = await makeTempDir(t, 'ygg-migrate-full-out-');

  await writeFiles(projDir, {
    'yggdrasill.yaml': `运行参数:\n  经历: {条数: 5, 字符: 1000}\n  在场角色: {完整人数: 3, 字符: 1200}\n  条目字符: {默认: 400, 地点: 500}\n`,
    'saves/keep.txt': 'LEAVE_SAVES_UNTOUCHED\n',
    '卡面.yaml': `卡ID: synth.camelot.migrate
卡版本: 1.0.0
名称: Synth Camelot
描述: Full legacy Chinese project with English prose and temporary ban prefixes.
开局:
  开局时间: AR001年04月02日
  方案: arrival
开场白: Dawn breaks at Camelot.
开场命令:
  - 确认初始化: {角色组ID: arthur}
  - 写场景: {当前地点: {地标: camelot, 场景: Gate}, 在场: {arthur: true}}
`,
    '外观/主题.yaml': `id: synth-theme\nname: Synth\nbase: classic\n样式文件: 样式.css\n布局:\n  每楼形态: card\n  正文美化: true\n  对白高亮: true\n  首行缩进: false\n`,
    '外观/样式.css': `[data-ygg-theme="synth-theme"] .ygg-panel { letter-spacing: 0.01em; }\n`,
    '地图/realm.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>\n`,
    '作者资料/出处/note.yaml': `- 事件ID: oath\n  角色组ID: arthur\n  台词: I swear it.\n  来源: Ch1\n`,
    '作者资料/暂存/draft.md': `AUTHOR_SECRET_DRAFT\n`,
    '来源资料/raw.txt': `REFERENCE_SOURCE\n`,
    '规范/配置.yaml': `文本规范: 内置默认\n文风: crisp\n旁白: chronicler\n`,
    '规范/文本规范/r1.md': `---\n标题: Rule One\n简介: Keep prose crisp.\n---\nStay grounded.\n`,
    '规范/文风/crisp.md': `---\n标题: Crisp\n简介: Short.\n人称: third-person\n篇幅: medium\n---\nDirect verbs.\n`,
    '规范/旁白/chronicler.md': `---\n称呼: Keeper\n身份: Archivist\n性格立场: Calm\n口吻: Plain\n---\nRecord facts.\n`,
    '小说/书目.yaml': `书名: Camelot Tale\n作者: Tester\n导出: {语言: en}\n`,
    '小说/总纲.md': `# Outline\n\nSpring.\n`,
    '小说/正文/01.md': `---\n标题: First Dawn\n状态: 草稿\n时间: AR001年04月02日\n世界线: main\n地点: camelot\n视角: arthur\n出场: [arthur]\n叙事顺序: 顺叙\n已记账: false\n---\n\nArthur stood by the gate.\n`,
    '小说/剧情线/alt/支线.yaml': `标题: Alt\n基准世界线: main\n基准时间: AR001年04月02日\n历史选择: {oath: 未发生}\n`,
    '小说/剧情线/alt/01.md': `---\n标题: Alt Dawn\n状态: 定稿\n时间: AR001年04月02日\n叙事顺序: 倒叙\n已记账: false\n---\n\nRain fell softly.\n`,
    '世界书/设定/纪年.yaml': `前缀: AR\n年位数: 3\n月数: 12\n每月天数: 30\n`,
    '世界书/设定/等级.yaml': `combat: [novice, knight]\n`,
    '世界书/设定/能力.yaml': `维度:\n  martial: {类型: 单值等级, 等级: combat, 综合实力: true}\n技能可用: []\n`,
    '世界书/设定/事件分类.yaml': `主类型: [world]\n世界事件: world\n标签: [court]\n事件结果:\n  plot_change: [剧情标记]\n`,
    '世界书/设定/条目库.yaml': `地点:\n  分法: 按上下级\n  字段:\n    type: {必填: true, 取值: [citadel]}\n    summary: {必填: true, 形态: 文本}\n`,
    '世界书/设定/本局变量.yaml': `词表:\n  装备状态: [intact, damaged]\n角色:\n  honor: {数值: [0, 100]}\n`,
    '世界书/设定/剧情标记.yaml': `gate_open: [closed, open]\n`,
    '世界书/设定/角色分类.yaml': `角色包: [main]\n分类: [ruler]\n`,
    '世界书/世界概况/world.txt': `summary: Camelot rises above the valley.\n`,
    '世界书/扮演准则/conduct.txt': `tone: Stay grounded.\n`,
    '世界书/地点/地点.txt': `底图: {文件: realm.svg, 范围: [0km, 0km, 100km, 100km]}\n`,
    '世界书/地点/camelot.txt': `地点ID: camelot\n名称: Camelot\ntype: citadel\nsummary: Stone citadel.\n坐标: [50km, 50km]\n`,
    '世界书/设定/空间.yaml': `基准单位: km\n单位换算: {km: 1}\n时间基准: day\n行程速率: {ride: 40km/day}\n默认行程: ride\n地形系数: {road: 1}\n`,
    '世界书/角色/arthur/角色组.yaml': `显示名: Arthur\n角色包: main\n分类: ruler\n默认启用: true\n默认版本: arthur\n初始化方式: 显式确认\n初始所在: camelot\n版本:\n  - {版本ID: arthur, 显示名: Arthur, 简介: Young king.}\n档案:\n  - 档案ID: arthur_youth\n    适用版本: [arthur]\n    默认: true\n    初始能力: {martial: knight}\n  - 档案ID: arthur_king\n    适用版本: [arthur]\n    前置档案: arthur_youth\n    生效条件:\n      all:\n        - {事件确认: {事件ID: oath, 分支ID: sworn}}\n        - {当前时间: {比较: 大于等于, 值: AR001年04月01日}}\n`,
    '世界书/角色/arthur/基本信息.txt': `姓名: Arthur\n性别: male\n出生年: AR前018年\n种族: human\n出身: Raised in the valley.\n稳定体貌: {体型: Lean build}\n能力特征: {特征: [], 技能补充: []}\n`,
    '世界书/角色/arthur/档案/arthur_youth/角色印象.txt': `核心身份: [Young king]\n行为准则: [Keep every oath., Stand by the gate.]\n价值优先: [Honor, Duty]\n表达规律: {自称与称呼: Plain address}\n通用反应:\n  - When challenged: Stands steady.\n  - When thanked: Nods briefly.\n表现禁区:\n  - 不 Never break an oath\n  - 不 Mock the fallen\n`,
    '世界书/角色/arthur/档案/arthur_king/角色印象.txt': `核心身份: [Crowned king]\n行为准则: [Keep every oath., Guard the realm.]\n价值优先: [Honor, Justice]\n表达规律: {自称与称呼: Sovereign address}\n通用反应:\n  - When challenged: Answers calmly.\n  - When thanked: Nods once.\n表现禁区:\n  - 不 Never break an oath\n`,
    '世界书/历史/开局选项.yaml': `自由组合: true\n选项:\n  - 事件ID: oath\n    问题: Was the oath sworn?\n    选项:\n      sworn: Yes.\n      未发生: No.\n`,
    '世界书/历史/世界线/main.yaml': `概述: Main line.\n默认: true\n角色组:\n  arthur: {启用: true, 版本ID: arthur}\n`,
    '世界书/历史/开局方案/arrival.yaml': `世界线: main\n概述: Arrival.\n开局时间: AR001年04月02日\n开局地点: camelot\n角色组:\n  arthur: {启用: true, 版本ID: arthur}\n历史选择:\n  oath: 未发生\n`,
    '世界书/历史/事件串/founding.yaml': `概述: Founding.\n事件: [oath]\n结局: [{事件ID: oath, 分支ID: sworn}]\n`,
    '世界书/历史/事件/oath/事件.txt': `事件ID: oath\n事件标题: The Oath\n事件概要: Arthur swears an oath.\n主类型: world\n标签: [court]\n事件结果: [plot_change]\n影响范围: The realm.\n触发时间: {最早: AR001年03月01日, 最晚: AR001年03月05日}\n地点: [camelot]\n确认策略: 条件确认\n核心参与者: [arthur]\n公开信息: [Oath sworn at dawn.]\n默认分支: sworn\n分支:\n  - 分支ID: sworn\n    分支条件: Gate stands open.\n    分支结果: Reign begins.\n    变化:\n      - {路径: 世界.剧情标记.gate_open, 操作: 设定, 值: open}\n`,
    '世界书/历史/事件/oath/角色/arthur.txt': `事件ID: oath\n角色组ID: arthur\n角色概要: Oath taker.\n角色定位: [king]\n介入条件: Present.\n角色知情: [Knows the pact.]\n主观记忆: [Morning rain.]\n事件触发语料:\n  - 触发情境: At dawn\n    候选台词: [I swear it.]\n    表达目的: Bind the realm.\n    情绪或语气: Solemn\n    触发限制: [Once.]\n`,
  });

  // Conflict preflight check must refuse with zero writes
  await fs.mkdir(path.join(projDir, 'novel'), {recursive: true});
  await assert.rejects(() => migrateProjectToEnglish(projDir, {write: true}), /双语冲突/u);
  await fs.rmdir(path.join(projDir, 'novel'));

  const res = await migrateProjectToEnglish(projDir, {
    write: true,
    isoDates: true,
    cleanEnglishBanPrefix: true,
  });
  assert.equal(res.ok, true);
  assert.equal(await fs.readFile(path.join(projDir, 'saves/keep.txt'), 'utf8'), 'LEAVE_SAVES_UNTOUCHED\n');

  for (const oldName of ['世界书', '卡面.yaml', '小说', '规范', '外观', '地图', '作者资料', '来源资料']) {
    assert.equal(await exists(path.join(projDir, oldName)), false, `${oldName} should be removed`);
  }

  // Verify ISO dates converted everywhere
  assert.match(await fs.readFile(path.join(projDir, 'worldbook/settings/calendar.yaml'), 'utf8'), /format: iso/u);
  assert.match(await fs.readFile(path.join(projDir, 'card.yaml'), 'utf8'), /start_time: AR001-04-02/u);
  assert.match(await fs.readFile(path.join(projDir, 'worldbook/characters/arthur/basic-info.txt'), 'utf8'), /birth_year: AR-018/u);
  assert.match(await fs.readFile(path.join(projDir, 'worldbook/characters/arthur/group.yaml'), 'utf8'), /value: AR001-04-01/u);
  assert.match(await fs.readFile(path.join(projDir, 'worldbook/history/opening-plans/arrival.yaml'), 'utf8'), /start_time: AR001-04-02/u);
  assert.match(await fs.readFile(path.join(projDir, 'worldbook/history/events/oath/event.txt'), 'utf8'), /earliest: AR001-03-01/u);
  assert.match(await fs.readFile(path.join(projDir, 'novel/chapters/01.md'), 'utf8'), /time: AR001-04-02/u);
  assert.match(await fs.readFile(path.join(projDir, 'novel/storylines/alt/branch.yaml'), 'utf8'), /base_time: AR001-04-02/u);

  // Verify temporary "不 " prefix cleaned properly
  const personaText = await fs.readFile(path.join(projDir, 'worldbook/characters/arthur/profiles/arthur_youth/persona.txt'), 'utf8');
  assert.match(personaText, /- Never break an oath/u);
  assert.match(personaText, /- Never mock the fallen/u);
  assert.ok(!personaText.includes('- 不 '));

  // Verify CSS file reference updated
  assert.match(await fs.readFile(path.join(projDir, 'appearance/theme.yaml'), 'utf8'), /css_file: theme\.css/u);

  // Verify checkWorldbook passes with 0 errors
  const check = await checkWorldbook(path.join(projDir, 'worldbook'));
  assert.equal(check.errors.length, 0, JSON.stringify(check.errors));

  // Verify norms and novel load cleanly from migrated files
  const allMigrated = {};
  for (const rel of await listAllFiles(projDir)) {
    allMigrated[rel] = await fs.readFile(path.join(projDir, ...rel.split('/')), 'utf8');
  }
  const normsPool = scanNormsPool(allMigrated);
  assert.equal(normsPool.schemaLocale, 'en');
  assert.equal(normsPool.config.文风, 'crisp');
  const novelTree = scanNovelTree(allMigrated);
  assert.equal(novelTree.schemaLocale, 'en');
  assert.equal(novelTree.mainChapters.length, 1);
  assert.equal(novelTree.branches[0].chapters[0].status, '定稿');

  // Verify packCard succeeds with 0 author leak
  const quiet = {write: () => {}};
  const packed = await packCard({
    projectDir: projDir,
    faceFile: path.join(projDir, 'card.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    outputDir: outDir,
    stdout: quiet,
    stderr: quiet,
  });
  const cardText = await fs.readFile(packed.cardFile, 'utf8');
  assert.ok(!cardText.includes('AUTHOR_SECRET_DRAFT'));
  assert.ok(!cardText.includes('/author/'));
  assert.ok(!cardText.includes('/作者资料/'));
});
