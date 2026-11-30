import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {FileText, LayoutGrid, X} from 'lucide-react';
import {useStudioBridge} from './bridge/context';
import type {
  CheckResult,
  FileTreeResult,
  HostCapabilities,
  ViewSnapshot,
  WorkspaceInfo,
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
import {PackModal, UnpackModal} from './components/PackUnpackModals';
import {QuickOpenModal} from './components/QuickOpenModal';
import {WorldTreeView} from './components/views/WorldTreeView';
import {LocalRelationsView} from './components/views/LocalRelationsView';
import {RolesView} from './components/views/RolesView';
import {WhatIfView} from './components/views/WhatIfView';
import {ContextPreviewView} from './components/views/ContextPreviewView';
import {ThemePreviewView} from './components/views/ThemePreviewView';

function initialTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem('ygg-studio-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // 忽略受限存储环境
  }
  return 'dark';
}

export function StudioApp() {
  const bridge = useStudioBridge();

  const [theme, setTheme] = useState<'dark' | 'light'>(initialTheme);
  const [capabilities, setCapabilities] = useState<HostCapabilities | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [fileTree, setFileTree] = useState<FileTreeResult | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [viewSnapshot, setViewSnapshot] = useState<ViewSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [showBottom, setShowBottom] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTabId>('semantic');
  const [rightTab, setRightTab] = useState<RightTabId>('diagnostics');

  const [tabs, setTabs] = useState<StudioTab[]>([
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('view:tree');
  const [relationsEventId, setRelationsEventId] = useState<string | null>(null);

  const [showPackModal, setShowPackModal] = useState(false);
  const [showUnpackModal, setShowUnpackModal] = useState(false);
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

  const refreshWorkspace = useCallback(async () => {
    try {
      const [caps, ws, files, chk, snap] = await Promise.all([
        bridge.capabilities(),
        bridge.getWorkspace(),
        bridge.listFiles(),
        bridge.runCheck(),
        bridge.getViewSnapshot(),
      ]);
      setCapabilities(caps);
      setWorkspace(ws);
      setFileTree(files);
      setCheck(chk);
      setViewSnapshot(snap);
      setLoadError(null);
      setRefreshSeq(n => n + 1);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '加载工作区失败');
    }
  }, [bridge]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // 订阅 M2 / M4 宿主文件监听（若宿主支持）
  useEffect(() => {
    if (!bridge.onFilesChanged) return;
    return bridge.onFilesChanged(() => {
      void refreshWorkspace();
    });
  }, [bridge, refreshWorkspace]);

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
    const fileTabs = tabs.filter((t): t is FileTabItem => t.kind === 'file');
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
    await refreshWorkspace();
  }, [bridge, refreshWorkspace, tabs]);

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
        setShowQuickOpen(v => !v);
      } else if (key === 's') {
        event.preventDefault();
        if (activeTab?.kind === 'file') {
          void handleSaveFile(activeTab);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleSaveFile]);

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

  return (
    <div className="studio-shell">
      <TopBar
        workspace={workspace}
        capabilities={capabilities}
        check={check}
        theme={theme}
        activeViewId={activeTab?.kind === 'view' ? activeTab.viewId : null}
        showLeft={showLeft}
        showRight={showRight}
        showBottom={showBottom}
        onToggleTheme={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
        onToggleLeft={() => setShowLeft(v => !v)}
        onToggleRight={() => setShowRight(v => !v)}
        onToggleBottom={() => setShowBottom(v => !v)}
        onOpenView={openView}
        onOpenPack={() => setShowPackModal(true)}
        onOpenUnpack={() => setShowUnpackModal(true)}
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

              {activeTab?.kind === 'file' && (
                <YamlEditor
                  path={activeTab.path}
                  content={activeTab.content}
                  dirty={activeTab.content !== activeTab.savedContent}
                  readonly={activeTab.readonly || Boolean(workspace?.readonly)}
                  readonlyReason={workspace?.readonlyReason}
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
              <BottomTerminalPanel
                capabilities={capabilities}
                theme={theme}
                onClose={() => setShowBottom(false)}
                onNotify={notify}
              />
            )}
          </main>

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

      {showUnpackModal && (
        <UnpackModal
          onClose={() => setShowUnpackModal(false)}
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
