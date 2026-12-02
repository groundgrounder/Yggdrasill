import {test, assert, fs, path, project, fixture, edit, loadRouting, R0, S, W, route} from './router-helpers.mjs';
import {DEBUT_PREFIX, FORBIDDEN_TERMS} from '../core/contract.mjs';
import {playerID, isPlayerControlled} from '../core/protocol.mjs';
import {createRouter, isSealedPrehistory as routerIsSealedPrehistory} from '../core/router.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {createView, isSealedPrehistory as viewIsSealedPrehistory} from '../adapter/view.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';

test('YG-ROUTE-02-A2-1：playerID、isPlayerControlled 与 readView.playerID 覆盖自建、扮演与缺省边界', async () => {
  assert.equal(playerID(null), null);
  assert.equal(playerID(undefined), null);
  assert.equal(playerID({}), null);
  assert.equal(playerID({开局: {}}), null);
  assert.equal(playerID({开局: {玩家: {模式: '未知'}}}), null);
  assert.equal(playerID({开局: {玩家: {模式: '扮演'}}}), null);
  assert.equal(playerID({开局: {玩家: {模式: '扮演', 扮演角色组: ''}}}), null);
  assert.equal(playerID({开局: {玩家: {模式: '扮演', 扮演角色组: '   '}}}), null);

  const customState = {开局: {玩家: {模式: '自建', 档案: {}}}};
  assert.equal(playerID(customState), '玩家');
  assert.equal(isPlayerControlled(customState, '玩家'), true);
  assert.equal(isPlayerControlled(customState, '秦守'), false);
  assert.equal(isPlayerControlled(customState, ''), false);
  assert.equal(isPlayerControlled(customState, null), false);
  assert.equal(isPlayerControlled(customState, undefined), false);

  const roleplayState = {开局: {玩家: {模式: '扮演', 扮演角色组: '秦守'}}};
  assert.equal(playerID(roleplayState), '秦守');
  assert.equal(isPlayerControlled(roleplayState, '秦守'), true);
  assert.equal(isPlayerControlled(roleplayState, '玩家'), false);
  assert.equal(isPlayerControlled(roleplayState, '灯塔学徒'), false);
  assert.equal(isPlayerControlled(null, '玩家'), false);
  assert.equal(isPlayerControlled({}, null), false);

  const {protocol} = await loadRouting();
  const sealedCustom = S(protocol, '072', {玩家: {模式: '自建', 档案: {姓名: '阿七'}}});
  assert.equal(protocol.createReadView(sealedCustom).playerID(), '玩家');
  const sealedRoleplay = S(protocol, '072', {玩家: {模式: '扮演', 扮演角色组: '秦守'}});
  assert.equal(protocol.createReadView(sealedRoleplay).playerID(), '秦守');
  assert.equal(protocol.createReadView({开局: {已封卷: false}}).playerID(), null);
});

test('YG-ROUTE-02-A2-2：自建与扮演模式玩家一律排 <在场角色> 首位，其余按码点序且审计一致', async () => {
  const {protocol, router} = await loadRouting();

  // 自建模式：玩家排首位，其余按码点序（灯塔学徒 < 白棠 < 秦守）
  const customState = W(protocol, S(protocol, '072', {玩家: {模式: '自建', 档案: {姓名: '海生'}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {秦守: true, 白棠: true, 灯塔学徒: true},
  }).state;
  const customRes = route(router, customState, []);
  const customOrder = customRes.context.在场角色.map(item => item.角色组ID);
  assert.deepEqual(customOrder, ['玩家', '灯塔学徒', '白棠', '秦守']);
  assert.deepEqual(customRes.audit.在场角色.选入.map(item => item.角色组ID), customOrder);

  // 扮演模式：特意选码点最靠后的「秦守」，应排第 1 位，其余按码点序（灯塔学徒 < 白棠）
  const rpState = W(protocol, S(protocol, '072', {玩家: {模式: '扮演', 扮演角色组: '秦守'}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {白棠: true, 灯塔学徒: true},
  }).state;
  const rpRes = route(router, rpState, []);
  const rpOrder = rpRes.context.在场角色.map(item => item.角色组ID);
  assert.deepEqual(rpOrder, ['秦守', '灯塔学徒', '白棠']);
  assert.deepEqual(rpRes.audit.在场角色.选入.map(item => item.角色组ID), rpOrder);
});

test('YG-ROUTE-02-A2-3：玩家扮演: true 在完整、精简、最小与档案异常降级四态全统一，非玩家绝不带该键', async t => {
  // 自建模式三态：完整、精简、最小
  for (const [label, settings, expectedForm] of [
    ['完整', {}, '完整'],
    ['精简', {在场角色: {完整人数: 0}}, '精简'],
    ['最小', {在场角色: {完整人数: 0, 字符: 0}}, '最小'],
  ]) {
    const {protocol, router} = await loadRouting(undefined, settings);
    const state = R0(protocol);
    const res = route(router, state, []);
    assert.equal(res.context.在场角色[0].角色组ID, '玩家', `自建-${label} 玩家应在首位`);
    assert.equal(res.audit.在场角色.选入[0].形式, expectedForm, `自建-${label} 形式匹配`);
    assert.equal(res.context.在场角色[0].玩家扮演, true, `自建-${label} 必须含 玩家扮演: true`);
    for (const npc of res.context.在场角色.slice(1)) {
      assert.equal(Object.hasOwn(npc, '玩家扮演'), false, `自建-${label} 非玩家 ${npc.角色组ID} 不得带 玩家扮演`);
    }
  }

  // 扮演模式三态：完整、精简、最小
  for (const [label, settings, expectedForm] of [
    ['完整', {}, '完整'],
    ['精简', {在场角色: {完整人数: 0}}, '精简'],
    ['最小', {在场角色: {完整人数: 0, 字符: 0}}, '最小'],
  ]) {
    const {protocol, router} = await loadRouting(undefined, settings);
    const state = W(protocol, S(protocol, '072', {玩家: {模式: '扮演', 扮演角色组: '秦守'}}), {
      当前地点: {地标: '灯塔', 场景: '值守室'},
      在场: {灯塔学徒: true},
    }).state;
    const res = route(router, state, []);
    assert.equal(res.context.在场角色[0].角色组ID, '秦守', `扮演-${label} 扮演角色应在首位`);
    assert.equal(res.audit.在场角色.选入[0].形式, expectedForm, `扮演-${label} 形式匹配`);
    assert.equal(res.context.在场角色[0].玩家扮演, true, `扮演-${label} 必须含 玩家扮演: true`);
    for (const npc of res.context.在场角色.slice(1)) {
      assert.equal(Object.hasOwn(npc, '玩家扮演'), false, `扮演-${label} 非玩家 ${npc.角色组ID} 不得带 玩家扮演`);
    }
  }

  // 扮演模式第 4 态：档案异常降级（制造灯塔学徒档案冲突）
  const root = await fixture(t);
  await edit(root, '角色/灯塔学徒/角色组.yaml', group => {
    delete group.档案.find(item => item.档案ID === '林澜·学徒期').前置档案;
  });
  const loaded = await loadRouting(root);
  const rpConflictState = W(loaded.protocol, S(loaded.protocol, '072', {玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {秦守: true},
  }).state;
  const rpConflict = route(loaded.router, rpConflictState, []);
  assert.equal(rpConflict.audit.在场角色.选入[0].角色组ID, '灯塔学徒');
  assert.equal(rpConflict.audit.在场角色.选入[0].形式, '异常');
  assert.deepEqual(rpConflict.context.在场角色[0], {角色组ID: '灯塔学徒', 显示名: '林澜', 玩家扮演: true});
  assert.equal(Object.hasOwn(rpConflict.context.在场角色[1], '玩家扮演'), false);

  // 对照：非玩家角色发生档案冲突时绝不带 玩家扮演
  const npcConflict = route(loaded.router, R0(loaded.protocol), []);
  assert.deepEqual(npcConflict.context.在场角色.find(item => item.角色组ID === '灯塔学徒'), {角色组ID: '灯塔学徒', 显示名: '林澜'});
  assert.equal(npcConflict.context.在场角色[0].玩家扮演, true);
});

test('YG-ROUTE-02-A2-4：<世界状态>.玩家角色 键值口径、字段顺序与合成缺省保护', async () => {
  const {protocol, router} = await loadRouting();

  // 1) 自建有姓名 + 有当前地点：玩家角色紧跟当前地点、先于剧情标记
  const namedCustom = W(protocol, S(protocol, '072', {玩家: {模式: '自建', 档案: {姓名: '海生'}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
  }).state;
  const namedRes = route(router, namedCustom, []);
  assert.deepEqual(namedRes.context.世界状态.玩家角色, {角色组ID: '玩家', 显示名: '海生'});
  assert.equal(namedRes.context.世界状态.玩家角色.显示名, namedRes.context.在场角色[0].显示名);
  const namedKeys = Object.keys(namedRes.context.世界状态);
  assert.equal(namedKeys.indexOf('玩家角色'), namedKeys.indexOf('当前地点') + 1);
  assert.ok(namedKeys.indexOf('玩家角色') < namedKeys.indexOf('剧情标记'));

  // 2) 自建缺姓名 + 无当前地点：回退「玩家」，位于当前时间之后、剧情标记之前
  const anonCustom = S(protocol, '072', {玩家: {模式: '自建', 档案: {}}});
  const anonRes = route(router, anonCustom, []);
  assert.deepEqual(anonRes.context.世界状态.玩家角色, {角色组ID: '玩家', 显示名: '玩家'});
  const anonKeys = Object.keys(anonRes.context.世界状态);
  assert.equal(anonKeys.indexOf('当前地点'), -1);
  assert.equal(anonKeys.indexOf('玩家角色'), anonKeys.indexOf('当前时间') + 1);
  assert.ok(anonKeys.indexOf('玩家角色') < anonKeys.indexOf('剧情标记'));

  // 3) 扮演多版本角色组（灯塔学徒：默认林澜 / 另一版本林澜·出师版或对应版本显示名）
  const rpV1 = W(protocol, S(protocol, '072', {
    角色组: {灯塔学徒: {启用: true, 版本ID: '林澜'}},
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
  }), {当前地点: {地标: '灯塔', 场景: '值守室'}}).state;
  const rpV1Res = route(router, rpV1, []);
  assert.deepEqual(rpV1Res.context.世界状态.玩家角色, {角色组ID: '灯塔学徒', 显示名: '林澜'});
  assert.equal(rpV1Res.context.世界状态.玩家角色.显示名, rpV1Res.context.在场角色[0].显示名);

  const rpV2 = W(protocol, S(protocol, '072', {
    角色组: {灯塔学徒: {启用: true, 版本ID: '林汐'}},
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
  }), {当前地点: {地标: '灯塔', 场景: '值守室'}}).state;
  const rpV2Res = route(router, rpV2, []);
  assert.deepEqual(rpV2Res.context.世界状态.玩家角色, {角色组ID: '灯塔学徒', 显示名: '林汐'});
  assert.equal(rpV2Res.context.世界状态.玩家角色.显示名, rpV2Res.context.在场角色[0].显示名);

  // 4) 极少数合成状态（开局.玩家缺失 / 扮演角色组找不到）绝不抛错
  const {catalog, decl} = await compileWorldbook(path.join(project, 'test/fixtures/雾港/世界书'), {fs, path});
  const stubProtocol = {
    createReadView(st) {
      return Object.freeze({
        state: st,
        pending: [],
        playerID: () => playerID(st),
        enabled: () => false,
        presentIDs: () => [],
        leaf: () => null,
        evaluate: () => null,
        eventStatus: () => ({状态: '未到'}),
        chainStatus: () => null,
        resolveProfile: () => ({结果: '异常'}),
        currentAbility: () => null,
        availableSkills: () => [],
        initializationPreview: () => null,
      });
    },
  };
  const stubRouter = createRouter({
    catalog, decl, protocol: stubProtocol,
    templates: {变量更新规则: '规则', 角色通用约束: '约束', 扮演准则: '准则'},
  });

  const missingPlayerState = {世界: {当前时间: '潮历072年', 剧情标记: {}}, 开局: {已封卷: false}};
  const missingRes = route(stubRouter, missingPlayerState, []);
  assert.equal(Object.hasOwn(missingRes.context.世界状态, '玩家角色'), false);

  const ghostRoleplayState = {
    世界: {当前时间: '潮历072年', 剧情标记: {}},
    开局: {已封卷: false, 玩家: {模式: '扮演', 扮演角色组: '佚名客'}},
  };
  const ghostRes = route(stubRouter, ghostRoleplayState, []);
  assert.deepEqual(ghostRes.context.世界状态.玩家角色, {角色组ID: '佚名客', 显示名: '佚名客'});
});

test('YG-ROUTE-02-A3：扮演准则模板、本局面板去特判、isSealedPrehistory 同源与 DEBUT_PREFIX 去重', async () => {
  // 1) templates/扮演准则.txt 统一口径且新增规则无内部行话
  const guideline = await fs.readFile(path.join(project, 'templates/扮演准则.txt'), 'utf8');
  const playerRuleLine = guideline.split('\n').find(line => line.includes('玩家扮演: true'));
  assert.ok(playerRuleLine, '扮演准则须明确锚定 玩家扮演: true');
  assert.ok(playerRuleLine.includes('自建') && playerRuleLine.includes('扮演'), '扮演准则须显式覆盖自建与扮演双模式');
  assert.ok(playerRuleLine.includes('其余所有在场人物'), '扮演准则须隔离其余在场人物由叙事者扮演');
  for (const term of FORBIDDEN_TERMS) {
    assert.equal(playerRuleLine.includes(term), false, `扮演准则玩家规则不得含内部行话：${term}`);
  }

  // 2) adapter/view.mjs：自建与扮演置顶卡均带「玩家扮演」标记，非玩家不带；isSealedPrehistory 严格同源
  assert.equal(viewIsSealedPrehistory, routerIsSealedPrehistory, 'adapter/view.mjs 须直接复用并 re-export core/router.mjs 的 isSealedPrehistory');

  const {catalog, decl} = await compileWorldbook(path.join(project, 'test/fixtures/雾港/世界书'), {fs, path});
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});

  const customState = W(protocol, S(protocol, '072', {玩家: {模式: '自建', 档案: {姓名: '海生'}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {秦守: true},
  }).state;
  const customSections = view.player(customState);
  const customSelfCard = customSections[1];
  const customNpcCard = customSections[2];
  assert.equal(customSelfCard.标题, '海生');
  assert.ok(customSelfCard.标记.includes('玩家扮演'), '自建玩家置顶卡必须带「玩家扮演」标记');
  assert.equal(customNpcCard.标记.includes('玩家扮演'), false, '非玩家在场卡不得带「玩家扮演」标记');

  const rpState = W(protocol, S(protocol, '072', {玩家: {模式: '扮演', 扮演角色组: '秦守'}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state;
  const rpSections = view.player(rpState);
  const rpSelfCard = rpSections[1];
  const rpNpcCard = rpSections[2];
  assert.equal(rpSelfCard.标题, '秦守');
  assert.ok(rpSelfCard.标记.includes('玩家扮演'), '扮演玩家置顶卡必须带「玩家扮演」标记');
  assert.equal(rpNpcCard.标记.includes('玩家扮演'), false, '非玩家在场卡不得带「玩家扮演」标记');

  // 3) DEBUT_PREFIX 唯一导出于 core/contract.mjs，7 个目标模块零重复硬编码
  assert.equal(DEBUT_PREFIX, '初次登场·');
  const dedupTargets = [
    'core/protocol.mjs',
    'core/protocol/history.mjs',
    'core/protocol/validation.mjs',
    'core/router.mjs',
    'adapter/view.mjs',
    'adapter/bookkeeper.mjs',
    'adapter/tree-view.mjs',
  ];
  for (const rel of dedupTargets) {
    const src = await fs.readFile(path.join(project, rel), 'utf8');
    assert.equal(src.includes("'初次登场·'") || src.includes('"初次登场·"'), false, `${rel} 不得硬编码 '初次登场·'`);
    assert.ok(src.includes('DEBUT_PREFIX'), `${rel} 须复用 DEBUT_PREFIX`);
  }

  // 4) 0 state Schema 改动核验：封卷产出的开局.玩家结构保持既有键集合
  assert.deepEqual(Object.keys(customState.开局.玩家), ['模式', '档案']);
  assert.deepEqual(Object.keys(rpState.开局.玩家), ['模式', '扮演角色组']);
});
