import {test, assert, fs, path, project} from './helpers.mjs';
import {loadProtocol, S, W, D, time} from './protocol-helpers.mjs';
import {loadRouting, R0, messages, templates} from './router-helpers.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {createRouter, route} from '../core/router.mjs';
import {createOpeningDraft, requiredOpeningGroups} from '../adapter/opening.mjs';

function makePresetEvent(id, {title = id, latest = '潮历071年04月05日', participants = [], places = [], gate = null, branches = null} = {}) {
  return {
    id,
    内容: {
      事件ID: id,
      事件标题: title,
      事件概要: `${title}概要。`,
      主类型: '日常',
      标签: ['雾港'],
      事件结果: ['关系变动'],
      触发时间: {最早: latest, 最晚: latest},
      确认策略: '自动确认',
      核心参与者: participants,
      ...(places.length ? {地点: places} : {}),
      ...(gate ? {门槛: gate} : {}),
      默认分支: '发生',
      分支: branches ?? [{分支ID: '发生', 分支条件: '自然发生。', 分支结果: `${title}发生。`, 变化: []}],
    },
    角色位置: [],
  };
}

test('YG-FIX-08-A2a：多跳传递前置、分支专属门槛与布尔极性精确提取（含环路保护）', () => {
  const groups = ['甲角', '乙角', '丙角', '丁角', '戊角', '己角', '庚角', '辛角', '壬角', '癸角'].map(id => ({id}));

  // 1. 三跳传递前置：事件甲 -> 事件乙 -> 事件丙 + 根事件/传递前置事件各自 角色启用 门槛依赖
  const chainCatalog = {
    groups,
    events: [
      {id: '事件丙', 内容: {事件标题: '起雾前夜', 核心参与者: ['丙角'], 门槛: {角色启用: {角色组ID: '戊角'}}}},
      {id: '事件乙', 内容: {事件标题: '钟楼失火', 核心参与者: ['乙角'], 门槛: {事件确认: {事件ID: '事件丙'}}}},
      {id: '事件甲', 内容: {事件标题: '港口戒严', 核心参与者: ['甲角'], 门槛: {all: [
        {事件确认: {事件ID: '事件乙'}},
        {角色启用: {角色组ID: '丁角'}},
      ]}}},
    ],
    openingPlans: [{id: '主方案', 内容: {历史选择: {事件甲: '封港'}}}],
  };
  const chainRequired = requiredOpeningGroups({catalog: chainCatalog, planID: '主方案'});
  assert.deepEqual(chainRequired.甲角, ['前置历史事件「港口戒严」核心参与者']);
  assert.deepEqual(chainRequired.丁角, ['前置历史事件「港口戒严」门槛依赖']);
  assert.deepEqual(chainRequired.乙角, ['前置历史事件「港口戒严」依赖的「钟楼失火」核心参与者']);
  assert.deepEqual(chainRequired.丙角, ['前置历史事件「港口戒严」依赖的「起雾前夜」核心参与者']);
  assert.deepEqual(chainRequired.戊角, ['前置历史事件「港口戒严」依赖的「起雾前夜」门槛依赖']);
  assert.equal(chainRequired.己角, undefined);

  // 2. 分支专属门槛（根事件分支 + 上游指定分支ID + history 指定分支ID）
  const branchCatalog = {
    groups,
    events: [
      {id: '深层事件', 内容: {事件标题: '暗渠密道', 核心参与者: ['己角']}},
      {id: '中转事件', 内容: {
        事件标题: '夜巡盘查',
        核心参与者: ['乙角'],
        分支: [
          {分支ID: '深查', 门槛: {事件确认: {事件ID: '深层事件'}}},
          {分支ID: '放行'},
        ],
      }},
      {id: '根事件', 内容: {
        事件标题: '商船靠岸',
        核心参与者: ['甲角'],
        分支: [
          {分支ID: '严查', 门槛: {all: [{事件确认: {事件ID: '中转事件', 分支ID: '深查'}}, {角色启用: {角色组ID: '丁角'}}]}},
          {分支ID: '常例', 门槛: {事件确认: {事件ID: '中转事件'}}},
          {分支ID: '免检'},
        ],
      }},
    ],
    openingPlans: [],
  };
  // 选中 严查：触发根分支门槛（丁角 + 中转事件.深查 -> 深层事件.己角）
  const strictBranch = requiredOpeningGroups({catalog: branchCatalog, choiceOverrides: {根事件: '严查'}});
  assert.deepEqual(strictBranch.甲角, ['前置历史事件「商船靠岸」核心参与者']);
  assert.deepEqual(strictBranch.丁角, ['前置历史事件「商船靠岸」门槛依赖']);
  assert.deepEqual(strictBranch.乙角, ['前置历史事件「商船靠岸」依赖的「夜巡盘查」核心参与者']);
  assert.deepEqual(strictBranch.己角, ['前置历史事件「商船靠岸」依赖的「暗渠密道」核心参与者']);

  // 选中 免检 或 未发生：不触发分支专属门槛
  const relaxedBranch = requiredOpeningGroups({catalog: branchCatalog, choiceOverrides: {根事件: '免检'}});
  assert.deepEqual(relaxedBranch.甲角, ['前置历史事件「商船靠岸」核心参与者']);
  assert.equal(relaxedBranch.丁角, undefined);
  assert.equal(relaxedBranch.乙角, undefined);
  assert.equal(relaxedBranch.己角, undefined);

  const notHappened = requiredOpeningGroups({catalog: branchCatalog, choiceOverrides: {根事件: '未发生'}});
  assert.deepEqual(Object.keys(notHappened), []);

  // 选中 常例（不指定中转分支）且 history 未选 深查：锁定 乙角，不误锁 己角
  const normalNoDeep = requiredOpeningGroups({catalog: branchCatalog, choiceOverrides: {根事件: '常例'}});
  assert.ok(normalNoDeep.乙角?.includes('前置历史事件「商船靠岸」依赖的「夜巡盘查」核心参与者'));
  assert.equal(normalNoDeep.己角, undefined);

  // 选中 常例 且 history[中转事件] === '深查'：同步展开 中转事件.深查 门槛，锁定 己角
  const normalWithDeep = requiredOpeningGroups({
    catalog: branchCatalog,
    choiceOverrides: {根事件: '常例', 中转事件: '深查'},
  });
  assert.ok(normalWithDeep.己角?.includes('前置历史事件「商船靠岸」依赖的「暗渠密道」核心参与者'));

  // 3. 布尔极性：all 并集 / any 无交集不误锁 / any 单分支退化 / any 共有交集锁定 / none 排斥与双重否定 / 德摩根等价
  const boolCatalog = {
    groups,
    events: [
      {id: '支甲', 内容: {事件标题: '支甲', 核心参与者: ['甲角']}},
      {id: '支乙', 内容: {事件标题: '支乙', 核心参与者: ['乙角']}},
      {id: '共丙', 内容: {事件标题: '共丙', 核心参与者: ['丙角']}},
      {id: '排斥事', 内容: {事件标题: '排斥事', 核心参与者: ['丁角']}},
      {id: '双否事', 内容: {事件标题: '双否事', 核心参与者: ['戊角']}},
      {id: '德甲', 内容: {事件标题: '德甲', 核心参与者: ['己角']}},
      {id: '德乙', 内容: {事件标题: '德乙', 核心参与者: ['庚角']}},
      {id: '同源多支', 内容: {
        事件标题: '同源多支',
        核心参与者: ['辛角'],
        分支: [
          {分支ID: '分一', 门槛: {角色启用: {角色组ID: '壬角'}}},
          {分支ID: '分二', 门槛: {角色启用: {角色组ID: '癸角'}}},
        ],
      }},
      {id: '极性总测', 内容: {
        事件标题: '极性总测',
        核心参与者: [],
        门槛: {all: [
          // any 无交集：支甲 与 支乙 均不应误锁
          {any: [{事件确认: {事件ID: '支甲'}}, {事件确认: {事件ID: '支乙'}}]},
          // any 共有交集：仅锁定 共丙，不锁 支甲/支乙
          {any: [
            {all: [{事件确认: {事件ID: '支甲'}}, {事件确认: {事件ID: '共丙'}}]},
            {all: [{事件确认: {事件ID: '支乙'}}, {事件确认: {事件ID: '共丙'}}]},
          ]},
          // any 单分支退化 + 双重否定：锁定 双否事
          {any: [{none: [{none: [{事件确认: {事件ID: '双否事'}}]}]}]},
          // none 单层排斥：排斥事 与 甲角 均不应误锁
          {none: [{事件确认: {事件ID: '排斥事'}}, {角色启用: {角色组ID: '甲角'}}]},
          // 德摩根等价 !( !德甲 || !德乙 ) === 德甲 && 德乙
          {none: [{any: [{none: [{事件确认: {事件ID: '德甲'}}]}, {none: [{事件确认: {事件ID: '德乙'}}]}]}]},
          // 同源事件不同分支取 any：锁定事件核心参与者 辛角，但不锁定 分一/分二 各自专属依赖 壬角/癸角
          {any: [{事件确认: {事件ID: '同源多支', 分支ID: '分一'}}, {事件确认: {事件ID: '同源多支', 分支ID: '分二'}}]},
        ]},
      }},
    ],
    openingPlans: [],
  };
  const boolRequired = requiredOpeningGroups({catalog: boolCatalog, choiceOverrides: {极性总测: '发生'}});
  assert.equal(boolRequired.甲角, undefined, 'any 无交集与 none 单层排斥不得误锁 甲角');
  assert.equal(boolRequired.乙角, undefined, 'any 无交集不得误锁 乙角');
  assert.equal(boolRequired.丁角, undefined, 'none 单层排斥事件不得误锁 丁角');
  assert.ok(boolRequired.丙角?.includes('前置历史事件「极性总测」依赖的「共丙」核心参与者'), 'any 共有交集应锁定 丙角');
  assert.ok(boolRequired.戊角?.includes('前置历史事件「极性总测」依赖的「双否事」核心参与者'), '双重否定应还原正极性锁定 戊角');
  assert.ok(boolRequired.己角?.includes('前置历史事件「极性总测」依赖的「德甲」核心参与者'), '德摩根等价应锁定 己角');
  assert.ok(boolRequired.庚角?.includes('前置历史事件「极性总测」依赖的「德乙」核心参与者'), '德摩根等价应锁定 庚角');
  assert.ok(boolRequired.辛角?.includes('前置历史事件「极性总测」依赖的「同源多支」核心参与者'), '同源事件不同分支 any 应锁定事件本身');
  assert.equal(boolRequired.壬角, undefined, '同源事件不同分支 any 不得误锁 分一 专属依赖');
  assert.equal(boolRequired.癸角, undefined, '同源事件不同分支 any 不得误锁 分二 专属依赖');

  // 双重否定 角色启用 与 any 共有 角色启用 交集
  const roleGateCatalog = {
    groups,
    events: [{
      id: '角色门',
      内容: {
        事件标题: '角色门',
        核心参与者: [],
        门槛: {all: [
          {none: [{none: [{角色启用: {角色组ID: '戊角'}}]}]},
          {any: [
            {all: [{角色启用: {角色组ID: '甲角'}}, {角色启用: {角色组ID: '丙角'}}]},
            {all: [{角色启用: {角色组ID: '乙角'}}, {角色启用: {角色组ID: '丙角'}}]},
          ]},
        ]},
      },
    }],
    openingPlans: [],
  };
  const roleGateRequired = requiredOpeningGroups({catalog: roleGateCatalog, choiceOverrides: {角色门: '发生'}});
  assert.deepEqual(roleGateRequired.戊角, ['前置历史事件「角色门」门槛依赖']);
  assert.deepEqual(roleGateRequired.丙角, ['前置历史事件「角色门」门槛依赖']);
  assert.equal(roleGateRequired.甲角, undefined);
  assert.equal(roleGateRequired.乙角, undefined);

  // 4. 环路防死循环（三跳环 环甲 -> 环乙 -> 环丙 -> 环甲 + 自环 环乙 -> 环乙）
  const cycleCatalog = {
    groups,
    events: [
      {id: '环甲', 内容: {事件标题: '环甲', 核心参与者: ['甲角'], 门槛: {事件确认: {事件ID: '环乙'}}}},
      {id: '环乙', 内容: {事件标题: '环乙', 核心参与者: ['乙角'], 门槛: {all: [
        {事件确认: {事件ID: '环丙'}},
        {事件确认: {事件ID: '环乙'}},
      ]}}},
      {id: '环丙', 内容: {事件标题: '环丙', 核心参与者: ['丙角'], 门槛: {事件确认: {事件ID: '环甲'}}}},
    ],
    openingPlans: [],
  };
  const cycleRequired = requiredOpeningGroups({catalog: cycleCatalog, choiceOverrides: {环甲: '发生'}});
  assert.deepEqual(cycleRequired.甲角, ['前置历史事件「环甲」核心参与者']);
  assert.deepEqual(cycleRequired.乙角, ['前置历史事件「环甲」依赖的「环乙」核心参与者']);
  assert.deepEqual(cycleRequired.丙角, ['前置历史事件「环甲」依赖的「环丙」核心参与者']);
});

test('YG-FIX-08-A2b：基于雾港内存副本验证 createOpeningDraft().snapshot() 与 prepare() 端到端传递锁定', async () => {
  const {catalog: baseCatalog, decl} = await loadProtocol();
  const catalog = structuredClone(baseCatalog);

  // 在雾港开局时间（071-04-01）前注入三跳历史链：值守派令(秦守) -> 港署复核(白棠) -> 远海传讯(周岚)
  catalog.events.push(
    makePresetEvent('远海传讯', {title: '远海传讯', latest: '潮历071年01月02日', participants: ['周岚']}),
    makePresetEvent('港署复核', {
      title: '港署复核',
      latest: '潮历071年01月03日',
      participants: ['白棠'],
      gate: {事件确认: {事件ID: '远海传讯'}},
    }),
    makePresetEvent('值守派令', {
      title: '值守派令',
      latest: '潮历071年01月04日',
      participants: ['秦守'],
      gate: {事件确认: {事件ID: '港署复核'}},
    }),
  );
  catalog.openingPlans.push({
    id: '传递测试方案',
    内容: {
      方案ID: '传递测试方案',
      概述: '验证多跳传递前置角色组锁定。',
      开局时间: '潮历071年04月01日',
      角色组: {周岚: {启用: true}, 白棠: {启用: true}, 秦守: {启用: true}},
      历史选择: {值守派令: '发生'},
    },
  });
  catalog.openingOptions = {
    文件: '开局/历史选项.yaml',
    内容: {
      自由组合: true,
      选项: [
        ...(catalog.openingOptions?.内容?.选项 ?? []),
        {事件ID: '值守派令', 问题: '值守派令是否签发？', 选项: {发生: '已签发', 未发生: '未签发'}},
      ],
    },
  };

  const protocol = createProtocol({catalog, decl});
  const draft = createOpeningDraft({
    protocol,
    catalog,
    decl,
    defaults: {开局时间: '潮历071年04月01日', 方案: '传递测试方案'},
    openingSpec: {openingGreeting: '雾港清晨。', commands: [], optionalPresent: [], requiredGroups: [], planOpenings: {}},
  });

  const snap = draft.snapshot();
  assert.equal(snap.错误, null);
  const byId = id => snap.角色组.find(group => group.id === id);
  assert.equal(byId('秦守').必选, true);
  assert.ok(byId('秦守').依赖原因.includes('前置历史事件「值守派令」核心参与者'));
  assert.equal(byId('白棠').必选, true);
  assert.ok(byId('白棠').依赖原因.includes('前置历史事件「值守派令」依赖的「港署复核」核心参与者'));
  assert.equal(byId('周岚').必选, true);
  assert.ok(byId('周岚').依赖原因.includes('前置历史事件「值守派令」依赖的「远海传讯」核心参与者'));

  // 关停传递必选角色 周岚 时，预演与提交均拦截，且快照仍保持 必选: true
  const disabled = draft.setGroup('周岚', {启用: false});
  assert.equal(disabled.ok, false);
  assert.equal(draft.prepare().ok, false);
  assert.equal(draft.snapshot().角色组.find(group => group.id === '周岚').必选, true);

  // 将根事件改为 未发生 后，传递锁解除，关停 周岚 恢复放行
  const cleared = draft.setHistory('值守派令', '未发生');
  assert.equal(cleared.ok, true);
  assert.equal(draft.snapshot().角色组.find(group => group.id === '周岚').必选, false);
  assert.equal(draft.snapshot().角色组.find(group => group.id === '白棠').必选, false);
});

test('YG-FIX-08-A3a：高频主城限量提权、换场保留、5条动态超限量降级与优先级守卫', async () => {
  const {catalog: baseCatalog, decl} = await loadProtocol();
  const catalog = structuredClone(baseCatalog);

  // 在 灯塔 与 码头区 两个高频地点各挂载 8 条已确认本地预设事件（均在 071-04-02 至 071-04-09 确认）
  for (let i = 1; i <= 8; i++) {
    const day = String(i + 1).padStart(2, '0');
    catalog.events.push(
      makePresetEvent(`灯塔旧闻${i}`, {title: `灯塔旧闻${i}`, latest: `潮历071年04月${day}日`, places: ['灯塔']}),
      makePresetEvent(`码头旧闻${i}`, {title: `码头旧闻${i}`, latest: `潮历071年04月${day}日`, places: ['码头区']}),
    );
  }

  const protocol = createProtocol({catalog, decl});
  const makeRouter = (settings = {}) => createRouter({catalog, decl, protocol, settings, templates});
  const router = makeRouter();

  // 封卷于 071-04-10，使上述 16 条本地预设事件均已确认；灯塔学徒与秦守在灯塔在场
  let state = W(protocol, S(protocol, '071-04-10'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;

  // 1. 记入 1 条动态事件：在挂载 8 条本地预设的 灯塔 零提及对话中 100% 以 近期动态 入选
  state = D(protocol, state, [], {事件ID: '动事一', 摘要: '第一条动态事件。', 实际参与者: ['玩家', '灯塔学徒']}).state;
  const r1 = route(router, state, ['今日海风平稳。']);
  assert.equal(r1.audit.经历.选入.find(item => item.事件ID === '动事一')?.理由, '近期动态');
  assert.equal(r1.context.事件.已确认经历.length, 6);

  // 2. 记入第 2 条动态事件：原地 2 条均以 近期动态 入选，且换场至另一高频地点 码头区 仍双双召回
  state = W(protocol, state, {当前时间: time('071-04-11')}).state;
  state = D(protocol, state, [], {事件ID: '动事二', 摘要: '第二条动态事件。', 实际参与者: ['灯塔学徒']}).state;
  const r2Tower = route(router, state, ['夜色渐深。']);
  assert.deepEqual(
    r2Tower.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事二', '动事一'],
  );
  assert.equal(r2Tower.audit.经历.选入.filter(item => item.理由 === '当前地点').length, 4);

  const movedToPier = W(protocol, state, {当前地点: {地标: '码头区', 场景: '栈桥'}}).state;
  const r2Pier = route(router, movedToPier, ['栈桥上行人稀少。']);
  assert.deepEqual(
    r2Pier.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事二', '动事一'],
  );
  assert.equal(r2Pier.audit.经历.选入.filter(item => item.理由 === '当前地点').length, 4);
  assert.ok(r2Pier.audit.经历.选入.filter(item => item.理由 === '当前地点').every(item => item.事件ID.startsWith('码头旧闻')));

  // 3. 累积 5 条在场动态事件（含同时刻人数平局与码点平局），并额外加 1 条无在场参与者的最新动态事件
  state = W(protocol, state, {当前时间: time('071-04-12')}).state;
  state = D(protocol, state, [], {事件ID: '动事三', 摘要: '第三条动态事件。', 实际参与者: ['玩家', '灯塔学徒']}).state;
  state = W(protocol, state, {当前时间: time('071-04-13')}).state;
  state = D(protocol, state, [], {事件ID: '动事四乙', 摘要: '第四条单人动态。', 实际参与者: ['灯塔学徒']}).state;
  state = D(protocol, state, [], {事件ID: '动事五甲', 摘要: '第五条多人动态。', 实际参与者: ['玩家', '灯塔学徒', '秦守']}).state;
  state = W(protocol, state, {当前时间: time('071-04-14')}).state;
  state = D(protocol, state, [], {事件ID: '离场动态', 摘要: '白棠独自在商会的记录。', 实际参与者: ['白棠']}).state;

  // 在高频 灯塔：离场动态 不占名额，最新 2 条在场动态（同日按在场人数 动事五甲 > 动事四乙）走 近期动态，其余 4 槽严格留给 当前地点
  const r5Tower = route(router, state, ['潮水开始退去。']);
  assert.deepEqual(
    r5Tower.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事五甲', '动事四乙'],
  );
  assert.equal(r5Tower.audit.经历.选入.filter(item => item.理由 === '当前地点').length, 4);
  assert.equal(r5Tower.audit.经历.略过.find(item => item.事件ID === '离场动态')?.原因, '无关联');

  // 在无本地预设事件的 北湾（且限制经历预算为 8 条观察全量理由分布）：旧动态事件分别落回 共同经历 与 在场者经历
  const quietRouter = makeRouter({经历: {条数: 8, 字符: 6000}});
  const quietState = W(protocol, state, {当前地点: {地标: '北湾', 场景: '礁石滩'}}).state;
  const r5Quiet = route(quietRouter, quietState, ['海鸥掠过礁石。']);
  assert.deepEqual(
    r5Quiet.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事五甲', '动事四乙'],
  );
  assert.equal(r5Quiet.audit.经历.选入.find(item => item.事件ID === '动事三')?.理由, '共同经历');
  assert.equal(r5Quiet.audit.经历.选入.find(item => item.事件ID === '动事一')?.理由, '共同经历');
  assert.equal(r5Quiet.audit.经历.选入.find(item => item.事件ID === '动事二')?.理由, '在场者经历');

  // 4. 点名动态事件：点名 动事一 走 点名（排在最前），且不占用 近期动态 的 2 条名额
  const rMentioned = route(router, state, ['还记得上次的动事一吗？']);
  assert.equal(rMentioned.audit.经历.选入[0].事件ID, '动事一');
  assert.equal(rMentioned.audit.经历.选入[0].理由, '点名');
  assert.deepEqual(
    rMentioned.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事五甲', '动事四乙'],
  );
  assert.equal(rMentioned.audit.经历.选入.filter(item => item.理由 === '当前地点').length, 3);

  // 5. 限量边界：条数 = 1 -> 上限 0；条数 = 2 / 3 -> 上限 1；条数 = 4 -> 上限 2；条数 = 0 -> 上限 0
  const rLimit0 = route(makeRouter({经历: {条数: 0, 字符: 3000}}), state, ['平静的夜晚。']);
  assert.equal(rLimit0.audit.经历.选入.length, 0);

  const rLimit1Tower = route(makeRouter({经历: {条数: 1, 字符: 3000}}), state, ['平静的夜晚。']);
  assert.equal(rLimit1Tower.audit.经历.选入.length, 1);
  assert.equal(rLimit1Tower.audit.经历.选入[0].理由, '当前地点', '条数=1 时近期动态上限为 0，高频主城优先当前地点');

  const rLimit1Quiet = route(makeRouter({经历: {条数: 1, 字符: 3000}}), quietState, ['平静的夜晚。']);
  assert.equal(rLimit1Quiet.audit.经历.选入.length, 1);
  assert.notEqual(rLimit1Quiet.audit.经历.选入[0].理由, '近期动态', '条数=1 时不得以 近期动态 入选');

  for (const limit of [2, 3]) {
    const res = route(makeRouter({经历: {条数: limit, 字符: 3000}}), state, ['平静的夜晚。']);
    assert.deepEqual(
      res.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
      ['动事五甲'],
      `条数=${limit} 时近期动态上限为 1`,
    );
    assert.equal(res.audit.经历.选入.filter(item => item.理由 === '当前地点').length, limit - 1);
  }

  const rLimit4 = route(makeRouter({经历: {条数: 4, 字符: 3000}}), state, ['平静的夜晚。']);
  assert.deepEqual(
    rLimit4.audit.经历.选入.filter(item => item.理由 === '近期动态').map(item => item.事件ID),
    ['动事五甲', '动事四乙'],
  );
  assert.equal(rLimit4.audit.经历.选入.filter(item => item.理由 === '当前地点').length, 2);
});

test('YG-FIX-08-A3b：点名与候选前置严格高于近期动态，且无动态事件既有世界书快照 100% 不变', async () => {
  // 1. 在雾港 R0（出师考核 为候选，其候选前置为 拜师 与 学徒守灯）中记入 2 条动态事件，验证 点名 > 候选前置 > 近期动态
  const fogLoaded = await loadRouting();
  const baseR0 = R0(fogLoaded.protocol);
  const withDynamic = D(fogLoaded.protocol, baseR0, [], {
    事件ID: '考前整备',
    摘要: '学徒与秦守在考核前最后一次检查灯油。',
    实际参与者: ['灯塔学徒', '秦守'],
  }).state;
  const resFull = route(fogLoaded.router, withDynamic, ['提一下大雾之夜那晚的潮声。']);
  const reasonsOrder = resFull.audit.经历.选入.map(item => [item.事件ID, item.理由]);
  assert.deepEqual(reasonsOrder[0], ['大雾之夜', '点名']);
  const supportIndex = reasonsOrder.findIndex(([, reason]) => reason === '候选前置');
  const recentIndex = reasonsOrder.findIndex(([id, reason]) => id === '考前整备' && reason === '近期动态');
  assert.ok(supportIndex > 0, '应存在候选前置');
  assert.ok(recentIndex > supportIndex, '候选前置应严格高于近期动态');

  // 预算缩紧至 3 条时，顺序严格为 点名 > 候选前置 > 近期动态；缩紧至 2 条时，近期动态让位于 点名 与 候选前置
  const tight3 = await loadRouting(undefined, {经历: {条数: 3}});
  const resTight3 = route(tight3.router, withDynamic, ['提一下大雾之夜那晚的潮声。']);
  assert.deepEqual(resTight3.audit.经历.选入.map(item => item.理由), ['点名', '候选前置', '近期动态']);

  const tight2 = await loadRouting(undefined, {经历: {条数: 2}});
  const resTight2 = route(tight2.router, withDynamic, ['提一下大雾之夜那晚的潮声。']);
  assert.deepEqual(resTight2.audit.经历.选入.map(item => item.理由), ['点名', '候选前置']);
  assert.equal(resTight2.audit.经历.略过.find(item => item.事件ID === '考前整备')?.原因, '超出条数');

  // 2. 不含动态事件的既有世界书路由快照 100% 不变（雾港 R0 与 三国演义 榜前长叹）
  const fogBaseline = route(fogLoaded.router, baseR0, messages);
  assert.deepEqual(fogBaseline.context.事件.已确认经历.map(item => item.事件ID), ['拜师', '夜间值守', '学徒守灯']);
  assert.ok(fogBaseline.audit.经历.选入.every(item => item.理由 !== '近期动态'));

  const sanguoRoot = path.join(project, 'examples/three-kingdoms/worldbook');
  const sanguoLoaded = await loadRouting(sanguoRoot);
  const sanguoState = W(
    sanguoLoaded.protocol,
    S(sanguoLoaded.protocol, null, {开局时间: '中平001年04月02日', 方案: '榜前长叹'}),
    {当前地点: {地标: '涿县', 场景: '张榜处'}, 在场: {刘备: true, 张飞: true}},
  ).state;
  const sanguoRouted = route(sanguoLoaded.router, sanguoState, [
    '玄德公且看此榜，关云长适才在店中相候。',
    '城外涿县义军已备齐干粮，只待公与翼德赴张飞庄一议。',
  ]);
  assert.deepEqual(
    sanguoRouted.audit.经历.选入.map(item => [item.事件ID, item.理由]),
    [
      ['榜行涿县引刘备', '候选前置'],
      ['宗支遗涿', '当前地点'],
      ['游学师承', '在场者经历'],
      ['童言异兆', '在场者经历'],
      ['桑树之兆', '在场者经历'],
      ['家世孤幼', '在场者经历'],
    ],
  );
  assert.ok(sanguoRouted.audit.经历.选入.every(item => item.理由 !== '近期动态'));
});
