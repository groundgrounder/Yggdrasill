import {FORESHADOW_DUE_WINDOW_DAYS} from '../contract.mjs';
import {playerID} from '../protocol.mjs';
import {isRoleAlive} from '../protocol/history.mjs';
import {has, list, pairs} from '../utils.mjs';

const COOLDOWN_TURNS = [3, 5, 8];
const STOP_WORDS = /连续|突然|再次|继续|尚未|已经|门外|室内|附近|问题|事情|情况|隐患|异响|动静|线索|提醒|声音|方向|时候/gu;
const CONNECTORS = /[与及的在里中外前后上下内]/gu;
const WORDS = /\p{Script=Han}+|[a-z0-9]+/gu;
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

function knownNames(catalog) {
  const names = new Set();
  function add(...values) {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) names.add(value.trim().toLowerCase());
    }
  }
  for (const {id, 内容: group} of list(catalog?.groups)) {
    add(id, group?.显示名, ...list(group?.别名));
    for (const version of list(group?.版本)) add(version.显示名, ...list(version.别名));
  }
  for (const {id, 内容: place} of list(catalog?.entries?.地点)) add(id, place?.名称);
  return [...names].sort((a, b) => b.length - a.length);
}

function textPattern(token) {
  const start = /^[a-z0-9]/u.test(token) ? '(?<![a-z0-9])' : '';
  const end = /[a-z0-9]$/u.test(token) ? '(?![a-z0-9])' : '';
  return start + escapePattern(token) + end;
}

function withoutNames(catalog) {
  const names = knownNames(catalog);
  const pattern = names.length ? new RegExp(names.map(textPattern).join('|'), 'gu') : null;
  return text => pattern ? text.replace(pattern, ' ') : text;
}

function extractTokens(clueId, stripNames) {
  const tokens = new Set([clueId]);
  const words = stripNames(clueId.toLowerCase()).replace(STOP_WORDS, ' ').replace(CONNECTORS, ' ').match(WORDS) ?? [];
  for (const word of words) {
    if (/^[a-z0-9]/u.test(word)) {
      if (word.length >= 2 && word.length <= 4) tokens.add(word);
      continue;
    }
    // 连写的汉字短语也可按主体唤醒，例如从「调查未接来电」提取「来电」。
    const chars = [...word];
    for (let size = Math.min(4, chars.length); size >= 2; size--) {
      for (let start = 0; start + size <= chars.length; start++) {
        tokens.add(chars.slice(start, start + size).join(''));
      }
    }
  }
  return [...tokens];
}

export function extractForeshadowTokens(clueId, catalog) {
  return extractTokens(clueId, withoutNames(catalog));
}

function foreshadowMatcher(clueId, stripNames) {
  const [fullId, ...tokens] = extractTokens(clueId, stripNames);
  const fullPattern = new RegExp(textPattern(fullId.toLowerCase()), 'u');
  const partialPattern = tokens.length ? new RegExp(tokens.map(textPattern).join('|'), 'u') : null;
  return text => {
    if (typeof text !== 'string' || !text) return false;
    const lower = text.toLowerCase();
    return fullPattern.test(lower) || Boolean(partialPattern?.test(stripNames(lower)));
  };
}

export function matchesForeshadowText(clueId, text, catalog) {
  return foreshadowMatcher(clueId, withoutNames(catalog))(text);
}

function sceneOf(state) {
  const lastLocation = state.世界?.当前地点?.地标 ?? '';
  const lastTime = state.世界?.当前时间 ?? '';
  const lastPresent = new Set(pairs(state.角色).filter(([id, role]) => role?.在场 === true && isRoleAlive(state, id))
    .map(([id]) => id));
  const self = playerID(state);
  if (lastLocation && self && isRoleAlive(state, self)) lastPresent.add(self);
  return {lastLocation, lastTime, lastPresent: [...lastPresent]};
}

function isDue(clue, nowStart, calendar) {
  const due = clue.预计时间 ? calendar?.time(clue.预计时间) : null;
  return Boolean(due && nowStart != null && nowStart >= due[0] && nowStart < due[1] + FORESHADOW_DUE_WINDOW_DAYS);
}

function changedScene(clue, scene, meta, currentFloor) {
  if (!meta || currentFloor <= (meta.lastTouchedFloor ?? meta.createdFloor ?? 0)) return false;
  return (scene.lastLocation !== meta.lastLocation && list(clue.相关地点).includes(scene.lastLocation))
    || scene.lastTime !== meta.lastTime
    || list(clue.相关角色).some(role => scene.lastPresent.includes(role) && !list(meta.lastPresent).includes(role));
}

export function filterPlayForeshadows({state, session, recentMessages = [], input = '', catalog, calendar}) {
  const clues = list(state.动态伏笔);
  if (!clues.length) return {routedState: state, suppressed: []};
  const scene = sceneOf(state);
  const nowStart = calendar?.time(scene.lastTime)?.[0];
  const currentFloor = session?.currentFloor ?? 0;
  const recentStory = recentMessages.flatMap(message => {
    if (typeof message === 'string') return [message];
    return message?.is_user === false && typeof message.mes === 'string' ? [message.mes] : [];
  }).slice(-2);
  const stripNames = withoutNames(catalog);
  const suppressed = [];
  const retained = clues.filter(clue => {
    const id = clue.伏笔ID;
    const meta = has(session?.foreshadowMeta, id) ? session.foreshadowMeta[id] : undefined;
    const matches = foreshadowMatcher(id, stripNames);
    if (matches(input)) return true;
    const recentlyMentioned = recentStory.some(matches);
    if (!recentlyMentioned && meta?.lastDueSurfacedTime !== scene.lastTime && isDue(clue, nowStart, calendar)) return true;
    if (changedScene(clue, scene, meta, currentFloor)) return true;
    const turnsSinceTouch = meta && Math.max(0, currentFloor - (meta.lastTouchedFloor ?? meta.createdFloor ?? 0));
    const cooldown = meta && COOLDOWN_TURNS[Math.min(meta.ignoredStreak ?? 0, COOLDOWN_TURNS.length - 1)];
    const reason = recentlyMentioned ? '近期已提及' : turnsSinceTouch < cooldown ? '同场冷却中' : '';
    if (!reason) return true;
    suppressed.push({伏笔ID: id, 原因: reason});
    return false;
  });
  if (!suppressed.length) return {routedState: state, suppressed};
  const routedState = {...state};
  if (retained.length) routedState.动态伏笔 = retained;
  else delete routedState.动态伏笔;
  return {routedState, suppressed};
}

export function updateForeshadowMeta({prevMeta, prevState, nextState, keepJson, input, narration, nextFloor, catalog, calendar}) {
  const clues = list(nextState.动态伏笔);
  if (!clues.length) return undefined;
  const previousIds = new Set(list(prevState?.动态伏笔).map(clue => clue.伏笔ID));
  const additions = new Set(), updates = new Set();
  for (const item of list(keepJson?.动态伏笔)) {
    if (item.操作 === '新增') additions.add(item.伏笔ID);
    if (item.操作 === '更新') updates.add(item.伏笔ID);
  }
  const scene = sceneOf(nextState);
  const nowStart = calendar?.time(scene.lastTime)?.[0];
  const stripNames = withoutNames(catalog);
  const entries = [];
  for (const clue of clues) {
    const id = clue.伏笔ID;
    const meta = has(prevMeta, id) ? prevMeta[id] : undefined;
    const created = additions.has(id) || !previousIds.has(id);
    const matches = foreshadowMatcher(id, stripNames);
    const playerTouched = !created && matches(input);
    const repeated = !created && !playerTouched && (updates.has(id) || matches(narration));
    if (created || playerTouched || repeated) {
      entries.push([id, {
        ...(!created && meta),
        createdFloor: created ? nextFloor : (meta?.createdFloor ?? 0),
        lastTouchedFloor: nextFloor,
        ...scene,
        ignoredStreak: repeated ? (meta?.ignoredStreak ?? 0) + 1 : 0,
        ...(isDue(clue, nowStart, calendar) ? {lastDueSurfacedTime: scene.lastTime} : {}),
      }]);
    } else if (meta) {
      entries.push([id, meta]);
    }
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function formatForeshadowBookkeeperRules() {
  return [
    '## 动态伏笔建档与更新纪律',
    '- 只建跨场景或跨日的未竟长线（约定、密查、倒计时、隐患）。手机刚震两下、灯闪、警笛、神色和眼前动作留近轮。',
    '- 顺带提及且无新线索、新期限或性质转折，不更新。',
    '- 落地、揭晓或因选择、离场失效，及时完结。',
    '新增填短ID及内容。更新、完结用活跃ID。完结可填结果。关联角色限启用组，排除玩家。',
  ].join('\n');
}
