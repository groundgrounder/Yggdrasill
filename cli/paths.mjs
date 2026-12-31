import * as defaultFs from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  detectProjectSlotConflicts,
  PROJECT_PATH_EN_TO_ZH,
  PROJECT_PATH_ZH_TO_EN,
  resolveProjectSlot,
} from '../core/schema-i18n.mjs';

export const EN_FIXED_ROOTS = Object.freeze(['characters', 'history', 'settings']);
export const ZH_FIXED_ROOTS = Object.freeze(['角色', '历史', '设定']);

export function isInsidePath(parent, child, pathApi) {
  const relative = pathApi.relative(parent, child);
  return !pathApi.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${pathApi.sep}`);
}

export async function realTarget(file, {fs, path: pathApi}) {
  try { await fs.lstat(file); }
  catch (error) {
    const parent = pathApi.dirname(file);
    if (error.code !== 'ENOENT' || parent === file) throw error;
    return pathApi.join(await realTarget(parent, {fs, path: pathApi}), pathApi.basename(file));
  }
  // 对存在的符号链接，realpath 失败时须拒绝该目标。
  return fs.realpath(file);
}

export function isDirectEntry(argv1, moduleUrl) {
  if (!argv1) return false;
  const entry = fileURLToPath(moduleUrl);
  let candidate = path.resolve(argv1), actual = entry;
  try {
    candidate = realpathSync(candidate);
    actual = realpathSync(actual);
  } catch {
    candidate = path.resolve(argv1);
    actual = entry;
  }
  return path.relative(actual, candidate) === '';
}

export async function listEntryNames(dir, fs = defaultFs) {
  if (typeof fs?.readdir !== 'function') return [];
  try {
    const entries = await fs.readdir(dir);
    return entries.map(item => (typeof item === 'string' ? item : item?.name)).filter(Boolean);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return [];
    throw error;
  }
}

export function formatSlotConflict(enName, zhName, context = '同一项目根') {
  return `目录.双语冲突：${context}内同时存在 ${enName} 与 ${zhName}`;
}

export async function detectProjectLocale(projectDir, {fs = defaultFs} = {}) {
  const names = await listEntryNames(projectDir, fs);
  const conflicts = detectProjectSlotConflicts(names);
  if (conflicts.length > 0) {
    throw new Error(formatSlotConflict(conflicts[0].en, conflicts[0].zh));
  }
  const wbSlot = resolveProjectSlot(names, 'worldbook');
  if (wbSlot.locale === 'en') return 'en';
  if (wbSlot.locale === 'zh') return 'zh';
  for (const enName of Object.keys(PROJECT_PATH_EN_TO_ZH)) {
    const slot = resolveProjectSlot(names, enName);
    if (slot.locale === 'en') return 'en';
    if (slot.locale === 'zh') return 'zh';
  }
  return 'en';
}

export async function resolveProjectSlotPath(projectDir, slotKey, {fs = defaultFs, path: pathApi = path} = {}) {
  const names = await listEntryNames(projectDir, fs);
  const slot = resolveProjectSlot(names, slotKey);
  if (slot.conflict) {
    throw new Error(formatSlotConflict(slot.en, slot.zh));
  }
  return {
    ...slot,
    exists: slot.found !== null,
    fullPath: slot.found ? pathApi.join(projectDir, slot.found) : null,
  };
}

export async function resolveProjectSlotForWrite(projectDir, slotKey, {fs = defaultFs, path: pathApi = path} = {}) {
  const enName = Object.hasOwn(PROJECT_PATH_EN_TO_ZH, slotKey)
    ? slotKey
    : (Object.hasOwn(PROJECT_PATH_ZH_TO_EN, slotKey) ? PROJECT_PATH_ZH_TO_EN[slotKey] : slotKey);
  const zhName = Object.hasOwn(PROJECT_PATH_EN_TO_ZH, enName) ? PROJECT_PATH_EN_TO_ZH[enName] : slotKey;
  const resolved = await resolveProjectSlotPath(projectDir, enName, {fs, path: pathApi});
  if (resolved.found) {
    return {
      name: resolved.found,
      locale: resolved.locale,
      exists: true,
      fullPath: resolved.fullPath,
    };
  }
  const locale = await detectProjectLocale(projectDir, {fs});
  const name = locale === 'zh' ? zhName : enName;
  return {
    name,
    locale,
    exists: false,
    fullPath: pathApi.join(projectDir, name),
  };
}

export async function resolveDefaultWorldbookDir(cwd, {fs = defaultFs, path: pathApi = path} = {}) {
  const slot = await resolveProjectSlotPath(cwd, 'worldbook', {fs, path: pathApi});
  return pathApi.resolve(cwd, slot.found ?? 'worldbook');
}

export async function resolveProjectAndWorldbook(inputDir, {cwd = process.cwd(), fs = defaultFs, path: pathApi = path} = {}) {
  const resolved = pathApi.resolve(cwd, inputDir ?? '.');
  const base = pathApi.basename(resolved);
  if (base === 'worldbook') {
    return {projectDir: pathApi.dirname(resolved), worldbookDir: resolved, wbDirName: 'worldbook', locale: 'en'};
  }
  if (base === '世界书') {
    return {projectDir: pathApi.dirname(resolved), worldbookDir: resolved, wbDirName: '世界书', locale: 'zh'};
  }
  const slot = await resolveProjectSlotPath(resolved, 'worldbook', {fs, path: pathApi});
  if (slot.found === '世界书') {
    return {projectDir: resolved, worldbookDir: slot.fullPath, wbDirName: '世界书', locale: 'zh'};
  }
  if (slot.found === 'worldbook') {
    return {projectDir: resolved, worldbookDir: slot.fullPath, wbDirName: 'worldbook', locale: 'en'};
  }
  const locale = await detectProjectLocale(resolved, {fs});
  const wbDirName = locale === 'zh' ? '世界书' : 'worldbook';
  return {projectDir: resolved, worldbookDir: pathApi.join(resolved, wbDirName), wbDirName, locale};
}
