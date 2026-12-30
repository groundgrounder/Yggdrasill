// 零 node:* 纯 JS 工作区角色卡导入冲突预检与合并规划器。
import {FIXED_ROOTS, TEXT_CONTAINERS} from './contract.mjs';
import {formatAsYaml} from './format-text.mjs';
import {makeSafeYggEntityId} from './st-card-import.mjs';
import {codepointCompare, has, isMap} from './utils.mjs';
import {parseYaml} from './yaml.mjs';

export const CARD_IMPORT_MODES = Object.freeze([
  'preview',
  'direct',
  'merge_skip',
  'merge_rename',
  'overwrite',
]);

const VALID_MODES = new Set(CARD_IMPORT_MODES);
const NORM_CATEGORIES = new Set(['文风', '文本规范', '旁白']);
const ARCHIVE_ROOT = '来源资料/原卡拆包';
const ENTRY_LIBS_PATH = '世界书/设定/条目库.yaml';
const ROLE_CLASSES_PATH = '世界书/设定/角色分类.yaml';
const FACE_PATH = '卡面.yaml';
const NORMS_CONFIG_PATH = '规范/配置.yaml';
const PROJECT_META_PATH = 'yggdrasill.yaml';
const PLAY_GUIDELINE_PATH = '世界书/扮演准则/本局约定.txt';
const DEFAULT_PLAN_ID = '默认开局';
const DEFAULT_BUILTIN_LIBS = Object.freeze(['地点', '势力', '装备']);
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu;

function normalizeRelPath(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
  if (!cleaned || cleaned.includes('\0')) return '';
  const parts = cleaned.split('/').filter(Boolean);
  if (!parts.length || parts.some(part => part === '.' || part === '..')) return '';
  return parts.join('/');
}

function normalizeIncomingPath(raw) {
  const norm = normalizeRelPath(raw);
  if (!norm) return '';
  if (
    norm === FACE_PATH ||
    norm === PROJECT_META_PATH ||
    norm === 'AGENTS.md' ||
    norm.startsWith('世界书/') ||
    norm.startsWith('外观/') ||
    norm.startsWith('小说/') ||
    norm.startsWith('规范/') ||
    norm.startsWith('地图/') ||
    norm.startsWith('来源资料/')
  ) {
    return norm;
  }
  return `世界书/${norm}`;
}

function normalizeFilesMap(input, {incoming = false} = {}) {
  const out = {};
  if (!isMap(input)) return out;
  for (const [rawKey, value] of Object.entries(input)) {
    if (typeof value !== 'string') continue;
    const key = incoming ? normalizeIncomingPath(rawKey) : normalizeRelPath(rawKey);
    if (key) out[key] = value;
  }
  return out;
}

function tryParseYamlMap(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    const parsed = parseYaml(text);
    return isMap(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function cloneJson(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneJson);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = cloneJson(v);
  return out;
}

function unionStringArray(base, addition) {
  const out = [];
  const seen = new Set();
  for (const item of [...(Array.isArray(base) ? base : []), ...(Array.isArray(addition) ? addition : [])]) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function clipChars(text, maxLen) {
  const chars = [...String(text ?? '')];
  return chars.length <= maxLen ? chars.join('') : chars.slice(0, maxLen).join('');
}

function sanitizeArchiveSlug(rawTitle) {
  let slug = String(rawTitle ?? '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/gu, '')
    .replace(/\.+/gu, '')
    .replace(/[\s·_]+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  slug = clipChars(slug, 32).replace(/^-+|-+$/gu, '');
  if (!slug || WINDOWS_RESERVED_RE.test(slug)) return '导入卡';
  return slug;
}

function sanitizeOverviewKeyTag(rawTitle) {
  const clean = String(rawTitle ?? '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*\r\n()（）[\]【】{}：:]/gu, '')
    .replace(/\s+/gu, '')
    .trim();
  return clipChars(clean, 10) || '新卡';
}

function sanitizePresetStem(baseStem, usedStems) {
  const cleanBase = clipChars(String(baseStem ?? '').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/gu, '').trim(), 48) || '预设';
  let candidate = cleanBase;
  let idx = 2;
  while (usedStems.has(candidate)) {
    const suffix = `-${idx}`;
    candidate = `${clipChars(cleanBase, Math.max(1, 48 - suffix.length))}${suffix}`;
    idx += 1;
  }
  usedStems.add(candidate);
  return candidate;
}

function parseEntryPath(relPath, knownLibs) {
  if (!relPath.startsWith('世界书/')) return null;
  const parts = relPath.split('/');
  if (parts.length < 3) return null;
  const libName = parts[1];
  if (FIXED_ROOTS.includes(libName) || TEXT_CONTAINERS.includes(libName)) return null;
  if (!knownLibs.has(libName)) return null;
  const fileName = parts.at(-1);
  if (!fileName.endsWith('.txt')) return null;
  const stem = fileName.slice(0, -4);
  if (!stem) return null;
  // 跳过条目库说明文件：世界书/<库名>/<库名>.txt，及按种类分类说明文件：世界书/<库名>/<分类>/<分类>.txt
  if (parts.length === 3 && stem === libName) return null;
  if (parts.length >= 4 && stem === parts.at(-2)) return null;
  return {
    libName,
    id: stem,
    dir: parts.slice(0, -1).join('/'),
    relPath,
  };
}

function parseRolePath(relPath) {
  if (!relPath.startsWith('世界书/角色/')) return null;
  const parts = relPath.split('/');
  if (parts.length < 4) return null;
  const roleId = parts[2];
  if (!roleId) return null;
  return {
    roleId,
    parts,
    rest: parts.slice(3).join('/'),
    relPath,
  };
}

function parseOverviewPath(relPath) {
  if (!relPath.startsWith('世界书/世界概况/')) return null;
  const parts = relPath.split('/');
  if (parts.length !== 3 || !parts[2].endsWith('.txt')) return null;
  const volStem = parts[2].slice(0, -4);
  return volStem ? {volStem, fileName: parts[2], relPath} : null;
}

function parseOpeningPlanPath(relPath) {
  if (!relPath.startsWith('世界书/历史/开局方案/')) return null;
  const parts = relPath.split('/');
  if (parts.length !== 4 || !parts[3].endsWith('.yaml')) return null;
  const planId = parts[3].slice(0, -5);
  return planId ? {planId, relPath} : null;
}

function parsePresetPath(relPath) {
  if (!relPath.startsWith('规范/')) return null;
  const parts = relPath.split('/');
  if (parts.length !== 3 || !NORM_CATEGORIES.has(parts[1]) || !parts[2].endsWith('.md')) return null;
  const stem = parts[2].slice(0, -3);
  return stem ? {category: parts[1], stem, relPath} : null;
}

function collectKnownLibraries(existingFiles, incomingFiles) {
  const libs = new Set(DEFAULT_BUILTIN_LIBS);
  for (const map of [existingFiles, incomingFiles]) {
    const parsed = tryParseYamlMap(map[ENTRY_LIBS_PATH]);
    if (!parsed) continue;
    for (const key of Object.keys(parsed)) {
      if (key && !FIXED_ROOTS.includes(key) && !TEXT_CONTAINERS.includes(key)) libs.add(key);
    }
  }
  return libs;
}

function collectRolesById(files) {
  const map = new Map();
  for (const relPath of Object.keys(files).sort(codepointCompare)) {
    const info = parseRolePath(relPath);
    if (!info) continue;
    if (!map.has(info.roleId)) map.set(info.roleId, []);
    map.get(info.roleId).push(info);
  }
  return map;
}

function collectEntriesByLib(files, knownLibs) {
  const byLib = new Map();
  for (const relPath of Object.keys(files).sort(codepointCompare)) {
    const info = parseEntryPath(relPath, knownLibs);
    if (!info) continue;
    if (!byLib.has(info.libName)) byLib.set(info.libName, new Map());
    byLib.get(info.libName).set(info.id, info);
  }
  return byLib;
}

function collectOverviews(files) {
  const map = new Map();
  for (const relPath of Object.keys(files).sort(codepointCompare)) {
    const info = parseOverviewPath(relPath);
    if (!info) continue;
    const parsed = tryParseYamlMap(files[relPath]);
    map.set(relPath, {...info, parsed, raw: files[relPath]});
  }
  return map;
}

function collectOpeningPlans(files) {
  const map = new Map();
  for (const relPath of Object.keys(files).sort(codepointCompare)) {
    const info = parseOpeningPlanPath(relPath);
    if (!info) continue;
    map.set(info.planId, info);
  }
  return map;
}

function collectPresets(files) {
  const map = new Map();
  for (const relPath of Object.keys(files).sort(codepointCompare)) {
    const info = parsePresetPath(relPath);
    if (!info) continue;
    map.set(relPath, info);
  }
  return map;
}

function hasAnyPrefix(paths, prefix) {
  const withSlash = prefix.endsWith('/') ? prefix : `${prefix}/`;
  for (const p of paths) {
    if (p.startsWith(withSlash)) return true;
  }
  return false;
}

function chooseArchivePrefix(cardTitle, existingPaths, isEmptyTarget) {
  if (isEmptyTarget || !hasAnyPrefix(existingPaths, ARCHIVE_ROOT)) {
    return ARCHIVE_ROOT;
  }
  const slug = sanitizeArchiveSlug(cardTitle);
  const base = `${ARCHIVE_ROOT}-${slug}`;
  if (!hasAnyPrefix(existingPaths, base)) return base;
  for (let idx = 2; idx <= 999; idx += 1) {
    const candidate = `${base}-${idx}`;
    if (!hasAnyPrefix(existingPaths, candidate)) return candidate;
  }
  return `${base}-${Date.now() % 100000}`;
}

function mergeEntryLibrariesYaml(existingText, incomingText) {
  if (!incomingText) return null;
  if (!existingText) return incomingText;
  const existing = tryParseYamlMap(existingText);
  const incoming = tryParseYamlMap(incomingText);
  if (!existing || !incoming) return null;

  const merged = cloneJson(existing);
  let changed = false;

  for (const [libName, inLib] of Object.entries(incoming)) {
    if (!isMap(inLib)) continue;
    if (!has(merged, libName) || !isMap(merged[libName])) {
      merged[libName] = cloneJson(inLib);
      changed = true;
      continue;
    }
    const targetLib = merged[libName];

    // 合并按上下级约束（保留已有约束，增量并入新取值）
    if (isMap(inLib.上级类型) && targetLib.分法 === '按上下级') {
      if (!isMap(targetLib.上级类型)) {
        targetLib.上级类型 = cloneJson(inLib.上级类型);
        changed = true;
      } else {
        for (const [tKey, parents] of Object.entries(inLib.上级类型)) {
          if (!Array.isArray(parents)) continue;
          const prev = Array.isArray(targetLib.上级类型[tKey]) ? targetLib.上级类型[tKey] : [];
          const next = unionStringArray(prev, parents);
          if (next.length !== prev.length || !has(targetLib.上级类型, tKey)) {
            targetLib.上级类型[tKey] = next;
            changed = true;
          }
        }
      }
    }

    // 合并字段（增量补齐字段与枚举取值；对已有库的新增字段不强设必填，避免破坏既有条目）
    if (isMap(inLib.字段)) {
      if (!isMap(targetLib.字段)) targetLib.字段 = {};
      for (const [fieldName, inField] of Object.entries(inLib.字段)) {
        if (!isMap(inField)) continue;
        if (!has(targetLib.字段, fieldName) || !isMap(targetLib.字段[fieldName])) {
          const addedField = cloneJson(inField);
          if (addedField.必填 === true) addedField.必填 = false;
          targetLib.字段[fieldName] = addedField;
          changed = true;
          continue;
        }
        const targetField = targetLib.字段[fieldName];
        if (Array.isArray(inField.取值) && Array.isArray(targetField.取值)) {
          const nextValues = unionStringArray(targetField.取值, inField.取值);
          if (nextValues.length !== targetField.取值.length) {
            targetField.取值 = nextValues;
            changed = true;
          }
        }
        if (Array.isArray(inField.适用类型) && Array.isArray(targetField.适用类型)) {
          const nextApplied = unionStringArray(targetField.适用类型, inField.适用类型);
          if (nextApplied.length !== targetField.适用类型.length) {
            targetField.适用类型 = nextApplied;
            changed = true;
          }
        }
      }
    }
  }

  if (!changed) return null;
  return formatAsYaml(merged, {kind: {种类: '声明', 名称: '条目库'}});
}

function mergeRoleClassesYaml(existingText, incomingText) {
  if (!incomingText) return null;
  if (!existingText) return incomingText;
  const existing = tryParseYamlMap(existingText);
  const incoming = tryParseYamlMap(incomingText);
  if (!existing || !incoming) return null;

  const merged = cloneJson(existing);
  let changed = false;
  for (const key of ['角色包', '分类']) {
    if (!Array.isArray(incoming[key])) continue;
    const prev = Array.isArray(merged[key]) ? merged[key] : [];
    const next = unionStringArray(prev, incoming[key]);
    if (next.length !== prev.length || !has(merged, key)) {
      merged[key] = next;
      changed = true;
    }
  }
  if (!changed) return null;
  return formatAsYaml(merged, {kind: {种类: '声明', 名称: '角色分类'}});
}

function remapProfileId(oldProfileId, oldRoleId, newRoleId) {
  const prefix = `${oldRoleId}·`;
  if (oldProfileId.startsWith(prefix)) {
    return `${newRoleId}·${oldProfileId.slice(prefix.length)}`;
  }
  return `${newRoleId}·${oldProfileId}`;
}

function rewriteRoleGroupYaml(text, {profileIdMap, locationIdMap}) {
  const parsed = tryParseYamlMap(text);
  if (!parsed) return text;
  const next = cloneJson(parsed);
  let changed = false;

  if (typeof next.默认档案 === 'string' && profileIdMap.has(next.默认档案)) {
    next.默认档案 = profileIdMap.get(next.默认档案);
    changed = true;
  }

  if (Array.isArray(next.档案)) {
    next.档案 = next.档案.map(item => {
      if (!isMap(item)) return item;
      const copy = {...item};
      if (typeof copy.档案ID === 'string' && profileIdMap.has(copy.档案ID)) {
        copy.档案ID = profileIdMap.get(copy.档案ID);
        changed = true;
      }
      if (typeof copy.前置档案 === 'string' && profileIdMap.has(copy.前置档案)) {
        copy.前置档案 = profileIdMap.get(copy.前置档案);
        changed = true;
      } else if (Array.isArray(copy.前置档案)) {
        const remapped = copy.前置档案.map(pid => (typeof pid === 'string' && profileIdMap.has(pid) ? profileIdMap.get(pid) : pid));
        if (remapped.some((v, idx) => v !== copy.前置档案[idx])) {
          copy.前置档案 = remapped;
          changed = true;
        }
      }
      return copy;
    });
  } else if (isMap(next.档案)) {
    const remappedObj = {};
    for (const [k, v] of Object.entries(next.档案)) {
      const nk = profileIdMap.get(k) ?? k;
      if (nk !== k) changed = true;
      remappedObj[nk] = v;
    }
    next.档案 = remappedObj;
  }

  if (typeof next.初始所在 === 'string' && locationIdMap.has(next.初始所在)) {
    next.初始所在 = locationIdMap.get(next.初始所在);
    changed = true;
  }

  return changed ? formatAsYaml(next, {kind: {种类: '角色组'}}) : text;
}

function rewriteEntryYaml(text, {libName, oldId, newId, targetPath, locationIdMap, libraries}) {
  const parsed = tryParseYamlMap(text);
  if (!parsed) return text;
  const next = cloneJson(parsed);
  let changed = false;

  const idField = `${libName}ID`;
  if (has(next, idField) && next[idField] === oldId && newId !== oldId) {
    next[idField] = newId;
    changed = true;
  }
  if (libName === '地点' && typeof next.上级 === 'string' && locationIdMap.has(next.上级)) {
    next.上级 = locationIdMap.get(next.上级);
    changed = true;
  }
  if (!changed) return text;
  const wbParts = targetPath.slice('世界书/'.length).split('/');
  return formatAsYaml(next, {
    kind: {种类: '条目', 库: libName, 路径: wbParts, 文件名: newId},
    libraries,
  });
}

function rewriteOpeningPlanYaml(text, {locationIdMap, roleIdMap}) {
  const parsed = tryParseYamlMap(text);
  if (!parsed) return text;
  const next = cloneJson(parsed);
  let changed = false;

  if (typeof next.开局地点 === 'string' && locationIdMap.has(next.开局地点)) {
    next.开局地点 = locationIdMap.get(next.开局地点);
    changed = true;
  }
  if (isMap(next.角色组) && roleIdMap.size > 0) {
    const remapped = {};
    for (const [k, v] of Object.entries(next.角色组)) {
      const nk = roleIdMap.get(k) ?? k;
      if (nk !== k) changed = true;
      remapped[nk] = v;
    }
    next.角色组 = remapped;
  }
  return changed ? formatAsYaml(next, {kind: {种类: '开局方案'}}) : text;
}

function rewriteEventPositionYaml(text, roleIdMap) {
  const parsed = tryParseYamlMap(text);
  if (!parsed) return text;
  const next = cloneJson(parsed);
  if (typeof next.角色组ID === 'string' && roleIdMap.has(next.角色组ID)) {
    next.角色组ID = roleIdMap.get(next.角色组ID);
    return formatAsYaml(next, {kind: {种类: '角色位置'}});
  }
  return text;
}

function makeUniqueOverviewKey(baseKey, existingMap, cardTitle) {
  const tag = sanitizeOverviewKeyTag(cardTitle);
  const tagged = `${baseKey}（${tag}）`;
  if (!has(existingMap, tagged)) return tagged;
  for (let idx = 2; idx <= 999; idx += 1) {
    const candidate = `${baseKey}（${idx}）`;
    if (!has(existingMap, candidate)) return candidate;
  }
  return `${baseKey}（${Date.now() % 100000}）`;
}

function sortKeys(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort(codepointCompare)) {
    out[key] = obj[key];
  }
  return out;
}

/**
 * 规划角色卡向目标工作区的预检冲突与落盘写删计划（零 node:*）。
 */
export function planWorkspaceCardImport(payload = {}) {
  const mode = typeof payload.mode === 'string' && payload.mode.trim() ? payload.mode.trim() : 'preview';
  if (!VALID_MODES.has(mode)) {
    throw new Error(`不支持的角色卡导入模式：${mode}`);
  }
  const unpacked = payload.unpacked;
  if (!isMap(unpacked) || !isMap(unpacked.files)) {
    throw new Error('缺少有效的角色卡解包结果（unpacked.files）');
  }

  const existingFiles = normalizeFilesMap(payload.existingFiles);
  const incomingFiles = normalizeFilesMap(unpacked.files, {incoming: true});
  const saveCount = Math.max(0, Number(payload.saveCount ?? 0) || 0);
  const existingSourcePaths = Array.isArray(payload.existingSourcePaths)
    ? payload.existingSourcePaths.map(normalizeRelPath).filter(Boolean)
    : [];
  const existingAllPaths = new Set([...Object.keys(existingFiles), ...existingSourcePaths]);

  const cardTitle = String(unpacked.title ?? '').trim() || '导入角色卡';
  const cardForm = String(unpacked.cardForm ?? '').trim() || 'single_character';

  const hasManagedExisting = Object.keys(existingFiles).some(
    key => key === FACE_PATH || key.startsWith('世界书/') || key.startsWith('规范/'),
  );
  const isEmptyTarget = !hasManagedExisting && saveCount === 0;

  const knownLibs = collectKnownLibraries(existingFiles, incomingFiles);
  const existingRoles = collectRolesById(existingFiles);
  const incomingRoles = collectRolesById(incomingFiles);
  const existingEntriesByLib = collectEntriesByLib(existingFiles, knownLibs);
  const incomingEntriesByLib = collectEntriesByLib(incomingFiles, knownLibs);
  const existingOverviews = collectOverviews(existingFiles);
  const incomingOverviews = collectOverviews(incomingFiles);
  const existingPlans = collectOpeningPlans(existingFiles);
  const incomingPlans = collectOpeningPlans(incomingFiles);
  const existingPresets = collectPresets(existingFiles);
  const incomingPresets = collectPresets(incomingFiles);

  const targetHasFaceOrPlans = has(existingFiles, FACE_PATH) || existingPlans.size > 0;
  const isSingleSyntheticDefaultPlan =
    incomingPlans.size === 1 && incomingPlans.has(DEFAULT_PLAN_ID);
  const ignoreSyntheticDefaultPlan =
    !isEmptyTarget && targetHasFaceOrPlans && isSingleSyntheticDefaultPlan && mode !== 'overwrite';

  // 1. 盘点待导入清单与同名冲突清单
  const incomingRoleIds = [...incomingRoles.keys()].sort(codepointCompare);
  const conflictRoleIds = incomingRoleIds.filter(roleId => existingRoles.has(roleId));

  const incomingEntryLabels = [];
  const conflictEntryLabels = [];
  for (const libName of [...incomingEntriesByLib.keys()].sort(codepointCompare)) {
    const inLib = incomingEntriesByLib.get(libName);
    const exLib = existingEntriesByLib.get(libName) ?? new Map();
    for (const id of [...inLib.keys()].sort(codepointCompare)) {
      const label = `${libName}：${id}`;
      incomingEntryLabels.push(label);
      if (exLib.has(id)) conflictEntryLabels.push(label);
    }
  }

  const incomingSettingLabels = [];
  const conflictSettingLabels = [];
  for (const relPath of [...incomingOverviews.keys()].sort(codepointCompare)) {
    const inOv = incomingOverviews.get(relPath);
    const exOv = existingOverviews.get(relPath);
    if (inOv.parsed) {
      for (const key of Object.keys(inOv.parsed).sort(codepointCompare)) {
        const label = `${inOv.volStem}：${key}`;
        incomingSettingLabels.push(label);
        if (exOv?.parsed && has(exOv.parsed, key)) {
          conflictSettingLabels.push(label);
        }
      }
    } else {
      const label = `${inOv.volStem}`;
      incomingSettingLabels.push(label);
      if (exOv) conflictSettingLabels.push(label);
    }
  }
  for (const planId of [...incomingPlans.keys()].sort(codepointCompare)) {
    if (ignoreSyntheticDefaultPlan && planId === DEFAULT_PLAN_ID) continue;
    const label = `开局方案：${planId}`;
    incomingSettingLabels.push(label);
    if (existingPlans.has(planId)) conflictSettingLabels.push(label);
  }

  const incomingPresetLabels = [];
  const conflictPresetLabels = [];
  for (const relPath of [...incomingPresets.keys()].sort(codepointCompare)) {
    const info = incomingPresets.get(relPath);
    const label = `${info.category}：${info.stem}`;
    incomingPresetLabels.push(label);
    if (existingPresets.has(relPath)) conflictPresetLabels.push(label);
  }

  const incoming = {
    roles: incomingRoleIds,
    entries: incomingEntryLabels,
    settings: incomingSettingLabels,
    presets: incomingPresetLabels,
    counts: {
      roles: incomingRoleIds.length,
      entries: incomingEntryLabels.length,
      settings: incomingSettingLabels.length,
      presets: incomingPresetLabels.length,
      total:
        incomingRoleIds.length +
        incomingEntryLabels.length +
        incomingSettingLabels.length +
        incomingPresetLabels.length,
    },
  };

  const conflicts = {
    roles: conflictRoleIds,
    entries: conflictEntryLabels,
    settings: conflictSettingLabels,
    presets: conflictPresetLabels,
    total:
      conflictRoleIds.length +
      conflictEntryLabels.length +
      conflictSettingLabels.length +
      conflictPresetLabels.length,
  };

  const archivePrefix = chooseArchivePrefix(cardTitle, existingAllPaths, isEmptyTarget);

  // 2. preview 仅返回预检结果，不产出写删计划
  if (mode === 'preview') {
    return {
      ok: true,
      cardTitle,
      cardForm,
      isEmptyTarget,
      archivePrefix,
      incoming,
      conflicts,
      writes: {},
      deletes: [],
      stats: {writtenCount: 0, skippedCount: 0, renamedCount: 0, overwrittenCount: 0},
    };
  }

  // 3. direct 仅允许在严格空白目标下免弹窗直落
  if (mode === 'direct') {
    if (!isEmptyTarget) {
      throw new Error('目标工作区非空或已有存档，拒绝直接覆盖写入，请先执行预检并选择合并模式');
    }
    const writes = sortKeys({...incomingFiles});
    return {
      ok: true,
      cardTitle,
      cardForm,
      isEmptyTarget,
      archivePrefix: ARCHIVE_ROOT,
      incoming,
      conflicts,
      writes,
      deletes: [],
      stats: {
        writtenCount: Object.keys(writes).length,
        skippedCount: 0,
        renamedCount: 0,
        overwrittenCount: 0,
      },
    };
  }

  // 4. 非空合并模式：merge_skip / merge_rename / overwrite
  const writes = {};
  const deleteSet = new Set();
  let skippedCount = 0;
  let renamedCount = 0;
  let overwrittenCount = 0;

  // 4.1 公共声明并集合并（条目库.yaml 与 角色分类.yaml）
  const mergedLibsYaml = mergeEntryLibrariesYaml(
    existingFiles[ENTRY_LIBS_PATH],
    incomingFiles[ENTRY_LIBS_PATH],
  );
  if (mergedLibsYaml !== null) writes[ENTRY_LIBS_PATH] = mergedLibsYaml;
  const effectiveLibs = tryParseYamlMap(mergedLibsYaml ?? existingFiles[ENTRY_LIBS_PATH] ?? incomingFiles[ENTRY_LIBS_PATH]) ?? {};

  const mergedRoleClassesYaml = mergeRoleClassesYaml(
    existingFiles[ROLE_CLASSES_PATH],
    incomingFiles[ROLE_CLASSES_PATH],
  );
  if (mergedRoleClassesYaml !== null) writes[ROLE_CLASSES_PATH] = mergedRoleClassesYaml;

  // 4.2 其余世界书设定声明（若目标缺失则补齐，已有则严格保留）
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (!relPath.startsWith('世界书/设定/')) continue;
    if (relPath === ENTRY_LIBS_PATH || relPath === ROLE_CLASSES_PATH) continue;
    if (!has(existingFiles, relPath)) {
      writes[relPath] = incomingFiles[relPath];
    }
  }

  // 4.3 顶层元文件与扮演准则
  if (has(incomingFiles, PROJECT_META_PATH) && !has(existingFiles, PROJECT_META_PATH)) {
    writes[PROJECT_META_PATH] = incomingFiles[PROJECT_META_PATH];
  }
  if (has(incomingFiles, PLAY_GUIDELINE_PATH)) {
    if (mode === 'overwrite' || !has(existingFiles, PLAY_GUIDELINE_PATH)) {
      writes[PLAY_GUIDELINE_PATH] = incomingFiles[PLAY_GUIDELINE_PATH];
    }
  }
  // 其他扮演准则文件（非本局约定.txt）
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (!relPath.startsWith('世界书/扮演准则/') || relPath === PLAY_GUIDELINE_PATH) continue;
    if (mode === 'overwrite' || !has(existingFiles, relPath)) {
      writes[relPath] = incomingFiles[relPath];
    }
  }

  // 4.4 条目库（地点、势力及其他已声明库）
  const locationIdMap = new Map();
  for (const libName of [...incomingEntriesByLib.keys()].sort(codepointCompare)) {
    const inLib = incomingEntriesByLib.get(libName);
    const exLib = existingEntriesByLib.get(libName) ?? new Map();
    const usedIds = new Set([...exLib.keys(), ...inLib.keys(), libName]);
    const libDecl = isMap(effectiveLibs[libName]) ? effectiveLibs[libName] : null;
    if (libDecl && Array.isArray(libDecl.分级)) {
      for (const level of libDecl.分级) {
        const vals = libDecl.字段?.[level]?.取值;
        if (Array.isArray(vals)) vals.forEach(v => usedIds.add(v));
      }
    }

    // 第一遍先确定所有改名映射（供地点 `上级` 与角色 `初始所在` 同步改写）
    const entryIdPlan = new Map();
    for (const oldId of [...inLib.keys()].sort(codepointCompare)) {
      const hasConflict = exLib.has(oldId);
      if (!hasConflict) {
        entryIdPlan.set(oldId, {action: 'write', finalId: oldId});
        continue;
      }
      if (mode === 'merge_skip') {
        entryIdPlan.set(oldId, {action: 'skip', finalId: oldId});
        skippedCount += 1;
      } else if (mode === 'merge_rename') {
        const newId = makeSafeYggEntityId(oldId, usedIds, {fallbackPrefix: libName, maxLen: 12});
        entryIdPlan.set(oldId, {action: 'rename', finalId: newId});
        if (libName === '地点') locationIdMap.set(oldId, newId);
        renamedCount += 1;
      } else {
        entryIdPlan.set(oldId, {action: 'overwrite', finalId: oldId});
        overwrittenCount += 1;
        const oldPath = exLib.get(oldId).relPath;
        const newPath = inLib.get(oldId).relPath;
        if (oldPath !== newPath) {
          deleteSet.add(oldPath);
        }
      }
    }

    // 第二遍写入条目文件
    for (const [oldId, info] of inLib.entries()) {
      const plan = entryIdPlan.get(oldId);
      if (!plan || plan.action === 'skip') continue;
      const targetPath = plan.action === 'rename'
        ? `${info.dir}/${plan.finalId}.txt`
        : info.relPath;
      const rawContent = incomingFiles[info.relPath];
      writes[targetPath] = rewriteEntryYaml(rawContent, {
        libName,
        oldId,
        newId: plan.finalId,
        targetPath,
        locationIdMap,
        libraries: effectiveLibs,
      });
    }
  }

  // 透传条目库说明文件（如 世界书/地点/地点.txt 及 按种类分类说明文件）
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (!relPath.startsWith('世界书/')) continue;
    const parts = relPath.split('/');
    if (parts.length < 3 || !knownLibs.has(parts[1])) continue;
    const fileName = parts.at(-1);
    if (!fileName.endsWith('.txt')) continue;
    const stem = fileName.slice(0, -4);
    const isDesc = (parts.length === 3 && stem === parts[1]) || (parts.length >= 4 && stem === parts.at(-2));
    if (isDesc && (mode === 'overwrite' || !has(existingFiles, relPath))) {
      writes[relPath] = incomingFiles[relPath];
    }
  }

  // 4.5 角色（按角色组整体跳过 / 加后缀共存 / 覆盖并清理旧分期档案）
  const usedRoleIds = new Set([...existingRoles.keys(), ...incomingRoles.keys()]);
  const roleIdMap = new Map();
  for (const oldRoleId of incomingRoleIds) {
    const hasConflict = existingRoles.has(oldRoleId);
    if (hasConflict && mode === 'merge_skip') {
      skippedCount += 1;
      continue;
    }

    let finalRoleId = oldRoleId;
    if (hasConflict && mode === 'merge_rename') {
      finalRoleId = makeSafeYggEntityId(oldRoleId, usedRoleIds, {fallbackPrefix: '角色', maxLen: 12});
      roleIdMap.set(oldRoleId, finalRoleId);
      renamedCount += 1;
    } else if (hasConflict && mode === 'overwrite') {
      overwrittenCount += 1;
    }

    const inRoleFiles = incomingRoles.get(oldRoleId);
    const profileIdMap = new Map();
    if (finalRoleId !== oldRoleId) {
      for (const item of inRoleFiles) {
        if (item.parts.length >= 6 && item.parts[3] === '档案') {
          const oldProfileId = item.parts[4];
          if (!profileIdMap.has(oldProfileId)) {
            profileIdMap.set(oldProfileId, remapProfileId(oldProfileId, oldRoleId, finalRoleId));
          }
        }
      }
    }

    const writtenRolePaths = new Set();
    for (const item of inRoleFiles) {
      let targetRel;
      if (finalRoleId === oldRoleId) {
        targetRel = item.relPath;
      } else if (item.parts.length >= 6 && item.parts[3] === '档案') {
        const mappedProfile = profileIdMap.get(item.parts[4]) ?? item.parts[4];
        const tail = item.parts.slice(5).join('/');
        targetRel = `世界书/角色/${finalRoleId}/档案/${mappedProfile}/${tail}`;
      } else {
        targetRel = `世界书/角色/${finalRoleId}/${item.rest}`;
      }

      let content = incomingFiles[item.relPath];
      if (item.parts.length === 4 && item.parts[3] === '角色组.yaml') {
        content = rewriteRoleGroupYaml(content, {profileIdMap, locationIdMap});
      }
      writes[targetRel] = content;
      writtenRolePaths.add(targetRel);
    }

    if (hasConflict && mode === 'overwrite') {
      for (const oldItem of existingRoles.get(oldRoleId)) {
        if (!writtenRolePaths.has(oldItem.relPath)) {
          deleteSet.add(oldItem.relPath);
        }
      }
    }
  }

  // 4.6 世界概况逐键合并
  for (const relPath of [...incomingOverviews.keys()].sort(codepointCompare)) {
    const inOv = incomingOverviews.get(relPath);
    const exOv = existingOverviews.get(relPath);
    if (!exOv) {
      writes[relPath] = inOv.raw;
      continue;
    }
    if (!inOv.parsed || !exOv.parsed) {
      if (mode === 'overwrite') {
        writes[relPath] = inOv.raw;
        overwrittenCount += 1;
      } else if (mode === 'merge_skip') {
        skippedCount += 1;
      } else {
        const dir = '世界书/世界概况';
        let idx = 2;
        let altPath = `${dir}/${inOv.volStem}-${idx}.txt`;
        while (has(existingFiles, altPath) || has(writes, altPath)) {
          idx += 1;
          altPath = `${dir}/${inOv.volStem}-${idx}.txt`;
        }
        writes[altPath] = inOv.raw;
        renamedCount += 1;
      }
      continue;
    }

    const mergedMap = cloneJson(exOv.parsed);
    let changed = false;
    for (const key of Object.keys(inOv.parsed)) {
      const value = inOv.parsed[key];
      if (!has(exOv.parsed, key)) {
        mergedMap[key] = cloneJson(value);
        changed = true;
      } else if (mode === 'merge_skip') {
        skippedCount += 1;
      } else if (mode === 'merge_rename') {
        const newKey = makeUniqueOverviewKey(key, mergedMap, cardTitle);
        mergedMap[newKey] = cloneJson(value);
        changed = true;
        renamedCount += 1;
      } else {
        mergedMap[key] = cloneJson(value);
        changed = true;
        overwrittenCount += 1;
      }
    }
    if (changed) {
      writes[relPath] = formatAsYaml(mergedMap, {kind: {种类: '文本容器'}});
    }
  }

  // 4.7 开局方案与 卡面.yaml
  const usedPlanIds = new Set([...existingPlans.keys(), ...incomingPlans.keys()]);
  const acceptedPlanMap = new Map(); // origPlanId -> finalPlanId
  for (const planId of [...incomingPlans.keys()].sort(codepointCompare)) {
    if (ignoreSyntheticDefaultPlan && planId === DEFAULT_PLAN_ID) continue;
    const info = incomingPlans.get(planId);
    const hasConflict = existingPlans.has(planId);
    if (hasConflict && mode === 'merge_skip') {
      skippedCount += 1;
      continue;
    }
    let finalPlanId = planId;
    if (hasConflict && mode === 'merge_rename') {
      finalPlanId = makeSafeYggEntityId(planId, usedPlanIds, {fallbackPrefix: '开局', maxLen: 12});
      renamedCount += 1;
    } else if (hasConflict && mode === 'overwrite') {
      overwrittenCount += 1;
    }
    const targetPath = `世界书/历史/开局方案/${finalPlanId}.yaml`;
    writes[targetPath] = rewriteOpeningPlanYaml(incomingFiles[info.relPath], {
      locationIdMap,
      roleIdMap,
    });
    acceptedPlanMap.set(planId, finalPlanId);
  }

  // 其余历史文件（事件/事件串/世界线/开局选项），缺失时补齐，overwrite 时覆盖
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (!relPath.startsWith('世界书/历史/') || relPath.startsWith('世界书/历史/开局方案/')) continue;
    const parts = relPath.split('/');
    let targetPath = relPath;
    let content = incomingFiles[relPath];
    if (parts.length === 6 && parts[2] === '事件' && parts[4] === '角色' && parts[5].endsWith('.txt')) {
      const oldRoleId = parts[5].slice(0, -4);
      if (roleIdMap.has(oldRoleId)) {
        targetPath = `${parts.slice(0, 5).join('/')}/${roleIdMap.get(oldRoleId)}.txt`;
        content = rewriteEventPositionYaml(content, roleIdMap);
      }
    }
    if (mode === 'overwrite' || !has(existingFiles, targetPath)) {
      writes[targetPath] = content;
    }
  }

  if (has(incomingFiles, FACE_PATH)) {
    const existingFace = tryParseYamlMap(existingFiles[FACE_PATH]);
    const incomingFace = tryParseYamlMap(incomingFiles[FACE_PATH]);
    if (!existingFace) {
      writes[FACE_PATH] = incomingFiles[FACE_PATH];
    } else if (mode === 'overwrite' && incomingFace) {
      const nextFace = cloneJson(incomingFace);
      if (isMap(existingFace.按方案)) {
        const mergedPlans = cloneJson(existingFace.按方案);
        if (isMap(incomingFace.按方案)) {
          for (const [pid, cfg] of Object.entries(incomingFace.按方案)) {
            mergedPlans[pid] = cloneJson(cfg);
          }
        }
        nextFace.按方案 = mergedPlans;
      }
      writes[FACE_PATH] = formatAsYaml(nextFace);
    } else if (mode === 'overwrite') {
      writes[FACE_PATH] = incomingFiles[FACE_PATH];
    } else if (isMap(incomingFace?.按方案) && acceptedPlanMap.size > 0) {
      const nextFace = cloneJson(existingFace);
      const nextByPlan = isMap(nextFace.按方案) ? cloneJson(nextFace.按方案) : {};
      let faceChanged = false;
      for (const [origPlanId, finalPlanId] of acceptedPlanMap.entries()) {
        if (!has(incomingFace.按方案, origPlanId)) continue;
        if (has(nextByPlan, finalPlanId)) continue;
        nextByPlan[finalPlanId] = cloneJson(incomingFace.按方案[origPlanId]);
        faceChanged = true;
      }
      if (faceChanged) {
        nextFace.按方案 = nextByPlan;
        writes[FACE_PATH] = formatAsYaml(nextFace);
      }
    }
  }

  // 4.8 规范预设与 规范/配置.yaml
  const usedPresetStemsByCategory = new Map();
  for (const cat of NORM_CATEGORIES) usedPresetStemsByCategory.set(cat, new Set());
  for (const info of existingPresets.values()) {
    usedPresetStemsByCategory.get(info.category).add(info.stem);
  }
  for (const info of incomingPresets.values()) {
    usedPresetStemsByCategory.get(info.category).add(info.stem);
  }

  for (const relPath of [...incomingPresets.keys()].sort(codepointCompare)) {
    const info = incomingPresets.get(relPath);
    const hasConflict = existingPresets.has(relPath);
    if (hasConflict && mode === 'merge_skip') {
      skippedCount += 1;
      continue;
    }
    if (hasConflict && mode === 'merge_rename') {
      const newStem = sanitizePresetStem(info.stem, usedPresetStemsByCategory.get(info.category));
      writes[`规范/${info.category}/${newStem}.md`] = incomingFiles[relPath];
      renamedCount += 1;
      continue;
    }
    if (hasConflict && mode === 'overwrite') {
      overwrittenCount += 1;
    }
    writes[relPath] = incomingFiles[relPath];
  }

  if (has(incomingFiles, NORMS_CONFIG_PATH)) {
    if (mode === 'overwrite' || !has(existingFiles, NORMS_CONFIG_PATH)) {
      writes[NORMS_CONFIG_PATH] = incomingFiles[NORMS_CONFIG_PATH];
    }
  }

  // 4.9 来源资料底稿：保留既有 原卡拆包/，新卡落入独立不重名目录
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (!relPath.startsWith('来源资料/')) continue;
    let targetPath = relPath;
    if (relPath.startsWith(`${ARCHIVE_ROOT}/`)) {
      targetPath = `${archivePrefix}/${relPath.slice(ARCHIVE_ROOT.length + 1)}`;
    }
    writes[targetPath] = incomingFiles[relPath];
  }

  // 4.10 其余非受管冲突目录（如外观/地图/小说），仅在目标缺失或覆盖时写入
  for (const relPath of Object.keys(incomingFiles).sort(codepointCompare)) {
    if (
      relPath === FACE_PATH ||
      relPath === PROJECT_META_PATH ||
      relPath === NORMS_CONFIG_PATH ||
      relPath.startsWith('世界书/') ||
      relPath.startsWith('规范/') ||
      relPath.startsWith('来源资料/')
    ) {
      continue;
    }
    if (mode === 'overwrite' || !has(existingFiles, relPath)) {
      writes[relPath] = incomingFiles[relPath];
    }
  }

  const sortedWrites = sortKeys(writes);
  const deletes = [...deleteSet].sort(codepointCompare);

  return {
    ok: true,
    cardTitle,
    cardForm,
    isEmptyTarget,
    archivePrefix,
    incoming,
    conflicts,
    writes: sortedWrites,
    deletes,
    stats: {
      writtenCount: Object.keys(sortedWrites).length,
      skippedCount,
      renamedCount,
      overwrittenCount,
    },
  };
}
