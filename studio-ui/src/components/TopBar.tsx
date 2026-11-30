import {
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
import type {CheckResult, HostCapabilities, WorkspaceInfo} from '../bridge/types';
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
  const modeLabel = workspace?.mode === 'card'
    ? '成品卡只读'
    : workspace?.readonly
      ? '目录只读'
      : '目录模式';
  const modeBadgeClass = workspace?.mode === 'card' || workspace?.readonly ? 'badge badge-warn' : 'badge badge-accent';

  const errorCount = check?.errors ?? workspace?.summary.errors ?? 0;
  const hintCount = check?.hints ?? workspace?.summary.hints ?? 0;

  return (
    <header className="studio-topbar">
      <div className="topbar-left">
        <span className="topbar-brand">
          <Trees size={16} />
          <span>{workspace?.projectName ?? 'Yggdrasill 作者工坊'}</span>
        </span>
        <span className={modeBadgeClass}>{modeLabel}</span>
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
        {BUILTIN_VIEWS.map(view => (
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
          onClick={onOpenQuickOpen}
          title="快速打开文件或视图（Ctrl/Cmd+P）"
        >
          <Search size={13} />
          <span>快开</span>
        </button>
        <button
          type="button"
          className="btn"
          disabled={!capabilities?.canPack}
          onClick={onOpenPack}
          title={capabilities?.canPack ? '将当前项目打包为酒馆角色卡' : '成品卡只读模式不支持直接打包'}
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
        {capabilities?.canPickDirectory && (
          <span className="badge" title="桌面宿主支持切换目录">
            <FolderOpen size={12} />
          </span>
        )}
      </div>
    </header>
  );
}
