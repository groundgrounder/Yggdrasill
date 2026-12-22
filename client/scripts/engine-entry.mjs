// QuickJS 嵌入式桥接薄入口：单源导入 core/pure.mjs 与 adapter 纯静态模块，向宿主暴露纯 JSON 契约 API。
import {
  CHAIN_FIELDS,
  CONFIRMATION_POLICIES,
  DEBUT_PREFIX,
  DECLARATION_FILES,
  DEFAULT_PLAY_TEMPLATES,
  DEFAULT_SANDBOX_FILES,
  EVENT_FIELDS,
  FIXED_ROOTS,
  GROUP_FIELDS,
  INITIALIZATION_MODES,
  OPENING_OPTION_FIELDS,
  OPENING_PLAN_FIELDS,
  POSITION_FIELDS,
  PROFILE_FIELDS,
  TEXT_CONTAINERS,
  WORLDLINE_FIELDS,
  analyzeEventTree,
  applyNovelSyncProposal,
  buildEpubDocumentEntries,
  buildNovelContext,
  buildNovelExportModel,
  buildNovelPlaySeed,
  buildNovelReviewPrompt,
  buildNovelSyncPrompt,
  buildPlayToNovelDraft,
  buildStPresetConvertPrompt,
  checkNovelConsistency as checkNovelConsistencyPure,
  compileNovelWorldbook,
  exportBuiltinPresetMarkdown,
  exportEventTreeMarkdown,
  extractNormsFiles,
  extractPlayTurnOptions,
  findNovelChapter,
  inspectProjectStatusCore,
  mergeStPresetEntriesMarkdown,
  normalizePlayPreferences,
  parseNormPresetMarkdown,
  parseNovelMarkdown,
  parseSillyTavernPreset,
  parseStPresetConvertResponse,
  renderNovelMarkdown,
  renderNovelText,
  resolveNovelNorms,
  resolvePlayNorms,
  scanNormsPool,
  scanNovelTree,
  stringifyNormPreset,
  stringifyNormsConfig,
  stringifyNovelMarkdown,
  updatePlayPreferences,
  validatePresetName,
  applyCommands,
  buildContinuationPatch,
  buildPlayBookkeeperPrompt,
  buildPlayContext,
  buildReferenceIndex,
  buildSpatialGraph,
  calibrateBasemapBounds,
  chainStructure,
  checkWorldbookCore,
  commitPlayTurn,
  compileWorldbook,
  computeLayerBasemapCanvas,
  conditionReferences,
  createCalendar,
  createProtocol,
  createRouter,
  deepEqual,
  detectKind,
  exportPlayToCanon,
  extractChatSession,
  formatAsYaml,
  formatBasemapBounds,
  formatDistance,
  formatDuration,
  formatWorldbookCore,
  formatYamlText,
  groupDisplayName,
  hasGroupBasicInfo,
  initCardSession,
  initSandboxSession,
  inspectPlayCast,
  isSafeBasemapRelFile,
  isValidId,
  migrateWorldbookProfilesCore,
  parseBasemapMeta,
  parseLengthValue,
  parseYaml,
  previewContextCore,
  querySpatialDistance,
  readSettings,
  recognizeWorldbookFile,
  renderContext,
  renderLocationSlice,
  resolveEffectiveInitialAbility,
  resolveEffectiveProfile,
  resolveLocationChain,
  rollbackPlaySession,
  route,
  sha256Hex,
  stringifyYaml,
  summarizePlayState,
  validateSafeSvg,
  validateSpatialDeclaration,
  whatIf,
} from '../../core/pure.mjs';
import {locateBundleLiteralSpan, locateYggScript} from '../../adapter/bundle-locator.mjs';
import {assertBundleWorldbookHash, repackCardInMemory, sanitizeCardV2} from '../../adapter/repack.mjs';

import {resolveDomain} from '../../core/fields.mjs';
import {buildWorldlineEventIndex, sanitizeNovelEventContext} from '../../core/novel-engine.mjs';
import {optionalPlayFloor, stripPlayMetaTags} from '../../core/novel-sync.mjs';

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
  basename(value) {
    const normalized = normalizeVirtualPath(value);
    const idx = normalized.lastIndexOf('/');
    return idx < 0 ? normalized : normalized.slice(idx + 1);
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
      key.startsWith('地图/') ||
      key.startsWith('外观/') ||
      key.startsWith('小说/') ||
      key.startsWith('规范/');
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

function attachExistingBinaryBasemaps(mount, existingBinaryPaths) {
  if (!Array.isArray(existingBinaryPaths)) return;
  for (const raw of existingBinaryPaths) {
    if (typeof raw !== 'string') continue;
    let norm;
    try {
      norm = normalizeRelativeFileKey(raw);
    } catch {
      continue;
    }
    if (!norm.startsWith('地图/')) continue;
    // SVG 绝不以二进制占位绕过，始终须走完整 UTF-8 安全校验
    if (/\.svg$/iu.test(norm)) continue;
    const fullPath = `${PROJECT_ROOT}/${norm}`;
    if (!mount.table.has(fullPath)) {
      mount.table.set(fullPath, new Uint8Array(0));
    }
  }
}

async function checkWorldbook(filesJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const mount = createVirtualMount(files, {
    includeFixedRoots: options.includeFixedRoots !== false,
  });
  attachExistingBinaryBasemaps(mount, options.existingBinaryPaths);
  const result = await checkWorldbookCore(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
    sampling: options.sampling !== false,
    checkBasemapFiles: options.checkBasemapFiles !== false,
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

function buildMergedNormsPool(payload = {}, fallbackFiles = null) {
  if (payload.normsPool) return payload.normsPool;
  const projectNorms = payload.normsFiles
    ?? (fallbackFiles ? extractNormsFiles(fallbackFiles).normsFiles : {});
  const globalNorms = payload.globalNormsFiles ?? null;
  if (!payload.normsFiles && !globalNorms && !fallbackFiles) return null;
  return scanNormsPool(projectNorms, {globalFiles: globalNorms});
}

async function playBuildContext(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const bundled = getBundledDefaults();
  const normsPool = buildMergedNormsPool(payload, payload.files ?? null);
  const result = await buildPlayContext({
    ...payload,
    ...(normsPool ? {normsPool} : {}),
    templates: {...bundled.templates, ...(payload.templates ?? {})},
  });
  return JSON.stringify(result);
}

async function playBuildBookkeeperPrompt(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const normsPool = buildMergedNormsPool(payload, payload.files ?? null);
  const result = await buildPlayBookkeeperPrompt({
    ...payload,
    ...(normsPool ? {normsPool} : {}),
  });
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

  const worldlineEventMap = buildWorldlineEventIndex(catalog);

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
    const evWorldlines = [...(worldlineEventMap.get(ev.id) ?? [])];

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

  // 开局方案列表（供客户端扮演开局弹窗读取）
  const faceRaw = mount.table.get(`${PROJECT_ROOT}/卡面.yaml`);
  const face = typeof faceRaw === 'string' ? parseYaml(faceRaw) : null;
  const defaultPlanId = typeof face?.开局?.方案 === 'string' ? face.开局.方案 : null;
  const openingPlans = (catalog.openingPlans ?? []).map(plan => {
    const content = plan.内容 ?? {};
    const byPlan = face?.按方案?.[plan.id];
    const defaultPlayer = byPlan?.玩家 ?? content.玩家 ?? face?.开局?.玩家 ?? null;
    const greeting = typeof byPlan?.开场白 === 'string'
      ? byPlan.开场白
      : typeof face?.开场白 === 'string'
        ? face.开场白
        : '';
    return {
      id: plan.id,
      title: typeof content.名称 === 'string' && content.名称.trim() ? content.名称.trim() : plan.id,
      summary: firstTextField(content, ['概述', '简介', '说明', '描述']),
      worldline: typeof content.世界线 === 'string' ? content.世界线 : (typeof face?.开局?.世界线 === 'string' ? face.开局.世界线 : null),
      startTime: typeof content.开局时间 === 'string' ? content.开局时间 : (typeof face?.开局?.开局时间 === 'string' ? face.开局.开局时间 : ''),
      defaultPlayer,
      greeting,
      isDefault: defaultPlanId === plan.id,
    };
  });

  return JSON.stringify({
    ok: true,
    currentTime: state?.世界?.当前时间 ?? '',
    currentLocation: state?.世界?.当前地点 ?? null,
    currentLocationChain: playSummary.当前地点链 ?? [],
    receipt: playSummary.落档回执 ?? '',
    worldline: activeWorldline,
    worldlines,
    openingPlans,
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
      checkBasemapFiles: false,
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
    if (bundle && typeof bundle === 'object') {
      assertBundleWorldbookHash(bundle);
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
    if (err?.code !== 'unpack.非世界树卡') {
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

  const singleLine = text => text.replace(/\s+/gu, ' ').trim();
  const roleTitle = singleLine(title);
  const roleId = makeSafeRoleId(roleTitle);
  const bundled = getBundledDefaults();
  const spec = {
    标题: title,
    开局时间: '纪元0001年01月01日',
    世界概况: overview,
    ...(guidelineParts.length ? {扮演准则: guidelineParts.join('\n')} : {}),
    初始角色: [
      {
        id: roleId,
        显示名: roleTitle,
        出身: singleLine(description).slice(0, 120).trimEnd() || '来自导入角色卡的主要人物。',
        核心身份: [roleTitle],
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

const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function writableStatePath(dotPath) {
  const parts = String(dotPath).split('.').filter(Boolean);
  if (parts.some(key => RESERVED_OBJECT_KEYS.has(key)))
    throw new Error('状态路径含保留字段');
  return parts;
}

function setNestedPath(obj, dotPath, value) {
  const parts = writableStatePath(dotPath);
  if (!parts.length) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!Object.hasOwn(cur, key) || !cur[key] || typeof cur[key] !== 'object') cur[key] = {};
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
  const parts = writableStatePath(dotPath);
  if (!parts.length) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur || typeof cur !== 'object' || !Object.hasOwn(cur, key)) return;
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
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {fs: mount.fs, path: mount.path});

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
    const targetFile = (Array.isArray(item.filePaths) ? item.filePaths : [])
      .find(p => Object.hasOwn(files, p) && Boolean(files[p]));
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
        if (RESERVED_OBJECT_KEYS.has(k)) {
          return JSON.stringify({ok: false, errors: ['轻改字段含保留字段']});
        }
        if (k.endsWith('ID')) continue;
        obj[k] = v;
      }
    }
    files[targetFile] = formatFile(targetFile, obj);
  } else if (item.kind === 'event') {
    const eventId = item.entityId;
    if (typeof eventId !== 'string' || RESERVED_OBJECT_KEYS.has(eventId)) {
      return JSON.stringify({ok: false, errors: ['轻改事件 ID 无效或使用了保留字段']});
    }
    const events = state.事件;
    const ev = events && Object.hasOwn(events, eventId) ? events[eventId] : undefined;
    if (ev && typeof ev === 'object') {
      if (catalog.events.some(event => event.id === eventId) && ev.状态 === 1
        && typeof edits.title === 'string' && edits.title.trim()) {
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

  return validateGrowthResult(files, state);
}

async function validateGrowthResult(files, state, verifyMount = createVirtualMount(files, {includeFixedRoots: true})) {
  const checked = await checkWorldbookCore(WORLDBOOK_ROOT, {
    fs: verifyMount.fs,
    path: verifyMount.path,
    sampling: false,
    checkBasemapFiles: false,
  });
  if (checked.errors.length > 0) {
    return JSON.stringify({
      ok: false,
      errors: checked.errors.map(e => `${e.文件} [${e.规则}] ${e.说明}`),
    });
  }
  try {
    const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, verifyMount);
    createProtocol({catalog, decl}).createReadView(state);
  } catch (error) {
    return JSON.stringify({ok: false, errors: [error.message]});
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
      delete state.事件[`${DEBUT_PREFIX}${roleId}`];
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
          if (!hook.相关角色.length) delete hook.相关角色;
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

  const referenceTypes = {role: '角色组', equipment: '装备', faction: '势力'};
  const referenceType = Object.hasOwn(referenceTypes, item.kind) ? referenceTypes[item.kind] : undefined;
  const verifyMount = createVirtualMount(files, {includeFixedRoots: true});
  if (referenceType) {
    const {decl} = await compileWorldbook(WORLDBOOK_ROOT, verifyMount);
    const id = item.entityId;
    for (const role of Object.values(state.角色 ?? {})) {
      if (item.kind === 'equipment' && Object.hasOwn(role.装备 ?? {}, id)) delete role.装备[id];
      discardGrowthReferences(role, {子字段: decl.variables.角色}, referenceType, id);
    }
    discardGrowthReferences(state.世界, {子字段: decl.variables.世界}, referenceType, id);
  }
  return validateGrowthResult(files, state, verifyMount);
}

function discardGrowthReferences(value, schema, type, id) {
  if (schema?.引用 === type) {
    if (Array.isArray(value)) {
      const next = value.filter(entry => entry !== id);
      return next.length ? next : undefined;
    }
    if (value === id) return undefined;
  }
  if (schema?.集合 && Array.isArray(value))
    return value.map(entry => discardGrowthReferences(entry, schema.集合, type, id)).filter(entry => entry !== undefined);
  if (value && typeof value === 'object' && (schema?.子字段 || schema?.映射)) {
    for (const [key, entry] of Object.entries(value)) {
      const next = schema.映射?.键?.引用 === type && key === id ? undefined
        : discardGrowthReferences(entry, schema.映射?.值 ?? schema.子字段?.[key], type, id);
      if (next === undefined) delete value[key];
      else value[key] = next;
    }
  }
  return value;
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
    if (key.startsWith('小说/') || key.startsWith('规范/')) continue;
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
    excludedByChoice.clear();
    forcedBranches.length = 0;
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
      resolvedWorldline && evWls && !evWls.has(resolvedWorldline),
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
  const routed = route(router, routingState, queryPieces.length ? [queryPieces.join('\n')] : []);

  // 严格零剧透清洗：剥离未来事件（候选/待登记/回溯）与非本世界线事件
  const blockedEventIds = new Set([
    ...futureEvents.map(item => item.event.id),
    ...excludedBranchEvents.map(item => item.event.id),
  ]);
  const safeContext = structuredClone(routed.context ?? {});
  delete safeContext.协议;
  delete safeContext.回溯锚点;
  delete safeContext.回溯记忆;
  sanitizeNovelEventContext(safeContext, state, blockedEventIds, povGroupId);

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
      worldline: resolvedWorldline ?? '',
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
  const fromFloor = optionalPlayFloor(options.fromFloor, minFloor);
  const toFloor = optionalPlayFloor(options.toFloor, maxFloor);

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

  const targetSectionIndex = optionalPlayFloor(options.targetSectionIndex);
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
  const hasNormsInputs = Boolean(
    options.normsPool ||
      options.normsFiles ||
      options.globalNormsFiles ||
      (typeof options.textNorms === 'string' && options.textNorms.trim()) ||
      (typeof options.stylePreset === 'string' && options.stylePreset.trim()) ||
      Object.keys(files ?? {}).some(k => k.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '').startsWith('规范/')),
  );
  const resolvedNorms = hasNormsInputs
    ? resolveNovelNorms(
        options.novelTree ?? (Object.keys(files ?? {}).some(k => k.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '').startsWith('小说/')) ? scanNovelTree(files) : null),
        options.branchId ?? null,
        buildMergedNormsPool(options, files),
        {
          textNorms: options.textNorms,
          stylePreset: options.stylePreset,
          writingStyle: options.style,
        },
      )
    : null;
  const resolvedStyleNote = resolvedNorms?.style?.note || style;
  const targetStyleLine = resolvedNorms?.style?.enabled
    ? (resolvedStyleNote
      ? `4. 目标文风：${resolvedNorms.style.active}（补充：${resolvedStyleNote}）。`
      : `4. 目标文风：${resolvedNorms.style.active}。`)
    : `4. 目标文风：${style}。`;

  const systemLines = [
    '你是一位资深小说改编编辑，擅长将交互式跑团/角色扮演记录润色改编为流畅、完整、可直接出版的长篇小说章节。',
    '【改编准则】',
    '1. 忠实保留原记录中的人物言行、关键抉择、因果转折与世界书时间/地点状态，不得凭空篡改已发生的事实。',
    '2. 彻底去除交互式游戏的系统提示、选项列表、楼层标记、指令标签或第二人称操控感，融合成浑然一体的文学叙事。',
    `3. 叙事视角：${povGroupId ? `以「${povGroupId}」为核心视点` : '第三人称贴近主角视点'}。`,
    targetStyleLine,
    '5. 直接输出润色后的章节正文（无需重复输出章节标题，不要附带任何编者注或说明）。',
    overviewText ? `\n【世界背景参考】\n${overviewText}` : '',
  ].filter(Boolean);
  if (resolvedNorms?.style?.enabled && resolvedNorms.style.content) {
    systemLines.push('', `【文风指引：${resolvedNorms.style.active}】`, resolvedNorms.style.content);
  }
  if (resolvedNorms?.textNorms?.enabled) {
    systemLines.push('', '【文本规范】', resolvedNorms.textNorms.content);
  }
  const systemPrompt = systemLines.join('\n');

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
    ...(resolvedNorms ? {norms: resolvedNorms} : {}),
    messages: [
      {role: 'system', content: systemPrompt},
      {role: 'user', content: userPrompt},
    ],
  });
}

// ---------- 第 4A 波：桌面世界树 IDE 语义桥接（100% 复用 core/pure.mjs） ----------

function ideCodepointCompare(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function createWritableVirtualMount(filesInput, {includeFixedRoots = true} = {}) {
  const base = createVirtualMount(filesInput, {includeFixedRoots});
  const {table} = base;

  const isVirtualDirectory = target => {
    if (target === '/' || target === PROJECT_ROOT || target === WORLDBOOK_ROOT) return true;
    if (includeFixedRoots && FIXED_ROOTS.some(fixed => target === `${WORLDBOOK_ROOT}/${fixed}`)) {
      return true;
    }
    const prefix = `${target.replace(/\/$/u, '')}/`;
    for (const key of table.keys()) {
      if (key.startsWith(prefix)) return true;
    }
    return false;
  };

  const statImpl = async targetPath => {
    const target = normalizeVirtualPath(targetPath);
    if (table.has(target)) {
      return {
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
        mode: 0o644,
      };
    }
    if (isVirtualDirectory(target)) {
      return {
        isFile: () => false,
        isDirectory: () => true,
        isSymbolicLink: () => false,
        mode: 0o755,
      };
    }
    throw makeEnoent(target);
  };

  const fs = {
    ...base.fs,
    stat: statImpl,
    lstat: statImpl,
    async writeFile(file, content) {
      const target = normalizeVirtualPath(file);
      const text = typeof content === 'string'
        ? content
        : new TextDecoder('utf-8').decode(content);
      table.set(target, text);
    },
    async unlink(file) {
      const target = normalizeVirtualPath(file);
      if (!table.has(target)) throw makeEnoent(target);
      table.delete(target);
    },
    async mkdir() {
      // 内存目录按文件前缀隐式存在
    },
  };

  return {...base, fs};
}

function toProjectRelPath(rawFile, normalizedFiles) {
  const raw = String(rawFile ?? '').replace(/\\/gu, '/').replace(/^\/+/u, '');
  if (!raw || raw === '.') return '';
  if (normalizedFiles && Object.prototype.hasOwnProperty.call(normalizedFiles, raw)) {
    return raw;
  }
  const prefixed = raw.startsWith('世界书/') ? raw : `世界书/${raw}`;
  if (normalizedFiles && Object.prototype.hasOwnProperty.call(normalizedFiles, prefixed)) {
    return prefixed;
  }
  if (raw === '卡面.yaml' || raw === 'yggdrasill.yaml' || raw.startsWith('世界书/')) {
    return raw;
  }
  return prefixed;
}

function findBestLineForDiagnostic(content, message) {
  if (typeof content !== 'string' || !content) return {line: 1, snippet: ''};
  const lines = content.split(/\r?\n/u);
  const text = String(message ?? '');

  // 1. 显式行号提取（如 "at line 12", "第 12 行", "line 12"）
  const explicitMatch = text.match(/(?:at\s+line|line|第)\s*(\d+)/iu);
  if (explicitMatch) {
    const parsed = Number.parseInt(explicitMatch[1], 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= lines.length) {
      return {line: parsed, snippet: lines[parsed - 1].trim().slice(0, 120)};
    }
  }

  // 2. 引号内字段名或实体 ID 匹配
  const quoted = [];
  for (const m of text.matchAll(/[“"'「]([^”"'」\r\n]{1,48})[”"'」]/gu)) {
    if (m[1]) quoted.push(m[1]);
  }
  for (const token of quoted) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(token)) {
        return {line: i + 1, snippet: lines[i].trim().slice(0, 120)};
      }
    }
  }

  // 3. 冒号前缀字段匹配（如 "触发时间：..."）
  const prefixMatch = text.match(/^([\u4e00-\u9fa5A-Za-z0-9_.\-]+)\s*[：:]/u);
  if (prefixMatch && prefixMatch[1]) {
    const fieldName = prefixMatch[1].split('.')[0];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(`${fieldName}:`) || lines[i].includes(`${fieldName}：`)) {
        return {line: i + 1, snippet: lines[i].trim().slice(0, 120)};
      }
    }
  }

  return {line: 1, snippet: (lines[0] ?? '').trim().slice(0, 120)};
}

function findSymbolLine(content, symbolType, symbolId) {
  if (typeof content !== 'string' || !content) return 1;
  const lines = content.split(/\r?\n/u);
  if (symbolType === '档案') {
    const profId = String(symbolId ?? '').includes(':')
      ? String(symbolId).split(':').slice(1).join(':')
      : String(symbolId ?? '');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('档案ID') && lines[i].includes(profId)) {
        return i + 1;
      }
    }
  }
  if (symbolType === '剧情标记') {
    const markKey = `${symbolId}:`;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trimStart().startsWith(markKey)) return i + 1;
    }
  }
  if (symbolType === '开局选项') {
    const idx = Number.parseInt(String(symbolId ?? '1'), 10);
    let seen = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*-\s+/u.test(lines[i])) {
        seen += 1;
        if (seen === idx) return i + 1;
      }
    }
  }
  const preferredKeys = ['事件标题:', '事件ID:', '显示名:', '名称:', '地点ID:', '势力ID:', '装备ID:', '概述:'];
  for (const key of preferredKeys) {
    for (let i = 0; i < Math.min(lines.length, 20); i++) {
      if (lines[i].trimStart().startsWith(key)) return i + 1;
    }
  }
  return 1;
}

function computeWorldbookHash(normalizedFiles) {
  const keys = Object.keys(normalizedFiles)
    .filter(k => k.startsWith('世界书/'))
    .sort(ideCodepointCompare);
  const encoder = new TextEncoder();
  const parts = keys.map(k => `${k}\0${normalizedFiles[k]}\0`);
  return sha256Hex(encoder.encode(parts.join('\n')));
}

function mapDiagnosticSeverity(level) {
  if (level === '错误' || level === 'error') return 'error';
  if (level === '警告' || level === 'warning') return 'warning';
  return 'hint';
}

/**
 * 全量 IDE 项目语义巡检：
 * - 自动忽略 小说/
 * - 委托 checkWorldbookCore、compileWorldbook 与 buildReferenceIndex
 * - 返回结构化 diagnostics、symbols、references 与 summary
 */
async function ideInspectProject(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  attachExistingBinaryBasemaps(mount, options.existingBinaryPaths);

  const [checkResult, compiledResult] = await Promise.all([
    checkWorldbookCore(WORLDBOOK_ROOT, {
      fs: mount.fs,
      path: mount.path,
      sampling: options.sampling === true,
    }),
    compileWorldbook(WORLDBOOK_ROOT, {
      fs: mount.fs,
      path: mount.path,
    }),
  ]);

  const {catalog, decl, issues: compileIssues} = compiledResult;
  const refIndex = buildReferenceIndex(catalog, decl, {issues: compileIssues});

  // 汇总诊断
  const allRawIssues = [
    ...(Array.isArray(checkResult.errors) ? checkResult.errors : []),
    ...(Array.isArray(checkResult.hints) ? checkResult.hints : []),
  ];
  const diagnostics = allRawIssues.map((item, idx) => {
    const file = toProjectRelPath(item.文件, mount.normalized);
    const content = file ? (mount.normalized[file] ?? '') : '';
    const loc = findBestLineForDiagnostic(content, item.说明);
    return {
      id: `diag-${idx + 1}`,
      severity: mapDiagnosticSeverity(item.级别),
      levelLabel: String(item.级别 ?? '提示'),
      file,
      line: loc.line,
      rule: String(item.规则 ?? ''),
      message: String(item.说明 ?? ''),
      snippet: loc.snippet,
    };
  });

  // 构建符号元信息索引（用于名称与摘要）
  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const chainMap = new Map((catalog.chains ?? []).map(ch => [ch.id, ch]));
  const groupMap = new Map((catalog.groups ?? []).map(g => [g.id, g]));
  const worldlineMap = new Map((catalog.worldlines ?? []).map(w => [w.id, w]));
  const planMap = new Map((catalog.openingPlans ?? []).map(p => [p.id, p]));
  const entryMap = new Map();
  for (const [lib, entries] of Object.entries(catalog.entries ?? {})) {
    for (const entry of entries ?? []) {
      entryMap.set(`${lib}:${entry.id}`, {lib, entry});
    }
  }

  const symbolByKey = new Map();
  const symbols = (refIndex.objects ?? []).map(obj => {
    const key = String(obj.对象键 ?? '');
    const type = String(obj.类型 ?? '');
    const id = String(obj.ID ?? '');
    const file = toProjectRelPath(obj.定义文件, mount.normalized);
    const content = file ? (mount.normalized[file] ?? '') : '';
    const line = findSymbolLine(content, type, id);
    let name = id;
    let summary = '';
    let library = null;
    let groupId = null;

    if (type === '事件') {
      const ev = eventMap.get(id);
      name = ev?.内容?.事件标题 ?? id;
      summary = ev?.内容?.事件概要 ?? '';
    } else if (type === '事件串') {
      const ch = chainMap.get(id);
      name = id;
      summary = ch?.内容?.概述 ?? '';
    } else if (type === '角色组') {
      const g = groupMap.get(id);
      name = g?.内容?.显示名 ?? id;
      summary = [g?.内容?.角色包, g?.内容?.分类, g?.内容?.初始所在].filter(Boolean).join(' · ');
    } else if (type === '档案') {
      const parts = id.split(':');
      groupId = parts[0] ?? null;
      const profId = parts.slice(1).join(':');
      const g = groupId ? groupMap.get(groupId) : null;
      name = profId || id;
      summary = g ? `${g.内容?.显示名 ?? g.id}的分期档案` : '';
    } else if (type === '条目') {
      const found = entryMap.get(id);
      if (found) {
        library = found.lib;
        name = found.entry.内容?.名称 ?? found.entry.id;
        summary = firstTextField(found.entry.内容);
      }
    } else if (type === '剧情标记') {
      const mark = decl.marks?.[id];
      name = id;
      summary = typeof mark === 'string' ? mark : firstTextField(mark, ['说明', '简介', '类型']);
    } else if (type === '世界线') {
      const wl = worldlineMap.get(id);
      name = wl?.内容?.名称 ?? id;
      summary = wl?.内容?.概述 ?? firstTextField(wl?.内容);
    } else if (type === '开局方案') {
      const pl = planMap.get(id);
      name = id;
      summary = pl?.内容?.概述 ?? '';
    } else if (type === '开局选项') {
      const optIdx = Number.parseInt(id, 10) - 1;
      const opt = catalog.openingOptions?.内容?.选项?.[optIdx];
      name = opt?.问题 ?? `开局选项 #${id}`;
      summary = opt?.事件ID ? `关联事件：${opt.事件ID}` : '';
    }

    const shortId = type === '条目' || type === '档案'
      ? (id.includes(':') ? id.split(':').slice(1).join(':') : id)
      : id;

    const sym = {
      key,
      type,
      id,
      shortId,
      name: String(name || id),
      file,
      line,
      summary: String(summary || '').slice(0, 120),
      library,
      groupId,
    };
    symbolByKey.set(key, sym);
    return sym;
  });

  const references = (refIndex.references ?? []).map(ref => {
    const sourceFile = toProjectRelPath(ref.来源文件, mount.normalized);
    const targetFile = ref.目标文件 ? toProjectRelPath(ref.目标文件, mount.normalized) : '';
    const targetSym = symbolByKey.get(ref.目标对象);
    const rawTarget = String(ref.目标对象 ?? '');
    const colonIdx = rawTarget.indexOf(':');
    const targetId = colonIdx >= 0 ? rawTarget.slice(colonIdx + 1) : rawTarget;
    return {
      sourceKey: String(ref.来源对象 ?? ''),
      sourceType: String(ref.来源类型 ?? ''),
      sourceFile,
      targetKey: rawTarget,
      targetType: String(ref.目标类型 ?? ''),
      targetId,
      targetShortId: targetSym?.shortId ?? (targetId.includes(':') ? targetId.split(':').slice(1).join(':') : targetId),
      targetFile: targetSym?.file ?? targetFile,
      targetLine: targetSym?.line ?? 1,
      field: String(ref.字段 ?? ''),
      kind: String(ref.引用种类 ?? ''),
      polarity: ref.极性 ?? null,
    };
  });

  const errorCount = diagnostics.filter(d => d.severity === 'error').length;
  const warningCount = diagnostics.filter(d => d.severity === 'warning').length;
  const hintCount = diagnostics.filter(d => d.severity === 'hint').length;

  return JSON.stringify({
    ok: true,
    diagnostics,
    symbols,
    references,
    summary: {
      fileCount: Object.keys(mount.normalized).length,
      worldbookFileCount: checkResult.summary?.文件 ?? 0,
      errorCount,
      warningCount,
      hintCount,
      symbolCount: symbols.length,
      referenceCount: references.length,
      worldbookHash: computeWorldbookHash(mount.normalized),
    },
  });
}

/**
 * 全库规范格式化（委托 core/format-core.mjs::formatWorldbookCore）。
 * 默认 dryRun=true 先预览逐文件 Diff；write=true 时额外输出待写入的新文本映射。
 */
async function ideFormatWorldbook(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const dryRun = options.write === true ? false : (options.dryRun !== false);
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createWritableVirtualMount(cleanFiles, {includeFixedRoots: true});
  const beforeMap = new Map(mount.table.entries());

  const coreResult = await formatWorldbookCore(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
    write: true,
  });

  const files = [];
  const updatedFiles = {};
  for (const entry of coreResult.文件 ?? []) {
    const projectPath = `世界书/${entry.文件}`;
    const fullVirtual = `${PROJECT_ROOT}/${projectPath}`;
    const before = beforeMap.get(fullVirtual) ?? '';
    const after = mount.table.get(fullVirtual) ?? before;
    const changed = before !== after;
    if (changed) {
      updatedFiles[projectPath] = after;
    }
    files.push({
      path: projectPath,
      changed,
      status: entry.状态,
      error: entry.解析异常 ?? null,
      before,
      after,
    });
  }

  return JSON.stringify({
    ok: true,
    dryRun,
    summary: {
      totalFiles: coreResult.项目?.文件 ?? files.length,
      changedFiles: Object.keys(updatedFiles).length,
      errorCount: coreResult.项目?.异常 ?? 0,
    },
    anomalies: coreResult.异常 ?? [],
    files,
    updatedFiles,
  });
}

/**
 * 全库角色分期档案分层迁移（委托 core/migrate-core.mjs::migrateWorldbookProfilesCore）。
 */
async function ideMigrateProfiles(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const dryRun = options.write === true ? false : (options.dryRun !== false);
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createWritableVirtualMount(cleanFiles, {includeFixedRoots: true});
  const beforeMap = new Map(mount.table.entries());

  const coreResult = await migrateWorldbookProfilesCore(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
    write: true,
    multiOnly: options.multiOnly === true,
  });

  const diffs = [];
  const updatedFiles = {};
  const deletedFiles = [];

  const allVirtualPaths = new Set([...beforeMap.keys(), ...mount.table.keys()]);
  const sortedPaths = [...allVirtualPaths].sort(ideCodepointCompare);
  for (const fullVirtual of sortedPaths) {
    if (!fullVirtual.startsWith(`${PROJECT_ROOT}/`)) continue;
    const relPath = fullVirtual.slice(PROJECT_ROOT.length + 1);
    const existedBefore = beforeMap.has(fullVirtual);
    const existsAfter = mount.table.has(fullVirtual);
    const before = beforeMap.get(fullVirtual) ?? '';
    const after = mount.table.get(fullVirtual) ?? '';

    if (!existedBefore && existsAfter) {
      diffs.push({path: relPath, action: 'create', before: '', after});
      updatedFiles[relPath] = after;
    } else if (existedBefore && !existsAfter) {
      diffs.push({path: relPath, action: 'delete', before, after: ''});
      deletedFiles.push(relPath);
    } else if (before !== after) {
      diffs.push({path: relPath, action: 'update', before, after});
      updatedFiles[relPath] = after;
    }
  }

  return JSON.stringify({
    ok: true,
    dryRun,
    summary: coreResult.项目 ?? {},
    groups: coreResult.角色组 ?? [],
    diffs,
    updatedFiles,
    deletedFiles,
  });
}

function readProjectContextForTemplate(filesInput) {
  const ctx = {
    calendarPrefix: '纪元',
    calendarYearWidth: 4,
    defaultDate: '纪元0001年01月01日',
    defaultBirthYear: '纪元0001年',
    mainType: '世界',
    tag: '旅行',
    eventResult: '知识变化',
    rolePackage: '主线',
    roleClass: '主角',
    worldlineIds: [],
    libraries: {},
    availableEventIds: [],
    decl: {},
  };
  if (!filesInput || typeof filesInput !== 'object') return ctx;
  const normalized = normalizeProjectFilesMap(filesInput);

  for (const key of Object.keys(normalized)) {
    const m = key.match(/^世界书\/历史\/世界线\/([^/]+)\.yaml$/u);
    if (m && m[1]) ctx.worldlineIds.push(m[1]);
  }
  ctx.worldlineIds.sort(ideCodepointCompare);

  const tryParse = rel => {
    const raw = normalized[rel];
    if (typeof raw !== 'string') return null;
    try { return parseYaml(raw); } catch { return null; }
  };

  const usedEvents = new Set();
  for (const key of Object.keys(normalized)) {
    if (/^世界书\/历史\/事件串\/[^/]+\.yaml$/u.test(key)) {
      const members = tryParse(key)?.事件;
      if (Array.isArray(members)) for (const id of members) usedEvents.add(id);
    }
  }
  ctx.availableEventIds = Object.keys(normalized).flatMap(key => {
    const id = /^世界书\/历史\/事件\/([^/]+)\/事件\.txt$/u.exec(key)?.[1];
    return id && !usedEvents.has(id) ? [id] : [];
  }).sort(ideCodepointCompare);
  ctx.decl = {
    variables: tryParse('世界书/设定/本局变量.yaml'),
    ladders: tryParse('世界书/设定/等级.yaml'),
    ability: tryParse('世界书/设定/能力.yaml'),
  };

  const cal = tryParse('世界书/设定/纪年.yaml');
  if (cal && typeof cal === 'object') {
    const prefix = typeof cal.前缀 === 'string' && cal.前缀.trim() ? cal.前缀.trim() : '纪元';
    const width = Number.isFinite(Number(cal.年位数)) ? Math.max(1, Number(cal.年位数)) : 4;
    const yearStr = String(1).padStart(width, '0');
    ctx.calendarPrefix = prefix;
    ctx.calendarYearWidth = width;
    ctx.defaultDate = `${prefix}${yearStr}年01月01日`;
    ctx.defaultBirthYear = `${prefix}${yearStr}年`;
  }

  const cls = tryParse('世界书/设定/事件分类.yaml');
  if (cls && typeof cls === 'object') {
    if (typeof cls.世界事件 === 'string' && cls.世界事件.trim()) {
      ctx.mainType = cls.世界事件.trim();
    } else if (Array.isArray(cls.主类型) && cls.主类型.length > 0) {
      ctx.mainType = String(cls.主类型[0]);
    }
    if (Array.isArray(cls.标签) && cls.标签.length > 0) {
      ctx.tag = String(cls.标签[0]);
    }
    if (cls.事件结果 && typeof cls.事件结果 === 'object') {
      const resultKeys = Object.keys(cls.事件结果);
      if (resultKeys.length > 0) ctx.eventResult = resultKeys[0];
    }
  }

  const roleCls = tryParse('世界书/设定/角色分类.yaml');
  if (roleCls && typeof roleCls === 'object') {
    if (Array.isArray(roleCls.角色包) && roleCls.角色包.length > 0) {
      ctx.rolePackage = String(roleCls.角色包[0]);
    }
    if (Array.isArray(roleCls.分类) && roleCls.分类.length > 0) {
      ctx.roleClass = String(roleCls.分类[0]);
    }
  }

  const libs = tryParse('世界书/设定/条目库.yaml');
  if (libs && typeof libs === 'object') {
    ctx.libraries = libs;
  }

  return ctx;
}

function sanitizeEntityId(rawId, fallback) {
  const cleaned = String(rawId ?? '').trim().replace(/[\\/:"*?<>|\0\r\n]/gu, '');
  return cleaned || fallback;
}

/**
 * 按 Yggdrasill 规范生成标准新建实体路径与合法 YAML 内容（创建即 0 错误）。
 */
async function ideCreateEntityTemplate(entityKind, payloadJson = '{}') {
  const payload = parseOptionalJson(payloadJson, {}) ?? {};
  const ctx = readProjectContextForTemplate(payload.files);
  const rawKind = String(entityKind ?? '').trim();

  const kindMap = {
    event: '事件',
    事件: '事件',
    chain: '事件串',
    事件串: '事件串',
    group: '角色组',
    角色组: '角色组',
    profile: '档案',
    档案: '档案',
    角色分期档案: '档案',
    entry: '条目',
    条目: '条目',
    worldline: '世界线',
    世界线: '世界线',
    opening_plan: '开局方案',
    开局方案: '开局方案',
    face: '卡面',
    card_face: '卡面',
    卡面: '卡面',
  };
  const canonicalKind = kindMap[rawKind];
  if (!canonicalKind) {
    throw new Error(`不支持的实体模板类型：${rawKind}`);
  }

  const files = {};
  let primaryPath = '';

  if (canonicalKind === '事件') {
    const id = sanitizeEntityId(payload.id, '新事件');
    const title = String(payload.title ?? payload.name ?? id).trim() || id;
    const earliest = String(payload.earliestTime ?? ctx.defaultDate).trim() || ctx.defaultDate;
    const latest = String(payload.latestTime ?? earliest).trim() || earliest;
    const mainType = String(payload.mainType ?? ctx.mainType).trim() || ctx.mainType;
    const tags = Array.isArray(payload.tags) && payload.tags.length > 0
      ? payload.tags
      : [ctx.tag];
    const eventResults = Array.isArray(payload.eventResults) && payload.eventResults.length > 0
      ? payload.eventResults
      : [ctx.eventResult];
    const obj = {
      事件ID: id,
      事件标题: title,
      事件概要: String(payload.summary ?? `${title}在这片土地上悄然展开，各方动向随之生变。`),
      主类型: mainType,
      标签: tags,
      事件结果: eventResults,
      影响范围: String(payload.scope ?? '周边势力与往来行人均听闻此事风声。'),
      触发时间: {最早: earliest, 最晚: latest},
      确认策略: '条件确认',
      核心参与者: [],
      默认分支: '如常推进',
      分支: [
        {
          分支ID: '如常推进',
          分支条件: '局势按既有轨迹发展，未受外力骤然扭转。',
          分支结果: `${title}尘埃落定，留待后人评说。`,
          变化: [],
        },
      ],
    };
    primaryPath = `世界书/历史/事件/${id}/事件.txt`;
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {kind: {种类: '事件'}}).text;
  } else if (canonicalKind === '事件串') {
    const id = sanitizeEntityId(payload.id, '新事件串');
    const eventIds = [...new Set(Array.isArray(payload.eventIds) ? payload.eventIds.filter(isValidId) : [])];
    if (!eventIds.length) {
      if (ctx.availableEventIds.length) eventIds.push(ctx.availableEventIds[0]);
      else {
        const knownFiles = normalizeProjectFilesMap(payload.files ?? {});
        const stem = `${id}·起始`;
        let eventId = stem, number = 2;
        while (Object.hasOwn(knownFiles, `世界书/历史/事件/${eventId}/事件.txt`)) eventId = `${stem}${number++}`;
        const event = JSON.parse(await ideCreateEntityTemplate('事件', JSON.stringify({id: eventId, files: payload.files})));
        Object.assign(files, event.files);
        eventIds.push(eventId);
      }
    }
    const obj = {
      概述: String(payload.summary ?? `围绕「${id}」先后相连的一组往事脉络。`),
      事件: eventIds,
      结局: [{事件ID: eventIds.at(-1)}],
    };
    primaryPath = `世界书/历史/事件串/${id}.yaml`;
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {kind: {种类: '事件串'}}).text;
  } else if (canonicalKind === '角色组') {
    const id = sanitizeEntityId(payload.id, '新角色');
    const displayName = String(payload.name ?? payload.displayName ?? id).trim() || id;
    const profileId = sanitizeEntityId(payload.profileId, `${id}·初篇`);
    const groupObj = {
      显示名: displayName,
      角色包: String(payload.rolePackage ?? ctx.rolePackage),
      分类: String(payload.roleClass ?? ctx.roleClass),
      默认启用: payload.defaultEnabled === true,
      档案: [
        {
          档案ID: profileId,
          默认: true,
        },
      ],
    };
    const basicObj = {
      姓名: displayName,
      性别: String(payload.gender ?? '女'),
      出生年: String(payload.birthYear ?? ctx.defaultBirthYear),
      种族: String(payload.race ?? '人类'),
      出身: `${displayName}成长于地方寻常人家，少时便习得处世本领。`,
      稳定体貌: {
        发色发型: '黑发束于脑后，打理得干净利落。',
        瞳色: '深褐色双眸，神色沉静。',
        体型: '身形匀称挺拔。',
        特征: ['眉眼端正'],
      },
      穿着习惯: ['常穿素雅耐穿的常服，行动轻便。'],
      能力特征: {
        特征: ['处事条理清晰，善于察言观色'],
        技能补充: [],
      },
    };
    const impressionObj = {
      核心身份: ['沉稳务实的同行者'],
      行为准则: [
        '遇事先弄清来龙去脉，不贸然下定论。',
        '既已应承之事便尽心周全到底。',
      ],
      价值优先: ['信守承诺', '体察实情'],
      表达规律: {
        自称与称呼: '自称“我”，对初识之人以礼相称。',
        句式: [
          '措辞简练直白，习惯先讲紧要之处。',
          '谈及分歧时语气平缓，留有商量余地。',
        ],
        语气变化: [
          {遭人催促: '放慢语速，把利害逐条讲清。'},
        ],
        场合差异: [
          {公私相逢: '人多时守礼节，私下交谈则更为坦诚。'},
        ],
        口头特征: ['且慢', '容我想想'],
      },
      通用反应: [
        {突发变故: '先稳住身旁众人情绪，再顺着线索查探缘由。'},
        {获赠厚礼: '仔细问明来意后才决定是否收下。'},
      ],
      表现禁区: [
        '不拿无辜旁人的安危作为试探筹码。',
      ],
    };

    primaryPath = `世界书/角色/${id}/角色组.yaml`;
    files[primaryPath] = formatYamlText(stringifyYaml(groupObj), {kind: {种类: '角色组'}}).text;
    files[`世界书/角色/${id}/基本信息.txt`] = formatYamlText(stringifyYaml(basicObj), {kind: {种类: '基本信息'}}).text;
    files[`世界书/角色/${id}/档案/${profileId}/角色印象.txt`] = formatYamlText(stringifyYaml(impressionObj), {kind: {种类: '角色印象'}}).text;
  } else if (canonicalKind === '档案') {
    const groupId = sanitizeEntityId(payload.groupId, '新角色');
    const profileId = sanitizeEntityId(payload.id ?? payload.profileId, `${groupId}·新期`);
    const displayName = String(payload.name ?? groupId).trim() || groupId;
    const basicObj = {
      姓名: displayName,
      性别: String(payload.gender ?? '女'),
      出生年: String(payload.birthYear ?? ctx.defaultBirthYear),
      种族: String(payload.race ?? '人类'),
      出身: `${displayName}历事渐深，心境较往昔更为沉练。`,
      稳定体貌: {
        发色发型: '长发整齐束起，鬓角微带风霜。',
        瞳色: '沉静深褐。',
        特征: ['神态从容'],
      },
      能力特征: {
        特征: ['临事决断果敢，能独当一面'],
        技能补充: [],
      },
    };
    const impressionObj = {
      核心身份: ['历练渐成的担当之人'],
      行为准则: [
        '权衡长远利弊后再作定夺。',
        '对同甘共苦的故交始终留存信任。',
      ],
      价值优先: ['大局安稳', '情义相顾'],
      表达规律: {
        自称与称呼: '自称“我”，对熟识之人直呼其名。',
        句式: ['言语凝练沉稳，极少多作虚饰。'],
        语气变化: [{面对质疑: '不急于辩白，只拿出实据说话。'}],
        场合差异: [{商议要事: '先听各方见解，再收束为可行方案。'}],
        口头特征: ['照此行事', '心中有数'],
      },
      通用反应: [
        {局面僵持: '主动拆解难题，寻出各方皆可接受的折中之策。'},
        {故人来访: '亲自迎入席间，细问近况。'},
      ],
      表现禁区: [
        '不因一时意气而轻弃既有筹谋。',
      ],
    };
    primaryPath = `世界书/角色/${groupId}/档案/${profileId}/角色印象.txt`;
    files[`世界书/角色/${groupId}/档案/${profileId}/基本信息.txt`] = formatYamlText(stringifyYaml(basicObj), {kind: {种类: '基本信息'}}).text;
    files[primaryPath] = formatYamlText(stringifyYaml(impressionObj), {kind: {种类: '角色印象'}}).text;
  } else if (canonicalKind === '条目') {
    const declaredLibs = Object.keys(ctx.libraries ?? {});
    const library = sanitizeEntityId(payload.library, declaredLibs[0] || '地点');
    const id = sanitizeEntityId(payload.id, `新${library}`);
    const libSchema = ctx.libraries?.[library];
    const isHierarchical = libSchema?.分法 === '按上下级';
    const category = payload.category ? sanitizeEntityId(payload.category, '') : '';
    const levels = Array.isArray(libSchema?.分级) ? libSchema.分级 : [];
    const idField = library === '装备' ? '装备ID' : `${library}ID`;
    const obj = {
      [idField]: id,
    };
    const fieldsSchema = libSchema?.字段 && typeof libSchema.字段 === 'object' ? libSchema.字段 : null;
    if (fieldsSchema) {
      let rootAllowedType = null;
      if (isHierarchical && libSchema?.上级类型 && typeof libSchema.上级类型 === 'object') {
        for (const [typeName, parents] of Object.entries(libSchema.上级类型)) {
          if (Array.isArray(parents) && parents.length === 0) {
            rootAllowedType = typeName;
            break;
          }
        }
      }
      for (const [fname, fschema] of Object.entries(fieldsSchema)) {
        if (!fschema || typeof fschema !== 'object') continue;
        if (fschema.适用类型 && obj.类型 && !fschema.适用类型.includes(obj.类型)) continue;
        const enumValues = resolveDomain(fschema.取值, ctx.decl);
        if (levels.includes(fname)) {
          obj[fname] = fname === levels[0] && enumValues.includes(category) ? category : enumValues[0];
          if (!obj[fname]) throw new Error(`条目库「${library}」的分级字段「${fname}」没有可用取值`);
        } else if (fname === '类型') {
          obj[fname] = rootAllowedType ?? enumValues[0] ?? (library === '地点' ? '区域' : '常规');
        } else if (fname === '概况' || fname === '简介' || fname === '说明') {
          obj[fname] = `${id}风物清雅，往来人烟不绝。`;
        } else if (fschema.必填) {
          if (fschema.形态 === '文本列表' || fschema.形态 === '短语列表') obj[fname] = [`${id}特色`];
          else if (enumValues && enumValues.length > 0) obj[fname] = enumValues[0];
          else obj[fname] = `${id}待补充`;
        }
      }
    } else {
      obj.名称 = String(payload.name ?? id);
      obj.类型 = library === '地点' ? '城镇' : '常规';
      obj.概况 = `${id}风物清雅，往来人烟不绝。`;
    }
    if (isHierarchical) {
      primaryPath = `世界书/${library}/${id}/${id}.txt`;
    } else if (levels.length) {
      primaryPath = `世界书/${library}/${levels.map(field => obj[field]).join('/')}/${id}.txt`;
    } else {
      primaryPath = `世界书/${library}/${id}.txt`;
    }
    const relWithinWb = primaryPath.slice('世界书/'.length);
    const kind = recognizeWorldbookFile(relWithinWb, ctx.libraries);
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {kind, libraries: ctx.libraries}).text;
  } else if (canonicalKind === '世界线') {
    const id = sanitizeEntityId(payload.id, '支线篇');
    const obj = {
      概述: String(payload.summary ?? `自关键节点分岔而出的「${id}」世界线。`),
      默认: payload.isDefault === true,
      角色组: {},
    };
    primaryPath = `世界书/历史/世界线/${id}.yaml`;
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {kind: {种类: '世界线'}}).text;
  } else if (canonicalKind === '开局方案') {
    const id = sanitizeEntityId(payload.id, '初启方案');
    const worldline = String(payload.worldline ?? ctx.worldlineIds[0] ?? '').trim();
    const obj = {
      ...(worldline ? {世界线: worldline} : {}),
      概述: String(payload.summary ?? `从「${id}」开启本局故事旅程。`),
      开局时间: String(payload.startTime ?? ctx.defaultDate),
      角色组: {},
      历史选择: {},
    };
    primaryPath = `世界书/历史/开局方案/${id}.yaml`;
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {kind: {种类: '开局方案'}}).text;
  } else if (canonicalKind === '卡面') {
    const name = String(payload.name ?? payload.title ?? '新世界').trim() || '新世界';
    const cardId = String(payload.cardId ?? `yggdrasill.local.${Date.now().toString(36)}`);
    const obj = {
      卡ID: cardId,
      卡版本: '1.0.0',
      名称: name,
      描述: String(payload.description ?? `你是「${name}」这个世界的叙述者，依照局势变化与人物言行推进长篇故事。`),
      开局: {
        开局时间: String(payload.startTime ?? ctx.defaultDate),
        玩家: {
          模式: '自建',
          档案: {},
        },
      },
      开场白: String(payload.opening ?? `初入「${name}」，风物如画，旅途由此展开。`),
    };
    primaryPath = '卡面.yaml';
    files[primaryPath] = formatYamlText(stringifyYaml(obj), {}).text;
  }

  return JSON.stringify({
    ok: true,
    entityKind: canonicalKind,
    primaryPath,
    content: files[primaryPath],
    files,
  });
}

function extractLeadingComments(rawText) {
  const lines = String(rawText ?? '').split(/\r?\n/u);
  const comments = [];
  for (const line of lines) {
    if (/^\s*#/u.test(line) || (comments.length > 0 && /^\s*$/u.test(line))) {
      comments.push(line);
    } else {
      break;
    }
  }
  while (comments.length > 0 && /^\s*$/u.test(comments[comments.length - 1])) {
    comments.pop();
  }
  return comments.join('\n');
}

function buildFormFieldDefs(kindName, obj, libraries, decl) {
  const mk = (key, label, section, fieldType, extra = {}) => ({
    key,
    label,
    section,
    fieldType,
    required: Boolean(extra.required),
    options: extra.options ?? null,
    refType: extra.refType ?? null,
    value: Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : (extra.defaultValue ?? null),
    present: Object.prototype.hasOwnProperty.call(obj, key),
  });

  if (kindName === '事件') {
    return [
      mk('事件ID', '事件 ID', '基础信息', 'text', {required: true}),
      mk('事件标题', '事件标题', '基础信息', 'text'),
      mk('主类型', '主类型', '基础信息', 'text', {required: true}),
      mk('确认策略', '确认策略', '基础信息', 'enum', {required: true, options: [...CONFIRMATION_POLICIES]}),
      mk('默认分支', '默认分支', '基础信息', 'text', {required: true}),
      mk('事件概要', '事件概要', '叙事内容', 'multiline', {required: true}),
      mk('影响范围', '影响范围', '叙事内容', 'multiline'),
      mk('叙事条件', '叙事条件', '叙事内容', 'multiline'),
      mk('标签', '标签', '关联与索引', 'stringList', {required: true}),
      mk('事件结果', '事件结果', '关联与索引', 'stringList', {required: true}),
      mk('地点', '发生地点', '关联与索引', 'refList', {refType: '条目:地点'}),
      mk('核心参与者', '核心参与者', '关联与索引', 'refList', {required: true, refType: '角色组'}),
      mk('关联事件', '关联事件', '关联与索引', 'refList', {refType: '事件'}),
      mk('公开信息', '公开信息', '信息分层', 'stringList'),
      mk('隐秘信息', '隐秘信息', '信息分层', 'stringList'),
      mk('触发时间', '触发时间', '结构配置', 'yaml', {required: true}),
      mk('门槛', '触发门槛', '结构配置', 'yaml'),
      mk('分支', '事件分支', '结构配置', 'yaml', {required: true}),
    ];
  }
  if (kindName === '角色组') {
    return [
      mk('显示名', '显示名', '基础信息', 'text'),
      mk('别名', '别名列表', '基础信息', 'stringList'),
      mk('角色包', '所属角色包', '基础信息', 'text', {required: true}),
      mk('分类', '角色分类', '基础信息', 'text', {required: true}),
      mk('默认启用', '默认启用', '状态与出场', 'bool', {required: true}),
      mk('初始化方式', '初始化方式', '状态与出场', 'enum', {options: [...INITIALIZATION_MODES]}),
      mk('初始所在', '初始所在地点', '状态与出场', 'ref', {refType: '条目:地点'}),
      mk('默认版本', '默认版本', '版本与档案', 'text'),
      mk('版本', '版本清单', '版本与档案', 'yaml'),
      mk('档案', '分期档案登记', '版本与档案', 'yaml', {required: true}),
    ];
  }
  if (kindName === '基本信息') {
    return [
      mk('姓名', '姓名', '基础信息', 'text', {required: true}),
      mk('称号', '称号', '基础信息', 'stringList'),
      mk('性别', '性别', '基础信息', 'text', {required: true}),
      mk('出生年', '出生年', '基础信息', 'text'),
      mk('种族', '种族', '基础信息', 'text', {required: true}),
      mk('出身', '出身背景', '基础信息', 'multiline', {required: true}),
      mk('穿着习惯', '穿着习惯', '外观与特征', 'stringList'),
      mk('稳定体貌', '稳定体貌', '外观与特征', 'yaml', {required: true}),
      mk('能力特征', '能力特征', '外观与特征', 'yaml', {required: true}),
    ];
  }
  if (kindName === '角色印象') {
    return [
      mk('核心身份', '核心身份', '人物锚点', 'stringList', {required: true}),
      mk('行为准则', '行为准则', '人物锚点', 'stringList', {required: true}),
      mk('价值优先', '价值优先', '人物锚点', 'stringList', {required: true}),
      mk('表现禁区', '表现禁区', '人物锚点', 'stringList', {required: true}),
      mk('表达规律', '表达规律', '言行与反应', 'yaml', {required: true}),
      mk('通用反应', '通用反应', '言行与反应', 'yaml', {required: true}),
      mk('关系表现', '关系表现', '言行与反应', 'yaml'),
    ];
  }
  if (kindName === '事件串') {
    return [
      mk('概述', '事件串概述', '基础信息', 'multiline', {required: true}),
      mk('事件', '包含事件', '关联与索引', 'refList', {required: true, refType: '事件'}),
      mk('结局', '结局节点', '结构配置', 'yaml'),
    ];
  }
  if (kindName === '世界线') {
    return [
      mk('概述', '世界线概述', '基础信息', 'multiline', {required: true}),
      mk('默认', '默认世界线', '基础信息', 'bool'),
      mk('角色组', '角色组配置', '结构配置', 'yaml'),
    ];
  }
  if (kindName === '开局方案') {
    return [
      mk('世界线', '绑定世界线', '基础信息', 'ref', {refType: '世界线'}),
      mk('概述', '方案概述', '基础信息', 'multiline'),
      mk('开局时间', '开局时间', '基础信息', 'text', {required: true}),
      mk('开局地点', '开局地点', '基础信息', 'ref', {refType: '条目:地点'}),
      mk('角色组', '角色组覆盖', '结构配置', 'yaml'),
      mk('历史选择', '预设历史选择', '结构配置', 'yaml'),
    ];
  }
  if (kindName === '角色位置') {
    return [
      mk('事件ID', '事件 ID', '基础信息', 'ref', {required: true, refType: '事件'}),
      mk('角色组ID', '角色组 ID', '基础信息', 'ref', {required: true, refType: '角色组'}),
      mk('角色概要', '角色概要', '叙事内容', 'multiline'),
      mk('角色定位', '角色定位', '叙事内容', 'stringList'),
      mk('适用分支', '适用分支', '叙事内容', 'stringList'),
      mk('介入条件', '介入条件', '叙事内容', 'multiline'),
      mk('角色知情', '角色知情', '叙事内容', 'stringList'),
      mk('主观记忆', '主观记忆', '叙事内容', 'stringList'),
      mk('按分支', '按分支细化', '结构配置', 'yaml'),
      mk('事件触发语料', '事件触发语料', '结构配置', 'yaml'),
    ];
  }
  if (kindName === '卡面') {
    return [
      mk('卡ID', '卡 ID', '卡面信息', 'text', {required: true}),
      mk('卡版本', '卡版本', '卡面信息', 'text', {required: true}),
      mk('名称', '世界名称', '卡面信息', 'text', {required: true}),
      mk('描述', '世界描述', '卡面信息', 'multiline', {required: true}),
      mk('开场白', '开场白', '开局配置', 'multiline'),
      mk('开局', '开局参数', '开局配置', 'yaml', {required: true}),
      mk('开场命令', '开场命令', '开局配置', 'yaml'),
    ];
  }

  // 通用条目 / 声明 / 文本容器：按对象键动态展开已知顶层字段
  const keys = Object.keys(obj);
  const libSchema = kindName.startsWith('条目:') ? libraries?.[kindName.slice(3)] : null;
  const knownSchemaFields = libSchema?.字段 && typeof libSchema.字段 === 'object' ? libSchema.字段 : {};
  return [...new Set([...keys, ...Object.keys(knownSchemaFields)])].map(k => {
    const val = obj[k];
    const fschema = knownSchemaFields[k];
    const domain = resolveDomain(fschema?.取值, decl);
    let fieldType = 'text';
    if (fschema?.列表 || ['文本列表', '短语列表'].includes(fschema?.形态)) fieldType = 'stringList';
    else if (domain.length) fieldType = 'enum';
    else if (typeof val === 'boolean') fieldType = 'bool';
    else if (typeof val === 'number') fieldType = 'number';
    else if (Array.isArray(val) && val.every(item => typeof item === 'string')) fieldType = 'stringList';
    else if (val !== null && typeof val === 'object') fieldType = 'yaml';
    else if (typeof val === 'string' && (val.includes('\n') || val.length > 60)) fieldType = 'multiline';
    return mk(k, k, '属性字段', fieldType, {
      options: domain.length ? domain : null,
      required: fschema?.必填 === true && (!fschema.适用类型 || fschema.适用类型.includes(obj.类型)),
      refType: typeof fschema?.引用 === 'string' ? fschema.引用 : null,
    });
  });
}

function detectIdeFileKind(filePath, libraries = {}) {
  const norm = normalizeRelativeFileKey(filePath);
  if (norm === '卡面.yaml') return {kindName: '卡面', kindLabel: '卡面配置', formatKind: null};
  if (norm === 'yggdrasill.yaml') return {kindName: '运行配置', kindLabel: '运行配置', formatKind: null};
  const withinWb = norm.startsWith('世界书/') ? norm.slice('世界书/'.length) : norm;
  const recognized = detectKind(withinWb, libraries);
  if (!recognized) {
    if (norm.endsWith('.yaml') || norm.endsWith('.yml') || norm.endsWith('.txt')) {
      return {kindName: '通用映射', kindLabel: 'YAML 文档', formatKind: null};
    }
    return null;
  }
  if (recognized.种类 === '条目') {
    return {
      kindName: `条目:${recognized.库}`,
      kindLabel: `${recognized.库}条目`,
      formatKind: recognized,
    };
  }
  if (recognized.种类 === '声明') {
    return {
      kindName: `声明:${recognized.名称}`,
      kindLabel: `设定 · ${recognized.名称}`,
      formatKind: recognized,
    };
  }
  return {
    kindName: recognized.种类,
    kindLabel: recognized.种类,
    formatKind: recognized,
  };
}

/**
 * 将规范世界书 YAML 文件解析为结构化表单字段模型（保留未知 extraFields 与头部注释）。
 */
async function ideParseEntityForm(filePath, content, optionsJson = '{}') {
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const libraries = options.libraries && typeof options.libraries === 'object' ? options.libraries : {};
  const detected = detectIdeFileKind(filePath, libraries);
  if (!detected) {
    return JSON.stringify({
      ok: false,
      supported: false,
      error: '当前文件不是可结构化编辑的世界书 YAML 文件，请留在源码视图编辑。',
      line: 1,
    });
  }

  let parsed;
  try {
    parsed = parseYaml(String(content ?? ''));
  } catch (err) {
    const loc = findBestLineForDiagnostic(String(content ?? ''), err?.message ?? String(err));
    return JSON.stringify({
      ok: false,
      supported: false,
      error: `YAML 语法解析失败：${err?.message ?? String(err)}`,
      line: loc.line,
    });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return JSON.stringify({
      ok: false,
      supported: false,
      error: '文件根节点须为 YAML 键值映射，无法切换结构化表单，请在源码视图修改。',
      line: 1,
    });
  }

  const headerComment = extractLeadingComments(content);
  const fields = buildFormFieldDefs(detected.kindName, parsed, libraries, options.decl);
  const knownKeySet = new Set(fields.map(f => f.key));
  const extraFields = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (!knownKeySet.has(k)) {
      extraFields[k] = v;
    }
  }

  // 为 yaml 类型字段提供已格式化的编辑文本，便于在表单中无损修改复杂子块
  const enrichedFields = fields.map(f => {
    if (f.fieldType === 'yaml') {
      const yamlText = f.present && f.value !== null && f.value !== undefined
        ? stringifyYaml(f.value).trimEnd()
        : '';
      return {...f, yamlText};
    }
    return f;
  });

  return JSON.stringify({
    ok: true,
    supported: true,
    filePath: normalizeRelativeFileKey(filePath),
    kind: detected.kindName,
    kindLabel: detected.kindLabel,
    formatKind: detected.formatKind,
    headerComment,
    fields: enrichedFields,
    extraFields,
    extraFieldCount: Object.keys(extraFields).length,
  });
}

/**
 * 将结构化表单数据无损回写为规范格式化的 YAML 文本（保留全部 extraFields 与头部注释）。
 */
async function ideSerializeEntityForm(filePath, formJson) {
  const form = JSON.parse(formJson);
  const libraries = form.libraries && typeof form.libraries === 'object' ? form.libraries : {};
  const detected = detectIdeFileKind(filePath, libraries);

  const out = {};
  const fields = Array.isArray(form.fields) ? form.fields : [];
  for (const field of fields) {
    if (!field || typeof field.key !== 'string' || !field.key) continue;
    const key = field.key;
    if (field.fieldType === 'yaml') {
      const rawYaml = typeof field.yamlText === 'string' ? field.yamlText.trim() : '';
      if (!rawYaml) {
        if (field.present && field.value !== null && field.value !== undefined) {
          out[key] = field.value;
        }
        continue;
      }
      try {
        out[key] = parseYaml(rawYaml);
      } catch (err) {
        throw new Error(`字段「${key}」的 YAML 子块解析失败：${err?.message ?? String(err)}`);
      }
    } else if (field.fieldType === 'bool') {
      if (typeof field.value === 'boolean') {
        out[key] = field.value;
      }
    } else if (field.fieldType === 'number') {
      if (field.value !== null && field.value !== undefined && field.value !== '') {
        const num = Number(field.value);
        if (!Number.isFinite(num)) throw new Error(`字段「${key}」须为有效数值`);
        out[key] = num;
      }
    } else if (field.fieldType === 'stringList' || field.fieldType === 'refList') {
      if (Array.isArray(field.value)) {
        const cleaned = field.value.map(v => String(v ?? '').trim()).filter(Boolean);
        if (cleaned.length > 0 || field.required) {
          out[key] = cleaned;
        }
      }
    } else {
      const strVal = field.value === null || field.value === undefined ? '' : String(field.value);
      if (strVal.trim().length > 0 || field.required) {
        out[key] = strVal;
      }
    }
  }

  // 无损合入所有未在表单中展开的扩展字段
  if (form.extraFields && typeof form.extraFields === 'object' && !Array.isArray(form.extraFields)) {
    for (const [k, v] of Object.entries(form.extraFields)) {
      if (!Object.prototype.hasOwnProperty.call(out, k)) {
        out[k] = v;
      }
    }
  }

  let yamlText = stringifyYaml(out);
  const formatKind = form.formatKind ?? detected?.formatKind ?? null;
  try {
    yamlText = formatYamlText(yamlText, {kind: formatKind, libraries}).text;
  } catch {
    // 若自定义对象无法满足强规范排序，回退至标准 stringifyYaml
    if (!yamlText.endsWith('\n')) yamlText += '\n';
  }

  const headerComment = typeof form.headerComment === 'string' ? form.headerComment.trimEnd() : '';
  if (headerComment) {
    yamlText = `${headerComment}\n${yamlText}`;
  }

  return JSON.stringify({
    ok: true,
    yaml: yamlText,
  });
}

function formatConditionReadable(condition) {
  if (!condition) return '';
  if (typeof condition === 'string') return condition.trim();
  if (typeof condition !== 'object') return String(condition);
  try {
    return stringifyYaml(condition).trim().replace(/\n+/gu, ' · ').slice(0, 220);
  } catch {
    return summarizeValue(condition).slice(0, 220);
  }
}

function computeProfileDelta(prevBasic, currBasic, prevAbility, currAbility) {
  const deltas = [];
  const pBasic = prevBasic && typeof prevBasic === 'object' ? prevBasic : {};
  const cBasic = currBasic && typeof currBasic === 'object' ? currBasic : {};
  const keys = [...new Set([...Object.keys(pBasic), ...Object.keys(cBasic)])];
  for (const key of keys) {
    const hasPrev = Object.prototype.hasOwnProperty.call(pBasic, key);
    const hasCurr = Object.prototype.hasOwnProperty.call(cBasic, key);
    if (!hasPrev && hasCurr) {
      deltas.push({
        field: key,
        kind: 'added',
        before: '',
        after: summarizeValue(cBasic[key]),
      });
    } else if (hasPrev && !hasCurr) {
      deltas.push({
        field: key,
        kind: 'removed',
        before: summarizeValue(pBasic[key]),
        after: '',
      });
    } else if (!deepEqual(pBasic[key], cBasic[key])) {
      deltas.push({
        field: key,
        kind: 'changed',
        before: summarizeValue(pBasic[key]),
        after: summarizeValue(cBasic[key]),
      });
    }
  }
  const pAbil = prevAbility && typeof prevAbility === 'object' ? prevAbility : {};
  const cAbil = currAbility && typeof currAbility === 'object' ? currAbility : {};
  const abilKeys = [...new Set([...Object.keys(pAbil), ...Object.keys(cAbil)])];
  for (const key of abilKeys) {
    const hasPrev = Object.prototype.hasOwnProperty.call(pAbil, key);
    const hasCurr = Object.prototype.hasOwnProperty.call(cAbil, key);
    if (!hasPrev && hasCurr) {
      deltas.push({
        field: `能力·${key}`,
        kind: 'added',
        before: '',
        after: summarizeValue(cAbil[key]),
      });
    } else if (hasPrev && !hasCurr) {
      deltas.push({
        field: `能力·${key}`,
        kind: 'removed',
        before: summarizeValue(pAbil[key]),
        after: '',
      });
    } else if (!deepEqual(pAbil[key], cAbil[key])) {
      deltas.push({
        field: `能力·${key}`,
        kind: 'changed',
        before: summarizeValue(pAbil[key]),
        after: summarizeValue(cAbil[key]),
      });
    }
  }
  return deltas;
}

/**
 * 桌面可视化画布全家桶数据构建（委托 core/pure.mjs）：
 * - 自动忽略 小说/
 * - 一次性返回 worldTree（含预计算拓扑+纪年层级列位）、relationGraph、characterProfiles 与筛选元信息
 */
async function ideBuildWorldVisuals(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const _options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});

  const compiled = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const {catalog, decl, issues} = compiled;
  const analysis = analyzeEventTree(catalog, decl);
  const refIndex = buildReferenceIndex(catalog, decl, {issues});
  const calendar = decl?.calendar ? createCalendar(decl.calendar) : null;

  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const groupMap = new Map((catalog.groups ?? []).map(g => [g.id, g]));
  const worldlines = (catalog.worldlines ?? []).map(wl => ({
    id: wl.id,
    name: wl.内容?.名称 ?? wl.id,
    isDefault: wl.内容?.默认 === true,
    summary: String(wl.内容?.概述 ?? firstTextField(wl.内容) ?? ''),
    file: toProjectRelPath(wl.文件, mount.normalized),
  }));
  const defaultWorldlineId =
    worldlines.find(w => w.isDefault)?.id ?? worldlines[0]?.id ?? '';

  const openingPlans = (catalog.openingPlans ?? []).map(plan => ({
    id: plan.id,
    worldline: typeof plan.内容?.世界线 === 'string' ? plan.内容.世界线 : '',
    startTime: typeof plan.内容?.开局时间 === 'string' ? plan.内容.开局时间 : '',
    summary: String(plan.内容?.概述 ?? firstTextField(plan.内容) ?? ''),
    file: toProjectRelPath(plan.文件, mount.normalized),
  }));

  // 1. 事件串归属索引
  const eventChainMap = new Map();
  const chains = (catalog.chains ?? []).map(ch => {
    const struct = chainStructure(catalog, ch, analysis);
    const evIds = Array.isArray(ch.内容?.事件) ? ch.内容.事件 : [];
    for (const evId of evIds) {
      if (!eventChainMap.has(evId)) eventChainMap.set(evId, ch.id);
    }
    const chFile = toProjectRelPath(ch.文件, mount.normalized);
    return {
      id: ch.id,
      summary: String(ch.内容?.概述 ?? ''),
      events: evIds,
      starts: struct.起点 ?? [],
      endings: (struct.结局 ?? []).map(e => ({
        eventId: e.事件ID,
        branchId: e.分支ID ?? null,
      })),
      file: chFile,
      line: findSymbolLine(mount.normalized[chFile] ?? '', '事件串', ch.id),
    };
  });

  // 2. 构建世界主树节点与边
  const edges = [];
  const edgeDedup = new Set();
  const positivePrereqs = new Map((catalog.events ?? []).map(ev => [ev.id, new Set()]));

  const pushTreeEdge = (from, to, kind, label = '', branchId = null, negative = false) => {
    if (!eventMap.has(from) || !eventMap.has(to) || from === to) return;
    const sig = `${from}|${to}|${kind}|${branchId ?? ''}|${negative ? '1' : '0'}`;
    if (edgeDedup.has(sig)) return;
    edgeDedup.add(sig);
    edges.push({from, to, kind, label, branchId, negative});
    if (!negative && (kind === 'prereq' || kind === 'branch')) {
      positivePrereqs.get(to)?.add(from);
    }
  };

  for (const ev of catalog.events ?? []) {
    const content = ev.内容 ?? {};
    for (const ref of conditionReferences(content.门槛)) {
      if (!ref?.事件ID) continue;
      if (ref.排斥) {
        pushTreeEdge(ref.事件ID, ev.id, 'mutex', '互斥', null, true);
      } else {
        pushTreeEdge(
          ref.事件ID,
          ev.id,
          ref.分支ID ? 'branch' : 'prereq',
          ref.分支ID ? `分支:${ref.分支ID}` : '前置',
          ref.分支ID ?? null,
          false,
        );
      }
    }
    for (const br of Array.isArray(content.分支) ? content.分支 : []) {
      if (!br?.门槛) continue;
      for (const ref of conditionReferences(br.门槛)) {
        if (!ref?.事件ID) continue;
        if (ref.排斥) {
          pushTreeEdge(ref.事件ID, ev.id, 'mutex', `分支互斥:${br.分支ID ?? ''}`, br.分支ID ?? null, true);
        } else {
          pushTreeEdge(
            ref.事件ID,
            ev.id,
            'branch',
            br.分支ID ? `→ ${br.分支ID}` : '分支前置',
            br.分支ID ?? null,
            false,
          );
        }
      }
    }
  }

  // 解析每条事件的时间排序键与世界线归属
  const worldlineEventIndex = buildWorldlineEventIndex(catalog);
  const listWorldlineIds = (catalog.worldlines ?? []).map(worldline => worldline.id);
  const rawNodes = (catalog.events ?? []).map(ev => {
    const content = ev.内容 ?? {};
    const earliest = typeof content.触发时间?.最早 === 'string' ? content.触发时间.最早 : '';
    const latest = typeof content.触发时间?.最晚 === 'string' ? content.触发时间.最晚 : '';
    let sortKey = Number.MAX_SAFE_INTEGER;
    if (calendar && earliest) {
      const interval = calendar.time(earliest);
      if (interval) sortKey = interval[0];
    }
    const rawWls = [...(worldlineEventIndex.get(ev.id) ?? listWorldlineIds)];
    const file = toProjectRelPath(ev.文件, mount.normalized);
    const line = findSymbolLine(mount.normalized[file] ?? '', '事件', ev.id);
    const branches = (Array.isArray(content.分支) ? content.分支 : []).map(br => ({
      id: String(br?.分支ID ?? ''),
      result: String(br?.分支结果 ?? br?.说明 ?? ''),
      condition: formatConditionReadable(br?.门槛),
    }));
    const participants = Array.isArray(content.核心参与者)
      ? content.核心参与者.filter(x => typeof x === 'string')
      : [];
    const locations = Array.isArray(content.地点)
      ? content.地点.filter(x => typeof x === 'string')
      : typeof content.地点 === 'string'
        ? [content.地点]
        : [];
    const tags = Array.isArray(content.标签)
      ? content.标签.filter(x => typeof x === 'string')
      : [];
    return {
      id: ev.id,
      title: String(content.事件标题 || ev.id),
      summary: String(content.事件概要 || '').slice(0, 260),
      chainId: eventChainMap.get(ev.id) ?? '',
      worldlines: rawWls,
      earliest,
      latest,
      mainType: String(content.主类型 || ''),
      confirmationPolicy: String(content.确认策略 || ''),
      isDynamic: content.确认策略 === '动态触发' || Boolean(content.动态),
      reachable: analysis.reachable.has(ev.id),
      defaultBranch: String(content.默认分支 || ''),
      branches,
      participants,
      locations,
      tags,
      file,
      line,
      _sortKey: sortKey,
    };
  });

  // 预计算拓扑 + 纪年分层列位（column）与按事件串聚类的行位（row）
  const depthMemo = new Map();
  const visiting = new Set();
  const computeTopoDepth = id => {
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let maxParent = -1;
    for (const parentId of positivePrereqs.get(id) ?? []) {
      maxParent = Math.max(maxParent, computeTopoDepth(parentId));
    }
    visiting.delete(id);
    const depth = maxParent + 1;
    depthMemo.set(id, depth);
    return depth;
  };

  // 将所有时间区间聚合为离散时间槽，结合拓扑深度确保因果严格从左向右流
  const uniqueTimes = [...new Set(rawNodes.map(n => n._sortKey).filter(k => k < Number.MAX_SAFE_INTEGER))].sort(
    (a, b) => a - b,
  );
  // 若时间点非常密集（> 24 个独立日期），压缩到最多 18 个主时间栏 + 拓扑微调，避免画布过于扁长
  const bucketCount = Math.min(uniqueTimes.length, 18);
  const timeBucketFor = sortKey => {
    if (sortKey >= Number.MAX_SAFE_INTEGER || uniqueTimes.length === 0) return 0;
    const idx = uniqueTimes.indexOf(sortKey);
    if (uniqueTimes.length <= bucketCount) return idx;
    return Math.floor((idx * bucketCount) / uniqueTimes.length);
  };

  const rawCol = new Map();
  for (const n of rawNodes) {
    const topo = computeTopoDepth(n.id);
    const tBucket = timeBucketFor(n._sortKey);
    rawCol.set(n.id, Math.max(topo, tBucket));
  }
  // 放松约束保证每条正向前置边 from.col < to.col
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const edge of edges) {
      if (edge.negative) continue;
      const fc = rawCol.get(edge.from) ?? 0;
      const tc = rawCol.get(edge.to) ?? 0;
      if (tc <= fc) {
        rawCol.set(edge.to, fc + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 列号压缩为连续整数 0..maxColumn
  const usedCols = [...new Set(rawNodes.map(n => rawCol.get(n.id) ?? 0))].sort((a, b) => a - b);
  const colIndex = new Map(usedCols.map((c, i) => [c, i]));

  // 按列分桶，同列内按事件串优先 + 时间 + ID 稳定排序分配 row
  const chainOrder = new Map(chains.map((ch, idx) => [ch.id, idx]));
  const byCol = new Map();
  for (const n of rawNodes) {
    const c = colIndex.get(rawCol.get(n.id) ?? 0) ?? 0;
    if (!byCol.has(c)) byCol.set(c, []);
    byCol.get(c).push(n);
  }

  let maxRow = 0;
  const worldTreeNodes = [];
  for (const [col, bucket] of [...byCol.entries()].sort((a, b) => a[0] - b[0])) {
    bucket.sort((a, b) => {
      const ca = a.chainId ? (chainOrder.get(a.chainId) ?? 9999) : 99999;
      const cb = b.chainId ? (chainOrder.get(b.chainId) ?? 9999) : 99999;
      if (ca !== cb) return ca - cb;
      if (a._sortKey !== b._sortKey) return a._sortKey - b._sortKey;
      return ideCodepointCompare(a.id, b.id);
    });
    bucket.forEach((n, rowIdx) => {
      maxRow = Math.max(maxRow, rowIdx);
      const {_sortKey: _ignored, ...clean} = n;
      worldTreeNodes.push({
        ...clean,
        column: col,
        row: rowIdx,
      });
    });
  }

  // 3. 构建关系图（角色组 / 势力 / 地点 / 核心事件 + 多源关系边）
  const relNodeMap = new Map();
  const relEdges = [];
  const relEdgeDedup = new Set();

  const ensureRelNode = node => {
    if (!relNodeMap.has(node.id)) {
      relNodeMap.set(node.id, {...node, degree: 0});
    }
  };
  const pushRelEdge = (from, to, relationType, label, directed, file, line) => {
    if (!from || !to || from === to) return;
    if (!relNodeMap.has(from) || !relNodeMap.has(to)) return;
    const key = directed
      ? `${from}->${to}|${relationType}|${label}`
      : [from, to].sort(ideCodepointCompare).join('--') + `|${relationType}`;
    if (relEdgeDedup.has(key)) return;
    relEdgeDedup.add(key);
    relEdges.push({
      id: `re-${relEdges.length + 1}`,
      from,
      to,
      relationType,
      label: String(label || '').slice(0, 36),
      directed: Boolean(directed),
      file: file || '',
      line: line || 1,
    });
    relNodeMap.get(from).degree += 1;
    relNodeMap.get(to).degree += 1;
  };

  for (const g of catalog.groups ?? []) {
    const file = toProjectRelPath(g.文件, mount.normalized);
    ensureRelNode({
      id: `group:${g.id}`,
      entityId: g.id,
      type: 'group',
      label: String(g.内容?.显示名 || g.id),
      subtitle: [g.内容?.角色包, g.内容?.分类].filter(Boolean).join(' · '),
      category: String(g.内容?.分类 || ''),
      pack: String(g.内容?.角色包 || ''),
      file,
      line: findSymbolLine(mount.normalized[file] ?? '', '角色组', g.id),
    });
  }
  for (const fac of catalog.entries?.势力 ?? []) {
    const file = toProjectRelPath(fac.文件, mount.normalized);
    ensureRelNode({
      id: `faction:${fac.id}`,
      entityId: fac.id,
      type: 'faction',
      label: String(fac.内容?.名称 || fac.id),
      subtitle: firstTextField(fac.内容).slice(0, 60),
      category: String(fac.内容?.类型 || '势力'),
      pack: '',
      file,
      line: findSymbolLine(mount.normalized[file] ?? '', '条目', `势力:${fac.id}`),
    });
  }
  for (const loc of catalog.entries?.地点 ?? []) {
    const file = toProjectRelPath(loc.文件, mount.normalized);
    ensureRelNode({
      id: `location:${loc.id}`,
      entityId: loc.id,
      type: 'location',
      label: String(loc.内容?.名称 || loc.id),
      subtitle: firstTextField(loc.内容).slice(0, 60),
      category: String(loc.内容?.类型 || '地点'),
      pack: '',
      file,
      line: findSymbolLine(mount.normalized[file] ?? '', '条目', `地点:${loc.id}`),
    });
  }

  // 选取核心事件（有核心参与者或世界级主事件，按参与人数排序上限 36 避免画布过载）
  const coreEvents = [...(catalog.events ?? [])]
    .filter(ev => Array.isArray(ev.内容?.核心参与者) && ev.内容.核心参与者.length > 0)
    .sort((a, b) => {
      const pa = a.内容.核心参与者.length;
      const pb = b.内容.核心参与者.length;
      if (pb !== pa) return pb - pa;
      return ideCodepointCompare(a.id, b.id);
    })
    .slice(0, 36);
  const coreEventIds = new Set(coreEvents.map(ev => ev.id));
  for (const ev of coreEvents) {
    const file = toProjectRelPath(ev.文件, mount.normalized);
    ensureRelNode({
      id: `event:${ev.id}`,
      entityId: ev.id,
      type: 'event',
      label: String(ev.内容?.事件标题 || ev.id),
      subtitle: String(ev.内容?.触发时间?.最早 || ev.内容?.主类型 || ''),
      category: String(ev.内容?.主类型 || '事件'),
      pack: '',
      file,
      line: findSymbolLine(mount.normalized[file] ?? '', '事件', ev.id),
    });
  }

  // 3a. 角色档案中显式「关系表现」与角色引用
  for (const g of catalog.groups ?? []) {
    const groupNodeId = `group:${g.id}`;
    const gFile = toProjectRelPath(g.文件, mount.normalized);
    const initialLoc = typeof g.内容?.初始所在 === 'string' ? g.内容.初始所在 : '';
    if (initialLoc && relNodeMap.has(`location:${initialLoc}`)) {
      pushRelEdge(groupNodeId, `location:${initialLoc}`, 'affiliation', '初始所在', true, gFile, 1);
    }
    for (const prof of Array.isArray(g.档案) ? g.档案 : []) {
      const relManifest = prof?.角色印象?.关系表现;
      const profFile = toProjectRelPath(prof?.角色印象文件 ?? g.文件, mount.normalized);
      if (relManifest && typeof relManifest === 'object') {
        const entries = Array.isArray(relManifest)
          ? relManifest.flatMap(item => (item && typeof item === 'object' ? Object.entries(item) : []))
          : Object.entries(relManifest);
        for (const [targetKey, desc] of entries) {
          const cleanTarget = String(targetKey ?? '').trim();
          const matchedGroup = (catalog.groups ?? []).find(
            cand =>
              cand.id === cleanTarget ||
              cand.内容?.显示名 === cleanTarget ||
              (Array.isArray(cand.内容?.别名) && cand.内容.别名.includes(cleanTarget)),
          );
          if (matchedGroup && matchedGroup.id !== g.id) {
            pushRelEdge(
              groupNodeId,
              `group:${matchedGroup.id}`,
              'character_relation',
              summarizeValue(desc).slice(0, 24) || '关系表现',
              true,
              profFile,
              1,
            );
          }
        }
      }
    }
  }

  // 3b. 引用索引中的势力归属 / 地点关联 / 角色引用
  for (const ref of refIndex.references ?? []) {
    const src = String(ref.来源对象 ?? '');
    const tgt = String(ref.目标对象 ?? '');
    const srcFile = toProjectRelPath(ref.来源文件, mount.normalized);
    if (src.startsWith('角色组:') || src.startsWith('档案:')) {
      const srcGroupId = src.startsWith('角色组:')
        ? src.slice('角色组:'.length)
        : src.slice('档案:'.length).split(':')[0];
      const fromId = `group:${srcGroupId}`;
      if (tgt.startsWith('条目:势力:')) {
        const facId = tgt.slice('条目:势力:'.length);
        pushRelEdge(fromId, `faction:${facId}`, 'affiliation', ref.字段 || '势力归属', true, srcFile, 1);
      } else if (tgt.startsWith('条目:地点:')) {
        const locId = tgt.slice('条目:地点:'.length);
        pushRelEdge(fromId, `location:${locId}`, 'affiliation', ref.字段 || '关联地点', true, srcFile, 1);
      } else if (tgt.startsWith('角色组:')) {
        const tgtGroupId = tgt.slice('角色组:'.length);
        pushRelEdge(fromId, `group:${tgtGroupId}`, 'character_relation', ref.字段 || '角色关联', true, srcFile, 1);
      }
    }
  }

  // 3c. 同场共现 & 事件参与
  const coOccurCounts = new Map();
  for (const ev of catalog.events ?? []) {
    const participants = (Array.isArray(ev.内容?.核心参与者) ? ev.内容.核心参与者 : []).filter(id =>
      groupMap.has(id),
    );
    const evFile = toProjectRelPath(ev.文件, mount.normalized);
    const evTitle = String(ev.内容?.事件标题 || ev.id);
    if (coreEventIds.has(ev.id)) {
      for (const pId of participants) {
        pushRelEdge(`group:${pId}`, `event:${ev.id}`, 'event_participation', '核心参与', true, evFile, 1);
      }
      const evLocs = Array.isArray(ev.内容?.地点)
        ? ev.内容.地点
        : typeof ev.内容?.地点 === 'string'
          ? [ev.内容.地点]
          : [];
      for (const locId of evLocs) {
        if (relNodeMap.has(`location:${locId}`)) {
          pushRelEdge(`event:${ev.id}`, `location:${locId}`, 'affiliation', '发生地', true, evFile, 1);
        }
      }
    }
    for (let i = 0; i < participants.length; i++) {
      for (let j = i + 1; j < participants.length; j++) {
        const pair = [participants[i], participants[j]].sort(ideCodepointCompare);
        const key = `${pair[0]}|${pair[1]}`;
        const prev = coOccurCounts.get(key) ?? {count: 0, sample: evTitle, file: evFile};
        prev.count += 1;
        coOccurCounts.set(key, prev);
      }
    }
  }
  for (const [key, info] of coOccurCounts.entries()) {
    const [a, b] = key.split('|');
    const label = info.count > 1 ? `同场 ${info.count} 次 · ${info.sample}` : `同场 · ${info.sample}`;
    pushRelEdge(`group:${a}`, `group:${b}`, 'co_occurrence', label, false, info.file, 1);
  }

  // 过滤掉无任何连边的冗余地点（保留所有角色组与势力，以及至少有 1 条连边的地点/事件）
  const relNodes = [...relNodeMap.values()]
    .filter(n => n.type === 'group' || n.type === 'faction' || n.degree > 0)
    .sort((a, b) => {
      const order = {group: 0, faction: 1, event: 2, location: 3};
      if ((order[a.type] ?? 9) !== (order[b.type] ?? 9)) {
        return (order[a.type] ?? 9) - (order[b.type] ?? 9);
      }
      if (b.degree !== a.degree) return b.degree - a.degree;
      return ideCodepointCompare(a.id, b.id);
    });
  const keptRelIds = new Set(relNodes.map(n => n.id));
  const keptRelEdges = relEdges.filter(e => keptRelIds.has(e.from) && keptRelIds.has(e.to));

  // 为关系图预计算稳定的同心分层布局坐标，前端可直接高帧率渲染与交互拖拽
  const groupsBucket = relNodes.filter(n => n.type === 'group');
  const factionsBucket = relNodes.filter(n => n.type === 'faction');
  const eventsBucket = relNodes.filter(n => n.type === 'event');
  const locationsBucket = relNodes.filter(n => n.type === 'location');
  const placeRing = (items, radiusX, radiusY, startAngle = 0) => {
    const count = items.length;
    if (count === 0) return;
    items.forEach((node, idx) => {
      const angle = startAngle + (2 * Math.PI * idx) / count;
      node.x = Math.round(760 + Math.cos(angle) * radiusX);
      node.y = Math.round(520 + Math.sin(angle) * radiusY);
    });
  };
  placeRing(factionsBucket, 180, 140, -Math.PI / 2);
  placeRing(groupsBucket, 370, 270, -Math.PI / 3);
  placeRing(eventsBucket, 560, 410, 0);
  placeRing(locationsBucket, 680, 480, Math.PI / 8);

  // 4. 构建角色分期档案总览（委托 resolveEffectiveProfile + resolveEffectiveInitialAbility）
  const characterProfiles = (catalog.groups ?? []).map(group => {
    const groupFile = toProjectRelPath(group.文件, mount.normalized);
    const groupBasicFile = group.基本信息文件
      ? toProjectRelPath(group.基本信息文件, mount.normalized)
      : '';
    const regs = Array.isArray(group.内容?.档案) ? group.内容.档案 : [];
    const regById = new Map(regs.filter(r => r?.档案ID).map(r => [r.档案ID, r]));
    const versions = (Array.isArray(group.内容?.版本) ? group.内容.版本 : []).map(v => ({
      id: String(v?.版本ID ?? ''),
      displayName: String(v?.显示名 ?? v?.版本ID ?? ''),
      description: String(v?.简介 ?? ''),
      defaultProfile: String(v?.默认档案 ?? ''),
    }));

    const orderedRegIds = regs.map(r => r?.档案ID).filter(Boolean);
    const extraProfileIds = (Array.isArray(group.档案) ? group.档案 : [])
      .map(p => p?.id)
      .filter(id => id && !orderedRegIds.includes(id));
    const allProfileIds = [...orderedRegIds, ...extraProfileIds];

    const resolvedById = new Map();
    const abilityById = new Map();
    for (const pid of allProfileIds) {
      resolvedById.set(pid, resolveEffectiveProfile(group, pid, decl));
      abilityById.set(pid, resolveEffectiveInitialAbility(group, pid, decl));
    }

    const profiles = allProfileIds.map((pid, idx) => {
      const reg = regById.get(pid) ?? {};
      const rawProf = (Array.isArray(group.档案) ? group.档案 : []).find(p => p?.id === pid) ?? null;
      const eff = resolvedById.get(pid) ?? {基本信息: null, 角色印象: null, 组级模式: false, 分期覆写: false};
      const effAbil = abilityById.get(pid) ?? {};
      const predecessorId =
        typeof reg.前置档案 === 'string' && reg.前置档案.trim()
          ? reg.前置档案.trim()
          : idx > 0
            ? allProfileIds[idx - 1]
            : null;
      const prevBasic = predecessorId
        ? resolvedById.get(predecessorId)?.基本信息 ?? null
        : hasGroupBasicInfo(group)
          ? group.基本信息
          : null;
      const prevAbil = predecessorId ? abilityById.get(predecessorId) ?? {} : {};
      const deltas = computeProfileDelta(prevBasic, eff.基本信息, prevAbil, effAbil);

      const inheritedAbilities = Object.entries(effAbil).map(([dim, val]) => ({
        dimension: dim,
        summary: summarizeValue(val),
        inheritedFrom:
          predecessorId && Object.prototype.hasOwnProperty.call(prevAbil, dim) ? predecessorId : pid,
      }));

      const basicFile = rawProf?.原文?.基本信息 != null
        ? toProjectRelPath(`${rawProf.目录}/基本信息.txt`, mount.normalized)
        : '';
      const impFile = rawProf?.原文?.角色印象 != null
        ? toProjectRelPath(`${rawProf.目录}/角色印象.txt`, mount.normalized)
        : '';
      const targetFile = impFile || basicFile || groupFile;
      const targetLine = targetFile === groupFile
        ? findSymbolLine(mount.normalized[groupFile] ?? '', '档案', `${group.id}:${pid}`)
        : 1;

      const imp = eff.角色印象 ?? {};
      return {
        profileId: pid,
        isDefault: reg.默认 === true,
        versionId: Array.isArray(reg.适用版本) ? reg.适用版本.join('、') : '',
        applicableCondition: formatConditionReadable(reg.生效条件),
        predecessorId: predecessorId ?? '',
        isOverride: Boolean(eff.分期覆写),
        basicInfoFile: basicFile,
        impressionFile: impFile,
        file: targetFile,
        line: targetLine,
        effectiveBasicInfo: eff.基本信息 ?? {},
        effectiveBasicSummary: Object.entries(eff.基本信息 ?? {}).map(([k, v]) => ({
          key: k,
          value: summarizeValue(v),
        })),
        impression: {
          coreIdentity: Array.isArray(imp.核心身份) ? imp.核心身份.map(String) : [],
          principles: Array.isArray(imp.行为准则) ? imp.行为准则.map(String) : [],
          values: Array.isArray(imp.价值优先) ? imp.价值优先.map(String) : [],
          forbidden: Array.isArray(imp.表现禁区) ? imp.表现禁区.map(String) : [],
          speech: summarizeValue(imp.表达规律),
        },
        effectiveAbilities: effAbil,
        inheritedAbilities,
        deltaFromPrevious: deltas,
      };
    });

    return {
      groupId: group.id,
      displayName: String(group.内容?.显示名 || group.id),
      aliases: Array.isArray(group.内容?.别名) ? group.内容.别名.map(String) : [],
      pack: String(group.内容?.角色包 || ''),
      category: String(group.内容?.分类 || ''),
      defaultEnabled: group.内容?.默认启用 === true,
      initMode: String(group.内容?.初始化方式 || ''),
      initialLocation: String(group.内容?.初始所在 || ''),
      defaultVersion: String(group.内容?.默认版本 || ''),
      hasGroupBasicInfo: hasGroupBasicInfo(group),
      groupBasicInfoFile: groupBasicFile,
      groupBasicInfo: group.基本信息 ?? {},
      groupBasicSummary: Object.entries(group.基本信息 ?? {}).map(([k, v]) => ({
        key: k,
        value: summarizeValue(v),
      })),
      versions,
      profiles,
      file: groupFile,
      line: findSymbolLine(mount.normalized[groupFile] ?? '', '角色组', group.id),
    };
  });

  const locationsList = (catalog.entries?.地点 ?? []).map(loc => ({
    id: loc.id,
    name: String(loc.内容?.名称 || loc.id),
  }));

  // 5. 构建第 6 世界视图「地图」（单一事实源委托 core/spatial.mjs::buildSpatialGraph）
  const worldMap = buildWorldMapPayload(
    catalog,
    decl,
    mount,
    calendar,
    worldlineEventIndex,
    listWorldlineIds,
  );

  return JSON.stringify({
    ok: true,
    meta: {
      defaultWorldlineId,
      worldlines,
      openingPlans,
      locations: locationsList,
      groupCount: characterProfiles.length,
      eventCount: worldTreeNodes.length,
      chainCount: chains.length,
    },
    worldTree: {
      worldlines,
      chains,
      nodes: worldTreeNodes,
      edges,
      maxColumn: usedCols.length > 0 ? usedCols.length - 1 : 0,
      maxRow,
      totalNodes: worldTreeNodes.length,
      totalEdges: edges.length,
    },
    relationGraph: {
      nodes: relNodes,
      edges: keptRelEdges,
      totalNodes: relNodes.length,
      totalEdges: keptRelEdges.length,
    },
    characterProfiles,
    worldMap,
  });
}

function buildWorldMapPayload(
  catalog,
  decl,
  mount,
  calendar,
  worldlineEventIndex,
  listWorldlineIds,
) {
  const graph = buildSpatialGraph(catalog, decl);
  const spatial = graph.spatial
    ? {
        baseUnit: String(graph.spatial.基准单位),
        units: Object.fromEntries(
          Object.entries(graph.spatial.单位换算 ?? {}).map(([k, v]) => [k, Number(v)]),
        ),
        timeBase: String(graph.spatial.时间基准),
        rates: Object.fromEntries(
          Object.entries(graph.spatial.行程速率 ?? {}).map(([k, v]) => [k, Number(v)]),
        ),
        defaultRate: String(graph.spatial.默认行程),
        terrainFactors: Object.fromEntries(
          Object.entries(graph.spatial.地形系数 ?? {}).map(([k, v]) => [k, Number(v)]),
        ),
      }
    : null;

  const locEntryMap = new Map((catalog.entries?.地点 ?? []).map(entry => [entry.id, entry]));
  const childrenByParent = new Map();
  for (const node of graph.nodes.values()) {
    if (node.parentId && graph.nodes.has(node.parentId)) {
      if (!childrenByParent.has(node.parentId)) childrenByParent.set(node.parentId, []);
      childrenByParent.get(node.parentId).push(node.id);
    }
  }
  for (const list of childrenByParent.values()) list.sort(ideCodepointCompare);

  const ancestorsOf = id => {
    const chain = [];
    const seen = new Set();
    let cur = graph.nodes.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur.id);
      cur = cur.parentId ? graph.nodes.get(cur.parentId) : null;
    }
    return chain;
  };

  // 纪年刻度点、直接事件与角色迁徙时间轴
  const timeBuckets = new Map();
  const directEventsByLoc = new Map();
  const charTimelineByGroup = new Map();
  for (const ev of catalog.events ?? []) {
    const content = ev.内容 ?? {};
    const earliest = typeof content.触发时间?.最早 === 'string' ? content.触发时间.最早.trim() : '';
    const latest = typeof content.触发时间?.最晚 === 'string' ? content.触发时间.最晚.trim() : '';
    let timeOrder = null;
    if (calendar && earliest) {
      const interval = calendar.time(earliest);
      if (Array.isArray(interval) && Number.isFinite(interval[0])) {
        timeOrder = interval[0];
      }
    }
    if (timeOrder !== null) {
      const bucket = timeBuckets.get(timeOrder);
      if (!bucket) {
        timeBuckets.set(timeOrder, {order: timeOrder, label: earliest, eventCount: 1});
      } else {
        bucket.eventCount += 1;
        if (ideCodepointCompare(earliest, bucket.label) < 0) {
          bucket.label = earliest;
        }
      }
    }
    const evLocations = Array.isArray(content.地点)
      ? content.地点.filter(x => typeof x === 'string')
      : typeof content.地点 === 'string'
        ? [content.地点]
        : [];
    const evWorldlines = [...(worldlineEventIndex.get(ev.id) ?? listWorldlineIds)];
    const evFile = toProjectRelPath(ev.文件, mount.normalized);
    const evLine = findSymbolLine(mount.normalized[evFile] ?? '', '事件', ev.id);
    const evSummary = {
      id: ev.id,
      title: String(content.事件标题 || ev.id),
      earliest,
      latest,
      timeOrder,
      worldlines: evWorldlines,
      file: evFile,
      line: evLine,
    };
    const seenEvLocs = new Set();
    for (const locId of evLocations) {
      if (!graph.nodes.has(locId) || seenEvLocs.has(locId)) continue;
      seenEvLocs.add(locId);
      if (!directEventsByLoc.has(locId)) directEventsByLoc.set(locId, []);
      directEventsByLoc.get(locId).push(evSummary);
    }

    const firstValidLoc = evLocations.find(locId => graph.nodes.has(locId));
    if (timeOrder !== null && firstValidLoc) {
      const participants = Array.isArray(content.核心参与者)
        ? content.核心参与者.filter(x => typeof x === 'string')
        : [];
      for (const gid of participants) {
        if (!charTimelineByGroup.has(gid)) charTimelineByGroup.set(gid, []);
        charTimelineByGroup.get(gid).push({
          timeOrder,
          timeLabel: earliest,
          locationId: firstValidLoc,
          eventId: ev.id,
        });
      }
    }
  }

  const timelinePoints = [...timeBuckets.values()].sort((a, b) => a.order - b.order);
  for (const list of directEventsByLoc.values()) {
    list.sort(
      (a, b) =>
        (a.timeOrder ?? Number.MAX_SAFE_INTEGER) - (b.timeOrder ?? Number.MAX_SAFE_INTEGER) ||
        ideCodepointCompare(a.id, b.id),
    );
  }

  const directCharsByLoc = new Map();
  const characters = (catalog.groups ?? [])
    .map(group => {
      const initialLocation = typeof group.内容?.初始所在 === 'string' ? group.内容.初始所在 : '';
      if (initialLocation && graph.nodes.has(initialLocation)) {
        if (!directCharsByLoc.has(initialLocation)) directCharsByLoc.set(initialLocation, []);
        directCharsByLoc.get(initialLocation).push(group.id);
      }
      const gFile = toProjectRelPath(group.文件, mount.normalized);
      const gLine = findSymbolLine(mount.normalized[gFile] ?? '', '角色组', group.id);
      const locationTimeline = [...(charTimelineByGroup.get(group.id) ?? [])].sort(
        (a, b) => a.timeOrder - b.timeOrder || ideCodepointCompare(a.eventId, b.eventId),
      );
      return {
        id: group.id,
        displayName: String(group.内容?.显示名 || group.id),
        initialLocation,
        file: gFile,
        line: gLine,
        locationTimeline,
      };
    })
    .sort((a, b) => ideCodepointCompare(a.id, b.id));
  for (const list of directCharsByLoc.values()) list.sort(ideCodepointCompare);

  const spaces = [];
  for (const [spaceId, memberIds] of graph.spaces.entries()) {
    const spaceNode = spaceId === '__world__' ? null : graph.nodes.get(spaceId);
    const rootNodeIds = memberIds
      .filter(id => {
        const node = graph.nodes.get(id);
        if (!node) return false;
        if (spaceId === '__world__') return node.parentId === null;
        return (
          node.independent ||
          !node.parentId ||
          graph.nodes.get(node.parentId)?.spaceId !== spaceId
        );
      })
      .sort(ideCodepointCompare);
    spaces.push({
      id: spaceId,
      name: spaceId === '__world__' ? '世界' : String(spaceNode?.name || spaceId),
      rootNodeIds,
    });
  }

  const nodes = [...graph.nodes.values()]
    .sort((a, b) => ideCodepointCompare(a.id, b.id))
    .map(node => {
      const entry = locEntryMap.get(node.id);
      const file = entry ? toProjectRelPath(entry.文件, mount.normalized) : '';
      const line = file ? findSymbolLine(mount.normalized[file] ?? '', '条目', `地点:${node.id}`) : 1;
      const rawCoord =
        entry?.内容 && Object.prototype.hasOwnProperty.call(entry.内容, '坐标')
          ? entry.内容.坐标
          : null;
      return {
        id: node.id,
        name: node.name,
        type: String(entry?.内容?.类型 || ''),
        summary: firstTextField(entry?.内容).slice(0, 260),
        parentId: node.parentId,
        childrenIds: childrenByParent.get(node.id) ?? [],
        ancestors: ancestorsOf(node.id),
        spaceId: node.spaceId,
        independent: node.independent,
        positioned: node.positioned,
        offset: node.offset ? [...node.offset] : null,
        rawCoord,
        globalCoord: node.globalCoord ? [...node.globalCoord] : null,
        origin: node.origin ? [...node.origin] : [0, 0, 0],
        zLevel: node.globalCoord?.[2] ?? 0,
        missingParentCoord: node.missingParentCoord,
        basemap: parseBasemapMeta(node.basemap, graph.spatial),
        file,
        line,
        directCharacters: directCharsByLoc.get(node.id) ?? [],
        directEvents: directEventsByLoc.get(node.id) ?? [],
      };
    });

  const edges = [];
  const handledEdges = new Set();
  const sortedFromIds = [...graph.adjacency.keys()].sort(ideCodepointCompare);
  for (const fromId of sortedFromIds) {
    const outMap = graph.adjacency.get(fromId);
    const sortedToIds = [...outMap.keys()].sort(ideCodepointCompare);
    for (const toId of sortedToIds) {
      const forwardKey = `${fromId}->${toId}`;
      if (handledEdges.has(forwardKey)) continue;
      const edge = outMap.get(toId);
      const rev = graph.adjacency.get(toId)?.get(fromId) ?? null;
      const sameAttrs =
        Boolean(rev) &&
        rev.terrain === edge.terrain &&
        rev.terrainFactor === edge.terrainFactor &&
        rev.method === edge.method;
      let bidirectional = false;
      if (sameAttrs) {
        if (!edge.explicit && rev.explicit) {
          continue;
        }
        bidirectional = true;
        handledEdges.add(`${toId}->${fromId}`);
      }
      handledEdges.add(forwardKey);
      const durationText =
        edge.measured && graph.spatial
          ? formatDuration(edge.effectiveDistance, graph.spatial) || null
          : null;
      edges.push({
        from: edge.from,
        to: edge.to,
        terrain: edge.terrain,
        terrainFactor: edge.terrainFactor,
        method: edge.method,
        bidirectional,
        crossSpace: edge.crossSpace,
        measured: edge.measured,
        physicalDistanceBase: edge.physicalDistance,
        physicalDistanceText: edge.measured
          ? formatDistance(edge.physicalDistance, graph.spatial)
          : null,
        effectiveDistanceBase: edge.effectiveDistance,
        effectiveDistanceText: edge.measured
          ? formatDistance(edge.effectiveDistance, graph.spatial)
          : null,
        durationText,
      });
    }
  }

  return {
    hasSpatialConfig: Boolean(graph.hasSpatialConfig),
    hasAnySpatialFields: Boolean(graph.hasAnySpatialFields),
    spatial,
    rootBasemap: parseBasemapMeta(graph.rootBasemap, graph.spatial),
    spaces,
    timelinePoints,
    nodes,
    edges,
    characters,
  };
}

const SPATIAL_PRESETS = Object.freeze({
  ancient: Object.freeze({
    基准单位: '步',
    单位换算: {步: 1, 丈: 2, 里: 300},
    时间基准: '日',
    行程速率: {步行: '20 里/日', 骑行: '100 里/日', 行军: '40 里/日'},
    默认行程: '步行',
    地形系数: {官道: 0.8, 山路: 1.5, 水路: 0.7},
  }),
  modern: Object.freeze({
    基准单位: '米',
    单位换算: {米: 1, 公里: 1000},
    时间基准: '小时',
    行程速率: {步行: '5 公里/小时', 驾车: '60 公里/小时', 高铁: '250 公里/小时'},
    默认行程: '步行',
    地形系数: {公路: 1, 山路: 1.6, 航线: 0.4},
  }),
  scifi: Object.freeze({
    基准单位: '天文单位',
    单位换算: {天文单位: 1, 光年: 63241},
    时间基准: '日',
    行程速率: {亚光速: '1000 天文单位/日', 跃迁: '10 光年/日'},
    默认行程: '跃迁',
    地形系数: {航道: 0.8, 星云: 1.8},
  }),
});

const MAX_SPATIAL_COORD_ABS = 1e12;
const PURE_SPATIAL_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;

function roundSpatialNumber(value) {
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function resolveSpatialOffsetComponent(raw, spatial, axisLabel) {
  let value;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return {ok: false, error: `${axisLabel} 坐标须为有限数值`};
    }
    value = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {ok: false, error: `${axisLabel} 坐标不能为空`};
    }
    if (PURE_SPATIAL_NUMBER_RE.test(trimmed)) {
      const parsedNum = Number(trimmed);
      if (!Number.isFinite(parsedNum)) {
        return {ok: false, error: `${axisLabel} 坐标超出有效数值范围`};
      }
      value = parsedNum;
    } else if (spatial) {
      const parsed = parseLengthValue(trimmed, spatial);
      if (!parsed.ok || !Number.isFinite(parsed.value)) {
        return {
          ok: false,
          error: `${axisLabel} 坐标「${trimmed}」无法解析：${parsed.error ?? '长度须为有限数字或带已声明单位的数值'}`,
        };
      }
      value = parsed.value;
    } else {
      return {
        ok: false,
        error: `${axisLabel} 坐标「${trimmed}」须为有限纯数字（当前尚未声明空间单位）`,
      };
    }
  } else {
    return {
      ok: false,
      error: `${axisLabel} 坐标须为有限数字或非空字符串`,
    };
  }
  if (!Number.isFinite(value) || Math.abs(value) > MAX_SPATIAL_COORD_ABS) {
    return {
      ok: false,
      error: `${axisLabel} 坐标超出允许范围`,
    };
  }
  return {ok: true, value: Object.is(value, -0) ? 0 : value};
}

/**
 * 两点空间测距与最短路查询（单一事实源委托 core/spatial.mjs::querySpatialDistance）。
 */
async function ideQuerySpatialDistance(filesJson, fromId, toId, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const graph = buildSpatialGraph(catalog, decl);
  const from = String(fromId ?? '').trim();
  const to = String(toId ?? '').trim();
  if (!from || !to) {
    throw new Error('起点与终点地点不能为空');
  }
  const rate = typeof options.rate === 'string' && options.rate.trim() ? options.rate.trim() : undefined;
  if (rate && !Object.prototype.hasOwnProperty.call(graph.spatial?.行程速率 ?? {}, rate)) {
    throw new Error(`行程速率未声明：${rate}`);
  }
  const result = querySpatialDistance(graph, from, to, {rate});
  const segments = (result.route.segments ?? []).map(edge => ({
    from: edge.from,
    fromName: graph.nodes.get(edge.from)?.name ?? edge.from,
    to: edge.to,
    toName: graph.nodes.get(edge.to)?.name ?? edge.to,
    terrain: edge.terrain,
    terrainFactor: edge.terrainFactor,
    method: edge.method,
    crossSpace: edge.crossSpace,
    measured: edge.measured,
    physicalDistanceBase: edge.physicalDistance,
    physicalDistanceText: edge.measured
      ? formatDistance(edge.physicalDistance, graph.spatial)
      : null,
    effectiveDistanceBase: edge.effectiveDistance,
    effectiveDistanceText: edge.measured
      ? formatDistance(edge.effectiveDistance, graph.spatial)
      : null,
    durationText:
      edge.measured && graph.spatial
        ? formatDuration(edge.effectiveDistance, graph.spatial, rate) || null
        : null,
  }));
  const measured = Boolean(result.route.reachable && !result.route.hasUnmeasuredSegment);
  return JSON.stringify({
    ok: true,
    from,
    to,
    sameSpace: result.sameSpace,
    straight: result.straight,
    route: {
      reachable: result.route.reachable,
      path: result.route.path,
      via: result.route.via,
      crossSpace: result.route.crossSpace,
      measured,
      hasUnmeasuredSegment: result.route.hasUnmeasuredSegment,
      physicalDistanceBase: result.route.physicalDistanceBase,
      physicalDistanceText: result.route.physicalDistanceText,
      effectiveDistanceBase: result.route.effectiveDistanceBase,
      effectiveDistanceText: result.route.effectiveDistanceText,
      travelTimes: result.route.travelTimes,
      segments,
      summary: result.route.summary,
    },
    summary: result.summary,
  });
}

/**
 * 焦点地点空间切片渲染（单一事实源委托 core/spatial.mjs::renderLocationSlice）。
 */
async function ideRenderLocationSlice(filesJson, focusId, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const graph = buildSpatialGraph(catalog, decl);
  const focus = String(focusId ?? '').trim();
  if (!focus || !graph.nodes.has(focus)) {
    throw new Error(`地点不存在：${focus}`);
  }
  const presentIds = Array.isArray(options.presentIds)
    ? options.presentIds.map(String).filter(Boolean)
    : [];
  const maxNearby =
    Number.isInteger(options.maxNearby) && options.maxNearby > 0 ? options.maxNearby : 6;
  const rendered = renderLocationSlice(graph, focus, {
    catalog,
    state: options.state && typeof options.state === 'object' ? options.state : undefined,
    presentIds,
    maxNearby,
    excludePresent: options.excludePresent !== false,
  });
  if (!rendered) {
    throw new Error(`无法渲染地点切片：${focus}`);
  }
  return JSON.stringify({
    ok: true,
    focusId: focus,
    slice: rendered.slice,
    text: rendered.text,
  });
}

/**
 * 地点坐标与设定/空间.yaml 的纯内存 YAML 安全编辑与规范格式化。
 */
async function ideUpdateLocationSpatial(filesJson, payloadJson) {
  let rawFiles;
  let payload;
  try {
    rawFiles = JSON.parse(filesJson);
    payload = JSON.parse(payloadJson);
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: `参数 JSON 解析失败：${err?.message ?? String(err)}`,
    });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return JSON.stringify({ok: false, error: '请求载荷须为 JSON 对象'});
  }

  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });

  const action = typeof payload.action === 'string' ? payload.action.trim() : '';
  if (action === 'initSpatialConfig') {
    const presetKey = typeof payload.preset === 'string' ? payload.preset.trim() : '';
    const presetRaw = Object.prototype.hasOwnProperty.call(SPATIAL_PRESETS, presetKey)
      ? SPATIAL_PRESETS[presetKey]
      : null;
    if (!presetRaw) {
      return JSON.stringify({
        ok: false,
        error: `不支持的空间预设：${presetKey || '空'}（可选 ancient / modern / scifi）`,
      });
    }
    const check = validateSpatialDeclaration(presetRaw);
    if (check.issues.length > 0 || !check.spatial) {
      return JSON.stringify({
        ok: false,
        error: `空间预设校验失败：${check.issues.map(i => i.说明).join('；')}`,
      });
    }
    const content = formatAsYaml(structuredClone(presetRaw), {
      kind: {种类: '声明', 名称: '空间'},
      libraries: decl?.libraries ?? {},
    });
    return JSON.stringify({
      ok: true,
      file: '世界书/设定/空间.yaml',
      preset: presetKey,
      content,
    });
  }

  if (action === 'setCoord') {
    const locationId = typeof payload.locationId === 'string' ? payload.locationId.trim() : '';
    if (!locationId) {
      return JSON.stringify({ok: false, error: 'locationId 不能为空'});
    }
    const rawOffset = payload.offset;
    if (!Array.isArray(rawOffset) || (rawOffset.length !== 2 && rawOffset.length !== 3)) {
      return JSON.stringify({
        ok: false,
        error: 'offset 须为长度 2 或 3 的有限数值或带单位字符串数组',
      });
    }

    const entry = (catalog.entries?.地点 ?? []).find(item => item.id === locationId);
    if (!entry) {
      return JSON.stringify({ok: false, error: `地点不存在：${locationId}`});
    }
    const relPath = toProjectRelPath(entry.文件, mount.normalized);
    const originalText = mount.normalized[relPath];
    if (typeof originalText !== 'string') {
      return JSON.stringify({ok: false, error: `地点文件不存在：${relPath}`});
    }

    let parsed;
    try {
      parsed = parseYaml(originalText);
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: `地点 YAML 解析失败：${err?.message ?? String(err)}`,
      });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return JSON.stringify({ok: false, error: `地点文件根节点须为 YAML 映射：${relPath}`});
    }

    const graph = buildSpatialGraph(catalog, decl);
    const spatial = graph.spatial;
    const axisLabels = ['X', 'Y', 'Z'];
    const parsedValues = [];
    for (let i = 0; i < rawOffset.length; i++) {
      const resolved = resolveSpatialOffsetComponent(rawOffset[i], spatial, axisLabels[i]);
      if (!resolved.ok) {
        return JSON.stringify({ok: false, error: resolved.error});
      }
      parsedValues.push(resolved.value);
    }
    const normalizedOffset =
      parsedValues.length === 3 && Math.abs(parsedValues[2]) <= 1e-9
        ? [parsedValues[0], parsedValues[1]]
        : parsedValues;

    let formattedCoord;
    let persistedValues;
    if (spatial) {
      const preferUnit =
        typeof payload.preferUnit === 'string' ? payload.preferUnit.trim() : '';
      if (preferUnit) {
        if (!Object.prototype.hasOwnProperty.call(spatial.单位换算 ?? {}, preferUnit)) {
          return JSON.stringify({ok: false, error: `未声明的长度单位：${preferUnit}`});
        }
        const chosenScale = Number(spatial.单位换算[preferUnit]);
        formattedCoord = normalizedOffset.map(
          v => `${roundSpatialNumber(v / chosenScale)}${preferUnit}`,
        );
      } else {
        const unitsDesc = Object.entries(spatial.单位换算 ?? {})
          .map(([name, factor]) => [name, Number(factor)])
          .filter(([, factor]) => Number.isFinite(factor) && factor > 0)
          .sort((a, b) => b[1] - a[1]);
        const baseFallback = [spatial.基准单位, 1];
        const horizMaxAbs = Math.max(Math.abs(normalizedOffset[0]), Math.abs(normalizedOffset[1]));
        const horizZeroUnit =
          horizMaxAbs > 1e-9
            ? (unitsDesc.find(([, factor]) => horizMaxAbs >= factor) ?? baseFallback)
            : baseFallback;
        formattedCoord = normalizedOffset.map((v, idx) => {
          const absV = Math.abs(v);
          if (absV <= 1e-9) {
            const [zeroUnit] = idx < 2 ? horizZeroUnit : baseFallback;
            return `0${zeroUnit}`;
          }
          const [unitName, unitScale] =
            unitsDesc.find(([, factor]) => absV >= factor) ?? baseFallback;
          return `${roundSpatialNumber(v / unitScale)}${unitName}`;
        });
      }
      // 自检可经内核 parseLengthValue 无损解析并计算最终落盘基准坐标
      persistedValues = [];
      for (const item of formattedCoord) {
        const check = parseLengthValue(item, spatial);
        if (!check.ok || !Number.isFinite(check.value)) {
          return JSON.stringify({ok: false, error: `格式化坐标无法解析：${item}`});
        }
        persistedValues.push(Object.is(check.value, -0) ? 0 : check.value);
      }
    } else {
      formattedCoord = normalizedOffset.map(v => roundSpatialNumber(v));
      persistedValues = [...formattedCoord];
    }
    const resolvedOffset = [
      persistedValues[0],
      persistedValues[1],
      persistedValues.length >= 3 ? persistedValues[2] : 0,
    ];

    const updatedObj = {...parsed, 坐标: formattedCoord};
    const wbRel = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
    const libraries = decl?.libraries ?? {};
    const kind = recognizeWorldbookFile(wbRel, libraries);
    let formattedText = formatAsYaml(updatedObj, {kind, libraries});
    const leadingComments = extractLeadingComments(originalText).trimEnd();
    if (leadingComments) {
      formattedText = `${leadingComments}\n${formattedText}`;
    }
    return JSON.stringify({
      ok: true,
      file: relPath,
      content: formattedText,
      formattedCoord,
      resolvedOffset,
    });
  }

  if (action === 'setBasemap') {
    const rawLocationId =
      typeof payload.locationId === 'string' ? payload.locationId.trim() : '';
    const rawFile = typeof payload.file === 'string' ? payload.file.trim() : '';
    if (!isSafeBasemapRelFile(rawFile)) {
      return JSON.stringify({
        ok: false,
        error: '底图文件须为安全的相对路径，后缀限于 .svg / .png / .jpg / .jpeg / .webp',
      });
    }
    const rawBounds = payload.bounds;
    if (!Array.isArray(rawBounds) || rawBounds.length !== 4) {
      return JSON.stringify({
        ok: false,
        error: 'bounds 须为长度 4 的数组 [西, 南, 东, 北]',
      });
    }

    const graph = buildSpatialGraph(catalog, decl);
    const spatial = graph.spatial;
    const boundLabels = ['西', '南', '东', '北'];
    const parsedBounds = [];
    for (let i = 0; i < 4; i++) {
      const resolved = resolveSpatialOffsetComponent(rawBounds[i], spatial, boundLabels[i]);
      if (!resolved.ok) {
        return JSON.stringify({ok: false, error: resolved.error});
      }
      parsedBounds.push(resolved.value);
    }
    if (!(parsedBounds[0] < parsedBounds[2] && parsedBounds[1] < parsedBounds[3])) {
      return JSON.stringify({
        ok: false,
        error: '底图范围须满足 西 < 东 且 南 < 北',
      });
    }

    const preferUnit =
      typeof payload.preferUnit === 'string' && payload.preferUnit.trim()
        ? payload.preferUnit.trim()
        : null;
    let formattedBounds;
    try {
      formattedBounds = formatBasemapBounds(parsedBounds, spatial, preferUnit);
    } catch (err) {
      return JSON.stringify({ok: false, error: err?.message ?? String(err)});
    }
    if (spatial) {
      for (const item of formattedBounds) {
        const check = parseLengthValue(item, spatial);
        if (!check.ok || !Number.isFinite(check.value)) {
          return JSON.stringify({ok: false, error: `格式化范围无法解析：${item}`});
        }
      }
    }

    let relPath;
    let originalText = '';
    let parsedObj;
    if (!rawLocationId) {
      relPath = '世界书/地点/地点.txt';
      originalText = typeof mount.normalized[relPath] === 'string' ? mount.normalized[relPath] : '';
      if (originalText) {
        try {
          parsedObj = parseYaml(originalText);
        } catch (err) {
          return JSON.stringify({
            ok: false,
            error: `地点总览 YAML 解析失败：${err?.message ?? String(err)}`,
          });
        }
        if (!parsedObj || typeof parsedObj !== 'object' || Array.isArray(parsedObj)) {
          return JSON.stringify({ok: false, error: `地点文件根节点须为 YAML 映射：${relPath}`});
        }
      } else {
        parsedObj = {概况: '地点总览。'};
      }
    } else {
      const entry = (catalog.entries?.地点 ?? []).find(item => item.id === rawLocationId);
      if (!entry) {
        return JSON.stringify({ok: false, error: `地点不存在：${rawLocationId}`});
      }
      relPath = toProjectRelPath(entry.文件, mount.normalized);
      originalText = mount.normalized[relPath];
      if (typeof originalText !== 'string') {
        return JSON.stringify({ok: false, error: `地点文件不存在：${relPath}`});
      }
      try {
        parsedObj = parseYaml(originalText);
      } catch (err) {
        return JSON.stringify({
          ok: false,
          error: `地点 YAML 解析失败：${err?.message ?? String(err)}`,
        });
      }
      if (!parsedObj || typeof parsedObj !== 'object' || Array.isArray(parsedObj)) {
        return JSON.stringify({ok: false, error: `地点文件根节点须为 YAML 映射：${relPath}`});
      }
    }

    const updatedObj = {
      ...parsedObj,
      底图: {
        文件: rawFile,
        范围: formattedBounds,
      },
    };
    const wbRel = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
    const libraries = decl?.libraries ?? {};
    const kind = recognizeWorldbookFile(wbRel, libraries);
    let formattedText = formatAsYaml(updatedObj, {kind, libraries});
    const leadingComments = originalText ? extractLeadingComments(originalText).trimEnd() : '';
    if (leadingComments) {
      formattedText = `${leadingComments}\n${formattedText}`;
    }
    return JSON.stringify({
      ok: true,
      file: relPath,
      content: formattedText,
      basemap: parseBasemapMeta(updatedObj.底图, spatial),
    });
  }

  if (action === 'clearBasemap') {
    const rawLocationId =
      typeof payload.locationId === 'string' ? payload.locationId.trim() : '';
    let relPath;
    if (!rawLocationId) {
      relPath = '世界书/地点/地点.txt';
    } else {
      const entry = (catalog.entries?.地点 ?? []).find(item => item.id === rawLocationId);
      if (!entry) {
        return JSON.stringify({ok: false, error: `地点不存在：${rawLocationId}`});
      }
      relPath = toProjectRelPath(entry.文件, mount.normalized);
    }
    const originalText = mount.normalized[relPath];
    if (typeof originalText !== 'string') {
      return JSON.stringify({ok: false, error: `地点文件不存在：${relPath}`});
    }
    let parsedObj;
    try {
      parsedObj = parseYaml(originalText);
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: `地点 YAML 解析失败：${err?.message ?? String(err)}`,
      });
    }
    if (!parsedObj || typeof parsedObj !== 'object' || Array.isArray(parsedObj)) {
      return JSON.stringify({ok: false, error: `地点文件根节点须为 YAML 映射：${relPath}`});
    }
    const updatedObj = {...parsedObj};
    delete updatedObj.底图;
    const wbRel = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
    const libraries = decl?.libraries ?? {};
    const kind = recognizeWorldbookFile(wbRel, libraries);
    let formattedText = formatAsYaml(updatedObj, {kind, libraries});
    const leadingComments = extractLeadingComments(originalText).trimEnd();
    if (leadingComments) {
      formattedText = `${leadingComments}\n${formattedText}`;
    }
    return JSON.stringify({
      ok: true,
      file: relPath,
      content: formattedText,
      basemap: null,
    });
  }

  return JSON.stringify({
    ok: false,
    error: `不支持的空间编辑动作：${action || '空'}`,
  });
}

/**
 * 计算目标层物理范围、等比 viewBox 与子地点/通道像素对照表（单一事实源委托 core/spatial-basemap.mjs）。
 */
async function ideMapBasemapCanvas(filesJson, optionsJson = '{}') {
  try {
    const rawFiles = JSON.parse(filesJson);
    const options = parseOptionalJson(optionsJson, {}) ?? {};
    const cleanFiles = stripNovelFiles(rawFiles);
    const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
    const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, {
      fs: mount.fs,
      path: mount.path,
    });
    const graph = buildSpatialGraph(catalog, decl);
    const canvas = computeLayerBasemapCanvas(graph, {
      catalog,
      parentId: options.parentId ?? null,
      spaceId: options.spaceId ?? null,
      width: options.width,
      height: options.height,
      paddingRatio: options.paddingRatio,
      bounds: options.bounds,
    });
    return JSON.stringify({ok: true, ...canvas});
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err?.message ?? String(err),
    });
  }
}

/**
 * 静态安全 SVG 子集校验（单一事实源委托 core/spatial.mjs::validateSafeSvg）。
 */
function ideValidateSafeSvg(svgText) {
  const result = validateSafeSvg(typeof svgText === 'string' ? svgText : '');
  return JSON.stringify({ok: result.ok, errors: result.errors});
}

/**
 * 底图两点/标尺校准反算（单一事实源委托 core/spatial-basemap.mjs::calibrateBasemapBounds）。
 * 支持可选传入 spatial 或 files 以同时解析带单位标尺距离并输出格式化 boundsFormatted。
 */
async function ideCalibrateBasemapBounds(payloadJson) {
  try {
    const payload = JSON.parse(payloadJson);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return JSON.stringify({ok: false, error: '校准载荷须为 JSON 对象'});
    }

    let spatial = null;
    if (payload.spatial && typeof payload.spatial === 'object') {
      const sp = payload.spatial;
      if (sp.基准单位 && sp.单位换算) {
        spatial = sp;
      } else if (sp.baseUnit && sp.units) {
        spatial = {
          基准单位: String(sp.baseUnit),
          单位换算: sp.units,
          时间基准: String(sp.timeBase ?? '日'),
          行程速率: sp.rates ?? {},
          默认行程: String(sp.defaultRate ?? ''),
          地形系数: sp.terrainFactors ?? {},
        };
      }
    } else if (payload.files && typeof payload.files === 'object') {
      const cleanFiles = stripNovelFiles(payload.files);
      const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
      const {decl} = await compileWorldbook(WORLDBOOK_ROOT, {
        fs: mount.fs,
        path: mount.path,
      });
      spatial = decl?.spatial ?? null;
    }

    const params = {...payload};
    if (params.mode === 'ruler' && params.knownDistance !== undefined && params.knownDistanceBase === undefined) {
      const resolved = resolveSpatialOffsetComponent(params.knownDistance, spatial, '标尺距离');
      if (!resolved.ok) {
        return JSON.stringify({ok: false, error: resolved.error});
      }
      params.knownDistanceBase = resolved.value;
    }
    if (params.mode === 'ruler') {
      if (typeof params.centerWorldX === 'string') {
        const rx = resolveSpatialOffsetComponent(params.centerWorldX, spatial, '图心 X');
        if (!rx.ok) return JSON.stringify({ok: false, error: rx.error});
        params.centerWorldX = rx.value;
      }
      if (typeof params.centerWorldY === 'string') {
        const ry = resolveSpatialOffsetComponent(params.centerWorldY, spatial, '图心 Y');
        if (!ry.ok) return JSON.stringify({ok: false, error: ry.error});
        params.centerWorldY = ry.value;
      }
    }
    if (params.mode === 'two_points') {
      for (const anchorKey of ['anchorA', 'anchorB']) {
        const anchor = params[anchorKey];
        if (!anchor || typeof anchor !== 'object') continue;
        const copy = {...anchor};
        if (typeof copy.worldX === 'string') {
          const rx = resolveSpatialOffsetComponent(copy.worldX, spatial, '锚点 X');
          if (!rx.ok) return JSON.stringify({ok: false, error: rx.error});
          copy.worldX = rx.value;
        }
        if (typeof copy.worldY === 'string') {
          const ry = resolveSpatialOffsetComponent(copy.worldY, spatial, '锚点 Y');
          if (!ry.ok) return JSON.stringify({ok: false, error: ry.error});
          copy.worldY = ry.value;
        }
        params[anchorKey] = copy;
      }
    }

    const result = calibrateBasemapBounds(params);
    if (!result.ok) {
      return JSON.stringify(result);
    }
    const preferUnit =
      typeof payload.preferUnit === 'string' && payload.preferUnit.trim()
        ? payload.preferUnit.trim()
        : null;
    const boundsFormatted = formatBasemapBounds(result.boundsBase, spatial, preferUnit);
    const maxErrorText =
      spatial && Number.isFinite(result.maxErrorBase)
        ? formatDistance(result.maxErrorBase, spatial)
        : null;
    return JSON.stringify({
      ...result,
      boundsFormatted,
      maxErrorText,
    });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err?.message ?? String(err),
    });
  }
}

/**
 * What-If 多世界线推演（零重写，全部委托 core/what-if.mjs::whatIf）。
 */
async function ideRunWhatIf(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});

  const compiled = await compileWorldbook(WORLDBOOK_ROOT, {
    fs: mount.fs,
    path: mount.path,
  });
  const {catalog, decl, issues} = compiled;

  const whatIfOptions = {issues};
  if (typeof options.worldline === 'string' && options.worldline.trim()) {
    whatIfOptions.世界线 = options.worldline.trim();
  }
  if (typeof options.plan === 'string' && options.plan.trim()) {
    whatIfOptions.方案 = options.plan.trim();
  }
  if (Array.isArray(options.excludedEvents) && options.excludedEvents.length > 0) {
    whatIfOptions.排除 = options.excludedEvents.map(String).filter(Boolean);
  }
  if (Array.isArray(options.disabledGroups) && options.disabledGroups.length > 0) {
    whatIfOptions.停用角色组 = options.disabledGroups.map(String).filter(Boolean);
  }
  if (options.branches) {
    if (Array.isArray(options.branches)) {
      whatIfOptions.分支 = options.branches
        .filter(item => item && (item.事件ID || item.eventId) && (item.分支ID || item.branchId))
        .map(item => ({
          事件ID: String(item.事件ID ?? item.eventId),
          分支ID: String(item.分支ID ?? item.branchId),
        }));
    } else if (typeof options.branches === 'object') {
      whatIfOptions.分支 = Object.entries(options.branches)
        .filter(([k, v]) => k && typeof v === 'string' && v.trim())
        .map(([k, v]) => ({事件ID: String(k), 分支ID: String(v).trim()}));
    }
  }

  const rawResult = whatIf(catalog, decl, whatIfOptions);

  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const chainMap = new Map((catalog.chains ?? []).map(ch => [ch.id, ch]));
  const groupMap = new Map((catalog.groups ?? []).map(g => [g.id, g]));
  const eventToChain = new Map();
  for (const ch of catalog.chains ?? []) {
    for (const evId of Array.isArray(ch.内容?.事件) ? ch.内容.事件 : []) {
      if (!eventToChain.has(evId)) eventToChain.set(evId, ch.id);
    }
  }

  const enrichEvent = (id, extra = {}) => {
    const ev = eventMap.get(id);
    const file = ev ? toProjectRelPath(ev.文件, mount.normalized) : '';
    return {
      id,
      title: String(ev?.内容?.事件标题 || id),
      summary: String(ev?.内容?.事件概要 || '').slice(0, 180),
      earliest: String(ev?.内容?.触发时间?.最早 || ''),
      latest: String(ev?.内容?.触发时间?.最晚 || ''),
      mainType: String(ev?.内容?.主类型 || ''),
      chainId: eventToChain.get(id) ?? '',
      participants: Array.isArray(ev?.内容?.核心参与者) ? ev.内容.核心参与者 : [],
      file,
      line: file ? findSymbolLine(mount.normalized[file] ?? '', '事件', id) : 1,
      ...extra,
    };
  };

  const excludedSet = new Set(rawResult.输入?.排除 ?? []);
  const removed = (rawResult.没发生 ?? []).map(id =>
    enrichEvent(id, {
      reason: excludedSet.has(id) ? '手动排除' : '前置因果级联阻断',
    }),
  );
  const added = (rawResult.新发生 ?? []).map(id =>
    enrichEvent(id, {
      reason: '分岔后新满足触发门槛',
    }),
  );
  const branchChanged = (rawResult.分支不同 ?? []).map(item =>
    enrichEvent(item.事件ID, {
      defaultBranch: String(item.默认分支 ?? ''),
      ifBranch: String(item.if分支 ?? ''),
    }),
  );
  const statusChanged = (rawResult.停住的事件串 ?? []).map(chainId => {
    const ch = chainMap.get(chainId);
    const file = ch ? toProjectRelPath(ch.文件, mount.normalized) : '';
    return {
      chainId,
      summary: String(ch?.内容?.概述 || ''),
      status: '停滞（结局不可达）',
      file,
      line: file ? findSymbolLine(mount.normalized[file] ?? '', '事件串', chainId) : 1,
    };
  });

  // 汇总受影响角色
  const charImpactMap = new Map();
  const touchChar = (groupId, reason, eventId = '') => {
    const g = groupMap.get(groupId);
    const file = g ? toProjectRelPath(g.文件, mount.normalized) : '';
    if (!charImpactMap.has(groupId)) {
      charImpactMap.set(groupId, {
        groupId,
        displayName: String(g?.内容?.显示名 || groupId),
        reasons: new Set(),
        events: new Set(),
        file,
        line: file ? findSymbolLine(mount.normalized[file] ?? '', '角色组', groupId) : 1,
      });
    }
    const entry = charImpactMap.get(groupId);
    entry.reasons.add(reason);
    if (eventId) entry.events.add(eventId);
  };
  for (const gid of rawResult.输入?.停用角色组 ?? []) {
    touchChar(gid, '已停用角色组');
  }
  for (const ev of removed) {
    for (const gid of ev.participants) touchChar(gid, '参与事件未发生', ev.id);
  }
  for (const ev of added) {
    for (const gid of ev.participants) touchChar(gid, '参与新发生事件', ev.id);
  }
  for (const ev of branchChanged) {
    for (const gid of ev.participants) touchChar(gid, '参与事件分支改变', ev.id);
  }

  const affectedCharacters = [...charImpactMap.values()].map(item => ({
    groupId: item.groupId,
    displayName: item.displayName,
    reasons: [...item.reasons],
    events: [...item.events],
    file: item.file,
    line: item.line,
  }));

  const anomalies = (rawResult.异常 ?? []).map(item => ({
    rule: String(item.规则 ?? ''),
    severity: mapDiagnosticSeverity(item.级别),
    file: toProjectRelPath(item.文件, mount.normalized),
    message: String(item.说明 ?? ''),
  }));
  const hasFatal = anomalies.some(a => a.severity === 'error');

  return JSON.stringify({
    ok: !hasFatal,
    input: {
      worldline: rawResult.输入?.世界线 ?? '',
      plan: rawResult.输入?.方案 ?? '',
      axisEnd: rawResult.输入?.时间轴末尾 ?? '',
      excludedEvents: rawResult.输入?.排除 ?? [],
      branches: (rawResult.输入?.分支 ?? []).map(b => ({
        eventId: b.事件ID,
        branchId: b.分支ID,
      })),
      disabledGroups: rawResult.输入?.停用角色组 ?? [],
    },
    summary: {
      removedCount: removed.length,
      addedCount: added.length,
      branchChangedCount: branchChanged.length,
      stoppedChainCount: statusChanged.length,
      affectedCharacterCount: affectedCharacters.length,
      anomalyCount: anomalies.length,
    },
    removed,
    added,
    branchChanged,
    statusChanged,
    affectedCharacters,
    anomalies,
  });
}

/**
 * 动态上下文路由预览（委托 core/context-preview-core.mjs::previewContextCore，注入构建期随包 3 份协议模板）。
 */
async function idePreviewContext(filesJson, optionsJson = '{}') {
  const rawFiles = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const cleanFiles = stripNovelFiles(rawFiles);
  const mount = createVirtualMount(cleanFiles, {includeFixedRoots: true});
  const bundled = getBundledDefaults();
  const templates = {...bundled.templates, ...(options.templates ?? {})};

  const recent = Array.isArray(options.recentMessages)
    ? options.recentMessages.map(String).filter(s => s.trim().length > 0)
    : [];
  const inputText = typeof options.inputText === 'string' ? options.inputText.trim() : '';
  const messages = inputText ? [...recent, inputText] : recent;

  const coreOptions = {
    fs: mount.fs,
    path: mount.path,
    templates,
    raw: true,
    bookkeeping: options.bookkeeping === true,
    消息: messages,
  };
  if (typeof options.worldline === 'string' && options.worldline.trim()) {
    coreOptions.世界线 = options.worldline.trim();
  }
  if (typeof options.plan === 'string' && options.plan.trim()) {
    coreOptions.方案 = options.plan.trim();
  }
  if (typeof options.time === 'string' && options.time.trim()) {
    coreOptions.开局 = options.time.trim();
  }
  if (typeof options.location === 'string' && options.location.trim()) {
    coreOptions.地点 = options.location.trim();
  }
  if (typeof options.scene === 'string' && options.scene.trim()) {
    coreOptions.场景 = options.scene.trim();
  }
  if (Array.isArray(options.presentGroups) && options.presentGroups.length > 0) {
    coreOptions.在场 = options.presentGroups.map(String).filter(Boolean);
  }

  const coreResult = await previewContextCore(WORLDBOOK_ROOT, coreOptions);

  // 补充命中条目的源码路径与标题。
  const {catalog} = await compileWorldbook(WORLDBOOK_ROOT, mount);
  const eventMap = new Map((catalog.events ?? []).map(ev => [ev.id, ev]));
  const groupMap = new Map((catalog.groups ?? []).map(g => [g.id, g]));
  const rendered = String(coreResult.正文 ?? '');
  const sectionCharsMap = coreResult.汇总?.分块字符 ?? {};
  const totalChars = Number(coreResult.汇总?.总字符 ?? [...rendered].length);

  const sections = Object.entries(sectionCharsMap).map(([tag, chars]) => {
    const n = Number(chars) || 0;
    return {
      tag,
      chars: n,
      ratio: totalChars > 0 ? Number((n / totalChars).toFixed(4)) : 0,
    };
  });

  const mapEventHit = item => {
    const id = typeof item === 'string' ? item : String(item?.事件ID ?? item?.id ?? '');
    const ev = eventMap.get(id);
    const file = ev ? toProjectRelPath(ev.文件, mount.normalized) : '';
    return {
      id,
      title: String(ev?.内容?.事件标题 || id),
      reason: String(item?.理由 ?? item?.来源 ?? ''),
      chars: Number(item?.字符 ?? 0),
      file,
      line: file ? findSymbolLine(mount.normalized[file] ?? '', '事件', id) : 1,
    };
  };

  const experiencedEvents = (coreResult.审计?.经历?.选入 ?? []).map(mapEventHit);
  const candidateEvents = (coreResult.审计?.候选?.选入 ?? []).map(mapEventHit);
  const hitCharacters = (coreResult.审计?.在场角色?.选入 ?? []).map(item => {
    const gid = String(item?.角色组ID ?? item?.id ?? '');
    const g = groupMap.get(gid);
    const file = g ? toProjectRelPath(g.文件, mount.normalized) : '';
    return {
      groupId: gid,
      displayName: String(g?.内容?.显示名 || gid),
      form: String(item?.形式 ?? '完整'),
      chars: Number(item?.字符 ?? 0),
      file,
      line: file ? findSymbolLine(mount.normalized[file] ?? '', '角色组', gid) : 1,
    };
  });

  const hitEntries = [];
  for (const [libName, log] of Object.entries(coreResult.审计?.条目 ?? {})) {
    for (const item of Array.isArray(log?.选入) ? log.选入 : []) {
      const eid = typeof item === 'string' ? item : String(item?.ID ?? item?.条目ID ?? item?.id ?? '');
      const found = (catalog.entries?.[libName] ?? []).find(e => e.id === eid);
      const file = found ? toProjectRelPath(found.文件, mount.normalized) : '';
      hitEntries.push({
        library: libName,
        id: eid,
        chars: Number(item?.字符 ?? 0),
        file,
        line: file ? findSymbolLine(mount.normalized[file] ?? '', '条目', `${libName}:${eid}`) : 1,
      });
    }
  }

  return JSON.stringify({
    ok: true,
    input: {
      worldline: coreResult.输入?.世界线 ?? '',
      plan: coreResult.输入?.方案 ?? '',
      time: coreResult.输入?.开局 ?? '',
      location: coreResult.输入?.地点 ?? '',
      scene: coreResult.输入?.场景 ?? '',
      presentGroups: coreResult.输入?.在场 ?? [],
      bookkeeping: options.bookkeeping === true,
      messages,
      settingsSource: coreResult.输入?.运行参数来源 ?? '',
    },
    totalChars,
    sections,
    budget: coreResult.预算 ?? {},
    hitEvents: {
      experienced: experiencedEvents,
      candidates: candidateEvents,
    },
    hitCharacters,
    hitEntries,
    mentions: coreResult.审计?.提及 ?? [],
    anomalies: coreResult.审计?.异常 ?? [],
    rendered,
  });
}

async function inspectProjectStatus(filesJson, optionsJson = '{}') {
  const mount = createVirtualMount(JSON.parse(filesJson));
  return {ok: true, ...await inspectProjectStatusCore(PROJECT_ROOT, {...JSON.parse(optionsJson), ...mount})};
}

async function exportEventTreeMd(filesJson, optionsJson = '{}') {
  const mount = createVirtualMount(JSON.parse(filesJson));
  const {catalog, decl} = await compileWorldbook(WORLDBOOK_ROOT, mount);
  return {ok: true, markdown: exportEventTreeMarkdown(catalog, decl, JSON.parse(optionsJson))};
}

function novelScanTree(filesJson) {
  return {ok: true, ...scanNovelTree(JSON.parse(filesJson))};
}

function novelBuildContextCore(filesJson, chapterPath, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const normsPool = buildMergedNormsPool(options, files);
  return buildNovelContext(files, scanNovelTree(files), chapterPath, {
    ...options,
    ...(normsPool ? {normsPool} : {}),
  });
}

function novelBuildPlayToNovelDraft(playSessionJson, chatEntriesJson = '[]', optionsJson = '{}') {
  const playSession = parseOptionalJson(playSessionJson, {}) ?? {};
  const chatEntries = parseOptionalJson(chatEntriesJson, []) ?? [];
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const normsPool = buildMergedNormsPool(options, null);
  return buildPlayToNovelDraft(playSession, chatEntries, {
    ...options,
    ...(normsPool ? {normsPool} : {}),
  });
}

function normsScanPool(normsFilesJson = '{}', globalNormsFilesJson = '{}') {
  const projectNorms = parseOptionalJson(normsFilesJson, {}) ?? {};
  const globalNorms = parseOptionalJson(globalNormsFilesJson, null);
  return {
    ok: true,
    ...scanNormsPool(projectNorms, {globalFiles: globalNorms}),
  };
}

function normsExportBuiltin(category, nameOrId) {
  return {
    ok: true,
    category,
    name: nameOrId,
    markdown: exportBuiltinPresetMarkdown(category, nameOrId),
  };
}

function normsStringifyConfig(configJson = '{}') {
  const config = parseOptionalJson(configJson, {}) ?? {};
  return {
    ok: true,
    yaml: stringifyNormsConfig(config),
  };
}

function normsValidatePresetName(name) {
  return {
    ok: true,
    name: validatePresetName(name),
  };
}

function normsParsePreset(markdownText = '', category = '文本规范', name = '') {
  return {
    ok: true,
    ...parseNormPresetMarkdown(markdownText, category, name),
  };
}

function normsStringifyPreset(category, metaJson = '{}', body = '') {
  const meta = parseOptionalJson(metaJson, {}) ?? {};
  return {
    ok: true,
    markdown: stringifyNormPreset(category, meta, body),
  };
}

function normsParseStPreset(presetJson, optionsJson = '{}') {
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  return parseSillyTavernPreset(presetJson, options);
}

function normsMergeStPresetMarkdown(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const {parsed, options, ...rest} = payload ?? {};
  return mergeStPresetEntriesMarkdown(parsed, options ?? rest);
}

function normsBuildStConvertPrompt(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const {parsed, options, ...rest} = payload ?? {};
  return buildStPresetConvertPrompt(parsed, options ?? rest);
}

function normsParseStConvertResponse(rawText, optionsJson = '{}') {
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  return parseStPresetConvertResponse(rawText, options);
}

function playUpdatePreferences(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const session = payload.session ?? {};
  const patch = payload.patch ?? {};
  return updatePlayPreferences(session, patch, {nowIso: payload.nowIso});
}

function playResolveNorms(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const pool = buildMergedNormsPool(payload, payload.files ?? null) ?? scanNormsPool({});
  return {
    ok: true,
    ...resolvePlayNorms(payload.preferences ?? null, pool),
  };
}

function playExtractTurnOptions(narration = '') {
  return extractPlayTurnOptions(narration);
}

function novelResolveNorms(payloadJson) {
  const payload = JSON.parse(payloadJson);
  const pool = buildMergedNormsPool(payload, payload.files ?? null) ?? scanNormsPool({});
  const novelTree = payload.novelTree ?? (payload.files ? scanNovelTree(payload.files) : null);
  return {
    ok: true,
    ...resolveNovelNorms(novelTree, payload.branchId ?? null, pool, payload.options ?? {}),
  };
}

function novelCheckConsistencyCore(filesJson, chapterPath = '') {
  const files = JSON.parse(filesJson);
  return checkNovelConsistencyPure(files, scanNovelTree(files), chapterPath);
}

function novelBuildReviewPromptCore(filesJson, chapterPath, fastCheckJson = 'null') {
  const files = JSON.parse(filesJson);
  return buildNovelReviewPrompt(files, scanNovelTree(files), chapterPath, JSON.parse(fastCheckJson));
}

function novelBuildSyncPromptCore(filesJson, chapterPath, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const chapter = findNovelChapter(scanNovelTree(files), chapterPath);
  if (!chapter) throw new Error(`找不到指定章节：${chapterPath}`);
  return buildNovelSyncPrompt(files, chapter, {...JSON.parse(optionsJson), chapterPath});
}

function novelApplySyncProposalCore(filesJson, proposalJson, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = JSON.parse(optionsJson);
  if (options.chapterPath) {
    const chapter = findNovelChapter(scanNovelTree(files), options.chapterPath);
    if (!chapter) throw new Error(`找不到指定章节：${options.chapterPath}`);
    options.chapterPath = chapter.path;
    options.chapterText = files[chapter.path] ?? files[`小说/${chapter.path}`];
  }
  return applyNovelSyncProposal(files, JSON.parse(proposalJson), options);
}

function novelExportCore(filesJson, optionsJson = '{}') {
  const options = JSON.parse(optionsJson);
  const model = buildNovelExportModel(scanNovelTree(JSON.parse(filesJson)), options);
  const result = {ok: true, scope: model.meta.scope, meta: model.meta, stats: model.stats};
  switch (options.format ?? 'md') {
    case 'md':
    case 'markdown':
      return {...result, format: 'md', content: renderNovelMarkdown(model)};
    case 'txt':
    case 'text':
      return {...result, format: 'txt', content: renderNovelText(model)};
    case 'epub':
      return {...result, format: 'epub', entries: buildEpubDocumentEntries(model, options)};
    default:
      throw new Error('小说导出格式须为 md、txt 或 epub');
  }
}

async function novelBuildPlaySeedCore(filesJson, chapterPath, optionsJson = '{}') {
  const files = JSON.parse(filesJson);
  const options = parseOptionalJson(optionsJson, {}) ?? {};
  const tree = scanNovelTree(files);
  const seedResult = await buildNovelPlaySeed(files, tree, chapterPath, options);
  if (!seedResult.ok) return seedResult;

  const {seed} = seedResult;
  const compiled = await compileNovelWorldbook(files);
  const protocol = createProtocol({catalog: compiled.catalog, decl: compiled.decl});
  let state = protocol.seal(seed.sealOptions);
  const appliedCommands = [];
  if (Array.isArray(seed.openingCommands) && seed.openingCommands.length > 0) {
    const applied = applyCommands(protocol, state, seed.openingCommands);
    if (applied.失败?.length > 0) {
      const errs = applied.失败.map(item => `${item.命令} ${item.错误码}：${item.说明}`);
      return {ok: false, stage: 'protocol', errors: errs};
    }
    state = applied.state;
    appliedCommands.push(...seed.openingCommands);
  }
  const now = typeof options.nowIso === 'string' && options.nowIso
    ? options.nowIso
    : new Date().toISOString();
  const saveId = typeof options.saveId === 'string' && options.saveId
    ? options.saveId
    : 'play-seed';
  const bookTitle = typeof options.bookTitle === 'string' && options.bookTitle.trim()
    ? options.bookTitle.trim()
    : (typeof tree.book?.书名 === 'string' ? tree.book.书名.trim() : '');
  const sessionTitle = bookTitle ? `${bookTitle} · ${seed.title}` : seed.title;
  const session = {
    saveId,
    title: sessionTitle,
    mode: 'card',
    living: options.living !== false,
    preferences: normalizePlayPreferences(),
    currentFloor: 0,
    createdAt: now,
    updatedAt: now,
    sourceChapter: seedResult.chapterPath,
  };
  const floorRecord = {
    floor: 0,
    timestamp: now,
    input: '',
    narration: seed.openingSummary,
    keepJson: null,
    expansions: null,
    createdFiles: [],
    movedFiles: [],
    commands: appliedCommands,
    applied: [],
    warnings: seedResult.warnings ?? [],
    state,
  };
  const chatLines = [
    {is_user: false, name: sessionTitle, mes: seed.openingSummary, send_date: now, floor: 0},
  ];
  return {
    ok: true,
    chapterPath: seedResult.chapterPath,
    seed,
    session,
    state,
    floorRecord,
    chatLines,
    summary: summarizePlayState(session, state, compiled.catalog),
    warnings: seedResult.warnings ?? [],
  };
}

function novelStringifyMarkdownCore(frontmatterJson, body = '') {
  return stringifyNovelMarkdown(JSON.parse(frontmatterJson), body);
}

function novelParseMarkdownCore(markdownText = '') {
  return parseNovelMarkdown(markdownText);
}

function novelStringifyYamlCore(valueJson) {
  return stringifyYaml(JSON.parse(valueJson), {lineWidth: 0});
}

function playStatus(payloadJson) {
  const {state, session} = JSON.parse(payloadJson);
  return {ok: true, ...summarizePlayState(session, state)};
}

function searchTextLines(linesJson, pattern) {
  const matcher = new RegExp(pattern, 'u');
  return JSON.parse(linesJson).flatMap((line, i) => matcher.test(line) ? [i + 1] : []);
}

const METHODS = Object.freeze({
  inspectProjectStatus,
  exportEventTreeMd,
  novelScanTree,
  novelBuildContextCore,
  novelBuildPlayToNovelDraft,
  novelCheckConsistencyCore,
  novelBuildReviewPromptCore,
  novelBuildSyncPromptCore,
  novelApplySyncProposalCore,
  novelExportCore,
  novelBuildPlaySeedCore,
  novelStringifyMarkdownCore,
  novelParseMarkdownCore,
  novelStringifyYamlCore,
  novelResolveNorms,
  normsScanPool,
  normsExportBuiltin,
  normsStringifyConfig,
  normsValidatePresetName,
  normsParsePreset,
  normsStringifyPreset,
  normsParseStPreset,
  normsMergeStPresetMarkdown,
  normsBuildStConvertPrompt,
  normsParseStConvertResponse,
  playUpdatePreferences,
  playResolveNorms,
  playExtractTurnOptions,
  playStatus,
  searchTextLines,
  checkWorldbook,
  compileAndRoute,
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
  ideInspectProject,
  ideFormatWorldbook,
  ideMigrateProfiles,
  ideCreateEntityTemplate,
  ideParseEntityForm,
  ideSerializeEntityForm,
  ideBuildWorldVisuals,
  ideRunWhatIf,
  idePreviewContext,
  ideQuerySpatialDistance,
  ideRenderLocationSlice,
  ideUpdateLocationSpatial,
  ideMapBasemapCanvas,
  ideValidateSafeSvg,
  ideCalibrateBasemapBounds,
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
