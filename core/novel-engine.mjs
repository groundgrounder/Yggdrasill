import {buildSpatialGraph, travelWarning} from './spatial.mjs';
// 零 node:* 纯 JS 小说写作上下文路由、确定性防吃书检查与无剧透审校提示词引擎。
import {createCalendar} from './calendar.mjs';
import {compileWorldbook} from './catalog.mjs';
import {evaluateCondition} from './conditions.mjs';
import {DEFAULT_PLAY_TEMPLATES} from './play/constants.mjs';
import {
  ensureClone,
  jsonClone,
  mountFiles,
  normalizeFiles,
  PROJECT_ROOT,
  readFace,
  worldbookRootOf,
} from './play/helpers.mjs';
import {groupDisplayName, resolveEffectiveProfile} from './profiles.mjs';
import {createProtocol} from './protocol.mjs';
import {createRouter, renderContext, route} from './router.mjs';
import {readSettings} from './settings.mjs';
import {codepointCompare, has, isMap, isText, list} from './utils.mjs';
import {whatIf} from './what-if.mjs';
import {extractNormsFiles, resolveNovelNorms, scanNormsPool} from './norms.mjs';
import {findNovelChapter, normalizeNovelPath, normalizeStringList, stripAuthorComments} from './novel-format.mjs';

const PRIVATE_PROFILE_KEY_PATTERN = /(秘密|隐藏|隐秘|内心|底牌|弱点|阴谋|暗中|真实身份|深层动机|表现禁区|内外差|心理|私密)/u;
const NON_POV_VISIBLE_IMPRESSION_KEYS = new Set(['核心身份', '外貌特征', '气质印象', '言谈风格', '表达规律']);

function escapeRegexLiteral(text) {
  return String(text ?? '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function firstTextField(obj, preferredKeys = ['概况', '简介', '背景概况', '说明', '描述', '定位']) {
  if (!isMap(obj)) return '';
  for (const key of preferredKeys) {
    if (isText(obj[key])) return obj[key].trim();
  }
  for (const [key, val] of Object.entries(obj)) {
    if (key.endsWith('ID') || key === '名称' || key === '类型') continue;
    if (isText(val)) return val.trim();
  }
  return '';
}

export function stripNovelFromWorldFiles(filesInput) {
  if (!isMap(filesInput)) return {};
  const filtered = Object.create(null);
  let hasEnGuidelines = false;
  let hasZhGuidelines = false;
  let hasEnNovel = false;
  let hasZhNovel = false;
  for (const [rawKey, content] of Object.entries(filesInput)) {
    if (typeof content !== 'string') continue;
    const clean = String(rawKey).replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
    if (clean === 'novel' || clean.startsWith('novel/')) { hasEnNovel = true; continue; }
    if (clean === '小说' || clean.startsWith('小说/')) { hasZhNovel = true; continue; }
    if (clean === 'guidelines' || clean.startsWith('guidelines/')) { hasEnGuidelines = true; continue; }
    if (clean === '规范' || clean.startsWith('规范/')) { hasZhGuidelines = true; continue; }
    if (clean.startsWith('作者资料/') || clean.startsWith('author/')) continue;
    filtered[clean] = content;
  }
  if (hasEnNovel && hasZhNovel) throw new Error('目录.双语冲突：同一项目根内同时存在 novel/ 与 小说/');
  if (hasEnGuidelines && hasZhGuidelines) throw new Error('目录.双语冲突：同一项目根内同时存在 guidelines/ 与 规范/');
  return normalizeFiles(filtered);
}

export async function compileNovelWorldbook(worldFiles) {
  ensureClone();
  const normalized = stripNovelFromWorldFiles(worldFiles);
  const mount = mountFiles(normalized);
  const wbRoot = worldbookRootOf(normalized);
  const {catalog, decl, issues} = await compileWorldbook(wbRoot, mount);
  const errors = issues.filter(item => item.级别 === '错误');
  if (errors.length > 0) {
    throw new Error(errors.map(item => `${item.文件}：${item.说明}`).join('；'));
  }
  const calendar = decl.calendar ? createCalendar(decl.calendar) : null;
  const face = readFace(normalized);
  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const groupMap = new Map((catalog.groups ?? []).map(g => [g.id, g]));
  const locationMap = new Map((catalog.entries?.地点 ?? []).map(loc => [loc.id, loc]));
  const worldlineIds = new Set((catalog.worldlines ?? []).map(wl => wl.id));
  const worldlineEventIndex = buildWorldlineEventIndex(catalog);
  return {
    files: normalized,
    mount,
    worldbookRoot: wbRoot,
    catalog,
    decl,
    calendar,
    face,
    eventMap,
    groupMap,
    locationMap,
    worldlineIds,
    worldlineEventIndex,
  };
}

function worldlineAllowsEvent(worldline, event, branchId = null) {
  const possible = condition => !condition || evaluateCondition(condition, (type, value, negative) => {
    if (type !== '世界线') return null;
    return (value?.世界线ID === worldline.id) !== negative;
  }) !== false;
  const content = event.内容;
  const branches = list(content?.分支);
  return !list(content?.核心参与者).some(id => worldline.内容?.角色组?.[id]?.启用 === false)
    && possible(content?.门槛)
    && (!branches.length || branches.some(branch => (!branchId || branch?.分支ID === branchId) && possible(branch?.门槛)));
}

export function buildWorldlineEventIndex(catalog) {
  const index = new Map();
  const worldlines = list(catalog.worldlines);
  for (const event of list(catalog.events)) {
    const allowed = worldlines.filter(worldline => worldlineAllowsEvent(worldline, event));
    if (allowed.length < worldlines.length) index.set(event.id, new Set(allowed.map(worldline => worldline.id)));
  }
  return index;
}

export function sanitizeNovelEventContext(context, state, blockedEventIds, povGroupId) {
  if (!isMap(context.事件)) return;
  delete context.事件.候选;
  delete context.事件.待登记;
  delete context.事件.待初始化;
  if (Array.isArray(context.事件.已确认经历)) {
    const history = context.事件.已确认经历.filter(item => !blockedEventIds.has(item?.事件ID));
    if (povGroupId) {
      for (const event of history) {
        const povPositions = list(event.角色位置).filter(position => position?.角色组ID === povGroupId);
        if (povPositions.length) event.角色位置 = povPositions;
        else delete event.角色位置;
        if (!povPositions.length && !list(state?.事件?.[event.事件ID]?.实际参与者).includes(povGroupId))
          delete event.隐秘信息;
      }
    }
    if (history.length) context.事件.已确认经历 = history;
    else delete context.事件.已确认经历;
  }
  if (!Object.keys(context.事件).length) delete context.事件;
}

function resolveCalendarInterval(calendar, rawTime) {
  if (!calendar || !isText(rawTime)) return null;
  try {
    return calendar.time(rawTime.trim());
  } catch {
    return null;
  }
}

export function sanitizeNonPovProfileObject(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitizeNonPovProfileObject);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (PRIVATE_PROFILE_KEY_PATTERN.test(k)) continue;
      out[k] = sanitizeNonPovProfileObject(v);
    }
    return out;
  }
  return value;
}

function sanitizeNonPovImpression(impression) {
  if (!isMap(impression)) return {};
  const filtered = {};
  for (const [k, v] of Object.entries(impression)) {
    if (!NON_POV_VISIBLE_IMPRESSION_KEYS.has(k) || PRIVATE_PROFILE_KEY_PATTERN.test(k)) continue;
    filtered[k] = sanitizeNonPovProfileObject(v);
  }
  return filtered;
}

function sanitizeRoutedCharacterForPov(ch, povGroupId) {
  if (!isMap(ch) || !povGroupId || ch.角色组ID === povGroupId) return ch;
  const cloned = jsonClone(ch);
  if (isMap(cloned.档案)) {
    if (isMap(cloned.档案.基本信息)) cloned.档案.基本信息 = sanitizeNonPovProfileObject(cloned.档案.基本信息);
    if (isMap(cloned.档案.角色印象)) cloned.档案.角色印象 = sanitizeNonPovImpression(cloned.档案.角色印象);
    cloned.档案 = sanitizeNonPovProfileObject(cloned.档案);
  }
  if (isMap(cloned.本局状态)) {
    delete cloned.本局状态.知识;
    delete cloned.本局状态.好感度;
  }
  return cloned;
}

function findBranchForChapter(novelTree, chapter) {
  if (!chapter?.branchId) return null;
  return (novelTree?.branches ?? []).find(item => item.id === chapter.branchId) ?? null;
}

function findPreviousChapter(novelTree, chapter) {
  const sequence = chapter.branchId
    ? (findBranchForChapter(novelTree, chapter)?.chapters ?? [])
    : (novelTree?.mainChapters ?? []);
  const idx = sequence.findIndex(item =>
    item.path === chapter.path || (item.isMultiScene && item.scenes.some(scene => scene.path === chapter.path)),
  );
  if (idx <= 0) return null;
  return sequence[idx - 1];
}

export function extractChapterAnchor(novelTree, chapter, extraOptions = {}) {
  const fm = chapter.effectiveFrontmatter ?? chapter.frontmatter ?? {};
  const branch = findBranchForChapter(novelTree, chapter);
  const branchMeta = branch?.meta ?? {};
  const worldline = isText(fm.世界线)
    ? fm.世界线.trim()
    : (isText(branchMeta.基准世界线) ? branchMeta.基准世界线.trim() : null);
  const time = isText(fm.时间)
    ? fm.时间.trim()
    : (isText(branchMeta.基准时间) ? branchMeta.基准时间.trim() : null);
  const location = isText(fm.地点) ? fm.地点.trim() : null;
  const scene = isText(fm.场景) ? fm.场景.trim() : null;
  const pov = isText(fm.视角) ? fm.视角.trim() : null;
  const present = [...new Set([...normalizeStringList(fm.出场), ...(pov ? [pov] : [])])];
  const anchorEvents = [...new Set([
    ...normalizeStringList(fm.锚点事件),
    ...normalizeStringList(branchMeta.锚点事件),
  ])];
  const targetEvents = normalizeStringList(fm.目标事件);
  const narrativeOrder = isText(fm.叙事顺序) ? fm.叙事顺序.trim() : '顺叙';
  const rawChoices = {
    ...(isMap(branchMeta.历史选择) ? branchMeta.历史选择 : {}),
    ...(isMap(extraOptions.historyChoices) ? extraOptions.historyChoices : {}),
  };
  const whatIfPremise = isText(extraOptions.whatIfPremise)
    ? extraOptions.whatIfPremise.trim()
    : (isText(branchMeta.前提) ? branchMeta.前提.trim() : (isText(branchMeta.简介) ? branchMeta.简介.trim() : ''));
  return {
    branch,
    branchMeta,
    worldline,
    time,
    location,
    scene,
    pov,
    present,
    anchorEvents,
    targetEvents,
    narrativeOrder,
    rawChoices,
    whatIfPremise,
  };
}

export function resolveChapterSnapshot(compiled, anchor) {
  const {catalog, decl, calendar, face, eventMap, groupMap, worldlineIds, worldlineEventIndex} = compiled;
  const warnings = [];
  const primaryAnchorEvent = anchor.anchorEvents.map(id => eventMap.get(id)).find(Boolean) ?? null;

  let resolvedWorldline = anchor.worldline && worldlineIds.has(anchor.worldline) ? anchor.worldline : null;
  if (!resolvedWorldline && primaryAnchorEvent) {
    const evWls = worldlineEventIndex.get(primaryAnchorEvent.id);
    if (evWls && evWls.size === 1) resolvedWorldline = [...evWls][0];
  }
  if (!resolvedWorldline && isText(face?.开局?.世界线) && worldlineIds.has(face.开局.世界线)) {
    resolvedWorldline = face.开局.世界线;
  }
  if (!resolvedWorldline) {
    const defaultWl = (catalog.worldlines ?? []).find(wl => wl.内容?.默认 === true);
    if (defaultWl) resolvedWorldline = defaultWl.id;
  }

  let resolvedTime = null;
  if (anchor.time && (!calendar || resolveCalendarInterval(calendar, anchor.time))) {
    resolvedTime = anchor.time;
  }
  if (!resolvedTime && primaryAnchorEvent) {
    const candidate = primaryAnchorEvent.内容?.触发时间?.最晚 || primaryAnchorEvent.内容?.触发时间?.最早 || '';
    if (candidate && (!calendar || resolveCalendarInterval(calendar, candidate))) {
      resolvedTime = candidate;
    }
  }
  if (!resolvedTime && isText(face?.开局?.开局时间) && (!calendar || resolveCalendarInterval(calendar, face.开局.开局时间))) {
    resolvedTime = face.开局.开局时间.trim();
  }
  if (!resolvedTime) {
    const prefix = decl.calendar?.前缀 ?? '纪元';
    const width = Number(decl.calendar?.年位数 ?? 4);
    resolvedTime = `${prefix}${String(1).padStart(width, '0')}年01月01日`;
  }

  const validChoices = Object.create(null);
  const excludedByChoice = new Set();
  const forcedBranches = [];
  for (const [evId, choice] of Object.entries(anchor.rawChoices ?? {})) {
    const ev = eventMap.get(evId);
    if (!ev || !isText(choice)) continue;
    const trimmed = choice.trim();
    if (trimmed === '未发生') {
      validChoices[evId] = '未发生';
      excludedByChoice.add(evId);
    } else if (list(ev.内容?.分支).some(b => b?.分支ID === trimmed)) {
      validChoices[evId] = trimmed;
      forcedBranches.push({事件ID: evId, 分支ID: trimmed});
    }
  }

  const protocol = createProtocol({catalog, decl});
  const sealPayload = {
    开局时间: resolvedTime,
    ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
    ...(Object.keys(validChoices).length > 0 ? {历史选择: validChoices} : {}),
    玩家: {模式: '自建', 档案: {}},
  };
  let state;
  let effectiveChoices = validChoices;
  try {
    state = protocol.seal(sealPayload);
  } catch (err) {
    effectiveChoices = {};
    excludedByChoice.clear();
    forcedBranches.length = 0;
    warnings.push(`锚点封卷回退：${err?.message ?? String(err)}`);
    state = protocol.seal({
      开局时间: resolvedTime,
      ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
      玩家: {模式: '自建', 档案: {}},
    });
  }

  let whatIfDiff = null;
  if ((excludedByChoice.size > 0 || forcedBranches.length > 0) && (catalog.events?.length ?? 0) > 0) {
    try {
      const report = whatIf(catalog, decl, {
        ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
        排除: [...excludedByChoice],
        分支: forcedBranches,
      });
      if (!report?.异常?.some(item => item.级别 === '错误')) {
        whatIfDiff = {
          notOccurred: report.没发生 ?? [],
          newlyOccurred: report.新发生 ?? [],
          branchDifferences: report.分支不同 ?? [],
        };
      }
    } catch {
      // 忽略时间轴边界限制，保留封卷状态
    }
  }

  const anchorInterval = resolveCalendarInterval(calendar, resolvedTime);
  const anchorStart = anchorInterval ? anchorInterval[0] : null;
  const anchorEnd = anchorInterval ? anchorInterval[1] : null;
  const stateEvents = isMap(state?.事件) ? state.事件 : {};
  const occurredEvents = [];
  const futureEvents = [];
  const excludedBranchEvents = [];
  const whatIfNotOccurred = new Set(whatIfDiff?.notOccurred ?? []);

  for (const ev of catalog.events ?? []) {
    const record = stateEvents[ev.id];
    const occurred = record?.状态 === 1;
    const evWls = worldlineEventIndex.get(ev.id);
    const incompatibleWorldline = Boolean(resolvedWorldline && evWls && !evWls.has(resolvedWorldline));
    const earliest = ev.内容?.触发时间?.最早 ?? '';
    const latest = ev.内容?.触发时间?.最晚 ?? earliest;
    const earliestRange = resolveCalendarInterval(calendar, earliest);

    if (excludedByChoice.has(ev.id) || whatIfNotOccurred.has(ev.id) || incompatibleWorldline) {
      excludedBranchEvents.push({
        event: ev,
        reason: incompatibleWorldline ? 'worldline_mismatch' : 'what_if_excluded',
        earliestTime: earliest,
        latestTime: latest,
      });
    } else if (occurred) {
      occurredEvents.push({event: ev, record, actualTime: record?.实际时间 ?? earliest});
    } else {
      futureEvents.push({
        event: ev,
        earliestTime: earliest,
        latestTime: latest,
        earliestStart: earliestRange ? earliestRange[0] : null,
      });
    }
  }

  occurredEvents.sort((a, b) => {
    const ra = resolveCalendarInterval(calendar, a.actualTime);
    const rb = resolveCalendarInterval(calendar, b.actualTime);
    return (ra ? ra[0] : 0) - (rb ? rb[0] : 0) || codepointCompare(a.event.id, b.event.id);
  });

  const povGroup = anchor.pov ? (groupMap.get(anchor.pov) ?? null) : null;
  return {
    protocol,
    state,
    resolvedWorldline,
    resolvedTime,
    anchorStart,
    anchorEnd,
    primaryAnchorEvent,
    povGroup,
    povGroupId: povGroup ? povGroup.id : null,
    validChoices: effectiveChoices,
    effectiveChoices,
    excludedByChoice,
    occurredEvents,
    futureEvents,
    excludedBranchEvents,
    whatIfDiff,
    warnings,
  };
}

function summarizeProfileForNovel(group, state, readView, decl, {isPov = false} = {}) {
  const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
  let profileId = null;
  try {
    const resolved = readView.resolveProfile(group.id);
    if (resolved?.结果 === '成立') profileId = resolved.档案ID;
  } catch {
    // 忽略未启用角色组的档案解析
  }
  const targetProfId = profileId ?? group.档案?.[0]?.id ?? null;
  let effective = null;
  if (targetProfId) {
    try {
      effective = resolveEffectiveProfile(group, targetProfId, decl);
    } catch {
      effective = null;
    }
  }
  let basicInfo = effective?.基本信息 ?? group.基本信息 ?? {};
  let impression = effective?.角色印象 ?? {};
  if (!isPov) {
    basicInfo = sanitizeNonPovProfileObject(basicInfo);
    impression = sanitizeNonPovImpression(impression);
  }
  const run = state?.角色?.[group.id] ?? {};
  const location = run?.所在 ?? group.内容?.初始所在 ?? null;
  const alive = typeof run?.存亡 === 'string' ? run.存亡 : '存续';
  const summaryParts = [
    firstTextField(basicInfo, ['出身', '核心身份', '外貌', '简介', '说明']),
    firstTextField(impression, ['核心身份', '气质印象', '外貌特征', '言谈风格']),
  ].filter(Boolean);
  return {
    id: group.id,
    displayName,
    aliases: list(group.内容?.别名),
    location,
    alive,
    isPov,
    profileId: targetProfId,
    summary: summaryParts.join('；').slice(0, 180),
    basicInfo,
    impression,
  };
}

export async function buildNovelContext(worldFiles, novelTree, chapterPath, options = {}) {
  const chapter = findNovelChapter(novelTree, chapterPath);
  if (!chapter) throw new Error(`找不到指定章节：${normalizeNovelPath(chapterPath) || String(chapterPath)}`);
  const {normsFiles} = extractNormsFiles(worldFiles);
  const normsPool = options.normsPool ?? scanNormsPool(options.normsFiles ?? normsFiles);
  const norms = resolveNovelNorms(novelTree, chapter.branchId, normsPool, {
    textNorms: options.textNorms,
    stylePreset: options.stylePreset,
    writingStyle: options.writingStyle,
  });
  const compiled = await compileNovelWorldbook(worldFiles);
  const anchor = extractChapterAnchor(novelTree, chapter, options);
  const snap = resolveChapterSnapshot(compiled, anchor);
  const {catalog, decl, calendar, mount, locationMap, groupMap} = compiled;
  const {protocol, state, resolvedWorldline, resolvedTime, povGroupId, occurredEvents, futureEvents, excludedBranchEvents, whatIfDiff, warnings} = snap;

  const routingState = jsonClone(state);
  if (anchor.location && locationMap.has(anchor.location)) {
    routingState.世界.当前地点 = {地标: anchor.location, 场景: anchor.scene || anchor.location};
  }
  if (!routingState.角色) routingState.角色 = {};
  for (const roleId of anchor.present) {
    if (!groupMap.has(roleId)) continue;
    if (routingState.开局?.角色组?.[roleId]?.启用 === false) continue;
    routingState.角色[roleId] = {...(routingState.角色[roleId] ?? {}), 在场: true};
  }

  const baseSettings = await readSettings(PROJECT_ROOT, {...mount, decl});
  const templates = {...DEFAULT_PLAY_TEMPLATES, ...(options.templates ?? {})};
  const router = createRouter({catalog, decl, protocol, settings: baseSettings, templates, bookkeeping: false});

  const prevChapter = findPreviousChapter(novelTree, chapter);
  const previousSummary = prevChapter
    ? (prevChapter.outline || stripAuthorComments(prevChapter.body).slice(0, 260))
    : '';
  const bodyClean = stripAuthorComments(chapter.body);
  const tailLimit = Number(options.tailChars ?? 1200);
  const chapterTail = bodyClean.length > tailLimit ? bodyClean.slice(-tailLimit) : bodyClean;
  const authorNotes = chapter.comments ?? [];
  const queryPieces = [
    chapter.outline,
    ...authorNotes,
    previousSummary,
    chapterTail,
    String(options.instruction ?? ''),
  ].filter(s => isText(s));
  const routed = route(router, routingState, queryPieces.length ? [queryPieces.join('\n')] : []);

  const blockedEventIds = new Set([
    ...futureEvents.map(item => item.event.id),
    ...excludedBranchEvents.map(item => item.event.id),
  ]);
  const safeContext = jsonClone(routed.context ?? {});
  delete safeContext.协议;
  delete safeContext.回溯锚点;
  delete safeContext.回溯记忆;
  sanitizeNovelEventContext(safeContext, state, blockedEventIds, povGroupId);

  const povFilteredRoles = [];
  if (povGroupId) {
    for (const key of ['在场角色', '被提及角色']) {
      if (Array.isArray(safeContext[key])) {
        safeContext[key] = safeContext[key].map(ch => {
          if (ch?.角色组ID && ch.角色组ID !== povGroupId && !povFilteredRoles.includes(ch.角色组ID)) {
            povFilteredRoles.push(ch.角色组ID);
          }
          return sanitizeRoutedCharacterForPov(ch, povGroupId);
        });
      }
    }
  }

  const renderedWorld = renderContext(safeContext);
  const readView = protocol.createReadView(state);
  const mentionedText = queryPieces.join('\n');
  const povRelatedIds = new Set(anchor.present);
  if (povGroupId) {
    povRelatedIds.add(povGroupId);
    const povLoc = state?.角色?.[povGroupId]?.所在 ?? snap.povGroup?.内容?.初始所在 ?? null;
    for (const item of occurredEvents) {
      const participants = list(item.record?.实际参与者).length ? list(item.record?.实际参与者) : list(item.event.内容?.核心参与者);
      if (participants.includes(povGroupId)) participants.forEach(pid => povRelatedIds.add(pid));
    }
    for (const g of catalog.groups ?? []) {
      const gLoc = state?.角色?.[g.id]?.所在 ?? g.内容?.初始所在 ?? null;
      if (povLoc && gLoc && gLoc === povLoc) povRelatedIds.add(g.id);
    }
  }

  const visibleCharacters = [];
  let povCharacter = null;
  for (const group of catalog.groups ?? []) {
    const enabled = state?.开局?.角色组?.[group.id]?.启用 ?? Boolean(group.内容?.默认启用);
    if (!enabled) continue;
    const isPov = Boolean(povGroupId && group.id === povGroupId);
    const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
    const aliases = list(group.内容?.别名);
    const mentioned = [displayName, ...aliases].some(name => isText(name) && name.length >= 2 && mentionedText.includes(name));
    if (povGroupId && !isPov && !povRelatedIds.has(group.id) && !mentioned) continue;
    const card = summarizeProfileForNovel(group, state, readView, decl, {isPov});
    if (isPov) povCharacter = card;
    visibleCharacters.push(card);
  }
  visibleCharacters.sort((a, b) => (a.isPov === b.isPov ? codepointCompare(a.id, b.id) : a.isPov ? -1 : 1));

  const visibleOccurredEvents = occurredEvents.map(item => {
    const participants = list(item.record?.实际参与者).length ? list(item.record?.实际参与者) : list(item.event.内容?.核心参与者);
    const branch = list(item.event.内容?.分支).find(b => b?.分支ID === item.record?.分支);
    return {
      id: item.event.id,
      title: item.record?.显示标题 ?? item.event.内容?.事件标题 ?? item.event.id,
      time: item.actualTime,
      summary: branch?.分支结果 || item.event.内容?.事件概要 || '',
      participants,
      povParticipated: Boolean(povGroupId && participants.includes(povGroupId)),
    };
  });

  const povDisplayName = povCharacter ? povCharacter.displayName : '全知视角';
  const writingStyle = isText(options.writingStyle)
    ? options.writingStyle.trim()
    : (isText(novelTree?.book?.默认文风) ? novelTree.book.默认文风.trim() : '');

  const CJK_RE = /[\u4e00-\u9fff]/u;
  const languageSample = [
    chapterTail,
    chapter.outline,
    isText(options.instruction) ? options.instruction : '',
    chapter.title,
    renderedWorld,
  ].filter(Boolean).join('\n');
  const preferEnglish = Boolean(languageSample.trim()) && !CJK_RE.test(
    [chapterTail, chapter.outline, isText(options.instruction) ? options.instruction : ''].filter(Boolean).join('\n') || languageSample,
  );
  const styleBody = (preferEnglish && norms.style.preset?.i18n?.en?.body)
    ? norms.style.preset.i18n.en.body
    : norms.style.content;
  const textNormsBody = (preferEnglish && norms.textNorms.preset?.i18n?.en?.body)
    ? [norms.textNorms.preset.i18n.en.body, norms.textNorms.custom].filter(Boolean).join('\n')
    : norms.textNorms.content;

  const systemLines = [
    '你是一位严谨、细腻的长篇小说执笔助手。请严格遵循以下确定性世界书事实与视点约束进行写作，绝不吃书、绝不剧透未发生的未来事件。',
    '【语种约束】严格按当前章节已写正文、本章梗概、写作指令或世界概况所使用的创作语种撰写正文：英文作品输出地道英文小说正文，中文作品输出自然中文小说正文，切勿混杂或擅自翻译语种。',
    '',
    '【写作锚点与硬约束】',
    `- 当前世界线：${resolvedWorldline ?? '主世界线'}`,
    `- 当前时间锚点：${resolvedTime}`,
    ...(anchor.location ? [`- 当前地点：${anchor.location}${anchor.scene ? ` · ${anchor.scene}` : ''}`] : []),
    `- 叙事视点：${povGroupId ? `${povDisplayName}（限定 POV 视角：只写该角色此刻亲见亲闻与合乎其认知之事，严禁揭露非 POV 角色私密内心或隐秘情报）` : '全知视角（仍严格受当前时间锚点约束，不得提前剧透未来事件）'}`,
    '- 严禁提前剧透锚点之后尚未发生的预设事件，严禁写出晚于当前锚点时间的日期或既定结局。',
    '- 输出纯小说正文段落，不要包含元评论、系统标签或 JSON。',
  ];
  if (anchor.whatIfPremise) systemLines.push(`- 平行支线前提：${anchor.whatIfPremise}`);
  if (whatIfDiff && (whatIfDiff.notOccurred.length > 0 || whatIfDiff.branchDifferences.length > 0)) {
    systemLines.push(`- 平行分支推演差异：未发生 ${whatIfDiff.notOccurred.join('、') || '无'}；分支改写 ${whatIfDiff.branchDifferences.map(d => `${d.事件ID}(${d.if分支})`).join('、') || '无'}`);
  }
  if (norms.style.enabled) {
    systemLines.push(`- 推荐文风预设：${norms.style.active}`);
    if (!povGroupId && norms.style.pov) {
      systemLines.push(`  - 建议叙事人称：${norms.style.pov}`);
    }
    if (norms.style.length) {
      systemLines.push(`  - 建议篇幅：${norms.style.length}`);
    }
    if (styleBody) {
      for (const line of styleBody.split('\n').map(s => s.trim()).filter(Boolean)) {
        systemLines.push(`  - ${line}`);
      }
    }
  }
  if (writingStyle) systemLines.push(`- 推荐文风：${writingStyle}`);
  if (norms.textNorms.enabled) {
    systemLines.push('', '【文本规范】', textNormsBody);
  }

  systemLines.push('', '【已发生历史事件（锚点之前）】');
  if (visibleOccurredEvents.length > 0) {
    for (const ev of visibleOccurredEvents.slice(-12)) {
      const povTag = povGroupId && ev.povParticipated ? '（视点亲历）' : '';
      systemLines.push(`- [${ev.time}] ${ev.title}${povTag}${ev.summary ? `：${ev.summary}` : ''}`);
    }
  } else {
    systemLines.push('- 截至当前锚点，尚无已封卷的历史大事件。');
  }

  if (visibleCharacters.length > 0) {
    systemLines.push('', '【当前视点可见人物】');
    for (const ch of visibleCharacters.slice(0, 12)) {
      const tag = ch.isPov ? '（当前 POV）' : '';
      const loc = ch.location ? ` · 所在：${ch.location}` : '';
      const aliveTag = ch.alive !== '存续' ? ` · 状态：${ch.alive}` : '';
      systemLines.push(`- ${ch.displayName}${tag}${loc}${aliveTag}${ch.summary ? `：${ch.summary}` : ''}`);
    }
  }
  if (renderedWorld.trim()) {
    systemLines.push('', '【世界书确定性路由参考（已剥离未来事件）】', renderedWorld.trim());
  }

  const userLines = [];
  if (anchor.branch) userLines.push(`所属支线：${anchor.branch.title}（${anchor.branch.id}）`);
  if (chapter.volume) userLines.push(`所属卷：${chapter.volume}`);
  userLines.push(`当前章节：${chapter.title}（${chapter.path}）`);
  if (previousSummary) userLines.push(`前章梗概（${prevChapter.title}）：\n${previousSummary}`);
  if (chapter.outline) userLines.push(`本章梗概：\n${chapter.outline}`);
  if (authorNotes.length) userLines.push(`作者节拍与私密注：\n${authorNotes.map(n => `- ${n}`).join('\n')}`);
  if (chapterTail) userLines.push(`已写正文尾部（请紧接下文自然续写）：\n${chapterTail}`);
  userLines.push(`写作要求：${isText(options.instruction) ? options.instruction.trim() : '紧接当前进度，按本章梗概、节拍注与视点约束撰写自然流畅的小说正文。'}`);

  const messages = [
    {role: 'system', content: systemLines.join('\n')},
    {role: 'user', content: userLines.join('\n\n')},
  ];
  const totalPromptChars = messages.reduce((sum, m) => sum + m.content.length, 0);

  return {
    ok: true,
    chapter: {
      path: chapter.path,
      title: chapter.title,
      status: chapter.status,
      branchId: chapter.branchId,
      volume: chapter.volume,
      narrativeOrder: anchor.narrativeOrder,
      frontmatter: chapter.effectiveFrontmatter ?? chapter.frontmatter,
    },
    anchor: {
      worldline: resolvedWorldline,
      time: resolvedTime,
      location: anchor.location,
      scene: anchor.scene,
      pov: povGroupId,
      povDisplayName,
      present: anchor.present,
      anchorEvents: anchor.anchorEvents,
      targetEvents: anchor.targetEvents,
      whatIfPremise: anchor.whatIfPremise,
    },
    excludedFutureEventCount: futureEvents.length,
    excludedFutureEventIds: futureEvents.map(item => item.event.id),
    excludedBranchEventCount: excludedBranchEvents.length,
    excludedBranchEventIds: excludedBranchEvents.map(item => item.event.id),
    warnings,
    norms,
    visibleFacts: {
      worldline: resolvedWorldline ?? '',
      currentTime: resolvedTime,
      calendarPattern: calendar?.pattern ?? '',
      povMode: povGroupId ? 'pov' : 'omniscient',
      povDisplayName,
      povCharacter,
      characters: visibleCharacters.slice(0, 24),
      occurredEvents: visibleOccurredEvents,
      locations: (catalog.entries?.地点 ?? []).slice(0, 20).map(loc => ({
        id: loc.id,
        name: loc.内容?.名称 ?? loc.id,
        parent: loc.上级 ?? null,
        summary: firstTextField(loc.内容),
      })),
      whatIfPremise: anchor.whatIfPremise,
      whatIfDiff,
    },
    continuity: {
      previousChapterPath: prevChapter?.path ?? null,
      previousTitle: prevChapter?.title ?? null,
      previousSummary,
      outline: chapter.outline,
      authorNotes,
      chapterTail,
    },
    messages,
    audit: {
      routedAudit: routed.audit,
      excludedFutureEventCount: futureEvents.length,
      excludedBranchEventCount: excludedBranchEvents.length,
      povFilteredRoles,
      renderedWorldChars: renderedWorld.length,
      totalPromptChars,
    },
  };
}

function extractMatchExcerpt(text, index, matchLength) {
  const start = Math.max(0, index - 18);
  const end = Math.min(text.length, index + matchLength + 24);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/gu, ' ')}${end < text.length ? '…' : ''}`;
}

export async function checkNovelConsistency(worldFiles, novelTree, targetChapterPathOrAll = null) {
  const compiled = await compileNovelWorldbook(worldFiles);
  const {catalog, decl, calendar, eventMap, groupMap, locationMap, worldlineIds} = compiled;
  const isAll = !targetChapterPathOrAll || targetChapterPathOrAll === 'all';
  let targetChapters;
  if (isAll) {
    targetChapters = novelTree.allChapters ?? [];
  } else {
    const found = findNovelChapter(novelTree, targetChapterPathOrAll);
    if (!found) throw new Error(`找不到指定章节：${normalizeNovelPath(targetChapterPathOrAll)}`);
    targetChapters = [found];
  }

  const issues = [];
  let seq = 1;
  const push = (chapterPath, category, rule, severity, payload) => {
    issues.push({id: `novel-rule-${seq++}`, chapterPath, category, rule, severity, ...payload});
  };

  // 规则 5：检查支线.yaml 历史选择合法性（检查涉及到的支线或全书全部支线）
  const checkedBranches = new Set();
  const branchesToCheck = isAll
    ? (novelTree.branches ?? [])
    : targetChapters.map(ch => findBranchForChapter(novelTree, ch)).filter(Boolean);
  for (const branch of branchesToCheck) {
    if (checkedBranches.has(branch.id)) continue;
    checkedBranches.add(branch.id);
    const meta = branch.meta ?? {};
    const branchFile = `${branch.path}/支线.yaml`;
    if (isText(meta.基准世界线) && !worldlineIds.has(meta.基准世界线.trim())) {
      push(branchFile, 'reference', 'reference.worldline', 'error', {
        title: `支线基准世界线「${meta.基准世界线}」在世界书中不存在`,
        evidence: `支线「${branch.id}」声明了未登记的世界线。`,
        suggestion: '请核对 世界书/历史/世界线/ 中的世界线 ID。',
        entityId: meta.基准世界线,
      });
    }
    if (isText(meta.基准时间) && calendar && !resolveCalendarInterval(calendar, meta.基准时间)) {
      push(branchFile, 'timeline', 'timeline.calendar_format', 'error', {
        title: `支线基准时间「${meta.基准时间}」不符合本世界历法`,
        evidence: `合法纪年格式为 ${calendar.pattern}。`,
        suggestion: '请按世界书 设定/纪年.yaml 修正基准时间。',
      });
    }
    for (const evId of normalizeStringList(meta.锚点事件)) {
      if (!eventMap.has(evId)) {
        push(branchFile, 'reference', 'reference.anchor_event', 'error', {
          title: `支线锚点事件「${evId}」在世界书中不存在`,
          evidence: `支线「${branch.id}」引用了不存在的事件 ID。`,
          suggestion: '请检查 世界书/历史/事件/ 中的事件 ID。',
          entityId: evId,
        });
      }
    }
    if (has(meta, '历史选择') && meta.历史选择 !== undefined && !isMap(meta.历史选择)) {
      push(branchFile, 'branch_choices', 'branch_choices.format', 'error', {
        title: `支线「${branch.id}」的历史选择须为事件ID到分支ID的映射`,
        evidence: '支线.yaml 的 历史选择 不是合法映射对象。',
        suggestion: '将 历史选择 写成 {<事件ID>: <分支ID或未发生>}。',
      });
    } else if (isMap(meta.历史选择)) {
      const baseWl = isText(meta.基准世界线) ? meta.基准世界线.trim() : null;
      for (const [evId, choice] of Object.entries(meta.历史选择)) {
        const ev = eventMap.get(evId);
        if (!ev) {
          push(branchFile, 'branch_choices', 'branch_choices.invalid_event', 'error', {
            title: `支线历史选择引用了不存在的事件「${evId}」`,
            evidence: `事件「${evId}」未在世界书中定义。`,
            suggestion: '移除或更正该事件 ID。',
            entityId: evId,
          });
          continue;
        }
        const trimmed = isText(choice) ? choice.trim() : '';
        const validBranchIds = list(ev.内容?.分支).map(b => b?.分支ID).filter(Boolean);
        if (trimmed !== '未发生' && !validBranchIds.includes(trimmed)) {
          push(branchFile, 'branch_choices', 'branch_choices.invalid_branch', 'error', {
            title: `支线历史选择为事件「${evId}」指定了非法分支「${String(choice)}」`,
            evidence: `事件「${evId}」合法分支为：${validBranchIds.join('、') || '无'}，或填写「未发生」。`,
            suggestion: '改为合法分支 ID 或「未发生」。',
            entityId: evId,
          });
        }
        const selectedWorldline = list(catalog.worldlines).find(worldline => worldline.id === baseWl);
        if (selectedWorldline && validBranchIds.includes(trimmed) && !worldlineAllowsEvent(selectedWorldline, ev, trimmed)) {
          const allowed = list(catalog.worldlines).filter(worldline => worldlineAllowsEvent(worldline, ev, trimmed));
          const allowedNames = allowed.map(worldline => worldline.id).join('、') || '无';
          push(branchFile, 'branch_choices', 'branch_choices.worldline_mismatch', 'error', {
            title: `支线历史选择事件「${evId}」不属于基准世界线「${baseWl}」`,
            evidence: `事件「${evId}」的分支「${trimmed}」可用于世界线：${allowedNames}。`,
            suggestion: '将该事件设为「未发生」或切换支线基准世界线。',
            entityId: evId,
          });
        }
      }
    }
  }

  // 规则 2b：跨章非倒叙时间倒流检测（按正文与各支线分别追踪水位线）
  const lastSeqTimeByScope = new Map();
  const sequences = isAll
    ? [
        {key: 'main', chapters: novelTree.mainChapters ?? []},
        ...(novelTree.branches ?? []).map(b => ({key: `branch:${b.id}`, chapters: b.chapters ?? []})),
      ]
    : [{key: 'single', chapters: targetChapters}];
  if (decl.spatial) {
    const graph = buildSpatialGraph(catalog, decl);
    const targets = new Set(targetChapters.map(ch => ch.path));
    for (const chapters of [novelTree.mainChapters ?? [], ...(novelTree.branches ?? []).map(b => b.chapters ?? [])]) {
      const previous = new Map();
      for (const chapter of chapters) {
        const {location, time, present, narrativeOrder} = extractChapterAnchor(novelTree, chapter);
        if (narrativeOrder !== '顺叙') continue;
        const interval = resolveCalendarInterval(calendar, time);
        const visit = interval && graph.nodes.get(location)?.positioned
          ? {place: location, start: interval[0], end: interval[1]} : null;
        for (const id of present) {
          if (!groupMap.has(id)) continue;
          const warning = visit && targets.has(chapter.path) && travelWarning(graph, previous.get(id), visit);
          if (warning) push(chapter.path, 'spatial', 'spatial.travel_too_fast', 'warning', {
            title: `角色「${id}」行程可能过快`, evidence: warning, entityId: id,
            suggestion: '请核对两章的时间、地点或特殊通行方式。',
          });
          previous.set(id, visit);
        }
      }
    }
  }
  const regressionMap = new Map();
  if (isAll) {
    for (const seqGroup of sequences) {
      for (const ch of seqGroup.chapters) {
        const fm = ch.effectiveFrontmatter ?? ch.frontmatter ?? {};
        const order = isText(fm.叙事顺序) ? fm.叙事顺序.trim() : '顺叙';
        const rawTime = isText(fm.时间) ? fm.时间.trim() : null;
        const interval = rawTime ? resolveCalendarInterval(calendar, rawTime) : null;
        if (!interval) continue;
        const prev = lastSeqTimeByScope.get(seqGroup.key);
        if (order === '顺叙') {
          if (prev && interval[0] < prev.start) {
            regressionMap.set(ch.path, {prevPath: prev.path, prevTime: prev.time, curTime: rawTime});
          } else {
            lastSeqTimeByScope.set(seqGroup.key, {path: ch.path, time: rawTime, start: interval[0]});
          }
        }
      }
    }
  } else {
    // 单章模式也检查其相对于同序列前序顺叙章的时间倒流
    const target = targetChapters[0];
    const scopeChapters = target.branchId
      ? (findBranchForChapter(novelTree, target)?.chapters ?? [])
      : (novelTree.mainChapters ?? []);
    let watermark = null;
    for (const ch of scopeChapters) {
      const fm = ch.effectiveFrontmatter ?? ch.frontmatter ?? {};
      const order = isText(fm.叙事顺序) ? fm.叙事顺序.trim() : '顺叙';
      const rawTime = isText(fm.时间) ? fm.时间.trim() : null;
      const interval = rawTime ? resolveCalendarInterval(calendar, rawTime) : null;
      if (ch.path === target.path) {
        if (order === '顺叙' && interval && watermark && interval[0] < watermark.start) {
          regressionMap.set(ch.path, {prevPath: watermark.path, prevTime: watermark.time, curTime: rawTime});
        }
        break;
      }
      if (order === '顺叙' && interval && (!watermark || interval[0] >= watermark.start)) {
        watermark = {path: ch.path, time: rawTime, start: interval[0]};
      }
    }
  }

  for (const chapter of targetChapters) {
    const fm = chapter.effectiveFrontmatter ?? chapter.frontmatter ?? {};
    const anchor = extractChapterAnchor(novelTree, chapter);
    const bodyText = stripAuthorComments(chapter.body);

    // 规则 1：引用合法性
    if (anchor.worldline && !worldlineIds.has(anchor.worldline)) {
      push(chapter.path, 'reference', 'reference.worldline', 'error', {
        title: `章节世界线「${anchor.worldline}」在世界书中不存在`,
        evidence: `世界书中未登记世界线「${anchor.worldline}」。`,
        suggestion: '修正 frontmatter 的 世界线 字段。',
        entityId: anchor.worldline,
      });
    }
    if (anchor.location && !locationMap.has(anchor.location)) {
      push(chapter.path, 'reference', 'reference.location', 'error', {
        title: `章节地点「${anchor.location}」在世界书中不存在`,
        evidence: `地点库中未找到地标「${anchor.location}」。`,
        suggestion: '请填写 世界书/地点/ 中已登记的地点 ID。',
        entityId: anchor.location,
      });
    }
    if (anchor.pov && !groupMap.has(anchor.pov)) {
      push(chapter.path, 'reference', 'reference.pov', 'error', {
        title: `视角角色「${anchor.pov}」在世界书中不存在`,
        evidence: `角色库中未找到角色组「${anchor.pov}」。`,
        suggestion: '修正 frontmatter 的 视角 字段。',
        entityId: anchor.pov,
      });
    }
    for (const roleId of normalizeStringList(fm.出场)) {
      if (!groupMap.has(roleId)) {
        push(chapter.path, 'reference', 'reference.present', 'error', {
          title: `出场角色「${roleId}」在世界书中不存在`,
          evidence: `角色库中未找到角色组「${roleId}」。`,
          suggestion: '修正 frontmatter 的 出场 列表，或先经设定同步新增该角色。',
          entityId: roleId,
        });
      }
    }
    for (const evId of normalizeStringList(fm.锚点事件)) {
      if (!eventMap.has(evId)) {
        push(chapter.path, 'reference', 'reference.anchor_event', 'error', {
          title: `锚点事件「${evId}」在世界书中不存在`,
          evidence: `历史事件中未找到「${evId}」。`,
          suggestion: '修正 frontmatter 的 锚点事件 字段。',
          entityId: evId,
        });
      }
    }
    for (const evId of anchor.targetEvents) {
      if (!eventMap.has(evId)) {
        push(chapter.path, 'reference', 'reference.target_event', 'error', {
          title: `目标事件「${evId}」在世界书中不存在`,
          evidence: `历史事件中未找到「${evId}」。`,
          suggestion: '修正 frontmatter 的 目标事件 字段。',
          entityId: evId,
        });
      }
    }

    // 规则 2a：纪年合法性与时间倒流
    if (isText(fm.时间) && calendar && !resolveCalendarInterval(calendar, fm.时间)) {
      push(chapter.path, 'timeline', 'timeline.calendar_format', 'error', {
        title: `章节时间「${fm.时间}」不符合本世界历法`,
        evidence: `合法纪年格式为 ${calendar.pattern}。`,
        suggestion: '修正 frontmatter 的 时间 字段。',
      });
    }
    const regression = regressionMap.get(chapter.path);
    if (regression) {
      push(chapter.path, 'timeline', 'timeline.regression', 'error', {
        title: `顺叙章节出现时间倒流（${regression.curTime} 早于前章 ${regression.prevTime}）`,
        evidence: `前序顺叙章节「${regression.prevPath}」时间为 ${regression.prevTime}，本章为 ${regression.curTime} 且叙事顺序为「顺叙」。`,
        suggestion: '推进本章时间，或将 frontmatter 叙事顺序 设为「倒叙」或「插叙」。',
      });
    }

    const snap = resolveChapterSnapshot(compiled, anchor);
    const {state, resolvedWorldline, resolvedTime, anchorStart, anchorEnd, futureEvents, excludedBranchEvents} = snap;
    const targetEventSet = new Set(anchor.targetEvents);

    // 规则 2c：正文显式日期检查（非法月日或晚于锚点日期）
    if (calendar && decl.calendar?.前缀 !== undefined) {
      const prefix = decl.calendar.前缀;
      const digits = Number(decl.calendar.年位数 ?? 4);
      const monthCount = Number(decl.calendar.月数 ?? 12);
      const monthsDays = Array.isArray(decl.calendar.每月天数)
        ? decl.calendar.每月天数
        : Array(monthCount).fill(Number(decl.calendar.每月天数 ?? 30));
      const isIso = calendar.style === 'iso';
      const datePatterns = [];
      if (prefix) {
        datePatterns.push({
          iso: false,
          re: new RegExp(`${escapeRegexLiteral(prefix)}(前)?(\\d{1,11})年(?:(\\d{1,2})月(\\d{1,2})日)?`, 'gu'),
        });
        if (isIso) {
          datePatterns.push({
            iso: true,
            re: new RegExp(`${escapeRegexLiteral(prefix)}(-)?(\\d{${digits}})(?:-(\\d{2})-(\\d{2}))?(?![0-9-])`, 'gu'),
          });
        }
      }
      for (const {iso, re: dateRegex} of datePatterns) {
        let match;
        while ((match = dateRegex.exec(bodyText)) !== null) {
          const rawMatched = match[0];
          const isPre = Boolean(match[1]);
          const yearNum = Number(match[2]);
          const hasMd = match[3] !== undefined && match[4] !== undefined;
          const monthNum = hasMd ? Number(match[3]) : null;
          const dayNum = hasMd ? Number(match[4]) : null;
          if (hasMd && (monthNum < 1 || monthNum > monthCount || dayNum < 1 || dayNum > monthsDays[monthNum - 1])) {
            push(chapter.path, 'timeline', 'timeline.calendar_range', 'warning', {
              title: `正文纪年日期超出历法范围「${rawMatched}」`,
              matchedText: rawMatched,
              excerpt: extractMatchExcerpt(bodyText, match.index, rawMatched.length),
              evidence: `本世界历法共 ${monthCount} 个月，第 ${monthNum} 月有效日数为 1–${monthsDays[monthNum - 1] ?? 0} 日。`,
              suggestion: '核对 设定/纪年.yaml 并修正日期。',
            });
            continue;
          }
          const paddedYear = String(yearNum).padStart(digits, '0');
          const normalizedDate = iso
            ? (hasMd ? `${prefix}${isPre ? '-' : ''}${paddedYear}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}` : `${prefix}${isPre ? '-' : ''}${paddedYear}`)
            : (hasMd ? `${prefix}${isPre ? '前' : ''}${paddedYear}年${String(monthNum).padStart(2, '0')}月${String(dayNum).padStart(2, '0')}日` : `${prefix}${isPre ? '前' : ''}${paddedYear}年`);
          const interval = resolveCalendarInterval(calendar, normalizedDate);
          if (interval && anchorEnd !== null && anchorStart !== null && interval[0] >= anchorEnd) {
            push(chapter.path, 'timeline', 'timeline.future_date', 'error', {
              title: `正文出现晚于本章锚点时间的日期「${rawMatched}」`,
              matchedText: rawMatched,
              excerpt: extractMatchExcerpt(bodyText, match.index, rawMatched.length),
              evidence: `正文日期「${rawMatched}」晚于本章时间锚点「${resolvedTime}」。`,
              suggestion: '修正日期或后移本章时间锚点。',
            });
          }
        }
      }
    }

    // 规则 3：角色生命周期冲突（frontmatter 出场/视角 + 正文提及）
    const anchorYear = calendar ? calendar.year(resolvedTime) : null;
    const explicitRoleSet = new Set(anchor.present);
    for (const group of catalog.groups ?? []) {
      const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
      const inFrontmatter = explicitRoleSet.has(group.id);
      let hitTerm = null;
      let hitIdx = -1;
      if (!inFrontmatter) {
        const terms = [...new Set([displayName, ...list(group.内容?.别名)].filter(s => isText(s) && s.trim().length >= 2))];
        for (const term of terms) {
          const idx = bodyText.indexOf(term);
          if (idx >= 0) { hitTerm = term; hitIdx = idx; break; }
        }
      }
      if (!inFrontmatter && !hitTerm) continue;

      const runState = state?.角色?.[group.id] ?? {};
      const alive = typeof runState?.存亡 === 'string' ? runState.存亡 : '存续';
      const enabled = state?.开局?.角色组?.[group.id]?.启用 ?? Boolean(group.内容?.默认启用);
      const birthRaw = group.基本信息?.出生年
        ?? list(group.档案).find(p => isText(p?.基本信息?.出生年))?.基本信息?.出生年;
      const birthYear = calendar && isText(birthRaw) ? calendar.year(birthRaw) : null;
      const locNote = inFrontmatter ? '章节 frontmatter（视角/出场）' : '正文';

      if (alive === '已故' || alive === '退场') {
        push(chapter.path, 'character_lifecycle', 'character_lifecycle.deceased', 'error', {
          title: `角色「${displayName}」在当前锚点已处于「${alive}」状态`,
          ...(hitTerm ? {matchedText: hitTerm, excerpt: extractMatchExcerpt(bodyText, hitIdx, hitTerm.length)} : {}),
          evidence: `在锚点时间 ${resolvedTime}，${locNote}出现的角色「${group.id}」存亡状态为「${alive}」。`,
          suggestion: '移除已故/退场角色出场，或检查时间锚点与回忆语境。',
          entityId: group.id,
        });
      } else if (anchorYear !== null && birthYear !== null && birthYear > anchorYear) {
        push(chapter.path, 'character_lifecycle', 'character_lifecycle.unborn', 'error', {
          title: `角色「${displayName}」在当前锚点尚未出生`,
          ...(hitTerm ? {matchedText: hitTerm, excerpt: extractMatchExcerpt(bodyText, hitIdx, hitTerm.length)} : {}),
          evidence: `${locNote}出现的角色「${group.id}」出生年为 ${birthRaw}，晚于当前锚点 ${resolvedTime}。`,
          suggestion: '核对角色出生年份与本章时间锚点。',
          entityId: group.id,
        });
      } else if (!enabled) {
        push(chapter.path, 'character_lifecycle', 'character_lifecycle.disabled', inFrontmatter ? 'error' : 'warning', {
          title: `角色「${displayName}」在当前世界线未启用`,
          ...(hitTerm ? {matchedText: hitTerm, excerpt: extractMatchExcerpt(bodyText, hitIdx, hitTerm.length)} : {}),
          evidence: `${locNote}出现的角色组「${group.id}」在当前世界线/封卷配置中处于停用状态。`,
          suggestion: '确认该角色是否属于当前世界线。',
          entityId: group.id,
        });
      }
    }

    // 规则 4：未来事件与跨世界线 / What-If 互斥剧透
    for (const item of futureEvents) {
      const ev = item.event;
      if (targetEventSet.has(ev.id)) continue;
      const title = String(ev.内容?.事件标题 ?? '').trim();
      const candidates = [...new Set([title, ev.id].filter(s => isText(s) && s.trim().length >= 2))];
      for (const term of candidates) {
        const idx = bodyText.indexOf(term);
        if (idx >= 0) {
          push(chapter.path, 'spoiler', 'spoiler.future_event', 'error', {
            title: `提及尚未发生的未来事件「${title || ev.id}」`,
            matchedText: term,
            excerpt: extractMatchExcerpt(bodyText, idx, term.length),
            evidence: `事件「${ev.id}」最早触发时间为 ${item.earliestTime || '未定'}，在锚点 ${resolvedTime} 尚未发生。`,
            suggestion: '删去未来事件剧透，或后移本章时间锚点。',
            entityId: ev.id,
          });
          break;
        }
      }
    }
    for (const item of excludedBranchEvents) {
      const ev = item.event;
      const title = String(ev.内容?.事件标题 ?? '').trim();
      const reasonDesc = item.reason === 'what_if_excluded'
        ? '已在当前支线历史选择中设为「未发生」或被因果截断'
        : `不属于当前世界线（${resolvedWorldline ?? '主世界线'}）`;
      if (anchor.anchorEvents.includes(ev.id) || targetEventSet.has(ev.id)) {
        push(chapter.path, 'spoiler', 'spoiler.excluded_branch_event', 'error', {
          title: `章节锚点/目标事件引用了分支互斥事件「${title || ev.id}」`,
          evidence: `事件「${ev.id}」${reasonDesc}。`,
          suggestion: '移除互斥事件引用或修正支线历史选择。',
          entityId: ev.id,
        });
        continue;
      }
      const candidates = [...new Set([title, ev.id].filter(s => isText(s) && s.trim().length >= 2))];
      for (const term of candidates) {
        const idx = bodyText.indexOf(term);
        if (idx >= 0) {
          push(chapter.path, 'spoiler', 'spoiler.excluded_branch_event', 'error', {
            title: `正文提及分支互斥事件「${title || ev.id}」`,
            matchedText: term,
            excerpt: extractMatchExcerpt(bodyText, idx, term.length),
            evidence: `事件「${ev.id}」${reasonDesc}，与当前分支冲突。`,
            suggestion: '修改正文描写以忠实于当前支线前提。',
            entityId: ev.id,
          });
          break;
        }
      }
    }
  }

  const byCategory = {reference: 0, timeline: 0, character_lifecycle: 0, spoiler: 0, branch_choices: 0};
  if (decl.spatial) byCategory.spatial = 0;
  for (const item of issues) {
    if (has(byCategory, item.category)) byCategory[item.category] += 1;
  }
  const errorCount = issues.filter(item => item.severity === 'error').length;
  const warningCount = issues.filter(item => item.severity === 'warning').length;

  return {
    ok: errorCount === 0,
    scope: isAll ? 'all' : targetChapters[0].path,
    checkedChapters: targetChapters.map(ch => ch.path),
    issues,
    stats: {
      chapters: targetChapters.length,
      errorCount,
      warningCount,
      byCategory,
    },
  };
}

export async function buildNovelReviewPrompt(worldFiles, novelTree, chapterPath, fastCheckResult = null) {
  const chapter = findNovelChapter(novelTree, chapterPath);
  if (!chapter) throw new Error(`找不到指定章节：${normalizeNovelPath(chapterPath)}`);
  const compiled = await compileNovelWorldbook(worldFiles);
  const anchor = extractChapterAnchor(novelTree, chapter);
  const snap = resolveChapterSnapshot(compiled, anchor);
  const {catalog, decl} = compiled;
  const {protocol, state, resolvedWorldline, resolvedTime, povGroupId, occurredEvents, futureEvents} = snap;
  const readView = protocol.createReadView(state);

  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'issues'],
    properties: {
      summary: {type: 'string'},
      issues: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['severity', 'category', 'title', 'excerpt', 'explanation', 'suggestion'],
          properties: {
            severity: {type: 'string', enum: ['error', 'warning', 'info']},
            category: {type: 'string', enum: ['ooc', 'pov_leak', 'timeline', 'spatial', 'setting_conflict', 'continuity']},
            title: {type: 'string'},
            excerpt: {type: 'string'},
            explanation: {type: 'string'},
            suggestion: {type: 'string'},
          },
        },
      },
    },
  };

  // 无剧透原则：仅提供锚点之前已发生事件与当前有效角色状态，严禁向审校子代理注入未发生的未来事件详情
  const occurredSummary = occurredEvents
    .slice(-15)
    .map(item => `- [${item.actualTime}] ${item.event.内容?.事件标题 ?? item.event.id}：${item.event.内容?.事件概要 ?? ''}`)
    .join('\n');
  const relevantRoleIds = new Set(anchor.present);
  const characterSummary = (catalog.groups ?? [])
    .filter(g => relevantRoleIds.size === 0 || relevantRoleIds.has(g.id))
    .slice(0, 20)
    .map(g => {
      const card = summarizeProfileForNovel(g, state, readView, decl, {isPov: !povGroupId || g.id === povGroupId});
      return `- ${card.displayName}（ID:${card.id}，状态:${card.alive}，所在:${card.location ?? '未知'}）：${card.summary || '无摘要'}`;
    })
    .join('\n');

  const fastIssues = (fastCheckResult?.issues ?? []).filter(item => item.chapterPath === chapter.path);
  const fastSummary = fastIssues.length
    ? fastIssues.map(i => `- [${i.severity}/${i.rule}] ${i.title}：${i.evidence}`).join('\n')
    : '（第 1 层确定性快检 0 问题）';

  const system = [
    '你是 Yggdrasill 小说防吃书深度审校员（隔离子代理模式）。',
    '请仅基于以下截至当前时间锚点的确定性世界书事实，审查小说正文是否存在：人物性格/口吻走样（ooc）、POV 视点越界泄密（pov_leak）、时空逻辑矛盾（timeline/spatial）、设定与道具关系冲突（setting_conflict）或前后文衔接断裂（continuity）。',
    '注意：本提示词已严格剥离未来事件；请勿依据任何未给出的后续剧情做推测，仅对照已确立事实审校。',
    '若无问题，返回空 issues 列表并在 summary 中给出简短结论。严格按 JSON Schema 输出。',
    '输出语言要求：summary 以及每条 issues 的 title、excerpt、explanation、suggestion 必须使用与待审校章节正文相同的语言（英文章节返回英文审校说明，中文章节返回中文审校说明）。',
    '',
    `当前世界线：${resolvedWorldline ?? '主世界线'}`,
    `当前时间锚点：${resolvedTime}`,
    `当前地点：${anchor.location ?? '未指定'}${anchor.scene ? ` · ${anchor.scene}` : ''}`,
    `叙事视点：${povGroupId ? `${povGroupId}（限定 POV）` : '全知视角'}`,
    ...(anchor.whatIfPremise ? [`平行支线前提：${anchor.whatIfPremise}`] : []),
    '',
    '【已发生历史事件（截至锚点）】',
    occurredSummary || '（无）',
    '',
    '【相关人物当前状态】',
    characterSummary || '（无）',
    '',
    '【第 1 层确定性快检摘要（勿简单重复，聚焦语义与逻辑深校）】',
    fastSummary,
  ].join('\n');

  const user = [
    `章节路径：${chapter.path}`,
    `章节标题：${chapter.title}`,
    ...(chapter.outline ? [`章节梗概：${chapter.outline}`] : []),
    '【待审校正文】',
    stripAuthorComments(chapter.body) || '（正文为空）',
  ].join('\n\n');

  return {
    ok: true,
    chapterPath: chapter.path,
    anchor: {
      worldline: resolvedWorldline,
      time: resolvedTime,
      location: anchor.location,
      pov: povGroupId,
      excludedFutureEventCount: futureEvents.length,
    },
    messages: [
      {role: 'system', content: system},
      {role: 'user', content: user},
    ],
    schema,
    fastCheckSummary: {
      total: fastIssues.length,
      errors: fastIssues.filter(i => i.severity === 'error').length,
      warnings: fastIssues.filter(i => i.severity === 'warning').length,
    },
  };
}
