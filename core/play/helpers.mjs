import {createMemFs, memPath} from '../../adapter/memfs.mjs';
import {checkWorldbookCore} from '../../checker/core.mjs';
import {compileWorldbook} from '../catalog.mjs';
import {FIXED_ROOTS} from '../contract.mjs';
import {has, isMap} from '../utils.mjs';
import {parseYaml} from '../yaml.mjs';

export const PROJECT_ROOT = '/项目';
export const WORLDBOOK_ROOT = `${PROJECT_ROOT}/世界书`;
export const worldbookFile = file => `世界书/${file}`;
export const jsonClone = value => JSON.parse(JSON.stringify(value));
export const pick = (value, keys) => Object.fromEntries(keys.filter(key => has(value, key)).map(key => [key, value[key]]));
export const failure = (stage, errors, extra = {}) => ({ok: false, stage, errors, ...extra});
export const fail = (stage, errors) => {
  throw Object.assign(new Error(errors.map(item => item.说明 ?? item).join('；')), {stage, errors});
};
export const fromError = (stage, error) => failure(error.stage ?? stage, error.errors ?? [error.message]);
export const timestamp = nowIso => nowIso ?? new Date().toISOString();

// 这些旧有纯内存模块也会在没有 Web API 的嵌入式 JS 环境中调用克隆。
export function ensureClone() {
  if (typeof globalThis.structuredClone !== 'function') {
    globalThis.structuredClone = value => value === undefined ? undefined : jsonClone(value);
  }
}

export function fileKey(file) {
  if (typeof file !== 'string' || /^[\\/]|^[A-Za-z]:/.test(file) || file.split('/').includes('..')) {
    throw new Error(`非法游玩文件路径：${file}`);
  }
  const key = memPath.join(file);
  if (!key || key === '世界书') throw new Error(`非法游玩文件路径：${file}`);
  if (key.startsWith('世界书/') || ['卡面.yaml', 'yggdrasill.yaml'].includes(key) || key.startsWith('外观/')) return key;
  return worldbookFile(key);
}

export function historyFile(file) {
  const key = fileKey(file);
  if (!key.startsWith('世界书/')) throw new Error(`楼层文件变更须在世界书目录内：${file}`);
  return key;
}

export function normalizeFiles(files) {
  if (!isMap(files)) throw new Error('游玩文件表须为路径到文本的映射');
  const result = Object.create(null);
  for (const [file, text] of Object.entries(files)) {
    const key = fileKey(file);
    if (has(result, key) || typeof text !== 'string') throw new Error(`游玩文件重复或内容不是文本：${key}`);
    result[key] = text;
  }
  for (const file of Object.keys(result)) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      if (has(result, parts.slice(0, depth).join('/'))) throw new Error(`游玩文件与目录同名：${file}`);
    }
  }
  return {...result};
}

// 文件表不能表示空目录。固定根在内存挂载时补齐，CLI 写入实际目录。
export function mountFiles(files) {
  const fs = createMemFs(Object.fromEntries(Object.entries(files).map(([key, value]) => [`${PROJECT_ROOT}/${key}`, value])));
  async function readdir(dir) {
    let entries;
    try { entries = await fs.readdir(dir); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (dir === WORLDBOOK_ROOT || FIXED_ROOTS.some(name => dir === `${WORLDBOOK_ROOT}/${name}`)) entries = [];
      else throw error;
    }
    if (dir === WORLDBOOK_ROOT) {
      for (const name of FIXED_ROOTS) {
        if (!entries.some(entry => entry.name === name)) entries.push({name, isFile: () => false, isDirectory: () => true});
      }
    }
    return entries;
  }
  return {fs: {...fs, readdir}, path: memPath};
}

export async function compilePlayFiles(files) {
  const mount = mountFiles(files);
  const {catalog, decl, readIssues, loadIssues} = await compileWorldbook(WORLDBOOK_ROOT, mount);
  const errors = [...readIssues, ...loadIssues].filter(item => item.级别 === '错误');
  if (errors.length) fail('worldbook', errors);
  return {catalog, decl, mount};
}

export async function checkPlayFiles(files, sampling) {
  const check = await checkWorldbookCore(WORLDBOOK_ROOT, {...mountFiles(files), sampling});
  if (check.errors.length) fail('worldbook', check.errors);
  return check;
}

export function readFace(files) {
  if (!has(files, '卡面.yaml')) return null;
  const face = parseYaml(files['卡面.yaml']);
  if (!isMap(face)) throw new Error('卡面须为 YAML 映射');
  return face;
}

export function differences(before, after, moved = []) {
  const written = Object.fromEntries(Object.entries(after).filter(([file, content]) => before[file] !== content));
  const deleted = Object.keys(before).filter(file => !has(after, file));
  const destinations = new Set(moved.map(move => move.to));
  const created = Object.keys(written).filter(file => !has(before, file) && !destinations.has(file));
  return {created, moved, written, deleted};
}
