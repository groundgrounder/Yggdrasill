// 作者工坊服务端核心工作区封装：100% 复用 core/、checker/、view/data.mjs、adapter/ 与 theme-tool.mjs。
import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkWorldbook} from '../../checker/index.mjs';
import {whatIf} from '../../core/what-if.mjs';
import {previewContext, ContextError} from '../../core/context-preview.mjs';
import {exportEventTreeMarkdown} from '../../core/tree-export.mjs';
import {formatWorldbook, formatYamlText, recognizeWorldbookFile} from '../../core/format.mjs';
import {migrateWorldbookProfiles} from '../../core/migrate.mjs';
import {embedCardInPng} from '../../core/sha256.mjs';
import {parseYaml} from '../../core/yaml.mjs';
import {codepointCompare, isMap, isText, list} from '../../core/utils.mjs';
import {digest, impactOf, loadProject, loadViewData} from '../../view/data.mjs';
import {atomicWrite} from '../../view/store.mjs';
import {packCard as runPackCard, PackError} from '../../adapter/pack.mjs';
import {buildFaceYaml, createCardMemFs, inspectCard, unpackCard as runUnpackCard, UnpackError} from '../../adapter/unpack.mjs';
import {validateThemesDir} from '../../skills/ygg-theme/scripts/theme-tool.mjs';
import {collectProjectUserFiles, createSnapshotManager, isInsidePath, SnapshotError} from './snapshots.mjs';

const HERE = defaultPath.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = defaultPath.resolve(HERE, '..', '..');
const ADAPTER_DIR = defaultPath.join(REPO_ROOT, 'adapter');

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROTECTED_MANAGED_ROOTS = new Set([
  '',
  '.',
  '世界书',
  '外观',
  '世界树文档',
  '作者资料',
  '世界书/设定',
  '世界书/角色',
  '世界书/历史',
  '世界书/历史/事件',
  '世界书/历史/事件串',
  '世界书/历史/开局方案',
  '世界书/历史/世界线',
]);
const MAX_SEARCH_MATCHES = 200;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_WRITE_BYTES = 2 * 1024 * 1024;
const MAX_CARD_BYTES = 50 * 1024 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SEMANTIC_ORDER = ['设定', '角色', '条目', '事件串', '事件', '开局与世界线', '卡面与外观', '其他'];

function isProtectedManagedPath(relPath) {
  const trimmed = String(relPath ?? '').trim().replace(/\/+$/, '');
  if (PROTECTED_MANAGED_ROOTS.has(trimmed)) return true;
  if (trimmed.startsWith('世界树文档/') || trimmed.startsWith('作者资料/')) return true;
  return trimmed.split('/').some(seg => seg === '.git' || seg === 'node_modules' || seg === '作者资料');
}

function enrichViewSnapshotDeclarations(view, decl) {
  if (!decl || typeof decl !== 'object') return view;
  return {
    ...view,
    声明: {
      ...view.声明,
      条目库: isMap(decl.libraries) ? decl.libraries : {},
      角色分类: isMap(decl.roleClasses) ? decl.roleClasses : {},
      等级: isMap(decl.ladders) ? decl.ladders : {},
      能力: isMap(decl.ability) ? decl.ability : {},
      文本规范: isMap(decl.textRules) ? decl.textRules : {},
      词表: isMap(decl.variables?.词表) ? decl.variables.词表 : {},
      事件结果定义: isMap(decl.classification?.事件结果) ? decl.classification.事件结果 : {},
    },
  };
}

function toProjectWorldbookPath(relPath) {
  const clean = String(relPath ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean === '.') return '世界书';
  return clean.startsWith('世界书/') ? clean : `世界书/${clean}`;
}

export class StudioError extends Error {
  constructor(message, status = 400, code = 'studio.error') {
    super(message);
    this.name = 'StudioError';
    this.status = status;
    this.code = code;
  }
}

export function assertNoDangerousKeys(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertNoDangerousKeys(item, seen);
    return;
  }
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new StudioError(`请求体含危险键：${key}`, 400, 'security.dangerous_key');
    }
    assertNoDangerousKeys(value[key], seen);
  }
}

function classifySemanticGroup(relPath) {
  if (relPath === '卡面.yaml' || relPath === 'yggdrasill.yaml' || relPath.startsWith('外观/')) {
    return '卡面与外观';
  }
  const sub = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
  if (sub.startsWith('设定/')) return '设定';
  if (sub.startsWith('角色/')) return '角色';
  if (sub.startsWith('历史/事件串/')) return '事件串';
  if (sub.startsWith('历史/事件/')) return '事件';
  if (sub.startsWith('历史/开局方案/') || sub.startsWith('历史/世界线/') || sub === '历史/开局选项.yaml') {
    return '开局与世界线';
  }
  if (sub.includes('/')) {
    const top = sub.split('/')[0];
    if (top !== '历史' && top !== '设定' && top !== '角色') return '条目';
  }
  return '其他';
}

function buildDirectoryTree(files) {
  const root = {children: new Map()};
  for (const entry of files) {
    const parts = entry.path.split('/');
    let cur = root;
    let acc = '';
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isFile = i === parts.length - 1;
      if (!cur.children.has(part)) {
        cur.children.set(part, {
          name: part,
          path: acc,
          kind: isFile ? 'file' : 'directory',
          children: isFile ? undefined : new Map(),
        });
      }
      cur = cur.children.get(part);
    }
  }

  function toArray(map) {
    const nodes = [...map.values()].map(node => ({
      name: node.name,
      path: node.path,
      kind: node.kind,
      ...(node.children ? {children: toArray(node.children)} : {}),
    }));
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return codepointCompare(a.name, b.name);
    });
    return nodes;
  }

  return toArray(root.children);
}

function buildSemanticTree(files) {
  const buckets = new Map(SEMANTIC_ORDER.map(name => [name, []]));
  for (const entry of files) {
    buckets.get(entry.group)?.push(entry);
  }

  const semantic = [];
  for (const groupName of SEMANTIC_ORDER) {
    const groupFiles = buckets.get(groupName) ?? [];
    let items;

    if (groupName === '角色') {
      // 按角色组折叠分组
      const byRole = new Map();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\/角色\//, '');
        const roleId = sub.split('/')[0] || f.name;
        if (!byRole.has(roleId)) byRole.set(roleId, []);
        byRole.get(roleId).push(f);
      }
      items = [...byRole.entries()]
        .sort((a, b) => codepointCompare(a[0], b[0]))
        .map(([roleId, listFiles]) => {
          const groupYamlPath = `世界书/角色/${roleId}/角色组.yaml`;
          const groupBasicPath = `世界书/角色/${roleId}/基本信息.txt`;
          const hasGroupBasic = listFiles.some(x => x.path === groupBasicPath);
          const rankOf = file => {
            if (file.path === groupYamlPath) return 0;
            if (file.path === groupBasicPath) return 1;
            return 2;
          };
          const orderedFiles = [...listFiles].sort(
            (a, b) => rankOf(a) - rankOf(b) || codepointCompare(a.path, b.path),
          );
          return {
            id: `role:${roleId}`,
            label: roleId,
            kind: 'folder',
            path: orderedFiles.find(x => x.path === groupYamlPath)?.path ?? null,
            badge: `${orderedFiles.length}`,
            children: orderedFiles.map(f => {
              const label = f.path.replace(`世界书/角色/${roleId}/`, '');
              const badge = f.path === groupBasicPath
                ? '组级'
                : (hasGroupBasic && /^档案\/[^/]+\/基本信息\.txt$/u.test(label) ? '增量' : undefined);
              return {
                id: f.path,
                label,
                path: f.path,
                kind: 'file',
                ...(badge ? {badge} : {}),
              };
            }),
          };
        });
    } else if (groupName === '事件') {
      // 按事件ID折叠分组
      const byEvent = new Map();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\/历史\/事件\//, '');
        const eventId = sub.split('/')[0] || f.name;
        if (!byEvent.has(eventId)) byEvent.set(eventId, []);
        byEvent.get(eventId).push(f);
      }
      items = [...byEvent.entries()]
        .sort((a, b) => codepointCompare(a[0], b[0]))
        .map(([eventId, listFiles]) => {
          const mainFile = listFiles.find(x => x.path.endsWith('/事件.txt'));
          if (listFiles.length === 1 && mainFile) {
            return {
              id: mainFile.path,
              label: eventId,
              path: mainFile.path,
              kind: 'file',
            };
          }
          return {
            id: `event:${eventId}`,
            label: eventId,
            kind: 'folder',
            path: mainFile?.path ?? null,
            badge: `${listFiles.length}`,
            children: listFiles.map(f => ({
              id: f.path,
              label: f.path.replace(`世界书/历史/事件/${eventId}/`, ''),
              path: f.path,
              kind: 'file',
            })),
          };
        });
    } else if (groupName === '条目') {
      const byLib = new Map();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\//, '');
        const lib = sub.split('/')[0] || '其他';
        if (!byLib.has(lib)) byLib.set(lib, []);
        byLib.get(lib).push(f);
      }
      items = [...byLib.entries()]
        .sort((a, b) => codepointCompare(a[0], b[0]))
        .map(([lib, listFiles]) => ({
          id: `lib:${lib}`,
          label: lib,
          kind: 'folder',
          path: null,
          badge: `${listFiles.length}`,
          children: listFiles.map(f => ({
            id: f.path,
            label: f.path.replace(`世界书/${lib}/`, ''),
            path: f.path,
            kind: 'file',
          })),
        }));
    } else {
      items = groupFiles.map(f => ({
        id: f.path,
        label: f.path.replace(/^世界书\//, ''),
        path: f.path,
        kind: 'file',
      }));
    }

    semantic.push({
      name: groupName,
      count: groupFiles.length,
      items,
    });
  }

  return semantic;
}

function extractLineNumber(text) {
  if (typeof text !== 'string') return null;
  const patterns = [
    /at line\s+(\d+)/i,
    /line\s+(\d+)(?:,\s*col|\s*:)/i,
    /第\s*(\d+)\s*行/,
  ];
  for (const re of patterns) {
    const match = re.exec(text);
    if (match) {
      const line = Number(match[1]);
      if (Number.isInteger(line) && line >= 1) return line;
    }
  }
  return null;
}

function mapIssueToProjectPath(issueFile) {
  if (typeof issueFile !== 'string' || !issueFile || issueFile === '.') return null;
  const clean = issueFile.replace(/\\/g, '/').replace(/^\.\//, '');
  if (clean === '卡面.yaml' || clean === 'yggdrasill.yaml' || clean.startsWith('外观/') || clean.startsWith('世界书/')) {
    return clean;
  }
  return `世界书/${clean}`;
}

async function resolveWorldbookDirectory(inputPath, {fs, path}) {
  const resolved = path.resolve(inputPath);
  let st;
  try { st = await fs.stat(resolved); }
  catch { throw new StudioError(`目标目录不存在或不可读：${inputPath}`, 400, 'workspace.not_found'); }
  if (!st.isDirectory()) {
    throw new StudioError(`目标路径不是目录：${inputPath}`, 400, 'workspace.not_dir');
  }

  // 若用户传入的是项目根目录（包含 世界书/ 子目录），自动定位到其 世界书/ 子目录。
  const nestedWorldbook = path.join(resolved, '世界书');
  try {
    const nestedStat = await fs.stat(nestedWorldbook);
    if (nestedStat.isDirectory()) {
      const realWorldbook = await fs.realpath(nestedWorldbook);
      const realProject = await fs.realpath(resolved);
      return {projectRoot: realProject, worldbookPath: realWorldbook};
    }
  } catch {
    // 传入的本身就是世界书目录
  }

  const realWorldbook = await fs.realpath(resolved);
  const realProject = path.dirname(realWorldbook);
  return {projectRoot: realProject, worldbookPath: realWorldbook};
}

async function pathExists(fs, target, kind = 'any') {
  try {
    const st = await fs.lstat(target);
    if (st.isSymbolicLink()) return false;
    if (kind === 'file') return st.isFile();
    if (kind === 'dir') return st.isDirectory();
    return true;
  } catch {
    return false;
  }
}

export async function createStudioWorkspace({
  worldbook = null,
  card = null,
  snapshotDir = null,
  readonly = null,
  allowExampleWrite = false,
  fs = defaultFs,
  path = defaultPath,
} = {}) {
  if (worldbook && card) {
    throw new StudioError('不能同时指定 worldbook 与 card', 400, 'workspace.conflict');
  }
  if (!worldbook && !card) {
    throw new StudioError('必须指定 --worldbook 或 --card', 400, 'workspace.missing_target');
  }

  const mode = card ? 'card' : 'directory';
  let dataFs = fs;
  let dataPath = path;
  let projectRoot;
  let worldbookPath;
  let projectName;
  let isReadonly = false;
  let readonlyReason = null;
  let cardInfo = null;
  let cardVirtualExtras = new Map();
  let cardThemes = [];
  let bundleTemplates = null;
  let snapshotManager = null;

  if (mode === 'card') {
    let inspected;
    try {
      inspected = await inspectCard(card, {fs});
    } catch (error) {
      throw new StudioError(error?.message ?? '无法读取成品卡', 400, error?.code ?? 'card.invalid');
    }
    const mem = createCardMemFs(inspected.bundle.files);
    dataFs = mem.fs;
    dataPath = mem.path;
    worldbookPath = inspected.bundle.root;
    projectRoot = mem.path.dirname(worldbookPath);
    cardInfo = inspected.cardInfo;
    projectName = inspected.cardInfo.名称 || path.basename(card);
    isReadonly = true;
    readonlyReason = '成品卡只读模式不支持编辑、格式化或快照回滚，请先解包为本地目录';
    cardThemes = Array.isArray(inspected.bundle.themes) ? inspected.bundle.themes : [];
    if (isMap(inspected.bundle.templates)) bundleTemplates = inspected.bundle.templates;

    // 在纯内存只读模式下补充展示还原后的 卡面.yaml 与 外观/ 主题文件，不触碰磁盘
    try {
      cardVirtualExtras.set('卡面.yaml', buildFaceYaml(inspected.card, inspected.bundle));
    } catch {
      // 忽略异常卡面
    }
    if (cardThemes.length === 1) {
      const theme = cardThemes[0];
      if (typeof theme.css === 'string' && theme.css.length > 0) {
        cardVirtualExtras.set('外观/样式.css', theme.css);
      }
    } else if (cardThemes.length > 1) {
      for (const theme of cardThemes) {
        if (typeof theme.css === 'string' && theme.css.length > 0) {
          cardVirtualExtras.set(`外观/${theme.id}/样式.css`, theme.css);
        }
      }
    }
  } else {
    const resolved = await resolveWorldbookDirectory(worldbook, {fs, path});
    projectRoot = resolved.projectRoot;
    worldbookPath = resolved.worldbookPath;
    projectName = path.basename(projectRoot) || path.basename(worldbookPath);

    // 内置示例目录默认开启只读保护，避免预览误脏仓库
    const examplesDir = path.join(REPO_ROOT, 'examples');
    const inExamples = isInsidePath(examplesDir, worldbookPath, path);
    if (readonly === true) {
      isReadonly = true;
      readonlyReason = '当前工作区已设为只读模式';
    } else if (inExamples && !allowExampleWrite && readonly !== false) {
      isReadonly = true;
      readonlyReason = '内置示例默认以只读模式打开，避免误改仓库文件';
    }

    snapshotManager = createSnapshotManager({
      projectRoot,
      worldbookPath,
      snapshotDir,
      fs,
      path,
    });
  }

  let writeChain = Promise.resolve();
  const withWriteLock = fn => {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => {});
    return next;
  };

  function assertWritable(actionLabel = '写入') {
    if (mode === 'card') {
      throw new StudioError(readonlyReason, 403, 'studio.readonly_card');
    }
    if (isReadonly) {
      throw new StudioError(readonlyReason || `当前工作区只读，禁止${actionLabel}`, 403, 'studio.readonly');
    }
  }

  /**
   * 校验并规范化相对路径，防止路径穿越、绝对路径、危险键名与符号链接逃逸。
   */
  function normalizeRelPath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new StudioError('文件路径不能为空', 400, 'path.empty');
    }
    if (rawPath.includes('\0') || rawPath.includes('\\')) {
      throw new StudioError(`非法文件路径：${rawPath}`, 400, 'path.invalid');
    }
    const trimmed = rawPath.trim();
    if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
      throw new StudioError(`禁止使用绝对路径：${rawPath}`, 400, 'path.absolute');
    }
    const segments = trimmed.split('/');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..' || seg.startsWith('.') || DANGEROUS_KEYS.has(seg)) {
        throw new StudioError(`路径包含非法段：${rawPath}`, 400, 'path.traversal');
      }
    }
    if (trimmed === '卡面.yaml' || trimmed === 'yggdrasill.yaml'
      || trimmed.startsWith('外观/') || trimmed.startsWith('世界书/')) {
      return trimmed;
    }
    return `世界书/${trimmed}`;
  }

  async function resolveDiskPath(rawPath, {mustExist = false} = {}) {
    const canonical = normalizeRelPath(rawPath);
    const parts = canonical.split('/');
    const isWorldbook = canonical.startsWith('世界书/');
    const containRoot = isWorldbook ? worldbookPath : projectRoot;
    const absPath = isWorldbook
      ? path.join(worldbookPath, ...parts.slice(1))
      : path.join(projectRoot, ...parts);

    if (!isInsidePath(containRoot, absPath, path)) {
      throw new StudioError(`路径越界：${rawPath}`, 400, 'path.escape');
    }

    // 检查已有祖先与目标自身，拒绝符号链接逃逸
    let cursor = absPath;
    for (;;) {
      try {
        const st = await fs.lstat(cursor);
        if (st.isSymbolicLink()) {
          throw new StudioError(`禁止访问符号链接：${canonical}`, 400, 'path.symlink');
        }
        const realCursor = await fs.realpath(cursor);
        if (!isInsidePath(containRoot, realCursor, path)) {
          throw new StudioError(`路径越界：${canonical}`, 400, 'path.escape');
        }
        break;
      } catch (error) {
        if (error instanceof StudioError) throw error;
        if (error?.code === 'ENOENT') {
          if (mustExist && cursor === absPath) {
            throw new StudioError(`文件不存在：${canonical}`, 404, 'file.not_found');
          }
          const parent = path.dirname(cursor);
          if (parent === cursor) break;
          cursor = parent;
          continue;
        }
        throw new StudioError(`无法检查路径：${error?.message ?? String(error)}`, 400, 'path.stat_failed');
      }
    }

    return {canonical, absPath, containRoot};
  }

  async function listCardFilesMap() {
    const result = new Map();
    const walkMem = async (dirAbs, relPrefix) => {
      let entries;
      try { entries = await dataFs.readdir(dirAbs, {withFileTypes: true}); }
      catch { return; }
      for (const entry of entries) {
        const full = dataPath.join(dirAbs, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walkMem(full, rel);
        } else if (entry.isFile()) {
          const text = await dataFs.readFile(full, 'utf8');
          result.set(rel, {text, size: Buffer.byteLength(text, 'utf8')});
        }
      }
    };
    await walkMem(worldbookPath, '世界书');
    try {
      const settingsText = await dataFs.readFile(dataPath.join(projectRoot, 'yggdrasill.yaml'), 'utf8');
      result.set('yggdrasill.yaml', {text: settingsText, size: Buffer.byteLength(settingsText, 'utf8')});
    } catch {
      // 无运行参数
    }
    for (const [rel, text] of cardVirtualExtras.entries()) {
      result.set(rel, {text, size: Buffer.byteLength(text, 'utf8')});
    }
    return result;
  }

  async function detectYamlErrorLine(issueItem, projectPath) {
    const fromMsg = extractLineNumber(issueItem.说明);
    if (fromMsg !== null) return fromMsg;
    if (!projectPath || !String(issueItem.规则 ?? '').includes('YAML')) return null;
    try {
      const target = projectPath === 'yggdrasill.yaml'
        ? dataPath.join(projectRoot, 'yggdrasill.yaml')
        : projectPath.startsWith('世界书/')
          ? dataPath.join(worldbookPath, ...projectPath.slice('世界书/'.length).split('/'))
          : null;
      if (!target) return null;
      const text = await dataFs.readFile(target, 'utf8');
      try {
        parseYaml(text);
      } catch (err) {
        const lineFromPos = err?.linePos?.[0]?.line;
        if (Number.isInteger(lineFromPos) && lineFromPos >= 1) return lineFromPos;
        return extractLineNumber(err?.message);
      }
    } catch {
      return null;
    }
    return null;
  }

  async function runCheck() {
    const rawResult = await checkWorldbook(worldbookPath, {
      sampling: false,
      fs: dataFs,
      path: dataPath,
    });
    const combined = await Promise.all(
      [...rawResult.errors, ...rawResult.hints].map(async item => {
        const projectPath = mapIssueToProjectPath(item.文件);
        const line = await detectYamlErrorLine(item, projectPath);
        return {
          级别: item.级别,
          规则: item.规则,
          文件: item.文件,
          项目路径: projectPath,
          说明: item.说明,
          行号: line,
        };
      }),
    );
    return {
      passed: rawResult.errors.length === 0,
      errors: rawResult.errors.length,
      hints: rawResult.hints.length,
      summary: rawResult.summary ?? null,
      issues: combined,
    };
  }

  async function capabilities() {
    return {
      hostKind: 'http',
      canWrite: !isReadonly,
      canWatch: false,
      canSnapshot: mode === 'directory' && !isReadonly,
      canTerminal: false,
      canPack: mode === 'directory',
      canUnpack: true,
      canPickDirectory: false,
    };
  }

  async function getWorkspace() {
    const [check, view] = await Promise.all([
      runCheck(),
      loadViewData(worldbookPath, {fs: dataFs, path: dataPath}),
    ]);

    let hasFace = false;
    let hasAppearance = false;
    let hasSettings = false;
    if (mode === 'card') {
      hasFace = cardVirtualExtras.has('卡面.yaml');
      hasAppearance = cardThemes.length > 0;
      try {
        await dataFs.access(dataPath.join(projectRoot, 'yggdrasill.yaml'));
        hasSettings = true;
      } catch { hasSettings = false; }
    } else {
      hasFace = await pathExists(fs, path.join(projectRoot, '卡面.yaml'), 'file');
      hasAppearance = await pathExists(fs, path.join(projectRoot, '外观'), 'dir');
      hasSettings = await pathExists(fs, path.join(projectRoot, 'yggdrasill.yaml'), 'file');
    }

    return {
      mode,
      projectName,
      rootPath: mode === 'card' ? projectRoot : path.basename(projectRoot),
      worldbookPath: mode === 'card' ? worldbookPath : `${path.basename(projectRoot)}/${path.basename(worldbookPath)}`,
      readonly: isReadonly,
      readonlyReason,
      hasFace,
      hasAppearance,
      hasSettings,
      cardInfo,
      summary: {
        files: view.元数据.计数.文件,
        groups: view.元数据.计数.角色组,
        profiles: view.元数据.计数.档案,
        entries: view.元数据.计数.条目,
        events: view.元数据.计数.事件,
        chains: view.元数据.计数.事件串,
        errors: check.errors,
        hints: check.hints,
      },
    };
  }

  async function listFiles() {
    const entries = [];
    if (mode === 'card') {
      const map = await listCardFilesMap();
      for (const [relPath, info] of [...map.entries()].sort((a, b) => codepointCompare(a[0], b[0]))) {
        entries.push({
          path: relPath,
          name: relPath.split('/').at(-1),
          group: classifySemanticGroup(relPath),
          size: info.size,
          readonly: true,
        });
      }
    } else {
      const map = await collectProjectUserFiles(projectRoot, worldbookPath, {fs, path});
      for (const [relPath, info] of [...map.entries()].sort((a, b) => codepointCompare(a[0], b[0]))) {
        entries.push({
          path: relPath,
          name: relPath.split('/').at(-1),
          group: classifySemanticGroup(relPath),
          size: info.size,
          readonly: isReadonly,
        });
      }
    }
    return {
      semantic: buildSemanticTree(entries),
      tree: buildDirectoryTree(entries),
      files: entries,
    };
  }

  async function readFile(relPath) {
    const canonical = normalizeRelPath(relPath);
    if (mode === 'card') {
      if (cardVirtualExtras.has(canonical)) {
        const content = cardVirtualExtras.get(canonical);
        return {path: canonical, content, sha256: digest(content), readonly: true};
      }
      const memTarget = canonical === 'yggdrasill.yaml'
        ? dataPath.join(projectRoot, 'yggdrasill.yaml')
        : canonical.startsWith('世界书/')
          ? dataPath.join(worldbookPath, ...canonical.slice('世界书/'.length).split('/'))
          : null;
      if (!memTarget) throw new StudioError(`文件不存在：${canonical}`, 404, 'file.not_found');
      let content;
      try { content = await dataFs.readFile(memTarget, 'utf8'); }
      catch { throw new StudioError(`文件不存在：${canonical}`, 404, 'file.not_found'); }
      return {path: canonical, content, sha256: digest(content), readonly: true};
    }

    const {absPath} = await resolveDiskPath(canonical, {mustExist: true});
    const st = await fs.lstat(absPath);
    if (!st.isFile()) throw new StudioError(`目标不是普通文件：${canonical}`, 400, 'file.not_regular');
    const content = await fs.readFile(absPath, 'utf8');
    return {
      path: canonical,
      content,
      sha256: digest(content),
      readonly: isReadonly,
    };
  }

  async function writeFile(relPath, content, expectedSha256 = undefined) {
    assertWritable('保存文件');
    if (typeof content !== 'string') {
      throw new StudioError('文件内容须为字符串', 400, 'file.invalid_content');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new StudioError('文件内容超出 2MB 上限', 413, 'file.too_large');
    }

    return withWriteLock(async () => {
      const {canonical, absPath} = await resolveDiskPath(relPath, {mustExist: false});
      let existingContent = null;
      let fileMode = 0o644;
      try {
        const st = await fs.lstat(absPath);
        if (st.isSymbolicLink() || !st.isFile()) {
          throw new StudioError(`目标不是可写普通文件：${canonical}`, 400, 'file.not_regular');
        }
        existingContent = await fs.readFile(absPath, 'utf8');
        fileMode = st.mode & 0o777;
      } catch (error) {
        if (error instanceof StudioError) throw error;
        if (error?.code !== 'ENOENT') throw error;
      }

      if (expectedSha256 !== undefined && expectedSha256 !== null) {
        if (typeof expectedSha256 !== 'string') {
          throw new StudioError('expectedSha256 须为字符串', 400, 'file.invalid_hash');
        }
        const currentHash = existingContent === null ? '' : digest(existingContent);
        if (currentHash !== expectedSha256) {
          throw new StudioError('文件已被外部修改（哈希冲突），请刷新后再保存', 409, 'file.conflict');
        }
      }

      await atomicWrite(absPath, content, {fs, path, mode: fileMode});
      const check = await runCheck();
      return {
        path: canonical,
        sha256: digest(content),
        check,
      };
    });
  }

  function normalizeManagedOpPath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new StudioError('文件路径不能为空', 400, 'path.empty');
    }
    if (rawPath.includes('\0') || rawPath.includes('\\')) {
      throw new StudioError(`非法文件路径：${rawPath}`, 400, 'path.invalid');
    }
    const trimmed = rawPath.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
      throw new StudioError(`禁止使用绝对路径：${rawPath}`, 400, 'path.absolute');
    }
    if (isProtectedManagedPath(trimmed)) {
      throw new StudioError(`禁止修改或删除受保护目录/路径：${trimmed}`, 403, 'path.protected');
    }
    const canonical = normalizeRelPath(trimmed);
    if (isProtectedManagedPath(canonical)) {
      throw new StudioError(`禁止修改或删除受保护目录/路径：${canonical}`, 403, 'path.protected');
    }
    return canonical;
  }

  async function assertDirTreeHasNoSymlinks(dirAbs, relPrefix, collectedFiles) {
    const entries = await fs.readdir(dirAbs, {withFileTypes: true});
    for (const entry of entries) {
      const full = path.join(dirAbs, entry.name);
      const st = await fs.lstat(full);
      if (st.isSymbolicLink()) {
        throw new StudioError(`目录内含符号链接，已拒绝操作：${relPrefix}/${entry.name}`, 400, 'path.symlink');
      }
      const childRel = `${relPrefix}/${entry.name}`;
      if (st.isDirectory()) {
        await assertDirTreeHasNoSymlinks(full, childRel, collectedFiles);
      } else if (st.isFile()) {
        collectedFiles.push(childRel);
      }
    }
  }

  async function cleanupEmptyParents(startDir, containRoot, isWorldbook) {
    let cursor = startDir;
    while (cursor && cursor !== containRoot && isInsidePath(containRoot, cursor, path)) {
      const rel = path.relative(containRoot, cursor).replace(/\\/g, '/');
      const canonicalDir = isWorldbook ? (rel ? `世界书/${rel}` : '世界书') : rel;
      if (isProtectedManagedPath(canonicalDir)) break;
      try {
        const st = await fs.lstat(cursor);
        if (st.isSymbolicLink() || !st.isDirectory()) break;
        const children = await fs.readdir(cursor);
        if (children.length > 0) break;
        await fs.rmdir(cursor);
      } catch {
        break;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
  }

  async function createFile(relPath, content) {
    assertWritable('新建文件');
    if (typeof content !== 'string') {
      throw new StudioError('文件内容须为字符串', 400, 'file.invalid_content');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new StudioError('文件内容超出 2MB 上限', 413, 'file.too_large');
    }

    return withWriteLock(async () => {
      const canonical = normalizeManagedOpPath(relPath);
      const {absPath} = await resolveDiskPath(canonical, {mustExist: false});
      try {
        await fs.lstat(absPath);
        throw new StudioError(`目标路径已存在：${canonical}`, 409, 'file.exists');
      } catch (error) {
        if (error instanceof StudioError) throw error;
        if (error?.code !== 'ENOENT') throw error;
      }

      await fs.mkdir(path.dirname(absPath), {recursive: true});
      await atomicWrite(absPath, content, {fs, path, mode: 0o644});
      const check = await runCheck();
      return {
        path: canonical,
        sha256: digest(content),
        check,
      };
    });
  }

  async function createFiles(files) {
    assertWritable('批量新建文件');
    if (!Array.isArray(files) || files.length === 0) {
      throw new StudioError('新建文件列表不能为空', 400, 'file.empty_batch');
    }

    return withWriteLock(async () => {
      const planned = [];
      const seen = new Set();
      for (const item of files) {
        if (!isMap(item) || typeof item.content !== 'string') {
          throw new StudioError('新建文件项格式非法', 400, 'file.invalid_content');
        }
        if (Buffer.byteLength(item.content, 'utf8') > MAX_WRITE_BYTES) {
          throw new StudioError(`文件内容超出 2MB 上限：${item.path}`, 413, 'file.too_large');
        }
        const canonical = normalizeManagedOpPath(item.path);
        if (seen.has(canonical)) {
          throw new StudioError(`批量新建包含重复路径：${canonical}`, 409, 'file.exists');
        }
        seen.add(canonical);
        const {absPath} = await resolveDiskPath(canonical, {mustExist: false});
        try {
          await fs.lstat(absPath);
          throw new StudioError(`目标路径已存在：${canonical}`, 409, 'file.exists');
        } catch (error) {
          if (error instanceof StudioError) throw error;
          if (error?.code !== 'ENOENT') throw error;
        }
        planned.push({canonical, absPath, content: item.content});
      }

      for (let i = 0; i < planned.length; i += 1) {
        const prefix = `${planned[i].canonical}/`;
        for (let j = 0; j < planned.length; j += 1) {
          if (i !== j && planned[j].canonical.startsWith(prefix)) {
            throw new StudioError(
              `路径冲突：${planned[i].canonical} 与 ${planned[j].canonical}`,
              409,
              'file.conflict',
            );
          }
        }
      }

      const written = [];
      for (const {canonical, absPath, content} of planned) {
        await fs.mkdir(path.dirname(absPath), {recursive: true});
        await atomicWrite(absPath, content, {fs, path, mode: 0o644});
        written.push(canonical);
      }
      const check = await runCheck();
      return {written, check};
    });
  }

  async function renamePath(fromRelPath, toRelPath) {
    assertWritable('重命名路径');
    return withWriteLock(async () => {
      const fromCanon = normalizeManagedOpPath(fromRelPath);
      const toCanon = normalizeManagedOpPath(toRelPath);
      if (fromCanon === toCanon) {
        throw new StudioError('目标路径与原路径相同', 400, 'path.same');
      }
      if (toCanon.startsWith(`${fromCanon}/`)) {
        throw new StudioError('不能将目录移动到其自身子目录中', 400, 'path.into_self');
      }

      const fromResolved = await resolveDiskPath(fromCanon, {mustExist: true});
      const toResolved = await resolveDiskPath(toCanon, {mustExist: false});
      try {
        await fs.lstat(toResolved.absPath);
        throw new StudioError(`目标路径已存在：${toCanon}`, 409, 'file.exists');
      } catch (error) {
        if (error instanceof StudioError) throw error;
        if (error?.code !== 'ENOENT') throw error;
      }

      const fromStat = await fs.lstat(fromResolved.absPath);
      if (fromStat.isSymbolicLink()) {
        throw new StudioError(`禁止重命名符号链接：${fromCanon}`, 400, 'path.symlink');
      }
      if (fromStat.isDirectory()) {
        await assertDirTreeHasNoSymlinks(fromResolved.absPath, fromCanon, []);
      }

      await fs.mkdir(path.dirname(toResolved.absPath), {recursive: true});
      await fs.rename(fromResolved.absPath, toResolved.absPath);
      await cleanupEmptyParents(
        path.dirname(fromResolved.absPath),
        fromResolved.containRoot,
        fromCanon.startsWith('世界书/'),
      );
      const check = await runCheck();
      return {ok: true, from: fromCanon, to: toCanon, check};
    });
  }

  async function deletePath(relPath) {
    assertWritable('删除路径');
    return withWriteLock(async () => {
      const canonical = normalizeManagedOpPath(relPath);
      const resolved = await resolveDiskPath(canonical, {mustExist: true});
      const st = await fs.lstat(resolved.absPath);
      if (st.isSymbolicLink()) {
        throw new StudioError(`禁止删除符号链接：${canonical}`, 400, 'path.symlink');
      }

      const deletedPaths = [];
      if (st.isFile()) {
        await fs.unlink(resolved.absPath);
        deletedPaths.push(canonical);
      } else if (st.isDirectory()) {
        await assertDirTreeHasNoSymlinks(resolved.absPath, canonical, deletedPaths);
        deletedPaths.sort(codepointCompare);
        await fs.rm(resolved.absPath, {recursive: true, force: false});
      } else {
        throw new StudioError(`目标不是普通文件或目录：${canonical}`, 400, 'file.not_regular');
      }

      await cleanupEmptyParents(
        path.dirname(resolved.absPath),
        resolved.containRoot,
        canonical.startsWith('世界书/'),
      );
      const check = await runCheck();
      return {ok: true, deletedPaths, check};
    });
  }

  async function inspectCardFingerprints(cardPath) {
    if (!isText(cardPath)) {
      throw new StudioError('请提供旧成品卡文件路径', 400, 'card.missing_path');
    }
    let inspected;
    try {
      inspected = await inspectCard(cardPath.trim(), {fs});
    } catch (error) {
      throw new StudioError(error?.message ?? '无法解析成品卡指纹', 400, error?.code ?? 'card.invalid');
    }
    const manifest = inspected.manifest ?? {};
    const programFingerprint = typeof manifest.程序指纹 === 'string' ? manifest.程序指纹.trim().toLowerCase() : '';
    const compatible = Array.isArray(manifest.兼容程序)
      ? manifest.兼容程序
          .filter(item => typeof item === 'string' && /^[0-9a-f]{64}$/.test(item.trim()))
          .map(item => item.trim().toLowerCase())
      : [];
    return {
      cardName: inspected.cardInfo?.名称 || String(manifest.卡ID ?? ''),
      cardId: String(manifest.卡ID ?? inspected.cardInfo?.卡ID ?? ''),
      cardVersion: String(manifest.卡版本 ?? inspected.cardInfo?.卡版本 ?? ''),
      programVersion: String(manifest.程序版本 ?? inspected.cardInfo?.程序版本 ?? ''),
      programFingerprint,
      compatible,
      sourceName: path.basename(cardPath.trim()),
    };
  }

  async function runFormatWorldbook(options = {}) {
    if (!isMap(options)) throw new StudioError('格式化参数须为对象', 400, 'format.invalid');
    const write = options.write === true;
    if (write) assertWritable('全库 YAML 格式化');
    else if (mode === 'card') {
      throw new StudioError(readonlyReason, 403, 'studio.readonly_card');
    }

    const execute = async () => {
      let snapshotId = null;
      if (write && options.createSnapshotFirst !== false && snapshotManager) {
        const preview = await formatWorldbook(worldbookPath, {fs, path, write: false});
        if ((preview.项目?.差异 ?? 0) > 0) {
          const snap = await snapshotManager.createSnapshot('全库格式化前');
          snapshotId = snap.id;
        }
      }
      const raw = await formatWorldbook(worldbookPath, {fs, path, write});
      const changedFiles = list(raw.文件)
        .filter(entry => entry.状态 === '有差异' || entry.状态 === '已格式化' || entry.状态 === '待写入')
        .map(entry => toProjectWorldbookPath(entry.文件));
      const writtenFiles = list(raw.已写入).map(entry => toProjectWorldbookPath(entry.文件));
      const errors = list(raw.异常).map(entry => ({
        file: toProjectWorldbookPath(entry.文件),
        message: String(entry.说明 ?? '格式化异常'),
      }));
      const summary = {
        mode: write ? 'write' : 'check',
        totalFiles: Number(raw.项目?.文件 ?? 0),
        changedFiles,
        writtenFiles,
        errors,
        ...(write ? {snapshotId, check: await runCheck()} : {}),
      };
      return summary;
    };

    return write ? withWriteLock(execute) : execute();
  }

  async function runMigrateWorldbook(options = {}) {
    if (!isMap(options)) throw new StudioError('迁移参数须为对象', 400, 'migrate.invalid');
    const write = options.write === true;
    const multiOnly = options.multiOnly === true;
    if (write) assertWritable('两层角色档案迁移');
    else if (mode === 'card') {
      throw new StudioError(readonlyReason, 403, 'studio.readonly_card');
    }

    const execute = async () => {
      let snapshotId = null;
      try {
        if (write && options.createSnapshotFirst !== false && snapshotManager) {
          const preview = await migrateWorldbookProfiles(worldbookPath, {
            fs,
            path,
            write: false,
            multiOnly,
          });
          if (list(preview.变更).length > 0) {
            const snap = await snapshotManager.createSnapshot('角色档案迁移前');
            snapshotId = snap.id;
          }
        }
        const raw = await migrateWorldbookProfiles(worldbookPath, {
          fs,
          path,
          write,
          multiOnly,
        });
        const changes = list(raw.变更).map(item => ({
          op: item.操作,
          file: toProjectWorldbookPath(item.文件),
        }));
        const groups = list(raw.角色组).map(item => ({
          groupId: String(item.角色组ID ?? ''),
          status: String(item.状态 ?? ''),
          reason: String(item.原因 ?? ''),
          profileCount: Number(item.档案数 ?? 0),
        }));
        return {
          mode: write ? 'write' : 'dry-run',
          multiOnly,
          totalGroups: Number(raw.项目?.总角色组 ?? groups.length),
          migratedGroups: Number(raw.项目?.迁移角色组 ?? 0),
          skippedGroups: Number(raw.项目?.跳过角色组 ?? 0),
          changes,
          groups,
          ...(write ? {snapshotId, check: await runCheck()} : {}),
        };
      } catch (error) {
        if (error instanceof StudioError) throw error;
        throw new StudioError(error?.message ?? '角色档案迁移失败', 400, 'migrate.failed');
      }
    };

    return write ? withWriteLock(execute) : execute();
  }

  async function formatYaml(content, relPath = null) {
    assertWritable('格式化 YAML');
    if (typeof content !== 'string') {
      throw new StudioError('YAML 内容须为字符串', 400, 'format.invalid_content');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new StudioError('YAML 内容过大', 413, 'format.too_large');
    }

    let kind = null;
    let libraries = {};
    if (isText(relPath)) {
      const canonical = normalizeRelPath(relPath);
      if (canonical.startsWith('世界书/')) {
        const sub = canonical.slice('世界书/'.length);
        try {
          const libText = await dataFs.readFile(dataPath.join(worldbookPath, '设定', '条目库.yaml'), 'utf8');
          const parsedLibs = parseYaml(libText);
          if (isMap(parsedLibs)) libraries = parsedLibs;
        } catch {
          // 缺少条目库声明时忽略
        }
        kind = recognizeWorldbookFile(sub, libraries);
      }
    }

    try {
      const formatted = formatYamlText(content, {kind, libraries});
      return {text: formatted.text, changed: formatted.changed};
    } catch (error) {
      throw new StudioError(error?.message ?? 'YAML 格式化失败', 400, 'format.failed');
    }
  }

  async function searchFiles(query) {
    const trimmed = typeof query === 'string' ? query.trim() : '';
    if (!trimmed) {
      return {query: '', truncated: false, totalMatches: 0, matches: []};
    }
    const needle = trimmed.toLowerCase();
    const matches = [];
    let totalMatches = 0;
    let truncated = false;

    const scanText = (relPath, text) => {
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const lower = line.toLowerCase();
        let idx = lower.indexOf(needle);
        while (idx !== -1) {
          totalMatches += 1;
          if (matches.length < MAX_SEARCH_MATCHES) {
            matches.push({
              path: relPath,
              line: i + 1,
              column: idx + 1,
              preview: line.trim().slice(0, 180),
            });
          } else {
            truncated = true;
          }
          idx = lower.indexOf(needle, idx + needle.length);
        }
      }
    };

    if (mode === 'card') {
      const map = await listCardFilesMap();
      for (const [relPath, info] of [...map.entries()].sort((a, b) => codepointCompare(a[0], b[0]))) {
        if (info.size > MAX_SEARCH_FILE_BYTES) continue;
        scanText(relPath, info.text);
      }
    } else {
      const map = await collectProjectUserFiles(projectRoot, worldbookPath, {fs, path});
      for (const [relPath, info] of [...map.entries()].sort((a, b) => codepointCompare(a[0], b[0]))) {
        if (info.size > MAX_SEARCH_FILE_BYTES) continue;
        try {
          const text = await fs.readFile(info.absPath, 'utf8');
          scanText(relPath, text);
        } catch {
          // 跳过不可读文件
        }
      }
    }

    return {query: trimmed, truncated, totalMatches, matches};
  }

  async function getViewSnapshot() {
    const [view, project] = await Promise.all([
      loadViewData(worldbookPath, {fs: dataFs, path: dataPath}),
      loadProject(worldbookPath, {fs: dataFs, path: dataPath}),
    ]);
    return enrichViewSnapshotDeclarations(view, project.decl);
  }

  async function getLocalRelations(eventId, depthRaw = 2) {
    if (!isText(eventId)) {
      throw new StudioError('缺少事件ID', 400, 'relations.missing_event');
    }
    const depth = Math.max(1, Math.min(5, Number.isFinite(Number(depthRaw)) ? Math.floor(Number(depthRaw)) : 2));
    const [view, project] = await Promise.all([
      loadViewData(worldbookPath, {fs: dataFs, path: dataPath}),
      loadProject(worldbookPath, {fs: dataFs, path: dataPath}),
    ]);

    const eventById = new Map(view.事件.map(ev => [ev.事件ID, ev]));
    if (!eventById.has(eventId)) {
      throw new StudioError(`未知事件：${eventId}`, 404, 'relations.not_found');
    }

    // 整理事件间边（门槛前置、排斥、关联事件）
    const allEdges = [];
    const seenEdge = new Set();
    const pushEdge = (from, to, kind, polarity, field, category) => {
      const sig = `${from}\0${to}\0${kind}\0${polarity ?? ''}\0${field}`;
      if (seenEdge.has(sig)) return;
      seenEdge.add(sig);
      allEdges.push({from, to, kind, polarity, field, category});
    };

    for (const rel of view.关系) {
      if (!eventById.has(rel.from) || !eventById.has(rel.to)) continue;
      if (rel.种类 === '事件确认') {
        if (rel.极性 === '排斥') {
          pushEdge(rel.from, rel.to, rel.种类, rel.极性, rel.字段, 'exclusion');
        } else {
          pushEdge(rel.from, rel.to, rel.种类, rel.极性, rel.字段, 'upstream');
        }
      } else {
        pushEdge(rel.from, rel.to, rel.种类, rel.极性, rel.字段, 'association');
      }
    }
    for (const ev of view.事件) {
      for (const assoc of list(ev.关联事件)) {
        if (eventById.has(assoc)) {
          pushEdge(ev.事件ID, assoc, '关联事件', null, '关联事件', 'association');
        }
      }
    }

    // BFS 1..depth 层邻域展开
    const distances = new Map([[eventId, 0]]);
    const roles = new Map([[eventId, 'center']]);
    const queue = [{id: eventId, dist: 0}];
    const activeEdges = [];
    const activeEdgeKeys = new Set();

    while (queue.length > 0) {
      const current = queue.shift();
      if (current.dist >= depth) continue;
      for (const edge of allEdges) {
        if (edge.from !== current.id && edge.to !== current.id) continue;
        const neighbor = edge.from === current.id ? edge.to : edge.from;
        let role;
        if (edge.category === 'exclusion') {
          role = 'exclusion';
        } else if (edge.category === 'association') {
          role = 'association';
        } else {
          // edge.from 的门槛正向依赖 edge.to（即 edge.to 是上游前置，edge.from 是下游依赖）
          role = edge.from === current.id ? 'upstream' : 'downstream';
        }
        const edgeKey = `${edge.from}\0${edge.to}\0${edge.field}\0${edge.kind}`;
        if (!activeEdgeKeys.has(edgeKey)) {
          activeEdgeKeys.add(edgeKey);
          activeEdges.push({
            ...edge,
            category: edge.category === 'upstream'
              ? (edge.from === current.id ? 'upstream' : 'downstream')
              : edge.category,
          });
        }
        if (!distances.has(neighbor)) {
          distances.set(neighbor, current.dist + 1);
          roles.set(neighbor, role);
          queue.push({id: neighbor, dist: current.dist + 1});
        }
      }
    }

    const makeNode = id => {
      const ev = eventById.get(id);
      return {
        id: ev.事件ID,
        title: ev.事件标题,
        file: `世界书/${ev.文件}`,
        mainType: ev.主类型,
        reachable: ev.结构?.可达 ?? false,
        timeStart: ev.触发时间?.最早 ?? null,
        timeEnd: ev.触发时间?.最晚 ?? null,
        distance: distances.get(id) ?? 0,
        role: roles.get(id) ?? 'association',
      };
    };

    const nodes = [...distances.keys()].map(makeNode).sort((a, b) => a.distance - b.distance || codepointCompare(a.id, b.id));
    const impactDownstream = impactOf(project.catalog, eventId);

    return {
      eventId,
      depth,
      center: makeNode(eventId),
      nodes,
      edges: activeEdges,
      upstream: nodes.filter(n => n.role === 'upstream'),
      downstream: nodes.filter(n => n.role === 'downstream'),
      exclusions: nodes.filter(n => n.role === 'exclusion'),
      associations: nodes.filter(n => n.role === 'association'),
      impactDownstream,
    };
  }

  async function runWhatIf(params = {}) {
    if (!isMap(params)) throw new StudioError('what-if 参数须为对象', 400, 'whatif.invalid');
    const project = await loadProject(worldbookPath, {fs: dataFs, path: dataPath});
    const options = {世界书: projectName};
    if (isText(params.世界线)) options.世界线 = params.世界线;
    if (isText(params.方案)) options.方案 = params.方案;
    if (Array.isArray(params.排除)) options.排除 = params.排除;
    if (Array.isArray(params.分支)) options.分支 = params.分支;
    if (Array.isArray(params.停用角色组)) options.停用角色组 = params.停用角色组;
    return whatIf(project.catalog, project.decl, {...options, issues: project.issues});
  }

  async function runPreviewContext(params = {}) {
    if (!isMap(params)) throw new StudioError('上下文预览参数须为对象', 400, 'context.invalid');
    const options = {
      fs: dataFs,
      path: dataPath,
      自动初始化: params.自动初始化 !== false,
      raw: params.raw !== false,
      ...(bundleTemplates ? {templates: bundleTemplates} : {}),
    };
    if (isText(params.开局)) options.开局 = params.开局;
    if (isText(params.世界线)) options.世界线 = params.世界线;
    if (isText(params.方案)) options.方案 = params.方案;
    if (isText(params.地点)) options.地点 = params.地点;
    if (isText(params.场景)) options.场景 = params.场景;
    if (Array.isArray(params.在场) && params.在场.length) options.在场 = params.在场;
    if (Array.isArray(params.消息) && params.消息.length) options.消息 = params.消息;

    try {
      return await previewContext(worldbookPath, options);
    } catch (error) {
      if (error instanceof ContextError) {
        throw new StudioError(error.message, 400, error.code);
      }
      throw error;
    }
  }

  async function exportTreeMarkdown() {
    const project = await loadProject(worldbookPath, {fs: dataFs, path: dataPath});
    const markdown = exportEventTreeMarkdown(project.catalog, project.decl, {标题: projectName});
    return {markdown};
  }

  async function inspectThemes() {
    if (mode === 'card') {
      if (!cardThemes.length) {
        return {hasAppearance: false, ok: true, themes: [], errors: [], warnings: []};
      }
      return {
        hasAppearance: true,
        ok: true,
        themes: cardThemes.map(t => ({
          id: t.id,
          name: t.name,
          description: t.description ?? '',
          source: 'card',
          default: t.default === true,
          base: t.base ?? 'modern',
          tokens: t.tokens ?? {},
          layout: t.layout ?? {},
          css: t.css ?? '',
          cssBytes: Buffer.byteLength(t.css ?? '', 'utf8'),
          yamlFile: null,
          cssFile: null,
        })),
        errors: [],
        warnings: [],
      };
    }

    const appearanceDir = path.join(projectRoot, '外观');
    const exists = await pathExists(fs, appearanceDir, 'dir');
    if (!exists) {
      return {hasAppearance: false, ok: true, themes: [], errors: [], warnings: []};
    }
    const result = await validateThemesDir(appearanceDir);
    const summaryMap = new Map(result.summary.map(item => [item.id, item]));
    return {
      hasAppearance: true,
      ok: result.ok,
      themes: result.themes.map(theme => {
        const meta = summaryMap.get(theme.id);
        return {
          id: theme.id,
          name: theme.name,
          description: theme.description ?? '',
          source: 'card',
          default: theme.default === true,
          base: theme.base ?? 'modern',
          tokens: theme.tokens ?? {},
          layout: theme.layout ?? {},
          css: theme.css ?? '',
          cssBytes: meta?.cssBytes ?? Buffer.byteLength(theme.css ?? '', 'utf8'),
          yamlFile: meta?.yamlFile ?? null,
          cssFile: meta?.cssFile ?? null,
        };
      }),
      errors: result.errors,
      warnings: result.warnings,
    };
  }

  async function packCard(options = {}) {
    if (mode === 'card') {
      throw new StudioError('只读成品卡模式不支持直接打包，请先解包为本地目录', 403, 'pack.readonly');
    }
    if (!isMap(options)) throw new StudioError('打包参数须为对象', 400, 'pack.invalid');
    const compatible = [];
    if (options.compatible !== undefined) {
      if (!Array.isArray(options.compatible)) {
        throw new StudioError('compatible 须为 64 位十六进制指纹数组', 400, 'pack.invalid_compatible');
      }
      for (const item of options.compatible) {
        if (typeof item !== 'string' || !/^[0-9a-f]{64}$/.test(item.trim())) {
          throw new StudioError(`兼容程序指纹须为 64 位小写十六进制：${String(item)}`, 400, 'pack.invalid_compatible');
        }
        const trimmed = item.trim();
        if (!compatible.includes(trimmed)) compatible.push(trimmed);
      }
    }

    const faceFile = path.join(projectRoot, '卡面.yaml');
    if (!(await pathExists(fs, faceFile, 'file'))) {
      throw new StudioError('项目根目录缺少 卡面.yaml，无法打包角色卡', 400, 'pack.missing_face');
    }

    let coverPngBytes = null;
    if (options.coverPngBase64 !== undefined && options.coverPngBase64 !== null && String(options.coverPngBase64).trim()) {
      const rawB64 = String(options.coverPngBase64).trim().replace(/^data:image\/png;base64,/i, '');
      const buf = Buffer.from(rawB64, 'base64');
      if (buf.length > MAX_CARD_BYTES) {
        throw new StudioError('封面 PNG 超过 50 MiB 上限', 413, 'pack.invalid_cover');
      }
      if (buf.length < PNG_MAGIC.length || !PNG_MAGIC.every((b, idx) => buf[idx] === b)) {
        throw new StudioError('封面图片不是合法 PNG 文件（缺少 PNG 魔数）', 400, 'pack.invalid_cover');
      }
      coverPngBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    let targetOutput = null;
    if (options.outputPath !== undefined && options.outputPath !== null && String(options.outputPath).trim()) {
      let outStr = String(options.outputPath).trim();
      if (coverPngBytes && /\.json$/i.test(outStr)) {
        outStr = outStr.replace(/\.json$/i, '.png');
      }
      const resolvedOut = path.resolve(outStr);
      if (isInsidePath(worldbookPath, resolvedOut, path)) {
        throw new StudioError('打包输出文件不能位于世界书目录内', 400, 'pack.invalid_output');
      }
      targetOutput = resolvedOut;
    }

    const errLogs = [];
    const silentOut = {write() {}};
    const collectErr = {write(chunk) { errLogs.push(String(chunk)); }};

    return withWriteLock(async () => {
      try {
        const result = await runPackCard({
          projectDir: projectRoot,
          faceFile,
          prepareOnly: false,
          compatible,
          repo: REPO_ROOT,
          adapterDir: ADAPTER_DIR,
          stdout: silentOut,
          stderr: collectErr,
        });

        let finalPath = result.cardFile;
        const cardJsonText = await fs.readFile(result.cardFile, 'utf8');
        const parsedCard = JSON.parse(cardJsonText);
        const scriptChars = parsedCard?.data?.extensions?.tavern_helper?.scripts?.[0]?.content?.length ?? 0;

        let outputBytes = Buffer.byteLength(cardJsonText, 'utf8');
        if (coverPngBytes) {
          let pngOut;
          try {
            pngOut = embedCardInPng(coverPngBytes, parsedCard);
          } catch (err) {
            throw new StudioError(
              `封面 PNG 封装失败：${err instanceof Error ? err.message : String(err)}`,
              400,
              'pack.invalid_cover',
            );
          }
          const pngTarget = targetOutput || result.cardFile.replace(/\.json$/i, '.png');
          await fs.mkdir(path.dirname(pngTarget), {recursive: true});
          await fs.writeFile(pngTarget, pngOut);
          finalPath = pngTarget;
          outputBytes = pngOut.byteLength;
        } else if (targetOutput && path.resolve(targetOutput) !== path.resolve(result.cardFile)) {
          await fs.mkdir(path.dirname(targetOutput), {recursive: true});
          await fs.writeFile(targetOutput, cardJsonText, 'utf8');
          finalPath = targetOutput;
        }

        return {
          ok: true,
          outputPath: finalPath,
          bytes: outputBytes,
          manifest: result.manifest,
          scriptChars,
          worldbookFiles: result.worldbook.length,
          programFiles: result.program.length,
        };
      } catch (error) {
        if (error instanceof PackError) {
          const detail = errLogs.join('').trim();
          throw new StudioError(detail ? `${error.message}：${detail}` : error.message, 400, 'pack.failed');
        }
        throw error;
      }
    });
  }

  async function unpackCard(params = {}) {
    if (!isMap(params)) throw new StudioError('解包参数须为对象', 400, 'unpack.invalid');
    if (!isText(params.cardPath)) throw new StudioError('请提供成品卡文件路径', 400, 'unpack.missing_card');
    if (!isText(params.outputDir)) throw new StudioError('请提供解包输出目录', 400, 'unpack.missing_output');

    const resolvedOut = path.resolve(params.outputDir.trim());
    if (mode === 'directory' && isInsidePath(worldbookPath, resolvedOut, path)) {
      throw new StudioError('解包输出目录不能位于当前世界书目录内', 400, 'unpack.invalid_output');
    }

    try {
      const result = await runUnpackCard(params.cardPath.trim(), resolvedOut, {
        force: params.force === true,
        fs,
        path,
      });
      return {
        ok: true,
        outputDir: result.输出目录,
        format: result.格式,
        cardInfo: result.卡信息,
        worldbookFiles: result.世界书文件数,
        hasSettings: result.含运行参数,
        themeCount: result.主题数,
        hasCover: result.已提取封面,
        worldbookHash: result.世界书哈希,
        writtenFiles: result.已写入文件,
      };
    } catch (error) {
      if (error instanceof UnpackError) {
        throw new StudioError(error.message, 400, error.code);
      }
      throw error;
    }
  }

  async function createSnapshot(label) {
    assertWritable('创建快照');
    return withWriteLock(() => snapshotManager.createSnapshot(label));
  }

  async function listSnapshots() {
    if (mode === 'card' || !snapshotManager) return [];
    return snapshotManager.listSnapshots();
  }

  async function getSessionDiff(snapshotId) {
    if (mode === 'card' || !snapshotManager) {
      return {snapshotId: null, label: null, createdAt: null, changes: []};
    }
    return snapshotManager.getSessionDiff(snapshotId);
  }

  async function rollbackFile(snapshotId, relPath) {
    assertWritable('回滚文件');
    const canonical = normalizeRelPath(relPath);
    return withWriteLock(async () => {
      try {
        const res = await snapshotManager.rollbackFile(snapshotId, canonical);
        const check = await runCheck();
        return {...res, check};
      } catch (error) {
        if (error instanceof SnapshotError) {
          throw new StudioError(error.message, error.status, error.code);
        }
        throw error;
      }
    });
  }

  async function rollbackAll(snapshotId) {
    assertWritable('整场回滚');
    return withWriteLock(async () => {
      try {
        const res = await snapshotManager.rollbackAll(snapshotId);
        const check = await runCheck();
        return {...res, check};
      } catch (error) {
        if (error instanceof SnapshotError) {
          throw new StudioError(error.message, error.status, error.code);
        }
        throw error;
      }
    });
  }

  return Object.freeze({
    mode,
    projectName,
    projectRoot,
    worldbookPath,
    readonly: isReadonly,
    snapshotDir: snapshotManager?.snapshotDir ?? null,
    capabilities,
    getWorkspace,
    listFiles,
    readFile,
    writeFile,
    createFile,
    createFiles,
    renamePath,
    deletePath,
    formatYaml,
    searchFiles,
    runCheck,
    getViewSnapshot,
    getLocalRelations,
    runWhatIf,
    previewContext: runPreviewContext,
    exportEventTreeMarkdown: exportTreeMarkdown,
    inspectThemes,
    packCard,
    unpackCard,
    inspectCardFingerprints,
    runFormatWorldbook,
    runMigrateWorldbook,
    createSnapshot,
    listSnapshots,
    getSessionDiff,
    rollbackFile,
    rollbackAll,
  });
}
