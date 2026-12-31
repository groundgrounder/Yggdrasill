import {createMemFs, memPath} from '../../adapter/memfs.mjs';
import {checkWorldbookCore} from '../../checker/core.mjs';
import {compileWorldbook} from '../catalog.mjs';
import {FIXED_ROOTS} from '../contract.mjs';
import {
  denormalizeWorldbookPathToEnglish,
  denormalizeWorldbookRecordToEnglish,
  normalizeCard,
  normalizeWorldbookPath,
  PROJECT_PATH_EN_TO_ZH,
} from '../schema-i18n.mjs';
import {has, isMap, isText} from '../utils.mjs';
import {parseYaml, stringifyYaml} from '../yaml.mjs';

export const PROJECT_ROOT = '/项目';
export const WORLDBOOK_ROOT = `${PROJECT_ROOT}/世界书`;
export const EN_WORLDBOOK_ROOT = `${PROJECT_ROOT}/worldbook`;
const EN_FIXED_ROOTS = ['characters', 'history', 'settings'];
export const worldbookFile = file => `世界书/${file}`;
export const jsonClone = value => JSON.parse(JSON.stringify(value));
export const pick = (value, keys) => Object.fromEntries(keys.filter(key => has(value, key)).map(key => [key, value[key]]));
export const failure = (stage, errors, extra = {}) => ({ok: false, stage, errors, ...extra});
export const fail = (stage, errors) => {
  throw Object.assign(new Error(errors.map(item => item.说明 ?? item).join('；')), {stage, errors});
};
export const fromError = (stage, error) => failure(error.stage ?? stage, error.errors ?? [error.message]);
export const timestamp = nowIso => nowIso ?? new Date().toISOString();

export function worldbookPrefixOf(files) {
  const keys = Object.keys(files ?? {});
  const hasEn = keys.some(key => key.startsWith('worldbook/'));
  const hasZh = keys.some(key => key.startsWith('世界书/'));
  if (hasEn && hasZh) fail('worldbook', ['目录.双语冲突：同一项目根内同时存在 worldbook/ 与 世界书/']);
  return hasEn ? 'worldbook' : '世界书';
}

export function worldbookRootOf(files) {
  return `${PROJECT_ROOT}/${worldbookPrefixOf(files)}`;
}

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
  if (!key || key === '世界书' || key === 'worldbook') throw new Error(`非法扮演文件路径：${file}`);
  if (
    key.startsWith('世界书/') ||
    key.startsWith('worldbook/') ||
    ['卡面.yaml', 'card.yaml', 'yggdrasill.yaml'].includes(key) ||
    key.startsWith('外观/') ||
    key.startsWith('appearance/') ||
    key.startsWith('地图/') ||
    key.startsWith('maps/') ||
    key.startsWith('规范/') ||
    key.startsWith('guidelines/') ||
    key.startsWith('小说/') ||
    key.startsWith('novel/') ||
    key.startsWith('作者资料/') ||
    key.startsWith('author/') ||
    key.startsWith('来源资料/') ||
    key.startsWith('reference/') ||
    key.startsWith('saves/')
  ) return key;
  return worldbookFile(key);
}

export function historyFile(file) {
  const key = fileKey(file);
  if (!key.startsWith('世界书/') && !key.startsWith('worldbook/')) {
    throw new Error(`轮次文件变更须在世界书目录内：${file}`);
  }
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
  const keys = Object.keys(result);
  for (const [en, zh] of Object.entries(PROJECT_PATH_EN_TO_ZH)) {
    if (en === zh) continue;
    const isFile = en.includes('.');
    const hasEn = isFile ? has(result, en) : keys.some(k => k.startsWith(`${en}/`));
    const hasZh = isFile ? has(result, zh) : keys.some(k => k.startsWith(`${zh}/`));
    if (hasEn && hasZh) {
      throw new Error(`目录.双语冲突：同一项目根内同时存在 ${en} 与 ${zh}`);
    }
  }
  for (const file of keys) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      if (has(result, parts.slice(0, depth).join('/'))) throw new Error(`扮演文件与目录同名：${file}`);
    }
  }
  return {...result};
}

// 文件表不能表示空目录。固定根在内存挂载时补齐，CLI 写入实际目录。
export function mountFiles(files) {
  const wbPrefix = worldbookPrefixOf(files);
  const wbRoot = `${PROJECT_ROOT}/${wbPrefix}`;
  const roots = wbPrefix === 'worldbook' ? EN_FIXED_ROOTS : FIXED_ROOTS;
  const fs = createMemFs(Object.fromEntries(Object.entries(files).map(([key, value]) => [`${PROJECT_ROOT}/${key}`, value])));
  async function readdir(dir) {
    let entries;
    try { entries = await fs.readdir(dir); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (dir === wbRoot || roots.some(name => dir === `${wbRoot}/${name}`)) entries = [];
      else throw error;
    }
    if (dir === wbRoot) {
      for (const name of roots) {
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
  const wbRoot = worldbookRootOf(files);
  const paths = Object.entries(files).map(([file, content]) => [memPath.join(`${PROJECT_ROOT}/${file}`), content]);
  const entries = paths.filter(([file]) => file.startsWith(`${wbRoot}/`))
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  // 直接调用可能挂载作者出处资料，编译器会读取它们。常规扮演文件表不包含这个外部目录。
  const enSourcesPrefix = `${PROJECT_ROOT}/${['author', 'sources', ''].join('/')}`;
  const cacheable = !paths.some(([file]) =>
    file.startsWith(`${PROJECT_ROOT}/作者资料/出处/`) || file.startsWith(enSourcesPrefix));
  const signature = cacheable ? contentSignature(entries) : null;
  const index = cacheable ? compileCache.findIndex(cached => cached.signature === signature &&
    entries.every(([file, content], i) => cached.entries[i][0] === file && cached.entries[i][1] === content)) : -1;
  if (index !== -1) {
    const [cached] = compileCache.splice(index, 1);
    compileCache.push(cached);
    return {catalog: cached.catalog, decl: cached.decl, mount};
  }
  const {catalog, decl, readIssues, loadIssues, issues} = await compileWorldbook(wbRoot, mount);
  const errors = [...readIssues, ...loadIssues].filter(item => item.级别 === '错误');
  if (errors.length) fail('worldbook', errors);
  if (cacheable && !issues.some(item => item.级别 === '错误')) {
    compileCache.push({signature, entries, catalog, decl});
    if (compileCache.length > COMPILE_CACHE_LIMIT) compileCache.shift();
  }
  return {catalog, decl, mount};
}

export async function checkPlayFiles(files, sampling) {
  const check = await checkWorldbookCore(worldbookRootOf(files), {...mountFiles(files), sampling, checkBasemapFiles: false});
  if (check.errors.length) fail('worldbook', check.errors);
  return check;
}

export function readFace(files) {
  const hasEn = has(files, 'card.yaml');
  const hasZh = has(files, '卡面.yaml');
  if (hasEn && hasZh) throw new Error('目录.双语冲突：同一项目根内同时存在 card.yaml 与 卡面.yaml');
  if (!hasEn && !hasZh) return null;
  const key = hasEn ? 'card.yaml' : '卡面.yaml';
  const raw = parseYaml(files[key]);
  if (!isMap(raw)) throw new Error('卡面须为 YAML 映射');
  const norm = normalizeCard(raw, key);
  if (norm.issues.length) throw new Error(norm.issues.map(item => item.说明).join('；'));
  return norm.value;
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
      if (fileKeys.some(p => p.startsWith(`世界书/角色/${id}/`) || p.startsWith(`worldbook/characters/${id}/`))) {
        seenRoles.add(id);
        addedRoles.push(id);
      }
    }
  }
  return {createdFiles, movedFiles, addedRoles};
}

export function prepareCanonizeBundle(exportedFiles, face, decl) {
  const wbPrefix = worldbookPrefixOf(exportedFiles), isEn = wbPrefix === 'worldbook';
  if (!isEn) {
    return {
      isEn: false,
      bundle: {
        root: WORLDBOOK_ROOT,
        files: Object.fromEntries(Object.entries(exportedFiles).map(([k, v]) => [`${PROJECT_ROOT}/${k}`, v])),
        planOpenings: face?.按方案, openingGreeting: face?.开场白,
      },
      applyPatch(patch) {
        for (const key of patch.deletedFiles) delete exportedFiles[fileKey(key.slice(PROJECT_ROOT.length + 1))];
        for (const [key, value] of Object.entries(patch.filesPatch)) exportedFiles[fileKey(key.slice(PROJECT_ROOT.length + 1))] = value;
      },
    };
  }
  const libMap = Object.create(null);
  for (const [internal, disk] of Object.entries(decl?.libraryDiskNames ?? {})) libMap[disk] = internal;
  const internalToEn = new Map();
  const virtualFiles = {};
  for (const [key, value] of Object.entries(exportedFiles)) {
    if (key.startsWith('worldbook/')) {
      const rel = key.slice('worldbook/'.length);
      const internal = normalizeWorldbookPath(rel, libMap).internalPath;
      const vKey = `${WORLDBOOK_ROOT}/${internal}`;
      internalToEn.set(vKey, key);
      virtualFiles[vKey] = value;
    } else {
      virtualFiles[`${PROJECT_ROOT}/${key}`] = value;
    }
  }
  const toEnKey = vKey => {
    if (internalToEn.has(vKey)) return internalToEn.get(vKey);
    const rel = vKey.slice(`${WORLDBOOK_ROOT}/`.length);
    return `worldbook/${denormalizeWorldbookPathToEnglish(rel)}`;
  };
  return {
    isEn: true,
    bundle: {root: WORLDBOOK_ROOT, files: virtualFiles, planOpenings: face?.按方案, openingGreeting: face?.开场白},
    applyPatch(patch) {
      for (const key of patch.deletedFiles) delete exportedFiles[toEnKey(key)];
      for (const [key, value] of Object.entries(patch.filesPatch)) {
        const dest = toEnKey(key);
        const rel = key.slice(`${WORLDBOOK_ROOT}/`.length);
        const parts = rel.split('/');
        let nextVal = value;
        if (parts[0] === '历史' && (parts[1] === '开局方案' || parts[1] === '事件')) {
          try {
            const parsed = parseYaml(value);
            if (isMap(parsed)) {
              const converted = denormalizeWorldbookRecordToEnglish('历史', parts, parts[0], parsed);
              nextVal = stringifyYaml(converted, {lineWidth: 0});
            }
          } catch {}
        }
        exportedFiles[dest] = nextVal;
      }
    },
  };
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
