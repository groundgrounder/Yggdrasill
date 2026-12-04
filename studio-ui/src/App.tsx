import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, MouseEvent as ReactMouseEvent} from 'react';
import {
  AlertTriangle,
  Clock,
  Copy,
  FileArchive,
  FileText,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Pencil,
  Trash2,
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
  type TerminalProfile,
  type ViewSnapshot,
  type WorkspaceInfo,
  type WorkspaceMode,
} from './bridge/types';
import {
  BUILTIN_VIEWS,
  type BuiltinViewId,
  type DockLayoutState,
  type DockRegionId,
  type DockTabId,
  type FileTabItem,
  type StaticToolId,
  type StudioTab,
  type TerminalSessionMeta,
  type TerminalSessionStatus,
  type ViewTabItem,
} from './types/studio';
import type {EditorState} from '@codemirror/state';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ViewTabSlot} from './components/ViewTabSlot';
import {TopBar} from './components/TopBar';
import {DirectoryPanel, SearchPanel, SemanticPanel} from './components/LeftSidebar';
import {ChangesPanel, DiagnosticsPanel} from './components/RightSidebar';
import {YamlEditor} from './components/YamlEditor';
import {
  TerminalQuickCommandsView,
  TerminalSessionPool,
  type TerminalPoolHandle,
} from './components/BottomTerminalPanel';
import {TerminalProfileModal} from './components/TerminalProfileModal';
import {ToolDockRegion, type DockDragPayload} from './components/ToolDockRegion';
import {OpenCardModal, PackModal} from './components/PackUnpackModals';
import {NewEntityModal} from './components/NewEntityModal';
import {WorldbookToolsModal} from './components/WorldbookToolsModal';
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
import {
  addOrMoveStaticTool,
  closeDockTab,
  createDefaultDockLayout,
  findDockTabRegion,
  focusStaticTool,
  insertTerminalTab,
  loadDockLayout,
  moveDockTab,
  parseTerminalSessionId,
  resetDockLayout,
  saveDockLayout,
  setActiveDockTab,
  toggleDockRegion,
  toTerminalDockTabId,
} from './utils/dockLayout';
import {
  computeBatchCloseTabs,
  computeEditorTabDisplayLabels,
  type BatchCloseMode,
} from './utils/editorTabs';
import {EditorSessionCache} from './utils/editorSessionCache';
import {formatDiagnosticPromptForTerminal} from './utils/diagnosticsTools';
import {buildStudioSymbolIndex} from './utils/yamlSemantics';
import {clampMenuPosition} from './utils/floatingMenu';
import {computeTabsAfterPathDelete, computeTabsAfterPathRename} from './utils/entityTemplates';
import {allocateTerminalTitle, FALLBACK_PROFILES} from './utils/terminalProfiles';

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

interface EditorTabContextMenuState {
  tabId: string;
  x: number;
  y: number;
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

const PANEL_LABELS = {left: '左侧栏', right: '右侧栏', bottom: '底部栏'};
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

  // 统一三区 Dock 状态与持久化（仅持久化静态工具，绝不持久化动态终端 UUID）
  const [dockLayout, setDockLayout] = useState<DockLayoutState>(() => {
    try {
      return loadDockLayout(window.localStorage);
    } catch {
      return createDefaultDockLayout();
    }
  });
  const dockLayoutRef = useRef<DockLayoutState>(dockLayout);
  dockLayoutRef.current = dockLayout;

  // 多实例终端会话列表与顶层配置档状态
  const [terminalSessions, setTerminalSessions] = useState<TerminalSessionMeta[]>([]);
  const terminalSessionsRef = useRef<TerminalSessionMeta[]>(terminalSessions);
  terminalSessionsRef.current = terminalSessions;
  const terminalSeqRef = useRef<number>(0);
  const terminalPoolHandleRef = useRef<TerminalPoolHandle | null>(null);
  const lastFocusedTerminalIdRef = useRef<string | null>(null);
  const pendingTerminalWriteRef = useRef<{termId: string; text: string; label?: string} | null>(null);
  const notifyRef = useRef<(msg: string, tone?: 'ok' | 'err') => void>(() => {});
  const editorSessionCacheRef = useRef<EditorSessionCache<EditorState>>(new EditorSessionCache<EditorState>());
  const workspaceKeyRef = useRef<string>('none');

  const [terminalProfiles, setTerminalProfiles] = useState<TerminalProfile[]>(FALLBACK_PROFILES);
  const terminalProfilesRef = useRef<TerminalProfile[]>(terminalProfiles);
  terminalProfilesRef.current = terminalProfiles;
  const [profilesReady, setProfilesReady] = useState<boolean>(!bridge.terminal?.listProfiles);
  const [showProfileModal, setShowProfileModal] = useState(false);

  const [activeDockDrag, setActiveDockDrag] = useState<DockDragPayload | null>(null);
  const [terminalHosts, setTerminalHosts] = useState<Record<DockRegionId, HTMLDivElement | null>>({
    left: null,
    right: null,
    bottom: null,
  });

  const showLeft = dockLayout.regions.left.visible;
  const showRight = dockLayout.regions.right.visible;
  const showBottom = dockLayout.regions.bottom.visible;
  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);

  useEffect(() => {
    try {
      saveDockLayout(window.localStorage, dockLayout);
    } catch {
      // 受限存储环境忽略持久化失败
    }
  }, [dockLayout]);

  // 加载宿主终端配置档（提升至顶层，三区 `+` 菜单与配置档弹窗共享热刷新）
  useEffect(() => {
    if (!canTerminal || !bridge.terminal?.listProfiles) {
      setProfilesReady(true);
      return;
    }
    let cancelled = false;
    setProfilesReady(false);
    void bridge.terminal
      .listProfiles()
      .then(list => {
        if (cancelled) return;
        if (Array.isArray(list) && list.length > 0) {
          setTerminalProfiles(list);
        }
      })
      .catch(() => {
        if (!cancelled) setTerminalProfiles(FALLBACK_PROFILES);
      })
      .finally(() => {
        if (!cancelled) setProfilesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [canTerminal, bridge.terminal]);

  const handleRegisterTerminalHost = useCallback((region: DockRegionId, el: HTMLDivElement | null) => {
    setTerminalHosts(prev => (prev[region] === el ? prev : {...prev, [region]: el}));
  }, []);

  const handleCreateTerminal = useCallback((region: DockRegionId, profileId: string): string => {
    const profile = terminalProfilesRef.current.find(p => p.id === profileId);
    const baseName = profile?.name ?? (canTerminal ? 'Shell' : '命令速查');
    const title = allocateTerminalTitle(baseName, terminalSessionsRef.current);
    const id = `t${++terminalSeqRef.current}`;
    const meta: TerminalSessionMeta = {
      id,
      profileId,
      title,
      status: canTerminal ? 'starting' : 'connected',
      nonce: 0,
    };
    lastFocusedTerminalIdRef.current = id;
    setTerminalSessions(prev => [...prev, meta]);
    setDockLayout(prev => insertTerminalTab(prev, toTerminalDockTabId(id), region));
    return id;
  }, [canTerminal]);

  const handleToggleLeft = useCallback(() => {
    setDockLayout(prev => toggleDockRegion(prev, 'left'));
  }, []);

  const handleToggleRight = useCallback(() => {
    setDockLayout(prev => toggleDockRegion(prev, 'right'));
  }, []);

  const handleToggleBottom = useCallback(() => {
    const bottom = dockLayoutRef.current.regions.bottom;
    if (!bottom.visible && bottom.tabs.length === 0 && canTerminal) {
      const shellId = terminalProfilesRef.current.find(p => p.id === 'shell')?.id ?? 'shell';
      handleCreateTerminal('bottom', shellId);
      return;
    }
    setDockLayout(prev => toggleDockRegion(prev, 'bottom'));
  }, [canTerminal, handleCreateTerminal]);

  const handleCollapseDockRegion = useCallback((region: DockRegionId) => {
    setDockLayout(prev => toggleDockRegion(prev, region, false));
  }, []);

  const handleSelectDockTab = useCallback((region: DockRegionId, tabId: DockTabId) => {
    const termId = parseTerminalSessionId(tabId);
    if (termId) lastFocusedTerminalIdRef.current = termId;
    setDockLayout(prev => setActiveDockTab(prev, region, tabId));
  }, []);

  const handleAddOrMoveStaticTool = useCallback((toolId: StaticToolId, region: DockRegionId) => {
    setDockLayout(prev => addOrMoveStaticTool(prev, toolId, region));
  }, []);

  const handleMoveDockTab = useCallback((
    tabId: DockTabId,
    targetRegion: DockRegionId,
    targetIndex?: number,
  ) => {
    const termId = parseTerminalSessionId(tabId);
    if (termId) lastFocusedTerminalIdRef.current = termId;
    setDockLayout(prev => moveDockTab(prev, tabId, targetRegion, targetIndex));
  }, []);

  const handleCloseDockTab = useCallback((tabId: DockTabId) => {
    setDockLayout(prev => closeDockTab(prev, tabId));
    const termId = parseTerminalSessionId(tabId);
    if (termId) {
      if (lastFocusedTerminalIdRef.current === termId) {
        lastFocusedTerminalIdRef.current = null;
      }
      if (pendingTerminalWriteRef.current?.termId === termId) {
        pendingTerminalWriteRef.current = null;
      }
      setTerminalSessions(prev => prev.filter(s => s.id !== termId));
    }
  }, []);

  const handleRestartTerminal = useCallback((termId: string) => {
    setTerminalSessions(prev =>
      prev.map(s =>
        s.id === termId
          ? {...s, status: 'starting', exitCode: undefined, nonce: s.nonce + 1}
          : s,
      ),
    );
  }, []);

  const handleTerminalStatusChange = useCallback((
    id: string,
    status: TerminalSessionStatus,
    exitCode?: number,
  ) => {
    setTerminalSessions(prev =>
      prev.map(s =>
        s.id === id && (s.status !== status || s.exitCode !== exitCode)
          ? {...s, status, exitCode}
          : s,
      ),
    );
    if (status === 'connected' && pendingTerminalWriteRef.current?.termId === id) {
      const pending = pendingTerminalWriteRef.current;
      pendingTerminalWriteRef.current = null;
      const handle = terminalPoolHandleRef.current;
      if (handle) {
        void handle.writeToSession(id, pending.text).then(ok => {
          if (ok) {
            const title = terminalSessionsRef.current.find(s => s.id === id)?.title ?? '终端';
            notifyRef.current(`已将诊断摘要写入终端「${title}」（未自动执行）`, 'ok');
          } else {
            notifyRef.current('写入终端失败：终端会话未就绪', 'err');
          }
        });
      }
    } else if ((status === 'exited' || status === 'error') && pendingTerminalWriteRef.current?.termId === id) {
      pendingTerminalWriteRef.current = null;
      notifyRef.current('目标终端启动失败或已退出，未能写入诊断', 'err');
    }
  }, []);

  const handleTerminalPoolReady = useCallback((handle: TerminalPoolHandle | null) => {
    terminalPoolHandleRef.current = handle;
  }, []);

  const handleClearDockDrag = useCallback(() => setActiveDockDrag(null), []);

  const handleSaveTerminalProfiles = useCallback(async (nextProfiles: TerminalProfile[]) => {
    if (!bridge.terminal?.saveProfiles) {
      setTerminalProfiles(nextProfiles);
      return nextProfiles;
    }
    const saved = await bridge.terminal.saveProfiles(nextProfiles);
    setTerminalProfiles(saved);
    return saved;
  }, [bridge.terminal]);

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

  const [tabs, setTabs] = useState<StudioTab[]>([
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
  ]);
  const tabsRef = useRef<StudioTab[]>(tabs);
  tabsRef.current = tabs;

  const [activeTabId, setActiveTabId] = useState<string>('view:tree');
  const activeTabIdRef = useRef<string>(activeTabId);
  activeTabIdRef.current = activeTabId;

  const [editorTabMenu, setEditorTabMenu] = useState<EditorTabContextMenuState | null>(null);
  const [editorTabMenuPos, setEditorTabMenuPos] = useState<{left: number; top: number}>({left: 8, top: 8});
  const editorTabMenuRef = useRef<HTMLDivElement | null>(null);

  const [relationsEventId, setRelationsEventId] = useState<string | null>(null);
  const [relationsJumpSeq, setRelationsJumpSeq] = useState<number>(0);
  const [externalChanged, setExternalChanged] = useState<Record<string, ExternalChangeState>>({});
  const [unsavedConfirm, setUnsavedConfirm] = useState<UnsavedConfirmState | null>(null);

  const [showPackModal, setShowPackModal] = useState(false);
  const [openCardPath, setOpenCardPath] = useState<string | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showAuthorKitModal, setShowAuthorKitModal] = useState(false);
  const [showQuickOpen, setShowQuickOpen] = useState(false);
  const [newEntityState, setNewEntityState] = useState<{open: boolean; initialDirPath: string | null}>({
    open: false,
    initialDirPath: null,
  });
  const [showWorldbookToolsModal, setShowWorldbookToolsModal] = useState(false);
  const [renameDialog, setRenameDialog] = useState<{
    path: string;
    kind: 'file' | 'directory';
    nextPath: string;
    error: string | null;
    submitting: boolean;
  } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    path: string;
    kind: 'file' | 'directory';
    affectedFiles: string[];
    error: string | null;
    submitting: boolean;
  } | null>(null);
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
  notifyRef.current = notify;

  const handleResetDockLayout = useCallback(() => {
    setDockLayout(prev => resetDockLayout(prev));
    setPreferredSizes({...DEFAULT_LAYOUT_SIZES});
    notify('已重置为默认三栏布局', 'ok');
  }, [notify]);

  // 中区标签右键菜单视口边界防溢出与外部点击/ESC 关闭
  useLayoutEffect(() => {
    if (!editorTabMenu || !editorTabMenuRef.current) return;
    const menuEl = editorTabMenuRef.current;
    setEditorTabMenuPos(
      clampMenuPosition(
        {x: editorTabMenu.x, y: editorTabMenu.y},
        {width: menuEl.offsetWidth || 180, height: menuEl.offsetHeight || 160},
        {width: window.innerWidth, height: window.innerHeight},
      ),
    );
  }, [editorTabMenu]);

  useEffect(() => {
    if (!editorTabMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (editorTabMenuRef.current && !editorTabMenuRef.current.contains(event.target as Node)) {
        setEditorTabMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEditorTabMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editorTabMenu]);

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

  useEffect(() => {
    if (!renameDialog || renameDialog.submitting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setRenameDialog(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [renameDialog]);

  useEffect(() => {
    if (!deleteDialog || deleteDialog.submitting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDeleteDialog(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteDialog]);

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

  // 订阅宿主文件监听：刷新树/诊断/视图，并安全同步已打开标签（脏标签绝不覆盖）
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
    editorSessionCacheRef.current.clearAll();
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
      editorSessionCacheRef.current.delete(workspaceKeyRef.current, closing.path);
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

  const handleBatchCloseTabs = useCallback((mode: BatchCloseMode, anchorTabId?: string) => {
    const res = computeBatchCloseTabs(tabsRef.current, activeTabIdRef.current, mode, anchorTabId);
    if (res.closedCount === 0 && res.skippedDirtyCount === 0) return;
    if (res.closedCount > 0) {
      setTabs(res.nextTabs);
      if (res.nextActiveTabId !== activeTabIdRef.current) {
        setActiveTabId(res.nextActiveTabId);
      }
      if (res.closedFilePaths.length > 0) {
        editorSessionCacheRef.current.deletePaths(workspaceKeyRef.current, res.closedFilePaths);
        setExternalChanged(old => {
          let changed = false;
          const next = {...old};
          for (const p of res.closedFilePaths) {
            if (p in next) {
              delete next[p];
              changed = true;
            }
          }
          return changed ? next : old;
        });
      }
    }
    if (res.skippedDirtyCount > 0) {
      notify(
        res.closedCount > 0
          ? `已关闭 ${res.closedCount} 个标签，跳过 ${res.skippedDirtyCount} 个未保存文件`
          : `已跳过 ${res.skippedDirtyCount} 个未保存文件`,
        'ok',
      );
    }
  }, [notify]);

  const handleCopyRelativePath = useCallback(async (relPath: string) => {
    try {
      await navigator.clipboard.writeText(relPath);
      notify(`已复制路径：${relPath}`, 'ok');
    } catch {
      notify(`请手动复制：${relPath}`, 'err');
    }
  }, [notify]);

  const activeTab = useMemo(
    () => tabs.find(t => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const tabDisplayLabels = useMemo(
    () => computeEditorTabDisplayLabels(tabs),
    [tabs],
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
      editorSessionCacheRef.current.delete(workspaceKeyRef.current, path);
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
      if (touchedPaths.length > 0) {
        editorSessionCacheRef.current.deletePaths(workspaceKeyRef.current, touchedPaths);
      }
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

  // 全局快捷键：Ctrl/Cmd+B / I / J / P / S / W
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
        handleToggleLeft();
      } else if (key === 'i') {
        event.preventDefault();
        handleToggleRight();
      } else if (key === 'j') {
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
      } else if (key === 'w') {
        if (activeTabIdRef.current) {
          event.preventDefault();
          closeTab(activeTabIdRef.current);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    closeTab,
    handleSaveFile,
    handleToggleBottom,
    handleToggleLeft,
    handleToggleRight,
    workspace,
  ]);

  const checkIssues = useMemo(() => check?.issues ?? [], [check]);
  const diagnosticsBadgeCount = (check?.errors ?? 0) + (check?.hints ?? 0);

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
  const handleOpenDirectory = useCallback(() => { handlePickWorkspace('directory'); }, [handlePickWorkspace]);
  const handleOpenAuthorKit = useCallback(() => setShowAuthorKitModal(true), []);
  const handleOpenPack = useCallback(() => setShowPackModal(true), []);
  const handleOpenQuickOpen = useCallback(() => setShowQuickOpen(true), []);
  const handleOpenProfileModal = useCallback(() => setShowProfileModal(true), []);
  const handleOpenNewEntity = useCallback((initialDirPath?: string | null) => {
    setNewEntityState({open: true, initialDirPath: initialDirPath ?? null});
  }, []);
  const handleEntityCreated = useCallback(async (primaryFile: string) => {
    await refreshWorkspace();
    await openFile(primaryFile);
  }, [openFile, refreshWorkspace]);
  const handleOpenWorldbookTools = useCallback(() => setShowWorldbookToolsModal(true), []);
  const handleWorldbookToolsAfterWrite = useCallback(async (affectedPaths: string[]) => {
    await reloadOpenFileTabs(affectedPaths.length > 0 ? affectedPaths : undefined);
  }, [reloadOpenFileTabs]);
  const handleRequestRename = useCallback((relPath: string, kind: 'file' | 'directory') => {
    setRenameDialog({
      path: relPath,
      kind,
      nextPath: relPath,
      error: null,
      submitting: false,
    });
  }, []);
  const handleRequestDelete = useCallback((relPath: string, kind: 'file' | 'directory') => {
    const prefix = `${relPath}/`;
    const affectedFiles = (fileTree?.files ?? [])
      .filter(f => f.path === relPath || f.path.startsWith(prefix))
      .map(f => f.path);
    setDeleteDialog({
      path: relPath,
      kind,
      affectedFiles,
      error: null,
      submitting: false,
    });
  }, [fileTree]);

  const handleConfirmRename = useCallback(async () => {
    if (!renameDialog || renameDialog.submitting || !bridge.renamePath) return;
    const nextPath = renameDialog.nextPath.trim();
    if (!nextPath || nextPath === renameDialog.path) {
      setRenameDialog(prev => (prev ? {...prev, error: '请输入与原路径不同的新路径'} : null));
      return;
    }
    setRenameDialog(prev => (prev ? {...prev, submitting: true, error: null} : null));
    try {
      const res = await bridge.renamePath(renameDialog.path, nextPath);
      const tabSync = computeTabsAfterPathRename(
        tabsRef.current,
        activeTabIdRef.current,
        res.from,
        res.to,
      );
      if (tabSync.removedCachePaths.length > 0) {
        editorSessionCacheRef.current.deletePaths(workspaceKeyRef.current, tabSync.removedCachePaths);
        setExternalChanged(prev => {
          const next = {...prev};
          for (const p of tabSync.removedCachePaths) delete next[p];
          return next;
        });
      }
      setTabs(tabSync.nextTabs);
      if (tabSync.nextActiveTabId !== activeTabIdRef.current) {
        setActiveTabId(tabSync.nextActiveTabId);
      }
      setCheck(res.check);
      setRenameDialog(null);
      await refreshWorkspace();
      notify(`已重命名：${res.from} → ${res.to}`, 'ok');
    } catch (error) {
      setRenameDialog(prev =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : '重命名失败',
            }
          : null,
      );
    }
  }, [bridge, notify, refreshWorkspace, renameDialog]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteDialog || deleteDialog.submitting || !bridge.deletePath) return;
    setDeleteDialog(prev => (prev ? {...prev, submitting: true, error: null} : null));
    try {
      const res = await bridge.deletePath(deleteDialog.path);
      const tabSync = computeTabsAfterPathDelete(
        tabsRef.current,
        activeTabIdRef.current,
        res.deletedPaths,
      );
      if (tabSync.removedPaths.length > 0) {
        editorSessionCacheRef.current.deletePaths(workspaceKeyRef.current, tabSync.removedPaths);
        setExternalChanged(prev => {
          const next = {...prev};
          for (const p of tabSync.removedPaths) delete next[p];
          return next;
        });
      }
      setTabs(tabSync.nextTabs);
      if (tabSync.nextActiveTabId !== activeTabIdRef.current) {
        setActiveTabId(tabSync.nextActiveTabId);
      }
      setCheck(res.check);
      setDeleteDialog(null);
      await refreshWorkspace();
      notify(
        res.deletedPaths.length > 1
          ? `已删除目录「${deleteDialog.path}」（共 ${res.deletedPaths.length} 份文件）`
          : `已删除：${deleteDialog.path}`,
        'ok',
      );
    } catch (error) {
      setDeleteDialog(prev =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : '删除失败',
            }
          : null,
      );
    }
  }, [bridge, deleteDialog, notify, refreshWorkspace]);
  const handleTopBarRefresh = useCallback(() => {
    void refreshWorkspace();
    notify('已刷新工作区与诊断', 'ok');
  }, [notify, refreshWorkspace]);
  const handleOpenDiagnostics = useCallback(() => {
    setDockLayout(prev => focusStaticTool(prev, 'diagnostics', 'right'));
  }, []);

  const terminalSessionMap = useMemo(() => {
    const map = new Map<string, TerminalSessionMeta>();
    for (const s of terminalSessions) map.set(s.id, s);
    return map;
  }, [terminalSessions]);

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
  workspaceKeyRef.current = workspaceKey;
  const activeFilePath = activeTab?.kind === 'file' ? activeTab.path : null;

  const shouldPersistEditorSession = useCallback((wsKey: string, filePath: string): boolean => (
    wsKey === workspaceKeyRef.current
    && tabsRef.current.some(t => t.kind === 'file' && t.path === filePath)
  ), []);

  const symbolIndex = useMemo(
    () => buildStudioSymbolIndex(viewSnapshot, fileTree?.files ?? []),
    [viewSnapshot, fileTree],
  );

  const handleSendDiagnosticsToTerminal = useCallback((rawText: string, label?: string) => {
    if (!canTerminal) return;
    const payload = formatDiagnosticPromptForTerminal(rawText);
    if (!payload) return;

    const layout = dockLayoutRef.current;
    const sessions = terminalSessionsRef.current;
    const connectedById = new Map(
      sessions.filter(s => s.status === 'connected').map(s => [s.id, s]),
    );

    const visibleTermIds: string[] = [];
    for (const region of ['bottom', 'right', 'left'] as const) {
      const reg = layout.regions[region];
      if (!reg.visible || !reg.activeTab) continue;
      const tid = parseTerminalSessionId(reg.activeTab);
      if (tid && connectedById.has(tid)) visibleTermIds.push(tid);
    }

    const lastFocused = lastFocusedTerminalIdRef.current;
    let targetId: string | null = null;
    if (lastFocused && visibleTermIds.includes(lastFocused)) {
      targetId = lastFocused;
    } else if (visibleTermIds.length > 0) {
      targetId = visibleTermIds[0];
    } else if (lastFocused && connectedById.has(lastFocused)) {
      targetId = lastFocused;
    } else if (connectedById.size > 0) {
      targetId = [...connectedById.keys()].at(-1) ?? null;
    }

    if (targetId) {
      const tabId = toTerminalDockTabId(targetId);
      const region = findDockTabRegion(layout, tabId);
      if (region) {
        setDockLayout(prev => setActiveDockTab(prev, region, tabId));
      }
      lastFocusedTerminalIdRef.current = targetId;
      const targetTitle = connectedById.get(targetId)?.title ?? '终端';
      const handle = terminalPoolHandleRef.current;
      if (!handle) {
        notify('终端池尚未就绪，请稍后重试', 'err');
        return;
      }
      void handle.writeToSession(targetId, payload).then(ok => {
        if (ok) {
          notify(`已将诊断摘要写入终端「${targetTitle}」（未自动执行）`, 'ok');
        } else {
          notify('写入终端失败：目标终端已退出或不可写', 'err');
        }
      });
      return;
    }

    // 若存在正在启动中的终端，挂载待写入队列并聚焦它
    const startingSession = sessions.find(s => s.status === 'starting');
    if (startingSession) {
      const tabId = toTerminalDockTabId(startingSession.id);
      const region = findDockTabRegion(layout, tabId);
      if (region) {
        setDockLayout(prev => setActiveDockTab(prev, region, tabId));
      }
      pendingTerminalWriteRef.current = {termId: startingSession.id, text: payload, label};
      notify(`终端「${startingSession.title}」启动中，连接后将自动写入诊断摘要`, 'ok');
      return;
    }

    // 尚无存活终端：自动在 preferredTerminalRegion 新建默认 Shell 终端并待连接后写入
    const shellId = terminalProfilesRef.current.find(p => p.id === 'shell')?.id ?? 'shell';
    const newId = handleCreateTerminal(layout.preferredTerminalRegion, shellId);
    pendingTerminalWriteRef.current = {termId: newId, text: payload, label};
    notify('已新建终端，待连接后自动写入诊断摘要（不自动执行）', 'ok');
  }, [canTerminal, handleCreateTerminal, notify]);

  const activeTerminalByRegion = useMemo<Record<DockRegionId, string | null>>(() => {
    const resolve = (region: DockRegionId): string | null => {
      if (!showWorkspacePanels) return null;
      const state = dockLayout.regions[region];
      if (!state.visible || !state.activeTab) return null;
      return parseTerminalSessionId(state.activeTab);
    };
    return {
      left: resolve('left'),
      right: resolve('right'),
      bottom: resolve('bottom'),
    };
  }, [dockLayout, showWorkspacePanels]);

  const renderStaticTool = useCallback((
    toolId: StaticToolId,
    region: DockRegionId,
    active: boolean,
  ) => {
    switch (toolId) {
      case 'semantic':
        return (
          <SemanticPanel
            fileTree={fileTree}
            issues={checkIssues}
            activeFilePath={activeFilePath}
            region={region}
            readonly={Boolean(workspace?.readonly)}
            canWrite={Boolean(capabilities?.canWrite)}
            onOpenFile={handleOpenFile}
            onOpenNewEntity={bridge.createFile || bridge.createFiles ? handleOpenNewEntity : undefined}
            onOpenWorldbookTools={
              bridge.runFormatWorldbook || bridge.runMigrateWorldbook
                ? handleOpenWorldbookTools
                : undefined
            }
            onRequestRename={bridge.renamePath ? handleRequestRename : undefined}
            onRequestDelete={bridge.deletePath ? handleRequestDelete : undefined}
            onCopyPath={handleCopyRelativePath}
          />
        );
      case 'directory':
        return (
          <DirectoryPanel
            fileTree={fileTree}
            issues={checkIssues}
            activeFilePath={activeFilePath}
            region={region}
            readonly={Boolean(workspace?.readonly)}
            canWrite={Boolean(capabilities?.canWrite)}
            onOpenFile={handleOpenFile}
            onOpenNewEntity={bridge.createFile || bridge.createFiles ? handleOpenNewEntity : undefined}
            onOpenWorldbookTools={
              bridge.runFormatWorldbook || bridge.runMigrateWorldbook
                ? handleOpenWorldbookTools
                : undefined
            }
            onRequestRename={bridge.renamePath ? handleRequestRename : undefined}
            onRequestDelete={bridge.deletePath ? handleRequestDelete : undefined}
            onCopyPath={handleCopyRelativePath}
          />
        );
      case 'search':
        return (
          <SearchPanel
            workspaceKey={workspaceKey}
            region={region}
            onOpenFile={handleOpenFile}
          />
        );
      case 'diagnostics':
        return (
          <DiagnosticsPanel
            check={check}
            region={region}
            canTerminal={canTerminal}
            onOpenFile={handleOpenFile}
            onNotify={notify}
            onSendToTerminal={canTerminal ? handleSendDiagnosticsToTerminal : undefined}
          />
        );
      case 'changes':
        return (
          <ChangesPanel
            capabilities={capabilities}
            refreshSeq={refreshSeq}
            workspaceKey={workspaceKey}
            active={active}
            region={region}
            onOpenFile={handleOpenFile}
            onAfterRollback={reloadOpenFileTabs}
            onNotify={notify}
          />
        );
    }
  }, [
    activeFilePath,
    bridge.createFile,
    bridge.createFiles,
    bridge.deletePath,
    bridge.renamePath,
    bridge.runFormatWorldbook,
    bridge.runMigrateWorldbook,
    canTerminal,
    capabilities,
    check,
    checkIssues,
    fileTree,
    handleCopyRelativePath,
    handleOpenFile,
    handleOpenNewEntity,
    handleOpenWorldbookTools,
    handleRequestDelete,
    handleRequestRename,
    handleSendDiagnosticsToTerminal,
    notify,
    refreshSeq,
    reloadOpenFileTabs,
    workspace?.readonly,
    workspaceKey,
  ]);

  const renderTerminalFallback = useCallback((_session: TerminalSessionMeta, _region: DockRegionId) => (
    <TerminalQuickCommandsView onNotify={notify} />
  ), [notify]);

  const handleEditorTabContextMenu = (event: ReactMouseEvent<HTMLDivElement>, tabId: string) => {
    event.preventDefault();
    event.stopPropagation();
    setEditorTabMenu({tabId, x: event.clientX, y: event.clientY});
  };

  const contextMenuEditorTab = editorTabMenu
    ? tabs.find(t => t.id === editorTabMenu.tabId) ?? null
    : null;

  const sharedDockProps = {
    layout: dockLayout,
    capabilities,
    terminalProfiles,
    terminalSessions: terminalSessionMap,
    diagnosticsBadgeCount,
    activeDrag: activeDockDrag,
    onDragStateChange: setActiveDockDrag,
    onSelectTab: handleSelectDockTab,
    onCloseTab: handleCloseDockTab,
    onCollapseRegion: handleCollapseDockRegion,
    onAddOrMoveStaticTool: handleAddOrMoveStaticTool,
    onMoveTab: handleMoveDockTab,
    onCreateTerminal: handleCreateTerminal,
    onRestartTerminal: handleRestartTerminal,
    onOpenProfileModal: handleOpenProfileModal,
    onResetLayout: handleResetDockLayout,
    onRegisterTerminalHost: handleRegisterTerminalHost,
    renderStaticTool,
    renderTerminalFallback,
  };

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
        activeDockDrag={activeDockDrag}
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
        onDropTabToRegion={handleMoveDockTab}
        onClearDockDrag={handleClearDockDrag}
        onOpenView={openView}
        onOpenPack={handleOpenPack}
        onOpenQuickOpen={handleOpenQuickOpen}
        onRefresh={handleTopBarRefresh}
        onOpenDiagnostics={handleOpenDiagnostics}
      />

      <div className="studio-body">
        {showWorkspacePanels && showLeft && (
          <ToolDockRegion region="left" {...sharedDockProps} />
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
                const displayTitle = tabDisplayLabels.get(tab.id) ?? tab.title;
                return (
                  <div
                    key={tab.id}
                    className={isActive ? 'editor-tab active' : 'editor-tab'}
                    onClick={() => setActiveTabId(tab.id)}
                    onMouseDown={e => {
                      if (e.button === 1) e.preventDefault();
                    }}
                    onAuxClick={e => {
                      if (e.button === 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        closeTab(tab.id);
                      }
                    }}
                    onContextMenu={e => handleEditorTabContextMenu(e, tab.id)}
                    title={tab.kind === 'file' ? tab.path : tab.title}
                  >
                    {tab.kind === 'view' ? <LayoutGrid size={13} /> : <FileText size={13} />}
                    <span>{displayTitle}</span>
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
                  <div>从侧栏打开文件，或使用顶栏打开内置作者视图（Ctrl/Cmd+P 快速跳转）。</div>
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
                  workspaceKey={workspaceKey}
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
                  sessionCache={editorSessionCacheRef.current}
                  shouldPersistSession={shouldPersistEditorSession}
                  symbolIndex={symbolIndex}
                  onChange={next => handleFileChange(activeTab.path, next)}
                  onSave={() => { void handleSaveFile(activeTab); }}
                  onFormat={() => { void handleFormatFile(activeTab); }}
                  onOpenFile={handleOpenFile}
                  onNotify={notify}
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
                      files={fileTree?.files ?? []}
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
                    <ContextPreviewView
                      key={workspaceKey}
                      snapshot={viewSnapshot}
                      files={fileTree?.files ?? []}
                    />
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

          {showWorkspacePanels && showBottom && (
            <div className="studio-bottom-dock-slot">
              {renderSeparator('bottom')}
              <ToolDockRegion region="bottom" {...sharedDockProps} />
            </div>
          )}
        </main>

        {showWorkspacePanels && showRight && renderSeparator('right')}
        {showWorkspacePanels && showRight && (
          <ToolDockRegion region="right" {...sharedDockProps} />
        )}
      </div>

      {/* 顶层常驻多实例终端池：与三区同级挂载，跨区迁移与折叠绝不销毁或重启 PTY */}
      <TerminalSessionPool
        sessions={terminalSessions}
        activeTerminalByRegion={activeTerminalByRegion}
        hostElements={terminalHosts}
        capabilities={capabilities}
        theme={theme}
        profilesReady={profilesReady}
        onSessionStatusChange={handleTerminalStatusChange}
        onNotify={notify}
        onPoolReady={handleTerminalPoolReady}
      />

      {editorTabMenu && contextMenuEditorTab && (
        <div
          ref={editorTabMenuRef}
          className="dock-popover-menu"
          role="menu"
          data-editor-tab-menu="true"
          style={{left: editorTabMenuPos.left, top: editorTabMenuPos.top}}
        >
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              const targetId = contextMenuEditorTab.id;
              setEditorTabMenu(null);
              closeTab(targetId);
            }}
          >
            <span className="dock-menu-item-main">
              <X size={13} />
              <span>关闭当前标签</span>
            </span>
          </button>
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              const targetId = contextMenuEditorTab.id;
              setEditorTabMenu(null);
              handleBatchCloseTabs('others', targetId);
            }}
          >
            <span className="dock-menu-item-main">
              <span>关闭其他标签</span>
            </span>
          </button>
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              const targetId = contextMenuEditorTab.id;
              setEditorTabMenu(null);
              handleBatchCloseTabs('right', targetId);
            }}
          >
            <span className="dock-menu-item-main">
              <span>关闭右侧标签</span>
            </span>
          </button>
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              setEditorTabMenu(null);
              handleBatchCloseTabs('all-saved');
            }}
          >
            <span className="dock-menu-item-main">
              <span>关闭全部已保存标签</span>
            </span>
          </button>
          {contextMenuEditorTab.kind === 'file' && (
            <>
              <div className="dropdown-divider" role="separator" />
              <button
                type="button"
                className="dock-menu-item"
                role="menuitem"
                onClick={() => {
                  const targetPath = contextMenuEditorTab.path;
                  setEditorTabMenu(null);
                  void handleCopyRelativePath(targetPath);
                }}
              >
                <span className="dock-menu-item-main">
                  <Copy size={13} />
                  <span>复制相对路径</span>
                </span>
              </button>
            </>
          )}
        </div>
      )}

      {showProfileModal && (
        <TerminalProfileModal
          profiles={terminalProfiles}
          onSaveProfiles={handleSaveTerminalProfiles}
          onClose={() => setShowProfileModal(false)}
          onNotify={notify}
        />
      )}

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
          snapshot={viewSnapshot}
          onSelectFile={handleOpenFile}
          onSelectView={openView}
          onClose={() => setShowQuickOpen(false)}
        />
      )}

      {newEntityState.open && (
        <NewEntityModal
          snapshot={viewSnapshot}
          files={fileTree?.files ?? []}
          initialDirPath={newEntityState.initialDirPath}
          onClose={() => setNewEntityState({open: false, initialDirPath: null})}
          onCreated={handleEntityCreated}
          onNotify={notify}
        />
      )}

      {showWorldbookToolsModal && (
        <WorldbookToolsModal
          workspace={workspace}
          capabilities={capabilities}
          dirtyFileCount={dirtyFileCount}
          onSaveAllDirty={handleSaveAllDirty}
          onAfterWrite={handleWorldbookToolsAfterWrite}
          onClose={() => setShowWorldbookToolsModal(false)}
          onNotify={notify}
        />
      )}

      {renameDialog && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="重命名路径"
          onClick={renameDialog.submitting ? undefined : () => setRenameDialog(null)}
        >
          <div className="modal-card" style={{maxWidth: 480}} onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
                <Pencil size={15} />
                <span>{renameDialog.kind === 'directory' ? '重命名目录' : '重命名文件'}</span>
              </h3>
              <button
                type="button"
                className="btn icon-btn btn-ghost"
                disabled={renameDialog.submitting}
                onClick={() => setRenameDialog(null)}
                aria-label="取消"
              >
                <X size={15} />
              </button>
            </div>
            <div className="muted mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>
              原路径：{renameDialog.path}
            </div>
            <div className="form-field">
              <label className="form-label">新路径（受管工作区内相对路径）</label>
              <input
                type="text"
                className="input mono"
                autoFocus
                value={renameDialog.nextPath}
                disabled={renameDialog.submitting}
                onChange={e =>
                  setRenameDialog(prev => (prev ? {...prev, nextPath: e.target.value, error: null} : null))
                }
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleConfirmRename();
                  }
                }}
              />
            </div>
            {renameDialog.error && (
              <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)', fontSize: 12}}>
                {renameDialog.error}
              </div>
            )}
            <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
              <button
                type="button"
                className="btn"
                disabled={renameDialog.submitting}
                onClick={() => setRenameDialog(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={renameDialog.submitting || !renameDialog.nextPath.trim()}
                onClick={() => {
                  void handleConfirmRename();
                }}
              >
                <span>{renameDialog.submitting ? '重命名中…' : '确认重命名'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteDialog && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="确认删除"
          onClick={deleteDialog.submitting ? undefined : () => setDeleteDialog(null)}
        >
          <div className="modal-card" style={{maxWidth: 480}} onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
                <Trash2 size={15} style={{color: 'var(--err)'}} />
                <span>{deleteDialog.kind === 'directory' ? '确认删除目录' : '确认删除文件'}</span>
              </h3>
              <button
                type="button"
                className="btn icon-btn btn-ghost"
                disabled={deleteDialog.submitting}
                onClick={() => setDeleteDialog(null)}
                aria-label="取消"
              >
                <X size={15} />
              </button>
            </div>
            <div style={{fontSize: 12.5}}>
              确定要删除 <code className="mono">{deleteDialog.path}</code> 吗？删除后可通过「改动」面板快照回滚恢复。
            </div>
            {deleteDialog.kind === 'directory' && deleteDialog.affectedFiles.length > 0 && (
              <div className="card" style={{padding: '8px 10px', maxHeight: 150, overflow: 'auto'}}>
                <div className="muted" style={{fontSize: 11.5, marginBottom: 4}}>
                  将一并删除以下 {deleteDialog.affectedFiles.length} 份受管文件：
                </div>
                {deleteDialog.affectedFiles.slice(0, 30).map(p => (
                  <div key={p} className="mono" style={{fontSize: 11, wordBreak: 'break-all'}}>
                    {p}
                  </div>
                ))}
                {deleteDialog.affectedFiles.length > 30 && (
                  <div className="muted" style={{fontSize: 11}}>
                    …以及其余 {deleteDialog.affectedFiles.length - 30} 份文件
                  </div>
                )}
              </div>
            )}
            {deleteDialog.error && (
              <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)', fontSize: 12}}>
                {deleteDialog.error}
              </div>
            )}
            <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
              <button
                type="button"
                className="btn"
                disabled={deleteDialog.submitting}
                onClick={() => setDeleteDialog(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={deleteDialog.submitting}
                onClick={() => {
                  void handleConfirmDelete();
                }}
              >
                <span>{deleteDialog.submitting ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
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
        <div className={`toast-bar ${toast.tone}`}>
          {toast.msg}
        </div>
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
