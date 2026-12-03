import {memo, useEffect, useRef, useState, type DragEvent} from 'react';
import {
  BookDown,
  ChevronDown,
  Clock,
  ExternalLink,
  FileArchive,
  FolderOpen,
  FolderPlus,
  Moon,
  Package,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  Trees,
} from 'lucide-react';
import type {
  CheckResult,
  HostCapabilities,
  RecentWorkspaceItem,
  WorkspaceInfo,
} from '../bridge/types';
import {
  BUILTIN_VIEWS,
  type BuiltinViewId,
  type DockRegionId,
  type DockTabId,
} from '../types/studio';
import {parseDockDragPayload, type DockDragPayload} from './ToolDockRegion';

export interface TopBarProps {
  workspace: WorkspaceInfo | null;
  capabilities: HostCapabilities | null;
  check: CheckResult | null;
  theme: 'dark' | 'light';
  activeViewId: BuiltinViewId | null;
  showLeft: boolean;
  showRight: boolean;
  showBottom: boolean;
  activeDockDrag?: DockDragPayload | null;
  recentWorkspaces?: RecentWorkspaceItem[];
  canSwitchWorkspace?: boolean;
  onOpenNewProject?: () => void;
  onOpenDirectory?: () => void;
  onOpenCard?: () => void;
  onResetDemo?: () => void;
  onOpenRecent?: (item: RecentWorkspaceItem) => void;
  onOpenAuthorKit?: () => void;
  onToggleTheme: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onDropTabToRegion?: (tabId: DockTabId, targetRegion: DockRegionId) => void;
  onClearDockDrag?: () => void;
  onOpenView: (viewId: BuiltinViewId) => void;
  onOpenPack: () => void;
  onOpenQuickOpen: () => void;
  onRefresh: () => void;
  onOpenDiagnostics: () => void;
}

export const TopBar = memo(function TopBar({
  workspace,
  capabilities,
  check,
  theme,
  activeViewId,
  showLeft,
  showRight,
  showBottom,
  activeDockDrag = null,
  recentWorkspaces = [],
  canSwitchWorkspace = false,
  onOpenNewProject,
  onOpenDirectory,
  onOpenCard,
  onResetDemo,
  onOpenRecent,
  onOpenAuthorKit,
  onToggleTheme,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onDropTabToRegion,
  onClearDockDrag,
  onOpenView,
  onOpenPack,
  onOpenQuickOpen,
  onRefresh,
  onOpenDiagnostics,
}: TopBarProps) {
  const [openMenuVisible, setOpenMenuVisible] = useState(false);
  const [dropHoverRegion, setDropHoverRegion] = useState<DockRegionId | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuVisible) return;
    const onPointerDown = (event: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(event.target as Node)) {
        setOpenMenuVisible(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuVisible(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuVisible]);

  useEffect(() => {
    if (!activeDockDrag) setDropHoverRegion(null);
  }, [activeDockDrag]);

  const handleRegionBtnDragOver = (event: DragEvent<HTMLButtonElement>, targetRegion: DockRegionId) => {
    if (!onDropTabToRegion) return;
    const payload = parseDockDragPayload(event.dataTransfer, activeDockDrag);
    if (!payload) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropHoverRegion(prev => (prev === targetRegion ? prev : targetRegion));
  };

  const handleRegionBtnDragLeave = (targetRegion: DockRegionId) => {
    setDropHoverRegion(prev => (prev === targetRegion ? null : prev));
  };

  const handleRegionBtnDrop = (event: DragEvent<HTMLButtonElement>, targetRegion: DockRegionId) => {
    setDropHoverRegion(null);
    const payload = parseDockDragPayload(event.dataTransfer, activeDockDrag);
    onClearDockDrag?.();
    if (!payload || !onDropTabToRegion) return;
    event.preventDefault();
    onDropTabToRegion(payload.tabId, targetRegion);
  };

  const isWebHost = capabilities?.hostKind === 'web';
  const modeLabel = !workspace
    ? '未打开工作区'
    : isWebHost
      ? workspace.storageKind === 'local-directory'
        ? '本地目录'
        : '在线沙盒'
      : workspace.mode === 'card'
        ? '成品卡只读'
        : workspace.readonly
          ? '目录只读'
          : '目录模式';
  const modeBadgeClass = !workspace
    ? 'badge'
    : isWebHost
      ? workspace.storageKind === 'local-directory'
        ? 'badge badge-accent'
        : 'badge badge-info'
      : workspace.mode === 'card' || workspace.readonly
        ? 'badge badge-warn'
        : 'badge badge-accent';

  const errorCount = check?.errors ?? workspace?.summary.errors ?? 0;
  const hintCount = check?.hints ?? workspace?.summary.hints ?? 0;
  const showOpenMenu = Boolean(
    canSwitchWorkspace || onOpenNewProject || onOpenDirectory || onOpenCard || onResetDemo,
  );
  const canUseAuthorKit = Boolean(
    workspace &&
      workspace.mode === 'directory' &&
      !workspace.readonly &&
      capabilities?.canSyncAuthorKit &&
      onOpenAuthorKit,
  );
  const showAuthorKitButton = capabilities?.canSyncAuthorKit !== false;

  return (
    <header className="studio-topbar">
      <div className="topbar-left">
        <span className="topbar-brand">
          <Trees size={16} />
          <span title={workspace?.projectName ?? 'Yggdrasill 作者工坊'}>
            {workspace?.projectName ?? 'Yggdrasill 作者工坊'}
          </span>
        </span>
        <span className={modeBadgeClass}>{modeLabel}</span>
        {showOpenMenu && (
          <div className="topbar-workspace-actions">
            <div className="dropdown-anchor" ref={openMenuRef}>
              <button
                type="button"
                className={openMenuVisible ? 'btn btn-active' : 'btn'}
                onClick={() => setOpenMenuVisible(v => !v)}
                aria-expanded={openMenuVisible}
                aria-haspopup="menu"
                title="新建项目、打开项目目录、打开成品卡或切换最近项目"
              >
                <FolderOpen size={13} />
                <span>打开</span>
                <ChevronDown size={12} />
              </button>
              {openMenuVisible && (
                <div className="dropdown-menu" role="menu">
                  {onOpenNewProject && (
                    <button
                      type="button"
                      className="dropdown-action-item"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuVisible(false);
                        onOpenNewProject();
                      }}
                    >
                      <FolderPlus size={14} />
                      <span>新建项目…</span>
                    </button>
                  )}
                  {onOpenDirectory && (
                    <button
                      type="button"
                      className="dropdown-action-item"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuVisible(false);
                        onOpenDirectory();
                      }}
                    >
                      <FolderOpen size={14} />
                      <span>打开项目目录…</span>
                    </button>
                  )}
                  {onOpenCard && (
                    <button
                      type="button"
                      className="dropdown-action-item"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuVisible(false);
                        onOpenCard();
                      }}
                    >
                      <FileArchive size={14} />
                      <span>打开成品卡…</span>
                    </button>
                  )}
                  {capabilities?.canResetDemo && onResetDemo && (
                    <button
                      type="button"
                      className="dropdown-action-item"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuVisible(false);
                        onResetDemo();
                      }}
                    >
                      <RotateCcw size={14} />
                      <span>重置内置示例（三国演义）</span>
                    </button>
                  )}

                  {!isWebHost && (
                    <>
                      <div className="dropdown-divider" role="separator" />

                      <div className="dropdown-section-label">
                        <Clock size={12} />
                        <span>最近打开</span>
                      </div>
                      {recentWorkspaces.length === 0 ? (
                        <div className="dropdown-empty">暂无最近打开的项目</div>
                      ) : (
                        recentWorkspaces.map(item => (
                          <button
                            key={`${item.mode}:${item.path}`}
                            type="button"
                            className="dropdown-item"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuVisible(false);
                              onOpenRecent?.(item);
                            }}
                            title={item.path}
                          >
                            <div className="dropdown-item-head">
                              <span className="dropdown-item-name">{item.name}</span>
                              <span className={item.mode === 'card' ? 'badge badge-warn' : 'badge badge-accent'}>
                                {item.mode === 'card' ? '成品卡（将解包）' : '目录'}
                              </span>
                            </div>
                            <div className="dropdown-item-path mono">{item.path}</div>
                          </button>
                        ))
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {workspace && (
          <>
            <span className="badge topbar-stat-badge" title="角色组总数">角色 {workspace.summary.groups}</span>
            <span className="badge topbar-stat-badge" title="预设事件总数">事件 {workspace.summary.events}</span>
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
          className="btn topbar-action-btn"
          disabled={!workspace}
          onClick={onOpenQuickOpen}
          title="快速打开文件或视图（Ctrl/Cmd+P）"
        >
          <Search size={13} />
          <span>快速打开</span>
        </button>
        {showAuthorKitButton && (
          <button
            type="button"
            className="btn topbar-action-btn"
            disabled={!canUseAuthorKit}
            onClick={() => onOpenAuthorKit?.()}
            title="一键拉取最新 Yggdrasill 作者 Skill 与作者指南到当前项目目录"
          >
            <BookDown size={13} />
            <span>Skill 与指南</span>
          </button>
        )}
        <button
          type="button"
          className="btn topbar-action-btn"
          disabled={!workspace || !capabilities?.canPack}
          onClick={onOpenPack}
          title={capabilities?.canPack ? '将当前项目打包为酒馆角色卡' : '当前模式不支持直接打包'}
        >
          <Package size={13} />
          <span>打包角色卡</span>
        </button>
        {capabilities?.desktopDownloadUrl && (
          <a
            className="btn btn-ghost topbar-action-btn topbar-desktop-link"
            href={capabilities.desktopDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="下载 Yggdrasill Studio 桌面版（离线完整版，支持常驻终端与后台监听）"
          >
            <ExternalLink size={13} />
            <span>桌面版</span>
          </a>
        )}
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
          className={showLeft ? 'btn icon-btn btn-active topbar-dock-drop-btn' : 'btn icon-btn topbar-dock-drop-btn'}
          data-dock-toggle="left"
          data-drop-target={dropHoverRegion === 'left' ? 'true' : undefined}
          onClick={onToggleLeft}
          onDragOver={e => handleRegionBtnDragOver(e, 'left')}
          onDragLeave={() => handleRegionBtnDragLeave('left')}
          onDrop={e => handleRegionBtnDrop(e, 'left')}
          title="显示/隐藏左侧栏（Ctrl/Cmd+B，支持拖入工具或终端标签）"
        >
          <PanelLeft size={14} />
        </button>
        <button
          type="button"
          className={showRight ? 'btn icon-btn btn-active topbar-dock-drop-btn' : 'btn icon-btn topbar-dock-drop-btn'}
          data-dock-toggle="right"
          data-drop-target={dropHoverRegion === 'right' ? 'true' : undefined}
          onClick={onToggleRight}
          onDragOver={e => handleRegionBtnDragOver(e, 'right')}
          onDragLeave={() => handleRegionBtnDragLeave('right')}
          onDrop={e => handleRegionBtnDrop(e, 'right')}
          title="显示/隐藏右侧栏（Ctrl/Cmd+I，支持拖入工具或终端标签）"
        >
          <PanelRight size={14} />
        </button>
        <button
          type="button"
          className={showBottom ? 'btn icon-btn btn-active topbar-dock-drop-btn' : 'btn icon-btn topbar-dock-drop-btn'}
          data-dock-toggle="bottom"
          data-drop-target={dropHoverRegion === 'bottom' ? 'true' : undefined}
          onClick={onToggleBottom}
          onDragOver={e => handleRegionBtnDragOver(e, 'bottom')}
          onDragLeave={() => handleRegionBtnDragLeave('bottom')}
          onDrop={e => handleRegionBtnDrop(e, 'bottom')}
          title="显示/隐藏底部栏（Ctrl/Cmd+J，支持拖入工具或终端标签）"
        >
          <PanelBottom size={14} />
        </button>
      </div>
    </header>
  );
});
