import type {FileTabItem, StudioTab} from '../types/studio';

export function isFileTabDirty(tab: StudioTab): boolean {
  return tab.kind === 'file' && tab.content !== tab.savedContent;
}

/**
 * 为打开的中区标签生成展示标题：
 * - 视图标签直接显示 `tab.title`；
 * - 文件标签无同名冲突时仅显示文件名；
 * - 存在同名文件时逐级向上补显有区分度的父目录段（如 `桃园结义/事件.txt`、`黄巾起义/事件.txt`），直至所有冲突标签均唯一。
 */
export function computeEditorTabDisplayLabels(
  tabs: ReadonlyArray<StudioTab>,
): Map<string, string> {
  const result = new Map<string, string>();
  const fileEntries: Array<{
    id: string;
    segments: string[];
    depth: number;
    label: string;
  }> = [];

  for (const tab of tabs) {
    if (tab.kind !== 'file') {
      result.set(tab.id, tab.title);
      continue;
    }
    const segments = tab.path.split(/[\\/]/).filter(Boolean);
    const base = segments.at(-1) ?? tab.title;
    fileEntries.push({
      id: tab.id,
      segments: segments.length > 0 ? segments : [base],
      depth: 1,
      label: base,
    });
  }

  let changed = true;
  while (changed) {
    changed = false;
    const byLabel = new Map<string, typeof fileEntries>();
    for (const entry of fileEntries) {
      const group = byLabel.get(entry.label) ?? [];
      group.push(entry);
      byLabel.set(entry.label, group);
    }

    for (const group of byLabel.values()) {
      if (group.length < 2) continue;
      for (const entry of group) {
        if (entry.depth < entry.segments.length) {
          entry.depth += 1;
          entry.label = entry.segments.slice(-entry.depth).join('/');
          changed = true;
        }
      }
    }
  }

  for (const entry of fileEntries) {
    result.set(entry.id, entry.label);
  }
  return result;
}

export type BatchCloseMode = 'others' | 'right' | 'all-saved';

export interface BatchCloseResult {
  nextTabs: StudioTab[];
  nextActiveTabId: string;
  closedFilePaths: string[];
  closedCount: number;
  skippedDirtyCount: number;
}

/**
 * 批量关闭中区标签纯函数：始终跳过未保存脏文件，防止误丢编辑内容。
 */
export function computeBatchCloseTabs(
  tabs: ReadonlyArray<StudioTab>,
  activeTabId: string,
  mode: BatchCloseMode,
  anchorTabId?: string,
): BatchCloseResult {
  const anchorIdx = anchorTabId ? tabs.findIndex(t => t.id === anchorTabId) : -1;
  if ((mode === 'others' || mode === 'right') && anchorIdx === -1) {
    return {
      nextTabs: [...tabs],
      nextActiveTabId: activeTabId,
      closedFilePaths: [],
      closedCount: 0,
      skippedDirtyCount: 0,
    };
  }

  const nextTabs: StudioTab[] = [];
  const closedFilePaths: string[] = [];
  let closedCount = 0;
  let skippedDirtyCount = 0;

  for (let i = 0; i < tabs.length; i += 1) {
    const tab = tabs[i];
    const shouldTarget =
      mode === 'all-saved'
        ? true
        : mode === 'others'
          ? tab.id !== anchorTabId
          : i > anchorIdx;

    if (!shouldTarget) {
      nextTabs.push(tab);
      continue;
    }

    if (isFileTabDirty(tab)) {
      skippedDirtyCount += 1;
      nextTabs.push(tab);
      continue;
    }

    closedCount += 1;
    if (tab.kind === 'file') {
      closedFilePaths.push((tab as FileTabItem).path);
    }
  }

  let nextActiveTabId = activeTabId;
  if (!nextTabs.some(t => t.id === activeTabId)) {
    if (anchorTabId && nextTabs.some(t => t.id === anchorTabId)) {
      nextActiveTabId = anchorTabId;
    } else {
      const oldActiveIdx = tabs.findIndex(t => t.id === activeTabId);
      const fallbackIdx =
        oldActiveIdx >= 0
          ? Math.max(0, Math.min(oldActiveIdx - 1, nextTabs.length - 1))
          : 0;
      nextActiveTabId = nextTabs[fallbackIdx]?.id ?? nextTabs[0]?.id ?? '';
    }
  }

  return {
    nextTabs,
    nextActiveTabId,
    closedFilePaths,
    closedCount,
    skippedDirtyCount,
  };
}
