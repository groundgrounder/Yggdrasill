import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runCli} from '../cli/ygg.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {packCard} from '../adapter/pack.mjs';
import {createTempPackRepo} from './helpers.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const fogFixture = path.join(repo, 'test', 'fixtures', '雾港');

async function makeTempDir(t, prefix = 'ygg-en-cli-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function exists(target) {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function writeFiles(root, table) {
  for (const [rel, content] of Object.entries(table)) {
    const full = path.join(root, ...rel.split('/'));
    await fs.mkdir(path.dirname(full), {recursive: true});
    await fs.writeFile(full, content, 'utf8');
  }
}

async function cli(args, {cwd = repo, env = process.env} = {}) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    cwd,
    env,
    stdout: {write: chunk => { stdout += String(chunk); return true; }},
    stderr: {write: chunk => { stderr += String(chunk); return true; }},
  });
  return {code, stdout, stderr, json: stdout.trimStart().startsWith('{') || stdout.trimStart().startsWith('[') ? JSON.parse(stdout) : null};
}

async function mcpSession(args, requests, {cwd = repo, env = process.env} = {}) {
  const stdin = new PassThrough();
  let stdout = '';
  let stderr = '';
  const done = runCli(['mcp', ...args], {
    cwd,
    env,
    stdin,
    stdout: {write: chunk => { stdout += String(chunk); return true; }},
    stderr: {write: chunk => { stderr += String(chunk); return true; }},
  });
  for (const req of requests) stdin.write(`${JSON.stringify(req)}\n`);
  stdin.end();
  const code = await done;
  const responses = stdout.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
  return {code, stderr, responses};
}

function parseMcpTool(response) {
  assert.ok(response?.result?.content?.[0]?.type === 'text', JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
}

function makeRichEnglishProject() {
  return {
    'yggdrasill.yaml': `settings:
  experiences: {count: 6, chars: 1200}
  candidates: {count: 4, chars: 600}
  present_characters: {full_count: 3, chars: 1200}
  entry_chars: {default: 400, locations: 500}
  mention_window: 2
`,
    'card.yaml': `card_id: test.camelot.cli
card_version: 1.0.0
name: Camelot CLI
description: Pure English CLI end-to-end test project.
opening:
  start_time: AR001-04-02
  plan: dawn_watch
greeting: |-
  Morning mist hangs over the stone gate.
opening_commands:
  - confirm_init:
      character_group_id: arthur
  - write_scene:
      current_location:
        landmark: camelot
        scene: Gatehouse
      present:
        arthur: true
`,
    'appearance/theme.yaml': `id: slate
name: Slate
description: Stone slate theme.
default: true
base: classic
css_file: theme.css
`,
    'appearance/theme.css': `[data-ygg-theme="slate"] .ygg-panel { letter-spacing: 0.01em; }\n`,
    'maps/realm.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#eee"/></svg>\n`,
    'worldbook/settings/calendar.yaml': `prefix: AR
year_digits: 3
months: 12
days_per_month: 30
format: iso
`,
    'worldbook/settings/event-types.yaml': `main_types: [world, relationship, personal]
world_event: world
tags: [combat, travel]
outcomes:
  relationship_change: [relationship, affinity]
  ability_change: [equipment]
  identity_change: [identity, position, profile_transition]
  knowledge_change: [knowledge]
  plot_condition_change: [plot_flags]
`,
    'worldbook/settings/session-vars.yaml': `vocab:
  relationship_stage: [stranger, acquaintance, friendly, trusted, estranged]
  equipment_state: [intact, damaged, destroyed]
character:
  relationship: {map: {key: {ref: character_group}, value: {values: vocab.relationship_stage}}}
  affinity: {map: {key: {ref: character_group}, value: {number: [-100, 100]}}}
  identity: {set: {shape: text}}
  position: {map: {key: {ref: factions}, value: {shape: text}}}
  knowledge: {set: {shape: text}}
world: {}
`,
    'worldbook/settings/libraries.yaml': `locations:
  organization: hierarchy
  fields:
    type: {required: true, values: [region, stronghold]}
    summary: {required: true, shape: text}
factions:
  organization: category
  levels: [type]
  fields:
    type: {required: true, values: [order]}
    summary: {required: true, shape: text}
equipment:
  organization: category
  levels: [type]
  fields:
    type: {required: true, values: [weapon]}
    summary: {required: true, shape: text}
`,
    'worldbook/settings/space.yaml': `base_unit: km
unit_conversions: {km: 1}
time_unit: day
travel_rates: {walk: 30km/day}
default_mode: walk
terrain_factors: {road: 1}
`,
    'worldbook/settings/character-types.yaml': `packs: [main]
categories: [hero]
`,
    'worldbook/overview/world.txt': `overview: Camelot stands at the crossroads of the western hills.\n`,
    'worldbook/roleplay-rules/style.txt': `tone: Keep narration concrete and restrained.\n`,
    'worldbook/locations/locations.txt': `basemap:
  file: realm.svg
  bounds: [0, 0, 100, 100]
`,
    'worldbook/locations/camelot/camelot.txt': `id: camelot
type: stronghold
summary: A fortified hilltop citadel watching the river valley.
coords: [20, 30]
channels:
  - target: ford
    terrain: road
    bidirectional: true
    mode: walk
`,
    'worldbook/locations/camelot/ford.txt': `id: ford
type: region
summary: A shallow stone crossing south of the gate.
coords: [50, 30]
`,
    'worldbook/factions/order/round_table.txt': `id: round_table
type: order
summary: Knights sworn to protect the valley road.
`,
    'worldbook/equipment/weapon/iron_sword.txt': `id: iron_sword
type: weapon
unique: true
summary: A balanced longsword forged in the lower ward.
`,
    'worldbook/characters/arthur/group.yaml': `display_name: Arthur
aliases: [King]
pack: main
category: hero
enabled_by_default: true
init_mode: explicit
initial_location: camelot
profiles:
  - profile_id: arthur_youth
    default: true
    initial_equipment:
      - equipment_id: iron_sword
        state: intact
        position: belt
`,
    'worldbook/characters/arthur/basic-info.txt': `name: Arthur
gender: male
species: human
origin: Raised in a quiet keep along the western border.
appearance:
  hair: Short dark brown hair.
  eyes: Steady grey eyes.
  build: Lean and straight-backed.
attire:
  - Wears a wool cloak over worn mail.
abilities:
  traits:
    - Keeps calm footing on narrow stone steps.
  skill_notes: []
`,
    'worldbook/characters/arthur/profiles/arthur_youth/persona.txt': `core_identity:
  - Young steward of Camelot
principles:
  - Never break a sworn promise without open word.
  - Judge men by what they guard rather than what they boast.
values:
  - Duty
  - Fairness
speech:
  self_and_address: Uses plain address with retainers and strangers alike.
  sentence_style:
    - Short direct sentences.
general_reactions:
  - Facing a challenge: Checks the exits and answers plainly.
  - Facing deceit: Stops speaking and waits for proof.
taboos:
  - Never mock an honest request for shelter.
`,
    'worldbook/history/events/gate_oath/event.txt': `event_id: gate_oath
title: Oath at the Gate
summary: Arthur swears to keep the western ford open.
main_type: world
tags: [travel]
outcomes: [identity_change]
scope: Camelot gatehouse and nearby river crossing.
trigger_time:
  earliest: AR001-04-01
  latest: AR001-04-01
location: [camelot]
confirmation_policy: auto
core_participants: [arthur]
public_info:
  - Riders hear the new watch order at dawn.
default_branch: sworn
branches:
  - branch_id: sworn
    branch_conditions: Arthur takes the morning watch before the gate.
    branch_outcomes: The knights swear to guard the crossing.
    summary: The knights swear to guard the crossing.
    changes:
      - path: character.arthur.position.round_table
        op: set
        value: Warden
`,
    'worldbook/history/arcs/watch_arc.yaml': `summary: Establishing the dawn watch at Camelot.
events: [gate_oath]
endings:
  - event_id: gate_oath
    branch_id: sworn
`,
    'worldbook/history/worldlines/mainline.yaml': `summary: Canonical watch timeline.
default: true
`,
    'worldbook/history/opening-options.yaml': `free_combination: true
options:
  - event_id: gate_oath
    question: Did Arthur swear the gate oath?
    choices:
      sworn: Arthur swears to guard the crossing.
      not_occurred: The oath never happened.
`,
    'worldbook/history/opening-plans/dawn_watch.yaml': `worldline: mainline
summary: Dawn after the oath at the gate.
start_time: AR001-04-02
start_location: camelot
character_groups:
  arthur:
    enabled: true
history_choices:
  gate_oath: sworn
`,
  };
}

test('CLI-EN-1: ygg init defaults to English scaffold, supports --legacy-zh, and rejects bilingual conflict', async t => {
  const enRoot = await makeTempDir(t, 'ygg-en-init-');
  const initRes = await cli(['init', enRoot, '--json']);
  assert.equal(initRes.code, 0, initRes.stderr);
  assert.equal(initRes.json.世界书目录, path.join(enRoot, 'worldbook'));
  assert.deepEqual(initRes.json.纪年, {prefix: 'Y', year_digits: 4, months: 12, days_per_month: 30, format: 'iso'});
  assert.equal(await exists(path.join(enRoot, 'worldbook/settings/calendar.yaml')), true);
  assert.equal(await exists(path.join(enRoot, '世界书')), false);

  // Default no-arg check & status resolve worldbook/ automatically
  const defaultCheck = await cli(['check', '--json', '--static-only'], {cwd: enRoot});
  assert.equal(defaultCheck.code, 0, defaultCheck.stderr);
  assert.equal(defaultCheck.json.errors.length, 0);

  const statusRes = await cli(['status', '--json'], {cwd: enRoot});
  assert.equal(statusRes.code, 0, statusRes.stderr);
  assert.equal(statusRes.json.项目.世界书, path.join(enRoot, 'worldbook'));
  assert.equal(statusRes.json.当前阶段, '第 1 层：待建地基');

  // --legacy-zh still produces legacy Chinese scaffold and passes check
  const zhRoot = await makeTempDir(t, 'ygg-zh-init-');
  const zhInit = await cli(['init', zhRoot, '--legacy-zh', '--json']);
  assert.equal(zhInit.code, 0, zhInit.stderr);
  assert.equal(await exists(path.join(zhRoot, '世界书/设定/纪年.yaml')), true);
  assert.equal(await exists(path.join(zhRoot, 'worldbook')), false);
  const zhCheck = await cli(['check', '--json', '--static-only'], {cwd: zhRoot});
  assert.equal(zhCheck.code, 0, zhCheck.stderr);
  assert.equal(zhCheck.json.errors.length, 0);

  // Bilingual conflict fails fast
  await fs.mkdir(path.join(enRoot, '世界书'), {recursive: true});
  const conflictCheck = await cli(['check', '--json'], {cwd: enRoot});
  assert.equal(conflictCheck.code, 1);
  assert.match(conflictCheck.json.errors[0].说明, /双语冲突/u);
});

test('CLI-EN-2: ygg migrate --to-english dry-run and full migration of legacy Chinese project', async t => {
  const proj = await makeTempDir(t, 'ygg-en-migrate-');
  await fs.cp(fogFixture, proj, {recursive: true});
  await writeFiles(proj, {
    '小说/书目.yaml': '书名: 雾港手记\n作者: 测试者\n导出:\n  语言: zh-CN\n',
    '小说/正文/001-开篇.md': '---\n标题: 起雾\n状态: 草稿\n已记账: false\n---\n雾气漫过石阶。\n',
    '规范/配置.yaml': '文本规范: 内置默认\n文风: 冷峻简练\n',
    '规范/文本规范/港规.md': '---\n标题: 港规\n简介: 简洁\n---\n不用破折号。\n',
    '外观/主题.yaml': 'ID: fog-slate\n名称: 雾石\n默认: true\n基底: classic\n样式文件: 样式.css\n',
    '外观/样式.css': '.ygg-panel { opacity: 0.98; }\n',
    '地图/港图.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#ddd"/></svg>\n',
    '作者资料/暂存/草稿.md': 'Author note.\n',
    '来源资料/原稿.txt': 'Source text.\n',
  });

  // dry-run performs zero writes
  const dry = await cli(['migrate', proj, '--to-english', '--dry-run', '--iso-dates', '--clean-en-ban-prefix', '--json']);
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(dry.json.ok, true);
  assert.equal(dry.json.mode, 'dry-run');
  assert.ok(dry.json.summary.totalChanges > 0);
  assert.equal(await exists(path.join(proj, '世界书')), true);
  assert.equal(await exists(path.join(proj, 'worldbook')), false);

  // Full migration
  const applied = await cli(['migrate', proj, '--to-english', '--iso-dates', '--clean-en-ban-prefix', '--json']);
  assert.equal(applied.code, 0, applied.stderr);
  assert.equal(applied.json.ok, true);
  assert.equal(applied.json.mode, 'write');
  for (const enName of ['worldbook', 'card.yaml', 'novel', 'guidelines', 'appearance', 'maps', 'author', 'reference']) {
    assert.equal(await exists(path.join(proj, enName)), true, `missing ${enName}`);
  }
  for (const zhName of ['世界书', '卡面.yaml', '小说', '规范', '外观', '地图', '作者资料', '来源资料']) {
    assert.equal(await exists(path.join(proj, zhName)), false, `leftover ${zhName}`);
  }

  // Verify check, format --check, and status on migrated project
  const checkRes = await cli(['check', '--json'], {cwd: proj});
  assert.equal(checkRes.code, 0, checkRes.stdout + checkRes.stderr);
  assert.equal(checkRes.json.errors.length, 0);

  const fmtRes = await cli(['format', path.join(proj, 'worldbook'), '--check', '--json']);
  assert.equal(fmtRes.code, 0, fmtRes.stdout + fmtRes.stderr);
  assert.equal(fmtRes.json.项目.差异, 0);

  const statusRes = await cli(['status', proj, '--json']);
  assert.equal(statusRes.code, 0, statusRes.stderr);
  assert.equal(statusRes.json.项目.世界书, path.join(proj, 'worldbook'));
  assert.equal(statusRes.json.静态检查.错误, 0);

  // Invalid flag combinations rejected cleanly
  assert.equal((await cli(['migrate', proj, '--iso-dates'])).code, 1);
  assert.equal((await cli(['migrate', proj, '--to-english', '--multi-only'])).code, 1);
});

test('CLI-EN-3: full CLI and MCP end-to-end suite on pure English project', async t => {
  const proj = await makeTempDir(t, 'ygg-en-full-');
  const savesDir = await makeTempDir(t, 'ygg-en-saves-');
  await writeFiles(proj, makeRichEnglishProject());
  const wb = path.join(proj, 'worldbook');

  // check (default no-arg), trace, if, preview, context, tree, map
  const chk = await cli(['check', '--json'], {cwd: proj});
  assert.equal(chk.code, 0, chk.stdout + chk.stderr);
  const traceRes = await cli(['trace', wb, '角色组:arthur', '--json']);
  assert.equal(traceRes.code, 0, traceRes.stdout + traceRes.stderr);
  const ifRes = await cli(['if', wb, '--plan', 'dawn_watch', '--json']);
  assert.equal(ifRes.code, 0, ifRes.stdout + ifRes.stderr);
  const previewRes = await cli(['preview', wb, 'arthur', '--plan', 'dawn_watch', '--json']);
  assert.equal(previewRes.code, 0, previewRes.stdout + previewRes.stderr);
  const ctxRes = await cli(['context', wb, '--plan', 'dawn_watch', '--location', 'camelot', '--present', 'arthur', '--json']);
  assert.equal(ctxRes.code, 0, ctxRes.stdout + ctxRes.stderr);
  const treeRes = await cli(['tree', wb, '--stats-only', '--json']);
  assert.equal(treeRes.code, 0, treeRes.stdout + treeRes.stderr);
  assert.equal((await cli(['map', 'tree', wb, '--json'])).code, 0);
  assert.equal((await cli(['map', 'distance', wb, 'camelot', 'ford', '--json'])).code, 0);
  assert.equal((await cli(['map', 'slice', wb, 'camelot', '--json'])).code, 0);
  assert.equal((await cli(['map', 'canvas', wb, '--json'])).code, 0);

  // pack (isolated adapter dir) + unpack round-trip using default card.yaml
  const packRepo = await createTempPackRepo(t);
  const packOut = {write: () => true};
  const packed = await packCard({
    projectDir: proj,
    faceFile: path.join(proj, 'card.yaml'),
    repo: packRepo,
    adapterDir: path.join(packRepo, 'adapter'),
    stdout: packOut,
    stderr: packOut,
  });
  const cardFile = packed.cardFile;
  assert.equal(await exists(cardFile), true);
  const unpacked = await makeTempDir(t, 'ygg-en-unpacked-');
  const unpackRes = await cli(['unpack', cardFile, '-o', unpacked, '--json']);
  assert.equal(unpackRes.code, 0, unpackRes.stderr);
  assert.equal(await exists(path.join(unpacked, 'worldbook/settings/calendar.yaml')), true);
  assert.equal(await exists(path.join(unpacked, 'card.yaml')), true);
  assert.equal(await exists(path.join(unpacked, 'appearance/theme.yaml')), true);
  assert.equal(await exists(path.join(unpacked, '世界书')), false);
  const unpackedCheck = await checkWorldbookCore(path.join(unpacked, 'worldbook'), {sampling: false, checkBasemapFiles: false, fs, path});
  assert.deepEqual(unpackedCheck.errors, []);

  // norms writes under guidelines/
  const normSave = await cli(['norms', 'save', proj, 'rules', 'plain_en', '--content', 'Keep prose direct.', '--title', 'Plain EN', '--json']);
  assert.equal(normSave.code, 0, normSave.stderr);
  assert.equal(normSave.json.path, 'guidelines/rules/plain_en.md');
  assert.equal(await exists(path.join(proj, 'guidelines/rules/plain_en.md')), true);
  assert.equal(await exists(path.join(proj, '规范')), false);
  assert.equal((await cli(['norms', 'list', proj, '--json'])).code, 0);
  assert.equal((await cli(['norms', 'show', proj, 'rules', 'plain_en', '--json'])).code, 0);
  assert.equal((await cli(['norms', 'use', proj, '--text-norms', 'plain_en', '--json'])).code, 0);
  assert.equal(await exists(path.join(proj, 'guidelines/config.yaml')), true);
  assert.equal((await cli(['norms', 'delete', proj, 'rules', 'plain_en', '--json'])).code, 0);

  // novel writes under novel/
  const novInit = await cli(['novel', 'init', proj, '--title', 'Camelot Chronicle', '--author', 'Scribe', '--json']);
  assert.equal(novInit.code, 0, novInit.stderr);
  assert.equal(await exists(path.join(proj, 'novel/book.yaml')), true);
  assert.equal(await exists(path.join(proj, '小说')), false);
  const novNew = await cli(['novel', 'new', proj, '--title', 'Dawn Watch', '--time', 'AR001-04-02', '--location', 'camelot', '--pov', 'arthur', '--json']);
  assert.equal(novNew.code, 0, novNew.stderr);
  assert.match(novNew.json.path, /^chapters\//u);
  const novBranch = await cli(['novel', 'branch', proj, 'alt_oath', '--title', 'Alternate Oath', '--worldline', 'mainline', '--time', 'AR001-04-02', '--choice', 'gate_oath:not_occurred', '--json']);
  assert.equal(novBranch.code, 0, novBranch.stderr);
  assert.equal(await exists(path.join(proj, 'novel/branches/alt_oath/branch.yaml')), true);
  assert.equal((await cli(['novel', 'list', proj, '--json'])).code, 0);
  assert.equal((await cli(['novel', 'context', proj, novNew.json.path, '--json'])).code, 0);
  assert.equal((await cli(['novel', 'check', proj, '--json'])).code, 0);
  const mdOut = path.join(savesDir, 'book.md');
  assert.equal((await cli(['novel', 'export', proj, '--format', 'md', '--out', mdOut, '--json'])).code, 0);

  // play on English project + English sandbox-init
  const playInspect = await cli(['play', 'inspect', proj]);
  assert.equal(playInspect.code, 0, playInspect.stderr);
  const cardInit = await cli(['play', 'card-init', 'en-card', '--source', proj, '--plan', 'dawn_watch', '--living', '--saves-dir', savesDir]);
  assert.equal(cardInit.code, 0, cardInit.stderr);
  assert.equal(cardInit.json.worldbookDir, path.join(savesDir, 'en-card/worldbook'));
  assert.equal((await cli(['play', 'status', 'en-card', '--saves-dir', savesDir])).code, 0);
  assert.equal((await cli(['play', 'context', 'en-card', '--saves-dir', savesDir, '--json'])).code, 0);
  assert.equal((await cli(['play', 'check', 'en-card', '--saves-dir', savesDir])).code, 0);

  const specFile = path.join(savesDir, 'spec.json');
  await fs.writeFile(specFile, JSON.stringify({
    标题: 'En Sandbox',
    开局时间: 'AR001-01-01',
    纪年: {前缀: 'AR', 年位数: 3, 月数: 12, 每月天数: 30},
    初始地点: [{id: 'keep', 类型: '场所', 概况: 'A stone keep.'}],
    初始场景: {地标: 'keep', 场景: 'Gate'},
  }));
  const sbInit = await cli(['play', 'sandbox-init', 'en-sb', '--spec', specFile, '--saves-dir', savesDir]);
  assert.equal(sbInit.code, 0, sbInit.stderr);
  assert.equal(sbInit.json.worldbookDir, path.join(savesDir, 'en-sb/worldbook'));
  assert.equal(await exists(path.join(savesDir, 'en-sb/worldbook/settings/calendar.yaml')), true);
  assert.equal(await exists(path.join(savesDir, 'en-sb/世界书')), false);
  assert.equal((await cli(['play', 'check', 'en-sb', '--saves-dir', savesDir])).code, 0);

  // MCP core handlers on pure English project
  const initDir = await makeTempDir(t, 'ygg-en-mcp-init-');
  const {code, stderr, responses} = await mcpSession(['--project', proj], [
    {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {name: 'test', version: '1.0'}}},
    {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'ygg_check', arguments: {}}},
    {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'ygg_status', arguments: {}}},
    {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'ygg_pack_preview', arguments: {}}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'ygg_novel_list', arguments: {}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'ygg_norms_save', arguments: {category: 'styles', name: 'terse', content: 'Use short sentences.'}}},
    {jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'ygg_map_save_svg_basemap', arguments: {file_name: 'updated.svg', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>', bounds: [0, 0, 100, 100]}}},
    {jsonrpc: '2.0', id: 8, method: 'tools/call', params: {name: 'ygg_init', arguments: {project_dir: initDir, era_prefix: 'CR'}}},
  ]);
  assert.equal(code, 0, stderr);
  assert.equal(parseMcpTool(responses[1]).ok, true);
  assert.equal(parseMcpTool(responses[2]).ok, true);
  const previewPayload = parseMcpTool(responses[3]);
  assert.equal(previewPayload.ok, true);
  assert.equal(previewPayload.hasFace, true);
  assert.equal(previewPayload.faceSummary.卡ID, 'test.camelot.cli');
  assert.equal(parseMcpTool(responses[4]).ok, true);
  assert.equal(parseMcpTool(responses[5]).path, 'guidelines/styles/terse.md');
  const mapSavePayload = parseMcpTool(responses[6]);
  assert.equal(mapSavePayload.ok, true);
  assert.equal(mapSavePayload.relativeFile, 'maps/updated.svg');
  assert.equal(await exists(path.join(proj, 'maps/updated.svg')), true);
  assert.equal(await exists(path.join(proj, '地图')), false);
  assert.equal(parseMcpTool(responses[7]).ok, true);
  assert.equal(await exists(path.join(initDir, 'worldbook/settings/calendar.yaml')), true);
  assert.equal(await exists(path.join(initDir, '世界书')), false);
});
