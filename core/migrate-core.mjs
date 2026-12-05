import {compileWorldbook} from './catalog.mjs';
import {formatYamlText} from './format-text.mjs';
import {
  basicInfoSchemas, deepEqual, hasGroupBasicInfo, isListFieldSchema,
  resolveEffectiveBasicInfo, resolveEffectiveInitialAbility,
} from './profiles.mjs';
import {stringifyYaml} from './yaml.mjs';
import {codepointCompare, has, isMap, isText, list, pairs} from './utils.mjs';

const utf8Encoder = new TextEncoder();
let suffixCounter = 0;

function defaultRandomSuffix() {
  suffixCounter = (suffixCounter + 1) >>> 0;
  const rand = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${Date.now().toString(36)}-${suffixCounter.toString(36)}-${rand}`;
}

function baseNameOf(file, path) {
  if (typeof path.basename === 'function') return path.basename(file);
  const trimmed = String(file).replace(/[\\/]+$/u, '');
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

function canonicalKey(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalKey).join(',')}]`;
  const keys = Object.keys(value).sort(codepointCompare);
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalKey(value[key])}`).join(',')}}`;
}

function pickMode(entries) {
  const buckets = new Map();
  for (const {value, priority} of entries) {
    const key = canonicalKey(value);
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.minPriority = Math.min(existing.minPriority, priority);
    } else {
      buckets.set(key, {value, count: 1, minPriority: priority});
    }
  }
  let best = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count
      || (bucket.count === best.count && bucket.minPriority < best.minPriority)) {
      best = bucket;
    }
  }
  return best;
}

export function orderProfilesForTieBreak(group) {
  const registrations = list(group.内容?.档案).filter(isMap);
  const regIndex = new Map(registrations.map((item, index) => [item.档案ID, index]));
  const defaultVersion = isText(group.内容?.默认版本) ? group.内容.默认版本 : group.id;
  const defaultReg = registrations.find(item => item.默认 === true
    && (!Array.isArray(item.适用版本) || item.适用版本.includes(defaultVersion)))
    ?? registrations.find(item => item.默认 === true)
    ?? null;
  const defaultID = defaultReg?.档案ID ?? null;
  return [...list(group.档案)].sort((left, right) => {
    if (left.id === defaultID && right.id !== defaultID) return -1;
    if (right.id === defaultID && left.id !== defaultID) return 1;
    const li = regIndex.has(left.id) ? regIndex.get(left.id) : Number.MAX_SAFE_INTEGER;
    const ri = regIndex.has(right.id) ? regIndex.get(right.id) : Number.MAX_SAFE_INTEGER;
    return (li - ri) || codepointCompare(left.id, right.id);
  });
}

export function hoistSkillSupplements(orderedProfiles) {
  const lists = orderedProfiles.map(profile => list(profile.基本信息?.能力特征?.技能补充));
  const nonEmptyIndexes = lists.map((items, index) => (items.length > 0 ? index : -1)).filter(index => index >= 0);
  if (nonEmptyIndexes.length < 2) {
    const deltas = orderedProfiles.map((profile, index) => (lists[index].length > 0 ? structuredClone(lists[index]) : undefined));
    return {groupSupplements: [], deltaSupplements: deltas};
  }
  const firstItems = lists[nonEmptyIndexes[0]];
  const prefix = [];
  for (let pos = 0; pos < firstItems.length; pos++) {
    const sid = firstItems[pos]?.技能ID;
    if (!isText(sid)) break;
    if (!nonEmptyIndexes.every(index => lists[index][pos]?.技能ID === sid)) break;
    const mode = pickMode(nonEmptyIndexes.map(index => ({value: lists[index][pos], priority: index})));
    prefix.push({sid, value: mode.value, count: mode.count});
  }
  while (prefix.length > 0 && prefix.at(-1).count < 2) prefix.pop();
  if (!prefix.length) {
    const deltas = orderedProfiles.map((profile, index) => (lists[index].length > 0 ? structuredClone(lists[index]) : undefined));
    return {groupSupplements: [], deltaSupplements: deltas};
  }
  const groupSupplements = prefix.map(item => structuredClone(item.value));
  const hoistedById = new Map(prefix.map(item => [item.sid, item.value]));
  const deltaSupplements = orderedProfiles.map((profile, index) => {
    const items = lists[index];
    if (items.length === 0) return [];
    const remaining = [];
    for (const item of items) {
      if (isMap(item) && isText(item.技能ID) && hoistedById.has(item.技能ID) && deepEqual(hoistedById.get(item.技能ID), item)) {
        continue;
      }
      remaining.push(structuredClone(item));
    }
    return remaining.length > 0 ? remaining : undefined;
  });
  return {groupSupplements, deltaSupplements};
}

export function hoistLayer(orderedProfiles, maps, schemas, path = []) {
  const groupObj = {};
  const deltaObjs = orderedProfiles.map(() => ({}));
  const presentKeys = new Set();
  for (const map of maps) for (const key of Object.keys(map)) presentKeys.add(key);
  const orderedKeys = [
    ...Object.keys(schemas ?? {}).filter(key => presentKeys.has(key)),
    ...[...presentKeys].filter(key => !has(schemas, key)).sort(codepointCompare),
  ];

  for (const key of orderedKeys) {
    const schema = has(schemas, key) ? schemas[key] : null;
    if (path.length === 0 && key === '能力特征') {
      const groupTraits = {};
      const deltaTraits = orderedProfiles.map(() => ({}));
      const featValues = maps.map((map, index) => ({
        hasKey: isMap(map.能力特征) && has(map.能力特征, '特征'),
        value: isMap(map.能力特征) ? map.能力特征.特征 : undefined,
        priority: index,
      }));
      const presentFeats = featValues.filter(entry => entry.hasKey);
      const featMode = presentFeats.length ? pickMode(presentFeats) : null;
      const baseFeat = featMode && featMode.count >= 2 ? structuredClone(featMode.value) : [];
      groupTraits.特征 = baseFeat;
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (!featValues[index].hasKey) continue;
        if (!deepEqual(featValues[index].value, baseFeat)) {
          deltaTraits[index].特征 = structuredClone(featValues[index].value);
        }
      }
      const {groupSupplements, deltaSupplements} = hoistSkillSupplements(orderedProfiles);
      groupTraits.技能补充 = groupSupplements;
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (deltaSupplements[index] !== undefined) {
          deltaTraits[index].技能补充 = deltaSupplements[index];
        }
      }
      groupObj.能力特征 = groupTraits;
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (Object.keys(deltaTraits[index]).length > 0) deltaObjs[index].能力特征 = deltaTraits[index];
      }
      continue;
    }

    if (isMap(schema?.子字段)) {
      const allMaps = maps.every(map => !has(map, key) || isMap(map[key]));
      if (allMaps) {
        const subMaps = maps.map(map => (isMap(map[key]) ? map[key] : {}));
        const {groupObj: subGroup, deltaObjs: subDeltas} = hoistLayer(orderedProfiles, subMaps, schema.子字段, [...path, key]);
        if (Object.keys(subGroup).length > 0) {
          groupObj[key] = subGroup;
          for (let index = 0; index < orderedProfiles.length; index++) {
            if (Object.keys(subDeltas[index]).length > 0) deltaObjs[index][key] = subDeltas[index];
          }
        } else {
          for (let index = 0; index < orderedProfiles.length; index++) {
            if (has(maps[index], key)) deltaObjs[index][key] = structuredClone(maps[index][key]);
          }
        }
        continue;
      }
    }

    if (isListFieldSchema(schema)) {
      const present = [];
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (has(maps[index], key)) present.push({value: maps[index][key], priority: index});
      }
      const mode = present.length ? pickMode(present) : null;
      if (mode && mode.count >= 2) {
        groupObj[key] = structuredClone(mode.value);
        for (let index = 0; index < orderedProfiles.length; index++) {
          if (!has(maps[index], key)) {
            deltaObjs[index][key] = [];
          } else if (!deepEqual(maps[index][key], mode.value)) {
            deltaObjs[index][key] = structuredClone(maps[index][key]);
          }
        }
      } else {
        for (let index = 0; index < orderedProfiles.length; index++) {
          if (has(maps[index], key)) deltaObjs[index][key] = structuredClone(maps[index][key]);
        }
      }
      continue;
    }

    // 标量及标量类追加字段：仅当全部分期均含该键时上提，确保 100% 无损等价
    const allHaveKey = maps.every(map => has(map, key));
    if (allHaveKey) {
      const mode = pickMode(maps.map((map, index) => ({value: map[key], priority: index})));
      groupObj[key] = structuredClone(mode.value);
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (!deepEqual(maps[index][key], mode.value)) {
          deltaObjs[index][key] = structuredClone(maps[index][key]);
        }
      }
    } else {
      for (let index = 0; index < orderedProfiles.length; index++) {
        if (has(maps[index], key)) deltaObjs[index][key] = structuredClone(maps[index][key]);
      }
    }
  }

  return {groupObj, deltaObjs};
}

export function deduplicateInitialAbility(group, decl) {
  if (!isMap(group.内容) || !Array.isArray(group.内容.档案)) {
    return {changed: false, nextContent: group.内容, deduplicatedProfiles: []};
  }
  const nextContent = structuredClone(group.内容);
  const dimensions = decl?.ability?.维度 ?? {};
  const deduplicatedProfiles = [];
  let changed = false;

  for (const item of nextContent.档案) {
    if (!isMap(item) || !isText(item.前置档案) || !isMap(item.初始能力)) continue;
    const parentAbility = resolveEffectiveInitialAbility(group, item.前置档案, decl);
    if (!isMap(parentAbility) || !Object.keys(parentAbility).length) continue;
    const nextAbility = {};
    let itemChanged = false;
    for (const [dimName, initial] of pairs(item.初始能力)) {
      if (!has(parentAbility, dimName)) {
        nextAbility[dimName] = initial;
        continue;
      }
      const parentVal = parentAbility[dimName];
      const dimType = dimensions[dimName]?.类型;
      if ((dimType === '等级映射' || (!dimType && isMap(initial))) && isMap(initial) && isMap(parentVal)) {
        const kept = {};
        for (const [key, rank] of pairs(initial)) {
          if (has(parentVal, key) && deepEqual(parentVal[key], rank)) {
            itemChanged = true;
          } else {
            kept[key] = rank;
          }
        }
        if (Object.keys(kept).length > 0) nextAbility[dimName] = kept;
        else itemChanged = true;
      } else if (deepEqual(parentVal, initial)) {
        itemChanged = true;
      } else {
        nextAbility[dimName] = initial;
      }
    }
    if (itemChanged) {
      changed = true;
      deduplicatedProfiles.push(item.档案ID);
      if (Object.keys(nextAbility).length > 0) item.初始能力 = nextAbility;
      else delete item.初始能力;
    }
  }

  return {changed, nextContent, deduplicatedProfiles};
}

async function atomicWrite(file, text, {fs, path, randomSuffix}) {
  if (typeof fs.open !== 'function' || typeof fs.rename !== 'function') {
    await fs.writeFile(file, text, 'utf8');
    return;
  }
  let mode = 0o644;
  try { mode = (await fs.stat(file)).mode & 0o7777; } catch {}
  const suffix = typeof randomSuffix === 'function' ? randomSuffix() : defaultRandomSuffix();
  const temporary = path.join(path.dirname(file), `.${baseNameOf(file, path)}.ygg-migrate-${suffix}.tmp`);
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', mode);
    try {
      await handle.writeFile(utf8Encoder.encode(text));
      if (typeof handle.sync === 'function') await handle.sync();
    } finally {
      await handle.close();
    }
    if (typeof fs.chmod === 'function') await fs.chmod(temporary, mode);
    await fs.rename(temporary, file);
  } catch (error) {
    try { await fs.unlink(temporary); } catch {}
    throw error;
  }
}

function formatAsYaml(value, kindName) {
  return formatYamlText(stringifyYaml(value), {kind: {种类: kindName}}).text;
}

export async function migrateWorldbookProfilesCore(root, options = {}) {
  const {fs, path, randomSuffix} = options;
  if (!fs || !path) throw new Error('migrateWorldbookProfilesCore 需要提供 fs 与 path');
  const write = options.write === true;
  const multiOnly = options.multiOnly === true;

  if (typeof fs.lstat === 'function') {
    let stat;
    try { stat = await fs.lstat(root); }
    catch { throw new Error(`无法读取世界书目录：${root}`); }
    if ((typeof stat.isSymbolicLink === 'function' && stat.isSymbolicLink()) || !stat.isDirectory()) {
      throw new Error('世界书目录须为普通目录，不跟随符号链接');
    }
  }

  const {catalog, decl, issues} = await compileWorldbook(root, {fs, path});
  const fatal = list(issues).filter(item => item.级别 === '错误'
    && ['目录.读取失败', '目录.YAML错误'].includes(item.规则));
  if (fatal.length) {
    throw new Error(`世界书存在读取或 YAML 错误，已中止迁移：${fatal.map(item => `${item.文件}：${item.说明}`).join('；')}`);
  }

  const schemas = basicInfoSchemas(decl);
  const groups = [...list(catalog.groups)].sort((left, right) => codepointCompare(left.id, right.id));
  const plannedWrites = [];
  const plannedDeletes = [];
  const groupReports = [];
  const changes = [];

  for (const group of groups) {
    const profileCount = list(group.档案).length;
    if (profileCount === 0) {
      groupReports.push({
        角色组ID: group.id, 状态: '跳过', 原因: '无档案', 档案数: 0,
        新增文件: [], 改写文件: [], 删除文件: [], 初始能力去重分期: [],
      });
      continue;
    }
    if (multiOnly && profileCount < 2) {
      groupReports.push({
        角色组ID: group.id, 状态: '跳过', 原因: '单档案（已启用 --multi-only）', 档案数: profileCount,
        新增文件: [], 改写文件: [], 删除文件: [], 初始能力去重分期: [],
      });
      continue;
    }

    const alreadyLayered = hasGroupBasicInfo(group);
    let nextGroupBasic = group.基本信息;
    let nextGroupBasicFile = group.基本信息文件;
    let nextProfileBasics = new Map(group.档案.map(profile => [profile.id, profile.基本信息]));
    const addedFiles = [];
    const updatedFiles = [];
    const deletedFiles = [];

    if (!alreadyLayered) {
      const missingBasic = group.档案.find(profile => !isMap(profile.基本信息));
      if (missingBasic) {
        throw new Error(`角色组“${group.id}”分期“${missingBasic.id}”缺少有效的基本信息映射，已中止迁移`);
      }
      const groupBasicRel = `角色/${group.id}/基本信息.txt`;
      nextGroupBasicFile = groupBasicRel;
      if (profileCount === 1) {
        const only = group.档案[0];
        nextGroupBasic = structuredClone(only.基本信息);
        nextProfileBasics.set(only.id, null);
        addedFiles.push(groupBasicRel);
        deletedFiles.push(`${only.目录}/基本信息.txt`);
        plannedWrites.push({relative: groupBasicRel, text: formatAsYaml(nextGroupBasic, '基本信息'), op: '新增'});
        plannedDeletes.push({relative: `${only.目录}/基本信息.txt`});
      } else {
        const ordered = orderProfilesForTieBreak(group);
        const {groupObj, deltaObjs} = hoistLayer(ordered, ordered.map(profile => profile.基本信息), schemas);
        if (!has(groupObj, '能力特征')) {
          groupObj.能力特征 = {特征: [], 技能补充: []};
        }
        nextGroupBasic = groupObj;
        addedFiles.push(groupBasicRel);
        plannedWrites.push({relative: groupBasicRel, text: formatAsYaml(nextGroupBasic, '基本信息'), op: '新增'});
        for (let index = 0; index < ordered.length; index++) {
          const profile = ordered[index];
          const delta = deltaObjs[index];
          const profileBasicRel = `${profile.目录}/基本信息.txt`;
          if (Object.keys(delta).length === 0) {
            nextProfileBasics.set(profile.id, null);
            deletedFiles.push(profileBasicRel);
            plannedDeletes.push({relative: profileBasicRel});
          } else {
            nextProfileBasics.set(profile.id, delta);
            updatedFiles.push(profileBasicRel);
            plannedWrites.push({relative: profileBasicRel, text: formatAsYaml(delta, '基本信息'), op: '改写'});
          }
        }
      }
    }

    const {changed: abilityChanged, nextContent, deduplicatedProfiles} = deduplicateInitialAbility(group, decl);
    if (abilityChanged) {
      updatedFiles.push(group.文件);
      plannedWrites.push({relative: group.文件, text: formatAsYaml(nextContent, '角色组'), op: '改写'});
    }

    const hasAnyChange = addedFiles.length > 0 || updatedFiles.length > 0 || deletedFiles.length > 0;
    if (!hasAnyChange) {
      groupReports.push({
        角色组ID: group.id,
        状态: '跳过',
        原因: alreadyLayered ? '已存在组级基本信息且无需变更' : '无需变更',
        档案数: profileCount,
        新增文件: [],
        改写文件: [],
        删除文件: [],
        初始能力去重分期: [],
      });
      continue;
    }

    // 强制等价性防线：写入前在内存中逐分期校验基本信息与初始能力 100% 深度等价
    const plannedGroup = {
      ...group,
      内容: abilityChanged ? nextContent : group.内容,
      基本信息: nextGroupBasic,
      基本信息文件: nextGroupBasicFile,
      档案: group.档案.map(profile => ({
        ...profile,
        基本信息: nextProfileBasics.get(profile.id) ?? null,
      })),
    };
    for (const profile of group.档案) {
      const beforeBasic = resolveEffectiveBasicInfo(group, profile.id, decl);
      const afterBasic = resolveEffectiveBasicInfo(plannedGroup, profile.id, decl);
      if (!deepEqual(beforeBasic, afterBasic)) {
        throw new Error(`迁移等价性校验失败（基本信息）：角色组“${group.id}”分期“${profile.id}”合并结果与迁移前不一致，已中止（0 文件写入）`);
      }
      const beforeAbility = resolveEffectiveInitialAbility(group, profile.id, decl);
      const afterAbility = resolveEffectiveInitialAbility(plannedGroup, profile.id, decl);
      if (!deepEqual(beforeAbility, afterAbility)) {
        throw new Error(`迁移等价性校验失败（初始能力）：角色组“${group.id}”分期“${profile.id}”继承结果与迁移前不一致，已中止（0 文件写入）`);
      }
    }

    addedFiles.sort(codepointCompare);
    updatedFiles.sort(codepointCompare);
    deletedFiles.sort(codepointCompare);
    deduplicatedProfiles.sort(codepointCompare);
    for (const file of addedFiles) changes.push({操作: '新增', 文件: file});
    for (const file of updatedFiles) changes.push({操作: '改写', 文件: file});
    for (const file of deletedFiles) changes.push({操作: '删除', 文件: file});

    groupReports.push({
      角色组ID: group.id,
      状态: write ? '已迁移' : '待迁移',
      原因: alreadyLayered ? '仅初始能力去重' : (abilityChanged ? '基本信息上提 + 初始能力去重' : '基本信息上提'),
      档案数: profileCount,
      新增文件: addedFiles,
      改写文件: updatedFiles,
      删除文件: deletedFiles,
      初始能力去重分期: deduplicatedProfiles,
    });
  }

  let writtenCount = 0;
  let deletedCount = 0;
  if (write) {
    for (const item of plannedWrites) {
      await atomicWrite(path.join(root, ...item.relative.split('/')), item.text, {fs, path, randomSuffix});
      writtenCount += 1;
    }
    for (const item of plannedDeletes) {
      await fs.unlink(path.join(root, ...item.relative.split('/')));
      deletedCount += 1;
    }
  }

  changes.sort((left, right) => codepointCompare(left.文件, right.文件) || codepointCompare(left.操作, right.操作));
  const migratedGroups = groupReports.filter(item => item.状态 !== '跳过').length;
  const skippedGroups = groupReports.length - migratedGroups;
  const addedGroupFiles = plannedWrites.filter(item => item.op === '新增').length;
  const updatedDeltaFiles = plannedWrites.filter(item => item.op === '改写' && item.relative.endsWith('/基本信息.txt')).length;
  const updatedGroupYamls = plannedWrites.filter(item => item.op === '改写' && item.relative.endsWith('/角色组.yaml')).length;

  return {
    项目: {
      目录: root,
      模式: write ? '写入' : '预演',
      仅多分期: multiOnly,
      总角色组: groupReports.length,
      迁移角色组: migratedGroups,
      跳过角色组: skippedGroups,
      新增组级文件: addedGroupFiles,
      改写增量文件: updatedDeltaFiles,
      删除冗余文件: plannedDeletes.length,
      去重角色组配置: updatedGroupYamls,
      已写入: writtenCount,
      已删除: deletedCount,
    },
    角色组: groupReports,
    变更: changes,
  };
}
