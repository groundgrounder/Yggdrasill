import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  LayoutGrid,
  Maximize2,
  MessageSquareQuote,
  Minus,
  Plus,
} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {ViewEventItem, ViewSnapshot} from '../../bridge/types';
import {
  computeAnchoredScrollAfterZoom,
  computeOverviewFitScale,
  computeTimelineLayout,
  findTimelineEventCenter,
  resolveToolbarZoomAnchor,
  safeDisplayText,
  safeStringList,
  sliderValueToZoomScale,
  TIMELINE_DEFAULT_SCALE,
  TIMELINE_MAX_SCALE,
  TIMELINE_MIN_SCALE,
  TIMELINE_OVERVIEW_SCALE_THRESHOLD,
  TIMELINE_SLIDER_MAX,
  zoomScaleToSliderValue,
} from '../../utils/worldTreeLayout';

export interface WorldTreeViewProps {
  snapshot: ViewSnapshot | null;
  onOpenFile: (path: string) => void;
  onInspectRelations: (eventId: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type WorldTreeMode = 'timeline' | 'cards';

type PendingScrollAction =
  | {
      kind: 'anchor';
      prevScrollLeft: number;
      prevScrollTop: number;
      anchorX: number;
      anchorY: number;
      prevOriginX: number;
      prevContentWidth: number;
      prevContentHeight: number;
      focusedEventId: string | null;
    }
  | {
      kind: 'reset-x';
    };

interface PanState {
  pointerId: number;
  button: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
}

const TIMELINE_AXIS_HEIGHT = 34;
const TIMELINE_ZOOM_STEP_FACTOR = 1.25;
const PAN_EXCLUDE_SELECTOR = '.timeline-event-card, button, input, select, a, .timeline-lane-head';

function clampScale(value: number, minScale = TIMELINE_MIN_SCALE): number {
  const safeMin = Math.max(TIMELINE_MIN_SCALE, Math.min(minScale, TIMELINE_MAX_SCALE));
  return Math.max(safeMin, Math.min(TIMELINE_MAX_SCALE, value));
}

function formatZoomPercentage(scale: number): string {
  const pct = scale * 100;
  if (scale < 0.1) {
    return `${pct.toFixed(1)}%`;
  }
  return `${Math.round(pct)}%`;
}

function toProjectPath(file: string): string {
  return file.startsWith('世界书/') ? file : `世界书/${file}`;
}

function formatEventTimeSpan(ev: ViewEventItem): string {
  const start = safeDisplayText(ev.触发时间?.最早);
  const end = safeDisplayText(ev.触发时间?.最晚);
  if (start && end && start !== end) return `${start} ~ ${end}`;
  return start || end || '未定位时间';
}

export function WorldTreeView({
  snapshot,
  onOpenFile,
  onInspectRelations,
  onNotify,
}: WorldTreeViewProps) {
  const bridge = useStudioBridge();
  const svgMarkerBaseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [viewMode, setViewMode] = useState<WorldTreeMode>('timeline');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'reachable' | 'unreachable'>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showQuotes, setShowQuotes] = useState(false);
  const [exportedMd, setExportedMd] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [zoomScale, setZoomScale] = useState<number>(TIMELINE_DEFAULT_SCALE);
  const [viewportWidth, setViewportWidth] = useState<number>(0);
  const [isPanning, setIsPanning] = useState(false);
  const [collapsedLaneIds, setCollapsedLaneIds] = useState<Set<string>>(() => new Set());
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const zoomScaleRef = useRef<number>(TIMELINE_DEFAULT_SCALE);
  const userAdjustedZoomRef = useRef<boolean>(false);
  const hasInitialAutoFitRef = useRef<boolean>(false);
  const selectedEventIdRef = useRef<string | null>(null);
  const pendingScrollActionRef = useRef<PendingScrollAction | null>(null);
  const panStateRef = useRef<PanState | null>(null);
  zoomScaleRef.current = zoomScale;
  selectedEventIdRef.current = selectedEventId;

  const eventById = useMemo(() => {
    const map = new Map<string, ViewEventItem>();
    for (const ev of snapshot?.事件 ?? []) map.set(ev.事件ID, ev);
    return map;
  }, [snapshot]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (snapshot?.事件 ?? []).filter(ev => {
      if (roleFilter && !safeStringList(ev.相关角色组).includes(roleFilter)) return false;
      if (typeFilter && safeDisplayText(ev.主类型) !== typeFilter) return false;
      if (statusFilter === 'reachable' && !ev.结构?.可达) return false;
      if (statusFilter === 'unreachable' && ev.结构?.可达) return false;
      if (!q) return true;
      return (
        safeDisplayText(ev.事件ID).toLowerCase().includes(q)
        || safeDisplayText(ev.事件标题).toLowerCase().includes(q)
        || safeDisplayText(ev.事件概要).toLowerCase().includes(q)
        || safeStringList(ev.标签).some(t => t.toLowerCase().includes(q))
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

  const currentFitScale = useMemo(() => {
    if (!snapshot || filteredEvents.length === 0 || viewportWidth <= 0) {
      return TIMELINE_DEFAULT_SCALE;
    }
    return computeOverviewFitScale(
      snapshot.事件串 ?? [],
      filteredEvents,
      snapshot.元数据.日历 ?? null,
      viewportWidth,
      {collapsedIds: collapsedLaneIds},
    );
  }, [snapshot, filteredEvents, viewportWidth, collapsedLaneIds]);

  const sliderMinScale = useMemo(
    () => Math.max(
      TIMELINE_MIN_SCALE,
      Math.min(currentFitScale, TIMELINE_OVERVIEW_SCALE_THRESHOLD),
    ),
    [currentFitScale],
  );
  const effectiveSliderMinScale = Math.min(sliderMinScale, zoomScale);
  const sliderMinScaleRef = useRef<number>(effectiveSliderMinScale);
  sliderMinScaleRef.current = effectiveSliderMinScale;

  const timelineLayout = useMemo(
    () => computeTimelineLayout(
      snapshot?.事件串 ?? [],
      filteredEvents,
      snapshot?.元数据.日历 ?? null,
      {
        zoomScale,
        collapsedIds: collapsedLaneIds,
        fitToViewportWidth: viewportWidth > 0 ? viewportWidth : undefined,
      },
    ),
    [snapshot?.事件串, snapshot?.元数据.日历, filteredEvents, zoomScale, collapsedLaneIds, viewportWidth],
  );
  const layoutRef = useRef(timelineLayout);
  layoutRef.current = timelineLayout;

  const allLanesCollapsed = useMemo(
    () => timelineLayout.lanes.length > 0 && timelineLayout.lanes.every(lane => lane.collapsed),
    [timelineLayout.lanes],
  );

  const selectedEvent = selectedEventId ? eventById.get(selectedEventId) ?? null : null;

  const hasTimelineViewport = Boolean(snapshot) && viewMode === 'timeline' && filteredEvents.length > 0;

  // 挂载前同步读取首个有效视口宽度，并持续监听容器尺寸变化（切签隐藏导致 clientWidth=0 时严格忽略）
  useLayoutEffect(() => {
    if (!hasTimelineViewport) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const w = vp.clientWidth;
    if (w > 0) {
      setViewportWidth(prev => (Math.abs(prev - w) >= 1 ? w : prev));
    }
  }, [hasTimelineViewport]);

  useEffect(() => {
    if (!hasTimelineViewport) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const syncWidth = () => {
      const w = vp.clientWidth;
      if (w > 0) {
        setViewportWidth(prev => (Math.abs(prev - w) >= 1 ? w : prev));
      }
    };
    syncWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        syncWidth();
      });
      ro.observe(vp);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncWidth);
    return () => window.removeEventListener('resize', syncWidth);
  }, [hasTimelineViewport]);

  // 初始自动全览：用户未手动调整倍率前，自动贴合当前视口全览态；一旦手动缩放即永久保活不再强行重置
  useLayoutEffect(() => {
    if (!hasTimelineViewport || viewportWidth <= 0) return;
    if (userAdjustedZoomRef.current) return;
    if (Math.abs(zoomScaleRef.current - currentFitScale) >= 1e-6) {
      hasInitialAutoFitRef.current = true;
      zoomScaleRef.current = currentFitScale;
      pendingScrollActionRef.current = {kind: 'reset-x'};
      setZoomScale(currentFitScale);
    } else if (!hasInitialAutoFitRef.current) {
      hasInitialAutoFitRef.current = true;
      if (viewportRef.current) {
        viewportRef.current.scrollLeft = 0;
      }
    }
  }, [hasTimelineViewport, viewportWidth, currentFitScale]);

  const applyZoomWithAnchor = useCallback(
    (
      updater: number | ((prev: number) => number),
      anchor?: {
        x: number;
        y: number;
        prevScrollLeft?: number;
        prevScrollTop?: number;
        focusedEventId?: string | null;
      },
    ) => {
      userAdjustedZoomRef.current = true;
      const current = zoomScaleRef.current;
      const rawNext = typeof updater === 'function' ? updater(current) : updater;
      const next = Math.round(clampScale(rawNext, sliderMinScaleRef.current) * 10000) / 10000;
      if (Math.abs(next - current) < 1e-6) return;

      const vp = viewportRef.current;
      if (vp) {
        const anchorX = anchor ? anchor.x : vp.clientWidth / 2;
        const anchorY = anchor ? anchor.y : vp.clientHeight / 2;
        const focusedEventId = anchor?.focusedEventId ?? null;
        if (
          pendingScrollActionRef.current?.kind === 'anchor'
          && pendingScrollActionRef.current.focusedEventId === focusedEventId
        ) {
          pendingScrollActionRef.current.anchorX = anchorX;
          pendingScrollActionRef.current.anchorY = anchorY;
          if (anchor?.prevScrollLeft !== undefined) {
            pendingScrollActionRef.current.prevScrollLeft = anchor.prevScrollLeft;
          }
          if (anchor?.prevScrollTop !== undefined) {
            pendingScrollActionRef.current.prevScrollTop = anchor.prevScrollTop;
          }
        } else {
          const curLayout = layoutRef.current;
          pendingScrollActionRef.current = {
            kind: 'anchor',
            prevScrollLeft: anchor?.prevScrollLeft ?? vp.scrollLeft,
            prevScrollTop: anchor?.prevScrollTop ?? vp.scrollTop,
            anchorX,
            anchorY,
            prevOriginX: curLayout.contentOriginX,
            prevContentWidth: Math.max(1, curLayout.totalWidth - curLayout.contentOriginX),
            prevContentHeight: Math.max(1, curLayout.totalHeight),
            focusedEventId,
          };
        }
      }

      zoomScaleRef.current = next;
      setZoomScale(next);
    },
    [],
  );

  const applyToolbarZoom = useCallback(
    (updater: number | ((prev: number) => number)) => {
      const vp = viewportRef.current;
      if (!vp) {
        applyZoomWithAnchor(updater);
        return;
      }
      const resolved = resolveToolbarZoomAnchor({
        layout: layoutRef.current,
        selectedEventId: selectedEventIdRef.current,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
        viewportWidth: vp.clientWidth,
        viewportHeight: vp.clientHeight,
        axisHeight: TIMELINE_AXIS_HEIGHT,
      });
      applyZoomWithAnchor(updater, {
        x: resolved.anchorX,
        y: resolved.anchorY,
        prevScrollLeft: resolved.prevScrollLeft,
        prevScrollTop: resolved.prevScrollTop,
        focusedEventId: resolved.eventId,
      });
    },
    [applyZoomWithAnchor],
  );

  useLayoutEffect(() => {
    const action = pendingScrollActionRef.current;
    const vp = viewportRef.current;
    if (!action || !vp) return;
    pendingScrollActionRef.current = null;
    if (action.kind === 'reset-x') {
      vp.scrollLeft = 0;
      return;
    }
    if (action.focusedEventId) {
      const nextCenter = findTimelineEventCenter(
        timelineLayout,
        action.focusedEventId,
        TIMELINE_AXIS_HEIGHT,
      );
      if (nextCenter) {
        const maxScrollLeft = Math.max(0, timelineLayout.totalWidth - vp.clientWidth);
        const maxScrollTop = Math.max(0, TIMELINE_AXIS_HEIGHT + timelineLayout.totalHeight - vp.clientHeight);
        vp.scrollLeft = Math.max(0, Math.min(maxScrollLeft, nextCenter.x - action.anchorX));
        vp.scrollTop = Math.max(0, Math.min(maxScrollTop, nextCenter.y - action.anchorY));
        return;
      }
    }
    const nextContentWidth = Math.max(1, timelineLayout.totalWidth - timelineLayout.contentOriginX);
    const nextContentHeight = Math.max(1, timelineLayout.totalHeight);
    const {scrollLeft, scrollTop} = computeAnchoredScrollAfterZoom({
      prevScrollLeft: action.prevScrollLeft,
      prevScrollTop: action.prevScrollTop,
      anchorX: action.anchorX,
      anchorY: action.anchorY,
      prevOriginX: action.prevOriginX,
      nextOriginX: timelineLayout.contentOriginX,
      prevContentWidth: action.prevContentWidth,
      nextContentWidth,
      prevContentHeight: action.prevContentHeight,
      nextContentHeight,
      axisHeight: TIMELINE_AXIS_HEIGHT,
      viewportWidth: vp.clientWidth,
      viewportHeight: vp.clientHeight,
    });
    vp.scrollLeft = scrollLeft;
    vp.scrollTop = scrollTop;
  }, [timelineLayout]);

  useEffect(() => {
    if (!hasTimelineViewport) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rawDeltaY = event.deltaMode === 1
        ? event.deltaY * 16
        : event.deltaMode === 2
          ? event.deltaY * 100
          : event.deltaY;
      const clampedDelta = Math.max(-120, Math.min(120, rawDeltaY));
      const factor = Math.exp(-clampedDelta * 0.0028);
      const rect = vp.getBoundingClientRect();
      applyZoomWithAnchor(prev => prev * factor, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    vp.addEventListener('wheel', onWheel, {passive: false});
    return () => {
      vp.removeEventListener('wheel', onWheel);
    };
  }, [hasTimelineViewport, applyZoomWithAnchor]);

  const finishPan = useCallback((pointerId?: number) => {
    const pan = panStateRef.current;
    if (!pan) return;
    if (pointerId !== undefined && pan.pointerId !== pointerId) return;
    panStateRef.current = null;
    setIsPanning(false);
    const vp = viewportRef.current;
    if (vp) {
      try {
        if (vp.hasPointerCapture(pan.pointerId)) {
          vp.releasePointerCapture(pan.pointerId);
        }
      } catch {
        // 忽略已释放的 pointer capture
      }
    }
  }, []);

  useEffect(() => {
    if (!isPanning) return;
    const onBlur = () => finishPan();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
    };
  }, [isPanning, finishPan]);

  const handleViewportPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (!vp) return;
    if (event.button !== 0 && event.button !== 1) return;

    // 避免拦截原生滚动条拖拽
    const rect = vp.getBoundingClientRect();
    if (
      event.clientX >= rect.left + vp.clientWidth
      || event.clientY >= rect.top + vp.clientHeight
    ) {
      return;
    }

    if (event.button === 0) {
      const targetEl = event.target instanceof Element ? event.target : null;
      if (targetEl?.closest(PAN_EXCLUDE_SELECTOR)) return;
    } else {
      // 中键拖拽阻断浏览器自动滚屏
      event.preventDefault();
    }

    panStateRef.current = {
      pointerId: event.pointerId,
      button: event.button,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startScrollLeft: vp.scrollLeft,
      startScrollTop: vp.scrollTop,
    };
    setIsPanning(true);
    try {
      vp.setPointerCapture(event.pointerId);
    } catch {
      // 某些合成事件环境不支持 setPointerCapture
    }
  }, []);

  const handleViewportPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const pan = panStateRef.current;
      const vp = viewportRef.current;
      if (!pan || !vp || pan.pointerId !== event.pointerId) return;
      const expectedMask = pan.button === 1 ? 4 : 1;
      if ((event.buttons & expectedMask) === 0) {
        finishPan(event.pointerId);
        return;
      }
      const dx = event.clientX - pan.startClientX;
      const dy = event.clientY - pan.startClientY;
      vp.scrollLeft = Math.max(0, pan.startScrollLeft - dx);
      vp.scrollTop = Math.max(0, pan.startScrollTop - dy);
    },
    [finishPan],
  );

  const handleViewportPointerFinish = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      finishPan(event.pointerId);
    },
    [finishPan],
  );

  const handleToggleLane = (laneId: string) => {
    setCollapsedLaneIds(prev => {
      const next = new Set(prev);
      if (next.has(laneId)) next.delete(laneId);
      else next.add(laneId);
      return next;
    });
  };

  const handleToggleAllLanes = () => {
    if (allLanesCollapsed) {
      setCollapsedLaneIds(new Set());
    } else {
      setCollapsedLaneIds(new Set(timelineLayout.lanes.map(lane => lane.id)));
    }
  };

  const handleStepZoom = (direction: 'in' | 'out') => {
    applyToolbarZoom(prev => {
      const raw = direction === 'in'
        ? prev * TIMELINE_ZOOM_STEP_FACTOR
        : prev / TIMELINE_ZOOM_STEP_FACTOR;
      return clampScale(raw, effectiveSliderMinScale);
    });
  };

  const handleFitTimeline = () => {
    userAdjustedZoomRef.current = false;
    const vp = viewportRef.current;
    const measuredWidth = vp && vp.clientWidth > 0
      ? vp.clientWidth
      : (viewportWidth > 0 ? viewportWidth : 1080);
    if (vp && vp.clientWidth > 0 && Math.abs(viewportWidth - vp.clientWidth) >= 1) {
      setViewportWidth(vp.clientWidth);
    }
    const fitScale = computeOverviewFitScale(
      snapshot?.事件串 ?? [],
      filteredEvents,
      snapshot?.元数据.日历 ?? null,
      measuredWidth,
      {collapsedIds: collapsedLaneIds},
    );
    if (Math.abs(fitScale - zoomScaleRef.current) < 1e-6) {
      if (vp) vp.scrollLeft = 0;
      return;
    }
    zoomScaleRef.current = fitScale;
    pendingScrollActionRef.current = {kind: 'reset-x'};
    setZoomScale(fitScale);
  };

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
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!snapshot) {
    return <div className="empty-state">正在加载世界主树…</div>;
  }

  const renderEventCard = (ev: ViewEventItem) => {
    const active = selectedEventId === ev.事件ID;
    const evId = safeDisplayText(ev.事件ID);
    const evTitle = safeDisplayText(ev.事件标题, evId);
    const evSummary = safeDisplayText(ev.事件概要);
    const evMainType = safeDisplayText(ev.主类型);
    const evPlaces = safeStringList(ev.地点);
    const evActors = safeStringList(ev.核心参与者);
    const evStatus = safeDisplayText(ev.结构?.状态, ev.结构?.可达 ? '可达' : '不可达');
    return (
      <div
        key={evId}
        className="card"
        style={{
          cursor: 'pointer',
          borderColor: active ? 'var(--accent)' : undefined,
        }}
        onClick={() => setSelectedEventId(ev.事件ID)}
      >
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8}}>
          <div style={{fontWeight: 600}}>
            {evTitle}
            <span className="muted mono" style={{fontSize: 11.5, marginLeft: 6}}>{evId}</span>
          </div>
          <span className={ev.结构?.可达 ? 'badge badge-accent' : 'badge badge-warn'}>
            {evStatus}
          </span>
        </div>
        <div className="muted" style={{fontSize: 11.5, marginTop: 4}}>
          {safeDisplayText(ev.触发时间?.最早, '未知')} ~ {safeDisplayText(ev.触发时间?.最晚, '未知')}
          {evMainType ? ` · ${evMainType}` : ''}
          {evPlaces.length ? ` · ${evPlaces.join('、')}` : ''}
        </div>
        {evSummary && (
          <div style={{marginTop: 6, fontSize: 12, color: 'var(--text-muted)'}}>
            {evSummary.slice(0, 96)}{evSummary.length > 96 ? '…' : ''}
          </div>
        )}
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 6}}>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 4}}>
            {evActors.slice(0, 4).map(g => (
              <span key={g} className="badge">{g}</span>
            ))}
            {evActors.length > 4 && <span className="badge">+{evActors.length - 4}</span>}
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
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center'}}>
          <div className="segmented-control" role="tablist" aria-label="世界主树视图模式">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'timeline'}
              className={viewMode === 'timeline' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setViewMode('timeline')}
            >
              <CalendarRange size={13} />
              <span>时间轴</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'cards'}
              className={viewMode === 'cards' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setViewMode('cards')}
            >
              <LayoutGrid size={13} />
              <span>卡片</span>
            </button>
          </div>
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
          {snapshot.角色组.map(g => {
            const gid = safeDisplayText(g.角色组ID);
            const gname = safeDisplayText(g.显示名, gid);
            return (
              <option key={gid} value={g.角色组ID}>
                {gname}（{gid}）
              </option>
            );
          })}
        </select>
        <select
          className="select"
          style={{width: 'auto', minWidth: 120}}
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
        >
          <option value="">全部主类型</option>
          {safeStringList(snapshot.分类?.主类型).map(t => (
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

      {viewMode === 'timeline' && (
        <div className="timeline-controls">
          <div className="timeline-zoom-group">
            <span className="muted" style={{fontSize: 12}}>缩放</span>
            <button
              type="button"
              className="btn icon-btn"
              title="缩小时间轴（÷1.25）"
              aria-label="缩小时间轴"
              disabled={zoomScale <= effectiveSliderMinScale + 1e-6}
              onClick={() => handleStepZoom('out')}
            >
              <Minus size={13} />
            </button>
            <input
              type="range"
              className="timeline-zoom-slider"
              aria-label="时间轴缩放比例"
              min={0}
              max={TIMELINE_SLIDER_MAX}
              step={1}
              value={zoomScaleToSliderValue(zoomScale, effectiveSliderMinScale, TIMELINE_MAX_SCALE)}
              onChange={e => {
                const nextScale = sliderValueToZoomScale(
                  Number(e.target.value),
                  effectiveSliderMinScale,
                  TIMELINE_MAX_SCALE,
                );
                applyToolbarZoom(nextScale);
              }}
            />
            <button
              type="button"
              className="btn icon-btn"
              title="放大时间轴（×1.25）"
              aria-label="放大时间轴"
              disabled={zoomScale >= TIMELINE_MAX_SCALE - 1e-6}
              onClick={() => handleStepZoom('in')}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="btn timeline-zoom-pct-btn mono"
              onClick={() => applyToolbarZoom(TIMELINE_DEFAULT_SCALE)}
              title="点击恢复 100%"
              aria-label={`当前缩放 ${formatZoomPercentage(zoomScale)}，点击恢复 100%`}
            >
              {formatZoomPercentage(zoomScale)}
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleFitTimeline}
              title="按当前视口宽度自动适配缩放比例以全览全部事件串"
            >
              <Maximize2 size={12} />
              <span>适配</span>
            </button>
          </div>
          <div className="timeline-control-actions">
            <div className="timeline-legend" aria-label="连线图例">
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch main" aria-hidden="true" />
                <span>主干</span>
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch branch" aria-hidden="true" />
                <span>分支</span>
              </span>
            </div>
            <span className="badge">
              纪年：{timelineLayout.calendar.prefix || '默认'} · {timelineLayout.calendar.yearDays} 天/年
            </span>
            <button
              type="button"
              className="btn"
              disabled={timelineLayout.lanes.length === 0}
              onClick={handleToggleAllLanes}
            >
              {allLanesCollapsed ? '全部展开' : '全部折叠'}
            </button>
          </div>
        </div>
      )}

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
                {snapshot.台词统计.按角色组.map(row => {
                  const rid = safeDisplayText(row.角色组ID);
                  return (
                    <tr key={rid}>
                      <td>{safeDisplayText(row.显示名, rid)}（{rid}）</td>
                      <td>{row.角色位置数}</td>
                      <td>{row.有台词角色位置数}</td>
                      <td>{row.候选台词总数}</td>
                      <td>{row.原台词数}</td>
                      <td>{row.作者台词数}</td>
                      <td>{(row.原台词占比 * 100).toFixed(1)}%</td>
                    </tr>
                  );
                })}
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
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
            <div>
              <strong>{safeDisplayText(selectedEvent.事件标题, safeDisplayText(selectedEvent.事件ID))}</strong>
              <span className="muted mono" style={{marginLeft: 8}}>{safeDisplayText(selectedEvent.事件ID)}</span>
            </div>
            <div style={{display: 'flex', gap: 6, flexWrap: 'wrap'}}>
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
            时间：{safeDisplayText(selectedEvent.触发时间?.最早, '未知')} ~ {safeDisplayText(selectedEvent.触发时间?.最晚, '未知')} ·
            确认策略：{safeDisplayText(selectedEvent.确认策略, '未知')} ·
            默认分支：{safeDisplayText(selectedEvent.默认分支, '无')}
          </div>
          {safeDisplayText(selectedEvent.事件概要) && <div>{safeDisplayText(selectedEvent.事件概要)}</div>}
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
            {selectedEvent.分支.map((br, idx) => (
              <span key={safeDisplayText(br.分支ID) || idx} className={br.默认 ? 'badge badge-accent' : 'badge'}>
                分支：{safeDisplayText(br.分支ID, '未命名')}{br.默认 ? '（默认）' : ''} · 变化 {br.变化.length} 条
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
                  {safeDisplayText(pos.角色组ID, pos.文件)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {filteredEvents.length === 0 ? (
        <div className="empty-state">没有符合当前筛选条件的事件</div>
      ) : viewMode === 'timeline' ? (
        <div className="timeline-shell">
          <div
            ref={viewportRef}
            className={isPanning ? 'timeline-viewport is-panning' : 'timeline-viewport'}
            data-density={timelineLayout.density}
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerFinish}
            onPointerCancel={handleViewportPointerFinish}
            onLostPointerCapture={handleViewportPointerFinish}
          >
            <div className="timeline-canvas" style={{width: timelineLayout.totalWidth}}>
              <div className="timeline-axis">
                <div
                  className="timeline-axis-corner"
                  style={{width: timelineLayout.labelWidth}}
                >
                  事件串 / 纪年
                </div>
                {timelineLayout.ticks.map(tick => (
                  <div
                    key={tick.year}
                    className="timeline-tick"
                    style={{left: tick.x}}
                  >
                    <span className="timeline-tick-label">{tick.label}</span>
                  </div>
                ))}
              </div>

              <div className="timeline-lanes-body">
                <div className="timeline-grid-lines" aria-hidden="true">
                  {timelineLayout.ticks.map(tick => (
                    <div
                      key={tick.year}
                      className="timeline-grid-line"
                      style={{left: tick.x}}
                    />
                  ))}
                </div>

                {timelineLayout.lanes.map((lane, laneIdx) => {
                  const isOverview = timelineLayout.density === 'overview';
                  const isCompact = timelineLayout.density === 'compact';
                  const isDetail = timelineLayout.density === 'detail';
                  const laneHasSelected =
                    selectedEventId !== null
                    && lane.items.some(it => it.event.事件ID === selectedEventId);
                  const markerMainId = `${svgMarkerBaseId}-l${laneIdx}-main`;
                  const markerBranchId = `${svgMarkerBaseId}-l${laneIdx}-branch`;
                  const markerMergeId = `${svgMarkerBaseId}-l${laneIdx}-merge`;
                  const laneToggleTitle = `${lane.label}${lane.subtitle ? `（${lane.subtitle}）` : ''} · ${lane.totalCount} 事件（点击${lane.collapsed ? '展开' : '折叠'}）`;
                  return (
                  <div
                    key={lane.id}
                    className={lane.collapsed ? 'timeline-lane collapsed' : 'timeline-lane'}
                    style={{height: lane.height}}
                  >
                    <div
                      className="timeline-lane-head"
                      style={{width: timelineLayout.labelWidth}}
                    >
                      <button
                        type="button"
                        className="timeline-lane-toggle"
                        aria-expanded={!lane.collapsed}
                        onClick={() => handleToggleLane(lane.id)}
                        title={laneToggleTitle}
                      >
                        <span className="timeline-lane-chevron">
                          {lane.collapsed
                            ? <ChevronRight size={isOverview ? 12 : 14} />
                            : <ChevronDown size={isOverview ? 12 : 14} />}
                        </span>
                        <span className="timeline-lane-meta">
                          <span className="timeline-lane-title">{lane.label}</span>
                          <span className="timeline-lane-sub">
                            {lane.subtitle ? `${lane.subtitle} · ` : ''}{lane.totalCount} 事件
                          </span>
                        </span>
                      </button>
                      {lane.file && (
                        <button
                          type="button"
                          className="btn icon-btn timeline-lane-file-btn"
                          title={`打开事件串定义：${lane.file}`}
                          aria-label={`打开事件串 ${lane.label} 定义`}
                          onClick={() => onOpenFile(toProjectPath(lane.file!))}
                        >
                          <FileCode2 size={isOverview ? 11 : 13} />
                        </button>
                      )}
                    </div>

                    <div className="timeline-lane-track">
                      {lane.collapsed ? (
                        lane.hasTimedRange ? (
                          <div
                            className="timeline-collapsed-range"
                            style={{
                              left: lane.rangeStartX,
                              width: Math.max(12, lane.rangeWidth),
                            }}
                            title={`${lane.label}：${lane.rangeStartLabel ?? '未知'} ~ ${lane.rangeEndLabel ?? '未知'}（共 ${lane.totalCount} 事件）`}
                          >
                            <span className="timeline-collapsed-range-label">
                              {lane.rangeStartLabel ?? '未知'} ~ {lane.rangeEndLabel ?? '未知'}
                            </span>
                          </div>
                        ) : (
                          <div
                            className="timeline-lane-untimed-hint"
                            style={{left: timelineLayout.labelWidth + 20}}
                          >
                            无有效定位时间（见下方托盘）
                          </div>
                        )
                      ) : lane.items.length > 0 ? (
                        <>
                          {lane.edges.length > 0 && (() => {
                            const markerSize = isCompact ? 6.5 : 8;
                            return (
                            <svg
                              className="timeline-lane-edges"
                              width={timelineLayout.totalWidth}
                              height={lane.height}
                              aria-hidden="true"
                            >
                              {!isOverview && (
                                <defs>
                                  <marker
                                    id={markerMainId}
                                    viewBox="0 0 8 8"
                                    markerWidth={markerSize}
                                    markerHeight={markerSize}
                                    refX="7.2"
                                    refY="3.5"
                                    orient="auto"
                                    markerUnits="userSpaceOnUse"
                                  >
                                    <path d="M 0 0.75 L 7.5 3.5 L 0 6.25 z" className="timeline-edge-marker-main" />
                                  </marker>
                                  <marker
                                    id={markerBranchId}
                                    viewBox="0 0 8 8"
                                    markerWidth={markerSize}
                                    markerHeight={markerSize}
                                    refX="7.2"
                                    refY="3.5"
                                    orient="auto"
                                    markerUnits="userSpaceOnUse"
                                  >
                                    <path d="M 0 0.75 L 7.5 3.5 L 0 6.25 z" className="timeline-edge-marker-branch" />
                                  </marker>
                                  <marker
                                    id={markerMergeId}
                                    viewBox="0 0 8 8"
                                    markerWidth={markerSize}
                                    markerHeight={markerSize}
                                    refX="7.2"
                                    refY="3.5"
                                    orient="auto"
                                    markerUnits="userSpaceOnUse"
                                  >
                                    <path d="M 0 0.75 L 7.5 3.5 L 0 6.25 z" className="timeline-edge-marker-merge" />
                                  </marker>
                                </defs>
                              )}
                              {lane.edges.map(edge => {
                                const isConnected =
                                  selectedEventId !== null
                                  && (edge.fromId === selectedEventId || edge.toId === selectedEventId);
                                const isDimmed = laneHasSelected && !isConnected;
                                const markerId =
                                  edge.kind === 'branch'
                                    ? markerBranchId
                                    : edge.kind === 'merge'
                                      ? markerMergeId
                                      : markerMainId;
                                const edgeClass = [
                                  'timeline-edge-path',
                                  `timeline-edge-${edge.kind}`,
                                  isConnected ? 'highlighted' : '',
                                  isDimmed ? 'dimmed' : '',
                                ].filter(Boolean).join(' ');
                                return (
                                  <g key={edge.id}>
                                    <path
                                      d={edge.d}
                                      className={edgeClass}
                                      markerEnd={isOverview ? undefined : `url(#${markerId})`}
                                    >
                                      <title>
                                        {edge.fromId} → {edge.toId}
                                        {edge.branchLabel ? `（分支：${edge.branchLabel}）` : ''}
                                      </title>
                                    </path>
                                    {!isOverview && !isCompact && edge.branchLabel && (
                                      <text
                                        x={Math.max(edge.start.x + 8, edge.end.x - 10)}
                                        y={edge.end.y - 7}
                                        textAnchor="end"
                                        className={isDimmed ? 'timeline-edge-label dimmed' : 'timeline-edge-label'}
                                      >
                                        {edge.branchLabel}
                                      </text>
                                    )}
                                  </g>
                                );
                              })}
                            </svg>
                            );
                          })()}
                          {lane.items.map(item => {
                            const ev = item.event;
                            const isSelected = selectedEventId === ev.事件ID;
                            const evTitle = safeDisplayText(ev.事件标题, safeDisplayText(ev.事件ID));
                            const evStatus = safeDisplayText(ev.结构?.状态, ev.结构?.可达 ? '可达' : '不可达');
                            const timeSpanText = formatEventTimeSpan(ev);
                            const metaLine = [safeDisplayText(ev.主类型), ...safeStringList(ev.标签)].filter(Boolean).join(' · ') || '未分类';
                            const cardClass = [
                              'timeline-event-card',
                              isOverview ? 'overview' : '',
                              isCompact ? 'compact' : '',
                              isDetail ? 'detail' : '',
                              isSelected ? 'selected' : ev.结构?.可达 ? '' : 'unreachable',
                              item.branchLabel ? 'timeline-event-card-branch' : '',
                            ].filter(Boolean).join(' ');
                            return (
                              <div key={ev.事件ID}>
                                <button
                                  type="button"
                                  className={cardClass}
                                  style={{
                                    left: item.x,
                                    top: item.top,
                                    width: item.cardWidth,
                                    height: item.cardHeight,
                                  }}
                                  title={`${evTitle} · ${timeSpanText} · ${metaLine}`}
                                  aria-label={`${evTitle}，${timeSpanText}`}
                                  onClick={() => setSelectedEventId(ev.事件ID)}
                                >
                                  {isOverview ? null : isCompact ? (
                                    <div className="timeline-event-card-compact-row">
                                      <span
                                        className={
                                          ev.结构?.可达
                                            ? 'timeline-status-dot reachable'
                                            : 'timeline-status-dot unreachable'
                                        }
                                        aria-hidden="true"
                                      />
                                      <strong className="timeline-event-title">{evTitle}</strong>
                                    </div>
                                  ) : (
                                    <>
                                      <div className="timeline-event-card-head">
                                        <strong className="timeline-event-title">{evTitle}</strong>
                                        <span className="timeline-event-badges">
                                          {item.branchLabel && (
                                            <span
                                              className="badge badge-info timeline-event-badge timeline-branch-pill"
                                              title={`来自非默认分支：${item.branchLabel}`}
                                            >
                                              {item.branchLabel}
                                            </span>
                                          )}
                                          <span
                                            className={
                                              ev.结构?.可达
                                                ? 'badge badge-accent timeline-event-badge'
                                                : 'badge badge-warn timeline-event-badge'
                                            }
                                          >
                                            {evStatus}
                                          </span>
                                        </span>
                                      </div>
                                      <div className="timeline-event-time mono">
                                        {timeSpanText}
                                      </div>
                                      <div className="timeline-event-meta">
                                        {metaLine}
                                      </div>
                                    </>
                                  )}
                                </button>
                                {!isOverview && (
                                  <div
                                    className={
                                      isSelected
                                        ? 'timeline-event-span selected'
                                        : ev.结构?.可达
                                          ? 'timeline-event-span'
                                          : 'timeline-event-span unreachable'
                                    }
                                    style={{
                                      left: item.x,
                                      top: item.spanTop,
                                      width: item.spanWidth,
                                    }}
                                    title={`时间跨度：${timeSpanText}`}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </>
                      ) : (
                        <div
                          className="timeline-lane-untimed-hint"
                          style={{left: timelineLayout.labelWidth + 20}}
                        >
                          本事件串筛选命中事件缺少有效时间，已归入下方「未定位时间的事件」托盘
                        </div>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          </div>

          {timelineLayout.untimedEvents.length > 0 && (
            <div className="timeline-untimed-tray">
              <div className="timeline-untimed-head">
                <strong>未定位时间的事件</strong>
                <span className="badge badge-warn">{timelineLayout.untimedEvents.length}</span>
                <span className="muted" style={{fontSize: 12}}>
                  缺少有效起止时间戳，点击仍可查看详情与跳转源码
                </span>
              </div>
              <div className="timeline-untimed-list">
                {timelineLayout.untimedEvents.map(ev => {
                  const active = selectedEventId === ev.事件ID;
                  const evId = safeDisplayText(ev.事件ID);
                  const evTitle = safeDisplayText(ev.事件标题, evId);
                  return (
                    <div key={evId} className="timeline-untimed-item">
                      <button
                        type="button"
                        className={active ? 'timeline-untimed-chip active' : 'timeline-untimed-chip'}
                        onClick={() => setSelectedEventId(ev.事件ID)}
                      >
                        <span>{evTitle}</span>
                        <span className="muted mono" style={{fontSize: 11}}>{evId}</span>
                      </button>
                      <button
                        type="button"
                        className="btn icon-btn"
                        title={`打开 ${evTitle} 源码`}
                        aria-label={`打开 ${evTitle} 源码`}
                        onClick={() => onOpenFile(toProjectPath(ev.文件))}
                      >
                        <FileCode2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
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
                    <strong>事件串：{safeDisplayText(chain.事件串ID)}</strong>
                    <span className="badge">{members.length} / {chain.事件.length} 事件</span>
                    {safeDisplayText(chain.概述) && <span className="muted" style={{fontSize: 12}}>{safeDisplayText(chain.概述)}</span>}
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
        </>
      )}
    </div>
  );
}
