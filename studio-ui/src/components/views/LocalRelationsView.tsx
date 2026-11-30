import {useEffect, useState} from 'react';
import {FileCode2, GitBranch} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {LocalRelationNode, LocalRelationsResult, ViewSnapshot} from '../../bridge/types';

export interface LocalRelationsViewProps {
  snapshot: ViewSnapshot | null;
  initialEventId: string | null;
  onOpenFile: (path: string) => void;
}

export function LocalRelationsView({
  snapshot,
  initialEventId,
  onOpenFile,
}: LocalRelationsViewProps) {
  const bridge = useStudioBridge();
  const [eventId, setEventId] = useState<string>(initialEventId ?? '');
  const [depth, setDepth] = useState<number>(2);
  const [data, setData] = useState<LocalRelationsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialEventId) {
      setEventId(initialEventId);
    } else if (!eventId && snapshot?.事件.length) {
      setEventId(snapshot.事件[0].事件ID);
    }
  }, [initialEventId, snapshot, eventId]);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    bridge.getLocalRelations(eventId, depth)
      .then(res => {
        if (!cancelled) setData(res);
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载局部关系失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge, eventId, depth]);

  const renderNodeList = (title: string, badgeClass: string, items: LocalRelationNode[]) => (
    <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
        <strong>{title}</strong>
        <span className={`badge ${badgeClass}`}>{items.length}</span>
      </div>
      {items.length === 0 ? (
        <div className="muted" style={{fontSize: 12}}>无</div>
      ) : (
        <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
          {items.map(node => (
            <div
              key={`${title}:${node.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 8px',
                borderRadius: 5,
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
              }}
            >
              <div style={{minWidth: 0}}>
                <div style={{fontWeight: 500}}>
                  {node.title}
                  <span className="muted mono" style={{fontSize: 11, marginLeft: 6}}>{node.id}</span>
                </div>
                <div className="muted" style={{fontSize: 11.5}}>
                  距离 {node.distance} 层 · {node.timeStart ?? '未知'} ~ {node.timeEnd ?? '未知'}
                </div>
              </div>
              <div style={{display: 'flex', gap: 4, flexShrink: 0}}>
                <button type="button" className="btn" onClick={() => setEventId(node.id)}>
                  <GitBranch size={12} />
                  <span>聚焦</span>
                </button>
                <button type="button" className="btn" onClick={() => onOpenFile(node.file)}>
                  <FileCode2 size={12} />
                  <span>源码</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (!snapshot) return <div className="empty-state">正在加载事件列表…</div>;
  if (!snapshot.事件.length) return <div className="empty-state">当前世界书暂无预设事件</div>;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">局部关系</h2>
          <div className="muted" style={{fontSize: 12}}>展开选定事件的 1–5 层上下游前置、排斥与普通关联</div>
        </div>
      </div>

      <div className="filter-bar">
        <select
          className="select"
          style={{maxWidth: 320}}
          value={eventId}
          onChange={e => setEventId(e.target.value)}
        >
          {snapshot.事件.map(ev => (
            <option key={ev.事件ID} value={ev.事件ID}>
              {ev.事件标题}（{ev.事件ID}）
            </option>
          ))}
        </select>
        <label style={{display: 'inline-flex', alignItems: 'center', gap: 6}}>
          <span className="muted">展开深度：</span>
          <select
            className="select"
            style={{width: 'auto'}}
            value={depth}
            onChange={e => setDepth(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5].map(d => (
              <option key={d} value={d}>{d} 层</option>
            ))}
          </select>
        </label>
        {data && (
          <button type="button" className="btn" onClick={() => onOpenFile(data.center.file)}>
            <FileCode2 size={13} />
            <span>打开中心事件源码</span>
          </button>
        )}
      </div>

      {loading && <div className="muted">计算局部关系中…</div>}
      {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

      {data && !loading && (
        <>
          <div className="card" style={{borderColor: 'var(--accent)'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8}}>
              <div>
                <strong>中心事件：{data.center.title}</strong>
                <span className="muted mono" style={{marginLeft: 8}}>{data.center.id}</span>
              </div>
              <span className={data.center.reachable ? 'badge badge-accent' : 'badge badge-warn'}>
                {data.center.reachable ? '可达' : '不可达'}
              </span>
            </div>
            <div className="muted" style={{fontSize: 12, marginTop: 4}}>
              时间窗口：{data.center.timeStart ?? '未知'} ~ {data.center.timeEnd ?? '未知'} ·
              级联失活下游（若排除此事件）：{data.impactDownstream.length ? data.impactDownstream.join('、') : '无'}
            </div>
          </div>

          <div className="card-grid">
            {renderNodeList('上游前置依赖', 'badge-info', data.upstream)}
            {renderNodeList('下游依赖事件', 'badge-accent', data.downstream)}
            {renderNodeList('排斥关系', 'badge-err', data.exclusions)}
            {renderNodeList('普通关联事件', '', data.associations)}
          </div>

          <div className="card">
            <div style={{fontWeight: 600, marginBottom: 8}}>邻域边明细（{data.edges.length} 条）</div>
            {data.edges.length === 0 ? (
              <div className="muted" style={{fontSize: 12}}>当前深度内无事件间边</div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>来源事件</th>
                    <th>目标事件</th>
                    <th>关系类型</th>
                    <th>极性</th>
                    <th>字段位置</th>
                  </tr>
                </thead>
                <tbody>
                  {data.edges.map((edge, idx) => (
                    <tr key={`${edge.from}:${edge.to}:${edge.field}:${idx}`}>
                      <td className="mono">{edge.from}</td>
                      <td className="mono">{edge.to}</td>
                      <td>{edge.kind}</td>
                      <td>{edge.polarity ?? '—'}</td>
                      <td className="mono muted">{edge.field}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
