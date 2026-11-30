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
  type WriteFileResult,
} from './types';

export interface HttpBridgeOptions {
  baseUrl?: string;
}

export function createHttpStudioBridge(options: HttpBridgeOptions = {}): StudioBridge {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  let tokenPromise: Promise<string> | null = null;

  async function parseResponse<T>(res: Response): Promise<T> {
    const text = await res.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const errObj = payload && typeof payload === 'object' ? (payload as {error?: string; code?: string}) : null;
      throw new StudioBridgeError(
        errObj?.error || `请求失败（HTTP ${res.status}）`,
        res.status,
        errObj?.code,
      );
    }
    return payload as T;
  }

  async function ensureToken(): Promise<string> {
    if (!tokenPromise) {
      tokenPromise = fetch(`${baseUrl}/api/bootstrap`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(res => parseResponse<{token: string}>(res))
        .then(data => data.token)
        .catch(err => {
          tokenPromise = null;
          throw err;
        });
    }
    return tokenPromise;
  }

  async function getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return parseResponse<T>(res);
  }

  async function postJson<T>(path: string, body: unknown = {}): Promise<T> {
    const token = await ensureToken();
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Studio-Token': token,
      },
      body: JSON.stringify(body),
    });
    return parseResponse<T>(res);
  }

  return {
    capabilities: () => getJson<HostCapabilities>('/api/capabilities'),
    getWorkspace: () => getJson<WorkspaceInfo>('/api/workspace'),
    listFiles: () => getJson<FileTreeResult>('/api/files'),
    readFile: (relPath: string) =>
      getJson<FileContent>(`/api/file?path=${encodeURIComponent(relPath)}`),
    writeFile: (relPath: string, content: string, expectedSha256?: string) =>
      postJson<WriteFileResult>('/api/file/write', {
        path: relPath,
        content,
        ...(expectedSha256 !== undefined ? {expectedSha256} : {}),
      }),
    formatYaml: (content: string, relPath?: string) =>
      postJson<FormatYamlResult>('/api/yaml/format', {
        content,
        ...(relPath ? {path: relPath} : {}),
      }),
    searchFiles: (query: string) =>
      getJson<SearchResult>(`/api/search?q=${encodeURIComponent(query)}`),

    runCheck: () => getJson<CheckResult>('/api/check'),
    getViewSnapshot: () => getJson<ViewSnapshot>('/api/view'),
    getLocalRelations: (eventId: string, depth = 2) =>
      getJson<LocalRelationsResult>(
        `/api/relations?eventId=${encodeURIComponent(eventId)}&depth=${encodeURIComponent(String(depth))}`,
      ),
    runWhatIf: (params: WhatIfParams) => postJson<WhatIfResult>('/api/what-if', params),
    previewContext: (params: ContextPreviewParams) =>
      postJson<ContextPreviewResult>('/api/context-preview', {...params, raw: params.raw ?? true}),
    exportEventTreeMarkdown: () => getJson<{markdown: string}>('/api/tree-markdown'),
    inspectThemes: () => getJson<ThemeInspectionResult>('/api/themes'),

    packCard: (packOptions: PackCardOptions = {}) =>
      postJson<PackCardResult>('/api/pack', packOptions),
    unpackCard: (params: UnpackCardParams) =>
      postJson<UnpackCardResult>('/api/unpack', params),

    createSnapshot: (label?: string) =>
      postJson<SnapshotMeta>('/api/snapshots', label ? {label} : {}),
    listSnapshots: () => getJson<SnapshotMeta[]>('/api/snapshots'),
    getSessionDiff: (snapshotId?: string) =>
      getJson<SessionDiffResult>(
        snapshotId ? `/api/snapshots/diff?id=${encodeURIComponent(snapshotId)}` : '/api/snapshots/diff',
      ),
    rollbackFile: (snapshotId: string, relPath: string) =>
      postJson<RollbackFileResult>('/api/snapshots/rollback-file', {
        snapshotId,
        path: relPath,
      }),
    rollbackAll: (snapshotId: string) =>
      postJson<RollbackAllResult>('/api/snapshots/rollback-all', {snapshotId}),
  };
}
