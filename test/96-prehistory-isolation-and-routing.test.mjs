import {test, assert, fs, path, project, fixture} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {applyCommands} from '../core/commands.mjs';
import {createRouter, route, isSealedPrehistory as routerIsSealedPrehistory} from '../core/router.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {createView, isSealedPrehistory, floorZeroBaseline} from '../adapter/view.mjs';
import {createWorldTreeView} from '../adapter/tree-view.mjs';
import {renderWorldTree} from '../adapter/tree-ui.mjs';
import {panelNode, createStatusView} from '../adapter/ui.mjs';
import {RECORD_FORMAT, createHistoryAudit, ownershipOf, storedManifest} from '../adapter/records.mjs';
import {templates} from './router-helpers.mjs';

const sanguoRoot = path.join(project, 'examples/three-kingdoms/worldbook');

const FORBIDDEN_METHODS = new Set([
  'html', 'removeClass', 'toggleClass', 'prepend', 'find',
  'closest', 'parent', 'siblings', 'children', 'data', 'removeAttr',
]);

function makeDomMock(t) {
  const savedDollar = Object.getOwnPropertyDescriptor(globalThis, '$');
  const savedToastr = Object.getOwnPropertyDescriptor(globalThis, 'toastr');
  const savedRetrieve = Object.getOwnPropertyDescriptor(globalThis, 'retrieveDisplayedMessage');
  const savedUninject = Object.getOwnPropertyDescriptor(globalThis, 'uninjectPrompts');
  const floors = new Map();

  t.after(() => {
    if (savedDollar) Object.defineProperty(globalThis, '$', savedDollar);
    else delete globalThis.$;
    if (savedToastr) Object.defineProperty(globalThis, 'toastr', savedToastr);
    else delete globalThis.toastr;
    if (savedRetrieve) Object.defineProperty(globalThis, 'retrieveDisplayedMessage', savedRetrieve);
    else delete globalThis.retrieveDisplayedMessage;
    if (savedUninject) Object.defineProperty(globalThis, 'uninjectPrompts', savedUninject);
    else delete globalThis.uninjectPrompts;
  });

  const makeNode = tag => {
    const raw = {
      tag, children: [], value: '', classes: [], handlers: {},
      field: undefined, properties: {}, attrs: {}, shown: true,
    };
    const methods = {
      css: () => proxy,
      attr: (k, v) => {
        if (typeof k === 'object' && k !== null) Object.assign(raw.attrs, k);
        else if (v !== undefined) raw.attrs[k] = v;
        else return raw.attrs[k];
        return proxy;
      },
      remove: () => proxy,
      prop: (k, v) => v === undefined ? raw.properties[k] : (raw.properties[k] = v, proxy),
      addClass: names => { raw.classes.push(...String(names).split(' ').filter(Boolean)); return proxy; },
      val: v => v === undefined ? raw.field : (raw.field = v, proxy),
      on: (type, fn) => { raw.handlers[type] = fn; return proxy; },
      toggle: shown => { raw.shown = Boolean(shown); return proxy; },
      hide: () => methods.toggle(false),
      show: () => methods.toggle(true),
      empty: () => { raw.children = []; return proxy; },
      append: (...children) => { raw.children.push(...children.flat(Infinity).filter(Boolean)); return proxy; },
      text: v => v === undefined
        ? [raw.value, ...raw.children.map(c => c.text())].filter(Boolean).join('\n')
        : (raw.value = v, proxy),
    };
    const proxy = new Proxy(raw, {
      get(target, prop) {
        if (prop in methods) return methods[prop];
        if (FORBIDDEN_METHODS.has(prop)) {
          if (prop === 'children') return target.children;
          throw new Error(`禁止调用非白名单 jQuery 方法: .${String(prop)}()`);
        }
        return target[prop];
      },
    });
    return proxy;
  };

  globalThis.$ = selector => {
    if (selector === '#chat .ygg-floor') return {remove: () => floors.clear()};
    if (selector === '#chat') return {append: node => floors.set(-1, node)};
    return makeNode(selector);
  };
  globalThis.toastr = {success: () => {}, error: () => {}, warning: () => {}, info: () => {}};
  globalThis.retrieveDisplayedMessage = id => ({length: 1, after: node => floors.set(id, node)});
  globalThis.uninjectPrompts = () => {};

  const findAll = (root, pred, out = []) => {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children ?? []) findAll(child, pred, out);
    return out;
  };
  return {
    floors,
    find: (root, pred) => findAll(root, pred)[0],
    findAll,
  };
}

function makeEvent({
  id,
  title = id,
  earliest = '潮历071年01月05日',
  latest = earliest,
  places = [],
  participants = [],
  strategy = '自动确认',
  gate = null,
  publicInfo = [],
  secretInfo = [],
  positions = [],
  changes = [],
} = {}) {
  return {
    id,
    文件: `历史/事件/${id}/事件.txt`,
    内容: {
      事件ID: id,
      事件标题: title,
      事件概要: `${title}概要。`,
      主类型: participants.length ? '个人' : '世界',
      标签: ['测试'],
      事件结果: ['剧情条件变化'],
      触发时间: {最早: earliest, 最晚: latest},
      ...(places.length ? {地点: places} : {}),
      确认策略: strategy,
      核心参与者: participants,
      ...(gate ? {门槛: gate} : {}),
      ...(publicInfo.length ? {公开信息: publicInfo} : {}),
      ...(secretInfo.length ? {隐秘信息: secretInfo} : {}),
      默认分支: '发生',
      分支: [{
        分支ID: '发生',
        分支条件: '条件成立时发生。',
        分支结果: `${title}已发生。`,
        变化: changes,
      }],
    },
    角色位置: positions,
  };
}

test('YG-FIX-09-A2a：isSealedPrehistory 不变量与「本局」面板前史/经历拆离、页签计数及扮演亲历标记', async t => {
  const {find, findAll} = makeDomMock(t);
  const {catalog, decl} = await compileWorldbook(sanguoRoot, {fs, path});
  const calendar = createCalendar(decl.calendar);
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});

  // 1) isSealedPrehistory 数学边界（含整年半开区间、纪元前年份、同日局内事件、非状态 1）
  const mockState = {开局: {开局时间: '中平001年04月02日'}};
  for (const fn of [isSealedPrehistory, routerIsSealedPrehistory]) {
    assert.equal(fn(calendar, mockState, {状态: 1, 实际时间: '中平001年04月01日'}), true);
    assert.equal(fn(calendar, mockState, {状态: 1, 实际时间: '中平前020年'}), true);
    assert.equal(fn(calendar, mockState, {状态: 1, 实际时间: '中平000年'}), true);
    assert.equal(fn(calendar, mockState, {状态: 1, 实际时间: '中平001年04月02日'}), false);
    assert.equal(fn(calendar, mockState, {状态: 1, 实际时间: '中平001年04月03日'}), false);
    assert.equal(fn(calendar, mockState, {状态: 2, 实际时间: '中平001年04月01日'}), false);
    assert.equal(fn(calendar, {开局: {开局时间: '中平001年'}}, {状态: 1, 实际时间: '中平000年'}), true);
    assert.equal(fn(calendar, {开局: {开局时间: '中平001年'}}, {状态: 1, 实际时间: '中平001年01月01日'}), false);
  }

  // 2) 三国演义 榜前长叹 自建开局（44 条封卷前史）：经历初始 0 件，封卷前史折入默认收起的「开局前史」
  const selfBase = protocol.seal({
    方案: '榜前长叹',
    玩家: {模式: '自建', 档案: {姓名: '游历行者', 性别: '男', 出生年: '中平前020年'}},
  });
  const selfOpen = applyCommands(protocol, selfBase, [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '城门榜前'}, 在场: {刘备: true, 张飞: true}}},
  ]).state;

  const sections = view.player(selfOpen);
  const expSec = sections.find(s => s.标题 === '经历');
  const preSec = sections.find(s => s.标题 === '开局前史');
  assert.ok(expSec, '应保留「经历」段');
  assert.deepEqual(expSec.标记, ['0 件']);
  assert.deepEqual(expSec.项, []);
  assert.deepEqual(expSec.行, ['无']);

  assert.ok(preSec, '存在封卷前史时应输出「开局前史」段');
  assert.equal(preSec.展开, false, '「开局前史」默认应收起');
  assert.equal(preSec.项.length, 44);
  assert.ok(preSec.项.every(([, desc]) => !desc.includes('〔亲历〕')), '自建模式不应误标扮演亲历');

  // panelNode 顶部胶囊与页签计数：仅计本局经历，且「开局前史」归入 history 页签、绝不混入 roles 页签
  const panel = panelNode('本局', sections);
  const headPill = find(panel, n => n.classes.includes('ygg-head-pill'));
  assert.equal(headPill.text(), '经历 0 件');

  const tabs = findAll(panel, n => n.classes.includes('ygg-tab-btn'));
  const rolesTab = tabs.find(b => b.attrs['data-tab'] === 'roles');
  const historyTab = tabs.find(b => b.attrs['data-tab'] === 'history');
  assert.equal(find(rolesTab, n => n.classes.includes('ygg-tab-count')).text(), '3', '角色页签计数应仅为自建玩家+刘备+张飞=3，不含开局前史');
  assert.equal(find(historyTab, n => n.classes.includes('ygg-tab-count')).text(), '0', '经历页签计数仅计本局经历');

  const rolesPane = find(panel, n => n.classes.includes('ygg-tab-pane') && n.attrs['data-tab'] === 'roles');
  const historyPane = find(panel, n => n.classes.includes('ygg-tab-pane') && n.attrs['data-tab'] === 'history');
  assert.equal(rolesPane.text().includes('开局前史'), false, '「开局前史」绝不能混入角色页签');
  assert.ok(historyPane.text().includes('开局前史'), '「开局前史」应归入经历页签');
  assert.ok(find(historyPane, n => n.classes.includes('ygg-timeline')), '「开局前史」应以时间轴渲染');

  const preDetails = findAll(historyPane, n => n.classes.includes('ygg-sec')).find(n => n.text().includes('开局前史'));
  assert.equal(preDetails.prop('open'), false, '初始状态下「开局前史」保持收起');
  historyTab.handlers.click({preventDefault() {}});
  assert.equal(preDetails.prop('open'), false, '切入经历页签时「开局前史」仍保持默认收起');

  // 3) 扮演刘备模式：开局前史中刘备自身参与项附 〔亲历〕 标记
  const rpBase = protocol.seal({
    方案: '榜前长叹',
    玩家: {模式: '扮演', 扮演角色组: '刘备'},
  });
  const rpOpen = applyCommands(protocol, rpBase, [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '城门榜前'}, 在场: {张飞: true}}},
  ]).state;
  const rpPreSec = view.player(rpOpen).find(s => s.标题 === '开局前史');
  assert.ok(rpPreSec);
  assert.ok(rpPreSec.项.some(([, desc]) => desc.includes('榜行涿县') && desc.includes('〔亲历〕')), '扮演刘备时其亲历前史应标示〔亲历〕');
  assert.ok(rpPreSec.项.some(([, desc]) => !desc.includes('〔亲历〕')), '非刘备参与的世间前史不应误标〔亲历〕');

  // 4) 局内确认预设事件 + 新增动态事件：立即可见于「经历」，顶部与页签计数变为 2 件
  const progressed = applyCommands(protocol, selfOpen, [
    {确认事件: {事件ID: '榜前定交', 分支ID: '定交'}},
    {动态事件: {事件ID: '酒肆小酌', 摘要: '在涿县街口酒肆结伴饮酒。', 实际参与者: ['玩家', '刘备', '张飞'], 变化: []}},
  ]).state;
  const progSections = view.player(progressed);
  const progExp = progSections.find(s => s.标题 === '经历');
  const progPre = progSections.find(s => s.标题 === '开局前史');
  assert.deepEqual(progExp.标记, ['2 件']);
  assert.equal(progExp.项.length, 2);
  assert.equal(progPre.项.length, 44, '封卷前史条目数保持不变');
  const progPanel = panelNode('本局', progSections);
  assert.equal(find(progPanel, n => n.classes.includes('ygg-head-pill')).text(), '经历 2 件');
  const progHistTab = findAll(progPanel, n => n.classes.includes('ygg-tab-btn')).find(b => b.attrs['data-tab'] === 'history');
  assert.equal(find(progHistTab, n => n.classes.includes('ygg-tab-count')).text(), '2');
});

test('YG-FIX-09-A2b：「此刻 → 进行中事件串」相关性过滤与「已发生」文案，及第 0 楼记账条前史基线隔离', async t => {
  const {floors} = makeDomMock(t);
  const wbDir = await fixture(t);
  const {catalog: baseCatalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const catalog = structuredClone(baseCatalog);

  // 追加一条纯由缺席 NPC 白棠的封卷前史开启的进行中事件串
  catalog.events.push(
    makeEvent({
      id: '远港启帆',
      title: '远港启帆',
      earliest: '潮历071年01月15日',
      latest: '潮历071年01月15日',
      places: ['码头区'],
      participants: ['白棠'],
    }),
    makeEvent({
      id: '远港归航',
      title: '远港归航',
      earliest: '潮历071年06月01日',
      latest: '潮历071年06月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '远港启帆'}},
    }),
  );
  catalog.chains.push({
    id: '远港商路',
    文件: '历史/事件串/远港商路.yaml',
    内容: {
      事件串ID: '远港商路',
      概述: '白棠独自经营的远洋商线。',
      事件: ['远港启帆', '远港归航'],
      结局: [{事件ID: '远港归航', 分支ID: '发生'}],
    },
  });

  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});

  const sealed = protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });
  const floor0State = applyCommands(protocol, sealed, [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]).state;

  // 1) 「此刻 → 进行中事件串」：学徒修习（秦守在场参与）保留、隐去原始事件串ID并使用「已发生」；远港商路（缺席 NPC 封卷前史）不挤入此刻
  const nowSec = view.player(floor0State)[0];
  assert.equal(nowSec.标题, '此刻');
  assert.deepEqual(nowSec.子段.map(c => c.标题), ['进行中脉络 · 灯塔收徒']);
  assert.equal(JSON.stringify(nowSec).includes('学徒修习'), false, '「此刻」进行中事件串不得泄露原始事件串ID');
  assert.equal(nowSec.子段[0].项[0][0], '已发生');
  assert.equal(JSON.stringify(nowSec).includes('已经历'), false, '「此刻」进行中事件串不得再使用「已经历」文案');

  // 调试面板仍完整保留全部事件串
  const debugEventsSec = view.debug(floor0State, []).find(s => s.标题 === '事件');
  assert.ok(debugEventsSec.子段.some(c => c.标题 === '远港商路'), '无关进行中事件串仍应保留在调试面板');

  // 一旦该串在局内推进（或白棠来到在场），立刻出现在「此刻」
  const withBaiPresent = applyCommands(protocol, floor0State, [
    {确认初始化: {角色组ID: '白棠'}},
    {写场景: {在场: {白棠: true}}},
  ]).state;
  assert.deepEqual(
    view.player(withBaiPresent)[0].子段.map(c => c.标题).sort(),
    ['进行中脉络 · 灯塔收徒', '进行中脉络 · 远港启帆'].sort(),
  );

  // 2) 第 0 楼 renderFloors() 与 view.floor()：不把封卷前史（拜师、夜间值守、远港启帆）误报为第 0 楼发生
  const msg0 = {message_id: 0, role: 'assistant', message: '灯塔值守室里海风呼啸。', swipe_id: 0};
  const rec0 = {
    本局: floor0State,
    命令: [],
    失败: [],
    已写入: [],
    记账: {方式: '开场命令', 应答格式: '无', 状态: '成功', 尝试次数: 1},
  };
  const status = createStatusView({
    session: {integrity: null, upgrade: null, permission: null, openingPending: false, keepingFloor: null},
    injectId: 'test',
    messages: () => [msg0],
    chatId: () => 'test-chat',
    recordOf: () => rec0,
    checkRecord: () => true,
    floorOf: (before, after, record, verbose) => view.floor(before, after, record, {debug: verbose}),
    keeperSettings: () => ({每楼记录: true, 调试: false, 方式: '同一模型'}),
    openOpening: () => {},
    rekeepFor: () => null,
    repairFor: () => null,
    runUpgrade: () => {},
  });
  status.renderFloors();
  const floor0Text = floors.get(0)?.text() ?? '';
  assert.match(floor0Text, /地点 灯塔·值守室/);
  assert.match(floor0Text, /来了 秦守/);
  assert.doesNotMatch(floor0Text, /发生 .*拜师|发生 .*灯塔收徒|发生 .*夜间值守|发生 .*远港启帆/,
    '第 0 楼记账条绝不能把封卷前史误报为第 0 楼发生');

  // 2b) 若第 0 楼自身确实发生了局内事件（例如动态开局在第 0 楼确认了「秦守讲旧事」），仅报告该局内事件
  const floor0WithInGame = applyCommands(protocol, floor0State, [
    {确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}},
  ]).state;
  const lineWithInGame = view.floor(floorZeroBaseline(floor0WithInGame), floor0WithInGame, rec0, {debug: true});
  assert.match(lineWithInGame.摘要, /发生 秦守讲旧事（讲述）/);
  assert.doesNotMatch(lineWithInGame.摘要, /灯塔收徒|夜间值守|远港启帆/);

  // 2c) 三国演义 榜前长叹（44 条封卷前史，含纪元前年份）第 0 楼基线同样零前史误报
  const sgLoaded = await compileWorldbook(sanguoRoot, {fs, path});
  const sgProto = createProtocol({catalog: sgLoaded.catalog, decl: sgLoaded.decl});
  const sgView = createView({
    protocol: sgProto,
    catalog: sgLoaded.catalog,
    decl: sgLoaded.decl,
    keeper: createBookkeeper({protocol: sgProto, catalog: sgLoaded.catalog, decl: sgLoaded.decl}),
  });
  const sgFloor0 = applyCommands(sgProto, sgProto.seal({
    方案: '榜前长叹',
    玩家: {模式: '自建', 档案: {姓名: '行者', 性别: '男', 出生年: '中平前020年'}},
  }), [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '城门榜前'}, 在场: {刘备: true, 张飞: true}}},
  ]).state;
  const sgLine = sgView.floor(floorZeroBaseline(sgFloor0), sgFloor0, rec0);
  assert.match(sgLine.摘要, /地点 涿县·城门榜前/);
  assert.doesNotMatch(sgLine.摘要, /发生 /, '三国第 0 楼不得把 44 条封卷前史误报为第 0 楼发生');
});

test('YG-FIX-09-A3：世界树迷雾 1A 红线（隐藏前史、局部关系折叠、图鉴解锁隔离、扮演亲历可见与前史徽章）', async t => {
  const {findAll} = makeDomMock(t);
  const wbDir = await fixture(t);
  const {catalog: baseCatalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const catalog = structuredClone(baseCatalog);

  // 追加一个封卷前史事件「远港密约」（白棠参与、引用装备「灯具·风暴灯」、位于码头区），以及依赖它的局内事件「灯塔新事」
  catalog.events.push(
    makeEvent({
      id: '远港密约',
      title: '远港密约',
      earliest: '潮历071年01月15日',
      latest: '潮历071年01月15日',
      places: ['码头区'],
      participants: ['白棠'],
      changes: [{路径: '角色.白棠.装备.灯具·风暴灯', 操作: '新增', 值: {状态: '完好', 位置: '随身'}}],
    }),
    makeEvent({
      id: '灯塔新事',
      title: '灯塔新事',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月15日',
      places: ['灯塔'],
      participants: ['秦守'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '远港密约'}},
      changes: [{路径: '角色.秦守.装备.工具·铜扳手', 操作: '新增', 值: {状态: '完好', 位置: '随身'}}],
    }),
  );
  catalog.chains.push({
    id: '远港旧案',
    文件: '历史/事件串/远港旧案.yaml',
    内容: {
      事件串ID: '远港旧案',
      概述: '牵涉远港的一桩旧案。',
      事件: ['远港密约', '灯塔新事'],
      结局: [{事件ID: '灯塔新事', 分支ID: '发生'}],
    },
  });

  const protocol = createProtocol({catalog, decl});
  const treeView = createWorldTreeView({protocol, catalog, decl});

  // 1) 自建开局未推进：全部他人封卷前史在迷雾模式下完全隐藏，图鉴仅解锁当前地点链与已登场角色相关条目
  const selfState = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  }), [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]).state;

  const stateBefore = JSON.stringify(selfState);
  const catalogBefore = JSON.stringify(catalog);
  const declBefore = JSON.stringify(decl);

  const fogSelf = treeView.snapshot(selfState, {revealAll: false});
  assert.equal(fogSelf.摘要.已发生数, 0);
  assert.equal(fogSelf.摘要.迷雾事件数, catalog.events.length);
  assert.equal(fogSelf.主树.事件串.length, 0, '仅含隐藏封卷前史的事件串在迷雾模式下必须整体隐藏');
  assert.ok(fogSelf.主树.隐藏事件串数 >= 2);
  assert.equal(treeView.eventDetail(selfState, '拜师', {revealAll: false}), null);
  assert.equal(treeView.eventDetail(selfState, '远港密约', {revealAll: false}), null);

  // 条目图鉴：隐藏前史「远港密约」引用的「码头区」与「灯具·风暴灯」绝不被解锁
  const locLib = fogSelf.条目图鉴.库.find(l => l.库名 === '地点');
  const eqLib = fogSelf.条目图鉴.库.find(l => l.库名 === '装备');
  assert.ok(locLib.条目.some(e => e.条目ID === '灯塔'), '当前地点应解锁');
  assert.ok(locLib.条目.some(e => e.条目ID === '雾港'), '当前地点上级链应解锁');
  assert.equal(locLib.条目.some(e => e.条目ID === '码头区'), false, '隐藏封卷前史引用的地点「码头区」不得解锁');
  assert.equal(eqLib.条目.some(e => e.条目ID === '灯具·风暴灯'), false, '隐藏封卷前史引用的装备「灯具·风暴灯」不得解锁');

  // 全貌模式同样沿用 fogVisiblePresetIDs 探索口径
  const fullSelf = treeView.snapshot(selfState, {revealAll: true});
  const fullEqStorm = fullSelf.条目图鉴.库.find(l => l.库名 === '装备').条目.find(e => e.条目ID === '灯具·风暴灯');
  assert.equal(fullEqStorm.已探索, false, '全貌模式下「灯具·风暴灯」的已探索标记仍应为 false');
  const fullPreEvent = fullSelf.主树.事件串.flatMap(c => c.事件).find(e => e.事件ID === '远港密约');
  assert.equal(fullPreEvent.前史, true);
  assert.equal(treeView.eventDetail(selfState, '远港密约', {revealAll: true}).前史, true);

  // 2) 局内确认「灯塔新事」：立即穿透迷雾可见（前史 === false），局部关系将隐藏前史邻居「远港密约」折叠进 迷雾关联数
  const afterInGame = applyCommands(protocol, selfState, [
    {确认事件: {事件ID: '灯塔新事', 分支ID: '发生'}},
  ]).state;
  const fogAfter = treeView.snapshot(afterInGame, {revealAll: false});
  assert.equal(fogAfter.摘要.已发生数, 1);
  assert.deepEqual(fogAfter.主树.事件串.map(c => c.事件串ID), ['远港旧案']);
  assert.deepEqual(fogAfter.主树.事件串[0].事件.map(e => e.事件ID), ['灯塔新事']);
  assert.equal(fogAfter.主树.事件串[0].事件[0].前史, false);

  const inGameDetail = treeView.eventDetail(afterInGame, '灯塔新事', {revealAll: false});
  assert.ok(inGameDetail);
  assert.equal(inGameDetail.前史, false);
  assert.equal(inGameDetail.局部关系.上游前置.length, 0, '隐藏的封卷前史邻居不得在迷雾局部关系中展开');
  assert.ok(inGameDetail.局部关系.迷雾关联数 >= 1, '隐藏的封卷前史邻居应折叠进 迷雾关联数');
  assert.equal(JSON.stringify(inGameDetail).includes('远港密约'), false, '迷雾详情与局部关系绝不泄露隐藏封卷前史 ID');

  // 3) 扮演模式（扮演「灯塔学徒」）：自身参与的前史「拜师」「夜间值守」可见且带「前史」徽章；他人前史「远港密约」仍隐藏
  const rpState = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
  }), [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}},
  ]).state;
  const fogRp = treeView.snapshot(rpState, {revealAll: false});
  const fogRpIds = fogRp.主树.事件串.flatMap(c => c.事件).map(e => e.事件ID);
  assert.ok(fogRpIds.includes('拜师') && fogRpIds.includes('夜间值守'), '扮演角色组自身参与的封卷前史应在迷雾下可见');
  assert.equal(fogRpIds.includes('远港密约'), false, '扮演模式下他人前史仍隐于迷雾');
  assert.equal(treeView.eventDetail(rpState, '远港密约', {revealAll: false}), null);
  assert.equal(treeView.eventDetail(rpState, '拜师', {revealAll: false})?.前史, true);

  const rpDom = renderWorldTree({treeView, state: rpState, revealAll: false});
  const preBadges = findAll(rpDom, n => n.classes.includes('ygg-tree-badge') && n.text() === '前史');
  assert.ok(preBadges.length >= 2, '事件卡片与详情头部应对前史事件渲染「前史」标识');

  // 4) 严格零状态/目录修改
  assert.equal(JSON.stringify(selfState), stateBefore);
  assert.equal(JSON.stringify(catalog), catalogBefore);
  assert.equal(JSON.stringify(decl), declBefore);
});

test('YG-FIX-09-A4：路由收敛（2A 直接地标 + 无知情者裁剪隐秘信息 + 进行中事件串相关性过滤）', async t => {
  const wbDir = await fixture(t);
  const {catalog: baseCatalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const catalog = structuredClone(baseCatalog);

  // 雾港天然具有三级地点链：灯塔 -> 雾港 -> 北湾
  catalog.events.push(
    makeEvent({
      id: '灯塔旧刻',
      title: '灯塔旧刻',
      earliest: '潮历071年01月03日',
      places: ['灯塔'],
      participants: ['白棠'],
      publicInfo: ['灯塔石阶上留有旧刻痕。'],
      secretInfo: ['刻痕背后藏着旧账簿密码。'],
    }),
    makeEvent({
      id: '雾港旧案',
      title: '雾港旧案',
      earliest: '潮历071年01月04日',
      places: ['雾港'],
      participants: ['白棠'],
      publicInfo: ['雾港集市曾丢失一批灯油。'],
      secretInfo: ['灯油其实是港务暗线调走的。'],
    }),
    makeEvent({
      id: '北湾密谈',
      title: '北湾密谈',
      earliest: '潮历071年01月05日',
      places: ['北湾'],
      participants: ['白棠'],
      publicInfo: ['北湾外海曾有两船交接。'],
      secretInfo: ['交接的箱子里装着假航图。'],
      positions: [{
        角色组ID: '秦守',
        内容: {
          角色组ID: '秦守',
          角色定位: '知情旁观者',
          角色概要: '秦守在望远镜里见过那次交接。',
          角色知情: ['认得船尾灯号'],
        },
      }],
    }),
    makeEvent({
      id: '雾港候选事',
      title: '雾港候选事',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['雾港'],
      participants: ['白棠'],
      strategy: '仅作候选',
    }),
    makeEvent({
      id: '北湾候选事',
      title: '北湾候选事',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['北湾'],
      participants: ['白棠'],
      strategy: '仅作候选',
    }),
    // 用于验证 <世界状态>.进行中事件串 的 5 条准入条件与负面过滤
    makeEvent({
      id: '白棠私线起',
      title: '白棠私线起',
      earliest: '潮历071年01月06日',
      places: ['码头区'],
      participants: ['白棠'],
    }),
    makeEvent({
      id: '白棠私线终',
      title: '白棠私线终',
      earliest: '潮历071年05月01日',
      latest: '潮历071年05月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '白棠私线起'}},
    }),
    makeEvent({
      id: '海潮异象起',
      title: '海潮异象起',
      earliest: '潮历071年01月07日',
      places: ['北湾'],
      participants: [], // 世界级无核心参与者事件
    }),
    makeEvent({
      id: '海潮异象终',
      title: '海潮异象终',
      earliest: '潮历071年05月01日',
      latest: '潮历071年05月10日',
      places: ['北湾'],
      participants: [],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '海潮异象起'}},
    }),
    makeEvent({
      id: '候选连串起',
      title: '候选连串起',
      earliest: '潮历071年01月08日',
      places: ['码头区'],
      participants: ['白棠'],
    }),
    makeEvent({
      id: '候选连串中',
      title: '候选连串中',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['灯塔'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '候选连串起'}},
    }),
    makeEvent({
      id: '候选连串终',
      title: '候选连串终',
      earliest: '潮历071年05月01日',
      latest: '潮历071年05月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '候选连串中'}},
    }),
    makeEvent({
      id: '局内串起',
      title: '局内串起',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
    }),
    makeEvent({
      id: '局内串终',
      title: '局内串终',
      earliest: '潮历071年05月01日',
      latest: '潮历071年05月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '局内串起'}},
    }),
  );

  catalog.chains.push(
    {
      id: '白棠私线',
      文件: '历史/事件串/白棠私线.yaml',
      内容: {事件串ID: '白棠私线', 概述: '缺席 NPC 个人前史串。', 事件: ['白棠私线起', '白棠私线终'], 结局: [{事件ID: '白棠私线终', 分支ID: '发生'}]},
    },
    {
      id: '海潮异象',
      文件: '历史/事件串/海潮异象.yaml',
      内容: {事件串ID: '海潮异象', 概述: '纯世界级事件串。', 事件: ['海潮异象起', '海潮异象终'], 结局: [{事件ID: '海潮异象终', 分支ID: '发生'}]},
    },
    {
      id: '候选连串',
      文件: '历史/事件串/候选连串.yaml',
      内容: {事件串ID: '候选连串', 概述: '含本轮候选的事件串。', 事件: ['候选连串起', '候选连串中', '候选连串终'], 结局: [{事件ID: '候选连串终', 分支ID: '发生'}]},
    },
    {
      id: '局内新串',
      文件: '历史/事件串/局内新串.yaml',
      内容: {事件串ID: '局内新串', 概述: '局内新开启的事件串。', 事件: ['局内串起', '局内串终'], 结局: [{事件ID: '局内串终', 分支ID: '发生'}]},
    },
  );

  const protocol = createProtocol({catalog, decl});
  const router = createRouter({catalog, decl, protocol, settings: {经历: {条数: 12, 字符: 9000}, 候选: {条数: 10, 字符: 9000}}, templates});

  // 场景：自建玩家独自在「灯塔」（地点链 ['灯塔', '雾港', '北湾']），无人陪同
  const soloTower = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '旅人', 出生年: '潮历052年'}},
  }), [
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}},
  ]).state;

  const rSolo = route(router, soloTower, []);
  const histIDs = (rSolo.context.事件?.已确认经历 ?? []).map(e => e.事件ID);
  const candIDs = (rSolo.context.事件?.候选 ?? []).map(e => e.事件ID);

  // ① 2A 直接地标：挂在 灯塔 的「灯塔旧刻」命中当前地点；挂在 雾港/北湾 的「雾港旧案」「北湾密谈」不因当前地点进入经历
  assert.ok(histIDs.includes('灯塔旧刻'));
  assert.equal(rSolo.audit.经历.选入.find(e => e.事件ID === '灯塔旧刻')?.理由, '当前地点');
  assert.equal(histIDs.includes('雾港旧案'), false, '上级地点 雾港 的历史不得因 当前地点 进入经历');
  assert.equal(histIDs.includes('北湾密谈'), false, '更上级地点 北湾 的历史不得因 当前地点 进入经历');

  // 但「候选」仍沿 locationChain 完整命中上级地点 雾港/北湾
  assert.ok(candIDs.includes('雾港候选事'), '候选事件挂在上级地点 雾港 应继续命中');
  assert.ok(candIDs.includes('北湾候选事'), '候选事件挂在上级地点 北湾 应继续命中');

  // ② 无知情者/参与者在场时裁剪 隐秘信息（经 当前地点、点名、候选前置 选入均生效）
  const towerOldSolo = rSolo.context.事件.已确认经历.find(e => e.事件ID === '灯塔旧刻');
  assert.equal(Object.hasOwn(towerOldSolo, '隐秘信息'), false, '无实际参与者且无在场角色位置时必须裁剪 隐秘信息');
  assert.ok(towerOldSolo.公开信息?.length > 0, '公开信息照常保留');

  // 点名「北湾密谈」但无人知情在场：裁剪 隐秘信息
  const rMentionSolo = route(router, soloTower, ['听说过北湾密谈吗？']);
  const baySolo = rMentionSolo.context.事件.已确认经历.find(e => e.事件ID === '北湾密谈');
  assert.ok(baySolo);
  assert.equal(Object.hasOwn(baySolo, '隐秘信息'), false, '点名选入但无知情者在场时必须裁剪 隐秘信息');

  // 秦守在场（虽非实际参与者，但在「北湾密谈」有适用 角色位置）：照常输出 隐秘信息
  const withQin = applyCommands(protocol, soloTower, [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {在场: {秦守: true}}},
  ]).state;
  const rMentionQin = route(router, withQin, ['听说过北湾密谈吗？']);
  const bayWithQin = rMentionQin.context.事件.已确认经历.find(e => e.事件ID === '北湾密谈');
  assert.deepEqual(bayWithQin.隐秘信息, ['交接的箱子里装着假航图。'], '在场角色拥有角色位置时应保留 隐秘信息');

  // 白棠在场（为「灯塔旧刻」的实际参与者）：照常输出 隐秘信息
  const withBai = applyCommands(protocol, soloTower, [
    {确认初始化: {角色组ID: '白棠'}},
    {写场景: {在场: {白棠: true}}},
  ]).state;
  const rWithBai = route(router, withBai, []);
  const towerOldBai = rWithBai.context.事件.已确认经历.find(e => e.事件ID === '灯塔旧刻');
  assert.deepEqual(towerOldBai.隐秘信息, ['刻痕背后藏着旧账簿密码。'], '实际参与者在场时应保留 隐秘信息');

  // ③ <世界状态>.进行中事件串 相关性过滤
  const ongoingSolo = (rSolo.context.世界状态?.进行中事件串 ?? []).map(c => c.事件串ID);
  assert.equal(ongoingSolo.includes('白棠私线'), false, '与场景/玩家/世界事件/候选/提及均无关的缺席 NPC 前史串必须过滤');
  assert.ok(ongoingSolo.includes('海潮异象'), '条件 3：含无核心参与者世界级事件的进行中串应保留');
  assert.ok(ongoingSolo.includes('候选连串'), '条件 4：本轮候选所属的进行中串应保留');

  // 条件 1（参与者在场）：白棠在场后 白棠私线 出现
  const ongoingBai = (rWithBai.context.世界状态?.进行中事件串 ?? []).map(c => c.事件串ID);
  assert.ok(ongoingBai.includes('白棠私线'), '条件 1：串内已确认事件有在场参与者时应保留');

  // 条件 2（本局发生事件）：局内确认「局内串起」（即使白棠不在场），局内新串 立即出现
  const withInGameChain = applyCommands(protocol, soloTower, [
    {确认事件: {事件ID: '局内串起', 分支ID: '发生'}},
  ]).state;
  const ongoingInGame = (route(router, withInGameChain, []).context.世界状态?.进行中事件串 ?? []).map(c => c.事件串ID);
  assert.ok(ongoingInGame.includes('局内新串'), '条件 2：含本局发生已确认事件的进行中串应保留');

  // 条件 5（提及事件串 ID 或成员事件）：提及「白棠私线」或「白棠私线起」时出现
  assert.ok(
    (route(router, soloTower, ['听说白棠私线出了岔子。']).context.世界状态?.进行中事件串 ?? []).some(c => c.事件串ID === '白棠私线'),
    '条件 5a：提及事件串 ID 时应保留',
  );
  assert.ok(
    (route(router, soloTower, ['白棠私线起那件事怎样了？']).context.世界状态?.进行中事件串 ?? []).some(c => c.事件串ID === '白棠私线'),
    '条件 5b：提及成员事件时应保留',
  );

  // ④ 验证《三国演义》榜前长叹：榜文聚义 仍完整出现在 <世界状态>.进行中事件串
  const sgLoaded = await compileWorldbook(sanguoRoot, {fs, path});
  const sgProto = createProtocol({catalog: sgLoaded.catalog, decl: sgLoaded.decl});
  const sgRouter = createRouter({catalog: sgLoaded.catalog, decl: sgLoaded.decl, protocol: sgProto, settings: {}, templates});
  const sgState = applyCommands(sgProto, sgProto.seal({
    方案: '榜前长叹',
    玩家: {模式: '自建', 档案: {姓名: '游侠', 性别: '男', 出生年: '中平前020年'}},
  }), [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '张榜处'}, 在场: {刘备: true, 张飞: true}}},
  ]).state;
  const sgRouted = route(sgRouter, sgState, []);
  const sgOngoing = (sgRouted.context.世界状态?.进行中事件串 ?? []).map(c => c.事件串ID);
  assert.ok(sgOngoing.includes('榜文聚义'), '三国演义 榜前长叹 的 榜文聚义 必须继续完整出现在 <世界状态>.进行中事件串');
});

test('YG-FIX-09-A6：零 state.事件 / state.开局 Schema 变动与历史楼层记录严格重放 100% 兼容', async t => {
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const base = protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });

  // 核验 state.事件 与 state.开局 无任何新增字段
  assert.deepEqual(Object.keys(base.开局).sort(), ['历史选择', '开局时间', '已封卷', '玩家', '角色组'].sort());
  for (const [id, rec] of Object.entries(base.事件)) {
    if (rec.状态 === 1) {
      assert.deepEqual(Object.keys(rec).sort(), ['分支', '实际参与者', '实际时间', '状态'].sort(), `事件 ${id} 不得新增字段`);
    } else if (rec.状态 === 2) {
      assert.deepEqual(Object.keys(rec), ['状态'], `排除事件 ${id} 不得新增字段`);
    }
  }

  // 验证视图投影、世界树投影与路由后，createHistoryAudit() 严格重放 100% 通过
  const cmd0 = [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ];
  const run0 = applyCommands(protocol, base, cmd0);
  const cmd2 = [{确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}}];
  const run2 = applyCommands(protocol, run0.state, cmd2);

  const manifest = {
    卡ID: 'fog.compat.check',
    卡版本: '1.0.0',
    程序版本: '0.3.0',
    记录格式: RECORD_FORMAT,
    程序指纹: 'a'.repeat(64),
    世界书哈希: 'b'.repeat(64),
    兼容程序: [],
  };
  const makeMsg = (id, text, state, commands, written) => {
    const msg = {message_id: id, role: 'assistant', message: text, swipe_id: 0};
    msg.data = {
      世界树: {
        记录格式: RECORD_FORMAT,
        运行清单: storedManifest(manifest),
        归属: ownershipOf(msg),
        本局: state,
        命令: commands,
        失败: [],
        已写入: written,
        记账: {方式: id === 0 ? '开场命令' : '同一模型', 应答格式: '无', 状态: '成功', 尝试次数: 1},
      },
    };
    return msg;
  };

  const chat = [
    makeMsg(0, '开场正文。', run0.state, cmd0, run0.已写入),
    {message_id: 1, role: 'user', message: '问旧事。', swipe_id: 0, data: {}},
    makeMsg(2, '秦守讲述了旧事。', run2.state, cmd2, run2.已写入),
  ];

  const audit = createHistoryAudit({protocol, manifest}).audit(chat);
  assert.equal(audit.ok, true, `历史楼层记录应 100% 重放兼容：${audit.说明 ?? ''}`);
  assert.deepEqual(audit.state, run2.state);
});
