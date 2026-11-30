import {
  test, assert, fs, path, project, fixture, templates, loadRouting, createRouter, route,
  applyCommands, checkWorldbook, normalizeSettings, S, W, D, time, errorCode,
} from './router-helpers.mjs';
import {
  FORESHADOW_LIMIT, FORESHADOW_DUE_WINDOW_DAYS, FORESHADOW_OPS, DEFAULT_SETTINGS,
  confirmDynamicEvent, writeForeshadowing, setCheckpoint, triggerRollback,
  stringifyYaml,
} from '../core/index.mjs';

function makeDay(dayNum) {
  return `潮历072年01月${String(dayNum).padStart(2, '0')}日`;
}

test('YG-DYN-02A-A2-1：动态事件不传地点/关键词时与 v0.4.1 逐字节等价，显式传参校验与宽容重放', async () => {
  const {protocol} = await loadRouting();
  const base = W(protocol, S(protocol, '072-01-05'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;

  // 1. 不传 地点/关键词：绝不自动填充 当前地点.地标
  const legacyRes = confirmDynamicEvent(protocol, base, {
    事件ID: '旧式动态',
    摘要: '学徒清理灯油罐。',
    实际参与者: ['灯塔学徒'],
    变化: [],
  });
  const legacyRecord = legacyRes.state.事件.旧式动态;
  assert.deepEqual(legacyRecord, {
    状态: 1,
    分支: '完成',
    实际时间: time('072-01-05'),
    实际参与者: ['灯塔学徒'],
    摘要: '学徒清理灯油罐。',
  });
  assert.equal(Object.hasOwn(legacyRecord, '地点'), false);
  assert.equal(Object.hasOwn(legacyRecord, '关键词'), false);

  // 2. 显式传 地点 与 1–3 个 关键词（含未知地标宽容重放）
  const keywords = ['旧锁匙', '暗格', '红蜡封'];
  const taggedRes = confirmDynamicEvent(protocol, legacyRes.state, {
    事件ID: '暗格密信',
    摘要: '在废弃驳船暗格里找到一封红蜡封信件。',
    实际参与者: ['灯塔学徒', '秦守'],
    变化: [],
    地点: '已删改旧地标',
    关键词: keywords,
  });
  keywords.push('外部污染');
  assert.deepEqual(taggedRes.state.事件.暗格密信, {
    状态: 1,
    分支: '完成',
    实际时间: time('072-01-05'),
    实际参与者: ['灯塔学徒', '秦守'],
    摘要: '在废弃驳船暗格里找到一封红蜡封信件。',
    地点: '已删改旧地标',
    关键词: ['旧锁匙', '暗格', '红蜡封'],
  });
  // createReadView / validate 宽容通过未知地标
  assert.doesNotThrow(() => protocol.createReadView(taggedRes.state));

  // 3. 幂等重复：合法参数返回未写入，非法 地点/关键词 报 协议.参数
  const idempotent = confirmDynamicEvent(protocol, taggedRes.state, {
    事件ID: '暗格密信',
    摘要: '重复提交',
    实际参与者: ['灯塔学徒'],
    变化: [],
    地点: '灯塔',
    关键词: ['旧锁匙'],
  });
  assert.deepEqual(idempotent.已写入, []);
  assert.throws(() => confirmDynamicEvent(protocol, taggedRes.state, {
    事件ID: '暗格密信', 摘要: '坏地点', 变化: [], 地点: '   ',
  }), errorCode('协议.参数'));
  assert.throws(() => confirmDynamicEvent(protocol, taggedRes.state, {
    事件ID: '暗格密信', 摘要: '超词', 变化: [], 关键词: ['一', '二', '三', '四'],
  }), errorCode('协议.参数'));

  // 4. 参数校验负例：空地点、空关键词、超 3 词、重复词、空白词
  for (const bad of [
    {地点: ''},
    {地点: '  '},
    {地点: 123},
    {关键词: []},
    {关键词: ['甲', '乙', '丙', '丁']},
    {关键词: ['甲', '甲']},
    {关键词: ['甲', ' ']},
    {关键词: '甲'},
  ]) {
    assert.throws(() => confirmDynamicEvent(protocol, base, {
      事件ID: '参数负例', 摘要: '测试', 变化: [], ...bad,
    }), errorCode('协议.参数'), JSON.stringify(bad));
  }

  // 5. 状态校验：预设事件或首次登场记录携带 地点/关键词 报 协议.参数
  const presetWithPlace = structuredClone(base);
  const presetID = Object.keys(presetWithPlace.事件).find(id => !id.startsWith('初次登场·'));
  assert.ok(presetID);
  presetWithPlace.事件[presetID].地点 = '灯塔';
  assert.throws(() => W(protocol, presetWithPlace, {}), errorCode('协议.参数'));

  const presetWithKw = structuredClone(base);
  presetWithKw.事件[presetID].关键词 = ['测试'];
  assert.throws(() => W(protocol, presetWithKw, {}), errorCode('协议.参数'));

  const debutWithPlace = structuredClone(base);
  const debutID = Object.keys(debutWithPlace.事件).find(id => id.startsWith('初次登场·'));
  assert.ok(debutID);
  debutWithPlace.事件[debutID].地点 = '灯塔';
  assert.throws(() => W(protocol, debutWithPlace, {}), errorCode('协议.参数'));

  const debutWithKw = structuredClone(base);
  debutWithKw.事件[debutID].关键词 = ['测试'];
  assert.throws(() => W(protocol, debutWithKw, {}), errorCode('协议.参数'));
});

test('YG-DYN-02A-A2-2：旧动态事件跌出近期动态后经地点、关键词与提及角色经历精准召回及 historyItem 透传地点', async () => {
  const {catalog, decl, protocol} = await loadRouting();
  // 经历条数=12，近期动态配额仍受上限 min(2, floor(12/2)) = 2 限制
  const router = createRouter({
    catalog, decl, protocol, templates,
    settings: {经历: {条数: 12, 字符: 12000}},
  });

  // 初始在 商会馆，写入 3 条较早的动态事件（均不含当前在场者，后续还会写入 3 条更新的近期动态把它们挤出近期动态）
  let state = W(protocol, protocol.seal({开局时间: makeDay(1), 角色组: {周岚: {启用: true}}}), {
    当前地点: {地标: '商会馆', 场景: '议事厅'},
    在场: {白棠: true},
  }).state;
  // 1) 绑定直接地标 商会馆，无在场参与者（后续切人时测试按直接地标召回）
  state = confirmDynamicEvent(protocol, state, {
    事件ID: '商会旧约',
    摘要: '商会管事在议事厅留下了旧账本。',
    实际参与者: [],
    变化: [],
    地点: '商会馆',
  }).state;
  // 2) 绑定关键词，发生在 码头区，参与者为空
  state = confirmDynamicEvent(protocol, state, {
    事件ID: '夜港暗号',
    摘要: '码头栈桥下传出三短一长哨声。',
    实际参与者: [],
    变化: [],
    地点: '码头区',
    关键词: ['铁哨', '三短一长'],
  }).state;
  // 3) 不在场已启用角色 周岚 的旧经历，无地点无关键词
  state = confirmDynamicEvent(protocol, state, {
    事件ID: '周岚秘访',
    摘要: '周岚深夜独自检查潮汐表。',
    实际参与者: ['周岚'],
    变化: [],
  }).state;

  // 切到 灯塔，灯塔学徒 与 秦守 在场；写入 3 条更新的动态事件，占满 2 条近期动态 + 1 条共同经历
  state = W(protocol, state, {
    当前时间: makeDay(2),
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {白棠: false, 灯塔学徒: true, 秦守: true},
  }).state;
  for (const [idx, day] of [[1, 3], [2, 4], [3, 5]]) {
    state = W(protocol, state, {当前时间: makeDay(day)}).state;
    state = confirmDynamicEvent(protocol, state, {
      事件ID: `灯塔新事${idx}`,
      摘要: `第${idx}件灯塔近事。`,
      实际参与者: ['灯塔学徒', '秦守'],
      变化: [],
      ...(idx === 1 ? {地点: '灯塔'} : {}),
    }).state;
  }

  // 校验 A：在 灯塔（不在 商会馆）提及关键词「铁哨」与不在场角色「周书记」（周岚别名）
  const res1 = route(router, state, ['听说有人吹响了铁哨，周书记最近也在忙着查潮汐。']);
  const hist1 = new Map(res1.context.事件.已确认经历.map(item => [item.事件ID, item]));
  const audit1 = new Map(res1.audit.经历.选入.map(item => [item.事件ID, item]));

  // 关键词点名召回 夜港暗号，并透传 地点
  assert.equal(audit1.get('夜港暗号')?.理由, '点名');
  assert.equal(hist1.get('夜港暗号')?.地点, '码头区');
  assert.ok(res1.audit.提及.事件.some(item => item.事件ID === '夜港暗号'));

  // 提及不在场角色 周岚 召回 周岚秘访，且无 地点 时省略 地点 键
  assert.equal(audit1.get('周岚秘访')?.理由, '提及角色经历');
  assert.ok(hist1.has('周岚秘访'));
  assert.equal(Object.hasOwn(hist1.get('周岚秘访'), '地点'), false);

  // 灯塔新事3、灯塔新事2 为近期动态（无 地点 省略），灯塔新事1 跌出近期动态但因 地点=灯塔 走 当前地点 并透传 地点
  assert.equal(audit1.get('灯塔新事3')?.理由, '近期动态');
  assert.equal(audit1.get('灯塔新事2')?.理由, '近期动态');
  assert.equal(audit1.get('灯塔新事1')?.理由, '当前地点');
  assert.equal(hist1.get('灯塔新事1')?.地点, '灯塔');
  assert.equal(Object.hasOwn(hist1.get('灯塔新事3'), '地点'), false);

  // 商会旧约 此时在 灯塔 无关联，被略过
  assert.ok(res1.audit.经历.略过.some(item => item.事件ID === '商会旧约' && item.原因 === '无关联'));

  // 校验 B：直接地标不向上级扩散：在 上城（商会馆 的上级）不命中 商会旧约；移到 商会馆 则以 当前地点 命中
  const atUpper = W(protocol, state, {当前地点: {地标: '上城', 场景: '石阶'}}).state;
  const resUpper = route(router, atUpper, ['风平浪静。']);
  assert.ok(resUpper.audit.经历.略过.some(item => item.事件ID === '商会旧约' && item.原因 === '无关联'));

  const atHall = W(protocol, atUpper, {当前地点: {地标: '商会馆', 场景: '前厅'}}).state;
  const resHall = route(router, atHall, ['风平浪静。']);
  const hallAudit = new Map(resHall.audit.经历.选入.map(item => [item.事件ID, item]));
  const hallHist = new Map(resHall.context.事件.已确认经历.map(item => [item.事件ID, item]));
  assert.equal(hallAudit.get('商会旧约')?.理由, '当前地点');
  assert.equal(hallHist.get('商会旧约')?.地点, '商会馆');

  // 校验 C：提及角色经历 优先级严格低于 在场者经历（条数紧缩时绝不挤占高优）
  const tightRouter = createRouter({
    catalog, decl, protocol, templates,
    settings: {经历: {条数: 3, 字符: 6000}},
  });
  const resTight = route(tightRouter, state, ['提到周书记的名字。']);
  assert.equal(resTight.context.事件.已确认经历.length, 3);
  assert.ok(!resTight.context.事件.已确认经历.some(item => item.事件ID === '周岚秘访'));
  assert.ok(resTight.audit.经历.略过.some(item => item.事件ID === '周岚秘访' && item.原因 === '超出条数'));
});

test('YG-DYN-02A-A3-1：动态伏笔常量、3 操作命令、空清空与校验拒绝、扮演模式拒玩家及宽容引用', async () => {
  assert.equal(FORESHADOW_LIMIT, 12);
  assert.equal(FORESHADOW_DUE_WINDOW_DAYS, 7);
  assert.deepEqual(FORESHADOW_OPS, ['新增', '更新', '完结']);
  assert.ok(Object.isFrozen(FORESHADOW_OPS));

  const {protocol, router} = await loadRouting();
  // 自建模式允许 相关角色 含 '玩家'
  let state = W(protocol, S(protocol, '072-01-01'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state;

  // 1. 新增（携带未知旧地标与未知旧角色组，校验宽容通过）
  const added = writeForeshadowing(protocol, state, {
    操作: '新增',
    伏笔ID: '暗礁密约',
    内容: '约定雾季前夜去旧灯塔残基核对信号簿。',
    相关角色: ['玩家', '已删改旧角色'],
    相关地点: ['灯塔', '已删改旧地标'],
    预计时间: makeDay(10),
  });
  assert.deepEqual(added.已写入, ['新增伏笔：暗礁密约']);
  assert.deepEqual(added.state.动态伏笔, [{
    伏笔ID: '暗礁密约',
    内容: '约定雾季前夜去旧灯塔残基核对信号簿。',
    创建时间: makeDay(1),
    更新时间: makeDay(1),
    相关角色: ['玩家', '已删改旧角色'],
    相关地点: ['灯塔', '已删改旧地标'],
    预计时间: makeDay(10),
  }]);
  // 路由与状态校验均宽容通过旧引用
  assert.doesNotThrow(() => route(router, added.state, ['测试。']));

  // 2. 经 applyCommands 执行 更新（含清空可选键与刷新更新时间）与 完结（清零删键）
  state = W(protocol, added.state, {当前时间: makeDay(3)}).state;
  const batchUpdate = applyCommands(protocol, state, [
    {动态伏笔: {操作: '更新', 伏笔ID: '暗礁密约', 内容: '改期并移除旧地点。', 相关角色: [], 相关地点: [], 预计时间: ''}},
  ]);
  assert.equal(batchUpdate.失败.length, 0);
  assert.deepEqual(batchUpdate.已写入, ['更新伏笔：暗礁密约']);
  assert.deepEqual(batchUpdate.state.动态伏笔, [{
    伏笔ID: '暗礁密约',
    内容: '改期并移除旧地点。',
    创建时间: makeDay(1),
    更新时间: makeDay(3),
  }]);

  const batchClose = applyCommands(protocol, batchUpdate.state, [
    {动态伏笔: {操作: '完结', 伏笔ID: '暗礁密约', 结果: '已查明簿册下落。'}},
  ]);
  assert.equal(batchClose.失败.length, 0);
  assert.deepEqual(batchClose.已写入, ['完结伏笔：暗礁密约']);
  assert.equal(Object.hasOwn(batchClose.state, '动态伏笔'), false);

  // 完结不传 结果 同样允许
  const added2 = writeForeshadowing(protocol, batchClose.state, {
    操作: '新增', 伏笔ID: '无结果完结测试', 内容: '临时线索。',
  }).state;
  const closed2 = writeForeshadowing(protocol, added2, {操作: '完结', 伏笔ID: '无结果完结测试'});
  assert.deepEqual(closed2.已写入, ['完结伏笔：无结果完结测试']);
  assert.equal(Object.hasOwn(closed2.state, '动态伏笔'), false);

  // 3. 全路径参数拒绝校验
  const badCalls = [
    {操作: '删除', 伏笔ID: '甲', 内容: 'x'},
    {操作: '新增', 伏笔ID: '坏.ID', 内容: 'x'},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 未知键: 1},
    {操作: '新增', 伏笔ID: '甲'},
    {操作: '新增', 伏笔ID: '甲', 内容: '  '},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 结果: '不应出现'},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 相关角色: []},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 相关角色: ['灯塔学徒', '灯塔学徒']},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 相关地点: []},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 预计时间: ''},
    {操作: '新增', 伏笔ID: '甲', 内容: 'x', 预计时间: '坏时间'},
    {操作: '新增', 伏笔ID: '暗礁密约', 内容: '重复ID'},
    {操作: '更新', 伏笔ID: '暗礁密约'},
    {操作: '更新', 伏笔ID: '暗礁密约', 内容: 'x', 结果: '禁传'},
    {操作: '更新', 伏笔ID: '不存在', 内容: 'x'},
    {操作: '更新', 伏笔ID: '暗礁密约', 内容: ' '},
    {操作: '更新', 伏笔ID: '暗礁密约', 相关角色: ['秦守', '秦守']},
    {操作: '更新', 伏笔ID: '暗礁密约', 预计时间: '坏时间'},
    {操作: '完结', 伏笔ID: '不存在'},
    {操作: '完结', 伏笔ID: '暗礁密约', 内容: '禁传'},
    {操作: '完结', 伏笔ID: '暗礁密约', 相关角色: ['秦守']},
    {操作: '完结', 伏笔ID: '暗礁密约', 相关地点: ['灯塔']},
    {操作: '完结', 伏笔ID: '暗礁密约', 预计时间: makeDay(10)},
    {操作: '完结', 伏笔ID: '暗礁密约', 结果: '  '},
  ];
  for (const params of badCalls) {
    assert.throws(() => writeForeshadowing(protocol, added.state, params),
      errorCode('协议.参数'), JSON.stringify(params));
  }

  // 4. 扮演模式：新增、更新与直接状态校验均拒绝 相关角色 含 '玩家'
  const roleplayState = protocol.seal({
    开局时间: makeDay(1),
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
  });
  assert.throws(() => writeForeshadowing(protocol, roleplayState, {
    操作: '新增', 伏笔ID: '扮演禁玩家', 内容: '测试', 相关角色: ['玩家'],
  }), errorCode('协议.参数'));
  const rpAdded = writeForeshadowing(protocol, roleplayState, {
    操作: '新增', 伏笔ID: '扮演正常', 内容: '测试', 相关角色: ['秦守'],
  }).state;
  assert.throws(() => writeForeshadowing(protocol, rpAdded, {
    操作: '更新', 伏笔ID: '扮演正常', 相关角色: ['玩家'],
  }), errorCode('协议.参数'));
  const forgedRp = structuredClone(rpAdded);
  forgedRp.动态伏笔[0].相关角色 = ['玩家'];
  assert.throws(() => W(protocol, forgedRp, {}), errorCode('协议.参数'));

  // 5. 状态非法先于参数非法报错，且空数组或超 12 条的 state.动态伏笔被校验器拒绝
  const badState = structuredClone(state);
  badState.额外 = 1;
  assert.throws(() => writeForeshadowing(protocol, badState, {操作: '坏'}),
    error => error?.code === '协议.参数' && error.message.includes('本局变量'));

  const emptyListState = structuredClone(state);
  emptyListState.动态伏笔 = [];
  assert.throws(() => W(protocol, emptyListState, {}), errorCode('协议.参数'));
});

test('YG-DYN-02A-A3-2：12 条软上限确定性自动归档（临期保护优先与全保护回退）', async () => {
  const {protocol} = await loadRouting();
  let state = S(protocol, '072-01-01');

  // 场景 1：写入 12 条伏笔，在 072-01-20（day 20）时：
  // - 保护窗：dueStart - 7 <= 20 < dueEnd + 7 => 预计时间在 day 13..27 内均受保护
  // - 故意把最旧的 3 条（day 1）设为临期保护项（day 14 / day 20 / day 27）
  // - 设 2 条非保护项同更新时间（day 5），检验按创建时间与伏笔ID码点确定性淘汰
  state = W(protocol, state, {当前时间: makeDay(1)}).state;
  const protectedSpecs = [
    ['保护_逾期6日', makeDay(14)], // 20 < 15 + 7 = 22 -> 保护
    ['保护_当日', makeDay(20)],    // 20 >= 13 && 20 < 28 -> 保护
    ['保护_提前7日', makeDay(27)], // 20 >= 20 -> 保护
  ];
  for (const [id, due] of protectedSpecs) {
    state = writeForeshadowing(protocol, state, {
      操作: '新增', 伏笔ID: id, 内容: `受保护：${id}`, 预计时间: due,
    }).state;
  }

  // 非保护项：
  // 1) 超前 8 日（预计 day 28，20 < 28 - 7 = 21 -> 非保护），创建 day 2，后续更新到 day 5
  state = W(protocol, state, {当前时间: makeDay(2)}).state;
  state = writeForeshadowing(protocol, state, {
    操作: '新增', 伏笔ID: '非保护_早创晚更', 内容: '创建早于同更项', 预计时间: makeDay(28),
  }).state;
  // 2) 逾期 8 日（预计 day 12，20 < 13 + 7 = 20 为假 -> 非保护），创建 day 3，后续更新到 day 5
  state = W(protocol, state, {当前时间: makeDay(3)}).state;
  state = writeForeshadowing(protocol, state, {
    操作: '新增', 伏笔ID: '非保护_逾期8日_B', 内容: '逾期8日', 预计时间: makeDay(12),
  }).state;
  state = writeForeshadowing(protocol, state, {
    操作: '新增', 伏笔ID: '非保护_逾期8日_A', 内容: '逾期8日同日同更靠前ID', 预计时间: makeDay(12),
  }).state;

  // 在 day 5 同步更新上述 3 条，使它们 更新时间 同为 day 5
  state = W(protocol, state, {当前时间: makeDay(5)}).state;
  for (const id of ['非保护_早创晚更', '非保护_逾期8日_B', '非保护_逾期8日_A']) {
    state = writeForeshadowing(protocol, state, {操作: '更新', 伏笔ID: id, 内容: `更新于day5：${id}`}).state;
  }

  // 补齐剩余 6 条更新较晚的非保护项（day 8）
  state = W(protocol, state, {当前时间: makeDay(8)}).state;
  for (let i = 1; i <= 6; i++) {
    state = writeForeshadowing(protocol, state, {
      操作: '新增', 伏笔ID: `普通_${i}`, 内容: `普通伏笔${i}`,
    }).state;
  }
  assert.equal(state.动态伏笔.length, 12);

  // 推进到 day 20，新增第 13 条：应跳过全部 3 条 day 1 保护项，按 更新时间(day5) -> 创建时间(day2) 淘汰 非保护_早创晚更
  state = W(protocol, state, {当前时间: makeDay(20)}).state;
  const r13 = writeForeshadowing(protocol, state, {
    操作: '新增', 伏笔ID: '新线索13', 内容: '第13条线索',
  });
  assert.equal(r13.state.动态伏笔.length, 12);
  assert.deepEqual(r13.已写入, ['新增伏笔：新线索13', '自动归档伏笔：非保护_早创晚更']);
  assert.ok(!r13.state.动态伏笔.some(item => item.伏笔ID === '非保护_早创晚更'));
  for (const [id] of protectedSpecs) {
    assert.ok(r13.state.动态伏笔.some(item => item.伏笔ID === id), `保护项不应被淘汰：${id}`);
  }

  // 再新增第 14 条：剩余 day 5 两项 创建时间 均为 day 3，按码点淘汰 非保护_逾期8日_A（'A' < 'B'）
  const r14 = writeForeshadowing(protocol, r13.state, {
    操作: '新增', 伏笔ID: '新线索14', 内容: '第14条线索',
  });
  assert.equal(r14.state.动态伏笔.length, 12);
  assert.deepEqual(r14.已写入, ['新增伏笔：新线索14', '自动归档伏笔：非保护_逾期8日_A']);

  // 场景 2：全部 12 条旧项均在保护窗内时，回退取全部旧项按升序淘汰最旧项
  let allProt = S(protocol, '072-01-01');
  for (let i = 1; i <= 12; i++) {
    allProt = W(protocol, allProt, {当前时间: makeDay(i)}).state;
    allProt = writeForeshadowing(protocol, allProt, {
      操作: '新增',
      伏笔ID: `全保_${String(i).padStart(2, '0')}`,
      内容: `全部临期${i}`,
      预计时间: makeDay(20),
    }).state;
  }
  allProt = W(protocol, allProt, {当前时间: makeDay(20)}).state;
  const rAllProt = writeForeshadowing(protocol, allProt, {
    操作: '新增', 伏笔ID: '全保_新13', 内容: '触发全保护回退',
  });
  assert.equal(rAllProt.state.动态伏笔.length, 12);
  assert.deepEqual(rAllProt.已写入, ['新增伏笔：全保_新13', '自动归档伏笔：全保_01']);
  assert.ok(!rAllProt.state.动态伏笔.some(item => item.伏笔ID === '全保_01'));
  assert.ok(rAllProt.state.动态伏笔.some(item => item.伏笔ID === '全保_新13'));
});

test('YG-DYN-02A-A4-1：时间回溯存档点快照与回滚联动（含无伏笔与有伏笔两种存档点）', async t => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, '设定', '时间回溯.yaml'), stringifyYaml({
    启用: true,
    回溯主体: ['玩家'],
    存档点策略: '单向不可逆前移',
    跨周目保留字段: ['角色.<主体>.知识'],
  }), 'utf8');
  const checked = await checkWorldbook(root);
  assert.equal(checked.errors.length, 0);
  const {protocol} = await loadRouting(root);

  // 情况 A：存档点无伏笔 -> 失败周目新增伏笔 -> 回溯后无 动态伏笔 键
  let s0 = W(protocol, S(protocol, '072-01-01'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state;
  s0 = setCheckpoint(protocol, s0, {名称: '无伏笔起点'}).state;
  assert.equal(Object.hasOwn(s0.时间回溯.当前存档点, '动态伏笔'), false);

  let sFailA = W(protocol, s0, {当前时间: makeDay(3)}).state;
  sFailA = writeForeshadowing(protocol, sFailA, {
    操作: '新增', 伏笔ID: '失败周目伏笔', 内容: '不应留到下一周目',
  }).state;
  assert.equal(sFailA.动态伏笔.length, 1);

  const rolledA = triggerRollback(protocol, sFailA, {摘要: '第一周目失败'}).state;
  assert.equal(Object.hasOwn(rolledA, '动态伏笔'), false);
  assert.equal(rolledA.世界.当前时间, makeDay(1));

  // 情况 B：存档点存在 2 条伏笔 -> 失败周目新增/更新/完结 -> 回溯精确还原存档点伏笔
  let s1 = writeForeshadowing(protocol, rolledA, {
    操作: '新增', 伏笔ID: '保留甲', 内容: '甲原内容', 相关地点: ['灯塔'],
  }).state;
  s1 = writeForeshadowing(protocol, s1, {
    操作: '新增', 伏笔ID: '保留乙', 内容: '乙原内容', 预计时间: makeDay(15),
  }).state;
  s1 = W(protocol, s1, {当前时间: makeDay(2)}).state;
  s1 = setCheckpoint(protocol, s1, {名称: '含伏笔存档点'}).state;
  assert.deepEqual(s1.时间回溯.当前存档点.动态伏笔, s1.动态伏笔);

  let sFailB = W(protocol, s1, {当前时间: makeDay(5)}).state;
  sFailB = writeForeshadowing(protocol, sFailB, {操作: '更新', 伏笔ID: '保留甲', 内容: '失败周目改写'}).state;
  sFailB = writeForeshadowing(protocol, sFailB, {操作: '完结', 伏笔ID: '保留乙'}).state;
  sFailB = writeForeshadowing(protocol, sFailB, {操作: '新增', 伏笔ID: '周目新坑', 内容: '待撤销'}).state;
  assert.deepEqual(sFailB.动态伏笔.map(item => item.伏笔ID), ['保留甲', '周目新坑']);

  const rolledB = triggerRollback(protocol, sFailB, {摘要: '第二周目失败'}).state;
  assert.deepEqual(rolledB.动态伏笔, s1.动态伏笔);

  // 情况 C：validateTimeLoop 校验 当前存档点.动态伏笔 非法结构
  const badCkpt = structuredClone(s1);
  badCkpt.时间回溯.当前存档点.动态伏笔 = [];
  assert.throws(() => W(protocol, badCkpt, {}), errorCode('协议.参数'));
});

test('YG-DYN-02A-A4-2：无伏笔零污染、5 级优先级与同级排序、预算截断及 7 日防霸屏边界', async () => {
  // 1. 运行参数默认值与校验
  assert.deepEqual(DEFAULT_SETTINGS.动态伏笔, {条数: 4, 字符: 1500});
  assert.deepEqual(normalizeSettings({动态伏笔: {条数: 2, 字符: 800}}).动态伏笔, {条数: 2, 字符: 800});
  assert.throws(() => normalizeSettings({动态伏笔: {条数: -1}}), errorCode('运行参数.格式'));
  assert.throws(() => normalizeSettings({动态伏笔: {未知: 1}}), errorCode('运行参数.格式'));

  const {catalog, decl, protocol, router} = await loadRouting();
  // 在 071-04-20 让 雾港 有候选事件且在场有显式确认角色，可同时验证 context.事件 键序
  const baseState = W(protocol, S(protocol, '072-01-10'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;

  // 2. 无伏笔零污染：未写伏笔与全完结后逐字节一致，且 audit / context.事件 不含 动态伏笔 键
  const cleanRoute = route(router, baseState, ['灯塔今日无事。']);
  assert.equal(Object.hasOwn(cleanRoute.audit, '动态伏笔'), false);
  assert.equal(Object.hasOwn(cleanRoute.context.事件 ?? {}, '动态伏笔'), false);

  const tmpAdded = writeForeshadowing(protocol, baseState, {
    操作: '新增', 伏笔ID: '临时伏笔', 内容: '马上完结',
  }).state;
  const tmpClosed = writeForeshadowing(protocol, tmpAdded, {
    操作: '完结', 伏笔ID: '临时伏笔',
  }).state;
  const afterCloseRoute = route(router, tmpClosed, ['灯塔今日无事。']);
  assert.deepEqual(afterCloseRoute, cleanRoute);

  // 3. 5 级优先级与各同级排序验证（放宽条数预算至 12 以完整观测排序）
  const wideRouter = createRouter({
    catalog, decl, protocol, templates,
    settings: {动态伏笔: {条数: 12, 字符: 10000}},
  });
  let s = W(protocol, protocol.seal({开局时间: makeDay(1), 角色组: {周岚: {启用: true}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;

  // 先在 day 1 写入一批伏笔
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '到_晚', 内容: '到期窗口较晚', 预计时间: makeDay(10),
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '到_早', 内容: '到期窗口更早', 预计时间: makeDay(5),
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '点_后', 内容: '较晚被点名',
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '点_先', 内容: '更早被点名',
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '地_旧', 内容: '灯塔旧线索', 相关地点: ['灯塔'],
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '场_单人', 内容: '仅秦守在场', 相关角色: ['秦守'],
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '场_双人', 内容: '秦守与学徒都在场', 相关角色: ['秦守', '灯塔学徒'],
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '提_周岚', 内容: '后被提及的周岚', 相关角色: ['周岚'],
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '提_白棠', 内容: '先被提及的白棠', 相关角色: ['白棠'],
  }).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '无关联伏笔', 内容: '在远方且未到期', 相关地点: ['商会馆'], 预计时间: makeDay(30),
  }).state;

  // 在 day 3 写入较新的 当前地点 伏笔
  s = W(protocol, s, {当前时间: makeDay(3)}).state;
  s = writeForeshadowing(protocol, s, {
    操作: '新增', 伏笔ID: '地_新', 内容: '灯塔新线索', 相关地点: ['灯塔'],
  }).state;

  // 推进至 day 10：到_早（day 5，逾期 5 日 < 7）与 到_晚（day 10，当日）都在到期窗口内
  s = W(protocol, s, {当前时间: makeDay(10)}).state;
  const ranked = route(wideRouter, s, [
    '先说起点_先与棠小姐的消息。',
    '又想起点_后和周书记的交待。',
  ]);
  assert.deepEqual(ranked.context.事件.动态伏笔.map(item => item.伏笔ID), [
    '到_早', '到_晚',
    '点_先', '点_后',
    '地_新', '地_旧',
    '场_双人', '场_单人',
    '提_白棠', '提_周岚',
  ]);
  assert.deepEqual(ranked.audit.动态伏笔.选入.map(item => [item.伏笔ID, item.理由]), [
    ['到_早', '到期窗口'],
    ['到_晚', '到期窗口'],
    ['点_先', '点名'],
    ['点_后', '点名'],
    ['地_新', '当前地点'],
    ['地_旧', '当前地点'],
    ['场_双人', '在场角色'],
    ['场_单人', '在场角色'],
    ['提_白棠', '提及角色'],
    ['提_周岚', '提及角色'],
  ]);
  // 到期项附 状态: '已到期'，非到期项不附 状态，且不输出 创建时间/更新时间
  assert.equal(ranked.context.事件.动态伏笔[0].状态, '已到期');
  assert.equal(ranked.context.事件.动态伏笔[1].状态, '已到期');
  assert.equal(Object.hasOwn(ranked.context.事件.动态伏笔[2], '状态'), false);
  assert.equal(Object.hasOwn(ranked.context.事件.动态伏笔[0], '创建时间'), false);
  assert.equal(Object.hasOwn(ranked.context.事件.动态伏笔[0], '更新时间'), false);
  // 无关联伏笔 记入 略过
  assert.deepEqual(ranked.audit.动态伏笔.略过, [{伏笔ID: '无关联伏笔', 原因: '无关联'}]);

  // 4. 预算截断：默认条数 4 截断 + 字符预算超限时整条略过不截断
  const defaultLimitRes = route(router, s, ['先说起点_先与棠小姐的消息。', '又想起点_后和周书记的交待。']);
  assert.deepEqual(defaultLimitRes.context.事件.动态伏笔.map(item => item.伏笔ID), ['到_早', '到_晚', '点_先', '点_后']);
  assert.ok(defaultLimitRes.audit.动态伏笔.略过.some(item => item.伏笔ID === '地_新' && item.原因 === '超出条数'));

  const firstItemChars = [...JSON.stringify(defaultLimitRes.context.事件.动态伏笔[0])].length;
  const charBudgetRouter = createRouter({
    catalog, decl, protocol, templates,
    settings: {动态伏笔: {条数: 4, 字符: firstItemChars + 5}},
  });
  const charLimited = route(charBudgetRouter, s, ['先说起点_先。']);
  assert.equal(charLimited.context.事件.动态伏笔.length, 1);
  assert.equal(charLimited.context.事件.动态伏笔[0].伏笔ID, '到_早');
  assert.ok(charLimited.audit.动态伏笔.略过.some(item => item.伏笔ID === '到_晚' && item.原因 === '超出字符'));

  // 5. context.事件 键序：动态伏笔 排在 候选 之后、待初始化 之前
  let orderState = W(protocol, S(protocol, '071-04-20'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  // 切入 显式确认 角色 白棠 前先查 雾港 中谁是显式确认（秦守为显式确认时若未初始化则进 待初始化；构造未初始化的显式确认角色）
  const explicitGroup = catalog.groups.find(group => group.内容?.初始化方式 === '显式确认');
  if (explicitGroup) {
    // 直接造带候选 + 伏笔 + 待初始化的视图：确保 explicitGroup 在场且未初始化
    const sOrder = W(protocol, S(protocol, '071-04-20'), {
      当前地点: {地标: '灯塔', 场景: '值守室'},
      在场: {灯塔学徒: true},
    }).state;
    sOrder.角色[explicitGroup.id] = {在场: true};
    const sOrderWithForeshadow = writeForeshadowing(protocol, sOrder, {
      操作: '新增', 伏笔ID: '键序检验伏笔', 内容: '排在候选之后待初始化之前', 相关地点: ['灯塔'],
    }).state;
    const orderRoute = route(router, sOrderWithForeshadow, ['测试键序。']);
    const eventKeys = Object.keys(orderRoute.context.事件);
    assert.ok(eventKeys.includes('候选'), `应含候选：${eventKeys}`);
    assert.ok(eventKeys.includes('动态伏笔'), `应含动态伏笔：${eventKeys}`);
    assert.ok(eventKeys.includes('待初始化'), `应含待初始化：${eventKeys}`);
    assert.ok(eventKeys.indexOf('候选') < eventKeys.indexOf('动态伏笔'));
    assert.ok(eventKeys.indexOf('动态伏笔') < eventKeys.indexOf('待初始化'));
  }

  // 6. 7 日防霸屏边界：预计时间 day 10
  let dueState = W(protocol, S(protocol, '072-01-09'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state;
  dueState = writeForeshadowing(protocol, dueState, {
    操作: '新增', 伏笔ID: '七日定时线索', 内容: '观察 7 日防霸屏边界', 预计时间: makeDay(10),
  }).state;

  // day 9（到期前 1 日）：未命中到期窗口，无其他关联则略过
  const rDay9 = route(router, dueState, ['普通对话。']);
  assert.equal(Object.hasOwn(rDay9.context.事件 ?? {}, '动态伏笔'), false);
  assert.deepEqual(rDay9.audit.动态伏笔.略过, [{伏笔ID: '七日定时线索', 原因: '无关联'}]);

  // day 10（到期当日）：命中 到期窗口，带 状态: '已到期'
  const sDay10 = W(protocol, dueState, {当前时间: makeDay(10)}).state;
  const rDay10 = route(router, sDay10, ['普通对话。']);
  assert.equal(rDay10.audit.动态伏笔.选入[0].理由, '到期窗口');
  assert.equal(rDay10.context.事件.动态伏笔[0].状态, '已到期');

  // day 17（逾期第 7 日：17 < 11 + 7 = 18）：仍命中 到期窗口，带 状态: '已到期'
  const sDay17 = W(protocol, sDay10, {当前时间: makeDay(17)}).state;
  const rDay17 = route(router, sDay17, ['普通对话。']);
  assert.equal(rDay17.audit.动态伏笔.选入[0].理由, '到期窗口');
  assert.equal(rDay17.context.事件.动态伏笔[0].状态, '已到期');

  // day 18（逾期第 8 日：18 < 18 为假）：退出 到期窗口！无其他关联时被略过，不永久霸屏
  const sDay18 = W(protocol, sDay17, {当前时间: makeDay(18)}).state;
  const rDay18 = route(router, sDay18, ['普通对话。']);
  assert.equal(Object.hasOwn(rDay18.context.事件 ?? {}, '动态伏笔'), false);
  assert.deepEqual(rDay18.audit.动态伏笔.略过, [{伏笔ID: '七日定时线索', 原因: '无关联'}]);

  // day 18 主动点名：自然降回普通活跃匹配（理由 '点名'），且不再标 状态: '已到期'
  const rDay18Mentioned = route(router, sDay18, ['突然想起七日定时线索这件事。']);
  assert.equal(rDay18Mentioned.audit.动态伏笔.选入[0].理由, '点名');
  assert.equal(Object.hasOwn(rDay18Mentioned.context.事件.动态伏笔[0], '状态'), false);
});

test('YG-DYN-02A-A6：模板规则与红线约束检查', async () => {
  const roleRules = await fs.readFile(path.join(project, 'templates', '角色通用约束.txt'), 'utf8');
  const updateRules = await fs.readFile(path.join(project, 'templates', '变量更新规则.txt'), 'utf8');

  assert.match(roleRules, /动态伏笔是尚未落地的未竟线索/);
  assert.doesNotMatch(roleRules, /<命令>/);
  assert.doesNotMatch(roleRules, /写成命令/);

  assert.match(updateRules, /动态事件：\{事件ID, 摘要, 实际参与者, 变化, 结束事件串, 地点, 关键词\}/);
  assert.match(updateRules, /动态伏笔：\{操作, 伏笔ID, 内容, 相关角色, 相关地点, 预计时间, 结果\}/);
  assert.match(updateRules, /新增、更新或完结/);
});
