import {test, assert, fs, path, project, fixture} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {applyCommands} from '../core/commands.mjs';
import {analyzeEventTree} from '../core/graph.mjs';
import {buildReferenceIndex} from '../core/references.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';
import {DEFAULTS, SETTINGS_KEY, keeperSettings} from '../adapter/settings.mjs';
import {createWorldTreeView, filterTreeSnapshot, FOG_HINT_TEXT} from '../adapter/tree-view.mjs';
import {renderWorldTree, TREE_CSS} from '../adapter/tree-ui.mjs';
import {installStyle, panelNode, settingsNode, REVEAL_CONFIRM_COPY} from '../adapter/ui.mjs';

const sanguoRoot = path.join(project, 'examples/three-kingdoms/worldbook');

const FORBIDDEN_METHODS = new Set([
  'html', 'removeClass', 'toggleClass', 'prepend', 'find',
  'closest', 'parent', 'siblings', 'children', 'data', 'removeAttr',
]);

// 与 adapter/smoke.mjs 同构的严格 13 方法极简 $ 桩，调用任何禁区方法立即抛错。
function makeStrictDomMock(t) {
  const savedDollar = Object.getOwnPropertyDescriptor(globalThis, '$');
  const savedToastr = Object.getOwnPropertyDescriptor(globalThis, 'toastr');
  const savedST = Object.getOwnPropertyDescriptor(globalThis, 'SillyTavern');
  const savedConfirm = Object.getOwnPropertyDescriptor(globalThis, 'confirm');
  const headChildren = [];
  const headNode = {
    append: (...items) => { headChildren.push(...items.flat(Infinity).filter(Boolean)); return headNode; },
  };
  t.after(() => {
    if (savedDollar) Object.defineProperty(globalThis, '$', savedDollar);
    else delete globalThis.$;
    if (savedToastr) Object.defineProperty(globalThis, 'toastr', savedToastr);
    else delete globalThis.toastr;
    if (savedST) Object.defineProperty(globalThis, 'SillyTavern', savedST);
    else delete globalThis.SillyTavern;
    if (savedConfirm) Object.defineProperty(globalThis, 'confirm', savedConfirm);
    else delete globalThis.confirm;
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
    if (selector === 'head') return headNode;
    if (typeof selector === 'string' && selector.startsWith('#')) {
      return {
        remove: () => {
          const id = selector.slice(1);
          for (let i = headChildren.length - 1; i >= 0; i--) {
            if (headChildren[i]?.attrs?.id === id) headChildren.splice(i, 1);
          }
        },
      };
    }
    return makeNode(selector);
  };
  globalThis.toastr = {success: () => {}, error: () => {}, warning: () => {}, info: () => {}};

  const findAll = (root, pred, out = []) => {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children ?? []) findAll(child, pred, out);
    return out;
  };
  return {
    headChildren,
    find: (root, pred) => findAll(root, pred)[0],
    findAll,
    getStyleCss: () => headChildren.find(n => n.attrs.id === 'ygg-style')?.text() ?? '',
  };
}

test('YG-TREE-VIEW-01-A2：严格懒加载时机、静态缓存复用与 panelNode 世界树页签切换', async t => {
  const {find, findAll} = makeStrictDomMock(t);
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});

  let analyzeCalls = 0;
  let indexCalls = 0;
  const treeView = createWorldTreeView({
    protocol,
    catalog,
    decl,
    analyze: (c, d) => { analyzeCalls += 1; return analyzeEventTree(c, d); },
    buildIndex: (c, d) => { indexCalls += 1; return buildReferenceIndex(c, d); },
  });

  // 1) 构造阶段零调用
  assert.equal(analyzeCalls, 0);
  assert.equal(indexCalls, 0);
  assert.equal(treeView.isLoaded(), false);
  assert.deepEqual(treeView.stats(), {loaded: false, analyzeCount: 0, indexCount: 0});

  const base = protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });
  const {state} = applyCommands(protocol, base, [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]);

  // 2) 仅构造「本局」面板但未点击「世界树」页签：无论角色/经历数量多少均显示页签条，且仍为 0 次图分析
  let renderCalls = 0;
  const panel = panelNode('本局', view.player(state), {
    worldTree: () => {
      renderCalls += 1;
      return renderWorldTree({treeView, state, revealAll: false});
    },
  });
  assert.equal(renderCalls, 0, '未点击世界树页签前不得调用 worldTree 渲染器');
  assert.equal(analyzeCalls, 0, '未点击世界树页签前 analyzeEventTree 必须为 0');
  assert.equal(indexCalls, 0, '未点击世界树页签前 buildReferenceIndex 必须为 0');

  const tabs = findAll(panel, n => n.classes.includes('ygg-tab-btn'));
  assert.deepEqual(tabs.map(b => b.attrs['data-tab']), ['all', 'roles', 'history', 'tree']);
  assert.equal(panel.attrs['data-ygg-mode'] ?? null, null);

  // 切换至「角色」/「经历」仍不触发世界树计算
  tabs[1].handlers.click();
  tabs[2].handlers.click();
  tabs[0].handlers.click();
  assert.equal(renderCalls, 0);
  assert.equal(analyzeCalls, 0);
  assert.equal(indexCalls, 0);

  // 3) 首次点击「世界树」页签：触发唯一一次静态分析并设置 data-ygg-mode="tree"，隐藏其余分区与 .ygg-hero
  const hero = find(panel, n => n.classes.includes('ygg-hero'));
  const rolesPane = find(panel, n => n.classes.includes('ygg-tab-pane') && n.attrs['data-tab'] === 'roles');
  const treePane = find(panel, n => n.classes.includes('ygg-tab-pane') && n.attrs['data-tab'] === 'tree');
  tabs[3].handlers.click();
  assert.equal(renderCalls, 1);
  assert.equal(analyzeCalls, 1);
  assert.equal(indexCalls, 1);
  assert.equal(treeView.isLoaded(), true);
  assert.equal(panel.attrs['data-ygg-mode'], 'tree');
  assert.equal(hero.shown, false, '切入世界树页签时应隐藏 .ygg-hero');
  assert.equal(rolesPane.shown, false, '切入世界树页签时应隐藏其余本局分区');
  assert.equal(treePane.shown, true);

  // 4) 切回「全部」移除 data-ygg-mode 且隐藏世界树；再次切回「世界树」不重复渲染或分析
  tabs[0].handlers.click();
  assert.equal(panel.attrs['data-ygg-mode'], null);
  assert.equal(hero.shown, true);
  assert.equal(rolesPane.shown, true);
  assert.equal(treePane.shown, false, '切回「全部」时不得将世界树展示在全部视图里');

  tabs[3].handlers.click();
  assert.equal(renderCalls, 1, '同一弹窗内再次切入世界树应复用已渲染 DOM');
  assert.equal(analyzeCalls, 1, '再次切入不得重复执行图分析');
  assert.equal(indexCalls, 1, '再次切入不得重复构建引用索引');

  // 5) 切换不同状态调用 snapshot，依旧复用静态缓存
  const later = applyCommands(protocol, state, [{写场景: {当前时间: '潮历071年04月20日'}}]).state;
  treeView.snapshot(later, {revealAll: true});
  assert.equal(analyzeCalls, 1);
  assert.equal(indexCalls, 1);

  // 6) 即使角色与经历极简（仅有「此刻」），只要传入 worldTree 仍必须展示页签条
  const minimalPanel = panelNode('本局', [{标题: '此刻', 展开: true, 项: [['时间', '潮历071年04月01日']]}], {
    worldTree: () => renderWorldTree({treeView, state, revealAll: false}),
  });
  const minimalTabs = findAll(minimalPanel, n => n.classes.includes('ygg-tab-btn'));
  assert.deepEqual(minimalTabs.map(b => b.attrs['data-tab']), ['all', 'tree']);
});

test('YG-TREE-VIEW-01-A2：迷雾模式严格零剧透红线、不透明迷雾计数与零状态修改', async t => {
  const {find, findAll} = makeStrictDomMock(t);
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const treeView = createWorldTreeView({protocol, catalog, decl});

  // 构造包含：已确认预设事件(拜师/秦守讲旧事)、已确认动态事件(海风拾贝)、候选(大雾之夜)、已排除/未到事件、
  // 已初始化角色(秦守/灯塔学徒)与未登场角色(白棠)的真实局状态
  const base = protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });
  const {state} = applyCommands(protocol, base, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true, 灯塔学徒: true}}},
    {确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}},
    {写场景: {当前时间: '潮历071年04月20日'}},
    {动态事件: {事件ID: '海风拾贝', 摘要: '在礁石边捡到一枚旧铜扣。', 实际参与者: ['玩家', '秦守'], 变化: []}},
  ]);

  const stateBefore = JSON.stringify(state);
  const catalogBefore = JSON.stringify(catalog);
  const declBefore = JSON.stringify(decl);

  const fogSnap = treeView.snapshot(state, {revealAll: false});
  const fogJson = JSON.stringify(fogSnap);

  // 1) 已确认预设事件与动态事件可见，不包含 初次登场·*
  assert.equal(fogSnap.全貌, false);
  assert.equal(fogSnap.迷雾提示, FOG_HINT_TEXT);
  assert.doesNotMatch(fogJson, /初次登场·/);
  assert.match(fogJson, /秦守讲旧事/);
  assert.match(fogJson, /海风拾贝/);

  // 2) 未确认事件（大雾之夜=候选、港务署问责=未到、出师考核=未到）绝对零泄露
  for (const forbidden of [
    '大雾之夜', '北湾大雾', '灯芯被湿冷的海风压灭',
    '港务署问责', '出师考核',
    '讲述并示范', // 秦守讲旧事未走分支
    '候选', '已排除', '待登记', '隐秘信息',
  ]) {
    assert.equal(fogJson.includes(forbidden), false, `迷雾模式数据快照不得泄露：${forbidden}`);
  }

  // 未确认事件详情必须硬拒绝返回 null
  assert.equal(treeView.eventDetail(state, '大雾之夜', {revealAll: false}), null);
  assert.equal(treeView.eventDetail(state, '港务署问责', {revealAll: false}), null);

  // 已确认事件详情不得泄露未选分支、隐秘信息、原始变化表或未确认下游事件 ID
  const confirmedDetail = treeView.eventDetail(state, '秦守讲旧事', {revealAll: false});
  assert.ok(confirmedDetail);
  const detailJson = JSON.stringify(confirmedDetail);
  assert.equal(confirmedDetail.所走分支, '讲述');
  assert.equal('分支' in confirmedDetail, false);
  assert.equal('变化' in confirmedDetail, false);
  assert.equal('隐秘信息' in confirmedDetail, false);
  assert.equal('门槛' in confirmedDetail, false);
  assert.doesNotMatch(detailJson, /讲述并示范|隐秘信息|门槛|大雾之夜|港务署问责|出师考核|路径/);

  // 检验已确认事件的局部关系将未确认下游折叠为不透明迷雾关联计数（大雾之夜已确认时，下游「港务署问责」隐于迷雾）
  const afterStorm = applyCommands(protocol, state, [{确认事件: {事件ID: '大雾之夜', 分支ID: '发生'}}]).state;
  const stormFogDetail = treeView.eventDetail(afterStorm, '大雾之夜', {revealAll: false});
  assert.ok(stormFogDetail);
  assert.ok(stormFogDetail.局部关系.迷雾关联数 >= 1, '指向未确认事件的上下游关联应折叠为迷雾关联数');
  assert.equal(JSON.stringify(stormFogDetail).includes('港务署问责'), false, '迷雾局部关系不得泄露未确认下游事件 ID');
  assert.equal(JSON.stringify(stormFogDetail).includes('灯芯被湿冷的海风压灭'), false, '迷雾已确认事件详情不得泄露隐秘信息');

  // 3) 角色图鉴：未登场角色（白棠/周岚）不出现在图鉴；未启用角色（周岚）与白棠的未来/异版本档案零泄露
  const roleIds = fogSnap.角色图鉴.角色组.map(r => r.角色组ID);
  assert.ok(roleIds.includes('秦守'));
  assert.ok(roleIds.includes('灯塔学徒'));
  assert.equal(roleIds.includes('白棠'), false, '未登场角色白棠不得出现在迷雾角色图鉴');
  assert.equal(roleIds.includes('周岚'), false, '未启用角色周岚不得出现在迷雾角色图鉴');
  assert.equal(fogJson.includes('周岚'), false, '迷雾数据快照不得泄露未启用角色周岚');
  assert.equal(fogJson.includes('白棠·船长'), false, '迷雾数据快照不得泄露白棠异版本');
  assert.equal(fogJson.includes('白棠·航海期'), false, '迷雾数据快照不得泄露白棠未来分期档案');
  assert.equal(fogJson.includes('生效条件'), false, '迷雾数据快照不得泄露任何档案生效条件');
  for (const role of fogSnap.角色图鉴.角色组) {
    assert.equal(role.档案.length, 1, `${role.角色组ID} 迷雾下只能返回单一当前生效档案`);
    assert.equal('生效条件' in role.档案[0], false);
    assert.equal('前置档案' in role.档案[0], false);
  }

  // 当多期角色「白棠」登场时，迷雾模式仍仅展示其当前生效的单一档案，绝不暴露「白棠·航海期」或「白棠·船长」
  const withBai = applyCommands(protocol, state, [{确认初始化: {角色组ID: '白棠'}}]).state;
  const baiFog = treeView.snapshot(withBai, {revealAll: false});
  const baiCard = baiFog.角色图鉴.角色组.find(r => r.角色组ID === '白棠');
  assert.ok(baiCard, '白棠初始化后应出现在迷雾角色图鉴');
  assert.equal(baiCard.档案.length, 1, '白棠在迷雾模式只能展示单一当前生效档案');
  assert.equal(JSON.stringify(baiCard).includes('白棠·航海期'), false, '不得泄露白棠其他分期档案');
  assert.equal(JSON.stringify(baiCard).includes('白棠·船长'), false, '不得泄露白棠其他版本');

  // 4) 条目图鉴：仅返回已探索条目，其余折叠为进度计数
  const locLib = fogSnap.条目图鉴.库.find(l => l.库名 === '地点');
  assert.ok(locLib);
  assert.ok(locLib.条目.some(e => e.条目ID === '灯塔'), '当前地点「灯塔」应已探索');
  assert.match(locLib.探索进度文本, /^已探索 \d+ \/ 共 \d+$/);

  // 5) 迷雾 DOM 渲染：零泄露、无任何一键剧透按钮、底部有极淡无按钮文字提示
  const fogDom = renderWorldTree({treeView, state, revealAll: false});
  const fogDomText = fogDom.text();
  for (const forbidden of ['大雾之夜', '北湾大雾', '港务署问责', '出师考核', '讲述并示范', '周岚', '白棠·航海期', '灯芯被湿冷的海风压灭']) {
    assert.equal(fogDomText.includes(forbidden), false, `迷雾模式 DOM 文本不得泄露：${forbidden}`);
  }
  const spoilerBtns = findAll(fogDom, n => n.tag === '<button>' && /全貌|剧透|拨开迷雾/.test(n.text()));
  assert.deepEqual(spoilerBtns, [], '迷雾模式世界树内严禁出现任何一键开启剧透按钮');
  const footer = find(fogDom, n => n.classes.includes('ygg-tree-fog-footer'));
  assert.ok(footer, '迷雾模式底部必须渲染极淡提示');
  assert.equal(footer.tag, '<div>');
  assert.equal(footer.text(), FOG_HINT_TEXT);
  assert.equal(footer.handlers.click, undefined, '底部提示必须无点击事件');

  // 6) 严格零状态修改
  assert.equal(JSON.stringify(state), stateBefore, '投影与渲染严禁修改 state');
  assert.equal(JSON.stringify(catalog), catalogBefore, '投影与渲染严禁修改 catalog');
  assert.equal(JSON.stringify(decl), declBefore, '投影与渲染严禁修改 decl');
});

test('YG-TREE-VIEW-01-A3：DEFAULTS.世界树全貌 与调试独立，勾选拦截二次确认、取消回退零写入与确认持久化', async t => {
  const {find} = makeStrictDomMock(t);

  // 1) DEFAULTS.世界树全貌 === false 且与 调试 独立
  assert.equal(DEFAULTS.世界树全貌, false);
  assert.equal(DEFAULTS.调试, false);

  const savedGet = Object.getOwnPropertyDescriptor(globalThis, 'getVariables');
  t.after(() => {
    if (savedGet) Object.defineProperty(globalThis, 'getVariables', savedGet);
    else delete globalThis.getVariables;
  });
  globalThis.getVariables = () => ({[SETTINGS_KEY]: {世界树全貌: true}});
  assert.equal(keeperSettings().世界树全貌, true);
  assert.equal(keeperSettings().调试, false, '开启 世界树全貌 不得自动开启 调试');
  globalThis.getVariables = () => ({[SETTINGS_KEY]: {调试: true}});
  assert.equal(keeperSettings().调试, true);
  assert.equal(keeperSettings().世界树全貌, false, '开启 调试 不得篡改 世界树全貌');

  // 2) 通过 SillyTavern.callGenericPopup 测默认二次确认闭环
  const popupHistory = [];
  let nextPopupReturn = 0;
  globalThis.SillyTavern = {
    POPUP_TYPE: {TEXT: 1, CONFIRM: 2},
    POPUP_RESULT: {AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null},
    callGenericPopup: async (node, type, input, options) => {
      popupHistory.push({text: node.text(), type, options});
      return nextPopupReturn;
    },
  };

  const savedPatches = [];
  const form = settingsNode({
    current: {...DEFAULTS},
    save: patch => { savedPatches.push(patch); return Promise.resolve(); },
    pull: async () => [],
    test: async () => ({文本: 'ok'}),
  });
  const revealInput = find(form, n => n.tag === '<input>' && n.attrs['data-ygg-setting'] === 'worldTreeReveal');
  assert.ok(revealInput, '设置「显示」区应渲染「窥探命运全貌」复选框');
  assert.equal(revealInput.prop('checked'), false);
  assert.match(form.text(), /窥探命运全貌/);

  // 勾选但点取消（0）：复选框立即回退，0 写入
  nextPopupReturn = 0;
  const evCancel = {target: {checked: true}};
  await revealInput.handlers.change(evCancel);
  assert.equal(popupHistory.length, 1);
  assert.equal(popupHistory[0].type, 2);
  assert.match(popupHistory[0].text, new RegExp(REVEAL_CONFIRM_COPY.title));
  assert.equal(popupHistory[0].options.okButton, '拨开迷雾');
  assert.equal(popupHistory[0].options.cancelButton, '止步于此');
  assert.equal(revealInput.prop('checked'), false);
  assert.equal(evCancel.target.checked, false);
  assert.deepEqual(savedPatches, [], '取消弹窗时严禁调用 save');

  // 直接关闭弹窗（null）：同样回退且 0 写入
  nextPopupReturn = null;
  const evClose = {target: {checked: true}};
  await revealInput.handlers.change(evClose);
  assert.equal(revealInput.prop('checked'), false);
  assert.equal(evClose.target.checked, false);
  assert.deepEqual(savedPatches, [], '直接关闭弹窗时严禁调用 save');

  // 点「拨开迷雾」（1）：持久化 {世界树全貌: true}
  nextPopupReturn = 1;
  await revealInput.handlers.change({target: {checked: true}});
  assert.equal(revealInput.prop('checked'), true);
  assert.deepEqual(savedPatches, [{世界树全貌: true}]);

  // 取消勾选（true -> false）：不弹窗，直接保存 {世界树全貌: false}
  const popupsBeforeOff = popupHistory.length;
  await revealInput.handlers.change({target: {checked: false}});
  assert.equal(popupHistory.length, popupsBeforeOff, '关闭全貌不得再弹窗打扰');
  assert.equal(revealInput.prop('checked'), false);
  assert.deepEqual(savedPatches, [{世界树全貌: true}, {世界树全貌: false}]);

  // 3) 无宿主弹窗时安全回退（globalThis.confirm 缺失时默认拒绝，确保不意外开启）
  delete globalThis.SillyTavern;
  delete globalThis.confirm;
  const fallbackSaves = [];
  const fallbackForm = settingsNode({
    current: {...DEFAULTS},
    save: patch => { fallbackSaves.push(patch); return Promise.resolve(); },
    pull: async () => [],
    test: async () => ({文本: 'ok'}),
  });
  const fbInput = find(fallbackForm, n => n.tag === '<input>' && n.attrs['data-ygg-setting'] === 'worldTreeReveal');
  await fbInput.handlers.change({target: {checked: true}});
  assert.equal(fbInput.prop('checked'), false);
  assert.deepEqual(fallbackSaves, []);
});

test('YG-TREE-VIEW-01-A4：全貌模式三大视图、实时状态叠加（已发生/待登记/候选/已排除/未触达/不可达）与局部关系跳转', async t => {
  const {find, findAll} = makeStrictDomMock(t);
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});

  // 在内存中追加一个确定静态不可达的事件，检验「不可达」徽章；绝不改盘上夹具
  const augmented = structuredClone(catalog);
  augmented.events.push({
    id: '幽灵回响',
    文件: '历史/事件/幽灵回响/事件.txt',
    内容: {
      事件ID: '幽灵回响',
      事件标题: '幽灵回响',
      事件概要: '前置成环导致静态不可达的测试事件。',
      主类型: '世界',
      标签: ['测试'],
      事件结果: ['剧情条件变化'],
      影响范围: '北湾',
      触发时间: {最早: '潮历071年05月01日', 最晚: '潮历071年05月10日'},
      地点: ['北湾'],
      确认策略: '仅作候选',
      核心参与者: [],
      门槛: {事件确认: {事件ID: '幽灵回响'}},
      默认分支: '发生',
      分支: [{分支ID: '发生', 分支条件: '无', 分支结果: '无', 变化: []}],
    },
    角色位置: [],
  });

  const protocol = createProtocol({catalog: augmented, decl});
  const treeView = createWorldTreeView({protocol, catalog: augmented, decl});

  // 在 04月20日（大雾之夜候选）前先确认 秦守讲旧事，且 04月21日 时使 大雾之夜 成为 待登记；同时检查另一态含 候选 与 已排除
  const base = protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });
  const step1 = applyCommands(protocol, base, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true, 灯塔学徒: true}}},
    {确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}},
    {写场景: {当前时间: '潮历071年04月20日'}},
  ]).state;

  // 在 step1 上：秦守讲旧事=已发生，大雾之夜=候选，港务署问责=已排除（周岚默认未启用），出师考核=未触达，幽灵回响=未触达+静态不可达
  const snap1 = treeView.snapshot(step1, {revealAll: true});
  const allEv1 = [...snap1.主树.事件串.flatMap(c => c.事件), ...snap1.主树.独立事件];
  const byId1 = new Map(allEv1.map(e => [e.事件ID, e]));
  assert.equal(byId1.get('秦守讲旧事').本局状态, '已发生');
  assert.equal(byId1.get('秦守讲旧事').所走分支, '讲述');
  assert.equal(byId1.get('大雾之夜').本局状态, '候选');
  assert.equal(byId1.get('港务署问责').本局状态, '已排除');
  assert.equal(byId1.get('出师考核').本局状态, '未触达');
  assert.equal(byId1.get('幽灵回响').静态可达, false);

  // 制造 待登记（不写入事件直接将时间改到 04月21日）与 已排除（开局历史选择 未发生）
  const pendingState = structuredClone(step1);
  pendingState.世界.当前时间 = '潮历071年04月21日';
  const snapPending = treeView.snapshot(pendingState, {revealAll: true});
  const pendingMap = new Map([...snapPending.主树.事件串.flatMap(c => c.事件), ...snapPending.主树.独立事件].map(e => [e.事件ID, e]));
  assert.equal(pendingMap.get('大雾之夜').本局状态, '待登记');

  const excludedState = protocol.seal({
    开局时间: '潮历071年04月31日',
    历史选择: {港务署问责: '未发生'},
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  });
  const snapExcluded = treeView.snapshot(excludedState, {revealAll: true});
  const excludedMap = new Map([...snapExcluded.主树.事件串.flatMap(c => c.事件), ...snapExcluded.主树.独立事件].map(e => [e.事件ID, e]));
  assert.equal(excludedMap.get('港务署问责').本局状态, '已排除');

  // filterTreeSnapshot 关键词与状态筛选
  const filteredHot = filterTreeSnapshot(snap1, {status: '候选'});
  assert.ok(filteredHot.匹配事件总数 >= 1);
  assert.ok(filteredHot.事件串.flatMap(c => c.事件).concat(filteredHot.独立事件).every(e => e.本局状态 === '候选'));
  const filteredUnreach = filterTreeSnapshot(snap1, {status: '不可达'});
  assert.equal(filteredUnreach.独立事件.some(e => e.事件ID === '幽灵回响'), true);

  // 完整 DOM 渲染 + 搜索筛选 + 局部上下游关系点击跳转聚焦 + 角色图鉴与条目图鉴切换
  const fullDom = renderWorldTree({treeView, state: step1, revealAll: true});
  assert.match(fullDom.text(), /命运全貌/);
  assert.match(fullDom.text(), /北湾大雾〔大雾之夜〕/);
  assert.equal(find(fullDom, n => n.classes.includes('ygg-tree-fog-footer')), undefined, '全貌模式不应渲染迷雾提示');

  // 先筛选只看「港务署问责」，再点它的上游关系跳转到「大雾之夜」并自动清筛选定位
  const searchBox = find(fullDom, n => n.attrs['data-tree-filter'] === 'query');
  searchBox.handlers.input({target: {value: '港务署问责'}});
  const askBtn = find(fullDom, n => n.attrs['data-event-id'] === '港务署问责');
  assert.ok(askBtn, '搜索应命中港务署问责');
  askBtn.handlers.click({preventDefault() {}});
  const detailNode = find(fullDom, n => n.classes.includes('ygg-tree-detail'));
  assert.match(detailNode.text(), /港务署问责/);
  const jumpBtn = find(detailNode, n => n.attrs['data-jump-event'] === '大雾之夜');
  assert.ok(jumpBtn, '港务署问责详情应包含上游关联「大雾之夜」跳转按钮');
  jumpBtn.handlers.click({preventDefault() {}});
  assert.match(detailNode.text(), /北湾大雾/);
  assert.match(detailNode.text(), /灯芯被湿冷的海风压灭/, '全貌模式事件详情应展示隐秘信息');
  assert.equal(searchBox.val(), '', '跳转至被筛选隐藏的关联事件时应自动重置筛选');

  // 切换至「角色图鉴」与「条目图鉴」
  const subtabs = findAll(fullDom, n => n.classes.includes('ygg-tree-subtab'));
  assert.deepEqual(subtabs.map(b => b.attrs['data-tree-tab']), ['tree', 'roles', 'entries']);
  subtabs[1].handlers.click();
  const rolesPane = find(fullDom, n => n.attrs['data-tree-pane'] === 'roles');
  assert.equal(rolesPane.shown, true);
  assert.match(rolesPane.text(), /白棠/);
  assert.match(rolesPane.text(), /秦守/);
  subtabs[2].handlers.click();
  const entriesPane = find(fullDom, n => n.attrs['data-tree-pane'] === 'entries');
  assert.equal(entriesPane.shown, true);
  assert.match(entriesPane.text(), /地点/);
  assert.match(entriesPane.text(), /装备/);
});

test('YG-TREE-VIEW-01-A4：大卡 examples/three-kingdoms（150 事件 / 37 角色组 / 86 条目）迷雾与全貌无错渲染', async t => {
  const {find} = makeStrictDomMock(t);
  const {catalog, decl} = await compileWorldbook(sanguoRoot, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const treeView = createWorldTreeView({protocol, catalog, decl});

  const state = protocol.seal({
    方案: '榜前长叹',
    玩家: {模式: '自建', 档案: {姓名: '无名游侠', 性别: '男', 出生年: '中平前020年'}},
  });
  const afterOpen = applyCommands(protocol, state, [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '城门榜前'}, 在场: {刘备: true, 张飞: true}}},
  ]).state;

  // 1) 自建开局迷雾模式（1A）：全部他人封卷前史隐藏（已发生数 === 0），未确认事件与未登场角色零泄露
  const fogSnap = treeView.snapshot(afterOpen, {revealAll: false});
  assert.equal(fogSnap.摘要.事件总数, 150);
  assert.equal(fogSnap.摘要.角色总数, 37);
  assert.equal(fogSnap.摘要.条目总数, 86);
  assert.equal(fogSnap.摘要.已发生数, 0, '自建开局未推进时，迷雾模式不应提前显现他人封卷前史');
  assert.equal(fogSnap.摘要.迷雾事件数, 150);
  assert.equal(fogSnap.主树.事件串.length, 0);
  assert.equal(fogSnap.主树.独立事件.length, 0);

  const sealedPrehistoryEvent = catalog.events.find(ev => afterOpen.事件?.[ev.id]?.状态 === 1);
  assert.ok(sealedPrehistoryEvent, '三国演义榜前长叹应存在封卷前史事件');
  assert.equal(treeView.eventDetail(afterOpen, sealedPrehistoryEvent.id, {revealAll: false}), null,
    '自建开局迷雾模式下隐藏的封卷前史详情必须返回 null');

  const unconfirmedEvent = catalog.events.find(ev => afterOpen.事件?.[ev.id]?.状态 !== 1);
  assert.ok(unconfirmedEvent, '三国演义应存在尚未发生的后期事件');
  assert.equal(treeView.eventDetail(afterOpen, unconfirmedEvent.id, {revealAll: false}), null);

  const fogDom = renderWorldTree({treeView, state: afterOpen, revealAll: false});
  assert.equal(fogDom.text().includes(unconfirmedEvent.id), false, `三国迷雾 DOM 不得泄露未发生事件 ${unconfirmedEvent.id}`);

  // 1b) 扮演刘备开局：迷雾下仅可见刘备自身参与的前史（附 前史: true），他人前史仍隐藏
  const rpState = protocol.seal({
    方案: '榜前长叹',
    玩家: {模式: '扮演', 扮演角色组: '刘备'},
  });
  const rpAfterOpen = applyCommands(protocol, rpState, [
    {确认初始化: {角色组ID: '刘备'}},
    {确认初始化: {角色组ID: '张飞'}},
    {写场景: {当前地点: {地标: '涿县', 场景: '城门榜前'}, 在场: {张飞: true}}},
  ]).state;
  const rpFogSnap = treeView.snapshot(rpAfterOpen, {revealAll: false});
  assert.ok(rpFogSnap.摘要.已发生数 > 0, '扮演刘备时迷雾下应可见刘备自身亲历的前史');
  const rpFogEvents = [...rpFogSnap.主树.事件串.flatMap(c => c.事件), ...rpFogSnap.主树.独立事件];
  assert.ok(rpFogEvents.every(ev => ev.前史 === true), '开局未推进时可见的扮演前史均应带 前史: true');
  assert.ok(rpFogEvents.some(ev => ev.事件ID === '榜行涿县引刘备'));
  const otherPrehistory = catalog.events.find(ev => rpAfterOpen.事件?.[ev.id]?.状态 === 1
    && !(rpAfterOpen.事件[ev.id].实际参与者 ?? []).includes('刘备'));
  assert.ok(otherPrehistory, '应存在刘备未参与的他人封卷前史');
  assert.equal(treeView.eventDetail(rpAfterOpen, otherPrehistory.id, {revealAll: false}), null,
    '扮演模式下他人未参与的前史在迷雾模式仍须隐藏');

  // 1c) 自建开局后局内确认「榜前定交」：立即可见于迷雾且 前史 === false
  const afterConfirm = applyCommands(protocol, afterOpen, [
    {确认事件: {事件ID: '榜前定交', 分支ID: '定交'}},
  ]).state;
  const confirmFogSnap = treeView.snapshot(afterConfirm, {revealAll: false});
  assert.equal(confirmFogSnap.摘要.已发生数, 1);
  const confirmFogEvents = [...confirmFogSnap.主树.事件串.flatMap(c => c.事件), ...confirmFogSnap.主树.独立事件];
  assert.deepEqual(confirmFogEvents.map(ev => ev.事件ID), ['榜前定交']);
  assert.equal(confirmFogEvents[0].前史, false);
  const confirmDetail = treeView.eventDetail(afterConfirm, '榜前定交', {revealAll: false});
  assert.ok(confirmDetail);
  assert.equal(confirmDetail.前史, false);

  // 2) 全貌模式：全部 150 事件、37 角色组、86 条目完整投影并在极简 DOM 桩中无错渲染
  const fullSnap = treeView.snapshot(afterOpen, {revealAll: true});
  const fullEvents = [...fullSnap.主树.事件串.flatMap(c => c.事件), ...fullSnap.主树.独立事件];
  assert.equal(fullEvents.length, 150);
  assert.ok(fullEvents.some(ev => ev.前史 === true), '全貌模式应对封卷前史标注 前史: true');
  assert.equal(fullSnap.角色图鉴.角色组.length, 37);
  assert.equal(fullSnap.条目图鉴.库.reduce((s, l) => s + l.条目.length, 0), 86);

  const fullDom = renderWorldTree({treeView, state: afterOpen, revealAll: true});
  assert.match(fullDom.text(), /命运全貌/);
  assert.match(fullDom.text(), /前史/);
  assert.ok(find(fullDom, n => n.attrs['data-event-id'] === unconfirmedEvent.id), '全貌模式应渲染全部 150 个事件节点');
});

test('YG-TREE-VIEW-01-A1/A6：样式命名空间隔离、宽弹窗扩展规则与零外链约束', async t => {
  const {getStyleCss} = makeStrictDomMock(t);
  installStyle({主题: 'modern'});
  const css = getStyleCss();

  assert.match(
    css,
    /dialog\.popup:is\(\.wide_dialogue_popup,\s*\.large_dialogue_popup\):has\(\.ygg-panel\[data-ygg-mode="tree"\]\)\s*\{[^}]*width:\s*min\(1200px,\s*calc\(100dvw\s*-\s*24px\)\)\s*!important;/,
    '切入世界树页签时应扩展宽弹窗至 min(1200px, calc(100dvw - 24px)) !important',
  );
  assert.ok(css.includes('.ygg-tree-root'), 'installStyle 应注入 .ygg-tree-* 样式');
  assert.match(TREE_CSS, /@container\s*\(\s*max-width:\s*720px\s*\)/, '世界树布局须含窄容器单列折行规则');
  assert.doesNotMatch(TREE_CSS, /https?:\/\/|@import\b/i, 'TREE_CSS 严禁包含外链或 @import');

  // 核验 runtime.mjs 不在顶层或 init 中预计算图分析
  const runtimeSrc = await fs.readFile(path.join(project, 'adapter/runtime.mjs'), 'utf8');
  assert.doesNotMatch(runtimeSrc, /\banalyzeEventTree\s*\(/, 'runtime.mjs 不得直接调用 analyzeEventTree');
  assert.doesNotMatch(runtimeSrc, /\bbuildReferenceIndex\s*\(/, 'runtime.mjs 不得直接调用 buildReferenceIndex');
});
