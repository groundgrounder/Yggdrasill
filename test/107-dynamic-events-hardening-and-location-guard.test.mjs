import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  compileWorldbook, createProtocol, createRouter, readSettings, applyCommands, route,
  confirmDynamicEvent, writeForeshadowing, setCheckpoint, triggerRollback,
  eventStatus, pendingEvents, stringifyYaml,
} from '../core/index.mjs';
import {
  createBookkeeper, lostEffects, isBetterOutcome, canIncrementalRepair, runKeeperLoop,
} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';
import {createWorldTreeView, filterTreeSnapshot} from '../adapter/tree-view.mjs';
import {fixture, project} from './helpers.mjs';

function makeDay(dayNum, month = 1, year = 72) {
  return `潮历${String(year).padStart(3, '0')}年${String(month).padStart(2, '0')}月${String(dayNum).padStart(2, '0')}日`;
}

function makePresetEvent(id, {
  title = id,
  earliest = makeDay(5),
  latest = makeDay(10),
  policy = '自动确认',
  core = ['白棠'],
  places = [],
  gate = null,
} = {}) {
  return {
    id,
    内容: {
      事件ID: id,
      事件标题: title,
      事件概要: `${title}概要。`,
      主类型: '日常',
      标签: ['雾港'],
      事件结果: ['关系变动'],
      触发时间: {最早: earliest, 最晚: latest},
      确认策略: policy,
      核心参与者: core,
      ...(places.length ? {地点: places} : {}),
      ...(gate ? {门槛: gate} : {}),
      默认分支: '发生',
      分支: [{分支ID: '发生', 分支条件: '条件成立时发生。', 分支结果: `${title}发生。`, 变化: []}],
    },
    角色位置: [],
  };
}

async function setupEnv(t, {extraEvents = [], timeLoop = null, routerSettings = {}} = {}) {
  const root = await fixture(t);
  if (timeLoop !== null) {
    await fs.writeFile(path.join(root, '设定', '时间回溯.yaml'), stringifyYaml(timeLoop), 'utf8');
  }
  const loaded = await compileWorldbook(root, {fs, path});
  assert.deepEqual(loaded.issues.filter(item => item.级别 === '错误'), []);
  const catalog = structuredClone(loaded.catalog);
  for (const ev of extraEvents) catalog.events.push(ev);
  const decl = loaded.decl;
  const baseSettings = await readSettings(path.dirname(root), {fs, path, decl});
  const settings = {...baseSettings, ...routerSettings};
  const protocol = createProtocol({catalog, decl});
  const templates = {
    变量更新规则: await fs.readFile(path.join(project, 'templates', '变量更新规则.txt'), 'utf8'),
    角色通用约束: await fs.readFile(path.join(project, 'templates', '角色通用约束.txt'), 'utf8'),
    扮演准则: await fs.readFile(path.join(project, 'templates', '扮演准则.txt'), 'utf8'),
  };
  const router = createRouter({catalog, decl, protocol, settings, templates});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});
  const treeView = createWorldTreeView({protocol, catalog, decl});
  return {root, catalog, decl, protocol, router, keeper, view, treeView};
}

const emptyResult = (patch = {}) => ({
  时间: {方式: '不变', 日期: '', 事件ID: ''},
  地点: {地标: '', 场景: ''},
  在场: ['灯塔学徒', '秦守'],
  发生的事件: [],
  新情况: [],
  动态伏笔: [],
  ...patch,
});

test('YG-DYN-03-A2：方案 A 核心参与者在场异地物理防分身、上下级包含放行、离场自主性与初见 none 门槛', async t => {
  const env = await setupEnv(t, {
    extraEvents: [
      makePresetEvent('码头白棠交易', {
        title: '码头白棠交易',
        earliest: makeDay(5),
        latest: makeDay(10),
        policy: '自动确认',
        core: ['白棠'],
        places: ['码头区'],
      }),
      makePresetEvent('雾港全港巡检', {
        title: '雾港全港巡检',
        earliest: makeDay(5),
        latest: makeDay(10),
        policy: '自动确认',
        core: ['白棠'],
        places: ['雾港'],
      }),
      makePresetEvent('灯塔夜查', {
        title: '灯塔夜查',
        earliest: makeDay(5),
        latest: makeDay(10),
        policy: '自动确认',
        core: ['白棠'],
        places: ['灯塔'],
      }),
      makePresetEvent('白棠初见码头', {
        title: '白棠初见码头',
        earliest: makeDay(12),
        latest: makeDay(15),
        policy: '自动确认',
        core: ['白棠'],
        places: ['码头区'],
        gate: {none: [{角色已出场: {角色组ID: '白棠'}}]},
      }),
      makePresetEvent('白棠后续离场行动', {
        title: '白棠后续离场行动',
        earliest: makeDay(12),
        latest: makeDay(15),
        policy: '自动确认',
        core: ['白棠'],
        places: ['商会馆'],
      }),
    ],
  });

  // 1. 玩家带白棠同行于互不相交地标 上城（与 码头区/灯塔 均互不相交）
  let state = env.protocol.seal({开局时间: makeDay(1)});
  state = applyCommands(env.protocol, state, [
    {确认初始化: {角色组ID: '白棠'}},
    {写场景: {当前时间: makeDay(6), 当前地点: {地标: '上城', 场景: '石阶'}, 在场: {白棠: true}}},
  ]).state;

  const conflictStatus = eventStatus(env.protocol, state, '码头白棠交易');
  assert.equal(conflictStatus.状态, '不适用');
  assert.equal(conflictStatus.原因, '核心参与者正与玩家同行于别处');

  // 不进 route() 候选，但落入 bookkeeper.upcoming().blocked 且事实区附明确原因
  const routedConflict = route(env.router, state, ['上城的风很静。']);
  assert.ok(!(routedConflict.context.事件?.候选 ?? []).some(item => item.事件ID === '码头白棠交易'));
  const scope = env.keeper.upcoming(state);
  assert.ok(scope.blocked.some(item => item.event.id === '码头白棠交易'));
  const reqConflict = env.keeper.request(state, {narration: '与白棠同行在上城。'});
  assert.match(reqConflict.prompts[0].content, /核心参与者正与玩家同行于别处/);

  // 上级包含（玩家在 上城，事件地点为 雾港，上城 ⊂ 雾港）正常放行
  assert.equal(eventStatus(env.protocol, state, '雾港全港巡检').状态, '候选');
  assert.ok((routedConflict.context.事件?.候选 ?? []).some(item => item.事件ID === '雾港全港巡检'));

  // 下级包含（玩家在 雾港，事件地点为 灯塔，灯塔 ⊂ 雾港）正常放行
  const atParent = applyCommands(env.protocol, state, [
    {写场景: {当前地点: {地标: '雾港', 场景: '主街'}}},
  ]).state;
  assert.equal(eventStatus(env.protocol, atParent, '灯塔夜查').状态, '候选');
  assert.equal(eventStatus(env.protocol, atParent, '码头白棠交易').状态, '候选');

  // 2. 玩家带白棠一直停留在异地 上城 至窗口过期（05-11 > 05-10）：自动确认不得后台分身补登，而是转为 已排除
  const expiredWhileTogether = applyCommands(env.protocol, state, [
    {写场景: {当前时间: makeDay(11)}},
  ]).state;
  assert.equal(Object.hasOwn(expiredWhileTogether.事件, '码头白棠交易'), false);
  assert.ok(!pendingEvents(env.protocol, expiredWhileTogether).some(item => item.事件ID === '码头白棠交易'));
  assert.equal(eventStatus(env.protocol, expiredWhileTogether, '码头白棠交易').状态, '已排除');
  // 同行在 上城（雾港下级）的 雾港全港巡检 越期仍正常自动确认
  assert.equal(expiredWhileTogether.事件.雾港全港巡检?.状态, 1);

  // 3. 白棠离场（在场: false，其 所在 仍记为 上城）：立刻恢复完整幕后自主性，异地事件照常成为候选并自动确认
  const afterLeft = applyCommands(env.protocol, expiredWhileTogether, [
    {写场景: {当前时间: makeDay(13), 在场: {白棠: false}}},
  ]).state;
  assert.equal(afterLeft.角色.白棠.所在, '上城', '白棠离场后所在记录在异地 上城');
  assert.equal(eventStatus(env.protocol, afterLeft, '白棠后续离场行动').状态, '候选',
    '离场后不按 所在 锁死，商会馆 事件照常可触发');

  // 带 none: [角色已出场] 的初见事件：白棠已提前出场，即使离场也永不重复触发
  assert.equal(eventStatus(env.protocol, afterLeft, '白棠初见码头').状态, '不适用');

  // 推进时间越过 05-15：离场后的 白棠后续离场行动 正常后台自动确认，而 白棠初见码头 转为已排除
  const afterOffstageWindow = applyCommands(env.protocol, afterLeft, [
    {写场景: {当前时间: makeDay(16)}},
  ]).state;
  assert.equal(afterOffstageWindow.事件.白棠后续离场行动?.状态, 1, '离场 NPC 后续异地自动确认事件应正常触发');
  assert.equal(Object.hasOwn(afterOffstageWindow.事件, '白棠初见码头'), false, '初见事件不得在提前见面后重复触发');
  assert.equal(eventStatus(env.protocol, afterOffstageWindow, '白棠初见码头').状态, '已排除');
});

test('YG-DYN-03-A3：同日动态按写入逆序保序、世界级动态准入近期动态、离场个人动态略过与实际参与者透传', async t => {
  const env = await setupEnv(t);
  let state = env.protocol.seal({开局时间: makeDay(1)});
  state = applyCommands(env.protocol, state, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
  ]).state;

  // 1. 同日连记 3 条动态事件（码点顺序 '甲_早' < '乙_中' < '丙_晚'，写入顺序也是 甲 -> 乙 -> 丙）
  // 校验：选入最新写入的 '丙_晚' 与 '乙_中'，且审计选入顺序严格为 ['丙_晚', '乙_中']（不受码点倒挂）
  for (const [id, summary] of [
    ['甲_早', '清晨检查雾号。'],
    ['乙_中', '午间修补灯芯。'],
    ['丙_晚', '傍晚记录潮位。'],
  ]) {
    state = confirmDynamicEvent(env.protocol, state, {
      事件ID: id,
      摘要: summary,
      实际参与者: ['灯塔学徒'],
      变化: [],
    }).state;
  }
  const rSameDay = route(env.router, state, ['夜色平静。']);
  const recentOrder = rSameDay.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID);
  assert.deepEqual(recentOrder, ['丙_晚', '乙_中'], '同日动态事件应严格按写入逆序选入');

  // 动态事件 historyItem 透传非空 实际参与者
  const pickedBing = rSameDay.context.事件.已确认经历.find(item => item.事件ID === '丙_晚');
  assert.deepEqual(pickedBing.实际参与者, ['灯塔学徒']);

  // 2. 新一日先记 1 条世界级动态事件（实际参与者: []）+ 1 条在场动态事件 + 1 条离场个人动态事件
  state = applyCommands(env.protocol, state, [{写场景: {当前时间: makeDay(2)}}]).state;
  state = confirmDynamicEvent(env.protocol, state, {
    事件ID: '全城宵禁',
    摘要: '港务署颁布全城宵禁令。',
    实际参与者: [],
    变化: [],
  }).state;
  state = confirmDynamicEvent(env.protocol, state, {
    事件ID: '灯室议事',
    摘要: '与秦守商讨宵禁应对方案。',
    实际参与者: ['玩家', '秦守'],
    变化: [],
  }).state;
  state = confirmDynamicEvent(env.protocol, state, {
    事件ID: '白棠独行',
    摘要: '白棠独自在商会整理账册。',
    实际参与者: ['白棠'],
    变化: [],
  }).state;

  const rWorldMix = route(env.router, state, ['外头隐约传来梆子声。']);
  const mixRecent = rWorldMix.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID);
  assert.deepEqual(mixRecent, ['灯室议事', '全城宵禁'],
    '同日内有在场参与者的动态优先于无参与者世界级动态，二者共占 近期动态');
  assert.equal(rWorldMix.audit.经历.略过.find(item => item.事件ID === '白棠独行')?.原因, '无关联',
    '指定了非在场参与者的个人动态仍应略过');

  const worldItem = rWorldMix.context.事件.已确认经历.find(item => item.事件ID === '全城宵禁');
  assert.equal(Object.hasOwn(worldItem, '实际参与者'), false, '实际参与者为空列表时应省略 实际参与者 键');
  const presentItem = rWorldMix.context.事件.已确认经历.find(item => item.事件ID === '灯室议事');
  assert.deepEqual(presentItem.实际参与者, ['玩家', '秦守']);
});

test('YG-DYN-03-A4-1：记账 P0 近期动态事件事实（最多 8 条逆序/空省略）与防撞名拦截（含同轮自撞）', async t => {
  const env = await setupEnv(t);
  let state = env.protocol.seal({开局时间: makeDay(1)});
  state = applyCommands(env.protocol, state, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
  ]).state;

  // 1. 无动态事件时 facts 省略 近期动态事件，RULES 含防撞名/伏笔联动/同地标换场景指引
  const reqEmpty = env.keeper.request(state, {narration: '海面平静。'});
  assert.doesNotMatch(reqEmpty.prompts[0].content, /近期动态事件:/);
  assert.match(reqEmpty.prompts[0].content, /已在“近期动态事件”记录过的同一件事勿重复建新事件或复用旧事件ID/);
  assert.match(reqEmpty.prompts[0].content, /动态伏笔兑现并产生长期后果时/);
  assert.match(reqEmpty.prompts[0].content, /若同一地标内切换具体场景/);

  // 2. 连记 10 条动态事件：facts 按写入逆序仅保留最新 8 条（动事10 → 动事03）
  for (let i = 1; i <= 10; i++) {
    state = confirmDynamicEvent(env.protocol, state, {
      事件ID: `动事${String(i).padStart(2, '0')}`,
      摘要: `第 ${i} 条动态事件摘要。`,
      实际参与者: ['灯塔学徒'],
      地点: '灯塔',
      变化: [],
    }).state;
  }
  const reqFull = env.keeper.request(state, {narration: '继续巡检。'});
  const sysPrompt = reqFull.prompts[0].content;
  assert.match(sysPrompt, /近期动态事件:/);
  assert.match(sysPrompt, /事件ID: 动事10/);
  assert.match(sysPrompt, /事件ID: 动事03/);
  assert.doesNotMatch(sysPrompt, /事件ID: 动事02/);
  assert.doesNotMatch(sysPrompt, /事件ID: 动事01/);
  assert.ok(sysPrompt.indexOf('事件ID: 动事10') < sysPrompt.indexOf('事件ID: 动事09'), '近期动态事件应按写入逆序排列');

  // 3. toCommands() 拦截已有动态事件撞名 + 同轮自撞，不拖垮同轮其余合法命令，杜绝静默丢 变化
  const conv = env.keeper.toCommands(state, emptyResult({
    新情况: [
      {
        事件ID: '动事10',
        摘要: '试图复用旧事件ID写入重要变化。',
        实际参与者: ['秦守'],
        结束事件串: '',
        关键词: [],
        变化: [{路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '熄灭'}],
      },
      {
        事件ID: '全新事件甲',
        摘要: '第一次合法出现。',
        实际参与者: ['秦守'],
        结束事件串: '',
        关键词: [],
        变化: [{路径: '角色.秦守.关系.灯塔学徒', 操作: '设定', 值: '疏远'}],
      },
      {
        事件ID: '全新事件甲',
        摘要: '同轮第二次重名自撞。',
        实际参与者: ['秦守'],
        结束事件串: '',
        关键词: [],
        变化: [{路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '熄灭'}],
      },
    ],
  }));
  assert.equal(conv.errors.length, 2);
  assert.match(conv.errors[0], /新情况的事件ID已存在：动事10/);
  assert.match(conv.errors[1], /新情况的事件ID已存在：全新事件甲/);
  assert.equal(conv.commands.length, 1);
  assert.equal(conv.commands[0].动态事件.事件ID, '全新事件甲');
  const applied = applyCommands(env.protocol, state, conv.commands);
  assert.deepEqual(applied.失败, []);
  assert.equal(applied.state.角色.秦守.关系.灯塔学徒, '疏远');
});

test('YG-DYN-03-A4-2：记账 P1 防倒退（动态事件删变化 / 更新伏笔丢字段）与 canIncrementalRepair 边界', async t => {
  const env = await setupEnv(t);
  let base = env.protocol.seal({开局时间: makeDay(1)});
  base = applyCommands(env.protocol, base, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
    {动态伏笔: {操作: '新增', 伏笔ID: '灯油密账', 内容: '原内容', 相关地点: ['灯塔']}},
  ]).state;

  // 1. 场景 A：best 写入动态事件并带 变化（剧情标记 + 关系 + 体貌变化 + 存亡）+ 一条坏项；
  //    candidate 保留同一个 动态事件 ID（已写入仍命中）却把 变化 删成 [] 且去掉坏项（失败数更少）。
  const bestPayload = emptyResult({
    新情况: [
      {
        事件ID: '灯室剧变',
        摘要: '灯塔熄灭，秦守负伤且与学徒反目。',
        实际参与者: ['秦守', '灯塔学徒'],
        结束事件串: '',
        关键词: [],
        变化: [
          {路径: '世界.剧情标记.灯塔状态', 操作: '设定', 值: '熄灭'},
          {路径: '世界.天气', 操作: '设定', 值: '风暴'},
          {路径: '角色.秦守.关系.灯塔学徒', 操作: '设定', 值: '疏远'},
          {路径: '角色.秦守.体貌变化', 操作: '新增', 值: '左臂烫伤'},
          {路径: '角色.秦守.装备.工具·铜扳手', 操作: '设定', 值: '破损/随身'},
          {路径: '角色.白棠.存亡', 操作: '设定', 值: '退场'},
        ],
      },
      {
        事件ID: '坏路径项',
        摘要: '触发协议错误。',
        实际参与者: ['秦守'],
        结束事件串: '',
        关键词: [],
        变化: [{路径: '角色.秦守.姓名', 操作: '设定', 值: 'x'}],
      },
    ],
  });
  const regressedPayload = emptyResult({
    新情况: [
      {
        事件ID: '灯室剧变',
        摘要: '灯塔熄灭，秦守负伤且与学徒反目。',
        实际参与者: ['秦守', '灯塔学徒'],
        结束事件串: '',
        关键词: [],
        变化: [],
      },
    ],
  });

  const bestOutcome = env.keeper.run(base, bestPayload);
  const regressedOutcome = env.keeper.run(base, regressedPayload);
  assert.equal(bestOutcome.失败.length, 1);
  assert.equal(regressedOutcome.失败.length, 0);
  const lost1 = lostEffects(regressedOutcome, bestOutcome, base);
  assert.ok(lost1.some(item => item.includes('世界.剧情标记.灯塔状态退回原值')), `应捕捉剧情标记退化：${lost1}`);
  assert.ok(lost1.some(item => item.includes('世界.天气退回原值')), `应捕捉世界变量退化：${lost1}`);
  assert.ok(lost1.some(item => item.includes('角色.秦守.关系.灯塔学徒退回原值')), `应捕捉关系退化：${lost1}`);
  assert.ok(lost1.some(item => item.includes('角色.秦守.体貌变化退回原值')), `应捕捉体貌变化退化：${lost1}`);
  assert.ok(lost1.some(item => item.includes('角色.秦守.装备.工具·铜扳手退回原值')), `应捕捉装备退化：${lost1}`);
  assert.ok(lost1.some(item => item.includes('角色.白棠.存亡退回原值')), `应捕捉存亡退化：${lost1}`);
  assert.equal(isBetterOutcome(regressedOutcome, bestOutcome, base), false, '删空动态事件 变化 绝不得覆盖 best');

  // 端到端 runKeeperLoop 验证保留 best
  let callIdx = 0;
  const loop = await runKeeperLoop({
    keeper: env.keeper,
    base,
    input: '',
    narration: '灯塔熄灭。',
    config: {方式: '同一模型', 应答格式: '提示词'},
    attempts: 2,
    call: async () => JSON.stringify(callIdx++ === 0 ? bestPayload : regressedPayload),
  });
  assert.equal(loop.best.outcome.state.世界.剧情标记.灯塔状态, '熄灭');

  // 2. 场景 B：best 更新伏笔 内容 + 预计时间 + 相关地点（夹带坏伏笔项）；
  //    candidate 保留更新伏笔 内容 但丢掉 预计时间（已写入仍含 更新伏笔：灯油密账）。
  const bestFs = env.keeper.run(base, emptyResult({
    动态伏笔: [
      {操作: '更新', 伏笔ID: '灯油密账', 内容: '改到码头核对', 相关角色: [], 相关地点: ['码头区'], 预计时间: makeDay(12), 结果: ''},
      {操作: '完结', 伏笔ID: '不存在伏笔', 内容: '', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''},
    ],
  }));
  const regressedFs = env.keeper.run(base, emptyResult({
    动态伏笔: [
      {操作: '更新', 伏笔ID: '灯油密账', 内容: '改到码头核对', 相关角色: [], 相关地点: ['码头区'], 预计时间: '', 结果: ''},
    ],
  }));
  const lostFs = lostEffects(regressedFs, bestFs, base);
  assert.ok(lostFs.includes('动态伏笔.灯油密账退回原状态'), `应捕捉更新伏笔丢字段退化：${lostFs}`);
  assert.equal(isBetterOutcome(regressedFs, bestFs, base), false);

  const revertedAllFs = env.keeper.run(base, emptyResult({}));
  const lostAllFs = lostEffects(revertedAllFs, bestFs, base);
  assert.ok(lostAllFs.includes('动态伏笔退回原状态'), `整表退回原状态应捕捉：${lostAllFs}`);
  assert.ok(lostAllFs.includes('动态伏笔.灯油密账退回原状态'));

  // 3. canIncrementalRepair 边界
  const baseRec = {命令: [{写场景: {当前地点: {地标: '灯塔', 场景: '塔顶'}}}]};
  assert.equal(canIncrementalRepair({
    ...baseRec,
    失败: [{命令: '记账', 错误码: '记账.结果', 说明: '动态伏笔预计时间不合法：2026-01-01（伏笔ID：密约）'}],
  }), true, '动态伏笔预计时间不合法应允许增量修补');

  for (const [label, failItem] of [
    ['场景日期不合法', {命令: '记账', 错误码: '记账.结果', 说明: '日期不合法：坏日期'}],
    ['时间事件不存在', {命令: '记账', 错误码: '记账.结果', 说明: '时间所引的事件不存在：幽灵事件'}],
    ['时间早于当前', {命令: '记账', 错误码: '记账.结果', 说明: '时间早于当前：潮历070年01月01日'}],
    ['触发回溯转换失败', {命令: '记账', 错误码: '记账.结果', 说明: '触发回溯缺少非空的摘要'}],
    ['设立存档点转换失败', {命令: '记账', 错误码: '记账.结果', 说明: '设立存档点缺少非空的名称'}],
    ['触发回溯协议失败', {序号: 1, 命令: '触发回溯', 错误码: '协议.时间回溯', 说明: '尚未设立存档点'}],
    ['设立存档点协议失败', {序号: 1, 命令: '设立存档点', 错误码: '协议.时间回溯', 说明: '策略禁止回退'}],
  ]) {
    assert.equal(canIncrementalRepair({...baseRec, 失败: [failItem]}), false, `${label} 不得走增量修补`);
  }
});

test('YG-DYN-03-A4-3：记账 P2 同地标留空切换子场景与无变化不冗余产出', async t => {
  const env = await setupEnv(t);
  let state = env.protocol.seal({开局时间: makeDay(1)});
  state = applyCommands(env.protocol, state, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
  ]).state;

  // 地标留空 + 新场景短语 -> 沿用当前合法地标产出 写场景
  const switchConv = env.keeper.toCommands(state, emptyResult({
    地点: {地标: '', 场景: ' 塔底仓库 '},
  }));
  assert.deepEqual(switchConv.errors, []);
  assert.deepEqual(switchConv.commands, [{写场景: {当前地点: {地标: '灯塔', 场景: '塔底仓库'}}}]);

  // 与当前场景相同 -> 不冗余产出
  const sameConv = env.keeper.toCommands(state, emptyResult({
    地点: {地标: '', 场景: '值守室'},
  }));
  assert.deepEqual(sameConv.errors, []);
  assert.deepEqual(sameConv.commands, []);

  // 空白场景 -> 不产出
  const blankConv = env.keeper.toCommands(state, emptyResult({
    地点: {地标: '', 场景: '   '},
  }));
  assert.deepEqual(blankConv.commands, []);
});

test('YG-DYN-03-A4-4：回溯楼层摘要防伏笔误报、经历地标标注、世界树动态字段透传与图鉴解锁、NARRATOR_RULES 轻提醒', async t => {
  const env = await setupEnv(t, {
    timeLoop: {
      启用: true,
      回溯主体: ['玩家'],
      存档点策略: '单向不可逆前移',
      跨周目保留字段: ['角色.<主体>.知识'],
    },
  });

  // 1. 回溯楼层 view.floor() 不误报撤销/恢复的伏笔为完结/新增
  let s0 = env.protocol.seal({开局时间: makeDay(1)});
  s0 = applyCommands(env.protocol, s0, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true}}},
    {动态伏笔: {操作: '新增', 伏笔ID: '存档旧线索', 内容: '存档点之前就存在的线索。'}},
  ]).state;
  const sCp = setCheckpoint(env.protocol, s0, {名称: '灯塔锚点'}).state;

  // 失败周目中完结 存档旧线索 并新增 失败周目线索
  const sFail = applyCommands(env.protocol, sCp, [
    {写场景: {当前时间: makeDay(3)}},
    {动态伏笔: {操作: '完结', 伏笔ID: '存档旧线索'}},
    {动态伏笔: {操作: '新增', 伏笔ID: '失败周目线索', 内容: '将在回溯时撤销。'}},
  ]).state;
  const sRolled = triggerRollback(env.protocol, sFail, {摘要: '回到灯塔锚点重试。'}).state;

  const rollbackFloor = env.view.floor(sFail, sRolled, {命令: [{触发回溯: {摘要: '回到灯塔锚点重试。'}}], 失败: [], 已写入: []});
  assert.match(rollbackFloor.摘要, /回溯至「灯塔锚点」（第 1 次）/);
  assert.doesNotMatch(rollbackFloor.摘要, /完结伏笔/, '回溯楼层不得把撤销的失败周目伏笔误报为完结伏笔');
  assert.doesNotMatch(rollbackFloor.摘要, /新增伏笔/, '回溯楼层不得把恢复的存档点伏笔误报为新增伏笔');
  assert.equal(rollbackFloor.详情.some(([k]) => k === '动态伏笔'), false);

  // 普通非回溯楼层仍正常报告动态伏笔变更
  const normalFloor = env.view.floor(sCp, sFail, {命令: [], 失败: [], 已写入: ['完结伏笔：存档旧线索', '新增伏笔：失败周目线索']});
  assert.match(normalFloor.摘要, /新增伏笔「失败周目线索」/);
  assert.match(normalFloor.摘要, /完结伏笔「存档旧线索」/);

  // 2. view.player()「经历」对带 地点 动态事件附注 〔地标〕，无 地点 不附注
  let sDyn = confirmDynamicEvent(env.protocol, sRolled, {
    事件ID: '商会密谈',
    摘要: '在商会馆密室拿到旧航道图。',
    实际参与者: ['玩家'],
    地点: '商会馆',
    关键词: ['航道图', '密室'],
    变化: [],
  }).state;
  sDyn = confirmDynamicEvent(env.protocol, sDyn, {
    事件ID: '海上异象',
    摘要: '远海浮现幽蓝雾光。',
    实际参与者: [],
    变化: [],
  }).state;

  const playerSections = env.view.player(sDyn);
  const historySec = playerSections.find(sec => sec.标题 === '经历');
  assert.ok(historySec);
  assert.ok(historySec.项.some(([, text]) => text === '在商会馆密室拿到旧航道图。〔商会馆〕'));
  assert.ok(historySec.项.some(([, text]) => text === '远海浮现幽蓝雾光。'));

  // 3. tree-view.mjs 透传动态事件 地点/关键词、支持按地点/关键词搜索、且将动态事件 地点 纳入地点图鉴解锁
  const fogSnap = env.treeView.snapshot(sDyn, {revealAll: false});
  const dynWithPlace = fogSnap.主树.动态事件.find(item => item.事件ID === '商会密谈');
  const dynNoPlace = fogSnap.主树.动态事件.find(item => item.事件ID === '海上异象');
  assert.equal(dynWithPlace.地点, '商会馆');
  assert.deepEqual(dynWithPlace.关键词, ['航道图', '密室']);
  assert.equal(dynNoPlace.地点, null);
  assert.deepEqual(dynNoPlace.关键词, []);

  const detailWithPlace = env.treeView.eventDetail(sDyn, '商会密谈', {revealAll: false});
  assert.equal(detailWithPlace.地点, '商会馆');
  assert.deepEqual(detailWithPlace.关键词, ['航道图', '密室']);

  // filterTreeSnapshot 支持按动态事件 地点 与 关键词 检索
  assert.equal(filterTreeSnapshot(fogSnap, {query: '航道图'}).动态事件.length, 1);
  assert.equal(filterTreeSnapshot(fogSnap, {query: '商会馆'}).动态事件.some(item => item.事件ID === '商会密谈'), true);

  // buildDiscoveredEntries() 解锁 商会馆 及其上级 上城（玩家此刻人在 灯塔，从未去过 商会馆 或 上城）
  const locLib = fogSnap.条目图鉴.库.find(lib => lib.库名 === '地点');
  const unlockedIds = locLib.条目.map(item => item.条目ID);
  assert.ok(unlockedIds.includes('商会馆'), `动态事件地点 商会馆 应解锁地点图鉴：${unlockedIds}`);
  assert.ok(unlockedIds.includes('上城'), `动态事件地点上级 上城 应随上级链解锁：${unlockedIds}`);

  // 4. adapter/runtime.mjs NARRATOR_RULES 包含动态伏笔自然推进轻提醒且不要求写命令
  const runtimeSrc = await fs.readFile(path.join(project, 'adapter', 'runtime.mjs'), 'utf8');
  const ruleLine = runtimeSrc.match(/const NARRATOR_RULES = `([^`]+)`;/u)?.[1] ?? '';
  assert.ok(ruleLine.includes('“动态伏笔”中标为已到期或与当前场景相呼应的线索可自然推进或兑现，不生硬抢戏。'));
  assert.match(ruleLine, /也不写 <命令>/);
});
