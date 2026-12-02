import {
  test, assert, fs, path, project, fixture, templates, loadRouting, createRouter, route, renderContext, protocolText,
  applyCommands, S, W, time, messages,
} from './router-helpers.mjs';
import {
  DEFAULT_TAGS, FORBIDDEN_TERMS, setCheckpoint, triggerRollback, stringifyYaml,
} from '../core/index.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {isRoleAlive} from '../core/protocol/history.mjs';

const NARRATOR_RULES = '# 本局\n\n本局的状态由系统另行记录。正文里不宣布数值或状态的改变，也不写 <命令>。\n\n## 地点\n\n{{地点列表}}';

async function writeTimeLoop(root, content) {
  const file = path.join(root, '设定', '时间回溯.yaml');
  await fs.writeFile(file, typeof content === 'string' ? content : stringifyYaml(content), 'utf8');
}

test('YG-LOOP-03-A2：扮演准则包含客观裁定与失败代价条款且无内部行话或结构回归', async () => {
  const guideline = await fs.readFile(path.join(project, 'templates', '扮演准则.txt'), 'utf8');
  const lines = guideline.split('\n');
  const playerIdx = lines.findIndex(line => line.includes('玩家扮演: true'));
  const judgeIdx = lines.findIndex(line => line.includes('玩家只决定其所控角色的意图、发言与行动尝试'));
  const narrativeIdx = lines.findIndex(line => line.trim() === '## 叙述');
  const cardIdx = lines.findIndex(line => line.trim() === '## 本卡');

  assert.ok(playerIdx > 0, '保留既有玩家扮演规则');
  assert.equal(judgeIdx, playerIdx + 1, '客观裁定对冲条款须紧接既有玩家扮演规则之后');
  assert.ok(judgeIdx < narrativeIdx && narrativeIdx < cardIdx, '须保持 ## 出场 / ## 叙述 / ## 本卡 结构');
  assert.ok(guideline.includes('{{本卡扮演准则}}'), '保留本卡扮演准则占位符');

  const judgeLine = lines[judgeIdx];
  assert.ok(judgeLine.includes('不单方面决定行动结果、实力差距、他人立场或世界法则'));
  assert.ok(judgeLine.includes('客观裁定成败、受创、反噬乃至死亡'));
  assert.ok(judgeLine.includes('不因角色由玩家扮演而强行救场、放水或无条件顺从'));
  assert.doesNotMatch(guideline, /写场景|确认初始化|<命令>/);
  for (const term of FORBIDDEN_TERMS) {
    assert.equal(judgeLine.includes(term), false, `客观裁定条款不得含内部行话：${term}`);
  }
});

test('YG-LOOP-03-A3-1：## 时间回溯双模式文案区分（独立记账 vs 旧命令模式）且未启用卡零侵入', async t => {
  // 1) 未启用卡（无声明与 启用: false）：双模式均不输出 ## 时间回溯 与 <回溯锚点>，且逐字节一致
  const plain = await loadRouting();
  const plainLegacyText = protocolText({catalog: plain.catalog, decl: plain.decl, templates});
  const plainQuietText = protocolText({catalog: plain.catalog, decl: plain.decl, templates, bookkeeping: true});
  assert.equal(plainQuietText, plainLegacyText);
  assert.equal(plainQuietText.includes('## 时间回溯'), false);

  const disabledRoot = await fixture(t);
  await writeTimeLoop(disabledRoot, {启用: false, 回溯主体: ['灯塔学徒']});
  const disabled = await loadRouting(disabledRoot);
  const disabledLegacy = protocolText({catalog: disabled.catalog, decl: disabled.decl, templates, bookkeeping: false});
  const disabledQuiet = protocolText({catalog: disabled.catalog, decl: disabled.decl, templates, bookkeeping: true});
  assert.equal(disabledLegacy, plainLegacyText);
  assert.equal(disabledQuiet, plainLegacyText);

  const plainState = W(plain.protocol, S(plain.protocol, '072'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  const disabledRouter = createRouter({
    catalog: disabled.catalog, decl: disabled.decl, protocol: disabled.protocol, settings: disabled.settings, templates, bookkeeping: true,
  });
  const disabledRoute = route(disabledRouter, plainState, messages);
  assert.equal(Object.hasOwn(disabledRoute.context, '回溯锚点'), false);
  assert.equal(Object.hasOwn(disabledRoute.context, '回溯记忆'), false);
  assert.equal(renderContext(disabledRoute.context).includes('<回溯锚点>'), false);

  // 2) 启用卡：bookkeeping: false 保留旧命令语法；bookkeeping: true 输出纯正文指引不含命令参数语法
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['玩家', '白棠'],
    跨周目保留字段: ['角色.<主体>.知识', '世界.天气'],
    存档点策略: '单向不可逆前移',
  });
  const enabled = await loadRouting(root);
  const defaultText = protocolText({catalog: enabled.catalog, decl: enabled.decl, templates});
  const falseText = protocolText({catalog: enabled.catalog, decl: enabled.decl, templates, bookkeeping: false});
  assert.equal(falseText, defaultText);
  assert.ok(falseText.includes('## 时间回溯'));
  assert.ok(falseText.includes('设立存档点：{名称, 说明}'));
  assert.ok(falseText.includes('触发回溯：{摘要, 主体, 保留变化}'));
  assert.ok(falseText.includes('<回溯记忆>'));

  const quietTemplates = {...templates, 变量更新规则: NARRATOR_RULES};
  const quietText = protocolText({catalog: enabled.catalog, decl: enabled.decl, templates: quietTemplates, bookkeeping: true});
  const quietRouter = createRouter({
    catalog: enabled.catalog, decl: enabled.decl, protocol: enabled.protocol, settings: enabled.settings,
    templates: quietTemplates, bookkeeping: true,
  });
  assert.equal(quietRouter.text, quietText);
  assert.ok(quietText.includes('## 时间回溯'));
  assert.ok(quietText.includes('- 回溯主体：玩家、白棠'));
  assert.ok(quietText.includes('- 跨周目保留字段：角色.<主体>.知识、世界.天气'));
  assert.ok(quietText.includes('无论为 NPC 还是玩家扮演'));
  assert.ok(quietText.includes('切勿因角色由玩家扮演而强行免死救场'));
  assert.ok(quietText.includes('<回溯锚点>'));
  assert.ok(quietText.includes('<回溯记忆>'));
  assert.equal(quietText.includes('{名称, 说明}'), false, '独立记账模式不得输出设立存档点命令参数语法');
  assert.equal(quietText.includes('{摘要, 主体, 保留变化}'), false, '独立记账模式不得输出触发回溯命令参数语法');
  assert.equal(quietText.includes('设立存档点：'), false);
  assert.equal(quietText.includes('触发回溯：'), false);

  // 3) 核对 adapter/runtime.mjs 接线：quietRouter 显式传 bookkeeping: true，router 保持默认
  const runtimeSrc = await fs.readFile(path.join(project, 'adapter', 'runtime.mjs'), 'utf8');
  assert.match(runtimeSrc, /const router = createRouter\(\{catalog, decl, protocol, settings, templates: bundle\.templates\}\);/);
  assert.match(runtimeSrc, /const quietRouter = createRouter\(\{catalog, decl, protocol, settings, templates: \{\.\.\.bundle\.templates, 变量更新规则: NARRATOR_RULES\}, bookkeeping: true\}\);/);
});

test('YG-LOOP-03-A3-2：<回溯锚点> 客观坐标闭环、推进同步、零名称说明泄露与 <回溯记忆> 隔离不变量', async t => {
  const tagKeys = Object.keys(DEFAULT_TAGS);
  assert.equal(DEFAULT_TAGS.回溯锚点, '回溯锚点');
  assert.equal(tagKeys.indexOf('回溯锚点'), tagKeys.indexOf('事件') + 1, '回溯锚点须紧随 事件 之后');
  assert.equal(tagKeys.indexOf('回溯记忆'), tagKeys.indexOf('回溯锚点') + 1, '回溯锚点须位于 回溯记忆 之前');

  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['灯塔学徒', '白棠'],
    跨周目保留字段: ['角色.<主体>.知识'],
    存档点策略: '单向不可逆前移',
  });
  const enabled = await loadRouting(root);

  // 1) 尚未设立存档点时：不输出 <回溯锚点>
  const noCpState = W(enabled.protocol, S(enabled.protocol, '071-04-01'), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {灯塔学徒: true, 秦守: true},
  }).state;
  const noCpRoute = route(enabled.router, noCpState, []);
  assert.equal(Object.hasOwn(noCpRoute.context, '回溯锚点'), false);
  assert.equal(renderContext(noCpRoute.context).includes('<回溯锚点>'), false);

  // 2) 首次死亡前（私密记忆为空）设立初始存档点：即刻输出客观 <回溯锚点>，零元数据泄露
  let s = setCheckpoint(enabled.protocol, noCpState, {
    名称: '绝密初始代号·甲',
    说明: '内部备忘：严禁向叙事侧暴露此说明',
  }).state;
  const firstRoute = route(enabled.router, s, []);
  const firstRendered = renderContext(firstRoute.context);
  assert.equal(Object.hasOwn(firstRoute.context.世界状态, '当前存档点'), false);
  assert.equal(Object.hasOwn(firstRoute.context, '回溯记忆'), false);
  assert.deepEqual(firstRoute.context.回溯锚点, {
    说明: '以下客观时间与地点仅供叙事者在触发回溯时承接回退场景；回溯发生前，包括回溯主体在内的所有角色均不知晓锚点位置或是否已前移，严禁在正文中提前提及或暗示。',
    回溯锚点时间: time('071-04-01'),
    回溯锚点地点: {地标: '灯塔', 场景: '值守室'},
  });
  assert.ok(firstRendered.includes('<回溯锚点>\n'));
  assert.ok(firstRendered.includes('回溯锚点时间: 潮历071年04月01日'));
  assert.ok(firstRendered.includes('地标: 灯塔'));
  assert.ok(firstRendered.includes('场景: 值守室'));
  assert.equal(JSON.stringify(firstRoute.context).includes('绝密初始代号·甲'), false);
  assert.equal(JSON.stringify(firstRoute.context).includes('内部备忘：严禁向叙事侧暴露此说明'), false);
  assert.equal(firstRendered.includes('绝密初始代号·甲'), false);
  assert.equal(firstRendered.includes('内部备忘：严禁向叙事侧暴露此说明'), false);

  // 3) 推进时间换场并设立新存档点：<回溯锚点> 实时更新为最新坐标，新名称/说明同样零泄露
  s = W(enabled.protocol, s, {
    当前时间: time('071-04-10'),
    当前地点: {地标: '上城', 场景: '钟楼'},
  }).state;
  s = setCheckpoint(enabled.protocol, s, {
    名称: '绝密二号锚点·乙',
    说明: '内部备忘二：不得透出',
  }).state;
  const advancedRoute = route(enabled.router, s, []);
  const advancedRendered = renderContext(advancedRoute.context);
  assert.equal(advancedRoute.context.回溯锚点.回溯锚点时间, time('071-04-10'));
  assert.deepEqual(advancedRoute.context.回溯锚点.回溯锚点地点, {地标: '上城', 场景: '钟楼'});
  assert.equal(advancedRendered.includes('绝密二号锚点·乙'), false);
  assert.equal(advancedRendered.includes('内部备忘二：不得透出'), false);
  assert.equal(advancedRendered.includes('绝密初始代号·甲'), false);

  // 4) 仅含当前时间、无当前地点时的存档点：仅输出 回溯锚点时间，省略 回溯锚点地点
  const timeOnlyCp = setCheckpoint(enabled.protocol, S(enabled.protocol, '071-04-01'), {名称: '纯时间锚点'}).state;
  const timeOnlyRoute = route(enabled.router, timeOnlyCp, []);
  assert.equal(timeOnlyRoute.context.回溯锚点.回溯锚点时间, time('071-04-01'));
  assert.equal(Object.hasOwn(timeOnlyRoute.context.回溯锚点, '回溯锚点地点'), false);
  assert.equal(renderContext(timeOnlyRoute.context).includes('纯时间锚点'), false);

  // 5) 回溯后主体在场：<回溯锚点> 位于 <回溯记忆> 之前；主体离场时 <回溯记忆> 仍严格省略
  const rbState = triggerRollback(enabled.protocol, s, {
    主体: '灯塔学徒',
    摘要: '学徒在旧栈桥前轮遭遇埋伏。',
  }).state;
  const presentRbRoute = route(enabled.router, rbState, []);
  const presentRbRendered = renderContext(presentRbRoute.context);
  assert.ok(presentRbRoute.context.回溯锚点);
  assert.ok(presentRbRoute.context.回溯记忆);
  assert.ok(presentRbRendered.indexOf('\n<回溯锚点>\n') > 0 && presentRbRendered.indexOf('\n<回溯锚点>\n') < presentRbRendered.indexOf('\n<回溯记忆>\n'));
  assert.equal(presentRbRendered.includes('绝密二号锚点·乙'), false);

  const awayState = W(enabled.protocol, rbState, {在场: {灯塔学徒: false}}).state;
  const awayRoute = route(enabled.router, awayState, []);
  const awayRendered = renderContext(awayRoute.context);
  assert.ok(awayRoute.context.回溯锚点, '主体离场不影响客观回溯锚点坐标');
  assert.equal(Object.hasOwn(awayRoute.context, '回溯记忆'), false, '有记忆主体离场时仍严格省略 <回溯记忆>');
  assert.equal(awayRendered.includes('<回溯记忆>\n'), false);
  assert.equal(awayRendered.includes('学徒在旧栈桥前轮遭遇埋伏。'), false);
});

test('YG-LOOP-03-A4：扮演模式回溯主体死亡优先触发回溯、同回合存亡=已故单命令隔离与闭环衔接', async t => {
  const root = await fixture(t);
  await writeTimeLoop(root, {
    启用: true,
    回溯主体: ['玩家'],
    跨周目保留字段: ['角色.<主体>.知识'],
    存档点策略: '单向不可逆前移',
  });
  const loaded = await loadRouting(root);
  const keeper = createBookkeeper({protocol: loaded.protocol, catalog: loaded.catalog, decl: loaded.decl});
  const quietRouter = createRouter({
    catalog: loaded.catalog, decl: loaded.decl, protocol: loaded.protocol, settings: loaded.settings,
    templates: {...templates, 变量更新规则: NARRATOR_RULES}, bookkeeping: true,
  });

  // 扮演模式：玩家扮演 灯塔学徒，回溯主体 玩家 自动展开为 灯塔学徒
  let state = W(loaded.protocol, S(loaded.protocol, '071-04-01', {
    玩家: {模式: '扮演', 扮演角色组: '灯塔学徒'},
  }), {
    当前地点: {地标: '灯塔', 场景: '值守室'},
    在场: {秦守: true},
  }).state;
  state = setCheckpoint(loaded.protocol, state, {名称: '扮演开局锚点', 说明: '绝密说明'}).state;

  // 1) bookkeeper.request() 系统提示词须明确：有效回溯主体（含玩家扮演主体）死亡优先 触发回溯 而非 存亡: 已故
  const req = keeper.request(state, {narration: '风暴击穿灯室，主角在断气前骤然坠入黑暗。'});
  const sysPrompt = req.prompts[0].content;
  assert.ok(sysPrompt.includes('有效回溯主体（含玩家扮演的回溯主体）死亡或触发回溯条件'));
  assert.ok(sysPrompt.includes('即使正文停在断气或触发瞬间'));
  assert.ok(sysPrompt.includes('一律将“时间回溯.操作”填为“触发回溯”而非在“新情况”中将该主体设为 存亡: 已故'));
  assert.match(sysPrompt, /有效回溯主体:\n\s+- 灯塔学徒/);

  // 2) 模拟推进后同回合触发回溯且模型误在 新情况 中夹带 角色.灯塔学徒.存亡 = 已故
  const advanced = applyCommands(loaded.protocol, state, [
    {写场景: {当前时间: time('071-04-15'), 当前地点: {地标: '上城', 场景: '钟楼'}}},
  ]).state;
  const ran = keeper.run(advanced, {
    时间: {方式: '写日期', 日期: time('071-04-16'), 事件ID: ''},
    地点: {地标: '上城', 场景: '钟楼'},
    在场: ['秦守'],
    发生的事件: [],
    新情况: [{
      事件ID: '钟楼遇害',
      摘要: '学徒在钟楼遭遇伏击身亡。',
      实际参与者: ['灯塔学徒'],
      结束事件串: '',
      关键词: ['伏击'],
      变化: [{路径: '角色.灯塔学徒.存亡', 操作: '设定', 值: '已故'}],
    }],
    动态伏笔: [],
    时间回溯: {
      操作: '触发回溯',
      名称: '',
      说明: '',
      摘要: '在钟楼遭遇伏击殒命，记住袭击者藏身于石阶暗处。',
      主体: '灯塔学徒',
      保留变化: [{路径: '角色.灯塔学徒.知识', 操作: '新增', 值: '袭击者藏身于石阶暗处'}],
    },
  });

  // 严格单命令隔离：仅执行 触发回溯，冲突的 存亡=已故 与失败周目场景推进全部丢弃
  assert.deepEqual(ran.失败, []);
  assert.equal(ran.commands.length, 1);
  assert.deepEqual(Object.keys(ran.commands[0]), ['触发回溯']);
  assert.equal(ran.state.世界.当前时间, time('071-04-01'));
  assert.deepEqual(ran.state.世界.当前地点, {地标: '灯塔', 场景: '值守室'});
  assert.equal(ran.state.事件.钟楼遇害, undefined);
  assert.equal(isRoleAlive(ran.state, '灯塔学徒'), true, '回溯后扮演主体必须仍存活');
  assert.equal(ran.state.角色.灯塔学徒?.存亡, undefined);
  assert.ok(loaded.protocol.createReadView(ran.state).presentIDs().includes('灯塔学徒'), '扮演主体回溯后仍在场');
  assert.ok(ran.state.角色.灯塔学徒.知识.includes('袭击者藏身于石阶暗处'));

  // 3) 回溯后经 quietRouter 路由：协议为纯正文指引、含客观 <回溯锚点> 且正确衔接 <回溯记忆>
  const routed = route(quietRouter, ran.state, []);
  const rendered = renderContext(routed.context);
  assert.equal(routed.context.协议.includes('{摘要, 主体, 保留变化}'), false);
  assert.ok(routed.context.协议.includes('无论为 NPC 还是玩家扮演'));
  assert.deepEqual(routed.context.回溯锚点.回溯锚点地点, {地标: '灯塔', 场景: '值守室'});
  assert.equal(routed.context.回溯锚点.回溯锚点时间, time('071-04-01'));
  assert.equal(routed.context.回溯记忆.累计回溯次数, 1);
  assert.equal(routed.context.回溯记忆.记忆[0].主体, '灯塔学徒');
  assert.match(routed.context.回溯记忆.记忆[0].摘要, /袭击者藏身于石阶暗处/);
  assert.equal(rendered.includes('扮演开局锚点'), false);
  assert.equal(rendered.includes('绝密说明'), false);
  assert.ok(rendered.indexOf('\n<回溯锚点>\n') > 0 && rendered.indexOf('\n<回溯锚点>\n') < rendered.indexOf('\n<回溯记忆>\n'));
});
