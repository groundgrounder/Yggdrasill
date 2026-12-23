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
  rollbackPlaySession, sanitizeDynamicEventKeywords, sanitizeRoutedDynamicEvents, updateForeshadowMeta,
} from '../core/play.mjs';
import {isLocationInClueScope} from '../core/play/foreshadow.mjs';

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
const dormant = {伏笔ID: clueId, 原因: '长期忽略休眠'};
const away = {伏笔ID: clueId, 原因: '远离事发地'};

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

test('3、5、8 轮冷却精确退避，正文复提与落账更新均计入，3 次忽略后深度休眠，玩家回应重置', async () => {
  const currentAt = (base, offset) => ({...base, session: {...base.session, currentFloor: base.session.currentFloor + offset}});
  let base = await turn(await start(), {动态伏笔: [clue]});
  for (const [streak, cooldown] of [[0, 3], [1, 5], [2, 8]]) {
    const meta = base.session.foreshadowMeta[clueId];
    assert.equal(meta.ignoredStreak, streak);
    assert.deepEqual((await routeTurn(currentAt(base, cooldown - 1))).audit.动态伏笔.略过, [cool]);
    const ready = currentAt(base, cooldown);
    assertShown(await routeTurn(ready));
    base = streak === 1
      ? await turn(ready, {动态伏笔: [{操作: '更新', 伏笔ID: clueId, 内容: '次日正午核对来电。'}]})
      : await turn(ready, {}, {narration: '手机还搁在窗台上。'});
  }
  assert.equal(base.session.foreshadowMeta[clueId].ignoredStreak, 3);
  assert.deepEqual((await routeTurn(currentAt(base, 7))).audit.动态伏笔.略过, [dormant]);
  assert.deepEqual((await routeTurn(currentAt(base, 8))).audit.动态伏笔.略过, [dormant]);
  assert.deepEqual((await routeTurn(currentAt(base, 10))).audit.动态伏笔.略过, [dormant]);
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
  assert.deepEqual((await routeTurn(departed)).audit.动态伏笔.略过, [away]);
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
  assert.match(rules, /落地、揭晓或因选择、离场失效，及时完结.*新线取代旧传闻时同步完结旧项/u);
  assert.match(rules, /伏笔ID用2–6字核心物象短名.*内容限1–2句不抄正文.*相关角色只填核心涉事方，不挂全程同行队友/u);
  assert.match(rules, /连续日常温存不逐轮拆建空壳事件.*关键词只填专属物象\/专名，禁填角色名或主角名、装备名及技能名.*同步写变化（玩家可用角色\.玩家\.\*）/u);
  assert.match(rules, /换新线勿借用旧伏笔ID/u);
  assert.match(rules, /摘要限80–120字精炼事实/u);
  assert.match(rules, /伤愈、伤势推进或换装先移除旧体貌变化再新增.*知识限单句核心事实，不抄战报/u);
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

test('动态事件关键词写时清洗与读时急救防止常驻角色名劫持已确认经历', async () => {
  const sampleCatalog = {
    groups: [
      {id: 'Rain', 内容: {显示名: '时雨', 别名: ['小雨'], 版本: [{显示名: '雨小姐', 别名: ['白衣剑士']}]}},
    ],
  };
  const sampleState = {开局: {玩家: {模式: '自建', 档案: {姓名: '林墨'}}}};
  assert.deepEqual(
    sanitizeDynamicEventKeywords(
      ['时雨', '小雨', 'rain', '雨小姐', '白衣剑士', '玩家', '林墨', ' 时雨佩刀 ', '城北墓地', '黑甲骑士', '城北墓地', '  '],
      sampleCatalog,
      sampleState,
    ),
    ['时雨佩刀', '城北墓地', '黑甲骑士'],
  );
  assert.equal(sanitizeDynamicEventKeywords('非法类型', sampleCatalog, sampleState), '非法类型');

  const roleplayState = {开局: {玩家: {模式: '扮演', 扮演角色组: '林砚'}}};
  assert.deepEqual(sanitizeDynamicEventKeywords(['林砚', '青铜古镜'], {groups: []}, roleplayState), ['青铜古镜']);

  // 纯只读浅拷贝：无命中时原样返回同一引用，命中时只拷贝顶层、事件表与受影响动态事件，预设事件不变
  const presetCatalog = {groups: sampleCatalog.groups, events: [{id: '预设会面'}]};
  const cleanState = {
    ...sampleState,
    事件: {
      预设会面: {状态: 1, 关键词: ['时雨']},
      干净事件: {状态: 1, 关键词: ['城北墓地']},
    },
  };
  assert.equal(sanitizeRoutedDynamicEvents(cleanState, presetCatalog), cleanState);
  const dirtyState = {
    ...sampleState,
    事件: {
      预设会面: {状态: 1, 关键词: ['时雨']},
      干净事件: {状态: 1, 关键词: ['城北墓地']},
      旧客房事件: {状态: 1, 关键词: ['时雨', '客房茶杯']},
      纯角色名事件: {状态: 1, 关键词: ['小雨', '林墨']},
    },
  };
  const dirtySnapshot = JSON.stringify(dirtyState);
  const sanitized = sanitizeRoutedDynamicEvents(dirtyState, presetCatalog);
  assert.notEqual(sanitized, dirtyState);
  assert.notEqual(sanitized.事件, dirtyState.事件);
  assert.equal(sanitized.事件.预设会面, dirtyState.事件.预设会面);
  assert.equal(sanitized.事件.干净事件, dirtyState.事件.干净事件);
  assert.deepEqual(sanitized.事件.旧客房事件.关键词, ['客房茶杯']);
  assert.equal(Object.hasOwn(sanitized.事件.纯角色名事件, '关键词'), false);
  assert.equal(JSON.stringify(dirtyState), dirtySnapshot);

  // 写时清洗 + 28 轮复盘复刻：6 条旧事件带 关键词: ['时雨'] 不再挤掉 4 条近期主线事件
  const pacingBase = success(await initSandboxSession({
    标题: '王国行纪',
    开局时间: openingDay,
    玩家: {模式: '自建', 档案: {姓名: '林墨'}},
    初始地点: [
      {id: '银月橡叶旅店', 类型: '建筑', 概况: '王都旅店。'},
      {id: '城北墓地', 类型: '场所', 概况: '城外荒凉墓园。'},
    ],
    初始角色: [{id: '时雨', 显示名: '时雨', 别名: ['小雨']}],
    初始场景: {地标: '城北墓地', 场景: '墓园入口', 在场: ['时雨']},
  }, {nowIso}));

  const written = success(await commitPlayTurn({
    ...pacingBase,
    nowIso,
    input: '我收起地图。',
    narration: '时雨将佩刀横在膝头，替我守着夜色。',
    keepJson: {
      新情况: [{
        事件ID: '夜谈守望',
        摘要: '两人确认城北异常。',
        实际参与者: ['时雨'],
        关键词: ['时雨', '小雨', '林墨', '玩家', '时雨佩刀', '城北墓地', '城北墓地'],
      }],
      世界扩展: {新增角色: [{id: '老守墓', 显示名: '老守'}]},
    },
  }));
  assert.deepEqual(written.state.事件.夜谈守望.关键词, ['时雨佩刀', '城北墓地']);

  const withNewRoleKw = success(await commitPlayTurn({
    ...written,
    nowIso,
    input: '老守带路。',
    narration: '老守举起铁灯走向石碑。',
    keepJson: {
      新情况: [{
        事件ID: '灯照石碑',
        摘要: '老守指出残碑刻痕。',
        实际参与者: ['老守墓'],
        关键词: ['老守', '残碑刻痕'],
      }, {
        事件ID: '纯角色关键词',
        摘要: '测试全角色名关键词被彻底剔除且不触发协议校验错误。',
        实际参与者: ['时雨'],
        关键词: ['时雨', '小雨'],
      }],
    },
  }));
  assert.deepEqual(withNewRoleKw.state.事件.灯照石碑.关键词, ['残碑刻痕']);
  assert.equal(Object.hasOwn(withNewRoleKw.state.事件.纯角色关键词, '关键词'), false);

  const legacyEvents = {};
  for (let i = 1; i <= 6; i++) {
    legacyEvents[`旧客房琐事-${i}`] = {
      状态: 1,
      分支: '完成',
      实际时间: day(i),
      地点: '银月橡叶旅店',
      摘要: `第 ${i} 日在旅店闲谈。`,
      实际参与者: ['时雨'],
      关键词: i === 1 ? ['时雨'] : ['时雨', '客房茶杯'],
    };
  }
  const recentIds = [];
  for (let i = 1; i <= 4; i++) {
    const id = `主线调查-${i}`;
    recentIds.push(id);
    legacyEvents[id] = {
      状态: 1,
      分支: '完成',
      实际时间: day(20 + i),
      地点: '城北墓地',
      摘要: `城北墓地主线推进第 ${i} 步。`,
      实际参与者: ['时雨'],
      关键词: [`刻痕${i}`],
    };
  }
  const legacyState = {
    ...pacingBase.state,
    世界: {...pacingBase.state.世界, 当前时间: day(25)},
    事件: legacyEvents,
  };
  const legacySnapshot = JSON.stringify(legacyState);
  const ctx = await buildPlayContext({
    files: pacingBase.files,
    state: legacyState,
    session: pacingBase.session,
    input: '时雨，我们仔细看看这片墓地。',
  });
  const chosen = ctx.audit.经历.选入;
  assert.ok(!chosen.some(item => item.事件ID.startsWith('旧客房琐事-') && item.理由 === '点名'), JSON.stringify(chosen));
  const selectedIds = new Set(chosen.map(item => item.事件ID));
  for (const id of recentIds) assert.ok(selectedIds.has(id), `近期主线未入选：${id}；实际：${JSON.stringify(chosen)}`);
  assert.equal(JSON.stringify(legacyState), legacySnapshot);
});

test('伏笔跨城异地静默、全局伏笔不受限与忽略 3 次深度休眠唤醒矩阵', async () => {
  const regionSpec = {
    标题: '王国行纪',
    开局时间: openingDay,
    初始地点: [
      {id: '里·耶斯提杰王国', 类型: '区域', 概况: '广阔王国。'},
      {id: '王都', 上级: '里·耶斯提杰王国', 类型: '城镇', 概况: '王国首都。'},
      {id: '银月橡叶旅店', 上级: '王都', 类型: '建筑', 概况: '王都旅店。'},
      {id: '耶·兰提尔', 上级: '里·耶斯提杰王国', 类型: '城镇', 概况: '边境要塞都市。'},
      {id: '城北墓地', 上级: '耶·兰提尔', 类型: '场所', 概况: '城北旧墓园。'},
    ],
    初始角色: [{id: '时雨', 显示名: '时雨'}],
    初始场景: {地标: '王都', 场景: '城门', 在场: ['时雨']},
  };
  const hierarchyCatalog = {
    entries: {
      地点: [
        {id: '里·耶斯提杰王国'},
        {id: '王都', 上级: '里·耶斯提杰王国'},
        {id: '银月橡叶旅店', 上级: '王都'},
        {id: '耶·兰提尔', 上级: '里·耶斯提杰王国'},
        {id: '城北墓地', 上级: '耶·兰提尔'},
      ],
    },
  };
  assert.equal(isLocationInClueScope({相关地点: ['王都', '银月橡叶旅店']}, '城北墓地', hierarchyCatalog), false);
  assert.equal(isLocationInClueScope({相关地点: ['王都']}, '银月橡叶旅店', hierarchyCatalog), true);
  assert.equal(isLocationInClueScope({相关地点: ['银月橡叶旅店']}, '王都', hierarchyCatalog), false);
  assert.equal(isLocationInClueScope({相关地点: ['里·耶斯提杰王国']}, '城北墓地', hierarchyCatalog), true);
  assert.equal(isLocationInClueScope({相关地点: []}, '城北墓地', hierarchyCatalog), false);

  const base = success(await initSandboxSession(regionSpec, {nowIso}));
  const kingdomClue = {操作: '新增', 伏笔ID: '王都密信', 内容: '旅店掌柜提起城门密信。', 相关地点: ['王都', '银月橡叶旅店'], 相关角色: ['时雨']};
  const globalClue = {操作: '新增', 伏笔ID: '时雨旧愿', 内容: '时雨仍惦记失踪师父的下落。', 相关角色: ['时雨']};
  const dueDay = day(20);
  const localDormantClue = {操作: '新增', 伏笔ID: '墓碑刻字', 内容: '残碑背面留着暗记。', 相关地点: ['城北墓地'], 相关角色: ['时雨'], 预计时间: dueDay};

  const t1 = await turn(base, {动态伏笔: [kingdomClue, globalClue]});
  // 同行队友时雨在场 + 离开王都抵达城北墓地 + 跨日推进 10 轮 + 近期助手曾提及 -> 仍被 远离事发地 抑制
  const arrivedGraveyard = await turn(t1, {地点: {地标: '城北墓地', 场景: '入口'}, 时间: {方式: '写日期', 日期: day(2)}, 在场: ['时雨']});
  const farLater = {...arrivedGraveyard, session: {...arrivedGraveyard.session, currentFloor: arrivedGraveyard.session.currentFloor + 10}};
  const farCtx = await routeTurn(farLater, {recentMessages: ['夜风里仿佛又提起王都密信。']});
  assert.deepEqual(farCtx.audit.动态伏笔.略过.filter(item => item.伏笔ID === '王都密信'), [{伏笔ID: '王都密信', 原因: '远离事发地'}]);
  assertShown(farCtx, '时雨旧愿');

  // 无 session 旧存档在城北墓地且近两轮未提 -> 同样按 远离事发地 抑制
  const legacyNoSession = await buildPlayContext({files: arrivedGraveyard.files, state: arrivedGraveyard.state});
  assert.deepEqual(legacyNoSession.audit.动态伏笔.略过.filter(item => item.伏笔ID === '王都密信'), [{伏笔ID: '王都密信', 原因: '远离事发地'}]);

  // 显式点名或回到王都 / 银月橡叶旅店均立刻唤醒
  assertShown(await routeTurn(farLater, {input: '我想核对那封密信。'}), '王都密信');
  const backToInn = await turn(farLater, {地点: {地标: '银月橡叶旅店', 场景: '大堂'}, 在场: ['时雨']});
  assertShown(await routeTurn(backToInn), '王都密信');

  // 深度休眠（ignoredStreak >= 3）：过 10 轮、跨日、同伴新入场仍不自动弹出
  const withDormant = await turn(arrivedGraveyard, {动态伏笔: [localDormantClue]});
  const sleeping = {
    ...withDormant,
    state: {...withDormant.state, 世界: {...withDormant.state.世界, 当前时间: day(4)}},
    session: {
      ...withDormant.session,
      currentFloor: withDormant.session.currentFloor + 10,
      foreshadowMeta: {
        ...withDormant.session.foreshadowMeta,
        墓碑刻字: {
          ...withDormant.session.foreshadowMeta.墓碑刻字,
          ignoredStreak: 3,
          lastLocation: '城北墓地',
          lastPresent: [],
        },
      },
    },
  };
  const beforeSleep = JSON.stringify(sleeping);
  const sleepCtx = await routeTurn(sleeping);
  assert.deepEqual(sleepCtx.audit.动态伏笔.略过.filter(item => item.伏笔ID === '墓碑刻字'), [{伏笔ID: '墓碑刻字', 原因: '长期忽略休眠'}]);
  assert.equal(JSON.stringify(await routeTurn(sleeping)), JSON.stringify(sleepCtx));
  assert.equal(JSON.stringify(sleeping), beforeSleep);

  // 强信号 1：玩家显式点名唤醒
  assertShown(await routeTurn(sleeping, {input: '蹲下来细看墓碑刻字。'}), '墓碑刻字');

  // 强信号 2：地点切换回关联地点（meta.lastLocation !== 当前地点 且在事发域内）唤醒
  const returnedSleeping = {
    ...sleeping,
    session: {
      ...sleeping.session,
      foreshadowMeta: {
        ...sleeping.session.foreshadowMeta,
        墓碑刻字: {...sleeping.session.foreshadowMeta.墓碑刻字, lastLocation: '王都'},
      },
    },
  };
  assertShown(await routeTurn(returnedSleeping), '墓碑刻字');

  // 强信号 3：新进入预计时间到期窗口唤醒；同日已提醒后回归休眠
  const dueSleeping = {...sleeping, state: {...sleeping.state, 世界: {...sleeping.state.世界, 当前时间: dueDay}}};
  const dueCtx = await routeTurn(dueSleeping);
  assertShown(dueCtx, '墓碑刻字');
  assert.equal(dueCtx.context.事件.动态伏笔.find(item => item.伏笔ID === '墓碑刻字')?.状态, '已到期');
  const dueAlreadyShown = {
    ...dueSleeping,
    session: {
      ...dueSleeping.session,
      foreshadowMeta: {
        ...dueSleeping.session.foreshadowMeta,
        墓碑刻字: {...dueSleeping.session.foreshadowMeta.墓碑刻字, lastDueSurfacedTime: dueDay},
      },
    },
  };
  assert.deepEqual((await routeTurn(dueAlreadyShown)).audit.动态伏笔.略过.filter(item => item.伏笔ID === '墓碑刻字'),
    [{伏笔ID: '墓碑刻字', 原因: '长期忽略休眠'}]);
});

test('CLI stage 省略或空白输入返回 warnings 且退出码为 0，传非空输入不含 warnings', async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-play-stage-warn-'));
  t.after(() => fs.rm(cwd, {recursive: true, force: true}));
  await fs.writeFile(path.join(cwd, 'spec.json'), JSON.stringify(spec));
  await fs.writeFile(path.join(cwd, 'narration.txt'), defaultNarration);
  await fs.writeFile(path.join(cwd, 'input.txt'), '我推开旧塔木门。');
  const expectedWarning = '未传入 --input 或 --input-file：本轮玩家输入不会写入 chat.jsonl 且可能影响伏笔唤醒；若本轮有玩家发言请用 --force 补传';

  async function cli(...args) {
    let stdout = '', stderr = '';
    const exitCode = await runCli(['play', ...args], {
      cwd, fs, path,
      stdout: {write: chunk => { stdout += chunk; }},
      stderr: {write: chunk => { stderr += chunk; }},
    });
    assert.equal(exitCode, 0, stderr);
    return JSON.parse(stdout);
  }

  await cli('sandbox-init', 'warn-test', '--spec', 'spec.json');
  const missing = await cli('stage', 'warn-test', '--narration-file', 'narration.txt');
  assert.equal(missing.ok, true);
  assert.deepEqual(missing.warnings, [expectedWarning]);

  const whitespace = await cli('stage', 'warn-test', '--narration-file', 'narration.txt', '--input', '   ', '--force');
  assert.equal(whitespace.ok, true);
  assert.deepEqual(whitespace.warnings, [expectedWarning]);

  const withInput = await cli('stage', 'warn-test', '--narration-file', 'narration.txt', '--input', '我推开木门。', '--force');
  assert.equal(withInput.ok, true);
  assert.equal(Object.hasOwn(withInput, 'warnings'), false);

  const withInputFile = await cli('stage', 'warn-test', '--narration-file', 'narration.txt', '--input-file', 'input.txt', '--force');
  assert.equal(withInputFile.ok, true);
  assert.equal(Object.hasOwn(withInputFile, 'warnings'), false);
});

test('长 ID 伏笔收敛切词且异地正文偶合不污染 foreshadowMeta', async () => {
  const catalog = {
    groups: [{id: '时雨', 内容: {显示名: '时雨'}}],
    entries: {地点: [{id: '山镇'}, {id: '西北废矿坑'}]},
  };
  const riderTokens = extractForeshadowTokens('山镇陌生重甲骑兵', catalog);
  assert.equal(riderTokens[0], '山镇陌生重甲骑兵');
  for (const noisy of ['陌生', '重甲', '骑兵', '镇陌', '生重', '甲骑']) {
    assert.ok(!riderTokens.includes(noisy), `不应包含泛 2 字碎片：${noisy}；实际：${JSON.stringify(riderTokens)}`);
  }
  assert.equal(matchesForeshadowText('山镇陌生重甲骑兵', '矿坑里有个陌生人穿着重甲。', catalog), false);

  const longCleanTokens = extractForeshadowTokens('王国边境铁门封印', {});
  assert.equal(longCleanTokens[0], '王国边境铁门封印');
  assert.ok(longCleanTokens.slice(1).every(token => [...token].length >= 3 && [...token].length <= 4),
    JSON.stringify(longCleanTokens));

  const mineSpec = {
    标题: '矿坑夜行',
    开局时间: openingDay,
    初始地点: [place('旧塔'), place('西北废矿坑')],
    初始角色: [{id: '阿青'}],
    初始场景: {地标: '旧塔', 场景: '石阶'},
  };
  const base = success(await initSandboxSession(mineSpec, {nowIso}));
  const opened = await turn(base, {动态伏笔: [{操作: '新增', 伏笔ID: '墓碑刻字', 内容: '旧塔后院残碑背刻暗记。', 相关地点: ['旧塔']}]});
  const movedAway = await turn(opened, {地点: {地标: '西北废矿坑', 场景: '坑道'}});
  const initialMeta = structuredClone(movedAway.session.foreshadowMeta.墓碑刻字);
  const offLocationTurn = await turn(movedAway, {}, {
    input: '我挥剑抵挡。',
    narration: '矿壁石缝里露出几道模糊的墓碑刻字。',
  });
  assert.deepEqual(offLocationTurn.session.foreshadowMeta.墓碑刻字, initialMeta);
  assert.equal(offLocationTurn.session.foreshadowMeta.墓碑刻字.ignoredStreak, 0);

  // 显式更新在异地仍正常记入退避
  const updatedAway = await turn(offLocationTurn, {动态伏笔: [{操作: '更新', 伏笔ID: '墓碑刻字', 内容: '传闻刻字指向古墓。'}]});
  assert.equal(updatedAway.session.foreshadowMeta.墓碑刻字.ignoredStreak, 1);
  assert.equal(updatedAway.session.foreshadowMeta.墓碑刻字.lastLocation, '西北废矿坑');
});

test('装备与技能名清洗并限制旧事件仅凭助手正文点名挤占已确认经历', async () => {
  const catalog = {
    groups: [{id: '时雨', 内容: {显示名: '时雨'}}],
    entries: {
      装备: [{id: 'equip-jk', 内容: {名称: '霁空'}}],
    },
  };
  const state = {
    开局: {
      玩家: {
        模式: '自建',
        档案: {姓名: '林墨'},
        自定义装备: [{名称: '玄铁断剑', 说明: '旧剑', 状态: '完好', 位置: '随身'}],
        自定义技能: [{名称: '暗影斩击', 说明: '突刺'}],
      },
    },
  };
  assert.deepEqual(
    sanitizeDynamicEventKeywords(
      ['霁空', 'EQUIP-JK', '玄铁断剑', '暗影斩击', '时雨', '林墨', '暗影', '七号木牌', '七号木牌', ''],
      catalog,
      state,
    ),
    ['暗影', '七号木牌'],
  );

  // 复现 59 轮场景：旧事件含装备/技能词与泛词「暗影」命中前序助手正文，默认 6 槽保护最新主线
  const replayBase = success(await initSandboxSession({
    标题: '王国行纪',
    开局时间: openingDay,
    玩家: state.开局.玩家,
    初始地点: [place('银月橡叶旅店'), place('西北废矿坑')],
    初始装备: [{id: '霁空', 类型: '武器', 说明: '长剑。'}],
    初始角色: [{id: '时雨', 显示名: '时雨'}],
    初始场景: {地标: '西北废矿坑', 场景: '坑口', 在场: ['时雨']},
  }, {nowIso}));

  const events = {};
  for (let i = 1; i <= 5; i++) {
    events[`旧暗影伏击-${i}`] = {
      状态: 1,
      分支: '完成',
      实际时间: day(i),
      地点: '银月橡叶旅店',
      摘要: `第 ${i} 次暗影接触。`,
      实际参与者: ['时雨'],
      关键词: ['霁空', '玄铁断剑', '暗影斩击', '暗影'],
    };
  }
  const mainIds = [];
  for (let i = 1; i <= 4; i++) {
    const id = `矿坑主线-${i}`;
    mainIds.push(id);
    events[id] = {
      状态: 1,
      分支: '完成',
      实际时间: day(50 + i),
      地点: '西北废矿坑',
      摘要: `矿坑主线第 ${i} 阶段进展。`,
      实际参与者: ['时雨'],
      关键词: [`封石${i}`],
    };
  }
  const replayState = {
    ...replayBase.state,
    世界: {...replayBase.state.世界, 当前时间: day(59)},
    事件: events,
  };
  const replaySnapshot = JSON.stringify(replayState);
  const recentMessages = [
    {is_user: false, mes: '刚才那一瞬暗影掠过岩壁，霁空剑身微震，暗影斩击落空。'},
  ];

  const ctx = await buildPlayContext({
    files: replayBase.files,
    state: replayState,
    session: replayBase.session,
    recentMessages,
    input: '我们继续检查坑道深处。',
  });
  const chosen = ctx.audit.经历.选入;
  const oldMentioned = chosen.filter(item => item.事件ID.startsWith('旧暗影伏击-') && item.理由 === '点名');
  assert.deepEqual(oldMentioned.map(item => item.事件ID), ['旧暗影伏击-5']);
  const chosenIds = new Set(chosen.map(item => item.事件ID));
  for (const id of mainIds) assert.ok(chosenIds.has(id), `近期主线被挤出：${id}；实际：${JSON.stringify(chosen)}`);
  assert.equal(JSON.stringify(replayState), replaySnapshot);

  // 直接校验 sanitizeRoutedDynamicEvents 的纯只读语义与 historyLimit=4 配额为 0
  const direct = sanitizeRoutedDynamicEvents(replayState, {entries: {装备: [{id: '霁空'}]}}, {
    messages: ['暗影掠过。'],
    input: '继续前进。',
    historyLimit: 4,
    mentionWindow: 2,
    calendar,
  });
  for (let i = 1; i <= 5; i++) {
    assert.equal(Object.hasOwn(direct.事件[`旧暗影伏击-${i}`], '关键词'), false);
  }
  assert.equal(JSON.stringify(replayState), replaySnapshot);

  // 玩家显式提及旧事件仍立刻入选
  const explicitCtx = await buildPlayContext({
    files: replayBase.files,
    state: replayState,
    session: replayBase.session,
    recentMessages,
    input: '我想起旧暗影伏击-1的细节。',
  });
  assert.ok(explicitCtx.audit.经历.选入.some(item => item.事件ID === '旧暗影伏击-1' && item.理由 === '点名'));
});

test('自建玩家记账 promptGuide 含 角色.玩家.<字段> 指引而扮演模式不包含', async () => {
  const selfBuilt = success(await initSandboxSession({
    ...spec,
    玩家: {模式: '自建', 档案: {姓名: '林墨'}},
  }, {nowIso}));
  const roleplay = success(await initSandboxSession({
    ...spec,
    玩家: {模式: '扮演', 扮演角色组: '阿青'},
  }, {nowIso}));
  const selfPrompt = await buildPlayBookkeeperPrompt({...selfBuilt, narration: defaultNarration, living: true});
  const rolePrompt = await buildPlayBookkeeperPrompt({...roleplay, narration: defaultNarration, living: true});
  assert.match(selfPrompt.promptGuide, /角色\.玩家\.<字段>/u);
  assert.doesNotMatch(rolePrompt.promptGuide, /角色\.玩家\./u);
});
