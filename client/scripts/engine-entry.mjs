// QuickJS 嵌入式桥接薄入口：单源导入 core/pure.mjs，向宿主暴露纯 JSON 契约 API。
import {
  DEFAULT_PLAY_TEMPLATES,
  DEFAULT_SANDBOX_FILES,
  FIXED_ROOTS,
  applyCommands,
  buildPlayBookkeeperPrompt,
  buildPlayContext,
  checkWorldbookCore,
  commitPlayTurn,
  compileWorldbook,
  createProtocol,
  createRouter,
  exportPlayToCanon,
  initCardSession,
  initSandboxSession,
  parseYaml,
  previewContextCore,
  readSettings,
  renderContext,
  rollbackPlaySession,
  route,
} from '../../core/pure.mjs';

const PROJECT_ROOT = '/项目';
const WORLDBOOK_ROOT = `${PROJECT_ROOT}/世界书`;

function normalizeVirtualPath(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')) {
    throw Object.assign(new Error(`非法虚拟路径：${String(value)}`), {code: '路径.非法'});
  }
  if (!value.startsWith('/')) {
    throw Object.assign(new Error(`虚拟路径须以 / 开头：${value}`), {code: '路径.非法'});
  }
  const parts = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw Object.assign(new Error(`虚拟路径越界：${value}`), {code: '路径.逃逸'});
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return `/${parts.join('/')}`;
}

const virtualPath = {
  join(...parts) {
    const joined = parts.filter(part => part !== undefined && part !== null && part !== '').join('/');
    if (joined.startsWith('/')) return normalizeVirtualPath(joined);
    const segs = joined.split('/').filter(part => part && part !== '.');
    if (segs.some(part => part === '..')) {
      throw Object.assign(new Error(`相对路径包含 ..：${joined}`), {code: '路径.逃逸'});
    }
    return segs.join('/');
  },
  resolve(...parts) {
    return normalizeVirtualPath(
      parts.reduce((base, part) => (String(part).startsWith('/') ? String(part) : `${base}/${part}`), '/'),
    );
  },
  dirname(value) {
    const normalized = normalizeVirtualPath(value);
    const idx = normalized.lastIndexOf('/');
    return idx <= 0 ? '/' : normalized.slice(0, idx);
  },
  extname(value) {
    const text = String(value ?? '');
    const name = text.slice(text.lastIndexOf('/') + 1);
    const idx = name.lastIndexOf('.');
    return idx <= 0 ? '' : name.slice(idx);
  },
};

function makeEnoent(target) {
  return Object.assign(new Error(`ENOENT: ${target}`), {code: 'ENOENT'});
}

function normalizeRelativeFileKey(rawKey) {
  if (typeof rawKey !== 'string') throw new Error('文件路径必须为字符串');
  const trimmed = rawKey.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
  if (!trimmed || trimmed.includes('\0')) throw new Error(`非法相对路径：${rawKey}`);
  const parts = trimmed.split('/').filter(Boolean);
  if (!parts.length || parts.some(part => part === '..' || part === '.')) {
    throw new Error(`非法相对路径：${rawKey}`);
  }
  return parts.join('/');
}

/**
 * 基于内存 Map<string, string> 的虚拟文件系统适配器。
 * 自动兼容两种键风格：
 * 1. 项目根相对路径（含 `世界书/...`、`卡面.yaml`、`作者资料/...`、`外观/...`、`yggdrasill.yaml`）
 * 2. 世界书根相对路径（直接以 `设定/...`、`角色/...` 等开头）
 */
function createVirtualMount(filesInput, {includeFixedRoots = true} = {}) {
  if (!filesInput || typeof filesInput !== 'object' || Array.isArray(filesInput)) {
    throw new Error('files 必须为“相对路径 → UTF-8 文本”对象映射');
  }
  const rawEntries = Object.entries(filesInput);
  const normalizedPairs = rawEntries.map(([key, content]) => {
    if (typeof content !== 'string') throw new Error(`文件内容必须为字符串：${key}`);
    return [normalizeRelativeFileKey(key), content];
  });
  const hasWorldbookPrefix = normalizedPairs.some(([key]) => key.startsWith('世界书/'));
  const table = new Map();
  for (const [key, content] of normalizedPairs) {
    const isProjectMeta =
      key === '卡面.yaml' ||
      key === 'yggdrasill.yaml' ||
      key.startsWith('世界书/') ||
      key.startsWith('作者资料/') ||
      key.startsWith('外观/');
    const fullPath = hasWorldbookPrefix || isProjectMeta ? `${PROJECT_ROOT}/${key}` : `${WORLDBOOK_ROOT}/${key}`;
    if (table.has(fullPath)) throw new Error(`规范化后路径重复：${key}`);
    table.set(fullPath, content);
  }

  const fs = {
    async readFile(file) {
      const target = normalizeVirtualPath(file);
      if (!table.has(target)) throw makeEnoent(target);
      return table.get(target);
    },
    async readdir(directory) {
      const root = normalizeVirtualPath(directory);
      const prefix = `${root.replace(/\/$/u, '')}/`;
      const entries = new Map();
      for (const key of table.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const slash = rest.indexOf('/');
        const name = slash < 0 ? rest : rest.slice(0, slash);
        if (!entries.has(name)) {
          entries.set(name, slash < 0 ? 'file' : 'directory');
        }
      }
      if (includeFixedRoots && root === WORLDBOOK_ROOT) {
        for (const fixed of FIXED_ROOTS) {
          if (!entries.has(fixed)) entries.set(fixed, 'directory');
        }
      }
      if (
        !entries.size &&
        !(
          includeFixedRoots &&
          (root === WORLDBOOK_ROOT || FIXED_ROOTS.some(fixed => root === `${WORLDBOOK_ROOT}/${fixed}`))
        )
      ) {
        throw makeEnoent(root);
      }
      return [...entries.entries()].map(([name, kind]) => ({
        name,
        isFile: () => kind === 'file',
        isDirectory: () => kind === 'directory',
      }));
    },
  };

  return {fs, path: virtualPath, table};
}

function getBundledDefaults() {
  const injected = globalThis.__YGG_DEFAULTS__;
  if (injected && typeof injected === 'object') {
    return {
      templates: {...DEFAULT_PLAY_TEMPLATES, ...(injected.templates ?? {})},
      defaults: {...DEFAULT_SANDBOX_FILES, ...(injected.defaults ?? {})},
      engineVersion: typeof injected.engineVersion === 'string' ? injected.engineVersion : __YGG_ENGINE_VERSION__,
    };
  }
  return {
    templates: {...DEFAULT_PLAY_TEMPLATES},
    defaults: {...DEFAULT_SANDBOX_FILES},
    engineVersion: __YGG_ENGINE_VERSION__,
  };
}

function parseOptionalJson(text, fallback) {
  if (text === undefined || text === null || text === '') return fallback;
  return JSON.parse(text);
}

function resolveDefaultSealState(catalog, decl, table, sealOptions = {}) {
  const faceRaw = table.get(`${PROJECT_ROOT}/卡面.yaml`);
  const face = typeof faceRaw === 'string' ? parseYaml(faceRaw) : null;
  const planId = sealOptions?.方案 ?? face?.开局?.方案 ?? catalog.openingPlans?.[0]?.id;
  const plan = planId ? catalog.openingPlans.find(item => item.id === planId) : null;
  const byPlan = planId ? face?.按方案?.[planId] : null;
  const planOverrides = {};
  for (const key of ['世界线', '开局时间', '角色组', '历史选择', '玩家']) {
    if (plan?.内容 && Object.prototype.hasOwnProperty.call(plan.内容, key)) {
      planOverrides[key] = plan.内容[key];
    }
  }
  const playerOverride = byPlan?.玩家 ? {玩家: byPlan.玩家} : {};
  const merged = {
    ...(face?.开局 ?? {}),
    ...planOverrides,
    ...playerOverride,
    ...(sealOptions ?? {}),
  };
  if (!merged.开局时间) {
    const prefix = decl.calendar?.前缀 ?? '纪元';
    const width = Number(decl.calendar?.年位数 ?? 4);
    const year = String(1).padStart(width, '0');
    merged.开局时间 = `${prefix}${year}年01月01日`;
  }
  if (!merged.玩家) {
    merged.玩家 = {模式: '自建', 档案: {}};
  }
  const protocol = createProtocol({catalog, decl});
  let state = protocol.seal(merged);
  const openingCommands = byPlan?.开场命令 ?? face?.开场命令;
  if (Array.isArray(openingCommands) && openingCommands.length > 0) {
    const applied = applyCommands(protocol, state, openingCommands);
    if (applied?.state) state = applied.state;
  }
  return {protocol, state};
}

async function checkWorldbook(filesJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {
    includeFixedRoots: options.includeFixedRoots !== false,
  });
  const result = await checkWorldbookCore(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
    sampling: options.sampling !== false,
  });
  return JSON.stringify(result);
}

async function compileAndRoute(filesJson, stateJson = '', inputText = '', optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const parsedState = parseOptionalJson(stateJson, null);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {
    includeFixedRoots: options.includeFixedRoots !== false,
  });
  const {catalog, decl, issues} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const errors = issues.filter(item => item.级别 === '错误');
  if (errors.length > 0) {
    throw new Error(errors.map(item => `${item.文件}：${item.说明}`).join('；'));
  }

  let protocol;
  let state;
  if (parsedState && typeof parsedState === 'object' && Object.keys(parsedState).length > 0) {
    protocol = createProtocol({catalog, decl});
    state = parsedState;
  } else {
    ({protocol, state} = resolveDefaultSealState(catalog, decl, mount.table, options.sealOptions));
  }

  const baseSettings = await readSettings(PROJECT_ROOT, {fs: mount.fs, path: mount.path, decl});
  const settings = options.settings ? {...baseSettings, ...options.settings} : baseSettings;
  const bundled = getBundledDefaults();
  const templates = {...bundled.templates, ...(options.templates ?? {})};
  const router = createRouter({
    catalog,
    decl,
    protocol,
    settings,
    templates,
    bookkeeping: options.bookkeeping === true,
  });

  const recentMessages = Array.isArray(options.recentMessages)
    ? options.recentMessages.map(item => (typeof item === 'string' ? item : String(item?.mes ?? '')))
    : [];
  const messages = inputText ? [...recentMessages, String(inputText)] : recentMessages;
  const {context, audit} = route(router, state, messages);
  const rendered = renderContext(context, options.tags);
  return JSON.stringify({state, context, audit, rendered});
}

async function previewContext(filesJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {includeFixedRoots: true});
  const bundled = getBundledDefaults();
  const result = await previewContextCore(WORLDBOOK_ROOT, {
    ...options,
    fs: mount.fs,
    path: mount.path,
    templates: {...bundled.templates, ...(options.templates ?? {})},
  });
  return JSON.stringify(result);
}

async function playInitSandbox(optionsJson = '{}') {
  const payload = parseOptionalJson(optionsJson, {}) ?? {};
  const bundled = getBundledDefaults();
  const hasSpecWrapper = payload && typeof payload === 'object' && Object.prototype.hasOwnProperty.call(payload, 'spec');
  const spec = hasSpecWrapper ? payload.spec : payload;
  const normalizedSpec =
    spec && typeof spec === 'object' && Object.keys(spec).length > 0
      ? spec
      : {开局时间: '纪元0001年01月01日', 标题: '自由沙盒'};
  const mergedDefaults = {
    ...bundled.defaults,
    ...(hasSpecWrapper && payload.defaults ? payload.defaults : {}),
  };
  const result = await initSandboxSession(normalizedSpec, {
    defaults: mergedDefaults,
    preferences: hasSpecWrapper ? payload.preferences : undefined,
    nowIso: hasSpecWrapper ? payload.nowIso : undefined,
  });
  return JSON.stringify(result);
}

async function playInitCard(filesJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const result = await initCardSession({files, ...options});
  return JSON.stringify(result);
}

async function playBuildContext(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const bundled = getBundledDefaults();
  const result = await buildPlayContext({
    ...payload,
    templates: {...bundled.templates, ...(payload.templates ?? {})},
  });
  return JSON.stringify(result);
}

async function playBuildBookkeeperPrompt(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const result = await buildPlayBookkeeperPrompt(payload);
  return JSON.stringify(result);
}

async function playCommitTurn(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const result = await commitPlayTurn(payload);
  return JSON.stringify(result);
}

function playRollback(payloadJson) {
  const payload = JSON.parse(payloadJson);
  return JSON.stringify(rollbackPlaySession(payload));
}

async function playExportToCanon(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const result = await exportPlayToCanon(payload);
  return JSON.stringify(result);
}

const METHODS = Object.freeze({
  checkWorldbook,
  compileAndRoute,
  previewContext,
  playInitSandbox,
  playInitCard,
  playBuildContext,
  playBuildBookkeeperPrompt,
  playCommitTurn,
  playRollback,
  playExportToCanon,
});

function formatError(error) {
  if (error && typeof error === 'object') {
    const name = error.name || 'Error';
    const message = error.message || String(error);
    const code = error.code ? `[${error.code}] ` : '';
    return `${code}${name}: ${message}`;
  }
  return String(error);
}

// 供 Rust 侧同步驱动异步 Promise 的统一调度入口。
function invoke(methodName, argsArray) {
  globalThis.__ygg_pending = true;
  globalThis.__ygg_result = null;
  globalThis.__ygg_error = null;
  const fn = METHODS[methodName];
  if (typeof fn !== 'function') {
    globalThis.__ygg_pending = false;
    globalThis.__ygg_error = `未知引擎方法：${String(methodName)}`;
    return;
  }
  Promise.resolve()
    .then(() => fn(...(Array.isArray(argsArray) ? argsArray : [])))
    .then(
      value => {
        globalThis.__ygg_result = typeof value === 'string' ? value : JSON.stringify(value);
        globalThis.__ygg_pending = false;
      },
      err => {
        globalThis.__ygg_error = formatError(err);
        globalThis.__ygg_pending = false;
      },
    );
}

globalThis.__ygg = Object.freeze({
  version: getBundledDefaults().engineVersion,
  ...METHODS,
  invoke,
});
