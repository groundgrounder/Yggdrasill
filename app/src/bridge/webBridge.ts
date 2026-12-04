// 纯静态网页体验版 StudioBridge：
// 零服务器、零 @tauri-apps/*、零 @xterm/*；
// 开箱自动载入内置《三国演义》可编辑沙盒，支持本地 .json/.png 成品卡纯内存解包编辑、
// 会话内全库内存快照/三类 Diff/单文件与整场回滚、按需懒加载 esbuild-wasm 浏览器离线打包下载，
// 以及 Chrome/Edge File System Access API 本地世界书目录直连。
import {gunzipSync} from 'fflate';
import {Buffer} from '../shims/buffer';
import {createHash} from '../shims/crypto';
import {
  createStudioEngine,
  inspectCardFingerprintsFromBytes,
  prepareUnpackFromCardBytes,
  type RustBundleFileEntry,
  type RustWorkspaceBundle,
} from '../engine/studioEngine';
import type {EsbuildWasmInitConfig} from '../engine/wasmPack';
import {
  StudioBridgeError,
  type BatchCreateFilesResult,
  type CardFingerprintInspection,
  type CardInfo,
  type CheckResult,
  type ContextPreviewParams,
  type ContextPreviewResult,
  type DeletePathResult,
  type DiffHunk,
  type DiffLine,
  type FileContent,
  type FileDiffChange,
  type FileTreeResult,
  type FormatWorldbookSummary,
  type FormatYamlResult,
  type HostCapabilities,
  type LoadedCardCoverInfo,
  type LocalRelationsResult,
  type MigrateWorldbookSummary,
  type PackCardOptions,
  type PackCardResult,
  type RenamePathResult,
  type RollbackAllResult,
  type RollbackFileResult,
  type SearchResult,
  type SessionDiffResult,
  type SnapshotMeta,
  type StudioBridge,
  type ThemeInspectionResult,
  type UnpackCardParams,
  type UnpackCardResult,
  type ViewSnapshot,
  type WhatIfParams,
  type WhatIfResult,
  type WorkspaceInfo,
  type WorkspaceMode,
  type WriteFileResult,
} from '../../../studio-ui/src/bridge/types';

export const DESKTOP_DOWNLOAD_URL = 'https://github.com/groundgrounder/Yggdrasill/releases';

const MAX_WRITE_BYTES = 2 * 1024 * 1024;
const MAX_DIFF_CELLS = 1_500_000;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SKIPPED_DIR_NAMES = new Set(['.git', 'node_modules', '作者资料']);

interface StoredFile {
  content: string;
  sha256: string;
}

interface InMemorySnapshot {
  id: string;
  label: string;
  createdAt: string;
  files: Map<string, StoredFile>;
}

export interface WebFileWritable {
  write(data: string | Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface WebFileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<{text(): Promise<string>}>;
  createWritable(): Promise<WebFileWritable>;
}

export interface WebDirectoryHandle {
  kind: 'directory';
  name: string;
  entries(): AsyncIterableIterator<[string, WebDirectoryHandle | WebFileHandle]>;
  getDirectoryHandle(name: string, options?: {create?: boolean}): Promise<WebDirectoryHandle>;
  getFileHandle(name: string, options?: {create?: boolean}): Promise<WebFileHandle>;
  removeEntry(name: string, options?: {recursive?: boolean}): Promise<void>;
}

export interface WebStudioBridgeOptions {
  loadDemoGzip?: () => Promise<Uint8Array>;
  pickCardFile?: () => Promise<{name: string; bytes: Uint8Array} | null>;
  pickDirectoryHandle?: () => Promise<WebDirectoryHandle | null>;
  triggerDownload?: (fileName: string, content: string) => void;
  triggerBinaryDownload?: (fileName: string, bytes: Uint8Array, mimeType?: string) => void;
  wasmInitConfig?: EsbuildWasmInitConfig;
}

export interface WebStudioBridge extends StudioBridge {
  resetDemoWorkspace(): Promise<WorkspaceInfo>;
  openCardFileDirect(): Promise<WorkspaceInfo | null>;
  openCardBytes(bytes: Uint8Array, fileName: string): Promise<WorkspaceInfo>;
  createFile(relPath: string, content: string): Promise<WriteFileResult>;
  createFiles(files: Array<{path: string; content: string}>): Promise<BatchCreateFilesResult>;
  renamePath(fromRelPath: string, toRelPath: string): Promise<RenamePathResult>;
  deletePath(relPath: string): Promise<DeletePathResult>;
  deleteFile(relPath: string): Promise<CheckResult>;
  inspectCardFingerprints(cardPath?: string): Promise<CardFingerprintInspection | null>;
  getLoadedCardCover(): Promise<LoadedCardCoverInfo | null>;
  runFormatWorldbook(options: {write: boolean; createSnapshotFirst?: boolean}): Promise<FormatWorldbookSummary>;
  runMigrateWorldbook(options: {write: boolean; multiOnly?: boolean; createSnapshotFirst?: boolean}): Promise<MigrateWorldbookSummary>;
}

function codepointCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256Text(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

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

function isProtectedManagedPath(relPath: string): boolean {
  const trimmed = relPath.trim().replace(/\/+$/, '');
  if (PROTECTED_MANAGED_ROOTS.has(trimmed)) return true;
  if (trimmed.startsWith('世界树文档/') || trimmed.startsWith('作者资料/')) return true;
  return trimmed.split('/').some(seg => seg === '.git' || seg === 'node_modules' || seg === '作者资料');
}

function normalizeManagedPath(rawPath: string): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new StudioBridgeError('文件路径不能为空', 400, 'path.empty');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new StudioBridgeError(`非法文件路径：${rawPath}`, 400, 'path.invalid');
  }
  const trimmed = rawPath.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    throw new StudioBridgeError(`禁止使用绝对路径：${rawPath}`, 400, 'path.absolute');
  }
  for (const seg of trimmed.split('/')) {
    if (!seg || seg === '.' || seg === '..' || seg.startsWith('.') || DANGEROUS_KEYS.has(seg)) {
      throw new StudioBridgeError(`路径包含非法段：${rawPath}`, 400, 'path.traversal');
    }
  }
  if (trimmed === '世界树文档' || trimmed.startsWith('世界树文档/')) {
    throw new StudioBridgeError('只读参考文档不支持直接修改', 403, 'studio.readonly_doc');
  }
  if (trimmed === '作者资料' || trimmed.startsWith('作者资料/') || trimmed.includes('/作者资料/')) {
    throw new StudioBridgeError('网页版禁止读写私有作者资料路径', 403, 'path.forbidden');
  }
  if (trimmed === '世界书' || trimmed === '外观') {
    throw new StudioBridgeError(`禁止修改或删除受保护目录：${trimmed}`, 403, 'path.protected');
  }
  if (
    trimmed === '卡面.yaml' ||
    trimmed === 'yggdrasill.yaml' ||
    trimmed.startsWith('外观/') ||
    trimmed.startsWith('世界书/')
  ) {
    return trimmed;
  }
  return `世界书/${trimmed}`;
}

function normalizeManagedOpPath(rawPath: string): string {
  const canonical = normalizeManagedPath(rawPath);
  if (isProtectedManagedPath(canonical)) {
    throw new StudioBridgeError(`禁止修改或删除受保护目录/路径：${canonical}`, 403, 'path.protected');
  }
  return canonical;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/**
 * 纯内存行级 Diff（LCS 回溯，超大文件自动降级为紧凑整块对比以防阻塞主线程）。
 */
function computeLineDiffRows(beforeText: string, afterText: string): Array<{type: ' ' | '+' | '-'; text: string}> {
  const a = splitLines(beforeText);
  const b = splitLines(afterText);
  if (a.length === 0) return b.map(text => ({type: '+', text}));
  if (b.length === 0) return a.map(text => ({type: '-', text}));

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }

  const rows: Array<{type: ' ' | '+' | '-'; text: string}> = [];
  for (let i = 0; i < start; i += 1) rows.push({type: ' ', text: a[i]});

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const m = midA.length;
  const n = midB.length;

  if (m === 0) {
    for (const line of midB) rows.push({type: '+', text: line});
  } else if (n === 0) {
    for (const line of midA) rows.push({type: '-', text: line});
  } else if (m * n <= MAX_DIFF_CELLS) {
    const stride = n + 1;
    const dp = new Uint32Array((m + 1) * stride);
    for (let i = m - 1; i >= 0; i -= 1) {
      const rowOffset = i * stride;
      const nextOffset = (i + 1) * stride;
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[rowOffset + j] = dp[nextOffset + j + 1] + 1;
        } else {
          const down = dp[nextOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        rows.push({type: ' ', text: midA[i]});
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        rows.push({type: '-', text: midA[i]});
        i += 1;
      } else {
        rows.push({type: '+', text: midB[j]});
        j += 1;
      }
    }
    while (i < m) {
      rows.push({type: '-', text: midA[i]});
      i += 1;
    }
    while (j < n) {
      rows.push({type: '+', text: midB[j]});
      j += 1;
    }
  } else {
    for (const line of midA) rows.push({type: '-', text: line});
    for (const line of midB) rows.push({type: '+', text: line});
  }

  for (let i = endA + 1; i < a.length; i += 1) rows.push({type: ' ', text: a[i]});
  return rows;
}

export function buildDiffHunks(beforeText: string, afterText: string, contextLines = 3): DiffHunk[] {
  if (beforeText === afterText) return [];
  const rawRows = computeLineDiffRows(beforeText, afterText);
  let oldNum = 1;
  let newNum = 1;
  const annotated: DiffLine[] = rawRows.map(row => {
    if (row.type === ' ') {
      const item: DiffLine = {type: ' ', text: row.text, oldLine: oldNum, newLine: newNum};
      oldNum += 1;
      newNum += 1;
      return item;
    }
    if (row.type === '-') {
      const item: DiffLine = {type: '-', text: row.text, oldLine: oldNum, newLine: null};
      oldNum += 1;
      return item;
    }
    const item: DiffLine = {type: '+', text: row.text, oldLine: null, newLine: newNum};
    newNum += 1;
    return item;
  });

  const changedIndices: number[] = [];
  for (let i = 0; i < annotated.length; i += 1) {
    if (annotated[i].type !== ' ') changedIndices.push(i);
  }
  if (changedIndices.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(annotated.length - 1, idx + contextLines);
    if (ranges.length === 0 || start > ranges[ranges.length - 1][1] + 1) {
      ranges.push([start, end]);
    } else {
      ranges[ranges.length - 1][1] = end;
    }
  }

  return ranges.map(([start, end]) => {
    const slice = annotated.slice(start, end + 1);
    const firstOld = slice.find(line => line.oldLine !== null)?.oldLine ?? 1;
    const firstNew = slice.find(line => line.newLine !== null)?.newLine ?? 1;
    const oldLines = slice.filter(line => line.type !== '+').length;
    const newLines = slice.filter(line => line.type !== '-').length;
    return {
      oldStart: oldLines > 0 ? firstOld : Math.max(0, firstOld - 1),
      oldLines,
      newStart: newLines > 0 ? firstNew : Math.max(0, firstNew - 1),
      newLines,
      lines: slice,
    };
  });
}

async function defaultLoadDemoGzip(): Promise<Uint8Array> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    throw new StudioBridgeError('当前环境不支持加载内置示例资源', 500, 'web.no_fetch');
  }
  const url = new URL('./demo-sanguo.json.gz', window.location.href).href;
  const response = await fetch(url);
  if (!response.ok) {
    throw new StudioBridgeError(
      `无法加载内置示例包（HTTP ${response.status}）`,
      response.status,
      'web.demo_fetch_failed',
    );
  }
  const buf = await response.arrayBuffer();
  return new Uint8Array(buf);
}

function defaultPickCardFile(): Promise<{name: string; bytes: Uint8Array} | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.png';
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      input.remove();
      window.removeEventListener('focus', onWindowFocus);
    };
    const finish = (value: {name: string; bytes: Uint8Array} | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 300);
    };

    input.addEventListener('cancel', () => finish(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      file
        .arrayBuffer()
        .then(ab => finish({name: file.name, bytes: new Uint8Array(ab)}))
        .catch(fail);
    });

    window.addEventListener('focus', onWindowFocus, {once: true});
    input.click();
  });
}

function defaultTriggerDownload(fileName: string, content: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blob = new Blob([content], {type: 'application/json;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function defaultTriggerBinaryDownload(
  fileName: string,
  bytes: Uint8Array,
  mimeType = 'image/png',
): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function readLocalDirectoryBundle(dirHandle: WebDirectoryHandle): Promise<{
  bundle: RustWorkspaceBundle;
  directWorldbook: boolean;
}> {
  const topEntries = new Map<string, WebDirectoryHandle | WebFileHandle>();
  for await (const [name, handle] of dirHandle.entries()) {
    if (!name || name.startsWith('.') || SKIPPED_DIR_NAMES.has(name)) continue;
    topEntries.set(name, handle);
  }

  const worldbookChild = topEntries.get('世界书');
  const hasWorldbookChild = worldbookChild?.kind === 'directory';
  const looksLikeWorldbook =
    dirHandle.name === '世界书' ||
    topEntries.get('设定')?.kind === 'directory' ||
    topEntries.get('历史')?.kind === 'directory' ||
    topEntries.get('角色')?.kind === 'directory';

  if (!hasWorldbookChild && !looksLikeWorldbook) {
    throw new StudioBridgeError(
      `所选目录「${dirHandle.name}」不包含「世界书/」子目录，也不是有效的世界书目录`,
      400,
      'web.invalid_directory',
    );
  }

  const directWorldbook = !hasWorldbookChild;
  const files: RustBundleFileEntry[] = [];
  const directories: string[] = ['世界书'];

  async function walkDir(
    handle: WebDirectoryHandle,
    relPrefix: string,
    recordDirs: boolean,
  ): Promise<void> {
    const items: Array<[string, WebDirectoryHandle | WebFileHandle]> = [];
    for await (const entry of handle.entries()) {
      items.push(entry);
    }
    items.sort((a, b) => codepointCompare(a[0], b[0]));
    for (const [name, child] of items) {
      if (!name || name.startsWith('.') || SKIPPED_DIR_NAMES.has(name)) continue;
      const rel = `${relPrefix}/${name}`;
      if (child.kind === 'directory') {
        if (recordDirs) directories.push(rel);
        await walkDir(child, rel, recordDirs);
      } else if (child.kind === 'file') {
        const file = await child.getFile();
        const content = await file.text();
        const bytes = Buffer.from(content, 'utf8');
        files.push({
          path: rel,
          content,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.byteLength,
        });
      }
    }
  }

  if (directWorldbook) {
    await walkDir(dirHandle, '世界书', true);
  } else {
    await walkDir(worldbookChild as WebDirectoryHandle, '世界书', true);
  }

  let hasAppearance = false;
  let hasFace = false;
  let hasSettings = false;

  if (!directWorldbook) {
    const appearanceChild = topEntries.get('外观');
    if (appearanceChild?.kind === 'directory') {
      hasAppearance = true;
      await walkDir(appearanceChild, '外观', false);
    }
    for (const topName of ['卡面.yaml', 'yggdrasill.yaml']) {
      const handle = topEntries.get(topName);
      if (handle?.kind === 'file') {
        const file = await handle.getFile();
        const content = await file.text();
        const bytes = Buffer.from(content, 'utf8');
        files.push({
          path: topName,
          content,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.byteLength,
        });
        if (topName === '卡面.yaml') hasFace = true;
        if (topName === 'yggdrasill.yaml') hasSettings = true;
      }
    }
  }

  files.sort((a, b) => codepointCompare(a.path, b.path));
  directories.sort(codepointCompare);

  const projectName = dirHandle.name || '本地世界书';
  return {
    directWorldbook,
    bundle: {
      projectRoot: projectName,
      worldbookPath: directWorldbook ? projectName : `${projectName}/世界书`,
      worldbookRelPrefix: '世界书',
      projectName,
      readonly: false,
      readonlyReason: null,
      hasFace,
      hasAppearance,
      hasSettings,
      directories,
      files,
    },
  };
}

function resolveHandleRelPath(canonicalPath: string, directWorldbook: boolean): string | null {
  if (!directWorldbook) return canonicalPath;
  if (!canonicalPath.startsWith('世界书/')) return null;
  return canonicalPath.slice('世界书/'.length);
}

async function writeToDirectoryHandle(
  rootHandle: WebDirectoryHandle,
  directWorldbook: boolean,
  canonicalPath: string,
  content: string,
): Promise<void> {
  const targetRel = resolveHandleRelPath(canonicalPath, directWorldbook);
  if (!targetRel) {
    throw new StudioBridgeError(
      `当前直连目录为「世界书/」子目录，无法写回项目根文件：${canonicalPath}`,
      403,
      'web.fs_outside_worldbook',
    );
  }
  const parts = targetRel.split('/');
  const fileName = parts.pop()!;
  let dir = rootHandle;
  for (const seg of parts) {
    dir = await dir.getDirectoryHandle(seg, {create: true});
  }
  const fileHandle = await dir.getFileHandle(fileName, {create: true});
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

async function removeFromDirectoryHandle(
  rootHandle: WebDirectoryHandle,
  directWorldbook: boolean,
  canonicalPath: string,
): Promise<void> {
  const targetRel = resolveHandleRelPath(canonicalPath, directWorldbook);
  if (!targetRel) return;
  const parts = targetRel.split('/');
  const fileName = parts.pop()!;
  let dir = rootHandle;
  for (const seg of parts) {
    try {
      dir = await dir.getDirectoryHandle(seg, {create: false});
    } catch {
      return;
    }
  }
  try {
    await dir.removeEntry(fileName);
  } catch {
    // 文件已不存在
  }
}

export function createWebStudioBridge(options: WebStudioBridgeOptions = {}): WebStudioBridge {
  const engine = createStudioEngine();
  const loadDemoGzip = options.loadDemoGzip ?? defaultLoadDemoGzip;
  const pickCardFile = options.pickCardFile ?? defaultPickCardFile;
  const triggerDownload = options.triggerDownload ?? defaultTriggerDownload;

  let cachedDemoBundle: RustWorkspaceBundle | null = null;
  let workspaceChain: Promise<void> = Promise.resolve();
  let currentFiles = new Map<string, StoredFile>();
  let snapshots: InMemorySnapshot[] = [];
  let snapshotSeq = 0;
  let activeCardInfo: CardInfo | null = null;
  let loadedCardCover: {name: string; bytes: Uint8Array} | null = null;
  let storageKind: 'sandbox' | 'local-directory' = 'sandbox';
  let localDirHandle: WebDirectoryHandle | null = null;
  let localDirectWorldbook = false;

  function queueOp<T>(operation: () => Promise<T>): Promise<T> {
    const result = workspaceChain.then(operation);
    workspaceChain = result.then(() => undefined, () => undefined);
    return result;
  }

  function cloneFilesMap(source: ReadonlyMap<string, StoredFile>): Map<string, StoredFile> {
    const copy = new Map<string, StoredFile>();
    for (const [k, v] of source.entries()) {
      copy.set(k, {content: v.content, sha256: v.sha256});
    }
    return copy;
  }

  function recordSnapshot(label?: string): SnapshotMeta {
    snapshotSeq += 1;
    const id = `mem-snap-${Date.now().toString(36)}-${snapshotSeq}`;
    const createdAt = new Date().toISOString();
    const effectiveLabel = label?.trim() || `会话快照 #${snapshotSeq}`;
    const snap: InMemorySnapshot = {
      id,
      label: effectiveLabel,
      createdAt,
      files: cloneFilesMap(currentFiles),
    };
    snapshots = [snap, ...snapshots];
    return {
      id: snap.id,
      label: snap.label,
      createdAt: snap.createdAt,
      fileCount: snap.files.size,
    };
  }

  function computeWorkspaceFlags() {
    let hasFace = false;
    let hasAppearance = false;
    let hasSettings = false;
    for (const path of currentFiles.keys()) {
      if (path === '卡面.yaml') hasFace = true;
      else if (path === 'yggdrasill.yaml') hasSettings = true;
      else if (path.startsWith('外观/')) hasAppearance = true;
    }
    return {hasFace, hasAppearance, hasSettings};
  }

  async function buildWorkspaceInfo(): Promise<WorkspaceInfo | null> {
    const info = await engine.getWorkspace();
    if (!info) return null;
    return {
      ...info,
      cardInfo: activeCardInfo,
      storageKind,
    };
  }

  function activateBundle(
    bundle: RustWorkspaceBundle,
    opts: {
      storageKind: 'sandbox' | 'local-directory';
      cardInfo: CardInfo | null;
      cardCover?: {name: string; bytes: Uint8Array} | null;
      dirHandle: WebDirectoryHandle | null;
      directWorldbook: boolean;
      initialSnapshotLabel: string;
    },
  ): void {
    engine.loadDirectoryBundle({
      ...bundle,
      files: bundle.files.map(entry => ({...entry})),
      directories: bundle.directories ? [...bundle.directories] : undefined,
    });
    currentFiles = new Map();
    for (const entry of bundle.files) {
      if (
        entry.path !== '卡面.yaml' &&
        entry.path !== 'yggdrasill.yaml' &&
        !entry.path.startsWith('世界书/') &&
        !entry.path.startsWith('外观/')
      ) {
        continue;
      }
      currentFiles.set(entry.path, {content: entry.content, sha256: entry.sha256});
    }
    storageKind = opts.storageKind;
    activeCardInfo = opts.cardInfo;
    loadedCardCover = opts.cardCover ?? null;
    localDirHandle = opts.dirHandle;
    localDirectWorldbook = opts.directWorldbook;
    snapshots = [];
    snapshotSeq = 0;
    recordSnapshot(opts.initialSnapshotLabel);
  }

  async function ensureDemoBundleLoaded(): Promise<RustWorkspaceBundle> {
    if (!cachedDemoBundle) {
      const gzBytes = await loadDemoGzip();
      const rawBytes = gunzipSync(gzBytes);
      const jsonText = Buffer.from(rawBytes).toString('utf8');
      const parsed = JSON.parse(jsonText) as RustWorkspaceBundle;
      if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) {
        throw new StudioBridgeError('内置示例包格式损坏', 500, 'web.demo_corrupt');
      }
      cachedDemoBundle = parsed;
    }
    return cachedDemoBundle;
  }

  async function ensureWorkspaceInitialized(): Promise<void> {
    if (engine.hasWorkspace()) return;
    const demo = await ensureDemoBundleLoaded();
    activateBundle(demo, {
      storageKind: 'sandbox',
      cardInfo: null,
      dirHandle: null,
      directWorldbook: false,
      initialSnapshotLabel: '初始快照（三国演义）',
    });
  }

  async function openCardBytesInternal(bytes: Uint8Array, fileName: string): Promise<WorkspaceInfo> {
    const prepared = await prepareUnpackFromCardBytes(bytes, fileName);
    const files: RustBundleFileEntry[] = [];
    for (const item of prepared.files) {
      if (item.base64) continue;
      const buf = Buffer.from(item.content, 'utf8');
      files.push({
        path: item.path,
        content: item.content,
        sha256: createHash('sha256').update(buf).digest('hex'),
        size: buf.byteLength,
      });
    }
    files.sort((a, b) => codepointCompare(a.path, b.path));

    const projectName = prepared.cardInfo.名称 || fileName.replace(/\.(?:json|png)$/i, '') || '成品卡';
    const bundle: RustWorkspaceBundle = {
      projectRoot: projectName,
      worldbookPath: `${projectName}/世界书`,
      worldbookRelPrefix: '世界书',
      projectName,
      readonly: false,
      readonlyReason: null,
      hasFace: files.some(f => f.path === '卡面.yaml'),
      hasAppearance: files.some(f => f.path.startsWith('外观/')),
      hasSettings: prepared.hasSettings || files.some(f => f.path === 'yggdrasill.yaml'),
      files,
    };

    let cardCover: {name: string; bytes: Uint8Array} | null = null;
    if (prepared.hasCover) {
      const coverEntry = prepared.files.find(item => item.path === '封面.png' && item.base64);
      if (coverEntry) {
        const decoded = Buffer.from(coverEntry.content, 'base64');
        cardCover = {
          name: fileName,
          bytes: new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength),
        };
      }
    }

    activateBundle(bundle, {
      storageKind: 'sandbox',
      cardInfo: prepared.cardInfo,
      cardCover,
      dirHandle: null,
      directWorldbook: false,
      initialSnapshotLabel: `初始快照（${projectName}）`,
    });

    const info = await buildWorkspaceInfo();
    if (!info) {
      throw new StudioBridgeError('成品卡工作区初始化失败', 500, 'workspace.load_failed');
    }
    return info;
  }

  async function openLocalDirectoryInternal(): Promise<WorkspaceInfo | null> {
    let dirHandle: WebDirectoryHandle | null = null;
    if (options.pickDirectoryHandle) {
      dirHandle = await options.pickDirectoryHandle();
    } else {
      const picker =
        typeof window !== 'undefined'
          ? (window as unknown as {showDirectoryPicker?: (opts?: {mode?: string}) => Promise<WebDirectoryHandle>})
              .showDirectoryPicker
          : undefined;
      if (typeof picker !== 'function') {
        throw new StudioBridgeError(
          '当前浏览器不支持本地目录直连，可使用 Chrome / Edge，或直接打开本地 .json/.png 成品卡体验，或下载 Yggdrasill Studio 桌面版',
          400,
          'web.fs_access_unsupported',
        );
      }
      try {
        dirHandle = await picker({mode: 'readwrite'});
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        if (err instanceof TypeError) {
          try {
            dirHandle = await picker();
          } catch (innerErr: unknown) {
            if (innerErr instanceof DOMException && innerErr.name === 'AbortError') {
              return null;
            }
            throw innerErr;
          }
        } else {
          throw err;
        }
      }
    }

    if (!dirHandle) return null;

    const {bundle, directWorldbook} = await readLocalDirectoryBundle(dirHandle);
    activateBundle(bundle, {
      storageKind: 'local-directory',
      cardInfo: null,
      dirHandle,
      directWorldbook,
      initialSnapshotLabel: `初始快照（${bundle.projectName}）`,
    });

    const info = await buildWorkspaceInfo();
    if (!info) {
      throw new StudioBridgeError('本地目录加载失败', 500, 'workspace.load_failed');
    }
    return info;
  }

  async function writeFileInternal(
    relPath: string,
    content: string,
    expectedSha256?: string,
  ): Promise<WriteFileResult> {
    await ensureWorkspaceInitialized();
    if (typeof content !== 'string') {
      throw new StudioBridgeError('文件内容须为字符串', 400, 'file.invalid_content');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new StudioBridgeError('文件内容超过 2 MiB 限制', 413, 'file.too_large');
    }
    const canonical = normalizeManagedPath(relPath);
    const existing = currentFiles.get(canonical);
    if (typeof expectedSha256 === 'string' && expectedSha256.length > 0) {
      if (!existing || existing.sha256 !== expectedSha256) {
        throw new StudioBridgeError('文件已变更，请先刷新或处理冲突后再保存', 409, 'file.conflict');
      }
    }

    if (localDirHandle) {
      await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, canonical, content);
    }

    const nextSha = sha256Text(content);
    currentFiles.set(canonical, {content, sha256: nextSha});
    engine.applyFileUpdate(canonical, content, nextSha);
    const check = await engine.runCheck();
    return {
      path: canonical,
      sha256: nextSha,
      check,
    };
  }

  async function deleteFileInternal(relPath: string): Promise<CheckResult> {
    await ensureWorkspaceInitialized();
    const canonical = normalizeManagedPath(relPath);
    if (localDirHandle) {
      await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, canonical);
    }
    currentFiles.delete(canonical);
    const flags = computeWorkspaceFlags();
    engine.applyChangedFiles({
      updated: [],
      removed: [canonical],
      ...flags,
      requiresFullReload: false,
    });
    return engine.runCheck();
  }

  const capabilities: HostCapabilities = {
    hostKind: 'web',
    canWrite: true,
    canWatch: false,
    canSnapshot: true,
    canTerminal: false,
    canPack: true,
    canUnpack: false,
    canPickDirectory: true,
    canCreateProject: false,
    canSyncAuthorKit: false,
    canResetDemo: true,
    desktopDownloadUrl: DESKTOP_DOWNLOAD_URL,
  };

  return {
    capabilities: async () => ({...capabilities}),

    getWorkspace(): Promise<WorkspaceInfo | null> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        return buildWorkspaceInfo();
      });
    },

    resetDemoWorkspace(): Promise<WorkspaceInfo> {
      return queueOp(async () => {
        const demo = await ensureDemoBundleLoaded();
        activateBundle(demo, {
          storageKind: 'sandbox',
          cardInfo: null,
          dirHandle: null,
          directWorldbook: false,
          initialSnapshotLabel: '重置内置示例（三国演义）',
        });
        const info = await buildWorkspaceInfo();
        if (!info) {
          throw new StudioBridgeError('重置内置示例失败', 500, 'web.reset_demo_failed');
        }
        return info;
      });
    },

    openCardFileDirect(): Promise<WorkspaceInfo | null> {
      return queueOp(async () => {
        const picked = await pickCardFile();
        if (!picked) return null;
        return openCardBytesInternal(picked.bytes, picked.name);
      });
    },

    openCardBytes(bytes: Uint8Array, fileName: string): Promise<WorkspaceInfo> {
      return queueOp(async () => openCardBytesInternal(bytes, fileName));
    },

    pickWorkspace(mode: WorkspaceMode): Promise<WorkspaceInfo | null> {
      if (mode === 'card') {
        return queueOp(async () => {
          const picked = await pickCardFile();
          if (!picked) return null;
          return openCardBytesInternal(picked.bytes, picked.name);
        });
      }
      return queueOp(async () => openLocalDirectoryInternal());
    },

    listFiles: async (): Promise<FileTreeResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.listFiles();
    },

    readFile: async (relPath: string): Promise<FileContent> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.readFile(relPath);
    },

    writeFile(relPath: string, content: string, expectedSha256?: string): Promise<WriteFileResult> {
      return queueOp(() => writeFileInternal(relPath, content, expectedSha256));
    },

    createFile(relPath: string, content: string): Promise<WriteFileResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const canonical = normalizeManagedOpPath(relPath);
        const prefix = `${canonical}/`;
        if (currentFiles.has(canonical) || [...currentFiles.keys()].some(p => p.startsWith(prefix))) {
          throw new StudioBridgeError(`目标路径已存在：${canonical}`, 409, 'file.exists');
        }
        return writeFileInternal(canonical, content);
      });
    },

    createFiles(files: Array<{path: string; content: string}>): Promise<BatchCreateFilesResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        if (!Array.isArray(files) || files.length === 0) {
          throw new StudioBridgeError('新建文件列表不能为空', 400, 'file.empty_batch');
        }
        const planned: Array<{canonical: string; content: string}> = [];
        const seen = new Set<string>();
        for (const item of files) {
          if (typeof item?.content !== 'string') {
            throw new StudioBridgeError('文件内容须为字符串', 400, 'file.invalid_content');
          }
          if (Buffer.byteLength(item.content, 'utf8') > MAX_WRITE_BYTES) {
            throw new StudioBridgeError(`文件内容超过 2 MiB 限制：${item.path}`, 413, 'file.too_large');
          }
          const canonical = normalizeManagedOpPath(item.path);
          if (seen.has(canonical)) {
            throw new StudioBridgeError(`批量新建包含重复路径：${canonical}`, 409, 'file.exists');
          }
          seen.add(canonical);
          const prefix = `${canonical}/`;
          if (currentFiles.has(canonical) || [...currentFiles.keys()].some(p => p.startsWith(prefix))) {
            throw new StudioBridgeError(`目标路径已存在：${canonical}`, 409, 'file.exists');
          }
          planned.push({canonical, content: item.content});
        }
        for (let i = 0; i < planned.length; i += 1) {
          const prefix = `${planned[i].canonical}/`;
          for (let j = 0; j < planned.length; j += 1) {
            if (i !== j && planned[j].canonical.startsWith(prefix)) {
              throw new StudioBridgeError(
                `路径冲突：${planned[i].canonical} 与 ${planned[j].canonical}`,
                409,
                'file.conflict',
              );
            }
          }
        }

        const updatedEntries: RustBundleFileEntry[] = [];
        const written: string[] = [];
        for (const {canonical, content} of planned) {
          if (localDirHandle) {
            await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, canonical, content);
          }
          const sha = sha256Text(content);
          currentFiles.set(canonical, {content, sha256: sha});
          updatedEntries.push({
            path: canonical,
            content,
            sha256: sha,
            size: Buffer.byteLength(content, 'utf8'),
          });
          written.push(canonical);
        }
        const flags = computeWorkspaceFlags();
        engine.applyChangedFiles({
          updated: updatedEntries,
          removed: [],
          ...flags,
          requiresFullReload: false,
        });
        const check = await engine.runCheck();
        return {written, check};
      });
    },

    renamePath(fromRelPath: string, toRelPath: string): Promise<RenamePathResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const fromCanon = normalizeManagedOpPath(fromRelPath);
        const toCanon = normalizeManagedOpPath(toRelPath);
        if (fromCanon === toCanon) {
          throw new StudioBridgeError('目标路径与原路径相同', 400, 'path.same');
        }
        if (toCanon.startsWith(`${fromCanon}/`)) {
          throw new StudioBridgeError('不能将目录移动到其自身子目录中', 400, 'path.into_self');
        }

        const fromPrefix = `${fromCanon}/`;
        const isFile = currentFiles.has(fromCanon);
        const matchingDirFiles = isFile
          ? []
          : [...currentFiles.keys()].filter(p => p.startsWith(fromPrefix)).sort(codepointCompare);
        if (!isFile && matchingDirFiles.length === 0) {
          throw new StudioBridgeError(`源路径不存在：${fromCanon}`, 404, 'file.not_found');
        }

        const toPrefix = `${toCanon}/`;
        if (currentFiles.has(toCanon) || [...currentFiles.keys()].some(p => p.startsWith(toPrefix))) {
          throw new StudioBridgeError(`目标路径已存在：${toCanon}`, 409, 'file.exists');
        }

        const moves: Array<{oldPath: string; newPath: string; stored: StoredFile}> = isFile
          ? [{oldPath: fromCanon, newPath: toCanon, stored: currentFiles.get(fromCanon)!}]
          : matchingDirFiles.map(oldPath => ({
              oldPath,
              newPath: `${toCanon}${oldPath.slice(fromCanon.length)}`,
              stored: currentFiles.get(oldPath)!,
            }));

        const updatedEntries: RustBundleFileEntry[] = [];
        const removedPaths: string[] = [];
        for (const move of moves) {
          if (localDirHandle) {
            await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, move.newPath, move.stored.content);
            await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, move.oldPath);
          }
          currentFiles.delete(move.oldPath);
          currentFiles.set(move.newPath, move.stored);
          removedPaths.push(move.oldPath);
          updatedEntries.push({
            path: move.newPath,
            content: move.stored.content,
            sha256: move.stored.sha256,
            size: Buffer.byteLength(move.stored.content, 'utf8'),
          });
        }
        const flags = computeWorkspaceFlags();
        engine.applyChangedFiles({
          updated: updatedEntries,
          removed: removedPaths,
          ...flags,
          requiresFullReload: false,
        });
        const check = await engine.runCheck();
        return {ok: true, from: fromCanon, to: toCanon, check};
      });
    },

    deletePath(relPath: string): Promise<DeletePathResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const canonical = normalizeManagedOpPath(relPath);
        const prefix = `${canonical}/`;
        const targets = currentFiles.has(canonical)
          ? [canonical]
          : [...currentFiles.keys()].filter(p => p.startsWith(prefix)).sort(codepointCompare);
        if (targets.length === 0) {
          throw new StudioBridgeError(`目标路径不存在：${canonical}`, 404, 'file.not_found');
        }
        for (const p of targets) {
          if (localDirHandle) {
            await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, p);
          }
          currentFiles.delete(p);
        }
        const flags = computeWorkspaceFlags();
        engine.applyChangedFiles({
          updated: [],
          removed: targets,
          ...flags,
          requiresFullReload: false,
        });
        const check = await engine.runCheck();
        return {ok: true, deletedPaths: targets, check};
      });
    },

    deleteFile(relPath: string): Promise<CheckResult> {
      return queueOp(() => deleteFileInternal(relPath));
    },

    formatYaml: async (content: string, relPath?: string): Promise<FormatYamlResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.formatYaml(content, relPath);
    },

    searchFiles: async (query: string): Promise<SearchResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.searchFiles(query);
    },

    runCheck: async (): Promise<CheckResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.runCheck();
    },

    getViewSnapshot: async (): Promise<ViewSnapshot> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.getViewSnapshot();
    },

    getLocalRelations: async (eventId: string, depth = 2): Promise<LocalRelationsResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.getLocalRelations(eventId, depth);
    },

    runWhatIf: async (params: WhatIfParams): Promise<WhatIfResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.runWhatIf(params);
    },

    previewContext: async (params: ContextPreviewParams): Promise<ContextPreviewResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.previewContext({...params, raw: params.raw ?? true});
    },

    exportEventTreeMarkdown: async (): Promise<{markdown: string}> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.exportEventTreeMarkdown();
    },

    inspectThemes: async (): Promise<ThemeInspectionResult> => {
      await queueOp(() => ensureWorkspaceInitialized());
      return engine.inspectThemes();
    },

    packCard(packOptions: PackCardOptions = {}): Promise<PackCardResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const {configureEsbuildWasm} = await import('../engine/wasmPack');
        if (options.wasmInitConfig) {
          configureEsbuildWasm(options.wasmInitConfig);
        } else if (typeof window !== 'undefined') {
          configureEsbuildWasm({
            wasmURL: new URL('./esbuild.wasm', window.location.href).href,
            worker: typeof Worker !== 'undefined',
          });
        }
        const effectiveOptions: PackCardOptions = {...packOptions};
        if (
          effectiveOptions.coverPngBytes === undefined &&
          !effectiveOptions.coverPngBase64 &&
          effectiveOptions.useLoadedCardCover &&
          loadedCardCover
        ) {
          effectiveOptions.coverPngBytes = loadedCardCover.bytes;
        }
        const packed = await engine.packCardInMemory(effectiveOptions);
        if (packed.pngBytes) {
          if (options.triggerBinaryDownload) {
            options.triggerBinaryDownload(packed.defaultFileName, packed.pngBytes, 'image/png');
          } else if (options.triggerDownload) {
            (options.triggerDownload as (fileName: string, content: string | Uint8Array, mimeType?: string) => void)(
              packed.defaultFileName,
              packed.pngBytes,
              'image/png',
            );
          } else {
            defaultTriggerBinaryDownload(packed.defaultFileName, packed.pngBytes, 'image/png');
          }
          return {
            ok: true,
            outputPath: packed.defaultFileName,
            bytes: packed.pngBytes.byteLength,
            manifest: packed.manifest,
            scriptChars: packed.scriptChars,
            worldbookFiles: packed.worldbookFiles,
            programFiles: packed.programFiles,
          };
        }
        triggerDownload(packed.defaultFileName, packed.cardJsonText);
        const bytes = Buffer.byteLength(packed.cardJsonText, 'utf8');
        return {
          ok: true,
          outputPath: packed.defaultFileName,
          bytes,
          manifest: packed.manifest,
          scriptChars: packed.scriptChars,
          worldbookFiles: packed.worldbookFiles,
          programFiles: packed.programFiles,
        };
      });
    },

    async inspectCardFingerprints(_cardPath?: string): Promise<CardFingerprintInspection | null> {
      const picked = await pickCardFile();
      if (!picked) return null;
      return inspectCardFingerprintsFromBytes(picked.bytes, picked.name);
    },

    async getLoadedCardCover(): Promise<LoadedCardCoverInfo | null> {
      await queueOp(() => ensureWorkspaceInitialized());
      if (!loadedCardCover) return null;
      return {
        name: loadedCardCover.name,
        base64: Buffer.from(loadedCardCover.bytes).toString('base64'),
        bytes: loadedCardCover.bytes.byteLength,
      };
    },

    runFormatWorldbook(runOptions: {
      write: boolean;
      createSnapshotFirst?: boolean;
    }): Promise<FormatWorldbookSummary> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const {summary, mutations} = await engine.planFormatWorldbook({write: runOptions.write});
        if (!runOptions.write) {
          return summary;
        }
        let snapshotId: string | null = null;
        if (mutations.writes.length > 0) {
          if (runOptions.createSnapshotFirst !== false) {
            snapshotId = recordSnapshot('全库格式化前').id;
          }
          const updatedEntries: RustBundleFileEntry[] = [];
          for (const item of mutations.writes) {
            if (localDirHandle) {
              await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, item.path, item.content);
            }
            const sha = sha256Text(item.content);
            currentFiles.set(item.path, {content: item.content, sha256: sha});
            updatedEntries.push({
              path: item.path,
              content: item.content,
              sha256: sha,
              size: Buffer.byteLength(item.content, 'utf8'),
            });
          }
          const flags = computeWorkspaceFlags();
          engine.applyChangedFiles({
            updated: updatedEntries,
            removed: [],
            ...flags,
            requiresFullReload: false,
          });
        }
        const check = await engine.runCheck();
        return {
          ...summary,
          snapshotId,
          check,
        };
      });
    },

    runMigrateWorldbook(runOptions: {
      write: boolean;
      multiOnly?: boolean;
      createSnapshotFirst?: boolean;
    }): Promise<MigrateWorldbookSummary> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const {summary, mutations} = await engine.planMigrateWorldbook({
          write: runOptions.write,
          multiOnly: runOptions.multiOnly,
        });
        if (!runOptions.write) {
          return summary;
        }
        let snapshotId: string | null = null;
        if (mutations.writes.length > 0 || mutations.deletes.length > 0) {
          if (runOptions.createSnapshotFirst !== false) {
            snapshotId = recordSnapshot('角色档案迁移前').id;
          }
          const updatedEntries: RustBundleFileEntry[] = [];
          for (const item of mutations.writes) {
            if (localDirHandle) {
              await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, item.path, item.content);
            }
            const sha = sha256Text(item.content);
            currentFiles.set(item.path, {content: item.content, sha256: sha});
            updatedEntries.push({
              path: item.path,
              content: item.content,
              sha256: sha,
              size: Buffer.byteLength(item.content, 'utf8'),
            });
          }
          for (const delPath of mutations.deletes) {
            if (localDirHandle) {
              await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, delPath);
            }
            currentFiles.delete(delPath);
          }
          const flags = computeWorkspaceFlags();
          engine.applyChangedFiles({
            updated: updatedEntries,
            removed: mutations.deletes,
            ...flags,
            requiresFullReload: false,
          });
        }
        const check = await engine.runCheck();
        return {
          ...summary,
          snapshotId,
          check,
        };
      });
    },

    async unpackCard(_params: UnpackCardParams): Promise<UnpackCardResult> {
      throw new StudioBridgeError(
        '网页版请通过顶栏「打开 → 打开成品卡…」直接在浏览器内存解包体验',
        400,
        'web.unpack_not_supported',
      );
    },

    createSnapshot(label?: string): Promise<SnapshotMeta> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        return recordSnapshot(label);
      });
    },

    listSnapshots(): Promise<SnapshotMeta[]> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        return snapshots.map(s => ({
          id: s.id,
          label: s.label,
          createdAt: s.createdAt,
          fileCount: s.files.size,
        }));
      });
    },

    getSessionDiff(snapshotId?: string): Promise<SessionDiffResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const snap = snapshotId
          ? snapshots.find(s => s.id === snapshotId)
          : snapshots[0];
        if (!snap) {
          return {snapshotId: null, changes: []};
        }

        const allPaths = new Set<string>([...snap.files.keys(), ...currentFiles.keys()]);
        const sortedPaths = [...allPaths].sort(codepointCompare);
        const changes: FileDiffChange[] = [];

        for (const p of sortedPaths) {
          const before = snap.files.get(p);
          const after = currentFiles.get(p);
          if (!before && after) {
            changes.push({
              path: p,
              status: 'added',
              after: after.content,
              beforeSha256: null,
              afterSha256: after.sha256,
              hunks: buildDiffHunks('', after.content),
            });
          } else if (before && !after) {
            changes.push({
              path: p,
              status: 'deleted',
              before: before.content,
              beforeSha256: before.sha256,
              afterSha256: null,
              hunks: buildDiffHunks(before.content, ''),
            });
          } else if (before && after && before.sha256 !== after.sha256) {
            changes.push({
              path: p,
              status: 'modified',
              before: before.content,
              after: after.content,
              beforeSha256: before.sha256,
              afterSha256: after.sha256,
              hunks: buildDiffHunks(before.content, after.content),
            });
          }
        }

        return {
          snapshotId: snap.id,
          label: snap.label,
          createdAt: snap.createdAt,
          changes,
        };
      });
    },

    rollbackFile(snapshotId: string, relPath: string): Promise<RollbackFileResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const snap = snapshots.find(s => s.id === snapshotId);
        if (!snap) {
          throw new StudioBridgeError(`快照不存在：${snapshotId}`, 404, 'snapshot.not_found');
        }
        const canonical = normalizeManagedPath(relPath);
        const target = snap.files.get(canonical);
        const current = currentFiles.get(canonical);

        let action: 'deleted' | 'restored' | 'unchanged' = 'unchanged';
        if (target) {
          if (!current || current.sha256 !== target.sha256) {
            if (localDirHandle) {
              await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, canonical, target.content);
            }
            currentFiles.set(canonical, {content: target.content, sha256: target.sha256});
            engine.applyFileUpdate(canonical, target.content, target.sha256);
            action = 'restored';
          }
        } else if (current) {
          if (localDirHandle) {
            await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, canonical);
          }
          currentFiles.delete(canonical);
          const flags = computeWorkspaceFlags();
          engine.applyChangedFiles({
            updated: [],
            removed: [canonical],
            ...flags,
            requiresFullReload: false,
          });
          action = 'deleted';
        }

        const check = await engine.runCheck();
        return {
          ok: true,
          snapshotId: snap.id,
          path: canonical,
          action,
          check,
        };
      });
    },

    rollbackAll(snapshotId: string): Promise<RollbackAllResult> {
      return queueOp(async () => {
        await ensureWorkspaceInitialized();
        const snap = snapshots.find(s => s.id === snapshotId);
        if (!snap) {
          throw new StudioBridgeError(`快照不存在：${snapshotId}`, 404, 'snapshot.not_found');
        }

        const restored: string[] = [];
        const deleted: string[] = [];
        const updatedEntries: RustBundleFileEntry[] = [];

        const allPaths = [...new Set([...snap.files.keys(), ...currentFiles.keys()])].sort(codepointCompare);
        for (const p of allPaths) {
          const target = snap.files.get(p);
          const current = currentFiles.get(p);
          if (target) {
            if (!current || current.sha256 !== target.sha256) {
              if (localDirHandle) {
                await writeToDirectoryHandle(localDirHandle, localDirectWorldbook, p, target.content);
              }
              currentFiles.set(p, {content: target.content, sha256: target.sha256});
              updatedEntries.push({
                path: p,
                content: target.content,
                sha256: target.sha256,
                size: Buffer.byteLength(target.content, 'utf8'),
              });
              restored.push(p);
            }
          } else if (current) {
            if (localDirHandle) {
              await removeFromDirectoryHandle(localDirHandle, localDirectWorldbook, p);
            }
            currentFiles.delete(p);
            deleted.push(p);
          }
        }

        if (updatedEntries.length > 0 || deleted.length > 0) {
          const flags = computeWorkspaceFlags();
          engine.applyChangedFiles({
            updated: updatedEntries,
            removed: deleted,
            ...flags,
            requiresFullReload: false,
          });
        }

        const check = await engine.runCheck();
        return {
          ok: true,
          snapshotId: snap.id,
          restored,
          deleted,
          check,
        };
      });
    },
  };
}
