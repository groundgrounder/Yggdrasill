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
export const TIMELINE_MAX_CANVAS_WIDTH = 32_000;
export const TIMELINE_MAX_TICKS = 500;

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
}

export interface TimelineLayoutOptions {
  pxPerYear: number;
  collapsedIds?: ReadonlySet<string>;
  labelWidth?: number;
  cardMinWidth?: number;
  cardMaxWidth?: number;
  cardHeight?: number;
  trackGap?: number;
  cardHorizontalGap?: number;
  collapsedRowHeight?: number;
}

export interface TimelineLayoutResult {
  calendar: ResolvedCalendarConfig;
  pxPerYear: number;
  labelWidth: number;
  totalWidth: number;
  minStart: number;
  maxEnd: number;
  tickStep: number;
  ticks: TimelineTick[];
  lanes: TimelineLaneLayout[];
  untimedEvents: ViewEventItem[];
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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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
 * 计算横向纪年时间轴泳道完整布局（刻度、泳道归属、折叠起止条、防重叠多轨排布、未定位事件分离）。
 */
export function computeTimelineLayout(
  chains: ReadonlyArray<ViewChainItem>,
  events: ReadonlyArray<ViewEventItem>,
  calendarRaw: Record<string, unknown> | null | undefined,
  options: TimelineLayoutOptions,
): TimelineLayoutResult {
  const calendar = resolveCalendarConfig(calendarRaw);
  const collapsedIds = options.collapsedIds ?? new Set<string>();
  const labelWidth = options.labelWidth ?? 204;
  const cardMinWidth = options.cardMinWidth ?? 176;
  const cardMaxWidth = options.cardMaxWidth ?? 300;
  const cardHeight = options.cardHeight ?? 76;
  const trackGap = options.trackGap ?? 14;
  const cardHorizontalGap = options.cardHorizontalGap ?? 14;
  const collapsedRowHeight = options.collapsedRowHeight ?? 46;
  const axisStartOffset = labelWidth + 16;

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
  const zoomBounds = computeTimelineZoomBounds(totalSpanYears, labelWidth, cardMaxWidth);
  const requestedPxPerYear = Number.isFinite(options.pxPerYear) && options.pxPerYear > 0
    ? options.pxPerYear
    : TIMELINE_DEFAULT_ZOOM;
  const pxPerYear = clamp(requestedPxPerYear, zoomBounds.minZoom, zoomBounds.maxZoom);

  const xOfDay = (day: number): number =>
    axisStartOffset + ((day - minStart + padDays) / calendar.yearDays) * pxPerYear;

  const minYear = Math.floor((minStart - padDays) / calendar.yearDays);
  const maxYear = Math.ceil((maxEnd + padDays) / calendar.yearDays);
  const yearSpan = Math.max(1, maxYear - minYear);
  let tickStep = computeTickStep(pxPerYear, calendar);
  if (yearSpan / tickStep > TIMELINE_MAX_TICKS - 2) {
    tickStep = Math.max(tickStep, roundUpNeatStep(yearSpan / (TIMELINE_MAX_TICKS - 2)));
  }
  const firstTickYear = Math.floor(minYear / tickStep) * tickStep;

  const ticks: TimelineTick[] = [];
  for (let year = firstTickYear; year <= maxYear && ticks.length < TIMELINE_MAX_TICKS; year += tickStep) {
    const day = year * calendar.yearDays;
    const x = xOfDay(day);
    if (x < labelWidth + 4 || x > TIMELINE_MAX_CANVAS_WIDTH - 120) continue;
    ticks.push({
      year,
      day,
      x,
      label: formatCalendarYear(year, calendar),
    });
    if (year + tickStep <= year) break;
  }

  const rawRows: Array<{
    id: string;
    label: string;
    subtitle: string | null;
    file: string | null;
    isStandalone: boolean;
    events: ViewEventItem[];
  }> = [];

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

  let rightmostX = axisStartOffset + ((maxEnd - minStart + padDays * 2) / calendar.yearDays) * pxPerYear + 120;

  const lanes: TimelineLaneLayout[] = rawRows.map(row => {
    const collapsed = collapsedIds.has(row.id);
    const rowTimed = row.events
      .filter(hasValidEventTime)
      .slice()
      .sort((a, b) => {
        const sDiff = (a.触发时间.start as number) - (b.触发时间.start as number);
        if (sDiff !== 0) return sDiff;
        const eDiff = (a.触发时间.end as number) - (b.触发时间.end as number);
        if (eDiff !== 0) return eDiff;
        return a.事件ID.localeCompare(b.事件ID);
      });

    const hasTimedRange = rowTimed.length > 0;
    let rangeStartX = axisStartOffset;
    let rangeWidth = 0;
    let rangeStartLabel: string | null = null;
    let rangeEndLabel: string | null = null;

    if (hasTimedRange) {
      let rowMinDay = Infinity;
      let rowMaxDay = -Infinity;
      for (const ev of rowTimed) {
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
      rangeStartX = xOfDay(rowMinDay);
      rangeWidth = Math.max(6, xOfDay(rowMaxDay) - rangeStartX);
      rightmostX = Math.max(rightmostX, rangeStartX + rangeWidth + 80);
    }

    if (collapsed) {
      return {
        id: row.id,
        label: row.label,
        subtitle: row.subtitle,
        file: row.file,
        isStandalone: row.isStandalone,
        collapsed: true,
        totalCount: row.events.length,
        timedCount: rowTimed.length,
        height: collapsedRowHeight,
        hasTimedRange,
        rangeStartX,
        rangeWidth,
        rangeStartLabel,
        rangeEndLabel,
        trackCount: 0,
        items: [],
      };
    }

    const trackEnds: number[] = [];
    const items: TimelineEventLayoutItem[] = [];

    for (const ev of rowTimed) {
      const startDay = ev.触发时间.start as number;
      const endDay = Math.max(startDay, ev.触发时间.end as number);
      const x0 = xOfDay(startDay);
      const spanWidth = Math.max(4, xOfDay(endDay) - x0);
      const cardWidth = clamp(Math.max(spanWidth, cardMinWidth + 16), cardMinWidth, cardMaxWidth);
      const occupiedRight = x0 + Math.max(cardWidth, spanWidth);

      let track = trackEnds.findIndex(endX => endX + cardHorizontalGap <= x0);
      if (track < 0) track = trackEnds.length;
      trackEnds[track] = occupiedRight;

      const top = 12 + track * (cardHeight + trackGap + 6);
      const spanTop = top + cardHeight + 4;

      items.push({
        event: ev,
        track,
        x: x0,
        top,
        cardWidth,
        cardHeight,
        spanTop,
        spanWidth,
        startDay,
        endDay,
      });

      rightmostX = Math.max(rightmostX, occupiedRight + 64);
    }

    const trackCount = trackEnds.length;
    const height = trackCount > 0
      ? Math.max(106, 12 + trackCount * (cardHeight + trackGap + 6) + 12)
      : 54;

    return {
      id: row.id,
      label: row.label,
      subtitle: row.subtitle,
      file: row.file,
      isStandalone: row.isStandalone,
      collapsed: false,
      totalCount: row.events.length,
      timedCount: rowTimed.length,
      height,
      hasTimedRange,
      rangeStartX,
      rangeWidth,
      rangeStartLabel,
      rangeEndLabel,
      trackCount,
      items,
    };
  });

  const lastTickRight = ticks.length > 0 ? ticks[ticks.length - 1].x + 120 : 0;
  const totalWidth = Math.min(
    TIMELINE_MAX_CANVAS_WIDTH,
    Math.max(760, Math.ceil(Math.max(rightmostX, lastTickRight))),
  );

  return {
    calendar,
    pxPerYear,
    labelWidth,
    totalWidth,
    minStart,
    maxEnd,
    tickStep,
    ticks,
    lanes,
    untimedEvents,
  };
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
