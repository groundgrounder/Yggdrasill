import type {
  LocalRelationEdge,
  LocalRelationNode,
  LocalRelationsResult,
  RelationCategory,
  ViewChainItem,
  ViewEventItem,
} from '../bridge/types';

export const TIMELINE_MIN_ZOOM = 40;
export const TIMELINE_MAX_ZOOM = 480;
export const TIMELINE_DEFAULT_ZOOM = 140;
export const TIMELINE_MIN_SCALE = 0.02;
export const TIMELINE_OVERVIEW_SCALE_THRESHOLD = 0.3;
export const TIMELINE_MAX_SCALE = 1.5;
export const TIMELINE_DEFAULT_SCALE = 1.0;
export const TIMELINE_COMPACT_SCALE_THRESHOLD = 0.65;
export const TIMELINE_DETAIL_SCALE_THRESHOLD = 1.25;
export const TIMELINE_SLIDER_MAX = 1000;
export const TIMELINE_MAX_CANVAS_WIDTH = 32_000;
export const TIMELINE_MAX_TICKS = 500;

export type TimelineDensity = 'overview' | 'compact' | 'normal' | 'detail';

/**
 * 将可能来自未校验 YAML 的任意值归一化为可安全渲染/搜索的文本，避免对象直接进入 JSX 或调用 .toLowerCase 崩溃。
 */
export function safeDisplayText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value || fallback;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return fallback;
  try {
    const serialized = JSON.stringify(value);
    if (serialized && serialized !== '{}' && serialized !== '[]') return serialized;
  } catch {
    // 忽略循环引用对象
  }
  return fallback;
}

/**
 * 将可能来自未校验 YAML 的数组字段过滤并归一化为非空字符串数组。
 */
export function safeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = safeDisplayText(item).trim();
    if (text) out.push(text);
  }
  return out;
}

export interface ResolvedCalendarConfig {
  yearDays: number;
  prefix: string;
  digits: number;
}

export interface TimelineTick {
  year: number;
  day: number;
  x: number;
  label: string;
}

export interface TimelineConditionRef {
  eventId: string;
  branchId: string | null;
  negative: boolean;
}

export type TimelineLaneEdgeKind = 'main' | 'branch' | 'merge';

export interface TimelineLaneEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: TimelineLaneEdgeKind;
  branchLabel: string | null;
  start: Point;
  end: Point;
  d: string;
}

export interface TimelineEventLayoutItem {
  event: ViewEventItem;
  track: number;
  x: number;
  top: number;
  cardWidth: number;
  cardHeight: number;
  spanTop: number;
  spanWidth: number;
  startDay: number;
  endDay: number;
  branchLabel?: string | null;
}

export interface TimelineLaneLayout {
  id: string;
  label: string;
  subtitle: string | null;
  file: string | null;
  isStandalone: boolean;
  collapsed: boolean;
  totalCount: number;
  timedCount: number;
  height: number;
  hasTimedRange: boolean;
  rangeStartX: number;
  rangeWidth: number;
  rangeStartLabel: string | null;
  rangeEndLabel: string | null;
  trackCount: number;
  items: TimelineEventLayoutItem[];
  edges: TimelineLaneEdge[];
}

export interface TimelineLayoutOptions {
  pxPerYear?: number;
  zoomScale?: number;
  fitToViewportWidth?: number;
  collapsedIds?: ReadonlySet<string>;
  labelWidth?: number;
  cardMinWidth?: number;
  cardMaxWidth?: number;
  cardHeight?: number;
  trackGap?: number;
  cardHorizontalGap?: number;
  collapsedRowHeight?: number;
}

export interface OverviewFitScaleOptions {
  collapsedIds?: ReadonlySet<string>;
  safetyMarginPx?: number;
}

export interface ToolbarZoomAnchorInput {
  layout: TimelineLayoutResult;
  selectedEventId: string | null;
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
  axisHeight?: number;
}

export interface ToolbarZoomAnchorResult {
  anchorX: number;
  anchorY: number;
  prevScrollLeft: number;
  prevScrollTop: number;
  source: 'selected-in-view' | 'selected-off-view' | 'viewport-center';
  eventId: string | null;
}

export interface TimelineLayoutResult {
  calendar: ResolvedCalendarConfig;
  pxPerYear: number;
  zoomScale: number;
  density: TimelineDensity;
  labelWidth: number;
  contentOriginX: number;
  totalWidth: number;
  totalHeight: number;
  minStart: number;
  maxEnd: number;
  tickStep: number;
  ticks: TimelineTick[];
  lanes: TimelineLaneLayout[];
  untimedEvents: ViewEventItem[];
}

export interface AnchoredScrollZoomInput {
  prevScrollLeft: number;
  prevScrollTop: number;
  anchorX: number;
  anchorY: number;
  prevOriginX: number;
  nextOriginX: number;
  prevContentWidth: number;
  nextContentWidth: number;
  prevContentHeight: number;
  nextContentHeight: number;
  axisHeight?: number;
  viewportWidth?: number;
  viewportHeight?: number;
}

export interface AnchoredScrollZoomResult {
  scrollLeft: number;
  scrollTop: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface EdgeGeometryOptions {
  sourcePad?: number;
  targetPad?: number;
  curveOffset?: number;
  selfLoop?: boolean;
}

export interface EdgeGeometry {
  kind: 'line' | 'path';
  d: string | null;
  start: Point;
  end: Point;
  control: Point | null;
  label: Point;
  selfLoop: boolean;
}

export type GraphEdgeVisualKind = 'condition' | 'exclusion' | 'association';

export interface GraphNodeLayout {
  node: LocalRelationNode;
  x: number;
  y: number;
  width: number;
  height: number;
  column: number;
  band: 'main' | 'exclusion' | 'association';
}

export interface GraphEdgeLayout {
  key: string;
  edge: LocalRelationEdge;
  visualKind: GraphEdgeVisualKind;
  labelText: string;
  geometry: EdgeGeometry;
}

export interface LocalGraphLayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  colGap?: number;
  rowGap?: number;
  padX?: number;
  padY?: number;
  lowerBandGap?: number;
  lowerRowMaxItems?: number;
}

export interface LocalGraphLayoutResult {
  nodes: GraphNodeLayout[];
  nodeMap: Map<string, GraphNodeLayout>;
  width: number;
  height: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 按二维缩放倍率判定视觉密度档位：
 * - `< 0.30`（2%～29.9%）：overview 全景微缩语义色块；
 * - `[0.30, 0.65)`（30%～64%）：compact 紧凑鸟瞰单行条；
 * - `[0.65, 1.25)`：normal 标准三行卡片；
 * - `>= 1.25`（125%～150%）：detail 宽松细节卡片。
 */
export function resolveTimelineDensity(zoomScale: number): TimelineDensity {
  const s = isFiniteNumber(zoomScale)
    ? clamp(zoomScale, TIMELINE_MIN_SCALE, TIMELINE_MAX_SCALE)
    : TIMELINE_DEFAULT_SCALE;
  if (s < TIMELINE_OVERVIEW_SCALE_THRESHOLD) return 'overview';
  if (s < TIMELINE_COMPACT_SCALE_THRESHOLD) return 'compact';
  if (s >= TIMELINE_DETAIL_SCALE_THRESHOLD) return 'detail';
  return 'normal';
}

interface ScaledTimelineMetrics {
  density: TimelineDensity;
  labelWidth: number;
  cardWidth: number;
  cardHeight: number;
  trackGap: number;
  edgeGap: number;
  cardHorizontalGap: number;
  lanePadY: number;
  spanOffset: number;
  spanExtra: number;
  collapsedRowHeight: number;
  minLaneHeight: number;
  emptyLaneHeight: number;
  leftMargin: number;
  rightPad: number;
  itemRightPad: number;
  tickRightPad: number;
}

function computeScaledTimelineMetrics(zoomScale: number): ScaledTimelineMetrics {
  const s = clamp(zoomScale, TIMELINE_MIN_SCALE, TIMELINE_MAX_SCALE);
  const density = resolveTimelineDensity(s);

  if (density === 'overview') {
    const t = (s - TIMELINE_MIN_SCALE) / (TIMELINE_OVERVIEW_SCALE_THRESHOLD - TIMELINE_MIN_SCALE);
    return {
      density,
      labelWidth: Math.round(lerp(124, 148, t)),
      cardWidth: Math.round(lerp(6, 76, t)),
      cardHeight: Math.round(lerp(10, 22, t)),
      trackGap: Math.round(lerp(3, 5, t)),
      edgeGap: Math.round(lerp(2, 12, t)),
      cardHorizontalGap: Math.round(lerp(1, 6, t)),
      lanePadY: Math.round(lerp(4, 5, t)),
      spanOffset: 0,
      spanExtra: 0,
      collapsedRowHeight: Math.round(lerp(22, 26, t)),
      minLaneHeight: Math.round(lerp(24, 34, t)),
      emptyLaneHeight: 26,
      leftMargin: Math.round(lerp(6, 12, t)),
      rightPad: Math.round(lerp(14, 36, t)),
      itemRightPad: Math.round(lerp(10, 24, t)),
      tickRightPad: Math.round(lerp(16, 60, t)),
    };
  }

  if (density === 'compact') {
    const t = (s - TIMELINE_OVERVIEW_SCALE_THRESHOLD) / (0.64 - TIMELINE_OVERVIEW_SCALE_THRESHOLD);
    return {
      density,
      labelWidth: Math.round(lerp(156, 176, t)),
      cardWidth: Math.round(lerp(84, 136, t)),
      cardHeight: Math.round(lerp(30, 44, t)),
      trackGap: Math.round(lerp(6, 10, t)),
      edgeGap: Math.round(lerp(14, 22, t)),
      cardHorizontalGap: Math.round(lerp(8, 12, t)),
      lanePadY: Math.round(lerp(6, 8, t)),
      spanOffset: 2,
      spanExtra: 3,
      collapsedRowHeight: Math.round(lerp(34, 40, t)),
      minLaneHeight: Math.round(lerp(46, 62, t)),
      emptyLaneHeight: 36,
      leftMargin: Math.round(lerp(14, 20, t)),
      rightPad: Math.round(lerp(48, 72, t)),
      itemRightPad: Math.round(lerp(36, 52, t)),
      tickRightPad: Math.round(lerp(80, 100, t)),
    };
  }

  if (s <= TIMELINE_DEFAULT_SCALE) {
    const u = (s - TIMELINE_COMPACT_SCALE_THRESHOLD) / (TIMELINE_DEFAULT_SCALE - TIMELINE_COMPACT_SCALE_THRESHOLD);
    return {
      density,
      labelWidth: Math.round(lerp(184, 204, u)),
      cardWidth: Math.round(lerp(144, 192, u)),
      cardHeight: Math.round(lerp(60, 76, u)),
      trackGap: Math.round(lerp(10, 14, u)),
      edgeGap: Math.round(lerp(22, 30, u)),
      cardHorizontalGap: Math.round(lerp(12, 14, u)),
      lanePadY: Math.round(lerp(9, 12, u)),
      spanOffset: 4,
      spanExtra: 6,
      collapsedRowHeight: 46,
      minLaneHeight: Math.round(lerp(84, 106, u)),
      emptyLaneHeight: 54,
      leftMargin: Math.round(lerp(22, 28, u)),
      rightPad: Math.round(lerp(76, 96, u)),
      itemRightPad: Math.round(lerp(54, 64, u)),
      tickRightPad: Math.round(lerp(104, 120, u)),
    };
  }

  const v = (s - TIMELINE_DEFAULT_SCALE) / (TIMELINE_MAX_SCALE - TIMELINE_DEFAULT_SCALE);
  return {
    density,
    labelWidth: Math.round(lerp(204, 224, v)),
    cardWidth: Math.round(lerp(192, 264, v)),
    cardHeight: Math.round(lerp(76, 94, v)),
    trackGap: Math.round(lerp(14, 20, v)),
    edgeGap: Math.round(lerp(30, 44, v)),
    cardHorizontalGap: Math.round(lerp(14, 18, v)),
    lanePadY: Math.round(lerp(12, 16, v)),
    spanOffset: 4,
    spanExtra: 6,
    collapsedRowHeight: Math.round(lerp(46, 54, v)),
    minLaneHeight: Math.round(lerp(106, 132, v)),
    emptyLaneHeight: 54,
    leftMargin: Math.round(lerp(28, 36, v)),
    rightPad: Math.round(lerp(96, 120, v)),
    itemRightPad: Math.round(lerp(64, 80, v)),
    tickRightPad: Math.round(lerp(120, 140, v)),
  };
}

/**
 * 计算缩放后的锚点滚动位置，使光标或视口中心 `(anchorX, anchorY)` 下方的逻辑内容点保持原地不动并夹紧非负。
 */
export function computeAnchoredScrollAfterZoom(
  input: AnchoredScrollZoomInput,
): AnchoredScrollZoomResult {
  const axisHeight = isFiniteNumber(input.axisHeight) ? input.axisHeight : 34;
  const prevW = Math.max(1, isFiniteNumber(input.prevContentWidth) ? input.prevContentWidth : 1);
  const nextW = Math.max(1, isFiniteNumber(input.nextContentWidth) ? input.nextContentWidth : 1);
  const prevH = Math.max(1, isFiniteNumber(input.prevContentHeight) ? input.prevContentHeight : 1);
  const nextH = Math.max(1, isFiniteNumber(input.nextContentHeight) ? input.nextContentHeight : 1);

  const prevScrollLeft = isFiniteNumber(input.prevScrollLeft) ? input.prevScrollLeft : 0;
  const prevScrollTop = isFiniteNumber(input.prevScrollTop) ? input.prevScrollTop : 0;
  const anchorX = isFiniteNumber(input.anchorX) ? input.anchorX : 0;
  const anchorY = isFiniteNumber(input.anchorY) ? input.anchorY : 0;
  const prevOriginX = isFiniteNumber(input.prevOriginX) ? input.prevOriginX : 0;
  const nextOriginX = isFiniteNumber(input.nextOriginX) ? input.nextOriginX : 0;

  const ratioX = (prevScrollLeft + anchorX - prevOriginX) / prevW;
  const rawNextLeft = nextOriginX + ratioX * nextW - anchorX;

  const ratioY = (prevScrollTop + anchorY - axisHeight) / prevH;
  const rawNextTop = axisHeight + ratioY * nextH - anchorY;

  const maxScrollLeft = isFiniteNumber(input.viewportWidth) && input.viewportWidth > 0
    ? Math.max(0, nextOriginX + nextW - input.viewportWidth)
    : Infinity;
  const maxScrollTop = isFiniteNumber(input.viewportHeight) && input.viewportHeight > 0
    ? Math.max(0, axisHeight + nextH - input.viewportHeight)
    : Infinity;

  return {
    scrollLeft: clamp(rawNextLeft, 0, maxScrollLeft),
    scrollTop: clamp(rawNextTop, 0, maxScrollTop),
  };
}

/**
 * 按 100% 下的内容宽度与当前视口可用宽度，计算能尽量完整收进视口的最优缩放倍率（夹紧于 [TIMELINE_MIN_SCALE, 1.0]）。
 */
export function computeFitZoomScale(
  contentWidthAt100: number,
  viewportWidth: number,
  labelWidth = 204,
): number {
  if (!isFiniteNumber(contentWidthAt100) || contentWidthAt100 <= 0) {
    return TIMELINE_DEFAULT_SCALE;
  }
  if (!isFiniteNumber(viewportWidth) || viewportWidth <= 0) {
    return TIMELINE_DEFAULT_SCALE;
  }
  const safeLabelWidth = isFiniteNumber(labelWidth) && labelWidth >= 0 ? labelWidth : 204;
  const availableWidth = viewportWidth - safeLabelWidth - 32;
  if (availableWidth <= 0) {
    return TIMELINE_MIN_SCALE;
  }
  if (contentWidthAt100 <= availableWidth) {
    return TIMELINE_DEFAULT_SCALE;
  }
  const rawScale = availableWidth / contentWidthAt100;
  const stepped = Math.floor(rawScale * 100) / 100;
  return clamp(stepped, TIMELINE_MIN_SCALE, TIMELINE_DEFAULT_SCALE);
}

/**
 * 将缩放倍率对数映射至 [0, TIMELINE_SLIDER_MAX] 整数滑块位置，确保低倍率与高倍率均具备均匀手感。
 */
export function zoomScaleToSliderValue(
  scale: number,
  minScale: number,
  maxScale = TIMELINE_MAX_SCALE,
): number {
  const safeMin = isFiniteNumber(minScale) && minScale > 0 ? minScale : TIMELINE_MIN_SCALE;
  const safeMax = isFiniteNumber(maxScale) && maxScale > 0 ? maxScale : TIMELINE_MAX_SCALE;
  if (safeMin >= safeMax) return 0;
  const safeScale = isFiniteNumber(scale) ? clamp(scale, safeMin, safeMax) : safeMin;
  if (safeScale <= safeMin) return 0;
  if (safeScale >= safeMax) return TIMELINE_SLIDER_MAX;
  const t = Math.log(safeScale / safeMin) / Math.log(safeMax / safeMin);
  return Math.round(clamp(t, 0, 1) * TIMELINE_SLIDER_MAX);
}

/**
 * 将 [0, TIMELINE_SLIDER_MAX] 滑块值对数反算为缩放倍率（夹紧于 [minScale, maxScale]）。
 */
export function sliderValueToZoomScale(
  sliderValue: number,
  minScale: number,
  maxScale = TIMELINE_MAX_SCALE,
): number {
  const safeMin = isFiniteNumber(minScale) && minScale > 0 ? minScale : TIMELINE_MIN_SCALE;
  const safeMax = isFiniteNumber(maxScale) && maxScale > 0 ? maxScale : TIMELINE_MAX_SCALE;
  if (safeMin >= safeMax) return safeMin;
  const safeVal = isFiniteNumber(sliderValue) ? clamp(sliderValue, 0, TIMELINE_SLIDER_MAX) : 0;
  if (safeVal <= 0) return safeMin;
  if (safeVal >= TIMELINE_SLIDER_MAX) return safeMax;
  const t = safeVal / TIMELINE_SLIDER_MAX;
  const scale = safeMin * Math.pow(safeMax / safeMin, t);
  return clamp(scale, safeMin, safeMax);
}

/**
 * 在当前时间轴布局中查找指定事件在展开泳道中的画布逻辑中心坐标（相对 .timeline-canvas 左上角）。
 */
export function findTimelineEventCenter(
  layout: TimelineLayoutResult,
  eventId: string | null,
  axisHeight = 34,
): Point | null {
  if (!eventId) return null;
  let laneTop = 0;
  for (const lane of layout.lanes) {
    if (!lane.collapsed) {
      for (const item of lane.items) {
        if (item.event.事件ID === eventId) {
          return {
            x: item.x + item.cardWidth / 2,
            y: axisHeight + laneTop + item.top + item.cardHeight / 2,
          };
        }
      }
    }
    laneTop += lane.height;
  }
  return null;
}

/**
 * 解析工具栏缩放（滑块 / ± / 100%）的聚焦锚点：
 * - 存在已选中事件且位于展开泳道且当前在可视区内：以该事件相对视口的中心为锚点，缩放原地聚焦；
 * - 存在已选中事件且位于展开泳道但当前滚出可视区：返回等效滚动基准，随缩放将该事件平滑拉回视口中心；
 * - 无选中事件或位于折叠泳道 / 未定位托盘：回退为当前视口中心 (viewportWidth / 2, viewportHeight / 2)。
 */
export function resolveToolbarZoomAnchor(
  input: ToolbarZoomAnchorInput,
): ToolbarZoomAnchorResult {
  const axisHeight = isFiniteNumber(input.axisHeight) ? input.axisHeight : 34;
  const viewportWidth = isFiniteNumber(input.viewportWidth) && input.viewportWidth > 0
    ? input.viewportWidth
    : 0;
  const viewportHeight = isFiniteNumber(input.viewportHeight) && input.viewportHeight > 0
    ? input.viewportHeight
    : 0;
  const scrollLeft = isFiniteNumber(input.scrollLeft) ? Math.max(0, input.scrollLeft) : 0;
  const scrollTop = isFiniteNumber(input.scrollTop) ? Math.max(0, input.scrollTop) : 0;

  const fallbackX = viewportWidth / 2;
  const fallbackY = viewportHeight / 2;

  const center = findTimelineEventCenter(input.layout, input.selectedEventId, axisHeight);
  if (!center) {
    return {
      anchorX: fallbackX,
      anchorY: fallbackY,
      prevScrollLeft: scrollLeft,
      prevScrollTop: scrollTop,
      source: 'viewport-center',
      eventId: null,
    };
  }

  const relX = center.x - scrollLeft;
  const relY = center.y - scrollTop;
  const visibleLeft = input.layout.labelWidth;
  const inView =
    viewportWidth > 0
    && viewportHeight > 0
    && relX >= visibleLeft
    && relX <= viewportWidth
    && relY >= axisHeight
    && relY <= viewportHeight;

  if (inView) {
    return {
      anchorX: relX,
      anchorY: relY,
      prevScrollLeft: scrollLeft,
      prevScrollTop: scrollTop,
      source: 'selected-in-view',
      eventId: input.selectedEventId,
    };
  }

  const targetAnchorX = viewportWidth > visibleLeft
    ? visibleLeft + (viewportWidth - visibleLeft) / 2
    : fallbackX;
  const targetAnchorY = viewportHeight > axisHeight
    ? axisHeight + (viewportHeight - axisHeight) / 2
    : fallbackY;

  return {
    anchorX: targetAnchorX,
    anchorY: targetAnchorY,
    prevScrollLeft: center.x - targetAnchorX,
    prevScrollTop: center.y - targetAnchorY,
    source: 'selected-off-view',
    eventId: input.selectedEventId,
  };
}

export function hasValidEventTime(event: Pick<ViewEventItem, '触发时间'>): boolean {
  return isFiniteNumber(event.触发时间?.start) && isFiniteNumber(event.触发时间?.end);
}

export function resolveCalendarConfig(
  calendar: Record<string, unknown> | null | undefined,
): ResolvedCalendarConfig {
  const rawYearDays = calendar?.['年天数'];
  const yearDays = isFiniteNumber(rawYearDays) && rawYearDays > 0 ? Math.floor(rawYearDays) : 365;
  const rawPrefix = calendar?.['前缀'];
  const prefix = typeof rawPrefix === 'string' ? rawPrefix : '';
  const rawDigits = calendar?.['年位数'];
  const digits = isFiniteNumber(rawDigits) && rawDigits >= 1 && rawDigits <= 11
    ? Math.floor(rawDigits)
    : 4;
  return {yearDays, prefix, digits};
}

/**
 * 格式化世界书纪年标签：兼容正年份与纪元前负年份，避免出现「前0000年」。
 */
export function formatCalendarYear(
  year: number,
  calendar: ResolvedCalendarConfig,
): string {
  const normalized = Number.isFinite(year) ? Math.trunc(year) : 0;
  const safeYear = Object.is(normalized, -0) ? 0 : normalized;
  if (safeYear < 0) {
    return `${calendar.prefix}前${String(-safeYear).padStart(calendar.digits, '0')}年`;
  }
  return `${calendar.prefix}${String(safeYear).padStart(calendar.digits, '0')}年`;
}

function roundUpNeatStep(requiredStep: number): number {
  if (!Number.isFinite(requiredStep) || requiredStep <= 1) return 1;
  const exponent = Math.floor(Math.log10(requiredStep));
  const base = 10 ** exponent;
  for (const factor of [1, 2, 5, 10]) {
    const candidate = factor * base;
    if (candidate >= requiredStep - 1e-9) {
      return Math.max(1, Math.round(candidate));
    }
  }
  return Math.max(1, Math.ceil(requiredStep));
}

/**
 * 按总年份跨度与最大安全画布宽度，计算自适应缩放上下界，防止超长纪年跨度导致画布与 DOM 爆炸。
 */
export function computeTimelineZoomBounds(
  spanYears: number,
  labelWidth = 204,
  cardMaxWidth = 300,
  maxCanvasWidth = TIMELINE_MAX_CANVAS_WIDTH,
): {minZoom: number; maxZoom: number} {
  const safeSpanYears = Math.max(0.5, Number.isFinite(spanYears) ? spanYears : 1);
  const axisStartOffset = labelWidth + 16;
  const rightReserve = Math.max(cardMaxWidth + 80, 200);
  const maxTrackWidth = Math.max(400, maxCanvasWidth - axisStartOffset - rightReserve);
  const maxSafePxPerYear = Math.max(1e-6, maxTrackWidth / safeSpanYears);
  const maxZoom = Math.min(TIMELINE_MAX_ZOOM, maxSafePxPerYear);
  const minZoom = maxSafePxPerYear < TIMELINE_MIN_ZOOM
    ? Math.max(1e-6, Math.min(maxZoom, maxZoom / 32))
    : TIMELINE_MIN_ZOOM;
  return {minZoom, maxZoom};
}

/**
 * 按当前缩放比例与标签预估宽度计算不重叠的整洁刻度步长（1-2-5 序列）。
 */
export function computeTickStep(
  pxPerYear: number,
  calendar: ResolvedCalendarConfig,
  minTickSpacingPx?: number,
): number {
  const safePxPerYear = Number.isFinite(pxPerYear) && pxPerYear > 0
    ? pxPerYear
    : TIMELINE_DEFAULT_ZOOM;
  const sampleChars = calendar.prefix.length + calendar.digits + 2;
  const minSpacing = Math.max(
    minTickSpacingPx ?? 84,
    sampleChars * 9 + 20,
  );
  const requiredStep = minSpacing / safePxPerYear;
  return roundUpNeatStep(requiredStep);
}

/**
 * 根据筛选命中的有时间事件跨度智能估算初始 px/年，确保画面既不过窄拥挤也不过宽空旷。
 */
export function computeAutoPxPerYear(
  events: ReadonlyArray<Pick<ViewEventItem, '触发时间'>>,
  calendar: Record<string, unknown> | null | undefined,
  viewportWidth = 1080,
  labelWidth = 204,
): number {
  const cal = resolveCalendarConfig(calendar);
  const timed = events.filter(hasValidEventTime);
  if (timed.length === 0) return TIMELINE_DEFAULT_ZOOM;

  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const ev of timed) {
    const s = ev.触发时间.start as number;
    const e = Math.max(s, ev.触发时间.end as number);
    if (s < minStart) minStart = s;
    if (e > maxEnd) maxEnd = e;
  }

  const spanYears = Math.max(0.5, (maxEnd - minStart) / cal.yearDays + 0.9);
  const usableWidth = Math.max(640, viewportWidth - labelWidth - 160);
  const bounds = computeTimelineZoomBounds(spanYears, labelWidth);
  if (bounds.minZoom < TIMELINE_MIN_ZOOM) {
    const raw = usableWidth / spanYears;
    return clamp(raw, bounds.minZoom, bounds.maxZoom);
  }
  const raw = Math.round(usableWidth / spanYears);
  return clamp(raw, bounds.minZoom, bounds.maxZoom);
}

/**
 * 按 core/conditions.mjs 的条件 AST 递归提取事件确认引用与排斥极性。
 */
export function extractEventConditionRefs(
  condition: unknown,
  negative = false,
  depth = 0,
): TimelineConditionRef[] {
  if (depth > 64 || !condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return [];
  }
  const entries = Object.entries(condition as Record<string, unknown>);
  if (entries.length !== 1) return [];
  const [[type, value]] = entries;
  if (type === '事件确认' && value && typeof value === 'object' && !Array.isArray(value)) {
    const rawObj = value as Record<string, unknown>;
    const eventId = typeof rawObj['事件ID'] === 'string' ? rawObj['事件ID'].trim() : '';
    if (!eventId) return [];
    const rawBranch = rawObj['分支ID'];
    const branchId = typeof rawBranch === 'string' && rawBranch.trim() ? rawBranch.trim() : null;
    return [{eventId, branchId, negative}];
  }
  if ((type === 'all' || type === 'any' || type === 'none') && Array.isArray(value)) {
    const nextNeg = type === 'none' ? !negative : negative;
    const out: TimelineConditionRef[] = [];
    for (const child of value) {
      const refs = extractEventConditionRefs(child, nextNeg, depth + 1);
      for (const ref of refs) out.push(ref);
    }
    return out;
  }
  return [];
}

function resolveDefaultBranchId(ev: ViewEventItem): string | null {
  if (typeof ev.默认分支 === 'string' && ev.默认分支.trim()) {
    return ev.默认分支.trim();
  }
  if (Array.isArray(ev.分支)) {
    for (const br of ev.分支) {
      if (br?.默认 === true && typeof br.分支ID === 'string' && br.分支ID.trim()) {
        return br.分支ID.trim();
      }
    }
  }
  return null;
}

function compareEventTimeAndId(a: ViewEventItem, b: ViewEventItem): number {
  const sDiff = (a.触发时间.start as number) - (b.触发时间.start as number);
  if (sDiff !== 0) return sDiff;
  const aEnd = Math.max(a.触发时间.start as number, a.触发时间.end as number);
  const bEnd = Math.max(b.触发时间.start as number, b.触发时间.end as number);
  const eDiff = aEnd - bEnd;
  if (eDiff !== 0) return eDiff;
  return a.事件ID.localeCompare(b.事件ID);
}

interface RawPositiveEdge {
  fromId: string;
  toId: string;
  kind: 'main' | 'branch';
  branchLabel: string | null;
}

interface LaneGraphPlan {
  row: {
    id: string;
    label: string;
    subtitle: string | null;
    file: string | null;
    isStandalone: boolean;
    events: ViewEventItem[];
  };
  collapsed: boolean;
  ordered: ViewEventItem[];
  reducedEdges: RawPositiveEdge[];
  incomingMap: Map<string, RawPositiveEdge[]>;
  trackOf: Map<string, number>;
  trackEvents: ViewEventItem[][];
  effectiveDay: Map<string, number>;
  subSlot: Map<string, number>;
  branchLabelOf: Map<string, string | null>;
}

function planLaneTopologyAndTracks(
  row: LaneGraphPlan['row'],
  collapsed: boolean,
): LaneGraphPlan {
  const rowTimed = row.events
    .filter(hasValidEventTime)
    .slice()
    .sort(compareEventTimeAndId);

  const eventMap = new Map<string, ViewEventItem>();
  for (const ev of rowTimed) {
    if (!eventMap.has(ev.事件ID)) eventMap.set(ev.事件ID, ev);
  }
  const uniqueTimed = [...eventMap.values()];

  const positiveByPair = new Map<string, RawPositiveEdge>();
  const exclusions = new Map<string, Set<string>>();
  const addExclusion = (a: string, b: string) => {
    let setA = exclusions.get(a);
    if (!setA) {
      setA = new Set<string>();
      exclusions.set(a, setA);
    }
    setA.add(b);
    let setB = exclusions.get(b);
    if (!setB) {
      setB = new Set<string>();
      exclusions.set(b, setB);
    }
    setB.add(a);
  };

  for (const ev of uniqueTimed) {
    const refs = extractEventConditionRefs(ev.门槛);
    for (const ref of refs) {
      if (ref.eventId === ev.事件ID || !eventMap.has(ref.eventId)) continue;
      if (ref.negative) {
        addExclusion(ref.eventId, ev.事件ID);
        continue;
      }
      const fromEv = eventMap.get(ref.eventId)!;
      const defaultBranch = resolveDefaultBranchId(fromEv);
      const isMain = ref.branchId === null || (defaultBranch !== null && ref.branchId === defaultBranch);
      const pairKey = `${ref.eventId}\0${ev.事件ID}`;
      const existing = positiveByPair.get(pairKey);
      if (!existing || (existing.kind === 'branch' && isMain)) {
        positiveByPair.set(pairKey, {
          fromId: ref.eventId,
          toId: ev.事件ID,
          kind: isMain ? 'main' : 'branch',
          branchLabel: isMain ? null : ref.branchId,
        });
      }
    }
  }

  // Kahn 拓扑排序（按 startDay, endDay, 事件ID 稳定排序；遇环安全回退）
  const rawOutgoing = new Map<string, RawPositiveEdge[]>();
  const inDegree = new Map<string, number>();
  for (const ev of uniqueTimed) {
    rawOutgoing.set(ev.事件ID, []);
    inDegree.set(ev.事件ID, 0);
  }
  for (const edge of positiveByPair.values()) {
    rawOutgoing.get(edge.fromId)!.push(edge);
    inDegree.set(edge.toId, (inDegree.get(edge.toId) ?? 0) + 1);
  }

  const visited = new Set<string>();
  const ordered: ViewEventItem[] = [];
  const ready: ViewEventItem[] = [];
  for (const ev of uniqueTimed) {
    if ((inDegree.get(ev.事件ID) ?? 0) === 0) ready.push(ev);
  }
  ready.sort(compareEventTimeAndId);

  const insertReady = (ev: ViewEventItem) => {
    let idx = ready.length;
    for (let i = 0; i < ready.length; i++) {
      if (compareEventTimeAndId(ev, ready[i]) < 0) {
        idx = i;
        break;
      }
    }
    ready.splice(idx, 0, ev);
  };

  while (ordered.length < uniqueTimed.length) {
    let next: ViewEventItem | undefined;
    if (ready.length > 0) {
      next = ready.shift();
    } else {
      // 遇环安全回退：选最早时间且未访问节点打破环
      for (const ev of uniqueTimed) {
        if (!visited.has(ev.事件ID)) {
          next = ev;
          break;
        }
      }
    }
    if (!next) break;
    visited.add(next.事件ID);
    ordered.push(next);
    for (const edge of rawOutgoing.get(next.事件ID) ?? []) {
      if (visited.has(edge.toId)) continue;
      const deg = (inDegree.get(edge.toId) ?? 1) - 1;
      inDegree.set(edge.toId, deg);
      if (deg === 0) {
        insertReady(eventMap.get(edge.toId)!);
      }
    }
  }

  const orderIndex = new Map<string, number>();
  ordered.forEach((ev, idx) => orderIndex.set(ev.事件ID, idx));

  // 过滤破环回边，构建无环正交 DAG
  const dagEdges: RawPositiveEdge[] = [];
  const dagOutgoing = new Map<string, RawPositiveEdge[]>();
  for (const ev of ordered) dagOutgoing.set(ev.事件ID, []);
  for (const edge of positiveByPair.values()) {
    const fi = orderIndex.get(edge.fromId);
    const ti = orderIndex.get(edge.toId);
    if (fi !== undefined && ti !== undefined && fi < ti) {
      dagEdges.push(edge);
      dagOutgoing.get(edge.fromId)!.push(edge);
    }
  }

  // 仅沿 main 边计算可达集用于传递规约（跳过冗余 main 长跳线，但绝不因非默认分支路径误删主干直连边）
  const mainReachable = new Map<string, Set<string>>();
  for (let i = ordered.length - 1; i >= 0; i--) {
    const u = ordered[i].事件ID;
    const set = new Set<string>();
    for (const edge of dagOutgoing.get(u) ?? []) {
      if (edge.kind !== 'main') continue;
      set.add(edge.toId);
      const childReach = mainReachable.get(edge.toId);
      if (childReach) {
        for (const r of childReach) set.add(r);
      }
    }
    mainReachable.set(u, set);
  }

  const reducedEdges: RawPositiveEdge[] = [];
  const reducedOutgoing = new Map<string, RawPositiveEdge[]>();
  const incomingMap = new Map<string, RawPositiveEdge[]>();
  for (const ev of ordered) {
    reducedOutgoing.set(ev.事件ID, []);
    incomingMap.set(ev.事件ID, []);
  }
  for (const edge of dagEdges) {
    let redundant = false;
    if (edge.kind === 'main' && edge.branchLabel === null) {
      for (const alt of dagOutgoing.get(edge.fromId) ?? []) {
        if (alt.kind === 'main' && alt.toId !== edge.toId && mainReachable.get(alt.toId)?.has(edge.toId)) {
          redundant = true;
          break;
        }
      }
    }
    if (!redundant) {
      reducedEdges.push(edge);
      reducedOutgoing.get(edge.fromId)!.push(edge);
      incomingMap.get(edge.toId)!.push(edge);
    }
  }

  // 祖先集与拓扑层级
  const ancestors = new Map<string, Set<string>>();
  const layerOf = new Map<string, number>();
  for (const ev of ordered) {
    const anc = new Set<string>();
    let layer = 0;
    for (const edge of incomingMap.get(ev.事件ID) ?? []) {
      anc.add(edge.fromId);
      const pAnc = ancestors.get(edge.fromId);
      if (pAnc) {
        for (const a of pAnc) anc.add(a);
      }
      const pLayer = layerOf.get(edge.fromId) ?? 0;
      if (pLayer + 1 > layer) layer = pLayer + 1;
    }
    ancestors.set(ev.事件ID, anc);
    layerOf.set(ev.事件ID, layer);
  }

  // 预计算主干脊柱长度，保证分叉时较长主线留在父轨道、短支线自然下沉
  const longestMainSpine = new Map<string, number>();
  for (let i = ordered.length - 1; i >= 0; i--) {
    const u = ordered[i].事件ID;
    let bestChild = 0;
    for (const edge of reducedOutgoing.get(u) ?? []) {
      if (edge.kind !== 'main') continue;
      const childLen = longestMainSpine.get(edge.toId) ?? 1;
      if (childLen > bestChild) bestChild = childLen;
    }
    longestMainSpine.set(u, 1 + bestChild);
  }

  const areExcluded = (a: string, b: string): boolean =>
    exclusions.get(a)?.has(b) === true;

  const preferredMainChild = new Map<string, string>();
  for (const ev of ordered) {
    let best: ViewEventItem | null = null;
    let bestLen = -1;
    for (const edge of reducedOutgoing.get(ev.事件ID) ?? []) {
      if (edge.kind !== 'main') continue;
      if (areExcluded(ev.事件ID, edge.toId)) continue;
      const candidate = eventMap.get(edge.toId)!;
      const len = longestMainSpine.get(edge.toId) ?? 1;
      if (!best || len > bestLen || (len === bestLen && compareEventTimeAndId(candidate, best) < 0)) {
        best = candidate;
        bestLen = len;
      }
    }
    if (best) preferredMainChild.set(ev.事件ID, best.事件ID);
  }

  // 同泳道轨道分配：顺序主干留同行，分叉 / 非默认分支 / 互斥 / 并行重叠才换行
  const trackEvents: ViewEventItem[][] = [];
  const trackOf = new Map<string, number>();
  const usedMainContinuation = new Set<string>();
  const branchLabelOf = new Map<string, string | null>();

  const hasExclusionWithTrack = (evId: string, trackIdx: number): boolean => {
    const excl = exclusions.get(evId);
    if (!excl || excl.size === 0) return false;
    const list = trackEvents[trackIdx];
    if (!list) return false;
    for (const placed of list) {
      if (excl.has(placed.事件ID)) return true;
    }
    return false;
  };

  const hasUnplacedMainChildOtherThan = (placedId: string, currentId: string): boolean => {
    const pref = preferredMainChild.get(placedId);
    if (!pref || pref === currentId) return false;
    return !trackOf.has(pref);
  };

  const sharesParent = (aId: string, bId: string): boolean => {
    const aParents = incomingMap.get(aId) ?? [];
    const bParents = incomingMap.get(bId) ?? [];
    if (aParents.length === 0 || bParents.length === 0) return false;
    for (const ap of aParents) {
      for (const bp of bParents) {
        if (ap.fromId === bp.fromId) return true;
      }
    }
    return false;
  };

  const placeOnTrack = (ev: ViewEventItem, t: number) => {
    while (trackEvents.length <= t) trackEvents.push([]);
    trackEvents[t].push(ev);
    trackOf.set(ev.事件ID, t);
  };

  for (const ev of ordered) {
    const evId = ev.事件ID;
    const evStart = ev.触发时间.start as number;
    const parents = incomingMap.get(evId) ?? [];
    const evAnc = ancestors.get(evId)!;
    const evLayer = layerOf.get(evId) ?? 0;

    let explicitBranch: string | null = null;
    for (const edge of parents) {
      if (edge.branchLabel) {
        explicitBranch = edge.branchLabel;
        break;
      }
    }
    branchLabelOf.set(evId, explicitBranch);

    let assignedTrack = -1;

    if (parents.length >= 2) {
      // 多父合流节点：优先承接较低主干轨
      const mainParents = parents
        .filter(edge => edge.kind === 'main')
        .slice()
        .sort((a, b) => {
          const tDiff = (trackOf.get(a.fromId) ?? 999) - (trackOf.get(b.fromId) ?? 999);
          if (tDiff !== 0) return tDiff;
          return (layerOf.get(b.fromId) ?? 0) - (layerOf.get(a.fromId) ?? 0);
        });

      for (const edge of mainParents) {
        const pTrack = trackOf.get(edge.fromId);
        if (pTrack === undefined) continue;
        if (usedMainContinuation.has(edge.fromId)) continue;
        if (hasExclusionWithTrack(evId, pTrack)) continue;
        const last = trackEvents[pTrack][trackEvents[pTrack].length - 1];
        if (!last || last.事件ID === edge.fromId || (evAnc.has(last.事件ID) && !hasUnplacedMainChildOtherThan(last.事件ID, evId))) {
          assignedTrack = pTrack;
          usedMainContinuation.add(edge.fromId);
          break;
        }
      }

      if (assignedTrack < 0) {
        let minParentTrack = Infinity;
        for (const edge of parents) {
          const pt = trackOf.get(edge.fromId);
          if (pt !== undefined && pt < minParentTrack) minParentTrack = pt;
        }
        // 检查较低主干轨（如 track 0）是否可回流承接
        for (let t = 0; t < trackEvents.length && t < minParentTrack; t++) {
          if (hasExclusionWithTrack(evId, t)) continue;
          const list = trackEvents[t];
          if (list.length === 0) {
            assignedTrack = t;
            break;
          }
          const last = list[list.length - 1];
          if (evAnc.has(last.事件ID) && !hasUnplacedMainChildOtherThan(last.事件ID, evId)) {
            assignedTrack = t;
            break;
          }
        }
      }

      if (assignedTrack < 0) {
        for (let t = 0; t < trackEvents.length; t++) {
          if (hasExclusionWithTrack(evId, t)) continue;
          const last = trackEvents[t][trackEvents[t].length - 1];
          if (!last) {
            assignedTrack = t;
            break;
          }
          if (hasUnplacedMainChildOtherThan(last.事件ID, evId)) continue;
          const lastEnd = Math.max(last.触发时间.start as number, last.触发时间.end as number);
          if (evAnc.has(last.事件ID) || (lastEnd <= evStart && (layerOf.get(last.事件ID) ?? 0) < evLayer)) {
            assignedTrack = t;
            break;
          }
        }
      }

      if (assignedTrack < 0) assignedTrack = trackEvents.length;
    } else if (parents.length === 1) {
      const edge = parents[0];
      const pTrack = trackOf.get(edge.fromId) ?? 0;
      const prefChild = preferredMainChild.get(edge.fromId);
      const canUseParentMainSlot =
        edge.kind === 'main'
        && !usedMainContinuation.has(edge.fromId)
        && (!prefChild || prefChild === evId || trackOf.has(prefChild))
        && !hasExclusionWithTrack(evId, pTrack);

      if (canUseParentMainSlot) {
        const list = trackEvents[pTrack];
        const last = list ? list[list.length - 1] : undefined;
        if (!last || last.事件ID === edge.fromId || (evAnc.has(last.事件ID) && !hasUnplacedMainChildOtherThan(last.事件ID, evId))) {
          assignedTrack = pTrack;
          usedMainContinuation.add(edge.fromId);
        }
      }

      if (assignedTrack < 0) {
        // 分叉或非默认分支：优先下沉到 pTrack + 1 及以下分支轨
        for (let t = pTrack + 1; t < trackEvents.length; t++) {
          if (hasExclusionWithTrack(evId, t)) continue;
          const list = trackEvents[t];
          if (list.length === 0) {
            assignedTrack = t;
            break;
          }
          const last = list[list.length - 1];
          if (hasUnplacedMainChildOtherThan(last.事件ID, evId)) continue;
          if (sharesParent(last.事件ID, evId)) continue;
          const lastEnd = Math.max(last.触发时间.start as number, last.触发时间.end as number);
          if (evAnc.has(last.事件ID) || (lastEnd <= evStart && (layerOf.get(last.事件ID) ?? 0) < evLayer)) {
            assignedTrack = t;
            break;
          }
        }
        if (assignedTrack < 0) {
          assignedTrack = Math.max(pTrack + 1, trackEvents.length);
        }
      }
    } else {
      // 无同泳道显式父节点：严格时间先后不重叠且无互斥则顺排同行；真实时间重叠或互斥则换行
      for (let t = 0; t < trackEvents.length; t++) {
        if (hasExclusionWithTrack(evId, t)) continue;
        const list = trackEvents[t];
        if (list.length === 0) {
          assignedTrack = t;
          break;
        }
        const last = list[list.length - 1];
        if (hasUnplacedMainChildOtherThan(last.事件ID, evId)) continue;
        const lastEnd = Math.max(last.触发时间.start as number, last.触发时间.end as number);
        if (lastEnd <= evStart) {
          assignedTrack = t;
          break;
        }
      }
      if (assignedTrack < 0) assignedTrack = trackEvents.length;
    }

    placeOnTrack(ev, assignedTrack);
  }

  // 计算每事件的弹性时间锚点 (effectiveDay, subSlot)，确保每条因果边与同行相邻事件严格前序递增
  const effectiveDay = new Map<string, number>();
  const subSlot = new Map<string, number>();
  const lastPlacedOnTrack = new Map<number, string>();

  for (const ev of ordered) {
    const evId = ev.事件ID;
    let effDay = ev.触发时间.start as number;
    const t = trackOf.get(evId) ?? 0;
    const prevId = lastPlacedOnTrack.get(t);

    for (const edge of incomingMap.get(evId) ?? []) {
      const pDay = effectiveDay.get(edge.fromId);
      if (pDay !== undefined && pDay > effDay) effDay = pDay;
    }
    if (prevId !== undefined) {
      const prevDay = effectiveDay.get(prevId);
      if (prevDay !== undefined && prevDay > effDay) effDay = prevDay;
    }

    let slot = 0;
    for (const edge of incomingMap.get(evId) ?? []) {
      const pDay = effectiveDay.get(edge.fromId);
      if (pDay === effDay) {
        const nextSlot = (subSlot.get(edge.fromId) ?? 0) + 1;
        if (nextSlot > slot) slot = nextSlot;
      }
    }
    if (prevId !== undefined) {
      const prevDay = effectiveDay.get(prevId);
      if (prevDay === effDay) {
        const nextSlot = (subSlot.get(prevId) ?? 0) + 1;
        if (nextSlot > slot) slot = nextSlot;
      }
    }

    effectiveDay.set(evId, effDay);
    subSlot.set(evId, slot);
    lastPlacedOnTrack.set(t, evId);
  }

  return {
    row,
    collapsed,
    ordered,
    reducedEdges,
    incomingMap,
    trackOf,
    trackEvents,
    effectiveDay,
    subSlot,
    branchLabelOf,
  };
}

function roundCoord(value: number): number {
  return Math.round(value * 10) / 10;
}

function computeElasticGapPx(
  deltaDays: number,
  yearDays: number,
  zoomFactor: number,
): number {
  if (deltaDays <= 0) return 0;
  const deltaYears = deltaDays / Math.max(1, yearDays);
  const linearYearPx = 110 * zoomFactor;
  if (deltaYears <= 1) {
    return deltaYears * linearYearPx;
  }
  const compressed = (110 + 75 * Math.log1p(deltaYears - 1)) * zoomFactor;
  const maxEmptyGap = 440 * zoomFactor;
  return Math.min(maxEmptyGap, compressed);
}

function buildLaneEdgePath(
  fromItem: TimelineEventLayoutItem,
  toItem: TimelineEventLayoutItem,
  trackItems: ReadonlyMap<number, TimelineEventLayoutItem[]>,
  trackGap: number,
  spanExtra = 6,
): {start: Point; end: Point; d: string} {
  const start: Point = {
    x: fromItem.x + fromItem.cardWidth,
    y: fromItem.top + fromItem.cardHeight / 2,
  };
  const end: Point = {
    x: toItem.x,
    y: toItem.top + toItem.cardHeight / 2,
  };
  const dx = end.x - start.x;

  const hasObstacleOnTrack = (track: number, minX: number, maxX: number): boolean => {
    const list = trackItems.get(track);
    if (!list) return false;
    const eps = Math.min(2, Math.max(0.2, fromItem.cardWidth * 0.25));
    for (const item of list) {
      if (item.event.事件ID === fromItem.event.事件ID || item.event.事件ID === toItem.event.事件ID) {
        continue;
      }
      if (item.x + item.cardWidth > minX + eps && item.x < maxX - eps) {
        return true;
      }
    }
    return false;
  };

  if (fromItem.track === toItem.track) {
    if (!hasObstacleOnTrack(fromItem.track, start.x, end.x)) {
      return {
        start,
        end,
        d: `M ${roundCoord(start.x)} ${roundCoord(start.y)} L ${roundCoord(end.x)} ${roundCoord(end.y)}`,
      };
    }
    // 同行跨卡长跳线：沿卡片下沿走廊平滑绕行，避免穿过中间卡片主体
    const bottom = fromItem.top + fromItem.cardHeight;
    const gutterDrop = Math.min(11, Math.max(2.5, trackGap * 0.75 + 1.5));
    const ctrlY = bottom + gutterDrop + (bottom - start.y) / 3;
    const ctrlDx = Math.min(48, Math.max(4, Math.abs(dx) * 0.22));
    return {
      start,
      end,
      d: `M ${roundCoord(start.x)} ${roundCoord(start.y)} C ${roundCoord(start.x + ctrlDx)} ${roundCoord(ctrlY)}, ${roundCoord(end.x - ctrlDx)} ${roundCoord(ctrlY)}, ${roundCoord(end.x)} ${roundCoord(end.y)}`,
    };
  }

  const fromBlocked = hasObstacleOnTrack(fromItem.track, start.x, end.x);
  const toBlocked = hasObstacleOnTrack(toItem.track, start.x, end.x);
  const corridorThreshold = Math.max(120, Math.round(fromItem.cardWidth * 1.25));

  if (dx > corridorThreshold && (fromBlocked || toBlocked)) {
    // 跨多张卡片的分叉/合流：经轨道间横向走廊平滑折弯，避开卡片主体
    const gutterY = toItem.track > fromItem.track
      ? toItem.top - (trackGap + spanExtra) / 2
      : fromItem.top - (trackGap + spanExtra) / 2;
    const leg = Math.min(44, Math.max(14, dx * 0.14));
    const cOff = leg * 0.55;
    return {
      start,
      end,
      d: [
        `M ${roundCoord(start.x)} ${roundCoord(start.y)}`,
        `C ${roundCoord(start.x + cOff)} ${roundCoord(start.y)}, ${roundCoord(start.x + cOff)} ${roundCoord(gutterY)}, ${roundCoord(start.x + leg)} ${roundCoord(gutterY)}`,
        `L ${roundCoord(end.x - leg)} ${roundCoord(gutterY)}`,
        `C ${roundCoord(end.x - cOff)} ${roundCoord(gutterY)}, ${roundCoord(end.x - cOff)} ${roundCoord(end.y)}, ${roundCoord(end.x)} ${roundCoord(end.y)}`,
      ].join(' '),
    };
  }

  const bend = Math.max(Math.min(24, Math.abs(dx) * 0.6), Math.min(140, Math.abs(dx) * 0.48));
  return {
    start,
    end,
    d: `M ${roundCoord(start.x)} ${roundCoord(start.y)} C ${roundCoord(start.x + bend)} ${roundCoord(start.y)}, ${roundCoord(end.x - bend)} ${roundCoord(end.y)}, ${roundCoord(end.x)} ${roundCoord(end.y)}`,
  };
}

interface PreparedTimelinePlans {
  calendar: ResolvedCalendarConfig;
  timedEvents: ViewEventItem[];
  untimedEvents: ViewEventItem[];
  minStart: number;
  maxEnd: number;
  padDays: number;
  totalSpanYears: number;
  plans: LaneGraphPlan[];
  anchors: Array<{day: number; slot: number; key: string}>;
  anchorIndexByKey: Map<string, number>;
  incomingConstraintSources: number[][];
}

function makeAnchorKey(day: number, slot: number): string {
  return `${day}\0${slot}`;
}

function prepareTimelinePlans(
  chains: ReadonlyArray<ViewChainItem>,
  events: ReadonlyArray<ViewEventItem>,
  calendarRaw: Record<string, unknown> | null | undefined,
  collapsedIds: ReadonlySet<string>,
): PreparedTimelinePlans {
  const calendar = resolveCalendarConfig(calendarRaw);
  const timedEvents = events.filter(hasValidEventTime);
  const untimedEvents = events.filter(ev => !hasValidEventTime(ev));

  let minStart = 0;
  let maxEnd = calendar.yearDays;
  if (timedEvents.length > 0) {
    let foundMin = Infinity;
    let foundMax = -Infinity;
    for (const ev of timedEvents) {
      const s = ev.触发时间.start as number;
      const e = Math.max(s, ev.触发时间.end as number);
      if (s < foundMin) foundMin = s;
      if (e > foundMax) foundMax = e;
    }
    minStart = foundMin;
    maxEnd = foundMax;
  }

  const padDays = calendar.yearDays * 0.45;
  const totalSpanYears = Math.max(0.5, (maxEnd - minStart + padDays * 2) / calendar.yearDays);

  // 组织泳道行
  const rawRows: LaneGraphPlan['row'][] = [];
  const assignedIds = new Set<string>();

  for (const chain of chains) {
    const chainId = safeDisplayText(chain.事件串ID, '未命名事件串');
    const chainSummary = safeDisplayText(chain.概述).trim();
    const chainMemberIds = new Set(safeStringList(chain.事件));
    const rowEvents = events.filter(
      ev => chainMemberIds.has(ev.事件ID) || safeStringList(ev.事件串).includes(chainId),
    );
    if (rowEvents.length === 0) continue;
    for (const ev of rowEvents) assignedIds.add(ev.事件ID);
    const label = chainSummary || chainId;
    const subtitle = chainSummary && chainSummary !== chainId
      ? chainId
      : null;
    rawRows.push({
      id: chainId,
      label,
      subtitle,
      file: chain.文件,
      isStandalone: false,
      events: rowEvents,
    });
  }

  const standaloneEvents = events.filter(ev => !assignedIds.has(ev.事件ID));
  if (standaloneEvents.length > 0) {
    rawRows.push({
      id: '__standalone',
      label: '独立事件',
      subtitle: null,
      file: null,
      isStandalone: true,
      events: standaloneEvents,
    });
  }

  // 第一阶段：逐泳道解析因果/互斥、拓扑排序与轨道分配
  const plans: LaneGraphPlan[] = rawRows.map(row =>
    planLaneTopologyAndTracks(row, collapsedIds.has(row.id)),
  );

  const anchorMap = new Map<string, {day: number; slot: number; key: string}>();
  for (const plan of plans) {
    for (const ev of plan.ordered) {
      const day = plan.effectiveDay.get(ev.事件ID) ?? (ev.触发时间.start as number);
      const slot = plan.subSlot.get(ev.事件ID) ?? 0;
      const key = makeAnchorKey(day, slot);
      if (!anchorMap.has(key)) {
        anchorMap.set(key, {day, slot, key});
      }
    }
  }

  const anchors = [...anchorMap.values()].sort((a, b) => {
    if (a.day !== b.day) return a.day - b.day;
    return a.slot - b.slot;
  });

  const anchorIndexByKey = new Map<string, number>();
  anchors.forEach((a, idx) => anchorIndexByKey.set(a.key, idx));

  const incomingConstraintSources: number[][] = Array.from({length: anchors.length}, () => []);
  const addConstraintSource = (fromIdx: number, toIdx: number) => {
    if (fromIdx >= 0 && toIdx >= 0 && fromIdx < toIdx) {
      incomingConstraintSources[toIdx].push(fromIdx);
    }
  };

  for (const plan of plans) {
    const idxOf = (evId: string): number => {
      const day = plan.effectiveDay.get(evId) ?? 0;
      const slot = plan.subSlot.get(evId) ?? 0;
      return anchorIndexByKey.get(makeAnchorKey(day, slot)) ?? -1;
    };

    // 正向因果边必须严格左->右无重叠
    for (const edge of plan.reducedEdges) {
      addConstraintSource(idxOf(edge.fromId), idxOf(edge.toId));
    }

    // 同轨相邻事件必须严格左->右无重叠
    for (const list of plan.trackEvents) {
      for (let i = 1; i < list.length; i++) {
        addConstraintSource(idxOf(list[i - 1].事件ID), idxOf(list[i].事件ID));
      }
    }
  }

  return {
    calendar,
    timedEvents,
    untimedEvents,
    minStart,
    maxEnd,
    padDays,
    totalSpanYears,
    plans,
    anchors,
    anchorIndexByKey,
    incomingConstraintSources,
  };
}

function computeTimelineLayoutFromPrepared(
  prepared: PreparedTimelinePlans,
  options: TimelineLayoutOptions = {},
): TimelineLayoutResult {
  const {
    calendar,
    timedEvents,
    untimedEvents,
    minStart,
    maxEnd,
    padDays,
    totalSpanYears,
    plans,
    anchors,
    anchorIndexByKey,
    incomingConstraintSources,
  } = prepared;

  const zoomScale = isFiniteNumber(options.zoomScale)
    ? clamp(options.zoomScale, TIMELINE_MIN_SCALE, TIMELINE_MAX_SCALE)
    : isFiniteNumber(options.pxPerYear) && options.pxPerYear > 0
      ? clamp(options.pxPerYear / TIMELINE_DEFAULT_ZOOM, TIMELINE_OVERVIEW_SCALE_THRESHOLD, TIMELINE_MAX_SCALE)
      : TIMELINE_DEFAULT_SCALE;

  const metrics = computeScaledTimelineMetrics(zoomScale);
  const density = metrics.density;

  const labelWidth = options.labelWidth ?? metrics.labelWidth;
  const cardMinWidth = options.cardMinWidth ?? Math.min(84, metrics.cardWidth);
  const cardMaxWidth = options.cardMaxWidth ?? Math.max(300, metrics.cardWidth);
  const cardHeight = options.cardHeight ?? metrics.cardHeight;
  const trackGap = options.trackGap ?? metrics.trackGap;
  const cardHorizontalGap = options.cardHorizontalGap ?? metrics.cardHorizontalGap;
  const collapsedRowHeight = options.collapsedRowHeight ?? metrics.collapsedRowHeight;
  const lanePadY = metrics.lanePadY;
  const spanOffset = metrics.spanOffset;
  const spanExtra = metrics.spanExtra;
  const axisStartOffset = labelWidth + 16;

  const zoomBounds = computeTimelineZoomBounds(totalSpanYears, labelWidth, cardMaxWidth);
  const requestedPxPerYear = isFiniteNumber(options.pxPerYear) && options.pxPerYear > 0
    ? options.pxPerYear
    : TIMELINE_DEFAULT_ZOOM * zoomScale;
  const pxPerYear = clamp(requestedPxPerYear, zoomBounds.minZoom, zoomBounds.maxZoom);

  // 第二阶段：构建全局单调递增弹性横轴锚点 (effectiveDay, subSlot) -> X
  let baseCardWidth = options.cardMinWidth !== undefined || options.cardMaxWidth !== undefined
    ? clamp(metrics.cardWidth, cardMinWidth, cardMaxWidth)
    : metrics.cardWidth;
  const edgeGap = density === 'overview'
    ? Math.max(cardHorizontalGap + 1, metrics.edgeGap)
    : Math.max(cardHorizontalGap + 4, metrics.edgeGap);

  const stepPitch = baseCardWidth + edgeGap;
  const leftOriginX = axisStartOffset + metrics.leftMargin;
  const anchorX: number[] = new Array(anchors.length).fill(leftOriginX);

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    let x = anchorX[i - 1] + computeElasticGapPx(curr.day - prev.day, calendar.yearDays, zoomScale);
    for (const fromIdx of incomingConstraintSources[i]) {
      const candidate = anchorX[fromIdx] + stepPitch;
      if (candidate > x) x = candidate;
    }
    anchorX[i] = x;
  }

  let effectiveCardHorizontalGap = cardHorizontalGap;
  let effectiveRightPad = metrics.rightPad;
  let effectiveItemRightPad = metrics.itemRightPad;
  let effectiveTickRightPad = metrics.tickRightPad;
  let compressedForViewport = false;
  let fitLimitPx = Infinity;

  // 画布安全上限保护（极端数百连环事件时不越过 TIMELINE_MAX_CANVAS_WIDTH）
  const maxAllowedRightX = TIMELINE_MAX_CANVAS_WIDTH - effectiveRightPad;
  if (anchors.length > 0) {
    const rawMaxAnchorX = anchorX[anchors.length - 1];
    const rawRight = rawMaxAnchorX + baseCardWidth;
    if (rawRight > maxAllowedRightX) {
      const availableSpan = Math.max(200, maxAllowedRightX - leftOriginX - Math.min(baseCardWidth, cardMinWidth));
      const rawSpan = Math.max(1, rawMaxAnchorX - leftOriginX);
      const scale = availableSpan / rawSpan;
      for (let i = 0; i < anchorX.length; i++) {
        anchorX[i] = leftOriginX + (anchorX[i] - leftOriginX) * scale;
      }
      const minFloor = density === 'overview' ? 4 : 64;
      baseCardWidth = Math.max(minFloor, Math.min(baseCardWidth, Math.floor(baseCardWidth * scale)));
    }
  }

  // 极端超宽兜底保护（fitToViewportWidth）：在极低倍率下若仍略宽于视口，安全等比压紧至视口内且零重叠
  if (
    isFiniteNumber(options.fitToViewportWidth)
    && options.fitToViewportWidth > 0
    && zoomScale <= TIMELINE_MIN_SCALE + 1e-6
    && anchors.length > 0
  ) {
    const fitLimit = Math.floor(options.fitToViewportWidth);
    const rawMaxAnchorX = anchorX[anchors.length - 1];
    const rawRightWithPad = rawMaxAnchorX + baseCardWidth + effectiveRightPad;
    if (rawRightWithPad > fitLimit) {
      compressedForViewport = true;
      fitLimitPx = fitLimit;
      const maxInnerPad = Math.max(4, Math.floor(Math.max(0, fitLimit - leftOriginX) * 0.04));
      effectiveRightPad = Math.min(effectiveRightPad, maxInnerPad);
      effectiveItemRightPad = Math.min(effectiveItemRightPad, effectiveRightPad);
      effectiveTickRightPad = Math.min(effectiveTickRightPad, Math.max(8, effectiveRightPad));

      const availSpanAndCard = fitLimit - leftOriginX - effectiveRightPad;
      const rawSpan = Math.max(0, rawMaxAnchorX - leftOriginX);
      if (availSpanAndCard > 6 && rawSpan > 0) {
        const currentPitch = Math.max(baseCardWidth + 0.5, stepPitch);
        const rawScale = availSpanAndCard / (rawSpan + baseCardWidth);
        const scaledCard = baseCardWidth * rawScale;
        const scaledPitch = currentPitch * rawScale;
        if (scaledCard >= 3 && scaledPitch > scaledCard + 0.2) {
          const nextCardW = Math.max(3, Math.floor(scaledCard * 10) / 10);
          const s = Math.min(1, Math.max(0, (availSpanAndCard - nextCardW) / rawSpan));
          const finalPitch = currentPitch * s;
          baseCardWidth = nextCardW;
          effectiveCardHorizontalGap = Math.min(
            effectiveCardHorizontalGap,
            Math.max(0.2, Math.min(1, (finalPitch - baseCardWidth) * 0.8)),
          );
          for (let i = 0; i < anchorX.length; i++) {
            anchorX[i] = leftOriginX + (anchorX[i] - leftOriginX) * s;
          }
        } else {
          const nextCardW = 3;
          const targetS = Math.min(1, Math.max(0, (availSpanAndCard - nextCardW) / rawSpan));
          const minNonOverlapS = 3.15 / currentPitch;
          const s = targetS > 0 && currentPitch * targetS > 3.05 ? targetS : Math.max(targetS, minNonOverlapS);
          baseCardWidth = nextCardW;
          effectiveCardHorizontalGap = Math.min(
            effectiveCardHorizontalGap,
            Math.max(0.05, (currentPitch * s - baseCardWidth) * 0.8),
          );
          for (let i = 0; i < anchorX.length; i++) {
            anchorX[i] = leftOriginX + (anchorX[i] - leftOriginX) * s;
          }
        }
      } else if (availSpanAndCard > 3 && rawSpan === 0) {
        baseCardWidth = Math.max(3, Math.min(baseCardWidth, Math.floor(availSpanAndCard)));
      }
    }
  }

  // 构建 day -> x 单调分段线性映射，用于真实纪年刻度与事件跨度条投影
  const dayPoints: Array<{day: number; startX: number; endX: number}> = [];
  for (let i = 0; i < anchors.length; i++) {
    const d = anchors[i].day;
    const x = anchorX[i];
    const prev = dayPoints[dayPoints.length - 1];
    if (prev && prev.day === d) {
      prev.endX = x;
    } else {
      dayPoints.push({day: d, startX: x, endX: x});
    }
  }

  const fallbackPxPerDay = Math.max(1e-6, clamp(pxPerYear, 40, 260) / calendar.yearDays);

  let leftSlope = fallbackPxPerDay;
  let rightSlope = fallbackPxPerDay;
  if (dayPoints.length >= 2) {
    const d0 = dayPoints[0];
    const d1 = dayPoints[1];
    const firstRate = (d1.startX - d0.startX) / Math.max(1, d1.day - d0.day);
    leftSlope = clamp(firstRate, 1e-6, fallbackPxPerDay * 2);

    const dn1 = dayPoints[dayPoints.length - 2];
    const dn = dayPoints[dayPoints.length - 1];
    const lastRate = (dn.startX - dn1.startX) / Math.max(1, dn.day - dn1.day);
    rightSlope = clamp(lastRate, 1e-6, fallbackPxPerDay * 2);
  }

  const xOfDay = (day: number): number => {
    if (dayPoints.length === 0) {
      return axisStartOffset + ((day - minStart + padDays) / calendar.yearDays) * pxPerYear;
    }
    const first = dayPoints[0];
    const last = dayPoints[dayPoints.length - 1];
    if (day <= first.day) {
      return first.startX - (first.day - day) * leftSlope;
    }
    if (day >= last.day) {
      return last.endX + (day - last.day) * rightSlope;
    }
    // 二分查找所在分段
    let lo = 0;
    let hi = dayPoints.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (dayPoints[mid].day <= day) lo = mid;
      else hi = mid;
    }
    const leftPt = dayPoints[lo];
    const rightPt = dayPoints[hi];
    const ratio = (day - leftPt.day) / Math.max(1, rightPt.day - leftPt.day);
    return leftPt.startX + ratio * (rightPt.startX - leftPt.startX);
  };

  // 第三阶段：生成每个泳道卡片位置、折叠起止范围条与泳道内分叉/合流 SVG 边
  let rightmostX = dayPoints.length > 0
    ? dayPoints[dayPoints.length - 1].endX + baseCardWidth + effectiveRightPad
    : axisStartOffset + ((maxEnd - minStart + padDays * 2) / calendar.yearDays) * pxPerYear + effectiveTickRightPad;

  const trackStrideY = cardHeight + spanExtra + trackGap;
  const minCardFloor = density === 'overview' ? 3 : 4;

  const lanes: TimelineLaneLayout[] = plans.map(plan => {
    const {row, collapsed, ordered, reducedEdges, trackEvents, effectiveDay, subSlot, branchLabelOf} = plan;
    const hasTimedRange = ordered.length > 0;
    let rangeStartLabel: string | null = null;
    let rangeEndLabel: string | null = null;

    if (hasTimedRange) {
      let rowMinDay = Infinity;
      let rowMaxDay = -Infinity;
      for (const ev of ordered) {
        const s = ev.触发时间.start as number;
        const e = Math.max(s, ev.触发时间.end as number);
        if (s < rowMinDay) {
          rowMinDay = s;
          rangeStartLabel = ev.触发时间.最早 ?? null;
        }
        if (e > rowMaxDay) {
          rowMaxDay = e;
          rangeEndLabel = ev.触发时间.最晚 ?? ev.触发时间.最早 ?? null;
        }
      }
    }

    // 预计算卡片横坐标与宽度（展开和折叠共享精确起止边界）
    const itemById = new Map<string, TimelineEventLayoutItem>();
    const trackItemsMap = new Map<number, TimelineEventLayoutItem[]>();
    const items: TimelineEventLayoutItem[] = [];

    let laneLeftmostX = Infinity;
    let laneRightmostX = -Infinity;

    for (let t = 0; t < trackEvents.length; t++) {
      const list = trackEvents[t];
      const laidTrack: TimelineEventLayoutItem[] = [];
      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const startDay = ev.触发时间.start as number;
        const endDay = Math.max(startDay, ev.触发时间.end as number);
        const effDay = effectiveDay.get(ev.事件ID) ?? startDay;
        const slot = subSlot.get(ev.事件ID) ?? 0;
        const idx = anchorIndexByKey.get(makeAnchorKey(effDay, slot)) ?? 0;
        const x0 = anchorX[idx] ?? leftOriginX;

        let maxAllowedRight = TIMELINE_MAX_CANVAS_WIDTH - 40;
        if (i + 1 < list.length) {
          const nextEv = list[i + 1];
          const nextDay = effectiveDay.get(nextEv.事件ID) ?? (nextEv.触发时间.start as number);
          const nextSlot = subSlot.get(nextEv.事件ID) ?? 0;
          const nextIdx = anchorIndexByKey.get(makeAnchorKey(nextDay, nextSlot)) ?? idx;
          const nextX = anchorX[nextIdx] ?? (x0 + baseCardWidth + edgeGap);
          maxAllowedRight = nextX - effectiveCardHorizontalGap;
        }

        const maxAllowedWidth = Math.max(minCardFloor, maxAllowedRight - x0);
        const cardWidth = Math.min(baseCardWidth, maxAllowedWidth);
        const isSingleDay = endDay - startDay <= 1;
        const rawSpanWidth = isSingleDay
          ? cardWidth
          : Math.max(minCardFloor, xOfDay(endDay) - x0);
        const spanWidth = density === 'overview'
          ? cardWidth
          : clamp(rawSpanWidth, 4, Math.min(cardMaxWidth, maxAllowedWidth));
        const top = lanePadY + t * trackStrideY;
        const spanTop = top + cardHeight + spanOffset;

        const layoutItem: TimelineEventLayoutItem = {
          event: ev,
          track: t,
          x: x0,
          top,
          cardWidth,
          cardHeight,
          spanTop,
          spanWidth,
          startDay,
          endDay,
          branchLabel: branchLabelOf.get(ev.事件ID) ?? null,
        };
        laidTrack.push(layoutItem);
        itemById.set(ev.事件ID, layoutItem);

        if (x0 < laneLeftmostX) laneLeftmostX = x0;
        const itemRight = x0 + Math.max(cardWidth, spanWidth);
        if (itemRight > laneRightmostX) laneRightmostX = itemRight;
        if (itemRight + effectiveItemRightPad > rightmostX) {
          rightmostX = itemRight + effectiveItemRightPad;
        }
      }
      trackItemsMap.set(t, laidTrack);
    }

    for (const ev of ordered) {
      const laid = itemById.get(ev.事件ID);
      if (laid) items.push(laid);
    }

    const rangeStartX = hasTimedRange && Number.isFinite(laneLeftmostX)
      ? laneLeftmostX
      : axisStartOffset;
    const rangeWidth = hasTimedRange && Number.isFinite(laneLeftmostX) && Number.isFinite(laneRightmostX)
      ? Math.max(6, laneRightmostX - laneLeftmostX)
      : 0;

    if (collapsed) {
      return {
        id: row.id,
        label: row.label,
        subtitle: row.subtitle,
        file: row.file,
        isStandalone: row.isStandalone,
        collapsed: true,
        totalCount: row.events.length,
        timedCount: ordered.length,
        height: collapsedRowHeight,
        hasTimedRange,
        rangeStartX,
        rangeWidth,
        rangeStartLabel,
        rangeEndLabel,
        trackCount: 0,
        items: [],
        edges: [],
      };
    }

    // 生成泳道内分叉 / 合流 SVG 连线（仅基于显式门槛边，绝不伪造因果边）
    const edges: TimelineLaneEdge[] = [];
    for (const edge of reducedEdges) {
      const fromItem = itemById.get(edge.fromId);
      const toItem = itemById.get(edge.toId);
      if (!fromItem || !toItem) continue;
      let visualKind: TimelineLaneEdgeKind;
      if (toItem.track < fromItem.track) {
        visualKind = 'merge';
      } else if (edge.branchLabel !== null || toItem.track > fromItem.track) {
        visualKind = 'branch';
      } else {
        visualKind = 'main';
      }
      const geom = buildLaneEdgePath(fromItem, toItem, trackItemsMap, trackGap, spanExtra);
      edges.push({
        id: `${row.id}:${edge.fromId}->${edge.toId}`,
        fromId: edge.fromId,
        toId: edge.toId,
        kind: visualKind,
        branchLabel: edge.branchLabel,
        start: geom.start,
        end: geom.end,
        d: geom.d,
      });
    }

    const trackCount = trackEvents.length;
    const contentLaneHeight = lanePadY * 2 + trackCount * (cardHeight + spanExtra) + Math.max(0, trackCount - 1) * trackGap;
    const height = trackCount > 0
      ? Math.max(metrics.minLaneHeight, contentLaneHeight)
      : metrics.emptyLaneHeight;

    return {
      id: row.id,
      label: row.label,
      subtitle: row.subtitle,
      file: row.file,
      isStandalone: row.isStandalone,
      collapsed: false,
      totalCount: row.events.length,
      timedCount: ordered.length,
      height,
      hasTimedRange,
      rangeStartX,
      rangeWidth,
      rangeStartLabel,
      rangeEndLabel,
      trackCount,
      items,
      edges,
    };
  });

  // 第四阶段：在弹性横轴上投影真实纪年刻度（兼容纪元前，无前0000年，严格 >= 84px 零重叠）
  const sampleChars = calendar.prefix.length + calendar.digits + 2;
  const minTickSpacing = Math.max(84, sampleChars * 9 + 20);
  const minYear = Math.floor((minStart - padDays) / calendar.yearDays);
  const maxYear = Math.ceil((maxEnd + padDays) / calendar.yearDays);
  const yearSpan = Math.max(1, maxYear - minYear);

  const axisSpanPx = Math.max(
    1,
    xOfDay(maxYear * calendar.yearDays) - xOfDay(minYear * calendar.yearDays),
  );
  const effectiveAvgPxPerYear = axisSpanPx / yearSpan;
  let tickStep = computeTickStep(Math.max(effectiveAvgPxPerYear, 1e-6), calendar, minTickSpacing);
  if (yearSpan / tickStep > TIMELINE_MAX_TICKS - 2) {
    tickStep = Math.max(tickStep, roundUpNeatStep(yearSpan / (TIMELINE_MAX_TICKS - 2)));
  }

  const activeYears = new Set<number>();
  for (const ev of timedEvents) {
    activeYears.add(Math.floor((ev.触发时间.start as number) / calendar.yearDays));
  }

  const firstTickYear = Math.floor(minYear / tickStep) * tickStep;
  const maxTickX = compressedForViewport
    ? Math.min(TIMELINE_MAX_CANVAS_WIDTH - 120, Math.max(labelWidth + 4, fitLimitPx - effectiveTickRightPad))
    : TIMELINE_MAX_CANVAS_WIDTH - 120;
  const ticks: TimelineTick[] = [];

  for (let year = firstTickYear; year <= maxYear && ticks.length < TIMELINE_MAX_TICKS; year += tickStep) {
    const day = year * calendar.yearDays;
    const x = xOfDay(day);
    if (x < labelWidth + 4 || x > maxTickX) continue;
    if (ticks.length > 0 && x - ticks[ticks.length - 1].x < minTickSpacing) {
      const prevTick = ticks[ticks.length - 1];
      if (activeYears.has(year) && !activeYears.has(prevTick.year)) {
        const prevPrev = ticks.length >= 2 ? ticks[ticks.length - 2] : null;
        if (!prevPrev || x - prevPrev.x >= minTickSpacing) {
          ticks[ticks.length - 1] = {
            year,
            day,
            x,
            label: formatCalendarYear(year, calendar),
          };
        }
      }
      continue;
    }
    ticks.push({
      year,
      day,
      x,
      label: formatCalendarYear(year, calendar),
    });
    if (year + tickStep <= year) break;
  }

  // 兜底：若跨年事件因局部弹性压缩导致刻度不足 2 个，补齐首尾代表年份刻度（仍严格遵守间距与零重叠）
  if (timedEvents.length > 0 && ticks.length < 2) {
    const startYear = Math.floor(minStart / calendar.yearDays);
    const endFloorYear = Math.floor(maxEnd / calendar.yearDays);
    const endYear = endFloorYear > startYear ? endFloorYear : Math.ceil(maxEnd / calendar.yearDays);
    const candidates = startYear === endYear ? [startYear, startYear + 1] : [startYear, endYear];
    for (const year of candidates) {
      if (ticks.some(t => t.year === year)) continue;
      const day = year * calendar.yearDays;
      const x = xOfDay(day);
      if (x < labelWidth + 4 || x > maxTickX) continue;
      const conflicts = ticks.some(t => Math.abs(t.x - x) < minTickSpacing);
      if (!conflicts) {
        ticks.push({year, day, x, label: formatCalendarYear(year, calendar)});
      }
    }
    if (ticks.length < 2 && candidates.length >= 2) {
      const startDay = candidates[0] * calendar.yearDays;
      const endDay = candidates[1] * calendar.yearDays;
      const startX = xOfDay(startDay);
      const endX = xOfDay(endDay);
      if (
        startX >= labelWidth + 4
        && endX <= maxTickX
        && endX - startX >= minTickSpacing
      ) {
        ticks.length = 0;
        ticks.push(
          {year: candidates[0], day: startDay, x: startX, label: formatCalendarYear(candidates[0], calendar)},
          {year: candidates[1], day: endDay, x: endX, label: formatCalendarYear(candidates[1], calendar)},
        );
      }
    }
    ticks.sort((a, b) => a.x - b.x);
  }

  const lastTickRight = ticks.length > 0 ? ticks[ticks.length - 1].x + effectiveTickRightPad : 0;
  const rawMinCanvasWidth = density === 'overview'
    ? Math.round(
        lerp(
          240,
          360,
          (zoomScale - TIMELINE_MIN_SCALE) / (TIMELINE_OVERVIEW_SCALE_THRESHOLD - TIMELINE_MIN_SCALE),
        ),
      )
    : Math.round(
        lerp(
          360,
          760,
          (zoomScale - TIMELINE_OVERVIEW_SCALE_THRESHOLD) / (TIMELINE_DEFAULT_SCALE - TIMELINE_OVERVIEW_SCALE_THRESHOLD),
        ),
      );
  const minCanvasWidth = compressedForViewport
    ? Math.min(rawMinCanvasWidth, fitLimitPx)
    : rawMinCanvasWidth;
  const totalWidth = Math.min(
    TIMELINE_MAX_CANVAS_WIDTH,
    Math.max(minCanvasWidth, Math.ceil(Math.max(rightmostX, lastTickRight))),
  );
  let totalHeight = 0;
  for (const lane of lanes) totalHeight += lane.height;

  return {
    calendar,
    pxPerYear,
    zoomScale,
    density,
    labelWidth,
    contentOriginX: leftOriginX,
    totalWidth,
    totalHeight,
    minStart,
    maxEnd,
    tickStep,
    ticks,
    lanes,
    untimedEvents,
  };
}

/**
 * 计算弹性时间序列分支轴泳道完整布局：
 * - 支持二维百分比无级缩放（2%～150%）与 overview / compact / normal / detail 四档视觉密度；
 * - 顺序主干留同行、分叉/非默认分支/互斥/并行重叠才换行；
 * - 横轴密集自动拉开容纳卡片、空白多年平滑压缩；
 * - 顶部保留真实纪年刻度（兼容纪元前，零重叠）；
 * - 展开泳道生成分叉/合流 SVG 连线几何。
 */
export function computeTimelineLayout(
  chains: ReadonlyArray<ViewChainItem>,
  events: ReadonlyArray<ViewEventItem>,
  calendarRaw: Record<string, unknown> | null | undefined,
  options: TimelineLayoutOptions = {},
): TimelineLayoutResult {
  const collapsedIds = options.collapsedIds ?? new Set<string>();
  const prepared = prepareTimelinePlans(chains, events, calendarRaw, collapsedIds);
  return computeTimelineLayoutFromPrepared(prepared, options);
}

/**
 * 在 [TIMELINE_MIN_SCALE, TIMELINE_DEFAULT_SCALE] 内通过确定性二分求取最大缩放倍率，
 * 使 computeTimelineLayout(..., {zoomScale}).totalWidth <= viewportWidth（留 1–2px 安全余量）；
 * 若项目在 100% 下即可完整放入视口，直接返回 1.0。
 */
export function computeOverviewFitScale(
  chains: ReadonlyArray<ViewChainItem>,
  events: ReadonlyArray<ViewEventItem>,
  calendarRaw: Record<string, unknown> | null | undefined,
  viewportWidth: number,
  options: OverviewFitScaleOptions = {},
): number {
  if (!isFiniteNumber(viewportWidth) || viewportWidth <= 0) {
    return TIMELINE_DEFAULT_SCALE;
  }
  const collapsedIds = options.collapsedIds ?? new Set<string>();
  const prepared = prepareTimelinePlans(chains, events, calendarRaw, collapsedIds);
  if (prepared.timedEvents.length === 0) {
    return TIMELINE_DEFAULT_SCALE;
  }

  const safetyMargin = isFiniteNumber(options.safetyMarginPx) && options.safetyMarginPx >= 0
    ? options.safetyMarginPx
    : 2;
  const targetWidth = Math.max(1, Math.floor(viewportWidth - safetyMargin));

  const atDefault = computeTimelineLayoutFromPrepared(prepared, {
    zoomScale: TIMELINE_DEFAULT_SCALE,
    collapsedIds,
  });
  if (atDefault.totalWidth <= viewportWidth) {
    return TIMELINE_DEFAULT_SCALE;
  }

  const atMin = computeTimelineLayoutFromPrepared(prepared, {
    zoomScale: TIMELINE_MIN_SCALE,
    collapsedIds,
  });
  if (atMin.totalWidth > targetWidth) {
    return TIMELINE_MIN_SCALE;
  }

  let lo = TIMELINE_MIN_SCALE;
  let hi = TIMELINE_DEFAULT_SCALE;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const layout = computeTimelineLayoutFromPrepared(prepared, {
      zoomScale: mid,
      collapsedIds,
    });
    if (layout.totalWidth <= targetWidth) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const rounded = clamp(Math.floor(lo * 10000) / 10000, TIMELINE_MIN_SCALE, TIMELINE_DEFAULT_SCALE);
  const checkRounded = computeTimelineLayoutFromPrepared(prepared, {
    zoomScale: rounded,
    collapsedIds,
  });
  if (checkRounded.totalWidth <= viewportWidth) {
    return rounded;
  }
  return clamp(lo, TIMELINE_MIN_SCALE, TIMELINE_DEFAULT_SCALE);
}

function rectRayFactor(rect: Rect, vx: number, vy: number, pad = 0): number {
  const hw = rect.width / 2 + pad;
  const hh = rect.height / 2 + pad;
  const tx = Math.abs(vx) > 1e-9 ? hw / Math.abs(vx) : Infinity;
  const ty = Math.abs(vy) > 1e-9 ? hh / Math.abs(vy) : Infinity;
  return Math.min(tx, ty);
}

/**
 * 计算两矩形节点之间的 SVG 边几何：精确边界交点、平行边二次贝塞尔曲线错开及自环。
 */
export function computeEdgeGeometry(
  fromRect: Rect,
  toRect: Rect,
  options: EdgeGeometryOptions = {},
): EdgeGeometry {
  const sourcePad = isFiniteNumber(options.sourcePad) ? options.sourcePad : 2;
  const targetPad = isFiniteNumber(options.targetPad) ? options.targetPad : 5;
  const curveOffset = isFiniteNumber(options.curveOffset) ? options.curveOffset : 0;
  const selfLoop = options.selfLoop === true || (options.selfLoop !== false && fromRect === toRect);

  const fromCx = fromRect.x + fromRect.width / 2;
  const fromCy = fromRect.y + fromRect.height / 2;
  const toCx = toRect.x + toRect.width / 2;
  const toCy = toRect.y + toRect.height / 2;

  if (selfLoop) {
    const start: Point = {
      x: fromRect.x + fromRect.width + sourcePad,
      y: fromRect.y + Math.min(22, fromRect.height * 0.25),
    };
    const end: Point = {
      x: fromRect.x + fromRect.width + targetPad,
      y: fromRect.y + Math.max(fromRect.height - 22, fromRect.height * 0.75),
    };
    const reach = 48 + Math.abs(curveOffset);
    const control: Point = {x: fromRect.x + fromRect.width + reach, y: fromCy};
    const mx = 0.25 * start.x + 0.5 * control.x + 0.25 * end.x;
    const my = 0.25 * start.y + 0.5 * control.y + 0.25 * end.y;
    return {
      kind: 'path',
      d: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
      start,
      end,
      control,
      label: {x: mx + 8, y: my - 4},
      selfLoop: true,
    };
  }

  const dx = toCx - fromCx;
  const dy = toCy - fromCy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return {
      kind: 'line',
      d: null,
      start: {x: fromCx, y: fromCy},
      end: {x: toCx, y: toCy},
      control: null,
      label: {x: fromCx, y: fromCy - 6},
      selfLoop: false,
    };
  }

  const t1Padded = rectRayFactor(fromRect, dx, dy, sourcePad);
  const t2Padded = rectRayFactor(toRect, -dx, -dy, targetPad);
  const t1Raw = rectRayFactor(fromRect, dx, dy, 0);
  const t2Raw = rectRayFactor(toRect, -dx, -dy, 0);
  const overlapPadded = t1Padded + t2Padded >= 1;
  const overlapRaw = t1Raw + t2Raw >= 1;

  if (Math.abs(curveOffset) > 1e-6) {
    const nx = -dy / dist;
    const ny = dx / dist;
    const control: Point = {
      x: (fromCx + toCx) / 2 + nx * curveOffset,
      y: (fromCy + toCy) / 2 + ny * curveOffset,
    };
    let start: Point;
    let end: Point;
    if (!overlapPadded) {
      const svx = control.x - fromCx;
      const svy = control.y - fromCy;
      const evx = control.x - toCx;
      const evy = control.y - toCy;
      const st = rectRayFactor(fromRect, svx, svy, sourcePad);
      const et = rectRayFactor(toRect, evx, evy, targetPad);
      start = st < 1
        ? {x: fromCx + svx * st, y: fromCy + svy * st}
        : {x: fromCx + dx * t1Padded, y: fromCy + dy * t1Padded};
      end = et < 1
        ? {x: toCx + evx * et, y: toCy + evy * et}
        : {x: toCx - dx * t2Padded, y: toCy - dy * t2Padded};
    } else if (!overlapRaw) {
      start = {x: fromCx + dx * t1Raw, y: fromCy + dy * t1Raw};
      end = {x: toCx - dx * t2Raw, y: toCy - dy * t2Raw};
    } else {
      start = {x: fromCx, y: fromCy};
      end = {x: toCx, y: toCy};
    }
    const lx = 0.25 * start.x + 0.5 * control.x + 0.25 * end.x;
    const ly = 0.25 * start.y + 0.5 * control.y + 0.25 * end.y;
    return {
      kind: 'path',
      d: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
      start,
      end,
      control,
      label: {x: lx, y: ly - 5},
      selfLoop: false,
    };
  }

  let start: Point;
  let end: Point;
  if (!overlapPadded) {
    start = {x: fromCx + dx * t1Padded, y: fromCy + dy * t1Padded};
    end = {x: toCx - dx * t2Padded, y: toCy - dy * t2Padded};
  } else if (!overlapRaw) {
    start = {x: fromCx + dx * t1Raw, y: fromCy + dy * t1Raw};
    end = {x: toCx - dx * t2Raw, y: toCy - dy * t2Raw};
  } else {
    start = {x: fromCx, y: fromCy};
    end = {x: toCx, y: toCy};
  }
  return {
    kind: 'line',
    d: null,
    start,
    end,
    control: null,
    label: {x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - 5},
    selfLoop: false,
  };
}

export function classifyEdgeVisualKind(
  edge: Pick<LocalRelationEdge, 'category' | 'kind' | 'polarity'>,
): GraphEdgeVisualKind {
  if (edge.category === 'exclusion' || edge.polarity === '排斥') {
    return 'exclusion';
  }
  if (
    edge.category === 'upstream'
    || edge.category === 'downstream'
    || edge.kind === '事件确认'
  ) {
    return 'condition';
  }
  return 'association';
}

function compareLocalNodes(a: LocalRelationNode, b: LocalRelationNode): number {
  if (a.distance !== b.distance) return a.distance - b.distance;
  const aTime = a.timeStart ?? '\uffff';
  const bTime = b.timeStart ?? '\uffff';
  if (aTime !== bTime) return aTime.localeCompare(bTime);
  return a.id.localeCompare(b.id);
}

/**
 * 计算局部关系分层图布局：
 * - 中心事件居中；
 * - 上游前置按 distance 逐层排布在中心左侧；
 * - 下游依赖按 distance 逐层排布在中心右侧；
 * - 排斥与普通关联排布在主带下方独立分行，严格互不重叠。
 */
export function computeLocalGraphLayout(
  data: Pick<LocalRelationsResult, 'center' | 'nodes'>,
  options: LocalGraphLayoutOptions = {},
): LocalGraphLayoutResult {
  const nodeWidth = options.nodeWidth ?? 224;
  const nodeHeight = options.nodeHeight ?? 84;
  const colGap = options.colGap ?? 92;
  const rowGap = options.rowGap ?? 30;
  const padX = options.padX ?? 48;
  const padY = options.padY ?? 44;
  const lowerBandGap = options.lowerBandGap ?? 68;
  const lowerRowMaxItems = Math.max(1, options.lowerRowMaxItems ?? 4);

  const uniqueNodes = new Map<string, LocalRelationNode>();
  uniqueNodes.set(data.center.id, {...data.center, role: 'center', distance: 0});
  for (const node of data.nodes) {
    if (!uniqueNodes.has(node.id)) {
      uniqueNodes.set(node.id, node);
    }
  }

  const mainColumns = new Map<number, LocalRelationNode[]>();
  const exclusionNodes: LocalRelationNode[] = [];
  const associationNodes: LocalRelationNode[] = [];

  for (const node of uniqueNodes.values()) {
    if (node.id === data.center.id || node.role === 'center') {
      const col = mainColumns.get(0) ?? [];
      col.push(node);
      mainColumns.set(0, col);
    } else if (node.role === 'upstream') {
      const colIndex = -Math.max(1, node.distance || 1);
      const col = mainColumns.get(colIndex) ?? [];
      col.push(node);
      mainColumns.set(colIndex, col);
    } else if (node.role === 'downstream') {
      const colIndex = Math.max(1, node.distance || 1);
      const col = mainColumns.get(colIndex) ?? [];
      col.push(node);
      mainColumns.set(colIndex, col);
    } else if (node.role === 'exclusion') {
      exclusionNodes.push(node);
    } else {
      associationNodes.push(node);
    }
  }

  const colKeys = [...mainColumns.keys()].sort((a, b) => a - b);
  const minCol = colKeys.length > 0 ? Math.min(0, colKeys[0]) : 0;
  let maxRowsInMain = 1;
  for (const col of colKeys) {
    const len = mainColumns.get(col)?.length ?? 0;
    if (len > maxRowsInMain) maxRowsInMain = len;
  }
  const mainBandHeight = maxRowsInMain * nodeHeight + Math.max(0, maxRowsInMain - 1) * rowGap;

  const colPitch = nodeWidth + colGap;
  const rowPitch = nodeHeight + rowGap;

  const laidOut: GraphNodeLayout[] = [];
  const nodeMap = new Map<string, GraphNodeLayout>();

  for (const col of colKeys) {
    const list = (mainColumns.get(col) ?? []).slice().sort(compareLocalNodes);
    const colHeight = list.length * nodeHeight + Math.max(0, list.length - 1) * rowGap;
    const startY = padY + Math.round((mainBandHeight - colHeight) / 2);
    const x = padX + (col - minCol) * colPitch;
    list.forEach((node, idx) => {
      const item: GraphNodeLayout = {
        node,
        x,
        y: startY + idx * rowPitch,
        width: nodeWidth,
        height: nodeHeight,
        column: col,
        band: 'main',
      };
      laidOut.push(item);
      nodeMap.set(node.id, item);
    });
  }

  const centerLayout = nodeMap.get(data.center.id);
  const centerCenterX = centerLayout
    ? centerLayout.x + centerLayout.width / 2
    : padX + nodeWidth / 2;

  let cursorY = padY + mainBandHeight + lowerBandGap;
  const lowerHorizontalGap = 44;
  const lowerStrideX = nodeWidth + lowerHorizontalGap;

  const placeLowerBand = (
    items: LocalRelationNode[],
    band: 'exclusion' | 'association',
  ): void => {
    if (items.length === 0) return;
    const sorted = items.slice().sort(compareLocalNodes);
    const rowCount = Math.ceil(sorted.length / lowerRowMaxItems);
    for (let r = 0; r < rowCount; r++) {
      const slice = sorted.slice(r * lowerRowMaxItems, (r + 1) * lowerRowMaxItems);
      const totalRowWidth = slice.length * nodeWidth + Math.max(0, slice.length - 1) * lowerHorizontalGap;
      const startX = Math.max(padX, Math.round(centerCenterX - totalRowWidth / 2));
      const y = cursorY;
      slice.forEach((node, idx) => {
        const item: GraphNodeLayout = {
          node,
          x: startX + idx * lowerStrideX,
          y,
          width: nodeWidth,
          height: nodeHeight,
          column: 0,
          band,
        };
        laidOut.push(item);
        nodeMap.set(node.id, item);
      });
      cursorY += nodeHeight + rowGap;
    }
    cursorY += 16;
  };

  placeLowerBand(exclusionNodes, 'exclusion');
  placeLowerBand(associationNodes, 'association');

  let maxRight = 760;
  let maxBottom = 420;
  for (const item of laidOut) {
    maxRight = Math.max(maxRight, item.x + item.width + padX + 40);
    maxBottom = Math.max(maxBottom, item.y + item.height + padY + 40);
  }

  return {
    nodes: laidOut,
    nodeMap,
    width: Math.ceil(maxRight),
    height: Math.ceil(maxBottom),
  };
}

/**
 * 为局部关系图的所有可见边计算路径几何（自动将同节点对多条边错开，并支持自环）。
 */
export function computeGraphEdges(
  edges: ReadonlyArray<LocalRelationEdge>,
  nodeRects: ReadonlyMap<string, Rect>,
  parallelStep = 56,
): GraphEdgeLayout[] {
  const visible = edges.filter(edge => nodeRects.has(edge.from) && nodeRects.has(edge.to));
  const grouped = new Map<string, LocalRelationEdge[]>();

  for (const edge of visible) {
    const pairKey = edge.from === edge.to
      ? `${edge.from}\0${edge.to}`
      : [edge.from, edge.to].sort().join('\0');
    const bucket = grouped.get(pairKey) ?? [];
    bucket.push(edge);
    grouped.set(pairKey, bucket);
  }

  const results: GraphEdgeLayout[] = [];
  for (const list of grouped.values()) {
    const count = list.length;
    const canonicalFrom = list[0].from === list[0].to
      ? list[0].from
      : [list[0].from, list[0].to].sort()[0];

    list.forEach((edge, index) => {
      const fromRect = nodeRects.get(edge.from)!;
      const toRect = nodeRects.get(edge.to)!;
      const selfLoop = edge.from === edge.to;
      const rawOffset = count === 1 ? 0 : (index - (count - 1) / 2) * parallelStep;
      const curveOffset = selfLoop
        ? index * 26
        : (edge.from === canonicalFrom ? rawOffset : -rawOffset);

      const geometry = computeEdgeGeometry(fromRect, toRect, {
        sourcePad: 2,
        targetPad: 6,
        curveOffset,
        selfLoop,
      });
      const visualKind = classifyEdgeVisualKind(edge);
      const labelText = `${edge.polarity === '排斥' || visualKind === 'exclusion' ? '排斥 · ' : ''}${edge.field}`;
      results.push({
        key: `${edge.from}->${edge.to}:${edge.kind}:${edge.field}:${index}`,
        edge,
        visualKind,
        labelText,
        geometry,
      });
    });
  }
  return results;
}

export function relationRoleLabel(role: 'center' | RelationCategory, distance: number): string {
  if (role === 'center') return '聚焦中心';
  if (role === 'upstream') return `上游前置 · 第 ${distance} 层`;
  if (role === 'downstream') return `下游依赖 · 第 ${distance} 层`;
  if (role === 'exclusion') return `排斥 · 第 ${distance} 层`;
  return `普通关联 · 第 ${distance} 层`;
}
