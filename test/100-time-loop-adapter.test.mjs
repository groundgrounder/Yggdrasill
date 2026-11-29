import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {
  compileWorldbook, createProtocol, createRouter, readSettings, applyCommands, route, renderContext,
  parseYaml, stringifyYaml, inspectProjectStatus, DECLARATION_FILES,
} from '../core/index.mjs';
import {
  createOpeningDraft, createOpeningFlow, ensureOpeningCheckpoint, dynamicOpeningBase,
} from '../adapter/opening.mjs';
import {createBookkeeper, repairRecord} from '../adapter/bookkeeper.mjs';
import {createView, floorZeroBaseline} from '../adapter/view.mjs';
import {createWorldTreeView} from '../adapter/tree-view.mjs';
import {
  panelNode, checkpointDialogNode, rollbackDialogNode, modalPopup,
} from '../adapter/ui.mjs';
import {createTimeLoopFlow} from '../adapter/events.mjs';
import {
  createHistoryAudit, ownershipOf, storedManifest, validateRecord, replayRecord, RECORD_FORMAT,
} from '../adapter/records.mjs';
import {diffWorldbookState, assessWorldbookCompat} from '../adapter/upgrade.mjs';
import {fixture, project} from './helpers.mjs';

const clone = value => value === undefined ? undefined : structuredClone(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');

const FACE_PATH = path.join(project, 'test', 'fixtures', '雾港', '卡面.yaml');
const FACE = parseYaml(await fs.readFile(FACE_PATH, 'utf8'));

function makeManifest(wbHash = '1'.repeat(64)) {
  return {
    卡ID: FACE.卡ID,
    卡版本: FACE.卡版本,
    程序版本: '0.4.0-test',
    记录格式: RECORD_FORMAT,
    程序指纹: '2'.repeat(64),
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
  return {$: makeNode, find};
}

async function setupWorld(t, timeLoopYaml = null) {
  const root = await fixture(t);
  if (timeLoopYaml !== null) {
    const content = typeof timeLoopYaml === 'string' ? timeLoopYaml : stringifyYaml(timeLoopYaml);
    await fs.writeFile(path.join(root, '设定', '时间回溯.yaml'), content, 'utf8');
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
  const worldTree = createWorldTreeView({protocol, catalog, decl});
  const manifest = makeManifest(sha256(root + String(Boolean(timeLoopYaml))));
  const history = createHistoryAudit({protocol, manifest});
  return {root, decl, catalog, settings, protocol, router, keeper, view, worldTree, manifest, history};
}

const DEFAULT_TIMELOOP = {
  启用: true,
  回溯主体: '灯塔学徒',
  跨周目保留字段: [
    '角色.<主体>.知识',
    '角色.<主体>.好感度',
    '角色.<主体>.装备',
    '世界.剧情标记.灯塔状态',
  ],
  存档点策略: '单向不可逆前移',
  私密记忆上限: {条数: 8, 字符: 2400},
};

test('A2：第 0 楼初始存档点落盘（预设/自动生成/手写/重记/修补）与未启用卡零侵入', async t => {
  // 1) 预设模式：启用卡自动追加 {设立存档点: {名称: '开局存档点'}} 且不重复追加
  const on = await setupWorld(t, DEFAULT_TIMELOOP);
  const presetDraft = createOpeningDraft({
    protocol: on.protocol, catalog: on.catalog, decl: on.decl, defaults: FACE.开局, commands: FACE.开场命令,
  });
  const presetPrep = presetDraft.prepare();
  assert.equal(presetPrep.ok, true);
  assert.deepEqual(presetPrep.record.命令.at(-1), {设立存档点: {名称: '开局存档点'}});
  assert.equal(presetPrep.record.本局.时间回溯?.当前存档点?.名称, '开局存档点');
  assert.equal(presetPrep.record.本局.时间回溯?.累计回溯次数, 0);
  const presetMsgs = [makeAssistantMessage(0, FACE.开场白, presetPrep.record, on.manifest)];
  assert.equal(on.history.audit(presetMsgs).ok, true);

  // 开场命令已含 设立存档点 时不重复追加
  const customCmds = [...FACE.开场命令, {设立存档点: {名称: '自定义起点'}}];
  const customPrep = createOpeningDraft({
    protocol: on.protocol, catalog: on.catalog, decl: on.decl, defaults: FACE.开局, commands: customCmds,
  }).prepare();
  assert.equal(customPrep.ok, true);
  assert.equal(customPrep.record.命令.filter(c => Object.hasOwn(c, '设立存档点')).length, 1);
  assert.equal(customPrep.record.本局.时间回溯.当前存档点.名称, '自定义起点');

  // 2) 动态模式（手写与自动生成）通过 createOpeningFlow.commitDynamic 落盘初始存档点
  const prevGlobals = {
    getVariables: globalThis.getVariables,
    replaceVariables: globalThis.replaceVariables,
    toastr: globalThis.toastr,
    SillyTavern: globalThis.SillyTavern,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  });
  const runDynamicFlow = async mode => {
    let floor0Vars = {};
    const chat = [{message_id: 0, role: 'assistant', message: '封面占位', swipe_id: 0, data: floor0Vars}];
    const session = {
      openingPending: false, openingOpen: false, openingSubmitting: null, openingSubmitToken: 0,
      integrity: null, upgrade: null, last: null, openingSelfEdit: null,
    };
    const toasts = [];
    globalThis.getVariables = () => clone(floor0Vars);
    globalThis.replaceVariables = async next => { floor0Vars = clone(next); chat[0].data = floor0Vars; };
    globalThis.toastr = {success: (b, title) => toasts.push({level: 'success', title, b}),
      error: (b, title) => toasts.push({level: 'error', title, b}),
      warning: (b, title) => toasts.push({level: 'warning', title, b}),
      info: (b, title) => toasts.push({level: 'info', title, b})};
    globalThis.SillyTavern = {POPUP_TYPE: {TEXT: 1}, POPUP_RESULT: {AFFIRMATIVE: 1}};
    let queue = Promise.resolve();
    const enqueue = fn => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
    const store = async (id, rec) => {
      const stored = {
        记录格式: RECORD_FORMAT,
        运行清单: storedManifest(on.manifest),
        归属: ownershipOf(chat[id]),
        本局: rec.本局,
        命令: rec.命令,
        失败: rec.失败 ?? [],
        已写入: rec.已写入 ?? [],
        记账: rec.记账,
      };
      floor0Vars = {世界树: stored};
      chat[id].data = floor0Vars;
      return true;
    };
    const flow = createOpeningFlow({
      protocol: on.protocol, catalog: on.catalog, decl: on.decl, defaults: FACE.开局, commands: FACE.开场命令,
      updateOpeningMessage: async text => { chat[0].message = text; return true; },
      generateOpening: async () => '海雾初散，灯塔铜钟敲响第一声。',
      bookkeepOpening: async baseState => ({
        本局: baseState, 命令: [], 失败: [], 已写入: [],
        记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
      }),
      bookkeeping: () => true,
      messages: () => chat,
      chatId: () => 'chat-dyn-' + mode,
      ownershipOf,
      recordOf: m => m?.data?.世界树,
      validateRecord: (r, m, mf) => validateRecord(r, m, mf, RECORD_FORMAT),
      manifest: on.manifest,
      store,
      taskFor: id => ({楼号: id}),
      enqueue,
      refresh: () => {},
      audit: list => on.history.audit(list),
      session,
      status: {pendingOpening: () => {}, renderFloors: () => {}, blocked: () => {}},
      nodeOf: draft => {
        draft.setGreetingMode(mode);
        if (mode === '手写') draft.setCustomGreeting('玩家手写的灯塔清晨。');
        return {};
      },
      popup: async (_node, opts) => { await opts.onClosing({result: 1}); return 1; },
    });
    await flow.open();
    await queue;
    const rec0 = chat[0].data.世界树;
    assert.ok(rec0, `${mode} 应写入第 0 楼记录`);
    assert.deepEqual(rec0.命令.at(-1), {设立存档点: {名称: '开局存档点'}});
    assert.equal(rec0.本局.时间回溯?.当前存档点?.名称, '开局存档点');
    assert.equal(on.history.audit(chat).ok, true, `${mode} 开局后应通过严格重放`);
    return {chat, rec0};
  };
  await runDynamicFlow('自动生成');
  const {chat: handChat, rec0: handRec0} = await runDynamicFlow('手写');

  // 3) 动态第 0 楼重记 / 修补后仍自动保有初始存档点
  const {baseState, baseCommands, baseWritten} = dynamicOpeningBase(on.protocol, handRec0);
  const rekeptRaw = {
    本局: baseState,
    命令: [...baseCommands],
    失败: [],
    已写入: [...baseWritten],
    记账: {...handRec0.记账},
  };
  const rekept = ensureOpeningCheckpoint(on.protocol, on.decl, rekeptRaw);
  assert.equal(rekept.ok, true);
  assert.deepEqual(rekept.record.命令.at(-1), {设立存档点: {名称: '开局存档点'}});
  assert.equal(rekept.record.本局.时间回溯?.当前存档点?.名称, '开局存档点');

  const repairRes = await repairRecord({
    keeper: on.keeper,
    protocol: on.protocol,
    base: baseState,
    record: {...handRec0, 命令: handRec0.命令.slice(baseCommands.length), 已写入: handRec0.已写入.slice(baseWritten.length)},
    input: '',
    narration: '玩家手写的灯塔清晨，秦守在场。',
    instruction: '补记秦守在场',
    config: {方式: '同一模型', 应答格式: '提示词', 尝试次数: 1},
    attempts: 1,
    debugging: false,
    call: async () => JSON.stringify({
      时间: {方式: '不变', 日期: '', 事件ID: ''},
      地点: {地标: '', 场景: ''},
      在场: ['秦守'],
      发生的事件: [],
      新情况: [],
      时间回溯: {操作: '无', 名称: '', 说明: '', 摘要: '', 主体: '', 保留变化: []},
    }),
  });
  assert.equal(repairRes.ok, true);
  const repairedMerged = ensureOpeningCheckpoint(on.protocol, on.decl, {
    ...repairRes.record,
    命令: [...baseCommands, ...repairRes.record.命令],
    已写入: [...baseWritten, ...repairRes.record.已写入],
    记账: {...repairRes.record.记账, 方式: handRec0.记账.方式},
  });
  assert.equal(repairedMerged.ok, true);
  assert.deepEqual(repairedMerged.record.命令.at(-1), {设立存档点: {名称: '开局存档点'}});
  assert.equal(repairedMerged.record.本局.角色.秦守.在场, true);
  const repairedMsgs = [makeAssistantMessage(0, handChat[0].message, repairedMerged.record, on.manifest)];
  assert.equal(on.history.audit(repairedMsgs).ok, true);

  // 4) 未启用卡（无声明 + 启用: false）开局命令与记录 0 变化
  const offNone = await setupWorld(t, null);
  const offNonePrep = createOpeningDraft({
    protocol: offNone.protocol, catalog: offNone.catalog, decl: offNone.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare();
  assert.deepEqual(offNonePrep.record.命令, FACE.开场命令);
  assert.equal(Object.hasOwn(offNonePrep.record.本局, '时间回溯'), false);

  const offFalse = await setupWorld(t, {启用: false, 回溯主体: '灯塔学徒'});
  const offFalsePrep = createOpeningDraft({
    protocol: offFalse.protocol, catalog: offFalse.catalog, decl: offFalse.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare();
  assert.deepEqual(offFalsePrep.record.命令, FACE.开场命令);
  assert.equal(Object.hasOwn(offFalsePrep.record.本局, '时间回溯'), false);
});

test('A3：记账器条件化 Schema/规则、触发回溯单命令隔离与未启用卡零变动', async t => {
  const on = await setupWorld(t, DEFAULT_TIMELOOP);
  const open0 = createOpeningDraft({
    protocol: on.protocol, catalog: on.catalog, decl: on.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare().record.本局;

  // 1) 启用卡 request() 含规则、facts.时间回溯、schema.时间回溯
  const reqOn = on.keeper.request(open0, {narration: '雾色压低。'});
  const sysOn = reqOn.prompts[0].content;
  assert.match(sysOn, /时间回溯：/);
  assert.match(sysOn, /当前存档点:/);
  assert.match(sysOn, /名称: 开局存档点/);
  assert.match(sysOn, /存档点策略: 单向不可逆前移/);
  assert.match(sysOn, /有效回溯主体:\n\s+- 灯塔学徒/);
  assert.match(sysOn, /跨周目保留字段:/);
  assert.match(sysOn, /角色\.灯塔学徒\.知识/);
  const tlSchema = reqOn.schema.value.properties.时间回溯;
  assert.ok(tlSchema);
  assert.deepEqual(tlSchema.properties.操作.enum, ['无', '设立存档点', '触发回溯']);
  assert.deepEqual(tlSchema.properties.主体.enum, ['', '灯塔学徒']);

  // 2) 触发回溯单命令隔离：即使同轮误填时间/地点/在场/发生的事件/新情况也全部丢弃，且正确转换数值/装备/移除
  const advanced = applyCommands(on.protocol, open0, [
    {写场景: {当前时间: '潮历072年02月01日'}},
    {确认事件: {事件ID: '出师考核', 分支ID: '未通过'}},
  ]).state;
  const iso = on.keeper.toCommands(advanced, {
    时间: {方式: '写日期', 日期: '潮历072年02月10日', 事件ID: ''},
    地点: {地标: '上城', 场景: '钟楼'},
    在场: ['白棠'],
    发生的事件: [{事件ID: '大雾之夜', 分支ID: '发生'}],
    新情况: [{事件ID: '失败脏动态', 摘要: '不应落盘', 实际参与者: ['灯塔学徒'], 结束事件串: '', 变化: []}],
    时间回溯: {
      操作: '触发回溯',
      名称: '',
      说明: '',
      摘要: '考核失败后触发回溯，记住教训。',
      主体: '灯塔学徒',
      保留变化: [
        {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '潮汐规律'},
        {路径: '角色.灯塔学徒.好感度.秦守', 操作: '增加', 值: '25'},
        {路径: '角色.灯塔学徒.装备.工具·铜扳手', 操作: '设定', 值: '完好/随身'},
        {路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '重燃'},
      ],
    },
  });
  assert.deepEqual(iso.errors, []);
  assert.equal(iso.commands.length, 1);
  assert.deepEqual(iso.commands[0], {
    触发回溯: {
      摘要: '考核失败后触发回溯，记住教训。',
      主体: '灯塔学徒',
      保留变化: [
        {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '潮汐规律'},
        {路径: '角色.灯塔学徒.好感度.秦守', 操作: '增加', 值: 25},
        {路径: '角色.灯塔学徒.装备.工具·铜扳手', 操作: '设定', 值: {状态: '完好', 位置: '随身'}},
        {路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '重燃'},
      ],
    },
  });
  const ranIso = on.keeper.run(advanced, {
    时间: {方式: '写日期', 日期: '潮历072年02月10日', 事件ID: ''},
    地点: {地标: '上城', 场景: '钟楼'},
    在场: ['白棠'],
    发生的事件: [{事件ID: '大雾之夜', 分支ID: '发生'}],
    新情况: [{事件ID: '失败脏动态', 摘要: '不应落盘', 实际参与者: ['灯塔学徒'], 结束事件串: '', 变化: []}],
    时间回溯: {
      操作: '触发回溯',
      名称: '',
      说明: '',
      摘要: '考核失败后触发回溯，记住教训。',
      主体: '灯塔学徒',
      保留变化: [
        {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '潮汐规律'},
        {路径: '角色.灯塔学徒.好感度.秦守', 操作: '增加', 值: '25'},
        {路径: '角色.灯塔学徒.装备.工具·铜扳手', 操作: '设定', 值: '完好/随身'},
        {路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '重燃'},
      ],
    },
  });
  assert.deepEqual(ranIso.失败, []);
  assert.equal(ranIso.commands.length, 1);
  assert.equal(ranIso.state.世界.当前时间, '潮历071年04月01日');
  assert.equal(ranIso.state.角色.灯塔学徒.好感度.秦守, (advanced.角色.灯塔学徒.好感度?.秦守 ?? 0) + 25);
  assert.deepEqual(ranIso.state.角色.灯塔学徒.装备['工具·铜扳手'], {状态: '完好', 位置: '随身'});
  assert.equal(ranIso.state.世界.剧情标记.灯塔状态, '重燃');
  assert.equal(ranIso.state.事件.出师考核, undefined);

  // 触发回溯缺少摘要时记录错误并返回空命令列表（同样单命令隔离）
  const emptySummary = on.keeper.toCommands(advanced, {
    时间: {方式: '写日期', 日期: '潮历073年02月20日', 事件ID: ''},
    地点: {地标: '', 场景: ''},
    在场: ['灯塔学徒', '秦守'],
    发生的事件: [],
    新情况: [],
    时间回溯: {操作: '触发回溯', 名称: '', 说明: '', 摘要: '   ', 主体: '', 保留变化: []},
  });
  assert.deepEqual(emptySummary.commands, []);
  assert.equal(emptySummary.errors.length, 1);

  // 3) 设立存档点置于本轮常规命令末尾；名称为空记错误不影响前面常规命令
  const withCp = on.keeper.toCommands(open0, {
    时间: {方式: '写日期', 日期: '潮历071年04月05日', 事件ID: ''},
    地点: {地标: '上城', 场景: '钟楼'},
    在场: ['灯塔学徒', '秦守'],
    发生的事件: [],
    新情况: [],
    时间回溯: {操作: '设立存档点', 名称: '旧码头休整', 说明: '安全节点', 摘要: '', 主体: '', 保留变化: []},
  });
  assert.deepEqual(withCp.errors, []);
  assert.equal(withCp.commands.length, 3);
  assert.deepEqual(withCp.commands.at(-1), {设立存档点: {名称: '旧码头休整', 说明: '安全节点'}});

  const badCp = on.keeper.toCommands(open0, {
    时间: {方式: '写日期', 日期: '潮历071年04月05日', 事件ID: ''},
    地点: {地标: '', 场景: ''},
    在场: ['灯塔学徒', '秦守'],
    发生的事件: [],
    新情况: [],
    时间回溯: {操作: '设立存档点', 名称: '', 说明: '', 摘要: '', 主体: '', 保留变化: []},
  });
  assert.equal(badCp.commands.length, 1);
  assert.deepEqual(badCp.commands[0], {写场景: {当前时间: '潮历071年04月05日'}});
  assert.equal(badCp.errors.length, 1);

  // 4) 未启用卡（无声明与 启用: false）的 request() 与 schema() 逐字一致，不含 时间回溯
  const offNone = await setupWorld(t, null);
  const offFalse = await setupWorld(t, {启用: false, 回溯主体: '灯塔学徒'});
  const offOpenNone = applyCommands(offNone.protocol, offNone.protocol.seal(FACE.开局), FACE.开场命令).state;
  const offOpenFalse = applyCommands(offFalse.protocol, offFalse.protocol.seal(FACE.开局), FACE.开场命令).state;
  const reqOffNone = offNone.keeper.request(offOpenNone, {narration: '海面平静。'});
  const reqOffFalse = offFalse.keeper.request(offOpenFalse, {narration: '海面平静。'});
  assert.deepEqual(reqOffNone, reqOffFalse);
  assert.equal(Object.hasOwn(reqOffNone.schema.value.properties, '时间回溯'), false);
  assert.doesNotMatch(reqOffNone.prompts[0].content, /时间回溯：|当前存档点:/);
});

test('A4：本局面板状态条、手动双按钮（3A 0 模型调用）、单向策略拦截、迷雾复原与每楼摘要', async t => {
  const {$, find} = createDomStub();
  const prevGlobals = {
    $: globalThis.$,
    SillyTavern: globalThis.SillyTavern,
    toastr: globalThis.toastr,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  });
  globalThis.$ = $;
  const toasts = [];
  globalThis.toastr = {
    success: (body, title) => toasts.push({level: 'success', title, body}),
    warning: (body, title) => toasts.push({level: 'warning', title, body}),
    error: (body, title) => toasts.push({level: 'error', title, body}),
    info: (body, title) => toasts.push({level: 'info', title, body}),
  };

  let pendingDialog = null;
  let popupResultMode = 'hold';
  globalThis.SillyTavern = {
    POPUP_TYPE: {TEXT: 1, CONFIRM: 2},
    POPUP_RESULT: {AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null},
    callGenericPopup: (element, _type, _input, options = {}) => {
      if (popupResultMode === 'auto-ok') return Promise.resolve(1);
      return new Promise((resolve, reject) => {
        pendingDialog = {
          element,
          close: async (result = 1) => {
            try {
              if (await options.onClosing?.({result}) === false) return false;
              resolve(result);
              pendingDialog = null;
              return true;
            } catch (err) { reject(err); pendingDialog = null; return true; }
          },
        };
      });
    },
  };

  const on = await setupWorld(t, DEFAULT_TIMELOOP);
  const off = await setupWorld(t, null);

  // 未启用卡不渲染 .ygg-timeloop-bar
  const offState = applyCommands(off.protocol, off.protocol.seal(FACE.开局), FACE.开场命令).state;
  const offFlow = createTimeLoopFlow({
    protocol: off.protocol, decl: off.decl, history: off.history, session: {last: {state: offState}},
    messages: () => [], recordOf: m => m?.data?.世界树, checkCompatRecord: () => ({ok: true}),
    isGeneratingOrEmptyTail: () => null, invalidateTasks: () => {}, taskFor: id => ({楼号: id}),
    enqueue: fn => fn(), store: async () => true, refresh: () => {},
    modalPopup, checkpointDialogNode, rollbackDialogNode,
  });
  assert.equal(offFlow.panelProps(offState), null);
  const offPanel = panelNode('本局', off.view.player(offState));
  assert.equal(find(offPanel, item => item.classes.includes('ygg-timeloop-bar')), undefined);

  // 启用卡：第 0 楼自动建立开局存档点，随后推进至第 2 楼确认 出师考核: 未通过
  const openRec = createOpeningDraft({
    protocol: on.protocol, catalog: on.catalog, decl: on.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare().record;
  const floor0Line = on.view.floor(floorZeroBaseline(openRec.本局), openRec.本局, openRec);
  assert.match(floor0Line.摘要, /设立存档点「开局存档点」/);

  const floor2Cmds = [
    {写场景: {当前时间: '潮历072年02月01日'}},
    {确认事件: {事件ID: '出师考核', 分支ID: '未通过'}},
  ];
  const floor2Run = applyCommands(on.protocol, openRec.本局, floor2Cmds);
  assert.deepEqual(floor2Run.失败, []);
  const chat = [
    makeAssistantMessage(0, FACE.开场白, openRec, on.manifest),
    {message_id: 1, role: 'user', message: '去参加考核', swipe_id: 0, data: {}},
    makeAssistantMessage(2, '考核未能通过。', {
      本局: floor2Run.state, 命令: floor2Cmds, 失败: [], 已写入: floor2Run.已写入,
      记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
    }, on.manifest),
  ];
  assert.equal(on.history.audit(chat).ok, true);
  assert.ok(on.worldTree.eventDetail(floor2Run.state, '出师考核', {revealAll: false}),
    '失败周目确认出师考核后迷雾视图应可见该事件');

  const session = {openingPending: false, openingSubmitting: null, integrity: null, upgrade: null, last: {state: floor2Run.state}, timeLoopPopup: null};
  let llmCalls = 0, writes = 0, busyMsg = null;
  const flow = createTimeLoopFlow({
    protocol: on.protocol, decl: on.decl, history: on.history, session,
    messages: () => chat,
    recordOf: m => m?.data?.世界树,
    checkCompatRecord: (r, m) => validateRecord(r, m, on.manifest, RECORD_FORMAT, {allowWorldbookDiff: true}),
    isGeneratingOrEmptyTail: () => busyMsg,
    invalidateTasks: () => {},
    taskFor: id => ({楼号: id}),
    enqueue: fn => fn(),
    store: async (id, rec) => {
      chat[id] = makeAssistantMessage(id, chat[id].message, rec, on.manifest);
      writes += 1;
      return true;
    },
    refresh: () => {
      const res = on.history.audit(chat);
      assert.equal(res.ok, true);
      session.last = {state: res.state};
    },
    modalPopup, checkpointDialogNode, rollbackDialogNode,
  });

  // 渲染本局面板状态条与按钮
  const panel1 = panelNode('本局', on.view.player(floor2Run.state), {timeLoop: flow.panelProps(floor2Run.state)});
  const bar1 = find(panel1, item => item.classes.includes('ygg-timeloop-bar'));
  assert.ok(bar1);
  assert.match(bar1.text(), /当前存档点：开局存档点（潮历071年04月01日 · 灯塔）/);
  assert.match(bar1.text(), /已回溯 0 次/);

  // 1) 手动点击「回溯至存档点」按钮（0 LLM 调用），撤销 出师考核 并恢复世界树迷雾
  const rbBtn = find(panel1, item => item.tag === '<button>' && item.attrs?.['data-ygg-action'] === 'rollback');
  const rbPromise = rbBtn.handlers.click({preventDefault() {}});
  assert.ok(pendingDialog);
  find(pendingDialog.element, item => item.attrs?.['data-ygg-field'] === 'rollback-summary')
    .handlers.change({target: {value: '手动回溯撤回未通过考核'}});
  assert.equal(await pendingDialog.close(1), true, JSON.stringify(toasts.at(-1)));
  const rbRes = await rbPromise;
  assert.equal(rbRes.ok, true);
  assert.equal(llmCalls, 0, '手动回溯必须为 0 次模型调用');
  assert.equal(session.last.state.世界.当前时间, '潮历071年04月01日');
  assert.equal(session.last.state.事件.出师考核, undefined);
  assert.equal(session.last.state.时间回溯.累计回溯次数, 1);
  assert.equal(on.history.audit(chat).ok, true, '手动回溯后整聊必须通过严格审计');
  assert.equal(on.worldTree.eventDetail(session.last.state, '出师考核', {revealAll: false}), null,
    '手动回溯后世界树迷雾视图应恢复未发生态');

  // 验证 view.floor() 回溯摘要、view.player() 回溯记忆分区、view.debug() 完整回溯信息
  const floor2Line = on.view.floor(openRec.本局, session.last.state, chat[2].data.世界树);
  assert.match(floor2Line.摘要, /回溯至「开局存档点」（第 1 次）/);
  const playerSections = on.view.player(session.last.state);
  const memSection = playerSections.find(s => s.标题 === '回溯记忆');
  assert.ok(memSection);
  assert.match(memSection.项[0][1], /手动回溯撤回未通过考核/);
  const panelAfterRb = panelNode('本局', playerSections, {timeLoop: flow.panelProps(session.last.state)});
  assert.match(panelAfterRb.text(), /回溯记忆/);
  assert.match(panelAfterRb.text(), /已回溯 1 次/);
  const debugSections = on.view.debug(session.last.state, []);
  const rawSec = debugSections.find(s => s.标题 === '本局原文');
  assert.match(rawSec.原文, /时间回溯:/);

  // 2) 手动点击「设立存档点」按钮（0 LLM 调用）
  const floor4Cmds = [{写场景: {当前时间: '潮历072年03月01日'}}];
  const floor4Run = applyCommands(on.protocol, session.last.state, floor4Cmds);
  assert.deepEqual(floor4Run.失败, []);
  chat.push({message_id: 3, role: 'user', message: '时间推进到次年三月', swipe_id: 0, data: {}});
  chat.push(makeAssistantMessage(4, '次年三月灯塔平静。', {
    本局: floor4Run.state, 命令: floor4Cmds, 失败: [], 已写入: floor4Run.已写入,
    记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
  }, on.manifest));
  session.last = {state: floor4Run.state};

  const panel2 = panelNode('本局', on.view.player(floor4Run.state), {timeLoop: flow.panelProps(floor4Run.state)});
  const setBtn = find(panel2, item => item.tag === '<button>' && item.attrs?.['data-ygg-action'] === 'set-checkpoint');
  const setPromise = setBtn.handlers.click({preventDefault() {}});
  assert.ok(pendingDialog);
  find(pendingDialog.element, item => item.attrs?.['data-ygg-field'] === 'checkpoint-name')
    .handlers.change({target: {value: '次年三月锚点'}});
  find(pendingDialog.element, item => item.attrs?.['data-ygg-field'] === 'checkpoint-desc')
    .handlers.change({target: {value: '风平浪静'}});
  assert.equal(await pendingDialog.close(1), true, JSON.stringify(toasts.at(-1)));
  const setRes = await setPromise;
  assert.equal(setRes.ok, true);
  assert.equal(llmCalls, 0);
  assert.equal(session.last.state.时间回溯.当前存档点.名称, '次年三月锚点');
  assert.equal(on.history.audit(chat).ok, true);
  const floor4Line = on.view.floor(chat[2].data.世界树.本局, session.last.state, chat[4].data.世界树);
  assert.match(floor4Line.摘要, /设立存档点「次年三月锚点」/);

  // 3) 非法状态 / 忙碌 / 空名称 / 单向不可逆更早时间均拦截且零写入
  const writesBeforeGuard = writes;
  busyMsg = '当前有回复正在生成';
  const busyRes = await flow.applyTimeLoopAction('设立存档点', {名称: '忙碌时'});
  assert.equal(busyRes.ok, false);
  assert.equal(writes, writesBeforeGuard);
  busyMsg = null;

  const emptyNameRes = await flow.applyTimeLoopAction('设立存档点', {名称: '   '});
  assert.equal(emptyNameRes.ok, false);
  assert.equal(writes, writesBeforeGuard);

  // 构造「当前时间早于当前存档点时间」的非法单向不可逆尝试（例如先回到更早时间再尝试设立）
  const freeWorld = await setupWorld(t, {...DEFAULT_TIMELOOP, 存档点策略: '单向不可逆前移'});
  const s0 = createOpeningDraft({
    protocol: freeWorld.protocol, catalog: freeWorld.catalog, decl: freeWorld.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare().record.本局;
  const sLate = applyCommands(freeWorld.protocol, s0, [
    {写场景: {当前时间: '潮历072年04月01日'}},
    {设立存档点: {名称: '高点存档'}},
  ]).state;
  const sEarlier = clone(sLate);
  sEarlier.世界.当前时间 = '潮历072年01月01日';
  const earlierRec = {本局: sEarlier, 命令: [], 失败: [], 已写入: [], 记账: {方式: '开场命令', 应答格式: '无', 状态: '成功', 尝试次数: 1}};
  const earlierMsg = makeAssistantMessage(0, FACE.开场白, earlierRec, freeWorld.manifest);
  let earlierWrites = 0;
  const earlierFlow = createTimeLoopFlow({
    protocol: freeWorld.protocol, decl: freeWorld.decl,
    history: {audit: () => ({ok: true, state: sEarlier}), invalidateFrom: () => {}},
    session: {openingPending: false, openingSubmitting: null, integrity: null, upgrade: null, last: {state: sEarlier}},
    messages: () => [earlierMsg],
    recordOf: m => m?.data?.世界树,
    checkCompatRecord: () => ({ok: true}),
    isGeneratingOrEmptyTail: () => null,
    invalidateTasks: () => {},
    taskFor: id => ({楼号: id}),
    enqueue: fn => fn(),
    store: async () => { earlierWrites += 1; return true; },
    refresh: () => {},
    modalPopup, checkpointDialogNode, rollbackDialogNode,
  });
  const rejectEarlier = await earlierFlow.applyTimeLoopAction('设立存档点', {名称: '更早节点'});
  assert.equal(rejectEarlier.ok, false);
  assert.equal(rejectEarlier.code, '协议.时间回溯');
  assert.equal(earlierWrites, 0, '单向不可逆策略拒绝更早存档点时必须零写入');
});

test('A5：B 级世界书升级白名单联动（含存档点新增剧情标记/角色组判 B 级并无损升级；破坏性变更仍判 C 级；旧无回溯存档兼容）', async t => {
  const v1 = await setupWorld(t, DEFAULT_TIMELOOP);
  const openRec = createOpeningDraft({
    protocol: v1.protocol, catalog: v1.catalog, decl: v1.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare().record;
  const floor2Cmds = [
    {写场景: {当前时间: '潮历071年04月05日'}},
    {触发回溯: {摘要: '验证升级兼容的回溯记忆'}},
  ];
  const floor2Run = applyCommands(v1.protocol, openRec.本局, floor2Cmds);
  assert.deepEqual(floor2Run.失败, []);
  const msgs = [
    makeAssistantMessage(0, FACE.开场白, openRec, v1.manifest),
    {message_id: 1, role: 'user', message: '回溯一次', swipe_id: 0, data: {}},
    makeAssistantMessage(2, '回到开局。', {
      本局: floor2Run.state, 命令: floor2Cmds, 失败: [], 已写入: floor2Run.已写入,
      记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
    }, v1.manifest),
  ];
  assert.equal(v1.history.audit(msgs).ok, true);

  // 新版世界书：在原基础上仅新增 1 个剧情标记 + 1 个新角色组
  const v2Root = await fixture(t);
  await fs.writeFile(path.join(v2Root, '设定', '时间回溯.yaml'), stringifyYaml(DEFAULT_TIMELOOP), 'utf8');
  const marksPath = path.join(v2Root, '设定', '剧情标记.yaml');
  await fs.writeFile(marksPath, (await fs.readFile(marksPath, 'utf8')).trimEnd() + '\n潮汐警报: [解除, 警戒]\n', 'utf8');
  // 复制一个新角色组（默认停用，不改变旧事件历史）
  const srcGroupDir = path.join(v2Root, '角色', '白棠');
  const dstGroupDir = path.join(v2Root, '角色', '航标手');
  await fs.mkdir(path.join(dstGroupDir, '档案'), {recursive: true});
  const groupYaml = parseYaml(await fs.readFile(path.join(srcGroupDir, '角色组.yaml'), 'utf8'));
  groupYaml.显示名 = '航标手';
  groupYaml.默认版本 = '航标手';
  groupYaml.默认启用 = false;
  groupYaml.版本 = [{版本ID: '航标手', 显示名: '航标手'}];
  groupYaml.档案 = [{档案ID: '航标手·常规', 适用版本: ['航标手'], 默认: true}];
  await fs.writeFile(path.join(dstGroupDir, '角色组.yaml'), stringifyYaml(groupYaml), 'utf8');
  await fs.cp(path.join(srcGroupDir, '档案', '白棠·少女期'), path.join(dstGroupDir, '档案', '航标手·常规'), {recursive: true});

  const v2Loaded = await compileWorldbook(v2Root, {fs, path});
  assert.deepEqual(v2Loaded.issues.filter(i => i.级别 === '错误'), []);
  const v2Proto = createProtocol({catalog: v2Loaded.catalog, decl: v2Loaded.decl});
  const v2Manifest = makeManifest('9'.repeat(64));
  const compat = assessWorldbookCompat({
    list: msgs,
    protocol: v2Proto,
    manifest: v2Manifest,
    recordOf: m => m?.data?.世界树,
    replayRecord,
    storedManifest,
    ownershipOf,
    recordFormat: RECORD_FORMAT,
  });
  assert.equal(compat.ok, false);
  assert.equal(compat.级别, 'B', '启用时间回溯且含存档点的旧存档在新版增补剧情标记与角色组时必须判 B 级');
  assert.ok(compat.upgrade.新增剧情标记.includes('潮汐警报=解除'));
  assert.ok(compat.upgrade.新增角色组.includes('航标手'));

  // 应用 B 级升级计划后通过严格重放
  const upgradedMsgs = clone(msgs);
  for (const step of compat.upgrade.升级计划) upgradedMsgs[step.楼号].data.世界树 = step.记录;
  const v2Audit = createHistoryAudit({protocol: v2Proto, manifest: v2Manifest}).audit(upgradedMsgs);
  assert.equal(v2Audit.ok, true);
  assert.equal(v2Audit.state.世界.剧情标记.潮汐警报, '解除');
  assert.equal(v2Audit.state.时间回溯.当前存档点.世界.剧情标记.潮汐警报, '解除');
  assert.equal(v2Audit.state.开局.角色组.航标手.启用, false);

  // 破坏性变更（存档点内已有剧情标记值变化 / 累计回溯次数变化 / 私密记忆变化）仍严格判 C 级
  const mutatedMark = clone(floor2Run.state);
  mutatedMark.时间回溯.当前存档点.世界.剧情标记.灯塔状态 = '熄灭';
  assert.equal(diffWorldbookState(floor2Run.state, mutatedMark, 2).级别, 'C');
  const mutatedCount = clone(floor2Run.state);
  mutatedCount.时间回溯.累计回溯次数 = 2;
  assert.equal(diffWorldbookState(floor2Run.state, mutatedCount, 2).级别, 'C');
  const mutatedMem = clone(floor2Run.state);
  mutatedMem.时间回溯.私密记忆[0].摘要 = '被篡改';
  assert.equal(diffWorldbookState(floor2Run.state, mutatedMem, 2).级别, 'C');

  // 创建于启用时间回溯之前的旧存档，面对仅新增 设定/时间回溯.yaml 的新世界书：无误锁（A 级）
  const legacy = await setupWorld(t, null);
  const legacyOpenRec = createOpeningDraft({
    protocol: legacy.protocol, catalog: legacy.catalog, decl: legacy.decl, defaults: FACE.开局, commands: FACE.开场命令,
  }).prepare().record;
  const legacyMsgs = [makeAssistantMessage(0, FACE.开场白, legacyOpenRec, legacy.manifest)];
  const legacyCompat = assessWorldbookCompat({
    list: legacyMsgs,
    protocol: v1.protocol,
    manifest: v1.manifest,
    recordOf: m => m?.data?.世界树,
    replayRecord,
    storedManifest,
    ownershipOf,
    recordFormat: RECORD_FORMAT,
  });
  assert.equal(legacyCompat.ok, true);
  assert.equal(legacyCompat.worldbook.级别, 'A', '旧存档不含时间回溯、新版仅新增设定/时间回溯.yaml 时应判 A 级零误锁');
});

test('A6：core/project-status.mjs 复用 core/contract.mjs 的 DECLARATION_FILES', async t => {
  assert.ok(DECLARATION_FILES.includes('时间回溯'));
  const rootWithout = await fixture(t);
  const statusWithout = await inspectProjectStatus(rootWithout);
  assert.equal(Object.hasOwn(statusWithout.各层.第1层.声明文件, '时间回溯'), true);
  assert.equal(statusWithout.各层.第1层.声明文件.时间回溯, false);

  const rootWith = await fixture(t);
  await fs.writeFile(path.join(rootWith, '设定', '时间回溯.yaml'), stringifyYaml(DEFAULT_TIMELOOP), 'utf8');
  const statusWith = await inspectProjectStatus(rootWith);
  assert.equal(statusWith.各层.第1层.声明文件.时间回溯, true);
  assert.equal(statusWith.计数.声明文件, statusWithout.计数.声明文件 + 1);
});
