export const EDITOR_WORD_WRAP_STORAGE_KEY = 'ygg-studio:editor-word-wrap';

export interface EditorSessionEntry<TState = unknown> {
  state: TState;
  scrollTop: number;
  scrollLeft: number;
  lastJumpSeq?: number;
}

export function makeEditorSessionKey(workspaceKey: string, path: string): string {
  return `${workspaceKey}::${path}`;
}

/**
 * 编辑器会话缓存：按 workspaceKey + path 隔离缓存 CodeMirror EditorState 与滚动位置，
 * 支持切签保活、关闭释放、批量关闭释放与切换工作区清理。
 */
export class EditorSessionCache<TState = unknown> {
  private readonly entries = new Map<string, EditorSessionEntry<TState>>();

  get(workspaceKey: string, path: string): EditorSessionEntry<TState> | undefined {
    return this.entries.get(makeEditorSessionKey(workspaceKey, path));
  }

  has(workspaceKey: string, path: string): boolean {
    return this.entries.has(makeEditorSessionKey(workspaceKey, path));
  }

  set(workspaceKey: string, path: string, entry: EditorSessionEntry<TState>): void {
    this.entries.set(makeEditorSessionKey(workspaceKey, path), {
      state: entry.state,
      scrollTop: Number.isFinite(entry.scrollTop) ? Math.max(0, entry.scrollTop) : 0,
      scrollLeft: Number.isFinite(entry.scrollLeft) ? Math.max(0, entry.scrollLeft) : 0,
      ...(entry.lastJumpSeq !== undefined ? {lastJumpSeq: entry.lastJumpSeq} : {}),
    });
  }

  delete(workspaceKey: string, path: string): boolean {
    return this.entries.delete(makeEditorSessionKey(workspaceKey, path));
  }

  deletePaths(workspaceKey: string, paths: ReadonlyArray<string>): number {
    let removed = 0;
    for (const path of paths) {
      if (this.entries.delete(makeEditorSessionKey(workspaceKey, path))) {
        removed += 1;
      }
    }
    return removed;
  }

  clearWorkspace(workspaceKey: string): number {
    const prefix = `${workspaceKey}::`;
    let removed = 0;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clearAll(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export function readEditorWordWrap(
  storage?: Pick<Storage, 'getItem'> | null,
): boolean {
  if (!storage) return true;
  try {
    const raw = storage.getItem(EDITOR_WORD_WRAP_STORAGE_KEY);
    if (raw === null || raw === undefined) return true;
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off') return false;
    if (normalized === 'true' || normalized === '1' || normalized === 'on') return true;
    return true;
  } catch {
    return true;
  }
}

export function writeEditorWordWrap(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  enabled: boolean,
): void {
  if (!storage) return;
  try {
    storage.setItem(EDITOR_WORD_WRAP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // 受限存储环境忽略持久化失败
  }
}

/**
 * 在当前文件的诊断行号列表中按方向循环步进，返回目标行号（1-based）。
 */
export function resolveNextDiagnosticLine(
  issueLines: ReadonlyArray<number>,
  currentLine: number,
  direction: 'next' | 'prev',
): number | null {
  const uniqueLines = [...new Set(
    issueLines
      .map(line => (Number.isFinite(line) && line >= 1 ? Math.trunc(line) : 1)),
  )].sort((a, b) => a - b);

  if (uniqueLines.length === 0) return null;
  if (uniqueLines.length === 1) return uniqueLines[0];

  if (direction === 'next') {
    const after = uniqueLines.find(line => line > currentLine);
    return after ?? uniqueLines[0];
  }
  for (let i = uniqueLines.length - 1; i >= 0; i -= 1) {
    if (uniqueLines[i] < currentLine) return uniqueLines[i];
  }
  return uniqueLines[uniqueLines.length - 1];
}
