import {DEBUT_PREFIX, FORESHADOW_DUE_WINDOW_DAYS} from '../contract.mjs';
import {playerID} from '../protocol.mjs';
import {isRoleAlive} from '../protocol/history.mjs';
import {has, isMap, list, pairs} from '../utils.mjs';
import {resolveLocationChain} from './cast.mjs';

const COOLDOWN_TURNS = [3, 5, 8];
const DEEP_DORMANCY_STREAK = 3;
const STOP_WORDS = /连续|突然|再次|继续|尚未|已经|门外|室内|附近|问题|事情|情况|隐患|异响|动静|线索|提醒|声音|方向|时候|陌生|神秘|古怪|奇怪|异常|不明|大人|重甲|重铠|骑士|骑兵|卫兵|士兵|遗落|残队|避风|互不|不碍/gu;
const CONNECTORS = /[与及的在里中外前后上下内]/gu;
const WORDS = /\p{Script=Han}+|[a-z0-9]+/gu;
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

function addNormalizedNames(target, ...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) target.add(value.trim().toLowerCase());
  }
}

function knownDynamicStopWords(catalog, state) {
  const names = new Set();
  for (const {id, 内容: group} of list(catalog?.groups)) {
    addNormalizedNames(names, id, group?.显示名, ...list(group?.别名));
    for (const version of list(group?.版本)) addNormalizedNames(names, version?.显示名, ...list(version?.别名));
  }
  for (const {id, 内容: equip} of list(catalog?.entries?.装备)) addNormalizedNames(names, id, equip?.名称);
  const player = state?.开局?.玩家;
  addNormalizedNames(names, '玩家', player?.档案?.姓名, player?.扮演角色组);
  for (const item of list(player?.自定义装备)) addNormalizedNames(names, item?.名称);
  for (const item of list(player?.自定义技能)) addNormalizedNames(names, item?.名称);
  return names;
}

function sanitizeKeywordsWithNames(keywords, stopNames) {
  if (!Array.isArray(keywords)) return keywords;
  const seen = new Set();
  return keywords.flatMap(item => {
    if (typeof item !== 'string') return [item];
    const trimmed = item.trim();
    if (!trimmed || stopNames.has(trimmed.toLowerCase()) || seen.has(trimmed)) return [];
    seen.add(trimmed);
    return [trimmed];
  });
}

export function sanitizeDynamicEventKeywords(keywords, catalog, state) {
  return sanitizeKeywordsWithNames(keywords, knownDynamicStopWords(catalog, state));
}

function hitsTerms(messages, terms) {
  if (!terms.length || !messages.length) return false;
  return messages.some(message => terms.some(term => typeof term === 'string' && term.length > 0 && message.includes(term)));
}

function selectPriorMessages(options) {
  const rawMessages = list(options?.messages).filter(msg => typeof msg === 'string');
  const currentInput = typeof options?.input === 'string' ? options.input : '';
  const hasInputAppended = Boolean(currentInput && rawMessages.length && rawMessages[rawMessages.length - 1] === currentInput);
  const priorMessages = hasInputAppended ? rawMessages.slice(0, -1) : rawMessages;
  const windowSize = Number.isInteger(options?.mentionWindow) ? Math.max(0, options.mentionWindow) : 0;
  const priorCount = currentInput ? Math.max(0, windowSize - 1) : windowSize;
  return priorCount > 0 ? priorMessages.slice(-priorCount) : [];
}

export function sanitizeRoutedDynamicEvents(state, catalog, options) {
  if (!isMap(state?.事件)) return state;
  const presetIds = new Set(list(catalog?.events).map(event => event?.id).filter(Boolean));
  const stopNames = knownDynamicStopWords(catalog, state);
  let nextEvents = null;
  const setEventKeywords = (id, record, nextKeywords) => {
    nextEvents ??= {...state.事件};
    const nextRecord = {...record};
    if (nextKeywords.length) nextRecord.关键词 = nextKeywords;
    else delete nextRecord.关键词;
    nextEvents[id] = nextRecord;
  };

  const eventEntries = pairs(state.事件);
  const cleanedById = new Map();
  for (const [id, record] of eventEntries) {
    if (presetIds.has(id) || !isMap(record)) continue;
    const rawKeywords = Array.isArray(record.关键词) ? record.关键词 : [];
    if (!rawKeywords.length) continue;
    const hasBlocked = rawKeywords.some(item => typeof item === 'string' && stopNames.has(item.trim().toLowerCase()));
    if (hasBlocked) {
      const cleaned = sanitizeKeywordsWithNames(rawKeywords, stopNames);
      setEventKeywords(id, record, cleaned);
      cleanedById.set(id, cleaned);
    } else {
      cleanedById.set(id, rawKeywords);
    }
  }

  const historyLimit = Number.isInteger(options?.historyLimit) ? options.historyLimit : 0;
  if (options && historyLimit > 0) {
    const currentInput = typeof options.input === 'string' ? options.input : '';
    const windowPrior = selectPriorMessages(options);
    const calendar = options.calendar;
    const confirmedDynamics = [];
    for (let order = 0; order < eventEntries.length; order++) {
      const [id, record] = eventEntries[order];
      if (presetIds.has(id) || id.startsWith(DEBUT_PREFIX) || !isMap(record) || record.状态 !== 1) continue;
      const at = calendar?.time(record.实际时间)?.[0] ?? -Infinity;
      confirmedDynamics.push({id, record, order, at});
    }
    confirmedDynamics.sort((a, b) => (b.at - a.at) || (b.order - a.order));
    const recentKeep = Math.min(2, Math.floor(historyLimit / 2));
    const priorKeywordQuota = Math.max(0, Math.min(1, historyLimit - 4));
    let priorKeywordKept = 0;
    for (let index = 0; index < confirmedDynamics.length; index++) {
      const {id, record} = confirmedDynamics[index];
      if (index < recentKeep) continue;
      const keywords = cleanedById.get(id) ?? [];
      if (!keywords.length) continue;
      const validKeywords = keywords.filter(item => typeof item === 'string' && item.trim());
      if (!validKeywords.length) continue;
      if (currentInput && hitsTerms([currentInput], [id, ...validKeywords])) continue;
      if (!windowPrior.length) continue;
      const idHitPrior = hitsTerms(windowPrior, [id]);
      const kwHitPrior = hitsTerms(windowPrior, validKeywords);
      if (idHitPrior || !kwHitPrior) continue;
      if (priorKeywordKept < priorKeywordQuota) {
        priorKeywordKept++;
        continue;
      }
      setEventKeywords(id, nextEvents?.[id] ?? record, []);
    }
  }

  return nextEvents ? {...state, 事件: nextEvents} : state;
}

function knownNames(catalog) {
  const names = new Set();
  for (const {id, 内容: group} of list(catalog?.groups)) {
    addNormalizedNames(names, id, group?.显示名, ...list(group?.别名));
    for (const version of list(group?.版本)) addNormalizedNames(names, version?.显示名, ...list(version?.别名));
  }
  for (const {id, 内容: place} of list(catalog?.entries?.地点)) addNormalizedNames(names, id, place?.名称);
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
    // 短串保留 2..4 字切分以支持口语唤醒；6 字以上长串仅取 3..4 字避免跨词碎片误伤。
    const chars = [...word];
    const minSize = chars.length >= 6 ? 3 : 2;
    for (let size = Math.min(4, chars.length); size >= minSize; size--) {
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

export function isLocationInClueScope(clue, currentLoc, catalog) {
  const clueLocations = list(clue?.相关地点).filter(loc => typeof loc === 'string' && loc.trim()).map(loc => loc.trim());
  const loc = typeof currentLoc === 'string' ? currentLoc.trim() : '';
  if (!clueLocations.length || !loc) return false;
  const targets = new Set(clueLocations);
  return resolveLocationChain(catalog, loc).some(item => targets.has(item));
}

function changedScene(clue, scene, meta, currentFloor, catalog) {
  if (!meta || currentFloor <= (meta.lastTouchedFloor ?? meta.createdFloor ?? 0)) return false;
  return (scene.lastLocation !== meta.lastLocation && isLocationInClueScope(clue, scene.lastLocation, catalog))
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
    const dueWake = !recentlyMentioned && meta?.lastDueSurfacedTime !== scene.lastTime && isDue(clue, nowStart, calendar);
    if (dueWake) return true;
    const clueLocations = list(clue.相关地点).filter(loc => typeof loc === 'string' && loc.trim());
    const inScope = !clueLocations.length || !scene.lastLocation || isLocationInClueScope(clue, scene.lastLocation, catalog);
    const awayFromClue = clueLocations.length > 0 && Boolean(scene.lastLocation) && !inScope;
    const hasAgedMeta = Boolean(meta && (currentFloor > (meta.createdFloor ?? 0) || (meta.ignoredStreak ?? 0) >= 1));
    if (awayFromClue && (hasAgedMeta || !recentlyMentioned)) {
      suppressed.push({伏笔ID: id, 原因: '远离事发地'});
      return false;
    }
    const lastTouchedFloor = meta?.lastTouchedFloor ?? meta?.createdFloor ?? 0;
    const returnedToLocation = Boolean(meta && currentFloor > lastTouchedFloor
      && clueLocations.length > 0 && scene.lastLocation && scene.lastLocation !== meta.lastLocation && inScope);
    if (meta && (meta.ignoredStreak ?? 0) >= DEEP_DORMANCY_STREAK) {
      if (returnedToLocation) return true;
      suppressed.push({伏笔ID: id, 原因: '长期忽略休眠'});
      return false;
    }
    if (changedScene(clue, scene, meta, currentFloor, catalog)) return true;
    const turnsSinceTouch = meta && Math.max(0, currentFloor - lastTouchedFloor);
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
    const clueLocations = list(clue.相关地点).filter(loc => typeof loc === 'string' && loc.trim());
    const awayFromClue = clueLocations.length > 0 && Boolean(scene.lastLocation)
      && !isLocationInClueScope(clue, scene.lastLocation, catalog);
    const repeated = !created && !playerTouched && (updates.has(id) || (!awayFromClue && matches(narration)));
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
    '- 只建跨场景或跨日长线（约定、密查、倒计时、隐患），手机刚震两下、灯闪、警笛、神色和眼前动作留近轮。',
    '- 伏笔ID用2–6字核心物象短名，内容限1–2句不抄正文，相关角色只填核心涉事方，不挂全程同行队友。',
    '- 顺带提及且无新线索、新期限或性质转折，不更新。落地、揭晓或因选择、离场失效，及时完结；换新线勿借用旧伏笔ID，新线取代旧传闻时同步完结旧项再建新短ID。',
    '- 连续日常温存不逐轮拆建空壳事件，摘要限80–120字精炼事实；关键词只填专属物象/专名，禁填角色名或主角名、装备名及技能名；得装备/身份/知识或好感变化同步写变化（玩家可用角色.玩家.*）。',
    '- 伤愈、伤势推进或换装先移除旧体貌变化再新增；知识限单句核心事实，不抄战报。',
    '新增填短ID及内容，更新完结用活跃ID可填结果，角色限启用组禁玩家。',
  ].join('\n');
}
