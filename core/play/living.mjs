import {resolveDomain} from '../fields.mjs';
import {detectKind, formatAsYaml} from '../format-text.mjs';
import {isValidId} from '../ids.mjs';
import {has, isText} from '../utils.mjs';
import {jsonClone, pick, worldbookPrefixOf} from './helpers.mjs';

const libraries = [
  {key: 'locations', name: '地点', action: '新增地点', preferred: '场所'},
  {key: 'factions', name: '势力', action: '新增势力', preferred: '组织'},
  {key: 'equipments', name: '装备', action: '新增装备', preferred: '器物'},
];

const choose = (values = [], preferred) => values.includes(preferred) ? preferred : values[0];
const text = {type: 'string'};
const array = items => ({type: 'array', items});
const object = (properties, required = Object.keys(properties)) =>
  ({type: 'object', properties, required, additionalProperties: false});
const livingRoleFields = {
  id: text, 显示名: text, 别名: array(text), 性别: text, 种族: text, 出身: text, 体型或外貌: text, 核心身份: array(text),
};
const knownRoleFields = {
  ...livingRoleFields, 体貌特征: array(text), 穿着习惯: array(text), 初始所在: text, 行为准则: array(text),
  价值优先: array(text), 自称与称呼: text, 通用反应: array(object({情境: text, 表现: text})), 表现禁区: array(text),
};

const entryId = value => {
  if (!isValidId(value) || value.includes('\0')) throw new Error(`非法条目或角色 ID：${JSON.stringify(value)}`);
  return value;
};
export const clean = (value, fallback = '') => String(value ?? '').trim().replace(/——+/gu, '，') || fallback;
export const phrase = value => clean(value).replace(/[。！？；.!?;]+$/u, '').trim();
export const sentence = (value, fallback = '') => {
  const result = clean(value, fallback);
  return result && !/[。！？.!?]$/u.test(result) ? `${result}。` : result;
};
const texts = (values, prepare) => [...new Set((values ?? []).map(value => prepare(value)).filter(Boolean))];
const fillTwo = (values, fallback) => [...values, ...fallback.filter(value => !values.includes(value)).slice(0, Math.max(0, 2 - values.length))];
const dirname = file => file.slice(0, file.lastIndexOf('/'));

export function extractLivingCapabilities(decl) {
  const result = Object.fromEntries(libraries.map(({key, name, preferred}) => {
    const library = decl?.libraries?.[name];
    const fields = library?.字段 ?? {};
    const type = fields.类型;
    const types = resolveDomain(type?.取值, decl);
    const levels = library?.分级 ?? [];
    return [key, {
      enabled: Boolean(library),
      types: [...types],
      defaultType: choose(types, preferred) ?? (type?.形态 === '文本' ? preferred : null),
      byKind: library?.分法 === '按种类',
      levels: [...levels],
      requiredFields: [...new Set([...levels, ...Object.keys(fields).filter(field => fields[field].必填)])],
    }];
  }));
  const rolePackage = choose(decl?.roleClasses?.角色包, '自由登场');
  const roleCategory = choose(decl?.roleClasses?.分类, '人物');
  if (rolePackage !== undefined) result.rolePackage = rolePackage;
  if (roleCategory !== undefined) result.roleCategory = roleCategory;
  return result;
}

function entryFieldSchema(field, decl) {
  const {取值: domain, 列表: many, 形态: shape, 子字段: children, 映射: mapping} = field;
  const values = resolveDomain(domain, decl);
  const item = values.length ? {...text, enum: [...values]} : text;
  if (children) return object(Object.fromEntries(Object.entries(children).map(([key, value]) => [key, entryFieldSchema(value, decl)])),
    Object.keys(children).filter(key => children[key].必填));
  if (mapping) return {type: 'object', propertyNames: entryFieldSchema(mapping.键, decl),
    additionalProperties: entryFieldSchema(mapping.值, decl)};
  if (shape === '情境列表') return array({type: 'object', minProperties: 1, maxProperties: 1, additionalProperties: text});
  return many || shape?.endsWith('列表') ? array(item) : item;
}

export function buildLivingExtensionSchema(decl, {initial = false} = {}) {
  const caps = extractLivingCapabilities(decl);
  const properties = {};
  for (const {key, name, action} of libraries) {
    const cap = caps[key];
    if (!cap.enabled) continue;
    const fields = decl.libraries[name].字段;
    const columns = Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, entryFieldSchema(value, decl)]));
    const required = ['id', ...cap.requiredFields.filter(field => !fields[field]?.适用类型 || cap.levels.includes(field))];
    const conditional = cap.types.flatMap(type => {
      const applicable = Object.keys(fields).filter(field => fields[field].适用类型?.includes(type));
      const inapplicable = Object.keys(fields).filter(field => fields[field].适用类型 && !fields[field].适用类型.includes(type));
      const needed = applicable.filter(field => fields[field].必填);
      if (!needed.length && !inapplicable.length) return [];
      return [{
        if: {properties: {类型: {const: type}}, required: ['类型']},
        then: {required: needed, properties: Object.fromEntries(inapplicable.map(field => [field, false]))},
      }];
    });
    const schema = object({...columns, id: text, 名称: text, ...(!cap.byKind ? {上级: text} : {}),
      ...(name === '装备' ? {唯一: {type: 'boolean', enum: [true, false]}} : {})}, required);
    if (conditional.length) schema.allOf = conditional;
    properties[action] = array(schema);
  }
  if (caps.rolePackage && caps.roleCategory) {
    properties.新增角色 = array(object(initial ? knownRoleFields : livingRoleFields, ['id']));
  }
  return jsonClone(object(properties));
}

export function buildLivingExtensionRules(decl) {
  const caps = extractLivingCapabilities(decl);
  const rules = [
    '## 世界扩展',
    '只登记正文确立的持久对象，已有ID沿用，禁用“玩家”。',
    '中文作品一律使用简洁自然的中文短语，禁用英文、拼音及下划线。严禁添加额外备注或说明键。',
  ];
  for (const {key, name, action} of libraries) {
    const cap = caps[key];
    if (!cap.enabled) continue;
    const library = decl.libraries[name];
    const details = [
      !cap.types.length && cap.defaultType ? `类型可用自由文本，建议 ${cap.defaultType}` : '',
      cap.types.length > 8 ? `类型可取 ${cap.types.join('、')}` : '',
      !cap.byKind ? '上级填其ID' : '',
      library.上级类型 ? `上下级类型约束 ${JSON.stringify(library.上级类型)}，空列表表示放在库根` : '',
    ].filter(Boolean);
    if (details.length) rules.push(`- ${action}：${details.join('，')}。`);
  }
  if (caps.rolePackage && caps.roleCategory) {
    rules.push('- 新增角色：只填正文已明确显现的标识、称谓、外貌、出身与核心身份。');
  }
  rules.push('同轮可引用新增角色、地点ID。');
  return rules.join('\n');
}

export function expansionWriter(files, {catalog, decl}, {initial = false} = {}) {
  const wbPrefix = worldbookPrefixOf(files);
  const isEn = wbPrefix === 'worldbook';
  const wbFile = file => `${wbPrefix}/${file}`;
  const caps = extractLivingCapabilities(decl);
  const diskPathOf = internalFile => (
    catalog.diskPathMap && has(catalog.diskPathMap, internalFile)
      ? catalog.diskPathMap[internalFile]
      : internalFile
  );
  const entries = Object.fromEntries(libraries.map(({name}) => [name,
    new Map((catalog.entries[name] ?? []).map(entry => [entry.id, wbFile(diskPathOf(entry.文件))]))]));
  const roleIDs = new Set(catalog.groups.map(group => group.id));
  const created = new Set(), moves = [];
  const expansions = {};
  function put(file, value) {
    if (has(files, file)) throw new Error(`扩展文件已存在：${file}`);
    const rel = file.slice(wbPrefix.length + 1);
    files[file] = formatAsYaml(value, {kind: detectKind(rel, decl.libraries), libraries: decl.libraries});
    created.add(file);
  }
  function entry(item, name, cap) {
    const id = entryId(item.id), library = decl.libraries[name];
    const paths = entries[name];
    if (paths.has(id)) throw new Error(`${name} ID 已存在：${id}`);
    const fields = pick(item, Object.keys(library.字段));
    if (initial && !has(fields, '类型') && cap.defaultType) fields.类型 = cap.defaultType;
    const value = {[`${name}ID`]: id, ...pick(item, ['名称', ...(name === '装备' ? ['唯一'] : [])]), ...fields};
    const diskLib = decl.libraryDiskNames?.[name] ?? name;
    let directory = wbFile(diskLib);
    if (cap.byKind) {
      const levels = cap.levels.map(level => {
        const value = fields[level];
        if (!resolveDomain(library.字段[level].取值, decl).includes(value) ||
          typeof value !== 'string' || /[\\/\0]/u.test(value) || ['.', '..'].includes(value)) {
          throw new Error(`${name}“${id}”缺少合法分级字段“${level}”`);
        }
        return value;
      });
      directory = [directory, ...levels].join('/');
    } else if (item.上级) {
      const parent = entryId(item.上级);
      const from = paths.get(parent);
      if (!from) throw new Error(`${name}“${id}”的上级不存在：${parent}`);
      directory = dirname(from);
      if (directory.split('/').at(-1) !== parent || directory === wbFile(diskLib)) {
        directory = `${directory}/${parent}`;
        const to = `${directory}/${parent}.txt`;
        if (has(files, to)) throw new Error(`上级条目目标路径已存在：${to}`);
        files[to] = files[from];
        delete files[from];
        // 本轮刚创建的父条目只记录最终路径，撤销时无需还原中间路径。
        if (created.delete(from)) created.add(to);
        else moves.push({from, to});
        paths.set(parent, to);
      }
    }
    if (id === name || (cap.byKind && id === directory.split('/').at(-1))) {
      throw new Error(`${name} ID 与库说明或分类目录同名：${id}`);
    }
    const file = `${directory}/${id}.txt`;
    put(file, value);
    paths.set(id, file);
    return id;
  }
  function role(item) {
    const id = entryId(item.id);
    if (roleIDs.has(id)) throw new Error(`角色组 ID 已存在：${id}`);
    const dir = isEn ? `worldbook/characters/${id}` : `世界书/角色/${id}`, profileID = `${id}·初遇期`;
    const name = initial && item.显示名 === id ? id : clean(item.显示名, id);
    const aliases = texts(item.别名, cleanValue => clean(cleanValue)).filter(alias => alias !== name && alias !== id);
    const traits = texts(item.体貌特征, phrase), attire = texts(item.穿着习惯, sentence);
    const identities = texts(item.核心身份, phrase);
    const taboos = texts(item.表现禁区, value => {
      const line = sentence(value);
      return line && !line.startsWith('不') ? `不${line}` : line;
    });
    put(isEn ? `${dir}/group.yaml` : `${dir}/角色组.yaml`, {
      显示名: name, ...(aliases.length ? {别名: aliases} : {}),
      ...(caps.rolePackage ? {角色包: caps.rolePackage} : {}),
      ...(caps.roleCategory ? {分类: caps.roleCategory} : {}),
      默认启用: true, 初始化方式: '出场自动',
      ...(isText(item.初始所在) ? {初始所在: item.初始所在} : {}),
      档案: [{档案ID: profileID, 默认: true}],
    });
    put(isEn ? `${dir}/basic-info.txt` : `${dir}/基本信息.txt`, {
      姓名: name, 性别: clean(item.性别, '未知'), 种族: clean(item.种族, '人类'), 出身: sentence(item.出身, '来历尚待展开'),
      稳定体貌: {体型: sentence(item.体型或外貌, '寻常身形'), ...(traits.length ? {特征: traits} : {})},
      ...(attire.length ? {穿着习惯: attire} : {}),
      能力特征: {特征: [], 技能补充: []},
    });
    const reactions = (item.通用反应 ?? []).filter(value => isText(value?.情境) && isText(value?.表现))
      .map(value => ({[phrase(value.情境)]: sentence(value.表现)}));
    put(isEn ? `${dir}/profiles/${profileID}/persona.txt` : `${dir}/档案/${profileID}/角色印象.txt`, {
      核心身份: identities.length ? identities : [name],
      行为准则: fillTwo(texts(item.行为准则, sentence), ['按当下处境与自身利害行事。', '依据实际相处态度回应他人。']),
      价值优先: fillTwo(texts(item.价值优先, phrase), ['自身安危', '眼前目标']),
      表达规律: {自称与称呼: sentence(item.自称与称呼, '按常理自称与称呼他人')},
      通用反应: [...reactions, {面对陌生试探: '保持观察。'}, {面对突发变故: '先稳住局面再作决断。'}].slice(0, Math.max(2, reactions.length)),
      表现禁区: taboos.length ? taboos : ['不提前断言未知之事。'],
    });
    roleIDs.add(id);
    return id;
  }
  function apply(extension) {
    for (const {key, name, action} of libraries) {
      if (!caps[key].enabled) continue;
      const pending = [...(extension[action] ?? [])];
      const ids = expansions[action] = [];
      while (pending.length) {
        // 同轮地点可任意排序。无可写父节点时交给写入器报告缺失或循环。
        const index = pending.findIndex(item => !item.上级 || entries[name].has(item.上级));
        ids.push(entry(pending.splice(Math.max(0, index), 1)[0], name, caps[key]));
      }
    }
    if (caps.rolePackage && caps.roleCategory) expansions.新增角色 = (extension.新增角色 ?? []).map(role);
    return {expansions, created: [...created], moved: moves};
  }
  return {apply};
}
