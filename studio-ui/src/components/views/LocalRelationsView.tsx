import {useEffect, useId, useMemo, useRef, useState} from 'react';
import type {PointerEvent as ReactPointerEvent} from 'react';
import {FileCode2, GitBranch, List, Network, RotateCcw} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {LocalRelationNode, LocalRelationsResult, ViewSnapshot} from '../../bridge/types';
import {
  computeGraphEdges,
  computeLocalGraphLayout,
  relationRoleLabel,
  safeDisplayText,
} from '../../utils/worldTreeLayout';
import type {Point, Rect} from '../../utils/worldTreeLayout';

export interface LocalRelationsViewProps {
  snapshot: ViewSnapshot | null;
  initialEventId: string | null;
  jumpSeq?: number;
  refreshSeq?: number;
  onOpenFile: (path: string) => void;
}

type RelationsViewMode = 'graph' | 'list';

interface DragState {
  nodeId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

export function LocalRelationsView({
  snapshot,
  initialEventId,
  jumpSeq = 0,
  refreshSeq = 0,
  onOpenFile,
}: LocalRelationsViewProps) {
  const bridge = useStudioBridge();
  const markerPrefix = useId().replace(/:/g, '');
  const [viewMode, setViewMode] = useState<RelationsViewMode>('graph');
  const [eventId, setEventId] = useState<string>(initialEventId ?? '');
  const [depth, setDepth] = useState<number>(2);
  const [data, setData] = useState<LocalRelationsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [manualPositions, setManualPositions] = useState<Record<string, Point>>({});
  const dragRef = useRef<DragState | null>(null);
  const justDraggedIdRef = useRef<string | null>(null);

  // 仅响应外部跳转（如从世界主树点击「关系」），严禁依赖 eventId 导致用户手动切换聚焦时弹回
  useEffect(() => {
    if (initialEventId) {
      setEventId(initialEventId);
    }
  }, [initialEventId, jumpSeq]);

  // 仅在尚未选中有效事件时初始化默认事件
  useEffect(() => {
    if (!snapshot?.事件.length) return;
    setEventId(prev => {
      if (prev && snapshot.事件.some(ev => ev.事件ID === prev)) return prev;
      return snapshot.事件[0].事件ID;
    });
  }, [snapshot]);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setManualPositions({});
    setSelectedNodeId(eventId);
    bridge.getLocalRelations(eventId, depth)
      .then(res => {
        if (!cancelled) {
          setData(res);
          setSelectedNodeId(res.center.id);
        }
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
  }, [bridge, eventId, depth, refreshSeq]);

  const baseLayout = useMemo(() => {
    if (!data) return null;
    return computeLocalGraphLayout(data);
  }, [data]);

  const resolvedNodes = useMemo(() => {
    if (!baseLayout) return [];
    return baseLayout.nodes.map(item => {
      const override = manualPositions[item.node.id];
      return override
        ? {...item, x: override.x, y: override.y}
        : item;
    });
  }, [baseLayout, manualPositions]);

  const nodeRectMap = useMemo(() => {
    const map = new Map<string, Rect>();
    for (const item of resolvedNodes) {
      map.set(item.node.id, {
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
      });
    }
    return map;
  }, [resolvedNodes]);

  const graphEdges = useMemo(() => {
    if (!data || nodeRectMap.size === 0) return [];
    return computeGraphEdges(data.edges, nodeRectMap);
  }, [data, nodeRectMap]);

  const stageBounds = useMemo(() => {
    let width = baseLayout?.width ?? 760;
    let height = baseLayout?.height ?? 420;
    for (const item of resolvedNodes) {
      width = Math.max(width, Math.ceil(item.x + item.width + 88));
      height = Math.max(height, Math.ceil(item.y + item.height + 88));
    }
    return {width, height};
  }, [baseLayout, resolvedNodes]);

  const selectedNode: LocalRelationNode | null = useMemo(() => {
    if (!data) return null;
    if (selectedNodeId) {
      if (data.center.id === selectedNodeId) return data.center;
      const found = data.nodes.find(n => n.id === selectedNodeId);
      if (found) return found;
    }
    return data.center;
  }, [data, selectedNodeId]);

  const hasManualLayout = Object.keys(manualPositions).length > 0;

  const handleNodePointerDown = (
    nodeId: string,
    currentX: number,
    currentY: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (e.button !== 0) return;
    dragRef.current = {
      nodeId,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: currentX,
      originY: currentY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if ((e.buttons & 1) === 0) {
      handleNodePointerFinish(e);
      return;
    }
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    const nextX = Math.max(12, Math.round(drag.originX + dx));
    const nextY = Math.max(12, Math.round(drag.originY + dy));
    setManualPositions(prev => ({
      ...prev,
      [drag.nodeId]: {x: nextX, y: nextY},
    }));
  };

  const handleNodePointerFinish = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 指针捕获可能已由浏览器释放
    }
    if (drag.moved) {
      justDraggedIdRef.current = drag.nodeId;
    }
  };

  const handleNodeClick = (nodeId: string) => {
    if (justDraggedIdRef.current === nodeId) {
      justDraggedIdRef.current = null;
      return;
    }
    setSelectedNodeId(nodeId);
  };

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
                  {safeDisplayText(node.title, safeDisplayText(node.id))}
                  <span className="muted mono" style={{fontSize: 11, marginLeft: 6}}>{safeDisplayText(node.id)}</span>
                </div>
                <div className="muted" style={{fontSize: 11.5}}>
                  距离 {node.distance} 层 · {safeDisplayText(node.timeStart, '未知')} ~ {safeDisplayText(node.timeEnd, '未知')}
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

      <div className="filter-bar relations-filter-bar">
        <div className="relations-filter-left">
          <select
            className="select"
            style={{maxWidth: 320}}
            value={eventId}
            onChange={e => setEventId(e.target.value)}
          >
            {snapshot.事件.map(ev => (
              <option key={ev.事件ID} value={ev.事件ID}>
                {safeDisplayText(ev.事件标题, safeDisplayText(ev.事件ID))}（{safeDisplayText(ev.事件ID)}）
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

        <div className="segmented-control" role="tablist" aria-label="局部关系视图模式">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'graph'}
            className={viewMode === 'graph' ? 'segmented-btn active' : 'segmented-btn'}
            onClick={() => setViewMode('graph')}
          >
            <Network size={13} />
            <span>连线图</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            className={viewMode === 'list' ? 'segmented-btn active' : 'segmented-btn'}
            onClick={() => setViewMode('list')}
          >
            <List size={13} />
            <span>列表</span>
          </button>
        </div>
      </div>

      {loading && <div className="muted">计算局部关系中…</div>}
      {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

      {data && !loading && (
        <>
          <div className="card" style={{borderColor: 'var(--accent)'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
              <div>
                <strong>中心事件：{safeDisplayText(data.center.title, safeDisplayText(data.center.id))}</strong>
                <span className="muted mono" style={{marginLeft: 8}}>{safeDisplayText(data.center.id)}</span>
              </div>
              <span className={data.center.reachable ? 'badge badge-accent' : 'badge badge-warn'}>
                {data.center.reachable ? '可达' : '不可达'}
              </span>
            </div>
            <div className="muted" style={{fontSize: 12, marginTop: 4}}>
              时间窗口：{safeDisplayText(data.center.timeStart, '未知')} ~ {safeDisplayText(data.center.timeEnd, '未知')} ·
              级联失活下游（若排除此事件）：{data.impactDownstream.length ? data.impactDownstream.map(id => safeDisplayText(id)).join('、') : '无'}
            </div>
          </div>

          {viewMode === 'graph' ? (
            <div className="graph-shell">
              <div className="graph-toolbar">
                <div className="graph-legend" aria-label="关系边图例">
                  <span className="graph-legend-item">
                    <span className="graph-legend-line condition" aria-hidden="true" />
                    <span>事件确认前置</span>
                  </span>
                  <span className="graph-legend-item">
                    <span className="graph-legend-line exclusion" aria-hidden="true" />
                    <span>排斥</span>
                  </span>
                  <span className="graph-legend-item">
                    <span className="graph-legend-line association" aria-hidden="true" />
                    <span>普通关联</span>
                  </span>
                </div>
                <div className="graph-toolbar-actions">
                  <span className="badge">
                    {resolvedNodes.length} 节点 · {graphEdges.length} 条边
                  </span>
                  <span className="muted" style={{fontSize: 11.5}}>
                    拖拽节点可微调位置 · 双击设为聚焦中心
                  </span>
                  <button
                    type="button"
                    className="btn"
                    disabled={!hasManualLayout}
                    onClick={() => setManualPositions({})}
                  >
                    <RotateCcw size={12} />
                    <span>重置布局</span>
                  </button>
                </div>
              </div>

              {selectedNode && (
                <div className="graph-selection-bar">
                  <div className="graph-selection-info">
                    <div className="graph-selection-title-row">
                      <strong>{safeDisplayText(selectedNode.title, safeDisplayText(selectedNode.id))}</strong>
                      <span className="muted mono" style={{fontSize: 11.5}}>{safeDisplayText(selectedNode.id)}</span>
                      <span
                        className={
                          selectedNode.role === 'center'
                            ? 'badge badge-accent'
                            : selectedNode.role === 'exclusion'
                              ? 'badge badge-err'
                              : selectedNode.role === 'association'
                                ? 'badge badge-info'
                                : 'badge'
                        }
                      >
                        {relationRoleLabel(selectedNode.role, selectedNode.distance)}
                      </span>
                      <span className={selectedNode.reachable ? 'badge badge-accent' : 'badge badge-warn'}>
                        {selectedNode.reachable ? '可达' : '不可达'}
                      </span>
                    </div>
                    <div className="muted" style={{fontSize: 11.5}}>
                      时间：{safeDisplayText(selectedNode.timeStart, '未知')} ~ {safeDisplayText(selectedNode.timeEnd, '未知')}
                      {selectedNode.mainType ? ` · 主类型：${safeDisplayText(selectedNode.mainType)}` : ''}
                    </div>
                  </div>
                  <div className="graph-selection-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={selectedNode.id === data.center.id}
                      onClick={() => setEventId(selectedNode.id)}
                    >
                      <GitBranch size={12} />
                      <span>设为聚焦中心</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onOpenFile(selectedNode.file)}
                    >
                      <FileCode2 size={12} />
                      <span>打开源码</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="graph-viewport">
                <div
                  className="graph-stage"
                  style={{width: stageBounds.width, height: stageBounds.height}}
                >
                  <svg
                    className="graph-svg"
                    width={stageBounds.width}
                    height={stageBounds.height}
                    viewBox={`0 0 ${stageBounds.width} ${stageBounds.height}`}
                    preserveAspectRatio="xMinYMin meet"
                    aria-hidden="true"
                  >
                    <defs>
                      <marker
                        id={`${markerPrefix}-condition`}
                        viewBox="0 0 10 10"
                        refX={9}
                        refY={5}
                        markerWidth={6}
                        markerHeight={6}
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" className="graph-marker-condition" />
                      </marker>
                      <marker
                        id={`${markerPrefix}-exclusion`}
                        viewBox="0 0 10 10"
                        refX={9}
                        refY={5}
                        markerWidth={6}
                        markerHeight={6}
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" className="graph-marker-exclusion" />
                      </marker>
                      <marker
                        id={`${markerPrefix}-association`}
                        viewBox="0 0 10 10"
                        refX={9}
                        refY={5}
                        markerWidth={6}
                        markerHeight={6}
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" className="graph-marker-association" />
                      </marker>
                    </defs>

                    <g className="graph-edge-layer">
                      {graphEdges.map(item => (
                        <g key={item.key}>
                          {item.geometry.kind === 'path' && item.geometry.d ? (
                            <path
                              d={item.geometry.d}
                              className={`graph-edge graph-edge-${item.visualKind}`}
                              markerEnd={`url(#${markerPrefix}-${item.visualKind})`}
                            />
                          ) : (
                            <line
                              x1={item.geometry.start.x}
                              y1={item.geometry.start.y}
                              x2={item.geometry.end.x}
                              y2={item.geometry.end.y}
                              className={`graph-edge graph-edge-${item.visualKind}`}
                              markerEnd={`url(#${markerPrefix}-${item.visualKind})`}
                            />
                          )}
                          <text
                            x={item.geometry.label.x}
                            y={item.geometry.label.y}
                            textAnchor="middle"
                            className={`graph-edge-label graph-edge-label-${item.visualKind}`}
                          >
                            {item.labelText}
                          </text>
                        </g>
                      ))}
                    </g>
                  </svg>

                  {resolvedNodes.map(item => {
                    const node = item.node;
                    const isSelected = selectedNode?.id === node.id;
                    const nodeTitle = safeDisplayText(node.title, safeDisplayText(node.id));
                    const nodeMainType = safeDisplayText(node.mainType);
                    return (
                      <button
                        key={node.id}
                        type="button"
                        className={`graph-node graph-node-${node.role}${isSelected ? ' selected' : ''}`}
                        style={{
                          left: item.x,
                          top: item.y,
                          width: item.width,
                          minHeight: item.height,
                        }}
                        aria-label={`事件 ${nodeTitle}，${relationRoleLabel(node.role, node.distance)}`}
                        onPointerDown={e => handleNodePointerDown(node.id, item.x, item.y, e)}
                        onPointerMove={handleNodePointerMove}
                        onPointerUp={handleNodePointerFinish}
                        onPointerCancel={handleNodePointerFinish}
                        onLostPointerCapture={handleNodePointerFinish}
                        onClick={() => handleNodeClick(node.id)}
                        onDoubleClick={() => setEventId(node.id)}
                      >
                        <div className="graph-node-head">
                          <strong className="graph-node-title">{nodeTitle}</strong>
                          <span className={node.reachable ? 'badge badge-accent' : 'badge badge-warn'}>
                            {node.reachable ? '可达' : '不可达'}
                          </span>
                        </div>
                        <div className="graph-node-sub mono">
                          {safeDisplayText(node.id)} · {safeDisplayText(node.timeStart, '未知')} ~ {safeDisplayText(node.timeEnd, '未知')}
                        </div>
                        <div className="graph-node-foot">
                          <span className="graph-node-role-pill">
                            {relationRoleLabel(node.role, node.distance)}
                          </span>
                          {nodeMainType && (
                            <span className="muted" style={{fontSize: 10.5}}>{nodeMainType}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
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
        </>
      )}
    </div>
  );
}
