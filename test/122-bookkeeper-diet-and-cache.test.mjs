import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {createBookkeeper, validateSchema} from '../adapter/bookkeeper.mjs';
import {buildLivingExtensionSchema, buildPlayBookkeeperPrompt, commitPlayTurn, initCardSession, initSandboxSession} from '../core/play.mjs';
import {WORLDBOOK_ROOT, checkPlayFiles, clearPlayCompileCache, compilePlayFiles} from '../core/play/helpers.mjs';
import {fillBookkeeperDefaults} from '../core/play/normalize.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {writableFields} from '../core/text.mjs';
import {parseYaml} from '../core/yaml.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const day = '纪元0001年01月01日';
const iso = '2026-12-12T00:00:00+08:00';
const narration = '清晨的风吹过街巷。行人渐多，有人打开铺门，远处传来车轮滚过石板的声音。';

function success(result) {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result;
}

async function sandbox(spec = {}, options = {}) {
  return success(await initSandboxSession({开局时间: day, ...spec}, {nowIso: iso, ...options}));
}

async function project(root) {
  const files = {};
  async function read(directory) {
    for (const entry of await fs.readdir(path.join(root, directory), {withFileTypes: true})) {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) await read(file);
      else files[file] = await fs.readFile(path.join(root, file), 'utf8');
    }
  }
  for (const entry of await fs.readdir(root, {withFileTypes: true})) {
    if (['世界书', 'worldbook', '外观', 'appearance'].includes(entry.name)) await read(entry.name);
    if (entry.name === '卡面.yaml' || entry.name === 'card.yaml') files[entry.name] = await fs.readFile(path.join(root, entry.name), 'utf8');
  }
  return files;
}

const sanguoFiles = await project(path.join(repo, 'examples/three-kingdoms'));
const promptFor = (base, extra = {}) => buildPlayBookkeeperPrompt({...base, narration, living: true, ...extra});
const commit = (base, keepJson, extra = {}) => commitPlayTurn({...base, narration, keepJson, nowIso: iso, ...extra});
const newSituation = /移交唯一自定义装备或物品给他人时/u;

test('空白沙盒与三国演义的记账请求按能力裁剪并达成体量阈值', async t => {
  const blank = await sandbox({初始角色: [{id: '林砚'}], 玩家: {模式: '扮演', 扮演角色组: '林砚'}});
  const prompt = await promptFor(blank);
  assert.match(prompt.system, /扮演角色组: 林砚/u);
  assert.deepEqual(prompt.knownRoles, ['林砚']);
  assert.equal(prompt.system.match(/林砚/gu)?.length, 1);
  assert.doesNotMatch(prompt.system, /预设事件|发生的事件|待登记事件|候选事件|将到的事件|窗口内暂不可确认事件|事件串|唯一装备|自定义装备/u);
  assert.deepEqual(prompt.schema.properties.时间.properties.方式.enum, ['不变', '写日期']);
  assert.equal('事件ID' in prompt.schema.properties.时间.properties, false);
  assert.equal('发生的事件' in prompt.schema.properties, false);
  assert.equal('结束事件串' in prompt.schema.properties.新情况.items.properties, false);
  assert.match(prompt.system, /装备路径可写世界书装备，装备的值写作“状态\/位置”/u);
  assert.match(prompt.promptGuide, /无变动的字段或空列表可省略，全无变化时可输出 \{\}/u);
  assert.doesNotMatch(prompt.promptGuide, /发生的事件|结束事件串|时间回溯/u);

  const sanguo = success(await initCardSession({files: sanguoFiles, living: true, nowIso: iso}));
  const large = await promptFor(sanguo, {narration: '刘备在榜前略站了一会儿，收回目光。市集里渐渐热闹起来，卖柴人挑着担子从身旁走过。'});
  for (const id of ['涿县', '刘备', '张飞']) {
    assert.match(large.system, new RegExp(id, 'u'));
    assert.equal(large.promptGuide.includes(id), false);
  }
  const blankStrict = prompt.system.length + JSON.stringify(prompt.schema).length;
  const blankCompact = prompt.system.length + prompt.promptGuide.length;
  const largeCompact = large.system.length + large.promptGuide.length;
  assert.ok(blankStrict <= 6279 * 0.60, `沙盒 system + schema: ${blankStrict}`);
  assert.ok(blankCompact <= 2800, `沙盒 system + promptGuide: ${blankCompact}`);
  assert.ok(largeCompact <= 11037 * 0.75, `三国演义 system + promptGuide: ${largeCompact}`);
  for (const [name, result] of [['沙盒', prompt], ['三国演义', large]]) {
    assert.ok(result.promptGuide.length <= 950, `${name} promptGuide: ${result.promptGuide.length}`);
    t.diagnostic(`${name} system=${result.system.length} schema=${JSON.stringify(result.schema).length} promptGuide=${result.promptGuide.length}`);
  }
});

test('非热生长紧凑记账仅列启用角色，在本局已列唯一扮演组时省略清单', async () => {
  const blank = await sandbox({初始角色: [{id: '守塔人'}, {id: '船夫'}, {id: '禁用角色'}]});
  const base = success(await initCardSession({
    files: blank.files, nowIso: iso,
    sealOptions: {开局时间: day, 角色组: {禁用角色: {启用: false}}},
  }));
  assert.equal(base.session.living, false);
  const prompt = await promptFor(base, {living: base.session.living});
  assert.deepEqual(prompt.knownRoles, ['守塔人', '禁用角色', '船夫']);
  assert.doesNotMatch(prompt.system, /守塔人|船夫|当前已登记角色组/u);
  assert.deepEqual(prompt.promptGuide.split('\n').filter(line => line.startsWith('可用角色组：')),
    ['可用角色组：守塔人、船夫']);
  assert.doesNotMatch(prompt.promptGuide, /禁用角色|与已登记角色组/u);

  const solo = await sandbox({初始角色: [{id: '林砚'}], 玩家: {模式: '扮演', 扮演角色组: '林砚'}});
  const soloPrompt = await promptFor(solo, {living: false});
  assert.match(soloPrompt.system, /扮演角色组: 林砚/u);
  assert.doesNotMatch(soloPrompt.promptGuide, /林砚|可用角色组|与已登记角色组/u);
});

test('自建玩家的旧扮演字段不影响角色组清单', async () => {
  const base = await sandbox({初始角色: [{id: '船夫'}]});
  assert.equal(base.state.开局.玩家.模式, '自建');
  base.state.开局.玩家.扮演角色组 = '船夫';
  const living = await promptFor(base);
  assert.doesNotMatch(living.system, /扮演角色组: 船夫/u);
  assert.match(living.system, /当前已登记角色组（严禁重复写入新增角色）：船夫/u);
  const fixed = await promptFor(base, {living: false});
  assert.match(fixed.promptGuide, /^可用角色组：船夫$/mu);
});

test('无预设事件 Schema 时直接填默认值可接收空或非空事件列表', async () => {
  const {schema: noEventsSchema} = await promptFor(await sandbox(), {living: false});
  assert.equal('发生的事件' in noEventsSchema.properties, false);
  for (const events of [[], [{事件ID: '报信', 分支ID: '发生'}]]) {
    const value = {发生的事件: structuredClone(events)};
    assert.doesNotThrow(() => fillBookkeeperDefaults(value, noEventsSchema));
    assert.deepEqual(value.发生的事件, events);
  }
});

test('已声明的预设事件、事件串和装备使用各自的规则、事实与字段', async () => {
  const files = await project(path.join(repo, 'test/fixtures/雾港'));
  const lamp = '世界书/装备/灯具/灯具·风暴灯.txt';
  files[lamp] += '\n唯一: true\n';
  const base = success(await initCardSession({files, nowIso: iso}));
  const {catalog, decl} = await compilePlayFiles(files);
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const request = state => keeper.request(state, {narration});
  const {prompts, schema} = request(base.state);
  const system = prompts[0].content;
  assert.match(system, /到事件开始[\s\S]*越过事件/u);
  assert.match(system, /进行中事件串:/u);
  assert.match(system, /世界书声明唯一（唯一: true）/u);
  assert.doesNotMatch(system, newSituation);
  assert.doesNotMatch(system, /待登记事件: \[\]/u);
  assert.ok(schema.value.properties.时间.properties.事件ID);
  assert.ok(schema.value.properties.发生的事件);
  assert.ok(schema.value.properties.新情况.items.properties.结束事件串);
  assert.notDeepEqual(validateSchema({}, schema.value), []);

  const custom = structuredClone(base.state);
  custom.开局.玩家.自定义装备 = [{名称: '铜怀表', 说明: '表盖有刻字。', 状态: '完好', 位置: '随身'}];
  const withCustom = request(custom).prompts[0].content;
  assert.match(withCustom, /装备路径可写世界书装备或本局已声明的自定义装备/u);
  assert.match(withCustom, /自定义装备:[\s\S]*铜怀表/u);
  assert.match(withCustom, newSituation);
  const fields = withCustom.split('## 可写字段\n')[1];
  assert.match(fields, /装备\.<装备ID>[^\n]+写作“状态\/位置”/u);
  assert.match(fields, /装备\.<自定义装备名称>[^\n]+写作“状态\/位置”/u);
  assert.doesNotMatch(fields, /\{状态:/u);
  assert.match(writableFields(decl), /装备\.<装备ID>[^\n]+值为 \{状态: .+, 位置: 文本\}/u);

  const blank = await sandbox();
  const blankCompiled = await compilePlayFiles(blank.files);
  const blankProtocol = createProtocol(blankCompiled);
  const blankKeeper = createBookkeeper({...blankCompiled, protocol: blankProtocol});
  const noEquipLibrary = structuredClone(blankCompiled.decl);
  delete noEquipLibrary.libraries.装备;
  const customOnly = createBookkeeper({protocol: blankProtocol, catalog: blankCompiled.catalog, decl: noEquipLibrary});
  const customOnlyState = structuredClone(blank.state);
  customOnlyState.开局.玩家.自定义装备 = custom.开局.玩家.自定义装备;
  const customOnlySystem = customOnly.request(customOnlyState, {narration}).prompts[0].content;
  assert.match(customOnlySystem, /装备路径可写本局已声明的自定义装备，装备的值写作“状态\/位置”/u);
  assert.doesNotMatch(customOnlySystem, /世界书装备|世界书声明唯一/u);
  const result = blankKeeper.toCommands(blank.state, {
    发生的事件: [{事件ID: '未登记', 分支ID: '发生'}],
    新情况: [{事件ID: '关门', 摘要: '店主关门。', 结束事件串: '未登记'}],
  });
  assert.equal(result.errors.length, 2);
  assert.deepEqual(result.commands, []);
});

test('初始角色保留 16 字段，单回合只暴露 8 字段并为深层档案填安全默认值', async () => {
  const initialRole = {
    id: '守塔人', 显示名: '阿岚', 别名: ['塔主'], 性别: '女', 种族: '人类', 出身: '出生于海边',
    体型或外貌: '身材高挑', 核心身份: ['守灯人'], 体貌特征: ['深褐色眼睛'], 穿着习惯: ['外出时披着旧斗篷'],
    初始所在: '海边', 行为准则: ['夜里不离灯塔', '先保护渔民'], 价值优先: ['灯塔', '船只'],
    自称与称呼: '自称守塔人', 通用反应: [{情境: '有人落水', 表现: '立刻抛出缆绳'}],
    表现禁区: ['不向外人交出钥匙'],
  };
  const base = await sandbox({
    初始地点: [{id: '海边', 类型: '区域', 概况: '潮起时海水没过石阶。'}],
    初始角色: [initialRole],
  });
  const {decl} = await compilePlayFiles(base.files);
  const roleSchema = initial => buildLivingExtensionSchema(decl, {initial}).properties.新增角色.items;
  assert.deepEqual(Object.keys(roleSchema(false).properties),
    ['id', '显示名', '别名', '性别', '种族', '出身', '体型或外貌', '核心身份']);
  assert.deepEqual(Object.keys(roleSchema(true).properties).sort(), Object.keys(initialRole).sort());
  assert.deepEqual(roleSchema(true).required, ['id']);
  assert.equal(parseYaml(base.files['世界书/角色/守塔人/角色组.yaml']).初始所在, '海边');
  assert.ok(parseYaml(base.files['世界书/角色/守塔人/档案/守塔人·初遇期/角色印象.txt']).行为准则.includes('夜里不离灯塔。'));

  const turn = success(await commit(base, {世界扩展: {新增角色: [{id: '船夫'}]}}));
  const profile = parseYaml(turn.files['世界书/角色/船夫/档案/船夫·初遇期/角色印象.txt']);
  assert.equal(profile.行为准则.length, 2);
  assert.equal(profile.通用反应.length, 2);
  assert.deepEqual((await checkPlayFiles(turn.files, true)).errors, []);
});

test('省略项按 Schema 补齐，显式坏类型和缺失的语义键报错', async () => {
  const base = await sandbox();
  for (const keepJson of [
    {},
    {新情况: [{事件ID: '偶遇', 摘要: '巷口相遇。'}]},
    {动态伏笔: [{操作: '新增', 伏笔ID: '约期', 内容: '三日后赴约。'}]},
    {世界扩展: {新增角色: [{id: '船夫'}]}},
  ]) {
    const result = success(await commit(base, JSON.stringify(keepJson)));
    assert.equal(result.session.currentFloor, 1);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.floorRecord.keepJson.时间, {方式: '不变', 日期: ''});
    assert.deepEqual(result.floorRecord.keepJson.地点, {地标: '', 场景: ''});
    assert.equal('世界扩展' in result.floorRecord.keepJson, '世界扩展' in keepJson);
  }

  for (const [keepJson, stage, error] of [
    [{时间: {}}, 'schema', /缺少必填字段：时间\.方式/u],
    [{时间: {方式: '越过事件'}}, 'schema', /不在允许值内：时间\.方式/u],
    [{新情况: [{事件ID: '缺摘要'}]}, 'schema', /缺少必填字段：新情况\[0\]\.摘要/u],
    [{在场: [123]}, 'schema', /须为文本：在场\[0\]/u],
    [{地点: {地标: null}}, 'schema', /须为文本：地点\.地标/u],
    [{动态伏笔: [{操作: '新增', 内容: '有内容。'}]}, 'schema', /必填字段.*伏笔ID/u],
    [{世界扩展: {新增地点: [{id: '缺类型'}]}}, 'extension-schema', /必填字段.*类型/u],
    [{世界扩展: {新增角色: null}}, 'extension-schema', /须为列表：新增角色/u],
  ]) {
    const result = await commit(base, keepJson);
    assert.equal(result.ok, false);
    assert.equal(result.stage, stage);
    assert.match(result.errors.join('；'), error);
  }
  const nonliving = {...base, session: {...base.session, living: false}};
  assert.equal((await commit(nonliving, {世界扩展: {}})).stage, 'extension-schema');
});

test('启用回溯时只补空字段，显式对象必须给出操作', async () => {
  const base = await sandbox({初始角色: [{id: '守塔人'}]}, {defaults: {'设定/时间回溯.yaml': [
    '启用: true', '存档点策略: 自由锚定', '回溯主体: 守塔人', '跨周目保留字段: [角色.<主体>.知识]',
  ].join('\n')}});
  const defaults = {操作: '无', 名称: '', 说明: '', 摘要: '', 主体: '', 保留变化: []};
  for (const keepJson of [{}, {时间回溯: {操作: '无'}}]) {
    const result = success(await commit(base, keepJson));
    assert.deepEqual(result.floorRecord.keepJson.时间回溯, defaults);
  }
  const checkpoint = success(await commit(base, {时间回溯: {操作: '设立存档点', 名称: '潮线'}}));
  assert.deepEqual(checkpoint.floorRecord.commands, [{设立存档点: {名称: '潮线'}}]);
  const missingOperation = await commit(base, {时间回溯: {}});
  assert.equal(missingOperation.stage, 'schema');
  assert.match(missingOperation.errors.join('；'), /缺少必填字段：时间回溯\.操作/u);
});

test('省略在场保留角色，显式清空仍触发离场，移除变化可省略值', async () => {
  const base = await sandbox({初始角色: [{id: '船夫'}], 初始场景: {在场: ['船夫']}});
  assert.equal(base.state.角色.船夫.在场, true);
  assert.equal(success(await commit(base, {})).state.角色.船夫.在场, true);
  assert.equal(success(await commit(base, {在场: []})).state.角色.船夫.在场, false);
  const situationWith = change => ({新情况: [{事件ID: '谈起渡口', 摘要: '旅客同船夫谈起渡口。', 变化: [change]}]});
  const change = {路径: '角色.船夫.知识', 操作: '新增', 值: '夜里歇渡'};
  const first = success(await commit(base, situationWith(change)));
  const removal = situationWith({路径: change.路径, 操作: '移除'});
  removal.新情况[0].事件ID = '忘了渡口';
  const second = await commit(first, removal, {allowPartial: true});
  assert.equal(second.ok, true);
  assert.equal(second.floorRecord.keepJson.新情况[0].变化[0].值, '');
  const invalid = await commit(base, situationWith({路径: change.路径, 操作: '新增'}));
  assert.equal(invalid.stage, 'schema');
  assert.match(invalid.errors.join('；'), /必填字段.*值/u);
});

test('三国演义编译缓存比较实际路径和内容，失败不污染，有界 LRU', async () => {
  clearPlayCompileCache();
  assert.equal(Object.keys(sanguoFiles).length, 755);
  const first = await compilePlayFiles(sanguoFiles);
  const reordered = Object.fromEntries(Object.entries(sanguoFiles).reverse());
  const second = await compilePlayFiles({...reordered, 'card.yaml': 'name: 临时卡面\n'});
  assert.equal(second.catalog, first.catalog);
  assert.equal(second.decl, first.decl);
  assert.notEqual(second.mount, first.mount);
  assert.equal(await second.mount.fs.readFile('/项目/card.yaml'), 'name: 临时卡面\n');
  const file = Object.keys(sanguoFiles).find(key => key.startsWith('worldbook/overview/') && key.endsWith('.txt'));
  const changed = {...sanguoFiles, [file]: sanguoFiles[file] + '\n# 更新\n'};
  const changedRuntime = await compilePlayFiles(changed);
  assert.notEqual(changedRuntime.catalog, first.catalog);
  const withAdded = {...changed, 'worldbook/overview/缓存测试.txt': '背景概况: 新增说明。\n'};
  const added = await compilePlayFiles(withAdded);
  const moved = {...withAdded, 'worldbook/overview/改名测试.txt': withAdded['worldbook/overview/缓存测试.txt']};
  delete moved['worldbook/overview/缓存测试.txt'];
  assert.notEqual((await compilePlayFiles(moved)).decl, added.decl);
  await assert.rejects(compilePlayFiles({...sanguoFiles, [file]: '坏文件: ['}), {stage: 'worldbook'});
  assert.equal((await compilePlayFiles(sanguoFiles)).catalog, first.catalog);
  await compilePlayFiles({...changed, [file]: changed[file] + '# 第五项\n'});
  assert.equal((await compilePlayFiles(sanguoFiles)).catalog, first.catalog);
  assert.equal((await compilePlayFiles(withAdded)).catalog, added.catalog);
  assert.notEqual((await compilePlayFiles(changed)).catalog, changedRuntime.catalog);
  const worldbookFiles = await first.mount.fs.readdir('/项目/worldbook');
  assert.ok(worldbookFiles.some(entry => entry.name === 'characters'));
});

test('记账请求剥离辅助标签，楼层和消息保留原始输入及正文', async () => {
  const base = await sandbox();
  const input = '  <fox_input>建议</fox_input>我去码头。<!-- 隐藏输入 -->  ';
  const story = '  <think>隐藏思考</think>船已到港。<options>选项</options><!-- 隐藏注释 -->  ';
  const prompt = await promptFor(base, {input, narration: story});
  assert.equal(prompt.user, '## 本轮输入\n我去码头。\n\n## 要记账的正文\n船已到港。');
  const onlyThink = await promptFor(base, {narration: '<think>隐藏思考</think>'});
  assert.doesNotMatch(onlyThink.user, /隐藏思考/u);
  const result = success(await commit(base, {}, {input, narration: story}));
  assert.equal(result.floorRecord.input, input);
  assert.equal(result.floorRecord.narration, story);
  assert.deepEqual(result.chatLines.map(line => line.mes), [input, story]);
});
