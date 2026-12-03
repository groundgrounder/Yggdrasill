import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderTree,
  GitCompare,
  Layers,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Settings2,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import type {HostCapabilities, TerminalProfile} from '../bridge/types';
import {
  STATIC_TOOL_DEFS,
  type DockLayoutState,
  type DockRegionId,
  type DockTabId,
  type StaticToolId,
  type TerminalSessionMeta,
} from '../types/studio';
import {
  findDockTabRegion,
  parseStaticToolId,
  parseTerminalSessionId,
  toStaticDockTabId,
} from '../utils/dockLayout';
import {clampMenuPosition, computePopoverPosition} from '../utils/floatingMenu';

export const DOCK_DRAG_MIME = 'application/x-ygg-dock-tab';

export interface DockDragPayload {
  tabId: DockTabId;
  fromRegion: DockRegionId;
}

export function serializeDockDragPayload(payload: DockDragPayload): string {
  return JSON.stringify(payload);
}

export function parseDockDragPayload(
  dataTransfer: Pick<DataTransfer, 'getData'> | null | undefined,
  fallback: DockDragPayload | null,
): DockDragPayload | null {
  try {
    const raw = dataTransfer?.getData(DOCK_DRAG_MIME);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DockDragPayload>;
      if (
        typeof parsed?.tabId === 'string' &&
        (parsed.fromRegion === 'left' || parsed.fromRegion === 'right' || parsed.fromRegion === 'bottom')
      ) {
        return {tabId: parsed.tabId as DockTabId, fromRegion: parsed.fromRegion};
      }
    }
  } catch {
    // 受限 WebView 在 dragover 期间可能无法读取自定义 MIME，回退至 ref
  }
  return fallback;
}

export interface ToolDockRegionProps {
  region: DockRegionId;
  layout: DockLayoutState;
  capabilities: HostCapabilities | null;
  terminalProfiles: ReadonlyArray<TerminalProfile>;
  terminalSessions: ReadonlyMap<string, TerminalSessionMeta>;
  diagnosticsBadgeCount?: number;
  activeDrag: DockDragPayload | null;
  onDragStateChange: (payload: DockDragPayload | null) => void;
  onSelectTab: (region: DockRegionId, tabId: DockTabId) => void;
  onCloseTab: (tabId: DockTabId) => void;
  onCollapseRegion: (region: DockRegionId) => void;
  onAddOrMoveStaticTool: (toolId: StaticToolId, region: DockRegionId) => void;
  onMoveTab: (tabId: DockTabId, targetRegion: DockRegionId, targetIndex?: number) => void;
  onCreateTerminal: (region: DockRegionId, profileId: string) => void;
  onRestartTerminal: (termId: string) => void;
  onOpenProfileModal: () => void;
  onResetLayout: () => void;
  onRegisterTerminalHost: (region: DockRegionId, el: HTMLDivElement | null) => void;
  renderStaticTool: (toolId: StaticToolId, region: DockRegionId, active: boolean) => ReactNode;
  renderTerminalFallback: (session: TerminalSessionMeta, region: DockRegionId) => ReactNode;
}

const REGION_META: Record<
  DockRegionId,
  {label: string; moveLabel: string; collapseTitle: string}
> = {
  left: {label: '左侧栏', moveLabel: '移至左侧栏', collapseTitle: '收起左侧栏（Ctrl/Cmd+B）'},
  right: {label: '右侧栏', moveLabel: '移至右侧栏', collapseTitle: '收起右侧栏（Ctrl/Cmd+I）'},
  bottom: {label: '底部栏', moveLabel: '移至底部栏', collapseTitle: '收起底部栏（Ctrl/Cmd+J）'},
};

function renderStaticToolIcon(toolId: StaticToolId) {
  switch (toolId) {
    case 'semantic':
      return <Layers size={13} />;
    case 'directory':
      return <FolderTree size={13} />;
    case 'search':
      return <Search size={13} />;
    case 'diagnostics':
      return <ShieldAlert size={13} />;
    case 'changes':
      return <GitCompare size={13} />;
  }
}

function renderCollapseIcon(region: DockRegionId) {
  if (region === 'left') return <ChevronLeft size={13} />;
  if (region === 'right') return <ChevronRight size={13} />;
  return <ChevronDown size={13} />;
}

function renderMoveIcon(target: DockRegionId) {
  if (target === 'left') return <ArrowLeftToLine size={13} />;
  if (target === 'right') return <ArrowRightToLine size={13} />;
  return <ArrowDownToLine size={13} />;
}

interface ContextMenuState {
  tabId: DockTabId;
  x: number;
  y: number;
}

export const ToolDockRegion = memo(function ToolDockRegion({
  region,
  layout,
  capabilities,
  terminalProfiles,
  terminalSessions,
  diagnosticsBadgeCount = 0,
  activeDrag,
  onDragStateChange,
  onSelectTab,
  onCloseTab,
  onCollapseRegion,
  onAddOrMoveStaticTool,
  onMoveTab,
  onCreateTerminal,
  onRestartTerminal,
  onOpenProfileModal,
  onResetLayout,
  onRegisterTerminalHost,
  renderStaticTool,
  renderTerminalFallback,
}: ToolDockRegionProps) {
  const regionState = layout.regions[region];
  const isWebHost = capabilities?.hostKind === 'web';
  const canTerminal = Boolean(capabilities?.canTerminal);
  const canManageProfiles = canTerminal;

  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{left: number; top: number}>({left: 8, top: 8});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{left: number; top: number}>({left: 8, top: 8});
  const [isRegionDropTarget, setIsRegionDropTarget] = useState(false);
  const [tabDropIndicator, setTabDropIndicator] = useState<{
    tabId: DockTabId;
    edge: 'before' | 'after';
  } | null>(null);

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const terminalHostRef = useRef<HTMLDivElement | null>(null);

  // 注册终端 DOM 挂载宿主，卸载时清空
  useEffect(() => {
    onRegisterTerminalHost(region, terminalHostRef.current);
    return () => {
      onRegisterTerminalHost(region, null);
    };
  }, [region, onRegisterTerminalHost]);

  // 计算并夹紧 `+` 菜单定位，确保不溢出视口
  useLayoutEffect(() => {
    if (!addMenuOpen || !addButtonRef.current || !addMenuRef.current) return;
    const trigger = addButtonRef.current.getBoundingClientRect();
    const menuEl = addMenuRef.current;
    const pos = computePopoverPosition(
      {left: trigger.left, top: trigger.top, right: trigger.right, bottom: trigger.bottom},
      {width: menuEl.offsetWidth || 230, height: menuEl.offsetHeight || 280},
      {width: window.innerWidth, height: window.innerHeight},
    );
    setAddMenuPos(pos);
  }, [addMenuOpen, terminalProfiles.length, layout]);

  // 计算并夹紧右键菜单定位，确保不溢出视口
  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const menuEl = contextMenuRef.current;
    const pos = clampMenuPosition(
      {x: contextMenu.x, y: contextMenu.y},
      {width: menuEl.offsetWidth || 180, height: menuEl.offsetHeight || 160},
      {width: window.innerWidth, height: window.innerHeight},
    );
    setContextMenuPos(pos);
  }, [contextMenu]);

  // 点击外部或按 Esc 关闭菜单
  useEffect(() => {
    if (!addMenuOpen && !contextMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (addMenuOpen) {
        const insideMenu = addMenuRef.current?.contains(target);
        const insideBtn = addButtonRef.current?.contains(target);
        if (!insideMenu && !insideBtn) setAddMenuOpen(false);
      }
      if (contextMenu) {
        const insideCtx = contextMenuRef.current?.contains(target);
        if (!insideCtx) setContextMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAddMenuOpen(false);
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [addMenuOpen, contextMenu]);

  const handleTabStripWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = tabListRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  };

  const handleTabDragStart = (event: DragEvent<HTMLDivElement>, tabId: DockTabId) => {
    const payload: DockDragPayload = {tabId, fromRegion: region};
    onDragStateChange(payload);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData(DOCK_DRAG_MIME, serializeDockDragPayload(payload));
      event.dataTransfer.setData('text/plain', tabId);
    } catch {
      // 忽略受限数据传递异常
    }
  };

  const handleTabDragEnd = () => {
    onDragStateChange(null);
    setIsRegionDropTarget(false);
    setTabDropIndicator(null);
  };

  const handleTabDragOver = (event: DragEvent<HTMLDivElement>, targetTabId: DockTabId) => {
    const payload = parseDockDragPayload(event.dataTransfer, activeDrag);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';

    const rect = event.currentTarget.getBoundingClientRect();
    const edge: 'before' | 'after' = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    if (payload.tabId === targetTabId) {
      setTabDropIndicator(null);
      return;
    }
    setTabDropIndicator(prev => (
      prev?.tabId === targetTabId && prev.edge === edge ? prev : {tabId: targetTabId, edge}
    ));
    if (payload.fromRegion !== region) {
      setIsRegionDropTarget(true);
    }
  };

  const handleTabDrop = (event: DragEvent<HTMLDivElement>, _targetTabId: DockTabId, targetIdx: number) => {
    const payload = parseDockDragPayload(event.dataTransfer, activeDrag);
    setIsRegionDropTarget(false);
    setTabDropIndicator(null);
    onDragStateChange(null);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();

    const rect = event.currentTarget.getBoundingClientRect();
    const edge: 'before' | 'after' = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    const insertIndex = edge === 'before' ? targetIdx : targetIdx + 1;
    onMoveTab(payload.tabId, region, insertIndex);
  };

  const handleRegionDragOver = (event: DragEvent<HTMLElement>) => {
    const payload = parseDockDragPayload(event.dataTransfer, activeDrag);
    if (!payload) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (payload.fromRegion !== region) {
      setIsRegionDropTarget(true);
    }
  };

  const handleRegionDragLeave = (event: DragEvent<HTMLElement>) => {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setIsRegionDropTarget(false);
    setTabDropIndicator(null);
  };

  const handleRegionDrop = (event: DragEvent<HTMLElement>) => {
    const payload = parseDockDragPayload(event.dataTransfer, activeDrag);
    setIsRegionDropTarget(false);
    setTabDropIndicator(null);
    onDragStateChange(null);
    if (!payload) return;
    event.preventDefault();
    onMoveTab(payload.tabId, region);
  };

  const handleTabContextMenu = (event: ReactMouseEvent<HTMLDivElement>, tabId: DockTabId) => {
    event.preventDefault();
    event.stopPropagation();
    setAddMenuOpen(false);
    setContextMenu({tabId, x: event.clientX, y: event.clientY});
  };

  const activeTabId = regionState.activeTab;
  const activeTermId = activeTabId ? parseTerminalSessionId(activeTabId) : null;
  const activeTerminalSession = activeTermId ? (terminalSessions.get(activeTermId) ?? null) : null;
  const isActiveLivePty = Boolean(activeTerminalSession && canTerminal);
  const isActiveFallbackTerm = Boolean(activeTerminalSession && !canTerminal);

  const staticTabsInRegion: StaticToolId[] = [];
  for (const tabId of regionState.tabs) {
    const toolId = parseStaticToolId(tabId);
    if (toolId) staticTabsInRegion.push(toolId);
  }

  const customProfiles = terminalProfiles.filter(p => !p.builtin);
  const shellProfileId = terminalProfiles.find(p => p.id === 'shell')?.id ?? 'shell';
  const otherRegions: DockRegionId[] = (['left', 'right', 'bottom'] as const).filter(r => r !== region);

  const ctxTermId = contextMenu ? parseTerminalSessionId(contextMenu.tabId) : null;

  return (
    <section
      className={`dock-region dock-region-${region}`}
      data-dock-region={region}
      data-drop-target={isRegionDropTarget ? 'true' : undefined}
      onDragOver={handleRegionDragOver}
      onDragLeave={handleRegionDragLeave}
      onDrop={handleRegionDrop}
    >
      <div className="dock-tab-strip" role="tablist" aria-label={`${REGION_META[region].label}工具栏`}>
        <div
          ref={tabListRef}
          className="dock-tab-list"
          onWheel={handleTabStripWheel}
        >
          {regionState.tabs.map((tabId, idx) => {
            const isActive = tabId === activeTabId;
            const staticId = parseStaticToolId(tabId);
            const termId = parseTerminalSessionId(tabId);
            const staticDef = staticId ? STATIC_TOOL_DEFS.find(d => d.id === staticId) : null;
            const termMeta = termId ? terminalSessions.get(termId) : null;
            const dropEdge = tabDropIndicator?.tabId === tabId ? tabDropIndicator.edge : undefined;

            const label = staticDef
              ? staticDef.label
              : (termMeta?.title ?? '终端');
            const tooltip = staticDef
              ? staticDef.fullLabel
              : termMeta
                ? `${termMeta.title}${
                    termMeta.status === 'exited'
                      ? `（已退出 ${termMeta.exitCode ?? 0}）`
                      : termMeta.status === 'error'
                        ? '（启动失败）'
                        : termMeta.status === 'starting'
                          ? '（启动中）'
                          : ''
                  }`
                : '终端';

            return (
              <div
                key={tabId}
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                draggable
                className={isActive ? 'dock-tab active' : 'dock-tab'}
                data-dock-tab-id={tabId}
                data-drop-edge={dropEdge}
                title={tooltip}
                onClick={() => onSelectTab(region, tabId)}
                onMouseDown={e => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={e => {
                  if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    onCloseTab(tabId);
                  }
                }}
                onContextMenu={e => handleTabContextMenu(e, tabId)}
                onDragStart={e => handleTabDragStart(e, tabId)}
                onDragOver={e => handleTabDragOver(e, tabId)}
                onDrop={e => handleTabDrop(e, tabId, idx)}
                onDragEnd={handleTabDragEnd}
              >
                {staticId ? renderStaticToolIcon(staticId) : <Terminal size={13} />}
                <span className="dock-tab-label">{label}</span>
                {staticId === 'diagnostics' && diagnosticsBadgeCount > 0 && (
                  <span className="dock-tab-count">{diagnosticsBadgeCount}</span>
                )}
                {termMeta && canTerminal && (
                  <span
                    className={`dock-term-dot status-${termMeta.status}`}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className="dock-tab-close"
                  onClick={e => {
                    e.stopPropagation();
                    onCloseTab(tabId);
                  }}
                  title="关闭标签"
                  aria-label={`关闭 ${label}`}
                >
                  <X size={11} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="dock-strip-actions">
          <button
            ref={addButtonRef}
            type="button"
            className={addMenuOpen ? 'dock-strip-action active' : 'dock-strip-action'}
            onClick={() => {
              setContextMenu(null);
              setAddMenuOpen(open => !open);
            }}
            aria-haspopup="menu"
            aria-expanded={addMenuOpen}
            title={`向${REGION_META[region].label}添加工具或终端`}
            aria-label={`向${REGION_META[region].label}添加工具或终端`}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="dock-strip-action"
            onClick={() => onCollapseRegion(region)}
            title={REGION_META[region].collapseTitle}
            aria-label={REGION_META[region].collapseTitle}
          >
            {renderCollapseIcon(region)}
          </button>
        </div>
      </div>

      <div className="dock-content">
        {regionState.tabs.length === 0 && (
          <div className="dock-empty-state">
            <div className="muted" style={{fontSize: 12}}>
              {REGION_META[region].label}暂无打开的标签，可从此处添加或从其他栏拖入。
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => setAddMenuOpen(true)}
            >
              <Plus size={13} />
              <span>{isWebHost ? '添加工具' : '添加工具或终端'}</span>
            </button>
          </div>
        )}

        {staticTabsInRegion.map(toolId => {
          const isActive = activeTabId === toStaticDockTabId(toolId);
          return (
            <div
              key={toolId}
              className="dock-panel-slot"
              hidden={!isActive}
              data-static-tool={toolId}
            >
              {renderStaticTool(toolId, region, isActive)}
            </div>
          );
        })}

        {isActiveLivePty && activeTerminalSession &&
          (activeTerminalSession.status === 'exited' || activeTerminalSession.status === 'error') && (
          <div className="dock-terminal-status-bar" role="status">
            <span className="muted">
              {activeTerminalSession.status === 'exited'
                ? `终端已退出（代码 ${activeTerminalSession.exitCode ?? 0}）`
                : '终端启动失败'}
            </span>
            <div className="dock-terminal-status-actions">
              <button
                type="button"
                className="btn"
                onClick={() => onRestartTerminal(activeTerminalSession.id)}
              >
                <RotateCw size={12} />
                <span>重启终端</span>
              </button>
              {canManageProfiles && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={onOpenProfileModal}
                >
                  <Settings2 size={12} />
                  <span>配置档</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div
          ref={terminalHostRef}
          className="dock-terminal-host"
          data-dock-terminal-host={region}
          hidden={!isActiveLivePty}
        />

        {isActiveFallbackTerm && activeTerminalSession && (
          <div className="dock-panel-slot">
            {renderTerminalFallback(activeTerminalSession, region)}
          </div>
        )}
      </div>

      {addMenuOpen && (
        <div
          ref={addMenuRef}
          className="dock-popover-menu"
          role="menu"
          data-dock-add-menu={region}
          style={{left: addMenuPos.left, top: addMenuPos.top}}
        >
          {!isWebHost && (
            <>
              <div className="dropdown-section-label">
                <Terminal size={12} />
                <span>终端</span>
              </div>
              {canTerminal ? (
                <>
                  <button
                    type="button"
                    className="dock-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      onCreateTerminal(region, shellProfileId);
                    }}
                  >
                    <span className="dock-menu-item-main">
                      <Terminal size={13} />
                      <span>新建终端（Shell）</span>
                    </span>
                  </button>
                  {customProfiles.map(profile => (
                    <button
                      key={profile.id}
                      type="button"
                      className="dock-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onCreateTerminal(region, profile.id);
                      }}
                    >
                      <span className="dock-menu-item-main">
                        <Terminal size={13} />
                        <span>启动：{profile.name}</span>
                      </span>
                    </button>
                  ))}
                  {canManageProfiles && (
                    <button
                      type="button"
                      className="dock-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onOpenProfileModal();
                      }}
                    >
                      <span className="dock-menu-item-main">
                        <Settings2 size={13} />
                        <span>管理终端配置档…</span>
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="dock-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onCreateTerminal(region, shellProfileId);
                  }}
                >
                  <span className="dock-menu-item-main">
                    <Terminal size={13} />
                    <span>新建终端（命令速查）</span>
                  </span>
                </button>
              )}
              <div className="dropdown-divider" role="separator" />
            </>
          )}

          <div className="dropdown-section-label">
            <Layers size={12} />
            <span>工具面板</span>
          </div>
          {STATIC_TOOL_DEFS.map(tool => {
            const currentRegion = findDockTabRegion(layout, toStaticDockTabId(tool.id));
            const statusHint =
              currentRegion === region
                ? '已在此处'
                : currentRegion
                  ? '移至此处'
                  : null;
            return (
              <button
                key={tool.id}
                type="button"
                className="dock-menu-item"
                role="menuitem"
                onClick={() => {
                  setAddMenuOpen(false);
                  onAddOrMoveStaticTool(tool.id, region);
                }}
              >
                <span className="dock-menu-item-main">
                  {renderStaticToolIcon(tool.id)}
                  <span>{tool.label}</span>
                </span>
                {statusHint && (
                  <span className={currentRegion === region ? 'dock-menu-hint active' : 'dock-menu-hint'}>
                    {statusHint}
                  </span>
                )}
              </button>
            );
          })}

          <div className="dropdown-divider" role="separator" />
          <div className="dropdown-section-label">
            <RotateCcw size={12} />
            <span>布局</span>
          </div>
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              setAddMenuOpen(false);
              onResetLayout();
            }}
          >
            <span className="dock-menu-item-main">
              <RotateCcw size={13} />
              <span>重置默认布局</span>
            </span>
          </button>
        </div>
      )}

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="dock-popover-menu"
          role="menu"
          data-dock-context-menu={region}
          style={{left: contextMenuPos.left, top: contextMenuPos.top}}
        >
          {otherRegions.map(target => (
            <button
              key={target}
              type="button"
              className="dock-menu-item"
              role="menuitem"
              onClick={() => {
                const tabId = contextMenu.tabId;
                setContextMenu(null);
                onMoveTab(tabId, target);
              }}
            >
              <span className="dock-menu-item-main">
                {renderMoveIcon(target)}
                <span>{REGION_META[target].moveLabel}</span>
              </span>
            </button>
          ))}
          {ctxTermId && canTerminal && (
            <button
              type="button"
              className="dock-menu-item"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onRestartTerminal(ctxTermId);
              }}
            >
              <span className="dock-menu-item-main">
                <RotateCw size={13} />
                <span>重启终端</span>
              </span>
            </button>
          )}
          <div className="dropdown-divider" role="separator" />
          <button
            type="button"
            className="dock-menu-item danger"
            role="menuitem"
            onClick={() => {
              const tabId = contextMenu.tabId;
              setContextMenu(null);
              onCloseTab(tabId);
            }}
          >
            <span className="dock-menu-item-main">
              <X size={13} />
              <span>关闭标签</span>
            </span>
          </button>
        </div>
      )}
    </section>
  );
});
