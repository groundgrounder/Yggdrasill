import {memo, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {MouseEvent as ReactMouseEvent} from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus,
  FileText,
  Folder,
  FolderTree,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  CheckIssue,
  DirectoryNode,
  FileTreeResult,
  SearchResult,
  SemanticGroup,
  SemanticItem,
} from '../bridge/types';
import type {DockRegionId, LeftTabId} from '../types/studio';
import {clampMenuPosition} from '../utils/floatingMenu';
import {isProtectedManagedPath} from '../utils/entityTemplates';

export interface LeftSidebarProps {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  activeTab: LeftTabId;
  workspaceKey?: string;
  onChangeTab: (tab: LeftTabId) => void;
  onOpenFile: (path: string, line?: number) => void;
}

export interface TreeFileActionHandlers {
  readonly?: boolean;
  canWrite?: boolean;
  onOpenNewEntity?: (initialDirPath?: string | null) => void;
  onOpenWorldbookTools?: () => void;
  onRequestRename?: (relPath: string, kind: 'file' | 'directory') => void;
  onRequestDelete?: (relPath: string, kind: 'file' | 'directory') => void;
  onCopyPath?: (relPath: string) => void;
}

export interface SemanticPanelProps extends TreeFileActionHandlers {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
}

export interface DirectoryPanelProps extends TreeFileActionHandlers {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
}

interface TreeContextMenuState {
  path: string;
  kind: 'file' | 'directory';
  x: number;
  y: number;
}

function resolveSemanticFolderDirPath(item: SemanticItem): string | null {
  if (item.id.startsWith('role:')) return `世界书/角色/${item.id.slice('role:'.length)}`;
  if (item.id.startsWith('event:')) return `世界书/历史/事件/${item.id.slice('event:'.length)}`;
  if (item.id.startsWith('lib:')) return `世界书/${item.id.slice('lib:'.length)}`;
  return null;
}

function TreeContextMenu({
  menu,
  readonly,
  canWrite,
  onClose,
  onOpenFile,
  onOpenNewEntity,
  onRequestRename,
  onRequestDelete,
  onCopyPath,
}: {
  menu: TreeContextMenuState;
  readonly: boolean;
  canWrite: boolean;
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onOpenNewEntity?: (initialDirPath?: string | null) => void;
  onRequestRename?: (relPath: string, kind: 'file' | 'directory') => void;
  onRequestDelete?: (relPath: string, kind: 'file' | 'directory') => void;
  onCopyPath?: (relPath: string) => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{left: number; top: number}>({left: menu.x, top: menu.y});

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    setPos(
      clampMenuPosition(
        {x: menu.x, y: menu.y},
        {width: el.offsetWidth || 184, height: el.offsetHeight || 140},
        {width: window.innerWidth, height: window.innerHeight},
      ),
    );
  }, [menu]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const isDocOrAux =
    menu.path === '世界树文档' ||
    menu.path.startsWith('世界树文档/') ||
    menu.path === '作者资料' ||
    menu.path.startsWith('作者资料/');
  const isProtected = isProtectedManagedPath(menu.path);
  const canCreateHere = canWrite && !readonly && !isDocOrAux;
  const canMutateTarget = canWrite && !readonly && !isProtected;

  return (
    <div
      ref={menuRef}
      className="dock-popover-menu"
      role="menu"
      data-tree-context-menu="true"
      style={{left: pos.left, top: pos.top}}
    >
      {menu.kind === 'directory' ? (
        <>
          {onOpenNewEntity && (
            <button
              type="button"
              className="dock-menu-item"
              role="menuitem"
              disabled={!canCreateHere}
              onClick={() => {
                onClose();
                onOpenNewEntity(menu.path);
              }}
            >
              <span className="dock-menu-item-main">
                <FilePlus size={13} />
                <span>在此新建文件…</span>
              </span>
            </button>
          )}
          {onRequestRename && (
            <button
              type="button"
              className="dock-menu-item"
              role="menuitem"
              disabled={!canMutateTarget}
              title={isProtected ? '固定根或受保护目录不支持重命名' : undefined}
              onClick={() => {
                onClose();
                onRequestRename(menu.path, 'directory');
              }}
            >
              <span className="dock-menu-item-main">
                <Pencil size={13} />
                <span>重命名…</span>
              </span>
            </button>
          )}
          {onRequestDelete && (
            <button
              type="button"
              className="dock-menu-item dock-menu-item-danger"
              role="menuitem"
              disabled={!canMutateTarget}
              title={isProtected ? '固定根或受保护目录不支持删除' : undefined}
              onClick={() => {
                onClose();
                onRequestDelete(menu.path, 'directory');
              }}
            >
              <span className="dock-menu-item-main">
                <Trash2 size={13} />
                <span>删除目录…</span>
              </span>
            </button>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              onClose();
              onOpenFile(menu.path);
            }}
          >
            <span className="dock-menu-item-main">
              <FileText size={13} />
              <span>打开</span>
            </span>
          </button>
          {onRequestRename && (
            <button
              type="button"
              className="dock-menu-item"
              role="menuitem"
              disabled={!canMutateTarget}
              title={isProtected ? '只读参考文档或受保护路径不支持重命名' : undefined}
              onClick={() => {
                onClose();
                onRequestRename(menu.path, 'file');
              }}
            >
              <span className="dock-menu-item-main">
                <Pencil size={13} />
                <span>重命名…</span>
              </span>
            </button>
          )}
          {onRequestDelete && (
            <button
              type="button"
              className="dock-menu-item dock-menu-item-danger"
              role="menuitem"
              disabled={!canMutateTarget}
              title={isProtected ? '只读参考文档或受保护路径不支持删除' : undefined}
              onClick={() => {
                onClose();
                onRequestDelete(menu.path, 'file');
              }}
            >
              <span className="dock-menu-item-main">
                <Trash2 size={13} />
                <span>删除文件…</span>
              </span>
            </button>
          )}
          <div className="dropdown-divider" role="separator" />
          <button
            type="button"
            className="dock-menu-item"
            role="menuitem"
            onClick={() => {
              onClose();
              if (onCopyPath) {
                onCopyPath(menu.path);
              } else {
                void navigator.clipboard?.writeText(menu.path);
              }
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
  );
}

function TreeToolbar({
  readonly,
  canWrite,
  onOpenNewEntity,
  onOpenWorldbookTools,
}: {
  readonly: boolean;
  canWrite: boolean;
  onOpenNewEntity?: (initialDirPath?: string | null) => void;
  onOpenWorldbookTools?: () => void;
}) {
  if (!onOpenNewEntity && !onOpenWorldbookTools) return null;
  const writeDisabled = readonly || !canWrite;
  return (
    <div className="tree-action-bar" data-tree-action-bar="true">
      {onOpenNewEntity && (
        <button
          type="button"
          className="tree-action-btn"
          data-tree-new-btn="true"
          disabled={writeDisabled}
          title={writeDisabled ? '当前工作区为只读模式，不支持新建' : '按世界树规范模板新建事件、角色组、条目、事件串或文件'}
          onClick={() => onOpenNewEntity(null)}
        >
          <Plus size={12} />
          <span>新建</span>
        </button>
      )}
      {onOpenWorldbookTools && (
        <button
          type="button"
          className="tree-action-btn"
          data-tree-tools-btn="true"
          disabled={writeDisabled}
          title={writeDisabled ? '当前工作区为只读模式，规范工具已禁用' : '打开世界书规范工具（全库格式化 / 两层角色档案迁移）'}
          onClick={onOpenWorldbookTools}
        >
          <Wrench size={12} />
          <span>规范工具</span>
        </button>
      )}
    </div>
  );
}

export interface SearchPanelProps {
  workspaceKey?: string;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
}

export interface IssueStats {
  errors: number;
  hints: number;
}

const SEARCH_DEBOUNCE_MS = 180;

function addStats(map: Map<string, IssueStats>, key: string, level: '错误' | '提示') {
  const cur = map.get(key) ?? {errors: 0, hints: 0};
  if (level === '错误') cur.errors += 1;
  else cur.hints += 1;
  map.set(key, cur);
}

export function buildIssueByPathMap(issues: ReadonlyArray<CheckIssue>): Map<string, IssueStats> {
  const map = new Map<string, IssueStats>();
  for (const item of issues) {
    const target = item.项目路径 || (item.文件?.startsWith('世界书/') ? item.文件 : `世界书/${item.文件}`);
    if (!target) continue;
    addStats(map, target, item.级别);
    const parts = target.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      addStats(map, parts.slice(0, i).join('/'), item.级别);
    }
  }
  return map;
}

export function buildSemanticIssueStats(
  semantic: ReadonlyArray<SemanticGroup>,
  issueByPath: ReadonlyMap<string, IssueStats>,
): {
  itemStats: Map<string, IssueStats>;
  groupStats: Map<string, IssueStats>;
} {
  const itemStats = new Map<string, IssueStats>();
  const groupStats = new Map<string, IssueStats>();

  const visitItem = (item: SemanticItem): IssueStats => {
    const cached = itemStats.get(item.id);
    if (cached) return cached;
    let errors = 0;
    let hints = 0;
    if (item.path && (!item.children || item.children.length === 0)) {
      const leaf = issueByPath.get(item.path);
      if (leaf) {
        errors = leaf.errors;
        hints = leaf.hints;
      }
    } else {
      for (const child of item.children ?? []) {
        const s = visitItem(child);
        errors += s.errors;
        hints += s.hints;
      }
    }
    const stat: IssueStats = {errors, hints};
    itemStats.set(item.id, stat);
    return stat;
  };

  for (const group of semantic) {
    let errors = 0;
    let hints = 0;
    for (const item of group.items) {
      const s = visitItem(item);
      errors += s.errors;
      hints += s.hints;
    }
    groupStats.set(group.name, {errors, hints});
  }

  return {itemStats, groupStats};
}

function renderDots(stats: IssueStats | undefined) {
  if (!stats || (!stats.errors && !stats.hints)) return null;
  return (
    <span className="dot-indicators" title={`错误 ${stats.errors} · 提示 ${stats.hints}`}>
      {stats.errors > 0 && <span className="dot-err" />}
      {stats.hints > 0 && <span className="dot-warn" />}
    </span>
  );
}

export const SemanticPanel = memo(function SemanticPanel({
  fileTree,
  issues,
  activeFilePath,
  region = 'left',
  readonly = false,
  canWrite = false,
  onOpenFile,
  onOpenNewEntity,
  onOpenWorldbookTools,
  onRequestRename,
  onRequestDelete,
  onCopyPath,
}: SemanticPanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set(['世界书', '世界书/设定', '世界书/历史']));
  const [ctxMenu, setCtxMenu] = useState<TreeContextMenuState | null>(null);

  const issueByPath = useMemo(() => buildIssueByPathMap(issues), [issues]);
  const semanticStats = useMemo(
    () => buildSemanticIssueStats(fileTree?.semantic ?? [], issueByPath),
    [fileTree, issueByPath],
  );

  const toggleGroup = (name: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const toggleNode = (id: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSemanticContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    item: SemanticItem,
    isFolder: boolean,
  ) => {
    const dirPath = isFolder ? resolveSemanticFolderDirPath(item) : null;
    const targetPath = dirPath ?? item.path ?? null;
    if (!targetPath) return;
    event.preventDefault();
    event.stopPropagation();
    setCtxMenu({
      path: targetPath,
      kind: dirPath ? 'directory' : 'file',
      x: event.clientX,
      y: event.clientY,
    });
  };

  const renderSemanticItem = (item: SemanticItem, depth = 0) => {
    const isFolder = item.kind === 'folder' && Boolean(item.children && item.children.length > 0);
    const isOpen = expandedNodes.has(item.id);
    const stats = semanticStats.itemStats.get(item.id);
    const isSelected = Boolean(item.path && item.path === activeFilePath);

    return (
      <div key={item.id}>
        <button
          type="button"
          className={isSelected ? 'tree-row selected' : 'tree-row'}
          style={{paddingLeft: 8 + depth * 14}}
          onClick={() => {
            if (isFolder) toggleNode(item.id);
            if (item.path) onOpenFile(item.path);
          }}
          onContextMenu={e => handleSemanticContextMenu(e, item, isFolder)}
          title={item.path ?? item.label}
        >
          <span className="tree-row-main">
            {isFolder ? (
              isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />
            ) : (
              <FileText size={13} className="muted" />
            )}
            <span className="tree-label">{item.label}</span>
          </span>
          <span className="dot-indicators">
            {renderDots(stats)}
            {item.badge && <span className="muted" style={{fontSize: 11}}>{item.badge}</span>}
          </span>
        </button>
        {isFolder && isOpen && item.children?.map(child => renderSemanticItem(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="panel-scroll tree-panel-wrap" data-tool-panel="semantic" data-dock-region={region}>
      <TreeToolbar
        readonly={readonly}
        canWrite={canWrite}
        onOpenNewEntity={onOpenNewEntity}
        onOpenWorldbookTools={onOpenWorldbookTools}
      />
      {!fileTree ? (
        <div className="empty-state">加载结构中…</div>
      ) : (
        fileTree.semantic.map(group => {
          const collapsed = collapsedGroups.has(group.name);
          const isReferenceDocs = group.name === '世界树文档';
          const groupStat = semanticStats.groupStats.get(group.name);
          return (
            <div key={group.name} className="tree-group">
              <button
                type="button"
                className="tree-group-header"
                onClick={() => toggleGroup(group.name)}
                title={isReferenceDocs ? '同步的只读作者指南与规范参考文档（不参与世界书检查与打包）' : group.name}
              >
                <span className="tree-row-main">
                  {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  {isReferenceDocs && <BookOpen size={12} />}
                  <span>{group.name}</span>
                </span>
                <span className="dot-indicators">
                  {renderDots(groupStat)}
                  {isReferenceDocs && <span className="badge badge-info" style={{fontSize: 10, padding: '0 5px'}}>只读</span>}
                  <span className="muted" style={{fontSize: 11}}>{group.count}</span>
                </span>
              </button>
              {!collapsed && group.items.length === 0 && (
                <div className="muted" style={{padding: '2px 24px', fontSize: 11.5}}>（空）</div>
              )}
              {!collapsed && group.items.map(item => renderSemanticItem(item, 0))}
            </div>
          );
        })
      )}
      {ctxMenu && (
        <TreeContextMenu
          menu={ctxMenu}
          readonly={readonly}
          canWrite={canWrite}
          onClose={() => setCtxMenu(null)}
          onOpenFile={onOpenFile}
          onOpenNewEntity={onOpenNewEntity}
          onRequestRename={onRequestRename}
          onRequestDelete={onRequestDelete}
          onCopyPath={onCopyPath}
        />
      )}
    </div>
  );
});

export const DirectoryPanel = memo(function DirectoryPanel({
  fileTree,
  issues,
  activeFilePath,
  region = 'left',
  readonly = false,
  canWrite = false,
  onOpenFile,
  onOpenNewEntity,
  onOpenWorldbookTools,
  onRequestRename,
  onRequestDelete,
  onCopyPath,
}: DirectoryPanelProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set(['世界书', '世界书/设定', '世界书/历史']));
  const [ctxMenu, setCtxMenu] = useState<TreeContextMenuState | null>(null);
  const issueByPath = useMemo(() => buildIssueByPathMap(issues), [issues]);

  const toggleNode = (id: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderDirectoryNode = (node: DirectoryNode, depth = 0) => {
    const isDir = node.kind === 'directory';
    const isOpen = expandedNodes.has(node.path);
    const stats = issueByPath.get(node.path);
    const isSelected = !isDir && node.path === activeFilePath;
    const isReferenceDocsRoot = isDir && node.path === '世界树文档';

    return (
      <div key={node.path}>
        <button
          type="button"
          className={isSelected ? 'tree-row selected' : 'tree-row'}
          style={{paddingLeft: 8 + depth * 14}}
          onClick={() => {
            if (isDir) toggleNode(node.path);
            else onOpenFile(node.path);
          }}
          onContextMenu={e => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({
              path: node.path,
              kind: isDir ? 'directory' : 'file',
              x: e.clientX,
              y: e.clientY,
            });
          }}
          title={node.path}
        >
          <span className="tree-row-main">
            {isDir ? (
              <>
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Folder size={13} className="muted" />
              </>
            ) : (
              <FileText size={13} className="muted" />
            )}
            <span className="tree-label">{node.name}</span>
          </span>
          <span className="dot-indicators">
            {renderDots(stats)}
            {isReferenceDocsRoot && (
              <span className="badge badge-info" style={{fontSize: 10, padding: '0 5px'}}>只读</span>
            )}
          </span>
        </button>
        {isDir && isOpen && node.children?.map(child => renderDirectoryNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="panel-scroll tree-panel-wrap" data-tool-panel="directory" data-dock-region={region}>
      <TreeToolbar
        readonly={readonly}
        canWrite={canWrite}
        onOpenNewEntity={onOpenNewEntity}
        onOpenWorldbookTools={onOpenWorldbookTools}
      />
      {!fileTree ? (
        <div className="empty-state">加载目录中…</div>
      ) : (
        fileTree.tree.map(node => renderDirectoryNode(node, 0))
      )}
      {ctxMenu && (
        <TreeContextMenu
          menu={ctxMenu}
          readonly={readonly}
          canWrite={canWrite}
          onClose={() => setCtxMenu(null)}
          onOpenFile={onOpenFile}
          onOpenNewEntity={onOpenNewEntity}
          onRequestRename={onRequestRename}
          onRequestDelete={onRequestDelete}
          onCopyPath={onCopyPath}
        />
      )}
    </div>
  );
});

export const SearchPanel = memo(function SearchPanel({
  workspaceKey,
  region = 'left',
  onOpenFile,
}: SearchPanelProps) {
  const bridge = useStudioBridge();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const searchTimerRef = useRef<number | null>(null);
  const searchSeqRef = useRef<number>(0);

  useEffect(() => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchSeqRef.current += 1;
    setSearchQuery('');
    setSearchResult(null);
    setSearching(false);
  }, [workspaceKey]);

  useEffect(() => () => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchSeqRef.current += 1;
  }, []);

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    const seq = ++searchSeqRef.current;
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResult(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      bridge.searchFiles(trimmed)
        .then(res => {
          if (seq !== searchSeqRef.current) return;
          setSearchResult(res);
        })
        .catch(() => {
          if (seq !== searchSeqRef.current) return;
          setSearchResult({query: trimmed, truncated: false, totalMatches: 0, matches: []});
        })
        .finally(() => {
          if (seq === searchSeqRef.current) {
            setSearching(false);
          }
        });
    }, SEARCH_DEBOUNCE_MS);
  };

  const isBottom = region === 'bottom';

  return (
    <div
      className={isBottom ? 'panel-scroll dock-search-panel dock-search-bottom' : 'panel-scroll dock-search-panel'}
      data-tool-panel="search"
      data-dock-region={region}
    >
      <div className="dock-search-toolbar">
        <input
          type="search"
          className="input"
          placeholder="输入关键字全文检索…"
          value={searchQuery}
          onChange={e => {
            handleSearch(e.target.value);
          }}
        />
        {searching && <span className="muted dock-search-summary">检索中…</span>}
        {!searching && searchResult && (
          <span className="muted dock-search-summary">
            共 {searchResult.totalMatches} 处匹配{searchResult.truncated ? '（前 200 条）' : ''}
          </span>
        )}
      </div>

      {!searching && searchResult && (
        searchResult.matches.length === 0 ? (
          <div className="empty-state">未找到匹配项</div>
        ) : (
          <div className="dock-search-results">
            {searchResult.matches.map((hit, idx) => (
              <button
                key={`${hit.path}:${hit.line}:${hit.column}:${idx}`}
                type="button"
                className="card dock-search-hit"
                onClick={() => onOpenFile(hit.path, hit.line)}
              >
                <div className="mono dock-search-hit-path">
                  {hit.path}:{hit.line}
                </div>
                <div className="muted dock-search-hit-preview">
                  {hit.preview}
                </div>
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
});

export const LeftSidebar = memo(function LeftSidebar({
  fileTree,
  issues,
  activeFilePath,
  activeTab,
  workspaceKey,
  onChangeTab,
  onOpenFile,
}: LeftSidebarProps) {
  return (
    <aside className="studio-sidebar-left">
      <div className="panel-tabs">
        <button
          type="button"
          className={activeTab === 'semantic' ? 'panel-tab active' : 'panel-tab'}
          onClick={() => onChangeTab('semantic')}
        >
          <Layers size={13} />
          <span>语义结构</span>
        </button>
        <button
          type="button"
          className={activeTab === 'directory' ? 'panel-tab active' : 'panel-tab'}
          onClick={() => onChangeTab('directory')}
        >
          <FolderTree size={13} />
          <span>目录树</span>
        </button>
        <button
          type="button"
          className={activeTab === 'search' ? 'panel-tab active' : 'panel-tab'}
          onClick={() => onChangeTab('search')}
        >
          <Search size={13} />
          <span>搜索</span>
        </button>
      </div>

      {activeTab === 'semantic' && (
        <SemanticPanel
          fileTree={fileTree}
          issues={issues}
          activeFilePath={activeFilePath}
          region="left"
          onOpenFile={onOpenFile}
        />
      )}

      {activeTab === 'directory' && (
        <DirectoryPanel
          fileTree={fileTree}
          issues={issues}
          activeFilePath={activeFilePath}
          region="left"
          onOpenFile={onOpenFile}
        />
      )}

      {activeTab === 'search' && (
        <SearchPanel
          workspaceKey={workspaceKey}
          region="left"
          onOpenFile={onOpenFile}
        />
      )}
    </aside>
  );
});
