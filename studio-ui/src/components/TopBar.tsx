import {useEffect, useRef, useState} from 'react';
import {
  ChevronDown,
  Clock,
  FileArchive,
  FolderOpen,
  Moon,
  Package,
  PackageOpen,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Sun,
  Trees,
} from 'lucide-react';
import type {
  CheckResult,
  HostCapabilities,
  RecentWorkspaceItem,
  WorkspaceInfo,
  WorkspaceMode,
} from '../bridge/types';
import {BUILTIN_VIEWS, type BuiltinViewId} from '../types/studio';

export interface TopBarProps {
  workspace: WorkspaceInfo | null;
  capabilities: HostCapabilities | null;
  check: CheckResult | null;
  theme: 'dark' | 'light';
  activeViewId: BuiltinViewId | null;
  showLeft: boolean;
  showRight: boolean;
  showBottom: boolean;
  recentWorkspaces?: RecentWorkspaceItem[];
  canSwitchWorkspace?: boolean;
  onPickWorkspace?: (mode: WorkspaceMode) => void;
  onOpenRecent?: (item: RecentWorkspaceItem) => void;
  onToggleTheme: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onOpenView: (viewId: BuiltinViewId) => void;
  onOpenPack: () => void;
  onOpenUnpack: () => void;
  onOpenQuickOpen: () => void;
  onRefresh: () => void;
  onOpenDiagnostics: () => void;
}

export function TopBar({
  workspace,
  capabilities,
  check,
  theme,
  activeViewId,
  showLeft,
  showRight,
  showBottom,
  recentWorkspaces = [],
  canSwitchWorkspace = false,
  onPickWorkspace,
  onOpenRecent,
  onToggleTheme,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onOpenView,
  onOpenPack,
  onOpenUnpack,
  onOpenQuickOpen,
  onRefresh,
  onOpenDiagnostics,
}: TopBarProps) {
  const [recentOpen, setRecentOpen] = useState(false);
  const recentMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!recentOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (recentMenuRef.current && !recentMenuRef.current.contains(event.target as Node)) {
        setRecentOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [recentOpen]);

  const modeLabel = !workspace
    ? '未打开工作区'
    : workspace.mode === 'card'
      ? '成品卡只读'
      : workspace.readonly
        ? '目录只读'
        : '目录模式';
  const modeBadgeClass = !workspace
    ? 'badge'
    : workspace.mode === 'card' || workspace.readonly
      ? 'badge badge-warn'
      : 'badge badge-accent';

  const errorCount = check?.errors ?? workspace?.summary.errors ?? 0;
  const hintCount = check?.hints ?? workspace?.summary.hints ?? 0;
  const showWorkspacePickers = Boolean(capabilities?.canPickDirectory && canSwitchWorkspace && onPickWorkspace);

  return (
    <header className="studio-topbar">
      <div className="topbar-left">
        <span className="topbar-brand">
          <Trees size={16} />
          <span>{workspace?.projectName ?? 'Yggdrasill 作者工坊'}</span>
        </span>
        <span className={modeBadgeClass}>{modeLabel}</span>
        {showWorkspacePickers && (
          <div className="topbar-workspace-actions">
            <button
              type="button"
              className="btn"
              onClick={() => onPickWorkspace?.('directory')}
              title="打开本地世界书或项目目录"
            >
              <FolderOpen size={13} />
              <span>打开目录</span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onPickWorkspace?.('card')}
              title="以只读方式打开世界树成品卡（JSON / PNG）"
            >
              <FileArchive size={13} />
              <span>打开成品卡</span>
            </button>
            <div className="dropdown-anchor" ref={recentMenuRef}>
              <button
                type="button"
                className={recentOpen ? 'btn btn-active' : 'btn'}
                onClick={() => setRecentOpen(v => !v)}
                title="最近打开的世界书与成品卡"
              >
                <Clock size={13} />
                <span>最近</span>
                <ChevronDown size={12} />
              </button>
              {recentOpen && (
                <div className="dropdown-menu">
                  {recentWorkspaces.length === 0 ? (
                    <div className="dropdown-empty">暂无最近打开的项目</div>
                  ) : (
                    recentWorkspaces.map(item => (
                      <button
                        key={`${item.mode}:${item.path}`}
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setRecentOpen(false);
                          onOpenRecent?.(item);
                        }}
                        title={item.path}
                      >
                        <div className="dropdown-item-head">
                          <span className="dropdown-item-name">{item.name}</span>
                          <span className={item.mode === 'card' ? 'badge badge-warn' : 'badge badge-accent'}>
                            {item.mode === 'card' ? '成品卡' : '目录'}
                          </span>
                        </div>
                        <div className="dropdown-item-path mono">{item.path}</div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {workspace && (
          <>
            <span className="badge" title="角色组总数">角色 {workspace.summary.groups}</span>
            <span className="badge" title="预设事件总数">事件 {workspace.summary.events}</span>
            <button
              type="button"
              className={errorCount > 0 ? 'badge badge-err' : 'badge badge-accent'}
              style={{cursor: 'pointer'}}
              onClick={onOpenDiagnostics}
              title="点击查看实时诊断"
            >
              错误 {errorCount}
            </button>
            <button
              type="button"
              className={hintCount > 0 ? 'badge badge-warn' : 'badge'}
              style={{cursor: 'pointer'}}
              onClick={onOpenDiagnostics}
              title="点击查看提示列表"
            >
              提示 {hintCount}
            </button>
          </>
        )}
      </div>

      <div className="topbar-center">
        {workspace && BUILTIN_VIEWS.map(view => (
          <button
            key={view.id}
            type="button"
            className={activeViewId === view.id ? 'btn btn-active' : 'btn btn-ghost'}
            onClick={() => onOpenView(view.id)}
            title={view.title}
          >
            {view.short}
          </button>
        ))}
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="btn"
          disabled={!workspace}
          onClick={onOpenQuickOpen}
          title="快速打开文件或视图（Ctrl/Cmd+P）"
        >
          <Search size={13} />
          <span>快开</span>
        </button>
        <button
          type="button"
          className="btn"
          disabled={!workspace || !capabilities?.canPack}
          onClick={onOpenPack}
          title={capabilities?.canPack ? '将当前项目打包为酒馆角色卡' : '当前模式不支持直接打包'}
        >
          <Package size={13} />
          <span>打包角色卡</span>
        </button>
        <button
          type="button"
          className="btn"
          disabled={!capabilities?.canUnpack}
          onClick={onOpenUnpack}
          title="将世界树成品卡解包还原到本地目录"
        >
          <PackageOpen size={13} />
          <span>解包角色卡</span>
        </button>
        <button
          type="button"
          className="btn icon-btn"
          disabled={!workspace}
          onClick={onRefresh}
          title="刷新工作区与诊断"
        >
          <RefreshCw size={14} />
        </button>
        <button
          type="button"
          className="btn icon-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换浅色主题' : '切换暗色主题'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <button
          type="button"
          className={showLeft ? 'btn icon-btn btn-active' : 'btn icon-btn'}
          onClick={onToggleLeft}
          title="显示/隐藏左侧栏（Ctrl/Cmd+B）"
        >
          <PanelLeft size={14} />
        </button>
        <button
          type="button"
          className={showRight ? 'btn icon-btn btn-active' : 'btn icon-btn'}
          onClick={onToggleRight}
          title="显示/隐藏右侧栏（Ctrl/Cmd+I）"
        >
          <PanelRight size={14} />
        </button>
        <button
          type="button"
          className={showBottom ? 'btn icon-btn btn-active' : 'btn icon-btn'}
          onClick={onToggleBottom}
          title="显示/隐藏底部终端栏（Ctrl/Cmd+J）"
        >
          <PanelBottom size={14} />
        </button>
      </div>
    </header>
  );
}
