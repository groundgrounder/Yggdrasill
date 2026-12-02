import {PROFILE_FIELDS} from '../../core/contract.mjs';
import {checkField, referenceExists} from '../../core/fields.mjs';
import {
  basicInfoSchemas, deepEqual, hasGroupBasicInfo, isListFieldSchema, resolveEffectiveBasicInfo,
} from '../../core/profiles.mjs';
import {has, isMap, isText, pairs, issue} from '../../core/utils.mjs';
import {visibleStrings} from './text.mjs';

const AGE_PATTERN = /[\p{Decimal_Number}零〇一二两三四五六七八九十百千万亿]+岁/u;

export function checkProfiles(catalog, decl) {
  const issues = [], add = (rule, file, message) => issues.push(issue(rule, '错误', file, message));
  const basicSchemas = basicInfoSchemas(decl);
  const impressionAdditions = Object.fromEntries(
    pairs(decl.textRules?.档案追加字段?.角色印象).filter(([name]) => !has(PROFILE_FIELDS.角色印象, name)),
  );
  const impressionSchemas = {...PROFILE_FIELDS.角色印象, ...impressionAdditions};

  for (const group of catalog.groups) {
    const layered = hasGroupBasicInfo(group);
    if (!layered) {
      if (group.档案.length >= 2) {
        issues.push(issue('档案.可上提基本信息', '提示', group.文件,
          '角色组含多份时期档案，建议将公共基本信息上提至角色组级 基本信息.txt'));
      }
      for (const profile of group.档案) {
        const expected = ['基本信息', '角色印象'].map(kind => `${profile.目录}/${kind}.txt`);
        const actual = catalog.files.filter(record => record.文件.startsWith(`${profile.目录}/`)).map(record => record.文件);
        if (expected.some(file => !actual.includes(file)) || actual.some(file => !expected.includes(file))
          || catalog.directories.some(directory => directory.startsWith(`${profile.目录}/`))) {
          add('档案.缺文件', profile.目录, '每份档案必须且只能有基本信息.txt与角色印象.txt');
        }
        if (actual.includes(`${profile.目录}/基本信息.txt`)) {
          checkBasicDocument(profile.基本信息, `${profile.目录}/基本信息.txt`, basicSchemas,
            {catalog, decl, isDelta: false, isPartial: false}, issues, add);
        }
        if (actual.includes(`${profile.目录}/角色印象.txt`)) {
          checkImpressionDocument(profile.角色印象, `${profile.目录}/角色印象.txt`, impressionSchemas,
            {catalog, decl}, issues, add);
        }
      }
      continue;
    }

    // 新两层模式：组级 基本信息.txt + 分期可选增量 基本信息.txt
    checkBasicDocument(group.基本信息, group.基本信息文件, basicSchemas,
      {catalog, decl, isDelta: false, isPartial: true}, issues, add);

    for (const profile of group.档案) {
      const basicFile = `${profile.目录}/基本信息.txt`;
      const impressionFile = `${profile.目录}/角色印象.txt`;
      const allowedFiles = [basicFile, impressionFile];
      const actual = catalog.files.filter(record => record.文件.startsWith(`${profile.目录}/`)).map(record => record.文件);
      if (!actual.includes(impressionFile) || actual.some(file => !allowedFiles.includes(file))
        || catalog.directories.some(directory => directory.startsWith(`${profile.目录}/`))) {
        add('档案.缺文件', profile.目录, '每份档案必须有角色印象.txt，基本信息.txt 可选，且不能含其他文件或子目录');
      }
      if (actual.includes(basicFile)) {
        checkBasicDocument(profile.基本信息, basicFile, basicSchemas,
          {catalog, decl, isDelta: true, isPartial: true}, issues, add);
        if (isMap(group.基本信息) && isMap(profile.基本信息)) {
          checkDuplicateBaseline(group.基本信息, profile.基本信息, basicSchemas, basicFile, issues);
        }
      }
      if (actual.includes(impressionFile)) {
        checkImpressionDocument(profile.角色印象, impressionFile, impressionSchemas,
          {catalog, decl}, issues, add);
      }
      // 合并态校验：确保最终合并出的有效基本信息必填齐全且合法
      if (isMap(group.基本信息)) {
        const merged = resolveEffectiveBasicInfo(group, profile.id, decl);
        const targetFile = actual.includes(basicFile) ? basicFile : profile.目录;
        checkMergedBasic(merged, basicSchemas, targetFile, add);
      }
    }
  }
  return issues;
}

function checkBasicDocument(value, file, schemas, {catalog, decl, isDelta, isPartial}, issues, add) {
  if (!isMap(value)) { add('档案.形态', file, '档案正文须为映射'); return; }
  if (visibleStrings(value, {子字段: schemas}).some(text => AGE_PATTERN.test(text))) {
    issues.push(issue('档案.年龄', '提示', file, '档案不写年龄，当前年龄由出生年与当前时间计算'));
  }
  for (const key of Object.keys(value)) if (!has(schemas, key)) add('档案.未知字段', file, `未知字段“${key}”`);
  for (const [name, schema] of pairs(schemas)) {
    if (!has(value, name)) {
      if (!isPartial && schema?.必填) add('档案.缺必填', file, `缺少必填字段“${name}”`);
      continue;
    }
    if (name === '能力特征') checkTraits(value[name], file, catalog, decl, issues, add, {isPartial});
    else checkBasicField(value[name], schema, {file, decl, catalog, label: name, isDelta, isPartial}, issues, add);
  }
}

function checkImpressionDocument(value, file, schemas, {catalog, decl}, issues, add) {
  if (!isMap(value)) { add('档案.形态', file, '档案正文须为映射'); return; }
  if (visibleStrings(value, {子字段: schemas}).some(text => AGE_PATTERN.test(text))) {
    issues.push(issue('档案.年龄', '提示', file, '档案不写年龄，当前年龄由出生年与当前时间计算'));
  }
  for (const key of Object.keys(value)) if (!has(schemas, key)) add('档案.未知字段', file, `未知字段“${key}”`);
  for (const [name, schema] of pairs(schemas)) {
    if (!has(value, name)) { if (schema?.必填) add('档案.缺必填', file, `缺少必填字段“${name}”`); continue; }
    issues.push(...checkField(value[name], schema, {file, decl, catalog, label: name, scope: '档案'}));
  }
}

function checkBasicField(value, schema, {file, decl, catalog, label, isDelta, isPartial}, issues, add) {
  if (isDelta && isListFieldSchema(schema) && Array.isArray(value) && value.length === 0) return;
  if (isMap(schema?.子字段)) {
    if (!isMap(value) || !Object.keys(value).length) {
      add('档案.形态', file, `${label}：须为非空映射`);
      return;
    }
    for (const key of Object.keys(value)) {
      if (!has(schema.子字段, key)) add('档案.形态', file, `${label}：含未知子键“${key}”`);
      else checkBasicField(value[key], schema.子字段[key], {file, decl, catalog, label: `${label}.${key}`, isDelta, isPartial}, issues, add);
    }
    if (!isPartial) {
      for (const [key, childSchema] of pairs(schema.子字段)) {
        if (childSchema?.必填 && !has(value, key)) add('档案.缺必填', file, `${label}：缺少子字段“${key}”`);
      }
    }
    return;
  }
  issues.push(...checkField(value, schema, {file, decl, catalog, label, scope: '档案'}));
}

function checkMergedBasic(merged, schemas, targetFile, add) {
  if (!isMap(merged)) return;
  for (const [name, schema] of pairs(schemas)) {
    if (!has(merged, name)) {
      if (schema?.必填) add('档案.缺必填', targetFile, `缺少必填字段“${name}”`);
      continue;
    }
    if (name === '能力特征') {
      if (isMap(merged.能力特征)) {
        for (const key of ['特征', '技能补充']) {
          if (!has(merged.能力特征, key)) add('档案.缺必填', targetFile, `能力特征必须写“${key}”，可以为空列表`);
        }
      }
      continue;
    }
    if (isMap(schema?.子字段) && isMap(merged[name])) {
      if (schema.必填 && !Object.keys(merged[name]).length) add('档案.形态', targetFile, `${name}：须为非空映射`);
      for (const [subKey, subSchema] of pairs(schema.子字段)) {
        if (subSchema?.必填 && !has(merged[name], subKey)) add('档案.缺必填', targetFile, `${name}：缺少子字段“${subKey}”`);
      }
    }
  }
}

function checkDuplicateBaseline(base, delta, schemas, file, issues, prefix = '') {
  for (const [key, deltaVal] of pairs(delta)) {
    if (!has(schemas, key) || !has(base, key)) continue;
    const schema = schemas[key];
    const baseVal = base[key];
    const label = prefix ? `${prefix}.${key}` : key;
    if (!prefix && key === '能力特征') {
      if (!isMap(baseVal) || !isMap(deltaVal)) continue;
      if (has(deltaVal, '特征') && has(baseVal, '特征') && deepEqual(baseVal.特征, deltaVal.特征)) {
        issues.push(issue('档案.重复基线字段', '提示', file, '分期增量字段“能力特征.特征”与组级基本信息一致，可省略去重'));
      }
      if (has(deltaVal, '技能补充') && Array.isArray(deltaVal.技能补充) && Array.isArray(baseVal.技能补充)) {
        if (deltaVal.技能补充.length === 0 && baseVal.技能补充.length === 0) {
          issues.push(issue('档案.重复基线字段', '提示', file, '分期增量字段“能力特征.技能补充”与组级基本信息一致，可省略去重'));
        } else {
          const baseById = new Map(baseVal.技能补充.filter(item => isMap(item) && isText(item.技能ID)).map(item => [item.技能ID, item]));
          for (const item of deltaVal.技能补充) {
            if (!isMap(item) || !isText(item.技能ID)) continue;
            const baseline = baseById.get(item.技能ID);
            if (baseline && deepEqual(baseline, item)) {
              issues.push(issue('档案.重复基线字段', '提示', file, `分期增量技能补充“${item.技能ID}”与组级基本信息一致，可省略去重`));
            }
          }
        }
      }
      continue;
    }
    if (isMap(schema?.子字段)) {
      if (isMap(baseVal) && isMap(deltaVal)) {
        checkDuplicateBaseline(baseVal, deltaVal, schema.子字段, file, issues, label);
      }
      continue;
    }
    if (deepEqual(baseVal, deltaVal)) {
      issues.push(issue('档案.重复基线字段', '提示', file, `分期增量字段“${label}”与组级基本信息一致，可省略去重`));
    }
  }
}

function checkTraits(value, file, catalog, decl, issues, add, {isPartial = false} = {}) {
  if (!isMap(value)) { add('档案.形态', file, '能力特征须为子字段映射'); return; }
  if (isPartial && !Object.keys(value).length) { add('档案.形态', file, '能力特征须为非空子字段映射'); return; }
  for (const key of Object.keys(value)) if (!['特征', '技能补充'].includes(key)) add('档案.形态', file, `能力特征含未知子键“${key}”`);
  if (!isPartial) {
    for (const key of ['特征', '技能补充']) if (!has(value, key)) add('档案.缺必填', file, `能力特征必须写“${key}”，可以为空列表`);
  }
  if (has(value, '特征')) issues.push(...checkField(value.特征, {形态: '文本列表'}, {file, decl, catalog, scope: '档案', label: '能力特征.特征', allowEmpty: true}));
  if (!has(value, '技能补充')) return;
  if (!Array.isArray(value.技能补充)) { add('档案.技能补充', file, '技能补充须为列表'); return; }
  const seen = new Set();
  for (const item of value.技能补充) {
    if (!isMap(item)) { add('档案.技能补充', file, '技能补充项须为映射'); continue; }
    if (Object.keys(item).some(key => !['技能ID', '个体表现', '个体限制'].includes(key))) add('档案.技能补充', file, '技能补充含未知子键');
    if (!referenceExists(item.技能ID, '技能', catalog) || seen.has(item.技能ID)) add('档案.技能补充', file, '技能ID未登记或重复');
    seen.add(item.技能ID);
    if (!has(item, '个体表现') && !has(item, '个体限制')) add('档案.技能补充', file, '个体表现与个体限制至少写一项');
    for (const key of ['个体表现', '个体限制']) if (has(item, key)) {
      if (!Array.isArray(item[key]) || !item[key].length) add('档案.技能补充', file, `${key}须为非空文本列表`);
      issues.push(...checkField(item[key], {形态: '文本列表'}, {file, decl, catalog, scope: '档案', label: `能力特征.技能补充.${key}`}));
    }
  }
}
