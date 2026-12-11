import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  applyCommands, checkCondition, checkChange, createProtocol, createRouter,
  eventStatus, parseYaml, renderContext, route, seal, writableFields,
  ROLE_LIFE_STATES, SKELETON_FIELDS,
} from '../core/index.mjs';
import {loadRouter} from '../core/router.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';

const fixtureRoot = path.resolve(import.meta.dirname, 'fixtures/雾港');
const face = parseYaml(await fs.readFile(path.join(fixtureRoot, '卡面.yaml'), 'utf8'));
const {protocol: baseProtocol, router: baseRouter} = await loadRouter(path.join(fixtureRoot, '世界书'), {fs, path});
const baseCatalog = structuredClone(baseRouter.catalog);
const baseDecl = structuredClone(baseRouter.decl);
const templates = Object.fromEntries(await Promise.all(['变量更新规则', '角色通用约束', '扮演准则'].map(async name =>
  [name, await fs.readFile(path.resolve(import.meta.dirname, '../templates', `${name}.txt`), 'utf8')])));

const clone = value => structuredClone(value);

function makeFixtureState(proto = baseProtocol, extraCommands = [], openingOverride = {}) {
  const sealed = seal(proto, {...face.开局, ...openingOverride});
  const applied = applyCommands(proto, sealed, [...face.开场命令, ...extraCommands]);
  assert.deepEqual(applied.失败, []);
  return applied.state;
}

function makeEvent({
  id, title = id, earliest, latest, policy = '条件确认',
  core = ['灯塔学徒'], gate = undefined, branchGate = undefined, changes = [],
}) {
  return {
    id,
    文件: `历史/事件/${id}/事件.txt`,
    内容: {
      事件ID: id,
      事件标题: title,
      事件概要: `${title}概要。`,
      主类型: '日常',
      标签: ['灯塔'],
      事件结果: ['关系变化'],
      触发时间: {最早: earliest, 最晚: latest},
      确认策略: policy,
      核心参与者: core,
      ...(gate ? {门槛: gate} : {}),
      默认分支: '默认',
      分支: [{
        分支ID: '默认',
        ...(branchGate ? {门槛: branchGate} : {}),
        分支条件: '满足条件。',
        分支结果: '事件发生。',
        ...(changes.length ? {变化: changes} : {}),
      }],
    },
    角色位置: [],
  };
}

test('A2-1：存亡写入自动离场、保留离场前地标、拒拉回在场与显式复活恢复', () => {
  assert.deepEqual(ROLE_LIFE_STATES, ['存续', '已故', '退场']);
  assert.ok(SKELETON_FIELDS.角色.includes('存亡'));
  assert.ok(SKELETON_FIELDS.角色.includes('体貌变化'));

  const state0 = makeFixtureState();
  assert.equal(state0.角色.秦守.在场, true);
  assert.equal(state0.角色.秦守.所在, undefined);

  // 动态事件写入已故：自动置 在场=false，并记录离场前地标 灯塔
  const deadRes = applyCommands(baseProtocol, state0, [{
    动态事件: {
      事件ID: '暗礁事故',
      摘要: '秦守在暗礁事故中身故。',
      实际参与者: ['秦守', '灯塔学徒'],
      变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '已故'}],
    },
  }]);
  assert.deepEqual(deadRes.失败, []);
  const dead = deadRes.state;
  assert.equal(dead.角色.秦守.存亡, '已故');
  assert.equal(dead.角色.秦守.在场, false);
  assert.equal(dead.角色.秦守.所在, '灯塔');
  assert.equal(baseProtocol.createReadView(dead).presentIDs().includes('秦守'), false);

  // 退场同样自动离场并保留地标
  const exitedRes = applyCommands(baseProtocol, state0, [{
    动态事件: {
      事件ID: '远航离港',
      摘要: '秦守乘远洋船永久离港。',
      实际参与者: ['秦守'],
      变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '退场'}],
    },
  }]);
  assert.deepEqual(exitedRes.失败, []);
  assert.equal(exitedRes.state.角色.秦守.存亡, '退场');
  assert.equal(exitedRes.state.角色.秦守.在场, false);
  assert.equal(exitedRes.state.角色.秦守.所在, '灯塔');

  // 写场景.在场=true 拒绝已故与退场角色；在场=false 幂等放行
  assert.throws(() => baseProtocol.writeScene(dead, {在场: {秦守: true}}), error => error?.code === '协议.场景');
  assert.throws(() => baseProtocol.writeScene(exitedRes.state, {在场: {秦守: true}}), error => error?.code === '协议.场景');
  const idempotentFalse = baseProtocol.writeScene(dead, {在场: {秦守: false}});
  assert.equal(idempotentFalse.state.角色.秦守.在场, false);

  // 非法值与非法操作报 协议.变化
  const badValue = applyCommands(baseProtocol, state0, [{
    动态事件: {事件ID: '非法存亡值', 摘要: '测试。', 变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '失踪'}]},
  }]);
  assert.equal(badValue.失败[0]?.错误码, '协议.变化');
  const badOp = applyCommands(baseProtocol, state0, [{
    动态事件: {事件ID: '非法存亡操作', 摘要: '测试。', 变化: [{路径: '角色.秦守.存亡', 操作: '移除'}]},
  }]);
  assert.equal(badOp.失败[0]?.错误码, '协议.变化');

  // 预设事件禁止写保留角色“玩家”的存亡
  const presetPlayerIssues = checkChange({路径: '角色.玩家.存亡', 操作: '设定', 值: '已故'}, {
    decl: baseDecl, catalog: baseCatalog, preset: true,
  });
  assert.ok(presetPlayerIssues.some(item => item.规则 === '变化.玩家'));

  // 显式写回存续后允许重新入场
  const revived = applyCommands(baseProtocol, dead, [
    {动态事件: {事件ID: '奇迹归来', 摘要: '秦守获救归来。', 实际参与者: ['秦守'], 变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '存续'}]}},
    {写场景: {在场: {秦守: true}}},
  ]);
  assert.deepEqual(revived.失败, []);
  assert.equal(revived.state.角色.秦守.存亡, '存续');
  assert.equal(revived.state.角色.秦守.在场, true);
});

test('A2-2：核心参与者已故/退场阻断确认与自动确认，复活恢复且致命事件无自锁冲突', () => {
  const catalog = clone(baseCatalog);
  catalog.events.push(
    makeEvent({
      id: '致命风暴',
      earliest: '潮历071年04月05日',
      latest: '潮历071年04月10日',
      policy: '条件确认',
      core: ['秦守'],
      changes: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '已故'}],
    }),
    makeEvent({
      id: '秦守自动巡灯',
      earliest: '潮历071年04月15日',
      latest: '潮历071年04月18日',
      policy: '自动确认',
      core: ['秦守'],
    }),
  );
  const proto = createProtocol({catalog, decl: baseDecl});

  // 推进到 04月06日：致命风暴本身为候选，确认后写入 秦守.存亡=已故，无自锁冲突
  const beforeDeath = makeFixtureState(proto, [{写场景: {当前时间: '潮历071年04月06日'}}]);
  assert.equal(eventStatus(proto, beforeDeath, '致命风暴').状态, '候选');
  assert.equal(eventStatus(proto, beforeDeath, '秦守讲旧事').状态, '候选');
  const afterDeathRes = applyCommands(proto, beforeDeath, [{确认事件: {事件ID: '致命风暴', 分支ID: '默认'}}]);
  assert.deepEqual(afterDeathRes.失败, []);
  const afterDeath = afterDeathRes.state;
  assert.equal(afterDeath.角色.秦守.存亡, '已故');
  assert.equal(afterDeath.角色.秦守.在场, false);
  // 窗口内（秦守讲旧事）与未进入窗口（出师考核、秦守自动巡灯）均返回 不适用+原因，不写死 state.事件
  assert.deepEqual(eventStatus(proto, afterDeath, '秦守讲旧事'), {状态: '不适用', 原因: '核心参与者已故或退场'});
  assert.deepEqual(eventStatus(proto, afterDeath, '出师考核'), {状态: '不适用', 原因: '核心参与者已故或退场'});
  assert.deepEqual(eventStatus(proto, afterDeath, '秦守自动巡灯'), {状态: '不适用', 原因: '核心参与者已故或退场'});
  assert.equal(afterDeath.事件.秦守讲旧事, undefined);
  assert.equal(afterDeath.事件.出师考核, undefined);

  // 推进至 04月20日（越过 秦守自动巡灯 窗口、仍在 秦守讲旧事 窗口内）：自动确认与待登记均不触发，秦守讲旧事 拒绝确认
  const atFog = proto.writeScene(afterDeath, {当前时间: '潮历071年04月20日'});
  assert.equal(atFog.已写入.includes('秦守自动巡灯'), false);
  assert.equal(proto.pendingEvents(atFog.state).length, 0);
  assert.equal(eventStatus(proto, atFog.state, '秦守自动巡灯').状态, '已排除');
  assert.deepEqual(eventStatus(proto, atFog.state, '秦守讲旧事'), {状态: '不适用', 原因: '核心参与者已故或退场'});
  assert.throws(() => proto.confirmEvent(atFog.state, {事件ID: '秦守讲旧事', 分支ID: '讲述'}),
    error => error?.code === '协议.事件状态');

  // 窗口内显式改回存续后，秦守讲旧事 自动恢复为 候选 并可正常确认，出师考核 恢复为 未到
  const revivedAtFog = applyCommands(proto, atFog.state, [
    {动态事件: {事件ID: '起死回生', 摘要: '秦守恢复存续。', 变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '存续'}]}},
  ]).state;
  assert.equal(eventStatus(proto, revivedAtFog, '秦守讲旧事').状态, '候选');
  assert.equal(eventStatus(proto, revivedAtFog, '出师考核').状态, '未到');
  const confirmedTalk = proto.confirmEvent(revivedAtFog, {事件ID: '秦守讲旧事', 分支ID: '讲述'});
  assert.ok(confirmedTalk.已写入.includes('秦守讲旧事'));
});

test('A2-3：角色状态条件支持 存亡（静态校验、取值来源与运行时求值）', () => {
  const validAlive = checkCondition({角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['存续']}}, {
    decl: baseDecl, catalog: baseCatalog, writtenValues: new Map(),
  });
  assert.deepEqual(validAlive, [], '缺省首值“存续”无需预设写入来源也不应提示无来源');

  const noSourceDead = checkCondition({角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['已故']}}, {
    decl: baseDecl, catalog: baseCatalog, writtenValues: new Map(),
  });
  assert.equal(noSourceDead.length, 1);
  assert.equal(noSourceDead[0].规则, '条件.取值无来源');
  assert.equal(noSourceDead[0].级别, '提示');

  const withSourceDead = checkCondition({角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['已故']}}, {
    decl: baseDecl, catalog: baseCatalog, writtenValues: new Map([['存亡', new Set(['已故'])]]),
  });
  assert.deepEqual(withSourceDead, [], '已有预设事件写入“已故”时不应提示无来源');

  const badEnum = checkCondition({角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['下落不明']}}, {
    decl: baseDecl, catalog: baseCatalog,
  });
  assert.ok(badEnum.some(item => item.规则 === '条件.引用'));

  // 运行时求值：缺省返回 存续，写入 已故 后匹配 已故
  const state0 = makeFixtureState();
  assert.equal(baseProtocol.evaluate(state0, {角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['存续']}}), true);
  assert.equal(baseProtocol.evaluate(state0, {角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['已故']}}), false);
  const dead = applyCommands(baseProtocol, state0, [{
    动态事件: {事件ID: '身故判定', 摘要: '秦守身故。', 变化: [{路径: '角色.秦守.存亡', 操作: '设定', 值: '已故'}]},
  }]).state;
  assert.equal(baseProtocol.evaluate(dead, {角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['已故']}}), true);
  assert.equal(baseProtocol.evaluate(dead, {角色状态: {角色组ID: '秦守', 字段: '存亡', 属于: ['存续']}}), false);
});

test('A2-4：扮演角色组/自建玩家置已故时 router 与 view 不崩溃，旧存档 100% 合法重放', () => {
  const keeper = createBookkeeper({protocol: baseProtocol, catalog: baseCatalog, decl: baseDecl});
  const view = createView({protocol: baseProtocol, catalog: baseCatalog, decl: baseDecl, keeper});

  // 自建玩家置已故（同时让其他在场者离场，测试 present 为空边界）
  const customDead = applyCommands(baseProtocol, makeFixtureState(), [
    {写场景: {在场: {灯塔学徒: false, 秦守: false}}},
    {动态事件: {事件ID: '玩家身故', 摘要: '玩家在风暴中丧生。', 实际参与者: ['玩家'], 变化: [{路径: '角色.玩家.存亡', 操作: '设定', 值: '已故'}]}},
  ]);
  assert.deepEqual(customDead.失败, []);
  assert.deepEqual(baseProtocol.createReadView(customDead.state).presentIDs(), []);
  const customRouted = route(baseRouter, customDead.state, ['测试消息']);
  assert.equal(customRouted.context.在场角色, undefined);
  const customPanel = view.player(customDead.state);
  assert.ok(customPanel[1].标记.includes('已故'));

  // 扮演角色组置已故
  const roleplaySealed = seal(baseProtocol, {...face.开局, 玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'}});
  const roleplayDead = applyCommands(baseProtocol, roleplaySealed, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}},
    {动态事件: {事件ID: '主角陨落', 摘要: '灯塔学徒身故。', 实际参与者: ['灯塔学徒'], 变化: [{路径: '角色.灯塔学徒.存亡', 操作: '设定', 值: '已故'}]}},
  ]);
  assert.deepEqual(roleplayDead.失败, []);
  assert.deepEqual(baseProtocol.createReadView(roleplayDead.state).presentIDs(), []);
  assert.doesNotThrow(() => route(baseRouter, roleplayDead.state, ['测试消息']));
  const rpPanel = view.player(roleplayDead.state);
  assert.ok(rpPanel[1].标记.includes('已故'));
  assert.doesNotThrow(() => view.debug(roleplayDead.state));

  // 缺 存亡 与 体貌变化 键的旧存档 100% 合法重放
  const legacyState = makeFixtureState();
  assert.equal('存亡' in legacyState.角色.秦守, false);
  assert.equal('体貌变化' in legacyState.角色.秦守, false);
  const replayed = applyCommands(baseProtocol, legacyState, [{确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}}]);
  assert.deepEqual(replayed.失败, []);
  assert.equal(replayed.state.事件.秦守讲旧事.分支, '讲述');
  // 协议校验拒绝非法的 存亡 与 体貌变化
  const badState = clone(legacyState);
  badState.角色.秦守.存亡 = '非法值';
  assert.throws(() => baseProtocol.eventStatus(badState, '大雾之夜'), error => error?.code === '协议.参数');
  const badApp = clone(legacyState);
  badApp.角色.秦守.体貌变化 = ['疤痕', '疤痕'];
  assert.throws(() => baseProtocol.eventStatus(badApp, '大雾之夜'), error => error?.code === '协议.参数');
});

test('A3：体貌变化去重增删、路由透传与零变化逐字节一致、模板规则与 core/text.mjs 零漂移', () => {
  const state0 = makeFixtureState();
  const baselineRender = renderContext(route(baseRouter, state0, ['值守室灯光微亮。']).context);

  // 新增去重
  const added = applyCommands(baseProtocol, state0, [{
    动态事件: {
      事件ID: '海风划伤',
      摘要: '学徒在暴风中留下眉疤与断袖。',
      实际参与者: ['灯塔学徒'],
      变化: [
        {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '左眉浅疤'},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '左眉浅疤'},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '右袖烧焦'},
      ],
    },
  }]);
  assert.deepEqual(added.失败, []);
  assert.deepEqual(added.state.角色.灯塔学徒.体貌变化, ['左眉浅疤', '右袖烧焦']);

  // 路由透传至 本局状态.体貌变化（含精简/最小预算）
  const routedWithApp = route(baseRouter, added.state, ['值守室灯光微亮。']);
  const apprentice = routedWithApp.context.在场角色.find(item => item.角色组ID === '灯塔学徒');
  assert.deepEqual(apprentice.本局状态.体貌变化, ['左眉浅疤', '右袖烧焦']);

  const tightRouter = createRouter({
    catalog: baseCatalog, decl: baseDecl, protocol: baseProtocol,
    settings: {在场角色: {完整人数: 0, 字符: 1}}, templates,
  });
  const minimalApp = route(tightRouter, added.state, []).context.在场角色.find(item => item.角色组ID === '灯塔学徒');
  assert.deepEqual(minimalApp.本局状态.体貌变化, ['左眉浅疤', '右袖烧焦']);

  // 移除并清空时不留脏空数组；恢复后路由本局状态与零变化完全一致
  const cleared = applyCommands(baseProtocol, added.state, [{
    动态事件: {
      事件ID: '伤愈换衣',
      摘要: '伤痕消退并换了新衣。',
      变化: [
        {路径: '角色.灯塔学徒.体貌变化', 操作: '移除', 值: '左眉浅疤'},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '移除', 值: '右袖烧焦'},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '移除', 值: '不存在项'},
      ],
    },
  }]);
  assert.deepEqual(cleared.失败, []);
  assert.equal('体貌变化' in cleared.state.角色.灯塔学徒, false, '清空后应删除键不留空列表');
  const clearedStateNoDynamic = clone(cleared.state);
  delete clearedStateNoDynamic.事件.海风划伤;
  delete clearedStateNoDynamic.事件.伤愈换衣;
  assert.equal(renderContext(route(baseRouter, clearedStateNoDynamic, ['值守室灯光微亮。']).context), baselineRender,
    '无体貌变化且默认存续时，路由渲染输出须与基线逐字节一致');

  // 非法操作或非文本值报 协议.变化
  const badOp = applyCommands(baseProtocol, state0, [{
    动态事件: {事件ID: '体貌非法操作', 摘要: '测试。', 变化: [{路径: '角色.灯塔学徒.体貌变化', 操作: '设定', 值: '短发'}]},
  }]);
  assert.equal(badOp.失败[0]?.错误码, '协议.变化');
  const badVal = applyCommands(baseProtocol, state0, [{
    动态事件: {事件ID: '体貌非法值', 摘要: '测试。', 变化: [{路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '   '}]},
  }]);
  assert.equal(badVal.失败[0]?.错误码, '协议.变化');

  // 模板校验 + writableFields 保持不变
  assert.match(templates.角色通用约束, /体貌变化/);
  assert.match(templates.角色通用约束, /覆写静态档案“稳定体貌”/);
  assert.match(templates.角色通用约束, /“存亡”为“已故”或“退场”/);
  assert.match(templates.变量更新规则, /角色\.<角色组ID>\.存亡：/);
  assert.match(templates.变量更新规则, /角色\.<角色组ID>\.体貌变化：/);
  const declFields = writableFields(baseDecl);
  assert.doesNotMatch(declFields, /存亡|体貌变化/, 'core/text.mjs writableFields(decl) 输出须保持原样不变');
});

test('A4：记账器 upcoming 防饿死、暂不可确认标注、唯一装备口径、已故排除与面板/每楼摘要联动', () => {
  const catalog = clone(baseCatalog);
  catalog.entries.装备.push({
    id: '潮汐号角',
    内容: {装备ID: '潮汐号角', 名称: '潮汐号角', 唯一: true, 说明: '唯一传承铜角。'},
  });
  // 构造 16 个宽窗口门槛未满足的“不适用”事件 + 1 个窗口内核心参与者已故“不适用”事件 + 1 个未来核心参与者已故事件
  for (let i = 1; i <= 16; i++) {
    catalog.events.push(makeEvent({
      id: `宽窗门槛事件${String(i).padStart(2, '0')}`,
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月90日',
      core: ['灯塔学徒'],
      gate: {事件确认: {事件ID: '出师考核', 分支ID: '通过'}},
    }));
  }
  catalog.events.push(
    makeEvent({
      id: '窗口内已故事件',
      earliest: '潮历071年03月01日',
      latest: '潮历071年04月10日',
      core: ['白棠'],
    }),
    makeEvent({
      id: '远期已故事件',
      earliest: '潮历071年04月25日',
      latest: '潮历071年04月30日',
      core: ['白棠'],
    }),
  );

  const proto = createProtocol({catalog, decl: baseDecl});
  const keeper = createBookkeeper({protocol: proto, catalog, decl: baseDecl});
  const view = createView({protocol: proto, catalog, decl: baseDecl, keeper});

  // 基线雾港场景无人持有唯一装备时，facts 省略 当前持有唯一装备 与 已故或退场角色
  const baseState = makeFixtureState(proto);
  const baseReq = keeper.request(baseState, {narration: '晨光洒在码头。'});
  assert.doesNotMatch(baseReq.prompts[0].content, /当前持有唯一装备:/);
  assert.doesNotMatch(baseReq.prompts[0].content, /已故或退场角色:/);

  // 让白棠（未初始化）置已故、秦守获得唯一装备 潮汐号角、灯塔学徒新增体貌变化
  const afterRes = applyCommands(proto, baseState, [{
    动态事件: {
      事件ID: '港湾异变',
      摘要: '白棠遇难，秦守执掌潮汐号角，学徒左臂负伤。',
      实际参与者: ['秦守', '灯塔学徒'],
      变化: [
        {路径: '角色.白棠.存亡', 操作: '设定', 值: '已故'},
        {路径: '角色.秦守.装备.潮汐号角', 操作: '新增', 值: {状态: '完好', 位置: '腰间'}},
        {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '左臂缠绷带'},
      ],
    },
  }]);
  assert.deepEqual(afterRes.失败, []);
  const state = afterRes.state;

  // 1) upcoming 防饿死 + blocked 独立拆出并排除未到窗口的已故参与者事件
  const scope = keeper.upcoming(state);
  assert.ok(scope.later.length > 0);
  assert.ok(scope.later.every(item => item.status.状态 === '未到'), 'later 只能包含真正“未到”事件');
  assert.ok(scope.later.some(item => item.event.id === '大雾之夜'), '16+ 个窗口内不适用事件不得饿死未来未到事件');
  assert.equal(scope.later.some(item => item.event.id === '远期已故事件'), false, '核心参与者已故的远期事件不进 later');
  assert.equal(scope.blocked.length, 8, 'blocked 受 8 条上限约束');
  assert.ok(scope.blocked.some(item => item.event.id === '窗口内已故事件' && item.status.原因 === '核心参与者已故或退场'));
  assert.equal(scope.blocked.some(item => item.event.id === '远期已故事件'), false, '核心参与者已故但未进窗口的事件不挤占 blocked');

  // 2) request 提示词与 Schema 校验
  const req = keeper.request(state, {narration: '灯塔上风势渐强。'});
  const sys = req.prompts[0].content;
  assert.match(sys, /窗口内暂不可确认事件:/);
  assert.match(sys, /不可直接确认（门槛未满足）/);
  assert.match(sys, /不可直接确认（核心参与者已故或退场）/);
  assert.match(sys, /世界书声明唯一（唯一: true）的装备对新持有者执行新增或设定时，协议会自动剥离原持有者/);
  const customTransfer = /移交唯一自定义装备或物品给他人时，须在“变化”中同时移除原持有者并向新持有者新增或设定/;
  assert.doesNotMatch(sys, customTransfer);
  const customState = structuredClone(state);
  customState.开局.玩家.自定义装备 = [{名称: '旧怀表', 说明: '黄铜表壳。', 状态: '完好', 位置: '随身'}];
  assert.match(keeper.request(customState, {narration: '秦守递出怀表。'}).prompts[0].content, customTransfer);
  assert.match(sys, /当前持有唯一装备:[\s\S]*潮汐号角[\s\S]*秦守/);
  assert.match(sys, /已故或退场角色:[\s\S]*白棠[\s\S]*已故/);
  assert.match(sys, /角色\.<角色组ID>\.存亡：/);
  assert.match(sys, /角色\.<角色组ID>\.体貌变化：/);

  // 3) schema().在场 与 toCommands() 排除已故角色
  assert.equal(req.schema.value.properties.在场.items.enum.includes('白棠'), false, 'schema().在场 必须排除已故角色');
  assert.ok(req.schema.value.properties.发生的事件.items.properties.事件ID.enum.includes('窗口内已故事件'),
    'schema 事件ID 保留 blocked 以支持同回合前置解锁');
  const cmds = keeper.toCommands(state, {
    时间: {方式: '不变', 日期: '', 事件ID: ''},
    地点: {地标: '', 场景: ''},
    在场: ['灯塔学徒', '秦守', '白棠'],
    发生的事件: [],
    新情况: [],
  });
  assert.equal(cmds.commands.some(cmd => cmd.写场景?.在场?.白棠 !== undefined), false,
    'toCommands 必须忽略已故角色的在场写入');

  // 4) view.mjs：玩家面板徽章/不在场/隐藏存续 + 调试面板暂不可确认 + 每楼摘要
  const panel = view.player(state);
  const absentSection = panel.find(section => section.标题 === '不在场');
  assert.ok(absentSection, '未初始化但已故的已启用角色白棠应出现在“不在场”列表中');
  const baiCard = absentSection.子段.find(card => card.标题 === '白棠');
  assert.ok(baiCard, '不在场列表应包含白棠角色卡');
  assert.ok(baiCard.标记.includes('已故'), '已故角色卡标记应展示“已故”徽章');
  assert.equal(baiCard.项.some(([key]) => key === '存亡'), false, '角色卡项表不应重复展示 存亡');

  const apprenticeCard = panel.find(section => section.标题 === '林澜');
  assert.ok(apprenticeCard, '在场角色林澜应在玩家面板中');
  assert.equal(apprenticeCard.标记.includes('存续'), false, '默认存续态不得产生徽章噪音');
  const appItem = apprenticeCard.项.find(([key]) => key === '体貌变化');
  assert.deepEqual(appItem, ['体貌变化', ['左臂缠绷带']]);

  const debugPanel = view.debug(state);
  const keeperSeen = debugPanel.find(section => section.标题 === '记账员看到的事件');
  const blockedRow = keeperSeen.项.find(([key]) => key === '暂不可确认');
  assert.ok(blockedRow && blockedRow[1].includes('窗口内已故事件'), '调试面板应展示暂不可确认事件列表');

  const floorSummary = view.floor(baseState, state, {记账: {状态: '成功'}, 失败: []});
  assert.match(floorSummary.摘要, /白棠 存亡 存续→已故/);
  assert.match(floorSummary.摘要, /林澜 体貌变化 \+左臂缠绷带/);

  // 显式写入 存亡: 存续（与缺省语义等价）不应在每楼摘要制造 存续→存续 噪音
  const noopLife = clone(baseState);
  noopLife.角色.秦守.存亡 = '存续';
  assert.equal(view.floor(baseState, noopLife, {记账: {状态: '成功'}, 失败: []}).摘要, '无变化');
});
