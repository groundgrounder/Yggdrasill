export type BuiltinViewId = 'tree' | 'relations' | 'roles' | 'whatif' | 'context' | 'themes';

export type LeftTabId = 'semantic' | 'directory' | 'search';
export type RightTabId = 'diagnostics' | 'changes';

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
