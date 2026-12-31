import {SPATIAL_KEYS} from './spatial.mjs';
import {isAlias, isMap, isPair, isScalar, isSeq, parseDocument} from 'yaml';
import {parseYaml, stringifyYaml} from './yaml.mjs';
import {
  BUILTIN_LIBRARY_EN_TO_ZH, ENGLISH_KEY_ORDER, normalizeWorldbookPath,
} from './schema-i18n.mjs';
import {
  CHAIN_FIELDS, LOCATION_SPATIAL_FIELDS, DECLARATION_FILES, DIALOGUE_FIELDS, EVENT_BRANCH_FIELDS, EVENT_FIELDS, GROUP_FIELDS,
  OPENING_OPTION_FIELDS, OPENING_PLAN_FIELDS, POSITION_FIELDS, PROFILE_FIELDS, PROFILE_ITEM_FIELDS,
  TEXT_CONTAINERS, VERSION_FIELDS, WORLDLINE_FIELDS,
} from './contract.mjs';
import {codepointCompare, freeze, has, isMap as isPlainMap} from './utils.mjs';

const CHANGE_FIELDS = freeze(['路径', '操作', '值']);
const TIME_FIELDS = freeze(['最早', '最晚']);
const SKILL_SUPPLEMENT_FIELDS = freeze(['技能ID', '个体表现', '个体限制']);
const INITIAL_EQUIPMENT_FIELDS = freeze(['装备ID', '状态', '位置']);
const OUTCOME_FIELDS = freeze(['事件ID', '分支ID']);
const OPTION_FIELDS = freeze(['事件ID', '问题', '选项']);
const OPENING_GROUP_FIELDS = freeze(['启用', '版本ID']);
const BRANCH_DETAIL_FIELDS = freeze(['角色概要', '角色定位', '角色知情', '主观记忆']);
const TIME_LOOP_FIELDS = freeze(['启用', '回溯主体', '跨周目保留字段', '存档点策略', '私密记忆上限']);
const TIME_LOOP_LIMIT_FIELDS = freeze(['条数', '字符']);
const CONDITION_PARAM_FIELDS = freeze({
  角色启用: freeze(['角色组ID']),
  角色版本: freeze(['角色组ID', '版本ID']),
  事件确认: freeze(['事件ID', '分支ID']),
  事件串状态: freeze(['事件串ID', '状态']),
  当前时间: freeze(['比较', '值']),
  剧情标记: freeze(['标记ID', '比较', '值']),
  角色状态: freeze(['角色组ID', '字段', '属于']),
  同处: freeze(['角色组ID']),
  角色已出场: freeze(['角色组ID']),
  当前场景: freeze(['地标', '场景']),
  在场实力人数: freeze(['最低实力', '最少人数', '排除角色组']),
  世界线: freeze(['世界线ID']),
});

const mapSpec = (order, children = {}) => ({order, children});
const basemapSpec = mapSpec(['文件', '范围']);
const seqSpec = items => ({items});

const BASIC_SPEC = mapSpec(Object.keys(PROFILE_FIELDS.基本信息), {
  稳定体貌: mapSpec(Object.keys(PROFILE_FIELDS.基本信息.稳定体貌.子字段)),
  能力特征: mapSpec(Object.keys(PROFILE_FIELDS.基本信息.能力特征.子字段), {
    技能补充: seqSpec(mapSpec(SKILL_SUPPLEMENT_FIELDS)),
  }),
});
const IMPRESSION_SPEC = mapSpec(Object.keys(PROFILE_FIELDS.角色印象), {
  表达规律: mapSpec(Object.keys(PROFILE_FIELDS.角色印象.表达规律.子字段)),
});
const GROUP_SPEC = mapSpec(GROUP_FIELDS, {
  版本: seqSpec(mapSpec(VERSION_FIELDS)),
  档案: seqSpec(mapSpec(PROFILE_ITEM_FIELDS, {
    生效条件: {condition: true},
    初始装备: seqSpec(mapSpec(INITIAL_EQUIPMENT_FIELDS)),
  })),
});
const EVENT_SPEC = mapSpec(EVENT_FIELDS, {
  触发时间: mapSpec(TIME_FIELDS),
  门槛: {condition: true},
  分支: seqSpec(mapSpec(EVENT_BRANCH_FIELDS, {
    门槛: {condition: true},
    变化: seqSpec(mapSpec(CHANGE_FIELDS)),
  })),
});
const POSITION_SPEC = mapSpec(POSITION_FIELDS, {
  按分支: {values: mapSpec(BRANCH_DETAIL_FIELDS)},
  事件触发语料: seqSpec(mapSpec(DIALOGUE_FIELDS)),
});
const CHAIN_SPEC = mapSpec(CHAIN_FIELDS, {结局: seqSpec(mapSpec(OUTCOME_FIELDS))});
const WORLDLINE_SPEC = mapSpec(WORLDLINE_FIELDS, {角色组: {values: mapSpec(OPENING_GROUP_FIELDS)}});
const OPENING_OPTIONS_SPEC = mapSpec(OPENING_OPTION_FIELDS, {选项: seqSpec(mapSpec(OPTION_FIELDS))});
const OPENING_PLAN_SPEC = mapSpec(OPENING_PLAN_FIELDS, {角色组: {values: mapSpec(OPENING_GROUP_FIELDS)}});
const TIME_LOOP_SPEC = mapSpec(TIME_LOOP_FIELDS, {私密记忆上限: mapSpec(TIME_LOOP_LIMIT_FIELDS)});

const EN_CONDITION_PARAM_FIELDS = ENGLISH_KEY_ORDER.conditionParams;
const ALL_CONDITION_PARAM_FIELDS = freeze({...CONDITION_PARAM_FIELDS, ...EN_CONDITION_PARAM_FIELDS});

const EN_BASIC_SPEC = mapSpec(ENGLISH_KEY_ORDER.basicInfo, {
  appearance: mapSpec(ENGLISH_KEY_ORDER.appearance),
  abilities: mapSpec(ENGLISH_KEY_ORDER.basicAbilities, {
    skill_notes: seqSpec(mapSpec(ENGLISH_KEY_ORDER.skillNote)),
  }),
});
const EN_IMPRESSION_SPEC = mapSpec(ENGLISH_KEY_ORDER.persona, {
  speech: mapSpec(ENGLISH_KEY_ORDER.speech),
});
const EN_GROUP_SPEC = mapSpec(ENGLISH_KEY_ORDER.group, {
  variants: seqSpec(mapSpec(ENGLISH_KEY_ORDER.variant)),
  profiles: seqSpec(mapSpec(ENGLISH_KEY_ORDER.profileItem, {
    condition: {condition: true},
    initial_equipment: seqSpec(mapSpec(ENGLISH_KEY_ORDER.initialEquipment)),
  })),
});
const EN_EVENT_SPEC = mapSpec(ENGLISH_KEY_ORDER.event, {
  trigger_time: mapSpec(ENGLISH_KEY_ORDER.triggerTime),
  prerequisites: {condition: true},
  branches: seqSpec(mapSpec(ENGLISH_KEY_ORDER.eventBranch, {
    prerequisites: {condition: true},
    changes: seqSpec(mapSpec(ENGLISH_KEY_ORDER.change)),
  })),
});
const EN_POSITION_SPEC = mapSpec(ENGLISH_KEY_ORDER.position, {
  by_branch: {values: mapSpec(ENGLISH_KEY_ORDER.positionBranch)},
  trigger_dialogue: seqSpec(mapSpec(ENGLISH_KEY_ORDER.dialogue)),
});
const EN_CHAIN_SPEC = mapSpec(ENGLISH_KEY_ORDER.chain, {endings: seqSpec(mapSpec(ENGLISH_KEY_ORDER.chainEnding))});
const EN_WORLDLINE_SPEC = mapSpec(ENGLISH_KEY_ORDER.worldline, {character_groups: {values: mapSpec(ENGLISH_KEY_ORDER.openingGroupChoice)}});
const EN_OPENING_OPTIONS_SPEC = mapSpec(ENGLISH_KEY_ORDER.openingOptions, {options: seqSpec(mapSpec(ENGLISH_KEY_ORDER.openingOptionItem))});
const EN_OPENING_PLAN_SPEC = mapSpec(ENGLISH_KEY_ORDER.openingPlan, {character_groups: {values: mapSpec(ENGLISH_KEY_ORDER.openingGroupChoice)}});
const EN_TIME_LOOP_SPEC = mapSpec(ENGLISH_KEY_ORDER.timeLoop, {private_memory_limit: mapSpec(ENGLISH_KEY_ORDER.countChars)});
const EN_BASEMAP_SPEC = mapSpec(ENGLISH_KEY_ORDER.basemap);

const EXTENSIONS = new Set(['.yaml', '.txt']);

export function recognizeWorldbookFile(relative, libraries = {}) {
  const rawParts = relative.split('/');
  if (rawParts.some(part => part === '' || part === '.' || part === '..')) return null;
  const name = rawParts.at(-1), dot = name.lastIndexOf('.'), extension = dot >= 0 ? name.slice(dot) : '';
  if (!EXTENSIONS.has(extension)) return null;
  const {internalPath, locale} = normalizeWorldbookPath(relative);
  const parts = internalPath.split('/');
  const stem = extension ? parts.at(-1).slice(0, -extension.length) : parts.at(-1);
  const schemaLocale = locale === 'en' ? 'en' : 'zh';
  const withLocale = info => (schemaLocale === 'en' ? {...info, schemaLocale: 'en'} : info);
  if (parts[0] === '设定' && parts.length === 2 && extension === '.yaml' && DECLARATION_FILES.includes(stem)) {
    return withLocale({种类: '声明', 名称: stem});
  }
  if (parts[0] === '角色' && parts.length === 3 && parts[2] === '角色组.yaml') return withLocale({种类: '角色组'});
  if (parts[0] === '角色' && parts.length === 3 && parts[2] === '基本信息.txt') return withLocale({种类: '基本信息'});
  if (parts[0] === '角色' && parts.length === 5 && parts[2] === '档案' && extension === '.txt'
    && ['基本信息', '角色印象'].includes(stem)) return withLocale({种类: stem});
  if (parts[0] === '历史') {
    if (parts.length === 2 && parts[1] === '开局选项.yaml') return withLocale({种类: '开局选项'});
    if (parts.length === 3 && parts[1] === '事件串' && extension === '.yaml') return withLocale({种类: '事件串'});
    if (parts.length === 3 && parts[1] === '世界线' && extension === '.yaml') return withLocale({种类: '世界线'});
    if (parts.length === 3 && parts[1] === '开局方案' && extension === '.yaml') return withLocale({种类: '开局方案'});
    if (parts.length === 4 && parts[1] === '事件' && parts[3] === '事件.txt') return withLocale({种类: '事件'});
    if (parts.length === 5 && parts[1] === '事件' && parts[3] === '角色' && extension === '.txt') return withLocale({种类: '角色位置'});
    return null;
  }
  if (TEXT_CONTAINERS.includes(parts[0]) && extension === '.txt') return withLocale({种类: '文本容器'});
  const diskTop = rawParts[0];
  const mappedLib = has(BUILTIN_LIBRARY_EN_TO_ZH, diskTop) ? BUILTIN_LIBRARY_EN_TO_ZH[diskTop] : diskTop;
  if ((has(libraries, mappedLib) || has(libraries, diskTop)) && extension === '.txt') {
    const internalLib = has(libraries, mappedLib) ? mappedLib : diskTop;
    return withLocale({种类: '条目', 库: internalLib, 磁盘库: diskTop, 路径: parts, 文件名: stem});
  }
  return null;
}

export function formatYamlText(text, {kind, libraries = {}, locale} = {}) {
  if (typeof text !== 'string') throw new TypeError('YAML 文本须为字符串');
  let baseline;
  try { baseline = parseYaml(text); }
  catch (error) { throw new Error(`YAML 解析失败：${error.message}`); }
  const makeDocument = () => {
    const document = parseDocument(text, {uniqueKeys: true, prettyErrors: true});
    if (document.errors.length) throw new Error(`YAML 解析失败：${document.errors.map(error => error.message).join('；')}`);
    if (!document.contents || !isMap(document.contents)) throw new Error('YAML 根节点须为映射');
    return document;
  };
  const document = makeDocument(), signature = aliasSignature(document.contents);
  const effectiveLocale = locale ?? kind?.schemaLocale ?? detectDocLocale(document.contents, kind);
  const spec = specFor(kind, libraries, effectiveLocale);
  for (const [reorder, scalars] of [[true, true], [false, true], [false, false]]) {
    const candidate = reorder ? document : makeDocument(), firstPair = candidate.contents.items[0];
    formatNode(candidate.contents, reorder ? spec : null, {scalars});
    if (reorder && spec && candidate.contents.items[0] !== firstPair) liftHeader(candidate, firstPair);
    let output;
    try { output = candidate.toString({indent: 2, lineWidth: 0, minContentWidth: 0}); }
    catch (error) { throw new Error(`YAML 输出失败：${error.message}`); }
    if (validCandidate(output, baseline, signature)) return {text: output, changed: output !== text, value: baseline};
  }
  throw new Error('格式化后语义不一致，未写入');
}

function detectDocLocale(contents, kind) {
  if (!isMap(contents)) return 'zh';
  const keys = contents.items.map(pair => keyName(pair.key)).filter(Boolean);
  if (keys.some(k => /^[a-z][a-z0-9_]*$/u.test(k))) {
    if (kind?.种类 === '声明' && kind.名称 === '空间') {
      return keys.some(k => ENGLISH_KEY_ORDER.space.includes(k)) ? 'en' : 'zh';
    }
    if (kind?.种类 === '条目') {
      return keys.some(k => ['id', 'name', 'unique', 'coords', 'isolated_space', 'channels', 'basemap'].includes(k)
        || k.endsWith('_id')) ? 'en' : 'zh';
    }
    return 'en';
  }
  return 'zh';
}

function specFor(kind, libraries, locale = 'zh') {
  const en = locale === 'en';
  switch (kind?.种类) {
    case '声明':
      if (kind.名称 === '空间') return mapSpec(en ? ENGLISH_KEY_ORDER.space : SPATIAL_KEYS);
      if (kind.名称 === '时间回溯') return en ? EN_TIME_LOOP_SPEC : TIME_LOOP_SPEC;
      if (kind.名称 === '纪年' && en) return mapSpec(ENGLISH_KEY_ORDER.calendar);
      return null;
    case '角色组': return en ? EN_GROUP_SPEC : GROUP_SPEC;
    case '事件': return en ? EN_EVENT_SPEC : EVENT_SPEC;
    case '角色位置': return en ? EN_POSITION_SPEC : POSITION_SPEC;
    case '事件串': return en ? EN_CHAIN_SPEC : CHAIN_SPEC;
    case '世界线': return en ? EN_WORLDLINE_SPEC : WORLDLINE_SPEC;
    case '开局选项': return en ? EN_OPENING_OPTIONS_SPEC : OPENING_OPTIONS_SPEC;
    case '开局方案': return en ? EN_OPENING_PLAN_SPEC : OPENING_PLAN_SPEC;
    case '基本信息': return en ? EN_BASIC_SPEC : BASIC_SPEC;
    case '角色印象': return en ? EN_IMPRESSION_SPEC : IMPRESSION_SPEC;
    case '条目': {
      const schema = libraries[kind.库] ?? libraries[kind.磁盘库], parts = kind.路径, stem = kind.文件名;
      const diskLib = kind.磁盘库 ?? kind.库;
      const isRootDesc = parts.length === 2 && (stem === kind.库 || stem === diskLib);
      const description = schema?.分法 === '按上下级'
        ? isRootDesc
        : isRootDesc || stem === parts.at(-2);
      if (description && kind.库 === '地点') return {children: {底图: basemapSpec, basemap: EN_BASEMAP_SPEC}};
      return description ? null : entrySpec(kind.库, schema, en, diskLib);
    }
    default: return null;
  }
}

function entrySpec(library, schema, en = false, diskLib = library) {
  const fields = isPlainMap(schema?.字段) ? schema.字段 : {};
  const names = Object.keys(fields);
  const children = Object.create(null);
  for (const name of names) children[name] = fieldSpec(fields[name]);
  if (en) {
    const idOrder = [...new Set(['id', `${diskLib}_id`, ...(library === '地点' ? ['location_id'] : library === '装备' ? ['equipment_id'] : library === '技能' ? ['skill_id'] : [])])];
    if (library === '地点') return mapSpec([...idOrder, 'name', ...names, ...ENGLISH_KEY_ORDER.locationSpatial], {
      ...children, channels: seqSpec(mapSpec(ENGLISH_KEY_ORDER.channel)), basemap: EN_BASEMAP_SPEC,
    });
    return mapSpec(library === '装备' ? [...idOrder, 'name', 'unique', ...names] : [...idOrder, 'name', ...names], children);
  }
  if (library === '地点') return mapSpec(['地点ID', '名称', ...names, ...LOCATION_SPATIAL_FIELDS], {
    ...children, 通道: seqSpec(mapSpec(['目标', '地形', '双向', '方式'])), 底图: basemapSpec,
  });
  return mapSpec(library === '装备' ? ['装备ID', '名称', '唯一', ...names] : [`${library}ID`, '名称', ...names], children);
}

function fieldSpec(schema) {
  if (!isPlainMap(schema)) return undefined;
  if (isPlainMap(schema.子字段)) {
    const names = Object.keys(schema.子字段), children = Object.create(null);
    for (const name of names) children[name] = fieldSpec(schema.子字段[name]);
    return mapSpec(names, children);
  }
  if (isPlainMap(schema.映射)) return {values: fieldSpec(schema.映射.值)};
  return undefined;
}

function liftHeader(document, firstPair) {
  const comment = firstPair?.key?.commentBefore;
  if (!comment) return;
  document.commentBefore = document.commentBefore ? `${document.commentBefore}\n${comment}` : comment;
  firstPair.key.commentBefore = null;
}

function formatNode(node, spec, {scalars}) {
  if (isMap(node)) {
    if (spec?.condition) { formatCondition(node, {scalars}); return; }
    if (spec?.order) node.items = orderPairs(node.items, spec.order);
    for (const pair of node.items) {
      const name = keyName(pair.key);
      const child = name !== null && spec?.children && has(spec.children, name) ? spec.children[name] : undefined;
      formatNode(pair.value, child ?? spec?.values ?? null, {scalars});
    }
    if (node.items.length) {
      if (node.comment) relocateComment(node);
      node.flow = false;
    } else node.flow = true;
    return;
  }
  if (isSeq(node)) {
    for (const item of node.items) formatNode(item, spec?.items ?? null, {scalars});
    if (node.items.length) {
      if (node.comment) relocateComment(node);
      node.flow = false;
    } else node.flow = true;
    return;
  }
  if (scalars && isScalar(node)) normalizeScalar(node);
}

function relocateComment(node) {
  let target = node;
  while (target) {
    if (isPair(target)) target = target.value;
    else if (isMap(target) || isSeq(target)) target = target.items.at(-1);
    else break;
  }
  if (target && isScalar(target) && !target.comment) {
    target.comment = node.comment;
    node.comment = null;
  }
}

function formatCondition(node, options) {
  if (!isMap(node) || node.items.length !== 1) { formatNode(node, null, options); return; }
  const pair = node.items[0], name = keyName(pair.key);
  if (name === 'all' || name === 'any' || name === 'none') {
    if (isSeq(pair.value)) {
      for (const item of pair.value.items) formatCondition(item, options);
      pair.value.flow = pair.value.items.length === 0;
    } else formatNode(pair.value, null, options);
  } else if (name !== null && has(ALL_CONDITION_PARAM_FIELDS, name) && isMap(pair.value)) {
    pair.value.items = orderPairs(pair.value.items, ALL_CONDITION_PARAM_FIELDS[name]);
    for (const item of pair.value.items) formatNode(item.value, null, options);
    pair.value.flow = pair.value.items.length === 0;
  } else formatNode(pair.value, null, options);
  node.flow = false;
}

function normalizeScalar(node) {
  if (typeof node.value !== 'string') return;
  if (node.value.includes('\n') && !node.value.includes('\r')) node.type = 'BLOCK_LITERAL';
  else if (node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED') node.type = 'PLAIN';
}

function orderPairs(items, order) {
  const rank = new Map(order.map((name, index) => [name, index]));
  const entries = items.map((pair, index) => ({pair, index, name: keyName(pair.key)}));
  entries.sort((left, right) => {
    const leftRank = left.name === null ? Number.POSITIVE_INFINITY : rank.get(left.name) ?? rank.size;
    const rightRank = right.name === null ? Number.POSITIVE_INFINITY : rank.get(right.name) ?? rank.size;
    if (leftRank !== rightRank) return leftRank - rightRank;
    if (leftRank === rank.size) {
      const compared = codepointCompare(left.name, right.name);
      if (compared) return compared;
    }
    return left.index - right.index;
  });
  return dependencyOrder(entries);
}

function dependencyOrder(entries) {
  if (entries.length < 2) return entries.map(entry => entry.pair);
  const definitions = new Map(), aliases = [];
  for (const [index, entry] of entries.entries()) {
    const anchors = new Set(), references = new Set();
    collectAnchors(entry.pair.key, anchors, references);
    collectAnchors(entry.pair.value, anchors, references);
    for (const name of anchors) {
      if (!definitions.has(name)) definitions.set(name, []);
      definitions.get(name).push(index);
    }
    aliases[index] = references;
  }
  const edges = Array.from({length: entries.length}, () => new Set()), incoming = new Array(entries.length).fill(0);
  for (const [index, references] of aliases.entries()) for (const name of references) {
    for (const source of definitions.get(name) ?? []) {
      if (source === index || edges[source].has(index)) continue;
      edges[source].add(index);
      incoming[index]++;
    }
  }
  const available = [];
  for (let index = 0; index < entries.length; index++) if (incoming[index] === 0) available.push(index);
  const sorted = [];
  while (available.length) {
    available.sort((left, right) => left - right);
    const index = available.shift();
    sorted.push(entries[index].pair);
    for (const next of edges[index]) if (--incoming[next] === 0) available.push(next);
  }
  return sorted.length === entries.length ? sorted : entries.map(entry => entry.pair);
}

function collectAnchors(node, anchors, aliases) {
  if (!node || typeof node !== 'object') return;
  if (isAlias(node)) { aliases.add(node.source); return; }
  if (node.anchor) anchors.add(node.anchor);
  if (isPair(node)) { collectAnchors(node.key, anchors, aliases); collectAnchors(node.value, anchors, aliases); return; }
  if (isMap(node) || isSeq(node)) for (const item of node.items) collectAnchors(item, anchors, aliases);
}

function aliasSignature(node) {
  const anchors = [], aliases = [];
  collectNames(node, anchors, aliases);
  return `${anchors.sort(codepointCompare).join('\u0000')}\u0001${aliases.sort(codepointCompare).join('\u0000')}`;
}

function collectNames(node, anchors, aliases) {
  if (!node || typeof node !== 'object') return;
  if (isAlias(node)) { aliases.push(node.source); return; }
  if (node.anchor) anchors.push(node.anchor);
  if (isPair(node)) { collectNames(node.key, anchors, aliases); collectNames(node.value, anchors, aliases); return; }
  if (isMap(node) || isSeq(node)) for (const item of node.items) collectNames(item, anchors, aliases);
}

function keyName(node) {
  return isScalar(node) && typeof node.value === 'string' ? node.value : null;
}

function equivalent(left, right) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
    || Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  if (left instanceof Date) return Object.is(left.getTime(), right.getTime());
  if (left instanceof Set || left instanceof Map) {
    if (left.size !== right.size) return false;
    const unmatched = [...right];
    for (const item of left) {
      const index = unmatched.findIndex(candidate => equivalent(item, candidate));
      if (index < 0) return false;
      unmatched.splice(index, 1);
    }
    return true;
  }
  if (Array.isArray(left) && left.length !== right.length) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => has(right, key) && equivalent(left[key], right[key]));
}

function validCandidate(text, baseline, signature) {
  let document;
  try {
    document = parseDocument(text, {uniqueKeys: true, prettyErrors: true});
    if (document.errors.length || !document.contents) return false;
    return equivalent(baseline, parseYaml(text)) && aliasSignature(document.contents) === signature;
  } catch { return false; }
}

export const detectKind = recognizeWorldbookFile;

export function formatAsYaml(value, options = {}) {
  return formatYamlText(stringifyYaml(value), options).text;
}
