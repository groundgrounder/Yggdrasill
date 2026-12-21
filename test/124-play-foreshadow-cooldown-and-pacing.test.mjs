import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {runCli} from '../cli/ygg.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {FORESHADOW_DUE_WINDOW_DAYS, FORESHADOW_LIMIT} from '../core/contract.mjs';
import {
  buildPlayBookkeeperPrompt, buildPlayContext, commitPlayTurn, extractForeshadowTokens, filterPlayForeshadows,
  formatForeshadowBookkeeperRules, formatPlayPreferencesBlock, initSandboxSession, matchesForeshadowText,
  rollbackPlaySession, updateForeshadowMeta,
} from '../core/play.mjs';

const calendar = createCalendar({前缀: '纪元', 年位数: 4, 月数: 12, 每月天数: 30});
const openingDay = '纪元0001年01月01日';
const day = offset => calendar.formatDay(calendar.time(openingDay)[0] + offset);
const place = id => ({id, 类型: '建筑', 概况: '街边的建筑。'});
const spec = {标题: '晚班', 开局时间: openingDay, 初始地点: [place('旧塔'), place('驿站')],
  初始角色: [{id: '阿青', 核心身份: ['值夜人']}], 初始场景: {地标: '旧塔', 场景: '石阶'}};
const clueId = '手机连续急震';
const clue = {操作: '新增', 伏笔ID: clueId, 内容: '值夜人托人带来一部手机，约好次日核对来电。', 相关地点: ['旧塔']};
const defaultNarration = '石阶空着，雨丝扫进檐下。';
const nowIso = '2026-01-02T03:04:05.000Z';
const cool = {伏笔ID: clueId, 原因: '同场冷却中'};
const recent = {伏笔ID: clueId, 原因: '近期已提及'};

function success(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}

async function start(overrides = {}) {
  return success(await initSandboxSession({...spec, ...overrides}, {nowIso}));
}

async function turn(base, fields = {}, options = {}) {
  return success(await commitPlayTurn({...base, nowIso, input: '我沿着台阶走。', narration: defaultNarration,
    keepJson: fields, ...options}));
}

const routeTurn = (base, extra = {}) => buildPlayContext({files: base.files, state: base.state, session: base.session, ...extra});
const selected = result => result.audit.动态伏笔?.选入.map(item => item.伏笔ID) ?? [];
const assertShown = (result, id = clueId) => {
  assert.ok(selected(result).includes(id), JSON.stringify(result.audit.动态伏笔));
  assert.ok(result.context.事件.动态伏笔.some(item => item.伏笔ID === id));
};

test('主体词命中口语，泛词、角色组及其版本名称、地点名称不误触发', () => {
  const catalog = {groups: [{id: 'runner', 内容: {显示名: '阿青', 别名: ['值夜人'], 版本: [{显示名: '青娘', 别名: ['阿雀']}]}}],
    entries: {地点: [{id: '旧塔', 内容: {名称: '古石塔'}}]}};
  const id = '阿青与值夜人在旧塔·古石塔-手机连续急震';
  const tokens = extractForeshadowTokens(id, catalog);
  assert.equal(tokens[0], id);
  assert.ok(tokens.includes('手机'));
  for (const name of ['阿青', '值夜人', '旧塔', '古石塔', '石塔', '连续']) assert.ok(!tokens.includes(name), name);
  for (const [key, mention] of [[id, '我摸出手机。'], ['驿站的门钥匙线索', '去拿钥匙。'],
    ['未接来电调查', '回未接来电。'], ['USB-C2 提醒', '插上 usb。'], [id, id]]) {
    assert.equal(matchesForeshadowText(key, mention, catalog), true, key);
  }
  for (const [key, mention] of [[id, '阿青去古石塔找值夜人。'], ['runner-pc', 'space'],
    ['调查阿雀与青娘在旧塔的异响', '阿雀和青娘去了旧塔，听见异响。'], ['手机连续急震', '连续有声音。']]) {
    assert.equal(matchesForeshadowText(key, mention, catalog), false, key);
  }
  assert.equal(matchesForeshadowText('黑匣等待解封', '去黑匣旅店。', {entries: {地点: [{id: '黑匣旅店'}]}}), false);
});

test('新建伏笔同场冷却，路由审计与提示上下文可逐字节重建', async () => {
  const base = await start();
  assert.deepEqual(filterPlayForeshadows({state: base.state}), {routedState: base.state, suppressed: []});
  const added = await turn(base, {动态伏笔: [clue]});
  const before = JSON.stringify(added);
  assert.deepEqual(added.session.foreshadowMeta[clueId], {
    createdFloor: 1, lastTouchedFloor: 1, lastLocation: '旧塔', lastTime: openingDay, lastPresent: ['玩家'], ignoredStreak: 0,
  });
  const settings = {动态伏笔: {条数: 2, 字符: 700}};
  const context = await routeTurn(added, {settings});
  assert.deepEqual(context.audit.动态伏笔, {选入: [], 略过: [cool], 字符: 0, 预算: settings.动态伏笔});
  assert.doesNotMatch(context.rendered, /动态伏笔:|<动态伏笔>|手机连续急震/u);
  assert.equal(JSON.stringify(await routeTurn(added, {settings})), JSON.stringify(context));
  assert.equal(JSON.stringify(added), before);
  const filtered = filterPlayForeshadows({...added, calendar});
  assert.notEqual(filtered.routedState, added.state);
  assert.equal(filtered.routedState.世界, added.state.世界);
  assert.equal(Object.hasOwn(filtered.routedState, '动态伏笔'), false);

  const another = {...clue, 伏笔ID: '刻印铜钥匙', 内容: '铜钥匙留待日后核对。'};
  const mixed = await turn(base, {动态伏笔: [clue, another]});
  const mixedContext = await routeTurn(mixed, {input: '去拿钥匙。'});
  assert.deepEqual(selected(mixedContext), [another.伏笔ID]);
  assert.deepEqual(mixedContext.audit.动态伏笔.略过, [cool]);
});

test('3、5、8 轮冷却精确退避，正文复提与落账更新均计入，玩家回应重置', async () => {
  const currentAt = (base, offset) => ({...base, session: {...base.session, currentFloor: base.session.currentFloor + offset}});
  let base = await turn(await start(), {动态伏笔: [clue]});
  for (const [streak, cooldown] of [[0, 3], [1, 5], [2, 8], [3, 8]]) {
    const meta = base.session.foreshadowMeta[clueId];
    assert.equal(meta.ignoredStreak, streak);
    assert.deepEqual((await routeTurn(currentAt(base, cooldown - 1))).audit.动态伏笔.略过, [cool]);
    const ready = currentAt(base, cooldown);
    assertShown(await routeTurn(ready));
    base = streak === 1
      ? await turn(ready, {动态伏笔: [{操作: '更新', 伏笔ID: clueId, 内容: '次日正午核对来电。'}]})
      : await turn(ready, {}, {narration: '手机还搁在窗台上。'});
  }
  assertShown(await routeTurn(base, {input: '我摸出手机。', recentMessages: base.chatLines}));
  const response = await turn(base, {}, {input: '我拿起手机。', narration: '手机的屏幕亮了。'});
  const meta = response.session.foreshadowMeta[clueId];
  assert.equal(meta.ignoredStreak, 0);
  assert.equal(meta.lastTouchedFloor, response.session.currentFloor);
  assert.equal(meta.createdFloor, 1);
  assert.deepEqual((await turn(response)).session.foreshadowMeta, response.session.foreshadowMeta);

  const remote = await turn(await start(), {动态伏笔: [{...clue, 相关地点: ['驿站']}]});
  assertShown(await routeTurn(remote, {input: '我摸出手机。', settings: {提及窗口: 0}}));
  const unnamed = {操作: '新增', 伏笔ID: '刻印铜钥匙', 内容: '暗记尚待查明。'};
  const unlinked = await turn(await start(), {动态伏笔: [unnamed]});
  assertShown(await routeTurn(unlinked, {input: '去拿钥匙。'}), unnamed.伏笔ID);
});

test('回到关联地点、推进游戏日期与关联角色新入场可打断冷却', async () => {
  const base = await start();
  const remoteClue = {...clue, 相关地点: ['驿站']};
  const elsewhere = await turn(base, {动态伏笔: [remoteClue]});
  const moved = await turn(elsewhere, {地点: {地标: '驿站', 场景: '院内'}});
  assertShown(await routeTurn(moved, {recentMessages: ['手机搁在手边。']}));
  const created = await turn(base, {动态伏笔: [{...clue, 相关角色: ['阿青']}]});
  const laterDay = await turn(created, {时间: {方式: '写日期', 日期: day(1)}});
  assertShown(await routeTurn(laterDay));
  const arrival = await turn(created, {在场: ['阿青']});
  assertShown(await routeTurn(arrival));
  assert.deepEqual((await routeTurn({...arrival, session: created.session})).audit.动态伏笔.略过, [cool]);
  const departed = await turn(created, {地点: {地标: '驿站', 场景: '院内'}});
  assert.deepEqual((await routeTurn(departed)).audit.动态伏笔.略过, [cool]);
});

test('到期按路由共享窗口的首日与末端边界，同日记录阻止重复提醒', async () => {
  const base = await start();
  const dueDay = day(1);
  const onDeadline = {...clue, 预计时间: dueDay};
  const created = await turn(base, {动态伏笔: [onDeadline]});
  assert.deepEqual((await routeTurn(created)).audit.动态伏笔.略过, [cool]);
  const dueState = time => ({...created.state, 世界: {...created.state.世界, 当前时间: time}});
  const filterAt = time => filterPlayForeshadows({...created, state: dueState(time), calendar});
  // 二级确认复用路由常量 7 天。到期日区间右端再加 7，右端点不包含。
  assert.equal(FORESHADOW_DUE_WINDOW_DAYS, 7);
  assert.deepEqual(filterAt(day(1 + FORESHADOW_DUE_WINDOW_DAYS)).suppressed, []);
  assert.deepEqual(filterAt(day(2 + FORESHADOW_DUE_WINDOW_DAYS)).suppressed, [cool]);
  const arrived = await turn(created, {时间: {方式: '写日期', 日期: dueDay}});
  const due = await routeTurn(arrived);
  assertShown(due);
  assert.equal(due.context.事件.动态伏笔[0].状态, '已到期');
  const surfaced = await turn(arrived, {}, {narration: '窗台上的手机亮起屏幕。'});
  assert.equal(surfaced.session.foreshadowMeta[clueId].lastDueSurfacedTime, dueDay);
  assert.deepEqual((await routeTurn(surfaced)).audit.动态伏笔.略过, [cool]);
  assert.deepEqual((await routeTurn(surfaced, {recentMessages: surfaced.chatLines})).audit.动态伏笔.略过, [recent]);
  const createdWhileDue = await turn(base, {动态伏笔: [{...onDeadline, 预计时间: openingDay}]});
  assert.equal(createdWhileDue.session.foreshadowMeta[clueId].lastDueSurfacedTime, openingDay);
  assert.deepEqual((await routeTurn(createdWhileDue)).audit.动态伏笔.略过, [cool]);
});

test('旧存档与客户端省略 session 时取最近两条助手消息，跳过用户且兼容字符串', async () => {
  const added = await turn(await start(), {动态伏笔: [{...clue, 预计时间: openingDay}]});
  const withoutSession = {files: added.files, state: added.state};
  const recentMessages = [
    {is_user: false, mes: '桌边放着手机。'},
    '外面传来雨声。',
    {is_user: true, mes: '我推开窗。'},
    {is_user: true, mes: '我靠在窗框上。'},
  ];
  assert.deepEqual((await buildPlayContext({...withoutSession, recentMessages})).audit.动态伏笔.略过, [recent]);
  assertShown(await buildPlayContext({...withoutSession, recentMessages, input: '我摸出手机。'}));
  assertShown(await buildPlayContext({...withoutSession, recentMessages: [...recentMessages, '脚步踏上石阶。']}));
  const legacy = {...added, session: {currentFloor: 5}};
  assert.deepEqual((await routeTurn(legacy, {recentMessages})).audit.动态伏笔.略过, [recent]);
  assertShown(await routeTurn(legacy, {recentMessages: [{is_user: true, mes: '手机。'}]}));
});

test('提交与撤销按轮次还原快照，旧快照过滤未来新建，完结与归档移出追踪', async () => {
  const initial = await start();
  const opened = await turn(initial, {动态伏笔: [clue]});
  const rementioned = await turn(opened, {}, {narration: '桌上的手机亮着。'});
  const newClue = {...clue, 伏笔ID: '车站储物柜'};
  const expanded = await turn(rementioned, {动态伏笔: [newClue]});
  const closed = await turn(expanded, {动态伏笔: [{操作: '完结', 伏笔ID: clueId}, {操作: '完结', 伏笔ID: newClue.伏笔ID}]});
  assert.deepEqual(opened.floorRecord.foreshadowMeta, opened.session.foreshadowMeta);
  assert.equal(closed.state.动态伏笔, undefined);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(closed.session)), 'foreshadowMeta'), false);
  assert.equal(closed.floorRecord.foreshadowMeta, null);
  const floors = [initial, opened, rementioned, expanded, closed].map(item => JSON.parse(JSON.stringify(item.floorRecord)));
  const undo = success(rollbackPlaySession({...closed, floors, targetFloor: 1}));
  assert.deepEqual(undo.session.foreshadowMeta, opened.session.foreshadowMeta);
  assert.notEqual(undo.session.foreshadowMeta, floors[1].foreshadowMeta);
  const undoStart = success(rollbackPlaySession({...closed, floors, targetFloor: 0}));
  assert.equal(Object.hasOwn(undoStart.session, 'foreshadowMeta'), false);
  delete floors[2].foreshadowMeta;
  const legacyUndo = success(rollbackPlaySession({...expanded, floors, targetFloor: 2}));
  assert.deepEqual(legacyUndo.session.foreshadowMeta, rementioned.session.foreshadowMeta);

  const extraClues = Array.from({length: FORESHADOW_LIMIT}, (_, index) => ({...clue, 伏笔ID: `档案-${index}`}));
  const archiving = await turn(opened, {动态伏笔: extraClues});
  assert.match(archiving.applied.join('\n'), /自动归档伏笔/u);
  assert.equal(Object.keys(archiving.session.foreshadowMeta).length, FORESHADOW_LIMIT);
  assert.deepEqual(Object.keys(archiving.session.foreshadowMeta).sort(),
    archiving.state.动态伏笔.map(item => item.伏笔ID).sort());

  const {当前时间: oldDay} = opened.state.世界;
  const unchanged = updateForeshadowMeta({
    prevState: opened.state, nextState: opened.state, prevMeta: opened.session.foreshadowMeta, nextFloor: 2, calendar,
  });
  assert.deepEqual(unchanged, opened.session.foreshadowMeta);
  assert.equal(unchanged[clueId].lastTime, oldDay);
});

test('部分提交只根据实际写入的记账操作更新追踪', async () => {
  const created = await turn(await start(), {动态伏笔: [clue]});
  const invalid = {操作: '更新', 伏笔ID: clueId, 预计时间: '日期不合法'};
  const failed = await commitPlayTurn({...created, narration: defaultNarration, keepJson: {动态伏笔: [invalid]}});
  assert.equal(failed.ok, false);
  const partial = await turn(created, {动态伏笔: [invalid]}, {allowPartial: true});
  assert.ok(partial.warnings.length);
  assert.deepEqual(partial.session.foreshadowMeta, created.session.foreshadowMeta);
});

test('真实 CLI 保存、生成上下文与撤销使用持久化伏笔元数据', async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-play-pacing-'));
  t.after(() => fs.rm(cwd, {recursive: true, force: true}));
  await fs.writeFile(path.join(cwd, 'spec.json'), JSON.stringify(spec));
  await fs.writeFile(path.join(cwd, 'narration.txt'), defaultNarration);
  await fs.writeFile(path.join(cwd, 'keep.json'), JSON.stringify({动态伏笔: [clue]}));
  async function cli(...args) {
    let stdout = '', stderr = '';
    const exitCode = await runCli(['play', ...args], {cwd, fs, path,
      stdout: {write: chunk => { stdout += chunk; }}, stderr: {write: chunk => { stderr += chunk; }}});
    assert.equal(exitCode, 0, stderr);
    return JSON.parse(stdout);
  }
  await cli('sandbox-init', 'pacing', '--spec', 'spec.json');
  const commit = () => cli('commit', 'pacing', '--narration-file', 'narration.txt', '--keep-file', 'keep.json');
  await commit();
  const context = await cli('context', 'pacing', '--json');
  assert.deepEqual(context.audit.动态伏笔.略过, [cool]);
  assert.match(context.rendered, /动态伏笔是按需取用的背景备忘/u);
  const awake = await cli('context', 'pacing', '--input', '我摸出手机。', '--json');
  assert.match(awake.rendered, /手机连续急震/u);
  await fs.writeFile(path.join(cwd, 'keep.json'), JSON.stringify({动态伏笔: [{操作: '完结', 伏笔ID: clueId}]}));
  await commit();
  assert.equal((await cli('context', 'pacing', '--json')).audit.动态伏笔, undefined);
  await cli('undo', 'pacing', '--to', '1');
  assert.deepEqual((await cli('context', 'pacing', '--json')).audit.动态伏笔.略过, [cool]);
});

test('记账纪律在普通和扩展模式及旁白开关的全部组合中生效', async () => {
  const base = await start();
  const rules = formatForeshadowBookkeeperRules();
  assert.match(rules, /^## 动态伏笔建档与更新纪律/u);
  assert.match(rules, /只建跨场景或跨日.*手机刚震两下、灯闪、警笛、神色和眼前动作留近轮/u);
  assert.match(rules, /顺带提及.*无新线索、新期限或性质转折，不更新/u);
  assert.match(rules, /落地、揭晓或因选择、离场失效，及时完结/u);
  for (const living of [false, true]) {
    for (const enabled of [false, true]) {
      const prompt = await buildPlayBookkeeperPrompt({...base, narration: defaultNarration, living,
        preferences: {narratorPersona: {enabled}}});
      assert.ok(prompt.system.endsWith(rules));
      assert.equal(prompt.system.includes('## 旁白角色隔离'), enabled);
    }
  }
});

test('行动选项三态及旁白开关的全部组合均要求人物自主与镜头收束', async () => {
  const base = await start();
  for (const turnOptions of [false, true]) {
    for (const turnOptionsMode of ['text', 'native']) {
      for (const enabled of [false, true]) {
        const preferences = {turnOptions, turnOptionsMode, narratorPersona: {enabled}};
        const block = formatPlayPreferencesBlock(preferences);
        assert.match(block, /## 扮演叙事与本局偏好/u);
        assert.match(block, /人物自主，不做主持人.*当下欲求、对玩家的实时判断、当下身心状态.*不替玩家汇总全场线索.*A 还是 B.*自身有限视角/u);
        assert.match(block, /背景分工与伏笔克制.*必知的背景与常识由旁白.*未揭示伏笔.*留白.*保持静置/u);
        assert.match(block, /镜头切口收束.*现场动作、环境声响、人物神态停顿.*NPC 对白与旁白.*不以.*式提问收尾.*不以.*众人静静等着.*集体定格收尾/u);
        assert.equal(block.includes('收束克制：旁白角色只做播报与点评，收束于陈述或现场画面，不在句末向玩家抛'), enabled);
        if (!turnOptions) assert.match(block, /已关闭（输出纯净正文后直接结束本轮，正文、NPC 与旁白均不以提问或列选项代偿）/u);
        if (turnOptions) assert.ok(block.includes(turnOptionsMode === 'text' ? '文字形式' : '宿主原生提问控件'));
        const context = await routeTurn(base, {preferences});
        assert.ok(context.rendered.includes(block));
        assert.match(context.rendered, /动态伏笔是按需取用的背景备忘.*玩家专注当下互动时，让伏笔保持静置/u);
        assert.doesNotMatch(context.rendered, /动态伏笔顺着现场线索推进/u);
      }
    }
  }
});
