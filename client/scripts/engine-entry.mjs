// QuickJS 嵌入式桥接薄入口：单源导入 core/pure.mjs 与 adapter 纯静态模块，向宿主暴露纯 JSON 契约 API。
import {
  DEBUT_PREFIX,
  DEFAULT_PLAY_TEMPLATES,
  DEFAULT_SANDBOX_FILES,
  FIXED_ROOTS,
  analyzeEventTree,
  applyCommands,
  buildContinuationPatch,
  buildPlayBookkeeperPrompt,
  buildPlayContext,
  checkWorldbookCore,
  commitPlayTurn,
  compileWorldbook,
  createCalendar,
  createProtocol,
  createRouter,
  detectKind,
  exportPlayToCanon,
  extractChatSession,
  formatAsYaml,
  groupDisplayName,
  initCardSession,
  initSandboxSession,
  inspectPlayCast,
  isValidId,
  parseYaml,
  previewContextCore,
  readSettings,
  renderContext,
  resolveEffectiveProfile,
  resolveLocationChain,
  rollbackPlaySession,
  route,
  summarizePlayState,
  whatIf,
} from '../../core/pure.mjs';
import {locateBundleLiteralSpan, locateYggScript} from '../../adapter/bundle-locator.mjs';
import {repackCardInMemory, sanitizeCardV2} from '../../adapter/repack.mjs';

const PROJECT_ROOT = '/项目';
const WORLDBOOK_ROOT = `${PROJECT_ROOT}/世界书`;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i++) {
  B64_LOOKUP[B64_ALPHABET.charCodeAt(i)] = i;
}

function bytesToBase64(bytes) {
  const chunks = [];
  const blockLength = 3 * 4096;
  for (let start = 0; start < bytes.length; start += blockLength) {
    let text = '';
    const end = Math.min(bytes.length, start + blockLength);
    for (let i = start; i < end; i += 3) {
      const first = bytes[i];
      const second = i + 1 < bytes.length ? bytes[i + 1] : 0;
      const third = i + 2 < bytes.length ? bytes[i + 2] : 0;
      text +=
        B64_ALPHABET[first >>> 2] +
        B64_ALPHABET[((first & 3) << 4) | (second >>> 4)] +
        (i + 1 < bytes.length ? B64_ALPHABET[((second & 15) << 2) | (third >>> 6)] : '=') +
        (i + 2 < bytes.length ? B64_ALPHABET[third & 63] : '=');
    }
    chunks.push(text);
  }
  return chunks.join('');
}

function base64ToBytes(b64) {
  const clean = String(b64 ?? '').replace(/\s+/gu, '');
  if (!clean || clean.length % 4 !== 0) {
    throw new TypeError('Base64 格式不合法');
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let value = 0;
  let available = 0;
  let offset = 0;
  for (let i = 0; i < clean.length - padding; i++) {
    const code = clean.charCodeAt(i);
    const digit = code < 128 ? B64_LOOKUP[code] : -1;
    if (digit < 0) throw new TypeError('Base64 含非法字符');
    value = (value << 6) | digit;
    available += 6;
    if (available >= 8) {
      available -= 8;
      out[offset++] = (value >>> available) & 0xff;
    }
  }
  return out;
}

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

function normalizeProjectFilesMap(filesInput) {
  if (!filesInput || typeof filesInput !== 'object' || Array.isArray(filesInput)) {
    throw new Error('files 必须为“相对路径 → UTF-8 文本”对象映射');
  }
  const rawEntries = Object.entries(filesInput);
  const normalizedPairs = rawEntries.map(([key, content]) => {
    if (typeof content !== 'string') throw new Error(`文件内容必须为字符串：${key}`);
    const norm = normalizeRelativeFileKey(key.startsWith(`${PROJECT_ROOT}/`) ? key.slice(PROJECT_ROOT.length + 1) : key);
    return [norm, content];
  });
  const hasWorldbookPrefix = normalizedPairs.some(([key]) => key.startsWith('世界书/'));
  const out = {};
  for (const [key, content] of normalizedPairs) {
    const isProjectMeta =
      key === '卡面.yaml' ||
      key === 'yggdrasill.yaml' ||
      key.startsWith('世界书/') ||
      key.startsWith('作者资料/') ||
      key.startsWith('外观/') ||
      key.startsWith('小说/');
    const normalizedKey = hasWorldbookPrefix || isProjectMeta ? key : `世界书/${key}`;
    out[normalizedKey] = content;
  }
  return out;
}

/**
 * 基于内存 Map<string, string> 的虚拟文件系统适配器。
 * 自动兼容项目根相对路径与世界书根相对路径两种键风格。
 */
function createVirtualMount(filesInput, {includeFixedRoots = true} = {}) {
  const normalized = normalizeProjectFilesMap(filesInput);
  const table = new Map();
  for (const [key, content] of Object.entries(normalized)) {
    const fullPath = `${PROJECT_ROOT}/${key}`;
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

  return {fs, path: virtualPath, table, normalized};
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

function firstTextField(obj, preferredKeys = ['概况', '简介', '背景概况', '说明', '描述', '定位']) {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of preferredKeys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  for (const [key, val] of Object.entries(obj)) {
    if (key.endsWith('ID') || key === '名称' || key === '类型') continue;
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function summarizeValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return val.map(summarizeValue).filter(Boolean).join('、');
  if (typeof val === 'object') {
    return Object.entries(val)
      .map(([k, v]) => {
        const s = summarizeValue(v);
        return s ? `${k}：${s}` : '';
      })
      .filter(Boolean)
      .join('；');
  }
  return String(val);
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

/**
 * 导出只读浏览所需的精简世界图谱结构（事件树、边、世界线、角色组与分期档案、地点/条目库、当前状态快照）。
 */
async function inspectWorldGraph(filesJson, stateJson = '', optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const parsedState = parseOptionalJson(stateJson, null);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {includeFixedRoots: true});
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

  const analysis = analyzeEventTree(catalog, decl);
  const calendar = decl.calendar ? createCalendar(decl.calendar) : null;
  const readView = (() => {
    try {
      return protocol.createReadView(state);
    } catch {
      return null;
    }
  })();

  const sessionMeta = options.session ?? {
    saveId: options.saveId ?? 'default',
    title: options.title ?? '世界书',
    mode: 'card',
    living: true,
    currentFloor: Number(options.currentFloor ?? 0),
    preferences: {},
  };
  const playSummary = summarizePlayState(sessionMeta, state, catalog);
  const castResult = await inspectPlayCast({
    files: mount.normalized,
    session: sessionMeta,
    state,
  });

  // 世界线列表
  const activeWorldline = state?.开局?.世界线 ?? null;
  const worldlines = (catalog.worldlines ?? []).map(wl => ({
    id: wl.id,
    name: wl.内容?.名称 ?? wl.id,
    description: firstTextField(wl.内容, ['概述', '简介', '说明', '背景']),
    active: activeWorldline === wl.id,
  }));

  const worldlineEventMap = new Map();
  for (const wl of catalog.worldlines ?? []) {
    const listed = Array.isArray(wl.内容?.事件) ? wl.内容.事件 : [];
    for (const evId of listed) {
      if (!worldlineEventMap.has(evId)) worldlineEventMap.set(evId, []);
      worldlineEventMap.get(evId).push(wl.id);
    }
  }

  const timeOrderOf = text => {
    if (!calendar || typeof text !== 'string' || !text.trim()) return 0;
    try {
      const parsed = calendar.time(text.trim());
      return Array.isArray(parsed) ? Number(parsed[0] ?? 0) : 0;
    } catch {
      return 0;
    }
  };

  const presetEventIds = new Set(catalog.events.map(ev => ev.id));
  const stateEvents = state?.事件 && typeof state.事件 === 'object' ? state.事件 : {};

  const events = [];
  const edges = [];
  const edgeSeen = new Set();

  for (const ev of catalog.events) {
    const content = ev.内容 ?? {};
    const record = stateEvents[ev.id];
    const occurred = record?.状态 === 1;
    const earliestTime = content?.触发时间?.最早 ?? '';
    const latestTime = content?.触发时间?.最晚 ?? earliestTime;
    const refs = analysis.references.get(ev.id) ?? [];
    const preconditions = [
      ...new Set(refs.filter(ref => !ref.排斥 && typeof ref.事件ID === 'string' && presetEventIds.has(ref.事件ID)).map(ref => ref.事件ID)),
    ];
    for (const fromId of preconditions) {
      const key = `${fromId}->${ev.id}`;
      if (!edgeSeen.has(key)) {
        edgeSeen.add(key);
        edges.push({from: fromId, to: ev.id, kind: 'precondition'});
      }
    }
    const wlTag = content?.世界线 ? (Array.isArray(content.世界线) ? content.世界线 : [content.世界线]) : [];
    const evWorldlines = [...new Set([...(worldlineEventMap.get(ev.id) ?? []), ...wlTag])];

    events.push({
      id: ev.id,
      title: content.事件标题 ?? ev.id,
      summary: content.事件概要 ?? '',
      mainType: content.主类型 ?? '',
      tags: Array.isArray(content.标签) ? content.标签 : [],
      earliestTime,
      latestTime,
      actualTime: record?.实际时间 ?? null,
      timeOrder: timeOrderOf(record?.实际时间 ?? earliestTime),
      status: occurred ? 'occurred' : 'upcoming',
      branch: record?.分支 ?? content.默认分支 ?? null,
      branches: Array.isArray(content.分支)
        ? content.分支.map(b => ({
            id: b?.分支ID ?? '',
            condition: b?.分支条件 ?? '',
            outcome: b?.分支结果 ?? '',
          }))
        : [],
      participants: Array.isArray(record?.实际参与者)
        ? record.实际参与者
        : Array.isArray(content.核心参与者)
          ? content.核心参与者
          : [],
      locations: Array.isArray(content.地点) ? content.地点 : [],
      preconditions,
      worldlines: evWorldlines,
      isDynamic: false,
      isLatestAnchor: false,
    });
  }

  // 动态事件（热生长/游玩中产生，不在预设事件目录中）
  const dynamicEvents = [];
  for (const [evId, record] of Object.entries(stateEvents)) {
    if (evId.startsWith(DEBUT_PREFIX) || presetEventIds.has(evId)) continue;
    if (!record || typeof record !== 'object') continue;
    const actualTime = record.实际时间 ?? state?.世界?.当前时间 ?? '';
    dynamicEvents.push({
      id: evId,
      title: record.显示标题 ?? evId,
      summary: record.摘要 ?? '',
      mainType: '动态事件',
      tags: Array.isArray(record.关键词) ? record.关键词 : [],
      earliestTime: actualTime,
      latestTime: actualTime,
      actualTime,
      timeOrder: timeOrderOf(actualTime),
      status: 'dynamic',
      branch: record.分支 ?? null,
      branches: [],
      participants: Array.isArray(record.实际参与者) ? record.实际参与者 : [],
      locations: record.地点 ? [record.地点] : [],
      preconditions: [],
      worldlines: activeWorldline ? [activeWorldline] : [],
      isDynamic: true,
      isLatestAnchor: false,
    });
  }
  dynamicEvents.sort((a, b) => a.timeOrder - b.timeOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let i = 1; i < dynamicEvents.length; i++) {
    const fromId = dynamicEvents[i - 1].id;
    const toId = dynamicEvents[i].id;
    const key = `${fromId}->${toId}`;
    if (!edgeSeen.has(key)) {
      edgeSeen.add(key);
      edges.push({from: fromId, to: toId, kind: 'chronological'});
    }
  }
  events.push(...dynamicEvents);
  events.sort((a, b) => a.timeOrder - b.timeOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // 标记最新已发生/动态事件为当前锚点
  let latestAnchorIdx = -1;
  for (let i = 0; i < events.length; i++) {
    if (events[i].status === 'occurred' || events[i].status === 'dynamic') {
      latestAnchorIdx = i;
    }
  }
  if (latestAnchorIdx >= 0) {
    events[latestAnchorIdx].isLatestAnchor = true;
    events[latestAnchorIdx].status = 'current';
  }

  // 角色组与分期档案
  const characters = catalog.groups.map(group => {
    const runState = state?.角色?.[group.id] ?? {};
    const groupChoice = state?.开局?.角色组?.[group.id];
    const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
    let currentProfileId = null;
    if (readView) {
      try {
        const resolved = readView.resolveProfile(group.id);
        if (resolved?.结果 === '成立') currentProfileId = resolved.档案ID;
      } catch {
        // 忽略未启用角色组的档案解析
      }
    }
    const profileMetaById = new Map(
      (Array.isArray(group.内容?.档案) ? group.内容.档案 : []).map(item => [item?.档案ID, item]),
    );
    const profiles = (group.档案 ?? []).map(prof => {
      const effective = (() => {
        try {
          return resolveEffectiveProfile(group, prof.id, decl);
        } catch {
          return {基本信息: prof.基本信息 ?? group.基本信息, 角色印象: prof.角色印象};
        }
      })();
      const meta = profileMetaById.get(prof.id);
      return {
        id: prof.id,
        isDefault: Boolean(meta?.默认),
        isActive: currentProfileId === prof.id,
        basicInfo: effective?.基本信息 ?? prof.基本信息 ?? group.基本信息 ?? {},
        impression: effective?.角色印象 ?? prof.角色印象 ?? {},
      };
    });
    return {
      id: group.id,
      displayName,
      aliases: Array.isArray(group.内容?.别名) ? group.内容.别名 : [],
      category: group.内容?.分类 ?? '',
      rolePackage: group.内容?.角色包 ?? '',
      enabled: groupChoice?.启用 ?? Boolean(group.内容?.默认启用),
      present: runState?.在场 === true,
      alive: typeof runState?.存亡 === 'string' ? runState.存亡 : '存续',
      location: runState?.所在 ?? group.内容?.初始所在 ?? null,
      currentProfileId,
      profiles,
    };
  });

  // 条目库（地点、势力、装备及其他自定义库）
  const mapLibraryEntries = libName =>
    (catalog.entries?.[libName] ?? []).map(entry => ({
      id: entry.id,
      name: entry.内容?.名称 ?? entry.id,
      type: entry.内容?.类型 ?? '',
      parent: entry.上级 ?? null,
      summary: firstTextField(entry.内容),
      file: entry.文件,
      fields: entry.内容 ?? {},
    }));

  const locations = mapLibraryEntries('地点');
  const factions = mapLibraryEntries('势力');
  const equipments = mapLibraryEntries('装备');

  const worldTexts = (catalog.texts ?? []).map(item => ({
    file: item.文件,
    title: item.文件.replace(/\.[^.]+$/u, ''),
    summary: summarizeValue(item.内容),
    content: item.内容 ?? {},
  }));

  // 世界状态变量快照
  const worldVariables = {};
  for (const key of Object.keys(decl.variables?.世界 ?? {})) {
    if (state?.世界 && Object.prototype.hasOwnProperty.call(state.世界, key)) {
      worldVariables[key] = state.世界[key];
    }
  }
  const storyFlags = state?.世界?.剧情标记 && typeof state.世界.剧情标记 === 'object' ? state.世界.剧情标记 : {};
  const dynamicHooks = Array.isArray(state?.动态伏笔) ? state.动态伏笔 : [];

  return JSON.stringify({
    ok: true,
    currentTime: state?.世界?.当前时间 ?? '',
    currentLocation: state?.世界?.当前地点 ?? null,
    currentLocationChain: playSummary.当前地点链 ?? [],
    receipt: playSummary.落档回执 ?? '',
    worldline: activeWorldline,
    worldlines,
    events,
    edges,
    characters,
    locations,
    factions,
    equipments,
    worldTexts,
    stateSnapshot: {
      floor: sessionMeta.currentFloor ?? 0,
      worldVariables,
      storyFlags,
      dynamicHooks,
      recentEvents: playSummary.最近事件 ?? [],
      presentIds: playSummary.在场 ?? [],
      cast: castResult?.ok ? castResult.roles : [],
    },
  });
}

/**
 * 委托 core/canonize.mjs 提取外部 .jsonl 聊天记录并预览/应用续章补丁。
 */
async function extractAndCanonizeChat(filesJson, chatJsonlText, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {includeFixedRoots: true});
  const session = extractChatSession(chatJsonlText, {
    fromFloor: options.fromFloor ?? 0,
    ...(options.toFloor !== undefined ? {toFloor: options.toFloor} : {}),
  });

  const {catalog, decl, issues} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const errors = issues.filter(item => item.级别 === '错误');
  if (errors.length > 0) {
    throw new Error(errors.map(item => `${item.文件}：${item.说明}`).join('；'));
  }

  let targetState = session.latestRecord?.本局 ?? options.state ?? null;
  const extraWarnings = [];
  if (!targetState || targetState.开局?.已封卷 !== true) {
    const sealed = resolveDefaultSealState(catalog, decl, mount.table);
    targetState = sealed.state;
    if (!session.isYggdrasillChat) {
      extraWarnings.push('外部对话不含世界树状态快照，已基于当前世界书状态生成续章开局方案。');
    }
  }

  const prefixedFiles = {};
  for (const [key, content] of Object.entries(mount.normalized)) {
    if (key.startsWith('世界书/') || key === 'yggdrasill.yaml') {
      prefixedFiles[`${PROJECT_ROOT}/${key}`] = content;
    }
  }

  const faceRaw = mount.normalized['卡面.yaml'];
  const face = typeof faceRaw === 'string' ? parseYaml(faceRaw) : null;
  const patch = await buildContinuationPatch({
    catalog,
    decl,
    bundle: {
      root: WORLDBOOK_ROOT,
      files: prefixedFiles,
      planOpenings: face?.按方案,
      openingGreeting: face?.开场白,
    },
    state: targetState,
    messages: chatJsonlText,
    options: {
      planID: options.planID,
      adoptCustomPlayer: options.adoptCustomPlayer ?? false,
      promoteDynamicEvents: options.promoteDynamicEvents ?? true,
      fromFloor: options.fromFloor ?? 0,
      ...(options.toFloor !== undefined ? {toFloor: options.toFloor} : {}),
    },
  });

  const patchedRelative = Object.keys(patch.filesPatch ?? {}).map(k =>
    k.startsWith(`${PROJECT_ROOT}/`) ? k.slice(PROJECT_ROOT.length + 1) : k,
  );
  const deletedRelative = (patch.deletedFiles ?? []).map(k =>
    k.startsWith(`${PROJECT_ROOT}/`) ? k.slice(PROJECT_ROOT.length + 1) : k,
  );
  const combinedWarnings = [...extraWarnings, ...(patch.warnings ?? [])];

  if (!patch.ok) {
    return JSON.stringify({
      ok: false,
      applied: false,
      isYggdrasillChat: session.isYggdrasillChat,
      floorCount: session.floorCount,
      yggFloorCount: session.yggFloorCount,
      turnCount: session.turns.length,
      turnsPreview: session.turns.slice(-6),
      planID: patch.planID,
      patchedFiles: patchedRelative,
      deletedFiles: deletedRelative,
      warnings: combinedWarnings,
      conflicts: patch.conflicts ?? [],
      summary: patch.summary ?? {},
    });
  }

  let nextFiles = null;
  if (options.apply === true) {
    nextFiles = {...mount.normalized};
    for (const rel of deletedRelative) {
      delete nextFiles[rel];
    }
    for (const [fullPath, content] of Object.entries(patch.filesPatch ?? {})) {
      const rel = fullPath.startsWith(`${PROJECT_ROOT}/`) ? fullPath.slice(PROJECT_ROOT.length + 1) : fullPath;
      nextFiles[rel] = content;
    }
    if (patch.planID && patch.planOpening) {
      const nextFace = {
        ...(face ?? {
          卡ID: options.worldId ?? 'yggdrasill.canonized',
          卡版本: '1.0.0',
          名称: options.title ?? '合流世界',
          描述: '合流外部对话记录后的世界书。',
          开局: {方案: patch.planID, 玩家: patch.planOpening.玩家 ?? {模式: '自建', 档案: {}}},
          开场白: patch.planOpening.开场白 ?? '故事从这里继续。',
          开场命令: patch.planOpening.开场命令 ?? [],
        }),
        按方案: {
          ...(face?.按方案 ?? {}),
          [patch.planID]: {
            ...patch.planOpening,
            可选在场: patch.planOpening.可选在场 ?? [],
            必需角色组: patch.planOpening.必需角色组 ?? [],
          },
        },
      };
      nextFiles['卡面.yaml'] = formatAsYaml(nextFace);
    }
    const verifyMount = createVirtualMount(nextFiles, {includeFixedRoots: true});
    const checked = await checkWorldbookCore(WORLDBOOK_ROOT, {
      fs: verifyMount.fs,
      path: verifyMount.path,
      sampling: false,
    });
    if (checked.errors.length > 0) {
      return JSON.stringify({
        ok: false,
        applied: false,
        isYggdrasillChat: session.isYggdrasillChat,
        floorCount: session.floorCount,
        yggFloorCount: session.yggFloorCount,
        turnCount: session.turns.length,
        turnsPreview: session.turns.slice(-6),
        planID: patch.planID,
        patchedFiles: patchedRelative,
        deletedFiles: deletedRelative,
        warnings: [
          ...combinedWarnings,
          ...checked.errors.map(item => `${item.文件} [${item.规则}] ${item.说明}`),
        ],
        conflicts: patch.conflicts ?? [],
        summary: patch.summary ?? {},
      });
    }
  }

  return JSON.stringify({
    ok: true,
    applied: options.apply === true,
    isYggdrasillChat: session.isYggdrasillChat,
    floorCount: session.floorCount,
    yggFloorCount: session.yggFloorCount,
    turnCount: session.turns.length,
    turnsPreview: session.turns.slice(-6),
    planID: patch.planID,
    adoptedGroupID: patch.adoptedGroupID,
    promotedEventIDs: patch.promotedEventIDs ?? [],
    patchedFiles: patchedRelative,
    deletedFiles: deletedRelative,
    warnings: combinedWarnings,
    conflicts: patch.conflicts ?? [],
    summary: patch.summary ?? {},
    ...(nextFiles ? {files: nextFiles} : {}),
  });
}

function sanitizeCardText(raw) {
  return String(raw ?? '')
    .replace(/<\/?命令>/giu, '')
    .replace(/——+/gu, '，')
    .trim();
}

function makeSafeRoleId(rawName) {
  const cleaned = String(rawName ?? '')
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|.\s]+/gu, '')
    .trim();
  if (cleaned && isValidId(cleaned) && cleaned !== '玩家') {
    return cleaned.slice(0, 24);
  }
  return '主角同伴';
}

function extractStLorebookSummary(cardData) {
  const book = cardData?.character_book;
  if (!book || typeof book !== 'object') return '';
  const rawEntries = Array.isArray(book.entries)
    ? book.entries
    : book.entries && typeof book.entries === 'object'
      ? Object.values(book.entries)
      : [];
  const pieces = [];
  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;
    const enabled = typeof entry.enabled === 'boolean' ? entry.enabled : entry.disable !== true;
    if (!enabled) continue;
    const content = sanitizeCardText(entry.content);
    if (!content) continue;
    const label = sanitizeCardText(entry.comment || entry.name || '');
    pieces.push(label ? `${label}：${content}` : content);
    if (pieces.length >= 6) break;
  }
  return pieces.join('\n');
}

/**
 * 纯静态解析酒馆/世界树角色卡 JSON（零 eval、零动态执行）。
 */
async function unpackCardJson(cardJsonText) {
  let card;
  try {
    card = JSON.parse(cardJsonText);
  } catch (err) {
    throw new Error(`角色卡 JSON 解析失败：${err.message}`);
  }
  if (!card || typeof card !== 'object' || Array.isArray(card)) {
    throw new Error('角色卡 JSON 顶层须为对象');
  }

  // 1. 尝试识别世界树成品卡（纯静态定位 bundle_generated_default）
  try {
    const script = locateYggScript(card);
    const {value: bundle} = locateBundleLiteralSpan(script.content);
    if (bundle && typeof bundle === 'object' && bundle.files && typeof bundle.files === 'object') {
      const files = {};
      for (const [fullPath, content] of Object.entries(bundle.files)) {
        if (typeof content !== 'string') continue;
        const rel = fullPath.startsWith(`${PROJECT_ROOT}/`) ? fullPath.slice(PROJECT_ROOT.length + 1) : fullPath;
        if (rel.startsWith('作者资料/')) continue;
        files[rel] = content;
      }
      const data = card.data && typeof card.data === 'object' ? card.data : card;
      const title = String(data.name ?? card.name ?? bundle.manifest?.卡ID ?? '世界树世界').trim() || '世界树世界';
      const description = String(data.description ?? card.description ?? '').trim();
      const openingGreeting = String(bundle.openingGreeting ?? data.first_mes ?? card.first_mes ?? '').trim();

      if (!files['卡面.yaml']) {
        const faceObj = {
          卡ID: bundle.manifest?.卡ID ?? 'yggdrasill.imported',
          卡版本: bundle.manifest?.卡版本 ?? String(data.character_version || '1.0.0'),
          名称: title,
          描述: description || `${title}世界书。`,
          开局: bundle.opening ?? {开局时间: '纪元0001年01月01日'},
          开场白: openingGreeting || '故事从这里开始。',
          ...(Array.isArray(bundle.openingCommands) && bundle.openingCommands.length > 0
            ? {开场命令: bundle.openingCommands}
            : {}),
          ...(Array.isArray(bundle.openingOptionalPresent) && bundle.openingOptionalPresent.length > 0
            ? {可选在场: bundle.openingOptionalPresent}
            : {}),
          ...(Array.isArray(bundle.openingRequiredGroups) && bundle.openingRequiredGroups.length > 0
            ? {必需角色组: bundle.openingRequiredGroups}
            : {}),
          ...(bundle.planOpenings && Object.keys(bundle.planOpenings).length > 0
            ? {按方案: bundle.planOpenings}
            : {}),
        };
        files['卡面.yaml'] = formatAsYaml(faceObj);
      }

      const originCard = sanitizeCardV2(card);
      return JSON.stringify({
        ok: true,
        kind: 'yggdrasill',
        title,
        description,
        openingGreeting,
        files,
        originCard,
        manifest: bundle.manifest ?? null,
        worldbookHash: bundle.manifest?.世界书哈希 ?? null,
        programFingerprint: bundle.manifest?.程序指纹 ?? null,
      });
    }
  } catch (err) {
    // 非世界树卡回退至普通 SillyTavern 静态解析；若已匹配到世界树但校验失败则直接报错
    if (err?.code && err.code !== 'unpack.非世界树卡') {
      throw err;
    }
  }

  // 2. 普通 SillyTavern 角色卡（v1 / v2 / v3）纯静态转为最小世界树世界书
  const data =
    (card.spec === 'chara_card_v3' || card.spec === 'chara_card_v2') && card.data && typeof card.data === 'object'
      ? card.data
      : card.data && typeof card.data === 'object' && typeof card.data.name === 'string'
        ? card.data
        : card;

  const title = sanitizeCardText(data.name ?? card.name) || '导入角色卡';
  const description = sanitizeCardText(data.description ?? card.description);
  const personality = sanitizeCardText(data.personality ?? card.personality);
  const scenario = sanitizeCardText(data.scenario ?? card.scenario);
  const firstMes = sanitizeCardText(data.first_mes ?? card.first_mes);
  const loreSummary = extractStLorebookSummary(data);

  const overviewParts = [scenario, description, loreSummary].filter(Boolean);
  const overview = overviewParts.length ? overviewParts.join('\n\n') : `${title}的故事世界。`;
  const guidelineParts = [personality, sanitizeCardText(data.system_prompt ?? card.system_prompt)].filter(Boolean);

  const roleId = makeSafeRoleId(title);
  const bundled = getBundledDefaults();
  const spec = {
    标题: title,
    开局时间: '纪元0001年01月01日',
    世界概况: overview,
    ...(guidelineParts.length ? {扮演准则: guidelineParts.join('\n')} : {}),
    初始角色: [
      {
        id: roleId,
        显示名: title,
        出身: description ? description.slice(0, 120) : '来自导入角色卡的主要人物。',
        核心身份: [title],
      },
    ],
    初始场景: {
      在场: [roleId],
    },
    开场白: firstMes || `${title}的旅程即将展开。`,
  };

  const sandbox = await initSandboxSession(spec, {
    defaults: bundled.defaults,
  });
  if (!sandbox.ok) {
    throw new Error(`普通角色卡转换为世界树失败：${(sandbox.errors ?? []).join('；')}`);
  }

  const faceObj = {
    卡ID: `yggdrasill.st.${roleId}`,
    卡版本: String(data.character_version || '1.0.0'),
    名称: title,
    描述: description || `${title}（由普通酒馆角色卡静态导入）。`,
    开局: {
      开局时间: '纪元0001年01月01日',
      玩家: {模式: '自建', 档案: {}},
    },
    开场白: firstMes || `${title}的旅程即将展开。`,
  };
  const files = {
    ...sandbox.files,
    '卡面.yaml': formatAsYaml(faceObj),
  };

  return JSON.stringify({
    ok: true,
    kind: 'sillytavern',
    title,
    description: faceObj.描述,
    openingGreeting: faceObj.开场白,
    files,
    originCard: null,
    manifest: null,
    worldbookHash: null,
    programFingerprint: null,
    sandboxInit: sandbox,
  });
}

/**
 * 零 WASM 复用 adapter/repack.mjs::repackCardInMemory 与 core/sha256.mjs::embedCardInPng 导出标准 .png 成品卡。
 */
async function repackCardPng(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const baseCard = payload.baseCard ?? payload.card;
  if (!baseCard || typeof baseCard !== 'object') {
    throw new Error('repackCardPng 缺少 baseCard');
  }
  const normalized = normalizeProjectFilesMap(payload.files ?? {});
  const faceRaw = normalized['卡面.yaml'];
  const face = typeof faceRaw === 'string' ? parseYaml(faceRaw) : null;

  const repackFiles = {};
  for (const [key, content] of Object.entries(normalized)) {
    if (key.startsWith('世界书/') || key === 'yggdrasill.yaml') {
      repackFiles[`${PROJECT_ROOT}/${key}`] = content;
    }
  }
  // 成品卡文件表仅记录文件：若固定根目录为空，补齐检查器忽略的 .gitkeep 占位以保留目录结构
  const existingKeys = Object.keys(repackFiles);
  for (const fixedRoot of FIXED_ROOTS) {
    const prefix = `${WORLDBOOK_ROOT}/${fixedRoot}/`;
    if (!existingKeys.some(k => k.startsWith(prefix))) {
      repackFiles[`${prefix}.gitkeep`] = '';
    }
  }

  // 编译一次以获取合法默认开局时间与方案（特别适用于来源 B 空白卡壳）
  const mount = createVirtualMount(normalized, {includeFixedRoots: true});
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });

  const isTemplateShell = payload.isTemplateShell === true;
  let opening = payload.opening ? {...payload.opening} : undefined;
  let planOpenings = payload.planOpenings ? {...payload.planOpenings} : {};
  const faceOverrides = payload.faceOverrides ? {...payload.faceOverrides} : {};

  if (isTemplateShell) {
    const faceOpening = face?.开局 && typeof face.开局 === 'object' ? {...face.开局} : {};
    const stateOpening = payload.state?.开局 && typeof payload.state.开局 === 'object' ? payload.state.开局 : {};
    const prefix = decl.calendar?.前缀 ?? '纪元';
    const width = Number(decl.calendar?.年位数 ?? 4);
    const fallbackTime = `${prefix}${String(1).padStart(width, '0')}年01月01日`;

    const resolvedOpening = {
      ...faceOpening,
      ...(opening ?? {}),
    };
    if (!resolvedOpening.开局时间) {
      resolvedOpening.开局时间 = stateOpening.开局时间 || payload.state?.世界?.当前时间 || fallbackTime;
    }
    if (faceOpening.方案 && catalog.openingPlans.some(p => p.id === faceOpening.方案)) {
      resolvedOpening.方案 = faceOpening.方案;
    }
    const resolvedPlayer = faceOverrides.玩家 ?? resolvedOpening.玩家 ?? stateOpening.玩家 ?? {模式: '自建', 档案: {}};
    delete resolvedOpening.玩家;
    opening = resolvedOpening;

    const title = String(faceOverrides.名称 ?? payload.title ?? face?.名称 ?? '世界树世界').trim() || '世界树世界';
    const desc = String(faceOverrides.描述 ?? payload.description ?? face?.描述 ?? `${title}世界书。`).trim() || `${title}世界书。`;
    const greeting = sanitizeCardText(
      faceOverrides.开场白 ?? payload.openingGreeting ?? face?.开场白 ?? '故事从这里开始。',
    ) || '故事从这里开始。';

    faceOverrides.名称 = title;
    faceOverrides.描述 = desc;
    faceOverrides.开场白 = greeting;
    faceOverrides.玩家 = resolvedPlayer;
    if (face?.卡版本 && !faceOverrides.卡版本) {
      faceOverrides.卡版本 = String(face.卡版本);
    }

    if (face?.按方案 && typeof face.按方案 === 'object') {
      for (const [planId, entry] of Object.entries(face.按方案)) {
        if (!catalog.openingPlans.some(p => p.id === planId) || !entry || typeof entry !== 'object') continue;
        const cleanEntry = {};
        if (typeof entry.开场白 === 'string' && entry.开场白.trim()) {
          cleanEntry.开场白 = sanitizeCardText(entry.开场白);
        }
        if (Array.isArray(entry.开场命令)) cleanEntry.开场命令 = entry.开场命令;
        if (Array.isArray(entry.可选在场)) cleanEntry.可选在场 = entry.可选在场;
        if (Array.isArray(entry.必需角色组)) cleanEntry.必需角色组 = entry.必需角色组;
        if (entry.玩家 && typeof entry.玩家 === 'object') cleanEntry.玩家 = entry.玩家;
        planOpenings[planId] = cleanEntry;
      }
    }
  }

  const avatarPngBytes =
    typeof payload.avatarPngBase64 === 'string' && payload.avatarPngBase64.trim()
      ? base64ToBytes(payload.avatarPngBase64)
      : null;

  const result = await repackCardInMemory({
    card: baseCard,
    files: repackFiles,
    planOpenings,
    opening,
    faceOverrides,
    avatarPngBytes,
    skipSampling: payload.skipSampling !== false,
  });

  if (!result.ok) {
    return JSON.stringify(result);
  }

  return JSON.stringify({
    ok: true,
    pngBase64: result.pngBytes ? bytesToBase64(result.pngBytes) : null,
    cardJsonText: result.cardJsonText,
    manifest: result.manifest,
    summary: result.summary,
  });
}

function setNestedPath(obj, dotPath, value) {
  const parts = String(dotPath).split('.').filter(Boolean);
  if (!parts.length) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[parts.at(-1)] = value;
}

function getNestedPath(obj, dotPath) {
  const parts = String(dotPath).split('.').filter(Boolean);
  let cur = obj;
  for (const key of parts) {
    if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) {
      return undefined;
    }
    cur = cur[key];
  }
  return cur;
}

function deleteNestedPath(obj, dotPath) {
  const parts = String(dotPath).split('.').filter(Boolean);
  if (!parts.length) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur || typeof cur !== 'object') return;
    cur = cur[key];
  }
  if (cur && typeof cur === 'object') {
    delete cur[parts.at(-1)];
  }
}

/**
 * 热生长审阅卡片「轻改」：微调名称/概要/关键文本或数值字段并保持世界书 YAML 规范有效。
 */
async function applyGrowthEdit(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const files = normalizeProjectFilesMap(payload.files ?? {});
  const state = structuredClone(payload.state ?? {});
  const item = payload.item ?? {};
  const edits = payload.edits ?? {};

  const mount = createVirtualMount(files, {includeFixedRoots: true});
  const {decl} = await compileWorldbook(WORLDBOOK_ROOT, {fs: mount.fs, path: mount.path});

  const formatFile = (relPath, obj) => {
    const inner = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
    const kind = detectKind(inner, decl.libraries);
    return formatAsYaml(obj, {kind, libraries: decl.libraries});
  };

  if (item.kind === 'role') {
    const roleId = item.entityId;
    const groupFile = `世界书/角色/${roleId}/角色组.yaml`;
    const basicFile = `世界书/角色/${roleId}/基本信息.txt`;
    if (files[groupFile] && typeof edits.title === 'string' && edits.title.trim()) {
      const groupObj = parseYaml(files[groupFile]);
      groupObj.显示名 = edits.title.trim();
      files[groupFile] = formatFile(groupFile, groupObj);
    }
    if (files[basicFile]) {
      const basicObj = parseYaml(files[basicFile]);
      if (typeof edits.title === 'string' && edits.title.trim()) {
        basicObj.姓名 = edits.title.trim();
      }
      if (typeof edits.summary === 'string' && edits.summary.trim()) {
        basicObj.出身 = edits.summary.trim();
      }
      if (edits.fields && typeof edits.fields === 'object') {
        for (const [k, v] of Object.entries(edits.fields)) {
          if (k === '性别' || k === '种族' || k === '出身') {
            basicObj[k] = String(v).trim();
          }
        }
      }
      files[basicFile] = formatFile(basicFile, basicObj);
    }
  } else if (item.kind === 'location' || item.kind === 'faction' || item.kind === 'equipment') {
    const targetFile = (Array.isArray(item.filePaths) ? item.filePaths : []).find(p => Boolean(files[p]));
    if (!targetFile) {
      throw new Error(`未找到待轻改的目标文件（${item.entityId}）`);
    }
    const obj = parseYaml(files[targetFile]);
    if (typeof edits.title === 'string' && edits.title.trim()) {
      obj.名称 = edits.title.trim();
    }
    if (typeof edits.summary === 'string' && edits.summary.trim()) {
      const summaryKey = ['概况', '简介', '说明', '描述'].find(k => Object.prototype.hasOwnProperty.call(obj, k)) ?? '概况';
      obj[summaryKey] = edits.summary.trim();
    }
    if (edits.fields && typeof edits.fields === 'object') {
      for (const [k, v] of Object.entries(edits.fields)) {
        if (k.endsWith('ID')) continue;
        obj[k] = v;
      }
    }
    files[targetFile] = formatFile(targetFile, obj);
  } else if (item.kind === 'event') {
    const ev = state?.事件?.[item.entityId];
    if (ev && typeof ev === 'object') {
      if (typeof edits.title === 'string' && edits.title.trim()) {
        ev.显示标题 = edits.title.trim();
      }
      if (typeof edits.summary === 'string' && edits.summary.trim()) {
        ev.摘要 = edits.summary.trim();
      }
    }
  } else if (item.kind === 'state_change' && typeof item.statePath === 'string' && item.statePath) {
    if (Object.prototype.hasOwnProperty.call(edits, 'value')) {
      setNestedPath(state, item.statePath, edits.value);
    } else if (typeof edits.summary === 'string') {
      const raw = edits.summary.trim();
      const asNum = Number(raw);
      setNestedPath(state, item.statePath, raw !== '' && Number.isFinite(asNum) && /^-?\d+(\.\d+)?$/u.test(raw) ? asNum : raw);
    }
  }

  const verifyMount = createVirtualMount(files, {includeFixedRoots: true});
  const checked = await checkWorldbookCore(WORLDBOOK_ROOT, {
    fs: verifyMount.fs,
    path: verifyMount.path,
    sampling: false,
  });
  if (checked.errors.length > 0) {
    return JSON.stringify({
      ok: false,
      errors: checked.errors.map(e => `${e.文件} [${e.规则}] ${e.说明}`),
    });
  }
  return JSON.stringify({ok: true, files, state});
}

/**
 * 热生长审阅卡片「丢弃」：仅移除该条目产生的新增文件与状态增量，保留主叙事与其余有效变更。
 */
async function discardGrowthItem(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const files = normalizeProjectFilesMap(payload.files ?? {});
  const state = structuredClone(payload.state ?? {});
  const beforeState = payload.beforeState ?? null;
  const item = payload.item ?? {};

  const filePaths = Array.isArray(item.filePaths) ? item.filePaths : [];
  for (const rel of filePaths) {
    delete files[rel];
  }
  const movedFiles = Array.isArray(item.movedFiles) ? item.movedFiles : [];
  for (const move of [...movedFiles].reverse()) {
    if (move?.to && move?.from && Object.prototype.hasOwnProperty.call(files, move.to) && !Object.prototype.hasOwnProperty.call(files, move.from)) {
      files[move.from] = files[move.to];
      delete files[move.to];
    }
  }

  if (item.kind === 'role') {
    const roleId = item.entityId;
    if (state?.开局?.角色组) delete state.开局.角色组[roleId];
    if (state?.角色) delete state.角色[roleId];
    if (state?.事件 && typeof state.事件 === 'object') {
      for (const ev of Object.values(state.事件)) {
        if (Array.isArray(ev?.实际参与者)) {
          ev.实际参与者 = ev.实际参与者.filter(id => id !== roleId);
        }
      }
    }
    if (Array.isArray(state?.动态伏笔)) {
      for (const hook of state.动态伏笔) {
        if (Array.isArray(hook?.相关角色)) {
          hook.相关角色 = hook.相关角色.filter(id => id !== roleId);
        }
      }
    }
  } else if (item.kind === 'location') {
    const locId = item.entityId;
    if (state?.世界?.当前地点?.地标 === locId) {
      if (beforeState?.世界?.当前地点) {
        state.世界.当前地点 = structuredClone(beforeState.世界.当前地点);
      } else {
        delete state.世界.当前地点;
      }
    }
    if (state?.角色 && typeof state.角色 === 'object') {
      for (const [rid, rState] of Object.entries(state.角色)) {
        if (rState?.所在 === locId) {
          const prevLoc = beforeState?.角色?.[rid]?.所在;
          if (prevLoc !== undefined) rState.所在 = prevLoc;
          else delete rState.所在;
        }
      }
    }
  } else if (item.kind === 'event') {
    if (state?.事件 && item.entityId) {
      delete state.事件[item.entityId];
    }
  } else if (item.kind === 'state_change' && typeof item.statePath === 'string' && item.statePath) {
    const prevVal = beforeState ? getNestedPath(beforeState, item.statePath) : undefined;
    if (prevVal === undefined) {
      deleteNestedPath(state, item.statePath);
    } else {
      setNestedPath(state, item.statePath, structuredClone(prevVal));
    }
  }

  const verifyMount = createVirtualMount(files, {includeFixedRoots: true});
  const checked = await checkWorldbookCore(WORLDBOOK_ROOT, {
    fs: verifyMount.fs,
    path: verifyMount.path,
    sampling: false,
  });
  if (checked.errors.length > 0) {
    return JSON.stringify({
      ok: false,
      errors: checked.errors.map(e => `${e.文件} [${e.规则}] ${e.说明}`),
    });
  }
  return JSON.stringify({ok: true, files, state});
}

// ---------- NovelWriter 写作态纯 JS 引擎桥接（零重写核心算法） ----------

const PRIVATE_PROFILE_KEY_PATTERN = /(秘密|隐藏|隐秘|内心|底牌|弱点|阴谋|暗中|真实身份|深层动机|表现禁区)/u;

function escapeRegexLiteral(text) {
  return String(text ?? '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function stripNovelFiles(filesInput) {
  const normalized = normalizeProjectFilesMap(filesInput ?? {});
  const out = {};
  for (const [key, content] of Object.entries(normalized)) {
    if (key.startsWith('小说/')) continue;
    out[key] = content;
  }
  return out;
}

function sanitizeNonPovProfileObject(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitizeNonPovProfileObject);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (PRIVATE_PROFILE_KEY_PATTERN.test(k)) continue;
      out[k] = sanitizeNonPovProfileObject(v);
    }
    return out;
  }
  return value;
}

function resolveCalendarInterval(calendar, rawTime) {
  if (!calendar || typeof rawTime !== 'string' || !rawTime.trim()) return null;
  try {
    return calendar.time(rawTime.trim());
  } catch {
    return null;
  }
}

function buildWorldlineEventIndex(catalog) {
  const map = new Map();
  for (const wl of catalog.worldlines ?? []) {
    const listed = Array.isArray(wl.内容?.事件) ? wl.内容.事件 : [];
    for (const evId of listed) {
      if (!map.has(evId)) map.set(evId, new Set());
      map.get(evId).add(wl.id);
    }
  }
  for (const ev of catalog.events ?? []) {
    const wlTag = ev.内容?.世界线;
    if (!wlTag) continue;
    const list = Array.isArray(wlTag) ? wlTag : [wlTag];
    if (!map.has(ev.id)) map.set(ev.id, new Set());
    for (const id of list) {
      if (typeof id === 'string' && id) map.get(ev.id).add(id);
    }
  }
  return map;
}

async function resolveNovelAnchorSnapshot(filesInput, anchorInput = {}) {
  const cleanFiles = stripNovelFiles(filesInput);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const {catalog, decl, issues} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const errors = issues.filter(item => item.级别 === '错误');
  if (errors.length > 0) {
    throw new Error(errors.map(item => `${item.文件}：${item.说明}`).join('；'));
  }

  const calendar = decl.calendar ? createCalendar(decl.calendar) : null;
  const faceRaw = mount.table.get(`${PROJECT_ROOT}/卡面.yaml`);
  const face = typeof faceRaw === 'string' ? parseYaml(faceRaw) : null;
  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const worldlineIds = new Set((catalog.worldlines ?? []).map(wl => wl.id));
  const worldlineEventIndex = buildWorldlineEventIndex(catalog);

  const requestedWl = typeof anchorInput?.worldlineId === 'string' && anchorInput.worldlineId.trim()
    ? anchorInput.worldlineId.trim()
    : null;
  const anchorEventId = typeof anchorInput?.anchorEventId === 'string' && anchorInput.anchorEventId.trim()
    ? anchorInput.anchorEventId.trim()
    : null;
  const anchorEvent = anchorEventId ? eventMap.get(anchorEventId) ?? null : null;

  let resolvedWorldline = requestedWl && worldlineIds.has(requestedWl) ? requestedWl : null;
  if (!resolvedWorldline && anchorEventId) {
    const evWls = worldlineEventIndex.get(anchorEventId);
    if (evWls && evWls.size === 1) resolvedWorldline = [...evWls][0];
  }
  if (!resolvedWorldline && typeof face?.开局?.世界线 === 'string' && worldlineIds.has(face.开局.世界线)) {
    resolvedWorldline = face.开局.世界线;
  }

  let resolvedTime = null;
  if (typeof anchorInput?.anchorTime === 'string' && anchorInput.anchorTime.trim()) {
    const candidate = anchorInput.anchorTime.trim();
    if (!calendar || resolveCalendarInterval(calendar, candidate)) {
      resolvedTime = candidate;
    }
  }
  if (!resolvedTime && anchorEvent) {
    const candidate = anchorEvent.内容?.触发时间?.最晚 || anchorEvent.内容?.触发时间?.最早 || '';
    if (candidate && (!calendar || resolveCalendarInterval(calendar, candidate))) {
      resolvedTime = candidate;
    }
  }
  if (!resolvedTime && typeof face?.开局?.开局时间 === 'string' && face.开局.开局时间.trim()) {
    resolvedTime = face.开局.开局时间.trim();
  }
  if (!resolvedTime) {
    const prefix = decl.calendar?.前缀 ?? '纪元';
    const width = Number(decl.calendar?.年位数 ?? 4);
    resolvedTime = `${prefix}${String(1).padStart(width, '0')}年01月01日`;
  }

  // 清洗历史选择（What-If 分支覆写）
  const rawChoices = anchorInput?.historyChoices && typeof anchorInput.historyChoices === 'object'
    ? anchorInput.historyChoices
    : {};
  const validChoices = {};
  const excludedByChoice = new Set();
  const forcedBranches = [];
  for (const [evId, choice] of Object.entries(rawChoices)) {
    const ev = eventMap.get(evId);
    if (!ev || typeof choice !== 'string' || !choice.trim()) continue;
    const trimmed = choice.trim();
    if (trimmed === '未发生') {
      validChoices[evId] = '未发生';
      excludedByChoice.add(evId);
    } else if (Array.isArray(ev.内容?.分支) && ev.内容.分支.some(b => b?.分支ID === trimmed)) {
      validChoices[evId] = trimmed;
      forcedBranches.push({事件ID: evId, 分支ID: trimmed});
    }
  }

  const protocol = createProtocol({catalog, decl});
  const sealPayload = {
    开局时间: resolvedTime,
    ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
    ...(Object.keys(validChoices).length > 0 ? {历史选择: validChoices} : {}),
    玩家: {模式: '自建', 档案: {}},
  };

  let state;
  const warnings = [];
  try {
    state = protocol.seal(sealPayload);
  } catch (err) {
    warnings.push(`锚点封卷回退：${err?.message ?? String(err)}`);
    state = protocol.seal({
      开局时间: resolvedTime,
      ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
      玩家: {模式: '自建', 档案: {}},
    });
  }

  // 若显式提供 What-If 历史覆写且世界书存在事件，补充确定性 whatIf 推演摘要
  let whatIfDiff = null;
  if ((excludedByChoice.size > 0 || forcedBranches.length > 0) && (catalog.events?.length ?? 0) > 0) {
    try {
      const report = whatIf(catalog, decl, {
        ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
        排除: [...excludedByChoice],
        分支: forcedBranches,
      });
      if (!report?.异常?.some(item => item.级别 === '错误')) {
        whatIfDiff = {
          notOccurred: report.没发生 ?? [],
          newlyOccurred: report.新发生 ?? [],
          branchDifferences: report.分支不同 ?? [],
        };
      }
    } catch {
      // 忽略时间轴边界限制，保留封卷状态即可
    }
  }

  const anchorInterval = resolveCalendarInterval(calendar, resolvedTime);
  const anchorStart = anchorInterval ? anchorInterval[0] : null;
  const anchorEnd = anchorInterval ? anchorInterval[1] : null;
  const stateEvents = state?.事件 && typeof state.事件 === 'object' ? state.事件 : {};

  const occurredEvents = [];
  const futureEvents = [];
  const excludedBranchEvents = [];

  for (const ev of catalog.events ?? []) {
    const record = stateEvents[ev.id];
    const occurred = record?.状态 === 1;
    const evWls = worldlineEventIndex.get(ev.id);
    const incompatibleWorldline = Boolean(
      resolvedWorldline && evWls && evWls.size > 0 && !evWls.has(resolvedWorldline),
    );
    const earliest = ev.内容?.触发时间?.最早 ?? '';
    const latest = ev.内容?.触发时间?.最晚 ?? earliest;
    const earliestRange = resolveCalendarInterval(calendar, earliest);
    const isAfterAnchor = Boolean(
      anchorStart !== null && earliestRange && earliestRange[0] >= anchorStart,
    );

    if (excludedByChoice.has(ev.id) || incompatibleWorldline) {
      excludedBranchEvents.push({
        event: ev,
        reason: excludedByChoice.has(ev.id) ? 'what_if_excluded' : 'worldline_mismatch',
        earliestTime: earliest,
        latestTime: latest,
      });
    } else if (occurred) {
      occurredEvents.push({
        event: ev,
        record,
        actualTime: record?.实际时间 ?? earliest,
      });
    } else if (isAfterAnchor || !occurred) {
      futureEvents.push({
        event: ev,
        earliestTime: earliest,
        latestTime: latest,
        earliestStart: earliestRange ? earliestRange[0] : null,
      });
    }
  }

  occurredEvents.sort((a, b) => {
    const ra = resolveCalendarInterval(calendar, a.actualTime);
    const rb = resolveCalendarInterval(calendar, b.actualTime);
    const da = ra ? ra[0] : 0;
    const db = rb ? rb[0] : 0;
    return da - db || (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0);
  });

  const povGroupId = typeof anchorInput?.povGroupId === 'string' && anchorInput.povGroupId.trim()
    ? anchorInput.povGroupId.trim()
    : null;
  const povGroup = povGroupId ? (catalog.groups ?? []).find(g => g.id === povGroupId) ?? null : null;

  return {
    mount,
    catalog,
    decl,
    calendar,
    protocol,
    state,
    resolvedWorldline,
    resolvedTime,
    anchorStart,
    anchorEnd,
    anchorEvent,
    povGroup,
    povGroupId: povGroup ? povGroup.id : null,
    occurredEvents,
    futureEvents,
    excludedBranchEvents,
    whatIfDiff,
    warnings,
  };
}

function summarizeProfileForNovel(group, state, readView, decl, {isPov = false} = {}) {
  const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
  let profileId = null;
  try {
    const resolved = readView.resolveProfile(group.id);
    if (resolved?.结果 === '成立') profileId = resolved.档案ID;
  } catch {
    // 忽略未启用角色组的档案解析
  }
  const targetProfId = profileId ?? group.档案?.[0]?.id ?? null;
  let effective = null;
  if (targetProfId) {
    try {
      effective = resolveEffectiveProfile(group, targetProfId, decl);
    } catch {
      effective = null;
    }
  }
  let basicInfo = effective?.基本信息 ?? group.基本信息 ?? {};
  let impression = effective?.角色印象 ?? {};
  if (!isPov) {
    basicInfo = sanitizeNonPovProfileObject(basicInfo);
    impression = sanitizeNonPovProfileObject({
      ...(impression?.核心身份 ? {核心身份: impression.核心身份} : {}),
      ...(impression?.外貌特征 ? {外貌特征: impression.外貌特征} : {}),
      ...(impression?.气质印象 ? {气质印象: impression.气质印象} : {}),
      ...(impression?.言谈风格 ? {言谈风格: impression.言谈风格} : {}),
    });
  }
  const run = state?.角色?.[group.id] ?? {};
  const location = run?.所在 ?? group.内容?.初始所在 ?? null;
  const alive = typeof run?.存亡 === 'string' ? run.存亡 : '存续';
  const summaryParts = [
    firstTextField(basicInfo, ['出身', '核心身份', '外貌', '简介', '说明']),
    firstTextField(impression, ['核心身份', '气质印象', '外貌特征', '言谈风格']),
  ].filter(Boolean);
  return {
    id: group.id,
    displayName,
    aliases: Array.isArray(group.内容?.别名) ? group.内容.别名 : [],
    location,
    alive,
    isPov,
    profileId: targetProfId,
    summary: summaryParts.join('；').slice(0, 180),
    basicInfo,
    impression,
  };
}

/**
 * 构建 NovelWriter POV 零剧透续写上下文与只读「世界参考」事实清单。
 */
async function buildNovelPovContext(filesJson, anchorJson = '{}', draftContextJson = '{}') {
  const files = JSON.parse(filesJson);
  const anchor = parseOptionalJson(anchorJson, {}) ?? {};
  const draft = parseOptionalJson(draftContextJson, {}) ?? {};

  const snap = await resolveNovelAnchorSnapshot(files, anchor);
  const {
    mount,
    catalog,
    decl,
    calendar,
    protocol,
    state,
    resolvedWorldline,
    resolvedTime,
    povGroup,
    povGroupId,
    occurredEvents,
    futureEvents,
    excludedBranchEvents,
    whatIfDiff,
    warnings,
  } = snap;

  // 若指定了 POV 角色，在路由状态副本中将其置为在场以利用 core/router.mjs 精确路由其关联条目与历史
  const routingState = structuredClone(state);
  if (povGroupId) {
    if (!routingState.角色) routingState.角色 = {};
    routingState.角色[povGroupId] = {
      ...(routingState.角色[povGroupId] ?? {}),
      在场: true,
    };
  }

  const baseSettings = await readSettings(PROJECT_ROOT, {fs: mount.fs, path: mount.path, decl});
  const bundled = getBundledDefaults();
  const router = createRouter({
    catalog,
    decl,
    protocol,
    settings: baseSettings,
    templates: bundled.templates,
    bookkeeping: false,
  });

  const queryPieces = [
    String(anchor.sceneOutline ?? ''),
    String(draft.previousSummary ?? ''),
    String(draft.chapterTail ?? ''),
    String(draft.instruction ?? ''),
  ].filter(s => s.trim().length > 0);
  const routed = route(router, routingState, queryPieces);

  // 严格零剧透清洗：剥离未来事件（候选/待登记/回溯）与非本世界线事件
  const blockedEventIds = new Set([
    ...futureEvents.map(item => item.event.id),
    ...excludedBranchEvents.map(item => item.event.id),
  ]);
  const safeContext = structuredClone(routed.context ?? {});
  delete safeContext.协议;
  delete safeContext.回溯锚点;
  delete safeContext.回溯记忆;
  if (safeContext.事件 && typeof safeContext.事件 === 'object') {
    delete safeContext.事件.候选;
    delete safeContext.事件.待登记;
    if (Array.isArray(safeContext.事件.历史)) {
      safeContext.事件.历史 = safeContext.事件.历史.filter(item => !blockedEventIds.has(item?.事件ID));
      if (!safeContext.事件.历史.length) delete safeContext.事件.历史;
    }
    if (!Object.keys(safeContext.事件).length) delete safeContext.事件;
  }

  // POV 视点过滤：屏蔽非 POV 角色的私密/内心/隐藏字段
  const sanitizeRoutedChars = arr => {
    if (!Array.isArray(arr)) return arr;
    return arr.map(ch => {
      if (!ch || typeof ch !== 'object') return ch;
      if (povGroupId && ch.角色组ID === povGroupId) return ch;
      const cloned = structuredClone(ch);
      if (cloned.档案) cloned.档案 = sanitizeNonPovProfileObject(cloned.档案);
      return cloned;
    });
  };
  if (povGroupId) {
    if (Array.isArray(safeContext.在场角色)) {
      safeContext.在场角色 = sanitizeRoutedChars(safeContext.在场角色);
    }
    if (Array.isArray(safeContext.被提及角色)) {
      safeContext.被提及角色 = sanitizeRoutedChars(safeContext.被提及角色);
    }
  }

  const renderedWorld = renderContext(safeContext);
  const readView = protocol.createReadView(state);

  // 计算 POV 可见角色集合
  const mentionedText = queryPieces.join('\n');
  const povRelatedIds = new Set();
  if (povGroupId) {
    povRelatedIds.add(povGroupId);
    const povLoc = state?.角色?.[povGroupId]?.所在 ?? povGroup?.内容?.初始所在 ?? null;
    for (const item of occurredEvents) {
      const participants = Array.isArray(item.record?.实际参与者)
        ? item.record.实际参与者
        : Array.isArray(item.event.内容?.核心参与者)
          ? item.event.内容.核心参与者
          : [];
      if (participants.includes(povGroupId)) {
        for (const pid of participants) povRelatedIds.add(pid);
      }
    }
    for (const g of catalog.groups ?? []) {
      const gLoc = state?.角色?.[g.id]?.所在 ?? g.内容?.初始所在 ?? null;
      if (povLoc && gLoc && gLoc === povLoc) povRelatedIds.add(g.id);
    }
  }

  const visibleCharacters = [];
  let povCharacter = null;
  for (const group of catalog.groups ?? []) {
    const enabled = state?.开局?.角色组?.[group.id]?.启用 ?? Boolean(group.内容?.默认启用);
    if (!enabled) continue;
    const isPov = Boolean(povGroupId && group.id === povGroupId);
    const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
    const aliases = Array.isArray(group.内容?.别名) ? group.内容.别名 : [];
    const mentioned = [displayName, ...aliases].some(name => name && name.length >= 2 && mentionedText.includes(name));
    if (povGroupId && !isPov && !povRelatedIds.has(group.id) && !mentioned) {
      continue;
    }
    const card = summarizeProfileForNovel(group, state, readView, decl, {isPov});
    if (isPov) povCharacter = card;
    visibleCharacters.push(card);
  }
  visibleCharacters.sort((a, b) => (a.isPov === b.isPov ? 0 : a.isPov ? -1 : 1));

  const visibleOccurredEvents = occurredEvents.map(item => {
    const participants = Array.isArray(item.record?.实际参与者)
      ? item.record.实际参与者
      : Array.isArray(item.event.内容?.核心参与者)
        ? item.event.内容.核心参与者
        : [];
    const branch = (item.event.内容?.分支 ?? []).find(b => b?.分支ID === item.record?.分支);
    return {
      id: item.event.id,
      title: item.record?.显示标题 ?? item.event.内容?.事件标题 ?? item.event.id,
      time: item.actualTime,
      summary: branch?.分支结果 || item.event.内容?.事件概要 || '',
      participants,
      povParticipated: Boolean(povGroupId && participants.includes(povGroupId)),
    };
  });

  const povDisplayName = povCharacter ? povCharacter.displayName : '全知视角';
  const whatIfPremise = typeof anchor.whatIfPremise === 'string' ? anchor.whatIfPremise.trim() : '';

  const systemLines = [
    '你是一位严谨、细腻的中文长篇小说执笔助手。请严格遵循以下确定性世界书事实与视点约束进行续写，绝不吃书、绝不剧透未发生的未来事件。',
    '',
    '【写作锚点与硬约束】',
    `- 当前世界线：${resolvedWorldline ?? '主世界线'}`,
    `- 当前时间锚点：${resolvedTime}`,
    `- 叙事视点：${povGroupId ? `${povDisplayName}（限定 POV 视角：只描写该角色此时此刻亲见、亲闻与合乎其认知的事物，严禁越界揭露他人私密内心或尚未得知的隐秘）` : '全知视角（仍严格受当前时间锚点约束，不得提前剧透未来事件）'}`,
    '- 严禁提前剧透当前时间锚点之后尚未发生的历史/预设事件，严禁写出晚于当前时间锚点的日期或既定结局。',
    '- 输出纯小说正文段落，不要包含元评论、系统标签、JSON 或场外解释。',
  ];
  if (whatIfPremise) {
    systemLines.push(`- What-If 平行番外前提：${whatIfPremise}`);
  }
  if (whatIfDiff && (whatIfDiff.notOccurred.length > 0 || whatIfDiff.branchDifferences.length > 0)) {
    systemLines.push(
      `- 平行分支推演差异：未发生事件 ${whatIfDiff.notOccurred.join('、') || '无'}；分支改写 ${whatIfDiff.branchDifferences.map(d => `${d.事件ID}(${d.if分支})`).join('、') || '无'}`,
    );
  }
  if (typeof draft.writingStyle === 'string' && draft.writingStyle.trim()) {
    systemLines.push(`- 推荐文风：${draft.writingStyle.trim()}`);
  }

  systemLines.push('', '【已发生历史事件（锚点之前）】');
  if (visibleOccurredEvents.length > 0) {
    for (const ev of visibleOccurredEvents.slice(-12)) {
      const povTag = povGroupId && ev.povParticipated ? '（视点亲历）' : '';
      systemLines.push(`- [${ev.time}] ${ev.title}${povTag}${ev.summary ? `：${ev.summary}` : ''}`);
    }
  } else {
    systemLines.push('- 截至当前锚点，尚无已封卷的历史大事件。');
  }

  if (visibleCharacters.length > 0) {
    systemLines.push('', '【当前视点可见人物】');
    for (const ch of visibleCharacters.slice(0, 12)) {
      const tag = ch.isPov ? '（当前 POV）' : '';
      const loc = ch.location ? ` · 所在：${ch.location}` : '';
      const aliveTag = ch.alive !== '存续' ? ` · 状态：${ch.alive}` : '';
      systemLines.push(`- ${ch.displayName}${tag}${loc}${aliveTag}${ch.summary ? `：${ch.summary}` : ''}`);
    }
  }

  if (renderedWorld && renderedWorld.trim()) {
    systemLines.push('', '【世界书确定性路由参考（已剥离未来事件）】', renderedWorld.trim());
  }

  const userLines = [];
  if (typeof draft.branchTitle === 'string' && draft.branchTitle.trim()) {
    userLines.push(`所属分支：${draft.branchTitle.trim()}`);
  }
  if (typeof draft.chapterTitle === 'string' && draft.chapterTitle.trim()) {
    userLines.push(`当前章节：${draft.chapterTitle.trim()}`);
  }
  if (typeof anchor.sceneOutline === 'string' && anchor.sceneOutline.trim()) {
    userLines.push(`本章场景大纲：\n${anchor.sceneOutline.trim()}`);
  }
  if (typeof draft.previousSummary === 'string' && draft.previousSummary.trim()) {
    userLines.push(`前文提要：\n${draft.previousSummary.trim()}`);
  }
  if (typeof draft.chapterTail === 'string' && draft.chapterTail.trim()) {
    userLines.push(`当前正文末尾（请紧接下文自然续写）：\n${draft.chapterTail.trim()}`);
  }
  const instruction = typeof draft.instruction === 'string' && draft.instruction.trim()
    ? draft.instruction.trim()
    : '请紧接当前进度，按场景大纲与视点约束续写 400–800 字流畅细腻的小说正文。';
  userLines.push(`续写要求：${instruction}`);

  return JSON.stringify({
    ok: true,
    anchor: {
      worldlineId: resolvedWorldline,
      anchorTime: resolvedTime,
      anchorEventId: snap.anchorEvent?.id ?? null,
      povGroupId,
      povDisplayName,
      targetEventId: typeof anchor.targetEventId === 'string' && anchor.targetEventId.trim()
        ? anchor.targetEventId.trim()
        : null,
      sceneOutline: String(anchor.sceneOutline ?? ''),
      whatIfPremise,
    },
    excludedFutureEventCount: futureEvents.length,
    excludedFutureEventIds: futureEvents.map(item => item.event.id),
    excludedBranchEventCount: excludedBranchEvents.length,
    warnings,
    visibleFacts: {
      worldline: resolvedWorldline ?? '主世界线',
      currentTime: resolvedTime,
      calendarPattern: calendar?.pattern ?? '',
      povMode: povGroupId ? 'pov' : 'omniscient',
      povDisplayName,
      povCharacter,
      characters: visibleCharacters.slice(0, 24),
      occurredEvents: visibleOccurredEvents,
      locations: (catalog.entries?.地点 ?? []).slice(0, 20).map(loc => ({
        id: loc.id,
        name: loc.内容?.名称 ?? loc.id,
        parent: loc.上级 ?? null,
        summary: firstTextField(loc.内容),
      })),
      whatIfPremise,
      whatIfDiff,
    },
    messages: [
      {role: 'system', content: systemLines.join('\n')},
      {role: 'user', content: userLines.join('\n\n')},
    ],
  });
}

function extractMatchExcerpt(text, index, matchLength) {
  const start = Math.max(0, index - 18);
  const end = Math.min(text.length, index + matchLength + 24);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/gu, ' ')}${suffix}`;
}

/**
 * NovelWriter 防吃书校对：
 * - 第 1 层：确定性规则快检（零 LLM 延迟，必跑）；
 * - 第 2 层：可选 AI 深度防吃书校对提示词与 JSON Schema（兼容 prompt_json / json_schema）。
 */
async function checkNovelConsistency(filesJson, anchorJson = '{}', chapterText = '', optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const anchor = parseOptionalJson(anchorJson, {}) ?? {};
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const text = String(chapterText ?? '');

  const snap = await resolveNovelAnchorSnapshot(files, anchor);
  const {
    catalog,
    decl,
    calendar,
    state,
    resolvedWorldline,
    resolvedTime,
    anchorStart,
    anchorEnd,
    povGroupId,
    occurredEvents,
    futureEvents,
    excludedBranchEvents,
  } = snap;

  const deterministicIssues = [];
  let issueSeq = 1;
  const pushIssue = item => {
    deterministicIssues.push({
      id: `rule-${issueSeq++}`,
      source: 'deterministic',
      ...item,
    });
  };

  // 规则 1：提及锚点之后尚未发生的未来事件名称或 ID（未来剧透 / 时间倒挂）
  for (const item of futureEvents) {
    const ev = item.event;
    const title = String(ev.内容?.事件标题 ?? '').trim();
    const candidates = [...new Set([title, ev.id].filter(s => typeof s === 'string' && s.trim().length >= 2))];
    for (const term of candidates) {
      const idx = text.indexOf(term);
      if (idx >= 0) {
        pushIssue({
          severity: 'error',
          category: 'future_event',
          title: `提及尚未发生的未来事件「${title || ev.id}」`,
          matchedText: term,
          excerpt: extractMatchExcerpt(text, idx, term.length),
          evidence: `世界书事件「${ev.id}」最早触发时间为 ${item.earliestTime || '未定'}，在当前锚点（${resolvedTime}）尚未发生。`,
          suggestion: '移除该未发生事件的提前提及，或将本章时间锚点后移至事件发生之后。',
          entityId: ev.id,
        });
        break;
      }
    }
  }

  // 规则 2：提及与当前世界线/What-If 分支互斥或已排除的事件
  for (const item of excludedBranchEvents) {
    const ev = item.event;
    const title = String(ev.内容?.事件标题 ?? '').trim();
    const candidates = [...new Set([title, ev.id].filter(s => typeof s === 'string' && s.trim().length >= 2))];
    for (const term of candidates) {
      const idx = text.indexOf(term);
      if (idx >= 0) {
        const reasonDesc = item.reason === 'what_if_excluded'
          ? '已在当前 What-If 分支中设为「未发生」'
          : `不属于当前世界线（${resolvedWorldline ?? '主世界线'}）`;
        pushIssue({
          severity: 'error',
          category: 'excluded_branch_event',
          title: `提及分支互斥事件「${title || ev.id}」`,
          matchedText: term,
          excerpt: extractMatchExcerpt(text, idx, term.length),
          evidence: `事件「${ev.id}」${reasonDesc}，与本章绑定分支冲突。`,
          suggestion: '调整正文描写以忠实于当前分支前提，或检查分支历史选择配置。',
          entityId: ev.id,
        });
        break;
      }
    }
  }

  // 规则 3：扫描显式纪年日期（超前纪年或非法月日）
  if (calendar && decl.calendar?.前缀) {
    const prefix = decl.calendar.前缀;
    const digits = Number(decl.calendar.年位数 ?? 4);
    const monthCount = Number(decl.calendar.月数 ?? 12);
    const monthsDays = Array.isArray(decl.calendar.每月天数)
      ? decl.calendar.每月天数
      : Array(monthCount).fill(Number(decl.calendar.每月天数 ?? 30));
    const dateRegex = new RegExp(
      `${escapeRegexLiteral(prefix)}(前)?(\\d{1,11})年(?:(\\d{1,2})月(\\d{1,2})日)?`,
      'gu',
    );
    let match;
    while ((match = dateRegex.exec(text)) !== null) {
      const rawMatched = match[0];
      const isPre = Boolean(match[1]);
      const yearNum = Number(match[2]);
      const hasMd = match[3] !== undefined && match[4] !== undefined;
      const monthNum = hasMd ? Number(match[3]) : null;
      const dayNum = hasMd ? Number(match[4]) : null;

      if (hasMd && (monthNum < 1 || monthNum > monthCount || dayNum < 1 || dayNum > monthsDays[monthNum - 1])) {
        pushIssue({
          severity: 'warning',
          category: 'calendar_format',
          title: `纪年日期超出世界历法范围「${rawMatched}」`,
          matchedText: rawMatched,
          excerpt: extractMatchExcerpt(text, match.index, rawMatched.length),
          evidence: `本世界历法为 ${monthCount} 个月，第 ${monthNum} 月有效日数为 1–${monthsDays[monthNum - 1] ?? 0} 日。`,
          suggestion: '请核对世界书历法声明并修正月日数值。',
        });
        continue;
      }

      const paddedYear = String(yearNum).padStart(digits, '0');
      const normalizedDate = hasMd
        ? `${prefix}${isPre ? '前' : ''}${paddedYear}年${String(monthNum).padStart(2, '0')}月${String(dayNum).padStart(2, '0')}日`
        : `${prefix}${isPre ? '前' : ''}${paddedYear}年`;
      const interval = resolveCalendarInterval(calendar, normalizedDate);
      if (interval && anchorEnd !== null && anchorStart !== null) {
        if (interval[0] >= anchorEnd) {
          pushIssue({
            severity: 'error',
            category: 'future_date',
            title: `正文出现晚于锚点时间的日期「${rawMatched}」`,
            matchedText: rawMatched,
            excerpt: extractMatchExcerpt(text, match.index, rawMatched.length),
            evidence: `正文日期「${rawMatched}」（规范化 ${normalizedDate}）晚于本章时间锚点「${resolvedTime}」。`,
            suggestion: '修正日期或将本章的时间锚点推进至对应时间之后。',
          });
        }
      }
    }
  }

  // 规则 4：角色存亡 / 未出生 / 未启用状态冲突
  const anchorYear = calendar ? calendar.year(resolvedTime) : null;
  for (const group of catalog.groups ?? []) {
    const displayName = groupDisplayName(group, state) || group.内容?.显示名 || group.id;
    const aliases = Array.isArray(group.内容?.别名) ? group.内容.别名 : [];
    const terms = [...new Set([displayName, ...aliases].filter(s => typeof s === 'string' && s.trim().length >= 2))];
    let hitTerm = null;
    let hitIdx = -1;
    for (const term of terms) {
      const idx = text.indexOf(term);
      if (idx >= 0) {
        hitTerm = term;
        hitIdx = idx;
        break;
      }
    }
    if (!hitTerm) continue;

    const runState = state?.角色?.[group.id] ?? {};
    const alive = typeof runState?.存亡 === 'string' ? runState.存亡 : '存续';
    const enabled = state?.开局?.角色组?.[group.id]?.启用 ?? Boolean(group.内容?.默认启用);
    const birthRaw = group.基本信息?.出生年;
    const birthYear = calendar && typeof birthRaw === 'string' ? calendar.year(birthRaw) : null;

    if (alive === '已故' || alive === '退场') {
      pushIssue({
        severity: 'error',
        category: 'character_status',
        title: `角色「${displayName}」在当前锚点已处于「${alive}」状态`,
        matchedText: hitTerm,
        excerpt: extractMatchExcerpt(text, hitIdx, hitTerm.length),
        evidence: `在锚点时间 ${resolvedTime}，世界书角色「${group.id}」存亡状态为「${alive}」。`,
        suggestion: '若为回忆/追述请明确语境，否则避免将其作为在世角色直接互动。',
        entityId: group.id,
      });
    } else if (anchorYear !== null && birthYear !== null && birthYear > anchorYear) {
      pushIssue({
        severity: 'error',
        category: 'character_unborn',
        title: `角色「${displayName}」在当前锚点尚未出生`,
        matchedText: hitTerm,
        excerpt: extractMatchExcerpt(text, hitIdx, hitTerm.length),
        evidence: `角色「${group.id}」出生年为 ${birthRaw}，晚于当前锚点时间 ${resolvedTime}。`,
        suggestion: '请核对时间线与角色出生年份，避免跨时空吃书。',
        entityId: group.id,
      });
    } else if (!enabled) {
      pushIssue({
        severity: 'warning',
        category: 'character_disabled',
        title: `角色「${displayName}」在当前世界线未启用`,
        matchedText: hitTerm,
        excerpt: extractMatchExcerpt(text, hitIdx, hitTerm.length),
        evidence: `角色组「${group.id}」在当前封卷配置中处于停用状态。`,
        suggestion: '确认该角色是否应在当前世界线出场。',
        entityId: group.id,
      });
    }
  }

  // 第 2 层：AI 深度防吃书校对提示词与结构化 Schema
  const deepCheckSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'issues'],
    properties: {
      summary: {type: 'string'},
      issues: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['severity', 'category', 'title', 'excerpt', 'explanation', 'suggestion'],
          properties: {
            severity: {type: 'string', enum: ['error', 'warning', 'info']},
            category: {type: 'string'},
            title: {type: 'string'},
            excerpt: {type: 'string'},
            explanation: {type: 'string'},
            suggestion: {type: 'string'},
          },
        },
      },
    },
  };

  const occurredSummary = occurredEvents
    .slice(-15)
    .map(item => `- [${item.actualTime}] ${item.event.内容?.事件标题 ?? item.event.id}`)
    .join('\n');
  const futureSummary = futureEvents
    .slice(0, 20)
    .map(item => `- [${item.earliestTime}] ${item.event.内容?.事件标题 ?? item.event.id}`)
    .join('\n');
  const characterSummary = (catalog.groups ?? [])
    .slice(0, 24)
    .map(g => {
      const name = groupDisplayName(g, state) || g.内容?.显示名 || g.id;
      const run = state?.角色?.[g.id] ?? {};
      const alive = run?.存亡 ?? '存续';
      const loc = run?.所在 ?? g.内容?.初始所在 ?? '未知';
      return `- ${name}（ID:${g.id}，状态:${alive}，所在:${loc}）`;
    })
    .join('\n');

  const deepSystem = [
    '你是 Yggdrasill 小说防吃书语义校对审校员。请对照以下确定性世界书事实，审查小说正文是否存在人物性格/口吻走样、时空逻辑矛盾、POV 视点越界（全知泄密）、道具/地点/关系设定冲突或隐含剧透。',
    '若没有问题，请返回空 issues 数组并在 summary 中给出简短肯定评价。',
    '',
    `当前世界线：${resolvedWorldline ?? '主世界线'}`,
    `当前时间锚点：${resolvedTime}`,
    `叙事视点：${povGroupId ? `${povGroupId}（限定 POV）` : '全知视角'}`,
    anchor.whatIfPremise ? `What-If 假设前提：${anchor.whatIfPremise}` : '',
    '',
    '【已发生事件】',
    occurredSummary || '（无）',
    '',
    '【锚点之后尚未发生事件（正文中不可提前剧透）】',
    futureSummary || '（无）',
    '',
    '【主要人物当前状态】',
    characterSummary || '（无）',
  ].filter(Boolean).join('\n');

  const deepUser = [
    options.chapterTitle ? `章节标题：${options.chapterTitle}` : '',
    anchor.sceneOutline ? `场景大纲：${anchor.sceneOutline}` : '',
    '【待校对正文】',
    text || '（正文为空）',
  ].filter(Boolean).join('\n\n');

  const errorCount = deterministicIssues.filter(i => i.severity === 'error').length;
  const warningCount = deterministicIssues.filter(i => i.severity === 'warning').length;

  return JSON.stringify({
    ok: true,
    anchorTime: resolvedTime,
    worldlineId: resolvedWorldline,
    povGroupId,
    deterministicIssues,
    stats: {
      errorCount,
      warningCount,
      checkedFutureEvents: futureEvents.length,
      checkedExcludedEvents: excludedBranchEvents.length,
      checkedCharacters: (catalog.groups ?? []).length,
    },
    deepCheckMessages: [
      {role: 'system', content: deepSystem},
      {role: 'user', content: deepUser},
    ],
    deepCheckSchema,
  });
}

function stripPlayMetaTags(text) {
  return String(text ?? '')
    .replace(/<命令>[\s\S]*?<\/命令>/giu, '')
    .replace(/<\/?命令>/giu, '')
    .replace(/<世界状态>[\s\S]*?<\/世界状态>/giu, '')
    .trim();
}

/**
 * 读取指定游玩存档楼层，生成自动分章草案（plan）及润色改编为小说正文的流式 LLM messages。
 */
async function buildPlayToNovelPrompt(filesJson, playSessionJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const sessionData = parseOptionalJson(playSessionJson, {}) ?? {};
  const options = parseOptionalJson(optionsJson, {}) ?? {};

  const cleanFiles = stripNovelFiles(files);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const {catalog} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });

  const rawFloors = Array.isArray(sessionData)
    ? sessionData
    : Array.isArray(sessionData.floors)
      ? sessionData.floors
      : [];

  const normalizedFloors = rawFloors
    .map((fl, idx) => {
      const floorNum = Number.isFinite(Number(fl?.floor)) ? Number(fl.floor) : idx;
      const input = stripPlayMetaTags(fl?.input ?? '');
      const narration = stripPlayMetaTags(fl?.narration ?? '');
      const time = String(fl?.state?.世界?.当前时间 ?? fl?.time ?? '').trim();
      const landmark = String(fl?.state?.世界?.当前地点?.地标 ?? '').trim();
      const scene = String(fl?.state?.世界?.当前地点?.场景 ?? '').trim();
      const location = landmark && scene && scene !== landmark
        ? `${landmark} · ${scene}`
        : (landmark || scene || '');
      return {floor: floorNum, input, narration, time, location};
    })
    .filter(fl => fl.input.length > 0 || fl.narration.length > 0)
    .sort((a, b) => a.floor - b.floor);

  if (normalizedFloors.length === 0) {
    throw new Error('所选游玩存档中没有可改编的剧情楼层');
  }

  const minFloor = normalizedFloors[0].floor;
  const maxFloor = normalizedFloors[normalizedFloors.length - 1].floor;
  const fromFloor = Number.isFinite(Number(options.fromFloor)) ? Number(options.fromFloor) : minFloor;
  const toFloor = Number.isFinite(Number(options.toFloor)) ? Number(options.toFloor) : maxFloor;

  const selectedFloors = normalizedFloors.filter(fl => fl.floor >= fromFloor && fl.floor <= toFloor);
  if (selectedFloors.length === 0) {
    throw new Error(`楼层范围 ${fromFloor}–${toFloor} 内没有可用剧情记录`);
  }

  const maxPerChapter = Math.max(1, Math.min(12, Number(options.maxFloorsPerChapter ?? 4)));
  const plan = [];
  let bucket = [];

  const flushBucket = () => {
    if (!bucket.length) return;
    const idx = plan.length + 1;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    const locTitle = first.location ? first.location.split(' · ')[0] : '';
    const title = locTitle
      ? `第 ${idx} 章 · ${locTitle}`
      : `第 ${idx} 章 · 游历纪事（${first.floor}–${last.floor} 楼）`;
    const combinedChars = bucket.reduce((sum, item) => sum + item.input.length + item.narration.length, 0);
    const snippetSource = first.narration || first.input;
    plan.push({
      index: idx - 1,
      title,
      fromFloor: first.floor,
      toFloor: last.floor,
      floorCount: bucket.length,
      anchorTime: first.time,
      anchorLocation: first.location,
      summary: snippetSource.replace(/\s+/gu, ' ').slice(0, 72),
      charCount: combinedChars,
    });
    bucket = [];
  };

  for (const fl of selectedFloors) {
    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const locationChanged = prev.location && fl.location && prev.location.split(' · ')[0] !== fl.location.split(' · ')[0];
      if (bucket.length >= maxPerChapter || (locationChanged && bucket.length >= 2)) {
        flushBucket();
      }
    }
    bucket.push(fl);
  }
  flushBucket();

  const targetSectionIndex = Number.isFinite(Number(options.targetSectionIndex))
    ? Number(options.targetSectionIndex)
    : null;
  const activeSection = targetSectionIndex !== null && plan[targetSectionIndex]
    ? plan[targetSectionIndex]
    : {
        index: 0,
        title: plan[0].title,
        fromFloor: selectedFloors[0].floor,
        toFloor: selectedFloors[selectedFloors.length - 1].floor,
        floorCount: selectedFloors.length,
        anchorTime: selectedFloors[0].time,
        anchorLocation: selectedFloors[0].location,
        summary: plan[0].summary,
        charCount: selectedFloors.reduce((s, item) => s + item.input.length + item.narration.length, 0),
      };

  const activeFloors = selectedFloors.filter(
    fl => fl.floor >= activeSection.fromFloor && fl.floor <= activeSection.toFloor,
  );

  const overviewText = (catalog.texts ?? [])
    .slice(0, 3)
    .map(t => summarizeValue(t.内容))
    .filter(Boolean)
    .join('\n')
    .slice(0, 800);

  const style = typeof options.style === 'string' && options.style.trim()
    ? options.style.trim()
    : '温润克制的长篇文学叙事，衔接自然、节奏舒展';
  const povGroupId = typeof options.povGroupId === 'string' && options.povGroupId.trim()
    ? options.povGroupId.trim()
    : null;

  const systemPrompt = [
    '你是一位资深小说改编编辑，擅长将交互式跑团/角色扮演记录润色改编为流畅、完整、可直接出版的长篇小说章节。',
    '【改编准则】',
    '1. 忠实保留原记录中的人物言行、关键抉择、因果转折与世界书时间/地点状态，不得凭空篡改已发生的事实。',
    '2. 彻底去除交互式游戏的系统提示、选项列表、楼层标记、指令标签或第二人称操控感，融合成浑然一体的文学叙事。',
    `3. 叙事视角：${povGroupId ? `以「${povGroupId}」为核心视点` : '第三人称贴近主角视点'}。`,
    `4. 目标文风：${style}。`,
    '5. 直接输出润色后的章节正文（无需重复输出章节标题，不要附带任何编者注或说明）。',
    overviewText ? `\n【世界背景参考】\n${overviewText}` : '',
  ].filter(Boolean).join('\n');

  const transcript = activeFloors
    .map(fl => {
      const header = [`[第 ${fl.floor} 楼]`, fl.time, fl.location].filter(Boolean).join(' · ');
      const parts = [header];
      if (fl.input) parts.push(`玩家行动：${fl.input}`);
      if (fl.narration) parts.push(`场景与叙事：${fl.narration}`);
      return parts.join('\n');
    })
    .join('\n\n---\n\n');

  const userPrompt = [
    `改编区段：第 ${activeSection.fromFloor} 楼 至 第 ${activeSection.toFloor} 楼（共 ${activeFloors.length} 楼）`,
    `拟定章名：${activeSection.title}`,
    '以下为原始游玩记录，请将其润色改编为流畅连贯的小说正文：',
    '',
    transcript,
  ].join('\n');

  return JSON.stringify({
    ok: true,
    totalFloors: normalizedFloors.length,
    availableRange: {minFloor, maxFloor},
    range: {fromFloor: selectedFloors[0].floor, toFloor: selectedFloors[selectedFloors.length - 1].floor},
    plan,
    selectedSection: activeSection,
    messages: [
      {role: 'system', content: systemPrompt},
      {role: 'user', content: userPrompt},
    ],
  });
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
  inspectWorldGraph,
  extractAndCanonizeChat,
  unpackCardJson,
  repackCardPng,
  applyGrowthEdit,
  discardGrowthItem,
  buildNovelPovContext,
  checkNovelConsistency,
  buildPlayToNovelPrompt,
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
