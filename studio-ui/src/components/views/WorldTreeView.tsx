import {useMemo, useState} from 'react';
import {Copy, Download, FileCode2, GitBranch, MessageSquareQuote} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {ViewEventItem, ViewSnapshot} from '../../bridge/types';

export interface WorldTreeViewProps {
  snapshot: ViewSnapshot | null;
  onOpenFile: (path: string) => void;
  onInspectRelations: (eventId: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

function toProjectPath(file: string): string {
  return file.startsWith('世界书/') ? file : `世界书/${file}`;
}

export function WorldTreeView({
  snapshot,
  onOpenFile,
  onInspectRelations,
  onNotify,
}: WorldTreeViewProps) {
  const bridge = useStudioBridge();
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'reachable' | 'unreachable'>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showQuotes, setShowQuotes] = useState(false);
  const [exportedMd, setExportedMd] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const eventById = useMemo(() => {
    const map = new Map<string, ViewEventItem>();
    for (const ev of snapshot?.事件 ?? []) map.set(ev.事件ID, ev);
    return map;
  }, [snapshot]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (snapshot?.事件 ?? []).filter(ev => {
      if (roleFilter && !ev.相关角色组.includes(roleFilter)) return false;
      if (typeFilter && ev.主类型 !== typeFilter) return false;
      if (statusFilter === 'reachable' && !ev.结构.可达) return false;
      if (statusFilter === 'unreachable' && ev.结构.可达) return false;
      if (!q) return true;
      return (
        ev.事件ID.toLowerCase().includes(q)
        || ev.事件标题.toLowerCase().includes(q)
        || ev.事件概要.toLowerCase().includes(q)
        || ev.标签.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [snapshot, query, roleFilter, typeFilter, statusFilter]);

  const filteredIdSet = useMemo(() => new Set(filteredEvents.map(e => e.事件ID)), [filteredEvents]);

  const chainMemberSet = useMemo(() => {
    const set = new Set<string>();
    for (const chain of snapshot?.事件串 ?? []) {
      for (const id of chain.事件) set.add(id);
    }
    return set;
  }, [snapshot]);

  const independentEvents = useMemo(
    () => filteredEvents.filter(ev => !chainMemberSet.has(ev.事件ID)),
    [filteredEvents, chainMemberSet],
  );

  const selectedEvent = selectedEventId ? eventById.get(selectedEventId) ?? null : null;

  const handleExportMarkdown = async () => {
    setExporting(true);
    try {
      const res = await bridge.exportEventTreeMarkdown();
      setExportedMd(res.markdown);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '导出事件树失败', 'err');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!exportedMd) return;
    try {
      await navigator.clipboard.writeText(exportedMd);
      onNotify('事件树 Markdown 已复制到剪贴板', 'ok');
    } catch {
      onNotify('无法访问系统剪贴板，请手动全选复制', 'err');
    }
  };

  const handleDownloadMarkdown = () => {
    if (!exportedMd) return;
    const blob = new Blob([exportedMd], {type: 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'event-tree.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!snapshot) {
    return <div className="empty-state">正在加载世界主树…</div>;
  }

  const renderEventCard = (ev: ViewEventItem) => {
    const active = selectedEventId === ev.事件ID;
    return (
      <div
        key={ev.事件ID}
        className="card"
        style={{
          cursor: 'pointer',
          borderColor: active ? 'var(--accent)' : undefined,
        }}
        onClick={() => setSelectedEventId(ev.事件ID)}
      >
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8}}>
          <div style={{fontWeight: 600}}>
            {ev.事件标题}
            <span className="muted mono" style={{fontSize: 11.5, marginLeft: 6}}>{ev.事件ID}</span>
          </div>
          <span className={ev.结构.可达 ? 'badge badge-accent' : 'badge badge-warn'}>
            {ev.结构.状态}
          </span>
        </div>
        <div className="muted" style={{fontSize: 11.5, marginTop: 4}}>
          {ev.触发时间.最早 ?? '未知'} ~ {ev.触发时间.最晚 ?? '未知'}
          {ev.主类型 ? ` · ${ev.主类型}` : ''}
          {ev.地点.length ? ` · ${ev.地点.join('、')}` : ''}
        </div>
        {ev.事件概要 && (
          <div style={{marginTop: 6, fontSize: 12, color: 'var(--text-muted)'}}>
            {ev.事件概要.slice(0, 96)}{ev.事件概要.length > 96 ? '…' : ''}
          </div>
        )}
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 6}}>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 4}}>
            {ev.核心参与者.slice(0, 4).map(g => (
              <span key={g} className="badge">{g}</span>
            ))}
            {ev.核心参与者.length > 4 && <span className="badge">+{ev.核心参与者.length - 4}</span>}
          </div>
          <div style={{display: 'flex', gap: 4}}>
            <button
              type="button"
              className="btn"
              onClick={e => {
                e.stopPropagation();
                onInspectRelations(ev.事件ID);
              }}
              title="查看局部关系"
            >
              <GitBranch size={12} />
              <span>关系</span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={e => {
                e.stopPropagation();
                onOpenFile(toProjectPath(ev.文件));
              }}
              title="打开事件源码"
            >
              <FileCode2 size={12} />
              <span>源码</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  const quotesTotal = snapshot.台词统计.总计;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">世界主树</h2>
          <div className="muted" style={{fontSize: 12}}>
            共 {snapshot.事件.length} 个事件 · {snapshot.事件串.length} 条事件串 · 当前筛选命中 {filteredEvents.length} 项
          </div>
        </div>
        <div style={{display: 'flex', gap: 6, flexWrap: 'wrap'}}>
          <button
            type="button"
            className={showQuotes ? 'btn btn-active' : 'btn'}
            onClick={() => setShowQuotes(v => !v)}
          >
            <MessageSquareQuote size={13} />
            <span>台词统计</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={exporting}
            onClick={() => {
              void handleExportMarkdown();
            }}
          >
            <Download size={13} />
            <span>{exporting ? '导出中…' : '导出事件树 Markdown'}</span>
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          type="search"
          className="input"
          style={{maxWidth: 240}}
          placeholder="搜索事件 ID / 标题 / 概要 / 标签…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <select
          className="select"
          style={{width: 'auto', minWidth: 130}}
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value)}
        >
          <option value="">全部角色组</option>
          {snapshot.角色组.map(g => (
            <option key={g.角色组ID} value={g.角色组ID}>
              {g.显示名}（{g.角色组ID}）
            </option>
          ))}
        </select>
        <select
          className="select"
          style={{width: 'auto', minWidth: 120}}
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
        >
          <option value="">全部主类型</option>
          {snapshot.分类.主类型.map(t => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select
          className="select"
          style={{width: 'auto', minWidth: 110}}
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as 'all' | 'reachable' | 'unreachable')}
        >
          <option value="all">全部可达状态</option>
          <option value="reachable">仅可达</option>
          <option value="unreachable">仅不可达</option>
        </select>
      </div>

      {showQuotes && (
        <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 10}}>
          <div style={{fontWeight: 600}}>台词统计总览</div>
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">角色位置</div>
              <div className="stat-value">{quotesTotal.角色位置总数}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">有台词位置</div>
              <div className="stat-value">{quotesTotal.有台词角色位置数}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">候选台词总数</div>
              <div className="stat-value">{quotesTotal.候选台词总数}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">原台词 / 占比</div>
              <div className="stat-value">
                {quotesTotal.原台词数}（{(quotesTotal.原台词占比 * 100).toFixed(1)}%）
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">作者台词</div>
              <div className="stat-value">{quotesTotal.作者台词数}</div>
            </div>
          </div>
          {snapshot.台词统计.按角色组.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>角色组</th>
                  <th>角色位置</th>
                  <th>有台词</th>
                  <th>候选台词</th>
                  <th>原台词</th>
                  <th>作者台词</th>
                  <th>原台词占比</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.台词统计.按角色组.map(row => (
                  <tr key={row.角色组ID}>
                    <td>{row.显示名}（{row.角色组ID}）</td>
                    <td>{row.角色位置数}</td>
                    <td>{row.有台词角色位置数}</td>
                    <td>{row.候选台词总数}</td>
                    <td>{row.原台词数}</td>
                    <td>{row.作者台词数}</td>
                    <td>{(row.原台词占比 * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {exportedMd !== null && (
        <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <strong>事件树 Markdown 导出</strong>
            <div style={{display: 'flex', gap: 6}}>
              <button type="button" className="btn" onClick={() => { void handleCopyMarkdown(); }}>
                <Copy size={12} />
                <span>复制</span>
              </button>
              <button type="button" className="btn" onClick={handleDownloadMarkdown}>
                <Download size={12} />
                <span>下载 .md</span>
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setExportedMd(null)}>
                收起
              </button>
            </div>
          </div>
          <pre className="code-block">{exportedMd}</pre>
        </div>
      )}

      {selectedEvent && (
        <div className="card" style={{borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 8}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8}}>
            <div>
              <strong>{selectedEvent.事件标题}</strong>
              <span className="muted mono" style={{marginLeft: 8}}>{selectedEvent.事件ID}</span>
            </div>
            <div style={{display: 'flex', gap: 6}}>
              <button type="button" className="btn" onClick={() => onInspectRelations(selectedEvent.事件ID)}>
                <GitBranch size={12} />
                <span>查看局部关系</span>
              </button>
              <button type="button" className="btn btn-primary" onClick={() => onOpenFile(toProjectPath(selectedEvent.文件))}>
                <FileCode2 size={12} />
                <span>打开 事件.txt</span>
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSelectedEventId(null)}>
                关闭详情
              </button>
            </div>
          </div>
          <div className="muted" style={{fontSize: 12}}>
            时间：{selectedEvent.触发时间.最早 ?? '未知'} ~ {selectedEvent.触发时间.最晚 ?? '未知'} ·
            确认策略：{selectedEvent.确认策略 ?? '未知'} ·
            默认分支：{selectedEvent.默认分支 ?? '无'}
          </div>
          {selectedEvent.事件概要 && <div>{selectedEvent.事件概要}</div>}
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
            {selectedEvent.分支.map((br, idx) => (
              <span key={br.分支ID ?? idx} className={br.默认 ? 'badge badge-accent' : 'badge'}>
                分支：{br.分支ID ?? '未命名'}{br.默认 ? '（默认）' : ''} · 变化 {br.变化.length} 条
              </span>
            ))}
          </div>
          {selectedEvent.角色位置.length > 0 && (
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center'}}>
              <span className="muted" style={{fontSize: 12}}>角色位置文件：</span>
              {selectedEvent.角色位置.map(pos => (
                <button
                  key={pos.文件}
                  type="button"
                  className="btn"
                  onClick={() => onOpenFile(toProjectPath(pos.文件))}
                >
                  {pos.角色组ID ?? pos.文件}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {snapshot.事件串.map(chain => {
        const members = chain.事件
          .filter(id => filteredIdSet.has(id))
          .map(id => eventById.get(id))
          .filter((item): item is ViewEventItem => Boolean(item));
        if (!members.length) return null;
        return (
          <section key={chain.事件串ID} style={{display: 'flex', flexDirection: 'column', gap: 8}}>
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
                <strong>事件串：{chain.事件串ID}</strong>
                <span className="badge">{members.length} / {chain.事件.length} 事件</span>
                {chain.概述 && <span className="muted" style={{fontSize: 12}}>{chain.概述}</span>}
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => onOpenFile(toProjectPath(chain.文件))}>
                <FileCode2 size={12} />
                <span>打开定义</span>
              </button>
            </div>
            <div className="card-grid">{members.map(renderEventCard)}</div>
          </section>
        );
      })}

      {independentEvents.length > 0 && (
        <section style={{display: 'flex', flexDirection: 'column', gap: 8}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
            <strong>独立事件</strong>
            <span className="badge">{independentEvents.length}</span>
          </div>
          <div className="card-grid">{independentEvents.map(renderEventCard)}</div>
        </section>
      )}

      {filteredEvents.length === 0 && <div className="empty-state">没有符合当前筛选条件的事件</div>}
    </div>
  );
}
