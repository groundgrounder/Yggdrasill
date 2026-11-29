import {
  test, assert, fs, path, fixture, edit, templates, loadRouting, route, renderContext, protocolText,
  applyCommands, checkWorldbook, S, W, C, D, time, errorCode, messages, eventFile,
} from './router-helpers.mjs';
import {
  DECLARATION_FILES, REQUIRED_DECLARATIONS, TIME_LOOP_STRATEGIES, TIME_LOOP_DEFAULT_LIMITS,
  TIME_LOOP_FORBIDDEN_ROLE_FIELDS, DEFAULT_TAGS, formatWorldbook, formatYamlText,
  setCheckpoint, triggerRollback, writePendingItem, resolveTimeLoopSubjects,
  expandRetainedPaths, matchesRetainedPath, stringifyYaml,
} from '../core/index.mjs';

async function writeTimeLoop(root, content) {
  const file = path.join(root, '设定', '时间回溯.yaml');
  const text = typeof content === 'string' ? content : stringifyYaml(content);
  await fs.writeFile(file, text, 'utf8');
  return file;
}

test('A2-1：未声明时间回溯与启用为 false 时零侵入，调用双命令报 协议.参数，顶层拒绝 时间回溯', async t => {
  assert.ok(DECLARATION_FILES.includes('时间回溯'));
  assert.ok(!REQUIRED_DECLARATIONS.includes('时间回溯'));
  assert.deepEqual(TIME_LOOP_STRATEGIES, ['单向不可逆前移', '自由锚定']);
  assert.deepEqual(TIME_LOOP_DEFAULT_LIMITS, {条数: 8, 字符: 2400});
  assert.deepEqual(TIME_LOOP_FORBIDDEN_ROLE_FIELDS, ['在场', '所在', '已初始化', '能力移除记录', '存亡']);

  const base = await loadRouting();
  assert.equal(base.decl.timeLoop, null);
  const s0 = S(base.protocol, '072-01-01');
  assert.throws(() => setCheckpoint(base.protocol, s0, {名称: '起点'}), errorCode('协议.参数'));
  assert.throws(() => triggerRollback(base.protocol, s0, {摘要: '回退'}), errorCode('协议.参数'));

  const batch = applyCommands(base.protocol, s0, [
    {设立存档点: {名称: '起点'}},
    {触发回溯: {摘要: '回退'}},
  ]);
  assert.equal(batch.失败.length, 2);
  assert.deepEqual(batch.失败.map(item => item.错误码), ['协议.参数', '协议.参数']);
  assert.deepEqual(batch.state, s0);

  const forged = structuredClone(s0);
  forged.时间回溯 = {
    当前存档点: {名称: '伪造', 时间: s0.世界.当前时间, 轮次: 0, 世界: s0.世界, 角色: s0.角色, 事件: s0.事件, 待定项: s0.待定项},
    累计回溯次数: 0,
    私密记忆: [],
  };
  assert.throws(() => W(base.protocol, forged, {}), errorCode('协议.参数'));

  const root = await fixture(t);
  await writeTimeLoop(root, {启用: false, 回溯主体: ['灯塔学徒'], 跨周目保留字段: ['角色.<主体>.知识']});
  const checked = await checkWorldbook(root);
  assert.equal(checked.errors.length, 0);
  const disabled = await loadRouting(root);
  assert.deepEqual(disabled.decl.timeLoop, {启用: false});
  const ds0 = S(disabled.protocol, '072-01-01');
  assert.throws(() => setCheckpoint(disabled.protocol, ds0, {名称: '起点'}), errorCode('协议.参数'));
  assert.throws(() => triggerRollback(disabled.protocol, ds0, {摘要: '回退'}), errorCode('协议.参数'));
});

test('A2-2：合法时间回溯声明通过 checkWorldbook 0 错误，且 ygg format 规范键序无损幂等', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, [
    '私密记忆上限:',
    '  字符: 1800',
    '  条数: 6',
    '存档点策略: 自由锚定',
    '跨周目保留字段:',
    '  - 世界.剧情标记.灯塔状态',
    '  - 世界.天气',
    '  - 角色.<主体>.知识',
    '  - 角色.<主体>.关系',
    '  - 角色.<主体>.关系.秦守',
    '  - 角色.<主体>.身体状态.健康',
    '  - 角色.<主体>.技艺.灯语',
    '  - 角色.<主体>.名望',
    '  - 角色.<主体>.天赋',
    '  - 角色.<主体>.体貌变化',
    '  - 角色.<主体>.装备',
    '  - 角色.<主体>.装备.工具·铜扳手',
    '  - 角色.玩家.习惯',
    '回溯主体: 灯塔学徒',
    '启用: true',
    '',
  ].join('\n'));

  const checked = await checkWorldbook(root);
  assert.deepEqual(checked.errors, []);

  const loaded = await loadRouting(root);
  assert.deepEqual(loaded.decl.timeLoop, {
    启用: true,
    回溯主体: ['灯塔学徒'],
    跨周目保留字段: [
      '世界.剧情标记.灯塔状态', '世界.天气', '角色.<主体>.知识', '角色.<主体>.关系',
      '角色.<主体>.关系.秦守', '角色.<主体>.身体状态.健康', '角色.<主体>.技艺.灯语',
      '角色.<主体>.名望', '角色.<主体>.天赋', '角色.<主体>.体貌变化', '角色.<主体>.装备',
      '角色.<主体>.装备.工具·铜扳手', '角色.玩家.习惯',
    ],
    存档点策略: '自由锚定',
    私密记忆上限: {条数: 6, 字符: 1800},
  });

  const first = await formatWorldbook(root, {write: true});
  assert.equal(first.项目.异常, 0);
  const entry = first.文件.find(item => item.文件 === '设定/时间回溯.yaml');
  assert.ok(entry);
  assert.equal(entry.状态, '已格式化');

  const formattedText = await fs.readFile(path.join(root, '设定', '时间回溯.yaml'), 'utf8');
  const keyPositions = ['启用:', '回溯主体:', '跨周目保留字段:', '存档点策略:', '私密记忆上限:']
    .map(token => formattedText.indexOf(token));
  assert.ok(keyPositions.every((pos, idx) => pos >= 0 && (idx === 0 || pos > keyPositions[idx - 1])));
  assert.ok(formattedText.indexOf('条数:') < formattedText.indexOf('字符:'));

  const second = await formatWorldbook(root, {write: false});
  assert.equal(second.项目.异常, 0);
  assert.equal(second.文件.find(item => item.文件 === '设定/时间回溯.yaml').状态, '无差异');

  const roundTrip = formatYamlText(formattedText, {kind: {种类: '声明', 名称: '时间回溯'}});
  assert.equal(roundTrip.changed, false);
});

test('A2-3：非法主体、越界保留字段、禁用骨架字段、非法策略与上限均报 设定.时间回溯', async t => {
  const cases = [
    ['启用缺回溯主体', {启用: true}],
    ['未知回溯主体角色组', {启用: true, 回溯主体: ['不存在角色']}],
    ['保留字段含未知角色组', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['角色.不存在角色.知识']}],
    ['保留字段含未知世界变量', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['世界.不存在变量']}],
    ['保留字段含未知剧情标记', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['世界.剧情标记.未知标记']}],
    ['保留字段含未知装备ID', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['角色.<主体>.装备.不存在装备']}],
    ['保留字段含未知映射引用键', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['角色.<主体>.关系.不存在角色']}],
    ['保留字段含非法深度', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['角色.<主体>.知识.多余段']}],
    ['保留字段重复路径', {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: ['角色.<主体>.知识', '角色.<主体>.知识']}],
    ...TIME_LOOP_FORBIDDEN_ROLE_FIELDS.map(field => [
      `禁用骨架字段：${field}`,
      {启用: true, 回溯主体: ['玩家'], 跨周目保留字段: [`角色.<主体>.${field}`]},
    ]),
    ['非法策略', {启用: true, 回溯主体: ['玩家'], 存档点策略: '任意回退'}],
    ['非法上限条数', {启用: true, 回溯主体: ['玩家'], 私密记忆上限: {条数: 0, 字符: 1000}}],
    ['非法上限字符', {启用: true, 回溯主体: ['玩家'], 私密记忆上限: {条数: 4, 字符: -10}}],
    ['启用为false仍校验格式', {启用: false, 存档点策略: '错误策略'}],
  ];

  for (const [label, config] of cases) {
    const root = await fixture(t);
    await writeTimeLoop(root, config);
    const checked = await checkWorldbook(root, {sampling: false});
    assert.ok(checked.errors.some(item => item.规则 === '设定.时间回溯' && item.文件 === '设定/时间回溯.yaml'),
      `${label} 应报 设定.时间回溯，实际：${JSON.stringify(checked.errors)}`);
  }
});

test('A3-1：设立存档点深拷贝快照（含待定项、不含时间回溯）及双策略边界', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['灯塔学徒'],
    跨周目保留字段: ['角色.<主体>.知识'],
    存档点策略: '单向不可逆前移',
  });
  const {protocol} = await loadRouting(root);
  let state = W(protocol, S(protocol, '072-01-01'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  state = writePendingItem(protocol, state, {
    操作: '新增',
    字段路径: '角色.灯塔学徒.身体状态.健康',
    候选值: ['正常', '受伤'],
    事件ID: '学徒守灯',
    说明: '雾夜值守后的体况尚未复查',
  }).state;

  const cp1 = setCheckpoint(protocol, state, {名称: '新年值守', 说明: '出师考核前夕'}).state;
  assert.equal(cp1.时间回溯.累计回溯次数, 0);
  assert.deepEqual(cp1.时间回溯.私密记忆, []);
  assert.equal(cp1.时间回溯.当前存档点.名称, '新年值守');
  assert.equal(cp1.时间回溯.当前存档点.说明, '出师考核前夕');
  assert.equal(cp1.时间回溯.当前存档点.时间, time('072-01-01'));
  assert.deepEqual(cp1.时间回溯.当前存档点.地点, {地标: '灯塔', 场景: '值守室'});
  assert.equal(Object.hasOwn(cp1.时间回溯.当前存档点, '时间回溯'), false);
  assert.equal(Object.hasOwn(cp1.时间回溯.当前存档点, '开局'), false);
  assert.equal(cp1.时间回溯.当前存档点.待定项.length, 1);

  // 单向不可逆前移：若状态时间早于当前存档点时间，拒绝设立新存档点
  const earlierState = structuredClone(cp1);
  earlierState.世界.当前时间 = time('072-01-01');
  earlierState.时间回溯.当前存档点.时间 = time('072-01-10');
  earlierState.时间回溯.当前存档点.世界.当前时间 = time('072-01-10');
  assert.throws(() => setCheckpoint(protocol, earlierState, {名称: '早于现存档点'}), errorCode('协议.时间回溯'));

  // 校验器拒绝快照嵌套时间回溯或缺失待定项
  const nested = structuredClone(cp1);
  nested.时间回溯.当前存档点.时间回溯 = {};
  assert.throws(() => W(protocol, nested, {}), errorCode('协议.参数'));
  const missingPending = structuredClone(cp1);
  delete missingPending.时间回溯.当前存档点.待定项;
  assert.throws(() => W(protocol, missingPending, {}), errorCode('协议.参数'));

  // 自由锚定策略允许设立早于当前存档点时间的存档点
  const freeRoot = await fixture(t);
  await writeTimeLoop(freeRoot, {
    启用: true,
    回溯主体: ['灯塔学徒'],
    存档点策略: '自由锚定',
  });
  const free = await loadRouting(freeRoot);
  let fs0 = W(free.protocol, S(free.protocol, '072-01-10'), {当前地点: {地标: '灯塔', 场景: '值守室'}}).state;
  fs0 = setCheckpoint(free.protocol, fs0, {名称: '较晚存档点'}).state;
  fs0.世界.当前时间 = time('072-01-05');
  const fs1 = setCheckpoint(free.protocol, fs0, {名称: '较早锚点'}).state;
  assert.equal(fs1.时间回溯.当前存档点.名称, '较早锚点');
  assert.equal(fs1.时间回溯.当前存档点.时间, time('072-01-05'));
});

test('A3-2：失败周目跨日推进、事件/分支/动态事件/待定项/存亡/体貌变化与到期自动确认全隔离回滚', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['灯塔学徒'],
    跨周目保留字段: ['角色.<主体>.知识', '世界.剧情标记.灯塔状态'],
  });
  const {protocol} = await loadRouting(root);

  // 在潮历071年04月19日（大雾之夜/学徒守灯/白棠在码头到期前）封卷并设立存档点
  let base = W(protocol, S(protocol, '071-04-19'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  base = writePendingItem(protocol, base, {
    操作: '新增',
    字段路径: '角色.灯塔学徒.习惯',
    候选值: ['睡前巡灯'],
    事件ID: '拜师',
    说明: '存档点自带的待定项',
  }).state;
  const atCheckpoint = setCheckpoint(protocol, base, {名称: '雾夜前夕'}).state;

  // 失败周目：跨日推进到 072-02-01，确认预设事件（出师考核:未通过）、动态事件、替换/新增待定项、秦守置已故、修改体貌/关系/装备
  let failed = W(protocol, atCheckpoint, {当前时间: time('072-02-01')}).state;
  // 确认出师考核走 未通过 分支
  failed = C(protocol, failed, '出师考核', '未通过').state;
  assert.equal(failed.事件.出师考核.分支, '未通过');
  // 失败周目动态事件：秦守已故、学徒体貌变化、关系变动、非保留字段变化、保留字段知识新增
  failed = D(protocol, failed, [
    {路径: '角色.秦守.存亡', 操作: '设定', 值: '已故'},
    {路径: '角色.灯塔学徒.体貌变化', 操作: '新增', 值: '左眉添一道焦痕'},
    {路径: '角色.灯塔学徒.好感度.秦守', 操作: '增加', 值: 20},
    {路径: '角色.灯塔学徒.装备.灯具·风暴灯', 操作: '新增', 值: {状态: '破损', 位置: '随身'}},
    {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '失败周目里灯芯熄灭前的风向规律'},
  ], {事件ID: '灯室惨变', 摘要: '风暴中灯室受损，秦守遇难。', 实际参与者: ['灯塔学徒', '秦守']}).state;
  assert.equal(failed.角色.秦守.存亡, '已故');
  assert.equal(failed.角色.秦守.在场, false);
  // 失败周目新增待定项
  failed = writePendingItem(protocol, failed, {
    操作: '新增',
    字段路径: '世界.天气',
    候选值: ['风暴', '雾'],
    事件ID: '灯室惨变',
    说明: '风暴是否持续',
  }).state;

  // 另构造“失败周目存在未登记到期自动确认事件且与已确认事件存在排斥冲突”的状态，验证 triggerRollback 不跑 applyPending / exclusionCheck
  const exclRoot = await fixture(t);
  await writeTimeLoop(exclRoot, {启用: true, 回溯主体: ['灯塔学徒']});
  await edit(exclRoot, eventFile('学徒守灯'), event => {
    event.门槛 = {all: [{事件确认: {事件ID: '大雾之夜'}}, {none: [{事件确认: {事件ID: '港务署问责'}}]}]};
  });
  const excl = await loadRouting(exclRoot);
  const exclBase = setCheckpoint(excl.protocol, W(excl.protocol, S(excl.protocol, '071-04-19'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state, {名称: '排斥测试锚点'}).state;
  const withPendingExpired = structuredClone(exclBase);
  withPendingExpired.世界.当前时间 = time('071-04-25'); // 大雾之夜/学徒守灯/白棠在码头均到期处于待登记
  const rbFromPending = triggerRollback(excl.protocol, withPendingExpired, {摘要: '在到期事件未登记前触发回溯'}).state;
  assert.equal(rbFromPending.世界.当前时间, time('071-04-19'));
  assert.equal(rbFromPending.事件.大雾之夜, undefined);
  assert.equal(rbFromPending.事件.学徒守灯, undefined);
  assert.equal(rbFromPending.事件.白棠在码头, undefined);

  // 另验证：失败周目已确认带 none 排斥的事件（学徒守灯排斥港务署问责）并人为制造排斥边后，独立回滚仍干净回到存档点
  const exclFailed = structuredClone(exclBase);
  exclFailed.世界.当前时间 = time('071-04-22');
  exclFailed.事件.大雾之夜 = {状态: 1, 分支: '发生', 实际时间: time('071-04-20'), 实际参与者: []};
  exclFailed.事件.学徒守灯 = {状态: 1, 分支: '重燃灯塔', 实际时间: time('071-04-20'), 实际参与者: ['灯塔学徒']};
  exclFailed.事件.港务署问责 = {状态: 1, 分支: '备案了结', 实际时间: time('071-04-21'), 实际参与者: ['周岚']};
  const rbFromConflict = triggerRollback(excl.protocol, exclFailed, {摘要: '回滚越过失败周目排斥边'}).state;
  assert.equal(rbFromConflict.事件.大雾之夜, undefined);
  assert.equal(rbFromConflict.事件.学徒守灯, undefined);
  assert.equal(rbFromConflict.事件.港务署问责, undefined);

  // 对完整失败周目执行触发回溯
  const rb = triggerRollback(protocol, failed, {
    摘要: '第一次回溯：考核失利且灯室出事，记住了风向规律。',
    保留变化: [
      {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '记牢了考核前须先稳住风门'},
    ],
  });
  assert.deepEqual(rb.已写入, []);
  const next = rb.state;
  // 时间回退至存档点日期
  assert.equal(next.世界.当前时间, time('071-04-19'));
  // 失败周目的预设事件、动态事件均干净撤销
  assert.equal(next.事件.出师考核, undefined);
  assert.equal(next.事件.灯室惨变, undefined);
  assert.equal(next.事件.大雾之夜, undefined);
  // 待定项干净恢复为存档点快照
  assert.deepEqual(next.待定项, atCheckpoint.待定项);
  // 秦守复活且回到存档点在场态；体貌变化、好感度、装备均恢复
  assert.equal(next.角色.秦守.存亡, undefined);
  assert.equal(next.角色.秦守.在场, true);
  assert.equal(next.角色.灯塔学徒.体貌变化, undefined);
  assert.deepEqual(next.角色.灯塔学徒.好感度, atCheckpoint.角色.灯塔学徒.好感度);
  assert.equal(next.角色.灯塔学徒.装备?.['灯具·风暴灯'], undefined);
  // 跨周目保留字段自动继承 + 保留变化生效
  assert.ok(next.角色.灯塔学徒.知识.includes('失败周目里灯芯熄灭前的风向规律'));
  assert.ok(next.角色.灯塔学徒.知识.includes('记牢了考核前须先稳住风门'));
  // 累计回溯次数与私密记忆递增
  assert.equal(next.时间回溯.累计回溯次数, 1);
  assert.deepEqual(next.时间回溯.私密记忆, [{
    轮次: 1,
    回溯前时间: time('072-02-01'),
    主体: '灯塔学徒',
    摘要: '第一次回溯：考核失利且灯室出事，记住了风向规律。',
  }]);

  // 新周目推进到 072-02-01，可以改走另一分支（出师考核:通过）！
  let loop2 = W(protocol, next, {当前时间: time('072-02-01')}).state;
  loop2 = C(protocol, loop2, '出师考核', '通过').state;
  assert.equal(loop2.事件.出师考核.分支, '通过');
});

test('A3-3：回溯主体与 <主体> 展开（自建/扮演/停用组）、白名单越界原子拒绝、无存档点报错与 FIFO 裁剪', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['玩家', '白棠'],
    跨周目保留字段: ['角色.<主体>.知识', '角色.<主体>.关系', '角色.玩家.习惯', '世界.天气'],
    私密记忆上限: {条数: 2, 字符: 2400},
  });
  const {protocol, decl} = await loadRouting(root);

  // 自建模式：<主体> 展开为 玩家，且 角色.玩家.习惯 保留
  let custom = W(protocol, S(protocol, '072-01-01', {玩家: {模式: '自建', 档案: {姓名: '海生'}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
  }).state;
  assert.deepEqual(resolveTimeLoopSubjects(custom, decl), ['玩家', '白棠']);
  const customExpanded = expandRetainedPaths(custom, decl, '玩家');
  assert.deepEqual(customExpanded, ['角色.玩家.知识', '角色.玩家.关系', '角色.玩家.习惯', '世界.天气']);
  assert.equal(matchesRetainedPath('角色.玩家.知识', customExpanded), true);
  assert.equal(matchesRetainedPath('角色.玩家.关系.秦守', customExpanded), true);
  assert.equal(matchesRetainedPath('角色.玩家.关系网', customExpanded), false);
  assert.equal(matchesRetainedPath('角色.秦守.知识', customExpanded), false);

  // 无存档点触发回溯报 协议.时间回溯
  assert.throws(() => triggerRollback(protocol, custom, {摘要: '无存档点'}), errorCode('协议.时间回溯'));

  custom = setCheckpoint(protocol, custom, {名称: '自建起点'}).state;

  // 白名单内合法写入（含映射根子路径 角色.玩家.关系.秦守）生效
  const okRb = triggerRollback(protocol, custom, {
    摘要: '第一回',
    保留变化: [
      {路径: '角色.玩家.知识', 操作: '新增', 值: '潮汐规律'},
      {路径: '角色.玩家.关系.秦守', 操作: '设定', 值: '相识'},
    ],
  }).state;
  assert.deepEqual(okRb.角色.玩家.知识, ['潮汐规律']);
  assert.equal(okRb.角色.玩家.关系.秦守, '相识');

  // 白名单外路径报 协议.时间回溯 原子失败不改原状态
  const snapshotBefore = structuredClone(okRb);
  assert.throws(() => triggerRollback(protocol, okRb, {
    摘要: '越界尝试',
    保留变化: [
      {路径: '角色.玩家.知识', 操作: '新增', 值: '合法项'},
      {路径: '角色.秦守.好感度.灯塔学徒', 操作: '增加', 值: 10},
    ],
  }), errorCode('协议.时间回溯'));
  assert.deepEqual(okRb, snapshotBefore);

  // 扮演模式：<主体> 展开为扮演角色组 灯塔学徒，跳过字面 角色.玩家.习惯；关停白棠后白棠不再计入有效主体
  const roleplay = W(protocol, S(protocol, '072-01-01', {
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
    角色组: {白棠: {启用: false}},
  }), {当前地点: {地标: '灯塔', 场景: '值守室'}}).state;
  assert.deepEqual(resolveTimeLoopSubjects(roleplay, decl), ['灯塔学徒']);
  assert.deepEqual(expandRetainedPaths(roleplay, decl, '灯塔学徒'),
    ['角色.灯塔学徒.知识', '角色.灯塔学徒.关系', '世界.天气']);
  const rpCp = setCheckpoint(protocol, roleplay, {名称: '扮演起点'}).state;
  assert.throws(() => triggerRollback(protocol, rpCp, {摘要: '指定停用主体', 主体: '白棠'}), errorCode('协议.参数'));

  // 仅声明单主体 白棠 且开局停用白棠：正常游玩不受阻断，触发回溯报 协议.时间回溯
  const singleRoot = await fixture(t);
  await writeTimeLoop(singleRoot, {启用: true, 回溯主体: ['白棠']});
  const single = await loadRouting(singleRoot);
  let noSubject = W(single.protocol, S(single.protocol, '072-01-01', {角色组: {白棠: {启用: false}}}), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true},
  }).state;
  assert.deepEqual(resolveTimeLoopSubjects(noSubject, single.decl), []);
  noSubject = setCheckpoint(single.protocol, noSubject, {名称: '无主体局'}).state;
  assert.throws(() => triggerRollback(single.protocol, noSubject, {摘要: '尝试回溯'}), errorCode('协议.时间回溯'));

  // FIFO 按条数裁剪（条数上限 2，连续回溯 3 次仅保留第 2、3 轮）
  let s = custom;
  s = triggerRollback(protocol, s, {摘要: '第一轮失败'}).state;
  s = triggerRollback(protocol, s, {摘要: '第二轮失败'}).state;
  s = triggerRollback(protocol, s, {摘要: '第三轮失败'}).state;
  assert.equal(s.时间回溯.累计回溯次数, 3);
  assert.deepEqual(s.时间回溯.私密记忆.map(item => item.轮次), [2, 3]);

  // FIFO 按字符裁剪，且即使单条超预算仍至少保留最新 1 条
  const tightRoot = await fixture(t);
  await writeTimeLoop(tightRoot, {
    启用: true,
    回溯主体: ['玩家'],
    私密记忆上限: {条数: 8, 字符: 120},
  });
  const tight = await loadRouting(tightRoot);
  let ts = setCheckpoint(tight.protocol, S(tight.protocol, '072-01-01'), {名称: '紧预算'}).state;
  ts = triggerRollback(tight.protocol, ts, {摘要: '甲'.repeat(40)}).state;
  ts = triggerRollback(tight.protocol, ts, {摘要: '乙'.repeat(40)}).state;
  assert.equal(ts.时间回溯.私密记忆.length, 1);
  assert.equal(ts.时间回溯.私密记忆[0].轮次, 2);
  ts = triggerRollback(tight.protocol, ts, {摘要: '丙'.repeat(200)}).state;
  assert.equal(ts.时间回溯.私密记忆.length, 1);
  assert.equal(ts.时间回溯.私密记忆[0].轮次, 3);
  assert.equal(ts.时间回溯.私密记忆[0].摘要, '丙'.repeat(200));
});

test('A3-4：applyCommands 整链重放 100% 确定性等价', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['灯塔学徒'],
    跨周目保留字段: ['角色.<主体>.知识'],
  });
  const {protocol} = await loadRouting(root);
  const sealed = S(protocol, '072-01-01');
  const chain = [
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
    {设立存档点: {名称: '初始锚点', 说明: '开局第一天'}},
    {写场景: {当前时间: time('072-01-10')}},
    {动态事件: {事件ID: '误判风向', 摘要: '错判风向导致熄灯。', 实际参与者: ['灯塔学徒'], 变化: [
      {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '东侧风门易受回流'},
    ]}},
    {触发回溯: {摘要: '记住回流位置，退回第一天。', 保留变化: [
      {路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '先检查风门再添油'},
    ]}},
    {写场景: {当前时间: time('072-01-05')}},
    {设立存档点: {名称: '安全前移'}},
  ];
  const first = applyCommands(protocol, sealed, chain);
  const second = applyCommands(protocol, sealed, chain);
  assert.deepEqual(first.失败, []);
  assert.deepEqual(first, second);
  assert.equal(first.state.时间回溯.累计回溯次数, 1);
  assert.equal(first.state.时间回溯.当前存档点.名称, '安全前移');
  assert.deepEqual(first.state.时间回溯.当前存档点.时间, time('072-01-05'));
});

test('A4：路由私密注入（2A 隐藏存档点、主体在场注入/离场省略）、条件化协议文本与未启用卡逐字节一致', async t => {
  assert.equal(DEFAULT_TAGS.回溯记忆, '回溯记忆');

  // 1. 未启用卡（无声明 与 启用:false）：protocolText、route、renderContext 与 audit 逐字节一致
  const plain = await loadRouting();
  const plainState = W(plain.protocol, S(plain.protocol, '072'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  const plainRoute = route(plain.router, plainState, messages);
  const plainRendered = renderContext(plainRoute.context);
  assert.equal(Object.hasOwn(plainRoute.context, '回溯记忆'), false);
  assert.equal(Object.hasOwn(plainRoute.audit, '回溯记忆'), false);
  assert.equal(plainRoute.context.协议.includes('## 时间回溯'), false);
  assert.equal(plainRendered.includes('<回溯记忆>'), false);

  const disabledRoot = await fixture(t);
  await writeTimeLoop(disabledRoot, {启用: false, 回溯主体: ['灯塔学徒']});
  const disabled = await loadRouting(disabledRoot);
  const disabledRoute = route(disabled.router, plainState, messages);
  assert.equal(disabledRoute.context.协议, plainRoute.context.协议);
  assert.deepEqual(disabledRoute.context, plainRoute.context);
  assert.deepEqual(disabledRoute.audit, plainRoute.audit);
  assert.equal(renderContext(disabledRoute.context), plainRendered);

  // 2. 启用卡：protocolText 条件附加 ## 时间回溯
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['灯塔学徒', '白棠'],
    跨周目保留字段: ['角色.<主体>.知识', '世界.天气'],
    存档点策略: '单向不可逆前移',
  });
  const enabled = await loadRouting(root);
  const text = protocolText({catalog: enabled.catalog, decl: enabled.decl, templates});
  assert.ok(text.includes('## 时间回溯'));
  assert.ok(text.includes('设立存档点'));
  assert.ok(text.includes('触发回溯'));
  assert.ok(text.includes('角色.<主体>.知识'));
  assert.ok(text.includes('单向不可逆前移'));
  assert.ok(text.includes('<回溯记忆>'));
  assert.equal(enabled.router.text, text);

  // 3. 启用卡回溯后：主体在场输出 <回溯记忆>，绝不暴露 当前存档点（2A）
  let s = W(enabled.protocol, S(enabled.protocol, '072-01-01'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  s = setCheckpoint(enabled.protocol, s, {名称: '绝密存档点代号', 说明: '绝不应泄露给叙事模型'}).state;
  s = triggerRollback(enabled.protocol, s, {主体: '灯塔学徒', 摘要: '学徒独自记得上轮风门故障。'}).state;
  s = triggerRollback(enabled.protocol, s, {主体: '白棠', 摘要: '白棠独自记得码头账目异动。'}).state;

  const presentRoute = route(enabled.router, s, messages);
  const presentRendered = renderContext(presentRoute.context);
  // 2A：世界状态与渲染文本绝不暴露当前存档点
  assert.equal(Object.hasOwn(presentRoute.context.世界状态, '当前存档点'), false);
  assert.equal(presentRendered.includes('绝密存档点代号'), false);
  assert.equal(presentRendered.includes('绝不应泄露给叙事模型'), false);
  // 仅在场的 灯塔学徒 记忆被选入，不在场的 白棠 记忆不泄露
  assert.deepEqual(presentRoute.audit.回溯记忆, {选入: 1, 总计: 2});
  assert.equal(presentRoute.context.回溯记忆.累计回溯次数, 2);
  assert.ok(presentRoute.context.回溯记忆.说明.includes('绝不提前知情'));
  assert.deepEqual(presentRoute.context.回溯记忆.记忆.map(item => item.主体), ['灯塔学徒']);
  assert.ok(presentRendered.includes('<回溯记忆>\n'));
  assert.ok(presentRendered.includes('学徒独自记得上轮风门故障。'));
  assert.equal(presentRendered.includes('白棠独自记得码头账目异动。'), false);

  // 4. 所有有记忆的回溯主体均离场时，省略整块 <回溯记忆>
  const absentState = W(enabled.protocol, s, {在场: {灯塔学徒: false}}).state;
  const absentRoute = route(enabled.router, absentState, messages);
  const absentRendered = renderContext(absentRoute.context);
  assert.equal(Object.hasOwn(absentRoute.context, '回溯记忆'), false);
  assert.deepEqual(absentRoute.audit.回溯记忆, {选入: 0, 总计: 2});
  assert.equal(absentRendered.includes('<回溯记忆>\n'), false);
  assert.equal(absentRendered.includes('</回溯记忆>'), false);
  assert.equal(absentRendered.includes('学徒独自记得上轮风门故障。'), false);
});
