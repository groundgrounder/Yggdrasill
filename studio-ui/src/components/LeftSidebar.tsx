import {memo, useEffect, useMemo, useRef, useState} from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderTree,
  Layers,
  Search,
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

export interface LeftSidebarProps {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  activeTab: LeftTabId;
  workspaceKey?: string;
  onChangeTab: (tab: LeftTabId) => void;
  onOpenFile: (path: string, line?: number) => void;
}

export interface SemanticPanelProps {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
}

export interface DirectoryPanelProps {
  fileTree: FileTreeResult | null;
  issues: CheckIssue[];
  activeFilePath: string | null;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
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
  onOpenFile,
}: SemanticPanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set(['世界书', '世界书/设定', '世界书/历史']));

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

  const renderSemanticItem = (item: SemanticItem, depth = 0) => {
    const isFolder = item.kind === 'folder' && item.children && item.children.length > 0;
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
    <div className="panel-scroll" data-tool-panel="semantic" data-dock-region={region}>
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
    </div>
  );
});

export const DirectoryPanel = memo(function DirectoryPanel({
  fileTree,
  issues,
  activeFilePath,
  region = 'left',
  onOpenFile,
}: DirectoryPanelProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set(['世界书', '世界书/设定', '世界书/历史']));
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
    <div className="panel-scroll" data-tool-panel="directory" data-dock-region={region}>
      {!fileTree ? (
        <div className="empty-state">加载目录中…</div>
      ) : (
        fileTree.tree.map(node => renderDirectoryNode(node, 0))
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
