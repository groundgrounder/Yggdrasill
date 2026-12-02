// 酒馆内嵌只读世界树视图的数据投影与严格懒加载缓存模块。
// 零 DOM / jQuery / Node 依赖；构造阶段绝不执行图分析或引用索引，首次打开世界树时按需计算并缓存。
// 迷雾模式（revealAll === false）在数据返回前严格裁剪所有未确认事件、未登场角色、未生效分期档案与未探索条目。
import {analyzeEventTree, chainStructure, impactOf} from '../core/graph.mjs';
import {DEBUT_PREFIX} from '../core/contract.mjs';
import {
  groupDisplayName, hasGroupBasicInfo, resolveEffectiveBasicInfo, resolveEffectiveInitialAbility,
} from '../core/profiles.mjs';
import {playerID} from '../core/protocol.mjs';
import {buildReferenceIndex} from '../core/references.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {stringifyYaml} from '../core/yaml.mjs';
import {codepointCompare, has, isMap, isText, list, pairs} from '../core/utils.mjs';
import {isSealedPrehistory} from './view.mjs';

export const FOG_HINT_TEXT = '未至之境隐于迷雾，可在「设置」中开启全貌';

const ORDER = (left, right) => codepointCompare(String(left ?? ''), String(right ?? ''));
const FULL_STATUSES = Object.freeze(['已发生', '待登记', '候选', '已排除', '未触达', '不可达']);

const attempt = (fn, fallback = null) => {
  try { return fn(); }
  catch { return fallback; }
};

function shortTime(text, calendarPrefix) {
  if (!isText(text)) return '';
  return calendarPrefix ? text.replace(calendarPrefix, '') : text;
}

function eventTimeInfo(content, calendar) {
  const earliest = isMap(content?.触发时间) && isText(content.触发时间.最早) ? content.触发时间.最早 : null;
  const latest = isMap(content?.触发时间) && isText(content.触发时间.最晚) ? content.触发时间.最晚 : null;
  const from = calendar && earliest ? attempt(() => calendar.time(earliest), null) : null;
  const to = calendar && latest ? attempt(() => calendar.time(latest), null) : null;
  return {
    最早: earliest,
    最晚: latest,
    start: from ? from[0] : null,
    end: to ? to[1] : null,
  };
}

function formatYamlSafe(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value) && !value.length) return '';
  if (isMap(value) && !Object.keys(value).length) return '';
  return attempt(() => stringifyYaml(value).trim(), '');
}

function versionList(group) {
  const versions = list(group?.内容?.版本).filter(isMap);
  if (!versions.length) {
    return [{
      版本ID: group.id,
      显示名: isText(group?.内容?.显示名) ? group.内容.显示名 : group.id,
      别名: list(group?.内容?.别名).filter(isText),
      简介: null,
    }];
  }
  return versions.map(v => ({
    版本ID: v.版本ID,
    显示名: isText(v.显示名) ? v.显示名 : v.版本ID,
    别名: list(v.别名).filter(isText),
    简介: isText(v.简介) ? v.简介 : null,
  }));
}

function changeRowsForGroup(events, groupID) {
  const rows = [];
  for (const event of events) {
    for (const [branchIndex, branch] of list(event.内容?.分支).entries()) {
      if (!isMap(branch)) continue;
      for (const [changeIndex, change] of list(branch.变化).entries()) {
        if (!isMap(change) || !isText(change.路径)) continue;
        const parts = change.路径.split('.');
        if (parts[0] !== '角色' || parts[1] !== groupID) continue;
        rows.push({
          事件ID: event.id,
          事件标题: isText(event.内容?.事件标题) ? event.内容.事件标题 : event.id,
          分支ID: isText(branch.分支ID) ? branch.分支ID : `分支${branchIndex + 1}`,
          序号: changeIndex + 1,
          路径: change.路径,
          操作: change.操作 ?? null,
          值: has(change, '值') ? structuredClone(change.值) : null,
        });
      }
    }
  }
  rows.sort((a, b) => ORDER(a.事件ID, b.事件ID) || ORDER(a.分支ID, b.分支ID) || a.序号 - b.序号);
  return rows;
}

function buildStaticRelations(index) {
  const seen = new Set();
  const listOut = [];
  for (const ref of list(index?.references)) {
    if (ref.来源类型 !== '事件' || ref.目标类型 !== '事件') continue;
    if (!isText(ref.来源对象) || !isText(ref.目标对象)) continue;
    const from = ref.来源对象.slice(3);
    const to = ref.目标对象.slice(3);
    const sig = JSON.stringify([from, to, ref.字段, ref.引用种类, ref.极性 ?? null]);
    if (seen.has(sig)) continue;
    seen.add(sig);
    listOut.push({
      from,
      to,
      种类: ref.引用种类,
      极性: ref.极性 ?? null,
      字段: ref.字段 ?? '',
    });
  }
  listOut.sort((a, b) => ORDER(a.from, b.from) || ORDER(a.to, b.to)
    || ORDER(a.种类, b.种类) || ORDER(a.极性 ?? '', b.极性 ?? '') || ORDER(a.字段, b.字段));
  return listOut;
}

function formatProfileDoc(group, profile, decl) {
  const layered = hasGroupBasicInfo(group);
  const basic = resolveEffectiveBasicInfo(group, profile?.id, decl);
  const impression = isMap(profile?.角色印象) ? structuredClone(profile.角色印象) : null;
  const basicText = layered
    ? formatYamlSafe(basic)
    : (isText(profile?.原文?.基本信息) ? profile.原文.基本信息.trim() : formatYamlSafe(basic));
  const impressionText = isText(profile?.原文?.角色印象) ? profile.原文.角色印象.trim() : formatYamlSafe(impression);
  return {
    基本信息: basic,
    角色印象: impression,
    基本信息文本: basicText,
    角色印象文本: impressionText,
  };
}

function mergeTextList(...values) {
  const out = [];
  for (const value of values) {
    if (isText(value) && value.trim()) out.push(value.trim());
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (isText(item) && item.trim()) out.push(item.trim());
      }
    }
  }
  return [...new Set(out)];
}

export function createWorldTreeView({
  protocol,
  catalog,
  decl = {},
  analyze = analyzeEventTree,
  buildIndex = buildReferenceIndex,
} = {}) {
  let staticCache = null;
  let analyzeCount = 0;
  let indexCount = 0;

  function ensureStaticCache() {
    if (staticCache) return staticCache;

    const calendar = isMap(decl?.calendar) ? attempt(() => createCalendar(decl.calendar), null) : null;
    const calendarPrefix = isText(decl?.calendar?.前缀) ? decl.calendar.前缀 : '';

    analyzeCount += 1;
    const analysis = attempt(() => analyze(catalog, decl), {
      byID: new Map(),
      references: new Map(),
      reachable: new Set(),
      branchReachable: new Map(),
      issues: [],
    });

    indexCount += 1;
    const index = attempt(() => buildIndex(catalog, decl), {
      objects: [],
      references: [],
      issues: [],
      query: () => null,
    });

    const events = list(catalog?.events);
    const eventsByID = new Map(events.map(ev => [ev.id, ev]));
    const chains = list(catalog?.chains);
    const chainsByID = new Map(chains.map(ch => [ch.id, ch]));
    const groups = list(catalog?.groups);
    const groupsByID = new Map(groups.map(gr => [gr.id, gr]));

    const eventTimes = new Map(events.map(ev => [ev.id, eventTimeInfo(ev.内容, calendar)]));
    const compareEvents = (left, right) => {
      const lt = eventTimes.get(left.id)?.start ?? Infinity;
      const rt = eventTimes.get(right.id)?.start ?? Infinity;
      return (lt - rt) || ORDER(left.id, right.id);
    };

    const orderedEvents = [...events].sort(compareEvents);
    const eventChainMap = new Map(events.map(ev => [ev.id, []]));
    const chainedEventIDs = new Set();

    const chainInfos = [...chains].sort((a, b) => ORDER(a.id, b.id)).map(chain => {
      const members = list(chain.内容?.事件).filter(isText);
      const validMembers = members.filter(id => eventsByID.has(id));
      for (const id of validMembers) {
        chainedEventIDs.add(id);
        eventChainMap.get(id)?.push(chain.id);
      }
      const orderedMembers = [...validMembers].sort((a, b) => {
        const lt = eventTimes.get(a)?.start ?? Infinity;
        const rt = eventTimes.get(b)?.start ?? Infinity;
        return (lt - rt) || ORDER(a, b);
      });
      const struct = attempt(() => chainStructure(catalog, chain, analysis), {
        成员: validMembers,
        依赖: new Map(),
        起点: [],
        结局: [],
        结局可达: [],
        孤立成员: [],
      });
      return {
        chain,
        id: chain.id,
        概述: isText(chain.内容?.概述) ? chain.内容.概述 : '',
        orderedMembers,
        结局: list(chain.内容?.结局).filter(isMap).map(item => ({
          事件ID: isText(item.事件ID) ? item.事件ID : null,
          分支ID: isText(item.分支ID) ? item.分支ID : null,
        })),
        结构: {
          起点: list(struct.起点),
          结局可达: list(struct.结局可达).map(item => item?.事件ID ?? item),
          孤立成员: list(struct.孤立成员),
        },
      };
    });

    const independentEvents = orderedEvents.filter(ev => !chainedEventIDs.has(ev.id));
    const relations = buildStaticRelations(index);
    const relationsByEvent = new Map(events.map(ev => [ev.id, []]));
    for (const rel of relations) {
      if (relationsByEvent.has(rel.from)) relationsByEvent.get(rel.from).push(rel);
      if (rel.to !== rel.from && relationsByEvent.has(rel.to)) relationsByEvent.get(rel.to).push(rel);
    }

    const groupInfos = [...groups].sort((a, b) => ORDER(a.id, b.id)).map(group => {
      const content = isMap(group.内容) ? group.内容 : {};
      const versions = versionList(group);
      const regByID = new Map(list(content.档案).filter(isMap).filter(p => isText(p.档案ID)).map(p => [p.档案ID, p]));
      const profiles = list(group.档案).map(profile => {
        const reg = regByID.get(profile.id) ?? {};
        const docs = formatProfileDoc(group, profile, decl);
        const effectiveAbility = resolveEffectiveInitialAbility(group, profile.id, decl);
        return {
          档案ID: profile.id,
          适用版本: list(reg.适用版本).length ? list(reg.适用版本) : versions.map(v => v.版本ID),
          默认: reg.默认 === true,
          前置档案: isText(reg.前置档案) ? reg.前置档案 : null,
          生效条件: reg.生效条件 ?? null,
          生效条件文本: formatYamlSafe(reg.生效条件),
          初始能力: Object.keys(effectiveAbility).length ? effectiveAbility : null,
          初始装备: Array.isArray(reg.初始装备) ? structuredClone(reg.初始装备) : [],
          ...docs,
        };
      });
      return {
        group,
        id: group.id,
        显示名: isText(content.显示名) ? content.显示名 : group.id,
        别名: list(content.别名).filter(isText),
        角色包: isText(content.角色包) ? content.角色包 : null,
        分类: isText(content.分类) ? content.分类 : null,
        默认启用: content.默认启用 !== false,
        默认版本: isText(content.默认版本) ? content.默认版本 : group.id,
        初始化方式: isText(content.初始化方式) ? content.初始化方式 : null,
        初始所在: isText(content.初始所在) ? content.初始所在 : null,
        版本: versions,
        档案: profiles,
        事件变化: changeRowsForGroup(events, group.id),
      };
    });

    const libraries = [];
    const entriesByLib = new Map();
    for (const [libName, rawEntries] of pairs(catalog?.entries)) {
      const sorted = list(rawEntries).slice().sort((a, b) => ORDER(a.id, b.id));
      const map = new Map(sorted.map(entry => [entry.id, entry]));
      entriesByLib.set(libName, map);
      libraries.push({
        库名: libName,
        分法: decl?.libraries?.[libName]?.分法 ?? null,
        条目: sorted,
      });
    }
    libraries.sort((a, b) => ORDER(a.库名, b.库名));

    // 预索引：来源对象 -> 条目引用（供迷雾模式精准反查已确认事件与当前生效档案引用的条目）
    const entryRefsBySource = new Map();
    for (const ref of list(index?.references)) {
      if (ref.目标类型 !== '条目' || !isText(ref.来源对象) || !isText(ref.目标对象)) continue;
      if (!entryRefsBySource.has(ref.来源对象)) entryRefsBySource.set(ref.来源对象, []);
      entryRefsBySource.get(ref.来源对象).push(ref);
    }

    staticCache = {
      calendar,
      calendarPrefix,
      analysis,
      index,
      events,
      eventsByID,
      orderedEvents,
      eventTimes,
      eventChainMap,
      chainsByID,
      chainInfos,
      independentEvents,
      relations,
      relationsByEvent,
      groupsByID,
      groupInfos,
      libraries,
      entriesByLib,
      entryRefsBySource,
      impactCache: new Map(),
    };
    return staticCache;
  }

  function makeReadContext(state, cache) {
    const readView = state && protocol?.createReadView ? attempt(() => protocol.createReadView(state), null) : null;
    const rawEvents = isMap(state?.事件) ? state.事件 : {};
    const pid = playerID(state);
    const roleplayGroup = pid && pid !== '玩家' ? pid : null;
    const confirmedPresetIDs = new Set();
    const sealedPrehistoryIDs = new Set();
    const fogVisiblePresetIDs = new Set();
    const dynamicEvents = [];

    for (const [id, rec] of Object.entries(rawEvents)) {
      if (id.startsWith(DEBUT_PREFIX) || rec?.状态 !== 1) continue;
      if (cache.eventsByID.has(id)) {
        confirmedPresetIDs.add(id);
        const prehistory = isSealedPrehistory(cache.calendar, state, rec);
        if (prehistory) sealedPrehistoryIDs.add(id);
        if (!prehistory || (roleplayGroup && list(rec.实际参与者).includes(roleplayGroup))) {
          fogVisiblePresetIDs.add(id);
        }
      } else {
        const at = isText(rec.实际时间) ? rec.实际时间 : '';
        const atNum = cache.calendar && at ? (attempt(() => cache.calendar.time(at), null)?.[0] ?? Infinity) : Infinity;
        dynamicEvents.push({
          事件ID: id,
          事件标题: id,
          摘要: isText(rec.摘要) ? rec.摘要 : '',
          实际时间: at,
          实际时间简写: shortTime(at, cache.calendarPrefix),
          实际参与者: list(rec.实际参与者).filter(isText),
          结束事件串: isText(rec.结束事件串) ? rec.结束事件串 : null,
          地点: isText(rec.地点) ? rec.地点 : null,
          关键词: list(rec.关键词).filter(isText),
          本局状态: '已发生',
          动态: true,
          前史: false,
          _sort: atNum,
        });
      }
    }
    dynamicEvents.sort((a, b) => (a._sort - b._sort) || ORDER(a.事件ID, b.事件ID));

    const presentSet = new Set(readView ? attempt(() => readView.presentIDs(), []) : []);

    const nameOf = id => {
      if (id === '玩家') return isText(state?.开局?.玩家?.档案?.姓名) ? state.开局.玩家.档案.姓名 : '玩家';
      const group = cache.groupsByID.get(id);
      return group ? (groupDisplayName(group, state) ?? id) : id;
    };

    const eventRuntime = eventID => {
      const rawRec = Object.hasOwn(rawEvents, eventID) ? rawEvents[eventID] : null;
      const statusObj = readView ? attempt(() => readView.eventStatus(eventID), null) : null;
      const staticReachable = cache.analysis.reachable.has(eventID);

      if (rawRec?.状态 === 1) {
        return {
          本局状态: '已发生',
          实际时间: isText(rawRec.实际时间) ? rawRec.实际时间 : null,
          实际时间简写: shortTime(rawRec.实际时间, cache.calendarPrefix),
          所走分支: isText(rawRec.分支) ? rawRec.分支 : null,
          实际参与者: list(rawRec.实际参与者).filter(isText),
          候选分支: [],
          待登记分支: null,
          静态可达: staticReachable,
        };
      }
      if (statusObj?.状态 === '待登记') {
        return {
          本局状态: '待登记',
          实际时间: null,
          实际时间简写: '',
          所走分支: null,
          实际参与者: [],
          候选分支: [],
          待登记分支: isText(statusObj.分支ID) ? statusObj.分支ID : null,
          静态可达: staticReachable,
        };
      }
      if (statusObj?.状态 === '候选') {
        return {
          本局状态: '候选',
          实际时间: null,
          实际时间简写: '',
          所走分支: null,
          实际参与者: [],
          候选分支: list(statusObj.分支).filter(isText),
          待登记分支: null,
          静态可达: staticReachable,
        };
      }
      if (rawRec?.状态 === 2 || statusObj?.状态 === '已排除') {
        return {
          本局状态: '已排除',
          实际时间: null,
          实际时间简写: '',
          所走分支: null,
          实际参与者: [],
          候选分支: [],
          待登记分支: null,
          静态可达: staticReachable,
        };
      }
      return {
        本局状态: '未触达',
        实际时间: null,
        实际时间简写: '',
        所走分支: null,
        实际参与者: [],
        候选分支: [],
        待登记分支: null,
        静态可达: staticReachable,
      };
    };

    return {readView, rawEvents, confirmedPresetIDs, sealedPrehistoryIDs, fogVisiblePresetIDs, dynamicEvents, presentSet, roleplayGroup, nameOf, eventRuntime};
  }

  const fogEventTitle = (event, ctx) => {
    const rec = ctx.rawEvents[event.id];
    if (rec?.状态 === 1 && isText(rec.显示标题)) return rec.显示标题.trim();
    return isText(event.内容?.事件标题) ? event.内容.事件标题 : event.id;
  };

  function eventSummaryFog(event, ctx, cache, chainLabelMap = null) {
    const content = isMap(event.内容) ? event.内容 : {};
    const rec = ctx.rawEvents[event.id];
    const chosenBranch = list(content.分支).find(b => isMap(b) && b.分支ID === rec?.分支) ?? null;
    const summaryText = isText(chosenBranch?.事件概要) ? chosenBranch.事件概要 : (isText(content.事件概要) ? content.事件概要 : '');
    const coreParticipants = list(content.核心参与者).filter(isText);
    return {
      事件ID: event.id,
      事件标题: fogEventTitle(event, ctx),
      事件概要: summaryText,
      本局状态: '已发生',
      实际时间: isText(rec?.实际时间) ? rec.实际时间 : null,
      实际时间简写: shortTime(rec?.实际时间, cache.calendarPrefix),
      所走分支: isText(rec?.分支) ? rec.分支 : null,
      核心参与者: coreParticipants,
      核心参与者名: coreParticipants.map(ctx.nameOf),
      地点: list(content.地点).filter(isText),
      主类型: isText(content.主类型) ? content.主类型 : null,
      标签: list(content.标签).filter(isText),
      事件串: list(cache.eventChainMap.get(event.id)).map(id => chainLabelMap?.get(id) ?? id),
      动态: false,
      前史: ctx.sealedPrehistoryIDs.has(event.id),
    };
  }

  function eventSummaryFull(event, ctx, cache) {
    const content = isMap(event.内容) ? event.内容 : {};
    const rec = ctx.rawEvents[event.id];
    const displayTitle = rec?.状态 === 1 && isText(rec.显示标题) ? rec.显示标题.trim() : null;
    const time = cache.eventTimes.get(event.id) ?? {最早: null, 最晚: null, start: null, end: null};
    const rt = ctx.eventRuntime(event.id);
    const coreParticipants = list(content.核心参与者).filter(isText);
    return {
      事件ID: event.id,
      事件标题: isText(content.事件标题) ? content.事件标题 : event.id,
      显示标题: displayTitle,
      事件概要: isText(content.事件概要) ? content.事件概要 : '',
      主类型: isText(content.主类型) ? content.主类型 : null,
      标签: list(content.标签).filter(isText),
      事件结果: list(content.事件结果).filter(isText),
      触发时间: {
        最早: time.最早,
        最晚: time.最晚,
        最早简写: shortTime(time.最早, cache.calendarPrefix),
        最晚简写: shortTime(time.最晚, cache.calendarPrefix),
        start: time.start,
        end: time.end,
      },
      核心参与者: coreParticipants,
      核心参与者名: coreParticipants.map(ctx.nameOf),
      地点: list(content.地点).filter(isText),
      事件串: list(cache.eventChainMap.get(event.id)),
      本局状态: rt.本局状态,
      实际时间: rt.实际时间,
      实际时间简写: rt.实际时间简写,
      所走分支: rt.所走分支,
      候选分支: rt.候选分支,
      待登记分支: rt.待登记分支,
      静态可达: rt.静态可达,
      动态: false,
      前史: ctx.sealedPrehistoryIDs.has(event.id),
    };
  }

  function buildDiscoveredEntries(state, ctx, cache, visibleGroups) {
    const discovered = new Map(cache.libraries.map(lib => [lib.库名, new Set()]));
    const markEntry = (libName, entryID) => {
      const libMap = cache.entriesByLib.get(libName);
      if (!libMap || !isText(entryID) || !libMap.has(entryID)) return;
      const set = discovered.get(libName);
      if (!set || set.has(entryID)) return;
      set.add(entryID);
      // 沿上级链路向上展开（例如 地点 上级链）
      let cur = libMap.get(entryID);
      let guard = 0;
      while (cur && isText(cur.上级) && libMap.has(cur.上级) && guard++ <= libMap.size) {
        if (set.has(cur.上级)) break;
        set.add(cur.上级);
        cur = libMap.get(cur.上级);
      }
    };

    // 1. 当前地点及上级链
    if (isText(state?.世界?.当前地点?.地标)) markEntry('地点', state.世界.当前地点.地标);

    // 2. 自建玩家持有的装备、可用技能与能力集合条目
    const collectRoleEntries = roleID => {
      const run = state?.角色?.[roleID];
      if (isMap(run?.装备)) {
        for (const equipID of Object.keys(run.装备)) markEntry('装备', equipID);
      }
      if (ctx.readView) {
        for (const skillID of attempt(() => ctx.readView.availableSkills(roleID), [])) {
          markEntry('技能', skillID);
        }
        const ability = attempt(() => ctx.readView.currentAbility(roleID), null);
        if (isMap(ability)) {
          for (const [dimName, val] of Object.entries(ability)) {
            const dimDecl = decl?.ability?.维度?.[dimName];
            if (dimDecl?.类型 === '集合' && isText(dimDecl.成员?.条目库)) {
              for (const item of list(val)) markEntry(dimDecl.成员.条目库, item);
            }
          }
        }
      }
      if (isText(run?.所在)) markEntry('地点', run.所在);
    };

    if (state?.开局?.玩家?.模式 === '自建') collectRoleEntries('玩家');

    // 3. 已登场角色：所在、持有装备、可用技能、以及当前生效档案的正文/初始引用（绝不扫生效条件）
    for (const info of visibleGroups) {
      collectRoleEntries(info.角色组ID);
      if (isText(info.当前所在)) markEntry('地点', info.当前所在);
      const groupBasicFile = `角色/${info.角色组ID}/基本信息.txt`;
      for (const ref of list(cache.entryRefsBySource.get(`角色组:${info.角色组ID}`))) {
        if (ref.来源文件 !== groupBasicFile) continue;
        const parts = ref.目标对象.split(':');
        if (parts.length >= 3 && parts[0] === '条目') {
          markEntry(parts[1], parts.slice(2).join(':'));
        }
      }
      if (isText(info.当前生效档案ID)) {
        const sourceKey = `档案:${info.角色组ID}:${info.当前生效档案ID}`;
        for (const ref of list(cache.entryRefsBySource.get(sourceKey))) {
          if (typeof ref.字段 === 'string' && ref.字段.startsWith('生效条件')) continue;
          const parts = ref.目标对象.split(':');
          if (parts.length >= 3 && parts[0] === '条目') {
            markEntry(parts[1], parts.slice(2).join(':'));
          }
        }
      }
    }

    // 4. 迷雾可见的已确认事件（本局事件 + 扮演角色自身前史）：事件地点与所走分支关联条目引用（严禁扫门槛或未选分支）
    for (const eventID of ctx.fogVisiblePresetIDs) {
      const event = cache.eventsByID.get(eventID);
      const chosenBranch = ctx.rawEvents[eventID]?.分支 ?? null;
      for (const loc of list(event?.内容?.地点)) markEntry('地点', loc);
      const sourceKey = `事件:${eventID}`;
      for (const ref of list(cache.entryRefsBySource.get(sourceKey))) {
        const field = String(ref.字段 ?? '');
        if (field.startsWith('门槛')) continue;
        if (field.startsWith('分支.')) {
          if (!chosenBranch || !field.startsWith(`分支.${chosenBranch}.`)) continue;
          if (field.includes('.门槛')) continue;
        }
        const parts = ref.目标对象.split(':');
        if (parts.length >= 3 && parts[0] === '条目') {
          markEntry(parts[1], parts.slice(2).join(':'));
        }
      }
    }

    // 5. 动态事件发生地点
    for (const dyn of ctx.dynamicEvents) {
      if (isText(dyn.地点)) markEntry('地点', dyn.地点);
    }

    return discovered;
  }

  function buildRoleSummaryState(state, ctx, groupID) {
    const run = isMap(state?.角色?.[groupID]) ? state.角色[groupID] : {};
    const present = ctx.presentSet.has(groupID);
    const location = present && isText(state?.世界?.当前地点?.地标)
      ? state.世界.当前地点.地标
      : (isText(run.所在) ? run.所在 : null);
    const ability = ctx.readView ? attempt(() => ctx.readView.currentAbility(groupID), null) : null;
    const skills = ctx.readView ? attempt(() => ctx.readView.availableSkills(groupID), []) : [];
    const equip = isMap(run.装备)
      ? Object.entries(run.装备).map(([id, item]) => ({
        装备ID: id,
        状态: item?.状态 ?? null,
        位置: item?.位置 ?? null,
      }))
      : [];
    return {在场: present, 当前所在: location, 当前能力: ability, 可用技能: skills, 当前装备: equip};
  }

  function buildEntryItem(entry, discoveredFlag) {
    const content = isMap(entry.内容) ? structuredClone(entry.内容) : null;
    const text = isText(entry.原文) ? entry.原文.trim() : formatYamlSafe(content);
    return {
      条目ID: entry.id,
      层级目录: list(entry.层级目录),
      上级: entry.上级 ?? null,
      同名说明: entry.同名说明 === true,
      内容: content,
      正文文本: text,
      已探索: discoveredFlag,
    };
  }

  function buildLocalRelations(eventID, ctx, cache, revealAll) {
    const chosenBranch = ctx.rawEvents[eventID]?.分支 ?? null;
    const rels = list(cache.relationsByEvent.get(eventID));
    const upstream = [];
    const downstream = [];
    const exclusions = [];
    const linked = [];
    const seen = new Set();
    const hiddenNeighbors = new Set();

    const statusOf = id => {
      if (!revealAll) return '已发生';
      return ctx.eventRuntime(id).本局状态;
    };

    const pushOrFog = (bucket, targetID, meta) => {
      const targetEvent = cache.eventsByID.get(targetID);
      if (!targetEvent) return;
      if (!revealAll && !ctx.fogVisiblePresetIDs.has(targetID)) {
        hiddenNeighbors.add(`${meta.方向}:${targetID}`);
        return;
      }
      const key = `${meta.方向}|${targetID}|${meta.关系}|${meta.字段}`;
      if (seen.has(key)) return;
      seen.add(key);
      bucket.push({
        事件ID: targetID,
        事件标题: !revealAll
          ? fogEventTitle(targetEvent, ctx)
          : (isText(targetEvent.内容?.事件标题) ? targetEvent.内容.事件标题 : targetID),
        关系: meta.关系,
        方向: meta.方向,
        字段: revealAll ? meta.字段 : '',
        本局状态: statusOf(targetID),
      });
    };

    for (const rel of rels) {
      if (rel.from === eventID) {
        // 在迷雾模式下跳过来自未选分支的引用
        if (!revealAll && typeof rel.字段 === 'string' && rel.字段.startsWith('分支.')) {
          if (!chosenBranch || !rel.字段.startsWith(`分支.${chosenBranch}.`)) {
            if (!ctx.fogVisiblePresetIDs.has(rel.to)) hiddenNeighbors.add(`out:${rel.to}`);
            continue;
          }
        }
        if (rel.种类 === '事件确认' && rel.极性 === '正向') {
          pushOrFog(upstream, rel.to, {方向: '上游', 关系: '前置依赖', 字段: rel.字段});
        } else if (rel.种类 === '事件确认' && rel.极性 === '排斥') {
          pushOrFog(exclusions, rel.to, {方向: '排斥', 关系: '排斥目标', 字段: rel.字段});
        } else if (rel.种类 === '关联事件') {
          pushOrFog(linked, rel.to, {方向: '关联', 关系: '关联事件', 字段: rel.字段});
        }
      } else if (rel.to === eventID) {
        if (rel.种类 === '事件确认' && rel.极性 === '正向') {
          pushOrFog(downstream, rel.from, {方向: '下游', 关系: '后续事件', 字段: rel.字段});
        } else if (rel.种类 === '事件确认' && rel.极性 === '排斥') {
          pushOrFog(exclusions, rel.from, {方向: '被排斥', 关系: '排斥来源', 字段: rel.字段});
        } else if (rel.种类 === '关联事件') {
          pushOrFog(linked, rel.from, {方向: '被关联', 关系: '被关联于', 字段: rel.字段});
        }
      }
    }

    if (!revealAll) {
      return {
        上游前置: upstream,
        下游事件: downstream,
        排斥关系: exclusions,
        普通关联: linked,
        迷雾关联数: hiddenNeighbors.size,
      };
    }

    if (!cache.impactCache.has(eventID)) {
      cache.impactCache.set(eventID, attempt(() => impactOf(catalog, eventID), []));
    }
    const impactIDs = cache.impactCache.get(eventID);

    return {
      上游前置: upstream,
      下游事件: downstream,
      排斥关系: exclusions,
      普通关联: linked,
      影响下游: impactIDs.map(id => ({
        事件ID: id,
        事件标题: isText(cache.eventsByID.get(id)?.内容?.事件标题) ? cache.eventsByID.get(id).内容.事件标题 : id,
        本局状态: statusOf(id),
      })),
      迷雾关联数: 0,
    };
  }

  function snapshot(state = null, {revealAll = false} = {}) {
    const cache = ensureStaticCache();
    const full = revealAll === true;
    const ctx = makeReadContext(state, cache);

    // ---------- 1. 主树 ----------
    const chainViews = [];
    let hiddenChainCount = 0;

    if (!full) {
      const pendingChains = [];
      const chainLabelMap = new Map();
      const usedFogLabels = new Map();
      let anonSeq = 0;

      for (const info of cache.chainInfos) {
        const chainStatus = ctx.readView ? attempt(() => ctx.readView.chainStatus(info.id), null) : null;
        const fogVisibleMembers = info.orderedMembers.filter(id => ctx.fogVisiblePresetIDs.has(id));
        if (!fogVisibleMembers.length) {
          hiddenChainCount += 1;
          continue;
        }
        const resolvedStatus = chainStatus ?? '进行中';
        const isAnonymous = resolvedStatus !== '已结束';
        let label = info.id;
        if (isAnonymous) {
          anonSeq += 1;
          const firstEvent = cache.eventsByID.get(fogVisibleMembers[0]);
          const firstTitle = firstEvent ? fogEventTitle(firstEvent, ctx) : '';
          const baseLabel = firstTitle ? `进行中脉络 · ${firstTitle}` : `进行中脉络 #${anonSeq}`;
          const count = (usedFogLabels.get(baseLabel) ?? 0) + 1;
          usedFogLabels.set(baseLabel, count);
          label = count === 1 ? baseLabel : `${baseLabel} #${count}`;
        }
        chainLabelMap.set(info.id, label);
        pendingChains.push({info, fogVisibleMembers, resolvedStatus, isAnonymous, label});
      }

      for (const {info, fogVisibleMembers, resolvedStatus, isAnonymous, label} of pendingChains) {
        const fogCount = Math.max(0, info.orderedMembers.length - fogVisibleMembers.length);
        chainViews.push({
          事件串ID: label,
          显示标题: label,
          匿名事件串: isAnonymous,
          概述: info.概述,
          本局状态: resolvedStatus,
          已发生数: fogVisibleMembers.length,
          总数: info.orderedMembers.length,
          迷雾成员数: fogCount,
          迷雾占位文本: fogCount > 0 ? `未至之枝（另有 ${fogCount} 件隐于迷雾）` : '',
          事件: fogVisibleMembers.map(id => eventSummaryFog(cache.eventsByID.get(id), ctx, cache, chainLabelMap)),
        });
      }
    } else {
      for (const info of cache.chainInfos) {
        const chainStatus = ctx.readView ? attempt(() => ctx.readView.chainStatus(info.id), null) : null;
        const confirmedMembers = info.orderedMembers.filter(id => ctx.confirmedPresetIDs.has(id));
        chainViews.push({
          事件串ID: info.id,
          显示标题: info.id,
          概述: info.概述,
          本局状态: chainStatus ?? '未开始',
          已发生数: confirmedMembers.length,
          总数: info.orderedMembers.length,
          迷雾成员数: 0,
          迷雾占位文本: '',
          结局: info.结局,
          结构: info.结构,
          事件: info.orderedMembers.map(id => eventSummaryFull(cache.eventsByID.get(id), ctx, cache)),
        });
      }
    }

    let independentViews;
    let fogIndependentCount = 0;
    if (!full) {
      const visibleInd = cache.independentEvents.filter(ev => ctx.fogVisiblePresetIDs.has(ev.id));
      fogIndependentCount = Math.max(0, cache.independentEvents.length - visibleInd.length);
      independentViews = visibleInd.map(ev => eventSummaryFog(ev, ctx, cache));
    } else {
      independentViews = cache.independentEvents.map(ev => eventSummaryFull(ev, ctx, cache));
    }

    const dynamicViews = ctx.dynamicEvents.map(({_sort, ...item}) => item);

    // ---------- 2. 角色图鉴 ----------
    const visibleRoleViews = [];
    let appearedCount = 0;

    for (const info of cache.groupInfos) {
      const enabled = ctx.readView ? ctx.readView.enabled(info.id) : (state?.开局?.角色组?.[info.id]?.启用 ?? info.默认启用);
      const initialized = state?.角色?.[info.id]?.已初始化 === true;
      const isRoleplay = ctx.roleplayGroup === info.id;
      const present = ctx.presentSet.has(info.id);
      const appeared = Boolean(enabled && (initialized || isRoleplay || present));
      if (appeared) appearedCount += 1;

      const versionID = state?.开局?.角色组?.[info.id]?.版本ID ?? info.默认版本;
      const activeProfileRes = enabled && ctx.readView ? attempt(() => ctx.readView.resolveProfile(info.id), null) : null;
      const activeProfileID = activeProfileRes?.结果 === '成立' ? activeProfileRes.档案ID : null;
      const runSummary = buildRoleSummaryState(state, ctx, info.id);
      const currentVersion = info.版本.find(v => v.版本ID === versionID) ?? info.版本[0];

      if (!full) {
        if (!appeared) continue;
        const activeProfile = info.档案.find(p => p.档案ID === activeProfileID)
          ?? info.档案.find(p => p.默认 === true && p.适用版本.includes(versionID))
          ?? info.档案[0]
          ?? null;
        visibleRoleViews.push({
          角色组ID: info.id,
          显示名: currentVersion?.显示名 ?? info.显示名,
          别名: currentVersion?.别名?.length ? currentVersion.别名 : info.别名,
          分类: info.分类,
          角色包: info.角色包,
          本局启用: true,
          已初始化: initialized,
          扮演中: isRoleplay,
          ...runSummary,
          当前生效档案ID: activeProfile?.档案ID ?? null,
          档案: activeProfile ? [{
            档案ID: activeProfile.档案ID,
            当前生效: true,
            基本信息: activeProfile.基本信息,
            角色印象: activeProfile.角色印象,
            基本信息文本: activeProfile.基本信息文本,
            角色印象文本: activeProfile.角色印象文本,
          }] : [],
        });
      } else {
        visibleRoleViews.push({
          角色组ID: info.id,
          显示名: currentVersion?.显示名 ?? info.显示名,
          基础显示名: info.显示名,
          别名: info.别名,
          分类: info.分类,
          角色包: info.角色包,
          默认启用: info.默认启用,
          默认版本: info.默认版本,
          初始化方式: info.初始化方式,
          初始所在: info.初始所在,
          本局启用: Boolean(enabled),
          当前版本: versionID,
          已初始化: initialized,
          已登场: appeared,
          扮演中: isRoleplay,
          ...runSummary,
          当前生效档案ID: activeProfileID,
          版本: info.版本,
          档案: info.档案.map(p => ({
            ...p,
            当前生效: activeProfileID === p.档案ID,
          })),
          事件变化: info.事件变化,
        });
      }
    }

    // ---------- 3. 条目图鉴 ----------
    const discoveredForRoles = full
      ? visibleRoleViews.filter(r => r.已登场)
      : visibleRoleViews;
    const discoveredMap = buildDiscoveredEntries(state, ctx, cache, discoveredForRoles);

    const libraryViews = [];
    let totalEntries = 0;
    let totalDiscovered = 0;

    for (const lib of cache.libraries) {
      const discoveredSet = discoveredMap.get(lib.库名) ?? new Set();
      totalEntries += lib.条目.length;
      totalDiscovered += discoveredSet.size;
      const items = full
        ? lib.条目.map(entry => buildEntryItem(entry, discoveredSet.has(entry.id)))
        : lib.条目.filter(entry => discoveredSet.has(entry.id)).map(entry => buildEntryItem(entry, true));
      libraryViews.push({
        库名: lib.库名,
        分法: lib.分法,
        总数: lib.条目.length,
        已探索: discoveredSet.size,
        迷雾条目数: Math.max(0, lib.条目.length - discoveredSet.size),
        探索进度文本: `已探索 ${discoveredSet.size} / 共 ${lib.条目.length}`,
        条目: items,
      });
    }

    // ---------- 4. 筛选项（迷雾模式下仅取已公开的可见集合，绝不泄露未来项） ----------
    const visibleEvents = [
      ...chainViews.flatMap(ch => ch.事件),
      ...independentViews,
    ];
    const participantSet = new Set();
    const mainTypeSet = new Set();
    for (const ev of visibleEvents) {
      for (const p of ev.核心参与者) participantSet.add(p);
      if (isText(ev.主类型)) mainTypeSet.add(ev.主类型);
    }
    const roleCategories = [...new Set(visibleRoleViews.map(r => r.分类).filter(isText))].sort(ORDER);
    const rolePacks = [...new Set(visibleRoleViews.map(r => r.角色包).filter(isText))].sort(ORDER);

    const placeObj = state?.世界?.当前地点;
    const currentPlace = isMap(placeObj) && isText(placeObj.地标)
      ? `${placeObj.地标}${isText(placeObj.场景) ? `·${placeObj.场景}` : ''}`
      : '';

    const visibleConfirmedCount = full ? ctx.confirmedPresetIDs.size : ctx.fogVisiblePresetIDs.size;
    return {
      全貌: full,
      迷雾提示: full ? '' : FOG_HINT_TEXT,
      当前时间: isText(state?.世界?.当前时间) ? state.世界.当前时间 : '',
      当前地点: currentPlace,
      世界线: isText(state?.开局?.世界线) ? state.开局.世界线 : null,
      摘要: {
        事件总数: cache.events.length,
        已发生数: visibleConfirmedCount,
        动态事件数: dynamicViews.length,
        迷雾事件数: Math.max(0, cache.events.length - visibleConfirmedCount),
        事件串总数: cache.chainInfos.length,
        角色总数: cache.groupInfos.length,
        已登场角色数: appearedCount,
        条目总数: totalEntries,
        已探索条目数: totalDiscovered,
      },
      主树: {
        事件串: chainViews,
        独立事件: independentViews,
        动态事件: dynamicViews,
        隐藏事件串数: hiddenChainCount,
        迷雾独立事件数: fogIndependentCount,
      },
      筛选项: {
        事件串: chainViews.map(ch => ch.事件串ID),
        参与者: [...participantSet].sort(ORDER).map(id => ({id, 显示名: ctx.nameOf(id)})),
        主类型: [...mainTypeSet].sort(ORDER),
        状态: full ? [...FULL_STATUSES] : ['已发生'],
      },
      角色图鉴: {
        角色组: visibleRoleViews,
        总数: cache.groupInfos.length,
        已登场数: appearedCount,
        迷雾角色数: Math.max(0, cache.groupInfos.length - appearedCount),
        分类列表: roleCategories,
        角色包列表: rolePacks,
      },
      条目图鉴: {
        库: libraryViews,
        总数: totalEntries,
        已探索数: totalDiscovered,
      },
    };
  }

  function eventDetail(state, eventID, {revealAll = false} = {}) {
    if (!isText(eventID) || eventID.startsWith(DEBUT_PREFIX)) return null;
    const cache = ensureStaticCache();
    const full = revealAll === true;
    const ctx = makeReadContext(state, cache);

    // 1. 动态事件
    if (!cache.eventsByID.has(eventID)) {
      const dyn = ctx.dynamicEvents.find(item => item.事件ID === eventID);
      if (!dyn) return null;
      const {_sort, ...rest} = dyn;
      return {
        ...rest,
        全貌: full,
        核心参与者名: rest.实际参与者.map(ctx.nameOf),
        局部关系: {上游前置: [], 下游事件: [], 排斥关系: [], 普通关联: [], 迷雾关联数: 0, ...(full ? {影响下游: []} : {})},
      };
    }

    const event = cache.eventsByID.get(eventID);
    const content = isMap(event.内容) ? event.内容 : {};
    const rec = ctx.rawEvents[eventID] ?? null;

    // 迷雾红线：未确认事件及隐藏的封卷前史严禁返回详情
    if (!full) {
      if (!ctx.fogVisiblePresetIDs.has(event.id)) return null;
      const chosenBranch = list(content.分支).find(b => isMap(b) && b.分支ID === rec.分支) ?? null;
      const summaryText = isText(chosenBranch?.事件概要) ? chosenBranch.事件概要 : (isText(content.事件概要) ? content.事件概要 : '');
      const impactText = isText(chosenBranch?.影响范围) ? chosenBranch.影响范围 : (isText(content.影响范围) ? content.影响范围 : '');
      const publicInfo = mergeTextList(content.公开信息, chosenBranch?.公开信息);
      const coreParticipants = list(content.核心参与者).filter(isText);
      const actualParticipants = list(rec.实际参与者).filter(isText);

      return {
        全貌: false,
        动态: false,
        前史: ctx.sealedPrehistoryIDs.has(event.id),
        事件ID: event.id,
        事件标题: fogEventTitle(event, ctx),
        本局状态: '已发生',
        实际时间: isText(rec.实际时间) ? rec.实际时间 : null,
        实际时间简写: shortTime(rec.实际时间, cache.calendarPrefix),
        所走分支: isText(rec.分支) ? rec.分支 : null,
        分支结果: isText(chosenBranch?.分支结果) ? chosenBranch.分支结果 : '',
        核心参与者: coreParticipants,
        核心参与者名: coreParticipants.map(ctx.nameOf),
        实际参与者: actualParticipants,
        实际参与者名: actualParticipants.map(ctx.nameOf),
        地点: list(content.地点).filter(isText),
        主类型: isText(content.主类型) ? content.主类型 : null,
        标签: list(content.标签).filter(isText),
        事件结果: list(content.事件结果).filter(isText),
        影响范围: impactText,
        事件概要: summaryText,
        公开信息: publicInfo,
        局部关系: buildLocalRelations(event.id, ctx, cache, false),
      };
    }

    // 全貌模式：完整元数据、隐秘信息、门槛、全部分支、变化表、角色位置与局部上下游关系
    const rt = ctx.eventRuntime(event.id);
    const time = cache.eventTimes.get(event.id) ?? {最早: null, 最晚: null, start: null, end: null};
    const branchReachSet = cache.analysis.branchReachable?.get?.(event.id) ?? new Set();
    const coreParticipants = list(content.核心参与者).filter(isText);
    const actualParticipants = rt.实际参与者;

    const branches = list(content.分支).filter(isMap).map(branch => ({
      分支ID: isText(branch.分支ID) ? branch.分支ID : '',
      是否当前分支: Boolean(rt.所走分支 && branch.分支ID === rt.所走分支),
      是否默认分支: branch.分支ID === content.默认分支,
      分支可达: branchReachSet.has(branch.分支ID),
      分支条件: isText(branch.分支条件) ? branch.分支条件 : '',
      门槛: branch.门槛 ?? null,
      门槛文本: formatYamlSafe(branch.门槛),
      分支结果: isText(branch.分支结果) ? branch.分支结果 : '',
      事件概要: isText(branch.事件概要) ? branch.事件概要 : '',
      影响范围: isText(branch.影响范围) ? branch.影响范围 : '',
      公开信息: mergeTextList(branch.公开信息),
      隐秘信息: mergeTextList(branch.隐秘信息),
      变化: list(branch.变化).filter(isMap).map(ch => structuredClone(ch)),
      变化文本: formatYamlSafe(list(branch.变化).filter(isMap)),
    }));

    const positions = list(event.角色位置).map(pos => {
      const pc = isMap(pos.内容) ? pos.内容 : {};
      const gid = isText(pc.角色组ID) ? pc.角色组ID : (isText(pos.角色组ID) ? pos.角色组ID : '');
      return {
        角色组ID: gid,
        角色名: gid ? ctx.nameOf(gid) : '',
        角色定位: isText(pc.角色定位) ? pc.角色定位 : '',
        角色概要: isText(pc.角色概要) ? pc.角色概要 : '',
        适用分支: list(pc.适用分支).filter(isText),
        角色知情: isText(pc.角色知情) ? pc.角色知情 : formatYamlSafe(pc.角色知情),
        主观记忆: isText(pc.主观记忆) ? pc.主观记忆 : formatYamlSafe(pc.主观记忆),
      };
    });

    const issues = list(cache.analysis.issues).filter(item => item?.文件 === event.文件
      || (isText(item?.说明) && item.说明.includes(event.id)));

    return {
      全貌: true,
      动态: false,
      前史: ctx.sealedPrehistoryIDs.has(event.id),
      事件ID: event.id,
      事件标题: isText(content.事件标题) ? content.事件标题 : event.id,
      显示标题: rec?.状态 === 1 && isText(rec.显示标题) ? rec.显示标题.trim() : null,
      本局状态: rt.本局状态,
      实际时间: rt.实际时间,
      实际时间简写: rt.实际时间简写,
      所走分支: rt.所走分支,
      候选分支: rt.候选分支,
      待登记分支: rt.待登记分支,
      触发时间: {
        最早: time.最早,
        最晚: time.最晚,
        最早简写: shortTime(time.最早, cache.calendarPrefix),
        最晚简写: shortTime(time.最晚, cache.calendarPrefix),
      },
      地点: list(content.地点).filter(isText),
      核心参与者: coreParticipants,
      核心参与者名: coreParticipants.map(ctx.nameOf),
      实际参与者: actualParticipants,
      实际参与者名: actualParticipants.map(ctx.nameOf),
      主类型: isText(content.主类型) ? content.主类型 : null,
      标签: list(content.标签).filter(isText),
      事件结果: list(content.事件结果).filter(isText),
      确认策略: isText(content.确认策略) ? content.确认策略 : null,
      影响范围: isText(content.影响范围) ? content.影响范围 : '',
      事件概要: isText(content.事件概要) ? content.事件概要 : '',
      叙事条件: isText(content.叙事条件) ? content.叙事条件 : formatYamlSafe(content.叙事条件),
      公开信息: mergeTextList(content.公开信息),
      隐秘信息: mergeTextList(content.隐秘信息),
      门槛: content.门槛 ?? null,
      门槛文本: formatYamlSafe(content.门槛),
      默认分支: isText(content.默认分支) ? content.默认分支 : null,
      分支: branches,
      角色位置: positions,
      所属事件串: list(cache.eventChainMap.get(event.id)),
      静态可达: rt.静态可达,
      结构异常: issues,
      局部关系: buildLocalRelations(event.id, ctx, cache, true),
    };
  }

  return Object.freeze({
    snapshot,
    eventDetail,
    isLoaded: () => staticCache !== null,
    stats: () => ({loaded: staticCache !== null, analyzeCount, indexCount}),
  });
}

// 纯函数：对 snapshot.主树 执行关键词搜索与多维筛选，便于 UI 与单测共用同一套口径。
export function filterTreeSnapshot(snap, {
  query = '',
  chain = '',
  participant = '',
  mainType = '',
  status = '',
} = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  const matchEvent = ev => {
    if (participant && !list(ev.核心参与者).includes(participant) && !list(ev.实际参与者).includes(participant)) {
      return false;
    }
    if (mainType && ev.主类型 !== mainType) return false;
    if (status) {
      if (status === '不可达') {
        if (ev.静态可达 !== false) return false;
      } else if (ev.本局状态 !== status) {
        return false;
      }
    }
    if (q) {
      const haystack = [
        ev.事件ID,
        ev.事件标题,
        ev.显示标题,
        ev.事件概要,
        ev.摘要,
        ...list(ev.核心参与者),
        ...list(ev.核心参与者名),
        ...list(ev.实际参与者),
        ...list(ev.标签),
        ...(isText(ev.地点) ? [ev.地点] : list(ev.地点)),
        ...list(ev.关键词),
      ].filter(Boolean).join('\n').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  };

  const hasFilter = Boolean(q || chain || participant || mainType || status);
  const chains = [];
  if (chain !== '__independent__' && chain !== '__dynamic__') {
    for (const ch of list(snap?.主树?.事件串)) {
      if (chain && ch.事件串ID !== chain) continue;
      const matched = list(ch.事件).filter(matchEvent);
      if (hasFilter && !matched.length && (!q || !`${ch.事件串ID}\n${ch.显示标题 ?? ''}\n${ch.概述}`.toLowerCase().includes(q))) continue;
      chains.push({...ch, 事件: matched});
    }
  }

  const independent = (chain && chain !== '__independent__')
    ? []
    : list(snap?.主树?.独立事件).filter(matchEvent);

  const dynamic = (chain && chain !== '__dynamic__') || mainType || (status && status !== '已发生')
    ? []
    : list(snap?.主树?.动态事件).filter(matchEvent);

  return {
    事件串: chains,
    独立事件: independent,
    动态事件: dynamic,
    匹配事件总数: chains.reduce((sum, ch) => sum + ch.事件.length, 0) + independent.length + dynamic.length,
    已筛选: hasFilter,
  };
}
