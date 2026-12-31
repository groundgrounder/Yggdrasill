import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {promisify} from 'node:util';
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

const execFileAsync = promisify(execFile);
const repo = fileURLToPath(new URL('..', import.meta.url));
const fixture = path.join(repo, 'test/fixtures/雾港');
const example = path.join(repo, 'examples/three-kingdoms');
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
  变化: [{路径: '角色.阿青.知识', 操作: '新增', 值: '钥匙已交出'}],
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
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-play-test-')));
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
    if (file === 'core/play.mjs' || file.startsWith('core/play/')) assert.doesNotMatch(source, /\b(?:process|Buffer)\s*\./u);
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
  assert.deepEqual(start.summary.当前地点链, [parent.id]);
  assert.equal(start.summary.落档回执, '（已保存 · 第 0 轮 · 纪元0001年01月01日 · 滨城 · 码头）');
  assert.deepEqual(start.summary.preferences, engine.DEFAULT_PLAY_PREFERENCES);
  assert.equal(engine.DEFAULT_PLAY_PREFERENCES.turnOptionsMode, 'text');
  assert.equal(Object.keys(start.state.事件).length, 0);
  const snapshot = JSON.stringify(start);
  const context = await engine.buildPlayContext({...start, input: '我想去塔边。', preferences: start.session.preferences});
  assert.match(context.rendered, /<世界状态>/u);
  assert.match(context.rendered, /## 扮演叙事与本局偏好/u);
  assert.match(context.rendered, /文字形式：纯净正文发完后在场外分隔线后附 2–4 条编号行动参考并立刻结束本轮/u);
  assert.ok(context.audit.在场角色);
  const prompt = await engine.buildPlayBookkeeperPrompt({...start, narration: '阿青走进石塔。', living: true, preferences: start.session.preferences});
  assert.match(prompt.system, /世界扩展/u);
  assert.doesNotMatch(prompt.system, /## 旁白角色隔离/u);
  const updatedInMem = success(engine.updatePlayPreferences(start.session, {
    turnOptionsMode: 'native',
    style: {preset: '克制悬疑', pov: '第二人称'},
    narratorPersona: {name: '阿鸦', voice: '冷淡简练'},
  }, {nowIso: iso}));
  assert.equal(updatedInMem.preferences.turnOptionsMode, 'native');
  assert.equal(updatedInMem.preferences.narratorPersona.enabled, true);
  const updatedBlock = engine.formatPlayPreferencesBlock(updatedInMem.preferences);
  assert.match(updatedBlock, /称呼：阿鸦/u);
  assert.match(updatedBlock, /宿主原生提问控件：纯净正文发完后调用宿主原生提问交互控件给出 2–4 个行动参考/u);
  const promptWithNarrator = await engine.buildPlayBookkeeperPrompt({...start, narration: '阿青走进石塔。', living: true,
    preferences: updatedInMem.preferences});
  assert.match(promptWithNarrator.system, /## 旁白角色隔离/u);
  assert.match(promptWithNarrator.system, /阿鸦/u);
  assert.deepEqual(prompt.knownLocations, [parent.id]);
  assert.ok(prompt.schema.required.includes('世界扩展'));
  assert.equal(prompt.schema.properties.在场.items.enum, undefined);
  const turn = keep({地点: {地标: child.id, 场景: '石阶'}, 在场: [role.id], 新情况: [structuredClone(event)], 动态伏笔: [clue],
    世界扩展: extension({新增地点: [child], 新增势力: [{...faction, id: '巡堤队'}], 新增装备: [{...gear}], 新增角色: [role]})});
  const played = success(await engine.commitPlayTurn({...start, narration: '阿青在旧塔交出钥匙。', input: '我随你去。',
    keepJson: '```json\n' + JSON.stringify(turn) + '\n```', nowIso: iso}));
  assert.equal(JSON.stringify(start), snapshot);
  assert.deepEqual(played.state.角色.阿青.知识, ['钥匙已交出']);
  assert.equal(played.state.事件.约定看塔.状态, 1);
  assert.equal(played.state.动态伏笔[0].伏笔ID, clue.伏笔ID);
  assert.deepEqual(played.fileOps.moved, [{from: '世界书/地点/滨城.txt', to: '世界书/地点/滨城/滨城.txt'}]);
  assert.deepEqual(played.fileOps.deleted, ['世界书/地点/滨城.txt']);
  assert.deepEqual(played.summary.当前地点链, [parent.id, child.id]);
  assert.equal(played.summary.落档回执, '（已保存 · 第 1 轮 · 纪元0001年01月01日 · 滨城·旧塔 · 石阶）');
  const cast = success(await engine.inspectPlayCast({files: played.files, session: played.session, state: played.state}));
  assert.equal(cast.presentCount, 2);
  assert.equal(cast.knownCount, 2);
  assert.deepEqual(cast.roles.map(item => item.id), ['玩家', role.id]);
  assert.deepEqual(cast.roles[1].variables.知识, ['钥匙已交出']);
  const castText = engine.formatPlayCast(cast);
  assert.match(castText, /滨城 · 第 1 轮 · 纪元0001年01月01日/u);
  assert.match(castText, /滨城·旧塔 · 石阶/u);
  assert.doesNotMatch(castText, /已落档|第 \d+ 楼|游玩|热生长|世界树·迁移/u);
  assert.doesNotMatch(start.summary.落档回执, /已落档|第 \d+ 楼/u);
  assert.match(castText, /### 阿青 \[在场\]/u);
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
    {id: 'fog', original: fixture, wbName: '世界书', historyDir: '历史', worldlinesDir: '世界线', rolePackage: '雾港', category: '灯塔',
      location: {id: '雁归海', 类型: '海域', 概况: '薄雾笼罩的海面。'},
      faction: {id: '云岬商会', 类型: '商会'}, gear: {id: '晴雨灯', 标签: '灯具', 简介: '耐潮的油灯。'},
      gearFile: '装备/灯具/晴雨灯.txt', roleGroupFile: '角色'},
    {id: 'history', original: example, wbName: 'worldbook', historyDir: 'history', worldlinesDir: 'worldlines', rolePackage: '第一回群像', category: '结义兄弟',
      location: {id: '芦岭', 类型: '山地', 概况: '山道两旁长满高芦。'},
      faction: {id: '南岭货行', 类型: '商旅'}, gear: {id: '铁盒', 类型: '器物', 简介: '锁扣上积了些尘土。'},
      gearFile: 'equipment/器物/铁盒.txt', roleGroupFile: 'characters'},
  ];
  for (const item of cases) {
    const source = path.join(cwd, item.id);
    await fs.cp(item.original, source, {recursive: true});
    await fs.mkdir(path.join(source, item.wbName, item.historyDir, item.worldlinesDir), {recursive: true});
    const before = await tree(source);
    const {decl} = await compileWorldbook(path.join(source, item.wbName), {fs, path});
    const caps = play.extractLivingCapabilities(decl);
    assert.equal(caps.rolePackage, item.rolePackage);
    assert.equal(caps.roleCategory, item.category);
    assert.ok(caps.locations.types.includes(item.location.类型));
    assert.ok(caps.factions.types.includes(item.faction.类型));
    const init = await command(cwd, 'card-init', item.id, '--source', path.join(source, item.wbName), '--living');
    assert.equal(init.worldbookDir, path.join(cwd, 'saves', item.id, item.wbName));
    assert.deepEqual(await tree(init.worldbookDir), await tree(path.join(source, item.wbName)));
    for (const name of ['卡面.yaml', 'card.yaml', 'yggdrasill.yaml', '外观', 'appearance']) {
      assert.equal(await exists(path.join(source, name)), await exists(path.join(cwd, 'saves', item.id, name)));
    }
    await playFiles(cwd, keep({地点: {地标: item.location.id, 场景: '路边'}, 在场: [role.id],
      世界扩展: extension({新增地点: [item.location], 新增势力: [item.faction], 新增装备: [item.gear], 新增角色: [role]})}));
    const prompt = await command(cwd, 'keep-prompt', item.id, '--narration-file', 'narration.txt');
    assert.ok(prompt.schema.properties.世界扩展.properties.新增地点.items.properties.类型.enum.includes(item.location.类型));
    assert.ok(!prompt.schema.properties.世界扩展.properties.新增装备.items.properties.说明);
    await command(cwd, 'commit', item.id, ...commitArgs);
    const groupFile = item.wbName === 'worldbook'
      ? path.join(init.worldbookDir, 'characters', role.id, 'group.yaml')
      : path.join(init.worldbookDir, '角色', role.id, '角色组.yaml');
    const group = parseYaml(await fs.readFile(groupFile, 'utf8'));
    assert.equal(group.角色包 ?? group.pack, item.rolePackage);
    assert.equal(group.分类 ?? group.category, item.category);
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
  assert.equal(await exists(path.join(worldbookDir, 'locations/滨城.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, 'locations/滨城/滨城.txt')), true);
  assert.equal(await exists(path.join(worldbookDir, 'equipment/器物/铜铃.txt')), true);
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
  await fs.copyFile(path.join(repo, 'cli', 'paths.mjs'), path.join(isolatedRepo, 'cli', 'paths.mjs'));
  const isolatedPlay = path.join(isolatedRepo, 'cli', 'play.mjs');
  await fs.copyFile(path.join(repo, 'cli', 'play.mjs'), isolatedPlay);
  await fs.cp(path.join(repo, 'cli', 'play'), path.join(isolatedRepo, 'cli', 'play'), {recursive: true});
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
  const external = await run(cwd, ['check', 'continuation/worldbook', '--json']);
  assert.equal(external.code, 0, external.stderr);
  assert.equal(JSON.parse(external.stdout).summary.错误, 0);
  const card = await inspectCard(output.cardFile);
  assert.ok(card.bundle.files['/项目/worldbook/history/opening-plans/次日旧塔.yaml']);
  assert.ok(card.bundle.files['/项目/worldbook/history/events/约定看塔/event.txt']);
  assert.ok(card.bundle.files['/项目/worldbook/characters/小满/group.yaml']);
  assert.ok(card.bundle.files['/项目/worldbook/characters/阿青/group.yaml']);
  assert.ok(card.bundle.files['/项目/worldbook/locations/滨城/旧塔.txt']);
  const unpack = path.join(cwd, 'unpacked');
  await unpackCard(output.cardFile, unpack);
  assert.equal((await run(cwd, ['check', 'unpacked/worldbook'])).code, 0);
  const cardBefore = await fs.readFile(output.cardFile);
  await command(cwd, 'card-init', 'packed', '--source', output.cardFile, '--living');
  await playFiles(cwd, keep({世界扩展: extension({新增地点: [{...parent, id: '远港'}]})}));
  await command(cwd, 'commit', 'packed', ...commitArgs);
  assert.equal((await command(cwd, 'check', 'packed')).summary.错误, 0);
  assert.deepEqual(await fs.readFile(output.cardFile), cardBefore);
  const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const png = embedCardInPng(cover, card.card);
  const pngFile = path.join(cwd, '续章.png');
  await fs.writeFile(pngFile, png);
  await command(cwd, 'card-init', 'png', '--source', pngFile, '--living');
  assert.ok(await exists(path.join(cwd, 'saves', 'png', 'cover.png')));
  await command(cwd, 'commit', 'png', ...commitArgs);
  assert.equal((await command(cwd, 'check', 'png')).summary.错误, 0);
  assert.deepEqual(await fs.readFile(pngFile), Buffer.from(png));
  await command(cwd, 'sandbox-init', 'empty', '--spec', 'spec.json');
  const emptyExport = await run(cwd, ['play', 'export', 'empty', '--out', 'empty-export', '--pack'], {playRunner});
  assert.equal(emptyExport.code, 0, emptyExport.stderr);
  await unpackCard(JSON.parse(emptyExport.stdout).cardFile, path.join(cwd, 'empty-unpacked'));
  assert.equal((await run(cwd, ['check', 'empty-unpacked/worldbook'])).code, 0);
  assert.deepEqual(await tree(adapter), before);
  t.diagnostic(`续章 ${output.planID}，${output.check.文件} 个世界书文件，转正 ${output.转正事件} 项，产物静态检查 0 错误`);
});

test('CLI 帮助、存档目录优先级、提示导出与无剧透上下文', async t => {
  const cwd = await temporary(t);
  const actions = ['inspect', 'sandbox-init', 'card-init', 'context', 'stage', 'keep-prompt', 'commit', 'status', 'cast', 'config', 'undo', 'check', 'list', 'export'];
  for (const action of actions) {
    const result = await run(cwd, ['play', action, '-h']);
    assert.equal(result.code, 0, action);
    assert.ok(result.stdout.includes(`ygg play ${action}`));
    if (action === 'config') {
      assert.ok(result.stdout.includes('--options-mode text|native'));
      assert.ok(result.stdout.includes('--text-norms'));
      assert.ok(result.stdout.includes('--living on|off'));
    }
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

test('A1 stage 与 --pending 异步闭环、隔离区卫生与参数防线', async t => {
  const cwd = await temporary(t);
  const {worldbookDir} = await sandbox(cwd);
  const saveDir = path.dirname(worldbookDir);
  const savesDir = path.dirname(saveDir);
  const tmpDir = path.join(savesDir, '.tmp', 'test');
  const beforeSave = await tree(saveDir);

  // 1. 空白正文与冲突参数组合均返回退出码 2 且零写入
  await fs.writeFile(path.join(cwd, 'blank.txt'), '   \n\t  ');
  await fs.writeFile(path.join(cwd, 'narration.txt'), '海风掠过旧塔的石阶。');
  await fs.writeFile(path.join(cwd, 'input.txt'), '我推开铁门。');
  await fs.writeFile(path.join(cwd, 'keep.json'), JSON.stringify(keep()));

  const blankRes = await run(cwd, ['play', 'stage', 'test', '--narration-file', 'blank.txt']);
  assert.equal(blankRes.code, 2);
  assert.equal(JSON.parse(blankRes.stderr).stage, 'stage');
  assert.equal(await exists(tmpDir), false);

  const conflictCombos = [
    ['stage', 'test'],
    ['stage', 'test', '--clear', '--narration-file', 'narration.txt'],
    ['stage', 'test', '--clear', '--force'],
    ['stage', 'test', '--clear', '--input', '你好'],
    ['stage', 'test', '--clear', '--input-file', 'input.txt'],
    ['keep-prompt', 'test'],
    ['keep-prompt', 'test', '--pending', '--narration-file', 'narration.txt'],
    ['keep-prompt', 'test', '--pending', '--input-file', 'input.txt'],
    ['commit', 'test', '--keep-file', 'keep.json'],
    ['commit', 'test', '--pending', '--narration-file', 'narration.txt', '--keep-file', 'keep.json'],
    ['commit', 'test', '--pending', '--input-file', 'input.txt', '--keep-file', 'keep.json'],
  ];
  for (const args of conflictCombos) {
    const res = await run(cwd, ['play', ...args]);
    assert.equal(res.code, 2, args.join(' '));
    assert.equal(JSON.parse(res.stderr).stage, 'usage', args.join(' '));
  }
  assert.equal(await exists(tmpDir), false);
  assert.deepEqual(await tree(saveDir), beforeSave);

  // 无 pending 时 keep-prompt --pending / commit --pending 返回 stage: pending
  for (const args of [
    ['keep-prompt', 'test', '--pending'],
    ['commit', 'test', '--pending', '--keep-file', 'keep.json'],
  ]) {
    const res = await run(cwd, ['play', ...args]);
    assert.equal(res.code, 2, args.join(' '));
    assert.equal(JSON.parse(res.stderr).stage, 'pending', args.join(' '));
  }

  // 2. 正常 stage 写入 .tmp/<saveId>/，不污染 <saveDir> 且 list 不把 .tmp 当成存档
  const draftPath = path.join(tmpDir, 'draft.txt');
  await fs.mkdir(tmpDir, {recursive: true});
  await fs.writeFile(draftPath, '阿青站在码头边敲响铜铃。');
  const staged = await command(cwd, 'stage', 'test', '--narration-file', draftPath, '--input', '走近石阶。');
  assert.equal(staged.ok, true);
  assert.equal(staged.saveId, 'test');
  assert.equal(staged.baseFloor, 0);
  assert.equal(staged.pendingFloor, 1);
  assert.equal(staged.workDir, path.join(tmpDir, 'floor-0001'));
  assert.equal(staged.inputFile, path.join(staged.workDir, 'input.txt'));
  assert.equal(staged.narrationFile, path.join(staged.workDir, 'narration.txt'));
  assert.equal(staged.promptFile, path.join(staged.workDir, 'keep-prompt.json'));
  assert.equal(staged.keepFile, path.join(staged.workDir, 'keep.json'));
  assert.equal(await fs.readFile(staged.inputFile, 'utf8'), '走近石阶。');
  assert.equal(await fs.readFile(staged.narrationFile, 'utf8'), '阿青站在码头边敲响铜铃。');
  assert.deepEqual(await tree(saveDir), beforeSave);

  const pendingMeta = await readJSON(path.join(tmpDir, 'pending.json'));
  assert.equal(pendingMeta.attempts, 0);
  assert.equal(pendingMeta.lastError, null);
  assert.equal(pendingMeta.pendingFloor, 1);

  const listWithPending = await command(cwd, 'list');
  assert.deepEqual(listWithPending.map(item => item.saveId), ['test']);
  assert.equal(listWithPending[0].pending.pendingFloor, 1);
  assert.equal(listWithPending[0].pending.stale, false);

  // 3. 重复 stage 无 --force 拒绝并保留既有 pending；--force 先清理再覆写；--clear 清除
  const dupStage = await run(cwd, ['play', 'stage', 'test', '--narration-file', 'narration.txt']);
  assert.equal(dupStage.code, 2);
  const dupBody = JSON.parse(dupStage.stderr);
  assert.equal(dupBody.stage, 'pending');
  assert.equal(dupBody.pending.pendingFloor, 1);
  assert.equal(await fs.readFile(staged.narrationFile, 'utf8'), '阿青站在码头边敲响铜铃。');

  // --force 遇空白正文亦零写入，不破坏既有 pending
  const blankForce = await run(cwd, ['play', 'stage', 'test', '--narration-file', 'blank.txt', '--force']);
  assert.equal(blankForce.code, 2);
  assert.equal(JSON.parse(blankForce.stderr).stage, 'stage');
  assert.equal(await fs.readFile(staged.narrationFile, 'utf8'), '阿青站在码头边敲响铜铃。');

  // --force 允许从 .tmp/<saveId>/draft.txt 读取并干净替换旧临时目录
  await fs.writeFile(draftPath, '新的草稿正文：阿青点亮了灯。');
  const forced = await command(cwd, 'stage', 'test', '--narration-file', draftPath, '--force');
  assert.equal(await fs.readFile(forced.narrationFile, 'utf8'), '新的草稿正文：阿青点亮了灯。');
  assert.equal(await fs.readFile(forced.inputFile, 'utf8'), '');
  assert.equal(await exists(draftPath), false);

  const clearedFirst = await command(cwd, 'stage', 'test', '--clear');
  assert.deepEqual(clearedFirst, {ok: true, saveId: 'test', cleared: true, floor: 0});
  assert.equal(await exists(tmpDir), false);
  const clearedSecond = await command(cwd, 'stage', 'test', '--clear');
  assert.deepEqual(clearedSecond, {ok: true, saveId: 'test', cleared: false, floor: 0});

  // 4. keep-prompt --pending --out <promptFile> -> commit --pending --keep-file <keepFile> 端到端闭环
  const stagedTurn = await command(cwd, 'stage', 'test', '--narration-file', 'narration.txt', '--input-file', 'input.txt');
  const promptOut = await command(cwd, 'keep-prompt', 'test', '--pending', '--out', stagedTurn.promptFile);
  assert.equal(promptOut.ok, true);
  assert.equal(promptOut.out, stagedTurn.promptFile);
  const promptDoc = await readJSON(stagedTurn.promptFile);
  assert.equal(promptDoc.floor, 0);
  assert.match(promptDoc.user, /海风掠过旧塔的石阶。/u);
  assert.match(promptDoc.user, /我推开铁门。/u);

  const turnKeep = keep({地点: {地标: parent.id, 场景: '码头'}, 在场: [role.id],
    世界扩展: extension({新增地点: [parent], 新增角色: [role], 新增势力: [faction]})});
  await fs.writeFile(stagedTurn.keepFile, JSON.stringify(turnKeep));
  const committed = await command(cwd, 'commit', 'test', '--pending', '--keep-file', stagedTurn.keepFile);
  assert.equal(committed.ok, true);
  assert.equal(committed.floor, 1);
  assert.equal(committed.pendingCleared, true);
  assert.equal(await exists(tmpDir), false);

  const statusAfter = await command(cwd, 'status', 'test');
  assert.equal(statusAfter.floor, 1);
  assert.equal(Object.hasOwn(statusAfter, 'pending'), false);
  const listAfter = await command(cwd, 'list');
  assert.equal(Object.hasOwn(listAfter[0], 'pending'), false);
});

test('A2 pending 失败重试、错楼层拦截、跨命令防线与清理联动', async t => {
  const cwd = await temporary(t);
  const {worldbookDir} = await sandbox(cwd);
  const saveDir = path.dirname(worldbookDir);
  const tmpDir = path.join(path.dirname(saveDir), '.tmp', 'test');
  await firstTurn(cwd);
  const beforeTurn2 = await tree(saveDir);

  await fs.writeFile(path.join(cwd, 'narration2.txt'), '阿青在石阶旁递来铜铃与钥匙。');
  await fs.writeFile(path.join(cwd, 'input2.txt'), '我接过铜铃。');
  const staged = await command(cwd, 'stage', 'test', '--narration-file', 'narration2.txt', '--input-file', 'input2.txt');

  // 1. 存在 pending 时 context / export / 同步 commit 均被拦截，status / list 显示 pending 摘要
  const blockedContext = await run(cwd, ['play', 'context', 'test']);
  assert.equal(blockedContext.code, 2);
  assert.equal(JSON.parse(blockedContext.stderr).stage, 'pending');

  const blockedExport = await run(cwd, ['play', 'export', 'test', '--out', 'blocked-export']);
  assert.equal(blockedExport.code, 2);
  assert.equal(JSON.parse(blockedExport.stderr).stage, 'pending');
  assert.equal(await exists(path.join(cwd, 'blocked-export')), false);

  await fs.writeFile(path.join(cwd, 'sync-keep.json'), JSON.stringify(secondKeep()));
  const blockedSyncCommit = await run(cwd, ['play', 'commit', 'test', '--narration-file', 'narration2.txt', '--keep-file', 'sync-keep.json']);
  assert.equal(blockedSyncCommit.code, 2);
  assert.equal(JSON.parse(blockedSyncCommit.stderr).stage, 'pending');

  const statusWithPending = await command(cwd, 'status', 'test');
  assert.equal(statusWithPending.pending.baseFloor, 1);
  assert.equal(statusWithPending.pending.pendingFloor, 2);
  assert.equal(statusWithPending.pending.stale, false);
  assert.equal(statusWithPending.pending.attempts, 0);
  assert.equal(statusWithPending.pending.lastError, null);
  assert.equal(statusWithPending.pending.keepFile, staged.keepFile);

  // 2. commit --pending 非法 JSON / Schema / 协议失败：零变更、递增 attempts、写入 lastError、keep-prompt 自动带入
  const badSchema = secondKeep();
  badSchema.地点.地标 = '未知地点';
  const badProtocol = secondKeep();
  badProtocol.新情况[0].变化[0].路径 = '角色.玩家.未声明字段';
  const failures = [
    ['json', '{'],
    ['schema', JSON.stringify(badSchema)],
    ['protocol', JSON.stringify(badProtocol)],
  ];
  for (let i = 0; i < failures.length; i++) {
    const [expectedStage, content] = failures[i];
    await fs.writeFile(staged.keepFile, content);
    const failed = await run(cwd, ['play', 'commit', 'test', '--pending', '--keep-file', staged.keepFile]);
    assert.equal(failed.code, 2, expectedStage);
    assert.equal(JSON.parse(failed.stderr).stage, expectedStage);
    assert.deepEqual(await tree(saveDir), beforeTurn2, expectedStage);
    const meta = await readJSON(path.join(tmpDir, 'pending.json'));
    assert.equal(meta.attempts, i + 1);
    assert.equal(meta.lastError.stage, expectedStage);
    assert.ok(meta.lastError.errors.length > 0);
  }

  // keep-prompt --pending 不传 --hint-file 自动注入 lastError；显式 --hint-file 优先覆写
  const retryPrompt = await command(cwd, 'keep-prompt', 'test', '--pending');
  assert.match(retryPrompt.user, /上一次填写的问题/u);
  assert.match(retryPrompt.user, /protocol/u);
  assert.match(retryPrompt.user, /未声明字段/u);

  await fs.writeFile(path.join(cwd, 'custom-hint.txt'), '请优先修正自定义提示内容');
  const overridePrompt = await command(cwd, 'keep-prompt', 'test', '--pending', '--hint-file', 'custom-hint.txt');
  assert.match(overridePrompt.user, /请优先修正自定义提示内容/u);
  assert.doesNotMatch(overridePrompt.user, /上次提交失败阶段/u);

  // 修正后 commit --pending 成功并自动清理
  await fs.writeFile(staged.keepFile, JSON.stringify(secondKeep()));
  const recovered = await command(cwd, 'commit', 'test', '--pending', '--keep-file', staged.keepFile);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.floor, 2);
  assert.equal(recovered.pendingCleared, true);
  assert.equal(await exists(tmpDir), false);

  // 3. 错楼层（stale）pending 被 keep-prompt --pending / commit --pending 拒绝，status 标出 stale: true
  const stagedFloor3 = await command(cwd, 'stage', 'test', '--narration-file', 'narration2.txt');
  const metaPath = path.join(tmpDir, 'pending.json');
  const staleMeta = {...await readJSON(metaPath), baseFloor: 0, pendingFloor: 1};
  await fs.writeFile(metaPath, JSON.stringify(staleMeta, null, 2));

  const staleStatus = await command(cwd, 'status', 'test');
  assert.equal(staleStatus.pending.stale, true);
  const staleList = await command(cwd, 'list');
  assert.equal(staleList[0].pending.stale, true);

  const staleKeepPrompt = await run(cwd, ['play', 'keep-prompt', 'test', '--pending']);
  assert.equal(staleKeepPrompt.code, 2);
  assert.equal(JSON.parse(staleKeepPrompt.stderr).stage, 'pending');
  assert.equal(JSON.parse(staleKeepPrompt.stderr).pending.stale, true);

  await fs.writeFile(stagedFloor3.keepFile, JSON.stringify(keep()));
  const staleCommit = await run(cwd, ['play', 'commit', 'test', '--pending', '--keep-file', stagedFloor3.keepFile]);
  assert.equal(staleCommit.code, 2);
  assert.equal(JSON.parse(staleCommit.stderr).stage, 'pending');
  assert.equal(JSON.parse(staleCommit.stderr).pending.stale, true);

  // 4. undo 回退时自动清理 pending 并返回 clearedPending: true
  const undone = await command(cwd, 'undo', 'test', '--to', '1');
  assert.equal(undone.ok, true);
  assert.equal(undone.floor, 1);
  assert.equal(undone.clearedPending, true);
  assert.equal(await exists(tmpDir), false);

  // 无 pending 时 undo 不附带 clearedPending
  const undoneClean = await command(cwd, 'undo', 'test', '--to', '0');
  assert.equal(Object.hasOwn(undoneClean, 'clearedPending'), false);

  // 5. sandbox-init --force 与 card-init --force 覆写时同步清理旧 .tmp/<saveId>/
  await command(cwd, 'stage', 'test', '--narration-file', 'narration2.txt');
  assert.equal(await exists(tmpDir), true);
  await command(cwd, 'sandbox-init', 'test', '--spec', 'spec.json', '--force');
  assert.equal(await exists(tmpDir), false);

  const fogCopy = path.join(cwd, 'fog-card');
  await fs.cp(fixture, fogCopy, {recursive: true});
  await command(cwd, 'card-init', 'card-save', '--source', fogCopy);
  const cardTmp = path.join(path.dirname(saveDir), '.tmp', 'card-save');
  await command(cwd, 'stage', 'card-save', '--narration-file', 'narration2.txt');
  assert.equal(await exists(cardTmp), true);
  await command(cwd, 'card-init', 'card-save', '--source', fogCopy, '--force');
  assert.equal(await exists(cardTmp), false);
});

test('inspect 世界树项目与成品卡静态探测、只读零写入与参数防线', async t => {
  const cwd = await temporary(t);
  const fogCopy = path.join(cwd, 'fog');
  await fs.cp(fixture, fogCopy, {recursive: true});
  await fs.mkdir(path.join(fogCopy, '世界书', '历史', '世界线'), {recursive: true});
  await fs.writeFile(path.join(fogCopy, '世界书', '历史', '世界线', '正线.yaml'), '概述: 默认雾港时间线。\n默认: true\n');
  await fs.writeFile(path.join(fogCopy, '世界书', '历史', '世界线', '异线.yaml'), '概述: 偏离灯塔的时间线。\n');
  for (const planFile of ['码头少年.yaml', '补考之年.yaml']) {
    const target = path.join(fogCopy, '世界书', '历史', '开局方案', planFile);
    await fs.writeFile(target, `世界线: 正线\n${await fs.readFile(target, 'utf8')}`);
  }
  const fogBefore = await tree(fogCopy);

  // 1. 世界树项目目录与直接指向 世界书/ 均静态识别，源目录零改动
  const fogProject = await command(cwd, 'inspect', fogCopy);
  assert.equal(fogProject.ok, true);
  assert.equal(fogProject.kind, 'yggdrasill-project');
  assert.equal(fogProject.source, fogCopy);
  assert.equal(fogProject.title, '雾港');
  assert.equal(fogProject.hasFace, true);
  assert.deepEqual(fogProject.worldlines, ['异线', '正线']);
  assert.deepEqual(fogProject.plans.map(item => item.id), ['码头少年', '补考之年']);
  assert.equal(fogProject.plans[0].openingTime, '潮历072年');
  assert.equal(fogProject.plans[0].worldline, '正线');
  assert.deepEqual(fogProject.roles.map(item => item.id), ['周岚', '灯塔学徒', '白棠', '秦守']);
  assert.deepEqual(fogProject.roles[0], {id: '周岚', displayName: '周岚', package: '雾港', category: '港务'});
  assert.deepEqual(fogProject.defaultOpening, {开局时间: '潮历071年04月01日'});

  const fogDirect = await command(cwd, 'inspect', path.join(fogCopy, '世界书'));
  assert.equal(fogDirect.kind, 'yggdrasill-project');
  assert.equal(fogDirect.title, '雾港');
  assert.deepEqual(fogDirect.plans, fogProject.plans);
  assert.deepEqual(fogDirect.roles, fogProject.roles);
  assert.deepEqual(await tree(fogCopy), fogBefore);

  // 无 卡面.yaml 的纯世界书目录
  const noFaceDir = path.join(cwd, 'fog-no-face');
  await fs.cp(path.join(fogCopy, '世界书'), path.join(noFaceDir, '世界书'), {recursive: true});
  const noFace = await command(cwd, 'inspect', noFaceDir);
  assert.equal(noFace.kind, 'yggdrasill-project');
  assert.equal(noFace.hasFace, false);
  assert.equal(noFace.title, 'fog-no-face');
  assert.equal(noFace.defaultOpening, null);

  // 只读探测公开示例《三国演义》
  const sanguo = await command(cwd, 'inspect', example);
  assert.equal(sanguo.kind, 'yggdrasill-project');
  assert.equal(sanguo.title, '三国演义·第一至三回');
  assert.equal(sanguo.hasFace, true);
  assert.deepEqual(sanguo.plans.map(item => item.id), ['榜前长叹', '温明园盛宴']);
  assert.equal(sanguo.defaultOpening.方案, '榜前长叹');
  assert.ok(sanguo.roles.some(item => item.id === '刘备' && item.package === '第一回群像' && item.category === '结义兄弟'));

  // 2. 世界树成品卡（.json 与 .png）静态探测，零落盘
  const isolatedRepo = await createTempPackRepo(t);
  await fs.mkdir(path.join(isolatedRepo, 'cli'));
  await fs.copyFile(path.join(repo, 'cli', 'paths.mjs'), path.join(isolatedRepo, 'cli', 'paths.mjs'));
  const isolatedPlay = path.join(isolatedRepo, 'cli', 'play.mjs');
  await fs.copyFile(path.join(repo, 'cli', 'play.mjs'), isolatedPlay);
  await fs.cp(path.join(repo, 'cli', 'play'), path.join(isolatedRepo, 'cli', 'play'), {recursive: true});
  const {runPlay: playRunner} = await import(pathToFileURL(isolatedPlay));

  await command(cwd, 'card-init', 'fog-pack-src', '--source', fogCopy);
  const exported = await run(cwd, ['play', 'export', 'fog-pack-src', '--out', 'fog-packed', '--plan-id', '雾中续章', '--pack'], {playRunner});
  assert.equal(exported.code, 0, exported.stderr);
  const cardJsonPath = JSON.parse(exported.stdout).cardFile;
  const cardDir = path.dirname(cardJsonPath);
  const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const rawCard = JSON.parse(await fs.readFile(cardJsonPath, 'utf8'));
  const cardPngPath = path.join(cardDir, '雾港.png');
  await fs.writeFile(cardPngPath, embedCardInPng(cover, rawCard));
  const cardDirBefore = await tree(cardDir);

  const inspectedJson = await command(cwd, 'inspect', cardJsonPath);
  assert.equal(inspectedJson.ok, true);
  assert.equal(inspectedJson.kind, 'yggdrasill-card');
  assert.equal(inspectedJson.format, 'json');
  assert.equal(inspectedJson.title, '雾港');
  assert.equal(inspectedJson.cardInfo.卡ID, 'yggdrasill.wu-gang');
  assert.deepEqual(inspectedJson.worldlines, ['异线', '正线']);
  assert.deepEqual(inspectedJson.plans.map(item => item.id), ['码头少年', '补考之年', '雾中续章']);
  assert.equal(inspectedJson.plans.find(item => item.id === '雾中续章').hasFaceOverride, true);
  assert.deepEqual(inspectedJson.roles, fogProject.roles);
  assert.deepEqual(inspectedJson.defaultOpening, fogProject.defaultOpening);

  const inspectedPng = await command(cwd, 'inspect', cardPngPath);
  assert.equal(inspectedPng.ok, true);
  assert.equal(inspectedPng.kind, 'yggdrasill-card');
  assert.equal(inspectedPng.format, 'png');
  assert.deepEqual(inspectedPng.plans, inspectedJson.plans);
  assert.deepEqual(inspectedPng.roles, inspectedJson.roles);
  assert.deepEqual(inspectedPng.worldlines, inspectedJson.worldlines);
  assert.deepEqual(await tree(cardDir), cardDirBefore);

  // 3. 参数防线：世界树来源传 --lorebook / --out 或无 --out 传 --force 均返回退出码 2 且零写入
  const extraLore = path.join(cwd, 'extra-lore.json');
  await fs.writeFile(extraLore, JSON.stringify({entries: {'0': {keys: ['雾'], content: '海雾。', enabled: true}}}));
  const outCandidate = path.join(cwd, 'should-not-exist');

  for (const args of [
    ['inspect', fogCopy, '--lorebook', extraLore],
    ['inspect', cardJsonPath, '--lorebook', extraLore],
    ['inspect', fogCopy, '--out', outCandidate],
    ['inspect', cardJsonPath, '--out', outCandidate],
  ]) {
    const res = await run(cwd, ['play', ...args]);
    assert.equal(res.code, 2, args.join(' '));
    assert.equal(JSON.parse(res.stderr).stage, 'inspect', args.join(' '));
  }
  for (const args of [
    ['inspect'],
    ['inspect', fogCopy, 'extra-arg'],
    ['inspect', fogCopy, '--force'],
    ['inspect', cardJsonPath, '--force'],
  ]) {
    const res = await run(cwd, ['play', ...args]);
    assert.equal(res.code, 2, args.join(' '));
    assert.equal(JSON.parse(res.stderr).stage, 'usage', args.join(' '));
  }
  assert.equal(await exists(outCandidate), false);
  assert.deepEqual(await tree(fogCopy), fogBefore);
  assert.deepEqual(await tree(cardDir), cardDirBefore);
});

test('inspect 普通 SillyTavern 卡解析、拆包落盘与快转热生长闭环', async t => {
  const cwd = await temporary(t);
  const stCard = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '青石镇旅店',
      creator: 'test-author',
      description: '青石镇是一座靠河的旧镇，旅店掌柜林青守着河岸码头。{{char}}话少但记性极好。<div class="status">好感: 10</div>',
      personality: '沉稳、警觉、守信',
      scenario: '细雨中的青石镇河岸旅店。',
      first_mes: '雨点敲着木窗，林青把热茶推到{{user}}面前。<UpdateVariable>_.set("好感", 10)</UpdateVariable>',
      alternate_greetings: ['清晨雾气未散，码头边传来摇橹声。'],
      tags: ['古镇', '日常'],
      character_book: {
        name: '青石镇世界书',
        entries: [
          {uid: 1, comment: '青石镇', keys: ['青石镇'], content: '靠河而建的石板旧镇，南面是渡口。', enabled: true, constant: true},
          {uid: 2, comment: '河岸旅店', keys: ['旅店'], content: '二层木楼，一楼卖茶，二楼留宿。', enabled: true, constant: false},
          {uid: 3, comment: '废弃草稿', keys: ['草稿'], content: '不启用的条目。', enabled: false, constant: false},
        ],
      },
    },
  };
  const stJsonPath = path.join(cwd, 'st-card.json');
  await fs.writeFile(stJsonPath, JSON.stringify(stCard, null, 2));

  const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const stPngPath = path.join(cwd, 'st-card.png');
  await fs.writeFile(stPngPath, embedCardInPng(cover, stCard));

  const extraLorePath = path.join(cwd, 'extra-lore.json');
  await fs.writeFile(extraLorePath, JSON.stringify({
    entries: {
      0: {uid: 10, comment: '渡口船夫', keys: ['渡口', '船夫'], content: '老船夫每日卯时开船，收两枚铜钱。', enabled: true},
    },
  }, null, 2));

  const arrayLorePath = path.join(cwd, 'array-lore.json');
  await fs.writeFile(arrayLorePath, JSON.stringify([
    {uid: 20, comment: '镇上集市', keys: ['集市'], content: '每逢初一十五在河堤开市。', enabled: true},
  ], null, 2));

  // 1. 不传 --out 探测普通 ST JSON 与 PNG 卡及根数组独立世界书
  for (const cardPath of [stJsonPath, stPngPath]) {
    const res = await command(cwd, 'inspect', cardPath);
    assert.equal(res.ok, true);
    assert.equal(res.kind, 'sillytavern');
    assert.equal(res.source, cardPath);
    assert.equal(res.features.hasHtmlUi, true);
    assert.equal(res.features.hasMvu, true);
    assert.equal(res.counts.greetings, 2);
    assert.equal(res.counts.lorebook_total, 3);
    assert.equal(res.counts.lorebook_enabled, 2);
    assert.match(res.cardCore, /青石镇旅店/u);
    assert.match(res.greetings, /雨点敲着木窗/u);
    assert.equal(res.lorebookIndex.length, 3);
    assert.equal(res.lorebookPreview.length, 2);
    assert.equal(res.truncated, false);
    assert.match(res.hint, /sandbox-init/u);
    assert.match(res.hint, /ygg-migrate/u);
    assert.doesNotMatch(res.hint, /已落档|第 \d+ 楼|游玩|热生长|世界树·迁移/u);
  }

  const arrayLoreRes = await command(cwd, 'inspect', arrayLorePath);
  assert.equal(arrayLoreRes.ok, true);
  assert.equal(arrayLoreRes.kind, 'sillytavern');
  assert.equal(arrayLoreRes.counts.lorebook_total, 1);

  // 大世界书不传 --out 时按安全上限截断并提示 --out
  const bigLoreEntries = Array.from({length: 15}, (_, idx) => ({
    uid: idx + 1, comment: `条目${idx + 1}`, keys: [`键${idx + 1}`], content: `说明${idx + 1}。`, enabled: true,
  }));
  const bigCardPath = path.join(cwd, 'big-st.json');
  await fs.writeFile(bigCardPath, JSON.stringify({...stCard, data: {...stCard.data, character_book: {entries: bigLoreEntries}}}));
  const bigRes = await command(cwd, 'inspect', bigCardPath);
  assert.equal(bigRes.truncated, true);
  assert.equal(bigRes.lorebookPreview.length, 12);
  assert.match(bigRes.hint, /--out/u);

  // 2. 传 --lorebook + --out 完整拆包落盘，非空目录无 --force 拒绝，--force 覆写，重叠目录拒绝
  const outDir = path.join(cwd, 'st-unpacked');
  const dumped = await command(cwd, 'inspect', stPngPath, '--lorebook', extraLorePath, '--out', outDir);
  assert.equal(dumped.ok, true);
  assert.equal(dumped.kind, 'sillytavern');
  assert.equal(dumped.out, outDir);
  assert.equal(dumped.counts.lorebook_total, 4);
  assert.equal(dumped.counts.lorebook_enabled, 3);
  for (const file of [dumped.files.manifest, dumped.files.cardCore, dumped.files.greetings, dumped.files.lorebookIndex, dumped.files.lorebookDir]) {
    assert.equal(await exists(file), true, file);
  }

  const dupOut = await run(cwd, ['play', 'inspect', stPngPath, '--lorebook', extraLorePath, '--out', outDir]);
  assert.equal(dupOut.code, 2);
  assert.equal(JSON.parse(dupOut.stderr).stage, 'inspect');

  const forcedOut = await command(cwd, 'inspect', stPngPath, '--lorebook', extraLorePath, '--out', outDir, '--force');
  assert.equal(forcedOut.ok, true);
  assert.equal(forcedOut.out, outDir);

  const overlapOut = await run(cwd, ['play', 'inspect', stPngPath, '--out', cwd]);
  assert.equal(overlapOut.code, 2);
  assert.equal(JSON.parse(overlapOut.stderr).stage, 'inspect');

  // 3. 基于 inspect 结果提炼干净 spec.json -> sandbox-init -> stage -> commit --pending -> check 0 错误闭环
  const fastSpec = {
    标题: dumped.card.name,
    纪年: {前缀: '河历', 年位数: 4, 月数: 12, 每月天数: 30},
    开局时间: '河历0412年03月08日',
    世界概况: {背景概况: '青石镇是一座靠河的旧镇，南面是渡口。'},
    扮演准则: {基调与文风: '以现场感细节推进叙事。'},
    开场白: '雨点敲着木窗，林青把热茶推到旅人面前。',
    初始地点: [
      {id: '青石镇', 类型: '城镇', 概况: '靠河而建的石板旧镇，南面是渡口。'},
      {id: '河岸旅店', 上级: '青石镇', 类型: '场所', 概况: '二层木楼，一楼卖茶，二楼留宿。'},
    ],
    初始角色: [{
      id: '林青', 显示名: '林青', 初始所在: '河岸旅店',
      核心身份: ['旅店掌柜'], 行为准则: ['先给来客奉茶。', '记住熟客的来往船期。'],
    }],
    玩家: {模式: '自建', 档案: {姓名: '过客'}},
    初始场景: {地标: '河岸旅店', 场景: '一楼窗边', 在场: ['林青']},
  };
  await fs.writeFile(path.join(cwd, 'fast-spec.json'), JSON.stringify(fastSpec, null, 2));
  const fastInit = await command(cwd, 'sandbox-init', 'st-fast', '--spec', 'fast-spec.json');
  assert.equal(fastInit.ok, true);
  const fastCtx = await command(cwd, 'context', 'st-fast', '--input', '我喝口茶打听卯时的船。', '--json');
  assert.match(fastCtx.rendered, /河岸旅店/u);

  await fs.writeFile(path.join(cwd, 'fast-narration.txt'), '林青抬眼看了看窗外雨势，说卯时渡口的老船夫照常开船。');
  const fastStaged = await command(cwd, 'stage', 'st-fast', '--narration-file', 'fast-narration.txt', '--input', '我喝口茶打听卯时的船。');
  await command(cwd, 'keep-prompt', 'st-fast', '--pending', '--out', fastStaged.promptFile);
  await fs.writeFile(fastStaged.keepFile, JSON.stringify(keep({
    地点: {地标: '河岸旅店', 场景: '一楼窗边'},
    在场: ['林青'],
    世界扩展: extension({新增地点: [{id: '南渡口', 上级: '青石镇', 类型: '场所', 概况: '每日卯时有渡船离岸。'}]}),
  })));
  const fastCommit = await command(cwd, 'commit', 'st-fast', '--pending', '--keep-file', fastStaged.keepFile);
  assert.equal(fastCommit.ok, true);
  assert.equal(fastCommit.floor, 1);
  assert.equal(fastCommit.pendingCleared, true);
  const fastCheck = await command(cwd, 'check', 'st-fast');
  assert.equal(fastCheck.summary.错误, 0);

  // 4. 损坏 PNG、非法 JSON、不存在路径与非世界书目录均返回退出码 2 + stage: inspect
  const badPng = path.join(cwd, 'broken.png');
  await fs.writeFile(badPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]));
  const badJson = path.join(cwd, 'broken.json');
  await fs.writeFile(badJson, '{invalid json');
  const emptyDir = path.join(cwd, 'empty-dir');
  await fs.mkdir(emptyDir);
  for (const target of [badPng, badJson, path.join(cwd, 'missing.png'), emptyDir]) {
    const res = await run(cwd, ['play', 'inspect', target]);
    assert.equal(res.code, 2, target);
    const body = JSON.parse(res.stderr);
    assert.equal(body.ok, false, target);
    assert.equal(body.stage, 'inspect', target);
    assert.ok(body.errors.length > 0, target);
  }
});

test('cli/ygg.mjs 符号链接直接入口执行 --version 与 play --help 且模块导入零副作用', async t => {
  const cwd = await temporary(t);
  const cliEntry = path.join(repo, 'cli', 'ygg.mjs');
  const symlinkPath = path.join(cwd, 'ygg-symlink');
  await fs.symlink(cliEntry, symlinkPath);

  const versionRes = await execFileAsync(process.execPath, [symlinkPath, '--version'], {cwd});
  assert.equal(versionRes.stderr, '');
  assert.match(versionRes.stdout, /^yggdrasill \d+\.\d+\.\d+/u);

  const helpRes = await execFileAsync(process.execPath, [symlinkPath, 'play', '--help'], {cwd});
  assert.equal(helpRes.stderr, '');
  assert.ok(helpRes.stdout.length > 0);
  for (const snippet of ['ygg play inspect', 'ygg play stage', 'ygg play cast', 'ygg play config', 'ygg play sandbox-init', 'ygg play card-init', 'ygg play export']) {
    assert.ok(helpRes.stdout.includes(snippet), `play --help 缺少：${snippet}`);
  }

  const importProbe = await execFileAsync(
    process.execPath,
    ['--input-type=module', '-e', `import {runCli} from ${JSON.stringify(pathToFileURL(cliEntry).href)}; if (typeof runCli !== 'function') process.exit(1);`, '--', '--version'],
    {cwd},
  );
  assert.equal(importProbe.stdout, '');
  assert.equal(importProbe.stderr, '');
});

test('resolveLocationChain 与 formatPlayReceipt 纯函数覆盖单级、三级嵌套、防环、回退与去重', () => {
  const catalog = {
    entries: {
      地点: [
        {id: '阿斯拉王国', 上级: null},
        {id: '菲托亚领', 上级: '阿斯拉王国'},
        {id: '布耶纳村', 上级: '菲托亚领'},
        {id: '自环地标', 上级: '自环地标'},
        {id: '环甲', 上级: '环乙'},
        {id: '环乙', 上级: '环甲'},
      ],
    },
  };

  assert.deepEqual(play.resolveLocationChain(catalog, '阿斯拉王国'), ['阿斯拉王国']);
  assert.deepEqual(play.resolveLocationChain(catalog, '布耶纳村'), ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.deepEqual(play.resolveLocationChain(catalog, '自环地标'), ['自环地标']);
  assert.deepEqual(play.resolveLocationChain(catalog, '环甲'), ['环乙', '环甲']);
  assert.deepEqual(play.resolveLocationChain(catalog, '未收录地标'), ['未收录地标']);
  assert.deepEqual(play.resolveLocationChain(null, '布耶纳村'), ['布耶纳村']);
  assert.deepEqual(play.resolveLocationChain(catalog, ''), []);
  assert.deepEqual(play.resolveLocationChain(catalog, '   '), []);
  assert.deepEqual(play.resolveLocationChain(catalog, null), []);

  assert.equal(
    play.formatPlayReceipt({
      floor: 3,
      time: '甲龙历407年04月03日',
      locationChain: ['阿斯拉王国', '菲托亚领', '布耶纳村'],
      scene: '格雷拉特家客厅',
    }),
    '（已保存 · 第 3 轮 · 甲龙历407年04月03日 · 阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅）',
  );
  assert.equal(
    play.formatPlayReceipt({
      floor: 3,
      time: '甲龙历407年04月03日',
      locationChain: ['阿斯拉王国', '菲托亚领', '布耶纳村'],
      scene: '布耶纳村',
    }),
    '（已保存 · 第 3 轮 · 甲龙历407年04月03日 · 阿斯拉王国·菲托亚领·布耶纳村）',
  );
  assert.equal(
    play.formatPlayReceipt({
      floor: 3,
      time: '甲龙历407年04月03日',
      locationChain: ['阿斯拉王国', '菲托亚领', '布耶纳村'],
      scene: '',
    }),
    '（已保存 · 第 3 轮 · 甲龙历407年04月03日 · 阿斯拉王国·菲托亚领·布耶纳村）',
  );
  assert.equal(
    play.formatPlayReceipt({
      floor: 3,
      time: '甲龙历407年04月03日',
      locationChain: [],
      scene: '',
    }),
    '（已保存 · 第 3 轮 · 甲龙历407年04月03日）',
  );

  // summarizePlayState 保持 2 参数向后兼容
  const mockSession = {saveId: 'compat', title: '兼容', mode: 'sandbox', living: true, currentFloor: 3};
  const mockState = {
    世界: {当前时间: '甲龙历407年04月03日', 当前地点: {地标: '布耶纳村', 场景: '格雷拉特家客厅'}},
    角色: {},
    开局: {角色组: {}, 玩家: {模式: '自建', 档案: {}}},
    事件: {},
    动态伏笔: [],
  };
  const compatSummary = play.summarizePlayState(mockSession, mockState);
  assert.deepEqual(compatSummary.当前地点链, ['布耶纳村']);
  assert.equal(compatSummary.落档回执, '（已保存 · 第 3 轮 · 甲龙历407年04月03日 · 布耶纳村 · 格雷拉特家客厅）');
  const fullSummary = play.summarizePlayState(mockSession, mockState, catalog);
  assert.deepEqual(fullSummary.当前地点链, ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.equal(fullSummary.落档回执, '（已保存 · 第 3 轮 · 甲龙历407年04月03日 · 阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅）');
});

test('沙盒热生长三级嵌套地点目录提升后 commit --pending 与 status 均返回完整当前地点链与落档回执', async t => {
  const cwd = await temporary(t);
  const spec = {
    标题: '菲托亚纪行',
    纪年: {前缀: '甲龙历', 年位数: 3, 月数: 12, 每月天数: 30},
    开局时间: '甲龙历407年04月01日',
    开场白: '晨风拂过菲托亚领的石板路。',
    初始地点: [
      {id: '阿斯拉王国', 类型: '区域', 概况: '大陆西部的辽阔王国。'},
      {id: '菲托亚领', 上级: '阿斯拉王国', 类型: '区域', 概况: '王国东北方的边境领地。'},
    ],
    初始场景: {地标: '菲托亚领', 场景: '菲托亚领'},
    玩家: {模式: '自建', 档案: {姓名: '旅人'}},
  };
  await fs.writeFile(path.join(cwd, 'nested-spec.json'), JSON.stringify(spec, null, 2));

  const init = await command(cwd, 'sandbox-init', 'nested', '--spec', 'nested-spec.json');
  assert.equal(init.ok, true);
  assert.deepEqual(init.当前地点链, ['阿斯拉王国', '菲托亚领']);
  assert.equal(init.落档回执, '（已保存 · 第 0 轮 · 甲龙历407年04月01日 · 阿斯拉王国·菲托亚领）');

  // 第 1 轮：热生长同轮新增三级子地点 布耶纳村（触发 菲托亚领.txt 提升为目录）并切换至 格雷拉特家客厅
  await fs.writeFile(path.join(cwd, 'turn1.txt'), '马车在两天后驶入布耶纳村，众人在格雷拉特家客厅落座。');
  const staged1 = await command(cwd, 'stage', 'nested', '--narration-file', 'turn1.txt', '--input', '前往布耶纳村。');
  await command(cwd, 'keep-prompt', 'nested', '--pending', '--out', staged1.promptFile);
  await fs.writeFile(staged1.keepFile, JSON.stringify(keep({
    时间: {方式: '写日期', 日期: '甲龙历407年04月03日', 事件ID: ''},
    地点: {地标: '布耶纳村', 场景: '格雷拉特家客厅'},
    世界扩展: extension({
      新增地点: [{id: '布耶纳村', 上级: '菲托亚领', 类型: '城镇', 概况: '菲托亚领下辖的乡间村落。'}],
    }),
  })));
  const commit1 = await command(cwd, 'commit', 'nested', '--pending', '--keep-file', staged1.keepFile);
  assert.equal(commit1.ok, true);
  assert.equal(commit1.floor, 1);
  assert.deepEqual(commit1.当前地点链, ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.equal(commit1.落档回执, '（已保存 · 第 1 轮 · 甲龙历407-04-03 · 阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅）');

  const wbDir = path.join(cwd, 'saves', 'nested', 'worldbook');
  assert.equal(await exists(path.join(wbDir, 'locations/阿斯拉王国/菲托亚领/菲托亚领.txt')), true);
  assert.equal(await exists(path.join(wbDir, 'locations/阿斯拉王国/菲托亚领/布耶纳村.txt')), true);

  const status1 = await command(cwd, 'status', 'nested');
  assert.deepEqual(status1.当前地点链, ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.equal(status1.落档回执, '（已保存 · 第 1 轮 · 甲龙历407-04-03 · 阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅）');

  // list 保持轻量免编译，返回单级地标与回执
  const list1 = await command(cwd, 'list');
  assert.deepEqual(list1[0].当前地点链, ['布耶纳村']);
  assert.equal(list1[0].落档回执, '（已保存 · 第 1 轮 · 甲龙历407-04-03 · 布耶纳村 · 格雷拉特家客厅）');

  // 第 2 轮：场景与地标同名时自动去重
  await fs.writeFile(path.join(cwd, 'turn2.txt'), '众人走出屋子，在村中主街漫步。');
  const staged2 = await command(cwd, 'stage', 'nested', '--narration-file', 'turn2.txt');
  await fs.writeFile(staged2.keepFile, JSON.stringify(keep({
    地点: {地标: '布耶纳村', 场景: '布耶纳村'},
    世界扩展: extension(),
  })));
  const commit2 = await command(cwd, 'commit', 'nested', '--pending', '--keep-file', staged2.keepFile);
  assert.equal(commit2.ok, true);
  assert.equal(commit2.floor, 2);
  assert.deepEqual(commit2.当前地点链, ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.equal(commit2.落档回执, '（已保存 · 第 2 轮 · 甲龙历407-04-03 · 阿斯拉王国·菲托亚领·布耶纳村）');

  const status2 = await command(cwd, 'status', 'nested');
  assert.deepEqual(status2.当前地点链, ['阿斯拉王国', '菲托亚领', '布耶纳村']);
  assert.equal(status2.落档回执, '（已保存 · 第 2 轮 · 甲龙历407-04-03 · 阿斯拉王国·菲托亚领·布耶纳村）');

  // status 遇损坏或缺失 worldbookDir 时优雅回退单级地标且不中断
  const sessionFile = path.join(cwd, 'saves', 'nested', 'session.json');
  const savedSession = await readJSON(sessionFile);
  await fs.writeFile(sessionFile, JSON.stringify({...savedSession, worldbookDir: path.join(cwd, 'missing-worldbook')}, null, 2));
  const degradedStatus = await command(cwd, 'status', 'nested');
  assert.deepEqual(degradedStatus.当前地点链, ['布耶纳村']);
  assert.equal(degradedStatus.落档回执, '（已保存 · 第 2 轮 · 甲龙历407-04-03 · 布耶纳村）');
});

test('ygg play cast 既有世界书（雾港）零剧透动态角色面板、动态演化、排序与别名筛选', async t => {
  const cwd = await temporary(t);
  const fogCopy = path.join(cwd, 'fog-cast-src');
  await fs.cp(fixture, fogCopy, {recursive: true});
  const playerSpec = {
    模式: '自建',
    档案: {姓名: '小满', 出生年: '潮历051年'},
    自定义技能: [{名称: '听潮辨雾', 说明: '借浪声回响判断近岸暗礁方位。', 限制: '仅在风势不大时有效。'}],
  };
  const init = await command(cwd, 'card-init', 'fog-cast', '--source', fogCopy, '--living',
    '--player-spec', JSON.stringify(playerSpec));
  assert.equal(init.ok, true);
  const saveDir = path.dirname(init.worldbookDir);
  const beforeCast = await tree(saveDir);

  // 1. 第 0 楼：玩家置顶、其余在场按码点排序（灯塔学徒 < 秦守）；未出场角色 白棠 与未启用 周岚 0 出现
  const cast0 = await command(cwd, 'cast', 'fog-cast', '--json');
  assert.equal(cast0.ok, true);
  assert.equal(cast0.saveId, 'fog-cast');
  assert.equal(cast0.title, '雾港');
  assert.equal(cast0.floor, 0);
  assert.equal(cast0.当前时间, '潮历071年04月01日');
  assert.deepEqual(cast0.当前地点, {地标: '灯塔', 场景: '值守室'});
  assert.deepEqual(cast0.当前地点链, ['北湾', '雾港', '灯塔']);
  assert.equal(cast0.落档回执, '（已保存 · 第 0 轮 · 潮历071年04月01日 · 北湾·雾港·灯塔 · 值守室）');
  assert.doesNotMatch(cast0.落档回执, /已落档|第 \d+ 楼/u);
  assert.equal(cast0.presentCount, 3);
  assert.equal(cast0.knownCount, 3);
  assert.deepEqual(cast0.roles.map(item => item.id), ['玩家', '灯塔学徒', '秦守']);

  const [self0, apprentice0, qin0] = cast0.roles;
  assert.equal(self0.displayName, '小满');
  assert.equal(self0.isPlayer, true);
  assert.equal(self0.present, true);
  assert.equal(self0.alive, '存续');
  assert.equal(self0.profileId, null);
  assert.equal(self0.age, 20);
  assert.equal(self0.location, '灯塔');
  assert.deepEqual(self0.locationChain, ['北湾', '雾港', '灯塔']);
  assert.equal(self0.scene, '值守室');
  assert.deepEqual(self0.customSkills, playerSpec.自定义技能);

  assert.equal(apprentice0.displayName, '林澜');
  assert.equal(apprentice0.isPlayer, false);
  assert.equal(apprentice0.present, true);
  assert.equal(apprentice0.profileId, '林澜·学徒期');
  assert.equal(apprentice0.age, 13);
  assert.deepEqual(apprentice0.locationChain, ['北湾', '雾港', '灯塔']);

  assert.equal(qin0.displayName, '秦守');
  assert.equal(qin0.profileId, '秦守·守塔期');
  assert.equal(qin0.age, 62);
  assert.equal(qin0.abilities.技艺.灯语, '名匠');
  assert.equal(qin0.abilities.技艺.修船, '匠人');
  assert.equal(qin0.abilities.名望, '匠人');
  assert.ok(qin0.availableSkills.includes('灯语·短讯'));
  assert.ok(qin0.availableSkills.includes('修船·补帆'));
  assert.deepEqual(qin0.equipment['工具·铜扳手'], {状态: '完好', 位置: '随身工具袋'});
  assert.deepEqual(qin0.customSkills, []);

  // 人类可读输出包含全部关键动态块，且绝不含未出场角色
  const text0Res = await run(cwd, ['play', 'cast', 'fog-cast']);
  assert.equal(text0Res.code, 0, text0Res.stderr);
  assert.equal(text0Res.stderr, '');
  assert.match(text0Res.stdout, /^# 雾港 · 第 0 轮 · 潮历071年04月01日 · 北湾·雾港·灯塔 · 值守室 · 在场 3 \/ 已出场 3/u);
  assert.doesNotMatch(text0Res.stdout, /已落档|第 \d+ 楼|游玩|热生长|世界树·迁移/u);
  assert.match(text0Res.stdout, /### 小满 \[玩家\] \[在场\]/u);
  assert.match(text0Res.stdout, /### 林澜（灯塔学徒） \[在场\]/u);
  assert.match(text0Res.stdout, /### 秦守 \[在场\]/u);
  assert.match(text0Res.stdout, /工具·铜扳手（完好，随身工具袋）/u);
  assert.match(text0Res.stdout, /听潮辨雾/u);
  assert.doesNotMatch(text0Res.stdout, /白棠|棠小姐|周岚|周书记|林汐/u);

  // 2. 零剧透铁律：点名未出场角色/别名/未启用角色/未选中版本/不存在角色，统一返回退出码 2 + stage: cast 且零泄露
  for (const query of ['白棠', '棠小姐', '白棠·船长', '周岚', '周书记', '林汐', '阿汐', '不存在的旅人']) {
    const blocked = await run(cwd, ['play', 'cast', 'fog-cast', '--role', query, '--json']);
    assert.equal(blocked.code, 2, query);
    assert.equal(blocked.stdout, '', query);
    const body = JSON.parse(blocked.stderr);
    assert.deepEqual(body, {ok: false, stage: 'cast', errors: [`未找到已出场角色：${query}`]});
    assert.doesNotMatch(blocked.stderr, /少女期|商会|港务|上城|守塔期/u);
  }

  // 3. --role 支持按 ID、显示名与已出场角色别名精确筛选
  for (const [query, expectedId] of [
    ['玩家', '玩家'], ['小满', '玩家'],
    ['灯塔学徒', '灯塔学徒'], ['林澜', '灯塔学徒'], ['学徒', '灯塔学徒'], ['阿澜', '灯塔学徒'],
    ['秦守', '秦守'], ['秦伯', '秦守'], ['老守', '秦守'],
  ]) {
    const picked = await command(cwd, 'cast', 'fog-cast', '--role', query, '--json');
    assert.equal(picked.presentCount, 3);
    assert.equal(picked.knownCount, 3);
    assert.deepEqual(picked.roles.map(item => item.id), [expectedId], query);
  }

  // cast 为纯只读操作，存档目录逐字节未变
  assert.deepEqual(await tree(saveDir), beforeCast);

  // 4. 第 1 楼动态变化：时间推进 1 年、换四级地标 商会馆、白棠出场、秦守离场留守灯塔、新增能力/装备/好感/关系/体貌变化
  await fs.writeFile(path.join(cwd, 'fog-narration.txt'), '次年二月，小满与林澜前往上城商会馆拜访白棠，秦守留在灯塔看守。');
  await fs.writeFile(path.join(cwd, 'fog-input.txt'), '去商会馆找白棠核对灯油账目。');
  const fogTurn1 = keep({
    时间: {方式: '写日期', 日期: '潮历072年02月01日', 事件ID: ''},
    地点: {地标: '商会馆', 场景: '二楼账房'},
    在场: ['灯塔学徒', '白棠'],
    新情况: [{
      事件ID: '商会馆初会',
      摘要: '学徒在商会馆结识白棠，获赠防风灯并在途中擦伤左颊。',
      实际参与者: ['灯塔学徒', '白棠'],
      结束事件串: '',
      关键词: ['商会馆', '白棠'],
      变化: [
        {路径: '角色.灯塔学徒.技艺.灯语', 操作: '设定', 值: '学徒'},
        {路径: '角色.灯塔学徒.装备.灯具·风暴灯', 操作: '新增', 值: '完好/随身'},
        {路径: '角色.灯塔学徒.关系.白棠', 操作: '设定', 值: '相识'},
        {路径: '角色.灯塔学徒.好感度.白棠', 操作: '增加', 值: '25'},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '左颊贴着一道海风擦伤的布条'},
        {路径: '角色.白棠.关系.灯塔学徒', 操作: '设定', 值: '友好'},
      ],
    }],
    世界扩展: extension(),
  });
  await fs.writeFile(path.join(cwd, 'fog-keep.json'), JSON.stringify(fogTurn1));
  const committed = await command(cwd, 'commit', 'fog-cast',
    '--narration-file', 'fog-narration.txt', '--input-file', 'fog-input.txt', '--keep-file', 'fog-keep.json');
  assert.equal(committed.ok, true);
  assert.equal(committed.floor, 1);

  const cast1 = await command(cwd, 'cast', 'fog-cast', '--json');
  assert.equal(cast1.presentCount, 3);
  assert.equal(cast1.knownCount, 4);
  // 排序：玩家 -> 在场（灯塔学徒 < 白棠） -> 已出场但不在场（秦守）
  assert.deepEqual(cast1.roles.map(item => item.id), ['玩家', '灯塔学徒', '白棠', '秦守']);
  assert.deepEqual(cast1.当前地点链, ['北湾', '雾港', '上城', '商会馆']);

  const [self1, apprentice1, bai1, qin1] = cast1.roles;
  assert.equal(self1.age, 21);
  assert.deepEqual(self1.locationChain, ['北湾', '雾港', '上城', '商会馆']);
  assert.equal(self1.scene, '二楼账房');
  assert.deepEqual(apprentice1.appearanceChanges, ['左颊贴着一道海风擦伤的布条']);
  assert.equal(apprentice1.abilities.技艺.灯语, '学徒');
  assert.ok(apprentice1.availableSkills.includes('灯语·短讯'));
  assert.deepEqual(apprentice1.equipment['灯具·风暴灯'], {状态: '完好', 位置: '随身'});
  assert.equal(apprentice1.variables.关系.白棠, '相识');
  assert.equal(apprentice1.variables.好感度.白棠, 25);

  assert.equal(apprentice1.age, 14);
  assert.equal(bai1.displayName, '白棠');
  assert.equal(bai1.present, true);
  assert.equal(bai1.profileId, '白棠·商会期');
  assert.equal(bai1.age, null);
  assert.equal(bai1.variables.关系.灯塔学徒, '友好');

  assert.equal(qin1.present, false);
  assert.equal(qin1.age, 63);
  assert.equal(qin1.location, '灯塔');
  assert.deepEqual(qin1.locationChain, ['北湾', '雾港', '灯塔']);
  assert.equal(qin1.scene, null);

  // 已出场的 白棠 现在可按别名 棠小姐 精确查到
  const baiByAlias = await command(cwd, 'cast', 'fog-cast', '--role', '棠小姐', '--json');
  assert.deepEqual(baiByAlias.roles.map(item => item.id), ['白棠']);

  // --present 仅含玩家与当前在场角色，但 presentCount/knownCount 保持本局全量统计
  const presentOnly = await command(cwd, 'cast', 'fog-cast', '--present', '--json');
  assert.equal(presentOnly.presentCount, 3);
  assert.equal(presentOnly.knownCount, 4);
  assert.deepEqual(presentOnly.roles.map(item => item.id), ['玩家', '灯塔学徒', '白棠']);

  // --present 与离场角色组合返回退出码 2 + stage: cast
  const offstagePresent = await run(cwd, ['play', 'cast', 'fog-cast', '--present', '--role', '秦守', '--json']);
  assert.equal(offstagePresent.code, 2);
  assert.deepEqual(JSON.parse(offstagePresent.stderr), {ok: false, stage: 'cast', errors: ['未找到已出场角色：秦守']});

  // 人类可读输出完整呈现动态演化与离场角色标签
  const text1Res = await run(cwd, ['play', 'cast', 'fog-cast']);
  assert.equal(text1Res.code, 0, text1Res.stderr);
  assert.match(text1Res.stdout, /北湾·雾港·上城·商会馆 · 二楼账房 · 在场 3 \/ 已出场 4/u);
  assert.match(text1Res.stdout, /左颊贴着一道海风擦伤的布条/u);
  assert.match(text1Res.stdout, /灯具·风暴灯（完好，随身）/u);
  assert.match(text1Res.stdout, /好感度：[^\n]*白棠：25/u);
  assert.match(text1Res.stdout, /关系：[^\n]*白棠：相识/u);
  assert.match(text1Res.stdout, /### 秦守 \[已出场\]/u);
  assert.match(text1Res.stdout, /所在：北湾·雾港·灯塔\n/u);

  // 5. 扮演模式（--roleplay 灯塔学徒）玩家置顶且保留预设档案与年龄
  await command(cwd, 'card-init', 'fog-rp', '--source', fogCopy, '--roleplay', '灯塔学徒');
  const rpCast = await command(cwd, 'cast', 'fog-rp', '--json');
  assert.equal(rpCast.presentCount, 2);
  assert.equal(rpCast.knownCount, 2);
  assert.deepEqual(rpCast.roles.map(item => item.id), ['灯塔学徒', '秦守']);
  assert.equal(rpCast.roles[0].isPlayer, true);
  assert.equal(rpCast.roles[0].displayName, '林澜');
  assert.equal(rpCast.roles[0].profileId, '林澜·学徒期');
  assert.equal(rpCast.roles[0].age, 13);
});

test('ygg play cast 沙盒热生长、存亡状态标签与 pending 期间只读不阻塞', async t => {
  const cwd = await temporary(t);
  const spec = {
    标题: '菲托亚沙盒',
    纪年: {前缀: '甲龙历', 年位数: 3, 月数: 12, 每月天数: 30},
    开局时间: '甲龙历407年04月01日',
    开场白: '晨风拂过菲托亚领。',
    初始地点: [
      {id: '阿斯拉王国', 类型: '区域', 概况: '辽阔王国。'},
      {id: '菲托亚领', 上级: '阿斯拉王国', 类型: '区域', 概况: '东北边境领地。'},
    ],
    初始角色: [
      {id: '鲁迪'},
      {id: '保罗', 显示名: '格雷拉特·保罗', 别名: ['保罗大人'], 核心身份: ['村口骑士']},
      {id: '潜伏者', 显示名: '幕后黑影', 别名: ['黑影'], 核心身份: ['尚未登场的旅人']},
    ],
    初始场景: {地标: '菲托亚领', 场景: '领主大道', 在场: ['保罗']},
    玩家: {模式: '扮演', 扮演角色组: '鲁迪'},
  };
  await fs.writeFile(path.join(cwd, 'sandbox-cast.json'), JSON.stringify(spec, null, 2));
  const init = await command(cwd, 'sandbox-init', 'sb-cast', '--spec', 'sandbox-cast.json');
  assert.equal(init.ok, true);

  // 未出场初始角色 潜伏者 绝不出现在默认 cast 中
  const cast0 = await command(cwd, 'cast', 'sb-cast', '--json');
  assert.equal(cast0.presentCount, 2);
  assert.equal(cast0.knownCount, 2);
  assert.deepEqual(cast0.roles.map(item => item.id), ['鲁迪', '保罗']);

  const hidden = await run(cwd, ['play', 'cast', 'sb-cast', '--role', '幕后黑影']);
  assert.equal(hidden.code, 2);
  assert.deepEqual(JSON.parse(hidden.stderr), {ok: false, stage: 'cast', errors: ['未找到已出场角色：幕后黑影']});

  // 热生长新增三级子地点、装备与动态变化（含退场/已故状态标签）
  await fs.writeFile(path.join(cwd, 'sb-turn1.txt'), '二人进入布耶纳村，保罗交出旧木剑后悄然退场。');
  const sbKeep = keep({
    时间: {方式: '写日期', 日期: '甲龙历407年04月03日', 事件ID: ''},
    地点: {地标: '布耶纳村', 场景: '格雷拉特家客厅'},
    在场: [],
    新情况: [{
      事件ID: '赠剑退场',
      摘要: '保罗赠出旧木剑并永久退场。',
      实际参与者: ['鲁迪', '保罗'],
      结束事件串: '',
      关键词: ['旧木剑'],
      变化: [
        {路径: '角色.鲁迪.装备.旧木剑', 操作: '新增', 值: '完好/腰间'},
        {路径: '角色.鲁迪.关系.保罗', 操作: '设定', 值: '信任'},
        {路径: '角色.鲁迪.身份', 操作: '新增', 值: '布耶纳村少年'},
        {路径: '角色.保罗.存亡', 操作: '设定', 值: '退场'},
      ],
    }],
    世界扩展: extension({
      新增地点: [{id: '布耶纳村', 上级: '菲托亚领', 类型: '城镇', 概况: '宁静村落。'}],
      新增装备: [{id: '旧木剑', 类型: '武器', 说明: '打磨顺手的练功木剑。', 唯一: true}],
    }),
  });
  await fs.writeFile(path.join(cwd, 'sb-keep.json'), JSON.stringify(sbKeep));
  await command(cwd, 'commit', 'sb-cast', '--narration-file', 'sb-turn1.txt', '--keep-file', 'sb-keep.json');

  // 存在未结算 pending 时，cast 仍可正常只读查询且不修改任何文件
  await fs.writeFile(path.join(cwd, 'sb-draft.txt'), '傍晚时分，鲁迪在客厅擦拭木剑。');
  await command(cwd, 'stage', 'sb-cast', '--narration-file', 'sb-draft.txt', '--input', '练剑片刻。');
  const saveDir = path.dirname(init.worldbookDir);
  const tmpDir = path.join(path.dirname(saveDir), '.tmp', 'sb-cast');
  const saveBefore = await tree(saveDir);
  const tmpBefore = await tree(tmpDir);

  const castPendingJson = await command(cwd, 'cast', 'sb-cast', '--json');
  assert.equal(castPendingJson.ok, true);
  assert.equal(castPendingJson.floor, 1);
  assert.equal(castPendingJson.pending.pendingFloor, 2);
  assert.equal(castPendingJson.pending.stale, false);
  assert.equal(castPendingJson.presentCount, 1);
  assert.equal(castPendingJson.knownCount, 2);
  assert.deepEqual(castPendingJson.roles.map(item => item.id), ['鲁迪', '保罗']);
  assert.equal(castPendingJson.roles[0].equipment.旧木剑.位置, '腰间');
  assert.deepEqual(castPendingJson.roles[0].variables.身份, ['布耶纳村少年']);
  assert.equal(castPendingJson.roles[1].displayName, '格雷拉特·保罗');
  assert.equal(castPendingJson.roles[1].alive, '退场');
  assert.equal(castPendingJson.roles[1].present, false);

  const castPendingText = await run(cwd, ['play', 'cast', 'sb-cast']);
  assert.equal(castPendingText.code, 0, castPendingText.stderr);
  assert.equal(castPendingText.stderr, '');
  assert.match(castPendingText.stdout, /阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅 · 在场 1 \/ 已出场 2/u);
  assert.match(castPendingText.stdout, /### 格雷拉特·保罗（保罗） \[已出场\] \[退场\]/u);
  assert.match(castPendingText.stdout, /旧木剑（完好，腰间）/u);
  assert.match(castPendingText.stdout, /存在未结算暂存轮次第 2 轮/u);
  assert.doesNotMatch(castPendingText.stdout, /已落档|第 \d+ 楼|游玩|热生长|世界树·迁移/u);

  assert.deepEqual(await tree(saveDir), saveBefore);
  assert.deepEqual(await tree(tmpDir), tmpBefore);
});

test('游玩偏好纯函数：normalizePlayPreferences、updatePlayPreferences 与 formatPlayPreferencesBlock', () => {
  // 默认常量深度冻结，规范化返回全新可变副本
  assert.equal(Object.isFrozen(play.DEFAULT_PLAY_PREFERENCES), true);
  assert.equal(Object.isFrozen(play.DEFAULT_PLAY_PREFERENCES.style), true);
  assert.equal(Object.isFrozen(play.DEFAULT_PLAY_PREFERENCES.narratorPersona), true);

  const defNull = play.normalizePlayPreferences(null);
  const defUndef = play.normalizePlayPreferences(undefined);
  assert.deepEqual(defNull, {
    textNorms: 'inherit',
    textNormsCustom: '',
    turnOptions: true,
    turnOptionsMode: 'text',
    style: {mode: 'inherit', preset: '', custom: '', pov: '', length: ''},
    narratorPersona: {enabled: false, preset: '', name: '', role: '', traits: '', voice: ''},
  });
  assert.deepEqual(defUndef, defNull);
  defNull.style.preset = '改动副本';
  assert.equal(play.DEFAULT_PLAY_PREFERENCES.style.preset, '');
  assert.equal(play.DEFAULT_PLAY_PREFERENCES.turnOptionsMode, 'text');

  // 旧存档缺失 turnOptionsMode 时平滑回退 'text'；大小写与首尾空白规范为小写
  const legacyNoMode = play.normalizePlayPreferences({turnOptions: true, style: {preset: '古风古典'}});
  assert.equal(legacyNoMode.turnOptionsMode, 'text');
  assert.equal(play.normalizePlayPreferences({turnOptionsMode: '  NATIVE  '}).turnOptionsMode, 'native');
  assert.equal(play.normalizePlayPreferences({turnOptionsMode: 'TEXT'}).turnOptionsMode, 'text');

  // style 简写字符串、空白裁剪与旁白隐式/显式开关
  const shorthand = play.normalizePlayPreferences({
    turnOptions: false,
    turnOptionsMode: 'Native',
    style: '  冷峻简练  ',
    narratorPersona: {name: ' 阿鸦 ', voice: ' 淡漠 '},
  });
  assert.equal(shorthand.turnOptions, false);
  assert.equal(shorthand.turnOptionsMode, 'native');
  assert.deepEqual(shorthand.style, {mode: 'custom', preset: '', custom: '冷峻简练', pov: '', length: ''});
  assert.deepEqual(shorthand.narratorPersona, {enabled: true, preset: '', name: '阿鸦', role: '', traits: '', voice: '淡漠'});

  const explicitOff = play.normalizePlayPreferences({
    narratorPersona: {enabled: false, name: '阿鸦', role: '守夜鸦'},
  });
  assert.equal(explicitOff.narratorPersona.enabled, false);
  assert.equal(explicitOff.narratorPersona.name, '阿鸦');
  assert.equal(explicitOff.narratorPersona.role, '守夜鸦');

  // 非法输入均抛出 stage: preferences 错误
  for (const invalid of [
    '字符串',
    [],
    {unknownKey: 1},
    {turnOptions: 'on'},
    {turnOptionsMode: ''},
    {turnOptionsMode: '   '},
    {turnOptionsMode: 'popup'},
    {turnOptionsMode: null},
    {turnOptionsMode: 123},
    {turnOptionsMode: true},
    {style: 123},
    {style: null},
    {style: {extra: 'x'}},
    {style: {pov: 2}},
    {narratorPersona: '阿鸦'},
    {narratorPersona: {unknown: 'x'}},
    {narratorPersona: {enabled: 'true'}},
    {narratorPersona: {name: 42}},
  ]) {
    assert.throws(
      () => play.normalizePlayPreferences(invalid),
      err => err?.stage === 'preferences' && Array.isArray(err.errors) && err.errors.length > 0,
      JSON.stringify(invalid),
    );
  }

  // updatePlayPreferences 局部合并、清空、重置与非法补丁拦截
  const baseSession = {saveId: 'pref', currentFloor: 0, updatedAt: iso};
  const step1 = success(play.updatePlayPreferences(baseSession, {
    turnOptions: false,
    style: {preset: '古风古典', pov: '第三人称'},
    narratorPersona: {name: '阿鸦', role: '屋檐听书人'},
  }, {nowIso: iso}));
  assert.equal(step1.preferences.turnOptions, false);
  assert.equal(step1.preferences.turnOptionsMode, 'text');
  assert.deepEqual(step1.preferences.style, {mode: 'custom', preset: '古风古典', custom: '', pov: '第三人称', length: ''});
  assert.deepEqual(step1.preferences.narratorPersona, {enabled: true, preset: '', name: '阿鸦', role: '屋檐听书人', traits: '', voice: ''});

  // 局部仅更新 turnOptionsMode，不强制改动 turnOptions / style / narratorPersona
  const modeOnly = success(play.updatePlayPreferences(step1.session, {turnOptionsMode: 'NATIVE'}, {nowIso: iso}));
  assert.equal(modeOnly.preferences.turnOptions, false);
  assert.equal(modeOnly.preferences.turnOptionsMode, 'native');
  assert.deepEqual(modeOnly.preferences.style, step1.preferences.style);
  assert.deepEqual(modeOnly.preferences.narratorPersona, step1.preferences.narratorPersona);

  // 浅合并保留未提及子键；显式关闭旁白保留人设字段
  const step2 = success(play.updatePlayPreferences(step1.session, {
    style: {length: '精炼约 600 字'},
    narratorPersona: {enabled: false},
  }, {nowIso: iso}));
  assert.deepEqual(step2.preferences.style, {mode: 'custom', preset: '古风古典', custom: '', pov: '第三人称', length: '精炼约 600 字'});
  assert.deepEqual(step2.preferences.narratorPersona, {enabled: false, preset: '', name: '阿鸦', role: '屋檐听书人', traits: '', voice: ''});

  // null 与 clearStyle / clearNarrator 分别重置对应块
  const clearedNull = success(play.updatePlayPreferences(step2.session, {style: null, narratorPersona: null}, {nowIso: iso}));
  assert.deepEqual(clearedNull.preferences.style, play.DEFAULT_PLAY_PREFERENCES.style);
  assert.deepEqual(clearedNull.preferences.narratorPersona, play.DEFAULT_PLAY_PREFERENCES.narratorPersona);

  const clearedFlags = success(play.updatePlayPreferences(step1.session, {clearStyle: true, clearNarrator: true}, {nowIso: iso}));
  assert.deepEqual(clearedFlags.preferences.style, play.DEFAULT_PLAY_PREFERENCES.style);
  assert.deepEqual(clearedFlags.preferences.narratorPersona, play.DEFAULT_PLAY_PREFERENCES.narratorPersona);

  for (const badPatch of [
    null,
    {badKey: true},
    {clearStyle: true, style: {preset: '轻小说'}},
    {clearNarrator: true, narratorPersona: {name: '阿鸦'}},
    {turnOptions: 1},
    {turnOptionsMode: 'dialog'},
    {turnOptionsMode: null},
    {turnOptionsMode: 0},
  ]) {
    const failed = play.updatePlayPreferences(step1.session, badPatch);
    assert.equal(failed.ok, false);
    assert.equal(failed.stage, 'preferences');
  }

  // formatPlayPreferencesBlock 三态渲染校验（开启+text、开启+native、关闭）
  const defaultBlock = play.formatPlayPreferencesBlock(null);
  assert.match(defaultBlock, /## 扮演叙事与本局偏好/u);
  assert.match(defaultBlock, /当下欲求、对玩家的实时判断、当下身心状态/u);
  assert.match(defaultBlock, /沿用本卡既有文风与自然节奏/u);
  assert.ok(defaultBlock.includes(
    '- 结尾行动选项：已开启（文字形式：纯净正文发完后在场外分隔线后附 2–4 条编号行动参考并立刻结束本轮，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。',
  ));
  assert.match(defaultBlock, /旁白角色：未启用/u);

  const nativeBlock = play.formatPlayPreferencesBlock({turnOptions: true, turnOptionsMode: 'native'});
  assert.ok(nativeBlock.includes(
    '- 结尾行动选项：已开启（宿主原生提问控件：纯净正文发完后调用宿主原生提问交互控件给出 2–4 个行动参考，无原生控件时降级为场外文字编号，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。',
  ));

  const customBlock = play.formatPlayPreferencesBlock({
    turnOptions: false,
    turnOptionsMode: 'native',
    style: {preset: '克制悬疑', custom: '短句留白', pov: '第二人称', length: '约 900 字'},
    narratorPersona: {enabled: true, name: '阿鸦', role: '守夜讲述者', traits: '冷眼旁观但护短', voice: '简练带点冷幽默'},
  });
  assert.match(customBlock, /预设：克制悬疑；要求：短句留白；人称：第二人称；篇幅：约 900 字/u);
  assert.ok(customBlock.includes('- 结尾行动选项：已关闭（输出纯净正文后直接结束本轮，正文、NPC 与旁白均不以提问或列选项代偿）。'));
  assert.match(customBlock, /称呼：阿鸦；身份：守夜讲述者；性格立场：冷眼旁观但护短；口吻：简练带点冷幽默/u);
  assert.match(customBlock, /世界内人物无法感知旁白角色，旁白角色不干预世界物理事实/u);
  assert.match(customBlock, /严守防剧透/u);

  // buildLivingExtensionRules 正面角色提炼指引
  const decl = {libraries: {}, roleClasses: {角色包: ['自由登场'], 分类: ['人物']}};
  assert.match(play.buildLivingExtensionRules(decl), /新增角色：只填正文已明确显现的标识、称谓、外貌、出身与核心身份/u);
});

test('sandbox-init / card-init 偏好优先级、零污染世界书、ygg play config 与 pending 兼容', async t => {
  const cwd = await temporary(t);

  // 1. sandbox-init：spec.游玩偏好 与 --prefs 覆写优先级，且零写入 世界书/
  const specWithPrefs = {
    ...opening,
    游玩偏好: {
      turnOptions: false,
      turnOptionsMode: 'native',
      style: {preset: '古风古典', pov: '第三人称'},
      narratorPersona: {name: '旧书吏', role: '编年讲述者'},
    },
  };
  await fs.writeFile(path.join(cwd, 'spec-prefs.json'), JSON.stringify(specWithPrefs, null, 2));
  const initFromSpec = await command(cwd, 'sandbox-init', 'pref-spec', '--spec', 'spec-prefs.json');
  assert.equal(initFromSpec.ok, true);
  assert.equal(initFromSpec.preferences.turnOptions, false);
  assert.equal(initFromSpec.preferences.turnOptionsMode, 'native');
  assert.equal(initFromSpec.preferences.style.preset, '古风古典');
  assert.equal(initFromSpec.preferences.style.pov, '第三人称');
  assert.equal(initFromSpec.preferences.narratorPersona.enabled, true);
  assert.equal(initFromSpec.preferences.narratorPersona.name, '旧书吏');

  // --prefs 覆写 spec.游玩偏好，保留未覆盖项
  const prefsOverrideFile = path.join(cwd, 'override-prefs.json');
  await fs.writeFile(prefsOverrideFile, JSON.stringify({
    turnOptions: true,
    turnOptionsMode: 'text',
    style: {length: '约 800 字'},
  }));
  const initOverridden = await command(cwd, 'sandbox-init', 'pref-over', '--spec', 'spec-prefs.json', '--prefs', prefsOverrideFile);
  assert.equal(initOverridden.preferences.turnOptions, true);
  assert.equal(initOverridden.preferences.turnOptionsMode, 'text');
  assert.deepEqual(initOverridden.preferences.style, {mode: 'custom', preset: '古风古典', custom: '', pov: '第三人称', length: '约 800 字'});
  assert.equal(initOverridden.preferences.narratorPersona.name, '旧书吏');

  // 确认 世界书/ 中无任何偏好文件或内容污染
  const wbEntries = await tree(initOverridden.worldbookDir);
  assert.equal(wbEntries.some(([rel]) => /偏好|pref/iu.test(rel)), false);
  for (const [rel] of wbEntries) {
    if (rel.endsWith('/')) continue;
    const text = await fs.readFile(path.join(initOverridden.worldbookDir, rel), 'utf8');
    assert.doesNotMatch(text, /turnOptions|turnOptionsMode|narratorPersona|旧书吏/u, rel);
  }

  // spec.扮演偏好 为首选键，旧 spec.游玩偏好 继续兼容；两者同现时以 扮演偏好 优先
  await fs.writeFile(path.join(cwd, 'spec-new-prefs.json'), JSON.stringify(
    {...opening, 扮演偏好: {turnOptions: false, turnOptionsMode: 'native'}}, null, 2));
  const initNewKey = await command(cwd, 'sandbox-init', 'pref-new', '--spec', 'spec-new-prefs.json');
  assert.equal(initNewKey.preferences.turnOptions, false);
  assert.equal(initNewKey.preferences.turnOptionsMode, 'native');

  await fs.writeFile(path.join(cwd, 'spec-both-prefs.json'), JSON.stringify(
    {...opening, 扮演偏好: {turnOptions: true}, 游玩偏好: {turnOptions: false, turnOptionsMode: 'native'}}, null, 2));
  const initBothKeys = await command(cwd, 'sandbox-init', 'pref-both', '--spec', 'spec-both-prefs.json');
  assert.equal(initBothKeys.preferences.turnOptions, true);
  assert.equal(initBothKeys.preferences.turnOptionsMode, 'text');

  // 非法 spec.游玩偏好 / spec.扮演偏好 均返回 stage: spec；非法 --prefs 返回 stage: preferences
  await fs.writeFile(path.join(cwd, 'bad-spec-prefs.json'), JSON.stringify({...opening, 游玩偏好: {turnOptions: 'nope'}}));
  const badSpecRes = await run(cwd, ['play', 'sandbox-init', 'bad-spec', '--spec', 'bad-spec-prefs.json']);
  assert.equal(badSpecRes.code, 2);
  assert.equal(JSON.parse(badSpecRes.stderr).stage, 'spec');
  await fs.writeFile(path.join(cwd, 'bad-new-spec-prefs.json'), JSON.stringify({...opening, 扮演偏好: {narratorPersona: 'nope'}}));
  const badNewSpecRes = await run(cwd, ['play', 'sandbox-init', 'bad-new-spec', '--spec', 'bad-new-spec-prefs.json']);
  assert.equal(badNewSpecRes.code, 2);
  assert.equal(JSON.parse(badNewSpecRes.stderr).stage, 'spec');
  assert.match(JSON.parse(badNewSpecRes.stderr).errors.join('；'), /扮演偏好 narratorPersona 须为对象/u);

  const badCliPrefs = await run(cwd, ['play', 'sandbox-init', 'bad-cli', '--spec', 'spec-prefs.json', '--prefs', '{bad']);
  assert.equal(badCliPrefs.code, 2);
  assert.equal(JSON.parse(badCliPrefs.stderr).stage, 'preferences');

  // 2. card-init --prefs（只读世界树卡）同样写入 session.json 且零改动源世界书
  const fogCopy = path.join(cwd, 'fog-pref');
  await fs.cp(fixture, fogCopy, {recursive: true});
  const fogBefore = await tree(fogCopy);
  const cardInit = await command(cwd, 'card-init', 'fog-card-pref', '--source', fogCopy,
    '--prefs', JSON.stringify({turnOptions: false, turnOptionsMode: 'native', style: {preset: '冷峻简练', pov: '第一人称'}}));
  assert.equal(cardInit.preferences.turnOptions, false);
  assert.equal(cardInit.preferences.turnOptionsMode, 'native');
  assert.equal(cardInit.preferences.style.preset, '冷峻简练');
  assert.equal(cardInit.preferences.style.pov, '第一人称');
  assert.deepEqual(await tree(fogCopy), fogBefore);

  const badCardPrefs = await run(cwd, ['play', 'card-init', 'fog-bad-pref', '--source', fogCopy, '--prefs', JSON.stringify({unknown: 1})]);
  assert.equal(badCardPrefs.code, 2);
  assert.equal(JSON.parse(badCardPrefs.stderr).stage, 'preferences');

  // 3. ygg play config 只读查看、局部修改、清空、冲突报错与 pending 期间不阻塞
  const readOnly = await command(cwd, 'config', 'fog-card-pref');
  assert.equal(readOnly.ok, true);
  assert.equal(readOnly.updated, false);
  assert.equal(readOnly.preferences.turnOptionsMode, 'native');
  assert.equal(readOnly.preferences.style.preset, '冷峻简练');

  const upd1 = await command(cwd, 'config', 'fog-card-pref',
    '--options', 'on', '--options-mode', 'TEXT', '--style', '对话紧凑少铺垫', '--length', '约 1000 字',
    '--narrator-name', '阿鸦', '--narrator-role', '港口渡鸦', '--narrator-traits', '毒舌但守规矩', '--narrator-voice', '干脆利落');
  assert.equal(upd1.updated, true);
  assert.equal(upd1.preferences.turnOptions, true);
  assert.equal(upd1.preferences.turnOptionsMode, 'text');
  assert.deepEqual(upd1.preferences.style, {mode: 'custom', preset: '冷峻简练', custom: '对话紧凑少铺垫', pov: '第一人称', length: '约 1000 字'});
  assert.deepEqual(upd1.preferences.narratorPersona, {
    enabled: true, preset: '', name: '阿鸦', role: '港口渡鸦', traits: '毒舌但守规矩', voice: '干脆利落',
  });

  // 单独切换 --options-mode 不影响其余偏好字段
  const modeNative = await command(cwd, 'config', 'fog-card-pref', '--options-mode', 'Native');
  assert.equal(modeNative.updated, true);
  assert.equal(modeNative.preferences.turnOptions, true);
  assert.equal(modeNative.preferences.turnOptionsMode, 'native');
  assert.deepEqual(modeNative.preferences.style, upd1.preferences.style);

  // 显式关闭旁白保留已有字段；再次开启直接恢复
  const offNarrator = await command(cwd, 'config', 'fog-card-pref', '--narrator', 'off');
  assert.equal(offNarrator.preferences.narratorPersona.enabled, false);
  assert.equal(offNarrator.preferences.narratorPersona.name, '阿鸦');
  const onNarrator = await command(cwd, 'config', 'fog-card-pref', '--narrator', 'ON');
  assert.equal(onNarrator.preferences.narratorPersona.enabled, true);
  assert.equal(onNarrator.preferences.narratorPersona.name, '阿鸦');

  // --prefs 为底，显式单字段覆写其上（含 --options-mode 覆写 --prefs.turnOptionsMode）
  const mixed = await command(cwd, 'config', 'fog-card-pref',
    '--prefs', JSON.stringify({turnOptions: false, turnOptionsMode: 'native', style: {preset: '电影感慢节奏', pov: '第二人称'}}),
    '--options-mode', 'text',
    '--pov', '第三人称');
  assert.equal(mixed.preferences.turnOptions, false);
  assert.equal(mixed.preferences.turnOptionsMode, 'text');
  assert.equal(mixed.preferences.style.preset, '电影感慢节奏');
  assert.equal(mixed.preferences.style.pov, '第三人称');

  // 清空文风与重置旁白
  const cleared = await command(cwd, 'config', 'fog-card-pref', '--clear-style', '--clear-narrator');
  assert.deepEqual(cleared.preferences.style, play.DEFAULT_PLAY_PREFERENCES.style);
  assert.deepEqual(cleared.preferences.narratorPersona, play.DEFAULT_PLAY_PREFERENCES.narratorPersona);

  // 非法值与冲突参数均返回退出码 2 + stage: preferences
  const badConfigs = [
    ['config', 'fog-card-pref', '--options', 'maybe'],
    ['config', 'fog-card-pref', '--options-mode', 'popup'],
    ['config', 'fog-card-pref', '--options-mode', 'on'],
    ['config', 'fog-card-pref', '--narrator', 'yes'],
    ['config', 'fog-card-pref', '--clear-style', '--style', '简练'],
    ['config', 'fog-card-pref', '--clear-style', '--pov', '第一人称'],
    ['config', 'fog-card-pref', '--clear-narrator', '--narrator', 'on'],
    ['config', 'fog-card-pref', '--clear-narrator', '--narrator-name', '阿鸦'],
    ['config', 'fog-card-pref', '--clear-style', '--prefs', JSON.stringify({style: {preset: '古风'}})],
    ['config', 'fog-card-pref', '--clear-narrator', '--prefs', JSON.stringify({narratorPersona: {name: '阿鸦'}})],
    ['config', 'fog-card-pref', '--prefs', '{broken'],
    ['config', 'fog-card-pref', '--prefs', JSON.stringify({unknownField: true})],
    ['config', 'fog-card-pref', '--prefs', JSON.stringify({turnOptionsMode: 'modal'})],
  ];
  for (const args of badConfigs) {
    const res = await run(cwd, ['play', ...args]);
    assert.equal(res.code, 2, args.join(' '));
    assert.equal(JSON.parse(res.stderr).stage, 'preferences', args.join(' '));
  }

  // 4. 存在未结算 pending 时 config 仍可正常更新，且仅改 session.json，不破坏 state/chat/floors/.tmp
  await fs.writeFile(path.join(cwd, 'draft.txt'), '海雾笼罩灯塔石阶。');
  await command(cwd, 'stage', 'pref-over', '--narration-file', 'draft.txt', '--input', '推开灯塔铁门。');
  const saveDir = path.dirname(initOverridden.worldbookDir);
  const tmpDir = path.join(path.dirname(saveDir), '.tmp', 'pref-over');
  const nonSessionBefore = (await tree(saveDir)).filter(([rel]) => rel !== 'session.json');
  const tmpBefore = await tree(tmpDir);

  const cfgDuringPending = await command(cwd, 'config', 'pref-over', '--options', 'off', '--style-preset', '轻小说对话感');
  assert.equal(cfgDuringPending.ok, true);
  assert.equal(cfgDuringPending.updated, true);
  assert.equal(cfgDuringPending.preferences.turnOptions, false);
  assert.equal(cfgDuringPending.preferences.style.preset, '轻小说对话感');
  assert.deepEqual((await tree(saveDir)).filter(([rel]) => rel !== 'session.json'), nonSessionBefore);
  assert.deepEqual(await tree(tmpDir), tmpBefore);

  // 清理 pending 后检查 context 与 keep-prompt 透传、跨 commit / undo 保留、以及旧存档兼容
  await command(cwd, 'stage', 'pref-over', '--clear');

  const ctxJson = await command(cwd, 'context', 'pref-over', '--input', '环顾四周。', '--json');
  assert.equal(ctxJson.preferences.turnOptions, false);
  assert.equal(ctxJson.preferences.style.preset, '轻小说对话感');
  assert.equal(ctxJson.preferences.narratorPersona.name, '旧书吏');
  assert.match(ctxJson.rendered, /## 扮演叙事与本局偏好/u);
  assert.match(ctxJson.rendered, /预设：轻小说对话感/u);
  assert.match(ctxJson.rendered, /结尾行动选项：已关闭/u);
  assert.match(ctxJson.rendered, /称呼：旧书吏；身份：编年讲述者/u);

  // keep-prompt：开启旁白角色时注入旁白角色隔离块
  const kpEnabled = await command(cwd, 'keep-prompt', 'pref-over', '--narration-file', 'draft.txt');
  assert.match(kpEnabled.system, /## 旁白角色隔离/u);
  assert.match(kpEnabled.system, /旧书吏（身份：编年讲述者）/u);
  assert.match(kpEnabled.system, /严禁将该旁白角色作为新增角色建档/u);

  // 开启未命名旁白角色时称“未命名旁白角色”
  await command(cwd, 'config', 'pref-over', '--clear-narrator');
  await command(cwd, 'config', 'pref-over', '--narrator', 'on', '--narrator-voice', '低沉缓慢');
  const kpUnnamed = await command(cwd, 'keep-prompt', 'pref-over', '--narration-file', 'draft.txt');
  assert.match(kpUnnamed.system, /未命名旁白角色/u);

  // 关闭旁白角色时不注入隔离块
  await command(cwd, 'config', 'pref-over', '--narrator', 'off');
  const kpDisabled = await command(cwd, 'keep-prompt', 'pref-over', '--narration-file', 'draft.txt');
  assert.doesNotMatch(kpDisabled.system, /## 旁白角色隔离/u);

  // 跨 commit 与 undo 保留偏好不丢失、不回退
  await command(cwd, 'config', 'pref-over', '--narrator-name', '阿鸦', '--style', '克制白描');
  await fs.writeFile(path.join(cwd, 'keep-pref.json'), JSON.stringify(keep({世界扩展: extension()})));
  const committed = await command(cwd, 'commit', 'pref-over', '--narration-file', 'draft.txt', '--keep-file', 'keep-pref.json');
  assert.equal(committed.floor, 1);
  assert.equal(committed.preferences.narratorPersona.name, '阿鸦');
  assert.equal(committed.preferences.style.custom, '克制白描');

  const undone = await command(cwd, 'undo', 'pref-over', '--to', '0');
  assert.equal(undone.floor, 0);
  assert.equal(undone.preferences.narratorPersona.name, '阿鸦');
  assert.equal(undone.preferences.style.custom, '克制白描');

  // 只读世界树卡 context 同样稳定注入偏好块，覆盖 text / native 两态且不改动仓库 templates/扮演准则.txt
  await command(cwd, 'config', 'fog-card-pref', '--options', 'on', '--options-mode', 'native');
  const cardStatusNative = await command(cwd, 'status', 'fog-card-pref');
  assert.equal(cardStatusNative.preferences.turnOptions, true);
  assert.equal(cardStatusNative.preferences.turnOptionsMode, 'native');
  const cardCtxNative = await command(cwd, 'context', 'fog-card-pref', '--json');
  assert.equal(cardCtxNative.preferences.turnOptionsMode, 'native');
  assert.match(cardCtxNative.rendered, /## 扮演叙事与本局偏好/u);
  assert.match(cardCtxNative.rendered, /当下欲求、对玩家的实时判断、当下身心状态/u);
  assert.match(cardCtxNative.rendered, /沿用本卡既有文风与自然节奏/u);
  assert.match(cardCtxNative.rendered, /宿主原生提问控件：纯净正文发完后调用宿主原生提问交互控件给出 2–4 个行动参考/u);

  await command(cwd, 'config', 'fog-card-pref', '--options-mode', 'text');
  const cardCtxText = await command(cwd, 'context', 'fog-card-pref', '--json');
  assert.equal(cardCtxText.preferences.turnOptionsMode, 'text');
  assert.match(cardCtxText.rendered, /文字形式：纯净正文发完后在场外分隔线后附 2–4 条编号行动参考并立刻结束本轮/u);

  // 5. 旧存档兼容：先测试仅有旧版 preferences（缺失 turnOptionsMode）时平滑回退 'text'
  const sessionPath = path.join(saveDir, 'session.json');
  const partialLegacySession = await readJSON(sessionPath);
  delete partialLegacySession.preferences.turnOptionsMode;
  await fs.writeFile(sessionPath, JSON.stringify(partialLegacySession, null, 2));

  const partialStatus = await command(cwd, 'status', 'pref-over');
  assert.equal(partialStatus.preferences.turnOptionsMode, 'text');
  assert.equal(partialStatus.preferences.narratorPersona.name, '阿鸦');
  const partialConfig = await command(cwd, 'config', 'pref-over');
  assert.equal(partialConfig.updated, false);
  assert.equal(partialConfig.preferences.turnOptionsMode, 'text');
  assert.equal(partialConfig.preferences.style.custom, '克制白描');
  const partialCtx = await command(cwd, 'context', 'pref-over', '--json');
  assert.equal(partialCtx.preferences.turnOptionsMode, 'text');

  // 再测试手删整个 preferences 后，status/list/config/context/keep-prompt 平滑退回默认值
  const legacySession = await readJSON(sessionPath);
  delete legacySession.preferences;
  await fs.writeFile(sessionPath, JSON.stringify(legacySession, null, 2));

  const legacyStatus = await command(cwd, 'status', 'pref-over');
  assert.deepEqual(legacyStatus.preferences, play.DEFAULT_PLAY_PREFERENCES);
  const legacyList = await command(cwd, 'list');
  const legacyItem = legacyList.find(item => item.saveId === 'pref-over');
  assert.deepEqual(legacyItem.preferences, play.DEFAULT_PLAY_PREFERENCES);
  const legacyConfig = await command(cwd, 'config', 'pref-over');
  assert.equal(legacyConfig.updated, false);
  assert.deepEqual(legacyConfig.preferences, play.DEFAULT_PLAY_PREFERENCES);
  const legacyCtx = await command(cwd, 'context', 'pref-over', '--json');
  assert.deepEqual(legacyCtx.preferences, play.DEFAULT_PLAY_PREFERENCES);
  assert.match(legacyCtx.rendered, /结尾行动选项：已开启（文字形式/u);
  assert.match(legacyCtx.rendered, /旁白角色：未启用/u);
  const legacyKp = await command(cwd, 'keep-prompt', 'pref-over', '--narration-file', 'draft.txt');
  assert.doesNotMatch(legacyKp.system, /## 旁白角色隔离/u);
});

async function readWorldFilesMap(rootDir, prefix = '') {
  const out = {};
  for (const entry of await fs.readdir(path.join(rootDir, prefix), {withFileTypes: true})) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, await readWorldFilesMap(rootDir, rel));
    else if (entry.isFile()) out[rel] = await fs.readFile(path.join(rootDir, rel), 'utf8');
  }
  return out;
}

test('YG-PROTAG-ROLE-01：ygg check 覆盖 4 类非阻断创作防呆提示且示例与夹具零新增误报', async t => {
  const authoringRules = new Set([
    '扮演准则.疑似人设或开局',
    '条目.疑似写死持有者',
    '档案.核心身份越界',
    '档案.场外括注与开局补丁',
  ]);

  // 1. 《三国演义》与《雾港》零新增防呆提示
  for (const [label, wbPath, expectedTotalHints] of [
    ['三国演义', path.join(example, 'worldbook'), 54],
    ['雾港', path.join(fixture, '世界书'), 2],
  ]) {
    const res = await run(repo, ['check', wbPath, '--json']);
    assert.equal(res.code, 0, `${label}: ${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.errors.length, 0, label);
    assert.equal(parsed.hints.filter(h => authoringRules.has(h.规则)).length, 0, `${label} 不应触发防呆提示`);
    assert.equal(parsed.summary.提示, expectedTotalHints, label);
  }

  // 2. 在雾港副本中注入全部 4 类误写，断言非阻断且退出码为 0
  const cwd = await temporary(t);
  const wbCopy = path.join(cwd, '雾港', '世界书');
  await fs.cp(path.join(fixture, '世界书'), wbCopy, {recursive: true});

  await fs.writeFile(path.join(wbCopy, '扮演准则', '主角人设.txt'), '总则: 冷静谨慎。\n', 'utf8');
  await fs.writeFile(path.join(wbCopy, '扮演准则', '开篇.txt'), '开局第一幕画面: 雾气笼罩码头。\n', 'utf8');
  const declPath = path.join(wbCopy, '设定', '条目库.yaml');
  const declRaw = await fs.readFile(declPath, 'utf8');
  await fs.writeFile(
    declPath,
    declRaw.replace('    简介: {形态: 文本}\n', '    简介: {形态: 文本}\n    说明: {形态: 文本}\n'),
    'utf8',
  );
  await fs.writeFile(
    path.join(wbCopy, '装备', '灯具', '夜帷指环.txt'),
    '装备ID: 夜帷指环\n标签: 灯具\n装备等级: 熟手\n简介: 铜制指环。\n说明: 由白棠随身佩戴的夜色指环。\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(wbCopy, '装备', '灯具', '灯具.txt'),
    '概况: 白棠随身佩戴的灯具分类总说明。\n',
    'utf8',
  );
  const impPath = path.join(wbCopy, '角色', '白棠', '档案', '白棠·少女期', '角色印象.txt');
  const impRaw = await fs.readFile(impPath, 'utf8');
  await fs.writeFile(
    impPath,
    impRaw
      .replace('核心身份: [精于算账的商会继承人]', '核心身份: [神器级佩刀「霁空」持有者]')
      .replace(/表现禁区:\n/u, '表现禁区:\n  - 不在开局即主动揭露旧案\n'),
    'utf8',
  );
  const basicPath = path.join(wbCopy, '角色', '白棠', '档案', '白棠·少女期', '基本信息.txt');
  const basicRaw = await fs.readFile(basicPath, 'utf8');
  await fs.writeFile(
    basicPath,
    basicRaw
      .replace(/^姓名:.*$/mu, '姓名: 白棠（旧名阿棠）')
      .replace(/^出身:.*$/mu, '出身: 雾港商会旧宅（未揭露前不主动道破身份）。'),
    'utf8',
  );
  const raceBasicPath = path.join(wbCopy, '角色', '白棠', '档案', '白棠·商会期', '基本信息.txt');
  const raceBasicRaw = await fs.readFile(raceBasicPath, 'utf8');
  await fs.writeFile(
    raceBasicPath,
    raceBasicRaw.replace(/^种族:.*$/mu, '种族: 高阶影魔（异形种）'),
    'utf8',
  );
  const originBasicPath = path.join(wbCopy, '角色', '白棠', '档案', '白棠·航海期', '基本信息.txt');
  const originBasicRaw = await fs.readFile(originBasicPath, 'utf8');
  await fs.writeFile(
    originBasicPath,
    originBasicRaw.replace(/^出身:.*$/mu, '出身: 来历未明（过往起点留白）。'),
    'utf8',
  );

  const checkRes = await run(cwd, ['check', wbCopy, '--static-only', '--json']);
  assert.equal(checkRes.code, 0, checkRes.stdout + checkRes.stderr);
  const data = JSON.parse(checkRes.stdout);
  assert.equal(data.errors.length, 0, JSON.stringify(data.errors));
  assert.equal(data.summary.提示, data.hints.length);

  assert.ok(data.hints.some(h => h.规则 === '扮演准则.疑似人设或开局' && h.文件 === '扮演准则/主角人设.txt'));
  assert.ok(data.hints.some(h => h.规则 === '扮演准则.疑似人设或开局' && h.文件 === '扮演准则/开篇.txt'));
  assert.ok(data.hints.some(h => h.规则 === '条目.疑似写死持有者' && h.文件 === '装备/灯具/夜帷指环.txt'));
  assert.ok(!data.hints.some(h => h.规则 === '条目.疑似写死持有者' && h.文件 === '装备/灯具/灯具.txt'));
  assert.ok(data.hints.some(h => h.规则 === '档案.核心身份越界' && h.文件 === '角色/白棠/档案/白棠·少女期/角色印象.txt'));
  assert.ok(data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·少女期/基本信息.txt' && h.说明.includes('别名')));
  assert.ok(data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·少女期/基本信息.txt' && h.说明.includes('表现禁区')));
  assert.ok(!data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·少女期/基本信息.txt' && h.说明.includes('补充体貌')));
  assert.ok(data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·商会期/基本信息.txt' && h.说明.includes('补充体貌')));
  assert.ok(data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·航海期/基本信息.txt' && h.说明.includes('补充体貌')));
  assert.ok(data.hints.some(h => h.规则 === '档案.场外括注与开局补丁' && h.文件 === '角色/白棠/档案/白棠·少女期/角色印象.txt' && h.说明.includes('不在开局即')));
});

test('YG-PROTAG-ROLE-01：无卡面或无开场命令时按开局地点与主角初始所在自动落第 0 轮场景', async () => {
  const wbFiles = await readWorldFilesMap(path.join(fixture, '世界书'));
  const baseFiles = Object.fromEntries(Object.entries(wbFiles).map(([k, v]) => [`世界书/${k}`, v]));

  // 调整白棠与周岚初始所在到灯塔（秦守本身在灯塔且为 出场自动，白棠为 显式确认，周岚默认未启用）
  baseFiles['世界书/角色/白棠/角色组.yaml'] = baseFiles['世界书/角色/白棠/角色组.yaml']
    .replace('初始所在: 上城', '初始所在: 灯塔');
  baseFiles['世界书/角色/周岚/角色组.yaml'] = baseFiles['世界书/角色/周岚/角色组.yaml']
    .replace('初始所在: 雾港', '初始所在: 灯塔');

  // 场景 A：方案显式声明 开局地点: 灯塔
  const planFiles = {
    ...baseFiles,
    '世界书/历史/开局方案/码头少年.yaml': `${baseFiles['世界书/历史/开局方案/码头少年.yaml'].trimEnd()}\n开局地点: 灯塔\n`,
  };
  const resPlan = success(await play.initCardSession({
    files: planFiles,
    saveId: 'auto-loc-plan',
    sealOptions: {方案: '码头少年', 玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'}},
    nowIso: iso,
  }));
  assert.deepEqual(resPlan.state.世界.当前地点, {地标: '灯塔', 场景: '灯塔'});
  assert.equal(resPlan.state.角色.灯塔学徒?.已初始化, true);
  assert.notEqual(resPlan.state.角色.灯塔学徒?.在场, true);
  assert.equal(resPlan.state.角色.白棠?.已初始化, true);
  assert.equal(resPlan.state.角色.白棠?.在场, true);
  assert.equal(resPlan.state.角色.秦守?.在场, true);
  assert.notEqual(resPlan.state.角色.周岚?.在场, true);
  const sceneCmd = resPlan.floorRecord.commands.find(cmd => cmd.写场景);
  assert.ok(sceneCmd);
  assert.equal(Object.hasOwn(sceneCmd.写场景.在场 ?? {}, '灯塔学徒'), false);
  assert.equal(sceneCmd.写场景.在场?.白棠, true);
  assert.equal(sceneCmd.写场景.在场?.秦守, true);
  assert.ok(resPlan.floorRecord.commands.some(cmd => cmd.确认初始化?.角色组ID === '灯塔学徒'));
  assert.ok(resPlan.floorRecord.commands.some(cmd => cmd.确认初始化?.角色组ID === '白棠'));
  assert.ok(!resPlan.floorRecord.commands.some(cmd => cmd.确认初始化?.角色组ID === '秦守'));

  // 场景 B：方案未写 开局地点，回退到扮演角色组 初始所在（灯塔学徒 -> 码头区）
  const resFallback = success(await play.initCardSession({
    files: baseFiles,
    saveId: 'auto-loc-fallback',
    sealOptions: {方案: '码头少年', 玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'}},
    nowIso: iso,
  }));
  assert.deepEqual(resFallback.state.世界.当前地点, {地标: '码头区', 场景: '码头区'});
  assert.equal(resFallback.state.角色.灯塔学徒?.已初始化, true);
  assert.notEqual(resFallback.state.角色.白棠?.在场, true);
  assert.notEqual(resFallback.state.角色.秦守?.在场, true);
});

test('YG-PLAY-ROLLBACK-01：rollbackGrowth=false 与 undo --keep-growth 保留设定变更并保持角色启用与后续可撤回', async t => {
  // 1. 内核层：rollbackPlaySession({rollbackGrowth: false})
  const start = success(await play.initSandboxSession({...opening, saveId: 'keep-growth-mem'}, {nowIso: iso}));
  const turn1Keep = keep({
    地点: {地标: parent.id, 场景: '码头'},
    在场: [role.id],
    世界扩展: extension({新增地点: [parent], 新增角色: [role], 新增势力: [faction]}),
  });
  const turn1 = success(await play.commitPlayTurn({...start, narration: '初抵滨城。', input: '进城', keepJson: turn1Keep, nowIso: iso}));
  const turn2Keep = keep({
    地点: {地标: child.id, 场景: '石阶'},
    在场: [role.id],
    新情况: [structuredClone(event)],
    动态伏笔: [clue],
    世界扩展: extension({新增地点: [child], 新增装备: [{...gear}]}),
  });
  const turn2 = success(await play.commitPlayTurn({...turn1, narration: '登上旧塔。', input: '上塔', keepJson: turn2Keep, nowIso: iso}));

  const undoKeepMem = success(play.rollbackPlaySession({
    ...turn2,
    floors: [start.floorRecord, turn1.floorRecord, turn2.floorRecord],
    chatLines: [...start.chatLines, ...turn1.chatLines, ...turn2.chatLines],
    targetFloor: 0,
    rollbackGrowth: false,
    nowIso: iso,
  }));
  assert.equal(undoKeepMem.session.currentFloor, 0);
  assert.deepEqual(undoKeepMem.files, turn2.files);
  assert.deepEqual(undoKeepMem.fileOps.deleted, []);
  assert.deepEqual(undoKeepMem.fileOps.written, {});
  assert.deepEqual(undoKeepMem.fileOps.moved, []);
  assert.deepEqual(undoKeepMem.keptGrowth.addedRoles, [role.id]);
  assert.ok(undoKeepMem.keptGrowth.createdFiles.includes('世界书/地点/滨城/旧塔.txt'));
  assert.ok(undoKeepMem.keptGrowth.createdFiles.includes('世界书/装备/器物/铜铃.txt'));
  assert.deepEqual(undoKeepMem.keptGrowth.movedFiles, [{from: '世界书/地点/滨城.txt', to: '世界书/地点/滨城/滨城.txt'}]);
  assert.deepEqual(undoKeepMem.state.开局.角色组[role.id], {启用: true, 版本ID: role.id});
  assert.equal(undoKeepMem.state.事件.约定看塔, undefined);
  assert.equal(undoKeepMem.chatLines.length, start.chatLines.length);

  // 2. CLI 层：undo --to 1 --keep-growth 保留第 2 轮文件与角色启用，随后不带 --keep-growth 回退至第 0 轮可干净撤回
  const cwd = await temporary(t);
  const {worldbookDir} = await sandbox(cwd);
  const save = path.dirname(worldbookDir);
  const initial = await tree(save);
  await firstTurn(cwd);
  await playFiles(cwd, secondKeep());
  await command(cwd, 'commit', 'test', ...commitArgs);

  const keptUndo = await command(cwd, 'undo', 'test', '--to', '1', '--keep-growth');
  assert.equal(keptUndo.ok, true);
  assert.equal(keptUndo.floor, 1);
  assert.ok(keptUndo.keptGrowth.createdFiles.includes('worldbook/locations/滨城/旧塔.txt'));
  assert.ok(keptUndo.keptGrowth.createdFiles.includes('worldbook/equipment/器物/铜铃.txt'));
  assert.deepEqual(keptUndo.keptGrowth.movedFiles, [{from: 'worldbook/locations/滨城.txt', to: 'worldbook/locations/滨城/滨城.txt'}]);
  assert.equal(await exists(path.join(worldbookDir, 'locations/滨城/旧塔.txt')), true);
  assert.equal(await exists(path.join(worldbookDir, 'locations/滨城/滨城.txt')), true);
  assert.equal(await exists(path.join(worldbookDir, 'equipment/器物/铜铃.txt')), true);
  assert.equal(await exists(path.join(worldbookDir, 'characters/阿青/group.yaml')), true);
  assert.equal((await readJSON(path.join(save, 'state.json'))).事件.约定看塔, undefined);
  const floor1AfterKeep = await readJSON(path.join(save, 'floors/0001.json'));
  assert.ok(floor1AfterKeep.createdFiles.includes('worldbook/locations/滨城/滨城.txt'));
  assert.ok(floor1AfterKeep.createdFiles.includes('worldbook/locations/滨城/旧塔.txt'));
  assert.ok(floor1AfterKeep.createdFiles.includes('worldbook/equipment/器物/铜铃.txt'));
  assert.deepEqual(floor1AfterKeep.movedFiles, []);

  // 随后带设定撤回至第 0 轮，此前保留并归并的全部文件须被完整移除
  const fullUndo = await command(cwd, 'undo', 'test', '--to', '0');
  assert.equal(fullUndo.floor, 0);
  assert.deepEqual(
    (await tree(save)).filter(([key]) => key !== 'session.json'),
    initial.filter(([key]) => key !== 'session.json'),
  );
  assert.equal(await exists(path.join(worldbookDir, '地点/滨城/旧塔.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, '地点/滨城/滨城.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, '地点/滨城.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, '装备/器物/铜铃.txt')), false);
  assert.equal(await exists(path.join(worldbookDir, '角色/阿青/角色组.yaml')), false);
});
