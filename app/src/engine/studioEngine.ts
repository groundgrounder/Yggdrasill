// 零 Node 依赖内嵌纯 JS 域引擎：
// 基于内存虚拟 FS 与精准浏览器垫片，直接复用根仓 checker/、view/data.mjs、core/、adapter/ 全部能力。
import {Buffer} from '../shims/buffer';
import * as posixPath from '../shims/path';
import {checkWorldbook} from '../../../checker/index.mjs';
import {whatIf} from '../../../core/what-if.mjs';
import {previewContext, ContextError} from '../../../core/context-preview.mjs';
import {exportEventTreeMarkdown} from '../../../core/tree-export.mjs';
import * as formatModule from '../../../core/format.mjs';
// @ts-expect-error 根仓 core/migrate.mjs 无独立类型声明，直接复用只读内核
import {migrateWorldbookProfiles as rawMigrateWorldbookProfiles} from '../../../core/migrate.mjs';

const {formatYamlText, recognizeWorldbookFile} = formatModule;
const formatWorldbook = (
  formatModule as unknown as {
    formatWorldbook: (
      root: string,
      options?: {fs?: unknown; path?: unknown; write?: boolean},
    ) => Promise<any>;
  }
).formatWorldbook;
const migrateWorldbookProfiles = rawMigrateWorldbookProfiles as (
  root: string,
  options?: {fs?: unknown; path?: unknown; write?: boolean; multiOnly?: boolean},
) => Promise<any>;
import {parseYaml, stringifyYaml} from '../../../core/yaml.mjs';
import {codepointCompare, isMap, isText, list} from '../../../core/utils.mjs';
import {digest, impactOf, loadProject, loadViewData} from '../../../view/data.mjs';
import {RUNTIME_ROOT} from '../../../adapter/manifest.mjs';
import {
  buildFaceYaml,
  createCardMemFs,
  inspectCard,
  UnpackError,
} from '../../../adapter/unpack.mjs';
import {
  StudioBridgeError,
  type CardFingerprintInspection,
  type CardInfo,
  type CheckIssue,
  type CheckResult,
  type ContextPreviewParams,
  type ContextPreviewResult,
  type DirectoryNode,
  type FileContent,
  type FileEntry,
  type FileTreeResult,
  type FormatWorldbookSummary,
  type FormatYamlResult,
  type LocalRelationEdge,
  type LocalRelationNode,
  type LocalRelationsResult,
  type MigrateWorldbookSummary,
  type PackCardOptions,
  type SearchMatch,
  type SearchResult,
  type SemanticGroup,
  type SemanticGroupName,
  type SemanticItem,
  type ThemeInspectionResult,
  type ViewSnapshot,
  type WhatIfParams,
  type WhatIfResult,
  type WorkspaceInfo,
  type WorkspaceMode,
} from '../../../studio-ui/src/bridge/types';
import {loadProtocolTemplates, type ProgramAssetsBundle} from './programAssets';
import {collectThemesFromFilesMap, toThemeInspectionResult} from './themes';
import type {WasmPackOutput} from './wasmPack';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_SEARCH_MATCHES = 200;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_WRITE_BYTES = 2 * 1024 * 1024;
const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SEMANTIC_ORDER: SemanticGroupName[] = [
  '设定',
  '角色',
  '条目',
  '事件串',
  '事件',
  '开局与世界线',
  '卡面与外观',
  '其他',
];

export interface RustBundleFileEntry {
  path: string;
  content: string;
  sha256: string;
  size: number;
}

interface WorkspaceFlags {
  hasFace: boolean;
  hasAppearance: boolean;
  hasSettings: boolean;
}

export interface RustChangedFilesBatch extends WorkspaceFlags {
  updated: RustBundleFileEntry[];
  removed: string[];
  requiresFullReload: boolean;
}

export interface RustWorkspaceBundle extends WorkspaceFlags {
  projectRoot: string;
  worldbookPath: string;
  worldbookRelPrefix: string;
  projectName: string;
  readonly: boolean;
  readonlyReason?: string | null;
  files: RustBundleFileEntry[];
  directories?: string[];
  referenceDocs?: RustBundleFileEntry[];
  authorAuxFiles?: RustBundleFileEntry[];
}

export interface UnpackedFileWritePayload {
  path: string;
  content: string;
  base64?: boolean;
}

export interface PreparedUnpackData {
  format: string;
  cardInfo: CardInfo;
  worldbookFiles: number;
  hasSettings: boolean;
  themeCount: number;
  hasCover: boolean;
  worldbookHash: string;
  files: UnpackedFileWritePayload[];
}

function classifySemanticGroup(relPath: string): SemanticGroupName {
  if (relPath.startsWith('世界树文档/')) {
    return '世界树文档';
  }
  if (relPath === '卡面.yaml' || relPath === 'yggdrasill.yaml' || relPath.startsWith('外观/')) {
    return '卡面与外观';
  }
  const sub = relPath.startsWith('世界书/') ? relPath.slice('世界书/'.length) : relPath;
  if (sub.startsWith('设定/')) return '设定';
  if (sub.startsWith('角色/')) return '角色';
  if (sub.startsWith('历史/事件串/')) return '事件串';
  if (sub.startsWith('历史/事件/')) return '事件';
  if (
    sub.startsWith('历史/开局方案/') ||
    sub.startsWith('历史/世界线/') ||
    sub === '历史/开局选项.yaml'
  ) {
    return '开局与世界线';
  }
  if (sub.includes('/')) {
    const top = sub.split('/')[0];
    if (top !== '历史' && top !== '设定' && top !== '角色') return '条目';
  }
  return '其他';
}

function buildDirectoryTree(files: FileEntry[]): DirectoryNode[] {
  interface MutableNode {
    name: string;
    path: string;
    kind: 'directory' | 'file';
    children?: Map<string, MutableNode>;
  }
  const root: {children: Map<string, MutableNode>} = {children: new Map()};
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
      const next = cur.children.get(part)!;
      if (!isFile && next.children) {
        cur = {children: next.children};
      }
    }
  }

  function toArray(map: Map<string, MutableNode>): DirectoryNode[] {
    const nodes: DirectoryNode[] = [...map.values()].map(node => ({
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

function buildSemanticTree(files: FileEntry[]): SemanticGroup[] {
  const buckets = new Map<SemanticGroupName, FileEntry[]>(
    [...SEMANTIC_ORDER, '世界树文档' as SemanticGroupName].map(name => [name, []]),
  );
  for (const entry of files) {
    buckets.get(entry.group)?.push(entry);
  }

  const semantic: SemanticGroup[] = [];
  for (const groupName of SEMANTIC_ORDER) {
    const groupFiles = buckets.get(groupName) ?? [];
    let items: SemanticItem[];

    if (groupName === '角色') {
      const byRole = new Map<string, FileEntry[]>();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\/角色\//, '');
        const roleId = sub.split('/')[0] || f.name;
        if (!byRole.has(roleId)) byRole.set(roleId, []);
        byRole.get(roleId)!.push(f);
      }
      items = [...byRole.entries()]
        .sort((a, b) => codepointCompare(a[0], b[0]))
        .map(([roleId, listFiles]) => {
          const groupYamlPath = `世界书/角色/${roleId}/角色组.yaml`;
          const groupBasicPath = `世界书/角色/${roleId}/基本信息.txt`;
          const hasGroupBasic = listFiles.some(x => x.path === groupBasicPath);
          const rankOf = (file: FileEntry): number => {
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
            kind: 'folder' as const,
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
                kind: 'file' as const,
                ...(badge ? {badge} : {}),
              };
            }),
          };
        });
    } else if (groupName === '事件') {
      const byEvent = new Map<string, FileEntry[]>();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\/历史\/事件\//, '');
        const eventId = sub.split('/')[0] || f.name;
        if (!byEvent.has(eventId)) byEvent.set(eventId, []);
        byEvent.get(eventId)!.push(f);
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
              kind: 'file' as const,
            };
          }
          return {
            id: `event:${eventId}`,
            label: eventId,
            kind: 'folder' as const,
            path: mainFile?.path ?? null,
            badge: `${listFiles.length}`,
            children: listFiles.map(f => ({
              id: f.path,
              label: f.path.replace(`世界书/历史/事件/${eventId}/`, ''),
              path: f.path,
              kind: 'file' as const,
            })),
          };
        });
    } else if (groupName === '条目') {
      const byLib = new Map<string, FileEntry[]>();
      for (const f of groupFiles) {
        const sub = f.path.replace(/^世界书\//, '');
        const lib = sub.split('/')[0] || '其他';
        if (!byLib.has(lib)) byLib.set(lib, []);
        byLib.get(lib)!.push(f);
      }
      items = [...byLib.entries()]
        .sort((a, b) => codepointCompare(a[0], b[0]))
        .map(([lib, listFiles]) => ({
          id: `lib:${lib}`,
          label: lib,
          kind: 'folder' as const,
          path: null,
          badge: `${listFiles.length}`,
          children: listFiles.map(f => ({
            id: f.path,
            label: f.path.replace(`世界书/${lib}/`, ''),
            path: f.path,
            kind: 'file' as const,
          })),
        }));
    } else {
      items = groupFiles.map(f => ({
        id: f.path,
        label: f.path.replace(/^世界书\//, ''),
        path: f.path,
        kind: 'file' as const,
      }));
    }

    semantic.push({
      name: groupName,
      count: groupFiles.length,
      items,
    });
  }

  // 仅当项目存在同步的只读参考文档时追加「世界树文档」分组（不影响无文档项目的 8 组结构）
  const refDocFiles = buckets.get('世界树文档') ?? [];
  if (refDocFiles.length > 0) {
    const topItems: SemanticItem[] = [];
    const subFolders = new Map<string, FileEntry[]>();
    for (const f of refDocFiles) {
      const sub = f.path.replace(/^世界树文档\//, '');
      const slashIdx = sub.indexOf('/');
      if (slashIdx === -1) {
        topItems.push({
          id: f.path,
          label: sub,
          path: f.path,
          kind: 'file',
          badge: '只读',
        });
      } else {
        const folder = sub.slice(0, slashIdx);
        if (!subFolders.has(folder)) subFolders.set(folder, []);
        subFolders.get(folder)!.push(f);
      }
    }
    const folderItems: SemanticItem[] = [...subFolders.entries()]
      .sort((a, b) => codepointCompare(a[0], b[0]))
      .map(([folder, listFiles]) => ({
        id: `doc-folder:${folder}`,
        label: folder,
        kind: 'folder',
        path: null,
        badge: `${listFiles.length}`,
        children: listFiles.map(f => ({
          id: f.path,
          label: f.path.replace(`世界树文档/${folder}/`, ''),
          path: f.path,
          kind: 'file',
          badge: '只读',
        })),
      }));
    semantic.push({
      name: '世界树文档',
      count: refDocFiles.length,
      items: [...topItems, ...folderItems],
    });
  }

  return semantic;
}

function normalizeRelPath(rawPath: string): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new StudioBridgeError('文件路径不能为空', 400, 'path.empty');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new StudioBridgeError(`非法文件路径：${rawPath}`, 400, 'path.invalid');
  }
  const trimmed = rawPath.trim();
  if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    throw new StudioBridgeError(`禁止使用绝对路径：${rawPath}`, 400, 'path.absolute');
  }
  for (const seg of trimmed.split('/')) {
    if (!seg || seg === '.' || seg === '..' || seg.startsWith('.') || DANGEROUS_KEYS.has(seg)) {
      throw new StudioBridgeError(`路径包含非法段：${rawPath}`, 400, 'path.traversal');
    }
  }
  if (
    trimmed === '卡面.yaml' ||
    trimmed === 'yggdrasill.yaml' ||
    trimmed.startsWith('外观/') ||
    trimmed.startsWith('世界书/') ||
    trimmed.startsWith('世界树文档/')
  ) {
    return trimmed;
  }
  return `世界书/${trimmed}`;
}

function extractLineNumber(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const patterns = [/at line\s+(\d+)/i, /line\s+(\d+)(?:,\s*col|\s*:)/i, /第\s*(\d+)\s*行/];
  for (const re of patterns) {
    const match = re.exec(text);
    if (match) {
      const line = Number(match[1]);
      if (Number.isInteger(line) && line >= 1) return line;
    }
  }
  return null;
}

export function diskBasename(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).at(-1) ?? '';
}

export function isAuthorAuxPath(path: string): boolean {
  return path === '作者资料/暂存/暂存清单.yaml'
    || /^作者资料\/出处\/[^./\\][^/\\]*\.yaml$/u.test(path);
}

function mapIssueToProjectPath(issueFile: unknown, files: ReadonlyMap<string, string>): string | null {
  if (typeof issueFile !== 'string') return null;
  const clean = issueFile.replace(/\\/g, '/').replace(/^\.\//, '').replace(/#\d+$/, '');
  if (clean === '卡面.yaml' || clean === 'yggdrasill.yaml' || clean.startsWith('外观/') || clean.startsWith('世界书/')) {
    return files.has(clean) ? clean : null;
  }
  if (clean.startsWith('作者资料/') || clean.startsWith('世界树文档/')) return null;
  const worldbookPath = `世界书/${clean}`;
  return files.has(worldbookPath) ? worldbookPath : null;
}

function createSingleCardMemFs(cardPath: string, cardBytes: Uint8Array) {
  const buf = Buffer.from(cardBytes);
  return {
    async lstat(target: string) {
      if (target !== cardPath) {
        const err = new Error(`ENOENT: ${target}`) as Error & {code?: string};
        err.code = 'ENOENT';
        throw err;
      }
      return {
        isSymbolicLink: () => false,
        isFile: () => true,
        isDirectory: () => false,
        size: buf.byteLength,
      };
    },
    async readFile(target: string) {
      if (target !== cardPath) {
        const err = new Error(`ENOENT: ${target}`) as Error & {code?: string};
        err.code = 'ENOENT';
        throw err;
      }
      return buf;
    },
  };
}

function buildThemeYamlText(theme: Record<string, any>): string {
  const payload: Record<string, unknown> = {
    id: theme.id,
    name: theme.name,
  };
  if (typeof theme.description === 'string' && theme.description.trim()) {
    payload.description = theme.description.trim();
  }
  if (theme.default === true) {
    payload.default = true;
  }
  payload.base = theme.base || 'modern';
  if (isMap(theme.tokens) && Object.keys(theme.tokens).length > 0) {
    const orderedTokens: Record<string, unknown> = {};
    for (const key of Object.keys(theme.tokens).sort(codepointCompare)) {
      orderedTokens[key] = theme.tokens[key];
    }
    payload.tokens = orderedTokens;
  }
  if (isMap(theme.layout) && Object.keys(theme.layout).length > 0) {
    payload.layout = {...theme.layout};
  }
  const text = stringifyYaml(payload, {lineWidth: 0});
  return text.endsWith('\n') ? text : `${text}\n`;
}

/**
 * 纯内存静态解析成品卡（JSON / PNG），提取 manifest.程序指纹 与 manifest.兼容程序（不触碰磁盘、零代码执行）。
 */
export async function inspectCardFingerprintsFromBytes(
  cardBytes: Uint8Array,
  sourceName = 'card.json',
): Promise<CardFingerprintInspection> {
  if (!(cardBytes instanceof Uint8Array) || cardBytes.byteLength === 0) {
    throw new StudioBridgeError('成品卡文件内容为空', 400, 'card.empty');
  }
  const singleFs = createSingleCardMemFs(sourceName, cardBytes);
  let inspected;
  try {
    inspected = await inspectCard(sourceName, {fs: singleFs});
  } catch (error: any) {
    if (error instanceof UnpackError) {
      throw new StudioBridgeError(error.message, 400, error.code);
    }
    throw new StudioBridgeError(
      error instanceof Error ? error.message : '无法解析成品卡指纹',
      400,
      'card.invalid',
    );
  }

  const manifest = inspected.manifest ?? {};
  const programFingerprint = typeof manifest.程序指纹 === 'string' ? manifest.程序指纹.trim().toLowerCase() : '';
  const compatible = Array.isArray(manifest.兼容程序)
    ? manifest.兼容程序
        .filter((item: unknown): item is string => typeof item === 'string' && /^[0-9a-f]{64}$/.test(item.trim()))
        .map((item: string) => item.trim().toLowerCase())
    : [];

  return {
    cardName: inspected.cardInfo?.名称 || String(manifest.卡ID ?? ''),
    cardId: String(manifest.卡ID ?? inspected.cardInfo?.卡ID ?? ''),
    cardVersion: String(manifest.卡版本 ?? inspected.cardInfo?.卡版本 ?? ''),
    programVersion: String(manifest.程序版本 ?? inspected.cardInfo?.程序版本 ?? ''),
    programFingerprint,
    compatible,
    sourceName: diskBasename(sourceName) || sourceName,
  };
}

function ensureCoreRuntimeGlobals(): void {
  const g = globalThis as {Buffer?: unknown; process?: {pid?: number}};
  if (typeof g.Buffer === 'undefined') {
    g.Buffer = Buffer;
  }
  if (typeof g.process === 'undefined') {
    g.process = {pid: 1};
  }
}

function enrichViewSnapshotDeclarations(view: ViewSnapshot, decl: Record<string, any> | null | undefined): ViewSnapshot {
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

function toProjectWorldbookPath(relOrWorldbookPath: string): string {
  const clean = String(relOrWorldbookPath ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean === '.') return '世界书';
  if (clean.startsWith('世界书/')) return clean;
  return `世界书/${clean}`;
}

function createWritableWorldbookVfs(
  filesMap: ReadonlyMap<string, string>,
  directories: ReadonlySet<string>,
) {
  const files = new Map<string, string>();
  const dirs = new Set<string>([RUNTIME_ROOT, `${RUNTIME_ROOT}/世界书`]);

  const addParents = (fullPath: string) => {
    let cur = posixPath.dirname(fullPath);
    while (cur && cur !== '/' && !dirs.has(cur)) {
      dirs.add(cur);
      const next = posixPath.dirname(cur);
      if (next === cur) break;
      cur = next;
    }
  };

  for (const dirRel of directories) {
    const clean = dirRel.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const full = posixPath.resolve(`${RUNTIME_ROOT}/${clean}`);
    dirs.add(full);
    addParents(full);
  }
  for (const [relPath, text] of filesMap.entries()) {
    const full = posixPath.resolve(`${RUNTIME_ROOT}/${relPath}`);
    files.set(full, text);
    addParents(full);
  }

  const enoent = (target: string) => {
    const err = new Error(`ENOENT: ${target}`) as Error & {code?: string};
    err.code = 'ENOENT';
    return err;
  };
  const eexist = (target: string) => {
    const err = new Error(`EEXIST: ${target}`) as Error & {code?: string};
    err.code = 'EEXIST';
    return err;
  };

  const fs = {
    async lstat(target: string) {
      const key = posixPath.resolve(target);
      if (files.has(key)) {
        const text = files.get(key)!;
        return {
          isSymbolicLink: () => false,
          isFile: () => true,
          isDirectory: () => false,
          mode: 0o644,
          size: Buffer.byteLength(text, 'utf8'),
        };
      }
      if (dirs.has(key)) {
        return {
          isSymbolicLink: () => false,
          isFile: () => false,
          isDirectory: () => true,
          mode: 0o755,
          size: 0,
        };
      }
      throw enoent(key);
    },
    async stat(target: string) {
      return this.lstat(target);
    },
    async access(target: string) {
      await this.lstat(target);
    },
    async realpath(target: string) {
      const key = posixPath.resolve(target);
      if (!files.has(key) && !dirs.has(key)) throw enoent(key);
      return key;
    },
    async readdir(directory: string, options?: {withFileTypes?: boolean}) {
      const root = posixPath.resolve(directory);
      if (!dirs.has(root)) throw enoent(root);
      const prefix = `${root.replace(/\/$/, '')}/`;
      const children = new Map<string, 'file' | 'directory'>();
      for (const dir of dirs) {
        if (!dir.startsWith(prefix)) continue;
        const rest = dir.slice(prefix.length);
        const idx = rest.indexOf('/');
        const name = idx < 0 ? rest : rest.slice(0, idx);
        if (name && !children.has(name)) children.set(name, 'directory');
      }
      for (const file of files.keys()) {
        if (!file.startsWith(prefix)) continue;
        const rest = file.slice(prefix.length);
        const idx = rest.indexOf('/');
        const name = idx < 0 ? rest : rest.slice(0, idx);
        if (name) children.set(name, idx < 0 ? 'file' : 'directory');
      }
      const ordered = [...children.entries()].sort((a, b) => codepointCompare(a[0], b[0]));
      if (options && typeof options === 'object' && options.withFileTypes === true) {
        return ordered.map(([name, kind]) => ({
          name,
          isFile: () => kind === 'file',
          isDirectory: () => kind === 'directory',
          isSymbolicLink: () => false,
        }));
      }
      return ordered.map(([name]) => name);
    },
    async readFile(target: string, encoding?: string | {encoding?: string}) {
      const key = posixPath.resolve(target);
      if (!files.has(key)) throw enoent(key);
      const text = files.get(key)!;
      const enc = typeof encoding === 'string' ? encoding : encoding?.encoding;
      if (enc) return text;
      return Buffer.from(text, 'utf8');
    },
    async writeFile(target: string, data: string | Uint8Array) {
      const key = posixPath.resolve(target);
      const text = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
      files.set(key, text);
      addParents(key);
    },
    async open(target: string, flags = 'w') {
      const key = posixPath.resolve(target);
      if (flags.includes('x') && (files.has(key) || dirs.has(key))) {
        throw eexist(key);
      }
      files.set(key, '');
      addParents(key);
      return {
        async writeFile(data: string | Uint8Array) {
          const text = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
          files.set(key, text);
        },
        async sync() {},
        async close() {},
      };
    },
    async chmod() {},
    async rename(from: string, to: string) {
      const src = posixPath.resolve(from);
      const dst = posixPath.resolve(to);
      if (!files.has(src)) throw enoent(src);
      const text = files.get(src)!;
      files.delete(src);
      files.set(dst, text);
      addParents(dst);
    },
    async unlink(target: string) {
      const key = posixPath.resolve(target);
      if (!files.has(key)) throw enoent(key);
      files.delete(key);
    },
  };

  return {fs, files};
}

export interface PlannedWorldbookMutations {
  writes: Array<{path: string; content: string}>;
  deletes: string[];
}

/**
 * 纯内存静态解析成品卡（JSON / PNG 含 tEXt / zTXt / iTXt）并组装拟写入文件清单（不触碰磁盘）。
 */
export async function prepareUnpackFromCardBytes(
  cardBytes: Uint8Array,
  cardPath: string,
): Promise<PreparedUnpackData> {
  const singleFs = createSingleCardMemFs(cardPath, cardBytes);
  let inspected;
  try {
    inspected = await inspectCard(cardPath, {fs: singleFs});
  } catch (error: any) {
    if (error instanceof UnpackError) {
      throw new StudioBridgeError(error.message, 400, error.code);
    }
    throw new StudioBridgeError(
      error instanceof Error ? error.message : '无法解析成品卡',
      400,
      'unpack.failed',
    );
  }

  const faceYaml = buildFaceYaml(inspected.card, inspected.bundle);
  const files: UnpackedFileWritePayload[] = [];
  const worldbookPrefix = `${RUNTIME_ROOT}/世界书/`;
  const settingsVirtualPath = `${RUNTIME_ROOT}/yggdrasill.yaml`;
  let worldbookFiles = 0;
  let hasSettings = false;

  const sortedVirtualPaths = Object.keys(inspected.bundle.files).sort(codepointCompare);
  for (const vPath of sortedVirtualPaths) {
    const content = inspected.bundle.files[vPath];
    if (vPath === settingsVirtualPath) {
      hasSettings = true;
      files.push({path: 'yggdrasill.yaml', content, base64: false});
    } else if (vPath.startsWith(worldbookPrefix)) {
      worldbookFiles += 1;
      files.push({
        path: `世界书/${vPath.slice(worldbookPrefix.length)}`,
        content,
        base64: false,
      });
    }
  }

  files.push({path: '卡面.yaml', content: faceYaml, base64: false});

  const themes = Array.isArray(inspected.bundle.themes) ? inspected.bundle.themes : [];
  if (themes.length === 1) {
    const theme = themes[0];
    files.push({path: '外观/主题.yaml', content: buildThemeYamlText(theme), base64: false});
    if (typeof theme.css === 'string' && theme.css.length > 0) {
      files.push({path: '外观/样式.css', content: theme.css, base64: false});
    }
  } else if (themes.length > 1) {
    const orderedThemes = [...themes].sort((a, b) => codepointCompare(a.id, b.id));
    for (const theme of orderedThemes) {
      if (!THEME_ID_PATTERN.test(theme.id)) {
        throw new StudioBridgeError(`外观主题 ID 非法：${theme.id}`, 400, 'unpack.校验失败');
      }
      files.push({
        path: `外观/${theme.id}/主题.yaml`,
        content: buildThemeYamlText(theme),
        base64: false,
      });
      if (typeof theme.css === 'string' && theme.css.length > 0) {
        files.push({path: `外观/${theme.id}/样式.css`, content: theme.css, base64: false});
      }
    }
  }

  const hasCover = Boolean(inspected.pngBuffer);
  if (inspected.pngBuffer) {
    files.push({
      path: '封面.png',
      content: Buffer.from(inspected.pngBuffer).toString('base64'),
      base64: true,
    });
  }

  return {
    format: inspected.format,
    cardInfo: inspected.cardInfo,
    worldbookFiles,
    hasSettings,
    themeCount: themes.length,
    hasCover,
    worldbookHash: inspected.manifest.世界书哈希,
    files,
  };
}

interface ActiveWorkspace {
  mode: WorkspaceMode;
  projectName: string;
  projectRootDisk: string;
  worldbookPathDisk: string;
  virtualProjectRoot: string;
  virtualWorldbookPath: string;
  readonly: boolean;
  readonlyReason: string | null;
  hasFace: boolean;
  hasAppearance: boolean;
  hasSettings: boolean;
  cardInfo: CardInfo | null;
  cardThemes: Array<Record<string, any>>;
  bundleTemplates: Record<string, string> | null;
  filesMap: Map<string, string>;
  authorAuxMap: ReadonlyMap<string, string>;
  shaMap: Map<string, string>;
  directories: Set<string>;
  referenceDocsMap: Map<string, string>;
  referenceDocsShaMap: Map<string, string>;
  dataFs: any;
  dataPath: any;
}

export class StudioEngine {
  private active: ActiveWorkspace | null = null;
  private caches: {
    check?: Promise<CheckResult>;
    view?: Promise<ViewSnapshot>;
    project?: ReturnType<typeof loadProject>;
  } = {};

  clear(): void {
    this.active = null;
    this.invalidateCaches();
  }

  invalidateCaches(): void {
    this.caches = {};
  }

  hasWorkspace(): boolean {
    return this.active !== null;
  }

  getMode(): WorkspaceMode | null {
    return this.active?.mode ?? null;
  }

  getDiskProjectRoot(): string | null {
    return this.active?.projectRootDisk ?? null;
  }

  private requireActive(): ActiveWorkspace {
    if (!this.active) {
      throw new StudioBridgeError('当前尚未打开工作区', 400, 'workspace.not_open');
    }
    return this.active;
  }

  private assertWritable(actionLabel = '写入'): ActiveWorkspace {
    const ws = this.requireActive();
    if (ws.mode === 'card') {
      throw new StudioBridgeError(
        ws.readonlyReason ?? '成品卡只读模式不支持编辑、格式化或快照回滚，请先解包为本地目录',
        403,
        'studio.readonly_card',
      );
    }
    if (ws.readonly) {
      throw new StudioBridgeError(
        ws.readonlyReason ?? `当前工作区只读，禁止${actionLabel}`,
        403,
        'studio.readonly',
      );
    }
    return ws;
  }

  private rebuildDirectoryMemFs(ws: ActiveWorkspace): void {
    const memFiles: Record<string, string> = {};
    for (const [relPath, text] of ws.filesMap.entries()) {
      memFiles[`${RUNTIME_ROOT}/${relPath}`] = text;
    }
    for (const [relPath, text] of ws.authorAuxMap) {
      memFiles[`${RUNTIME_ROOT}/${relPath}`] = text;
    }
    const mem = createCardMemFs(memFiles);

    if (ws.directories.size > 0) {
      const extraDirs = new Set<string>([RUNTIME_ROOT]);
      const extraChildren = new Map<string, Set<string>>();
      const addDirPath = (fullDir: string) => {
        let cur = mem.path.resolve(fullDir);
        while (cur && !extraDirs.has(cur)) {
          extraDirs.add(cur);
          const parent = mem.path.dirname(cur);
          const base = mem.path.basename(cur);
          if (parent && parent !== cur && base) {
            if (!extraChildren.has(parent)) extraChildren.set(parent, new Set());
            extraChildren.get(parent)!.add(base);
          }
          if (parent === cur) break;
          cur = parent;
        }
      };
      for (const dirRel of ws.directories) {
        const clean = dirRel.replace(/^\/+|\/+$/g, '');
        if (!clean || clean.startsWith('世界树文档')) continue;
        addDirPath(`${RUNTIME_ROOT}/${clean}`);
      }

      const baseFs = mem.fs;
      const notFound = (p: string) => {
        const err = new Error(`ENOENT: ${p}`) as Error & {code?: string};
        err.code = 'ENOENT';
        return err;
      };
      ws.dataFs = {
        ...baseFs,
        async readdir(directory: string, options?: {withFileTypes?: boolean}) {
          const key = mem.path.resolve(directory);
          const merged = new Map<
            string,
            {name: string; isFile: () => boolean; isDirectory: () => boolean; isSymbolicLink: () => boolean}
          >();
          let found = false;
          try {
            const raw = await baseFs.readdir(key, {withFileTypes: true});
            found = true;
            for (const entry of raw) {
              merged.set(entry.name, entry);
            }
          } catch (err: any) {
            if (err?.code !== 'ENOENT') throw err;
          }
          if (extraDirs.has(key)) {
            found = true;
            for (const name of extraChildren.get(key) ?? []) {
              if (!merged.has(name)) {
                merged.set(name, {
                  name,
                  isFile: () => false,
                  isDirectory: () => true,
                  isSymbolicLink: () => false,
                });
              }
            }
          }
          if (!found) throw notFound(key);
          const entries = [...merged.values()].sort((a, b) => codepointCompare(a.name, b.name));
          if (options && typeof options === 'object' && options.withFileTypes === true) {
            return entries;
          }
          return entries.map(e => e.name);
        },
        async access(target: string) {
          const key = mem.path.resolve(target);
          if (extraDirs.has(key)) return undefined;
          return baseFs.access(target);
        },
        async stat(target: string) {
          const key = mem.path.resolve(target);
          try {
            return await baseFs.stat(target);
          } catch (err: any) {
            if (err?.code === 'ENOENT' && extraDirs.has(key)) {
              return {
                isFile: () => false,
                isDirectory: () => true,
                isSymbolicLink: () => false,
                size: 0,
              };
            }
            throw err;
          }
        },
        async lstat(target: string) {
          return this.stat(target);
        },
        async realpath(target: string) {
          const key = mem.path.resolve(target);
          if (extraDirs.has(key)) return key;
          return baseFs.realpath(target);
        },
      };
    } else {
      ws.dataFs = mem.fs;
    }

    ws.dataPath = mem.path;
    this.invalidateCaches();
  }

  loadDirectoryBundle(bundle: RustWorkspaceBundle): void {
    const filesMap = new Map<string, string>();
    const shaMap = new Map<string, string>();
    for (const entry of bundle.files) {
      if (entry.path !== '卡面.yaml' && entry.path !== 'yggdrasill.yaml'
        && !entry.path.startsWith('世界书/') && !entry.path.startsWith('外观/')) continue;
      filesMap.set(entry.path, entry.content);
      shaMap.set(entry.path, entry.sha256);
    }
    const directories = new Set<string>(
      (bundle.directories ?? []).filter(d => typeof d === 'string' && d.startsWith('世界书')),
    );
    const referenceDocsMap = new Map<string, string>();
    const referenceDocsShaMap = new Map<string, string>();
    for (const doc of bundle.referenceDocs ?? []) {
      if (!doc.path.startsWith('世界树文档/')) continue;
      referenceDocsMap.set(doc.path, doc.content);
      referenceDocsShaMap.set(doc.path, doc.sha256);
    }
    const authorAuxMap = new Map<string, string>();
    for (const entry of bundle.authorAuxFiles ?? []) {
      if (isAuthorAuxPath(entry.path)) authorAuxMap.set(entry.path, entry.content);
    }
    const ws: ActiveWorkspace = {
      mode: 'directory',
      projectName: bundle.projectName,
      projectRootDisk: bundle.projectRoot,
      worldbookPathDisk: bundle.worldbookPath,
      virtualProjectRoot: RUNTIME_ROOT,
      virtualWorldbookPath: `${RUNTIME_ROOT}/世界书`,
      readonly: bundle.readonly,
      readonlyReason: bundle.readonlyReason ?? null,
      hasFace: bundle.hasFace || filesMap.has('卡面.yaml'),
      hasAppearance: bundle.hasAppearance || [...filesMap.keys()].some(p => p.startsWith('外观/')),
      hasSettings: bundle.hasSettings || filesMap.has('yggdrasill.yaml'),
      cardInfo: null,
      cardThemes: [],
      bundleTemplates: null,
      filesMap,
      authorAuxMap,
      shaMap,
      directories,
      referenceDocsMap,
      referenceDocsShaMap,
      dataFs: null,
      dataPath: null,
    };
    this.rebuildDirectoryMemFs(ws);
    this.active = ws;
  }

  async loadCardBytes(cardPath: string, cardBytes: Uint8Array): Promise<CardInfo> {
    const singleFs = createSingleCardMemFs(cardPath, cardBytes);
    let inspected;
    try {
      inspected = await inspectCard(cardPath, {fs: singleFs});
    } catch (error: any) {
      throw new StudioBridgeError(
        error?.message ?? '无法读取成品卡',
        400,
        error?.code ?? 'card.invalid',
      );
    }

    const mem = createCardMemFs(inspected.bundle.files);
    const virtualWorldbookPath = inspected.bundle.root;
    const virtualProjectRoot = mem.path.dirname(virtualWorldbookPath);
    const cardThemes = Array.isArray(inspected.bundle.themes) ? inspected.bundle.themes : [];
    const bundleTemplates = isMap(inspected.bundle.templates) ? inspected.bundle.templates : null;

    const filesMap = new Map<string, string>();
    const shaMap = new Map<string, string>();
    const worldbookPrefix = `${RUNTIME_ROOT}/世界书/`;
    const settingsPath = `${RUNTIME_ROOT}/yggdrasill.yaml`;

    for (const [vPath, text] of Object.entries(inspected.bundle.files)) {
      if (typeof text !== 'string') continue;
      if (vPath === settingsPath) {
        filesMap.set('yggdrasill.yaml', text);
        shaMap.set('yggdrasill.yaml', digest(text));
      } else if (vPath.startsWith(worldbookPrefix)) {
        const rel = `世界书/${vPath.slice(worldbookPrefix.length)}`;
        filesMap.set(rel, text);
        shaMap.set(rel, digest(text));
      }
    }

    try {
      const faceYaml = buildFaceYaml(inspected.card, inspected.bundle);
      filesMap.set('卡面.yaml', faceYaml);
      shaMap.set('卡面.yaml', digest(faceYaml));
    } catch {
      // 忽略异常卡面
    }

    if (cardThemes.length === 1) {
      const t = cardThemes[0];
      const themeYaml = buildThemeYamlText(t);
      filesMap.set('外观/主题.yaml', themeYaml);
      shaMap.set('外观/主题.yaml', digest(themeYaml));
      if (typeof t.css === 'string' && t.css.length > 0) {
        filesMap.set('外观/样式.css', t.css);
        shaMap.set('外观/样式.css', digest(t.css));
      }
    } else if (cardThemes.length > 1) {
      for (const t of cardThemes) {
        const themeYaml = buildThemeYamlText(t);
        filesMap.set(`外观/${t.id}/主题.yaml`, themeYaml);
        shaMap.set(`外观/${t.id}/主题.yaml`, digest(themeYaml));
        if (typeof t.css === 'string' && t.css.length > 0) {
          filesMap.set(`外观/${t.id}/样式.css`, t.css);
          shaMap.set(`外观/${t.id}/样式.css`, digest(t.css));
        }
      }
    }

    this.active = {
      mode: 'card',
      projectName: inspected.cardInfo.名称 || diskBasename(cardPath),
      projectRootDisk: cardPath,
      worldbookPathDisk: virtualWorldbookPath,
      virtualProjectRoot,
      virtualWorldbookPath,
      readonly: true,
      readonlyReason: '成品卡只读模式不支持编辑、格式化或快照回滚，请先解包为本地目录',
      hasFace: filesMap.has('卡面.yaml'),
      hasAppearance: cardThemes.length > 0,
      hasSettings: filesMap.has('yggdrasill.yaml'),
      cardInfo: inspected.cardInfo,
      cardThemes,
      bundleTemplates,
      filesMap,
      authorAuxMap: new Map(),
      shaMap,
      directories: new Set(),
      referenceDocsMap: new Map(),
      referenceDocsShaMap: new Map(),
      dataFs: mem.fs,
      dataPath: mem.path,
    };
    this.invalidateCaches();
    return inspected.cardInfo;
  }

  /**
   * 写入或外部变更后增量更新内存镜像并失效缓存，保证视图与诊断与磁盘严格一致。
   */
  applyFileUpdate(relPath: string, content: string, sha256?: string): void {
    const ws = this.requireActive();
    if (ws.mode !== 'directory') {
      throw new StudioBridgeError(
        ws.readonlyReason ?? '成品卡只读模式不支持编辑或写入，请先解包为本地目录',
        403,
        'studio.readonly_card',
      );
    }
    const canonical = normalizeRelPath(relPath);
    if (canonical.startsWith('世界树文档/')) {
      throw new StudioBridgeError(
        '「世界树文档/」为同步的只读参考文档，不支持直接编辑',
        403,
        'studio.readonly_doc',
      );
    }
    this.applyChangedFiles({
      updated: [{path: canonical, content, sha256: sha256 ?? digest(content), size: Buffer.byteLength(content)}],
      removed: [],
      hasFace: ws.hasFace || canonical === '卡面.yaml',
      hasAppearance: ws.hasAppearance || canonical.startsWith('外观/'),
      hasSettings: ws.hasSettings || canonical === 'yggdrasill.yaml',
      requiresFullReload: false,
    });
  }

  applyChangedFiles(batch: RustChangedFilesBatch): {changed: boolean; changedPaths: string[]} {
    const ws = this.requireActive();
    const changedPaths = new Set<string>();

    const removeFile = (path: string) => {
      if (ws.filesMap.delete(path)) {
        ws.shaMap.delete(path);
        changedPaths.add(path);
      }
    };

    const removeDirectory = (path: string) => {
      const prefix = path + '/';
      for (const dir of ws.directories) {
        if (dir === path || dir.startsWith(prefix)) {
          ws.directories.delete(dir);
          changedPaths.add(dir);
        }
      }
      for (const file of ws.filesMap.keys()) {
        if (file.startsWith(prefix)) removeFile(file);
      }
    };

    for (const path of batch.removed) {
      if (ws.filesMap.has(path)) {
        removeFile(path);
      } else if (path === '世界书' || ws.directories.has(path) || path === '外观' || path.startsWith('外观/')) {
        removeDirectory(path);
      }
    }
    for (const {path, content, sha256} of batch.updated) {
      if (ws.shaMap.get(path) === sha256) continue;
      if (ws.directories.has(path)) removeDirectory(path);
      ws.filesMap.set(path, content);
      ws.shaMap.set(path, sha256);
      changedPaths.add(path);
    }

    if (changedPaths.size > 0) this.rebuildDirectoryMemFs(ws);
    if (ws.hasFace !== batch.hasFace) changedPaths.add('卡面.yaml');
    if (ws.hasAppearance !== batch.hasAppearance) changedPaths.add('外观');
    if (ws.hasSettings !== batch.hasSettings) changedPaths.add('yggdrasill.yaml');
    ws.hasFace = batch.hasFace;
    ws.hasAppearance = batch.hasAppearance;
    ws.hasSettings = batch.hasSettings;

    return {changed: changedPaths.size > 0, changedPaths: [...changedPaths]};
  }

  private getLoadedProject(): ReturnType<typeof loadProject> {
    const ws = this.requireActive();
    const caches = this.caches;
    return caches.project ??= loadProject(ws.virtualWorldbookPath, {
      fs: ws.dataFs,
      path: ws.dataPath,
    }).catch(error => {
      delete caches.project;
      throw error;
    });
  }

  private async detectYamlErrorLine(
    fs: ActiveWorkspace['dataFs'],
    issueItem: {规则?: string; 说明?: string; 文件?: string},
    projectPath: string | null,
  ): Promise<number | null> {
    const fromPath = typeof issueItem.文件 === 'string' ? /#([1-9]\d*)$/.exec(issueItem.文件) : null;
    if (projectPath && fromPath) return Number(fromPath[1]);
    const fromMsg = extractLineNumber(issueItem.说明);
    if (fromMsg !== null) return fromMsg;
    if (!projectPath || !String(issueItem.规则 ?? '').includes('YAML')) return null;
    const text = await fs.readFile(`${RUNTIME_ROOT}/${projectPath}`, 'utf8').catch(() => null);
    if (typeof text !== 'string') return null;
    try {
      parseYaml(text);
    } catch (err: any) {
      const lineFromPos = err?.linePos?.[0]?.line;
      if (Number.isInteger(lineFromPos) && lineFromPos >= 1) return lineFromPos;
      return extractLineNumber(err?.message);
    }
    return null;
  }

  runCheck(): Promise<CheckResult> {
    const caches = this.caches;
    return caches.check ??= this.calculateCheck().catch(error => {
      delete caches.check;
      throw error;
    });
  }

  private async calculateCheck(): Promise<CheckResult> {
    const ws = this.requireActive();
    const fs = ws.dataFs;
    const rawResult = await checkWorldbook(ws.virtualWorldbookPath, {
      sampling: false,
      fs,
      path: ws.dataPath,
    });

    const combined: CheckIssue[] = await Promise.all(
      [...rawResult.errors, ...rawResult.hints].map(async item => {
        const projectPath = mapIssueToProjectPath(item.文件, ws.filesMap);
        const line = await this.detectYamlErrorLine(fs, item, projectPath);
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

  getViewSnapshot(): Promise<ViewSnapshot> {
    const caches = this.caches;
    return caches.view ??= this.loadViewSnapshot().catch(error => {
      delete caches.view;
      throw error;
    });
  }

  private async loadViewSnapshot(): Promise<ViewSnapshot> {
    const ws = this.requireActive();
    const [view, project] = await Promise.all([
      loadViewData(ws.virtualWorldbookPath, {
        fs: ws.dataFs,
        path: ws.dataPath,
      }),
      this.getLoadedProject(),
    ]);
    return enrichViewSnapshotDeclarations(view as ViewSnapshot, project.decl);
  }

  async getWorkspace(): Promise<WorkspaceInfo | null> {
    if (!this.active) return null;
    const ws = this.active;
    const [check, view] = await Promise.all([this.runCheck(), this.getViewSnapshot()]);

    const rootDisplay =
      ws.mode === 'card'
        ? ws.virtualProjectRoot
        : diskBasename(ws.projectRootDisk) || ws.projectName;
    const wbDisplay =
      ws.mode === 'card'
        ? ws.virtualWorldbookPath
        : `${rootDisplay}/${diskBasename(ws.worldbookPathDisk) || '世界书'}`;

    return {
      mode: ws.mode,
      projectName: ws.projectName,
      rootPath: rootDisplay,
      worldbookPath: wbDisplay,
      readonly: ws.readonly,
      readonlyReason: ws.readonlyReason,
      hasFace: ws.hasFace,
      hasAppearance: ws.hasAppearance,
      hasSettings: ws.hasSettings,
      cardInfo: ws.cardInfo,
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

  listFiles(): FileTreeResult {
    const ws = this.requireActive();
    const userEntries: FileEntry[] = [...ws.filesMap.entries()]
      .sort((a, b) => codepointCompare(a[0], b[0]))
      .map(([relPath, text]) => ({
        path: relPath,
        name: relPath.split('/').at(-1) ?? relPath,
        group: classifySemanticGroup(relPath),
        size: Buffer.byteLength(text, 'utf8'),
        readonly: ws.readonly,
      }));
    const refDocEntries: FileEntry[] = [...ws.referenceDocsMap.entries()]
      .sort((a, b) => codepointCompare(a[0], b[0]))
      .map(([relPath, text]) => ({
        path: relPath,
        name: relPath.split('/').at(-1) ?? relPath,
        group: '世界树文档' as const,
        size: Buffer.byteLength(text, 'utf8'),
        readonly: true,
      }));
    const entries = [...userEntries, ...refDocEntries];
    return {
      semantic: buildSemanticTree(entries),
      tree: buildDirectoryTree(entries),
      files: entries,
    };
  }

  readFile(relPath: string): FileContent {
    const ws = this.requireActive();
    const canonical = normalizeRelPath(relPath);
    if (canonical.startsWith('世界树文档/')) {
      const docContent = ws.referenceDocsMap.get(canonical);
      if (docContent === undefined) {
        throw new StudioBridgeError(`参考文档不存在：${canonical}`, 404, 'file.not_found');
      }
      return {
        path: canonical,
        content: docContent,
        sha256: ws.referenceDocsShaMap.get(canonical) ?? digest(docContent),
        readonly: true,
      };
    }
    const content = ws.filesMap.get(canonical);
    if (content === undefined) {
      throw new StudioBridgeError(`文件不存在：${canonical}`, 404, 'file.not_found');
    }
    return {
      path: canonical,
      content,
      sha256: ws.shaMap.get(canonical) ?? digest(content),
      readonly: ws.readonly,
    };
  }

  searchFiles(query: string): SearchResult {
    const ws = this.requireActive();
    const trimmed = typeof query === 'string' ? query.trim() : '';
    if (!trimmed) {
      return {query: '', truncated: false, totalMatches: 0, matches: []};
    }
    const needle = trimmed.toLowerCase();
    const matches: SearchMatch[] = [];
    let totalMatches = 0;
    let truncated = false;

    for (const [relPath, text] of [...ws.filesMap.entries()].sort((a, b) =>
      codepointCompare(a[0], b[0]),
    )) {
      if (Buffer.byteLength(text, 'utf8') > MAX_SEARCH_FILE_BYTES) continue;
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
    }

    return {query: trimmed, truncated, totalMatches, matches};
  }

  async formatYaml(content: string, relPath?: string): Promise<FormatYamlResult> {
    const ws = this.assertWritable('格式化 YAML');
    if (typeof content !== 'string') {
      throw new StudioBridgeError('YAML 内容须为字符串', 400, 'format.invalid_content');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new StudioBridgeError('YAML 内容过大', 413, 'format.too_large');
    }

    let kind: unknown = null;
    let libraries: Record<string, unknown> = {};
    if (isText(relPath)) {
      const canonical = normalizeRelPath(relPath);
      if (canonical.startsWith('世界树文档/')) {
        throw new StudioBridgeError(
          '「世界树文档/」为只读参考文档，不支持格式化',
          403,
          'studio.readonly_doc',
        );
      }
      if (canonical.startsWith('世界书/')) {
        const sub = canonical.slice('世界书/'.length);
        const libText = ws.filesMap.get('世界书/设定/条目库.yaml');
        if (typeof libText === 'string') {
          try {
            const parsedLibs = parseYaml(libText);
            if (isMap(parsedLibs)) libraries = parsedLibs;
          } catch {
            // 忽略非法条目库声明
          }
        }
        kind = recognizeWorldbookFile(sub, libraries);
      }
    }

    try {
      const formatted = formatYamlText(content, {kind, libraries});
      return {text: formatted.text, changed: formatted.changed};
    } catch (error) {
      throw new StudioBridgeError(
        error instanceof Error ? error.message : 'YAML 格式化失败',
        400,
        'format.failed',
      );
    }
  }

  async getLocalRelations(eventId: string, depthRaw = 2): Promise<LocalRelationsResult> {
    if (!isText(eventId)) {
      throw new StudioBridgeError('缺少事件ID', 400, 'relations.missing_event');
    }
    const depth = Math.max(
      1,
      Math.min(5, Number.isFinite(Number(depthRaw)) ? Math.floor(Number(depthRaw)) : 2),
    );
    const [view, project] = await Promise.all([this.getViewSnapshot(), this.getLoadedProject()]);

    const eventById = new Map(view.事件.map(ev => [ev.事件ID, ev]));
    if (!eventById.has(eventId)) {
      throw new StudioBridgeError(`未知事件：${eventId}`, 404, 'relations.not_found');
    }

    const allEdges: LocalRelationEdge[] = [];
    const seenEdge = new Set<string>();
    const pushEdge = (
      from: string,
      to: string,
      kind: string,
      polarity: string | null,
      field: string,
      category: LocalRelationEdge['category'],
    ) => {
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
      for (const assoc of list<string>(ev.关联事件)) {
        if (eventById.has(assoc)) {
          pushEdge(ev.事件ID, assoc, '关联事件', null, '关联事件', 'association');
        }
      }
    }

    const distances = new Map<string, number>([[eventId, 0]]);
    const roles = new Map<string, LocalRelationNode['role']>([[eventId, 'center']]);
    const queue: Array<{id: string; dist: number}> = [{id: eventId, dist: 0}];
    const activeEdges: LocalRelationEdge[] = [];
    const activeEdgeKeys = new Set<string>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.dist >= depth) continue;
      for (const edge of allEdges) {
        if (edge.from !== current.id && edge.to !== current.id) continue;
        const neighbor = edge.from === current.id ? edge.to : edge.from;
        let role: LocalRelationNode['role'];
        if (edge.category === 'exclusion') {
          role = 'exclusion';
        } else if (edge.category === 'association') {
          role = 'association';
        } else {
          role = edge.from === current.id ? 'upstream' : 'downstream';
        }
        const edgeKey = `${edge.from}\0${edge.to}\0${edge.field}\0${edge.kind}`;
        if (!activeEdgeKeys.has(edgeKey)) {
          activeEdgeKeys.add(edgeKey);
          activeEdges.push({
            ...edge,
            category:
              edge.category === 'upstream'
                ? edge.from === current.id
                  ? 'upstream'
                  : 'downstream'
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

    const makeNode = (id: string): LocalRelationNode => {
      const ev = eventById.get(id)!;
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

    const nodes = [...distances.keys()]
      .map(makeNode)
      .sort((a, b) => a.distance - b.distance || codepointCompare(a.id, b.id));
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

  async runWhatIf(params: WhatIfParams = {}): Promise<WhatIfResult> {
    const ws = this.requireActive();
    if (!isMap(params)) {
      throw new StudioBridgeError('what-if 参数须为对象', 400, 'whatif.invalid');
    }
    const project = await this.getLoadedProject();
    const options: Record<string, unknown> = {世界书: ws.projectName};
    if (isText(params.世界线)) options.世界线 = params.世界线;
    if (isText(params.方案)) options.方案 = params.方案;
    if (Array.isArray(params.排除)) options.排除 = params.排除;
    if (Array.isArray(params.分支)) options.分支 = params.分支;
    if (Array.isArray(params.停用角色组)) options.停用角色组 = params.停用角色组;
    return whatIf(project.catalog, project.decl, {...options, issues: project.issues});
  }

  async previewContext(params: ContextPreviewParams = {}): Promise<ContextPreviewResult> {
    const ws = this.requireActive();
    if (!isMap(params)) {
      throw new StudioBridgeError('上下文预览参数须为对象', 400, 'context.invalid');
    }
    const templates = ws.bundleTemplates ?? (await loadProtocolTemplates());
    const options: Record<string, unknown> = {
      fs: ws.dataFs,
      path: ws.dataPath,
      自动初始化: params.自动初始化 !== false,
      raw: params.raw !== false,
      templates,
    };
    if (isText(params.开局)) options.开局 = params.开局;
    if (isText(params.世界线)) options.世界线 = params.世界线;
    if (isText(params.方案)) options.方案 = params.方案;
    if (isText(params.地点)) options.地点 = params.地点;
    if (isText(params.场景)) options.场景 = params.场景;
    if (Array.isArray(params.在场) && params.在场.length) options.在场 = params.在场;
    if (Array.isArray(params.消息) && params.消息.length) options.消息 = params.消息;

    try {
      return await previewContext(ws.virtualWorldbookPath, options);
    } catch (error: any) {
      if (error instanceof ContextError) {
        throw new StudioBridgeError(error.message, 400, error.code);
      }
      throw error;
    }
  }

  async exportEventTreeMarkdown(): Promise<{markdown: string}> {
    const ws = this.requireActive();
    const project = await this.getLoadedProject();
    const markdown = exportEventTreeMarkdown(project.catalog, project.decl, {标题: ws.projectName});
    return {markdown};
  }

  inspectThemes(): ThemeInspectionResult {
    const ws = this.requireActive();
    if (ws.mode === 'card') {
      if (ws.cardThemes.length === 0) {
        return {hasAppearance: false, ok: true, themes: [], errors: [], warnings: []};
      }
      return {
        hasAppearance: true,
        ok: true,
        themes: ws.cardThemes.map(t => ({
          id: t.id,
          name: t.name,
          description: t.description ?? '',
          source: 'card' as const,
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

    const collected = collectThemesFromFilesMap(ws.filesMap, ws.hasAppearance);
    return toThemeInspectionResult(collected);
  }

  async planFormatWorldbook(options: {write: boolean}): Promise<{
    summary: FormatWorldbookSummary;
    mutations: PlannedWorldbookMutations;
  }> {
    const ws = options.write ? this.assertWritable('全库 YAML 格式化') : this.requireActive();
    if (ws.mode === 'card') {
      throw new StudioBridgeError(
        ws.readonlyReason ?? '成品卡只读模式不支持全库格式化，请先解包为本地目录',
        403,
        'studio.readonly_card',
      );
    }
    ensureCoreRuntimeGlobals();
    const vfs = createWritableWorldbookVfs(ws.filesMap, ws.directories);
    const raw = await formatWorldbook(ws.virtualWorldbookPath, {
      fs: vfs.fs,
      path: posixPath,
      write: options.write === true,
    });

    const changedFiles = list<{文件?: string; 状态?: string}>(raw.文件)
      .filter(entry => entry.状态 === '有差异' || entry.状态 === '已格式化' || entry.状态 === '待写入')
      .map(entry => toProjectWorldbookPath(entry.文件 ?? ''));
    const writtenFiles = list<{文件?: string}>(raw.已写入).map(entry =>
      toProjectWorldbookPath(entry.文件 ?? ''),
    );
    const errors = list<{文件?: string; 说明?: string}>(raw.异常).map(entry => ({
      file: toProjectWorldbookPath(entry.文件 ?? ''),
      message: String(entry.说明 ?? '格式化异常'),
    }));

    const writes: Array<{path: string; content: string}> = [];
    if (options.write) {
      for (const relPath of writtenFiles) {
        const vPath = posixPath.resolve(`${RUNTIME_ROOT}/${relPath}`);
        const nextText = vfs.files.get(vPath);
        if (typeof nextText === 'string' && ws.filesMap.get(relPath) !== nextText) {
          writes.push({path: relPath, content: nextText});
        }
      }
    }

    return {
      summary: {
        mode: options.write ? 'write' : 'check',
        totalFiles: Number(raw.项目?.文件 ?? 0),
        changedFiles,
        writtenFiles,
        errors,
      },
      mutations: {writes, deletes: []},
    };
  }

  async planMigrateWorldbook(options: {write: boolean; multiOnly?: boolean}): Promise<{
    summary: MigrateWorldbookSummary;
    mutations: PlannedWorldbookMutations;
  }> {
    const ws = options.write ? this.assertWritable('两层角色档案迁移') : this.requireActive();
    if (ws.mode === 'card') {
      throw new StudioBridgeError(
        ws.readonlyReason ?? '成品卡只读模式不支持角色档案迁移，请先解包为本地目录',
        403,
        'studio.readonly_card',
      );
    }
    ensureCoreRuntimeGlobals();
    const vfs = createWritableWorldbookVfs(ws.filesMap, ws.directories);
    let raw: any;
    try {
      raw = await migrateWorldbookProfiles(ws.virtualWorldbookPath, {
        fs: vfs.fs,
        path: posixPath,
        write: options.write === true,
        multiOnly: options.multiOnly === true,
      });
    } catch (error) {
      throw new StudioBridgeError(
        error instanceof Error ? error.message : '角色档案迁移失败',
        400,
        'migrate.failed',
      );
    }

    const changes = list<{操作?: string; 文件?: string}>(raw.变更).map(item => ({
      op: (item.操作 === '新增' || item.操作 === '改写' || item.操作 === '删除'
        ? item.操作
        : '改写') as '新增' | '改写' | '删除',
      file: toProjectWorldbookPath(item.文件 ?? ''),
    }));
    const groups = list<{角色组ID?: string; 状态?: string; 原因?: string; 档案数?: number}>(raw.角色组).map(
      item => ({
        groupId: String(item.角色组ID ?? ''),
        status: String(item.状态 ?? ''),
        reason: String(item.原因 ?? ''),
        profileCount: Number(item.档案数 ?? 0),
      }),
    );

    const writes: Array<{path: string; content: string}> = [];
    const deletes: string[] = [];
    if (options.write) {
      const wbPrefix = `${RUNTIME_ROOT}/世界书/`;
      const nextWorldbookFiles = new Map<string, string>();
      for (const [vPath, text] of vfs.files.entries()) {
        if (!vPath.startsWith(wbPrefix)) continue;
        const relPath = `世界书/${vPath.slice(wbPrefix.length)}`;
        nextWorldbookFiles.set(relPath, text);
      }
      for (const [relPath, text] of [...nextWorldbookFiles.entries()].sort((a, b) =>
        codepointCompare(a[0], b[0]),
      )) {
        if (ws.filesMap.get(relPath) !== text) {
          writes.push({path: relPath, content: text});
        }
      }
      for (const relPath of [...ws.filesMap.keys()].sort(codepointCompare)) {
        if (!relPath.startsWith('世界书/')) continue;
        if (!nextWorldbookFiles.has(relPath)) {
          deletes.push(relPath);
        }
      }
    }

    return {
      summary: {
        mode: options.write ? 'write' : 'dry-run',
        multiOnly: options.multiOnly === true,
        totalGroups: Number(raw.项目?.总角色组 ?? groups.length),
        migratedGroups: Number(raw.项目?.迁移角色组 ?? 0),
        skippedGroups: Number(raw.项目?.跳过角色组 ?? 0),
        changes,
        groups,
      },
      mutations: {writes, deletes},
    };
  }

  async packCardInMemory(
    options: PackCardOptions = {},
    assetsOverride?: ProgramAssetsBundle,
  ): Promise<WasmPackOutput> {
    const ws = this.requireActive();
    if (ws.mode === 'card') {
      throw new StudioBridgeError(
        '只读成品卡模式不支持直接打包，请先解包为本地目录',
        403,
        'pack.readonly',
      );
    }
    let coverPngBytes: Uint8Array | undefined;
    if (options.coverPngBytes !== undefined) {
      coverPngBytes = options.coverPngBytes;
    } else if (typeof options.coverPngBase64 === 'string' && options.coverPngBase64.trim()) {
      const rawB64 = options.coverPngBase64.trim().replace(/^data:image\/png;base64,/i, '');
      const decoded = Buffer.from(rawB64, 'base64');
      coverPngBytes = new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength);
    }
    const filesMap = new Map(ws.filesMap);
    const {packWorkspaceWithWasm} = await import('./wasmPack');
    return packWorkspaceWithWasm({
      filesMap,
      authorAuxMap: ws.authorAuxMap,
      compatible: options.compatible,
      ...(coverPngBytes !== undefined ? {coverPngBytes} : {}),
      assets: assetsOverride,
    });
  }
}

export function createStudioEngine(): StudioEngine {
  return new StudioEngine();
}
