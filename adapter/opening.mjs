// 开局草稿：把卡面初值、世界线、方案与玩家改动整理成 seal 的输入，并在内存中预演或准备第 0 楼记录。
// 这里不处理历史求解、排斥检查或命令语义；这些仍由 protocol.seal 与 applyCommands 决定。
import {escapeHtml} from './records.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {applyCommands} from '../core/commands.mjs';
import {conditionReferences} from '../core/conditions.mjs';
import {dimensionKeys, resolveDomain} from '../core/fields.mjs';
import {playerID} from '../core/protocol.mjs';
import {resolveEffectiveBasicInfo} from '../core/profiles.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';
import {codepointCompare, isMap, isText} from '../core/utils.mjs';
import {fromText} from './commands-parser.mjs';

const has = (value, key) => Object.hasOwn(value ?? {}, key);
const clone = value => value === undefined ? undefined : structuredClone(value);
const FIELDS = ['世界线', '开局时间', '方案', '角色组', '玩家', '历史选择'];
const MAP_FIELDS = new Set(['角色组', '历史选择']);
const GREETING_MODES = ['预设', '自动生成', '提示扩写', '手写'];
const PROFILE_TEXT_FIELDS = new Set(['姓名', '性别', '种族', '出身', '出生年']);
const PROFILE_LIST_FIELDS = new Set(['称号', '穿着习惯']);
const APPEARANCE_TEXT_FIELDS = new Set(['发色发型', '瞳色', '体型']);

export function openingError(error) {
  return {code: error?.code ?? '开局.失败', 说明: String(error?.message ?? error ?? '未知错误')};
}

// 方案条目只覆盖写出的字段；其余回退顶层打包值，未配置时为 []。返回结构可直接用于封卷与命令执行。
export function resolvePlanOpening(planID, openingSpec = {}) {
  const plan = typeof planID === 'string' && isMap(openingSpec?.planOpenings) && Object.hasOwn(openingSpec.planOpenings, planID)
    ? openingSpec.planOpenings[planID] : null;
  const list = value => Array.isArray(value) ? [...value] : [];
  const pick = (key, fallback) => has(plan, key) ? clone(plan[key]) : fallback;
  return {
    方案: planID ?? null,
    开场白: pick('开场白', typeof openingSpec?.openingGreeting === 'string' ? openingSpec.openingGreeting : ''),
    开场命令: pick('开场命令', list(openingSpec?.commands)),
    可选在场: pick('可选在场', list(openingSpec?.optionalPresent)),
    必需角色组: pick('必需角色组', list(openingSpec?.requiredGroups)),
    ...(has(plan, '玩家') ? {玩家: clone(plan.玩家)} : {}),
  };
}

// 方案提供同名字段时优先使用方案；玩家明确改过的字段覆盖方案；其余由卡面初值补充。
export function composeOpeningInput({defaults = {}, plan = null, overrides = {}} = {}) {
  const input = {}, source = plan?.内容 ?? {};
  for (const field of FIELDS) {
    if (field === '方案') continue;
    const value = has(overrides, field) ? overrides[field]
      : has(source, field) ? source[field]
        : has(defaults, field) ? defaults[field] : undefined;
    if (value !== undefined) input[field] = clone(value);
  }
  if (plan) input.方案 = plan.id;
  else if (!has(overrides, '方案') && has(defaults, '方案')) input.方案 = clone(defaults.方案);

  for (const field of MAP_FIELDS) {
    const base = has(source, field) ? source[field] : has(defaults, field) ? defaults[field] : undefined;
    const patch = overrides[field];
    if (!isMap(base) || !isMap(patch)) {
      if (patch !== undefined) input[field] = clone(patch);
      continue;
    }
    if (field === '角色组') {
      const merged = clone(base);
      for (const [id, item] of Object.entries(patch)) {
        merged[id] = isMap(merged[id]) && isMap(item) ? {...merged[id], ...clone(item)} : clone(item);
      }
      input[field] = merged;
    } else {
      input[field] = {...clone(base), ...clone(patch)};
    }
  }
  return input;
}

export function previewOpening(protocol, input) {
  try {
    return {ok: true, input: clone(input), state: protocol.seal(input)};
  } catch (error) {
    return {ok: false, input: clone(input), error: openingError(error)};
  }
}

// 当前地点写入后，扮演角色组自动在场并随当前地点移动，协议不允许用写场景改写它。
// 可选在场里被关停的角色同样静默略去：写场景的在场/所在删键，确认初始化整条省略；其余命令与字段原样保留。
// 扮演角色组只从写场景裁剪，确认初始化保留（否则玩家的角色会失去开局能力与装备）。
// 不在可选在场里的角色即使被关停也不裁剪，仍由协议触发明确失败。畸形命令不在此改写，仍交原校验。
const enabledGroup = (enabledGroups, id) => enabledGroups === undefined ? true
  : enabledGroups instanceof Set ? enabledGroups.has(id) : isMap(enabledGroups) && enabledGroups[id] === true;
const idSet = value => value instanceof Set ? value : new Set(Array.isArray(value) ? value : []);

export function adaptOpeningCommands(commands, player, options = {}) {
  if (!Array.isArray(commands)) return commands;
  const controlled = playerID({开局: {玩家: player}});
  const roleplay = controlled && controlled !== '玩家' ? controlled : null;
  const disabled = new Set();
  if (options?.enabledGroups !== undefined)
    for (const id of idSet(options?.optionalPresent)) if (!enabledGroup(options.enabledGroups, id)) disabled.add(id);
  const sceneSkip = new Set(disabled);
  if (roleplay) sceneSkip.add(roleplay);
  const result = [];
  for (const command of commands) {
    if (!isMap(command) || Object.keys(command).length !== 1) {
      result.push(clone(command));
      continue;
    }
    if (has(command, '确认初始化') && isMap(command.确认初始化) && disabled.has(command.确认初始化.角色组ID)) continue;
    if (!has(command, '写场景') || !isMap(command.写场景)) {
      result.push(clone(command));
      continue;
    }
    const scene = clone(command.写场景);
    let removed = false;
    for (const field of ['在场', '所在']) {
      if (!isMap(scene[field])) continue;
      for (const id of sceneSkip) {
        if (!has(scene[field], id)) continue;
        delete scene[field][id];
        removed = true;
      }
      if (!Object.keys(scene[field]).length) delete scene[field];
    }
    if (!removed) result.push(clone(command));
    else if (Object.keys(scene).length) result.push({写场景: scene});
  }
  return result;
}

const CONDITION_COMBINATORS = ['all', 'any', 'none'];

function emptyMandatory() {
  return {events: new Map(), groups: new Set()};
}

function mergeEventBranches(map, eventID, branchIDs) {
  const existing = map.get(eventID);
  if (!existing) {
    map.set(eventID, new Set(branchIDs));
  } else {
    for (const branchID of branchIDs) existing.add(branchID);
  }
}

// 沿用 core/conditions.mjs 的德摩根律规则，提取门槛下必经前置事件（含可选分支ID）与直接必选角色组。
function extractMandatory(gate, negative = false) {
  if (!isMap(gate) || Object.keys(gate).length !== 1) return emptyMandatory();
  const [[type, value]] = Object.entries(gate);
  if (type === '事件确认') {
    const out = emptyMandatory();
    if (!negative && isMap(value) && isText(value.事件ID)) {
      const branches = isText(value.分支ID) ? [value.分支ID] : [];
      out.events.set(value.事件ID, new Set(branches));
    }
    return out;
  }
  if (type === '角色启用') {
    const out = emptyMandatory();
    if (!negative && isMap(value) && isText(value.角色组ID)) out.groups.add(value.角色组ID);
    return out;
  }
  if (!CONDITION_COMBINATORS.includes(type) || !Array.isArray(value) || !value.length) return emptyMandatory();
  const neg = type === 'none' ? !negative : negative;
  const children = value.map(child => extractMandatory(child, neg));
  const all = (type === 'all' && !negative) || (type === 'any' && negative) || (type === 'none' && !negative);
  const out = emptyMandatory();
  if (all) {
    for (const child of children) {
      for (const [eventID, branches] of child.events) mergeEventBranches(out.events, eventID, branches);
      for (const groupID of child.groups) out.groups.add(groupID);
    }
    return out;
  }
  const [first, ...rest] = children;
  for (const [eventID, branches] of first.events) {
    if (!rest.every(child => child.events.has(eventID))) continue;
    const sharedBranches = new Set([...branches].filter(branchID =>
      rest.every(child => child.events.get(eventID).has(branchID))));
    out.events.set(eventID, sharedBranches);
  }
  for (const groupID of first.groups) {
    if (rest.every(child => child.groups.has(groupID))) out.groups.add(groupID);
  }
  return out;
}

// 汇总当前方案下必须启用的角色组与原因：方案必需角色组、非可选的开场命令涉及角色、生效历史事件及其传递前置门槛依赖、玩家扮演组。
// 返回 {角色组ID: [原因…]}；原因去重，顺序稳定。非预设开场白模式传 includeStatic: false 时不强加静态方案命令与必需角色组。
export function requiredOpeningGroups({catalog = {}, planID = null, openingSpec = {}, choiceOverrides = {}, player = null,
  state = null, includeStatic = true} = {}) {
  const active = resolvePlanOpening(planID, openingSpec);
  const optional = new Set(active.可选在场);
  const groups = new Set((catalog.groups ?? []).map(group => group.id));
  const events = new Map((catalog.events ?? []).map(event => [event.id, event]));
  const plans = new Map((catalog.openingPlans ?? []).map(plan => [plan.id, plan]));
  const required = Object.create(null);
  const add = (id, reason) => {
    if (typeof id !== 'string' || !id || id === '玩家' || !groups.has(id)) return;
    const reasons = required[id] ?? (required[id] = []);
    if (!reasons.includes(reason)) reasons.push(reason);
  };
  if (includeStatic) {
    for (const id of active.必需角色组) add(id, '开局方案必需角色组');
    const commandAdd = id => { if (!optional.has(id)) add(id, '开场命令必需在场或初始化'); };
    for (const command of active.开场命令) {
      if (!isMap(command) || Object.keys(command).length !== 1) continue;
      const scene = command.写场景;
      const params = command.确认事件 ?? command.确认动态事件;
      if (has(command, '写场景') && isMap(scene)) {
        for (const field of ['在场', '所在']) if (isMap(scene[field]))
          for (const id of Object.keys(scene[field])) commandAdd(id);
      } else if (has(command, '确认初始化') && isMap(command.确认初始化)) {
        commandAdd(command.确认初始化.角色组ID);
      } else if (isMap(params)) {
        for (const id of Array.isArray(params.实际参与者) ? params.实际参与者 : []) commandAdd(id);
        const event = has(command, '确认事件') ? events.get(params.事件ID) : null;
        for (const id of event?.内容?.核心参与者 ?? []) commandAdd(id);
      }
    }
  }
  const findBranchGate = (event, branchID) => {
    if (!event || !isText(branchID)) return null;
    const branches = Array.isArray(event.内容?.分支) ? event.内容.分支 : [];
    return branches.find(item => item?.分支ID === branchID)?.门槛 ?? null;
  };
  const plan = planID ? plans.get(planID) : null;
  const base = isMap(state?.开局?.历史选择) ? state.开局.历史选择
    : isMap(plan?.内容?.历史选择) ? plan.内容.历史选择 : {};
  const history = {...base, ...(isMap(choiceOverrides) ? choiceOverrides : {})};
  for (const [rootEventID, rootBranchID] of Object.entries(history)) {
    if (!rootBranchID || rootBranchID === '未发生') continue;
    const rootEvent = events.get(rootEventID), rootName = rootEvent?.内容?.事件标题 ?? rootEventID;
    for (const id of rootEvent?.内容?.核心参与者 ?? []) add(id, `前置历史事件「${rootName}」核心参与者`);
    const visitedEvents = new Set([rootEventID]);
    const visitedBranches = new Set();
    const queue = [];
    const enqueue = (eventID, branches) => {
      if (eventID === rootEventID) return;
      queue.push({eventID, branches: new Set(branches)});
    };
    const rootGates = [rootEvent?.内容?.门槛, findBranchGate(rootEvent, rootBranchID)].filter(Boolean);
    for (const gate of rootGates) {
      const extracted = extractMandatory(gate);
      for (const gid of extracted.groups) add(gid, `前置历史事件「${rootName}」门槛依赖`);
      for (const [prereqID, branches] of extracted.events) enqueue(prereqID, branches);
    }
    while (queue.length) {
      const {eventID: prereqID, branches} = queue.shift();
      const prereq = events.get(prereqID), prereqName = prereq?.内容?.事件标题 ?? prereqID;
      const gatesToCheck = [];
      if (!visitedEvents.has(prereqID)) {
        visitedEvents.add(prereqID);
        for (const id of prereq?.内容?.核心参与者 ?? []) {
          add(id, `前置历史事件「${rootName}」依赖的「${prereqName}」核心参与者`);
        }
        if (prereq?.内容?.门槛) gatesToCheck.push(prereq.内容.门槛);
      }
      const branchSet = new Set(branches);
      const historyBranch = history[prereqID];
      if (isText(historyBranch) && historyBranch !== '未发生') branchSet.add(historyBranch);
      for (const branchID of branchSet) {
        const key = `${prereqID}\0${branchID}`;
        if (visitedBranches.has(key)) continue;
        visitedBranches.add(key);
        const branchGate = findBranchGate(prereq, branchID);
        if (branchGate) gatesToCheck.push(branchGate);
      }
      for (const gate of gatesToCheck) {
        const extracted = extractMandatory(gate);
        for (const gid of extracted.groups) add(gid, `前置历史事件「${rootName}」依赖的「${prereqName}」门槛依赖`);
        for (const [nextID, nextBranches] of extracted.events) enqueue(nextID, nextBranches);
      }
    }
  }
  const controlled = playerID({开局: {玩家: player}});
  if (controlled && controlled !== '玩家') add(controlled, '玩家扮演角色组');
  return required;
}

// 最终封卷与全部开场命令成功后才生成记录草稿；任一条失败都返回失败，不暴露部分本局。
export function prepareOpeningRecord(protocol, input, commands, options = {}) {
  let state;
  try { state = protocol.seal(input); }
  catch (error) { return {ok: false, 阶段: '封卷', error: openingError(error)}; }

  // 记录里保存实际执行的命令，重放才能得到同一状态。
  const adjusted = adaptOpeningCommands(commands, state.开局?.玩家, options);
  let executed;
  try { executed = applyCommands(protocol, state, adjusted); }
  catch (error) { return {ok: false, 阶段: '开场命令', error: openingError(error)}; }
  if (executed.失败?.length) {
    const first = executed.失败[0];
    return {ok: false, 阶段: '开场命令', failures: clone(executed.失败),
      error: {code: '开场.命令', 说明: `有 ${executed.失败.length} 条开场命令未执行：${first.错误码} ${first.说明}`}};
  }
  return {ok: true, record: {
    本局: executed.state,
    命令: clone(adjusted),
    失败: [],
    已写入: clone(executed.已写入 ?? []),
    记账: {方式: '开场命令', 应答格式: '无', 状态: '成功', 尝试次数: 1},
  }};
}

// 提取命令列表中首条 写场景.当前地点.地标。
function commandLocationOf(commands, locationMap) {
  for (const command of Array.isArray(commands) ? commands : []) {
    const landmark = command?.写场景?.当前地点?.地标;
    if (typeof landmark === 'string' && locationMap.has(landmark)) return landmark;
  }
  return null;
}

// 构造按上下级层级排布的地点选择列表。
function buildLocationList(locations) {
  if (!locations.length) return [];
  const byId = new Map(locations.map(entry => [entry.id, entry]));
  const children = new Map();
  const roots = [];
  for (const entry of locations) {
    const parent = typeof entry.上级 === 'string' && byId.has(entry.上级) ? entry.上级 : null;
    if (parent) {
      const list = children.get(parent) ?? [];
      list.push(entry);
      children.set(parent, list);
    } else {
      roots.push(entry);
    }
  }
  const sortById = items => [...items].sort((a, b) => codepointCompare(a.id, b.id));
  const result = [];
  const visited = new Set();
  function walk(entry, depth, chain) {
    if (visited.has(entry.id)) return;
    visited.add(entry.id);
    const pathChain = [...chain, entry.id];
    result.push({
      id: entry.id,
      上级: entry.上级 ?? null,
      深度: depth,
      路径: pathChain.join(' / '),
      标签: `${'　'.repeat(depth)}${entry.id}${depth > 0 ? `（${pathChain.slice(0, -1).join(' / ')}）` : ''}`,
    });
    for (const child of sortById(children.get(entry.id) ?? [])) walk(child, depth + 1, pathChain);
  }
  for (const root of sortById(roots)) walk(root, 0, []);
  for (const entry of sortById(locations)) if (!visited.has(entry.id)) walk(entry, 0, []);
  return result;
}

function cleanListInput(value) {
  const raw = Array.isArray(value) ? value
    : typeof value === 'string' ? value.split(/[\r\n,，、]+/) : [];
  return raw.map(item => String(item ?? '').trim()).filter(Boolean);
}

function cleanAbilityMap(raw, dimensions = {}) {
  const out = {};
  for (const [name, value] of Object.entries(raw ?? {})) {
    const dim = dimensions[name];
    if (!dim) continue;
    if (dim.类型 === '等级映射') {
      if (!isMap(value)) continue;
      const entries = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.trim());
      if (entries.length) out[name] = Object.fromEntries(entries);
    } else if (dim.类型 === '单值等级') {
      if (typeof value === 'string' && value.trim()) out[name] = value.trim();
    } else if (dim.类型 === '集合') {
      const list = [...new Set(cleanListInput(value))];
      if (list.length) out[name] = list;
    }
  }
  return out;
}

function buildAbilityMeta(decl, catalog) {
  const dims = decl.ability?.维度 ?? {};
  return Object.entries(dims).map(([name, dim]) => {
    let memberOptions = [];
    if (dim.类型 === '集合' && isMap(dim.成员) && dim.成员.条目库) {
      const entries = catalog.entries?.[dim.成员.条目库] ?? [];
      memberOptions = entries
        .filter(entry => Object.entries(dim.成员.条件 ?? {}).every(([k, v]) => entry.内容?.[k] === v))
        .map(entry => ({id: entry.id, 名称: entry.内容?.名称 ?? entry.id}));
    }
    return {
      名称: name,
      类型: dim.类型,
      等级序列: dim.等级 ? resolveDomain(`等级.${dim.等级}`, decl) : [],
      键列表: dim.类型 === '等级映射' ? dimensionKeys(dim) : [],
      成员选项: memberOptions,
    };
  });
}

export function createOpeningDraft({protocol, catalog, decl, defaults = {}, commands = [], openingSpec = null}) {
  // 兼容旧调用：只传 commands 时按顶层单方案处理；打包值存在时以它为准。
  const spec = {
    openingGreeting: typeof openingSpec?.openingGreeting === 'string' ? openingSpec.openingGreeting : '',
    commands: Array.isArray(openingSpec?.commands) ? openingSpec.commands : commands,
    optionalPresent: Array.isArray(openingSpec?.optionalPresent) ? openingSpec.optionalPresent : [],
    requiredGroups: Array.isArray(openingSpec?.requiredGroups) ? openingSpec.requiredGroups : [],
    planOpenings: isMap(openingSpec?.planOpenings) ? openingSpec.planOpenings : {},
  };
  const calendar = createCalendar(decl.calendar);
  const worldlines = [...(catalog.worldlines ?? [])].sort((a, b) => codepointCompare(a.id, b.id));
  const worldlineMap = new Map(worldlines.map(wl => [wl.id, wl]));
  const plans = catalog.openingPlans ?? [];
  const planMap = new Map(plans.map(plan => [plan.id, plan]));
  const groupMap = new Map((catalog.groups ?? []).map(group => [group.id, group]));
  const eventMap = new Map((catalog.events ?? []).map(event => [event.id, event]));
  // 事件确认引用的正/反向图：门槛与分支门槛中的事件确认按 none 极性拆成前置与排斥两类。
  const positiveDependents = new Map(), negativeDependents = new Map();
  for (const event of eventMap.values()) {
    const gates = [event.内容?.门槛];
    for (const branch of Array.isArray(event.内容?.分支) ? event.内容.分支 : []) gates.push(branch.门槛);
    for (const gate of gates) for (const reference of conditionReferences(gate)) {
      if (typeof reference.事件ID !== 'string') continue;
      const index = reference.排斥 ? negativeDependents : positiveDependents;
      if (!index.has(reference.事件ID)) index.set(reference.事件ID, new Set());
      index.get(reference.事件ID).add(event.id);
    }
  }
  const dependentCache = new Map();
  const locations = catalog.entries?.地点 ?? [];
  const locationMap = new Map(locations.map(entry => [entry.id, entry]));
  const locationOptions = buildLocationList(locations);
  const firstLocationId = locations.length ? [...locations].sort((a, b) => codepointCompare(a.id, b.id))[0].id : null;
  const optionSource = catalog.openingOptions?.内容 ?? null;
  const freeCombination = optionSource?.自由组合 === true;
  const options = Array.isArray(optionSource?.选项) ? optionSource.选项 : [];
  const abilityMeta = buildAbilityMeta(decl, catalog);
  const skillMeta = (catalog.entries?.技能 ?? []).map(entry => ({id: entry.id, 名称: entry.内容?.名称 ?? entry.id}));
  const equipBase = (catalog.entries?.装备 ?? []).map(entry => ({
    id: entry.id, 名称: entry.内容?.名称 ?? entry.id, 唯一: entry.内容?.唯一 === true,
  }));
  const equipStates = resolveDomain('词表.装备状态', decl);

  function initialWorldAndPlan() {
    let initPlan = has(defaults, '方案') && planMap.has(defaults.方案) ? defaults.方案 : null;
    let initWorldline = null;
    if (worldlines.length) {
      initWorldline = has(defaults, '世界线') && worldlineMap.has(defaults.世界线) ? defaults.世界线
        : initPlan && worldlineMap.has(planMap.get(initPlan)?.内容?.世界线) ? planMap.get(initPlan).内容.世界线
          : worldlines.find(wl => wl.内容?.默认 === true)?.id ?? worldlines[0].id;
      if (initPlan && planMap.get(initPlan)?.内容?.世界线 && planMap.get(initPlan).内容.世界线 !== initWorldline) initPlan = null;
    }
    return {planId: initPlan, worldlineId: initWorldline};
  }

  let {planId, worldlineId} = initialWorldAndPlan();

  let overrides = {}, failure = null, preview = null;
  // 玩家选择与档案草稿是同一份状态：结构化表单、YAML 文本框、预览与提交都读这里。
  let playerMode = '自建', roleGroup = null, profileDraft = {}, initialAbility = {}, initialEquipment = [], profileText = '{}';
  let customEquipments = [], customSkills = [], extraSkills = [], removedSkills = [];
  let rpAbilityOverrides = {}, rpRemovedAbilities = [], rpExtraEquipments = [], rpRemovedEquipments = [];
  let playerTouched = false, profileFailure = null;
  let locationOverride = null, locationTouched = false;
  let greetingModeTouched = false, greetingHint = '', customGreeting = '';

  const planContent = () => planId ? planMap.get(planId)?.内容 ?? {} : {};
  const stateNow = () => preview?.state ?? null;
  const activeNow = () => resolvePlanOpening(planId, spec);
  const hasPresetGreeting = () => Boolean(activeNow().开场白?.trim() || (!worldlines.length && activeNow().开场命令.length > 0));
  let greetingMode = worldlines.length && !planId ? '自动生成' : (hasPresetGreeting() ? '预设' : '自动生成');

  const sourcePlayer = () => {
    const active = activeNow();
    if (isMap(active.玩家)) return active.玩家;
    const source = planContent(), base = has(source, '玩家') ? source.玩家 : defaults.玩家;
    return isMap(base) ? base : {模式: '自建', 档案: {}};
  };
  function cleanRpAbilityOverrides(raw) {
    const dims = decl.ability?.维度 ?? {};
    const out = {};
    for (const [name, value] of Object.entries(raw ?? {})) {
      const dim = dims[name];
      if (!dim) continue;
      if (dim.类型 === '等级映射') {
        if (!isMap(value)) continue;
        const entries = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.trim());
        if (entries.length) out[name] = Object.fromEntries(entries);
      } else if (dim.类型 === '单值等级') {
        if (typeof value === 'string' && value.trim()) out[name] = value.trim();
      } else if (dim.类型 === '集合') {
        out[name] = [...new Set(cleanListInput(value))];
      }
    }
    return out;
  }
  function clearRoleplayIncremental() {
    rpAbilityOverrides = {};
    rpRemovedAbilities = [];
    rpExtraEquipments = [];
    rpRemovedEquipments = [];
    extraSkills = [];
    removedSkills = [];
  }
  function playerNow() {
    const common = {
      ...(customEquipments.length ? {自定义装备: clone(customEquipments)} : {}),
      ...(customSkills.length ? {自定义技能: clone(customSkills)} : {}),
      ...(extraSkills.length ? {额外技能: [...extraSkills]} : {}),
      ...(removedSkills.length ? {移除技能: [...removedSkills]} : {}),
    };
    if (playerMode === '扮演') {
      const cleanedOverrides = cleanRpAbilityOverrides(rpAbilityOverrides);
      const cleanedExtraEquip = rpExtraEquipments.filter(item => isMap(item) && item.装备ID);
      return {
        模式: '扮演',
        ...(roleGroup ? {扮演角色组: roleGroup} : {}),
        ...(Object.keys(cleanedOverrides).length ? {能力覆写: cleanedOverrides} : {}),
        ...(rpRemovedAbilities.length ? {移除能力: [...rpRemovedAbilities]} : {}),
        ...(cleanedExtraEquip.length ? {额外装备: clone(cleanedExtraEquip)} : {}),
        ...(rpRemovedEquipments.length ? {移除装备: [...rpRemovedEquipments]} : {}),
        ...common,
      };
    }
    const cleanedAbility = cleanAbilityMap(initialAbility, decl.ability?.维度);
    const cleanedEquipment = initialEquipment.filter(item => isMap(item) && item.装备ID);
    return {
      模式: '自建',
      档案: clone(profileDraft),
      ...(Object.keys(cleanedAbility).length ? {初始能力: cleanedAbility} : {}),
      ...(cleanedEquipment.length ? {初始装备: clone(cleanedEquipment)} : {}),
      ...common,
    };
  }
  // 未编辑玩家选择时，方案或卡面初值提供模式、扮演角色组与档案草稿；编辑过就保留用户的选择。
  function adoptSourcePlayer() {
    const source = sourcePlayer();
    playerMode = source.模式 === '扮演' ? '扮演' : '自建';
    roleGroup = playerMode === '扮演' ? source.扮演角色组 ?? null : null;
    profileDraft = isMap(source.档案) ? clone(source.档案) : {};
    initialAbility = isMap(source.初始能力) ? clone(source.初始能力) : {};
    initialEquipment = Array.isArray(source.初始装备) ? clone(source.初始装备) : [];
    customEquipments = Array.isArray(source.自定义装备) ? clone(source.自定义装备) : [];
    customSkills = Array.isArray(source.自定义技能) ? clone(source.自定义技能) : [];
    extraSkills = Array.isArray(source.额外技能) ? [...source.额外技能] : [];
    removedSkills = Array.isArray(source.移除技能) ? [...source.移除技能] : [];
    rpAbilityOverrides = isMap(source.能力覆写) ? clone(source.能力覆写) : {};
    rpRemovedAbilities = Array.isArray(source.移除能力) ? [...source.移除能力] : [];
    rpExtraEquipments = Array.isArray(source.额外装备) ? clone(source.额外装备) : [];
    rpRemovedEquipments = Array.isArray(source.移除装备) ? [...source.移除装备] : [];
    profileText = stringifyYaml(profileDraft);
    profileFailure = null;
  }

  function sealClean(cleanPlayer) {
    const input = composeOpeningInput({
      defaults,
      plan: planId ? planMap.get(planId) : null,
      overrides: {
        ...overrides,
        方案: planId,
        玩家: cleanPlayer,
        ...(worldlines.length && worldlineId ? {世界线: worldlineId} : {}),
      },
    });
    try { return protocol.seal(input); } catch { return null; }
  }

  function roleplayBaselineNow() {
    if (playerMode !== '扮演' || !roleGroup || !groupMap.has(roleGroup)) return null;
    const choices = resolvedGroupChoices();
    if (choices[roleGroup]?.启用 !== true) return null;
    const cleanState = sealClean({模式: '扮演', 扮演角色组: roleGroup});
    if (!cleanState) return null;
    try { return protocol.roleplayBaseline(cleanState, roleGroup); } catch { return null; }
  }

  function equipMetaNow(cleanState = null) {
    const baseState = cleanState ?? sealClean({模式: '自建', 档案: {}});
    const enabledGroups = baseState ? enabledNow(baseState)
      : Object.fromEntries(Object.entries(resolvedGroupChoices()).map(([id, choice]) => [id, choice.启用 === true]));
    const displayOf = id => groupNow(id)?.显示名 ?? groupMap.get(id)?.内容?.显示名 ?? id;
    return equipBase.map(entry => {
      const holders = [];
      if (baseState?.角色) {
        for (const [id, run] of Object.entries(baseState.角色)) {
          if (groupMap.has(id) && has(run?.装备, entry.id)) holders.push(id);
        }
      }
      let ownerIds = [...new Set(holders)];
      if (!ownerIds.length) {
        for (const group of catalog.groups ?? []) {
          if (enabledGroups[group.id] !== true) continue;
          const declared = (group.内容?.档案 ?? group.档案 ?? []).some(profile =>
            Array.isArray(profile.初始装备) && profile.初始装备.some(item => item?.装备ID === entry.id));
          if (declared) ownerIds.push(group.id);
        }
        ownerIds = [...new Set(ownerIds)];
      }
      ownerIds.sort(codepointCompare);
      return {
        id: entry.id,
        名称: entry.名称,
        唯一: entry.唯一,
        原主: ownerIds.map(id => ({id, 显示名: displayOf(id)})),
      };
    });
  }

  const inputNow = () => composeOpeningInput({
    defaults,
    plan: planId ? planMap.get(planId) : null,
    overrides: {
      ...overrides,
      方案: planId,
      玩家: playerNow(),
      ...(worldlines.length && worldlineId ? {世界线: worldlineId} : {}),
    },
  });

  const currentEffectiveTime = () => has(overrides, '开局时间') ? overrides.开局时间
    : stateNow()?.开局?.开局时间 ?? planContent().开局时间 ?? defaults.开局时间 ?? '';

  const enabledNow = state => Object.fromEntries(Object.entries(state?.开局?.角色组 ?? {})
    .map(([id, run]) => [id, run?.启用 === true]));

  const requiredNow = state => requiredOpeningGroups({
    catalog, planID: planId, openingSpec: spec, choiceOverrides: overrides.历史选择,
    player: state?.开局?.玩家 ?? playerNow(), state, includeStatic: greetingMode === '预设',
  });

  function resolveDefaultLocation(state = stateNow()) {
    if (!locations.length) return null;
    const plan = planId ? planMap.get(planId) : null;
    const planLoc = typeof plan?.内容?.开局地点 === 'string' && locationMap.has(plan.内容.开局地点) ? plan.内容.开局地点 : null;
    const cmdLoc = greetingMode === '预设' ? commandLocationOf(activeNow().开场命令, locationMap) : null;
    if (plan && (planLoc || cmdLoc)) return planLoc ?? cmdLoc;
    if (playerMode === '扮演' && roleGroup) {
      const stateLoc = state?.角色?.[roleGroup]?.所在;
      if (typeof stateLoc === 'string' && locationMap.has(stateLoc)) return stateLoc;
      const initLoc = groupMap.get(roleGroup)?.内容?.初始所在;
      if (typeof initLoc === 'string' && locationMap.has(initLoc)) return initLoc;
    }
    if (planLoc) return planLoc;
    const topLoc = commandLocationOf(spec.commands, locationMap);
    if (topLoc) return topLoc;
    return firstLocationId;
  }

  const currentLocation = (state = stateNow()) => {
    if (!locations.length) return null;
    if (locationTouched && locationOverride && locationMap.has(locationOverride)) return locationOverride;
    return resolveDefaultLocation(state);
  };

  function presetDeviation() {
    if (greetingMode !== '预设') return null;
    if (worldlines.length && !planId) {
      return '当前为无预设（自由开局），建议切换为 AI 自动生成、提示扩写或玩家手写开场白。';
    }
    const plan = planId ? planMap.get(planId) : null;
    const baseTime = plan?.内容?.开局时间 ?? defaults.开局时间;
    const nowTime = currentEffectiveTime();
    const timeChanged = has(overrides, '开局时间') && baseTime && nowTime !== baseTime;
    const presetLoc = (typeof plan?.内容?.开局地点 === 'string' && locationMap.has(plan.内容.开局地点) ? plan.内容.开局地点 : null)
      ?? commandLocationOf(activeNow().开场命令, locationMap);
    const locChanged = locationTouched && presetLoc && locationOverride && locationOverride !== presetLoc;
    const baseWl = plan?.内容?.世界线 ?? defaults.世界线 ?? null;
    const wlChanged = Boolean(worldlines.length && baseWl && worldlineId && worldlineId !== baseWl);
    if (timeChanged || locChanged || wlChanged) {
      return '已调整时间、地点或世界线，预设精修开场白可能与当前设定不符，建议切换为 AI 自动生成、提示扩写或玩家手写开场白。';
    }
    return null;
  }

  // 与 seal() 的 世界线 → 方案 → 输入覆盖 → 角色组默认 次序一致，且不读可能滞后的 stateNow()。
  function resolvedGroupChoices(input = inputNow()) {
    const worldlineSource = worldlineId ? worldlineMap.get(worldlineId)?.内容 ?? {} : {};
    const planSource = planId ? planMap.get(planId)?.内容 ?? {} : {};
    const config = isMap(input?.角色组) ? input.角色组 : {};
    const ownChoice = (source, id) => has(source ?? {}, id) && isMap(source[id]) ? source[id] : {};
    const choices = {};
    for (const [id, group] of groupMap) {
      const override = {...ownChoice(worldlineSource.角色组, id), ...ownChoice(planSource.角色组, id),
        ...ownChoice(config, id)};
      choices[id] = {
        启用: has(override, '启用') ? override.启用 === true : group.内容?.默认启用 === true,
        版本ID: has(override, '版本ID') ? override.版本ID : group.内容?.默认版本 ?? id,
      };
    }
    return choices;
  }

  function transitivePositiveDependents(eventID) {
    const cached = dependentCache.get(eventID);
    if (cached) return cached;
    const found = new Set(), stack = [...(positiveDependents.get(eventID) ?? [])];
    while (stack.length) {
      const id = stack.pop();
      if (found.has(id)) continue;
      found.add(id);
      for (const next of positiveDependents.get(id) ?? []) if (!found.has(next)) stack.push(next);
    }
    dependentCache.set(eventID, found);
    return found;
  }

  function branchUsable(event, branchID, probeState) {
    const branch = (Array.isArray(event.内容?.分支) ? event.内容.分支 : []).find(item => item.分支ID === branchID);
    return Boolean(branch) && (!branch.门槛 || protocol.evaluate(probeState, branch.门槛) === true);
  }

  // 探测态下门槛与所选分支是否仍成立；条件求值异常时保留覆盖，交由后续封卷报错。
  function overrideProbeValid(event, branch, probeState) {
    if (!probeState) return false;
    try {
      return (!event.内容?.门槛 || protocol.evaluate(probeState, event.内容.门槛) === true)
        && (branch === '未发生' || branchUsable(event, branch, probeState));
    } catch { return true; }
  }

  function clearHistoryOverride(eventID) {
    const rest = {...(overrides.历史选择 ?? {})};
    delete rest[eventID];
    if (Object.keys(rest).length) overrides = {...overrides, 历史选择: rest};
    else { const copy = {...overrides}; delete copy.历史选择; overrides = copy; }
  }

  // 以开局时间封卷，抑制目标事件本身、更晚起点事件、正向下游与同起点排斥方，再评估门槛；
  // 同年先决事件因此能在 probeState 中正常确认，且更晚的日粒度事件不会反向泄漏。
  function probeBeforeEvent(event, {input, openingInterval, currentGroups, effectiveHistory}) {
    const latest = calendar.time(event?.内容?.触发时间?.最晚);
    if (!latest || !openingInterval || !input?.开局时间 || event.内容?.确认策略 === '仅作候选'
      || latest[1] > openingInterval[0]) return null;
    const history = isMap(effectiveHistory) ? effectiveHistory : {};
    const posDeps = transitivePositiveDependents(event.id);
    const negatives = negativeDependents.get(event.id) ?? new Set();
    const inPast = other => {
      if (!other || other.内容?.确认策略 === '仅作候选') return false;
      const otherLatest = calendar.time(other.内容?.触发时间?.最晚);
      return Boolean(otherLatest) && otherLatest[1] <= openingInterval[0];
    };
    const suppress = {[event.id]: '未发生'};
    for (const other of eventMap.values()) {
      if (other.id === event.id || !inPast(other)) continue;
      const otherLatest = calendar.time(other.内容.触发时间.最晚);
      const sameStartNegative = otherLatest[0] === latest[0] && negatives.has(other.id)
        && (history[other.id] === undefined || history[other.id] === '未发生');
      if (otherLatest[0] > latest[0] || posDeps.has(other.id) || sameStartNegative) suppress[other.id] = '未发生';
    }
    const fullPrefix = {}, strictPrefix = {};
    for (const [eventID, branch] of Object.entries(history)) {
      if (eventID === event.id || posDeps.has(eventID)) continue;
      const other = eventMap.get(eventID);
      if (!inPast(other)) continue;
      const otherLatest = calendar.time(other.内容.触发时间.最晚);
      if (otherLatest[0] <= latest[0]) fullPrefix[eventID] = branch;
      if (otherLatest[0] < latest[0]) strictPrefix[eventID] = branch;
    }
    const base = {
      ...(worldlines.length && worldlineId ? {世界线: worldlineId} : {}),
      开局时间: input.开局时间,
      角色组: currentGroups,
      玩家: {模式: '自建', 档案: {}},
    };
    const attempts = [fullPrefix];
    if (Object.keys(strictPrefix).length !== Object.keys(fullPrefix).length) attempts.push(strictPrefix);
    attempts.push({});
    let probeState = null;
    for (const prefix of attempts) {
      try { probeState = protocol.seal({...base, 历史选择: {...prefix, ...suppress}}); break; } catch {}
    }
    if (!probeState) return null;
    probeState.世界.当前时间 = event.内容.触发时间.最晚;
    return probeState;
  }

  // 清理已不再早于当前开局时间的失效历史覆盖；切世界线时按起点升序清理新世界线门槛或分支门槛不成立的覆盖。
  function pruneExpiredHistory({worldlineChanged = false} = {}) {
    if (!isMap(overrides.历史选择) || !Object.keys(overrides.历史选择).length) return;
    const openingInterval = calendar.time(inputNow().开局时间);
    if (!openingInterval) return;
    const rows = [];
    for (const eventID of Object.keys(overrides.历史选择)) {
      const event = eventMap.get(eventID);
      const latest = event ? calendar.time(event.内容?.触发时间?.最晚) : null;
      if (!event || event.内容?.确认策略 === '仅作候选' || !latest || latest[1] > openingInterval[0]) clearHistoryOverride(eventID);
      else rows.push({eventID, event, latest});
    }
    if (!worldlineChanged) return;
    rows.sort((left, right) => left.latest[0] - right.latest[0] || codepointCompare(left.eventID, right.eventID));
    // 同年逆 codepoint 顺序时，上游可能在同趟稍后才被清理；反复扫描直至一轮无新增删除。
    let removed = true;
    while (removed) {
      removed = false;
      for (const {eventID, event} of rows) {
        if (!has(overrides.历史选择 ?? {}, eventID)) continue;
        const input = inputNow();
        const currentGroups = resolvedGroupChoices(input);
        const effectiveHistory = isMap(input.历史选择) ? input.历史选择 : {};
        const coreParticipants = Array.isArray(event.内容?.核心参与者) ? event.内容.核心参与者 : [];
        if (coreParticipants.some(id => currentGroups[id]?.启用 !== true)) {
          clearHistoryOverride(eventID);
          removed = true;
          continue;
        }
        const probeState = probeBeforeEvent(event, {input, openingInterval, currentGroups, effectiveHistory});
        if (!overrideProbeValid(event, effectiveHistory[eventID], probeState)) {
          clearHistoryOverride(eventID);
          removed = true;
        }
      }
    }
  }

  function groupNow(id) {
    const group = groupMap.get(id);
    if (!group) return null;
    const effective = stateNow()?.开局?.角色组?.[id] ?? {};
    const fromOverride = overrides.角色组?.[id] ?? {};
    const declared = group.内容 ?? {};
    return {
      id,
      显示名: declared.显示名 ?? id,
      分类: declared.分类 ?? '',
      角色包: declared.角色包 ?? '',
      启用: has(fromOverride, '启用') ? fromOverride.启用
        : has(effective, '启用') ? effective.启用 : declared.默认启用 === true,
      版本ID: has(fromOverride, '版本ID') ? fromOverride.版本ID
        : has(effective, '版本ID') ? effective.版本ID : declared.默认版本 ?? group.版本清单?.[0] ?? id,
      版本: group.版本清单 ?? [id],
      版本内容: declared.版本 ?? [],
    };
  }

  function historyNow(eventID) {
    const chosen = overrides.历史选择?.[eventID];
    return chosen !== undefined ? chosen : stateNow()?.开局?.历史选择?.[eventID] ?? '';
  }

  // 严格按 docs/03-事件.md 过滤与排序：只展示开局前事件、按触发时间.最晚升序、仅保留核心参与者启用且前置门槛成立的事件与分支。
  function historyControls() {
    const input = inputNow();
    const openingInterval = calendar.time(input.开局时间);
    if (!openingInterval) return [];
    const currentGroups = resolvedGroupChoices(input);
    const pastOptions = options
      .map(item => {
        const event = eventMap.get(item.事件ID);
        const latest = event ? calendar.time(event.内容?.触发时间?.最晚) : null;
        return {item, event, latest};
      })
      .filter(({event, latest}) => event && event.内容?.确认策略 !== '仅作候选'
        && latest && latest[1] <= openingInterval[0])
      .sort((a, b) => a.latest[0] - b.latest[0] || codepointCompare(a.item.事件ID, b.item.事件ID));

    const effectiveHistory = isMap(input.历史选择) ? input.历史选择 : {};
    const controls = [];
    for (const {item, event} of pastOptions) {
      const coreParticipants = Array.isArray(event.内容?.核心参与者) ? event.内容.核心参与者 : [];
      if (coreParticipants.some(id => currentGroups[id]?.启用 !== true)) continue;
      const probeState = probeBeforeEvent(event, {input, openingInterval, currentGroups, effectiveHistory});
      if (!probeState) continue;
      if (event.内容?.门槛 && protocol.evaluate(probeState, event.内容.门槛) !== true) continue;

      const branchList = Array.isArray(event.内容?.分支) ? event.内容.分支 : [];
      const eligible = [];
      let hasNotHappened = false;
      for (const [branchId, label] of Object.entries(item.选项 ?? {})) {
        if (branchId === '未发生') {
          hasNotHappened = true;
          eligible.push({id: '未发生', label: String(label)});
          continue;
        }
        const branch = branchList.find(b => b.分支ID === branchId);
        if (!branch) continue;
        if (branch.门槛 && protocol.evaluate(probeState, branch.门槛) !== true) continue;
        eligible.push({id: branchId, label: String(label)});
      }
      const realBranches = eligible.filter(b => b.id !== '未发生');
      if (!realBranches.length) continue;
      if (!hasNotHappened) eligible.push({id: '未发生', label: '未发生'});
      controls.push({
        事件ID: item.事件ID,
        问题: item.问题 || event.内容?.事件标题 || item.事件ID,
        值: historyNow(item.事件ID),
        分支: eligible,
      });
    }
    return controls;
  }

  // 预演与提交共用同一套管道：封卷 → 预设模式走静态开场命令，动态模式走初始地点与文本校验 → 查处必需角色未启用。
  // 任一步失败都保留上一份有效预览；previewNow 与 prepare 的分歧只剩档案错误。
  function evaluate() {
    const input = inputNow();
    const sealed = previewOpening(protocol, input);
    if (!sealed.ok) return {...sealed, error: sealed.error};
    const active = activeNow(), enabledGroups = enabledNow(sealed.state);
    if (greetingMode === '预设') {
      const openCmds = decl?.timeLoop?.启用 === true
        && !active.开场命令.some(command => isMap(command) && has(command, '设立存档点'))
        ? [...active.开场命令, clone(INITIAL_CHECKPOINT_CMD)]
        : active.开场命令;
      const prepared = prepareOpeningRecord(protocol, input, openCmds,
        {optionalPresent: active.可选在场, enabledGroups});
      if (!prepared.ok) {
        return {ok: false, input: sealed.input, 阶段: prepared.阶段, failures: prepared.failures, error: prepared.error};
      }
      const required = requiredNow(sealed.state);
      const missing = Object.entries(required).filter(([id]) => enabledGroups[id] !== true);
      if (missing.length) {
        return {ok: false, 阶段: '必需角色组', input: sealed.input, error: {code: '开局.必需角色组',
          说明: '必需角色未启用：' + missing.map(([id, reasons]) => `${id}（${reasons.join('；')}）`).join('、')}};
      }
      return {ok: true, mode: '预设', input: sealed.input, state: sealed.state, record: prepared.record,
        greeting: active.开场白, required};
    }

    if (greetingMode === '手写' && !customGreeting.trim()) {
      return {ok: false, 阶段: '开场白', input: sealed.input, error: {code: '开局.开场白', 说明: '玩家手写模式下开场白正文不能为空'}};
    }
    if (greetingMode === '提示扩写' && !greetingHint.trim()) {
      return {ok: false, 阶段: '开场白', input: sealed.input, error: {code: '开局.开场白', 说明: '提示扩写模式下请填写一句开场提示，或改选“AI 自动生成”'}};
    }
    const required = requiredNow(sealed.state);
    const missing = Object.entries(required).filter(([id]) => enabledGroups[id] !== true);
    if (missing.length) {
      return {ok: false, 阶段: '必需角色组', input: sealed.input, error: {code: '开局.必需角色组',
        说明: '必需角色未启用：' + missing.map(([id, reasons]) => `${id}（${reasons.join('；')}）`).join('、')}};
    }
    const loc = currentLocation(sealed.state);
    const baseCommands = loc ? [{写场景: {当前地点: {地标: loc, 场景: loc}}}] : [];
    let executed;
    try { executed = applyCommands(protocol, sealed.state, baseCommands); }
    catch (error) { return {ok: false, 阶段: '开场命令', input: sealed.input, error: openingError(error)}; }
    if (executed.失败?.length) {
      const first = executed.失败[0];
      return {ok: false, 阶段: '开场命令', input: sealed.input, failures: clone(executed.失败),
        error: {code: '开场.命令', 说明: `初始地点写入失败：${first.错误码} ${first.说明}`}};
    }
    return {
      ok: true,
      mode: greetingMode,
      input: sealed.input,
      state: sealed.state,
      baseState: executed.state,
      baseCommands: clone(baseCommands),
      baseWritten: clone(executed.已写入 ?? []),
      greeting: greetingMode === '手写' ? customGreeting.trim() : '',
      greetingHint: greetingHint.trim(),
      required,
    };
  }

  function previewNow() {
    const result = evaluate();
    if (result.ok) { preview = {ok: true, input: result.input, state: result.state}; failure = null; }
    else failure = clone(result.error);
    return {...result, error: failure ? clone(failure) : null};
  }

  // 档案错误只属于自建玩家；扮演模式不提交这份档案，预览与提交不受旧错误阻断。
  function afterChange() {
    const result = previewNow();
    const blocked = playerMode === '自建' && profileFailure !== null;
    if (blocked) failure = profileFailure;
    return {...result, ok: !blocked && result.ok, error: failure};
  }

  function setWorldline(id) {
    if (!worldlines.length || !worldlineMap.has(id)) {
      failure = {code: '开局.世界线', 说明: `世界线不存在：${id}`};
      return {ok: false, error: clone(failure)};
    }
    const prevTime = currentEffectiveTime();
    worldlineId = id;
    if (planId && planMap.get(planId)?.内容?.世界线 !== worldlineId) {
      planId = null;
      if (!has(overrides, '开局时间') && !(defaults.开局时间 && calendar.time(defaults.开局时间))
        && prevTime && calendar.time(prevTime)) {
        overrides.开局时间 = prevTime;
      }
      if (!playerTouched) adoptSourcePlayer();
      if (!greetingModeTouched) greetingMode = '自动生成';
    }
    pruneExpiredHistory({worldlineChanged: true});
    return afterChange();
  }

  function setPlan(id) {
    if (id && !planMap.has(id)) {
      failure = {code: '开局.方案', 说明: `开局方案不存在：${id}`};
      return {ok: false, error: clone(failure)};
    }
    const prevTime = currentEffectiveTime();
    if (id) {
      planId = id;
      const planWl = planMap.get(id)?.内容?.世界线;
      if (worldlines.length && planWl && worldlineMap.has(planWl)) worldlineId = planWl;
      delete overrides.开局时间;
      locationTouched = false;
      locationOverride = null;
      if (!greetingModeTouched) greetingMode = hasPresetGreeting() ? '预设' : '自动生成';
    } else {
      planId = null;
      if (!has(overrides, '开局时间') && !(defaults.开局时间 && calendar.time(defaults.开局时间))
        && prevTime && calendar.time(prevTime)) {
        overrides.开局时间 = prevTime;
      }
      if (worldlines.length && !greetingModeTouched) greetingMode = '自动生成';
      else if (greetingMode === '预设' && !hasPresetGreeting()) greetingMode = '自动生成';
    }
    if (!playerTouched) adoptSourcePlayer();
    pruneExpiredHistory();
    return afterChange();
  }

  function setTime(value) {
    overrides.开局时间 = String(value ?? '');
    pruneExpiredHistory();
    return afterChange();
  }

  function setLocation(id) {
    if (!locations.length || !id || !locationMap.has(id)) {
      failure = {code: '开局.地点', 说明: `开局地点不存在：${id}`};
      return {ok: false, error: clone(failure)};
    }
    locationOverride = id;
    locationTouched = true;
    return afterChange();
  }

  function setGroup(id, patch) {
    if (!groupMap.has(id) || !isMap(patch)) {
      failure = {code: '开局.角色组', 说明: `角色组选择不合法：${id}`};
      return {ok: false, error: clone(failure)};
    }
    overrides = {...overrides, 角色组: {...(overrides.角色组 ?? {}), [id]: {...(overrides.角色组?.[id] ?? {}), ...clone(patch)}}};
    pruneExpiredHistory();
    return afterChange();
  }

  function setPlayerMode(mode) {
    if (!['自建', '扮演'].includes(mode)) {
      failure = {code: '开局.玩家', 说明: '玩家模式不合法'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    playerMode = mode;
    if (mode === '扮演' && !roleGroup)
      roleGroup = catalog.groups.map(group => groupNow(group.id)).find(group => group?.启用)?.id ?? null;
    return afterChange();
  }

  function setPlayerGroup(id) {
    if (id && !groupMap.has(id)) {
      failure = {code: '开局.玩家', 说明: `扮演角色组不存在：${id}`};
      return {ok: false, error: clone(failure)};
    }
    const nextGroup = id || null;
    if (nextGroup !== roleGroup) clearRoleplayIncremental();
    playerTouched = true;
    playerMode = '扮演';
    roleGroup = nextGroup;
    return afterChange();
  }

  // 结构化编辑自建玩家档案字段，空值自动删键并同步 YAML 源码。
  function setProfileField(field, value) {
    playerTouched = true;
    profileFailure = null;
    if (PROFILE_TEXT_FIELDS.has(field)) {
      const text = typeof value === 'string' ? value.trim() : '';
      if (text) profileDraft[field] = text; else delete profileDraft[field];
    } else if (PROFILE_LIST_FIELDS.has(field)) {
      const items = cleanListInput(value);
      if (items.length) profileDraft[field] = items; else delete profileDraft[field];
    } else if (typeof field === 'string' && field.startsWith('稳定体貌.')) {
      const sub = field.slice('稳定体貌.'.length);
      const appearance = isMap(profileDraft.稳定体貌) ? {...profileDraft.稳定体貌} : {};
      if (APPEARANCE_TEXT_FIELDS.has(sub)) {
        const text = typeof value === 'string' ? value.trim() : '';
        if (text) appearance[sub] = text; else delete appearance[sub];
      } else if (sub === '特征') {
        const items = cleanListInput(value);
        if (items.length) appearance.特征 = items; else delete appearance.特征;
      } else {
        failure = {code: '开局.档案', 说明: `未知体貌字段：${field}`};
        return {ok: false, error: clone(failure)};
      }
      if (Object.keys(appearance).length) profileDraft.稳定体貌 = appearance;
      else delete profileDraft.稳定体貌;
    } else {
      failure = {code: '开局.档案', 说明: `未知档案字段：${field}`};
      return {ok: false, error: clone(failure)};
    }
    profileText = stringifyYaml(profileDraft);
    return afterChange();
  }

  function setInitialAbility(dimension, value) {
    const dim = decl.ability?.维度?.[dimension];
    if (!dim) {
      failure = {code: '开局.玩家', 说明: `未知能力维度：${dimension}`};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    profileFailure = null;
    const next = clone(initialAbility);
    if (value === null || value === undefined || value === '') {
      delete next[dimension];
    } else if (dim.类型 === '等级映射') {
      if (!isMap(value)) {
        failure = {code: '开局.玩家', 说明: `能力维度「${dimension}」须为映射`};
        return {ok: false, error: clone(failure)};
      }
      const entries = Object.entries(value).filter(([, rank]) => typeof rank === 'string' && rank.trim());
      if (entries.length) next[dimension] = Object.fromEntries(entries);
      else delete next[dimension];
    } else if (dim.类型 === '单值等级') {
      const text = String(value).trim();
      if (text) next[dimension] = text; else delete next[dimension];
    } else if (dim.类型 === '集合') {
      const items = [...new Set(cleanListInput(value))];
      if (items.length) next[dimension] = items; else delete next[dimension];
    }
    initialAbility = next;
    profileText = stringifyYaml(profileDraft);
    return afterChange();
  }

  function setInitialEquipment(list) {
    if (!Array.isArray(list)) {
      failure = {code: '开局.玩家', 说明: '初始装备须为列表'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    profileFailure = null;
    initialEquipment = clone(list);
    profileText = stringifyYaml(profileDraft);
    return afterChange();
  }

  function setCustomEquipment(list) {
    if (!Array.isArray(list)) {
      failure = {code: '开局.玩家', 说明: '自定义装备须为列表'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    customEquipments = clone(list);
    return afterChange();
  }

  function setCustomSkills(list) {
    if (!Array.isArray(list)) {
      failure = {code: '开局.玩家', 说明: '自定义技能须为列表'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    customSkills = clone(list);
    return afterChange();
  }

  function currentBaseSkills() {
    const state = stateNow();
    if (playerMode === '扮演') {
      if (state && roleGroup && state.角色?.[roleGroup]?.已初始化 === true) {
        try {
          const all = protocol.availableSkills(state, roleGroup);
          const extra = new Set(extraSkills);
          return all.filter(id => !extra.has(id));
        } catch {}
      }
      return roleplayBaselineNow()?.可用技能 ?? [];
    }
    if (state) {
      try {
        const all = protocol.availableSkills(state, '玩家');
        const extra = new Set(extraSkills);
        return all.filter(id => !extra.has(id));
      } catch {}
    }
    return [];
  }

  function addSkill(skillID) {
    const id = typeof skillID === 'string' ? skillID.trim() : '';
    if (!id) {
      failure = {code: '开局.玩家', 说明: '技能ID不能为空'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    if (removedSkills.includes(id)) {
      removedSkills = removedSkills.filter(item => item !== id);
    } else if (!currentBaseSkills().includes(id) && !extraSkills.includes(id)) {
      extraSkills = [...extraSkills, id];
    }
    return afterChange();
  }

  function removeSkill(skillID) {
    const id = typeof skillID === 'string' ? skillID.trim() : '';
    if (!id) {
      failure = {code: '开局.玩家', 说明: '技能ID不能为空'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    if (extraSkills.includes(id)) {
      extraSkills = extraSkills.filter(item => item !== id);
    } else if (!removedSkills.includes(id)) {
      removedSkills = [...removedSkills, id];
    }
    return afterChange();
  }

  function setRoleplayAbility(dimension, value) {
    const dim = decl.ability?.维度?.[dimension];
    if (!dim) {
      failure = {code: '开局.玩家', 说明: `未知能力维度：${dimension}`};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    const base = roleplayBaselineNow()?.能力?.[dimension];
    const nextOverrides = clone(rpAbilityOverrides);
    let nextRemoved = [...rpRemovedAbilities];
    const clearRemoved = field => { nextRemoved = nextRemoved.filter(item => item !== field); };
    const addRemoved = field => { if (!nextRemoved.includes(field)) nextRemoved.push(field); };

    if (dim.类型 === '单值等级') {
      const text = value === null || value === undefined ? '' : String(value).trim();
      const baseVal = typeof base === 'string' && base.trim() ? base.trim() : '';
      if (!text) {
        delete nextOverrides[dimension];
        if (baseVal) addRemoved(dimension);
        else clearRemoved(dimension);
      } else {
        clearRemoved(dimension);
        if (text === baseVal) delete nextOverrides[dimension];
        else nextOverrides[dimension] = text;
      }
    } else if (dim.类型 === '等级映射') {
      if (value !== null && value !== undefined && !isMap(value)) {
        failure = {code: '开局.玩家', 说明: `能力维度「${dimension}」须为映射`};
        return {ok: false, error: clone(failure)};
      }
      const target = {};
      for (const [k, v] of Object.entries(value ?? {})) {
        if (typeof v === 'string' && v.trim()) target[k] = v.trim();
      }
      const baseMap = isMap(base) ? base : {};
      nextRemoved = nextRemoved.filter(item => !item.startsWith(`${dimension}.`));
      const overrideMap = {};
      for (const k of new Set([...Object.keys(baseMap), ...Object.keys(target)])) {
        const bv = baseMap[k], tv = target[k];
        if (tv === undefined) {
          if (bv !== undefined) addRemoved(`${dimension}.${k}`);
        } else if (tv !== bv) {
          overrideMap[k] = tv;
        }
      }
      if (Object.keys(overrideMap).length) nextOverrides[dimension] = overrideMap;
      else delete nextOverrides[dimension];
    } else if (dim.类型 === '集合') {
      const target = [...new Set(cleanListInput(value))];
      const baseList = Array.isArray(base) ? base : [];
      const sameSet = target.length === baseList.length && target.every(item => baseList.includes(item));
      clearRemoved(dimension);
      if (sameSet) delete nextOverrides[dimension];
      else nextOverrides[dimension] = target;
    }

    rpAbilityOverrides = nextOverrides;
    rpRemovedAbilities = nextRemoved;
    return afterChange();
  }

  function setRoleplayEquipment(equipID, itemOrNull) {
    const id = typeof equipID === 'string' ? equipID.trim() : '';
    if (!id) {
      failure = {code: '开局.玩家', 说明: '装备ID不能为空'};
      return {ok: false, error: clone(failure)};
    }
    playerTouched = true;
    const baseEquip = roleplayBaselineNow()?.装备?.[id];
    if (itemOrNull === null || itemOrNull === undefined) {
      rpExtraEquipments = rpExtraEquipments.filter(item => item.装备ID !== id);
      if (baseEquip && !rpRemovedEquipments.includes(id)) rpRemovedEquipments = [...rpRemovedEquipments, id];
    } else {
      if (!isMap(itemOrNull)) {
        failure = {code: '开局.玩家', 说明: '装备项须为映射'};
        return {ok: false, error: clone(failure)};
      }
      const stateVal = String(itemOrNull.状态 ?? '').trim();
      const posVal = String(itemOrNull.位置 ?? '').trim();
      rpRemovedEquipments = rpRemovedEquipments.filter(item => item !== id);
      const rest = rpExtraEquipments.filter(item => item.装备ID !== id);
      if (baseEquip && baseEquip.状态 === stateVal && baseEquip.位置 === posVal) {
        rpExtraEquipments = rest;
      } else {
        rpExtraEquipments = [...rest, {装备ID: id, 状态: stateVal, 位置: posVal}];
      }
    }
    return afterChange();
  }

  function resetRoleplayCustomization() {
    playerTouched = true;
    clearRoleplayIncremental();
    customEquipments = [];
    customSkills = [];
    return afterChange();
  }

  // 解析失败的文本只留下错误提示，不覆盖最后一份有效草稿；提交也按这份错误拒绝。
  function setProfileText(text) {
    playerTouched = true;
    profileText = String(text ?? '');
    let parsed;
    try { parsed = parseYaml(profileText.trim() || '{}'); }
    catch (error) {
      profileFailure = {code: '开局.档案', 说明: '玩家档案 YAML 解析失败：' + error.message.split('\n')[0]};
      previewNow();
      failure = profileFailure;
      return {ok: false, error: clone(failure)};
    }
    if (parsed == null) parsed = {};
    if (!isMap(parsed)) {
      profileFailure = {code: '开局.档案', 说明: '玩家档案须为 YAML 映射'};
      previewNow();
      failure = profileFailure;
      return {ok: false, error: clone(failure)};
    }
    profileFailure = null;
    profileDraft = clone(parsed);
    return afterChange();
  }

  // 上游改选后只清理仍残留在历史覆盖里的正向下游；早年合法覆盖与其它事件保持不动。
  // 同年下游可能排在待清理上游之前，单趟扫描会误用残留覆盖探测，故循环至一轮无新增清理。
  function dropInvalidDependents(eventID) {
    const dependents = transitivePositiveDependents(eventID);
    if (!dependents.size) return;
    const openingInterval = calendar.time(inputNow().开局时间);
    if (!openingInterval) return;
    let removed = true;
    while (removed && isMap(overrides.历史选择)) {
      removed = false;
      for (const eid of Object.keys(overrides.历史选择)) {
        if (eid === eventID || !dependents.has(eid)) continue;
        const event = eventMap.get(eid);
        const latest = event ? calendar.time(event.内容?.触发时间?.最晚) : null;
        if (!event || event.内容?.确认策略 === '仅作候选' || !latest || latest[1] > openingInterval[0]) continue;
        const input = inputNow();
        const currentGroups = resolvedGroupChoices(input);
        const effectiveHistory = isMap(input.历史选择) ? input.历史选择 : {};
        const probeState = probeBeforeEvent(event, {input, openingInterval, currentGroups, effectiveHistory});
        if (!overrideProbeValid(event, effectiveHistory[eid], probeState)) {
          clearHistoryOverride(eid);
          removed = true;
        }
      }
    }
  }

  function setHistory(eventID, branch) {
    const item = options.find(option => option.事件ID === eventID);
    if (!freeCombination) {
      failure = {code: '开局.历史选择', 说明: '自由组合已关闭，历史选择由方案决定'};
      return {ok: false, error: clone(failure)};
    }
    if (!item || (branch && branch !== '未发生' && !has(item.选项 ?? {}, branch))) {
      failure = {code: '开局.历史选择', 说明: `历史选择无效：${eventID}`};
      return {ok: false, error: clone(failure)};
    }
    const next = {...(overrides.历史选择 ?? {})};
    if (branch) next[eventID] = branch; else delete next[eventID];
    overrides = {...overrides, 历史选择: next};
    dropInvalidDependents(eventID);
    return afterChange();
  }

  function setGreetingMode(mode) {
    if (!GREETING_MODES.includes(mode)) {
      failure = {code: '开局.开场白', 说明: `开场白模式不合法：${mode}`};
      return {ok: false, error: clone(failure)};
    }
    if (mode === '预设' && !hasPresetGreeting()) {
      failure = {code: '开局.开场白', 说明: '当前没有可用的预设开场白，请改选 AI 自动生成、提示扩写或玩家手写'};
      return {ok: false, error: clone(failure)};
    }
    greetingMode = mode;
    greetingModeTouched = true;
    return afterChange();
  }

  function setGreetingHint(text) {
    greetingHint = String(text ?? '');
    return afterChange();
  }

  function setCustomGreeting(text) {
    customGreeting = String(text ?? '');
    return afterChange();
  }

  const failListeners = new Set();
  function onFail(listener) {
    if (typeof listener !== 'function') return () => {};
    failListeners.add(listener);
    return () => failListeners.delete(listener);
  }

  function fail(value) {
    failure = isMap(value) ? clone(value) : openingError(value);
    for (const listener of [...failListeners]) {
      try { listener(clone(failure)); } catch {}
    }
    return {ok: false, error: clone(failure)};
  }

  const abilityMetaByName = new Map(abilityMeta.map(item => [item.名称, item]));
  const skillIdSet = new Set(skillMeta.map(item => item.id));
  const equipIdSet = new Set(equipBase.map(item => item.id));
  const equipStateSet = new Set(equipStates.length ? equipStates : ['完好']);

  function exportPreset() {
    return clone({
      格式: 1,
      世界线: worldlineId,
      方案: planId,
      时间: has(overrides, '开局时间') ? overrides.开局时间 : currentEffectiveTime(),
      时间已改: has(overrides, '开局时间'),
      地点: locationTouched ? locationOverride : currentLocation(),
      地点已改: locationTouched,
      角色组: isMap(overrides.角色组) ? overrides.角色组 : {},
      历史选择: isMap(overrides.历史选择) ? overrides.历史选择 : {},
      玩家模式: playerMode,
      扮演角色组: roleGroup,
      自建档案: profileDraft,
      初始能力: cleanAbilityMap(initialAbility, decl.ability?.维度),
      初始装备: initialEquipment,
      自定义装备: customEquipments,
      自定义技能: customSkills,
      额外技能: extraSkills,
      移除技能: removedSkills,
      能力覆写: cleanRpAbilityOverrides(rpAbilityOverrides),
      移除能力: rpRemovedAbilities,
      额外装备: rpExtraEquipments,
      移除装备: rpRemovedEquipments,
      开场白模式: greetingMode,
      开场白模式已改: greetingModeTouched,
      开场提示: greetingHint,
      手写开场白: customGreeting,
    });
  }

  function validatePresetAbilities(raw, ignored, {allowEmptySet = false} = {}) {
    const out = {};
    if (!isMap(raw)) return out;
    const dims = decl.ability?.维度 ?? {};
    for (const [dimName, val] of Object.entries(raw)) {
      const dim = dims[dimName];
      if (!dim) { ignored.push(`能力维度「${dimName}」已不存在`); continue; }
      const meta = abilityMetaByName.get(dimName);
      const ranks = new Set(meta?.等级序列 ?? []);
      const keys = new Set(meta?.键列表 ?? []);
      const memberIds = meta?.成员选项?.length ? new Set(meta.成员选项.map(item => item.id)) : null;
      if (dim.类型 === '单值等级') {
        const text = typeof val === 'string' ? val.trim() : '';
        if (!text || (ranks.size && !ranks.has(text))) {
          ignored.push(`能力「${dimName}」的等级「${String(val ?? '')}」无效`);
          continue;
        }
        out[dimName] = text;
      } else if (dim.类型 === '等级映射') {
        if (!isMap(val)) { ignored.push(`能力「${dimName}」格式无效`); continue; }
        const mapOut = {};
        for (const [key, rank] of Object.entries(val)) {
          if (keys.size && !keys.has(key)) { ignored.push(`能力「${dimName}」的项「${key}」已不存在`); continue; }
          const text = typeof rank === 'string' ? rank.trim() : '';
          if (!text || (ranks.size && !ranks.has(text))) {
            ignored.push(`能力「${dimName}.${key}」的等级「${String(rank ?? '')}」无效`);
            continue;
          }
          mapOut[key] = text;
        }
        if (Object.keys(mapOut).length) out[dimName] = mapOut;
      } else if (dim.类型 === '集合') {
        const items = [...new Set(cleanListInput(val))];
        const validItems = [];
        for (const item of items) {
          if (memberIds && !memberIds.has(item)) { ignored.push(`能力「${dimName}」的成员「${item}」已不存在`); continue; }
          validItems.push(item);
        }
        if (validItems.length || (allowEmptySet && Array.isArray(val) && val.length === 0)) out[dimName] = validItems;
      }
    }
    return out;
  }

  function validateWorldEquipList(raw, ignored, label) {
    if (!Array.isArray(raw)) return [];
    const out = [], seen = new Set();
    for (const item of raw) {
      if (!isMap(item) || typeof item.装备ID !== 'string' || !equipIdSet.has(item.装备ID)) {
        ignored.push(`${label}「${item?.装备ID ?? '未知'}」已不存在`);
        continue;
      }
      if (seen.has(item.装备ID)) continue;
      seen.add(item.装备ID);
      const rawState = typeof item.状态 === 'string' ? item.状态.trim() : '';
      const st = equipStateSet.has(rawState) ? rawState : (equipStates[0] ?? '完好');
      const pos = typeof item.位置 === 'string' && item.位置.trim() ? item.位置.trim() : '随身';
      out.push({装备ID: item.装备ID, 状态: st, 位置: pos});
    }
    return out;
  }

  function importPreset(preset) {
    if (!isMap(preset) || preset.格式 !== 1) {
      return {ok: false, ignored: [], error: {code: '开局.预设', 说明: '开局预设格式不合法'}};
    }
    const ignored = [];
    const init = initialWorldAndPlan();
    let nextWorldlineId = init.worldlineId;
    if (typeof preset.世界线 === 'string' && preset.世界线) {
      if (worldlines.length && worldlineMap.has(preset.世界线)) nextWorldlineId = preset.世界线;
      else ignored.push(`世界线「${preset.世界线}」已不存在`);
    }

    let nextPlanId = null;
    if (typeof preset.方案 === 'string' && preset.方案) {
      if (!planMap.has(preset.方案)) {
        ignored.push(`开局方案「${preset.方案}」已不存在`);
      } else {
        const planWl = planMap.get(preset.方案)?.内容?.世界线;
        if (worldlines.length && planWl && nextWorldlineId && planWl !== nextWorldlineId) {
          ignored.push(`开局方案「${preset.方案}」不属于世界线「${nextWorldlineId}」`);
        } else {
          nextPlanId = preset.方案;
        }
      }
    } else if (preset.方案 !== null && preset.方案 !== undefined && preset.方案 !== '') {
      ignored.push('开局方案格式无效');
    }

    const nextOverrides = {};
    if (preset.时间已改 === true && typeof preset.时间 === 'string' && preset.时间.trim()) {
      const trimmedTime = preset.时间.trim();
      if (calendar.time(trimmedTime)) nextOverrides.开局时间 = trimmedTime;
      else ignored.push(`开局时间「${trimmedTime}」不符合当前纪年格式`);
    }

    let nextLocationOverride = null, nextLocationTouched = false;
    if (preset.地点已改 === true && typeof preset.地点 === 'string' && preset.地点) {
      if (locationMap.has(preset.地点)) {
        nextLocationOverride = preset.地点;
        nextLocationTouched = true;
      } else {
        ignored.push(`开局地点「${preset.地点}」已不存在`);
      }
    }

    if (isMap(preset.角色组)) {
      const validGroups = {};
      for (const [gid, cfg] of Object.entries(preset.角色组)) {
        const group = groupMap.get(gid);
        if (!group) { ignored.push(`角色组「${gid}」已不存在`); continue; }
        if (!isMap(cfg)) { ignored.push(`角色组「${gid}」配置无效`); continue; }
        const entry = {};
        if (typeof cfg.启用 === 'boolean') entry.启用 = cfg.启用;
        if (typeof cfg.版本ID === 'string' && cfg.版本ID) {
          const versions = group.版本清单 ?? [gid];
          if (versions.includes(cfg.版本ID)) entry.版本ID = cfg.版本ID;
          else ignored.push(`角色组「${gid}」的版本「${cfg.版本ID}」已不存在`);
        }
        if (Object.keys(entry).length) validGroups[gid] = entry;
      }
      if (Object.keys(validGroups).length) nextOverrides.角色组 = validGroups;
    }

    if (isMap(preset.历史选择)) {
      const validHistory = {};
      for (const [eid, branchId] of Object.entries(preset.历史选择)) {
        const ev = eventMap.get(eid);
        const opt = options.find(item => item.事件ID === eid);
        if (!ev || !opt) { ignored.push(`历史事件「${eid}」已不存在`); continue; }
        if (typeof branchId !== 'string' || !branchId) continue;
        if (branchId !== '未发生' && !has(opt.选项 ?? {}, branchId)) {
          ignored.push(`历史事件「${eid}」的分支「${branchId}」已不存在`);
          continue;
        }
        validHistory[eid] = branchId;
      }
      if (Object.keys(validHistory).length) nextOverrides.历史选择 = validHistory;
    }

    let nextPlayerMode = '自建';
    if (preset.玩家模式 === '自建' || preset.玩家模式 === '扮演') nextPlayerMode = preset.玩家模式;
    else if (preset.玩家模式 !== undefined) ignored.push(`玩家模式「${String(preset.玩家模式)}」无效`);

    let nextRoleGroup = null;
    if (typeof preset.扮演角色组 === 'string' && preset.扮演角色组) {
      if (groupMap.has(preset.扮演角色组)) nextRoleGroup = preset.扮演角色组;
      else ignored.push(`扮演角色组「${preset.扮演角色组}」已不存在`);
    }

    const nextProfileDraft = isMap(preset.自建档案) ? clone(preset.自建档案) : {};
    if (preset.自建档案 !== undefined && !isMap(preset.自建档案)) ignored.push('自建档案格式无效');

    const nextInitialAbility = validatePresetAbilities(preset.初始能力, ignored);
    const nextInitialEquipment = validateWorldEquipList(preset.初始装备, ignored, '初始装备');
    const nextRpAbilityOverrides = validatePresetAbilities(preset.能力覆写, ignored, {allowEmptySet: true});

    const dims = decl.ability?.维度 ?? {};
    const nextRpRemovedAbilities = [];
    if (Array.isArray(preset.移除能力)) {
      for (const field of preset.移除能力) {
        if (typeof field !== 'string' || !field.trim()) continue;
        const text = field.trim();
        const dot = text.indexOf('.');
        const valid = dot < 0
          ? Boolean(dims[text])
          : dims[text.slice(0, dot)]?.类型 === '等级映射'
            && (!abilityMetaByName.get(text.slice(0, dot))?.键列表?.length
              || abilityMetaByName.get(text.slice(0, dot)).键列表.includes(text.slice(dot + 1)));
        if (valid && !nextRpRemovedAbilities.includes(text)) nextRpRemovedAbilities.push(text);
        else if (!valid) ignored.push(`移除能力「${text}」已不存在`);
      }
    }

    const nextRpExtraEquipments = validateWorldEquipList(preset.额外装备, ignored, '额外装备');
    const nextRpRemovedEquipments = [];
    if (Array.isArray(preset.移除装备)) {
      for (const id of preset.移除装备) {
        if (typeof id !== 'string' || !equipIdSet.has(id)) ignored.push(`移除装备「${String(id)}」已不存在`);
        else if (!nextRpRemovedEquipments.includes(id)) nextRpRemovedEquipments.push(id);
      }
    }

    const nextExtraSkills = [];
    if (Array.isArray(preset.额外技能)) {
      for (const id of preset.额外技能) {
        if (typeof id !== 'string' || !skillIdSet.has(id)) ignored.push(`额外技能「${String(id)}」已不存在`);
        else if (!nextExtraSkills.includes(id)) nextExtraSkills.push(id);
      }
    }
    const nextRemovedSkills = [];
    if (Array.isArray(preset.移除技能)) {
      for (const id of preset.移除技能) {
        if (typeof id !== 'string' || !skillIdSet.has(id)) ignored.push(`移除技能「${String(id)}」已不存在`);
        else if (!nextRemovedSkills.includes(id)) nextRemovedSkills.push(id);
      }
    }

    const nextCustomEquipments = [];
    if (Array.isArray(preset.自定义装备)) {
      for (const item of preset.自定义装备) {
        const name = typeof item?.名称 === 'string' ? item.名称.trim() : '';
        const desc = typeof item?.说明 === 'string' ? item.说明.trim() : '';
        const st = typeof item?.状态 === 'string' ? item.状态.trim() : '';
        const pos = typeof item?.位置 === 'string' ? item.位置.trim() : '';
        if (!isMap(item) || !name || !desc || !pos || !st || !equipStateSet.has(st)) {
          ignored.push(`自定义装备「${name || '未命名'}」结构缺项或状态无效`);
          continue;
        }
        nextCustomEquipments.push({名称: name, 说明: desc, 状态: st, 位置: pos});
      }
    }

    const nextCustomSkills = [];
    if (Array.isArray(preset.自定义技能)) {
      for (const item of preset.自定义技能) {
        const name = typeof item?.名称 === 'string' ? item.名称.trim() : '';
        const desc = typeof item?.说明 === 'string' ? item.说明.trim() : '';
        const limit = typeof item?.限制 === 'string' ? item.限制.trim() : '';
        if (!isMap(item) || !name || !desc) {
          ignored.push(`自定义技能「${name || '未命名'}」结构缺项`);
          continue;
        }
        nextCustomSkills.push({名称: name, 说明: desc, ...(limit ? {限制: limit} : {})});
      }
    }

    worldlineId = nextWorldlineId;
    planId = nextPlanId;
    overrides = nextOverrides;
    locationOverride = nextLocationOverride;
    locationTouched = nextLocationTouched;
    playerMode = nextPlayerMode;
    roleGroup = nextRoleGroup;
    profileDraft = nextProfileDraft;
    initialAbility = nextInitialAbility;
    initialEquipment = nextInitialEquipment;
    customEquipments = nextCustomEquipments;
    customSkills = nextCustomSkills;
    extraSkills = nextExtraSkills;
    removedSkills = nextRemovedSkills;
    rpAbilityOverrides = nextRpAbilityOverrides;
    rpRemovedAbilities = nextRpRemovedAbilities;
    rpExtraEquipments = nextRpExtraEquipments;
    rpRemovedEquipments = nextRpRemovedEquipments;
    profileText = stringifyYaml(profileDraft);
    profileFailure = null;
    playerTouched = true;
    greetingHint = typeof preset.开场提示 === 'string' ? preset.开场提示 : '';
    customGreeting = typeof preset.手写开场白 === 'string' ? preset.手写开场白 : '';

    if (GREETING_MODES.includes(preset.开场白模式)) {
      if (preset.开场白模式 === '预设' && !hasPresetGreeting()) {
        ignored.push('开场白模式「预设」当前不可用，已切换为自动生成');
        greetingMode = '自动生成';
        greetingModeTouched = false;
      } else {
        greetingMode = preset.开场白模式;
        greetingModeTouched = preset.开场白模式已改 === true;
      }
    } else {
      if (preset.开场白模式 !== undefined) ignored.push(`开场白模式「${String(preset.开场白模式)}」无效`);
      greetingMode = worldlines.length && !planId ? '自动生成' : (hasPresetGreeting() ? '预设' : '自动生成');
      greetingModeTouched = false;
    }

    pruneExpiredHistory({worldlineChanged: true});
    afterChange();
    return {ok: true, ignored, error: null};
  }

  let cleanBaseline = '';

  function resetDefaults() {
    const init = initialWorldAndPlan();
    worldlineId = init.worldlineId;
    planId = init.planId;
    overrides = {};
    failure = null;
    locationOverride = null;
    locationTouched = false;
    greetingModeTouched = false;
    greetingHint = '';
    customGreeting = '';
    greetingMode = worldlines.length && !planId ? '自动生成' : (hasPresetGreeting() ? '预设' : '自动生成');
    adoptSourcePlayer();
    playerTouched = false;
    const result = previewNow();
    cleanBaseline = JSON.stringify(exportPreset());
    return result;
  }

  adoptSourcePlayer();
  previewNow();
  cleanBaseline = JSON.stringify(exportPreset());

  return {
    previewNow,
    setWorldline, setPlan, setTime, setLocation, setGroup,
    setPlayerMode, setPlayerGroup, setProfileField, setInitialAbility, setInitialEquipment, setProfileText,
    setCustomEquipment, setCustomSkills, addSkill, removeSkill,
    setRoleplayAbility, setRoleplayEquipment, resetRoleplayCustomization,
    setHistory, setGreetingMode, setGreetingHint, setCustomGreeting, fail, onFail,
    exportPreset, importPreset, resetDefaults,
    isDirty: () => JSON.stringify(exportPreset()) !== cleanBaseline,
    formatYear: value => calendar.format(value),
    parseYear: value => calendar.year(value),
    input: inputNow,
    prepare: () => {
      if (playerMode === '自建' && profileFailure) return {ok: false, 阶段: '封卷', error: clone(profileFailure)};
      const result = evaluate();
      if (!result.ok) {
        return {ok: false, 阶段: result.阶段 ?? '开场命令', failures: result.failures, error: clone(result.error)};
      }
      if (result.mode === '预设') {
        return {ok: true, mode: '预设', record: result.record, greeting: result.greeting};
      }
      return {
        ok: true,
        mode: result.mode,
        sealedState: result.state,
        baseState: result.baseState,
        baseCommands: result.baseCommands,
        baseWritten: result.baseWritten,
        greeting: result.greeting,
        greetingHint: result.greetingHint,
      };
    },
    snapshot: () => {
      const active = activeNow(), state = stateNow(), required = requiredNow(state);
      const visiblePlans = worldlines.length ? plans.filter(plan => plan.内容?.世界线 === worldlineId) : plans;
      const nowTime = currentEffectiveTime();
      const nowYear = calendar.year(nowTime);
      const choices = resolvedGroupChoices();
      let cleanState = null, baseline = null;
      if (playerMode === '扮演' && roleGroup && groupMap.has(roleGroup) && choices[roleGroup]?.启用 === true) {
        cleanState = sealClean({模式: '扮演', 扮演角色组: roleGroup});
        if (cleanState) {
          try { baseline = protocol.roleplayBaseline(cleanState, roleGroup); } catch { baseline = null; }
        }
      }
      if (!cleanState) cleanState = sealClean({模式: '自建', 档案: {}});
      let cleanView = null;
      if (cleanState) {
        try { cleanView = protocol.createReadView(cleanState); } catch { cleanView = null; }
      }
      const currentEquipMeta = equipMetaNow(cleanState);

      const emptyBirthMeta = () => ({档案ID: null, 出生年: null, 开局年龄: null, 未出生: false, 出生年差: null, 是否默认档案: false});
      const groupBirthMeta = new Map();
      for (const group of catalog.groups) {
        if (!cleanView || choices[group.id]?.启用 !== true) {
          groupBirthMeta.set(group.id, emptyBirthMeta());
          continue;
        }
        let resolved = null;
        try { resolved = cleanView.resolveProfile(group.id); } catch { resolved = null; }
        if (!resolved || resolved.结果 !== '成立' || !isText(resolved.档案ID)) {
          groupBirthMeta.set(group.id, emptyBirthMeta());
          continue;
        }
        const declProfile = (group.内容?.档案 ?? []).find(item => item?.档案ID === resolved.档案ID);
        const isDefault = declProfile?.默认 === true;
        const rawBirth = resolveEffectiveBasicInfo(group, resolved.档案ID, decl)?.出生年;
        const birthText = isText(rawBirth) ? rawBirth.trim() : null;
        const birthYear = birthText ? calendar.year(birthText) : null;
        if (nowYear === null || birthYear === null) {
          groupBirthMeta.set(group.id, {
            档案ID: resolved.档案ID,
            出生年: null,
            开局年龄: null,
            未出生: false,
            出生年差: null,
            是否默认档案: isDefault,
          });
          continue;
        }
        const unborn = nowYear < birthYear;
        groupBirthMeta.set(group.id, {
          档案ID: resolved.档案ID,
          出生年: birthText,
          开局年龄: unborn ? null : nowYear - birthYear,
          未出生: unborn,
          出生年差: unborn ? birthYear - nowYear : null,
          是否默认档案: isDefault,
        });
      }

      let playerSkills = [];
      if (playerMode === '自建' && state) {
        try { playerSkills = protocol.availableSkills(state, '玩家'); } catch {}
      }

      let roleplayForm = null;
      if (playerMode === '扮演') {
        const initialized = Boolean(state && roleGroup && state.角色?.[roleGroup]?.已初始化 === true);
        let effAbility = baseline?.能力 ? clone(baseline.能力) : null;
        if (initialized) {
          try { effAbility = protocol.currentAbility(state, roleGroup) ?? effAbility; } catch {}
        }
        let effSkills = [];
        if (initialized) {
          try { effSkills = protocol.availableSkills(state, roleGroup); } catch { effSkills = baseline?.可用技能 ? [...baseline.可用技能] : []; }
        } else if (baseline?.结果 === '成立') {
          const baseSet = new Set(baseline.可用技能 ?? []);
          const remSet = new Set(removedSkills);
          const addSet = new Set(extraSkills);
          effSkills = skillMeta.map(s => s.id).filter(id => (baseSet.has(id) && !remSet.has(id)) || addSet.has(id));
        }
        const effEquip = initialized
          ? clone(state.角色[roleGroup].装备 ?? {})
          : clone(baseline?.装备 ?? {});
        const cleanedOverrides = cleanRpAbilityOverrides(rpAbilityOverrides);
        const abilityOverrideCount = Object.values(cleanedOverrides).reduce((sum, val) =>
          sum + (isMap(val) ? Object.keys(val).length : 1), 0);
        const cleanedExtraEquip = rpExtraEquipments.filter(item => isMap(item) && item.装备ID);
        const customCount = abilityOverrideCount + rpRemovedAbilities.length
          + cleanedExtraEquip.length + rpRemovedEquipments.length
          + extraSkills.length + removedSkills.length
          + customEquipments.length + customSkills.length;
        const selectedBirth = (roleGroup ? groupBirthMeta.get(roleGroup) : null) ?? emptyBirthMeta();
        const profileId = selectedBirth.档案ID ?? baseline?.档案ID ?? null;
        const profileLabel = selectedBirth.是否默认档案 ? '默认档案' : '当前生效档案';
        const profilePart = profileId ? `（${profileId}）` : '';
        const unbornNotice = selectedBirth.未出生
          ? `注意：所选角色当前生效档案${profilePart}的出生年为 ${selectedBirth.出生年}，晚于当前开局时间 ${selectedBirth.出生年差} 年，将以${profileLabel}提前登场；可继续以逆时穿越开局，或改选角色、调晚开局时间。`
          : null;
        roleplayForm = {
          扮演角色组: roleGroup,
          出生年: selectedBirth.出生年,
          开局年龄: selectedBirth.开局年龄,
          未出生: selectedBirth.未出生,
          未出生提示: unbornNotice,
          基线: baseline ? clone(baseline) : null,
          有效能力: effAbility ? clone(effAbility) : null,
          有效可用技能: [...effSkills],
          有效装备: effEquip,
          自定义装备: clone(customEquipments),
          自定义技能: clone(customSkills),
          额外技能: [...extraSkills],
          移除技能: [...removedSkills],
          已自定义项数: customCount,
          能力维度: clone(abilityMeta),
          技能库: clone(skillMeta),
          装备库: clone(currentEquipMeta),
          装备状态: [...equipStates],
        };
      }

      return {
        世界线列表: worldlines.map(wl => ({id: wl.id, 概述: wl.内容?.概述 ?? '', 默认: wl.内容?.默认 === true})),
        世界线: worldlineId,
        计划: visiblePlans.map(plan => ({id: plan.id, 概述: plan.内容?.概述 ?? '', 内容: clone(plan.内容 ?? {})})),
        方案: planId,
        开场白: active.开场白,
        主开场白: spec.openingGreeting,
        开场白模式: greetingMode,
        可用预设开场白: hasPresetGreeting(),
        开场提示: greetingHint,
        手写开场白: customGreeting,
        预设偏离提示: presetDeviation(),
        可选在场: [...active.可选在场],
        必需角色组: [...active.必需角色组],
        时间: nowTime,
        时间格式: calendar.pattern,
        地点: currentLocation(state),
        默认地点: resolveDefaultLocation(state),
        地点列表: clone(locationOptions),
        方案内容: clone(planContent()),
        自由组合: freeCombination,
        角色组: catalog.groups.map(group => {
          const row = groupNow(group.id);
          if (!row) return null;
          const reasons = required[row.id] ?? [];
          const birth = groupBirthMeta.get(row.id) ?? emptyBirthMeta();
          return {
            ...row,
            必选: reasons.length > 0,
            依赖原因: [...reasons],
            出生年: birth.出生年,
            开局年龄: birth.开局年龄,
            未出生: birth.未出生,
            出生年差: birth.出生年差,
          };
        }).filter(Boolean),
        玩家: playerNow(),
        档案文本: profileText,
        自建表单: {
          档案: clone(profileDraft),
          初始能力: cleanAbilityMap(initialAbility, decl.ability?.维度),
          初始装备: clone(initialEquipment),
          可用技能: playerSkills,
          纪年: {前缀: decl.calendar.前缀, 年位数: decl.calendar.年位数, 格式: calendar.pattern, 当前年: calendar.year(nowTime), 出生年数值: calendar.year(profileDraft.出生年)},
          能力维度: clone(abilityMeta),
          技能库: clone(skillMeta),
          装备库: clone(currentEquipMeta),
          装备状态: [...equipStates],
          自定义装备: clone(customEquipments),
          自定义技能: clone(customSkills),
          额外技能: [...extraSkills],
          移除技能: [...removedSkills],
        },
        扮演表单: roleplayForm,
        历史: historyControls(),
        预览: state ? clone(state) : null,
        上次预览: preview ? clone(preview.state) : null,
        错误: failure ? clone(failure) : null,
      };
    },
  };
}

export const isDynamicOpening = record => record?.记账?.方式 === '开场生成' || record?.记账?.方式 === '开场手写';

export const INITIAL_CHECKPOINT_CMD = Object.freeze({设立存档点: Object.freeze({名称: '开局存档点'})});

// 启用时间回溯时，为尚无当前存档点的开局记录末尾补齐并执行初始存档点命令；未启用卡零改动。
export function ensureOpeningCheckpoint(protocol, decl, record) {
  if (decl?.timeLoop?.启用 !== true) return {ok: true, record};
  if (!isMap(record) || !Array.isArray(record.命令) || !isMap(record.本局)) return {ok: true, record};
  if (record.本局.时间回溯?.当前存档点) return {ok: true, record};
  const cmd = clone(INITIAL_CHECKPOINT_CMD);
  let executed;
  try { executed = applyCommands(protocol, record.本局, [cmd]); }
  catch (error) { return {ok: false, error: openingError(error)}; }
  if (executed.失败?.length) {
    const first = executed.失败[0];
    return {
      ok: false,
      failures: clone(executed.失败),
      error: {code: first.错误码 ?? '开场.命令', 说明: `初始存档点设立失败：${first.错误码} ${first.说明}`},
    };
  }
  return {
    ok: true,
    record: {
      ...record,
      本局: executed.state,
      命令: [...record.命令, cmd],
      已写入: [...(record.已写入 ?? []), ...(executed.已写入 ?? [])],
    },
  };
}

// 纯本地 0 LLM 调用追加单条时间回溯命令（设立存档点 / 触发回溯）至当前记录。
export function appendTimeLoopCommand(protocol, decl, curRecord, action, params = {}) {
  if (decl?.timeLoop?.启用 !== true) {
    return {ok: false, code: '协议.参数', 说明: '当前世界书未启用时间回溯'};
  }
  if (!isMap(curRecord) || !isMap(curRecord.本局)) {
    return {ok: false, code: '记录.缺失', 说明: '没有可写入的助手楼记录'};
  }
  let cmd;
  if (action === '设立存档点') {
    const name = typeof params?.名称 === 'string' ? params.名称.trim() : '';
    const desc = typeof params?.说明 === 'string' ? params.说明.trim() : '';
    if (!name) return {ok: false, code: '协议.参数', 说明: '存档点名称不能为空'};
    cmd = {设立存档点: {名称: name, ...(desc ? {说明: desc} : {})}};
  } else if (action === '触发回溯') {
    const summary = typeof params?.摘要 === 'string' ? params.摘要.trim() : '';
    const subject = typeof params?.主体 === 'string' ? params.主体.trim() : '';
    if (!summary) return {ok: false, code: '协议.参数', 说明: '回溯摘要不能为空'};
    cmd = {触发回溯: {摘要: summary, ...(subject ? {主体: subject} : {})}};
  } else {
    return {ok: false, code: '协议.参数', 说明: `未知时间回溯操作：${String(action)}`};
  }
  let res;
  try { res = applyCommands(protocol, curRecord.本局, [cmd]); }
  catch (error) { return {ok: false, code: error?.code ?? '协议.时间回溯', 说明: String(error?.message ?? error ?? '操作失败')}; }
  if (res.失败?.length) {
    const first = res.失败[0];
    return {ok: false, code: first.错误码 ?? '协议.时间回溯', 说明: first.说明 ?? '操作失败', failures: clone(res.失败)};
  }
  return {
    ok: true,
    command: cmd,
    state: res.state,
    record: {
      ...curRecord,
      本局: res.state,
      命令: [...(Array.isArray(curRecord.命令) ? curRecord.命令 : []), cmd],
      已写入: [...(curRecord.已写入 ?? []), ...(res.已写入 ?? [])],
    },
  };
}

// 纯本地 0 LLM 调用追加单条动态伏笔「完结」命令至当前助手楼记录。
export function appendForeshadowCommand(protocol, curRecord, id, result = '') {
  if (!isMap(curRecord) || !isMap(curRecord.本局)) {
    return {ok: false, code: '记录.缺失', 说明: '没有可写入的助手楼记录'};
  }
  if (!Array.isArray(curRecord.命令)) {
    return {ok: false, code: '记录.状态', 说明: '最新助手楼记账失败且无可用命令记录，请先重新记账或修补后再完结线索'};
  }
  const trimmedId = typeof id === 'string' ? id.trim() : '';
  if (!trimmedId) {
    return {ok: false, code: '协议.参数', 说明: '伏笔ID 不能为空'};
  }
  const trimmedResult = typeof result === 'string' ? result.trim() : '';
  const cmd = {动态伏笔: {操作: '完结', 伏笔ID: trimmedId, ...(trimmedResult ? {结果: trimmedResult} : {})}};
  let res;
  try { res = applyCommands(protocol, curRecord.本局, [cmd]); }
  catch (error) { return {ok: false, code: error?.code ?? '协议.参数', 说明: String(error?.message ?? error ?? '完结线索失败')}; }
  if (res.失败?.length) {
    const first = res.失败[0];
    return {ok: false, code: first.错误码 ?? '协议.参数', 说明: first.说明 ?? '完结线索失败', failures: clone(res.失败)};
  }
  return {
    ok: true,
    command: cmd,
    state: res.state,
    record: {
      ...curRecord,
      本局: res.state,
      命令: [...curRecord.命令, cmd],
      命令数: curRecord.命令.length + 1,
      已写入: [...(curRecord.已写入 ?? []), ...(res.已写入 ?? [])],
    },
  };
}

export function dynamicOpeningBase(protocol, originRecord) {
  const opening = originRecord.本局.开局;
  const seeded = protocol.seal({
    ...(opening.世界线 ? {世界线: opening.世界线} : {}),
    开局时间: opening.开局时间, 角色组: opening.角色组, 玩家: opening.玩家,
    历史选择: opening.历史选择, ...(opening.方案 ? {方案: opening.方案} : {}),
  });
  const first = originRecord.命令?.[0];
  if (isMap(first?.写场景) && Object.keys(first.写场景).length === 1 && isMap(first.写场景.当前地点)) {
    const run = applyCommands(protocol, seeded, [first]);
    if (!run.失败?.length) return {baseState: run.state, baseCommands: [first], baseWritten: run.已写入 ?? []};
  }
  return {baseState: seeded, baseCommands: [], baseWritten: []};
}

// ---------- 开局流程 ----------
// 宿主写正文：注入回调优先；否则按 setChatMessages → setChatMessage 降级。都没有时返回 false，
// 极简只读宿主照常写入记录，不把缺少可选 API 当作权限缺口。
async function writeOpeningGreeting(greeting, id = 0) {
  const writeMany = globalThis.setChatMessages;
  if (typeof writeMany === 'function') {
    const patch = [{message_id: id, message: greeting}];
    try { await writeMany(patch, {refresh: 'affected'}); return true; }
    catch (error) {
      try { await writeMany(patch); return true; }
      catch { throw error; }
    }
  }
  const writeOne = globalThis.setChatMessage;
  if (typeof writeOne === 'function') { await writeOne(id, greeting); return true; }
  return false;
}

// 弹窗、提交与失败提示：宿主函数（聊天读写、记录写入、队列与路由刷新）由调用方注入，草稿与预演仍用本文件上方的纯函数。
export function createOpeningFlow({protocol, catalog, decl, defaults, commands, openingSpec = null, updateOpeningMessage = null,
  generateOpening = null, bookkeepOpening = null, bookkeeping = () => false, openingStorage = null,
  messages, chatId, ownershipOf, recordOf, validateRecord, manifest, store, taskFor, enqueue, refresh, audit, session, status, nodeOf, popup}) {
  function formatFailureText(message, error = null) {
    const detail = error ? (error.说明 ?? error.message ?? String(error)) : '';
    return message && detail && detail !== message ? `${message}（${detail}）` : (message || detail);
  }

  function submittingMessage(submitting) {
    return submitting?.phase === 'bookkeeping'
      ? '正在开局记账，请稍候完成后再操作。'
      : '正在生成开场白，请稍候完成后再操作。';
  }

  function openingFailure(draft, message, error = null) {
    const failure = {code: error?.code ?? '开局.失败', 说明: formatFailureText(message, error)};
    draft.fail(failure);
    status.pendingOpening(failure.说明);
    toastr.error(escapeHtml(failure.说明), '世界树：无法开局');
    return false;
  }

  function isSubmitCurrent(token, originChatId) {
    return session.openingSubmitting?.token === token
      && session.openingSubmitToken === token
      && chatId() === originChatId;
  }

  function isCoverStillValid(origin) {
    const list = messages(), first = list[0];
    return Boolean(first && first.role === 'assistant'
      && ownershipOf(first).正文指纹 === origin.正文指纹
      && list.length === 1 && recordOf(first) === undefined);
  }

  function dynamicFailure(token, originChatId, message, error = null) {
    if (!isSubmitCurrent(token, originChatId)) return false;
    const text = formatFailureText(message, error);
    session.openingSubmitting = null;
    session.openingPending = true;
    status.pendingOpening(text);
    toastr.error(escapeHtml(text), '世界树：无法开局');
    return false;
  }

  function validateBeforeSubmit(draft, origin) {
    if (chatId() !== origin.聊天ID) return {ok: false, result: openingFailure(draft, '聊天已切换，本次开局草稿已作废')};
    const list = messages(), first = list[0];
    if (!first || first.role !== 'assistant') return {ok: false, result: openingFailure(draft, '新聊天缺少开场白，不能在其它楼层上补开局')};
    if (ownershipOf(first).正文指纹 !== origin.正文指纹) return {ok: false, result: openingFailure(draft, '开场白已改变，本次开局草稿已作废')};

    const existing = recordOf(first);
    if (existing !== undefined) {
      const checked = validateRecord(existing, first, manifest);
      if (!checked.ok) { status.blocked({...checked, 楼号: 0}); return {ok: false, result: false}; }
      session.openingPending = false;
      session.integrity = null;
      refresh();
      toastr.warning('第 0 楼已经有有效开局记录，本次重复提交未写入。', '世界树：开局已存在');
      return {ok: false, result: true};
    }
    if (list.length !== 1) return {ok: false, result: openingFailure(draft, '新聊天已有其它楼层，不能把开局写进第 0 楼')};

    const prepared = draft.prepare();
    if (!prepared.ok) return {ok: false, result: openingFailure(draft, prepared.error?.说明 ?? '开局准备失败', prepared.error)};

    if ((prepared.mode === '自动生成' || prepared.mode === '提示扩写') && typeof generateOpening !== 'function') {
      return {ok: false, result: openingFailure(draft, '当前环境不支持自动生成开场白', {code: '开局.生成失败'})};
    }
    return {ok: true, prepared};
  }

  // 预设开局提交（无模型调用）：保持在 onClosing 内原地原子完成。
  async function commitPreset(draft, prepared, origin) {
    return enqueue(async () => {
      if (chatId() !== origin.聊天ID) return openingFailure(draft, '聊天已切换，本次开局草稿已作废');
      let list = messages(), first = list[0];
      if (!first || first.role !== 'assistant') return openingFailure(draft, '新聊天缺少开场白，不能在其它楼层上补开局');
      if (ownershipOf(first).正文指纹 !== origin.正文指纹) return openingFailure(draft, '开场白已改变，本次开局草稿已作废');

      const existing = recordOf(first);
      if (existing !== undefined) {
        const checked = validateRecord(existing, first, manifest);
        if (!checked.ok) { status.blocked({...checked, 楼号: 0}); return false; }
        session.openingPending = false;
        session.integrity = null;
        refresh();
        toastr.warning('第 0 楼已经有有效开局记录，本次重复提交未写入。', '世界树：开局已存在');
        return true;
      }
      if (list.length !== 1) return openingFailure(draft, '新聊天已有其它楼层，不能把开局写进第 0 楼');

      const greeting = typeof prepared.greeting === 'string' ? prepared.greeting : '';
      const finalRecord = prepared.record;
      const originalGreeting = first.message ?? '';
      const updateGreeting = typeof updateOpeningMessage === 'function' ? updateOpeningMessage : writeOpeningGreeting;
      let updated = false;
      if (greeting && greeting !== originalGreeting) {
        try { updated = await updateGreeting(greeting, 0) !== false; }
        catch (error) { return openingFailure(draft, '同步第 0 楼开场白失败：' + (error?.message ?? error), error); }
        if (updated) session.openingSelfEdit = ownershipOf({message: greeting}).正文指纹;
      }

      // 最后一次检查放在正文同步之后、变量写入之前；正文指纹按同步后的文本或原文本核对。
      list = messages(); first = list[0];
      const expected = updated ? session.openingSelfEdit : origin.正文指纹;
      if (chatId() !== origin.聊天ID || !first || first.role !== 'assistant'
        || ownershipOf(first).正文指纹 !== expected) return openingFailure(draft, '聊天或开场白已变化，本次开局草稿已作废');
      if (recordOf(first) !== undefined) return openingFailure(draft, '第 0 楼已经出现记录，本次开局草稿已作废');

      const task = taskFor(0, '开场命令');
      const original = structuredClone(getVariables({type: 'message', message_id: 0}));
      try {
        const written = await store(0, finalRecord, task);
        if (!written) throw new Error('开场记录写入前，聊天或正文已经变化');
        const checked = validateRecord(recordOf(messages()[0]), messages()[0], manifest);
        if (!checked.ok) throw new Error('开场记录写入后校验失败：' + checked.说明);
      } catch (error) {
        if (updated) {
          try {
            await updateGreeting(originalGreeting, 0);
            session.openingSelfEdit = origin.正文指纹;
          } catch (rollbackError) {
            return openingFailure(draft, '开局保存失败，且第 0 楼开场白回滚失败：' + rollbackError.message, error);
          }
        }
        try { await replaceVariables(original, {type: 'message', message_id: 0}); }
        catch (rollbackError) {
          return openingFailure(draft, '开局保存失败，且原变量回滚失败：' + rollbackError.message, error);
        }
        return openingFailure(draft, '开局保存失败，原变量已保留：' + error.message, error);
      }

      session.openingPending = false;
      session.integrity = null;
      try { await openingStorage?.saveDraft?.(null); } catch {}
      refresh();
      toastr.success('第 0 楼已原子写入；开场命令、记录与路由均已就绪。', '世界树：开局完成');
      return true;
    });
  }

  // 动态开局后台提交：弹窗已立即关闭，第 0 楼展示进度态；任一异步边界凭 token 守卫，失效即静默退出，失败保留封面与草稿。
  async function commitDynamic({prepared, origin, token}) {
    if (!isSubmitCurrent(token, origin.聊天ID)) return false;
    if (!isCoverStillValid(origin)) {
      session.openingSubmitting = null;
      status.renderFloors();
      return false;
    }

    let greeting = typeof prepared.greeting === 'string' ? prepared.greeting : '';
    if (prepared.mode === '自动生成' || prepared.mode === '提示扩写') {
      if (typeof generateOpening !== 'function') {
        return dynamicFailure(token, origin.聊天ID, '当前环境不支持自动生成开场白', {code: '开局.生成失败'});
      }
      try {
        greeting = await generateOpening({state: prepared.baseState, mode: prepared.mode, hint: prepared.greetingHint});
      } catch (error) {
        return dynamicFailure(token, origin.聊天ID, '生成开场白失败，原封面与草稿已保留',
          error?.code ? error : {code: '开局.生成失败', 说明: error?.message ?? String(error)});
      }
      if (!isSubmitCurrent(token, origin.聊天ID)) return false;
      if (!isCoverStillValid(origin)) {
        session.openingSubmitting = null;
        status.renderFloors();
        return false;
      }
      if (typeof greeting !== 'string' || !greeting.trim()) {
        return dynamicFailure(token, origin.聊天ID, '叙事模型返回了空开场白，原封面与草稿已保留', {code: '开局.生成失败'});
      }
      greeting = greeting.trim();
      session.openingSubmitting = {...session.openingSubmitting, phase: 'bookkeeping'};
      status.renderFloors();
    }

    let keepRecord;
    const checkCurrent = () => isSubmitCurrent(token, origin.聊天ID) && isCoverStillValid(origin);
    try {
      keepRecord = bookkeeping() && typeof bookkeepOpening === 'function'
        ? await bookkeepOpening(prepared.baseState, greeting, {isCurrent: checkCurrent})
        : fromText(protocol, prepared.baseState, greeting);
    } catch (error) {
      return dynamicFailure(token, origin.聊天ID, '开场白记账失败，原封面与草稿已保留',
        error?.code ? error : {code: '记账.调用', 说明: error?.message ?? String(error)});
    }
    if (!isSubmitCurrent(token, origin.聊天ID)) return false;
    if (!isCoverStillValid(origin) || keepRecord?.stale) {
      session.openingSubmitting = null;
      status.renderFloors();
      return false;
    }
    if (!keepRecord || keepRecord.命令 === null) {
      const firstErr = keepRecord?.失败?.[0];
      return dynamicFailure(token, origin.聊天ID, '开场白记账未产生有效结果，原封面与草稿已保留',
        firstErr ? {code: firstErr.错误码 ?? '记账.调用', 说明: firstErr.说明} : {code: '记账.调用', 说明: '记账失败'});
    }

    const taskKind = prepared.mode === '手写' ? '开场手写' : '开场生成';
    let finalRecord = {
      本局: keepRecord.本局,
      命令: [...(prepared.baseCommands ?? []), ...(keepRecord.命令 ?? [])],
      失败: keepRecord.失败 ?? [],
      已写入: [...(prepared.baseWritten ?? []), ...(keepRecord.已写入 ?? [])],
      记账: {
        ...(keepRecord.记账 ?? {应答格式: '无', 状态: '成功', 尝试次数: 1}),
        方式: taskKind,
      },
    };
    const ensured = ensureOpeningCheckpoint(protocol, decl, finalRecord);
    if (!ensured.ok) {
      return dynamicFailure(token, origin.聊天ID, ensured.error?.说明 ?? '初始存档点设立失败', ensured.error);
    }
    finalRecord = ensured.record;

    let list = messages(), first = list[0];
    const originalGreeting = first.message ?? '';
    const updateGreeting = typeof updateOpeningMessage === 'function' ? updateOpeningMessage : writeOpeningGreeting;
    let updated = false;
    if (greeting && greeting !== originalGreeting) {
      try { updated = await updateGreeting(greeting, 0) !== false; }
      catch (error) { return dynamicFailure(token, origin.聊天ID, '同步第 0 楼开场白失败：' + (error?.message ?? error), error); }
      if (updated && isSubmitCurrent(token, origin.聊天ID)) {
        session.openingSelfEdit = ownershipOf({message: greeting}).正文指纹;
      }
    }
    if (!isSubmitCurrent(token, origin.聊天ID)) return false;

    list = messages(); first = list[0];
    const expected = updated ? session.openingSelfEdit : origin.正文指纹;
    if (chatId() !== origin.聊天ID || !first || first.role !== 'assistant'
      || ownershipOf(first).正文指纹 !== expected || recordOf(first) !== undefined) {
      session.openingSubmitting = null;
      status.renderFloors();
      return false;
    }

    const task = taskFor(0, taskKind);
    const original = structuredClone(getVariables({type: 'message', message_id: 0}));
    try {
      const written = await store(0, finalRecord, task);
      if (!isSubmitCurrent(token, origin.聊天ID)) return false;
      if (!written) throw new Error('开场记录写入前，聊天或正文已经变化');
      const checked = validateRecord(recordOf(messages()[0]), messages()[0], manifest);
      if (!checked.ok) throw new Error('开场记录写入后校验失败：' + checked.说明);
    } catch (error) {
      if (!isSubmitCurrent(token, origin.聊天ID)) return false;
      if (updated) {
        try {
          await updateGreeting(originalGreeting, 0);
          session.openingSelfEdit = origin.正文指纹;
        } catch (rollbackError) {
          return dynamicFailure(token, origin.聊天ID, '开局保存失败，且第 0 楼开场白回滚失败：' + rollbackError.message, error);
        }
      }
      try { await replaceVariables(original, {type: 'message', message_id: 0}); }
      catch (rollbackError) {
        return dynamicFailure(token, origin.聊天ID, '开局保存失败，且原变量回滚失败：' + rollbackError.message, error);
      }
      return dynamicFailure(token, origin.聊天ID, '开局保存失败，原变量已保留：' + error.message, error);
    }

    if (!isSubmitCurrent(token, origin.聊天ID)) return false;
    session.openingSubmitting = null;
    session.openingPending = false;
    session.integrity = null;
    try { await openingStorage?.saveDraft?.(null); } catch {}
    if (chatId() !== origin.聊天ID) return false;
    refresh();
    toastr.success('第 0 楼已原子写入；开场命令、记录与路由均已就绪。', '世界树：开局完成');
    return true;
  }

  function modal(node, options) {
    if (typeof SillyTavern.Popup !== 'function') return popup(node, options);
    const instance = new SillyTavern.Popup(node, SillyTavern.POPUP_TYPE.TEXT, '', {...options, allowVerticalScrolling: true});
    session.openingPopup = instance;
    return instance.show().finally(() => { if (session.openingPopup === instance) session.openingPopup = null; });
  }

  async function open() {
    if (session.openingSubmitting) {
      toastr.info(escapeHtml(submittingMessage(session.openingSubmitting)), '世界树：正在开局');
      status.renderFloors();
      return false;
    }
    const list = messages(), first = list[0];
    if (!first || first.role !== 'assistant') return status.pendingOpening('尚未开局：缺少开场白');
    if (recordOf(first) !== undefined) {
      session.integrity = null;
      session.openingPending = false;
      const auditResult = audit(list);
      if (!auditResult.ok) return status.blocked(auditResult);
      if (!session.openingOpen) toastr.info('本局已经开局；如需新选择，请新建聊天。', '世界树：开局已存在');
      refresh();
      return false;
    }
    if (list.length !== 1) return status.blocked({code: '记录.缺失', 说明: '第 0 楼缺少开局记录，后面的楼层不能越过缺口', 楼号: 0});
    session.openingPending = true;
    session.integrity = null;
    if (session.openingOpen) { status.renderFloors(); return false; }
    session.openingOpen = true;
    const draft = createOpeningDraft({protocol, catalog, decl, defaults, commands, openingSpec});
    let initialNotice = '';
    const savedDraft = openingStorage?.loadDraft?.() ?? null;
    if (savedDraft) {
      const restored = draft.importPreset(savedDraft);
      if (restored.ok) {
        initialNotice = restored.ignored.length
          ? `已自动恢复上次未提交的开局草稿（已忽略 ${restored.ignored.length} 项失效配置：${restored.ignored.join('；')}）`
          : '已自动恢复上次未提交的开局草稿。';
      }
    }
    const origin = {聊天ID: chatId(), 正文指纹: ownershipOf(first).正文指纹};
    try {
      await modal(nodeOf(draft, {storage: openingStorage, initialNotice}), {
        wide: true, large: true, okButton: '提交开局', cancelButton: '取消',
        onClosing: async dialog => {
          if (session.openingClosingForChat) return true;
          const affirmative = SillyTavern.POPUP_RESULT?.AFFIRMATIVE ?? 1;
          if (dialog?.result !== affirmative) {
            if (openingStorage && draft.isDirty()) {
              try { await openingStorage.saveDraft(draft.exportPreset()); } catch {}
            }
            status.pendingOpening('已取消，可从“开局”重新打开');
            toastr.info('尚未开局；没有执行开场命令、创建记录或发送叙事请求。', '世界树：已取消开局');
            return true;
          }
          if (session.openingSubmitting) {
            toastr.info(escapeHtml(submittingMessage(session.openingSubmitting)), '世界树：正在开局');
            return true;
          }
          const check = validateBeforeSubmit(draft, origin);
          if (!check.ok) return check.result;
          if (!check.prepared.mode || check.prepared.mode === '预设') {
            return commitPreset(draft, check.prepared, origin);
          }
          const token = (session.openingSubmitToken = (session.openingSubmitToken ?? 0) + 1);
          session.openingSubmitting = {
            token,
            phase: check.prepared.mode === '手写' ? 'bookkeeping' : 'generating',
            mode: check.prepared.mode,
            chatId: origin.聊天ID,
          };
          session.openingPending = true;
          session.integrity = null;
          session.last = null;
          try { await openingStorage?.saveDraft?.(draft.exportPreset()); } catch {}
          if (!isSubmitCurrent(token, origin.聊天ID)) return true;
          status.renderFloors();
          void enqueue(() => commitDynamic({prepared: check.prepared, origin, token})).catch(() => {});
          return true;
        },
        onClose: () => {
          session.openingOpen = false;
          if (session.openingPending) status.renderFloors();
        },
      });
    } catch (error) {
      openingFailure(draft, '开局界面失败：' + error.message, error);
    } finally {
      session.openingOpen = false;
      if (session.openingPending) status.renderFloors();
    }
    return false;
  }

  return {open};
}
