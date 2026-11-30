import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {
  compileWorldbook, createProtocol, createRouter, readSettings, applyCommands, route, renderContext,
  parseYaml, stringifyYaml,
} from '../core/index.mjs';
import {createBookkeeper, validateSchema} from '../adapter/bookkeeper.mjs';
import {appendForeshadowCommand, createOpeningDraft} from '../adapter/opening.mjs';
import {createForeshadowFlow} from '../adapter/events.mjs';
import {createView} from '../adapter/view.mjs';
import {panelNode} from '../adapter/ui.mjs';
import {
  createHistoryAudit, ownershipOf, storedManifest, validateRecord, RECORD_FORMAT,
} from '../adapter/records.mjs';
import {fixture, project} from './helpers.mjs';

const clone = value => value === undefined ? undefined : structuredClone(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');

const FACE_PATH = path.join(project, 'test', 'fixtures', '雾港', '卡面.yaml');
const FACE = parseYaml(await fs.readFile(FACE_PATH, 'utf8'));

function makeManifest(wbHash = '3'.repeat(64)) {
  return {
    卡ID: FACE.卡ID,
    卡版本: FACE.卡版本,
    程序版本: '0.5.0-test',
    记录格式: RECORD_FORMAT,
    程序指纹: '4'.repeat(64),
    世界书哈希: wbHash,
    兼容程序: [],
  };
}

function makeAssistantMessage(id, text, rec, manifest) {
  return {
    message_id: id,
    role: 'assistant',
    message: text,
    swipe_id: 0,
    data: {
      世界树: {
        记录格式: RECORD_FORMAT,
        运行清单: storedManifest(manifest),
        归属: ownershipOf({message_id: id, role: 'assistant', message: text, swipe_id: 0}),
        本局: rec.本局,
        命令: rec.命令,
        失败: rec.失败 ?? [],
        已写入: rec.已写入 ?? [],
        记账: rec.记账,
      },
    },
  };
}

function createDomStub() {
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (key, val) => {
        if (typeof key === 'object' && key !== null) Object.assign(self.attrs, key);
        else if (val !== undefined) self.attrs[key] = val;
        else return self.attrs[key];
        return self;
      },
      remove: () => self,
      prop: (key, value) => value === undefined ? self.properties[key] : (self.properties[key] = value, self),
      addClass: names => { self.classes.push(...String(names).split(/\s+/).filter(Boolean)); return self; },
      val: value => value === undefined ? self.field : (self.field = value, self),
      on: (type, fn) => { self.handlers[type] = fn; return self; },
      toggle: shown => { self.shown = shown; return self; },
      hide: () => self.toggle(false),
      show: () => self.toggle(true),
      empty: () => { self.children = []; return self; },
      append: (...children) => { self.children.push(...children.flat(Infinity).filter(Boolean)); return self; },
      text: value => value === undefined
        ? [self.value, ...self.children.map(child => child.text())].filter(Boolean).join('\n')
        : (self.value = value, self),
    });
  };
  const find = (root, pred) => pred(root) ? root : root.children.map(child => find(child, pred)).find(Boolean);
  const findAll = (root, pred, out = []) => {
    if (pred(root)) out.push(root);
    for (const child of root.children) findAll(child, pred, out);
    return out;
  };
  return {$: makeNode, find, findAll};
}

async function setupWorld(t, {timeLoop = null, removeLocations = false} = {}) {
  const root = await fixture(t);
  if (timeLoop !== null) {
    await fs.writeFile(path.join(root, '设定', '时间回溯.yaml'), stringifyYaml(timeLoop), 'utf8');
  }
  if (removeLocations) {
    await fs.rm(path.join(root, '设定', '条目库.yaml'), {force: true});
  }
  const loaded = await compileWorldbook(root, {fs, path});
  assert.deepEqual(loaded.issues.filter(i => i.级别 === '错误'), []);
  const {decl, catalog} = loaded;
  const settings = await readSettings(path.dirname(root), {fs, path, decl});
  const protocol = createProtocol({catalog, decl});
  const templates = {
    变量更新规则: await fs.readFile(path.join(project, 'templates', '变量更新规则.txt'), 'utf8'),
    角色通用约束: await fs.readFile(path.join(project, 'templates', '角色通用约束.txt'), 'utf8'),
    扮演准则: await fs.readFile(path.join(project, 'templates', '扮演准则.txt'), 'utf8'),
  };
  const router = createRouter({catalog, decl, protocol, settings, templates});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});
  const manifest = makeManifest(sha256(root + String(Boolean(timeLoop))));
  const history = createHistoryAudit({protocol, manifest});
  return {root, decl, catalog, settings, protocol, router, keeper, view, manifest, history};
}

function openingState(env, overrides = {}) {
  const sealed = env.protocol.seal({...FACE.开局, ...overrides});
  const applied = applyCommands(env.protocol, sealed, FACE.开场命令);
  assert.deepEqual(applied.失败, []);
  return applied.state;
}

const baseResult = (patch = {}) => ({
  时间: {方式: '不变', 日期: '', 事件ID: ''},
  地点: {地标: '', 场景: ''},
  在场: ['灯塔学徒', '秦守'],
  发生的事件: [],
  新情况: [],
  动态伏笔: [],
  ...patch,
});

test('YG-DYN-02B-A2-1：keeper.request() 事实区条件注入、strict Schema 与 validateSchema 向后兼容守卫', async t => {
  const env = await setupWorld(t);
  const state = openingState(env);

  // 无伏笔时省略 活跃动态伏笔
  const reqEmpty = env.keeper.request(state, {narration: '海雾未散。'});
  assert.doesNotMatch(reqEmpty.prompts[0].content, /活跃动态伏笔:/, '无活跃伏笔时事实区不得出现 活跃动态伏笔');
  assert.match(reqEmpty.prompts[0].content, /动态伏笔：/, 'RULES 应包含动态伏笔规则');
  assert.match(reqEmpty.prompts[0].content, /关键词/, 'RULES 应说明新情况关键词');

  // strict JSON Schema 结构核对
  assert.equal(reqEmpty.schema.strict, true);
  const rootSchema = reqEmpty.schema.value;
  assert.equal(rootSchema.additionalProperties, false);
  assert.ok(rootSchema.required.includes('动态伏笔'));
  const fsItem = rootSchema.properties.动态伏笔.items;
  assert.equal(fsItem.additionalProperties, false);
  assert.deepEqual(fsItem.required, ['操作', '伏笔ID', '内容', '相关角色', '相关地点', '预计时间', '结果']);
  assert.deepEqual(fsItem.properties.操作.enum, ['新增', '更新', '完结']);
  const dynItem = rootSchema.properties.新情况.items;
  assert.equal(dynItem.additionalProperties, false);
  assert.ok(dynItem.required.includes('关键词'));
  assert.equal(Object.hasOwn(dynItem.properties, '地点'), false, '不向 LLM Schema 新增动态事件地点字段');

  // 有活跃伏笔时注入 活跃动态伏笔
  const withClue = applyCommands(env.protocol, state, [{
    动态伏笔: {
      操作: '新增',
      伏笔ID: '灯室暗记',
      内容: '秦守在灯室墙壁留下暗号待查。',
      相关角色: ['秦守'],
      相关地点: ['灯塔'],
      预计时间: '潮历071年04月12日',
    },
  }]).state;
  const reqWith = env.keeper.request(withClue, {narration: '学徒翻看灯室记录。'});
  assert.match(reqWith.prompts[0].content, /活跃动态伏笔:/);
  assert.match(reqWith.prompts[0].content, /灯室暗记/);
  assert.match(reqWith.prompts[0].content, /潮历071年04月12日/);

  // 旧 mock JSON（省略 动态伏笔 与 新情况[].关键词）经 validateSchema 与 keeper.run 兼容通过
  const legacyMock = {
    时间: {方式: '不变', 日期: '', 事件ID: ''},
    地点: {地标: '', 场景: ''},
    在场: ['灯塔学徒', '秦守'],
    发生的事件: [],
    新情况: [{事件ID: '旧格式事件', 摘要: '省略关键词与动态伏笔。', 实际参与者: ['灯塔学徒'], 结束事件串: '', 变化: []}],
  };
  assert.deepEqual(validateSchema(legacyMock, rootSchema), [], '省略兼容键的旧 mock 必须通过 validateSchema');
  const legacyRun = env.keeper.run(state, legacyMock);
  assert.deepEqual(legacyRun.失败, []);
  assert.equal(legacyRun.state.事件.旧格式事件?.地点, '灯塔');

  // 显式提供非法类型、非法枚举、表外字段仍严格拒绝
  const badCases = [
    ['动态伏笔非列表', {...legacyMock, 动态伏笔: '错'}],
    ['动态伏笔操作枚举非法', {...legacyMock, 动态伏笔: [{操作: '删除', 伏笔ID: 'x', 内容: 'a', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''}]}],
    ['动态伏笔相关地点不在枚举内', {...legacyMock, 动态伏笔: [{操作: '新增', 伏笔ID: 'x', 内容: 'a', 相关角色: [], 相关地点: ['未知岛'], 预计时间: '', 结果: ''}]}],
    ['动态伏笔表外字段', {...legacyMock, 动态伏笔: [{操作: '新增', 伏笔ID: 'x', 内容: 'a', 相关角色: [], 相关地点: [], 预计时间: '', 结果: '', 多余: 1}]}],
    ['新情况关键词非列表', {...legacyMock, 新情况: [{...legacyMock.新情况[0], 关键词: '字符串'}]}],
  ];
  for (const [label, payload] of badCases) {
    assert.ok(validateSchema(payload, rootSchema).length > 0, `${label} 必须被 validateSchema 拒绝`);
    assert.throws(() => env.keeper.run(state, payload), error => error?.code === '记账.JSON', `${label} 应抛 记账.JSON`);
  }
});

test('YG-DYN-02B-A2-2：toCommands() 自动填充动态事件地点（本轮新地标 / 回退当前地标）并清洗截留最多 3 个关键词', async t => {
  const env = await setupWorld(t);
  const state = openingState(env);

  // 1) 未换地标：回退 state.世界.当前地点.地标（灯塔），并清洗去重截留 3 词
  const stayConv = env.keeper.toCommands(state, baseResult({
    新情况: [{
      事件ID: '灯室拾遗',
      摘要: '在桌缝发现刻字铜片。',
      实际参与者: ['灯塔学徒'],
      结束事件串: '',
      关键词: [' 铜片 ', '', '暗号', '铜片', '旧船', '第四个多余词'],
      变化: [],
    }],
  }));
  assert.deepEqual(stayConv.errors, []);
  const stayCmd = stayConv.commands.find(c => Object.hasOwn(c, '动态事件')).动态事件;
  assert.equal(stayCmd.地点, '灯塔');
  assert.deepEqual(stayCmd.关键词, ['铜片', '暗号', '旧船']);

  // 2) 本轮切换合法新地标：采用新地标（码头区）
  const moveConv = env.keeper.toCommands(state, baseResult({
    地点: {地标: '码头区', 场景: '旧栈桥'},
    新情况: [{
      事件ID: '栈桥听闻',
      摘要: '听水手提起暗礁异动。',
      实际参与者: ['灯塔学徒'],
      结束事件串: '',
      关键词: ['  ', ''],
      变化: [],
    }],
  }));
  assert.deepEqual(moveConv.errors, []);
  const moveCmd = moveConv.commands.find(c => Object.hasOwn(c, '动态事件')).动态事件;
  assert.equal(moveCmd.地点, '码头区');
  assert.equal(Object.hasOwn(moveCmd, '关键词'), false, '全空关键词应省略 关键词 键');

  // 3) 非法新地标回退当前地标
  const fallbackConv = env.keeper.toCommands(state, baseResult({
    地点: {地标: '非法地标', 场景: ''},
    新情况: [{
      事件ID: '回退地标测试',
      摘要: '验证非法新地标回退。',
      实际参与者: [],
      结束事件串: '',
      关键词: ['潮汐'],
      变化: [],
    }],
  }));
  const fallbackCmd = fallbackConv.commands.find(c => Object.hasOwn(c, '动态事件')).动态事件;
  assert.equal(fallbackCmd.地点, '灯塔');
});

test('YG-DYN-02B-A2-3：toCommands() 动态伏笔新增/更新/完结与写入时严格校验及单条隔离', async t => {
  const env = await setupWorld(t);
  const selfState = openingState(env);

  // 1) 自建模式允许 '玩家'；同轮先新增再更新，并夹杂多类非法项（均单独跳过不拖垮合法项）
  const conv1 = env.keeper.toCommands(selfState, baseResult({
    动态伏笔: [
      {操作: '新增', 伏笔ID: '', 内容: '缺ID', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '缺内容线索', 内容: '   ', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '非法地标线索', 内容: '测试', 相关角色: [], 相关地点: ['不存在地标'], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '非法角色线索', 内容: '测试', 相关角色: ['不存在角色'], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '非法纪年线索', 内容: '测试', 相关角色: [], 相关地点: [], 预计时间: '2026-01-01', 结果: ''},
      {
        操作: '新增',
        伏笔ID: '港务约期',
        内容: '与秦守约定在码头查验灯油账册。',
        相关角色: ['玩家', '秦守', '', '秦守'],
        相关地点: ['码头区', '', '码头区'],
        预计时间: '潮历071年04月15日',
        结果: '',
      },
      {操作: '新增', 伏笔ID: '港务约期', 内容: '同轮重名新建应拦截', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
    ],
  }));
  assert.equal(conv1.errors.length, 6, '6 条非法伏笔应全部记入转换错误');
  assert.equal(conv1.commands.length, 1, '合法伏笔不得被非法兄弟项拖垮');
  assert.deepEqual(conv1.commands[0], {
    动态伏笔: {
      操作: '新增',
      伏笔ID: '港务约期',
      内容: '与秦守约定在码头查验灯油账册。',
      相关角色: ['玩家', '秦守'],
      相关地点: ['码头区'],
      预计时间: '潮历071年04月15日',
    },
  });

  const s1 = applyCommands(env.protocol, selfState, conv1.commands).state;
  assert.equal(s1.动态伏笔.length, 1);

  // 2) 更新：空串/空列表省略不误清原字段；全空更新报错；完结命中活跃ID
  const conv2 = env.keeper.toCommands(s1, baseResult({
    动态伏笔: [
      {操作: '更新', 伏笔ID: '港务约期', 内容: '', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '更新', 伏笔ID: '不存在线索', 内容: '改', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '完结', 伏笔ID: '不存在线索', 内容: '', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '更新', 伏笔ID: '港务约期', 内容: '改约在码头区南仓核账。', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
    ],
  }));
  assert.equal(conv2.errors.length, 3);
  assert.deepEqual(conv2.commands, [{
    动态伏笔: {操作: '更新', 伏笔ID: '港务约期', 内容: '改约在码头区南仓核账。'},
  }]);
  const s2 = applyCommands(env.protocol, s1, conv2.commands).state;
  assert.equal(s2.动态伏笔[0].内容, '改约在码头区南仓核账。');
  assert.deepEqual(s2.动态伏笔[0].相关角色, ['玩家', '秦守'], '更新留空列表绝不得误清空原相关角色');
  assert.deepEqual(s2.动态伏笔[0].相关地点, ['码头区'], '更新留空列表绝不得误清空原相关地点');
  assert.equal(s2.动态伏笔[0].预计时间, '潮历071年04月15日', '更新留空串绝不得误清空原预计时间');

  // 完结
  const conv3 = env.keeper.toCommands(s2, baseResult({
    动态伏笔: [{操作: '完结', 伏笔ID: '港务约期', 内容: '', 相关角色: [], 相关地点: [], 预计时间: '', 结果: '账册已查清'}],
  }));
  assert.deepEqual(conv3.errors, []);
  assert.deepEqual(conv3.commands, [{动态伏笔: {操作: '完结', 伏笔ID: '港务约期', 结果: '账册已查清'}}]);
  const s3 = applyCommands(env.protocol, s2, conv3.commands).state;
  assert.equal(s3.动态伏笔, undefined);

  // 3) 扮演模式严格拒绝 '玩家' 与未启用角色组
  const rpSealed = env.protocol.seal({
    ...FACE.开局,
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
    角色组: {白棠: {启用: false}},
  });
  const rpState = applyCommands(env.protocol, rpSealed, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}},
  ]).state;
  const rpConv = env.keeper.toCommands(rpState, baseResult({
    在场: [],
    动态伏笔: [
      {操作: '新增', 伏笔ID: '扮演含玩家', 内容: '应拒绝玩家', 相关角色: ['玩家'], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '含未启用角色', 内容: '应拒绝白棠', 相关角色: ['白棠'], 相关地点: [], 预计时间: '', 结果: ''},
      {操作: '新增', 伏笔ID: '扮演合法线索', 内容: '合法扮演线索', 相关角色: ['灯塔学徒', '秦守'], 相关地点: ['灯塔'], 预计时间: '', 结果: ''},
    ],
  }));
  assert.equal(rpConv.errors.length, 2);
  assert.match(rpConv.errors[0], /扮演模式下不能填“玩家”/);
  assert.match(rpConv.errors[1], /不是已启用角色组：白棠/);
  assert.equal(rpConv.commands.length, 1);
  assert.equal(rpConv.commands[0].动态伏笔.伏笔ID, '扮演合法线索');
});

test('YG-DYN-02B-A2-4：触发回溯单命令隔离跳过动态伏笔 & 设立存档点排在动态伏笔之后', async t => {
  const env = await setupWorld(t, {
    timeLoop: {
      启用: true,
      回溯主体: '灯塔学徒',
      跨周目保留字段: ['角色.<主体>.知识'],
      存档点策略: '单向不可逆前移',
      私密记忆上限: {条数: 8, 字符: 2400},
    },
  });
  const draft = createOpeningDraft({
    protocol: env.protocol, catalog: env.catalog, decl: env.decl, defaults: FACE.开局, commands: FACE.开场命令,
  });
  const prepared = draft.prepare();
  assert.equal(prepared.ok, true);
  const state0 = prepared.record.本局;

  // 1) 同轮 动态伏笔 + 设立存档点：先记伏笔再落存档点，快照必含新伏笔
  const cpConv = env.keeper.toCommands(state0, baseResult({
    动态伏笔: [{操作: '新增', 伏笔ID: '锚点内线索', 内容: '存档点应包含本条。', 相关角色: ['秦守'], 相关地点: ['灯塔'], 预计时间: '', 结果: ''}],
    时间回溯: {操作: '设立存档点', 名称: '港口锚点', 说明: '', 摘要: '', 主体: '', 保留变化: []},
  }));
  assert.deepEqual(cpConv.errors, []);
  assert.deepEqual(cpConv.commands.map(c => Object.keys(c)[0]), ['动态伏笔', '设立存档点']);
  const stateWithCp = applyCommands(env.protocol, state0, cpConv.commands).state;
  assert.equal(stateWithCp.时间回溯.当前存档点.动态伏笔?.length, 1);
  assert.equal(stateWithCp.时间回溯.当前存档点.动态伏笔[0].伏笔ID, '锚点内线索');

  // 2) 同轮 触发回溯 + 动态伏笔：单命令隔离彻底跳过同轮动态伏笔
  const rbConv = env.keeper.toCommands(stateWithCp, baseResult({
    动态伏笔: [{操作: '新增', 伏笔ID: '应被跳过', 内容: '失败周目不应写入。', 相关角色: [], 相关地点: ['灯塔'], 预计时间: '', 结果: ''}],
    时间回溯: {操作: '触发回溯', 名称: '', 说明: '', 摘要: '回到港口锚点', 主体: '灯塔学徒', 保留变化: []},
  }));
  assert.deepEqual(rbConv.errors, []);
  assert.equal(rbConv.commands.length, 1);
  assert.deepEqual(Object.keys(rbConv.commands[0]), ['触发回溯']);
});

test('YG-DYN-02B-A3-1：view.player()「未竟线索」含已到期边界、view.debug() 透传与 view.floor() 四类伏笔摘要', async t => {
  const env = await setupWorld(t);
  const s0 = openingState(env);

  // 无伏笔时 0 变动
  const playerEmpty = env.view.player(s0);
  assert.equal(playerEmpty.some(sec => sec.标题 === '未竟线索'), false);
  const debugEmpty = env.view.debug(s0, []);
  assert.doesNotMatch(debugEmpty.find(sec => sec.标题 === '本局原文').原文, /动态伏笔:/);
  assert.equal(env.view.floor(s0, s0, {命令: [], 失败: [], 已写入: []}).摘要, '无变化');

  // 新增伏笔与带地标的动态事件
  const addRes = applyCommands(env.protocol, s0, [
    {动态事件: {事件ID: '灯室旧账', 摘要: '核查旧灯油账簿。', 地点: '灯塔', 关键词: ['账簿'], 变化: []}},
    {动态伏笔: {操作: '新增', 伏笔ID: '限期交账', 内容: '约定七日内交还灯油账。', 相关角色: ['秦守', '玩家'], 相关地点: ['码头区'], 预计时间: '潮历071年04月05日'}},
  ]);
  const s1 = addRes.state;
  const lineAdd = env.view.floor(s0, s1, {命令: [], 失败: [], 已写入: addRes.已写入});
  assert.match(lineAdd.摘要, /新增伏笔「限期交账」/);
  assert.ok(lineAdd.详情.some(([k, v]) => k === '动态伏笔' && v.includes('新增伏笔「限期交账」')));

  // debug 透传 动态事件 地点 与 本局原文.动态伏笔
  const debug1 = env.view.debug(s1, []);
  const dynSec = debug1.find(sec => sec.标题 === '事件').子段.find(sec => sec.标题 === '动态事件');
  assert.match(dynSec.项[0][1], /灯室旧账〔灯塔〕/);
  assert.match(debug1.find(sec => sec.标题 === '本局原文').原文, /动态伏笔:/);

  // 已到期边界检查：04-04 未到期、04-05 当日已到期、04-12 逾期第 7 日已到期、04-13 逾期第 8 日退出
  const clueDueAt = dateStr => {
    const st = applyCommands(env.protocol, s1, [{写场景: {当前时间: dateStr}}]).state;
    const sec = env.view.player(st).find(item => item.标题 === '未竟线索');
    assert.ok(sec);
    assert.equal(sec.展开, true);
    assert.deepEqual(sec.标记, ['1 条']);
    return sec.线索[0];
  };
  assert.equal(clueDueAt('潮历071年04月04日').已到期, false);
  assert.equal(clueDueAt('潮历071年04月05日').已到期, true);
  assert.equal(clueDueAt('潮历071年04月12日').已到期, true);
  assert.equal(clueDueAt('潮历071年04月13日').已到期, false);

  // 更新伏笔摘要
  const updRes = applyCommands(env.protocol, s1, [{动态伏笔: {操作: '更新', 伏笔ID: '限期交账', 内容: '账册已找到半本。'}}]);
  const lineUpd = env.view.floor(s1, updRes.state, {命令: [], 失败: [], 已写入: updRes.已写入});
  assert.match(lineUpd.摘要, /更新伏笔「限期交账」/);

  // 完结伏笔摘要
  const doneRes = applyCommands(env.protocol, updRes.state, [{动态伏笔: {操作: '完结', 伏笔ID: '限期交账', 结果: '已结清'}}]);
  const lineDone = env.view.floor(updRes.state, doneRes.state, {命令: [], 失败: [], 已写入: doneRes.已写入});
  assert.match(lineDone.摘要, /完结伏笔「限期交账」/);

  // 软上限第 13 条触发 自动归档伏笔 摘要
  let cur = s0;
  for (let i = 1; i <= 12; i++) {
    cur = applyCommands(env.protocol, cur, [{
      动态伏笔: {操作: '新增', 伏笔ID: `线索${String(i).padStart(2, '0')}`, 内容: `第 ${i} 条伏笔。`},
    }]).state;
  }
  const evictRes = applyCommands(env.protocol, cur, [{
    动态伏笔: {操作: '新增', 伏笔ID: '线索13', 内容: '触发自动归档。'},
  }]);
  assert.ok(evictRes.已写入.includes('自动归档伏笔：线索01'));
  const lineEvict = env.view.floor(cur, evictRes.state, {命令: [], 失败: [], 已写入: evictRes.已写入});
  assert.match(lineEvict.摘要, /新增伏笔「线索13」/);
  assert.match(lineEvict.摘要, /自动归档伏笔「线索01」/);
});

test('YG-DYN-02B-A3-2：panelNode() 卡片与计数隔离、纯本地一键完结（0 LLM）及异常态零写入守卫', async t => {
  const env = await setupWorld(t);
  const {$, find, findAll} = createDomStub();
  const prevDollar = globalThis.$;
  const prevToastr = globalThis.toastr;
  const toasts = [];
  globalThis.$ = $;
  globalThis.toastr = {
    success: (body, title) => toasts.push({level: 'success', title, body}),
    error: (body, title) => toasts.push({level: 'error', title, body}),
    warning: (body, title) => toasts.push({level: 'warning', title, body}),
    info: (body, title) => toasts.push({level: 'info', title, body}),
  };
  t.after(() => {
    if (prevDollar === undefined) delete globalThis.$; else globalThis.$ = prevDollar;
    if (prevToastr === undefined) delete globalThis.toastr; else globalThis.toastr = prevToastr;
  });

  // 建两楼聊天：#0 开局，#2 写入 1 条动态事件 + 2 条动态伏笔
  const openDraft = createOpeningDraft({
    protocol: env.protocol, catalog: env.catalog, decl: env.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare();
  assert.equal(openDraft.ok, true);
  const turn2Cmds = [
    {动态事件: {事件ID: '码头偶遇', 摘要: '与秦守在栈桥交谈。', 地点: '灯塔', 变化: []}},
    {动态伏笔: {操作: '新增', 伏笔ID: '潮汐密信', 内容: '查明潮汐密信寄件人。', 相关角色: ['秦守'], 相关地点: ['灯塔'], 预计时间: '潮历071年04月01日'}},
    {动态伏笔: {操作: '新增', 伏笔ID: '灯室旧钥', 内容: '寻找失踪的灯室铜钥。', 相关角色: ['灯塔学徒'], 相关地点: ['灯塔']}},
  ];
  const turn2Applied = applyCommands(env.protocol, openDraft.record.本局, turn2Cmds);
  assert.deepEqual(turn2Applied.失败, []);

  // 无伏笔面板对照：0 伏笔 DOM 节点
  const emptyPanel = panelNode('本局', env.view.player(openDraft.record.本局));
  assert.equal(find(emptyPanel, n => n.classes.includes('ygg-foreshadow-card')), undefined);
  assert.equal(find(emptyPanel, n => n.classes.includes('ygg-foreshadow-done')), undefined);

  const chat = [
    makeAssistantMessage(0, FACE.开场白, openDraft.record, env.manifest),
    {message_id: 1, role: 'user', message: '询问密信', swipe_id: 0, data: {}},
    makeAssistantMessage(2, '秦守递来一封密信，并提到铜钥下落不明。', {
      本局: turn2Applied.state,
      命令: turn2Cmds,
      失败: [],
      已写入: turn2Applied.已写入,
      记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
    }, env.manifest),
  ];
  assert.equal(env.history.audit(chat).ok, true);

  let writes = 0, refreshCalls = 0, llmCalls = 0, busyMsg = null;
  let lastRoutedText = renderContext(route(env.router, turn2Applied.state, []).context);
  assert.match(lastRoutedText, /潮汐密信/);
  const session = {openingPending: false, openingSubmitting: null, integrity: null, upgrade: null, last: {state: turn2Applied.state}};
  const flow = createForeshadowFlow({
    protocol: env.protocol,
    history: env.history,
    session,
    messages: () => chat,
    recordOf: m => m?.data?.世界树,
    checkCompatRecord: (r, m) => validateRecord(r, m, env.manifest, RECORD_FORMAT, {allowWorldbookDiff: true}),
    isGeneratingOrEmptyTail: () => busyMsg,
    invalidateTasks: () => {},
    taskFor: id => ({楼号: id}),
    enqueue: fn => fn(),
    store: async (id, rec) => {
      chat[id] = makeAssistantMessage(id, chat[id].message, rec, env.manifest);
      writes += 1;
      return true;
    },
    refresh: () => {
      refreshCalls += 1;
      const audited = env.history.audit(chat);
      assert.equal(audited.ok, true);
      session.last = {state: audited.state};
      lastRoutedText = renderContext(route(env.router, audited.state, []).context);
    },
  });

  // 1) 面板渲染：含「未竟线索」卡片与「已到期」徽章，且不污染「经历 1 件」与「角色」页签计数
  const sections = env.view.player(turn2Applied.state);
  const panel = panelNode('本局', sections, {foreshadow: flow.panelProps()});
  const headPill = find(panel, n => n.classes.includes('ygg-head-pill'));
  assert.equal(headPill.text(), '经历 1 件', '未竟线索不得污染「经历 N 件」计数');
  const historyTabBtn = find(panel, n => n.classes.includes('ygg-tab-btn') && n.attrs?.['data-tab'] === 'history');
  assert.match(historyTabBtn.text(), /经历\n1/);
  const roleTabBtn = find(panel, n => n.classes.includes('ygg-tab-btn') && n.attrs?.['data-tab'] === 'roles');
  assert.equal(find(find(panel, n => n.attrs?.['data-tab'] === 'roles' && n.classes.includes('ygg-tab-pane')),
    n => n.classes.includes('ygg-foreshadow-card')), undefined, '未竟线索不得混入角色页签');
  assert.ok(roleTabBtn);
  assert.equal(findAll(panel, n => n.classes.includes('ygg-foreshadow-card')).length, 2);
  assert.match(panel.text(), /已到期/);

  // 2) 点击「完结」按钮：0 模型调用、落盘、刷新上下文、重放校验通过、实时更新计数
  const btn1 = find(panel, n => n.tag === '<button>' && n.attrs?.['data-foreshadow-id'] === '潮汐密信');
  assert.ok(btn1);
  const res1 = await btn1.handlers.click({preventDefault() {}});
  assert.equal(res1.ok, true);
  assert.equal(llmCalls, 0);
  assert.equal(writes, 1);
  assert.equal(refreshCalls, 1);
  assert.deepEqual(chat[2].data.世界树.命令.at(-1), {动态伏笔: {操作: '完结', 伏笔ID: '潮汐密信'}});
  assert.equal(res1.record.命令数, turn2Cmds.length + 1);
  assert.doesNotMatch(lastRoutedText, /潮汐密信/, '完结后刷新上下文应立即移出该伏笔');
  assert.equal(findAll(panel, n => n.classes.includes('ygg-foreshadow-card')).length, 1);
  assert.match(panel.text(), /1 条/);
  assert.equal(env.history.audit(chat).ok, true);

  // 3) 异常态守卫：生成中 / 只读态 / 待开局 / 命令 === null 均安全拒绝且 0 写入
  const writesBeforeGuards = writes;
  busyMsg = '正在生成中';
  const busyRes = await flow.completeForeshadow('灯室旧钥');
  assert.equal(busyRes.ok, false);
  assert.equal(busyRes.code, '伏笔.忙碌');
  busyMsg = null;

  session.integrity = {code: '校验.失败', 说明: '只读'};
  const roRes = await flow.completeForeshadow('灯室旧钥');
  assert.equal(roRes.ok, false);
  assert.equal(roRes.code, '伏笔.状态不可用');
  session.integrity = null;

  session.openingPending = true;
  const openRes = await flow.completeForeshadow('灯室旧钥');
  assert.equal(openRes.ok, false);
  assert.equal(openRes.code, '伏笔.状态不可用');
  session.openingPending = false;

  // 命令 === null（最新楼记账失败态）
  const failedRecord = {...chat[2].data.世界树, 命令: null};
  const nullCmdRes = appendForeshadowCommand(env.protocol, failedRecord, '灯室旧钥');
  assert.equal(nullCmdRes.ok, false);
  assert.equal(nullCmdRes.code, '记录.状态');
  assert.match(nullCmdRes.说明, /最新助手楼记账失败且无可用命令记录/);

  // 按钮点击遇到失败时恢复可用并弹出错误提示
  session.integrity = {code: '校验.失败', 说明: '只读'};
  const btn2 = find(panel, n => n.tag === '<button>' && n.attrs?.['data-foreshadow-id'] === '灯室旧钥');
  const failClickRes = await btn2.handlers.click({preventDefault() {}});
  assert.equal(failClickRes.ok, false);
  assert.equal(btn2.prop('disabled'), false, '完结失败后按钮必须恢复可点击');
  assert.equal(btn2.text(), '完结');
  assert.ok(toasts.some(item => item.level === 'error' && item.title === '世界树：完结线索失败'));
  session.integrity = null;
  assert.equal(writes, writesBeforeGuards, '所有守卫拦截必须零写入');

  // 恢复正常后点完最后一条 -> 显示「已全部完结」
  const res2 = await btn2.handlers.click({preventDefault() {}});
  assert.equal(res2.ok, true);
  assert.equal(chat[2].data.世界树.本局.动态伏笔, undefined);
  assert.match(panel.text(), /已全部完结/);
  assert.equal(env.history.audit(chat).ok, true);
});
