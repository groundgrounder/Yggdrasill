import {PROFILE_FIELDS} from './contract.mjs';
import {has, isMap, isText, list, pairs} from './utils.mjs';

export function hasGroupBasicInfo(group) {
  return Boolean(group?.基本信息文件);
}

export function basicInfoSchemas(decl = {}) {
  const additions = Object.fromEntries(
    pairs(decl?.textRules?.档案追加字段?.基本信息).filter(([name]) => !has(PROFILE_FIELDS.基本信息, name)),
  );
  return {...PROFILE_FIELDS.基本信息, ...additions};
}

export function isListFieldSchema(schema) {
  if (!isMap(schema)) return false;
  if (has(schema, '形态') && schema.形态 !== '文本') return true;
  if ((has(schema, '取值') || has(schema, '引用')) && schema.列表 === true) return true;
  if (has(schema, '集合')) return true;
  return false;
}

export function deepEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isMap(left) && isMap(right)) {
    const leftKeys = Object.keys(left), rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every(key => has(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
}

function mergeSkillSupplements(baseList, deltaList) {
  if (!Array.isArray(deltaList)) return Array.isArray(baseList) ? structuredClone(baseList) : [];
  if (deltaList.length === 0) return [];
  const deltaById = new Map();
  for (const item of deltaList) {
    if (isMap(item) && isText(item.技能ID)) deltaById.set(item.技能ID, item);
  }
  const merged = [];
  const consumed = new Set();
  for (const item of list(baseList)) {
    if (isMap(item) && isText(item.技能ID) && deltaById.has(item.技能ID)) {
      merged.push(structuredClone(deltaById.get(item.技能ID)));
      consumed.add(item.技能ID);
    } else {
      merged.push(structuredClone(item));
    }
  }
  for (const item of deltaList) {
    if (isMap(item) && isText(item.技能ID) && consumed.has(item.技能ID)) continue;
    merged.push(structuredClone(item));
  }
  return merged;
}

function mergeLayer(base, delta, schemas, path = []) {
  const result = {};
  const orderedKeys = [
    ...Object.keys(schemas ?? {}),
    ...Object.keys(base).filter(key => !has(schemas, key)),
    ...Object.keys(delta).filter(key => !has(schemas, key) && !has(base, key)),
  ];
  for (const key of orderedKeys) {
    const inBase = has(base, key);
    const inDelta = has(delta, key);
    if (!inBase && !inDelta) continue;
    const schema = has(schemas, key) ? schemas[key] : null;
    const isSkillSupplement = path.length === 1 && path[0] === '能力特征' && key === '技能补充';
    if (!inDelta) {
      result[key] = structuredClone(base[key]);
      continue;
    }
    const deltaVal = delta[key];
    if (isSkillSupplement) {
      result[key] = mergeSkillSupplements(inBase ? base[key] : [], deltaVal);
      continue;
    }
    if (isMap(schema?.子字段)) {
      if (isMap(deltaVal)) {
        const baseSub = inBase && isMap(base[key]) ? base[key] : {};
        const mergedSub = mergeLayer(baseSub, deltaVal, schema.子字段, [...path, key]);
        if (Object.keys(mergedSub).length > 0 || schema.必填) result[key] = mergedSub;
      } else {
        result[key] = structuredClone(deltaVal);
      }
      continue;
    }
    if (isListFieldSchema(schema)) {
      if (Array.isArray(deltaVal) && deltaVal.length === 0) {
        if (schema.必填) result[key] = [];
        // 可选列表显式写 [] 表示清空基线，结果删除该键
      } else {
        result[key] = structuredClone(deltaVal);
      }
      continue;
    }
    result[key] = structuredClone(deltaVal);
  }
  return result;
}

export function mergeBasicInfo(base, delta, decl = {}) {
  if (!isMap(base)) return isMap(delta) ? structuredClone(delta) : null;
  if (!isMap(delta)) return structuredClone(base);
  return mergeLayer(base, delta, basicInfoSchemas(decl));
}

export function resolveEffectiveBasicInfo(group, profileID, decl = {}) {
  if (!isMap(group) || !isText(profileID)) return null;
  const profile = list(group.档案).find(item => item?.id === profileID);
  if (!profile) return null;
  return mergeBasicInfo(hasGroupBasicInfo(group) ? group.基本信息 : null, profile.基本信息, decl);
}

export function resolveEffectiveProfile(group, profileID, decl = {}) {
  const profile = isMap(group) && isText(profileID)
    ? list(group.档案).find(item => item?.id === profileID) ?? null
    : null;
  const mergedBasic = profile
    ? mergeBasicInfo(hasGroupBasicInfo(group) ? group.基本信息 : null, profile.基本信息, decl)
    : null;
  return {
    基本信息: mergedBasic,
    角色印象: isMap(profile?.角色印象) ? structuredClone(profile.角色印象) : null,
    组级模式: hasGroupBasicInfo(group),
    分期覆写: Boolean(profile && isMap(profile.基本信息)),
  };
}

export function resolveEffectiveInitialAbility(group, profileID, decl = {}) {
  if (!isMap(group) || !isText(profileID)) return {};
  const registrations = list(group.内容?.档案).filter(isMap);
  const byID = new Map(registrations.filter(item => isText(item.档案ID)).map(item => [item.档案ID, item]));
  const chain = [];
  const visited = new Set();
  let current = byID.get(profileID);
  while (current && !visited.has(current.档案ID)) {
    visited.add(current.档案ID);
    chain.push(current);
    current = isText(current.前置档案) ? byID.get(current.前置档案) : null;
  }
  chain.reverse();
  const dimensions = decl?.ability?.维度 ?? {};
  const result = {};
  for (const item of chain) {
    if (!isMap(item.初始能力)) continue;
    for (const [name, initial] of pairs(item.初始能力)) {
      const dimension = has(dimensions, name) ? dimensions[name] : null;
      const type = dimension?.类型;
      if (type === '等级映射' || (!type && isMap(initial))) {
        if (!isMap(initial)) continue;
        const target = isMap(result[name]) ? result[name] : {};
        for (const [key, rank] of pairs(initial)) target[key] = rank;
        result[name] = target;
      } else if (type === '集合' || (!type && Array.isArray(initial))) {
        if (!Array.isArray(initial)) continue;
        result[name] = structuredClone(initial);
      } else {
        result[name] = structuredClone(initial);
      }
    }
  }
  return result;
}

export function groupDisplayName(group, state) {
  if (!isMap(group)) return null;
  const versionID = state?.开局?.角色组?.[group.id]?.版本ID;
  const version = list(group.内容?.版本).find(item => item?.版本ID === versionID);
  if (isText(version?.显示名)) return version.显示名;
  if (isText(group.内容?.显示名)) return group.内容.显示名;
  return isText(group.id) ? group.id : null;
}
