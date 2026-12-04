import {invoke} from '@tauri-apps/api/core';
import {listen, type UnlistenFn} from '@tauri-apps/api/event';
import {open, save} from '@tauri-apps/plugin-dialog';
import {Buffer} from '../shims/buffer';
import {
  createStudioEngine,
  inspectCardFingerprintsFromBytes,
  prepareUnpackFromCardBytes,
  type RustChangedFilesBatch,
  type RustWorkspaceBundle,
} from '../engine/studioEngine';
import {
  StudioBridgeError,
  type AuthorKitStatus,
  type BatchCreateFilesResult,
  type CardFingerprintInspection,
  type CheckResult,
  type ContextPreviewParams,
  type ContextPreviewResult,
  type CreateProjectParams,
  type CreateProjectResult,
  type DeletePathResult,
  type FileContent,
  type FileTreeResult,
  type FormatWorldbookSummary,
  type FormatYamlResult,
  type HostCapabilities,
  type LocalRelationsResult,
  type MigrateWorldbookSummary,
  type PackCardOptions,
  type PackCardResult,
  type PickPathOptions,
  type RecentWorkspaceItem,
  type RenamePathResult,
  type RollbackAllResult,
  type RollbackFileResult,
  type SearchResult,
  type SessionDiffResult,
  type SnapshotMeta,
  type StudioBridge,
  type StudioTerminalBridge,
  type SyncAuthorKitParams,
  type SyncAuthorKitResult,
  type TerminalProfile,
  type TerminalSession,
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

interface TauriErrorPayload {
  message?: string;
  status?: number;
  code?: string;
}

interface RustOpenedWorkspaceMeta {
  mode: WorkspaceMode;
  path: string;
  projectRoot: string;
  worldbookPath: string;
  worldbookRelPrefix: string;
  projectName: string;
  readonly: boolean;
  readonlyReason?: string | null;
  hasFace: boolean;
  hasAppearance: boolean;
  hasSettings: boolean;
}

interface RustWriteFileResult {
  path: string;
  sha256: string;
}

interface RustRollbackFileResult {
  ok: boolean;
  snapshotId: string;
  path: string;
  action: 'deleted' | 'restored' | 'unchanged';
}

interface RustRollbackAllResult {
  ok: boolean;
  snapshotId: string;
  restored: string[];
  deleted: string[];
}

interface RustCardBytesResult {
  path: string;
  name: string;
  size: number;
  sha256: string;
  base64: string;
}

interface RustWritePackOutputResult {
  outputPath: string;
  bytes: number;
  sha256: string;
}

interface RustWriteUnpackedFilesResult {
  outputDir: string;
  writtenFiles: string[];
}

interface RustRenameManagedPathResult {
  from: string;
  to: string;
}

interface RustDeleteManagedPathResult {
  deletedPaths: string[];
}

interface PtyDataEventPayload {
  sessionId: string;
  data: string;
}

interface PtyExitEventPayload {
  sessionId: string;
  code: number;
}

function toBridgeError(err: unknown): StudioBridgeError {
  if (err instanceof StudioBridgeError) return err;
  if (err && typeof err === 'object') {
    const obj = err as TauriErrorPayload;
    if (typeof obj.message === 'string') {
      return new StudioBridgeError(
        obj.message,
        typeof obj.status === 'number' ? obj.status : 500,
        typeof obj.code === 'string' ? obj.code : undefined,
      );
    }
  }
  if (typeof err === 'string') {
    try {
      const parsed = JSON.parse(err) as TauriErrorPayload;
      if (parsed && typeof parsed.message === 'string') {
        return new StudioBridgeError(
          parsed.message,
          typeof parsed.status === 'number' ? parsed.status : 500,
          typeof parsed.code === 'string' ? parsed.code : undefined,
        );
      }
    } catch {
      // 普通文本错误
    }
    return new StudioBridgeError(err, 500);
  }
  if (err instanceof Error) {
    return new StudioBridgeError(err.message, 500);
  }
  return new StudioBridgeError('桌面宿主调用失败', 500);
}

async function invokeTyped<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw toBridgeError(err);
  }
}

function normalizeDialogResult(result: string | string[] | null): string | null {
  if (!result) return null;
  if (Array.isArray(result)) return result[0] ?? null;
  return result;
}

function isWindowsPath(path: string): boolean {
  return /^[a-z]:[\\/]|^[\\/]{2}[^\\/]/i.test(path);
}

function joinOutputPath(baseDir: string, relativePath: string): string {
  const windows = isWindowsPath(baseDir);
  const separator = windows ? '\\' : '/';
  const base = baseDir.replace(/[\\/]+$/, '');
  const rest = windows ? relativePath.replace(/\//g, '\\') : relativePath;
  return `${base}${separator}${rest}`;
}

function resolvePackOutputPath(baseDir: string, outputPath: string | undefined, fileName: string): string {
  const requested = outputPath?.trim();
  if (!requested) return joinOutputPath(baseDir, `dist/${fileName}`);
  if (isWindowsPath(baseDir)) {
    if (isWindowsPath(requested)) return requested;
    if (/^[a-z]:|^[\\/]/i.test(requested)) {
      throw new StudioBridgeError('请输入绝对路径或相对于项目的路径', 400, 'pack.invalid_output');
    }
  } else if (requested.startsWith('/')) {
    return requested;
  }
  return joinOutputPath(baseDir, requested);
}

export function createTauriStudioBridge(): StudioBridge {
  const engine = createStudioEngine();

  const fileChangeHandlers = new Set<(paths: string[]) => void>();
  let fileWatchListenPromise: Promise<UnlistenFn> | null = null;
  let workspaceChain: Promise<void> = Promise.resolve();
  let needsFullReload = false;

  const ptyDataHandlers = new Map<string, Set<(data: string) => void>>();
  const ptyExitHandlers = new Map<string, Set<(code: number) => void>>();
  const earlyDataBuffer = new Map<string, string[]>();
  const earlyExitBuffer = new Map<string, number>();
  const closedPtySessions = new Set<string>();
  const pendingWrites = new Map<string, Promise<void>>();
  const pendingResizes = new Map<string, Promise<void>>();
  let ptyListenersReady: Promise<void> | null = null;

  async function reloadDirectoryBundle(): Promise<void> {
    const bundle = await invokeTyped<RustWorkspaceBundle>('studio_read_workspace_bundle');
    engine.loadDirectoryBundle(bundle);
    needsFullReload = false;
  }

  async function hydrateFromOpenedMeta(meta: RustOpenedWorkspaceMeta): Promise<WorkspaceInfo> {
    if (meta.mode === 'card') {
      const cardBytes = await invokeTyped<RustCardBytesResult>('studio_read_card_bytes', {
        path: meta.path,
      });
      const bytes = Buffer.from(cardBytes.base64, 'base64');
      await engine.loadCardBytes(cardBytes.path, bytes);
    } else {
      await reloadDirectoryBundle();
    }
    const info = await engine.getWorkspace();
    if (!info) {
      throw new StudioBridgeError('工作区加载失败', 500, 'workspace.load_failed');
    }
    return info;
  }

  // 一次完成磁盘操作和内存同步，避免保存回声抢先应用或旧工作区读取覆盖新镜像。
  function queueWorkspaceOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = workspaceChain.then(operation);
    workspaceChain = result.then(() => undefined, () => undefined);
    return result;
  }

  function openWorkspacePath(path: string, mode?: WorkspaceMode): Promise<WorkspaceInfo> {
    return queueWorkspaceOperation(async () => {
      const meta = await invokeTyped<RustOpenedWorkspaceMeta>('studio_open_workspace', {
        path,
        mode: mode ?? null,
      });
      return hydrateFromOpenedMeta(meta);
    });
  }

  function scheduleRefreshOnWatch(paths: string[]): void {
    void queueWorkspaceOperation(async () => {
      if (engine.getMode() !== 'directory') return;
      let changedPaths: string[] = [];
      try {
        if (!needsFullReload && paths.length > 0 && paths.length <= 64) {
          const batch = await invokeTyped<RustChangedFilesBatch>('studio_read_changed_files', {paths});
          if (!batch.requiresFullReload) {
            const result = engine.applyChangedFiles(batch);
            if (!result.changed) return;
            changedPaths = result.changedPaths;
          } else {
            await reloadDirectoryBundle();
          }
        } else {
          await reloadDirectoryBundle();
        }
      } catch {
        await new Promise(resolve => setTimeout(resolve, 350));
        try {
          await reloadDirectoryBundle();
        } catch (error) {
          needsFullReload = true;
          engine.invalidateCaches();
          console.warn('工作区监听刷新失败', toBridgeError(error).code);
          return;
        }
      }
      for (const handler of fileChangeHandlers) handler(changedPaths);
    }).catch(error => console.warn('工作区监听通知失败', toBridgeError(error).code));
  }

  function ensureFileWatcherListener() {
    if (!fileWatchListenPromise) {
      fileWatchListenPromise = listen<string[]>('studio://files-changed', event => {
        const paths = Array.isArray(event.payload) ? event.payload : [];
        scheduleRefreshOnWatch(paths);
      });
    }
    return fileWatchListenPromise;
  }

  function forgetPtySession(sessionId: string) {
    earlyDataBuffer.delete(sessionId);
    earlyExitBuffer.delete(sessionId);
    ptyDataHandlers.delete(sessionId);
    ptyExitHandlers.delete(sessionId);
    pendingWrites.delete(sessionId);
    pendingResizes.delete(sessionId);
    closedPtySessions.add(sessionId);
    // 只记住近期关闭的会话，防止迟到事件重新创建缓冲。
    if (closedPtySessions.size > 256) {
      const oldest = closedPtySessions.values().next();
      if (!oldest.done) closedPtySessions.delete(oldest.value);
    }
  }

  function ensurePtyListeners(): Promise<void> {
    if (!ptyListenersReady) {
      ptyListenersReady = Promise.allSettled([
        listen<PtyDataEventPayload>('studio://pty-data', event => {
          const {sessionId, data} = event.payload;
          if (closedPtySessions.has(sessionId)) return;
          const set = ptyDataHandlers.get(sessionId);
          if (set && set.size > 0) {
            for (const fn of set) fn(data);
          } else {
            const buf = earlyDataBuffer.get(sessionId) ?? [];
            if (buf.length < 256) buf.push(data);
            earlyDataBuffer.set(sessionId, buf);
          }
        }),
        listen<PtyExitEventPayload>('studio://pty-exit', event => {
          const {sessionId, code} = event.payload;
          if (closedPtySessions.has(sessionId) || earlyExitBuffer.has(sessionId)) return;
          const set = ptyExitHandlers.get(sessionId);
          if (set && set.size > 0) {
            forgetPtySession(sessionId);
            for (const fn of set) fn(code);
          } else {
            earlyExitBuffer.set(sessionId, code);
          }
        }),
      ]).then(async results => {
        const failed = results.find(result => result.status === 'rejected');
        if (!failed) return;
        await Promise.allSettled(results.flatMap(result =>
          result.status === 'fulfilled' ? [result.value()] : [],
        ));
        throw failed.reason;
      }).catch(error => {
        ptyListenersReady = null;
        throw error;
      });
    }
    return ptyListenersReady;
  }

  function queuePtyRequest(
    pending: Map<string, Promise<void>>,
    sessionId: string,
    send: () => Promise<void>,
  ): Promise<void> {
    const previous = pending.get(sessionId) ?? Promise.resolve();
    const request = previous.catch(() => undefined).then(() => {
      if (!closedPtySessions.has(sessionId)) return send();
    });
    pending.set(sessionId, request);
    return request.finally(() => {
      if (pending.get(sessionId) === request) pending.delete(sessionId);
    });
  }

  const terminal: StudioTerminalBridge = {
    async spawn(options = {}): Promise<TerminalSession> {
      await ensurePtyListeners();
      return invokeTyped<TerminalSession>('pty_spawn', {
        options: {
          cols: options.cols ?? 80,
          rows: options.rows ?? 24,
          command: options.command ?? null,
          args: options.args ?? null,
          cwd: options.cwd ?? null,
          profileId: options.profileId ?? null,
        },
      });
    },

    write(sessionId: string, data: string): Promise<void> {
      return queuePtyRequest(pendingWrites, sessionId, () => invokeTyped<void>('pty_write', {sessionId, data}));
    },

    resize(sessionId: string, cols: number, rows: number): Promise<void> {
      return queuePtyRequest(pendingResizes, sessionId, () => invokeTyped<void>('pty_resize', {sessionId, cols, rows}));
    },

    async kill(sessionId: string): Promise<void> {
      forgetPtySession(sessionId);
      await invokeTyped<void>('pty_kill', {sessionId});
    },

    onData(sessionId: string, handler: (data: string) => void): () => void {
      if (closedPtySessions.has(sessionId)) return () => undefined;
      void ensurePtyListeners().catch(() => undefined);
      let set = ptyDataHandlers.get(sessionId);
      if (!set) {
        set = new Set();
        ptyDataHandlers.set(sessionId, set);
      }
      set.add(handler);
      const buffered = earlyDataBuffer.get(sessionId);
      if (buffered && buffered.length > 0) {
        earlyDataBuffer.delete(sessionId);
        for (const chunk of buffered) handler(chunk);
      }
      return () => {
        const current = ptyDataHandlers.get(sessionId);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) ptyDataHandlers.delete(sessionId);
      };
    },

    onExit(sessionId: string, handler: (code: number) => void): () => void {
      if (closedPtySessions.has(sessionId)) return () => undefined;
      void ensurePtyListeners().catch(() => undefined);
      let set = ptyExitHandlers.get(sessionId);
      if (!set) {
        set = new Set();
        ptyExitHandlers.set(sessionId, set);
      }
      set.add(handler);
      if (earlyExitBuffer.has(sessionId)) {
        const code = earlyExitBuffer.get(sessionId)!;
        forgetPtySession(sessionId);
        handler(code);
      }
      return () => {
        const current = ptyExitHandlers.get(sessionId);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) ptyExitHandlers.delete(sessionId);
      };
    },

    listProfiles(): Promise<TerminalProfile[]> {
      return invokeTyped<TerminalProfile[]>('pty_list_profiles');
    },

    saveProfiles(profiles: TerminalProfile[]): Promise<TerminalProfile[]> {
      return invokeTyped<TerminalProfile[]>('pty_save_profiles', {profiles});
    },
  };

  return {
    capabilities: () => invokeTyped<HostCapabilities>('studio_capabilities'),

    async getWorkspace(): Promise<WorkspaceInfo | null> {
      if (!engine.hasWorkspace()) {
        return queueWorkspaceOperation(async () => {
          if (engine.hasWorkspace()) return engine.getWorkspace();
          const meta = await invokeTyped<RustOpenedWorkspaceMeta | null>('studio_get_workspace');
          return meta ? hydrateFromOpenedMeta(meta) : null;
        });
      }
      return engine.getWorkspace();
    },

    async pickWorkspace(mode: WorkspaceMode): Promise<WorkspaceInfo | null> {
      const picked =
        mode === 'directory'
          ? await open({
              directory: true,
              multiple: false,
              title: '选择世界书或项目目录',
            })
          : await open({
              directory: false,
              multiple: false,
              title: '选择世界树成品卡（JSON / PNG）',
              filters: [{name: '世界树角色卡', extensions: ['json', 'png']}],
            });
      const target = normalizeDialogResult(picked);
      if (!target) return null;
      return openWorkspacePath(target, mode);
    },

    openWorkspacePath,

    listRecentWorkspaces(): Promise<RecentWorkspaceItem[]> {
      return invokeTyped<RecentWorkspaceItem[]>('studio_list_recent_workspaces');
    },

    async pickPath(options: PickPathOptions): Promise<string | null> {
      if (options.kind === 'open-directory') {
        const picked = await open({
          directory: true,
          multiple: false,
          defaultPath: options.defaultPath,
          title: '选择目录',
        });
        return normalizeDialogResult(picked);
      }
      if (options.kind === 'open-card') {
        const picked = await open({
          directory: false,
          multiple: false,
          defaultPath: options.defaultPath,
          title: '选择世界树成品卡（JSON / PNG）',
          filters: [{name: '世界树角色卡', extensions: ['json', 'png']}],
        });
        return normalizeDialogResult(picked);
      }
      if (options.kind === 'save-card-png') {
        const saved = await save({
          defaultPath: options.defaultPath,
          title: '选择角色卡 PNG 导出路径',
          filters: [{name: '世界树角色卡 PNG', extensions: ['png']}],
        });
        return saved ?? null;
      }
      const saved = await save({
        defaultPath: options.defaultPath,
        title: '选择角色卡导出路径',
        filters: [{name: '世界树角色卡 JSON', extensions: ['json']}],
      });
      return saved ?? null;
    },

    // 目录模式走 Rust 原生原子 I/O，成品卡只读模式走内置零 Node 内存引擎
    async readFile(relPath: string): Promise<FileContent> {
      if (engine.getMode() === 'card') {
        return engine.readFile(relPath);
      }
      return invokeTyped<FileContent>('studio_read_file', {relPath});
    },

    async writeFile(
      relPath: string,
      content: string,
      expectedSha256?: string,
    ): Promise<WriteFileResult> {
      return queueWorkspaceOperation(async () => {
        const written = await invokeTyped<RustWriteFileResult>('studio_write_file', {
          relPath,
          content,
          expectedSha256: expectedSha256 ?? null,
        });
        engine.applyFileUpdate(written.path, content, written.sha256);
        const check = await engine.runCheck();
        return {
          path: written.path,
          sha256: written.sha256,
          check,
        };
      });
    },

    createFile(relPath: string, content: string): Promise<WriteFileResult> {
      return queueWorkspaceOperation(async () => {
        const created = await invokeTyped<RustWriteFileResult>('studio_create_file', {
          relPath,
          content,
        });
        engine.applyFileUpdate(created.path, content, created.sha256);
        const check = await engine.runCheck();
        return {
          path: created.path,
          sha256: created.sha256,
          check,
        };
      });
    },

    createFiles(files: Array<{path: string; content: string}>): Promise<BatchCreateFilesResult> {
      return queueWorkspaceOperation(async () => {
        const written = await invokeTyped<string[]>('studio_create_files', {files});
        await reloadDirectoryBundle();
        const check = await engine.runCheck();
        return {written, check};
      });
    },

    renamePath(fromRelPath: string, toRelPath: string): Promise<RenamePathResult> {
      return queueWorkspaceOperation(async () => {
        const res = await invokeTyped<RustRenameManagedPathResult>('studio_rename_path', {
          fromRelPath,
          toRelPath,
        });
        await reloadDirectoryBundle();
        const check = await engine.runCheck();
        return {ok: true, from: res.from, to: res.to, check};
      });
    },

    deletePath(relPath: string): Promise<DeletePathResult> {
      return queueWorkspaceOperation(async () => {
        const res = await invokeTyped<RustDeleteManagedPathResult>('studio_delete_path', {
          relPath,
        });
        await reloadDirectoryBundle();
        const check = await engine.runCheck();
        return {ok: true, deletedPaths: res.deletedPaths, check};
      });
    },

    async searchFiles(query: string): Promise<SearchResult> {
      if (engine.getMode() === 'card') {
        return engine.searchFiles(query);
      }
      return invokeTyped<SearchResult>('studio_search_files', {query});
    },

    // 全部领域计算由零 Node 内嵌纯 JS 引擎执行
    listFiles: async (): Promise<FileTreeResult> => engine.listFiles(),

    formatYaml: (content: string, relPath?: string): Promise<FormatYamlResult> =>
      engine.formatYaml(content, relPath),

    runCheck: (): Promise<CheckResult> => engine.runCheck(),

    getViewSnapshot: (): Promise<ViewSnapshot> => engine.getViewSnapshot(),

    getLocalRelations: (eventId: string, depth = 2): Promise<LocalRelationsResult> =>
      engine.getLocalRelations(eventId, depth),

    runWhatIf: (params: WhatIfParams): Promise<WhatIfResult> => engine.runWhatIf(params),

    previewContext: (params: ContextPreviewParams): Promise<ContextPreviewResult> =>
      engine.previewContext({...params, raw: params.raw ?? true}),

    exportEventTreeMarkdown: (): Promise<{markdown: string}> => engine.exportEventTreeMarkdown(),

    inspectThemes: async (): Promise<ThemeInspectionResult> => engine.inspectThemes(),

    // 基于 esbuild-wasm 的零 Node 一键打包 + Rust 原子落盘（支持附带封面导出 .png）
    packCard(options: PackCardOptions = {}): Promise<PackCardResult> {
      return queueWorkspaceOperation(async () => {
        const packed = await engine.packCardInMemory(options);
        const diskRoot = engine.getDiskProjectRoot();
        if (!diskRoot) throw new StudioBridgeError('当前尚未打开目录工作区', 400, 'workspace.not_directory');
        let requestedOutput = options.outputPath?.trim() || undefined;
        if (packed.pngBytes && requestedOutput && /\.json$/i.test(requestedOutput)) {
          requestedOutput = requestedOutput.replace(/\.json$/i, '.png');
        }
        const targetOutput = resolvePackOutputPath(diskRoot, requestedOutput, packed.defaultFileName);
        const written = packed.pngBytes
          ? await invokeTyped<RustWritePackOutputResult>('studio_write_pack_output_bytes', {
              outputPath: targetOutput,
              base64Bytes: Buffer.from(packed.pngBytes).toString('base64'),
            })
          : await invokeTyped<RustWritePackOutputResult>('studio_write_pack_output', {
              outputPath: targetOutput,
              content: packed.cardJsonText,
            });
        return {
          ok: true,
          outputPath: written.outputPath,
          bytes: written.bytes,
          manifest: packed.manifest,
          scriptChars: packed.scriptChars,
          worldbookFiles: packed.worldbookFiles,
          programFiles: packed.programFiles,
        };
      });
    },

    // 静态读取旧成品卡（JSON / PNG）并提取程序指纹与兼容指纹列表
    async inspectCardFingerprints(cardPath?: string): Promise<CardFingerprintInspection | null> {
      let targetPath = cardPath?.trim() || null;
      if (!targetPath) {
        const picked = await open({
          directory: false,
          multiple: false,
          title: '选择旧成品卡以导入兼容指纹（JSON / PNG）',
          filters: [{name: '世界树角色卡', extensions: ['json', 'png']}],
        });
        targetPath = normalizeDialogResult(picked);
        if (!targetPath) return null;
      }
      const cardBytes = await invokeTyped<RustCardBytesResult>('studio_read_card_bytes', {
        path: targetPath,
      });
      const bytes = Buffer.from(cardBytes.base64, 'base64');
      return inspectCardFingerprintsFromBytes(
        new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        cardBytes.name,
      );
    },

    // 全库 YAML 格式化（预演 / 自动拍快照 + 安全写回）
    runFormatWorldbook(options: {
      write: boolean;
      createSnapshotFirst?: boolean;
    }): Promise<FormatWorldbookSummary> {
      return queueWorkspaceOperation(async () => {
        const {summary, mutations} = await engine.planFormatWorldbook({write: options.write});
        if (!options.write) {
          return summary;
        }
        let snapshotId: string | null = null;
        if (mutations.writes.length > 0) {
          if (options.createSnapshotFirst !== false) {
            const snap = await invokeTyped<SnapshotMeta>('studio_create_snapshot', {
              label: '全库格式化前',
            });
            snapshotId = snap.id;
          }
          await invokeTyped<void>('studio_apply_file_batch', {
            writes: mutations.writes,
            deletes: [],
          });
          await reloadDirectoryBundle();
        }
        const check = await engine.runCheck();
        return {
          ...summary,
          snapshotId,
          check,
        };
      });
    },

    // 两层角色档案迁移（预演 / 自动拍快照 + 安全写回）
    runMigrateWorldbook(options: {
      write: boolean;
      multiOnly?: boolean;
      createSnapshotFirst?: boolean;
    }): Promise<MigrateWorldbookSummary> {
      return queueWorkspaceOperation(async () => {
        const {summary, mutations} = await engine.planMigrateWorldbook({
          write: options.write,
          multiOnly: options.multiOnly,
        });
        if (!options.write) {
          return summary;
        }
        let snapshotId: string | null = null;
        if (mutations.writes.length > 0 || mutations.deletes.length > 0) {
          if (options.createSnapshotFirst !== false) {
            const snap = await invokeTyped<SnapshotMeta>('studio_create_snapshot', {
              label: '角色档案迁移前',
            });
            snapshotId = snap.id;
          }
          await invokeTyped<void>('studio_apply_file_batch', {
            writes: mutations.writes,
            deletes: mutations.deletes,
          });
          await reloadDirectoryBundle();
        }
        const check = await engine.runCheck();
        return {
          ...summary,
          snapshotId,
          check,
        };
      });
    },

    // Rust 安全读取成品卡字节 -> 纯静态 JS 校验解包 -> Rust 原子落盘
    async unpackCard(params: UnpackCardParams): Promise<UnpackCardResult> {
      if (!params?.cardPath?.trim()) {
        throw new StudioBridgeError('请提供成品卡文件路径', 400, 'unpack.missing_card');
      }
      if (!params?.outputDir?.trim()) {
        throw new StudioBridgeError('请提供解包输出目录', 400, 'unpack.missing_output');
      }
      return queueWorkspaceOperation(async () => {
        const cardBytes = await invokeTyped<RustCardBytesResult>('studio_read_card_bytes', {
          path: params.cardPath.trim(),
        });
        const bytes = Buffer.from(cardBytes.base64, 'base64');
        const prepared = await prepareUnpackFromCardBytes(bytes, cardBytes.path);
        const written = await invokeTyped<RustWriteUnpackedFilesResult>(
          'studio_write_unpacked_files',
          {
            cardPath: cardBytes.path,
            outputDir: params.outputDir.trim(),
            files: prepared.files,
            force: params.force === true,
          },
        );
        return {
          ok: true,
          outputDir: written.outputDir,
          format: prepared.format,
          cardInfo: prepared.cardInfo,
          worldbookFiles: prepared.worldbookFiles,
          hasSettings: prepared.hasSettings,
          themeCount: prepared.themeCount,
          hasCover: prepared.hasCover,
          worldbookHash: prepared.worldbookHash,
          writtenFiles: written.writtenFiles,
        };
      });
    },

    // 原生新建项目脚手架（100% 对齐 cli/init.mjs）
    createProject(params: CreateProjectParams): Promise<CreateProjectResult> {
      return invokeTyped<CreateProjectResult>('studio_create_project', {req: params});
    },

    // 查询官方 Skill 与作者指南同步状态（含构建期内置版本元数据）
    getAuthorKitStatus(): Promise<AuthorKitStatus> {
      return invokeTyped<AuthorKitStatus>('studio_get_author_kit_status');
    },

    // 在线拉取（Rust 纯 rustls）或离线内置快照写入，并刷新当前目录内存镜像（含只读 世界树文档/）
    async syncAuthorKit(params: SyncAuthorKitParams): Promise<SyncAuthorKitResult> {
      return queueWorkspaceOperation(async () => {
        const result = await invokeTyped<SyncAuthorKitResult>('studio_sync_author_kit', {
          req: params,
        });
        if (engine.getMode() === 'directory') {
          await reloadDirectoryBundle();
        }
        return result;
      });
    },

    // 外部目录全库快照与 reflink/clonefile 安全回滚（回滚后刷新内存镜像并重跑检查）
    createSnapshot: (label?: string) =>
      invokeTyped<SnapshotMeta>('studio_create_snapshot', {label: label ?? null}),

    listSnapshots: () => invokeTyped<SnapshotMeta[]>('studio_list_snapshots'),

    getSessionDiff: (snapshotId?: string) =>
      invokeTyped<SessionDiffResult>('studio_get_session_diff', {snapshotId: snapshotId ?? null}),

    async rollbackFile(snapshotId: string, relPath: string): Promise<RollbackFileResult> {
      return queueWorkspaceOperation(async () => {
        const outcome = await invokeTyped<RustRollbackFileResult>('studio_rollback_file', {
          snapshotId,
          relPath,
        });
        await reloadDirectoryBundle();
        const check = await engine.runCheck();
        return {
          ...outcome,
          check,
        };
      });
    },

    async rollbackAll(snapshotId: string): Promise<RollbackAllResult> {
      return queueWorkspaceOperation(async () => {
        const outcome = await invokeTyped<RustRollbackAllResult>('studio_rollback_all', {
          snapshotId,
        });
        await reloadDirectoryBundle();
        const check = await engine.runCheck();
        return {
          ...outcome,
          check,
        };
      });
    },

    // 原生文件监听事件订阅（触发前自动增量同步内存引擎）
    onFilesChanged(handler: (paths: string[]) => void): () => void {
      fileChangeHandlers.add(handler);
      void ensureFileWatcherListener();
      return () => {
        fileChangeHandlers.delete(handler);
      };
    },

    terminal,
  };
}
