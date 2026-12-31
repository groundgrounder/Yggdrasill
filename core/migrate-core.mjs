import {compileWorldbook} from './catalog.mjs';
import {DECLARATION_FILES, TEXT_CONTAINERS} from './contract.mjs';
import {formatYamlText} from './format-text.mjs';
import {
  basicInfoSchemas, deepEqual, hasGroupBasicInfo, isListFieldSchema,
  resolveEffectiveBasicInfo, resolveEffectiveInitialAbility,
} from './profiles.mjs';
import {
  BUILTIN_LIBRARY_EN_TO_ZH,
  DECLARATION_FILE_EN_TO_ZH,
  denormalizeCardToEnglish,
  denormalizeGuidelinesConfigToEnglish,
  denormalizeGuidelinesMetaToEnglish,
  denormalizeNovelBookToEnglish,
  denormalizeNovelBranchMetaToEnglish,
  denormalizeNovelFrontmatterToEnglish,
  denormalizeNovelVolumeMetaToEnglish,
  denormalizeSettingsToEnglish,
  denormalizeSourceRecordToEnglish,
  denormalizeThemeToEnglish,
  denormalizeWorldbookPathToEnglish,
  denormalizeWorldbookRecordToEnglish,
  detectProjectSlotConflicts,
  detectSlotConflictsInMap,
  FIXED_ROOT_EN_TO_ZH,
  GUIDELINES_SUBDIR_EN_TO_ZH,
  GUIDELINES_SUBDIR_ZH_TO_EN,
  HISTORY_SUBDIR_EN_TO_ZH,
  normalizeWorldbookPath,
  NOVEL_FILE_ZH_TO_EN,
  NOVEL_SUBDIR_EN_TO_ZH,
  NOVEL_SUBDIR_ZH_TO_EN,
  PROJECT_PATH_EN_TO_ZH,
  resolveNamedSlot,
  resolveProjectSlot,
  TEXT_CONTAINER_EN_TO_ZH,
} from './schema-i18n.mjs';
import {parseYaml, stringifyYaml} from './yaml.mjs';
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
  const rootEntries = await fs.readdir(root).catch(() => []);
  const isEnWorldbook = rootEntries.includes('characters');
  const formatProfileYaml = (value, kindName, internalParts, diskTop) => {
    const outValue = isEnWorldbook
      ? denormalizeWorldbookRecordToEnglish(kindName === '角色组' ? '角色组文件' : '档案文件', internalParts, diskTop, value)
      : value;
    return formatAsYaml(outValue, kindName);
  };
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
      const groupBasicInternal = `角色/${group.id}/基本信息.txt`;
      const groupBasicRel = isEnWorldbook ? `characters/${group.id}/basic-info.txt` : groupBasicInternal;
      nextGroupBasicFile = groupBasicInternal;
      if (profileCount === 1) {
        const only = group.档案[0];
        const profileBasicInternal = `${only.目录}/基本信息.txt`;
        const profileBasicRel = isEnWorldbook
          ? `characters/${group.id}/profiles/${only.id}/basic-info.txt`
          : profileBasicInternal;
        nextGroupBasic = structuredClone(only.基本信息);
        nextProfileBasics.set(only.id, null);
        addedFiles.push(groupBasicRel);
        deletedFiles.push(profileBasicRel);
        plannedWrites.push({
          relative: groupBasicRel,
          text: formatProfileYaml(nextGroupBasic, '基本信息', groupBasicInternal.split('/'), 'characters'),
          op: '新增',
        });
        plannedDeletes.push({relative: profileBasicRel});
      } else {
        const ordered = orderProfilesForTieBreak(group);
        const {groupObj, deltaObjs} = hoistLayer(ordered, ordered.map(profile => profile.基本信息), schemas);
        if (!has(groupObj, '能力特征')) {
          groupObj.能力特征 = {特征: [], 技能补充: []};
        }
        nextGroupBasic = groupObj;
        addedFiles.push(groupBasicRel);
        plannedWrites.push({
          relative: groupBasicRel,
          text: formatProfileYaml(nextGroupBasic, '基本信息', groupBasicInternal.split('/'), 'characters'),
          op: '新增',
        });
        for (let index = 0; index < ordered.length; index++) {
          const profile = ordered[index];
          const delta = deltaObjs[index];
          const profileBasicInternal = `${profile.目录}/基本信息.txt`;
          const profileBasicRel = isEnWorldbook
            ? `characters/${group.id}/profiles/${profile.id}/basic-info.txt`
            : profileBasicInternal;
          if (Object.keys(delta).length === 0) {
            nextProfileBasics.set(profile.id, null);
            deletedFiles.push(profileBasicRel);
            plannedDeletes.push({relative: profileBasicRel});
          } else {
            nextProfileBasics.set(profile.id, delta);
            updatedFiles.push(profileBasicRel);
            plannedWrites.push({
              relative: profileBasicRel,
              text: formatProfileYaml(delta, '基本信息', profileBasicInternal.split('/'), 'characters'),
              op: '改写',
            });
          }
        }
      }
    }

    const {changed: abilityChanged, nextContent, deduplicatedProfiles} = deduplicateInitialAbility(group, decl);
    if (abilityChanged) {
      const groupFileRel = isEnWorldbook ? `characters/${group.id}/group.yaml` : group.文件;
      updatedFiles.push(groupFileRel);
      plannedWrites.push({
        relative: groupFileRel,
        text: formatProfileYaml(nextContent, '角色组', group.文件.split('/'), 'characters'),
        op: '改写',
      });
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
  const updatedDeltaFiles = plannedWrites.filter(
    item => item.op === '改写' && (item.relative.endsWith('/基本信息.txt') || item.relative.endsWith('/basic-info.txt')),
  ).length;
  const updatedGroupYamls = plannedWrites.filter(
    item => item.op === '改写' && (item.relative.endsWith('/角色组.yaml') || item.relative.endsWith('/group.yaml')),
  ).length;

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

// ---------------------------------------------------------------------------
// migrateProjectToEnglish: 无损迁移中文项目或世界书至权威英文磁盘协议（零 node:*）
// ---------------------------------------------------------------------------

const AUTHOR_SUBDIR_ZH_TO_EN = Object.freeze({
  出处: 'sources',
  通读: 'reading',
  暂存: 'staging',
  候选: 'candidates',
  生成: 'generated',
  归档: 'archive',
});
const AUTHOR_SUBDIR_EN_TO_ZH = Object.freeze(
  Object.fromEntries(Object.entries(AUTHOR_SUBDIR_ZH_TO_EN).map(([zh, en]) => [en, zh])),
);

const APPEARANCE_FILE_ZH_TO_EN = Object.freeze({
  '主题.yaml': 'theme.yaml',
  '样式.css': 'theme.css',
});

function splitMarkdownFrontmatter(rawText) {
  const raw = String(rawText ?? '').replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n');
  const openMatch = raw.match(/^---[ \t]*\n/u);
  if (!openMatch) return {hasFrontmatter: false, frontmatter: null, body: raw, eol: '\n'};
  const rest = raw.slice(openMatch[0].length);
  const closeMatch = rest.match(/^---[ \t]*(?:\n|$)/mu);
  if (!closeMatch) return {hasFrontmatter: false, frontmatter: null, body: raw, eol: '\n'};
  const rawFm = rest.slice(0, closeMatch.index);
  let after = rest.slice(closeMatch.index + closeMatch[0].length);
  const hasBlank = after.startsWith('\n');
  if (hasBlank) after = after.slice(1);
  if (!rawFm.trim()) return {hasFrontmatter: true, frontmatter: {}, body: after, hasBlank};
  const parsed = parseYaml(rawFm);
  if (parsed !== null && parsed !== undefined && !isMap(parsed)) {
    throw new Error('Markdown Frontmatter 根节点须为 YAML 映射');
  }
  return {hasFrontmatter: true, frontmatter: parsed ?? {}, body: after, hasBlank};
}

function joinMarkdownFrontmatter(frontmatter, body, hasBlank = true) {
  const yamlText = stringifyYaml(frontmatter, {lineWidth: 0}).trimEnd();
  if (!body) return `---\n${yamlText}\n---\n`;
  const bodyOut = body.endsWith('\n') ? body : `${body}\n`;
  return `---\n${yamlText}\n---\n${hasBlank ? '\n' : ''}${bodyOut}`;
}

function dumpEnglishYaml(obj) {
  const text = stringifyYaml(obj, {lineWidth: 0});
  return text.endsWith('\n') ? text : `${text}\n`;
}

function classifyWorldbookInternal(internalParts, diskTop) {
  const top = internalParts[0];
  const fileName = internalParts.at(-1) ?? '';
  const dot = fileName.lastIndexOf('.');
  const stem = dot >= 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot >= 0 ? fileName.slice(dot) : '';
  if (!['.yaml', '.txt'].includes(ext)) return 'raw';
  if (top === '历史') return '历史';
  if (top === '设定' && internalParts.length === 2 && DECLARATION_FILES.includes(stem) && ext === '.yaml') return '设定';
  if (top === '角色' && internalParts.length === 3 && stem === '角色组' && ext === '.yaml') return '角色组文件';
  if (top === '角色' && internalParts.length === 3 && stem === '基本信息' && ext === '.txt') return '档案文件';
  if (top === '角色' && internalParts.length === 5 && internalParts[2] === '档案' && ['基本信息', '角色印象'].includes(stem) && ext === '.txt') return '档案文件';
  if (TEXT_CONTAINERS.includes(top)) return 'raw';
  if (internalParts.length >= 2 && ext === '.txt') {
    if (top === '地点' && internalParts.length === 2 && (stem === '地点' || stem === diskTop)) return '条目库说明';
    if (top === '装备' && internalParts.length === 2 && (stem === '装备' || stem === diskTop)) return 'raw';
    if (top === '技能' && internalParts.length === 2 && (stem === '技能' || stem === diskTop)) return 'raw';
    if (internalParts.length === 2 && (stem === top || stem === diskTop)) return 'raw';
    if (internalParts.length >= 3 && stem === internalParts.at(-2)) {
      return top === '地点' ? '条目库实例' : '条目库实例';
    }
    return '条目库实例';
  }
  return 'raw';
}

function parentDirsOf(relPath) {
  const parts = relPath.split('/').filter(Boolean);
  const dirs = [];
  for (let i = 1; i < parts.length; i++) {
    dirs.push(parts.slice(0, i).join('/'));
  }
  return dirs;
}

export async function migrateProjectToEnglish(targetRoot, options = {}) {
  const {fs, path, randomSuffix} = options;
  if (!fs || !path) throw new Error('migrateProjectToEnglish 需要提供 fs 与 path');
  const write = options.write === true;
  const isoDates = options.isoDates === true;
  const cleanEnglishBanPrefix = options.cleanEnglishBanPrefix === true;

  if (typeof fs.lstat === 'function') {
    let stat;
    try { stat = await fs.lstat(targetRoot); }
    catch { throw new Error(`无法读取目标目录：${targetRoot}`); }
    if ((typeof stat.isSymbolicLink === 'function' && stat.isSymbolicLink()) || !stat.isDirectory()) {
      throw new Error('目标路径须为普通目录，不跟随符号链接');
    }
  }

  const listEntries = async dir => {
    try {
      const entries = await fs.readdir(dir, {withFileTypes: true});
      return entries.filter(e => !e.name.startsWith('.')).sort((a, b) => codepointCompare(a.name, b.name));
    } catch {
      return [];
    }
  };
  const listNames = async dir => (await listEntries(dir)).map(e => e.name);
  const isDirectory = async file => {
    if (typeof fs.stat === 'function') {
      try { return (await fs.stat(file)).isDirectory(); } catch { return false; }
    }
    try { await fs.readdir(file, {withFileTypes: true}); return true; } catch { return false; }
  };
  const walkFiles = async (baseDir, relPrefix = '') => {
    const out = [];
    for (const entry of await listEntries(baseDir)) {
      const full = path.join(baseDir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        out.push(...await walkFiles(full, rel));
      } else if (entry.isFile()) {
        out.push(rel);
      }
    }
    return out;
  };
  const walkEmptyDirs = async dir => {
    const empties = [];
    const entries = await listEntries(dir);
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const sub = path.join(dir, entry.name);
        empties.push(...await walkEmptyDirs(sub));
      }
    }
    let remaining;
    try { remaining = await fs.readdir(dir); } catch { return empties; }
    if (remaining.length === 0) empties.push(dir);
    return empties;
  };

  const targetNames = await listNames(targetRoot);
  const basename = baseNameOf(targetRoot, path);
  const settingsSlot = resolveNamedSlot(targetNames, 'settings', '设定');
  const wbChildSlot = resolveProjectSlot(targetNames, 'worldbook');
  const hasSettingsChild = settingsSlot.found !== null && await isDirectory(path.join(targetRoot, settingsSlot.found));
  const hasWbChild = wbChildSlot.found !== null && await isDirectory(path.join(targetRoot, wbChildSlot.found));
  const asWorldbook = basename === '世界书' || basename === 'worldbook' || (hasSettingsChild && !hasWbChild && !wbChildSlot.conflict);

  // 1. Pre-flight bilingual conflict checks (zero writes on any conflict)
  const conflicts = [];
  if (!asWorldbook) {
    for (const c of detectProjectSlotConflicts(targetNames)) {
      conflicts.push(`项目根：${c.en} / ${c.zh}`);
    }
  }
  const wbDir = asWorldbook ? targetRoot : path.join(targetRoot, wbChildSlot.found ?? '世界书');
  const wbExists = await isDirectory(wbDir);
  if (wbExists) {
    const wbNames = await listNames(wbDir);
    for (const c of detectSlotConflictsInMap(wbNames, FIXED_ROOT_EN_TO_ZH)) conflicts.push(`worldbook：${c.en} / ${c.zh}`);
    for (const c of detectSlotConflictsInMap(wbNames, TEXT_CONTAINER_EN_TO_ZH)) conflicts.push(`worldbook：${c.en} / ${c.zh}`);
    for (const c of detectSlotConflictsInMap(wbNames, BUILTIN_LIBRARY_EN_TO_ZH)) conflicts.push(`worldbook：${c.en} / ${c.zh}`);

    const settingsSlotInWb = resolveNamedSlot(wbNames, 'settings', '设定');
    if (settingsSlotInWb.found) {
      const sNames = await listNames(path.join(wbDir, settingsSlotInWb.found));
      for (const [en, zh] of Object.entries(DECLARATION_FILE_EN_TO_ZH)) {
        if (sNames.includes(`${en}.yaml`) && sNames.includes(`${zh}.yaml`)) {
          conflicts.push(`settings：${en}.yaml / ${zh}.yaml`);
        }
      }
    }
    const historySlotInWb = resolveNamedSlot(wbNames, 'history', '历史');
    if (historySlotInWb.found) {
      const hDir = path.join(wbDir, historySlotInWb.found);
      const hNames = await listNames(hDir);
      for (const c of detectSlotConflictsInMap(hNames, HISTORY_SUBDIR_EN_TO_ZH)) conflicts.push(`history：${c.en} / ${c.zh}`);
      if (hNames.includes('opening-options.yaml') && hNames.includes('开局选项.yaml')) {
        conflicts.push('history：opening-options.yaml / 开局选项.yaml');
      }
      const eventsSlot = resolveNamedSlot(hNames, 'events', '事件');
      if (eventsSlot.found) {
        const evDir = path.join(hDir, eventsSlot.found);
        for (const eid of await listNames(evDir)) {
          const eNames = await listNames(path.join(evDir, eid));
          if (eNames.includes('event.txt') && eNames.includes('事件.txt')) conflicts.push(`events/${eid}：event.txt / 事件.txt`);
          if (eNames.includes('characters') && eNames.includes('角色')) conflicts.push(`events/${eid}：characters / 角色`);
        }
      }
    }
    const charsSlotInWb = resolveNamedSlot(wbNames, 'characters', '角色');
    if (charsSlotInWb.found) {
      const cDir = path.join(wbDir, charsSlotInWb.found);
      for (const cid of await listNames(cDir)) {
        const gNames = await listNames(path.join(cDir, cid));
        if (gNames.includes('group.yaml') && gNames.includes('角色组.yaml')) conflicts.push(`characters/${cid}：group.yaml / 角色组.yaml`);
        if (gNames.includes('basic-info.txt') && gNames.includes('基本信息.txt')) conflicts.push(`characters/${cid}：basic-info.txt / 基本信息.txt`);
        if (gNames.includes('profiles') && gNames.includes('档案')) conflicts.push(`characters/${cid}：profiles / 档案`);
        const profSlot = resolveNamedSlot(gNames, 'profiles', '档案');
        if (profSlot.found) {
          const pDir = path.join(cDir, cid, profSlot.found);
          for (const pid of await listNames(pDir)) {
            const pNames = await listNames(path.join(pDir, pid));
            if (pNames.includes('basic-info.txt') && pNames.includes('基本信息.txt')) conflicts.push(`profiles/${pid}：basic-info.txt / 基本信息.txt`);
            if (pNames.includes('persona.txt') && pNames.includes('角色印象.txt')) conflicts.push(`profiles/${pid}：persona.txt / 角色印象.txt`);
          }
        }
      }
    }
  }
  if (!asWorldbook) {
    const guidelinesSlot = resolveProjectSlot(targetNames, 'guidelines');
    if (guidelinesSlot.found) {
      const gNames = await listNames(path.join(targetRoot, guidelinesSlot.found));
      if (gNames.includes('config.yaml') && gNames.includes('配置.yaml')) conflicts.push('guidelines：config.yaml / 配置.yaml');
      for (const c of detectSlotConflictsInMap(gNames, GUIDELINES_SUBDIR_EN_TO_ZH)) conflicts.push(`guidelines：${c.en} / ${c.zh}`);
    }
    const novelSlot = resolveProjectSlot(targetNames, 'novel');
    if (novelSlot.found) {
      const nNames = await listNames(path.join(targetRoot, novelSlot.found));
      if (nNames.includes('book.yaml') && nNames.includes('书目.yaml')) conflicts.push('novel：book.yaml / 书目.yaml');
      if (nNames.includes('outline.md') && nNames.includes('总纲.md')) conflicts.push('novel：outline.md / 总纲.md');
      for (const c of detectSlotConflictsInMap(nNames, NOVEL_SUBDIR_EN_TO_ZH)) conflicts.push(`novel：${c.en} / ${c.zh}`);
    }
    const appearanceSlot = resolveProjectSlot(targetNames, 'appearance');
    if (appearanceSlot.found) {
      const aNames = await listNames(path.join(targetRoot, appearanceSlot.found));
      if (aNames.includes('theme.yaml') && aNames.includes('主题.yaml')) conflicts.push('appearance：theme.yaml / 主题.yaml');
      if (aNames.includes('theme.css') && aNames.includes('样式.css')) conflicts.push('appearance：theme.css / 样式.css');
    }
    const authorSlot = resolveProjectSlot(targetNames, 'author');
    if (authorSlot.found) {
      const auNames = await listNames(path.join(targetRoot, authorSlot.found));
      for (const c of detectSlotConflictsInMap(auNames, AUTHOR_SUBDIR_EN_TO_ZH)) conflicts.push(`author：${c.en} / ${c.zh}`);
    }
  }
  if (conflicts.length > 0) {
    throw new Error(`目录.双语冲突：检测到中英同义路径并存，已中止迁移（0 写入）：${conflicts.join('；')}`);
  }

  // 2. Load calendar declaration (for optional ISO date conversion)
  let calendarDecl = null;
  if (wbExists) {
    const wbNames = await listNames(wbDir);
    const sSlot = resolveNamedSlot(wbNames, 'settings', '设定');
    if (sSlot.found) {
      const sDir = path.join(wbDir, sSlot.found);
      const sNames = await listNames(sDir);
      const calFile = sNames.includes('calendar.yaml') ? 'calendar.yaml' : (sNames.includes('纪年.yaml') ? '纪年.yaml' : null);
      if (calFile) {
        try {
          calendarDecl = parseYaml(await fs.readFile(path.join(sDir, calFile), 'utf8'));
        } catch {
          calendarDecl = null;
        }
      }
    }
  }

  // 3. Plan all operations deterministically (paths relative to targetRoot)
  // Each op: {from, to, text?, binary?, kind}
  const planned = [];
  const sourceSet = new Set();
  const touchedOldDirs = new Set();
  const stats = {
    renamedFiles: 0,
    rewrittenFiles: 0,
    unchangedFiles: 0,
    worldbookFiles: 0,
    novelFiles: 0,
    guidelineFiles: 0,
    appearanceFiles: 0,
    mapFiles: 0,
    authorFiles: 0,
    referenceFiles: 0,
  };

  const addOp = (from, to, payload, kind, changed) => {
    sourceSet.add(from);
    if (from !== to) {
      for (const d of parentDirsOf(from)) touchedOldDirs.add(d);
      stats.renamedFiles += 1;
    }
    if (changed) stats.rewrittenFiles += 1;
    if (from === to && !changed) {
      stats.unchangedFiles += 1;
      return;
    }
    planned.push({from, to, ...payload, kind, renamed: from !== to, rewritten: changed});
  };

  // 3a. Worldbook files
  if (wbExists) {
    const wbFromPrefix = asWorldbook ? '' : `${wbChildSlot.found ?? '世界书'}/`;
    const wbToPrefix = asWorldbook ? '' : 'worldbook/';
    const wbFiles = await walkFiles(wbDir);
    for (const rel of wbFiles) {
      stats.worldbookFiles += 1;
      const from = `${wbFromPrefix}${rel}`;
      const {internalPath} = normalizeWorldbookPath(rel);
      const internalParts = internalPath.split('/');
      const diskTop = rel.split('/')[0];
      const toRel = denormalizeWorldbookPathToEnglish(rel);
      const to = `${wbToPrefix}${toRel}`;
      const kind = classifyWorldbookInternal(internalParts, diskTop);
      const absFrom = path.join(wbDir, ...rel.split('/'));
      const original = await fs.readFile(absFrom, 'utf8');
      let nextText = original;
      if (kind !== 'raw') {
        const parsed = parseYaml(original);
        if (parsed !== null && parsed !== undefined && isMap(parsed)) {
          const converted = denormalizeWorldbookRecordToEnglish(kind, internalParts, diskTop, parsed, {
            isoDates,
            calendarDecl,
            cleanEnglishBanPrefix,
          });
          nextText = dumpEnglishYaml(converted);
        }
      }
      const changed = nextText !== original;
      addOp(from, to, {text: nextText}, 'worldbook', changed);
    }
  }

  if (!asWorldbook) {
    // 3b. card.yaml / 卡面.yaml
    const cardSlot = resolveProjectSlot(targetNames, 'card.yaml');
    if (cardSlot.found) {
      const from = cardSlot.found;
      const to = 'card.yaml';
      const original = await fs.readFile(path.join(targetRoot, from), 'utf8');
      const parsed = parseYaml(original);
      const converted = isMap(parsed) ? denormalizeCardToEnglish(parsed, {isoDates, calendarDecl}) : parsed;
      const nextText = isMap(parsed) ? dumpEnglishYaml(converted) : original;
      addOp(from, to, {text: nextText}, 'card', nextText !== original);
    }

    // 3c. yggdrasill.yaml
    if (targetNames.includes('yggdrasill.yaml')) {
      const original = await fs.readFile(path.join(targetRoot, 'yggdrasill.yaml'), 'utf8');
      const parsed = parseYaml(original);
      const nextText = isMap(parsed) ? dumpEnglishYaml(denormalizeSettingsToEnglish(parsed)) : original;
      addOp('yggdrasill.yaml', 'yggdrasill.yaml', {text: nextText}, 'settings', nextText !== original);
    }

    // 3d. appearance/ / 外观/
    const appSlot = resolveProjectSlot(targetNames, 'appearance');
    if (appSlot.found) {
      const appDir = path.join(targetRoot, appSlot.found);
      const appFiles = await walkFiles(appDir);
      const hasCssRename = new Set(appFiles.filter(rel => rel.split('/').at(-1) === '样式.css').map(rel => rel.split('/').slice(0, -1).join('/')));
      for (const rel of appFiles) {
        stats.appearanceFiles += 1;
        const from = `${appSlot.found}/${rel}`;
        const segs = rel.split('/');
        const fileName = segs.at(-1);
        const dirKey = segs.slice(0, -1).join('/');
        const mappedName = has(APPEARANCE_FILE_ZH_TO_EN, fileName) ? APPEARANCE_FILE_ZH_TO_EN[fileName] : fileName;
        const to = `appearance/${[...segs.slice(0, -1), mappedName].join('/')}`;
        const absFrom = path.join(appDir, ...segs);
        if (fileName === '主题.yaml' || fileName === 'theme.yaml') {
          const original = await fs.readFile(absFrom, 'utf8');
          const parsed = parseYaml(original);
          let nextText = original;
          if (isMap(parsed)) {
            const converted = denormalizeThemeToEnglish(parsed);
            if (converted.css_file === '样式.css' && hasCssRename.has(dirKey)) {
              converted.css_file = 'theme.css';
            }
            nextText = dumpEnglishYaml(converted);
          }
          addOp(from, to, {text: nextText}, 'appearance', nextText !== original);
        } else {
          const content = await fs.readFile(absFrom);
          addOp(from, to, {binary: content}, 'appearance', false);
        }
      }
    }

    // 3e. guidelines/ / 规范/
    const gSlot = resolveProjectSlot(targetNames, 'guidelines');
    if (gSlot.found) {
      const gDir = path.join(targetRoot, gSlot.found);
      for (const rel of await walkFiles(gDir)) {
        stats.guidelineFiles += 1;
        const from = `${gSlot.found}/${rel}`;
        const segs = rel.split('/');
        if (segs[0] === '配置.yaml') segs[0] = 'config.yaml';
        else if (has(GUIDELINES_SUBDIR_ZH_TO_EN, segs[0])) segs[0] = GUIDELINES_SUBDIR_ZH_TO_EN[segs[0]];
        const to = `guidelines/${segs.join('/')}`;
        const absFrom = path.join(gDir, ...rel.split('/'));
        const original = await fs.readFile(absFrom, 'utf8');
        let nextText = original;
        if (segs.length === 1 && segs[0] === 'config.yaml') {
          const parsed = parseYaml(original);
          if (isMap(parsed)) nextText = dumpEnglishYaml(denormalizeGuidelinesConfigToEnglish(parsed));
        } else if (rel.toLowerCase().endsWith('.md')) {
          const md = splitMarkdownFrontmatter(original);
          if (md.hasFrontmatter && md.frontmatter && Object.keys(md.frontmatter).length > 0) {
            const enMeta = denormalizeGuidelinesMetaToEnglish(md.frontmatter);
            nextText = joinMarkdownFrontmatter(enMeta, md.body, md.hasBlank);
          }
        }
        addOp(from, to, {text: nextText}, 'guidelines', nextText !== original);
      }
    }

    // 3f. novel/ / 小说/
    const nSlot = resolveProjectSlot(targetNames, 'novel');
    if (nSlot.found) {
      const nDir = path.join(targetRoot, nSlot.found);
      for (const rel of await walkFiles(nDir)) {
        stats.novelFiles += 1;
        const from = `${nSlot.found}/${rel}`;
        const segs = rel.split('/');
        if (has(NOVEL_SUBDIR_ZH_TO_EN, segs[0])) segs[0] = NOVEL_SUBDIR_ZH_TO_EN[segs[0]];
        const lastIdx = segs.length - 1;
        if (has(NOVEL_FILE_ZH_TO_EN, segs[lastIdx])) segs[lastIdx] = NOVEL_FILE_ZH_TO_EN[segs[lastIdx]];
        const to = `novel/${segs.join('/')}`;
        const absFrom = path.join(nDir, ...rel.split('/'));
        const fileName = segs[lastIdx];
        const origRelName = rel.split('/').at(-1);
        if (['.yaml', '.md'].some(ext => rel.toLowerCase().endsWith(ext))) {
          const original = await fs.readFile(absFrom, 'utf8');
          let nextText = original;
          if (origRelName === '书目.yaml' || fileName === 'book.yaml') {
            const parsed = parseYaml(original);
            if (isMap(parsed)) nextText = dumpEnglishYaml(denormalizeNovelBookToEnglish(parsed));
          } else if (origRelName === '卷.yaml' || fileName === 'volume.yaml') {
            const parsed = parseYaml(original);
            if (isMap(parsed)) nextText = dumpEnglishYaml(denormalizeNovelVolumeMetaToEnglish(parsed));
          } else if (origRelName === '支线.yaml' || fileName === 'branch.yaml') {
            const parsed = parseYaml(original);
            if (isMap(parsed)) nextText = dumpEnglishYaml(denormalizeNovelBranchMetaToEnglish(parsed, {isoDates, calendarDecl}));
          } else if (origRelName === '章节.yaml' || fileName === 'chapter.yaml') {
            const parsed = parseYaml(original);
            if (isMap(parsed)) nextText = dumpEnglishYaml(denormalizeNovelFrontmatterToEnglish(parsed, {isoDates, calendarDecl}));
          } else if (rel.toLowerCase().endsWith('.md') && fileName !== 'outline.md') {
            const md = splitMarkdownFrontmatter(original);
            if (md.hasFrontmatter && md.frontmatter && Object.keys(md.frontmatter).length > 0) {
              const enFm = denormalizeNovelFrontmatterToEnglish(md.frontmatter, {isoDates, calendarDecl});
              nextText = joinMarkdownFrontmatter(enFm, md.body, md.hasBlank);
            }
          }
          addOp(from, to, {text: nextText}, 'novel', nextText !== original);
        } else {
          const content = await fs.readFile(absFrom);
          addOp(from, to, {binary: content}, 'novel', false);
        }
      }
    }

    // 3g. maps/ / 地图/
    const mSlot = resolveProjectSlot(targetNames, 'maps');
    if (mSlot.found && mSlot.found !== 'maps') {
      const mDir = path.join(targetRoot, mSlot.found);
      for (const rel of await walkFiles(mDir)) {
        stats.mapFiles += 1;
        const from = `${mSlot.found}/${rel}`;
        const to = `maps/${rel}`;
        const content = await fs.readFile(path.join(mDir, ...rel.split('/')));
        addOp(from, to, {binary: content}, 'maps', false);
      }
    }

    // 3h. author/ / 作者资料/
    const auSlot = resolveProjectSlot(targetNames, 'author');
    if (auSlot.found) {
      const auDir = path.join(targetRoot, auSlot.found);
      for (const rel of await walkFiles(auDir)) {
        stats.authorFiles += 1;
        const from = `${auSlot.found}/${rel}`;
        const segs = rel.split('/');
        if (has(AUTHOR_SUBDIR_ZH_TO_EN, segs[0])) segs[0] = AUTHOR_SUBDIR_ZH_TO_EN[segs[0]];
        const to = `author/${segs.join('/')}`;
        const absFrom = path.join(auDir, ...rel.split('/'));
        if (segs[0] === 'sources' && rel.toLowerCase().endsWith('.yaml')) {
          const original = await fs.readFile(absFrom, 'utf8');
          const parsed = parseYaml(original);
          let nextText = original;
          if (Array.isArray(parsed)) {
            const converted = parsed.map(item => (isMap(item) ? denormalizeSourceRecordToEnglish(item) : item));
            nextText = dumpEnglishYaml(converted);
          } else if (isMap(parsed)) {
            nextText = dumpEnglishYaml(denormalizeSourceRecordToEnglish(parsed));
          }
          addOp(from, to, {text: nextText}, 'author', nextText !== original);
        } else if (from !== to) {
          const content = await fs.readFile(absFrom);
          addOp(from, to, {binary: content}, 'author', false);
        }
      }
    }

    // 3i. reference/ / 来源资料/
    const refSlot = resolveProjectSlot(targetNames, 'reference');
    if (refSlot.found && refSlot.found !== 'reference') {
      const rDir = path.join(targetRoot, refSlot.found);
      for (const rel of await walkFiles(rDir)) {
        stats.referenceFiles += 1;
        const from = `${refSlot.found}/${rel}`;
        const to = `reference/${rel}`;
        const content = await fs.readFile(path.join(rDir, ...rel.split('/')));
        addOp(from, to, {binary: content}, 'reference', false);
      }
    }
  }

  // 4. Target collision check
  const seenTargets = new Set();
  for (const op of planned) {
    if (seenTargets.has(op.to)) {
      throw new Error(`迁移目标路径重复冲突：${op.to}`);
    }
    seenTargets.add(op.to);
    if (op.from !== op.to && !sourceSet.has(op.to)) {
      const targetFull = path.join(targetRoot, ...op.to.split('/'));
      let exists = false;
      if (typeof fs.stat === 'function') {
        try { await fs.stat(targetFull); exists = true; } catch { exists = false; }
      } else {
        try { await fs.readFile(targetFull, 'utf8'); exists = true; } catch { exists = false; }
      }
      if (exists) throw new Error(`迁移目标文件已存在且不会被覆盖：${op.to}`);
    }
  }

  planned.sort((a, b) => codepointCompare(a.to, b.to) || codepointCompare(a.from, b.from));
  const changes = planned.map(op => ({
    op: op.renamed ? (op.rewritten ? 'rename+rewrite' : 'rename') : 'rewrite',
    from: op.from,
    to: op.to,
    kind: op.kind,
  }));

  const removedDirs = [];
  if (write) {
    // Write destinations first
    for (const op of planned) {
      const absTo = path.join(targetRoot, ...op.to.split('/'));
      if (typeof fs.mkdir === 'function') {
        await fs.mkdir(path.dirname(absTo), {recursive: true});
      }
      if (op.binary !== undefined) {
        await fs.writeFile(absTo, op.binary);
      } else {
        await atomicWrite(absTo, op.text, {fs, path, randomSuffix});
      }
    }
    // Remove old renamed source files
    for (const op of planned) {
      if (op.from !== op.to) {
        const absFrom = path.join(targetRoot, ...op.from.split('/'));
        await fs.unlink(absFrom);
      }
    }
    // Clean up empty old Chinese directories bottom-up
    const sortedDirs = [...touchedOldDirs].sort((a, b) => b.split('/').length - a.split('/').length || codepointCompare(b, a));
    for (const relDir of sortedDirs) {
      if (!relDir || relDir === 'saves' || relDir.startsWith('saves/')) continue;
      const absDir = path.join(targetRoot, ...relDir.split('/'));
      let entries;
      try { entries = await fs.readdir(absDir); } catch { continue; }
      if (entries.length === 0) {
        if (typeof fs.rmdir === 'function') await fs.rmdir(absDir);
        else if (typeof fs.rm === 'function') await fs.rm(absDir, {recursive: false});
        removedDirs.push(relDir);
      }
    }
  } else {
    void walkEmptyDirs;
  }

  return {
    ok: true,
    mode: write ? 'write' : 'dry-run',
    targetRoot,
    asWorldbook,
    isoDates,
    cleanEnglishBanPrefix,
    summary: {
      totalChanges: planned.length,
      renamedFiles: stats.renamedFiles,
      rewrittenFiles: stats.rewrittenFiles,
      unchangedFiles: stats.unchangedFiles,
      removedDirs: removedDirs.length,
      worldbookFiles: stats.worldbookFiles,
      novelFiles: stats.novelFiles,
      guidelineFiles: stats.guidelineFiles,
      appearanceFiles: stats.appearanceFiles,
      mapFiles: stats.mapFiles,
      authorFiles: stats.authorFiles,
      referenceFiles: stats.referenceFiles,
    },
    changes,
    removedDirs,
  };
}
