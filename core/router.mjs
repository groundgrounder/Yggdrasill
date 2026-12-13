import {buildSpatialGraph, renderLocationSlice} from './spatial.mjs';
import {LOCATION_SPATIAL_FIELDS, DEBUT_PREFIX, FORESHADOW_DUE_WINDOW_DAYS, PROFILE_FIELDS} from './contract.mjs';
import {evaluateCondition} from './conditions.mjs';
import {createCalendar} from './calendar.mjs';
import {protocolText, containerText, worldOverview, trimNewlines} from './text.mjs';
import {normalizeSettings, readSettings} from './settings.mjs';
import {createProtocol, isPlayerControlled, ProtocolError} from './protocol.mjs';
import {groupDisplayName, resolveEffectiveProfile} from './profiles.mjs';
import {compileWorldbook} from './catalog.mjs';
import {stringifyYaml} from './yaml.mjs';
import {codepointCompare, freeze, has, isMap, isText, list, pairs} from './utils.mjs';
import {fileURLToPath} from 'node:url';

export const DEFAULT_TAGS = freeze({协议: '协议', 世界概况: '世界概况', 世界状态: '世界状态', 在场角色: '在场角色',
  被提及角色: '被提及角色', 条目: '条目', 事件: '事件', 回溯锚点: '回溯锚点', 回溯记忆: '回溯记忆'});

const clone = value => structuredClone(value);
const chars = value => [...JSON.stringify(value)].length;
const nonempty = value => value !== undefined && value !== null && value !== ''
  && (!Array.isArray(value) || value.length > 0) && (!isMap(value) || Object.keys(value).length > 0);
const pick = (value, keys) => Object.fromEntries(keys.filter(key => has(value, key) && nonempty(value[key]))
  .map(key => [key, clone(value[key])]));
const atCompare = (a, b) => a.消息序号 - b.消息序号 || a.字符位置 - b.字符位置;
const byID = (a, b) => codepointCompare(a.id, b.id);

export function isSealedPrehistory(calendar, state, record) {
  if (!calendar || !record || record.状态 !== 1) return false;
  const openRange = calendar.time(state?.开局?.开局时间);
  const recRange = calendar.time(record.实际时间);
  return Boolean(openRange && recRange && recRange[1] <= openRange[0]);
}

function profileFields(value, fields) {
  return Object.fromEntries(pairs(fields).filter(([key]) => has(value, key) && value[key] != null).map(([key, schema]) => {
    const item = value[key];
    return [key, schema.子字段 ? profileFields(item, schema.子字段) : schema.映射
      ? Object.fromEntries(pairs(item).map(([name, child]) => [name, profileFields({值: child}, {值: schema.映射.值}).值]))
      : clone(item)];
  }));
}

function groupIdentity(group, state) {
  const version = list(group.内容?.版本).find(item => item.版本ID === state?.开局?.角色组?.[group.id]?.版本ID);
  const aliases = [...new Set([...list(group.内容?.别名), ...list(version?.别名)])];
  return {角色组ID: group.id, 显示名: groupDisplayName(group, state) ?? group.id, ...(aliases.length ? {别名: aliases} : {})};
}

function playerIdentity(router, state, id) {
  if (id === '玩家') {
    const name = state?.开局?.玩家?.档案?.姓名;
    return {角色组ID: '玩家', 显示名: isText(name) ? name : '玩家'};
  }
  const group = router.groups.find(item => item.id === id);
  if (!group) return {角色组ID: id, 显示名: id};
  return pick(groupIdentity(group, state), ['角色组ID', '显示名']);
}

export function createRouter({catalog, decl, protocol, settings = {}, templates, bookkeeping = false}) {
  if (!isMap(catalog) || !isMap(decl) || typeof protocol?.createReadView !== 'function')
    throw new ProtocolError('协议.参数', '路由需要目录、声明与协议');
  const source = freeze(clone(catalog)), declaration = freeze(clone(decl));
  const isBookkeeping = bookkeeping === true;
  return Object.freeze({catalog: source, decl: declaration, protocol, settings: freeze(normalizeSettings(settings, declaration.libraries)),
    spatial: buildSpatialGraph(source, declaration), bookkeeping: isBookkeeping,
    text: protocolText({catalog: source, decl: declaration, templates, bookkeeping: isBookkeeping}), overview: containerText(source, '世界概况'),
    calendar: createCalendar(declaration.calendar), groups: [...source.groups].sort(byID),
    entries: new Map(pairs(source.entries).map(([name, entries]) => [name, new Map(entries.map(entry => [entry.id, entry]))])),
    events: new Map(source.events.map(event => [event.id, event])),
    descriptions: new Map(source.descriptions.map(record => [record.文件, record])),
    eventChains: new Map(source.chains.flatMap(chain => list(chain.内容?.事件).map(id => [id, chain.id]))),
  });
}

function firstHit(messages, windowSize, terms) {
  for (let index = Math.max(0, messages.length - windowSize); index < messages.length; index++) {
    const positions = [...new Set(terms)].filter(term => typeof term === 'string' && term.length)
      .map(term => messages[index].indexOf(term)).filter(position => position >= 0);
    if (positions.length) return {消息序号: index + 1, 字符位置: [...messages[index].slice(0, Math.min(...positions))].length + 1};
  }
  return null;
}

function findMentions(router, state, messages) {
  const first = terms => firstHit(messages, router.settings.提及窗口, terms);
  const roles = router.groups.map(group => {
    const version = list(group.内容?.版本).find(item => item.版本ID === state?.开局?.角色组?.[group.id]?.版本ID);
    const position = first([group.内容?.显示名 ?? group.id, ...list(group.内容?.别名), version?.显示名, ...list(version?.别名)]);
    return position && {角色组ID: group.id, 首次出现: position};
  }).filter(Boolean).sort((a, b) => atCompare(a.首次出现, b.首次出现) || codepointCompare(a.角色组ID, b.角色组ID));
  const entries = [...router.entries].flatMap(([name, entries], order) => [...entries.values()].map(entry => {
    const position = first([entry.id, entry.内容?.名称 ?? entry.id]);
    return position && {库名: name, 条目ID: entry.id, 首次出现: position, order};
  })).filter(Boolean).sort((a, b) => atCompare(a.首次出现, b.首次出现) || a.order - b.order || codepointCompare(a.条目ID, b.条目ID))
    .map(({order, ...item}) => item);
  const events = [...router.events.values()].map(event => {
    const rec = state?.事件?.[event.id];
    const displayTitle = rec?.状态 === 1 && isText(rec.显示标题) ? rec.显示标题 : null;
    const position = first([event.id, event.内容?.事件标题 ?? event.id, displayTitle]);
    return position && {事件ID: event.id, 首次出现: position};
  }).filter(Boolean);
  for (const [id, record] of pairs(state?.事件)) if (!router.events.has(id) && !id.startsWith(DEBUT_PREFIX) && record.状态 === 1) {
    const position = first([id, ...list(record.关键词)]);
    if (position) events.push({事件ID: id, 首次出现: position});
  }
  events.sort((a, b) => atCompare(a.首次出现, b.首次出现) || codepointCompare(a.事件ID, b.事件ID));
  return {角色组: roles, 条目: entries, 事件: events, 未启用: []};
}

function locationChain(router, state, anomalies) {
  const id = state?.世界?.当前地点?.地标;
  if (!id) return [];
  const locations = router.entries.get('地点'), result = [], seen = new Set();
  let current = locations?.get(id);
  if (!current) anomalies.push({类型: '地点异常', 地点ID: id, 说明: '当前地点不在地点库中'});
  while (current && !seen.has(current.id)) {
    result.push(current.id); seen.add(current.id);
    current = locations.get(current.上级);
  }
  return result;
}

function presentCharacters(router, view, present, anomalies, mentions) {
  const state = view.state, entries = [], initialization = [];
  const customEquipMap = new Map(list(state?.开局?.玩家?.自定义装备).map(item => [item.名称, item.说明]));
  const playerCustomSkills = list(state?.开局?.玩家?.自定义技能);
  for (const id of present) {
    const controlled = isPlayerControlled(state, id);
    const group = id === '玩家' ? null : router.groups.find(item => item.id === id);
    const identity = id === '玩家' ? playerIdentity(router, state, '玩家')
      : pick(groupIdentity(group, state), ['角色组ID', '显示名']);
    let profile;
    if (id === '玩家') profile = clone(state?.开局?.玩家?.档案 ?? {});
    else {
      const resolved = view.resolveProfile(id);
      const effective = resolved.结果 === '成立'
        ? resolveEffectiveProfile(group, resolved.档案ID, router.decl)
        : null;
      if (resolved.结果 !== '成立' || !isMap(effective?.基本信息) || !isMap(effective?.角色印象)) {
        entries.push({id, identity: {...identity, ...(controlled ? {玩家扮演: true} : {})}, form: '异常'});
        anomalies.push({类型: resolved.结果 === '冲突' ? '档案冲突' : '档案异常', 角色组ID: id,
          ...resolved, 说明: '当前档案不能用于上下文'});
        continue;
      }
      profile = Object.fromEntries(['基本信息', '角色印象'].map(kind => [kind,
        profileFields(effective[kind], {...PROFILE_FIELDS[kind], ...router.decl.textRules?.档案追加字段?.[kind]})]));
      const supplements = profile.基本信息.能力特征?.技能补充;
      if (Array.isArray(supplements)) profile.基本信息.能力特征.技能补充 = supplements
        .filter(item => view.availableSkills(id).includes(item.技能ID))
        .map(item => pick(item, ['技能ID', '个体表现', '个体限制']));
      const preview = view.initializationPreview(id);
      if (group.内容?.初始化方式 !== '出场自动' && preview) initialization.push({角色组ID: id, ...preview});
    }
    const birth = id === '玩家' ? profile.出生年 : profile.基本信息.出生年;
    const currentYear = router.calendar.year(state?.世界?.当前时间), birthYear = router.calendar.year(birth);
    const roleState = state?.角色?.[id];
    const run = pick(roleState, [...Object.keys(router.decl.variables.角色), '装备', '体貌变化']);
    if (roleState?.存亡 && roleState.存亡 !== '存续') run.存亡 = roleState.存亡;
    const heldCustom = Object.keys(state?.角色?.[id]?.装备 ?? {}).filter(key => customEquipMap.has(key))
      .map(名称 => ({名称, 说明: customEquipMap.get(名称)}));
    const full = {...identity, ...(currentYear !== null && birthYear !== null && currentYear >= birthYear ? {年龄: currentYear - birthYear} : {}),
      ...(controlled ? {玩家扮演: true} : {}),
      档案: profile, 当前能力: view.currentAbility(id), 可用技能: view.availableSkills(id),
      ...(controlled && playerCustomSkills.length ? {自定义技能: clone(playerCustomSkills)} : {}),
      ...(nonempty(run) ? {本局状态: run} : {}),
      ...(heldCustom.length ? {自定义装备: heldCustom} : {})};
    entries.push({id, full});
  }

  // 分级压缩：按「玩家 > 最近提及 > 码点」逐人分配完整、精简或最小，最终仍按在场规范顺序输出。
  const budget = router.settings.在场角色, selfID = view.playerID();
  const presentPlayerID = selfID && present.includes(selfID) ? selfID : null;
  const mentioned = list(mentions?.角色组).map(item => item.角色组ID).filter(id => present.includes(id) && id !== presentPlayerID);
  const priority = [...new Set([presentPlayerID, ...mentioned, ...[...present].sort(codepointCompare)].filter(id => id !== null && present.includes(id)))];
  const byID = new Map(entries.map(entry => [entry.id, entry])), chosen = new Map();
  let complete = 0, used = 0;
  for (const id of priority) {
    const entry = byID.get(id);
    if (entry.form === '异常') {
      const size = chars(entry.identity);
      chosen.set(id, {form: '异常', item: entry.identity, size}); used += size;
      continue;
    }
    const full = entry.full, simple = compactCharacter(entry), minimal = minimalCharacter(entry);
    let form, item;
    if (complete < budget.完整人数 && used + chars(full) <= budget.字符) { form = '完整'; item = full; complete += 1; }
    else if (used + chars(simple) <= budget.字符) { form = '精简'; item = simple; }
    else { form = '最小'; item = minimal; }
    const size = chars(item);
    chosen.set(id, {form, item, size}); used += size;
  }
  const characters = [], selected = [];
  for (const id of present) {
    const choice = chosen.get(id);
    characters.push(choice.item);
    selected.push({角色组ID: id, 形式: choice.form, 字符: choice.size});
  }
  return {characters, initialization, present: {选入: selected, 字符: used}};
}

function compactCharacter({id, full}) {
  const profile = id === '玩家' ? pick(full.档案, ['姓名', '称号', '性别', '种族'])
    : {基本信息: pick(full.档案?.基本信息, ['姓名', '称号', '性别', '种族']),
      角色印象: pick(full.档案?.角色印象, ['核心身份', '表现禁区'])};
  const compact = id === '玩家' ? profile
    : {...(nonempty(profile.基本信息) ? {基本信息: profile.基本信息} : {}),
      ...(nonempty(profile.角色印象) ? {角色印象: profile.角色印象} : {})};
  return {角色组ID: full.角色组ID, 显示名: full.显示名, ...(has(full, '年龄') ? {年龄: full.年龄} : {}),
    ...(has(full, '玩家扮演') ? {玩家扮演: full.玩家扮演} : {}),
    ...(id === '玩家' && !nonempty(compact) ? {} : {档案: compact}),
    当前能力: full.当前能力, 可用技能: full.可用技能,
    ...(has(full, '自定义技能') ? {自定义技能: full.自定义技能} : {}),
    ...(has(full, '本局状态') ? {本局状态: full.本局状态} : {}),
    ...(has(full, '自定义装备') ? {自定义装备: full.自定义装备} : {})};
}

function minimalCharacter({full}) {
  return {角色组ID: full.角色组ID, 显示名: full.显示名, ...(has(full, '年龄') ? {年龄: full.年龄} : {}),
    ...(has(full, '玩家扮演') ? {玩家扮演: full.玩家扮演} : {}), ...(has(full, '本局状态') ? {本局状态: full.本局状态} : {})};
}

function worldState(router, view, {present = [], events = {}, activeEventIDs = null, mentions = null, messages = []} = {}) {
  const self = view.playerID();
  const world = {
    ...pick(view.state?.世界, ['当前时间', '当前地点']),
    ...(self ? {玩家角色: playerIdentity(router, view.state, self)} : {}),
    ...pick(view.state?.世界, ['剧情标记', ...Object.keys(router.decl.variables.世界)]),
  };
  const relevantActors = new Set([...(self ? [self] : []), ...present]);
  const activeIDs = activeEventIDs ?? new Set([
    ...list(events?.候选).map(item => item.事件ID).filter(Boolean),
    ...list(events?.待登记).map(item => item.事件ID).filter(Boolean),
  ]);
  const mentionedEventIDs = new Set(list(mentions?.事件).map(item => item.事件ID));
  const recentMessages = messages.slice(Math.max(0, messages.length - router.settings.提及窗口));
  const ongoing = [...router.catalog.chains].sort(byID).filter(chain => {
    if (view.chainStatus(chain.id) !== '进行中') return false;
    const memberIDs = list(chain.内容?.事件);
    const confirmedIDs = memberIDs.filter(id => view.state?.事件?.[id]?.状态 === 1);
    const hasRelevantActor = confirmedIDs.some(id => list(view.state?.事件?.[id]?.实际参与者).some(pid => relevantActors.has(pid)));
    const hasInGameEvent = confirmedIDs.some(id => !isSealedPrehistory(router.calendar, view.state, view.state.事件[id]));
    const hasWorldEvent = confirmedIDs.some(id => {
      const event = router.events.get(id);
      return Boolean(event) && list(event.内容?.核心参与者).length === 0;
    });
    const hasActiveEvent = memberIDs.some(id => activeIDs.has(id));
    const isMentioned = recentMessages.some(text => text.includes(chain.id)) || memberIDs.some(id => mentionedEventIDs.has(id));
    return hasRelevantActor || hasInGameEvent || hasWorldEvent || hasActiveEvent || isMentioned;
  }).map(chain => {
    const confirmed = list(chain.内容?.事件).filter(id => view.state?.事件?.[id]?.状态 === 1)
      .sort((a, b) => router.calendar.time(view.state.事件[a].实际时间)[0] - router.calendar.time(view.state.事件[b].实际时间)[0]
        || codepointCompare(a, b)).map(id => {
        const event = router.events.get(id), record = view.state.事件[id];
        if (!event || !record) return null;
        const branch = list(event.内容?.分支).find(item => item.分支ID === record.分支);
        const title = isText(record.显示标题) ? record.显示标题 : (event.内容?.事件标题 ?? id);
        return branch?.分支结果 ? `${title}：${branch.分支结果}` : title;
      }).filter(item => item !== null);
    const entry = {
      ...(router.bookkeeping ? {} : {事件串ID: chain.id}),
      ...pick(chain.内容, ['概述']),
      ...(confirmed.length ? {已确认: confirmed} : {}),
    };
    return nonempty(entry) ? entry : null;
  }).filter(item => item !== null);
  if (ongoing.length) world.进行中事件串 = ongoing;
  if (view.state?.待定项?.length) world.待定项 = clone(view.state.待定项);
  return world;
}

function entryContext(router, view, present, places, mentions, audit) {
  const requests = [], seen = new Set();
  function request(name, id, reason) {
    if (!router.entries.has(name)) return;
    const key = JSON.stringify([name, id]);
    if (seen.has(key)) return;
    seen.add(key); requests.push({库名: name, 条目ID: id, 理由: reason});
  }
  function references(value, schema) {
    if (value === undefined) return;
    if (schema?.引用) for (const id of schema.列表 ? list(value) : [value]) request(schema.引用, id, '本局状态');
    else if (schema?.集合) for (const item of list(value)) references(item, schema.集合);
    else if (schema?.子字段) for (const [key, child] of pairs(schema.子字段)) references(value?.[key], child);
    else if (schema?.映射) for (const [key, item] of pairs(value)) {
      references(key, schema.映射.键); references(item, schema.映射.值);
    }
  }
  const customEquipNames = new Set(list(view.state?.开局?.玩家?.自定义装备).map(item => item.名称));
  for (const id of present) {
    const run = view.state?.角色?.[id];
    for (const [name, schema] of pairs(router.decl.variables.角色)) references(run?.[name], schema);
    for (const [name, dimension] of pairs(router.decl.ability.维度)) if (dimension.类型 === '集合' && dimension.成员?.条目库)
      for (const value of list(run?.[name])) request(dimension.成员.条目库, value, '本局状态');
    for (const key of Object.keys(run?.装备 ?? {})) if (!customEquipNames.has(key)) request('装备', key, '本局状态');
  }
  for (const id of places) request('地点', id, '地点链');
  for (const item of mentions.条目) request(item.库名, item.条目ID, '提及');
  const available = new Set(present.flatMap(id => view.availableSkills(id)));
  const output = {};
  for (const [name, library] of pairs(router.decl.libraries)) {
    const budget = router.settings.条目字符[name] ?? router.settings.条目字符.默认;
    const log = {选入: [], 略过: [], 字符: 0, 预算: budget}, items = [], descriptions = new Set();
    for (const request of requests.filter(item => item.库名 === name)) {
      const {条目ID: id, 理由: reason} = request, entry = router.entries.get(name).get(id);
      if (!entry) { log.略过.push({条目ID: id, 原因: '条目不存在'}); continue; }
      if (name === '技能' && !available.has(id)) { log.略过.push({条目ID: id, 原因: '不可用'}); continue; }
      if (!nonempty(entry.内容)) { log.略过.push({条目ID: id, 原因: '正文为空'}); continue; }
      const directories = library.分法 === '按种类' ? [name, ...entry.层级目录] : [name];
      const added = [];
      for (let index = 0; index < directories.length; index++) {
        const directory = directories.slice(0, index + 1).join('/'), file = `${directory}/${directories[index]}.txt`;
        if (descriptions.has(file)) continue;
        const record = router.descriptions.get(file);
        const content = clone(record?.内容);
        if (file === '地点/地点.txt' && isMap(content)) delete content.底图;
        if (nonempty(content)) added.push({file, item: {说明: directories[index], 内容: content}});
      }
      const item = clone(entry.内容);
      if (name === '地点') for (const key of LOCATION_SPATIAL_FIELDS) delete item[key];
      const size = chars(item) + added.reduce((sum, row) => sum + chars(row.item), 0);
      if (log.字符 + size > budget) { log.略过.push({条目ID: id, 原因: '超出字符'}); continue; }
      for (const row of added) { descriptions.add(row.file); items.push(row.item); }
      items.push(item); log.字符 += size;
      log.选入.push({条目ID: id, 理由: reason, 字符: size});
    }
    if (name === '地点' && router.spatial.hasSpatialRouting && places.length && router.spatial.nodes.has(places[0])) {
      const {slice} = renderLocationSlice(router.spatial, places[0], {
        state: view.state, catalog: router.catalog, presentIds: present, excludePresent: true,
      });
      const item = {空间切片: slice};
      if (log.字符 + chars(item) > budget) delete slice.角色分布;
      const size = chars(item);
      if (log.字符 + size <= budget) {
        items.push(item);
        log.字符 += size;
        log.选入.push({条目ID: '空间切片', 理由: '空间切片', 字符: size});
      } else log.略过.push({条目ID: '空间切片', 原因: '超出字符'});
    }
    audit[name] = log;
    if (items.length) output[name] = items;
  }
  return output;
}

function eventPositions(event, present, branches, confirmed) {
  return present.flatMap(id => {
    const position = list(event.角色位置).find(item => item.角色组ID === id)?.内容;
    if (!position || (Array.isArray(position.适用分支) && !branches.some(branch => position.适用分支.includes(branch)))) return [];
    const item = {角色组ID: id, ...pick(position, confirmed ? ['角色概要', '角色定位', '角色知情', '主观记忆']
      : ['角色定位', '介入条件', '事件触发语料'])};
    if (confirmed) {
      const branchDetail = position.按分支?.[branches[0]];
      if (isText(branchDetail?.角色概要)) item.角色概要 = branchDetail.角色概要;
      if (Array.isArray(branchDetail?.角色定位) && branchDetail.角色定位.length) item.角色定位 = clone(branchDetail.角色定位);
      for (const key of ['角色知情', '主观记忆']) {
        const extra = branchDetail?.[key];
        if (extra?.length) item[key] = [...list(item[key]), ...clone(extra)];
      }
    }
    if (item.事件触发语料) item.事件触发语料 = item.事件触发语料.map(row => pick(row,
      ['触发情境', '候选台词', '表达目的', '情绪或语气', '触发限制']));
    return [item];
  });
}

function historyItem(router, view, id, present) {
  const event = router.events.get(id), record = view.state.事件[id];
  if (!event) {
    const participants = list(record.实际参与者);
    return {
      事件ID: id,
      摘要: record.摘要,
      实际时间: record.实际时间,
      ...(record.地点 ? {地点: record.地点} : {}),
      ...(participants.length ? {实际参与者: clone(participants)} : {}),
    };
  }
  const branch = list(event.内容?.分支).find(item => item.分支ID === record.分支);
  const positions = eventPositions(event, present, [record.分支], true);
  const hasParticipant = list(record.实际参与者).some(pid => present.includes(pid));
  // 所走分支声明了专属文本时覆盖事件顶层，未声明才回退；不拼接，避免原作主线文本混入 IF 分支。
  const text = key => {
    const value = nonempty(branch?.[key]) ? branch[key] : event.内容?.[key];
    return nonempty(value) ? {[key]: clone(value)} : {};
  };
  const title = isText(record.显示标题) ? record.显示标题 : (event.内容?.事件标题 ?? id);
  return {...(router.bookkeeping ? {} : {事件ID: id}), 事件标题: title, ...text('事件概要'), ...text('影响范围'), 实际时间: record.实际时间,
    ...pick(branch, ['分支结果']), ...text('公开信息'), ...(hasParticipant || positions.length ? text('隐秘信息') : {}),
    ...(positions.length ? {角色位置: positions} : {})};
}

function fitEvents(rows, budget, compact, log, idKey = '事件ID') {
  const output = [];
  for (const row of rows) {
    if (output.length >= budget.条数) { log.略过.push({[idKey]: row.id, 原因: '超出条数'}); continue; }
    let item = row.item, form = '完整', size = chars(item);
    if (log.字符 + size > budget.字符 && compact && has(item, '角色位置')) {
      const {角色位置, ...summary} = item;
      item = summary; form = '摘要'; size = chars(item);
    }
    if (log.字符 + size > budget.字符) { log.略过.push({[idKey]: row.id, 原因: '超出字符'}); continue; }
    output.push(item); log.字符 += size;
    log.选入.push({[idKey]: row.id, 理由: row.reason, 形式: form, 字符: size});
  }
  return output;
}

// 只沿成立路径收集正极性的事件叶子，不能从失败的 any 路径捡取局部命中。
function supportingHistory(gate, view, negative = false) {
  if (!gate || evaluateCondition(gate, view.leaf, negative) !== true) return [];
  const [[type, value]] = Object.entries(gate);
  if (type === '事件确认') return !negative ? [value.事件ID] : [];
  if (!['all', 'any', 'none'].includes(type)) return [];
  return value.flatMap(child => supportingHistory(child, view, type === 'none' ? !negative : negative));
}

function eventContext(router, view, present, places, mentions, initialization, audit, messages) {
  const here = new Set(present), pendingIDs = new Set(view.pending.map(item => item.事件ID));
  const shared = ids => new Set(list(ids).filter(id => here.has(id))).size;
  const local = event => list(event?.内容?.地点).some(id => places.includes(id));
  const directPlace = places[0] ?? null;
  const directLocal = (event, record) => Boolean(directPlace)
    && (event ? list(event.内容?.地点).includes(directPlace) : record?.地点 === directPlace);
  const mentionedRolePos = new Map(mentions.角色组
    .filter(item => view.enabled(item.角色组ID) && !here.has(item.角色组ID))
    .map(item => [item.角色组ID, item.首次出现]));
  const mentionedOffstage = new Set(mentionedRolePos.keys());
  const ongoing = new Set(router.catalog.chains.filter(chain => view.chainStatus(chain.id) === '进行中').map(chain => chain.id));
  const candidates = [];
  for (const event of router.events.values()) {
    try {
      const status = view.eventStatus(event.id);
      if (status.状态 !== '候选') continue;
      const content = event.内容, participants = list(content?.核心参与者);
      const count = shared(participants), nearby = local(event);
      if (!count && !nearby && participants.length) { audit.候选.略过.push({事件ID: event.id, 原因: '无关联'}); continue; }
      const positions = eventPositions(event, present, status.分支, false);
      const rawBranches = list(content?.分支).filter(branch => status.分支.includes(branch.分支ID));
      let candidateItem;
      if (router.bookkeeping) {
        const anonBranches = rawBranches.map(branch => pick(branch, ['分支条件'])).filter(nonempty);
        candidateItem = {
          ...pick(content, ['事件概要', '影响范围', '叙事条件', '公开信息']),
          触发时间最晚: content.触发时间.最晚,
          ...(anonBranches.length ? {分支: anonBranches} : {}),
          ...(positions.length ? {角色位置: positions} : {}),
        };
      } else {
        candidateItem = {
          事件ID: event.id, 事件标题: content?.事件标题 ?? event.id,
          ...pick(content, ['事件概要', '影响范围', '叙事条件', '公开信息']),
          触发时间最晚: content.触发时间.最晚,
          分支: rawBranches.map(branch => pick(branch, ['分支ID', '分支条件', '分支结果'])),
          ...(positions.length ? {角色位置: positions} : {}),
        };
      }
      candidates.push({id: event.id, branchIDs: [...status.分支], count, nearby, ongoing: ongoing.has(router.eventChains.get(event.id)),
        latest: router.calendar.time(content.触发时间.最晚)[0], reason: count ? '核心参与者在场' : nearby ? '当前地点' : '无核心参与者',
        item: candidateItem});
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
      audit.异常.push({类型: '事件异常', 事件ID: event.id, 说明: error.message});
    }
  }
  candidates.sort((a, b) => Number(b.ongoing) - Number(a.ongoing) || Number(b.nearby) - Number(a.nearby)
    || b.count - a.count || a.latest - b.latest || byID(a, b));
  const selected = fitEvents(candidates, router.settings.候选, false, audit.候选);
  const candidateByID = new Map(candidates.map(row => [row.id, row]));
  const supports = new Set(audit.候选.选入.flatMap(entry => {
    const row = candidateByID.get(entry.事件ID);
    const event = router.events.get(entry.事件ID);
    if (!row || !event) return [];
    return [event.内容.门槛, ...list(event.内容?.分支).filter(branch => row.branchIDs.includes(branch.分支ID)).map(branch => branch.门槛)]
      .flatMap(gate => supportingHistory(gate, view));
  }));
  const requested = new Map(mentions.事件.map(item => [item.事件ID, item.首次出现]));
  const recentDynamicLimit = Math.min(2, Math.floor((router.settings.经历?.条数 ?? 0) / 2));
  const recentDynamics = new Set();
  const eventEntries = pairs(view.state?.事件);
  if (recentDynamicLimit > 0) {
    const dynamicPool = [];
    for (let order = 0; order < eventEntries.length; order++) {
      const [id, record] = eventEntries[order];
      if (record.状态 !== 1 || pendingIDs.has(id) || id.startsWith(DEBUT_PREFIX) || router.events.has(id)) continue;
      if (requested.has(id) || supports.has(id)) continue;
      const count = shared(record.实际参与者);
      const isWorldDynamic = list(record.实际参与者).length === 0
        && !isSealedPrehistory(router.calendar, view.state, record);
      if (count < 1 && !isWorldDynamic) continue;
      dynamicPool.push({id, count, order, at: router.calendar.time(record.实际时间)[0]});
    }
    dynamicPool.sort((a, b) => b.at - a.at
      || (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0)
      || b.order - a.order
      || b.count - a.count
      || byID(a, b));
    for (const item of dynamicPool.slice(0, recentDynamicLimit)) recentDynamics.add(item.id);
  }
  const histories = [];
  for (let order = 0; order < eventEntries.length; order++) {
    const [id, record] = eventEntries[order];
    if (record.状态 !== 1 || pendingIDs.has(id) || id.startsWith(DEBUT_PREFIX)) continue;
    const event = router.events.get(id), count = shared(record.实际参与者);
    const reasons = [requested.has(id) && '点名', supports.has(id) && '候选前置', recentDynamics.has(id) && '近期动态',
      directLocal(event, record) && '当前地点', count >= 2 && '共同经历', count >= 1 && '在场者经历',
      !event && list(record.实际参与者).some(pid => mentionedOffstage.has(pid)) && '提及角色经历'];
    const priority = reasons.findIndex(Boolean);
    if (priority < 0) { audit.经历.略过.push({事件ID: id, 原因: '无关联'}); continue; }
    histories.push({id, count, order, priority, reason: reasons[priority], at: router.calendar.time(record.实际时间)[0],
      item: historyItem(router, view, id, present)});
  }
  histories.sort((a, b) => a.priority - b.priority
    || (a.priority === 0 ? atCompare(requested.get(a.id), requested.get(b.id)) : 0)
    || (a.priority === 2
      ? (b.at - a.at || (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0) || b.order - a.order || b.count - a.count)
      : (b.count - a.count || b.at - a.at))
    || byID(a, b));
  const fittedHistory = fitEvents(histories, router.settings.经历, true, audit.经历);
  const history = fittedHistory
    .map((item, index) => ({id: audit.经历.选入[index].事件ID, item}))
    .sort((a, b) => router.calendar.time(a.item.实际时间)[0] - router.calendar.time(b.item.实际时间)[0]
      || codepointCompare(a.id, b.id))
    .map(entry => entry.item);
  const pending = view.pending.map(item => ({...historyItem(router, view, item.事件ID, present), 已经发生: true}));
  const foreshadowSource = list(view.state?.动态伏笔);
  let foreshadows = [];
  if (foreshadowSource.length > 0) {
    audit.动态伏笔 = {选入: [], 略过: [], 字符: 0, 预算: clone(router.settings.动态伏笔)};
    const nowInterval = router.calendar.time(view.state?.世界?.当前时间);
    const nowStart = nowInterval ? nowInterval[0] : null;
    const foreshadowCandidates = [];
    for (const item of foreshadowSource) {
      const dueInterval = item.预计时间 ? router.calendar.time(item.预计时间) : null;
      const inDueWindow = Boolean(dueInterval && nowStart !== null
        && nowStart >= dueInterval[0] && nowStart < dueInterval[1] + FORESHADOW_DUE_WINDOW_DAYS);
      const hitPos = firstHit(messages, router.settings.提及窗口, [item.伏笔ID]);
      const placeMatch = Boolean(directPlace) && list(item.相关地点).includes(directPlace);
      const presentHits = list(item.相关角色).filter(role => here.has(role)).length;
      const mentionedPositions = list(item.相关角色).filter(role => mentionedRolePos.has(role))
        .map(role => mentionedRolePos.get(role)).sort(atCompare);
      const earliestMentionPos = mentionedPositions[0] ?? null;
      const reasons = [
        inDueWindow && '到期窗口',
        hitPos && '点名',
        placeMatch && '当前地点',
        presentHits > 0 && '在场角色',
        earliestMentionPos && '提及角色',
      ];
      const priority = reasons.findIndex(Boolean);
      if (priority < 0) { audit.动态伏笔.略过.push({伏笔ID: item.伏笔ID, 原因: '无关联'}); continue; }
      foreshadowCandidates.push({
        id: item.伏笔ID,
        priority,
        reason: reasons[priority],
        dueStart: dueInterval ? dueInterval[0] : Infinity,
        hitPos,
        presentHits,
        earliestMentionPos,
        updatedAt: router.calendar.time(item.更新时间)[0],
        item: {
          伏笔ID: item.伏笔ID,
          内容: item.内容,
          ...(item.相关角色?.length ? {相关角色: clone(item.相关角色)} : {}),
          ...(item.相关地点?.length ? {相关地点: clone(item.相关地点)} : {}),
          ...(item.预计时间 ? {预计时间: item.预计时间} : {}),
          ...(inDueWindow ? {状态: '已到期'} : {}),
        },
      });
    }
    foreshadowCandidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.priority === 0) return a.dueStart - b.dueStart || codepointCompare(a.id, b.id);
      if (a.priority === 1) return atCompare(a.hitPos, b.hitPos) || codepointCompare(a.id, b.id);
      if (a.priority === 2) return b.updatedAt - a.updatedAt || codepointCompare(a.id, b.id);
      if (a.priority === 3) return b.presentHits - a.presentHits || b.updatedAt - a.updatedAt || codepointCompare(a.id, b.id);
      return atCompare(a.earliestMentionPos, b.earliestMentionPos) || b.updatedAt - a.updatedAt || codepointCompare(a.id, b.id);
    });
    foreshadows = fitEvents(foreshadowCandidates, router.settings.动态伏笔, false, audit.动态伏笔, '伏笔ID');
  }
  return {...(history.length ? {已确认经历: history} : {}), ...(pending.length ? {待登记: pending} : {}),
    ...(selected.length ? {候选: selected} : {}), ...(foreshadows.length ? {动态伏笔: foreshadows} : {}),
    ...(initialization.length ? {待初始化: initialization} : {})};
}

export function route(router, state, messages) {
  if (!Array.isArray(messages) || messages.some(value => typeof value !== 'string')) throw new ProtocolError('协议.参数', '消息须为从旧到新的文本列表');
  const view = router.protocol.createReadView(state), mentions = findMentions(router, view.state, messages);
  const audit = {经历: {选入: [], 略过: [], 字符: 0, 预算: clone(router.settings.经历)},
    候选: {选入: [], 略过: [], 字符: 0, 预算: clone(router.settings.候选)}, 条目: {}, 提及: mentions, 异常: []};
  const self = view.playerID();
  const present = view.presentIDs().sort((a, b) => (a === self ? -1 : b === self ? 1 : codepointCompare(a, b)));
  const places = locationChain(router, view.state, audit.异常);
  const {characters, initialization, present: presentAudit} = presentCharacters(router, view, present, audit.异常, mentions);
  audit.在场角色 = {...presentAudit, 预算: clone(router.settings.在场角色)};
  mentions.未启用 = mentions.角色组.filter(item => !view.enabled(item.角色组ID)).map(clone);
  const mentioned = mentions.角色组.filter(item => view.enabled(item.角色组ID) && !present.includes(item.角色组ID))
    .map(item => groupIdentity(router.groups.find(group => group.id === item.角色组ID), view.state));
  const entries = entryContext(router, view, present, places, mentions, audit.条目);
  const events = eventContext(router, view, present, places, mentions, initialization, audit, messages);
  const activeEventIDs = new Set([
    ...audit.候选.选入.map(item => item.事件ID),
    ...view.pending.map(item => item.事件ID),
  ]);
  const world = worldState(router, view, {present, events, activeEventIDs, mentions, messages});
  const overview = worldOverview(router.catalog, view.state?.开局?.世界线 ?? null);
  const context = {协议: router.text, ...(overview ? {世界概况: overview} : {}),
    ...(nonempty(world) ? {世界状态: world} : {}), ...(characters.length ? {在场角色: characters} : {}),
    ...(mentioned.length ? {被提及角色: mentioned} : {}), ...(nonempty(entries) ? {条目: entries} : {}), ...(nonempty(events) ? {事件: events} : {})};
  if (router.decl.timeLoop?.启用 === true) {
    const cp = view.state?.时间回溯?.当前存档点;
    const cpWorld = cp?.世界;
    const anchorTime = isText(cpWorld?.当前时间) ? cpWorld.当前时间 : (isText(cp?.时间) ? cp.时间 : null);
    const rawAnchorPlace = isMap(cpWorld?.当前地点) ? cpWorld.当前地点 : (isMap(cp?.地点) ? cp.地点 : null);
    const anchorPlace = rawAnchorPlace ? pick(rawAnchorPlace, ['地标', '场景']) : null;
    if (anchorTime || nonempty(anchorPlace)) {
      context.回溯锚点 = {
        说明: '以下客观时间与地点仅供叙事者在触发回溯时承接回退场景；回溯发生前，包括回溯主体在内的所有角色均不知晓锚点位置或是否已前移，严禁在正文中提前提及或暗示。',
        ...(anchorTime ? {回溯锚点时间: anchorTime} : {}),
        ...(nonempty(anchorPlace) ? {回溯锚点地点: anchorPlace} : {}),
      };
    }
    const allMemories = list(view.state?.时间回溯?.私密记忆);
    const visibleMemories = allMemories.filter(item => present.includes(item.主体));
    audit.回溯记忆 = {选入: visibleMemories.length, 总计: allMemories.length};
    if (visibleMemories.length > 0) {
      context.回溯记忆 = {
        说明: '以下仅为对应回溯主体单方面保留的失败周目私密记忆；其余角色仅依当前客观时间轴认知，绝不提前知情，不得借其他角色之口提及或猜中。',
        累计回溯次数: view.state.时间回溯.累计回溯次数,
        记忆: clone(visibleMemories),
      };
    }
  }
  return {context, audit};
}

export function renderContext(context, tags = DEFAULT_TAGS) {
  return Object.keys(DEFAULT_TAGS).filter(key => has(context, key)).map(key => {
    const tag = tags[key] ?? DEFAULT_TAGS[key], value = ['协议', '世界概况'].includes(key) ? context[key] : trimNewlines(stringifyYaml(context[key]));
    return `<${tag}>\n${value}\n</${tag}>`;
  }).join('\n\n');
}

export async function loadRouter(root, {fs, path}) {
  const {catalog, decl, issues} = await compileWorldbook(root, {fs, path});
  const errors = issues.filter(item => item.级别 === '错误');
  if (errors.length) throw new ProtocolError('协议.参数', errors.map(item => `${item.文件}：${item.说明}`).join('；'));
  const settings = await readSettings(path.dirname(path.resolve(root)), {fs, path, decl});
  const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
  const templates = Object.fromEntries(await Promise.all(['变量更新规则', '角色通用约束', '扮演准则'].map(async name =>
    [name, await fs.readFile(path.join(templateRoot, `${name}.txt`), 'utf8')])));
  const protocol = createProtocol({catalog, decl});
  return {protocol, router: createRouter({catalog, decl, protocol, settings, templates})};
}
