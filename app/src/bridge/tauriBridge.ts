import {invoke} from '@tauri-apps/api/core';
import {listen, type UnlistenFn} from '@tauri-apps/api/event';
import {open, save} from '@tauri-apps/plugin-dialog';
import {
  StudioBridgeError,
  type CheckResult,
  type ContextPreviewParams,
  type ContextPreviewResult,
  type FileContent,
  type FileTreeResult,
  type FormatYamlResult,
  type HostCapabilities,
  type LocalRelationsResult,
  type PackCardOptions,
  type PackCardResult,
  type PickPathOptions,
  type RecentWorkspaceItem,
  type RollbackAllResult,
  type RollbackFileResult,
  type SearchResult,
  type SessionDiffResult,
  type SnapshotMeta,
  type StudioBridge,
  type StudioTerminalBridge,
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

async function engineCall<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invokeTyped<T>('engine_call', {method, params});
}

function normalizeDialogResult(result: string | string[] | null): string | null {
  if (!result) return null;
  if (Array.isArray(result)) return result[0] ?? null;
  return result;
}

export function createTauriStudioBridge(): StudioBridge {
  const fileChangeHandlers = new Set<(paths: string[]) => void>();
  let fileWatchListenPromise: Promise<UnlistenFn> | null = null;

  const ptyDataHandlers = new Map<string, Set<(data: string) => void>>();
  const ptyExitHandlers = new Map<string, Set<(code: number) => void>>();
  const earlyDataBuffer = new Map<string, string[]>();
  const earlyExitBuffer = new Map<string, number>();
  let ptyListenersReady: Promise<void> | null = null;

  function ensureFileWatcherListener() {
    if (!fileWatchListenPromise) {
      fileWatchListenPromise = listen<string[]>('studio://files-changed', event => {
        const paths = Array.isArray(event.payload) ? event.payload : [];
        for (const handler of fileChangeHandlers) {
          handler(paths);
        }
      });
    }
    return fileWatchListenPromise;
  }

  function ensurePtyListeners(): Promise<void> {
    if (!ptyListenersReady) {
      ptyListenersReady = Promise.all([
        listen<PtyDataEventPayload>('studio://pty-data', event => {
          const {sessionId, data} = event.payload;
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
          const set = ptyExitHandlers.get(sessionId);
          if (set && set.size > 0) {
            for (const fn of set) fn(code);
          } else {
            earlyExitBuffer.set(sessionId, code);
          }
        }),
      ]).then(() => undefined);
    }
    return ptyListenersReady;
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

    async write(sessionId: string, data: string): Promise<void> {
      await invokeTyped<void>('pty_write', {sessionId, data});
    },

    async resize(sessionId: string, cols: number, rows: number): Promise<void> {
      await invokeTyped<void>('pty_resize', {sessionId, cols, rows});
    },

    async kill(sessionId: string): Promise<void> {
      earlyDataBuffer.delete(sessionId);
      earlyExitBuffer.delete(sessionId);
      await invokeTyped<void>('pty_kill', {sessionId});
    },

    onData(sessionId: string, handler: (data: string) => void): () => void {
      void ensurePtyListeners();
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
      void ensurePtyListeners();
      let set = ptyExitHandlers.get(sessionId);
      if (!set) {
        set = new Set();
        ptyExitHandlers.set(sessionId, set);
      }
      set.add(handler);
      if (earlyExitBuffer.has(sessionId)) {
        const code = earlyExitBuffer.get(sessionId)!;
        earlyExitBuffer.delete(sessionId);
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

    getWorkspace: () => invokeTyped<WorkspaceInfo | null>('studio_get_workspace'),

    async pickWorkspace(mode: WorkspaceMode): Promise<WorkspaceInfo | null> {
      const picked = mode === 'directory'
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
      return invokeTyped<WorkspaceInfo>('studio_open_workspace', {path: target, mode});
    },

    openWorkspacePath(path: string, mode?: WorkspaceMode): Promise<WorkspaceInfo> {
      return invokeTyped<WorkspaceInfo>('studio_open_workspace', {
        path,
        mode: mode ?? null,
      });
    },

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
      const saved = await save({
        defaultPath: options.defaultPath,
        title: '选择角色卡导出路径',
        filters: [{name: '世界树角色卡 JSON', extensions: ['json']}],
      });
      return saved ?? null;
    },

    // 原生文件读写与全文检索由 Rust 侧承担（成品卡只读模式由 Rust 透明转交域引擎内存 FS）
    readFile: (relPath: string) => invokeTyped<FileContent>('studio_read_file', {relPath}),

    writeFile: (relPath: string, content: string, expectedSha256?: string) =>
      invokeTyped<WriteFileResult>('studio_write_file', {
        relPath,
        content,
        expectedSha256: expectedSha256 ?? null,
      }),

    searchFiles: (query: string) => invokeTyped<SearchResult>('studio_search_files', {query}),

    // 领域计算由 Rust engine_call 转发至零端口 stdin/stdout NDJSON 域引擎工作进程
    listFiles: () => engineCall<FileTreeResult>('listFiles'),

    formatYaml: (content: string, relPath?: string) =>
      engineCall<FormatYamlResult>('formatYaml', {
        content,
        ...(relPath ? {path: relPath} : {}),
      }),

    runCheck: () => engineCall<CheckResult>('runCheck'),

    getViewSnapshot: () => engineCall<ViewSnapshot>('getViewSnapshot'),

    getLocalRelations: (eventId: string, depth = 2) =>
      engineCall<LocalRelationsResult>('getLocalRelations', {eventId, depth}),

    runWhatIf: (params: WhatIfParams) =>
      engineCall<WhatIfResult>('runWhatIf', {...params}),

    previewContext: (params: ContextPreviewParams) =>
      engineCall<ContextPreviewResult>('previewContext', {...params, raw: params.raw ?? true}),

    exportEventTreeMarkdown: () => engineCall<{markdown: string}>('exportEventTreeMarkdown'),

    inspectThemes: () => engineCall<ThemeInspectionResult>('inspectThemes'),

    packCard: (options: PackCardOptions = {}) =>
      engineCall<PackCardResult>('packCard', {...options}),

    unpackCard: (params: UnpackCardParams) =>
      engineCall<UnpackCardResult>('unpackCard', {...params}),

    // 外部目录全库快照与 reflink/clonefile 安全回滚由 Rust 原生实现
    createSnapshot: (label?: string) =>
      invokeTyped<SnapshotMeta>('studio_create_snapshot', {label: label ?? null}),

    listSnapshots: () => invokeTyped<SnapshotMeta[]>('studio_list_snapshots'),

    getSessionDiff: (snapshotId?: string) =>
      invokeTyped<SessionDiffResult>('studio_get_session_diff', {snapshotId: snapshotId ?? null}),

    rollbackFile: (snapshotId: string, relPath: string) =>
      invokeTyped<RollbackFileResult>('studio_rollback_file', {snapshotId, relPath}),

    rollbackAll: (snapshotId: string) =>
      invokeTyped<RollbackAllResult>('studio_rollback_all', {snapshotId}),

    // 原生文件监听事件订阅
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
