import {adaptOpeningCommands} from '../adapter/opening.mjs';
import {swipeOf, validateRecord} from '../adapter/records.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {checkId} from '../checker/rules/layout.mjs';
import {createCalendar} from './calendar.mjs';
import {compileWorldbook} from './catalog.mjs';
import {applyCommands} from './commands.mjs';
import {
  DEBUT_PREFIX, DIALOGUE_FIELDS, EVENT_BRANCH_FIELDS, EVENT_FIELDS, FORBIDDEN_TERMS,
  OPENING_PLAN_FIELDS, POSITION_FIELDS, PROFILE_FIELDS, PROFILE_ITEM_FIELDS, RESERVED_IDS,
} from './contract.mjs';
import {dimensionKeys} from './fields.mjs';
import {detectKind, formatAsYaml} from './format-text.mjs';
import {isValidId} from './ids.mjs';
import {basicInfoSchemas, deepEqual, hasGroupBasicInfo, mergeBasicInfo} from './profiles.mjs';
import {createProtocol, playerID, ProtocolError} from './protocol.mjs';
import {createChangeTools} from './protocol/changes.mjs';
import {has, isMap, isText, issue, list, pairs} from './utils.mjs';
import {parseYaml} from './yaml.mjs';

const worldbookRoot = '/项目/世界书';
const planFields = ['开场白', '开场命令', '玩家', '可选在场', '必需角色组'];
const sealPlanFields = ['世界线', '开局时间', '角色组', '历史选择'];
const positionOverrides = ['角色概要', '角色定位', '角色知情', '主观记忆'];
const playerOptions = ['自定义装备', '自定义技能', '额外技能', '移除技能'];
const clone = value => structuredClone(value);
const pick = (value, keys) => Object.fromEntries(keys.filter(key => has(value, key)).map(key => [key, value[key]]));
const unique = values => [...new Set(values)];
const byID = values => new Map(list(values).map(value => [value.id, value]));
const isRecordManifest = value => isMap(value)
  && ['卡ID', '卡版本', '程序版本'].every(key => isText(value[key]))
  && typeof value.程序指纹 === 'string' && /^[0-9a-f]{64}$/u.test(value.程序指纹)
  && Array.isArray(value.兼容程序);
function cleanText(text) {
  const tags = /<(\/?)(think|thinking|thought|reasoning|comment|命令|style|script)(?=[\s>])[^>]*>/giu;
  const hidden = [], visible = [];
  let cursor = 0;
  for (const match of text.matchAll(tags)) {
    const [, closing, name] = match, tag = name.toLowerCase();
    if (!hidden.length) visible.push(text.slice(cursor, match.index));
    if (!closing) hidden.push(tag);
    else if (hidden.at(-1) === tag) hidden.pop();
    cursor = match.index + match[0].length;
  }
  if (!hidden.length) visible.push(text.slice(cursor));
  return visible.join('').replace(/\s+/gu, ' ').trim();
}

export function extractChatSession(input, options = {}) {
  return readChatSession(input, options).session;
}

function readChatSession(input, {fromFloor = 0, toFloor} = {}) {
  let messages = input;
  if (typeof input === 'string') {
    const lines = input.split(/\r?\n/u);
    const header = lines.findIndex(isText);
    messages = lines.slice(header + 1).flatMap((line, index) => {
      if (!isText(line)) return [];
      try { return [JSON.parse(line)]; }
      catch { throw new Error(`聊天 JSONL 第 ${header + index + 2} 行格式不合法`); }
    });
  }
  if (!Array.isArray(messages)) throw new TypeError('聊天输入须为 JSONL 或楼层列表');
  if (!Number.isSafeInteger(fromFloor) || fromFloor < 0 || (toFloor !== undefined
    && (!Number.isSafeInteger(toFloor) || toFloor < fromFloor))) throw new RangeError('聊天楼层范围不合法');
  const floors = messages.map((message, index) => ({
    message,
    floor: Number.isSafeInteger(message?.message_id) && message.message_id >= 0 ? message.message_id : index,
  })).sort((left, right) => left.floor - right.floor);
  let latestRecord = null, openingRecord = null, floorCount = 0, yggFloorCount = 0, cutoff = null;
  const turns = [];
  for (const {message, floor} of floors) {
    if (toFloor !== undefined && floor > toFloor) break;
    const swipe = swipeOf(message);
    const role = message?.role ?? (message?.is_system === true ? 'system' : message?.is_user === true ? 'user' : 'assistant');
    const raw = [message?.swipes?.[swipe], message?.message, message?.mes].find(value => typeof value === 'string') ?? '';
    const host = {message_id: floor, message: raw, role, swipe_id: swipe};
    const record = [
      message?.variables?.[swipe]?.世界树, message?.variables?.世界树, message?.extra?.世界树,
    ].find(value => isRecordManifest(value?.运行清单) && isMap(value?.本局?.世界) && isMap(value.本局.开局)
      && isMap(value.本局.角色) && isMap(value.本局.事件) && Array.isArray(value.本局.待定项)
      && validateRecord(value, host, value.运行清单).ok);
    if (record) {
      latestRecord = record;
      if (!openingRecord) openingRecord = record;
    }
    if (floor < fromFloor) continue;
    floorCount += 1;
    if (record) yggFloorCount += 1;
    const text = cleanText(raw);
    cutoff = {role, text};
    const summary = Object.entries(record?.本局.事件 ?? {}).reverse()
      .find(([id, event]) => !id.startsWith(DEBUT_PREFIX) && isText(event.摘要))?.[1].摘要 ?? '';
    if (text) turns.push({floor, role, text, hasRecord: Boolean(record), summary});
  }
  return {session: {isYggdrasillChat: latestRecord !== null, floorCount, yggFloorCount, latestRecord, turns}, cutoff, openingRecord};
}

function takeID(raw, fallback, used, conflicts, decl, {readable = true, event = false, namespace = event ? '事件ID' : '合流'} = {}) {
  const legal = value => isValidId(value) && !value.includes('\0') && (!event || !value.startsWith(DEBUT_PREFIX))
    && !checkId(value, '', namespace, readable, decl).some(item => item.级别 === '错误');
  const base = legal(raw) ? raw : legal(fallback) ? fallback : '续章';
  let candidate = base, suffix = 2;
  while (used.has(candidate)) candidate = `${base}·${suffix++}`;
  if (isText(raw) && candidate !== raw) conflicts.push({原ID: raw, 新ID: candidate});
  used.add(candidate);
  return candidate;
}

function usedGroupNames(catalog) {
  return new Set([...RESERVED_IDS, ...catalog.groups.flatMap(group => [
    group.id, group.内容?.显示名, ...list(group.内容?.别名),
    ...list(group.内容?.版本).flatMap(version => [version.显示名, ...list(version.别名)]),
  ]).filter(isText)]);
}

function writer(filesPatch, root, decl) {
  return (path, value) => {
    const kind = detectKind(path, decl.libraries);
    if (!kind) throw new Error(`未识别的世界书文件：${path}`);
    filesPatch[`${root}/${path}`] = formatAsYaml(value, {kind, libraries: decl.libraries});
  };
}

function defaultBasicInfo(name) {
  return {姓名: name, 性别: '未详', 种族: '未详', 出身: '未详',
    稳定体貌: {特征: ['外貌未详']}, 能力特征: {特征: [], 技能补充: []}};
}

function defaultImpression() {
  return {
    核心身份: ['旅人'], 行为准则: ['留意身边发生的事', '遇事先听取当事人的说法'],
    价值优先: ['亲历见闻', '已作承诺'], 表达规律: {自称与称呼: '以姓名相称'},
    通用反应: [{初次见面: '先问来意'}, {遭遇变故: '先了解情形'}],
    表现禁区: ['不擅自替他人作答'],
  };
}

function profileFields(input, schemas) {
  return Object.fromEntries(pairs(input).filter(([key]) => has(schemas, key)).map(([key, value]) => [
    key, isMap(value) && isMap(schemas[key]?.子字段) ? profileFields(value, schemas[key].子字段) : value,
  ]));
}

function impressionFields(decl) {
  return {...decl.textRules?.档案追加字段?.角色印象, ...PROFILE_FIELDS.角色印象};
}

function writeNewGroup(item, id, profileID, {decl, put, defaultEnabled = false}) {
  const name = item.显示名 ?? id;
  const profile = {档案ID: profileID, 默认: true, ...pick(item, ['初始能力', '初始装备'])};
  const group = {
    显示名: name, 角色包: list(decl.roleClasses?.角色包)[0], 分类: item.分类 ?? list(decl.roleClasses?.分类)[0],
    默认启用: defaultEnabled, 初始化方式: '显式确认', ...pick(item, ['别名', '初始所在']), 档案: [profile],
  };
  const basic = mergeBasicInfo(defaultBasicInfo(name), profileFields(item.基本信息, basicInfoSchemas(decl)), decl);
  const impression = {...defaultImpression(), ...profileFields(item.角色印象, impressionFields(decl))};
  put(`角色/${id}/角色组.yaml`, group);
  put(`角色/${id}/基本信息.txt`, basic);
  put(`角色/${id}/档案/${profileID}/角色印象.txt`, impression);
}

function eventContent(input, id, decl) {
  const branches = Array.isArray(input.分支) ? input.分支.map(branch => pick(branch, EVENT_BRANCH_FIELDS)) : input.分支;
  return {
    主类型: decl.classification?.世界事件 ?? list(decl.classification?.主类型)[0],
    标签: [list(decl.classification?.标签).find(tag => /其他|日常|旅行/u.test(tag)) ?? list(decl.classification?.标签)[0]],
    事件结果: [Object.entries(decl.classification?.事件结果 ?? {}).find(([, fields]) => !fields.length)?.[0]
      ?? Object.keys(decl.classification?.事件结果 ?? {})[0]],
    确认策略: '自动确认', 核心参与者: [],
    ...pick(input, EVENT_FIELDS), 事件ID: id,
    默认分支: input.默认分支 ?? branches?.[0]?.分支ID, 分支: branches,
  };
}

function promotedContent(record, id, participants, locations, decl, previous) {
  const synopsis = record.摘要.replace(/[\r\n]+/gu, ' ');
  return eventContent({
    事件标题: isText(record.显示标题) ? record.显示标题 : id,
    事件概要: synopsis, 影响范围: '当事人的经历', 公开信息: [synopsis],
    触发时间: {最早: record.实际时间, 最晚: record.实际时间},
    地点: locations.has(record.地点) ? [record.地点] : [],
    核心参与者: participants,
    ...(previous ? {门槛: {事件确认: {事件ID: previous}}} : {}),
    分支: [{分支ID: '完成', 分支条件: '沿用当时经过', 分支结果: '此事已经发生', 变化: []}],
  }, id, decl);
}

function configForPlan(opening, plan, entry) {
  const config = {...opening, ...pick(plan.内容, sealPlanFields), 方案: plan.id};
  if (has(entry, '玩家')) config.玩家 = entry.玩家;
  return config;
}

function openingRun(protocol, config, commands, optionalPresent) {
  const state = protocol.seal(config);
  const enabledGroups = Object.fromEntries(pairs(state.开局.角色组).map(([id, run]) => [id, run.启用 === true]));
  return applyCommands(protocol, state, adaptOpeningCommands(commands, state.开局.玩家, {enabledGroups, optionalPresent}));
}

function validationResult(errors, hints = [], dryRunErrors = [], summary = {}) {
  const details = [...errors, ...dryRunErrors];
  return {
    ok: details.length === 0, errors, hints, dryRunErrors, summary,
    repairPromptSummary: details.map(item => `${item.文件} [${item.规则}] ${item.说明}`).join('\n'),
  };
}

export async function validateCanonizedWorldbook({
  files, root = worldbookRoot, planOpenings = {}, openingSpec, defaults = {}, skipSampling = false,
}) {
  try {
    if (!isMap(planOpenings) || !isMap(defaults)) throw new TypeError('方案开场配置与缺省值须为映射');
    const fs = createMemFs(files), path = memPath;
    const checked = await checkWorldbookCore(root, {fs, path, sampling: !skipSampling, checkBasemapFiles: false});
    const {errors, hints, summary} = checked;
    if (errors.length) return validationResult(errors, hints, [], summary);
    const {catalog, decl} = await compileWorldbook(root, {fs, path});
    const protocol = createProtocol({catalog, decl});
    const plans = byID(catalog.openingPlans), dryRunErrors = [];
    const fallbackCommands = defaults.开场命令 ?? [];
    const checkFields = (file, entry) => {
      if (!isMap(entry)) throw new Error('方案开场配置须为映射');
      for (const field of Object.keys(entry)) if (!planFields.includes(field)) throw new Error(`未知开场字段：${field}`);
      if (has(entry, '开场白') && !isText(entry.开场白)) throw new Error('开场白须为非空文本');
      if (has(entry, '开场命令') && !Array.isArray(entry.开场命令)) throw new Error('开场命令须为列表');
      if (entry.开场白?.includes('<命令>') || entry.开场白?.includes('</命令>')) throw new Error('开场白不得包含命令块');
      const groups = new Set(catalog.groups.map(group => group.id));
      for (const field of ['可选在场', '必需角色组']) if (has(entry, field)) {
        const value = entry[field];
        if (!Array.isArray(value) || value.some(id => !groups.has(id)) || new Set(value).size !== value.length)
          throw new Error(`${field}须为已登记且无重复的角色组列表`);
      }
      const optional = entry.可选在场 ?? defaults.可选在场 ?? [], required = entry.必需角色组 ?? defaults.必需角色组 ?? [];
      if (optional.some(id => required.includes(id))) throw new Error('可选在场和必需角色组不能重叠');
    };
    const run = (file, getConfig, entry) => {
      try {
        checkFields(file, entry);
        const result = openingRun(protocol, getConfig(), entry.开场命令 ?? fallbackCommands, entry.可选在场 ?? defaults.可选在场);
        for (const failure of result.失败)
          dryRunErrors.push(issue(failure.错误码, '错误', file, `命令 ${failure.序号} ${failure.命令}：${failure.说明}`));
      } catch (error) {
        dryRunErrors.push(issue(error.code ?? '合流.开局', '错误', file, error.message));
      }
    };
    if (openingSpec !== undefined) run('默认开局', () => openingSpec, pick(defaults, planFields));
    for (const [id, entry] of pairs(planOpenings)) {
      const file = `历史/开局方案/${id}.yaml`;
      run(file, () => {
        if (!plans.has(id)) throw new Error('开局方案不存在');
        return configForPlan(openingSpec ?? {}, plans.get(id), entry);
      }, entry);
    }
    return validationResult(errors, hints, dryRunErrors, {...summary, 干跑错误: dryRunErrors.length});
  } catch (error) {
    return validationResult([issue(error.code ?? '合流.校验', '错误', '.', error.message)]);
  }
}

function proposalFailure(error, result = {filesPatch: {}, deletedFiles: [], planOpenings: {}, conflicts: []}) {
  return {...result, ...validationResult([issue('合流.提案', '错误', '.', error.message)])};
}

function proposalItems(proposal, key) {
  if (!has(proposal, key)) return [];
  const items = proposal[key];
  if (!Array.isArray(items) || items.some(value => !isMap(value))) throw new Error(`${key}须为映射列表`);
  return items;
}

function remapCondition(value, roles, events, branches = new Map()) {
  if (!isMap(value)) return value;
  return Object.fromEntries(pairs(value).map(([type, params]) => {
    if (Array.isArray(params)) return [type, params.map(item => remapCondition(item, roles, events, branches))];
    if (!isMap(params)) return [type, params];
    const mapped = {...params};
    if (has(params, '角色组ID')) mapped.角色组ID = Array.isArray(params.角色组ID)
      ? params.角色组ID.map(id => roles.get(id) ?? id) : roles.get(params.角色组ID) ?? params.角色组ID;
    if (has(params, '事件ID')) mapped.事件ID = events.get(params.事件ID) ?? params.事件ID;
    if (has(params, '分支ID')) mapped.分支ID = branches.get(mapped.事件ID)?.get(params.分支ID) ?? params.分支ID;
    return [type, mapped];
  }));
}

function mapChoiceKeys(value, ids, entries = new Map()) {
  if (!isMap(value)) return value;
  return Object.fromEntries(pairs(value).map(([id, choice]) => {
    const target = ids.get(id) ?? id;
    return [target, entries.get(target)?.get(choice) ?? choice];
  }));
}

function positionContent(value, eventID, roleID, branches = new Map()) {
  const result = {...pick(value, POSITION_FIELDS), 事件ID: eventID, 角色组ID: roleID};
  if (isMap(result.按分支)) result.按分支 = Object.fromEntries(pairs(result.按分支)
    .map(([id, entry]) => [branches.get(id) ?? id, isMap(entry) ? pick(entry, positionOverrides) : entry]));
  if (Array.isArray(result.适用分支)) result.适用分支 = result.适用分支.map(id => branches.get(id) ?? id);
  if (Array.isArray(result.事件触发语料)) result.事件触发语料 = result.事件触发语料
    .map(item => isMap(item) ? pick(item, DIALOGUE_FIELDS) : item);
  return result;
}

export async function compileCanonizeProposal({catalog, decl, proposal, baseFiles, options = {}}) {
  const result = {filesPatch: {}, deletedFiles: [], planOpenings: {}, conflicts: []};
  const {filesPatch, planOpenings, conflicts} = result;
  const root = options.root ?? worldbookRoot;
  try {
    if (!isMap(proposal) || !isMap(baseFiles)) throw new Error('提案与基础文件须为映射');
    const put = writer(filesPatch, root, decl);
    const load = path => parseYaml(filesPatch[`${root}/${path}`] ?? baseFiles[`${root}/${path}`]);
    const roles = new Map(), events = new Map(), branchNames = new Map();
    const groupNames = usedGroupNames(catalog), eventIDs = new Set(catalog.eventIds);
    const newGroups = proposalItems(proposal, '新增角色组').map(item => {
      if (!isText(item.角色组ID)) throw new Error('新增角色组须提供角色组ID');
      const id = takeID(item.角色组ID, '新角色', groupNames, conflicts, decl, {namespace: '角色组ID'});
      if (!roles.has(item.角色组ID)) roles.set(item.角色组ID, id);
      return {item, id};
    });
    const newEvents = proposalItems(proposal, '新增事件').map(item => {
      if (!isText(item.事件ID)) throw new Error('新增事件须提供事件ID');
      const id = takeID(item.事件ID, '新事件', eventIDs, conflicts, decl, {event: true});
      if (!events.has(item.事件ID)) events.set(item.事件ID, id);
      return {item, id};
    });
    for (const {item, id} of newGroups) {
      const aliases = unique(list(item.别名).filter(value => isText(value) && !groupNames.has(value)));
      aliases.forEach(alias => groupNames.add(alias));
      const material = {...item, ...(aliases.length ? {别名: aliases} : {})};
      if (!aliases.length) delete material.别名;
      writeNewGroup(material, id, '初始', {decl, put});
    }

    const updates = proposalItems(proposal, '事件新增分支');
    function newBranches(id, branches, existing) {
      const used = new Set(existing.map(branch => branch.分支ID));
      const names = branchNames.get(id) ?? new Map();
      branchNames.set(id, names);
      return branches.map(branch => {
        if (!isText(branch.分支ID)) throw new Error(`事件 ${id} 的分支须提供分支ID`);
        const branchID = takeID(branch.分支ID, '后续', used, conflicts, decl, {readable: false});
        if (!names.has(branch.分支ID)) names.set(branch.分支ID, branchID);
        return {...pick(branch, EVENT_BRANCH_FIELDS), 分支ID: branchID};
      });
    }
    const remapRole = id => roles.get(id) ?? id;
    const remapEvent = id => events.get(id) ?? id;
    const remapBranch = (id, branch) => branchNames.get(id)?.get(branch) ?? branch;
    const branchGroups = new Map();
    for (const {item, id} of newEvents) branchGroups.set(id, newBranches(id, proposalItems(item, '分支'), []));
    const updateSpecs = updates.map(item => {
      const id = item.事件ID;
      if (!list(catalog.eventIds).includes(id)) throw new Error(`待追加分支的预设事件不存在：${id}`);
      const existing = branchGroups.get(id) ?? list(load(`历史/事件/${id}/事件.txt`).分支);
      const branches = has(item, '分支ID') ? [item] : proposalItems(item, '分支');
      if (!branches.length) throw new Error(`事件 ${id} 的新增分支不能为空`);
      const additions = newBranches(id, branches, existing);
      branchGroups.set(id, [...existing, ...additions]);
      return {item, id, additions};
    });
    const condition = value => remapCondition(value, roles, events, branchNames);
    const decorateBranches = branches => branches.map(branch => ({
      ...branch,
      ...(has(branch, '门槛') ? {门槛: condition(branch.门槛)} : {}),
      ...(Array.isArray(branch.变化) ? {变化: branch.变化.map(change => {
        const parts = typeof change?.路径 === 'string' ? change.路径.split('.') : [];
        const offset = parts[0] === '角色' ? 2 : 1;
        if (parts[0] === '角色') parts[1] = remapRole(parts[1]);
        const schema = decl.variables?.[parts[0]]?.[parts[offset]];
        if (schema?.映射?.键?.引用 === '角色组' && parts.length > offset + 1) parts[offset + 1] = remapRole(parts[offset + 1]);
        return parts.length ? {...pick(change, ['操作', '值']), 路径: parts.join('.')} : change;
      })} : {}),
    }));
    function writePositions(item, id, merge = false) {
      for (const position of proposalItems(item, '角色位置')) {
        const group = merge && catalog.groups.some(value => value.id === position.角色组ID)
          ? position.角色组ID : remapRole(position.角色组ID);
        if (!isValidId(group) || (!catalog.groups.some(value => value.id === group) && !newGroups.some(value => value.id === group)))
          throw new Error(`事件 ${id} 的位置引用未知角色组：${group}`);
        const file = `历史/事件/${id}/角色/${group}.txt`;
        const prev = merge && (has(baseFiles, `${root}/${file}`) || has(filesPatch, `${root}/${file}`)) ? load(file) : null;
        const next = positionContent(position, id, group, branchNames.get(id));
        if (prev && isMap(next.按分支)) next.按分支 = {...prev.按分支, ...next.按分支};
        if (prev && Array.isArray(prev.适用分支) && isMap(next.按分支))
          next.适用分支 = unique([...(next.适用分支 ?? prev.适用分支), ...Object.keys(next.按分支)]);
        put(file, {...prev, ...next});
      }
    }
    for (const {item, id} of newEvents) {
      const value = eventContent({...item, 分支: decorateBranches(branchGroups.get(id)),
        ...(has(item, '默认分支') ? {默认分支: remapBranch(id, item.默认分支)} : {}),
        ...(Array.isArray(item.核心参与者) ? {核心参与者: item.核心参与者.map(remapRole)} : {}),
        ...(Array.isArray(item.关联事件) ? {关联事件: item.关联事件.map(remapEvent)} : {}),
        ...(has(item, '门槛') ? {门槛: condition(item.门槛)} : {}),
      }, id, decl);
      put(`历史/事件/${id}/事件.txt`, value);
      writePositions(item, id);
    }
    for (const {item, id, additions} of updateSpecs) {
      const path = `历史/事件/${id}/事件.txt`, value = load(path);
      put(path, {...value, 分支: [...list(value.分支), ...decorateBranches(additions)]});
      writePositions(item, id, true);
    }

    const groups = byID(catalog.groups);
    for (const item of proposalItems(proposal, '角色档案更新')) {
      const id = item.角色组ID, group = groups.get(id);
      if (!group) throw new Error(`待更新档案的角色组不存在：${id}`);
      if (!isText(item.档案ID)) throw new Error(`角色组 ${id} 的新档案须提供档案ID`);
      const path = `角色/${id}/角色组.yaml`, content = load(path);
      const profiles = list(content.档案), used = new Set(profiles.map(profile => profile.档案ID));
      const profileID = takeID(item.档案ID, '后续', used, conflicts, decl, {readable: false, namespace: '档案ID'});
      const previous = item.前置档案 ?? profiles.find(profile => profile.默认)?.档案ID;
      const parent = profiles.find(profile => profile.档案ID === previous);
      if (!parent) throw new Error(`档案 ${profileID} 缺少有效前置档案`);
      const gate = item.生效条件 ?? (item.事件ID ? {事件确认: pick(item, ['事件ID', '分支ID'])} : null);
      if (!gate) throw new Error(`档案 ${profileID} 缺少生效条件或事件ID`);
      const profile = {
        ...pick(item, PROFILE_ITEM_FIELDS), 档案ID: profileID, 默认: false, 前置档案: previous, 生效条件: condition(gate),
      };
      if (!has(profile, '适用版本') && has(parent, '适用版本')) profile.适用版本 = parent.适用版本;
      put(path, {...content, 档案: [...profiles, profile]});
      const base = `角色/${id}/档案/${profileID}`;
      const basic = profileFields(item.基本信息, basicInfoSchemas(decl));
      if (!hasGroupBasicInfo(group)) {
        const parentBasic = load(`角色/${id}/档案/${previous}/基本信息.txt`);
        put(`${base}/基本信息.txt`, mergeBasicInfo(parentBasic, basic, decl));
      } else if (Object.keys(basic).length) put(`${base}/基本信息.txt`, basic);
      const parentImpression = load(`角色/${id}/档案/${previous}/角色印象.txt`);
      put(`${base}/角色印象.txt`, {...parentImpression, ...profileFields(item.角色印象, impressionFields(decl))});
    }

    if (has(proposal, '新增开局方案')) {
      const entry = proposal.新增开局方案;
      if (!isMap(entry)) throw new Error('新增开局方案须为映射');
      const id = takeID(entry.方案ID ?? entry.planID, '合流开局', new Set(catalog.openingPlans.map(value => value.id)), conflicts, decl);
      const plan = pick(entry, OPENING_PLAN_FIELDS);
      if (has(plan, '角色组')) plan.角色组 = mapChoiceKeys(plan.角色组, roles);
      if (has(plan, '历史选择')) plan.历史选择 = mapChoiceKeys(plan.历史选择, events, branchNames);
      put(`历史/开局方案/${id}.yaml`, plan);
      const planOpening = pick(entry, planFields);
      if (planOpening.玩家?.模式 === '扮演')
        planOpening.玩家 = {...planOpening.玩家, 扮演角色组: remapRole(planOpening.玩家.扮演角色组)};
      planOpenings[id] = planOpening;
      result.planID = id;
      result.planOpening = planOpening;
    }
    const validation = await validateCanonizedWorldbook({
      files: {...baseFiles, ...filesPatch}, root, planOpenings,
      openingSpec: options.openingSpec, defaults: options.defaults,
    });
    return {...result, ...validation};
  } catch (error) {
    return proposalFailure(error, result);
  }
}

function remapVariable(value, schema, mapRole) {
  if (value === undefined) return value;
  if (schema?.引用 === '角色组') return schema.列表 ? list(value).map(mapRole) : mapRole(value);
  if (schema?.映射) {
    const {键: key, 值: slot} = schema.映射;
    return Object.fromEntries(pairs(value).map(([id, item]) => [
      key?.引用 === '角色组' ? mapRole(id) : id, remapVariable(item, slot, mapRole),
    ]));
  }
  if (schema?.子字段) return Object.fromEntries(pairs(value).map(([key, item]) => [
    key, remapVariable(item, schema.子字段[key], mapRole),
  ]));
  if (schema?.集合) return list(value).map(item => remapVariable(item, schema.集合, mapRole));
  return value;
}

const change = (path, op, value) => ({路径: path, 操作: op, ...(value === undefined ? {} : {值: value})});

function listDelta(path, before, target) {
  const oldItems = list(before), newItems = list(target);
  // 只保留能维持目标顺序的最长前缀。
  const retained = [];
  for (const value of oldItems) {
    if (retained.length < newItems.length && deepEqual(value, newItems[retained.length])) retained.push(value);
  }
  return [
    ...oldItems.filter(value => !retained.some(item => deepEqual(item, value))).map(value => change(path, '移除', value)),
    ...newItems.slice(retained.length).map(value => change(path, '新增', value)),
  ];
}

function numericDelta(path, before, target, schema, limit) {
  if (!Number.isSafeInteger(target)) return [];
  let current = before ?? 0;
  const changes = [];
  if (before === undefined && current === target) {
    changes.push(change(path, '增加', 1));
    current = Math.min(schema.数值[1], 1);
  }
  while (current !== target) {
    const increasing = current < target;
    const value = Math.min(Math.abs(target - current), limit);
    changes.push(change(path, increasing ? '增加' : '减少', value));
    current = Math.max(schema.数值[0], Math.min(schema.数值[1], current + (increasing ? value : -value)));
  }
  return changes;
}

function carryoverChanges({before, target, decl, catalog, mappedPlayer, warnings, skipGroups = []}) {
  const staged = clone(before), changes = [];
  const skipped = new Set(skipGroups);
  const changeTools = createChangeTools({
    decl, catalog, isEnabled: id => staged.开局.角色组[id]?.启用 === true,
    fail: (code, message) => { throw new ProtocolError(code, message); },
  });
  const pathValue = path => path.split('.').reduce((value, key) => has(value, key) ? value[key] : undefined, staged);
  function restore(path, value, build) {
    const current = pathValue(path);
    if (deepEqual(current, value)) return;
    const steps = build(current);
    if (stage(path, steps) && !deepEqual(pathValue(path), value)) warnings.push(`协议无法精确承接 ${path}`);
  }
  function stage(path, steps) {
    try {
      changeTools.validateChanges(steps, staged);
      changeTools.applyChangesToState(staged, steps);
      changes.push(...steps);
      return true;
    } catch (error) {
      warnings.push(`${path}：${error.message}`);
      return false;
    }
  }
  const mapRole = id => id === '玩家' && mappedPlayer ? mappedPlayer : id;
  const distinctKeys = (left, right) => unique([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
  const restoreVariable = (path, schema, value, mappingSlot = false) => {
    if (schema?.映射 && !mappingSlot) {
      for (const key of distinctKeys(pathValue(path), value))
        restoreVariable(`${path}.${key}`, schema.映射.值, value?.[key], true);
    } else if (schema?.子字段 && !mappingSlot) {
      for (const [key, field] of pairs(schema.子字段)) restoreVariable(`${path}.${key}`, field, value?.[key]);
    } else {
      restore(path, value, current => {
        if (schema?.数值) return numericDelta(path, current, value, schema, decl.variables.单次增减上限 ?? 100);
        if (schema?.集合) return listDelta(path, current, value);
        if (value !== undefined) return [change(path, '设定', value)];
        return mappingSlot ? [change(path, '移除')] : [];
      });
    }
  };
  for (const [key, schema] of pairs(decl.variables.世界))
    restoreVariable(`世界.${key}`, schema, remapVariable(target.世界[key], schema, mapRole));
  for (const [key, value] of pairs(target.世界.剧情标记))
    restore(`世界.剧情标记.${key}`, value, () => [change(`世界.剧情标记.${key}`, '设定', value)]);
  const roles = Object.fromEntries(pairs(target.角色).map(([id, run]) => [mapRole(id), run]));
  const enabled = pairs(staged.开局.角色组).filter(([, choice]) => choice.启用).map(([id]) => id);
  if (staged.开局.玩家.模式 === '自建') enabled.push('玩家');
  for (const id of enabled) {
    if (skipped.has(id)) continue;
    const run = roles[id] ?? {}, base = `角色.${id}`;
    const lifePath = `${base}.存亡`;
    restore(lifePath, run.存亡, () => run.存亡 === undefined ? [] : [change(lifePath, '设定', run.存亡)]);
    const looksPath = `${base}.体貌变化`;
    restore(looksPath, run.体貌变化, current => listDelta(looksPath, current, run.体貌变化));
    for (const [key, schema] of pairs(decl.variables.角色))
      restoreVariable(`${base}.${key}`, schema, remapVariable(run[key], schema, mapRole));

    for (const [name, dimension] of pairs(decl.ability.维度)) {
      const field = `${base}.${name}`;
      if (dimension.类型 === '集合') {
        restore(field, run[name], current => listDelta(field, current, run[name]));
        continue;
      }
      const slots = dimension.类型 === '等级映射'
        ? dimensionKeys(dimension).map(key => [`${name}.${key}`, run[name]?.[key]]) : [[name, run[name]]];
      for (const [relative, value] of slots) {
        const path = `${base}.${relative}`;
        const removed = list(run.能力移除记录).includes(relative);
        const stagedRemoved = () => list(pathValue(`${base}.能力移除记录`)).includes(relative);
        if (value !== undefined && (pathValue(path) !== value || stagedRemoved())) stage(path, [change(path, '设定', value)]);
        else if (value === undefined && (pathValue(path) !== undefined || (removed && !stagedRemoved())))
          stage(path, [change(path, '移除')]);
        if (stagedRemoved() !== removed) warnings.push(`协议无法精确承接 ${path} 的移除标记`);
      }
    }
    for (const equipment of distinctKeys(pathValue(`${base}.装备`), run.装备)) {
      const path = `${base}.装备.${equipment}`, value = run.装备?.[equipment];
      restore(path, value, () => [change(path, value === undefined ? '移除' : '设定', value)]);
    }
  }
  return changes;
}

function cleanAdoptedProfile(value, terms) {
  if (typeof value === 'string') {
    const clean = terms.reduce((text, term) => text.replaceAll(term, ''), cleanText(value)).replace(/[\u2014\u2015]/gu, '，').trim();
    return isText(clean) ? clean : '未详';
  }
  if (Array.isArray(value)) return unique(value.map(item => cleanAdoptedProfile(item, terms)));
  if (isMap(value)) return Object.fromEntries(pairs(value).map(([key, item]) => [key, cleanAdoptedProfile(item, terms)]));
  return value;
}

function sealContinuation(catalog, decl, planID, player, plan, warnings) {
  const config = {方案: planID, 玩家: player};
  let protocol = createProtocol({catalog, decl});
  try { return {protocol, current: protocol.seal(config)}; }
  catch (error) {
    if (!['封卷.历史选择', '封卷.配置冲突', '封卷.时间顺序冲突'].includes(error.code)
      || !Object.keys(plan.历史选择).length) throw error;
    // 已确认的分支在前史中可能缺少原对话提供的条件。逐项保留仍可封卷的选择。
    const fallback = {历史选择: {}};
    const entry = catalog.openingPlans.find(item => item.id === planID);
    entry.内容 = {...entry.内容, 历史选择: {}};
    protocol = createProtocol({catalog, decl});
    let current = protocol.seal(config);
    for (const [id, branch] of pairs(plan.历史选择)) {
      const choices = {...fallback.历史选择, [id]: branch};
      try {
        current = protocol.seal({...config, 历史选择: choices});
        fallback.历史选择 = choices;
      } catch (failure) {
        warnings.push(`历史选择 ${id}：${failure.message}`);
      }
    }
    plan.历史选择 = fallback.历史选择;
    return {protocol, current};
  }
}

export async function buildContinuationPatch({catalog, decl, bundle, state, messages, options = {}}) {
  const result = {
    ok: false, filesPatch: {}, deletedFiles: [], planID: null, planOpening: null, adoptedGroupID: null,
    promotedEventIDs: [], stateCarryoverEventID: null, summary: {}, warnings: [], conflicts: [],
  };
  const {filesPatch, warnings, conflicts} = result;
  try {
    const chat = messages === undefined ? null : readChatSession(messages, options);
    const target = state ?? chat?.session.latestRecord?.本局;
    if (!isMap(target) || target.开局?.已封卷 !== true || !isMap(bundle?.files)) throw new Error('续章须提供已封卷本局与基础世界书文件');
    const baseProtocol = createProtocol({catalog: options.baseCatalog ?? catalog, decl: options.baseDecl ?? decl});
    // 沿用协议的正式快照校验；模式 B 合流后用旧局 catalog 校验旧局快照，避免新增角色组被误判。
    baseProtocol.createReadView(target);
    const root = bundle.root ?? worldbookRoot;
    const put = writer(filesPatch, root, decl);
    const calendar = createCalendar(decl.calendar);
    const targetTime = target.世界.当前时间;
    const [targetStart] = calendar.time(targetTime);
    const openingStart = (target.开局?.开局时间 ? calendar.time(target.开局.开局时间)?.[0] : undefined) ?? targetStart;
    const locations = byID(catalog.entries?.地点), presetEvents = byID(catalog.events);
    const oldPlayer = target.开局.玩家;
    const adopt = oldPlayer.模式 === '自建' && (options.adoptCustomPlayer ?? true);
    const playAdopted = adopt && options.playAdoptedPlayer === true;
    const groupChoices = clone(target.开局.角色组);
    const addedGroupIDs = [];
    if (options.baseCatalog) {
      for (const group of catalog.groups) {
        if (has(groupChoices, group.id)) continue;
        const versionID = group.内容?.默认版本 ?? group.版本清单?.[0] ?? group.id;
        groupChoices[group.id] = {启用: true, 版本ID: versionID};
        addedGroupIDs.push(group.id);
      }
    }
    const planID = takeID(options.planID, `续章·${targetTime}`.replace(/[./\\]/gu, '·'),
      new Set(catalog.openingPlans.map(plan => plan.id)), conflicts, decl);
    result.planID = planID;

    let player = clone(oldPlayer);
    if (adopt) {
      const terms = [...FORBIDDEN_TERMS, ...list(decl.textRules?.禁用词).filter(isText)];
      const basic = cleanAdoptedProfile(oldPlayer.档案, terms);
      // 出生年属于纪年值，保留原值以兼容纪年前纪年。
      if (has(oldPlayer.档案, '出生年') && !terms.some(term => oldPlayer.档案.出生年.includes(term)))
        basic.出生年 = oldPlayer.档案.出生年;
      else delete basic.出生年;
      const used = usedGroupNames(catalog);
      const groupID = takeID(basic.姓名, '续章旅人', used, conflicts, decl, {namespace: '角色组ID'});
      const profileID = '初始';
      const whereabouts = target.角色.玩家?.所在 ?? target.世界.当前地点?.地标;
      const profile = {
        显示名: groupID, 基本信息: basic, ...pick(oldPlayer, ['初始能力', '初始装备']),
        ...(locations.has(whereabouts) ? {初始所在: whereabouts} : {}),
      };
      writeNewGroup(profile, groupID, profileID, {decl, put});
      groupChoices[groupID] = {启用: true, 版本ID: groupID};
      result.adoptedGroupID = groupID;
      if (playAdopted) player = {模式: '扮演', 扮演角色组: groupID, ...pick(oldPlayer, playerOptions)};
    }
    const mappedPlayer = playAdopted ? result.adoptedGroupID : null;
    const mapParticipants = ids => unique(list(ids).map(id => mappedPlayer && id === '玩家' ? mappedPlayer : id));
    const records = pairs(target.事件).filter(([id, record]) => record.状态 === 1 && !id.startsWith(DEBUT_PREFIX))
      .sort(([, left], [, right]) => calendar.time(left.实际时间)[0] - calendar.time(right.实际时间)[0]);
    const historyOptions = new Map(list(catalog.openingOptions?.内容?.选项).map(item => [item.事件ID, item.选项]));
    const historical = Object.fromEntries(records.filter(([id, record]) =>
      has(historyOptions.get(id), record.分支) && presetEvents.has(id)
      && calendar.time(presetEvents.get(id).内容.触发时间.最晚)[1] <= targetStart,
    ).map(([id, record]) => [id, record.分支]));
    const location = target.世界.当前地点;
    const openingHistory = new Set(pairs(chat?.openingRecord?.本局?.事件)
      .filter(([, record]) => record?.状态 === 1).map(([id]) => id));
    const newRecords = chat?.openingRecord
      ? records.filter(([id]) => !openingHistory.has(id))
      : records.filter(([id, record]) => {
        if (!presetEvents.has(id)) return true;
        const opening = calendar.time(presetEvents.get(id).内容?.触发时间?.最早)?.[0];
        const occurred = calendar.time(record.实际时间)?.[0];
        return opening !== undefined && opening > openingStart
          && occurred !== undefined && occurred > openingStart;
      });
    const lastNew = newRecords.at(-1);
    const latestSummary = lastNew?.[1].摘要 ?? (lastNew && presetEvents.get(lastNew[0])?.内容?.事件概要);
    const summaryText = latestSummary ? cleanText(latestSummary) : '';
    const synopsis = options.planSummary ?? unique([
      `从${targetTime}继续`, location?.地标, summaryText || location?.场景,
    ].filter(Boolean)).join('。');
    const plan = {
      概述: synopsis, 开局时间: targetTime, 角色组: groupChoices, 历史选择: historical,
      ...pick(target.开局, ['世界线']),
      ...(locations.has(location?.地标) ? {开局地点: location.地标} : {}),
    };
    put(`历史/开局方案/${planID}.yaml`, plan);

    const eventIDs = new Set([...catalog.eventIds, ...Object.keys(target.事件)]);
    const promoted = new Map(), promotionIDs = new Set(catalog.eventIds);
    if (options.promoteDynamicEvents === true) {
      let previous = null;
      for (const [id, record] of records) {
        if (presetEvents.has(id)) continue;
        const nextID = takeID(id, '续章事件', promotionIDs, conflicts, decl, {event: true});
        const participants = mapParticipants(record.实际参与者);
        const core = participants.filter(actor => groupChoices[actor]?.启用 === true);
        if (core.length !== participants.length) warnings.push(`事件 ${id} 的部分参与者无法登记为预设核心参与者`);
        if (record.地点 && !locations.has(record.地点)) warnings.push(`事件 ${id} 的地点未列入地点库`);
        if (record.结束事件串) warnings.push(`事件 ${id} 转正后无法保留动态收串字段`);
        const start = calendar.time(record.实际时间)[0];
        const value = promotedContent(record, nextID, core, locations, decl, previous?.start === start ? previous.id : null);
        previous = {id: nextID, start};
        put(`历史/事件/${nextID}/事件.txt`, value);
        promoted.set(id, nextID);
        eventIDs.add(nextID);
        result.promotedEventIDs.push(nextID);
      }
    }

    const {catalog: nextCatalog, decl: nextDecl} = await compileWorldbook(root, {
      fs: createMemFs({...bundle.files, ...filesPatch}), path: memPath,
    });
    const sealed = sealContinuation(nextCatalog, nextDecl, planID, player, plan, warnings);
    const {protocol} = sealed;
    let {current} = sealed;
    put(`历史/开局方案/${planID}.yaml`, plan);
    const commands = [];
    function append(command, label) {
      try {
        const applied = applyCommands(protocol, current, [command]);
        if (applied.失败.length) throw new Error(applied.失败[0].说明);
        current = applied.state;
        commands.push(command);
        return true;
      } catch (error) {
        warnings.push(`${label}：${error.message}`);
        return false;
      }
    }
    for (const [id, choice] of pairs(groupChoices)) {
      if (choice.启用 && (target.角色[id]?.已初始化 === true || id === result.adoptedGroupID))
        append({确认初始化: {角色组ID: id}}, `角色初始化 ${id}`);
    }
    const scene = {}, controlled = playerID(current);
    if (locations.has(location?.地标)) scene.当前地点 = pick(location, ['地标', '场景']);
    else if (location) warnings.push('当前地点无法通过写场景承接');
    const inScene = {}, whereabouts = {};
    for (const [id, choice] of pairs(groupChoices)) {
      if (!choice.启用 || id === controlled || addedGroupIDs.includes(id)) continue;
      const run = target.角色[id] ?? (id === result.adoptedGroupID ? target.角色.玩家 : undefined) ?? {};
      const prior = current.角色[id];
      const present = run.在场 === true && !['已故', '退场'].includes(run.存亡);
      if (has(run, '在场') || prior?.在场 === true) inScene[id] = present;
      if (!present && locations.has(run.所在)) whereabouts[id] = run.所在;
    }
    if (Object.keys(inScene).length) scene.在场 = inScene;
    if (Object.keys(whereabouts).length) scene.所在 = whereabouts;
    if (Object.keys(scene).length && !append({写场景: scene}, '写场景')) {
      if (scene.当前地点) append({写场景: {当前地点: scene.当前地点}}, '当前地点');
      for (const id of unique([...Object.keys(inScene), ...Object.keys(whereabouts)]))
        append({写场景: {
          ...(has(inScene, id) ? {在场: {[id]: inScene[id]}} : {}),
          ...(has(whereabouts, id) ? {所在: {[id]: whereabouts[id]}} : {}),
        }}, `场景角色 ${id}`);
    }
    for (const [id, record] of records) {
      const event = promoted.get(id) ?? id;
      const participants = mapParticipants(record.实际参与者);
      if (presetEvents.has(id) || promoted.has(id)) {
        const existing = current.事件[event];
        if (existing?.状态 === 1) {
          if (existing.分支 !== record.分支 || !deepEqual(existing.实际参与者, participants)
            || existing.显示标题 !== record.显示标题) warnings.push(`封卷已登记的事件 ${event} 与原记录有业务字段差异`);
          continue;
        }
        append({确认事件: {事件ID: event, 分支ID: record.分支, 实际参与者: participants,
          ...pick(record, ['显示标题'])}}, `事件 ${event}`);
      } else {
        const params = {
          事件ID: id, 摘要: record.摘要, 实际参与者: participants, 变化: [],
          ...pick(record, ['地点', '关键词', '结束事件串']),
        };
        if (!append({动态事件: params}, `动态事件 ${id}`) && has(params, '结束事件串')) {
          delete params.结束事件串;
          append({动态事件: params}, `动态事件 ${id}`);
        }
      }
    }
    for (const item of list(target.动态伏笔)) {
      const params = {操作: '新增', ...pick(item, ['伏笔ID', '内容', '相关角色', '相关地点', '预计时间'])};
      if (has(params, '相关角色')) params.相关角色 = mapParticipants(params.相关角色);
      append({动态伏笔: params}, `伏笔 ${item.伏笔ID}`);
    }
    const delta = carryoverChanges({before: current, target, decl: nextDecl, catalog: nextCatalog, mappedPlayer, warnings,
      skipGroups: addedGroupIDs});
    if (delta.length) {
      const id = takeID('续章·状态承接', '续章事件', eventIDs, conflicts, decl, {event: true});
      if (append({动态事件: {事件ID: id, 摘要: '续章前情状态承接', 变化: delta}}, '净差量'))
        result.stateCarryoverEventID = id;
    }
    const greeting = options.greeting ?? (chat?.cutoff?.role === 'assistant' && chat.cutoff.text
      ? chat.cutoff.text : bundle.planOpenings?.[target.开局.方案]?.开场白 ?? bundle.openingGreeting);
    result.planOpening = {开场白: greeting, 开场命令: commands, 玩家: player};
    if (!isText(greeting)) delete result.planOpening.开场白;
    result.ok = true;
    result.summary = {开局时间: targetTime, 文件: Object.keys(filesPatch).length, 开场命令: commands.length,
      转正事件: promoted.size, 承接变化: result.stateCarryoverEventID ? delta.length : 0};
  } catch (error) {
    warnings.push(error.message);
  }
  return result;
}
