import {useMemo, useState} from 'react';
import {Play, Plus, RotateCcw, Search, Trash2} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {FileEntry, ViewSnapshot, WhatIfResult} from '../../bridge/types';
import {
  extractWorldlineIds,
  filterEventsByQuery,
  filterGroupsByQuery,
} from '../../utils/worldlineOptions';

export interface WhatIfViewProps {
  snapshot: ViewSnapshot | null;
  files?: ReadonlyArray<FileEntry>;
  onInspectRelations: (eventId: string) => void;
}

export function WhatIfView({snapshot, files = [], onInspectRelations}: WhatIfViewProps) {
  const bridge = useStudioBridge();
  const [planId, setPlanId] = useState('');
  const [worldline, setWorldline] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [disabledGroups, setDisabledGroups] = useState<string[]>([]);
  const [branches, setBranches] = useState<Array<{事件ID: string; 分支ID: string}>>([]);
  const [excludeQuery, setExcludeQuery] = useState('');
  const [groupQuery, setGroupQuery] = useState('');
  const [branchQuery, setBranchQuery] = useState('');
  const [excludePick, setExcludePick] = useState('');
  const [groupPick, setGroupPick] = useState('');
  const [branchEventPick, setBranchEventPick] = useState('');
  const [branchIdPick, setBranchIdPick] = useState('');
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const worldlines = useMemo(() => extractWorldlineIds(files), [files]);

  const filteredExcludeEvents = useMemo(
    () => filterEventsByQuery(snapshot?.事件 ?? [], excludeQuery),
    [snapshot, excludeQuery],
  );

  const filteredGroups = useMemo(
    () => filterGroupsByQuery(snapshot?.角色组 ?? [], groupQuery),
    [snapshot, groupQuery],
  );

  const branchedEvents = useMemo(
    () => (snapshot?.事件 ?? []).filter(e => e.分支.length > 0),
    [snapshot],
  );

  const filteredBranchEvents = useMemo(
    () => filterEventsByQuery(branchedEvents, branchQuery),
    [branchedEvents, branchQuery],
  );

  const selectedEventObj = useMemo(
    () => (snapshot?.事件 ?? []).find(e => e.事件ID === branchEventPick) ?? null,
    [snapshot, branchEventPick],
  );

  const runSimulation = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.runWhatIf({
        ...(planId ? {方案: planId} : {}),
        ...(worldline ? {世界线: worldline} : {}),
        排除: excluded,
        分支: branches,
        停用角色组: disabledGroups,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '如果推演执行失败');
    } finally {
      setRunning(false);
    }
  };

  const resetAll = () => {
    setPlanId('');
    setWorldline('');
    setExcluded([]);
    setDisabledGroups([]);
    setBranches([]);
    setExcludeQuery('');
    setGroupQuery('');
    setBranchQuery('');
    setExcludePick('');
    setGroupPick('');
    setBranchEventPick('');
    setBranchIdPick('');
    setResult(null);
    setError(null);
  };

  if (!snapshot) return <div className="empty-state">正在加载推演参数…</div>;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">如果推演（What-If）</h2>
          <div className="muted" style={{fontSize: 12}}>
            对照默认封卷与假设条件下的下游事件变化（新排除、新可达、分支切换、事件串中断）
          </div>
        </div>
        <div style={{display: 'flex', gap: 6}}>
          <button type="button" className="btn" onClick={resetAll}>
            <RotateCcw size={13} />
            <span>重置</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running}
            onClick={() => { void runSimulation(); }}
          >
            <Play size={13} />
            <span>{running ? '推演中…' : '执行推演'}</span>
          </button>
        </div>
      </div>

      <div className="card" style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12}}>
        <div className="form-field">
          <label className="form-label">开局方案（可选）</label>
          <select className="select" value={planId} onChange={e => setPlanId(e.target.value)}>
            <option value="">（无方案 · 仅按时间轴末尾默认封卷）</option>
            {snapshot.开局.方案.map(p => (
              <option key={p.方案ID} value={p.方案ID}>
                {p.方案ID}{p.开局时间 ? ` · ${p.开局时间}` : ''}
              </option>
            ))}
          </select>
        </div>

        {worldlines.length > 0 && (
          <div className="form-field">
            <label className="form-label">世界线（可选）</label>
            <select
              className="select"
              data-worldline-select="true"
              value={worldline}
              onChange={e => setWorldline(e.target.value)}
            >
              <option value="">（默认世界线）</option>
              {worldlines.map(wl => (
                <option key={wl} value={wl}>
                  {wl}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-field">
          <div className="picker-label-row">
            <label className="form-label">排除事件（设为未发生）</label>
            <span className="muted picker-count">
              {excludeQuery.trim()
                ? `匹配 ${filteredExcludeEvents.length} / ${snapshot.事件.length}`
                : `共 ${snapshot.事件.length} 项`}
            </span>
          </div>
          <div className="picker-search-wrap">
            <Search size={12} className="picker-search-icon" />
            <input
              type="search"
              className="input picker-search-input"
              placeholder="筛选事件标题 / ID / 标签…"
              value={excludeQuery}
              onChange={e => setExcludeQuery(e.target.value)}
              data-whatif-filter="exclude"
            />
          </div>
          <div style={{display: 'flex', gap: 6}}>
            <select className="select" value={excludePick} onChange={e => setExcludePick(e.target.value)}>
              <option value="">
                {filteredExcludeEvents.length === 0 ? '无匹配事件' : '选择事件…'}
              </option>
              {filteredExcludeEvents.map(ev => (
                <option key={ev.事件ID} value={ev.事件ID}>
                  {ev.事件标题}（{ev.事件ID}）
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!excludePick || excluded.includes(excludePick)}
              onClick={() => {
                if (!excludePick || excluded.includes(excludePick)) return;
                setExcluded(prev => [...prev, excludePick]);
                setBranches(prev => prev.filter(b => b.事件ID !== excludePick));
                setExcludePick('');
              }}
              title="添加到排除事件"
            >
              <Plus size={13} />
            </button>
          </div>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 4}}>
            {excluded.map(id => (
              <span key={id} className="badge badge-err">
                {id}
                <button
                  type="button"
                  style={{border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex', color: 'inherit'}}
                  onClick={() => setExcluded(prev => prev.filter(x => x !== id))}
                  aria-label={`移除排除事件 ${id}`}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="form-field">
          <div className="picker-label-row">
            <label className="form-label">停用角色组</label>
            <span className="muted picker-count">
              {groupQuery.trim()
                ? `匹配 ${filteredGroups.length} / ${snapshot.角色组.length}`
                : `共 ${snapshot.角色组.length} 项`}
            </span>
          </div>
          <div className="picker-search-wrap">
            <Search size={12} className="picker-search-icon" />
            <input
              type="search"
              className="input picker-search-input"
              placeholder="筛选角色显示名 / ID / 别名…"
              value={groupQuery}
              onChange={e => setGroupQuery(e.target.value)}
              data-whatif-filter="group"
            />
          </div>
          <div style={{display: 'flex', gap: 6}}>
            <select className="select" value={groupPick} onChange={e => setGroupPick(e.target.value)}>
              <option value="">
                {filteredGroups.length === 0 ? '无匹配角色组' : '选择角色组…'}
              </option>
              {filteredGroups.map(g => (
                <option key={g.角色组ID} value={g.角色组ID}>
                  {g.显示名}（{g.角色组ID}）
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!groupPick || disabledGroups.includes(groupPick)}
              onClick={() => {
                if (!groupPick || disabledGroups.includes(groupPick)) return;
                setDisabledGroups(prev => [...prev, groupPick]);
                setGroupPick('');
              }}
              title="添加到停用角色组"
            >
              <Plus size={13} />
            </button>
          </div>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 4}}>
            {disabledGroups.map(id => (
              <span key={id} className="badge badge-warn">
                {id}
                <button
                  type="button"
                  style={{border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex', color: 'inherit'}}
                  onClick={() => setDisabledGroups(prev => prev.filter(x => x !== id))}
                  aria-label={`移除停用角色组 ${id}`}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="form-field">
          <div className="picker-label-row">
            <label className="form-label">指定事件分支</label>
            <span className="muted picker-count">
              {branchQuery.trim()
                ? `匹配 ${filteredBranchEvents.length} / ${branchedEvents.length}`
                : `共 ${branchedEvents.length} 项`}
            </span>
          </div>
          <div className="picker-search-wrap">
            <Search size={12} className="picker-search-icon" />
            <input
              type="search"
              className="input picker-search-input"
              placeholder="筛选含分支的事件标题 / ID…"
              value={branchQuery}
              onChange={e => setBranchQuery(e.target.value)}
              data-whatif-filter="branch"
            />
          </div>
          <div style={{display: 'flex', gap: 6}}>
            <select
              className="select"
              value={branchEventPick}
              onChange={e => {
                setBranchEventPick(e.target.value);
                setBranchIdPick('');
              }}
            >
              <option value="">
                {filteredBranchEvents.length === 0 ? '无匹配事件' : '选择事件…'}
              </option>
              {filteredBranchEvents.map(ev => (
                <option key={ev.事件ID} value={ev.事件ID}>{ev.事件标题}（{ev.事件ID}）</option>
              ))}
            </select>
            <select
              className="select"
              value={branchIdPick}
              disabled={!selectedEventObj}
              onChange={e => setBranchIdPick(e.target.value)}
            >
              <option value="">分支…</option>
              {(selectedEventObj?.分支 ?? []).map((br, idx) => (
                <option key={br.分支ID ?? idx} value={br.分支ID ?? ''}>
                  {br.分支ID}{br.默认 ? '（默认）' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!branchEventPick || !branchIdPick}
              onClick={() => {
                setExcluded(prev => prev.filter(x => x !== branchEventPick));
                setBranches(prev => [
                  ...prev.filter(x => x.事件ID !== branchEventPick),
                  {事件ID: branchEventPick, 分支ID: branchIdPick},
                ]);
                setBranchEventPick('');
                setBranchIdPick('');
              }}
              title="添加事件分支覆写"
            >
              <Plus size={13} />
            </button>
          </div>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 4}}>
            {branches.map(item => (
              <span key={item.事件ID} className="badge badge-info">
                {item.事件ID} → {item.分支ID}
                <button
                  type="button"
                  style={{border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex', color: 'inherit'}}
                  onClick={() => setBranches(prev => prev.filter(x => x.事件ID !== item.事件ID))}
                  aria-label={`移除事件分支 ${item.事件ID}`}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>

      {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

      {result && (
        <>
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">不再发生（新排除）</div>
              <div className="stat-value" style={{color: result.没发生.length ? 'var(--err)' : undefined}}>
                {result.没发生.length}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">新发生（新可达）</div>
              <div className="stat-value" style={{color: result.新发生.length ? 'var(--accent-text)' : undefined}}>
                {result.新发生.length}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">分支变更</div>
              <div className="stat-value" style={{color: result.分支不同.length ? 'var(--info)' : undefined}}>
                {result.分支不同.length}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">停住的事件串</div>
              <div className="stat-value" style={{color: result.停住的事件串.length ? 'var(--warn)' : undefined}}>
                {result.停住的事件串.length}
              </div>
            </div>
          </div>

          {result.异常.length > 0 && (
            <div className="card" style={{borderColor: 'var(--err)'}}>
              <strong style={{color: 'var(--err)'}}>推演异常（{result.异常.length}）</strong>
              <ul style={{margin: '6px 0 0', paddingLeft: 18}}>
                {result.异常.map((item, idx) => (
                  <li key={idx}>[{item.规则}] {item.说明}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="card-grid">
            <div className="card">
              <strong>不再发生（{result.没发生.length}）</strong>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8}}>
                {result.没发生.length === 0 ? <span className="muted">无</span> : result.没发生.map(id => (
                  <button key={id} type="button" className="btn btn-danger" onClick={() => onInspectRelations(id)}>
                    {id}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <strong>新发生（{result.新发生.length}）</strong>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8}}>
                {result.新发生.length === 0 ? <span className="muted">无</span> : result.新发生.map(id => (
                  <button key={id} type="button" className="btn btn-active" onClick={() => onInspectRelations(id)}>
                    {id}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <strong>分支不同（{result.分支不同.length}）</strong>
              <div style={{display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8}}>
                {result.分支不同.length === 0 ? <span className="muted">无</span> : result.分支不同.map(row => (
                  <div key={row.事件ID} style={{fontSize: 12}}>
                    <button type="button" className="btn btn-ghost" onClick={() => onInspectRelations(row.事件ID)}>
                      {row.事件ID}
                    </button>
                    <span className="muted">：{row.默认分支} → </span>
                    <strong style={{color: 'var(--info)'}}>{row.if分支}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <strong>停住的事件串（{result.停住的事件串.length}）</strong>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8}}>
                {result.停住的事件串.length === 0 ? <span className="muted">无</span> : result.停住的事件串.map(id => (
                  <span key={id} className="badge badge-warn">{id}</span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
