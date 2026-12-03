export type BuiltinViewId = 'tree' | 'relations' | 'roles' | 'whatif' | 'context' | 'themes';

export type LeftTabId = 'semantic' | 'directory' | 'search';
export type RightTabId = 'diagnostics' | 'changes';

export type DockRegionId = 'left' | 'right' | 'bottom';
export type StaticToolId = 'semantic' | 'directory' | 'search' | 'diagnostics' | 'changes';
export type DockTabId = `static:${StaticToolId}` | `term:${string}`;

export type TerminalSessionStatus = 'starting' | 'connected' | 'exited' | 'error';

export interface TerminalSessionMeta {
  id: string;
  profileId: string;
  title: string;
  status: TerminalSessionStatus;
  exitCode?: number;
  nonce: number;
}

export interface DockRegionState {
  tabs: DockTabId[];
  activeTab: DockTabId | null;
  visible: boolean;
}

export interface DockLayoutState {
  regions: Record<DockRegionId, DockRegionState>;
  preferredTerminalRegion: DockRegionId;
}

export interface FileTabItem {
  id: string;
  kind: 'file';
  path: string;
  title: string;
  content: string;
  savedContent: string;
  sha256: string;
  readonly: boolean;
  jumpToLine?: number;
  jumpSeq?: number;
}

export interface ViewTabItem {
  id: string;
  kind: 'view';
  viewId: BuiltinViewId;
  title: string;
}

export type StudioTab = FileTabItem | ViewTabItem;

export const BUILTIN_VIEWS: Array<{id: BuiltinViewId; title: string; short: string}> = [
  {id: 'tree', title: '世界主树', short: '主树'},
  {id: 'relations', title: '局部关系', short: '关系'},
  {id: 'roles', title: '角色汇总', short: '角色'},
  {id: 'whatif', title: '如果推演', short: '如果'},
  {id: 'context', title: '上下文预览', short: '上下文'},
  {id: 'themes', title: '外观预览', short: '外观'},
];

export const STATIC_TOOL_DEFS: ReadonlyArray<{
  id: StaticToolId;
  label: string;
  fullLabel: string;
  defaultRegion: DockRegionId;
}> = [
  {id: 'semantic', label: '语义', fullLabel: '语义结构', defaultRegion: 'left'},
  {id: 'directory', label: '目录', fullLabel: '目录树', defaultRegion: 'left'},
  {id: 'search', label: '搜索', fullLabel: '全文搜索', defaultRegion: 'left'},
  {id: 'diagnostics', label: '诊断', fullLabel: '实时诊断', defaultRegion: 'right'},
  {id: 'changes', label: '改动', fullLabel: '会话改动', defaultRegion: 'right'},
];
