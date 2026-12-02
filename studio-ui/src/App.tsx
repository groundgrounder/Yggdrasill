import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import {
  AlertTriangle,
  Clock,
  FileArchive,
  FileText,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Trees,
  X,
} from 'lucide-react';
import {useStudioBridge} from './bridge/context';
import {
  StudioBridgeError,
  type CheckResult,
  type CreateProjectResult,
  type FileContent,
  type FileTreeResult,
  type HostCapabilities,
  type RecentWorkspaceItem,
  type SyncAuthorKitResult,
  type ViewSnapshot,
  type WorkspaceInfo,
  type WorkspaceMode,
} from './bridge/types';
import {
  BUILTIN_VIEWS,
  type BuiltinViewId,
  type FileTabItem,
  type LeftTabId,
  type RightTabId,
  type StudioTab,
  type ViewTabItem,
} from './types/studio';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ViewTabSlot} from './components/ViewTabSlot';
import {TopBar} from './components/TopBar';
import {LeftSidebar} from './components/LeftSidebar';
import {RightSidebar} from './components/RightSidebar';
import {YamlEditor} from './components/YamlEditor';
import {BottomTerminalPanel} from './components/BottomTerminalPanel';
import {OpenCardModal, PackModal} from './components/PackUnpackModals';
import {NewProjectModal} from './components/NewProjectModal';
import {AuthorKitModal} from './components/AuthorKitModal';
import {QuickOpenModal} from './components/QuickOpenModal';
import {WorldTreeView} from './components/views/WorldTreeView';
import {LocalRelationsView} from './components/views/LocalRelationsView';
import {RolesView} from './components/views/RolesView';
import {WhatIfView} from './components/views/WhatIfView';
import {ContextPreviewView} from './components/views/ContextPreviewView';
import {ThemePreviewView} from './components/views/ThemePreviewView';

import {
  clampLayoutSizes,
  DEFAULT_LAYOUT_SIZES,
  loadLayoutSizes,
  resizeLayoutPanel,
  restoredPanelSize,
  saveLayoutSizes,
  type LayoutPanel,
  type LayoutSizes,
} from './utils/layoutSizes';

export interface ExternalChangeState {
  content: string;
  sha256: string;
  readonly: boolean;
  deleted?: boolean;
}

export type ExternalReadResult =
  | {path: string; ok: true; data: FileContent}
  | {path: string; ok: false};

export function computeExternalChangeSync(
  currentTabs: ReadonlyArray<StudioTab>,
  results: ReadonlyArray<ExternalReadResult>,
): {
  cleanReloads: Map<string, FileContent>;
  dirtyUpdates: Record<string, ExternalChangeState>;
  clearedPaths: string[];
} {
  const resultByPath = new Map<string, ExternalReadResult>();
  for (const r of results) resultByPath.set(r.path, r);

  const cleanReloads = new Map<string, FileContent>();
  const dirtyUpdates: Record<string, ExternalChangeState> = {};
  const clearedPaths: string[] = [];

  for (const tab of currentTabs) {
    if (tab.kind !== 'file') continue;
    const entry = resultByPath.get(tab.path);
    if (!entry) continue;

    const isDirty = tab.content !== tab.savedContent;
    if (!entry.ok) {
      if (isDirty) {
        dirtyUpdates[tab.path] = {
          content: '',
          sha256: '',
          readonly: tab.readonly,
          deleted: true,
        };
      }
      continue;
    }

    if (entry.data.sha256 === tab.sha256) {
      clearedPaths.push(tab.path);
      continue;
    }

    if (isDirty) {
      dirtyUpdates[tab.path] = {
        content: entry.data.content,
        sha256: entry.data.sha256,
        readonly: entry.data.readonly,
      };
      continue;
    }

    clearedPaths.push(tab.path);
    cleanReloads.set(tab.path, entry.data);
  }

  return {cleanReloads, dirtyUpdates, clearedPaths};
}

export function applyKeepLocalToTabs(
  tabs: ReadonlyArray<StudioTab>,
  path: string,
  ext: ExternalChangeState | undefined,
): StudioTab[] {
  if (!ext) return [...tabs];
  const nextSha = ext.deleted ? '' : (ext.sha256 || null);
  if (nextSha === null) return [...tabs];
  return tabs.map(t =>
    t.kind === 'file' && t.path === path
      ? {...t, sha256: nextSha}
      : t,
  );
}

export function computeRollbackTabUpdate(
  currentTabs: ReadonlyArray<StudioTab>,
  activeTabId: string,
  refreshed: ReadonlyMap<string, {content: string; sha256: string; readonly: boolean} | null>,
): {
  nextTabs: StudioTab[];
  nextActiveTabId: string;
  touchedPaths: string[];
} {
  const touchedPaths = [...refreshed.keys()];
  const activeIdx = currentTabs.findIndex(t => t.id === activeTabId);
  const nextTabs = currentTabs
    .filter(t => t.kind !== 'file' || refreshed.get(t.path) !== null)
    .map(t => {
      if (t.kind !== 'file') return t;
      const info = refreshed.get(t.path);
      if (!info) return t;
      return {
        ...t,
        content: info.content,
        savedContent: info.content,
        sha256: info.sha256,
        readonly: info.readonly,
      };
    });

  let nextActiveTabId = activeTabId;
  if (activeTabId && !nextTabs.some(t => t.id === activeTabId)) {
    const fallbackIdx = activeIdx >= 0 ? Math.max(0, Math.min(activeIdx - 1, nextTabs.length - 1)) : 0;
    const fallback = nextTabs[fallbackIdx] ?? nextTabs[0];
    nextActiveTabId = fallback ? fallback.id : '';
  }

  return {nextTabs, nextActiveTabId, touchedPaths};
}

export function collectOpenViewTabs(
  currentTabs: ReadonlyArray<StudioTab>,
): Map<BuiltinViewId, ViewTabItem> {
  const map = new Map<BuiltinViewId, ViewTabItem>();
  for (const tab of currentTabs) {
    if (tab.kind === 'view') map.set(tab.viewId, tab);
  }
  return map;
}

function isConflictError(error: unknown): boolean {
  if (error instanceof StudioBridgeError) return error.status === 409;
  if (error && typeof error === 'object' && 'status' in error) {
    return (error as {status?: unknown}).status === 409;
  }
  return false;
}

interface UnsavedConfirmState {
  title: string;
  message: string;
  dirtyPaths: string[];
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
}

function initialTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem('ygg-studio-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // 忽略受限存储环境
  }
  return 'dark';
}

function viewportSize() {
  return {width: window.innerWidth, height: window.innerHeight};
}

const PANEL_LABELS = {left: '左侧栏', right: '右侧栏', bottom: '底部终端栏'};
const PANEL_PROPERTIES = {
  left: '--layout-left-width',
  right: '--layout-right-width',
  bottom: '--layout-bottom-height',
};

interface PanelDrag {
  panel: LayoutPanel;
  pointerId: number;
  origin: number;
  size: number;
  next: number;
  neighbor: Partial<LayoutSizes>;
  handle: HTMLElement;
}

function StudioAppContent() {
  const bridge = useStudioBridge();

  const [theme, setTheme] = useState<'dark' | 'light'>(initialTheme);
  const [capabilities, setCapabilities] = useState<HostCapabilities | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [recentWorkspaces, setRecentWorkspaces] = useState<RecentWorkspaceItem[]>([]);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [fileTree, setFileTree] = useState<FileTreeResult | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [viewSnapshot, setViewSnapshot] = useState<ViewSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [showBottom, setShowBottom] = useState(false);
  const [hasOpenedBottom, setHasOpenedBottom] = useState(false);
  const handleToggleBottom = useCallback(() => {
    if (capabilities?.canTerminal === false) return;
    setHasOpenedBottom(true);
    setShowBottom(visible => !visible);
  }, [capabilities?.canTerminal]);
  const [preferredSizes, setPreferredSizes] = useState(() => {
    try {
      return loadLayoutSizes(window.localStorage);
    } catch {
      return {...DEFAULT_LAYOUT_SIZES};
    }
  });
  const [viewport, setViewport] = useState(viewportSize);
  const [resizing, setResizing] = useState<LayoutPanel | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const drag = useRef<PanelDrag | null>(null);
  const layoutSizes = clampLayoutSizes(preferredSizes, viewport, {left: showLeft, right: showRight});

  const finishPanelDrag = useCallback((pointerId?: number) => {
    const active = drag.current;
    if (!active || (pointerId !== undefined && pointerId !== active.pointerId)) return;
    drag.current = null;
    if (active.handle.hasPointerCapture(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
    if (active.next !== active.size) {
      setPreferredSizes(previous => ({...previous, ...active.neighbor, [active.panel]: active.next}));
    }
    setResizing(null);
  }, []);

  useEffect(() => {
    function onResize() {
      finishPanelDrag();
      setViewport(viewportSize());
    }
    function onBlur() {
      finishPanelDrag();
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
    };
  }, [finishPanelDrag]);

  useEffect(() => {
    if (resizing) return;
    try {
      saveLayoutSizes(window.localStorage, preferredSizes);
    } catch {
      // 某些宿主禁止访问 localStorage。
    }
  }, [preferredSizes, resizing]);

  function renderSeparator(panel: LayoutPanel) {
    const bottom = panel === 'bottom';
    const direction = panel === 'left' ? 1 : -1;
    const size = layoutSizes[panel];

    const other = panel === 'left' ? 'right' : 'left';
    // 窄窗内另一栏可能已被压缩，调整当前栏时保持它的可见宽度。
    const neighbor = !bottom && showLeft && showRight ? {[other]: layoutSizes[other]} : {};

    return (
      <div
        className={`studio-resize-handle ${bottom ? 'studio-resize-row' : 'studio-resize-column'}`}
        role="separator"
        aria-label={PANEL_LABELS[panel]}
        aria-orientation={bottom ? 'horizontal' : 'vertical'}
        aria-valuemin={resizeLayoutPanel(panel, 0, layoutSizes, viewport)}
        aria-valuemax={resizeLayoutPanel(panel, Infinity, layoutSizes, viewport)}
        aria-valuenow={size}
        tabIndex={0}
        title={`拖拽调整${bottom ? '高度' : '宽度'}，双击恢复默认`}
        data-dragging={resizing === panel || undefined}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary || drag.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            panel,
            pointerId: event.pointerId,
            origin: bottom ? event.clientY : event.clientX,
            size,
            next: size,
            neighbor,
            handle: event.currentTarget,
          };
          setResizing(panel);
        }}
        onPointerMove={event => {
          const active = drag.current;
          if (active?.panel !== panel || active.pointerId !== event.pointerId) return;
          const position = bottom ? event.clientY : event.clientX;
          const next = resizeLayoutPanel(panel, active.size + direction * (position - active.origin), layoutSizes, viewport);
          if (next === active.next) return;
          active.next = next;
          // 只更新布局。松手时再提交 React 状态，拖动期间不重渲染编辑器和视图。
          shell.current?.style.setProperty(PANEL_PROPERTIES[panel], `${next}px`);
          event.currentTarget.setAttribute('aria-valuenow', String(next));
        }}
        onPointerUp={event => finishPanelDrag(event.pointerId)}
        onPointerCancel={event => finishPanelDrag(event.pointerId)}
        onLostPointerCapture={event => finishPanelDrag(event.pointerId)}
        onDoubleClick={() => setPreferredSizes(previous => restoredPanelSize(previous, panel))}
        onKeyDown={event => {
          const decrease = bottom ? 'ArrowUp' : 'ArrowLeft';
          const increase = bottom ? 'ArrowDown' : 'ArrowRight';
          if (event.key !== decrease && event.key !== increase) return;
          event.preventDefault();
          const next = resizeLayoutPanel(panel, size + direction * (event.key === decrease ? -16 : 16), layoutSizes, viewport);
          if (next !== size) setPreferredSizes(previous => ({...previous, ...neighbor, [panel]: next}));
        }}
      />
    );
  }

  const [leftTab, setLeftTab] = useState<LeftTabId>('semantic');
  const [rightTab, setRightTab] = useState<RightTabId>('diagnostics');

  const [tabs, setTabs] = useState<StudioTab[]>([
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
  ]);
  const tabsRef = useRef<StudioTab[]>(tabs);
  tabsRef.current = tabs;

  const [activeTabId, setActiveTabId] = useState<string>('view:tree');
  const activeTabIdRef = useRef<string>(activeTabId);
  activeTabIdRef.current = activeTabId;

  const [relationsEventId, setRelationsEventId] = useState<string | null>(null);
  const [relationsJumpSeq, setRelationsJumpSeq] = useState<number>(0);
  const [externalChanged, setExternalChanged] = useState<Record<string, ExternalChangeState>>({});
  const [unsavedConfirm, setUnsavedConfirm] = useState<UnsavedConfirmState | null>(null);

  const [showPackModal, setShowPackModal] = useState(false);
  const [openCardPath, setOpenCardPath] = useState<string | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showAuthorKitModal, setShowAuthorKitModal] = useState(false);
  const [showQuickOpen, setShowQuickOpen] = useState(false);
  const [savingPath, setSavingPath] = useState<string | null>(null);
  const [formattingPath, setFormattingPath] = useState<string | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [toast, setToast] = useState<{msg: string; tone: 'ok' | 'err'} | null>(null);
  const toastTimer = useRef<number | null>(null);
  const savingPathsRef = useRef<Set<string>>(new Set());
  const workspaceEpochRef = useRef<number>(0);
  const refreshReqSeqRef = useRef<number>(0);

  const notify = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({msg, tone});
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('ygg-studio-theme', theme);
    } catch {
      // 忽略受限存储环境
    }
  }, [theme]);

  // 未保存确认弹窗支持 Escape 取消
  useEffect(() => {
    if (!unsavedConfirm) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setUnsavedConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [unsavedConfirm]);

  // 存在未保存脏标签时阻止静默关窗
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const hasDirty = tabsRef.current.some(t => t.kind === 'file' && t.content !== t.savedContent);
      if (!hasDirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const guardUnsavedAction = useCallback((
    options: {
      title: string;
      message: string;
      confirmLabel?: string;
      targetTabs?: FileTabItem[];
    },
    action: () => void | Promise<void>,
  ) => {
    const candidates = options.targetTabs
      ?? tabsRef.current.filter((t): t is FileTabItem => t.kind === 'file');
    const dirtyTabs = candidates.filter(t => t.content !== t.savedContent);
    if (dirtyTabs.length === 0) {
      void action();
      return;
    }
    setUnsavedConfirm({
      title: options.title,
      message: options.message,
      dirtyPaths: dirtyTabs.map(t => t.path),
      confirmLabel: options.confirmLabel ?? '放弃未保存改动',
      onConfirm: action,
    });
  }, []);

  const loadRecentWorkspaces = useCallback(async () => {
    if (!bridge.listRecentWorkspaces) return;
    try {
      const items = await bridge.listRecentWorkspaces();
      setRecentWorkspaces(items);
    } catch {
      // 忽略最近列表读取失败
    }
  }, [bridge]);

  const refreshWorkspace = useCallback(async () => {
    const epoch = workspaceEpochRef.current;
    const reqSeq = ++refreshReqSeqRef.current;
    try {
      const [caps, ws] = await Promise.all([
        bridge.capabilities(),
        bridge.getWorkspace(),
      ]);
      if (epoch !== workspaceEpochRef.current || reqSeq !== refreshReqSeqRef.current) return;
      setCapabilities(caps);
      setWorkspace(ws);
      setLoadError(null);
      setWorkspaceLoaded(true);
      void loadRecentWorkspaces();

      if (!ws) {
        setFileTree(null);
        setCheck(null);
        setViewSnapshot(null);
        return;
      }

      const [files, chk, snap] = await Promise.all([
        bridge.listFiles(),
        bridge.runCheck(),
        bridge.getViewSnapshot(),
      ]);
      if (epoch !== workspaceEpochRef.current || reqSeq !== refreshReqSeqRef.current) return;
      setFileTree(files);
      setCheck(chk);
      setViewSnapshot(snap);
      setRefreshSeq(n => n + 1);
    } catch (error) {
      if (epoch !== workspaceEpochRef.current || reqSeq !== refreshReqSeqRef.current) return;
      setWorkspaceLoaded(true);
      setLoadError(error instanceof Error ? error.message : '加载工作区失败');
    }
  }, [bridge, loadRecentWorkspaces]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // 订阅 M2 / M4 宿主文件监听：刷新树/诊断/视图，并安全同步已打开标签（脏标签绝不覆盖）
  const syncExternalChanges = useCallback(async (changedPaths: string[]) => {
    const epoch = workspaceEpochRef.current;
    await refreshWorkspace();
    if (epoch !== workspaceEpochRef.current) return;

    const openFiles = tabsRef.current.filter((t): t is FileTabItem => t.kind === 'file');
    if (openFiles.length === 0) return;

    const changedSet = changedPaths.length > 0 ? new Set(changedPaths) : null;
    const targets = changedSet
      ? openFiles.filter(tab => changedSet.has(tab.path))
      : openFiles;
    if (targets.length === 0) return;

    const results: ExternalReadResult[] = await Promise.all(
      targets.map(async tab => {
        try {
          const data = await bridge.readFile(tab.path);
          return {path: tab.path, ok: true as const, data};
        } catch {
          return {path: tab.path, ok: false as const};
        }
      }),
    );
    if (epoch !== workspaceEpochRef.current) return;

    const {cleanReloads, dirtyUpdates, clearedPaths} = computeExternalChangeSync(
      tabsRef.current,
      results,
    );

    if (cleanReloads.size > 0) {
      setTabs(prev =>
        prev.map(tab => {
          if (tab.kind !== 'file') return tab;
          const fresh = cleanReloads.get(tab.path);
          if (!fresh || tab.content !== tab.savedContent) return tab;
          return {
            ...tab,
            content: fresh.content,
            savedContent: fresh.content,
            sha256: fresh.sha256,
            readonly: fresh.readonly,
          };
        }),
      );
    }

    if (Object.keys(dirtyUpdates).length > 0 || clearedPaths.length > 0) {
      setExternalChanged(prev => {
        const next = {...prev};
        for (const p of clearedPaths) delete next[p];
        for (const [p, info] of Object.entries(dirtyUpdates)) next[p] = info;
        return next;
      });
    }
  }, [bridge, refreshWorkspace]);

  useEffect(() => {
    if (!bridge.onFilesChanged) return;
    return bridge.onFilesChanged(paths => {
      void syncExternalChanges(paths);
    });
  }, [bridge, syncExternalChanges]);

  const resetTabsForWorkspaceSwitch = useCallback(() => {
    workspaceEpochRef.current += 1;
    setTabs([{id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'}]);
    setActiveTabId('view:tree');
    setRelationsEventId(null);
    setRelationsJumpSeq(0);
    setExternalChanged({});
  }, []);

  const performPickWorkspace = useCallback(async (mode: WorkspaceMode) => {
    if (!bridge.pickWorkspace) return;
    try {
      const ws = await bridge.pickWorkspace(mode);
      if (!ws) return;
      resetTabsForWorkspaceSwitch();
      await refreshWorkspace();
      notify(`已打开工作区：${ws.projectName}`, 'ok');
    } catch (error) {
      notify(error instanceof Error ? error.message : '打开工作区失败', 'err');
    }
  }, [bridge, notify, refreshWorkspace, resetTabsForWorkspaceSwitch]);

  const handlePickWorkspace = useCallback((mode: WorkspaceMode) => {
    guardUnsavedAction(
      {
        title: '切换工作区前确认',
        message: '当前有尚未保存的文件改动，切换工作区将放弃这些未保存内容。确定继续吗？',
        confirmLabel: '放弃改动并切换',
      },
      () => performPickWorkspace(mode),
    );
  }, [guardUnsavedAction, performPickWorkspace]);

  const performTriggerOpenCard = useCallback(async () => {
    if (capabilities?.hostKind === 'web' && bridge.openCardFileDirect) {
      try {
        const ws = await bridge.openCardFileDirect();
        if (!ws) return;
        resetTabsForWorkspaceSwitch();
        await refreshWorkspace();
        notify(`已在本地浏览器打开成品卡：${ws.projectName}`, 'ok');
      } catch (error) {
        notify(error instanceof Error ? error.message : '打开成品卡失败', 'err');
      }
      return;
    }
    if (bridge.pickPath) {
      try {
        const picked = await bridge.pickPath({kind: 'open-card'});
        if (!picked) return;
        setOpenCardPath(picked);
      } catch (error) {
        notify(error instanceof Error ? error.message : '选择成品卡失败', 'err');
      }
      return;
    }
    setOpenCardPath('');
  }, [bridge, capabilities?.hostKind, notify, refreshWorkspace, resetTabsForWorkspaceSwitch]);

  const handleTriggerOpenCard = useCallback(() => {
    guardUnsavedAction(
      {
        title: '打开成品卡前确认',
        message: '当前有尚未保存的文件改动，解包并打开成品卡后会切换工作区并放弃未保存内容。确定继续吗？',
        confirmLabel: '放弃改动并继续',
      },
      () => performTriggerOpenCard(),
    );
  }, [guardUnsavedAction, performTriggerOpenCard]);

  const performResetDemo = useCallback(async () => {
    if (!bridge.resetDemoWorkspace) return;
    try {
      const ws = await bridge.resetDemoWorkspace();
      resetTabsForWorkspaceSwitch();
      await refreshWorkspace();
      notify(`已重置内置示例：${ws.projectName}`, 'ok');
    } catch (error) {
      notify(error instanceof Error ? error.message : '重置内置示例失败', 'err');
    }
  }, [bridge, notify, refreshWorkspace, resetTabsForWorkspaceSwitch]);

  const handleResetDemo = useCallback(() => {
    guardUnsavedAction(
      {
        title: '重置内置示例前确认',
        message: '当前有尚未保存的文件改动，重置内置《三国演义》示例将放弃未保存内容并恢复初始状态。确定继续吗？',
        confirmLabel: '放弃改动并重置',
      },
      () => performResetDemo(),
    );
  }, [guardUnsavedAction, performResetDemo]);

  const handleOpenNewProject = useCallback(() => {
    guardUnsavedAction(
      {
        title: '新建项目前确认',
        message: '当前有尚未保存的文件改动，创建并打开新项目将切换工作区并放弃未保存内容。确定继续吗？',
        confirmLabel: '放弃改动并继续',
      },
      () => setShowNewProjectModal(true),
    );
  }, [guardUnsavedAction]);

  const handleUnpackedAndOpen = useCallback(async (outputDir: string) => {
    if (!bridge.openWorkspacePath) return;
    await bridge.openWorkspacePath(outputDir, 'directory');
    resetTabsForWorkspaceSwitch();
    await refreshWorkspace();
  }, [bridge, refreshWorkspace, resetTabsForWorkspaceSwitch]);

  const handleProjectCreated = useCallback(
    async (
      created: CreateProjectResult,
      syncResult: SyncAuthorKitResult | null,
      syncError: string | null,
    ) => {
      resetTabsForWorkspaceSwitch();
      await refreshWorkspace();
      const folderName = created.projectDir.split(/[\\/]/).filter(Boolean).at(-1) ?? created.projectDir;
      if (syncResult) {
        const sourceText = syncResult.fallbackUsed
          ? `内置离线版 v${syncResult.version}（在线拉取失败已自动回退）`
          : syncResult.source === 'online'
            ? 'GitHub 最新版'
            : `内置离线版 v${syncResult.version}`;
        notify(
          `已创建并打开「${folderName}」，并同步 ${syncResult.skillCount} 个 Skill 与 ${syncResult.docCount} 份文档（${sourceText}）`,
          'ok',
        );
      } else if (syncError) {
        notify(`已创建并打开「${folderName}」，但同步 Skill 与指南失败：${syncError}`, 'err');
      } else {
        notify(`已创建并打开新建项目：${folderName}`, 'ok');
      }
    },
    [notify, refreshWorkspace, resetTabsForWorkspaceSwitch],
  );

  const performOpenRecent = useCallback(async (item: RecentWorkspaceItem) => {
    // 方案 A：旧 recent.json 中残留的成品卡条目自动引导至解包弹窗，不再进入桌面只读成品卡模式
    if (item.mode === 'card') {
      setOpenCardPath(item.path);
      return;
    }
    if (!bridge.openWorkspacePath) return;
    try {
      const ws = await bridge.openWorkspacePath(item.path, 'directory');
      resetTabsForWorkspaceSwitch();
      await refreshWorkspace();
      notify(`已切换工作区：${ws.projectName}`, 'ok');
    } catch (error) {
      notify(error instanceof Error ? error.message : `无法打开最近项目：${item.name}`, 'err');
    }
  }, [bridge, notify, refreshWorkspace, resetTabsForWorkspaceSwitch]);

  const handleOpenRecent = useCallback((item: RecentWorkspaceItem) => {
    guardUnsavedAction(
      {
        title: '切换最近项目前确认',
        message: `当前有尚未保存的文件改动，打开「${item.name}」将放弃这些未保存内容。确定继续吗？`,
        confirmLabel: '放弃改动并切换',
      },
      () => performOpenRecent(item),
    );
  }, [guardUnsavedAction, performOpenRecent]);

  const openView = useCallback((viewId: BuiltinViewId) => {
    const id = `view:${viewId}`;
    const def = BUILTIN_VIEWS.find(v => v.id === viewId);
    setTabs(prev => {
      if (prev.some(t => t.id === id)) return prev;
      return [...prev, {id, kind: 'view', viewId, title: def?.title ?? viewId}];
    });
    setActiveTabId(id);
  }, []);

  const openFile = useCallback(async (relPath: string, line?: number) => {
    const existing = tabsRef.current.find(t => t.kind === 'file' && t.path === relPath);
    if (existing) {
      setActiveTabId(existing.id);
      if (line && line >= 1) {
        setTabs(prev =>
          prev.map(t =>
            t.id === existing.id && t.kind === 'file'
              ? {...t, jumpToLine: line, jumpSeq: (t.jumpSeq ?? 0) + 1}
              : t,
          ),
        );
      }
      return;
    }

    const epoch = workspaceEpochRef.current;
    try {
      const data = await bridge.readFile(relPath);
      if (epoch !== workspaceEpochRef.current) return;
      const id = `file:${data.path}`;
      const title = data.path.split('/').at(-1) ?? data.path;
      const newTab: FileTabItem = {
        id,
        kind: 'file',
        path: data.path,
        title,
        content: data.content,
        savedContent: data.content,
        sha256: data.sha256,
        readonly: data.readonly,
        ...(line && line >= 1 ? {jumpToLine: line, jumpSeq: 1} : {}),
      };
      setTabs(prev => {
        if (prev.some(t => t.id === id)) {
          return prev.map(t =>
            t.id === id && t.kind === 'file'
              ? {...t, ...(line ? {jumpToLine: line, jumpSeq: (t.jumpSeq ?? 0) + 1} : {})}
              : t,
          );
        }
        return [...prev, newTab];
      });
      setActiveTabId(id);
    } catch (error) {
      if (epoch !== workspaceEpochRef.current) return;
      notify(error instanceof Error ? error.message : `无法打开文件：${relPath}`, 'err');
    }
  }, [bridge, notify]);

  const handleOpenFile = useCallback((relPath: string, line?: number) => {
    void openFile(relPath, line);
  }, [openFile]);

  const performCloseTab = useCallback((tabId: string) => {
    const currentTabs = tabsRef.current;
    const idx = currentTabs.findIndex(t => t.id === tabId);
    if (idx === -1) return;
    const closing = currentTabs[idx];
    const nextTabs = currentTabs.filter(t => t.id !== tabId);
    const shouldMoveActive = activeTabIdRef.current === tabId;
    const fallback = shouldMoveActive
      ? (nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0] ?? null)
      : null;

    setTabs(prev => prev.filter(t => t.id !== tabId));
    if (closing?.kind === 'file') {
      setExternalChanged(old => {
        if (!old[closing.path]) return old;
        const next = {...old};
        delete next[closing.path];
        return next;
      });
    }
    if (shouldMoveActive) {
      setActiveTabId(fallback ? fallback.id : '');
    }
  }, []);

  const closeTab = useCallback((tabId: string) => {
    const closing = tabsRef.current.find(t => t.id === tabId);
    if (!closing) return;
    if (closing.kind === 'file' && closing.content !== closing.savedContent) {
      guardUnsavedAction(
        {
          title: '关闭未保存标签',
          message: `文件「${closing.title}」存在尚未保存的改动，关闭将放弃这些更改。确定关闭吗？`,
          confirmLabel: '放弃未保存改动',
          targetTabs: [closing],
        },
        () => performCloseTab(tabId),
      );
      return;
    }
    performCloseTab(tabId);
  }, [guardUnsavedAction, performCloseTab]);

  const activeTab = useMemo(
    () => tabs.find(t => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const openViewTabs = useMemo(() => collectOpenViewTabs(tabs), [tabs]);
  const openTreeTab = openViewTabs.get('tree');
  const openRelationsTab = openViewTabs.get('relations');
  const openRolesTab = openViewTabs.get('roles');
  const openWhatIfTab = openViewTabs.get('whatif');
  const openContextTab = openViewTabs.get('context');
  const openThemesTab = openViewTabs.get('themes');

  const dirtyFileCount = useMemo(
    () => tabs.filter(t => t.kind === 'file' && t.content !== t.savedContent).length,
    [tabs],
  );

  const handleFileChange = useCallback((path: string, nextContent: string) => {
    setTabs(prev =>
      prev.map(t => (t.kind === 'file' && t.path === path ? {...t, content: nextContent} : t)),
    );
  }, []);

  const handleReloadExternal = useCallback(async (path: string) => {
    const epoch = workspaceEpochRef.current;
    try {
      const data = await bridge.readFile(path);
      if (epoch !== workspaceEpochRef.current) return;
      setTabs(prev =>
        prev.map(t =>
          t.kind === 'file' && t.path === path
            ? {
                ...t,
                content: data.content,
                savedContent: data.content,
                sha256: data.sha256,
                readonly: data.readonly,
              }
            : t,
        ),
      );
      setExternalChanged(prev => {
        const next = {...prev};
        delete next[path];
        return next;
      });
      notify(`已从磁盘重新载入 ${path}`, 'ok');
    } catch (error) {
      if (epoch !== workspaceEpochRef.current) return;
      notify(error instanceof Error ? error.message : '重新载入失败', 'err');
    }
  }, [bridge, notify]);

  const handleKeepLocal = useCallback((path: string) => {
    const ext = externalChanged[path];
    if (ext && (ext.deleted || ext.sha256)) {
      setTabs(prev => applyKeepLocalToTabs(prev, path, ext));
    }
    setExternalChanged(prev => {
      const next = {...prev};
      delete next[path];
      return next;
    });
    notify(
      ext?.deleted
        ? '已保留本地编辑内容，原磁盘文件已删除（按 Ctrl/Cmd+S 将重新创建保存）'
        : '已保留本地编辑内容（可按 Ctrl/Cmd+S 覆盖保存）',
      'ok',
    );
  }, [externalChanged, notify]);

  const handleSaveFile = useCallback(async (tab: FileTabItem): Promise<boolean> => {
    if (tab.readonly || tab.content === tab.savedContent) return true;
    if (savingPathsRef.current.has(tab.path)) return false;
    savingPathsRef.current.add(tab.path);
    setSavingPath(tab.path);
    const epoch = workspaceEpochRef.current;
    try {
      const res = await bridge.writeFile(tab.path, tab.content, tab.sha256);
      if (epoch !== workspaceEpochRef.current) return false;
      setTabs(prev =>
        prev.map(t =>
          t.kind === 'file' && t.path === tab.path
            ? {...t, savedContent: tab.content, sha256: res.sha256}
            : t,
        ),
      );
      setExternalChanged(prev => {
        if (!prev[tab.path]) return prev;
        const next = {...prev};
        delete next[tab.path];
        return next;
      });
      setCheck(res.check);
      notify(`已保存 ${tab.title}（错误 ${res.check.errors} · 提示 ${res.check.hints}）`, res.check.errors ? 'err' : 'ok');
      const [ws, snap] = await Promise.all([bridge.getWorkspace(), bridge.getViewSnapshot()]);
      if (epoch !== workspaceEpochRef.current) return true;
      setWorkspace(ws);
      setViewSnapshot(snap);
      setRefreshSeq(n => n + 1);
      return true;
    } catch (error) {
      if (epoch !== workspaceEpochRef.current) return false;
      if (isConflictError(error)) {
        notify('保存冲突：磁盘文件已被外部修改或删除，请在上方选择「重新载入」或「保留本地」', 'err');
        void syncExternalChanges([tab.path]);
      } else {
        notify(error instanceof Error ? error.message : '保存失败', 'err');
      }
      return false;
    } finally {
      savingPathsRef.current.delete(tab.path);
      setSavingPath(prev => (prev === tab.path ? null : prev));
    }
  }, [bridge, notify, syncExternalChanges]);

  const handleSaveAllDirty = useCallback(async (): Promise<boolean> => {
    const dirtyTabs = tabsRef.current.filter(
      (t): t is FileTabItem => t.kind === 'file' && !t.readonly && t.content !== t.savedContent,
    );
    let allOk = true;
    for (const tab of dirtyTabs) {
      const ok = await handleSaveFile(tab);
      if (!ok) allOk = false;
    }
    return allOk;
  }, [handleSaveFile]);

  const handleFormatFile = useCallback(async (tab: FileTabItem) => {
    if (tab.readonly) return;
    setFormattingPath(tab.path);
    try {
      const res = await bridge.formatYaml(tab.content, tab.path);
      if (res.changed) {
        handleFileChange(tab.path, res.text);
        notify('已完成 YAML 格式化（请按 Ctrl/Cmd+S 保存）', 'ok');
      } else {
        notify('YAML 已符合规范格式，无需改动', 'ok');
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'YAML 格式化失败', 'err');
    } finally {
      setFormattingPath(null);
    }
  }, [bridge, handleFileChange, notify]);

  const reloadOpenFileTabs = useCallback(async (affectedPaths?: string[]) => {
    const epoch = workspaceEpochRef.current;
    const affectedSet = affectedPaths ? new Set(affectedPaths) : null;
    const fileTabs = tabsRef.current.filter((t): t is FileTabItem => {
      if (t.kind !== 'file') return false;
      if (affectedSet) return affectedSet.has(t.path);
      return t.content === t.savedContent;
    });
    const refreshed = new Map<string, {content: string; sha256: string; readonly: boolean} | null>();
    await Promise.all(
      fileTabs.map(async tab => {
        try {
          const data = await bridge.readFile(tab.path);
          refreshed.set(tab.path, {content: data.content, sha256: data.sha256, readonly: data.readonly});
        } catch {
          refreshed.set(tab.path, null);
        }
      }),
    );
    if (epoch !== workspaceEpochRef.current) return;

    if (refreshed.size > 0) {
      const {nextTabs, nextActiveTabId, touchedPaths} = computeRollbackTabUpdate(
        tabsRef.current,
        activeTabIdRef.current,
        refreshed,
      );
      setTabs(nextTabs);
      if (nextActiveTabId !== activeTabIdRef.current) {
        setActiveTabId(nextActiveTabId);
      }
      setExternalChanged(prev => {
        let changed = false;
        const next = {...prev};
        for (const p of touchedPaths) {
          if (p in next) {
            delete next[p];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    await refreshWorkspace();
  }, [bridge, refreshWorkspace]);

  // 全局快捷键：Ctrl/Cmd+B / I / J / P / S
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.xterm, .xterm-mount')) {
        const isMac = navigator.platform.startsWith('Mac');
        if (!(isMac && event.metaKey && !event.ctrlKey)) return;
      }
      const key = event.key.toLowerCase();
      if (key === 'b') {
        event.preventDefault();
        setShowLeft(v => !v);
      } else if (key === 'i') {
        event.preventDefault();
        setShowRight(v => !v);
      } else if (key === 'j') {
        if (capabilities?.canTerminal === false) return;
        event.preventDefault();
        handleToggleBottom();
      } else if (key === 'p') {
        event.preventDefault();
        if (workspace) setShowQuickOpen(v => !v);
      } else if (key === 's') {
        event.preventDefault();
        if (activeTab?.kind === 'file') {
          void handleSaveFile(activeTab);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, capabilities?.canTerminal, handleSaveFile, handleToggleBottom, workspace]);

  const checkIssues = useMemo(() => check?.issues ?? [], [check]);

  const activeFileIssues = useMemo(() => {
    if (!activeTab || activeTab.kind !== 'file' || !check) return [];
    return check.issues.filter(item => {
      const mapped = item.项目路径 || (item.文件?.startsWith('世界书/') ? item.文件 : `世界书/${item.文件}`);
      return mapped === activeTab.path;
    });
  }, [activeTab, check]);

  const inspectRelations = useCallback((eventId: string) => {
    setRelationsEventId(eventId);
    setRelationsJumpSeq(n => n + 1);
    openView('relations');
  }, [openView]);

  const handleToggleTheme = useCallback(() => setTheme(t => (t === 'dark' ? 'light' : 'dark')), []);
  const handleToggleLeft = useCallback(() => setShowLeft(v => !v), []);
  const handleToggleRight = useCallback(() => setShowRight(v => !v), []);
  const handleOpenDirectory = useCallback(() => { handlePickWorkspace('directory'); }, [handlePickWorkspace]);
  const handleOpenAuthorKit = useCallback(() => setShowAuthorKitModal(true), []);
  const handleOpenPack = useCallback(() => setShowPackModal(true), []);
  const handleOpenQuickOpen = useCallback(() => setShowQuickOpen(true), []);
  const handleTopBarRefresh = useCallback(() => {
    void refreshWorkspace();
    notify('已刷新工作区与诊断', 'ok');
  }, [notify, refreshWorkspace]);
  const handleOpenDiagnostics = useCallback(() => {
    setShowRight(true);
    setRightTab('diagnostics');
  }, []);

  const canSwitchWorkspace = Boolean(capabilities?.canPickDirectory && bridge.pickWorkspace);
  const canCreateProject = Boolean(capabilities?.canCreateProject && bridge.createProject);
  const canOpenCard = Boolean(
    capabilities?.canUnpack || (capabilities?.hostKind === 'web' && bridge.openCardFileDirect),
  );
  const canResetDemo = Boolean(capabilities?.canResetDemo && bridge.resetDemoWorkspace);
  const canSyncAuthorKit = Boolean(capabilities?.canSyncAuthorKit && bridge.syncAuthorKit);
  const activeExternalChange = activeTab?.kind === 'file' ? externalChanged[activeTab.path] : undefined;
  const showWelcome = workspaceLoaded && !workspace;
  const showWorkspacePanels = !showWelcome && !loadError;
  const workspaceKey = workspace ? `${workspace.mode}:${workspace.rootPath}` : 'none';

  return (
    <div
      ref={shell}
      className={resizing ? 'studio-shell is-resizing' : 'studio-shell'}
      data-resize-axis={resizing ? (resizing === 'bottom' ? 'row' : 'column') : undefined}
      style={{
        [PANEL_PROPERTIES.left]: `${layoutSizes.left}px`,
        [PANEL_PROPERTIES.right]: `${layoutSizes.right}px`,
        [PANEL_PROPERTIES.bottom]: `${layoutSizes.bottom}px`,
      } as CSSProperties}
    >
      <TopBar
        workspace={workspace}
        capabilities={capabilities}
        check={check}
        theme={theme}
        activeViewId={activeTab?.kind === 'view' ? activeTab.viewId : null}
        showLeft={showLeft}
        showRight={showRight}
        showBottom={showBottom}
        recentWorkspaces={recentWorkspaces}
        canSwitchWorkspace={canSwitchWorkspace}
        onOpenNewProject={canCreateProject ? handleOpenNewProject : undefined}
        onOpenDirectory={canSwitchWorkspace ? handleOpenDirectory : undefined}
        onOpenCard={canOpenCard ? handleTriggerOpenCard : undefined}
        onResetDemo={canResetDemo ? handleResetDemo : undefined}
        onOpenRecent={bridge.openWorkspacePath || canOpenCard ? handleOpenRecent : undefined}
        onOpenAuthorKit={canSyncAuthorKit ? handleOpenAuthorKit : undefined}
        onToggleTheme={handleToggleTheme}
        onToggleLeft={handleToggleLeft}
        onToggleRight={handleToggleRight}
        onToggleBottom={handleToggleBottom}
        onOpenView={openView}
        onOpenPack={handleOpenPack}
        onOpenQuickOpen={handleOpenQuickOpen}
        onRefresh={handleTopBarRefresh}
        onOpenDiagnostics={handleOpenDiagnostics}
      />

      <div className="studio-body">
        {showWorkspacePanels && showLeft && (
          <LeftSidebar
            fileTree={fileTree}
            issues={checkIssues}
            activeFilePath={activeTab?.kind === 'file' ? activeTab.path : null}
            activeTab={leftTab}
            workspaceKey={workspaceKey}
            onChangeTab={setLeftTab}
            onOpenFile={handleOpenFile}
          />
        )}

        {showWorkspacePanels && showLeft && renderSeparator('left')}

        <main className="studio-main-column">
          {loadError && (
            <div className="empty-state" style={{flex: 1, justifyContent: 'center'}}>
              <strong style={{color: 'var(--err)'}}>工作区连接失败</strong>
              <div className="muted">{loadError}</div>
              <button type="button" className="btn btn-primary" onClick={() => { void refreshWorkspace(); }}>
                重试连接
              </button>
            </div>
          )}
          {showWelcome && !loadError && (
            <div className="welcome-stage">
              <div className="welcome-card">
                <div className="welcome-hero">
                  <Trees size={28} style={{color: 'var(--accent)'}} />
                  <h2>Yggdrasill 作者工坊</h2>
                  <p className="muted">
                    新建世界书项目、打开本地项目目录开始编辑与诊断，或打开成品卡解包还原为本地项目。
                  </p>
                </div>

                <div className="welcome-actions">
                  {canCreateProject && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleOpenNewProject}
                    >
                      <FolderPlus size={14} />
                      <span>新建项目</span>
                    </button>
                  )}
                  {canSwitchWorkspace && (
                    <button
                      type="button"
                      className={canCreateProject ? 'btn' : 'btn btn-primary'}
                      onClick={handleOpenDirectory}
                    >
                      <FolderOpen size={14} />
                      <span>打开项目目录</span>
                    </button>
                  )}
                  {canOpenCard && (
                    <button
                      type="button"
                      className="btn"
                      onClick={handleTriggerOpenCard}
                    >
                      <FileArchive size={14} />
                      <span>打开成品卡</span>
                    </button>
                  )}
                </div>

                {recentWorkspaces.length > 0 && (bridge.openWorkspacePath || canOpenCard) && (
                  <div className="welcome-recent">
                    <div className="welcome-recent-title">
                      <Clock size={13} />
                      <span>最近打开</span>
                    </div>
                    <div className="welcome-recent-list">
                      {recentWorkspaces.map(item => (
                        <button
                          key={`${item.mode}:${item.path}`}
                          type="button"
                          className="welcome-recent-item"
                          onClick={() => handleOpenRecent(item)}
                          title={item.path}
                        >
                          <div className="welcome-recent-head">
                            <strong>{item.name}</strong>
                            <span className={item.mode === 'card' ? 'badge badge-warn' : 'badge badge-accent'}>
                              {item.mode === 'card' ? '成品卡（将解包）' : '目录'}
                            </span>
                          </div>
                          <div className="mono muted welcome-recent-path">{item.path}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          {showWorkspacePanels && <>
            <div className="editor-tabbar">
              {tabs.map(tab => {
                const isActive = tab.id === activeTabId;
                const isDirty = tab.kind === 'file' && tab.content !== tab.savedContent;
                return (
                  <div
                    key={tab.id}
                    className={isActive ? 'editor-tab active' : 'editor-tab'}
                    onClick={() => setActiveTabId(tab.id)}
                    title={tab.kind === 'file' ? tab.path : tab.title}
                  >
                    {tab.kind === 'view' ? <LayoutGrid size={13} /> : <FileText size={13} />}
                    <span>{tab.title}</span>
                    {isDirty && <span className="dirty-dot" title="未保存" />}
                    <button
                      type="button"
                      className="tab-close"
                      onClick={e => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      title="关闭标签"
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="studio-workspace-stage">
              {!activeTab && (
                <div className="empty-state" style={{flex: 1, justifyContent: 'center'}}>
                  <div>从左侧打开文件，或使用顶栏打开内置作者视图（Ctrl/Cmd+P 快速跳转）。</div>
                </div>
              )}

              {activeTab?.kind === 'file' && activeExternalChange && (
                <div className="external-change-banner" role="status">
                  <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
                    <AlertTriangle size={14} />
                    <span>
                      {activeExternalChange.deleted
                        ? '磁盘文件已被外部删除，当前标签仍保留本地未保存改动。'
                        : '磁盘文件已被外部修改，当前标签保留本地未保存改动。'}
                    </span>
                  </div>
                  <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
                    {!activeExternalChange.deleted && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => { void handleReloadExternal(activeTab.path); }}
                      >
                        重新载入
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleKeepLocal(activeTab.path)}
                    >
                      保留本地
                    </button>
                  </div>
                </div>
              )}

              {activeTab?.kind === 'file' && (
                <YamlEditor
                  path={activeTab.path}
                  content={activeTab.content}
                  dirty={activeTab.content !== activeTab.savedContent}
                  readonly={activeTab.readonly || Boolean(workspace?.readonly)}
                  readonlyReason={
                    activeTab.path.startsWith('世界树文档/')
                      ? '「世界树文档/」为同步的只读参考文档，供查阅作者指南与写作规范，不可直接编辑。'
                      : workspace?.readonlyReason
                  }
                  theme={theme}
                  issues={activeFileIssues}
                  jumpToLine={activeTab.jumpToLine}
                  jumpSeq={activeTab.jumpSeq}
                  saving={savingPath === activeTab.path}
                  formatting={formattingPath === activeTab.path}
                  onChange={next => handleFileChange(activeTab.path, next)}
                  onSave={() => { void handleSaveFile(activeTab); }}
                  onFormat={() => { void handleFormatFile(activeTab); }}
                />
              )}

              {openTreeTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openTreeTab.id}`}
                  viewId="tree"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'tree'}
                >
                  <ErrorBoundary scope="view" title={openTreeTab.title} resetKey={`${workspaceKey}:${openTreeTab.id}`}>
                    <WorldTreeView
                      key={workspaceKey}
                      snapshot={viewSnapshot}
                      onOpenFile={handleOpenFile}
                      onInspectRelations={inspectRelations}
                      onNotify={notify}
                    />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}

              {openRelationsTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openRelationsTab.id}`}
                  viewId="relations"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'relations'}
                >
                  <ErrorBoundary scope="view" title={openRelationsTab.title} resetKey={`${workspaceKey}:${openRelationsTab.id}`}>
                    <LocalRelationsView
                      key={workspaceKey}
                      snapshot={viewSnapshot}
                      initialEventId={relationsEventId}
                      jumpSeq={relationsJumpSeq}
                      refreshSeq={refreshSeq}
                      onOpenFile={handleOpenFile}
                    />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}

              {openRolesTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openRolesTab.id}`}
                  viewId="roles"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'roles'}
                >
                  <ErrorBoundary scope="view" title={openRolesTab.title} resetKey={`${workspaceKey}:${openRolesTab.id}`}>
                    <RolesView
                      key={workspaceKey}
                      snapshot={viewSnapshot}
                      onOpenFile={handleOpenFile}
                    />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}

              {openWhatIfTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openWhatIfTab.id}`}
                  viewId="whatif"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'whatif'}
                >
                  <ErrorBoundary scope="view" title={openWhatIfTab.title} resetKey={`${workspaceKey}:${openWhatIfTab.id}`}>
                    <WhatIfView
                      key={workspaceKey}
                      snapshot={viewSnapshot}
                      onInspectRelations={inspectRelations}
                    />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}

              {openContextTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openContextTab.id}`}
                  viewId="context"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'context'}
                >
                  <ErrorBoundary scope="view" title={openContextTab.title} resetKey={`${workspaceKey}:${openContextTab.id}`}>
                    <ContextPreviewView key={workspaceKey} snapshot={viewSnapshot} />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}

              {openThemesTab && (
                <ViewTabSlot
                  key={`${workspaceKey}:${openThemesTab.id}`}
                  viewId="themes"
                  active={activeTab?.kind === 'view' && activeTab.viewId === 'themes'}
                >
                  <ErrorBoundary scope="view" title={openThemesTab.title} resetKey={`${workspaceKey}:${openThemesTab.id}`}>
                    <ThemePreviewView
                      key={workspaceKey}
                      refreshSeq={refreshSeq}
                      onOpenFile={handleOpenFile}
                    />
                  </ErrorBoundary>
                </ViewTabSlot>
              )}
            </div>
          </>}


          {hasOpenedBottom && (
            <div className="studio-terminal-slot" hidden={!showBottom}>
              {renderSeparator('bottom')}
              <BottomTerminalPanel
                capabilities={capabilities}
                theme={theme}
                visible={showBottom}
                onClose={() => setShowBottom(false)}
                onNotify={notify}
              />
            </div>
          )}
        </main>

        {showWorkspacePanels && showRight && renderSeparator('right')}
        {showWorkspacePanels && showRight && (
          <RightSidebar
            activeTab={rightTab}
            check={check}
            capabilities={capabilities}
            refreshSeq={refreshSeq}
            workspaceKey={workspaceKey}
            onChangeTab={setRightTab}
            onOpenFile={handleOpenFile}
            onAfterRollback={reloadOpenFileTabs}
            onNotify={notify}
          />
        )}
      </div>

      {showPackModal && (
        <PackModal
          workspace={workspace}
          capabilities={capabilities}
          dirtyFileCount={dirtyFileCount}
          onSaveAllDirty={handleSaveAllDirty}
          onClose={() => setShowPackModal(false)}
          onNotify={notify}
        />
      )}

      {openCardPath !== null && (
        <OpenCardModal
          initialCardPath={openCardPath}
          onClose={() => setOpenCardPath(null)}
          onUnpackedAndOpen={outputDir => handleUnpackedAndOpen(outputDir)}
          onNotify={notify}
        />
      )}

      {showNewProjectModal && (
        <NewProjectModal
          capabilities={capabilities}
          onClose={() => setShowNewProjectModal(false)}
          onProjectCreated={(created, syncResult, syncError) =>
            handleProjectCreated(created, syncResult, syncError)
          }
        />
      )}

      {showAuthorKitModal && (
        <AuthorKitModal
          workspace={workspace}
          onClose={() => setShowAuthorKitModal(false)}
          onSynced={refreshWorkspace}
          onNotify={notify}
        />
      )}

      {showQuickOpen && (
        <QuickOpenModal
          files={fileTree?.files ?? []}
          onSelectFile={handleOpenFile}
          onSelectView={openView}
          onClose={() => setShowQuickOpen(false)}
        />
      )}

      {unsavedConfirm && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={unsavedConfirm.title}
          onClick={() => setUnsavedConfirm(null)}
        >
          <div className="modal-card" style={{maxWidth: 460}} onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
                <AlertTriangle size={16} style={{color: 'var(--warn)'}} />
                <span>{unsavedConfirm.title}</span>
              </h3>
              <button
                type="button"
                className="btn icon-btn btn-ghost"
                onClick={() => setUnsavedConfirm(null)}
                aria-label="取消"
              >
                <X size={15} />
              </button>
            </div>
            <div style={{fontSize: 12.5}}>{unsavedConfirm.message}</div>
            {unsavedConfirm.dirtyPaths.length > 0 && (
              <div className="card" style={{padding: '8px 10px', maxHeight: 140, overflow: 'auto'}}>
                <div className="muted" style={{fontSize: 11.5, marginBottom: 4}}>
                  未保存文件（{unsavedConfirm.dirtyPaths.length}）：
                </div>
                <div style={{display: 'flex', flexDirection: 'column', gap: 2}}>
                  {unsavedConfirm.dirtyPaths.map(p => (
                    <div key={p} className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>
                      {p}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
              <button
                type="button"
                className="btn"
                onClick={() => setUnsavedConfirm(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const action = unsavedConfirm.onConfirm;
                  setUnsavedConfirm(null);
                  void action();
                }}
              >
                {unsavedConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast-bar ${toast.tone}`}>{toast.msg}</div>
      )}
    </div>
  );
}

export function StudioApp() {
  return (
    <ErrorBoundary scope="app">
      <StudioAppContent />
    </ErrorBoundary>
  );
}

export default StudioApp;
