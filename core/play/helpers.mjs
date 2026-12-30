import {createMemFs, memPath} from '../../adapter/memfs.mjs';
import {checkWorldbookCore} from '../../checker/core.mjs';
import {compileWorldbook} from '../catalog.mjs';
import {FIXED_ROOTS} from '../contract.mjs';
import {has, isMap, isText} from '../utils.mjs';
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
    throw new Error(`非法扮演文件路径：${file}`);
  }
  const key = memPath.join(file);
  if (!key || key === '世界书') throw new Error(`非法扮演文件路径：${file}`);
  if (key.startsWith('世界书/') || ['卡面.yaml', 'yggdrasill.yaml'].includes(key) || key.startsWith('外观/')) return key;
  return worldbookFile(key);
}

export function historyFile(file) {
  const key = fileKey(file);
  if (!key.startsWith('世界书/')) throw new Error(`轮次文件变更须在世界书目录内：${file}`);
  return key;
}

export function normalizeFiles(files) {
  if (!isMap(files)) throw new Error('扮演文件表须为路径到文本的映射');
  const result = Object.create(null);
  for (const [file, text] of Object.entries(files)) {
    const key = fileKey(file);
    if (has(result, key) || typeof text !== 'string') throw new Error(`扮演文件重复或内容不是文本：${key}`);
    result[key] = text;
  }
  for (const file of Object.keys(result)) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      if (has(result, parts.slice(0, depth).join('/'))) throw new Error(`扮演文件与目录同名：${file}`);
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

const compileCache = [];
const COMPILE_CACHE_LIMIT = 4;

export function clearPlayCompileCache() {
  compileCache.length = 0;
}

function contentSignature(entries) {
  let length = 0, first = 2166136261, second = 5381;
  for (const entry of entries) {
    for (const text of entry) {
      length += text.length;
      first = Math.imul(first ^ text.length, 16777619);
      second = Math.imul(second, 33) ^ text.length;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        first = Math.imul(first ^ code, 16777619);
        second = Math.imul(second, 33) ^ code;
      }
    }
  }
  return `${entries.length}:${length}:${first >>> 0}:${second >>> 0}`;
}

export async function compilePlayFiles(files) {
  const mount = mountFiles(files);
  const paths = Object.entries(files).map(([file, content]) => [memPath.join(`${PROJECT_ROOT}/${file}`), content]);
  const entries = paths.filter(([file]) => file.startsWith(`${WORLDBOOK_ROOT}/`))
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  // 直接调用可能挂载作者出处资料，编译器会读取它们。常规扮演文件表不包含这个外部目录。
  const cacheable = !paths.some(([file]) => file.startsWith(`${PROJECT_ROOT}/作者资料/出处/`));
  const signature = cacheable ? contentSignature(entries) : null;
  const index = cacheable ? compileCache.findIndex(cached => cached.signature === signature &&
    entries.every(([file, content], i) => cached.entries[i][0] === file && cached.entries[i][1] === content)) : -1;
  if (index !== -1) {
    const [cached] = compileCache.splice(index, 1);
    compileCache.push(cached);
    return {catalog: cached.catalog, decl: cached.decl, mount};
  }
  const {catalog, decl, readIssues, loadIssues, issues} = await compileWorldbook(WORLDBOOK_ROOT, mount);
  const errors = [...readIssues, ...loadIssues].filter(item => item.级别 === '错误');
  if (errors.length) fail('worldbook', errors);
  if (cacheable && !issues.some(item => item.级别 === '错误')) {
    compileCache.push({signature, entries, catalog, decl});
    if (compileCache.length > COMPILE_CACHE_LIMIT) compileCache.shift();
  }
  return {catalog, decl, mount};
}

export async function checkPlayFiles(files, sampling) {
  const check = await checkWorldbookCore(WORLDBOOK_ROOT, {...mountFiles(files), sampling, checkBasemapFiles: false});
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

export function parseKeep(value) {
  if (typeof value === 'string') {
    const raw = value.trim();
    const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
    return JSON.parse(fenced ? fenced[1] : raw);
  }
  return jsonClone(value);
}

// 仅递归裁剪封闭对象的表外键。保留声明字段的类型和取值，交给校验处理。
export function pruneUnknownFields(value, schema) {
  if (schema?.type === 'array' && Array.isArray(value)) {
    return value.map(item => pruneUnknownFields(item, schema.items));
  }
  if (schema?.type !== 'object' || !isMap(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    if (has(schema.properties, key)) return [[key, pruneUnknownFields(child, schema.properties[key])]];
    if (schema.additionalProperties === false) return [];
    return [[key, pruneUnknownFields(child, schema.additionalProperties)]];
  }));
}

export function buildDefaultOpeningCommands(protocol, catalog, state, plan) {
  const roleplay = state.开局?.玩家?.模式 === '扮演' && isText(state.开局.玩家.扮演角色组)
    ? state.开局.玩家.扮演角色组.trim()
    : null;
  const roleplayGroup = roleplay ? catalog.groups.find(g => g.id === roleplay) : null;
  const rawStartLoc = isText(plan?.内容?.开局地点)
    ? plan.内容.开局地点.trim()
    : (roleplay ? (state.角色?.[roleplay]?.所在 ?? roleplayGroup?.内容?.初始所在) : null);
  const startLoc = isText(rawStartLoc) ? rawStartLoc.trim() : null;
  if (!startLoc || !(catalog.entries?.地点 ?? []).some(item => item.id === startLoc)) {
    return [];
  }
  const commands = [];
  const profileOk = id => {
    try { return protocol.resolveProfile(state, id).结果 === '成立'; }
    catch { return false; }
  };
  if (roleplay
    && state.开局?.角色组?.[roleplay]?.启用 === true
    && state.角色?.[roleplay]?.已初始化 !== true
    && roleplayGroup?.内容?.初始化方式 !== '出场自动'
    && profileOk(roleplay)) {
    commands.push({确认初始化: {角色组ID: roleplay}});
  }
  const presentMap = {};
  for (const g of catalog.groups) {
    if (g.id === roleplay) continue;
    if (state.开局?.角色组?.[g.id]?.启用 !== true) continue;
    const life = state.角色?.[g.id]?.存亡;
    if (life === '已故' || life === '退场') continue;
    if ((state.角色?.[g.id]?.所在 ?? g.内容?.初始所在) !== startLoc) continue;
    if (!profileOk(g.id)) continue;
    if (state.角色?.[g.id]?.已初始化 !== true && g.内容?.初始化方式 !== '出场自动') {
      commands.push({确认初始化: {角色组ID: g.id}});
    }
    presentMap[g.id] = true;
  }
  commands.push({
    写场景: {
      当前地点: {地标: startLoc, 场景: startLoc},
      ...(Object.keys(presentMap).length ? {在场: presentMap} : {}),
    },
  });
  return commands;
}

export function collectKeptRollbackGrowth(byFloor, nextFiles, targetFloor, currentFloor) {
  const createdFiles = [], movedFiles = [], addedRoles = [];
  const seenCreated = new Set(), seenMoved = new Set(), seenRoles = new Set();
  const fileKeys = Object.keys(nextFiles);
  for (let floor = targetFloor + 1; floor <= currentFloor; floor++) {
    const record = byFloor.get(floor);
    for (const file of record.createdFiles ?? []) {
      const key = historyFile(file);
      if (has(nextFiles, key) && !seenCreated.has(key)) {
        seenCreated.add(key);
        createdFiles.push(key);
      }
    }
    for (const entry of record.movedFiles ?? []) {
      const from = historyFile(entry.from), to = historyFile(entry.to);
      const moveKey = `${from}\0${to}`;
      if (has(nextFiles, to) && !seenMoved.has(moveKey)) {
        seenMoved.add(moveKey);
        movedFiles.push({from, to});
      }
    }
    for (const id of record.expansions?.新增角色 ?? []) {
      if (typeof id !== 'string' || seenRoles.has(id)) continue;
      const prefix = `世界书/角色/${id}/`;
      if (fileKeys.some(p => p.startsWith(prefix))) {
        seenRoles.add(id);
        addedRoles.push(id);
      }
    }
  }
  return {createdFiles, movedFiles, addedRoles};
}

export function restoreKeptRoleGroups(restoredState, addedRoles) {
  if (!isMap(restoredState.开局?.角色组)) return;
  for (const id of addedRoles) {
    if (!has(restoredState.开局.角色组, id)) {
      Object.defineProperty(restoredState.开局.角色组, id, {
        value: {启用: true, 版本ID: id},
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
}
