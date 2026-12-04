import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {build} from 'esbuild';
import {importSpecifiers} from '../adapter/manifest.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {inspectCard, unpackCard} from '../adapter/unpack.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {runPlay} from '../cli/play.mjs';
import {runCli} from '../cli/ygg.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import * as play from '../core/play.mjs';
import {embedCardInPng} from '../core/sha256.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {createTempPackRepo} from './helpers.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const fixture = path.join(repo, 'test/fixtures/雾港');
const example = path.join(repo, 'examples/三国演义');
const iso = '2026-01-02T03:04:05.000Z';
const opening = {标题: '滨城', 开局时间: '纪元0001年01月01日', 开场白: '港边响起铃声。',
  玩家: {模式: '自建', 档案: {姓名: '小满'}}};
const extension = values => ({新增地点: [], 新增势力: [], 新增装备: [], 新增角色: [], ...values});
const parent = {id: '滨城', 类型: '城镇', 概况: '一道长堤把港口围在城外。'};
const child = {id: '旧塔', 上级: '滨城', 类型: '建筑', 概况: '一座经过修缮的石塔。'};
const role = {id: '阿青', 核心身份: ['看塔人']};
const gear = {id: '铜铃', 类型: '器物', 说明: '船靠岸时响三下。', 唯一: true};
const faction = {id: '渡船行', 类型: '组织', 概况: '负责接送来往的旅客。'};
const event = {
  事件ID: '约定看塔', 摘要: '阿青交出旧塔钥匙。', 实际参与者: ['阿青'], 结束事件串: '', 关键词: ['钥匙'],
  变化: [{路径: '角色.玩家.关系.阿青', 操作: '设定', 值: '相识'}],
};
const clue = {操作: '新增', 伏笔ID: '暮色铃声', 内容: '退潮时再到塔下核对铃声。', 相关角色: ['阿青'],
  相关地点: ['旧塔'], 预计时间: '', 结果: ''};

function keep(fields = {}) {
  return {时间: {方式: '不变', 日期: '', 事件ID: ''}, 地点: {地标: '', 场景: ''},
    在场: [], 发生的事件: [], 新情况: [], 动态伏笔: [], ...fields};
}

function success(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}

async function temporary(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-play-test-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  return root;
}

async function run(cwd, args, options = {}) {
  let stdout = '', stderr = '';
  const stream = {cwd, fs: options.fs, path, stdout: {write: value => { stdout += value; }},
    stderr: {write: value => { stderr += value; }}};
  const playRunner = options.playRunner ?? runPlay;
  const code = options.env || options.playRunner
    ? await playRunner(args.slice(1), {...stream, env: options.env})
    : await runCli(args, stream);
  return {code, stdout, stderr};
}

async function command(cwd, ...args) {
  const {code, stdout, stderr} = await run(cwd, ['play', ...args]);
  assert.equal(code, 0, stderr);
  assert.equal(stderr, '');
  return JSON.parse(stdout);
}

const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'));

async function tree(root, prefix = '') {
  const records = [];
  const entries = await fs.readdir(path.join(root, prefix), {withFileTypes: true});
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const key = prefix + entry.name;
    if (entry.isDirectory()) records.push([key + '/'], ...await tree(root, key + '/'));
    else records.push([key, createHash('sha256').update(await fs.readFile(path.join(root, key))).digest('hex')]);
  }
  return records;
}

async function exists(file) {
  try { await fs.access(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function playFiles(cwd, record) {
  await fs.writeFile(path.join(cwd, 'narration.txt'), '阿青在塔边把钥匙交给旅客。');
  await fs.writeFile(path.join(cwd, 'input.txt'), '我去看看。');
  await fs.writeFile(path.join(cwd, 'keep.json'), typeof record === 'string' ? record : JSON.stringify(record));
}

const commitArgs = ['--narration-file', 'narration.txt', '--keep-file', 'keep.json', '--input-file', 'input.txt'];

async function sandbox(cwd) {
  await fs.writeFile(path.join(cwd, 'spec.json'), JSON.stringify(opening));
  return command(cwd, 'sandbox-init', 'test', '--spec', 'spec.json');
}

async function scanClosure() {
  const visited = new Set(), nodeImports = [];
  async function walk(file) {
    if (visited.has(file)) return;
    visited.add(file);
    const source = await fs.readFile(path.join(repo, file), 'utf8');
    if (file === 'core/play.mjs') assert.doesNotMatch(source, /\b(?:process|Buffer)\s*\./u);
    for (const specifier of importSpecifiers(source)) {
      if (specifier.startsWith('node:')) nodeImports.push([file, specifier]);
      else if (specifier.startsWith('.')) await walk(path.posix.join(path.posix.dirname(file), specifier));
      else assert.equal(specifier, 'yaml', file);
    }
  }
  await walk('core/play.mjs');
  assert.deepEqual(nodeImports, [['core/router.mjs', 'node:url']]);
  return visited.size;
}

test('A1 纯 JS 闭包、默认数据与浏览器 ESM 单文件完整内存游玩', async t => {
  const closure = await scanClosure();
  const cwd = await temporary(t);
  const result = await build({absWorkingDir: repo, entryPoints: ['core/play.mjs'], bundle: true, write: false,
    format: 'esm', platform: 'browser', alias: {'node:url': path.join(repo, 'adapter/node-url-shim.mjs')}});
  assert.equal(result.outputFiles.length, 1);
  const bundle = result.outputFiles[0].text;
  assert.doesNotMatch(bundle, /(?:from\s*|import\s*[(]?)['"]node:|\brequire\(|\bprocess\./u);
  const bundlePath = path.join(cwd, 'play.mjs');
  await fs.writeFile(bundlePath, bundle);
  const engine = await import(pathToFileURL(bundlePath));
  for (const name of ['事件分类.yaml', '本局变量.yaml']) {
    assert.equal(engine.DEFAULT_SANDBOX_FILES[`设定/${name}`], await fs.readFile(path.join(repo, 'defaults/设定', name), 'utf8'));
  }
  const retiredTerm = String.fromCodePoint(0x539f, 0x8457);
  assert.ok(Object.values(engine.DEFAULT_PLAY_TEMPLATES).every(value => !value.includes(retiredTerm)));
  const invalid = await engine.initSandboxSession({...opening, 开局时间: '纪元0001年02月31日'});
  assert.equal(invalid.stage, 'spec');
  const start = success(await engine.initSandboxSession({...opening, saveId: 'memory', 初始地点: [parent], 初始势力: [faction],
    初始场景: {地标: parent.id, 场景: '码头'}}, {nowIso: iso}));
  assert.equal(start.state.世界.当前地点.地标, parent.id);
  assert.equal(Object.keys(start.state.事件).length, 0);
  const snapshot = JSON.stringify(start);
  const context = await engine.buildPlayContext({...start, input: '我想去塔边。'});
  assert.match(context.rendered, /<世界状态>/u);
  assert.ok(context.audit.在场角色);
  const prompt = await engine.buildPlayBookkeeperPrompt({...start, narration: '阿青走进石塔。', living: true});
  assert.match(prompt.system, /世界扩展/u);
  assert.deepEqual(prompt.knownLocations, [parent.id]);
  assert.ok(prompt.schema.required.includes('世界扩展'));
  assert.equal(prompt.schema.properties.在场.items.enum, undefined);
  const turn = keep({地点: {地标: child.id, 场景: '石阶'}, 在场: [role.id], 新情况: [structuredClone(event)], 动态伏笔: [clue],
    世界扩展: extension({新增地点: [child], 新增势力: [{...faction, id: '巡堤队'}], 新增装备: [{...gear}], 新增角色: [role]})});
  const played = success(await engine.commitPlayTurn({...start, narration: '阿青在旧塔交出钥匙。', input: '我随你去。',
    keepJson: '```json\n' + JSON.stringify(turn) + '\n```', nowIso: iso}));
  assert.equal(JSON.stringify(start), snapshot);
  assert.equal(played.state.角色.玩家.关系.阿青, '相识');
  assert.equal(played.state.事件.约定看塔.状态, 1);
  assert.equal(played.state.动态伏笔[0].伏笔ID, clue.伏笔ID);
  assert.deepEqual(played.fileOps.moved, [{from: '世界书/地点/滨城.txt', to: '世界书/地点/滨城/滨城.txt'}]);
  assert.deepEqual(played.fileOps.deleted, ['世界书/地点/滨城.txt']);
  const undo = success(engine.rollbackPlaySession({...played, floors: [start.floorRecord, played.floorRecord],
    chatLines: [...start.chatLines, ...played.chatLines], targetFloor: 0}));
  assert.deepEqual(undo.files, start.files);
  assert.deepEqual(undo.chatLines, start.chatLines);
  assert.deepEqual(undo.state, start.state);
  const resultExport = success(await engine.exportPlayToCanon({...played, options: {adoptCustomPlayer: true, promoteDynamicEvents: true}}));
  const memoryFs = createMemFs(Object.fromEntries(Object.entries(resultExport.files).map(([key, value]) => [`/项目/${key}`, value])));
  assert.equal((await checkWorldbookCore('/项目/世界书', {fs: memoryFs, path: memPath})).summary.错误, 0);
  assert.equal(resultExport.summary.转正事件, 1);
  assert.ok(resultExport.files['世界书/角色/小满/角色组.yaml']);
  t.diagnostic(`本地闭包 ${closure} 模块，ESM ${result.outputFiles[0].contents.length} 字节，内存导出 0 错误`);
});

test('A1 只声明现有库，支持自由类型与声明中的条件字段', () => {
  const decl = {
    libraries: {地点: {分法: '按上下级', 字段: {类型: {形态: '文本'}}},
      装备: {分法: '按种类', 分级: ['门类'], 字段: {
        门类: {取值: '词表.器类'}, 类型: {取值: ['常见', '奇物']}, 来源: {形态: '文本', 必填: true, 适用类型: ['奇物']},
      }}},
    variables: {词表: {器类: ['衣物', '器具']}},
    roleClasses: {角色包: ['自选', '自由登场'], 分类: ['旅人', '人物']},
  };
  const caps = play.extractLivingCapabilities(decl);
  assert.deepEqual(caps.locations.types, []);
  assert.equal(caps.locations.defaultType, '场所');
  assert.equal(caps.rolePackage, '自由登场');
  assert.equal(caps.roleCategory, '人物');
  assert.equal(play.extractLivingCapabilities({}).roleCategory, undefined);
  const schema = play.buildLivingExtensionSchema(decl);
  assert.equal(schema.properties.新增势力, undefined);
  assert.equal(play.buildLivingExtensionSchema({}).properties.新增角色, undefined);
  assert.deepEqual(schema.properties.新增装备.items.properties.门类.enum, ['衣物', '器具']);
  assert.deepEqual(schema.properties.新增装备.items.allOf.find(rule => rule.if.properties.类型.const === '奇物').then.required, ['来源']);
  assert.match(play.buildLivingExtensionRules(decl), /类型可用自由文本/u);
});

test('A2 雾港、三国演义动态声明与存档副本逐字节隔离', async t => {
  const cwd = await temporary(t);
  const cases = [
    {id: 'fog', original: fixture, rolePackage: '雾港', category: '灯塔',
      location: {id: '雁归海', 类型: '海域', 概况: '薄雾笼罩的海面。'},
      faction: {id: '云岬商会', 类型: '商会'}, gear: {id: '晴雨灯', 标签: '灯具', 简介: '耐潮的油灯。'},
      gearFile: '装备/灯具/晴雨灯.txt'},
    {id: 'history', original: example, rolePackage: '第一回群像', category: '结义兄弟',
      location: {id: '芦岭', 类型: '山地', 概况: '山道两旁长满高芦。'},
      faction: {id: '南岭货行', 类型: '商旅'}, gear: {id: '铁盒', 类型: '器物', 简介: '锁扣上积了些尘土。'},
      gearFile: '装备/器物/铁盒.txt'},
  ];
  for (const item of cases) {
    const source = path.join(cwd, item.id);
    await fs.cp(item.original, source, {recursive: true});
    await fs.mkdir(path.join(source, '世界书', '历史', '世界线'), {recursive: true});
    const before = await tree(source);
    const {decl} = await compileWorldbook(path.join(source, '世界书'), {fs, path});
    const caps = play.extractLivingCapabilities(decl);
    assert.equal(caps.rolePackage, item.rolePackage);
    assert.equal(caps.roleCategory, item.category);
    assert.ok(caps.locations.types.includes(item.location.类型));
    assert.ok(caps.factions.types.includes(item.faction.类型));
    const init = await command(cwd, 'card-init', item.id, '--source', path.join(source, '世界书'), '--living');
    assert.equal(init.worldbookDir, path.join(cwd, 'saves', item.id, '世界书'));
    assert.deepEqual(await tree(init.worldbookDir), await tree(path.join(source, '世界书')));
    for (const name of ['卡面.yaml', 'yggdrasill.yaml', '外观']) {
      assert.equal(await exists(path.join(source, name)), await exists(path.join(cwd, 'saves', item.id, name)));
    }
    await playFiles(cwd, keep({地点: {地标: item.location.id, 场景: '路边'}, 在场: [role.id],
      世界扩展: extension({新增地点: [item.location], 新增势力: [item.faction], 新增装备: [item.gear], 新增角色: [role]})}));
    const prompt = await command(cwd, 'keep-prompt', item.id, '--narration-file', 'narration.txt');
    assert.ok(prompt.schema.properties.世界扩展.properties.新增地点.items.properties.类型.enum.includes(item.location.类型));
    assert.ok(!prompt.schema.properties.世界扩展.properties.新增装备.items.properties.说明);
    await command(cwd, 'commit', item.id, ...commitArgs);
    const group = parseYaml(await fs.readFile(path.join(init.worldbookDir, '角色', role.id, '角色组.yaml'), 'utf8'));
    assert.equal(group.角色包, item.rolePackage);
    assert.equal(group.分类, item.category);
    assert.ok(await exists(path.join(init.worldbookDir, item.gearFile)));
    const {summary} = await command(cwd, 'check', item.id);
    assert.equal(summary.错误, 0);
    assert.deepEqual(await tree(source), before);
    t.diagnostic(`${item.id} 源目录 ${before.length} 项逐字节一致，存档 ${summary.文件} 个文件，0 错误`);
  }
  const referenced = await command(cwd, 'card-init', 'readonly', '--source', 'fog');
  assert.equal(referenced.worldbookDir, path.join(cwd, 'fog', '世界书'));
  assert.equal(await exists(path.join(cwd, 'saves', 'readonly', '世界书')), false);
  const before = await tree(path.join(cwd, 'fog'));
  const bad = await run(cwd, ['play', 'commit', 'readonly', ...commitArgs]);
  assert.equal(JSON.parse(bad.stderr).stage, 'extension-schema');
  assert.deepEqual(await tree(path.join(cwd, 'fog')), before);
  const output = await command(cwd, 'export', 'readonly', '--out', 'fog-export', '--plan-id', '雾中续章');
  const exported = parseYaml(await fs.readFile(path.join(output.output, '卡面.yaml'), 'utf8'));
  const original = parseYaml(await fs.readFile(path.join(cwd, 'fog', '卡面.yaml'), 'utf8'));
  assert.deepEqual(exported.开局, original.开局);
  assert.equal(exported.描述, original.描述);
  assert.ok(exported.按方案.雾中续章.开场命令);
});

async function firstTurn(cwd) {
  await playFiles(cwd, keep({地点: {地标: parent.id, 场景: '码头'}, 在场: [role.id],
    世界扩展: extension({新增地点: [parent], 新增角色: [role], 新增势力: [faction]})}));
  await command(cwd, 'commit', 'test', ...commitArgs);
}

const secondKeep = () => keep({地点: {地标: child.id, 场景: '石阶'}, 在场: [role.id], 新情况: [structuredClone(event)], 动态伏笔: [clue],
  世界扩展: extension({新增地点: [child], 新增装备: [{...gear}]})});

test('A3 五类失败、写入与发布故障逐字节回滚，两次 undo 还原地点及快照', async t => {
  const cwd = await temporary(t);
  const {worldbookDir} = await sandbox(cwd);
  const save = path.dirname(worldbookDir);
  const initial = await tree(save);
  await firstTurn(cwd);
  const before = await tree(save);
  const badSchema = secondKeep();
  badSchema.地点.地标 = '不存在的地点';
  const badProtocol = secondKeep();
  badProtocol.新情况[0].变化[0].路径 = '角色.玩家.未声明字段';
  const badWorldbook = secondKeep();
  badWorldbook.世界扩展.新增装备[0].说明 = '';
  const broken = [
    ['json', '{'], ['extension-schema', {...secondKeep(), 世界扩展: extension({新增地点: [{...child, 类型: '无效'}]})}],
    ['schema', badSchema], ['protocol', badProtocol], ['worldbook', badWorldbook],
  ];
  for (const [stage, record] of broken) {
    await playFiles(cwd, record);
    const result = await run(cwd, ['play', 'commit', 'test', ...commitArgs]);
    assert.equal(result.code, 2, result.stderr);
    assert.equal(result.stdout, '');
    const detail = JSON.parse(result.stderr);
    assert.equal(detail.stage, stage, result.stderr);
    assert.ok(detail.errors.length);
    assert.deepEqual(await tree(save), before, stage);
    assert.deepEqual(await fs.readdir(path.dirname(save)), ['test']);
  }
  await playFiles(cwd, secondKeep());
  const ioFailures = [{
    async writeFile(file, ...args) {
      if (file.endsWith(path.join('next', 'state.json'))) throw new Error('模拟写入失败');
      return fs.writeFile(file, ...args);
    },
  }, {
    async rename(from, to) {
      if (path.basename(from) === 'next' && to === save) throw new Error('模拟发布失败');
      return fs.rename(from, to);
    },
  }];
  for (const overrides of ioFailures) {
    const result = await run(cwd, ['play', 'commit', 'test', ...commitArgs], {fs: {...fs, ...overrides}});
    assert.equal(result.code, 2);
    assert.equal(JSON.parse(result.stderr).stage, 'storage');
    assert.deepEqual(await tree(save), before);
    assert.deepEqual(await fs.readdir(path.dirname(save)), ['test']);
  }
  const {floor} = await command(cwd, 'commit', 'test', ...commitArgs);
  assert.equal(floor, 2);
  assert.equal(await exists(path.join(worldbookDir, '地点/滨城.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, '地点/滨城/滨城.txt')), true);
  assert.equal(await exists(path.join(worldbookDir, '装备/器物/铜铃.txt')), true);
  for (const [target, snapshot] of [[1, before], [0, initial]]) {
    const undone = await command(cwd, 'undo', 'test', '--to', String(target));
    assert.equal(undone.floor, target);
    assert.deepEqual((await tree(save)).filter(([key]) => key !== 'session.json'),
      snapshot.filter(([key]) => key !== 'session.json'));
    assert.equal((await readJSON(path.join(save, 'session.json'))).currentFloor, target);
  }
});

test('A3 允许部分协议命令提交，同时保留失败诊断', async () => {
  const start = success(await play.initSandboxSession(opening, {nowIso: iso}));
  const record = keep({新情况: [{...event, 实际参与者: [], 变化: [{路径: '世界.未声明字段', 操作: '设定', 值: '无'}]}],
    世界扩展: extension({新增地点: [parent]})});
  const result = success(await play.commitPlayTurn({...start, narration: '他们抵达滨城。', keepJson: record, allowPartial: true}));
  assert.equal(result.session.currentFloor, 1);
  assert.ok(result.warnings.length);
  assert.ok(result.files['世界书/地点/滨城.txt']);
  assert.equal(result.state.事件.约定看塔, undefined);
});

test('A4 两轮续章检查、打包和成品卡静态解包及热生长', async t => {
  const cwd = await temporary(t);
  await sandbox(cwd);
  await firstTurn(cwd);
  await playFiles(cwd, secondKeep());
  await command(cwd, 'commit', 'test', ...commitArgs);
  const isolatedRepo = await createTempPackRepo(t);
  await fs.mkdir(path.join(isolatedRepo, 'cli'));
  const isolatedPlay = path.join(isolatedRepo, 'cli', 'play.mjs');
  await fs.copyFile(path.join(repo, 'cli', 'play.mjs'), isolatedPlay);
  const {runPlay: playRunner} = await import(pathToFileURL(isolatedPlay));
  const adapter = path.join(isolatedRepo, 'adapter');
  const before = await tree(adapter);
  const result = await run(cwd, ['play', 'export', 'test', '--out', 'continuation', '--plan-id', '次日旧塔',
    '--adopt-player', '--promote-events', '--pack'], {playRunner});
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.planID, '次日旧塔');
  assert.equal(output.转正事件, 1);
  assert.equal(output.check.错误, 0);
  assert.equal(output.cardFile, path.join(cwd, 'continuation', '滨城.json'));
  const external = await run(cwd, ['check', 'continuation/世界书', '--json']);
  assert.equal(external.code, 0, external.stderr);
  assert.equal(JSON.parse(external.stdout).summary.错误, 0);
  const card = await inspectCard(output.cardFile);
  assert.ok(card.bundle.files['/项目/世界书/历史/开局方案/次日旧塔.yaml']);
  assert.ok(card.bundle.files['/项目/世界书/历史/事件/约定看塔/事件.txt']);
  assert.ok(card.bundle.files['/项目/世界书/角色/小满/角色组.yaml']);
  assert.ok(card.bundle.files['/项目/世界书/角色/阿青/角色组.yaml']);
  assert.ok(card.bundle.files['/项目/世界书/地点/滨城/旧塔.txt']);
  const unpack = path.join(cwd, 'unpacked');
  await unpackCard(output.cardFile, unpack);
  assert.equal((await run(cwd, ['check', 'unpacked/世界书'])).code, 0);
  const cardBefore = await fs.readFile(output.cardFile);
  await command(cwd, 'card-init', 'packed', '--source', output.cardFile, '--living');
  await playFiles(cwd, keep({世界扩展: extension({新增地点: [{...parent, id: '远港'}]})}));
  await command(cwd, 'commit', 'packed', ...commitArgs);
  assert.equal((await command(cwd, 'check', 'packed')).summary.错误, 0);
  assert.deepEqual(await fs.readFile(output.cardFile), cardBefore);
  const cover = await fs.readFile(path.join(repo, 'app/src-tauri/icons/32x32.png'));
  const png = embedCardInPng(cover, card.card);
  const pngFile = path.join(cwd, '续章.png');
  await fs.writeFile(pngFile, png);
  await command(cwd, 'card-init', 'png', '--source', pngFile, '--living');
  assert.ok(await exists(path.join(cwd, 'saves', 'png', '封面.png')));
  await command(cwd, 'commit', 'png', ...commitArgs);
  assert.equal((await command(cwd, 'check', 'png')).summary.错误, 0);
  assert.deepEqual(await fs.readFile(pngFile), Buffer.from(png));
  await command(cwd, 'sandbox-init', 'empty', '--spec', 'spec.json');
  const emptyExport = await run(cwd, ['play', 'export', 'empty', '--out', 'empty-export', '--pack'], {playRunner});
  assert.equal(emptyExport.code, 0, emptyExport.stderr);
  await unpackCard(JSON.parse(emptyExport.stdout).cardFile, path.join(cwd, 'empty-unpacked'));
  assert.equal((await run(cwd, ['check', 'empty-unpacked/世界书'])).code, 0);
  assert.deepEqual(await tree(adapter), before);
  t.diagnostic(`续章 ${output.planID}，${output.check.文件} 个世界书文件，转正 ${output.转正事件} 项，产物静态检查 0 错误`);
});

test('CLI 帮助、存档目录优先级、提示导出与无剧透上下文', async t => {
  const cwd = await temporary(t);
  const actions = ['sandbox-init', 'card-init', 'context', 'keep-prompt', 'commit', 'status', 'undo', 'check', 'list', 'export'];
  for (const action of actions) {
    const result = await run(cwd, ['play', action, '-h']);
    assert.equal(result.code, 0, action);
    assert.ok(result.stdout.includes(`ygg play ${action}`));
  }
  await fs.writeFile(path.join(cwd, 'spec.json'), JSON.stringify(opening));
  const env = {YGG_PLAY_SAVES_DIR: 'from-env'};
  const envInit = await run(cwd, ['play', 'sandbox-init', 'env', '--spec', 'spec.json'], {env});
  assert.equal(envInit.code, 0, envInit.stderr);
  assert.ok(await exists(path.join(cwd, 'from-env', 'env', 'state.json')));
  const explicit = await run(cwd, ['play', 'sandbox-init', 'chosen', '--spec', 'spec.json', '--saves-dir', 'chosen-dir'], {env});
  assert.equal(explicit.code, 0, explicit.stderr);
  assert.equal((await command(cwd, 'list', '--saves-dir', 'chosen-dir'))[0].saveId, 'chosen');
  const init = await sandbox(cwd);
  await playFiles(cwd, keep());
  const prompt = await command(cwd, 'keep-prompt', 'test', '--narration-file', 'narration.txt', '--out', 'prompt.json');
  assert.equal(prompt.out, path.join(cwd, 'prompt.json'));
  assert.equal((await readJSON(prompt.out)).living, true);
  const context = await command(cwd, 'context', 'test', '--input-file', 'input.txt', '--json');
  assert.equal(context.floor, 0);
  assert.match(context.rendered, /<协议>/u);
  assert.doesNotMatch(context.rendered, /<命令>/u);
  assert.equal((await command(cwd, 'status', 'test')).floor, init.floor);
});
