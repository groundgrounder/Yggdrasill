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
import type {
  CheckResult,
  CreateProjectResult,
  FileTreeResult,
  HostCapabilities,
  RecentWorkspaceItem,
  SyncAuthorKitResult,
  ViewSnapshot,
  WorkspaceInfo,
  WorkspaceMode,
} from './bridge/types';
import {
  BUILTIN_VIEWS,
  type BuiltinViewId,
  type FileTabItem,
  type LeftTabId,
  type RightTabId,
  type StudioTab,
} from './types/studio';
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

interface ExternalChangeState {
  content: string;
  sha256: string;
  readonly: boolean;
  deleted?: boolean;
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

export function StudioApp() {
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
  const [relationsEventId, setRelationsEventId] = useState<string | null>(null);
  const [externalChanged, setExternalChanged] = useState<Record<string, ExternalChangeState>>({});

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
    try {
      const [caps, ws] = await Promise.all([
        bridge.capabilities(),
        bridge.getWorkspace(),
      ]);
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
      setFileTree(files);
      setCheck(chk);
      setViewSnapshot(snap);
      setRefreshSeq(n => n + 1);
    } catch (error) {
      setWorkspaceLoaded(true);
      setLoadError(error instanceof Error ? error.message : '加载工作区失败');
    }
  }, [bridge, loadRecentWorkspaces]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // 订阅 M2 / M4 宿主文件监听：刷新树/诊断/视图，并安全同步已打开标签（脏标签绝不覆盖）
  const syncExternalChanges = useCallback(async (changedPaths: string[]) => {
    await refreshWorkspace();

    const openFiles = tabsRef.current.filter((t): t is FileTabItem => t.kind === 'file');
    if (openFiles.length === 0) return;

    const changedSet = changedPaths.length > 0 ? new Set(changedPaths) : null;
    const targets = changedSet
      ? openFiles.filter(tab => changedSet.has(tab.path))
      : openFiles;
    if (targets.length === 0) return;

    const results = await Promise.all(
      targets.map(async tab => {
        try {
          const data = await bridge.readFile(tab.path);
          return {path: tab.path, ok: true as const, data};
        } catch {
          return {path: tab.path, ok: false as const};
        }
      }),
    );

    const dirtyUpdates: Record<string, ExternalChangeState> = {};
    const clearedPaths: string[] = [];

    setTabs(prev =>
      prev.map(tab => {
        if (tab.kind !== 'file') return tab;
        const entry = results.find(r => r.path === tab.path);
        if (!entry) return tab;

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
          return tab;
        }

        if (entry.data.sha256 === tab.sha256) {
          clearedPaths.push(tab.path);
          return tab;
        }

        if (isDirty) {
          dirtyUpdates[tab.path] = {
            content: entry.data.content,
            sha256: entry.data.sha256,
            readonly: entry.data.readonly,
          };
          return tab;
        }

        clearedPaths.push(tab.path);
        return {
          ...tab,
          content: entry.data.content,
          savedContent: entry.data.content,
          sha256: entry.data.sha256,
          readonly: entry.data.readonly,
        };
      }),
    );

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
    setTabs([{id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'}]);
    setActiveTabId('view:tree');
    setRelationsEventId(null);
    setExternalChanged({});
  }, []);

  const handlePickWorkspace = useCallback(async (mode: WorkspaceMode) => {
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

  const handleTriggerOpenCard = useCallback(async () => {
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
  }, [bridge, notify]);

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

  const handleOpenRecent = useCallback(async (item: RecentWorkspaceItem) => {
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
    const existing = tabs.find(t => t.kind === 'file' && t.path === relPath);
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

    try {
      const data = await bridge.readFile(relPath);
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
      notify(error instanceof Error ? error.message : `无法打开文件：${relPath}`, 'err');
    }
  }, [bridge, notify, tabs]);

  const closeTab = useCallback((tabId: string) => {
    setTabs(prev => {
      const idx = prev.findIndex(t => t.id === tabId);
      if (idx === -1) return prev;
      const closing = prev[idx];
      if (closing?.kind === 'file') {
        setExternalChanged(old => {
          if (!old[closing.path]) return old;
          const next = {...old};
          delete next[closing.path];
          return next;
        });
      }
      const next = prev.filter(t => t.id !== tabId);
      if (activeTabId === tabId) {
        const fallback = next[Math.max(0, idx - 1)] ?? next[0];
        setActiveTabId(fallback ? fallback.id : '');
      }
      return next;
    });
  }, [activeTabId]);

  const activeTab = useMemo(
    () => tabs.find(t => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const handleFileChange = useCallback((path: string, nextContent: string) => {
    setTabs(prev =>
      prev.map(t => (t.kind === 'file' && t.path === path ? {...t, content: nextContent} : t)),
    );
  }, []);

  const handleReloadExternal = useCallback(async (path: string) => {
    try {
      const data = await bridge.readFile(path);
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
      notify(error instanceof Error ? error.message : '重新载入失败', 'err');
    }
  }, [bridge, notify]);

  const handleKeepLocal = useCallback((path: string) => {
    const ext = externalChanged[path];
    if (ext && !ext.deleted && ext.sha256) {
      setTabs(prev =>
        prev.map(t =>
          t.kind === 'file' && t.path === path
            ? {...t, sha256: ext.sha256}
            : t,
        ),
      );
    }
    setExternalChanged(prev => {
      const next = {...prev};
      delete next[path];
      return next;
    });
    notify('已保留本地编辑内容（可按 Ctrl/Cmd+S 覆盖保存）', 'ok');
  }, [externalChanged, notify]);

  const handleSaveFile = useCallback(async (tab: FileTabItem) => {
    if (tab.readonly || tab.content === tab.savedContent) return;
    setSavingPath(tab.path);
    try {
      const res = await bridge.writeFile(tab.path, tab.content, tab.sha256);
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
      setWorkspace(ws);
      setViewSnapshot(snap);
      setRefreshSeq(n => n + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : '保存失败', 'err');
    } finally {
      setSavingPath(null);
    }
  }, [bridge, notify]);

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

  const reloadOpenFileTabs = useCallback(async () => {
    const fileTabs = tabsRef.current.filter((t): t is FileTabItem => t.kind === 'file');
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
    setTabs(prev =>
      prev
        .filter(t => t.kind !== 'file' || refreshed.get(t.path) !== null)
        .map(t => {
          if (t.kind !== 'file') return t;
          const info = refreshed.get(t.path);
          if (!info) return t;
          return {...t, content: info.content, savedContent: info.content, sha256: info.sha256, readonly: info.readonly};
        }),
    );
    setExternalChanged({});
    await refreshWorkspace();
  }, [bridge, refreshWorkspace]);

  // 全局快捷键：Ctrl/Cmd+B / I / J / P / S
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'b') {
        event.preventDefault();
        setShowLeft(v => !v);
      } else if (key === 'i') {
        event.preventDefault();
        setShowRight(v => !v);
      } else if (key === 'j') {
        event.preventDefault();
        setShowBottom(v => !v);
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
  }, [activeTab, handleSaveFile, workspace]);

  const activeFileIssues = useMemo(() => {
    if (!activeTab || activeTab.kind !== 'file' || !check) return [];
    return check.issues.filter(item => {
      const mapped = item.项目路径 || (item.文件?.startsWith('世界书/') ? item.文件 : `世界书/${item.文件}`);
      return mapped === activeTab.path;
    });
  }, [activeTab, check]);

  const inspectRelations = useCallback((eventId: string) => {
    setRelationsEventId(eventId);
    openView('relations');
  }, [openView]);

  const canSwitchWorkspace = Boolean(capabilities?.canPickDirectory && bridge.pickWorkspace);
  const canCreateProject = Boolean(capabilities?.canCreateProject && bridge.createProject);
  const canOpenCard = Boolean(capabilities?.canUnpack);
  const canSyncAuthorKit = Boolean(capabilities?.canSyncAuthorKit && bridge.syncAuthorKit);
  const activeExternalChange = activeTab?.kind === 'file' ? externalChanged[activeTab.path] : undefined;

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
        onOpenNewProject={canCreateProject ? () => setShowNewProjectModal(true) : undefined}
        onOpenDirectory={canSwitchWorkspace ? () => { void handlePickWorkspace('directory'); } : undefined}
        onOpenCard={canOpenCard ? () => { void handleTriggerOpenCard(); } : undefined}
        onOpenRecent={bridge.openWorkspacePath || canOpenCard ? item => { void handleOpenRecent(item); } : undefined}
        onOpenAuthorKit={canSyncAuthorKit ? () => setShowAuthorKitModal(true) : undefined}
        onToggleTheme={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
        onToggleLeft={() => setShowLeft(v => !v)}
        onToggleRight={() => setShowRight(v => !v)}
        onToggleBottom={() => setShowBottom(v => !v)}
        onOpenView={openView}
        onOpenPack={() => setShowPackModal(true)}
        onOpenQuickOpen={() => setShowQuickOpen(true)}
        onRefresh={() => {
          void refreshWorkspace();
          notify('已刷新工作区与诊断', 'ok');
        }}
        onOpenDiagnostics={() => {
          setShowRight(true);
          setRightTab('diagnostics');
        }}
      />

      {loadError ? (
        <div className="empty-state" style={{flex: 1, justifyContent: 'center'}}>
          <strong style={{color: 'var(--err)'}}>工作区连接失败</strong>
          <div className="muted">{loadError}</div>
          <button type="button" className="btn btn-primary" onClick={() => { void refreshWorkspace(); }}>
            重试连接
          </button>
        </div>
      ) : workspaceLoaded && !workspace ? (
        <div className="studio-body">
          <main className="studio-main-column">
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
                      onClick={() => setShowNewProjectModal(true)}
                    >
                      <FolderPlus size={14} />
                      <span>新建项目</span>
                    </button>
                  )}
                  {canSwitchWorkspace && (
                    <button
                      type="button"
                      className={canCreateProject ? 'btn' : 'btn btn-primary'}
                      onClick={() => { void handlePickWorkspace('directory'); }}
                    >
                      <FolderOpen size={14} />
                      <span>打开项目目录</span>
                    </button>
                  )}
                  {canOpenCard && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => { void handleTriggerOpenCard(); }}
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
                          onClick={() => { void handleOpenRecent(item); }}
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

            {showBottom && (
              <>
                {renderSeparator('bottom')}
                <BottomTerminalPanel
                  capabilities={capabilities}
                  theme={theme}
                  onClose={() => setShowBottom(false)}
                  onNotify={notify}
                />
              </>
            )}
          </main>
        </div>
      ) : (
        <div className="studio-body">
          {showLeft && (
            <LeftSidebar
              fileTree={fileTree}
              issues={check?.issues ?? []}
              activeFilePath={activeTab?.kind === 'file' ? activeTab.path : null}
              activeTab={leftTab}
              onChangeTab={setLeftTab}
              onOpenFile={(p, line) => { void openFile(p, line); }}
            />
          )}

          {showLeft && renderSeparator('left')}

          <main className="studio-main-column">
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

              {activeTab?.kind === 'view' && activeTab.viewId === 'tree' && (
                <WorldTreeView
                  snapshot={viewSnapshot}
                  onOpenFile={p => { void openFile(p); }}
                  onInspectRelations={inspectRelations}
                  onNotify={notify}
                />
              )}

              {activeTab?.kind === 'view' && activeTab.viewId === 'relations' && (
                <LocalRelationsView
                  snapshot={viewSnapshot}
                  initialEventId={relationsEventId}
                  onOpenFile={p => { void openFile(p); }}
                />
              )}

              {activeTab?.kind === 'view' && activeTab.viewId === 'roles' && (
                <RolesView
                  snapshot={viewSnapshot}
                  onOpenFile={p => { void openFile(p); }}
                />
              )}

              {activeTab?.kind === 'view' && activeTab.viewId === 'whatif' && (
                <WhatIfView
                  snapshot={viewSnapshot}
                  onInspectRelations={inspectRelations}
                />
              )}

              {activeTab?.kind === 'view' && activeTab.viewId === 'context' && (
                <ContextPreviewView snapshot={viewSnapshot} />
              )}

              {activeTab?.kind === 'view' && activeTab.viewId === 'themes' && (
                <ThemePreviewView onOpenFile={p => { void openFile(p); }} />
              )}
            </div>

            {showBottom && (
              <>
                {renderSeparator('bottom')}
                <BottomTerminalPanel
                  capabilities={capabilities}
                  theme={theme}
                  onClose={() => setShowBottom(false)}
                  onNotify={notify}
                />
              </>
            )}
          </main>

          {showRight && renderSeparator('right')}
          {showRight && (
            <RightSidebar
              activeTab={rightTab}
              check={check}
              capabilities={capabilities}
              refreshSeq={refreshSeq}
              onChangeTab={setRightTab}
              onOpenFile={(p, line) => { void openFile(p, line); }}
              onAfterRollback={reloadOpenFileTabs}
              onNotify={notify}
            />
          )}
        </div>
      )}

      {showPackModal && (
        <PackModal
          workspace={workspace}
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
          onSelectFile={p => { void openFile(p); }}
          onSelectView={openView}
          onClose={() => setShowQuickOpen(false)}
        />
      )}

      {toast && (
        <div className={`toast-bar ${toast.tone}`}>{toast.msg}</div>
      )}
    </div>
  );
}

export default StudioApp;
