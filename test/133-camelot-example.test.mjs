import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {packCard} from '../adapter/pack.mjs';
import {inspectCard, unpackCard} from '../adapter/unpack.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {formatWorldbook} from '../core/format.mjs';
import {buildSpatialGraph, validateSafeSvg} from '../core/spatial.mjs';
import {whatIf} from '../core/what-if.mjs';
import {parseYaml} from '../core/yaml.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const camelotDir = path.join(repo, 'examples/camelot');
const worldbookDir = path.join(camelotDir, 'worldbook');

const LEGACY_TOP_NAMES = new Set([
  '世界书', '小说', '规范', '地图', '外观', '卡面.yaml', '作者资料', '来源资料',
]);

const LEGACY_WORLDBOOK_NAMES = new Set([
  '角色', '角色组.yaml', '档案', '基本信息.txt', '角色印象.txt',
  '历史', '事件', '事件.txt', '事件串', '世界线', '开局选项.yaml', '开局方案',
  '设定', '纪年.yaml', '等级.yaml', '能力.yaml', '事件分类.yaml', '条目库.yaml',
  '本局变量.yaml', '剧情标记.yaml', '角色分类.yaml', '文本规范.yaml', '时间回溯.yaml', '空间.yaml',
  '世界概况', '扮演准则', '地点', '装备', '技能',
]);

const EXPECTED_SETTINGS_KEYS = {
  'abilities.yaml': ['dimensions', 'skill_rules'],
  'calendar.yaml': ['prefix', 'year_digits', 'months', 'days_per_month', 'format'],
  'character-types.yaml': ['packs', 'categories'],
  'event-types.yaml': ['main_types', 'world_event', 'tags', 'outcomes'],
  'libraries.yaml': ['locations', 'equipment', 'factions', 'skills'],
  'plot-flags.yaml': null,
  'ranks.yaml': ['Prowess', 'Mastery'],
  'session-vars.yaml': ['vocab', 'character'],
  'space.yaml': ['base_unit', 'unit_conversions', 'time_unit', 'travel_rates', 'default_mode', 'terrain_factors'],
  'text-rules.yaml': ['banned_words'],
};

const EN_BAN_PREFIX_RE = /^(?:never|do\s+not|don['’]t|must\s+not|cannot|can['’]t|will\s+not|won['’]t|should\s+not|no|not|avoid|refrain)\b/i;

async function listAllFiles(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listAllFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

async function listAllSegments(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    out.push({name: entry.name, rel, isDir: entry.isDirectory()});
    if (entry.isDirectory()) out.push(...await listAllSegments(full, base));
  }
  return out;
}

test('examples/camelot uses canonical English disk structure, ISO dates, and clean taboos', async () => {
  const topEntries = (await fs.readdir(camelotDir)).sort();
  assert.deepEqual(topEntries, ['appearance', 'author', 'card.yaml', 'maps', 'worldbook']);
  for (const name of topEntries) {
    assert.equal(LEGACY_TOP_NAMES.has(name), false, `unexpected legacy top-level path: ${name}`);
  }

  const allFiles = await listAllFiles(camelotDir);
  assert.equal(allFiles.length, 335);

  const wbEntries = await listAllSegments(worldbookDir);
  for (const item of wbEntries) {
    assert.equal(LEGACY_WORLDBOOK_NAMES.has(item.name), false, `legacy Chinese schema path: ${item.rel}`);
  }

  // Canonical English card.yaml keys and ISO opening time
  const card = parseYaml(await fs.readFile(path.join(camelotDir, 'card.yaml'), 'utf8'));
  assert.equal(card.card_id, 'yggdrasill.camelot.rise');
  assert.equal(card.opening?.start_time, 'AD498-01-01');
  assert.ok(Array.isArray(card.opening_commands) && card.opening_commands.length > 0);
  assert.ok(card.plan_openings && Object.keys(card.plan_openings).length === 2);
  for (const key of ['卡ID', '卡版本', '名称', '描述', '开局', '开场白', '开场命令', '按方案']) {
    assert.equal(Object.hasOwn(card, key), false, `legacy Chinese key in card.yaml: ${key}`);
  }

  // Canonical English settings/*.yaml keys and ISO calendar
  const settingsFiles = (await fs.readdir(path.join(worldbookDir, 'settings'))).sort();
  assert.deepEqual(settingsFiles, Object.keys(EXPECTED_SETTINGS_KEYS).sort());
  for (const [file, expectedKeys] of Object.entries(EXPECTED_SETTINGS_KEYS)) {
    const data = parseYaml(await fs.readFile(path.join(worldbookDir, 'settings', file), 'utf8'));
    if (expectedKeys) assert.deepEqual(Object.keys(data), expectedKeys, `unexpected keys in settings/${file}`);
    if (file === 'calendar.yaml') {
      assert.equal(data.prefix, 'AD');
      assert.equal(data.year_digits, 3);
      assert.equal(data.format, 'iso');
    }
  }

  // Zero CJK characters anywhere in examples/camelot
  for (const rel of allFiles) {
    assert.doesNotMatch(rel, /[\u4e00-\u9fff]/u, `CJK character found in path: ${rel}`);
    const text = await fs.readFile(path.join(camelotDir, rel), 'utf8');
    assert.doesNotMatch(text, /[\u4e00-\u9fff]/u, `CJK character found in ${rel}`);
  }

  // All 64 persona taboos use clean English negations with zero temporary "不 " prefix
  const personaFiles = allFiles.filter(rel => rel.startsWith('worldbook/characters/') && rel.endsWith('/persona.txt'));
  assert.equal(personaFiles.length, 32);
  let tabooCount = 0;
  for (const rel of personaFiles) {
    const persona = parseYaml(await fs.readFile(path.join(camelotDir, rel), 'utf8'));
    assert.ok(Array.isArray(persona.taboos), `missing taboos array in ${rel}`);
    for (const item of persona.taboos) {
      tabooCount += 1;
      assert.equal(typeof item, 'string');
      assert.equal(item.startsWith('不'), false, `temporary prefix leaked in ${rel}: ${item}`);
      assert.match(item, EN_BAN_PREFIX_RE, `taboo missing English negation in ${rel}: ${item}`);
    }
  }
  assert.equal(tabooCount, 64);
});

test('examples/camelot passes checkWorldbook (with sampling) with 0 errors and 0 hints', async () => {
  const result = await checkWorldbook(worldbookDir, {sampling: {seed: 20261231, count: 8}});
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.hints, []);
  assert.equal(result.summary.错误, 0);
  assert.equal(result.summary.提示, 0);
  assert.equal(result.summary.文件, 325);
  assert.equal(result.summary.角色组, 21);
  assert.equal(result.summary.档案, 32);
  assert.equal(result.summary.条目, 52);
  assert.equal(result.summary.事件, 56);
});

test('examples/camelot passes formatWorldbook check mode with 0 diffs and 0 anomalies', async () => {
  const result = await formatWorldbook(worldbookDir, {write: false});
  assert.equal(result.项目.文件, 325);
  assert.equal(result.项目.已写入, 0);
  assert.equal(result.项目.异常, 0);
  assert.deepEqual(result.异常, []);
  const diffs = result.文件.filter(item => item.状态 !== '无差异');
  assert.deepEqual(diffs, []);
});

test('examples/camelot whatIf validates key counterfactual branches cleanly', async () => {
  const {catalog, decl, issues} = await compileWorldbook(worldbookDir, {fs, path});
  assert.deepEqual(issues.filter(item => item.级别 === '错误'), []);

  const refuses = whatIf(catalog, decl, {
    分支: [{事件ID: 'Ector Kneels to Arthur', 分支ID: 'Arthur Refuses the Crown'}],
  });
  assert.deepEqual(refuses.异常, []);
  assert.equal(refuses.没发生.length, 38);
  assert.ok(refuses.没发生.length >= 30);
  assert.equal(refuses.新发生.length, 0);
  assert.equal(refuses.分支不同.length, 1);
  assert.equal(refuses.分支不同[0].事件ID, 'Ector Kneels to Arthur');
  assert.equal(refuses.分支不同[0].if分支, 'Arthur Refuses the Crown');

  const noGaul = whatIf(catalog, decl, {
    排除: ['The Kings of Gaul Cross the Sea'],
  });
  assert.deepEqual(noGaul.异常, []);
  assert.deepEqual(noGaul.没发生, [
    'Merlin Halts the Slaughter',
    'Raiders Harry the Northern Kingdoms',
    'The Kings of Gaul Cross the Sea',
  ]);
  assert.deepEqual(noGaul.新发生, ['Arthur Treats with the Kings']);
  assert.equal(noGaul.分支不同.length, 1);
  assert.equal(noGaul.分支不同[0].事件ID, 'The Battle of Bedegraine');
  assert.equal(noGaul.分支不同[0].if分支, 'A Bloody Stalemate');

  const scabbard = whatIf(catalog, decl, {
    分支: [{事件ID: "Merlin's Question of the Scabbard", 分支ID: 'Arthur Prizes the Scabbard'}],
  });
  assert.deepEqual(scabbard.异常, []);
  assert.deepEqual(scabbard.没发生, ['Morgan Forges a False Scabbard', 'The Scabbard Given to Morgan']);
  assert.deepEqual(scabbard.新发生, ['Arthur Keeps the Scabbard Close']);
  assert.equal(scabbard.分支不同.length, 1);
  assert.equal(scabbard.分支不同[0].事件ID, "Merlin's Question of the Scabbard");
  assert.equal(scabbard.分支不同[0].if分支, 'Arthur Prizes the Scabbard');
});

test('examples/camelot maps pass validateSafeSvg and buildSpatialGraph succeeds', async () => {
  const mapFiles = (await fs.readdir(path.join(camelotDir, 'maps'))).sort();
  assert.deepEqual(mapFiles, ['Britain.svg', 'Logres.svg', 'London.svg']);
  for (const name of mapFiles) {
    const svg = await fs.readFile(path.join(camelotDir, 'maps', name), 'utf8');
    const check = validateSafeSvg(svg);
    assert.equal(check.ok, true, `${name}: ${check.errors.join('; ')}`);
    assert.deepEqual(check.errors, []);
  }

  const {catalog, decl, issues} = await compileWorldbook(worldbookDir, {fs, path});
  assert.deepEqual(issues.filter(item => item.级别 === '错误'), []);
  const graph = buildSpatialGraph(catalog, decl);
  assert.equal(graph.hasSpatialConfig, true);
  assert.ok(graph.nodes.size > 0);
  assert.deepEqual(graph.issues ?? [], []);
});

test('packCard packages examples/camelot into a temp dir without author/sources leaks', async t => {
  const outDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-camelot-pack-')));
  t.after(() => fs.rm(outDir, {recursive: true, force: true}));

  let out = '';
  const packed = await packCard({
    projectDir: camelotDir,
    faceFile: path.join(camelotDir, 'card.yaml'),
    outputDir: outDir,
    repo,
    stdout: {write: chunk => { out += chunk; }},
    stderr: {write: chunk => { out += chunk; }},
  });
  assert.equal(packed.prepareOnly, false);
  assert.equal(packed.worldbook.length, 325);
  assert.equal(packed.manifest.卡ID, 'yggdrasill.camelot.rise');
  assert.equal(packed.manifest.卡版本, '0.1.0');
  assert.ok(packed.cardFile.startsWith(outDir));

  const bundleText = await fs.readFile(packed.bundleFile, 'utf8');
  assert.equal(bundleText.includes('/author/'), false);
  assert.equal(bundleText.includes('/作者资料/'), false);
  assert.equal(bundleText.includes("Le Morte d'Arthur (Caxton, 1485)"), false);
  assert.equal(bundleText.includes('Counterfactual branch event for the playable worldline'), false);

  const cardText = await fs.readFile(packed.cardFile, 'utf8');
  const card = JSON.parse(cardText);
  assert.equal(card.spec, 'chara_card_v2');
  assert.equal(card.data.name, 'The Rise of Camelot');
  assert.equal(cardText.includes("Le Morte d'Arthur (Caxton, 1485)"), false);
  assert.equal(cardText.includes('Counterfactual branch event for the playable worldline'), false);
  assert.match(out, /325 个世界书文件/u);

  const expectedProgramFingerprint = 'a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960';
  const inspected = await inspectCard(packed.cardFile);
  assert.equal(inspected.manifest.程序指纹, expectedProgramFingerprint);

  const unpackedDir = path.join(outDir, 'unpacked');
  const unpacked = await unpackCard(packed.cardFile, unpackedDir);
  assert.deepEqual(unpacked.异常, []);
  assert.equal(unpacked.世界书文件数, 325);
  assert.equal(
    unpacked.已写入文件.some(rel => rel === 'author' || rel.startsWith('author/') || rel.startsWith('作者资料/')),
    false,
  );
  await assert.rejects(fs.access(path.join(unpackedDir, 'author')));
  await assert.rejects(fs.access(path.join(unpackedDir, '作者资料')));
});
