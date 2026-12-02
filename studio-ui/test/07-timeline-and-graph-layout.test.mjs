import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  classifyEdgeVisualKind,
  computeAnchoredScrollAfterZoom,
  computeAutoPxPerYear,
  computeEdgeGeometry,
  computeFitZoomScale,
  computeGraphEdges,
  computeLocalGraphLayout,
  computeOverviewFitScale,
  computeTickStep,
  computeTimelineLayout,
  extractEventConditionRefs,
  findTimelineEventCenter,
  formatCalendarYear,
  resolveCalendarConfig,
  resolveTimelineDensity,
  resolveToolbarZoomAnchor,
  sliderValueToZoomScale,
  TIMELINE_COMPACT_SCALE_THRESHOLD,
  TIMELINE_DEFAULT_SCALE,
  TIMELINE_DETAIL_SCALE_THRESHOLD,
  TIMELINE_MAX_CANVAS_WIDTH,
  TIMELINE_MAX_SCALE,
  TIMELINE_MAX_TICKS,
  TIMELINE_MAX_ZOOM,
  TIMELINE_MIN_SCALE,
  TIMELINE_MIN_ZOOM,
  TIMELINE_OVERVIEW_SCALE_THRESHOLD,
  TIMELINE_SLIDER_MAX,
  zoomScaleToSliderValue,
} from '../src/utils/worldTreeLayout.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

function makeEvent(id, {
  title = id,
  start = null,
  end = null,
  earliest = null,
  latest = null,
  chains = [],
  reachable = true,
  mainType = '世界事件',
  tags = [],
  gate = null,
  defaultBranch = null,
  branches = [],
} = {}) {
  return {
    事件ID: id,
    文件: `事件/${id}/事件.txt`,
    原文: '',
    revision: 'rev-1',
    事件标题: title,
    事件概要: '',
    主类型: mainType,
    标签: tags,
    事件结果: [],
    影响范围: '局部',
    触发时间: {
      最早: earliest,
      最晚: latest,
      start,
      end,
      startYear: start !== null ? Math.floor(start / 365) : null,
      endYear: end !== null ? Math.floor(end / 365) : null,
    },
    地点: [],
    确认策略: '自动确认',
    核心参与者: [],
    门槛: gate,
    叙事条件: null,
    默认分支: defaultBranch,
    分支: branches,
    角色位置: [],
    关联事件: [],
    事件串: chains,
    相关角色组: [],
    结构: {
      状态: reachable ? '可达' : '不可达',
      可达: reachable,
      分支: [],
      异常: [],
    },
    分类完整: true,
  };
}

function makeChain(id, events, summary = '') {
  return {
    事件串ID: id,
    文件: `事件串/${id}.txt`,
    概述: summary,
    事件: events,
    结局: [],
    结构: {起点: [], 结局可达: [], 孤立成员: []},
  };
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y
  );
}

test('A2-1 纪年格式化（正年份与纪元前负年份）与刻度步长防重叠', () => {
  const cal = resolveCalendarConfig({年天数: 360, 前缀: '雾历', 年位数: 4});
  assert.deepEqual(cal, {yearDays: 360, prefix: '雾历', digits: 4});

  assert.equal(formatCalendarYear(0, cal), '雾历0000年');
  assert.equal(formatCalendarYear(-0, cal), '雾历0000年');
  assert.equal(formatCalendarYear(-1, cal), '雾历前0001年');
  assert.equal(formatCalendarYear(-24, cal), '雾历前0024年');
  assert.equal(formatCalendarYear(108, cal), '雾历0108年');

  // 无前缀与默认回退
  const fallback = resolveCalendarConfig(null);
  assert.deepEqual(fallback, {yearDays: 365, prefix: '', digits: 4});
  assert.equal(formatCalendarYear(-3, fallback), '前0003年');
  assert.equal(formatCalendarYear(5, fallback), '0005年');

  // 跨纪元前至纪元后的刻度生成：不得出现「前0000年」且相邻刻度间距不重叠
  const bceEvents = [
    makeEvent('e-bce', {start: -15 * 360, end: -14 * 360, earliest: '雾历前0015年', latest: '雾历前0014年'}),
    makeEvent('e-ce', {start: 20 * 360, end: 21 * 360, earliest: '雾历0020年', latest: '雾历0021年'}),
  ];
  for (const zoom of [40, 80, 140, 320, 480]) {
    const layout = computeTimelineLayout([], bceEvents, {年天数: 360, 前缀: '雾历', 年位数: 4}, {pxPerYear: zoom});
    assert.ok(layout.ticks.length >= 2, `缩放 ${zoom} 下应生成至少 2 个刻度`);
    assert.equal(
      layout.ticks.some(t => t.label.includes('前0000年')),
      false,
      '刻度中严禁出现「前0000年」',
    );
    assert.ok(layout.ticks.some(t => t.year < 0 && t.label.startsWith('雾历前')), '应包含纪元前刻度');
    assert.ok(layout.ticks.some(t => t.year >= 0 && !t.label.includes('前')), '应包含正年份刻度');
    for (let i = 1; i < layout.ticks.length; i++) {
      const gap = layout.ticks[i].x - layout.ticks[i - 1].x;
      assert.ok(gap >= 84 - 1e-6, `缩放 ${zoom} 下刻度间距过窄：${gap.toFixed(1)}px`);
    }
    assert.ok(computeTickStep(zoom, cal) >= 1);
  }

  // 智能自适应缩放落在 [40, 480] 区间
  const wideZoom = computeAutoPxPerYear(bceEvents, {年天数: 360, 前缀: '雾历', 年位数: 4}, 1080);
  assert.ok(wideZoom >= TIMELINE_MIN_ZOOM && wideZoom <= TIMELINE_MAX_ZOOM);
});

test('A2-2 时间轴泳道归属、折叠起止范围、同泳道重叠事件自动分轨与未定位时间分离', () => {
  const calendar = {年天数: 365, 前缀: '纪元', 年位数: 4};
  const events = [
    makeEvent('ev1', {start: 100 * 365, end: 101 * 365, earliest: '纪元0100年', latest: '纪元0101年', chains: ['c1']}),
    makeEvent('ev2', {start: 100 * 365 + 40, end: 102 * 365, earliest: '纪元0100年02月', latest: '纪元0102年', chains: ['c1']}),
    makeEvent('ev3', {start: 100 * 365 + 80, end: 101 * 365 + 20, earliest: '纪元0100年03月', latest: '纪元0101年01月', chains: ['c1']}),
    makeEvent('ev4', {start: 106 * 365, end: 107 * 365, earliest: '纪元0106年', latest: '纪元0107年', chains: ['c1']}),
    makeEvent('ev5', {start: 102 * 365, end: 104 * 365, earliest: '纪元0102年', latest: '纪元0104年', chains: ['c2']}),
    makeEvent('ev-solo', {start: 103 * 365, end: 103 * 365 + 10, earliest: '纪元0103年', latest: '纪元0103年'}),
    makeEvent('ev-untimed', {start: null, end: null, chains: ['c2']}),
    makeEvent('ev-untimed-solo', {start: null, end: null}),
  ];
  const chains = [
    makeChain('c1', ['ev1', 'ev2', 'ev3', 'ev4'], '主线起承'),
    makeChain('c2', ['ev5', 'ev-untimed'], '支线迷雾'),
    makeChain('c-empty', ['non-existent'], '空事件串'),
  ];

  // 展开态测试
  const expanded = computeTimelineLayout(chains, events, calendar, {pxPerYear: 120});
  assert.deepEqual(
    expanded.lanes.map(l => l.id),
    ['c1', 'c2', '__standalone'],
    '应按事件串顺序排列并跳过空事件串，末尾附独立事件泳道',
  );
  assert.deepEqual(
    expanded.untimedEvents.map(e => e.事件ID),
    ['ev-untimed', 'ev-untimed-solo'],
    '缺少有效 start/end 的事件应完整分离到 untimedEvents',
  );

  // c1 内 ev1/ev2/ev3 在横向上高度重叠，必须分配至不同子轨道且同轨无任何碰撞
  const c1 = expanded.lanes[0];
  assert.equal(c1.items.length, 4);
  assert.ok(c1.trackCount >= 3, `重叠事件应分轨，实际 trackCount=${c1.trackCount}`);
  const byTrack = new Map();
  for (const item of c1.items) {
    assert.ok(item.spanWidth >= 4, '时间跨度条宽度须 >= 4px');
    const arr = byTrack.get(item.track) ?? [];
    arr.push(item);
    byTrack.set(item.track, arr);
  }
  for (const [track, items] of byTrack.entries()) {
    const sorted = items.slice().sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const prevRight = prev.x + Math.max(prev.cardWidth, prev.spanWidth);
      assert.ok(
        prevRight < curr.x,
        `轨道 ${track} 发生水平碰撞：${prev.event.事件ID}(right=${prevRight}) >= ${curr.event.事件ID}(x=${curr.x})`,
      );
    }
  }

  // 折叠态测试：c1 折叠为单行并保留起止范围条
  const collapsed = computeTimelineLayout(chains, events, calendar, {
    pxPerYear: 120,
    collapsedIds: new Set(['c1']),
  });
  const c1Collapsed = collapsed.lanes[0];
  assert.equal(c1Collapsed.collapsed, true);
  assert.equal(c1Collapsed.items.length, 0);
  assert.equal(c1Collapsed.height, 46);
  assert.equal(c1Collapsed.hasTimedRange, true);
  assert.equal(c1Collapsed.rangeStartLabel, '纪元0100年');
  assert.equal(c1Collapsed.rangeEndLabel, '纪元0107年');
  assert.ok(c1Collapsed.rangeWidth > 100, '折叠范围条应覆盖 100~107 年跨度');
});

test('A2-3 局部关系分层布局无节点重叠与左右上下方位约束', () => {
  const mkNode = (id, role, distance, timeStart = '0100年') => ({
    id,
    title: `事件 ${id}`,
    file: `世界书/事件/${id}/事件.txt`,
    mainType: '世界事件',
    reachable: true,
    timeStart,
    timeEnd: timeStart,
    distance,
    role,
  });

  const center = mkNode('C0', 'center', 0, '0105年');
  const nodes = [
    center,
    mkNode('U1A', 'upstream', 1, '0103年'),
    mkNode('U1B', 'upstream', 1, '0104年'),
    mkNode('U2A', 'upstream', 2, '0101年'),
    mkNode('D1A', 'downstream', 1, '0106年'),
    mkNode('D1B', 'downstream', 1, '0107年'),
    mkNode('D2A', 'downstream', 2, '0109年'),
    mkNode('X1', 'exclusion', 1, '0105年'),
    mkNode('X2', 'exclusion', 2, '0105年'),
    mkNode('A1', 'association', 1, '0105年'),
    mkNode('A2', 'association', 1, '0106年'),
    mkNode('A3', 'association', 2, '0108年'),
  ];

  const layout = computeLocalGraphLayout({center, nodes});
  assert.equal(layout.nodes.length, nodes.length);

  const pos = id => layout.nodeMap.get(id);
  // 方位约束：U2 < U1 < Center < D1 < D2
  assert.ok(pos('U2A').x < pos('U1A').x, '2 层上游应位于 1 层上游左侧');
  assert.ok(pos('U1A').x < pos('C0').x, '1 层上游应位于中心左侧');
  assert.ok(pos('C0').x < pos('D1A').x, '1 层下游应位于中心右侧');
  assert.ok(pos('D1A').x < pos('D2A').x, '2 层下游应位于 1 层下游右侧');

  // 排斥与关联位于主带下方
  const mainMaxBottom = Math.max(
    ...layout.nodes.filter(n => n.band === 'main').map(n => n.y + n.height),
  );
  for (const id of ['X1', 'X2', 'A1', 'A2', 'A3']) {
    assert.ok(pos(id).y > mainMaxBottom, `排斥/关联节点 ${id} 应排布在主带下方`);
  }

  // 全图任意两节点严禁矩形重叠
  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const a = layout.nodes[i];
      const b = layout.nodes[j];
      assert.equal(
        rectsOverlap(a, b),
        false,
        `节点 ${a.node.id} 与 ${b.node.id} 发生矩形重叠`,
      );
    }
  }
});

test('A2-4 computeEdgeGeometry 与 computeGraphEdges：直线交点、平行边错开及自环几何正确性', () => {
  const fromRect = {x: 40, y: 100, width: 200, height: 80};
  const toRect = {x: 360, y: 100, width: 200, height: 80};

  // 1. 单条直线边：精确落在左右矩形边界（含 padding）
  const straight = computeEdgeGeometry(fromRect, toRect, {sourcePad: 2, targetPad: 6, curveOffset: 0});
  assert.equal(straight.kind, 'line');
  assert.equal(straight.selfLoop, false);
  assert.equal(Math.round(straight.start.x), 242);
  assert.equal(Math.round(straight.start.y), 140);
  assert.equal(Math.round(straight.end.x), 354);
  assert.equal(Math.round(straight.end.y), 140);

  // 2. 同节点对多条平行边（含双向边）：使用二次贝塞尔曲线错开，控制点不重合
  const rectMap = new Map([
    ['A', fromRect],
    ['B', toRect],
  ]);
  const parallelEdges = computeGraphEdges(
    [
      {from: 'A', to: 'B', kind: '事件确认', polarity: '发生', field: '门槛', category: 'downstream'},
      {from: 'B', to: 'A', kind: '事件确认', polarity: '排斥', field: '排斥条件', category: 'exclusion'},
      {from: 'A', to: 'B', kind: '关联事件', polarity: null, field: '关联事件', category: 'association'},
    ],
    rectMap,
  );
  assert.equal(parallelEdges.length, 3);
  assert.deepEqual(
    parallelEdges.map(e => e.visualKind),
    ['condition', 'exclusion', 'association'],
  );
  const controlYs = parallelEdges.map(e => e.geometry.control?.y ?? null);
  assert.ok(parallelEdges.some(e => e.geometry.kind === 'path' && e.geometry.d?.includes(' Q ')));
  assert.equal(new Set(controlYs.map(v => (v === null ? 'straight' : Math.round(v)))).size, 3, '3 条平行边应彼此错开');

  // 3. 自环几何：kind === 'path', selfLoop === true，控制点位于节点右侧外沿
  const selfLoopGeom = computeEdgeGeometry(fromRect, fromRect, {selfLoop: true, curveOffset: 0});
  assert.equal(selfLoopGeom.kind, 'path');
  assert.equal(selfLoopGeom.selfLoop, true);
  assert.ok(selfLoopGeom.d?.startsWith('M ') && selfLoopGeom.d.includes(' Q '));
  assert.ok(selfLoopGeom.control.x > fromRect.x + fromRect.width + 30);

  // 边分类工具校验
  assert.equal(classifyEdgeVisualKind({category: 'upstream', kind: '事件确认', polarity: null}), 'condition');
  assert.equal(classifyEdgeVisualKind({category: 'exclusion', kind: '事件确认', polarity: '排斥'}), 'exclusion');
  assert.equal(classifyEdgeVisualKind({category: 'association', kind: '关联事件', polarity: null}), 'association');
});

test('A2-5 studio.css 时间轴粘性定位、双主题连线色变量与 WebKitGTK 按钮样式守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'styles', 'studio.css'), 'utf8');

  // 粘性时间轴刻度与泳道头
  assert.match(css, /\.timeline-axis\s*\{[\s\S]*?position\s*:\s*sticky\s*;[\s\S]*?top\s*:\s*0\s*;/);
  assert.match(css, /\.timeline-lane-head\s*\{[\s\S]*?position\s*:\s*sticky\s*;[\s\S]*?left\s*:\s*0\s*;/);

  // 暗/浅双主题连线图三色变量齐全
  const darkBlock = css.match(/:root,\s*\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const lightBlock = css.match(/\[data-theme="light"\]\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  assert.match(darkBlock, /--graph-edge-cond\s*:\s*#8ce0ba\s*;/i);
  assert.match(darkBlock, /--graph-edge-excl\s*:\s*#f38282\s*;/i);
  assert.match(darkBlock, /--graph-edge-assoc\s*:\s*#7db8f0\s*;/i);
  assert.match(lightBlock, /--graph-edge-cond\s*:\s*#2c7a5b\s*;/i);
  assert.match(lightBlock, /--graph-edge-excl\s*:\s*#c23b3b\s*;/i);
  assert.match(lightBlock, /--graph-edge-assoc\s*:\s*#2d6ca8\s*;/i);

  // 新增交互按钮均声明 appearance: none 防止 WebKitGTK 浅色按钮渗透
  for (const sel of [
    '.segmented-btn',
    '.timeline-lane-toggle',
    '.timeline-event-card',
    '.timeline-untimed-chip',
    '.graph-node',
  ]) {
    const escaped = sel.replace('.', '\\.');
    const rule = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `studio.css 须声明 ${sel}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/, `${sel} 须声明 appearance: none`);
    assert.match(rule[1], /color\s*:\s*var\(--/, `${sel} 须声明显式文字颜色变量`);
  }

  // YG-STUDIO-08：泳道 SVG 连线层与主干/分支/合流样式守卫
  assert.match(css, /\.timeline-lane-edges\s*\{[\s\S]*?pointer-events\s*:\s*none\s*;/);
  assert.match(css, /\.timeline-edge-main\s*\{[\s\S]*?stroke\s*:\s*var\(--graph-edge-cond\)\s*;/);
  assert.match(css, /\.timeline-edge-branch\s*\{[\s\S]*?stroke\s*:\s*var\(--graph-edge-assoc\)\s*;[\s\S]*?stroke-dasharray\s*:/);
  assert.match(css, /\.timeline-edge-merge\s*\{[\s\S]*?stroke\s*:\s*var\(--graph-edge-(?:cond|assoc)\)\s*;/);

  const viewSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'components', 'views', 'WorldTreeView.tsx'), 'utf8');
  assert.match(viewSrc, /useId\(/, 'WorldTreeView 须使用 useId() 隔离泳道 SVG 箭头标记 ID');
  assert.match(viewSrc, /className="timeline-lane-edges"/, 'WorldTreeView 须在展开泳道内渲染 timeline-lane-edges SVG');

  // YG-STUDIO-09 / YG-STUDIO-10：全景无级缩放、四档密度、对数滑块、选中锚点、定点手势与拖拽平移守卫（且严禁对祖先套 transform: scale 破坏 sticky）
  assert.match(css, /\.timeline-viewport\.is-panning[\s\S]*?cursor\s*:\s*grabbing\s*!important\s*;[\s\S]*?user-select\s*:\s*none\s*!important\s*;/);
  assert.match(css, /\.timeline-event-card\.overview\s*\{/);
  assert.match(css, /\.timeline-event-card\.compact\s*\{/);
  assert.match(css, /\.timeline-status-dot\s*\{/);
  assert.match(viewSrc, /addEventListener\('wheel',\s*onWheel,\s*\{passive:\s*false\}\)/);
  assert.match(viewSrc, /computeAnchoredScrollAfterZoom\(/);
  assert.match(viewSrc, /computeOverviewFitScale\(/);
  assert.match(viewSrc, /zoomScaleToSliderValue\(/);
  assert.match(viewSrc, /sliderValueToZoomScale\(/);
  assert.match(viewSrc, /resolveToolbarZoomAnchor\(/);
  assert.match(viewSrc, /setPointerCapture\(/);
  assert.match(viewSrc, /onLostPointerCapture=\{handleViewportPointerFinish\}/);
  assert.equal(/transform\s*:\s*scale\(/i.test(css), false, 'studio.css 不得使用 transform: scale() 破坏时间轴 sticky 定位');
});

test('A2-6 弹性时间序列：同日/同周连续 4+ 顺序因果事件排入同一行 track 0 且零碰撞', () => {
  const calendar = {年天数: 360, 前缀: '中平', 年位数: 3};
  // 5 个连续顺序事件：前 3 个同日，后 2 个相隔 1 天
  const events = [
    makeEvent('E1', {start: 492, end: 493, earliest: '中平001年05月13日', latest: '中平001年05月13日', chains: ['seq'], defaultBranch: '默认'}),
    makeEvent('E2', {start: 492, end: 493, earliest: '中平001年05月13日', latest: '中平001年05月13日', chains: ['seq'], gate: {事件确认: {事件ID: 'E1'}}}),
    makeEvent('E3', {start: 492, end: 493, earliest: '中平001年05月13日', latest: '中平001年05月13日', chains: ['seq'], gate: {事件确认: {事件ID: 'E2'}}}),
    makeEvent('E4', {start: 493, end: 494, earliest: '中平001年05月14日', latest: '中平001年05月14日', chains: ['seq'], gate: {事件确认: {事件ID: 'E3'}}}),
    makeEvent('E5', {start: 494, end: 495, earliest: '中平001年05月15日', latest: '中平001年05月15日', chains: ['seq'], gate: {事件确认: {事件ID: 'E4'}}}),
  ];
  const chains = [makeChain('seq', ['E1', 'E2', 'E3', 'E4', 'E5'], '连续主干')];

  for (const zoom of [40, 140, 480]) {
    const layout = computeTimelineLayout(chains, events, calendar, {pxPerYear: zoom});
    const lane = layout.lanes[0];
    assert.equal(lane.trackCount, 1, `缩放 ${zoom} 下顺序链应全部留在单轨，实际 ${lane.trackCount}`);
    assert.equal(lane.items.length, 5);
    for (const item of lane.items) {
      assert.equal(item.track, 0, `${item.event.事件ID} 必须排在 track 0`);
    }
    for (let i = 0; i < lane.items.length - 1; i++) {
      const a = lane.items[i];
      const b = lane.items[i + 1];
      assert.ok(
        a.x + a.cardWidth < b.x,
        `缩放 ${zoom} 下 ${a.event.事件ID} 与 ${b.event.事件ID} 发生横向重叠`,
      );
    }
    assert.equal(lane.edges.length, 4);
    for (const edge of lane.edges) {
      assert.equal(edge.kind, 'main');
      assert.ok(edge.d.includes(' L '), '同行相邻主干边应使用直线 L');
    }
  }

  // 无显式门槛但时间严格先后不重叠的紧凑序列也应同行排布，且不伪造假因果边
  const noGateSeq = [
    makeEvent('N1', {start: 100, end: 101, earliest: '中平000年04月10日', latest: '中平000年04月11日', chains: ['ng']}),
    makeEvent('N2', {start: 101, end: 102, earliest: '中平000年04月11日', latest: '中平000年04月12日', chains: ['ng']}),
    makeEvent('N3', {start: 102, end: 103, earliest: '中平000年04月12日', latest: '中平000年04月13日', chains: ['ng']}),
  ];
  const ngLayout = computeTimelineLayout([makeChain('ng', ['N1', 'N2', 'N3'])], noGateSeq, calendar, {pxPerYear: 140});
  assert.equal(ngLayout.lanes[0].trackCount, 1);
  assert.equal(ngLayout.lanes[0].edges.length, 0, '无显式门槛边时严禁伪造因果连线');
  assert.ok(ngLayout.lanes[0].items[0].x + ngLayout.lanes[0].items[0].cardWidth < ngLayout.lanes[0].items[1].x);
  assert.ok(ngLayout.lanes[0].items[1].x + ngLayout.lanes[0].items[1].cardWidth < ngLayout.lanes[0].items[2].x);
});

test('A2-7 分叉换行（第 2 后继 / 非默认分支 / none 互斥 if 线）、合流回主干与泳道边几何校验', () => {
  // 1. AST 极性提取（含 all / any / none 与双重否定翻转）
  const refs = extractEventConditionRefs({
    all: [
      {事件确认: {事件ID: 'A', 分支ID: '主线'}},
      {none: [{事件确认: {事件ID: 'B'}}, {none: [{事件确认: {事件ID: 'C', 分支ID: '隐藏'}}]}]},
    ],
  });
  assert.deepEqual(refs, [
    {eventId: 'A', branchId: '主线', negative: false},
    {eventId: 'B', branchId: null, negative: true},
    {eventId: 'C', branchId: '隐藏', negative: false},
  ]);

  const calendar = {年天数: 365, 前缀: '潮历', 年位数: 3};
  // 2. 分叉 + 非默认分支 + 传递规约保护 + 合流回主干
  const branchMergeEvents = [
    makeEvent('S0', {
      start: 100, end: 101, earliest: '潮历000年04月10日', latest: '潮历000年04月10日',
      chains: ['bm'], defaultBranch: '通过',
      branches: [{分支ID: '通过', 默认: true, 门槛: null, 分支条件: '', 分支结果: '', 变化: []}, {分支ID: '未通过', 默认: false, 门槛: null, 分支条件: '', 分支结果: '', 变化: []}],
    }),
    makeEvent('S1_MAIN', {
      start: 101, end: 102, earliest: '潮历000年04月11日', latest: '潮历000年04月11日',
      chains: ['bm'], gate: {事件确认: {事件ID: 'S0', 分支ID: '通过'}},
    }),
    makeEvent('S1_FORK', {
      start: 101, end: 102, earliest: '潮历000年04月11日', latest: '潮历000年04月11日',
      chains: ['bm'], gate: {事件确认: {事件ID: 'S0'}},
    }),
    makeEvent('S1_ALT_BRANCH', {
      start: 101, end: 102, earliest: '潮历000年04月11日', latest: '潮历000年04月11日',
      chains: ['bm'], gate: {事件确认: {事件ID: 'S0', 分支ID: '未通过'}},
    }),
    makeEvent('S2_MERGE', {
      start: 102, end: 103, earliest: '潮历000年04月12日', latest: '潮历000年04月12日',
      chains: ['bm'],
      gate: {any: [{事件确认: {事件ID: 'S1_MAIN'}}, {事件确认: {事件ID: 'S1_ALT_BRANCH'}}]},
    }),
    // 冗余 main 跳线（S0 -> S2_MERGE）应被传递规约掉
    makeEvent('S3_END', {
      start: 103, end: 104, earliest: '潮历000年04月13日', latest: '潮历000年04月13日',
      chains: ['bm'],
      gate: {all: [{事件确认: {事件ID: 'S1_MAIN'}}, {事件确认: {事件ID: 'S2_MERGE'}}]},
    }),
  ];
  const layout = computeTimelineLayout(
    [makeChain('bm', branchMergeEvents.map(e => e.事件ID), '分支合流')],
    branchMergeEvents,
    calendar,
    {pxPerYear: 140},
  );
  const lane = layout.lanes[0];
  const itemOf = id => lane.items.find(it => it.event.事件ID === id);

  assert.equal(itemOf('S0').track, 0);
  assert.equal(itemOf('S1_MAIN').track, 0, '默认主干应留在 track 0');
  assert.ok(itemOf('S1_FORK').track >= 1, '同父第 2 后继应下沉到分支行');
  assert.ok(itemOf('S1_ALT_BRANCH').track >= 1, '显式非默认分支ID应下沉到分支行');
  assert.notEqual(itemOf('S1_FORK').track, itemOf('S1_ALT_BRANCH').track, '同源分叉的两条支线不应挤在同一行');
  assert.equal(itemOf('S2_MERGE').track, 0, '合流节点应回流至主干轨 track 0');
  assert.equal(itemOf('S3_END').track, 0, '合流后继应延续主干轨 track 0');

  // 边类型与几何起终点精确落在卡片左右中点
  const edgeOf = (fromId, toId) => lane.edges.find(e => e.fromId === fromId && e.toId === toId);
  const eMain = edgeOf('S0', 'S1_MAIN');
  const eBranch = edgeOf('S0', 'S1_ALT_BRANCH');
  const eMerge = edgeOf('S1_ALT_BRANCH', 'S2_MERGE');
  assert.equal(eMain?.kind, 'main');
  assert.equal(eBranch?.kind, 'branch');
  assert.equal(eBranch?.branchLabel, '未通过');
  assert.equal(eMerge?.kind, 'merge');
  assert.ok(eBranch.d.includes(' C '), '跨行分叉边须使用三次贝塞尔曲线 C');
  assert.ok(eMerge.d.includes(' C '), '跨行合流边须使用三次贝塞尔曲线 C');
  assert.equal(edgeOf('S1_MAIN', 'S3_END'), undefined, '冗余传递 main 跳线 S1_MAIN -> S3_END 应自动规约');

  for (const edge of lane.edges) {
    const fromItem = itemOf(edge.fromId);
    const toItem = itemOf(edge.toId);
    assert.equal(edge.start.x, fromItem.x + fromItem.cardWidth, `${edge.id} 起点须落在源卡片右缘`);
    assert.equal(edge.start.y, fromItem.top + fromItem.cardHeight / 2, `${edge.id} 起点须落在源卡片垂直中点`);
    assert.equal(edge.end.x, toItem.x, `${edge.id} 终点须落在目标卡片左缘`);
    assert.equal(edge.end.y, toItem.top + toItem.cardHeight / 2, `${edge.id} 终点须落在目标卡片垂直中点`);
    assert.ok(toItem.x >= fromItem.x + fromItem.cardWidth + 14, `${edge.id} 目标卡片须位于源卡片右侧且保持间距`);
  }

  // 3. none: 互斥 if 线换行（即使时间先后不重叠也不得排入同一行）
  const exclEvents = [
    makeEvent('IF_A', {start: 200, end: 201, earliest: '潮历000年07月20日', latest: '潮历000年07月20日', chains: ['if']}),
    makeEvent('IF_B', {
      start: 205, end: 206, earliest: '潮历000年07月25日', latest: '潮历000年07月25日',
      chains: ['if'], gate: {none: [{事件确认: {事件ID: 'IF_A'}}]},
    }),
  ];
  const ifLayout = computeTimelineLayout([makeChain('if', ['IF_A', 'IF_B'])], exclEvents, calendar, {pxPerYear: 140});
  const ifItems = ifLayout.lanes[0].items;
  assert.equal(ifItems.find(it => it.event.事件ID === 'IF_A').track, 0);
  assert.ok(ifItems.find(it => it.event.事件ID === 'IF_B').track >= 1, 'none: 互斥 if 线事件必须落到独立分支行');

  // 4. 遇环安全回退，不死循环且无横向碰撞
  const cyclicEvents = [
    makeEvent('CYC_1', {start: 300, end: 301, chains: ['cyc'], gate: {事件确认: {事件ID: 'CYC_2'}}}),
    makeEvent('CYC_2', {start: 301, end: 302, chains: ['cyc'], gate: {事件确认: {事件ID: 'CYC_1'}}}),
  ];
  const cycLayout = computeTimelineLayout([makeChain('cyc', ['CYC_1', 'CYC_2'])], cyclicEvents, calendar, {pxPerYear: 140});
  assert.equal(cycLayout.lanes[0].items.length, 2);
  assert.ok(cycLayout.lanes[0].items[0].x + cycLayout.lanes[0].items[0].cardWidth < cycLayout.lanes[0].items[1].x);
});

test('A2-8 百万年超长跨度弹性压缩、纪元前刻度零重叠与画布/刻度上限保护', () => {
  const calendar = {年天数: 365, 前缀: '太古', 年位数: 6};
  const events = [
    makeEvent('E_ANCIENT', {start: -500_000 * 365, end: -499_999 * 365, earliest: '太古前500000年', latest: '太古前499999年', chains: ['epic']}),
    makeEvent('E_ANCIENT_2', {start: -500_000 * 365 + 1, end: -500_000 * 365 + 2, earliest: '太古前500000年', latest: '太古前500000年', chains: ['epic'], gate: {事件确认: {事件ID: 'E_ANCIENT'}}}),
    makeEvent('E_FUTURE', {start: 500_000 * 365, end: 500_001 * 365, earliest: '太古500000年', latest: '太古500001年', chains: ['epic'], gate: {事件确认: {事件ID: 'E_ANCIENT_2'}}}),
  ];
  const chains = [makeChain('epic', ['E_ANCIENT', 'E_ANCIENT_2', 'E_FUTURE'], '百万年跨度')];

  for (const zoom of [computeAutoPxPerYear(events, calendar, 1280), 40, 140, 480]) {
    const layout = computeTimelineLayout(chains, events, calendar, {pxPerYear: zoom});
    assert.ok(layout.totalWidth <= TIMELINE_MAX_CANVAS_WIDTH, `画布宽度超限：${layout.totalWidth}`);
    assert.ok(layout.ticks.length <= TIMELINE_MAX_TICKS, `刻度数超限：${layout.ticks.length}`);
    assert.ok(layout.ticks.length >= 2, `刻度数过少：${layout.ticks.length}`);
    assert.equal(layout.ticks.some(t => t.label.includes('前0000')), false, '严禁出现前0000年');
    for (let i = 1; i < layout.ticks.length; i++) {
      const gap = layout.ticks[i].x - layout.ticks[i - 1].x;
      assert.ok(gap >= 84 - 1e-6, `百万年弹性刻度间距过窄：${gap.toFixed(1)}px`);
    }
    const lane = layout.lanes[0];
    assert.equal(lane.trackCount, 1, '跨百万年顺序因果链也应保持同行');
    assert.ok(lane.items[0].x + lane.items[0].cardWidth < lane.items[1].x);
    assert.ok(lane.items[1].x + lane.items[1].cardWidth < lane.items[2].x);
    // 百万年空白跨度已被平滑压缩，绝不拉出数万像素空白
    assert.ok(lane.items[2].x - lane.items[1].x < 2_000, `百万年空白跨度应被弹性压缩，实际 ${lane.items[2].x - lane.items[1].x}px`);
  }
});

test('A2-9 二维无级缩放（2%～150%）、四档视觉密度（overview/compact/normal/detail）、0.3 vs 1.0 尺寸收窄与全倍率零重叠/边贴合', () => {
  assert.equal(TIMELINE_MIN_SCALE, 0.02);
  assert.equal(TIMELINE_OVERVIEW_SCALE_THRESHOLD, 0.3);
  assert.equal(TIMELINE_MAX_SCALE, 1.5);
  assert.equal(TIMELINE_DEFAULT_SCALE, 1.0);
  assert.equal(TIMELINE_COMPACT_SCALE_THRESHOLD, 0.65);
  assert.equal(TIMELINE_DETAIL_SCALE_THRESHOLD, 1.25);

  // ① resolveTimelineDensity 四档边界精确判定
  for (const s of [0.02, 0.05, 0.15, 0.299]) {
    assert.equal(resolveTimelineDensity(s), 'overview', `scale=${s} 应为 overview`);
  }
  for (const s of [0.3, 0.45, 0.64, 0.649]) {
    assert.equal(resolveTimelineDensity(s), 'compact', `scale=${s} 应为 compact`);
  }
  for (const s of [0.65, 0.85, 1.0, 1.249]) {
    assert.equal(resolveTimelineDensity(s), 'normal', `scale=${s} 应为 normal`);
  }
  for (const s of [1.25, 1.4, 1.5]) {
    assert.equal(resolveTimelineDensity(s), 'detail', `scale=${s} 应为 detail`);
  }

  const calendar = {年天数: 365, 前缀: '中平', 年位数: 3};
  // 构造 12 事件多分支+合流链，覆盖顺序主干、支线与合流
  const events = [
    makeEvent('M1', {start: 100, end: 101, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], defaultBranch: '主线'}),
    makeEvent('M2', {start: 102, end: 103, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M1'}}}),
    makeEvent('M3', {start: 104, end: 105, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M2'}}}),
    makeEvent('B3_ALT', {start: 104, end: 105, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M2', 分支ID: '奇袭'}}}),
    makeEvent('M4', {start: 106, end: 107, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {any: [{事件确认: {事件ID: 'M3'}}, {事件确认: {事件ID: 'B3_ALT'}}]}}),
    makeEvent('M5', {start: 110, end: 111, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M4'}}}),
    makeEvent('M6', {start: 115, end: 116, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M5'}}}),
    makeEvent('B6_FORK', {start: 115, end: 116, earliest: '中平000年04月', latest: '中平000年04月', chains: ['epic'], gate: {事件确认: {事件ID: 'M5'}}}),
    makeEvent('M7', {start: 120, end: 121, earliest: '中平000年05月', latest: '中平000年05月', chains: ['epic'], gate: {事件确认: {事件ID: 'M6'}}}),
    makeEvent('M8', {start: 130, end: 131, earliest: '中平000年05月', latest: '中平000年05月', chains: ['epic'], gate: {事件确认: {事件ID: 'M7'}}}),
    makeEvent('M9', {start: 145, end: 146, earliest: '中平000年05月', latest: '中平000年05月', chains: ['epic'], gate: {事件确认: {事件ID: 'M8'}}}),
    makeEvent('M10', {start: 160, end: 161, earliest: '中平000年06月', latest: '中平000年06月', chains: ['epic'], gate: {事件确认: {事件ID: 'M9'}}}),
  ];
  const chains = [makeChain('epic', events.map(e => e.事件ID), '十二连环主干')];

  const l002 = computeTimelineLayout(chains, events, calendar, {zoomScale: 0.02});
  const l015 = computeTimelineLayout(chains, events, calendar, {zoomScale: 0.15});
  const l030 = computeTimelineLayout(chains, events, calendar, {zoomScale: 0.3});
  const l064 = computeTimelineLayout(chains, events, calendar, {zoomScale: 0.64});
  const l065 = computeTimelineLayout(chains, events, calendar, {zoomScale: 0.65});
  const l100 = computeTimelineLayout(chains, events, calendar, {zoomScale: 1.0});
  const l140 = computeTimelineLayout(chains, events, calendar, {zoomScale: 1.4});
  const l150 = computeTimelineLayout(chains, events, calendar, {zoomScale: 1.5});

  // 四档视觉密度判定与边界值校验
  assert.equal(l002.density, 'overview');
  assert.equal(l015.density, 'overview');
  assert.equal(l030.density, 'compact');
  assert.equal(l064.density, 'compact');
  assert.equal(l065.density, 'normal');
  assert.equal(l100.density, 'normal');
  assert.equal(l140.density, 'detail');
  assert.equal(l150.density, 'detail');

  // 尺寸平滑单调递增且落在规格区间
  assert.equal(l002.lanes[0].items[0].cardWidth, 6);
  assert.equal(l002.lanes[0].items[0].cardHeight, 10);
  assert.equal(l002.labelWidth, 124);
  assert.ok(l015.lanes[0].items[0].cardWidth > 6 && l015.lanes[0].items[0].cardWidth < 76);
  assert.ok(l015.lanes[0].items[0].cardHeight > 10 && l015.lanes[0].items[0].cardHeight < 22);
  assert.equal(l030.lanes[0].items[0].cardWidth, 84);
  assert.equal(l030.lanes[0].items[0].cardHeight, 30);
  assert.equal(l064.lanes[0].items[0].cardWidth, 136);
  assert.equal(l064.lanes[0].items[0].cardHeight, 44);
  assert.equal(l065.lanes[0].items[0].cardWidth, 144);
  assert.equal(l065.lanes[0].items[0].cardHeight, 60);
  assert.equal(l100.lanes[0].items[0].cardWidth, 192);
  assert.equal(l100.lanes[0].items[0].cardHeight, 76);
  assert.equal(l150.lanes[0].items[0].cardWidth, 264);
  assert.equal(l150.lanes[0].items[0].cardHeight, 94);
  assert.ok(l030.labelWidth >= 156 && l030.labelWidth <= 176);

  // ② 0.3 vs 1.0 有效内容宽与泳道总高均缩小至 100% 的 55% 以下；0.02 全景更进一步大幅压缩
  const contentWidth030 = l030.totalWidth - l030.contentOriginX;
  const contentWidth100 = l100.totalWidth - l100.contentOriginX;
  const widthRatio = contentWidth030 / contentWidth100;
  const heightRatio = l030.totalHeight / l100.totalHeight;
  assert.ok(
    widthRatio < 0.55,
    `30% 有效内容宽须 < 55%（100% 下尺寸），实际 ${(widthRatio * 100).toFixed(1)}% (${contentWidth030}/${contentWidth100})`,
  );
  assert.ok(
    heightRatio < 0.55,
    `30% 泳道总高须 < 55%（100% 下尺寸），实际 ${(heightRatio * 100).toFixed(1)}% (${l030.totalHeight}/${l100.totalHeight})`,
  );
  assert.ok(l002.totalHeight < l030.totalHeight, 'overview 泳道总高须明显小于 compact');

  // ③ 全倍率（含 overview/compact/normal/detail）零卡片重叠、SVG 连线精准贴合卡片边缘
  for (const scale of [0.02, 0.05, 0.15, 0.28, 0.3, 0.4, 0.55, 0.64, 0.65, 0.85, 1.0, 1.25, 1.4, 1.5]) {
    const layout = computeTimelineLayout(chains, events, calendar, {zoomScale: scale});
    assert.equal(layout.zoomScale, scale);
    assert.ok(layout.contentOriginX > layout.labelWidth);
    assert.equal(layout.totalHeight, layout.lanes.reduce((sum, ln) => sum + ln.height, 0));

    const lane = layout.lanes[0];
    assert.equal(lane.items.length, events.length);
    for (let i = 0; i < lane.items.length; i++) {
      for (let j = i + 1; j < lane.items.length; j++) {
        const a = lane.items[i];
        const b = lane.items[j];
        assert.equal(
          rectsOverlap(
            {x: a.x, y: a.top, width: a.cardWidth, height: a.cardHeight},
            {x: b.x, y: b.top, width: b.cardWidth, height: b.cardHeight},
          ),
          false,
          `倍率 ${scale} 下 ${a.event.事件ID} 与 ${b.event.事件ID} 发生卡片重叠`,
        );
      }
    }

    const byId = new Map(lane.items.map(it => [it.event.事件ID, it]));
    assert.ok(lane.edges.length >= 10, `倍率 ${scale} 下应保留完整连线`);
    for (const edge of lane.edges) {
      const fromItem = byId.get(edge.fromId);
      const toItem = byId.get(edge.toId);
      assert.equal(edge.start.x, fromItem.x + fromItem.cardWidth, `倍率 ${scale} ${edge.id} 起点 X 贴合源卡片右缘`);
      assert.equal(edge.start.y, fromItem.top + fromItem.cardHeight / 2, `倍率 ${scale} ${edge.id} 起点 Y 贴合源卡片中点`);
      assert.equal(edge.end.x, toItem.x, `倍率 ${scale} ${edge.id} 终点 X 贴合目标卡片左缘`);
      assert.equal(edge.end.y, toItem.top + toItem.cardHeight / 2, `倍率 ${scale} ${edge.id} 终点 Y 贴合目标卡片中点`);
      assert.ok(toItem.x > fromItem.x + fromItem.cardWidth, `倍率 ${scale} ${edge.id} 箭头必须由左向右`);
    }
  }
});

test('A2-10 computeAnchoredScrollAfterZoom 定点滚动锚点数学不变性与非负夹紧', () => {
  // 1. 中段缩放（100% -> 45%）：光标指向的逻辑内容比例严格保持不变
  const zoomOutInput = {
    prevScrollLeft: 1200,
    prevScrollTop: 480,
    anchorX: 520,
    anchorY: 260,
    prevOriginX: 248,
    nextOriginX: 186,
    prevContentWidth: 4000,
    nextContentWidth: 2100,
    prevContentHeight: 1800,
    nextContentHeight: 820,
    axisHeight: 34,
    viewportWidth: 960,
    viewportHeight: 600,
  };
  const outRes = computeAnchoredScrollAfterZoom(zoomOutInput);
  const prevRatioX = (zoomOutInput.prevScrollLeft + zoomOutInput.anchorX - zoomOutInput.prevOriginX) / zoomOutInput.prevContentWidth;
  const nextRatioX = (outRes.scrollLeft + zoomOutInput.anchorX - zoomOutInput.nextOriginX) / zoomOutInput.nextContentWidth;
  const prevRatioY = (zoomOutInput.prevScrollTop + zoomOutInput.anchorY - 34) / zoomOutInput.prevContentHeight;
  const nextRatioY = (outRes.scrollTop + zoomOutInput.anchorY - 34) / zoomOutInput.nextContentHeight;
  assert.ok(Math.abs(nextRatioX - prevRatioX) < 1e-6, `水平逻辑内容比例应保持不变：${prevRatioX} vs ${nextRatioX}`);
  assert.ok(Math.abs(nextRatioY - prevRatioY) < 1e-6, `垂直逻辑内容比例应保持不变：${prevRatioY} vs ${nextRatioY}`);

  // 2. 放大（45% -> 140%）：同样严格保持逻辑比例不变
  const zoomInInput = {
    prevScrollLeft: outRes.scrollLeft,
    prevScrollTop: outRes.scrollTop,
    anchorX: 520,
    anchorY: 260,
    prevOriginX: 186,
    nextOriginX: 268,
    prevContentWidth: 2100,
    nextContentWidth: 5600,
    prevContentHeight: 820,
    nextContentHeight: 2400,
    axisHeight: 34,
    viewportWidth: 960,
    viewportHeight: 600,
  };
  const inRes = computeAnchoredScrollAfterZoom(zoomInInput);
  const inRatioX = (inRes.scrollLeft + zoomInInput.anchorX - zoomInInput.nextOriginX) / zoomInInput.nextContentWidth;
  const inRatioY = (inRes.scrollTop + zoomInInput.anchorY - 34) / zoomInInput.nextContentHeight;
  assert.ok(Math.abs(inRatioX - nextRatioX) < 1e-6);
  assert.ok(Math.abs(inRatioY - nextRatioY) < 1e-6);

  // 3. 左上角靠近原点时缩小时正确夹紧 >= 0，不出现负滚动值
  const clampZero = computeAnchoredScrollAfterZoom({
    prevScrollLeft: 40,
    prevScrollTop: 10,
    anchorX: 400,
    anchorY: 300,
    prevOriginX: 248,
    nextOriginX: 186,
    prevContentWidth: 2000,
    nextContentWidth: 900,
    prevContentHeight: 1200,
    nextContentHeight: 500,
    axisHeight: 34,
    viewportWidth: 960,
    viewportHeight: 600,
  });
  assert.equal(clampZero.scrollLeft, 0);
  assert.equal(clampZero.scrollTop, 0);
});

test('A2-11 computeFitZoomScale（兼容导出）与 computeOverviewFitScale 真·全景适配（窄项目保持 1.0，50+/150+ 连环超宽零溢出）', () => {
  // 1. 兼容旧导出 computeFitZoomScale（下限已更新为 TIMELINE_MIN_SCALE = 0.02）
  assert.equal(computeFitZoomScale(420, 1080, 204), 1.0);
  assert.equal(computeFitZoomScale(844, 1080, 204), 1.0);
  assert.equal(computeFitZoomScale(1600, 1080, 204), 0.52);
  assert.equal(computeFitZoomScale(6800, 1080, 204), 0.12);
  assert.equal(computeFitZoomScale(60000, 1080, 204), TIMELINE_MIN_SCALE);
  assert.equal(computeFitZoomScale(0, 1080, 204), 1.0);
  assert.equal(computeFitZoomScale(1600, 0, 204), 1.0);

  const calendar = {年天数: 365, 前缀: '建安', 年位数: 3};

  // 2. 窄项目在 100% 下即可放进视口：直接返回 1.0（不盲目缩小）
  const narrowEvents = [
    makeEvent('N1', {start: 100, end: 101, earliest: '建安000年04月', latest: '建安000年04月', chains: ['small']}),
    makeEvent('N2', {start: 120, end: 121, earliest: '建安000年05月', latest: '建安000年05月', chains: ['small'], gate: {事件确认: {事件ID: 'N1'}}}),
  ];
  const narrowChains = [makeChain('small', ['N1', 'N2'], '小事件串')];
  assert.equal(computeOverviewFitScale(narrowChains, narrowEvents, calendar, 1080), 1.0);

  // 3. 55 事件连环超宽项目：二分求得全景倍率下 layout.totalWidth <= viewportWidth（零横向溢出）
  const events55 = [];
  for (let i = 0; i < 55; i++) {
    events55.push(
      makeEvent(`E55_${i}`, {
        start: 1000 + i * 18,
        end: 1000 + i * 18 + 2,
        earliest: `建安${String(Math.floor((1000 + i * 18) / 365)).padStart(3, '0')}年`,
        latest: `建安${String(Math.floor((1000 + i * 18) / 365)).padStart(3, '0')}年`,
        chains: ['chain55'],
        gate: i > 0 ? {事件确认: {事件ID: `E55_${i - 1}`}} : null,
      }),
    );
  }
  const chains55 = [makeChain('chain55', events55.map(e => e.事件ID), '五十五连环')];
  for (const vpWidth of [820, 1080]) {
    const fitScale = computeOverviewFitScale(chains55, events55, calendar, vpWidth);
    assert.ok(fitScale >= TIMELINE_MIN_SCALE && fitScale < TIMELINE_OVERVIEW_SCALE_THRESHOLD, `55 事件在 ${vpWidth}px 视口下应落入 overview 档，实际 ${fitScale}`);
    const layout = computeTimelineLayout(chains55, events55, calendar, {
      zoomScale: fitScale,
      fitToViewportWidth: vpWidth,
    });
    assert.ok(layout.totalWidth <= vpWidth, `55 事件全景总宽 ${layout.totalWidth} 不得超出视口 ${vpWidth}`);
    assert.equal(layout.density, 'overview');
    // 零重叠 + 边精准贴合
    const lane = layout.lanes[0];
    for (let i = 1; i < lane.items.length; i++) {
      assert.ok(lane.items[i - 1].x + lane.items[i - 1].cardWidth < lane.items[i].x, '55 事件全景卡片零重叠');
    }
    const byId = new Map(lane.items.map(it => [it.event.事件ID, it]));
    for (const edge of lane.edges) {
      assert.equal(edge.start.x, byId.get(edge.fromId).x + byId.get(edge.fromId).cardWidth);
      assert.equal(edge.end.x, byId.get(edge.toId).x);
    }
  }

  // 4. 160 事件超巨型多泳道连环（模拟三国演义量级及单链极端超宽）：fitToViewportWidth 兜底保证 totalWidth <= viewportWidth 且卡片 >= 3px、零重叠、边贴合
  const events160 = [];
  const chains160 = [];
  for (let laneIdx = 0; laneIdx < 16; laneIdx++) {
    const ids = [];
    for (let j = 0; j < 10; j++) {
      const id = `S_${laneIdx}_${j}`;
      ids.push(id);
      const day = 184 * 365 + laneIdx * 180 + j * 25;
      events160.push(
        makeEvent(id, {
          start: day,
          end: day + 3,
          earliest: `中平${String(Math.floor(day / 365)).padStart(3, '0')}年`,
          latest: `中平${String(Math.floor(day / 365)).padStart(3, '0')}年`,
          chains: [`lane_${laneIdx}`],
          gate: j > 0 ? {事件确认: {事件ID: `S_${laneIdx}_${j - 1}`}} : null,
        }),
      );
    }
    chains160.push(makeChain(`lane_${laneIdx}`, ids, `泳道 ${laneIdx + 1}`));
  }
  const vpDesktop = 820;
  const fit160 = computeOverviewFitScale(chains160, events160, calendar, vpDesktop);
  const layout160 = computeTimelineLayout(chains160, events160, calendar, {
    zoomScale: fit160,
    fitToViewportWidth: vpDesktop,
  });
  assert.ok(layout160.totalWidth <= vpDesktop, `160 事件 16 泳道全景总宽 ${layout160.totalWidth} 不得超出 ${vpDesktop}`);
  assert.equal(layout160.lanes.length, 16);
  assert.ok(layout160.totalHeight <= 600, `16 条单轨泳道全景总高应紧凑收览，实际 ${layout160.totalHeight}`);
  for (const lane of layout160.lanes) {
    const byId = new Map(lane.items.map(it => [it.event.事件ID, it]));
    for (let i = 0; i < lane.items.length; i++) {
      assert.ok(lane.items[i].cardWidth >= 3, `全景卡片宽须 >= 3px，实际 ${lane.items[i].cardWidth}`);
      for (let j = i + 1; j < lane.items.length; j++) {
        assert.equal(
          rectsOverlap(
            {x: lane.items[i].x, y: lane.items[i].top, width: lane.items[i].cardWidth, height: lane.items[i].cardHeight},
            {x: lane.items[j].x, y: lane.items[j].top, width: lane.items[j].cardWidth, height: lane.items[j].cardHeight},
          ),
          false,
          `泳道 ${lane.id} 不得出现卡片重叠`,
        );
      }
    }
    for (const edge of lane.edges) {
      const f = byId.get(edge.fromId);
      const t = byId.get(edge.toId);
      assert.equal(edge.start.x, f.x + f.cardWidth);
      assert.equal(edge.end.x, t.x);
      assert.ok(t.x > f.x + f.cardWidth);
    }
  }

  // 单链 150 严格串行超宽极端兜底
  const serial150 = [];
  for (let i = 0; i < 150; i++) {
    serial150.push(
      makeEvent(`SER_${i}`, {
        start: 5000 + i * 5,
        end: 5000 + i * 5 + 1,
        chains: ['serial'],
        gate: i > 0 ? {事件确认: {事件ID: `SER_${i - 1}`}} : null,
      }),
    );
  }
  const serialChains = [makeChain('serial', serial150.map(e => e.事件ID), '百五串行')];
  const serialFit = computeOverviewFitScale(serialChains, serial150, calendar, 820);
  const serialLayout = computeTimelineLayout(serialChains, serial150, calendar, {
    zoomScale: serialFit,
    fitToViewportWidth: 820,
  });
  assert.ok(serialLayout.totalWidth <= 820, `150 严格串行兜底压缩后总宽 ${serialLayout.totalWidth} 须 <= 820`);
  const sLane = serialLayout.lanes[0];
  for (let i = 0; i < sLane.items.length; i++) {
    assert.ok(sLane.items[i].cardWidth >= 3);
    if (i > 0) {
      assert.ok(sLane.items[i - 1].x + sLane.items[i - 1].cardWidth < sLane.items[i].x);
    }
  }
});

test('A2-12 对数滑块双向映射（zoomScaleToSliderValue / sliderValueToZoomScale）严格单调与高精度往返', () => {
  assert.equal(TIMELINE_SLIDER_MAX, 1000);

  for (const minScale of [0.02, 0.045, 0.12, 0.3]) {
    // 端点精确映射
    assert.equal(zoomScaleToSliderValue(minScale, minScale, TIMELINE_MAX_SCALE), 0);
    assert.equal(zoomScaleToSliderValue(TIMELINE_MAX_SCALE, minScale, TIMELINE_MAX_SCALE), TIMELINE_SLIDER_MAX);
    assert.equal(sliderValueToZoomScale(0, minScale, TIMELINE_MAX_SCALE), minScale);
    assert.equal(sliderValueToZoomScale(TIMELINE_SLIDER_MAX, minScale, TIMELINE_MAX_SCALE), TIMELINE_MAX_SCALE);

    // 全区间 [0, 1000] 严格单调递增 + 滑块->倍率->滑块 零误差往返
    let prevScale = -Infinity;
    for (let v = 0; v <= TIMELINE_SLIDER_MAX; v++) {
      const s = sliderValueToZoomScale(v, minScale, TIMELINE_MAX_SCALE);
      assert.ok(s > prevScale, `slider=${v} 在 min=${minScale} 下必须严格单调递增`);
      prevScale = s;
      const backV = zoomScaleToSliderValue(s, minScale, TIMELINE_MAX_SCALE);
      assert.equal(backV, v, `slider=${v} -> scale=${s} -> slider=${backV} 往返必须精确一致`);
    }

    // 任意倍率在归一化对数坐标下往返误差 < 1e-3
    const logSpan = Math.log(TIMELINE_MAX_SCALE / minScale);
    for (const ratio of [0, 0.05, 0.12, 0.25, 0.37, 0.5, 0.68, 0.85, 0.96, 1]) {
      const sampleScale = minScale * Math.pow(TIMELINE_MAX_SCALE / minScale, ratio);
      const sv = zoomScaleToSliderValue(sampleScale, minScale, TIMELINE_MAX_SCALE);
      const restored = sliderValueToZoomScale(sv, minScale, TIMELINE_MAX_SCALE);
      const normLogErr = Math.abs(Math.log(restored / sampleScale)) / logSpan;
      assert.ok(normLogErr < 1e-3, `min=${minScale} scale=${sampleScale} 对数往返误差 ${normLogErr} >= 1e-3`);
    }
  }

  // 退化区间安全保护（minScale >= maxScale）
  assert.equal(zoomScaleToSliderValue(1.0, 1.5, 1.5), 0);
  assert.equal(sliderValueToZoomScale(500, 1.5, 1.5), 1.5);
  assert.equal(sliderValueToZoomScale(500, 2.0, 1.5), 2.0);
});

test('A2-13 resolveToolbarZoomAnchor 选中事件优先聚焦（可视区内原地锚定、可视区外居中拉回、未选中/折叠/未定位回退视口中心）', () => {
  const calendar = {年天数: 365, 前缀: '中平', 年位数: 3};
  const events = [
    makeEvent('F1', {start: 100, end: 101, chains: ['c1']}),
    makeEvent('F2', {start: 200, end: 201, chains: ['c1'], gate: {事件确认: {事件ID: 'F1'}}}),
    makeEvent('F3', {start: 300, end: 301, chains: ['c1'], gate: {事件确认: {事件ID: 'F2'}}}),
    makeEvent('F4', {start: 400, end: 401, chains: ['c1'], gate: {事件确认: {事件ID: 'F3'}}}),
    makeEvent('F5', {start: 500, end: 501, chains: ['c1'], gate: {事件确认: {事件ID: 'F4'}}}),
    makeEvent('C2_E1', {start: 150, end: 151, chains: ['c2']}),
    makeEvent('UNTIMED_1', {start: null, end: null, chains: ['c1']}),
  ];
  const chains = [
    makeChain('c1', ['F1', 'F2', 'F3', 'F4', 'F5', 'UNTIMED_1'], '展开泳道'),
    makeChain('c2', ['C2_E1'], '折叠泳道'),
  ];

  const layout = computeTimelineLayout(chains, events, calendar, {
    zoomScale: 1.0,
    collapsedIds: new Set(['c2']),
  });
  const nextLayout = computeTimelineLayout(chains, events, calendar, {
    zoomScale: 1.4,
    collapsedIds: new Set(['c2']),
  });

  const vpW = 900;
  const vpH = 500;
  const axisH = 34;

  // 1. 选中事件在展开泳道且当前可视：锚点精确落在该事件相对视口中心
  const centerF2 = findTimelineEventCenter(layout, 'F2', axisH);
  assert.ok(centerF2);
  const inViewScrollLeft = Math.max(0, centerF2.x - 420);
  const inViewAnchor = resolveToolbarZoomAnchor({
    layout,
    selectedEventId: 'F2',
    scrollLeft: inViewScrollLeft,
    scrollTop: 0,
    viewportWidth: vpW,
    viewportHeight: vpH,
    axisHeight: axisH,
  });
  assert.equal(inViewAnchor.source, 'selected-in-view');
  assert.equal(inViewAnchor.eventId, 'F2');
  assert.ok(Math.abs(inViewAnchor.anchorX - (centerF2.x - inViewScrollLeft)) < 1e-6);
  assert.ok(Math.abs(inViewAnchor.anchorY - centerF2.y) < 1e-6);

  // 喂入 computeAnchoredScrollAfterZoom 验证逻辑比例严格守恒
  const zoomedInView = computeAnchoredScrollAfterZoom({
    prevScrollLeft: inViewAnchor.prevScrollLeft,
    prevScrollTop: inViewAnchor.prevScrollTop,
    anchorX: inViewAnchor.anchorX,
    anchorY: inViewAnchor.anchorY,
    prevOriginX: layout.contentOriginX,
    nextOriginX: nextLayout.contentOriginX,
    prevContentWidth: layout.totalWidth - layout.contentOriginX,
    nextContentWidth: nextLayout.totalWidth - nextLayout.contentOriginX,
    prevContentHeight: layout.totalHeight,
    nextContentHeight: nextLayout.totalHeight,
    axisHeight: axisH,
    viewportWidth: vpW,
    viewportHeight: vpH,
  });
  const prevRatio = (centerF2.x - layout.contentOriginX) / (layout.totalWidth - layout.contentOriginX);
  const nextRatio = (zoomedInView.scrollLeft + inViewAnchor.anchorX - nextLayout.contentOriginX) / (nextLayout.totalWidth - nextLayout.contentOriginX);
  assert.ok(Math.abs(nextRatio - prevRatio) < 1e-6);

  // 2. 选中事件在展开泳道但当前滚出可视区右侧：返回居中拉回参数，等效基准对齐该事件逻辑中心
  const centerF5 = findTimelineEventCenter(layout, 'F5', axisH);
  assert.ok(centerF5 && centerF5.x > vpW);
  const offViewAnchor = resolveToolbarZoomAnchor({
    layout,
    selectedEventId: 'F5',
    scrollLeft: 0,
    scrollTop: 0,
    viewportWidth: vpW,
    viewportHeight: vpH,
    axisHeight: axisH,
  });
  assert.equal(offViewAnchor.source, 'selected-off-view');
  assert.equal(offViewAnchor.eventId, 'F5');
  assert.ok(Math.abs((offViewAnchor.prevScrollLeft + offViewAnchor.anchorX) - centerF5.x) < 1e-6);
  assert.ok(Math.abs((offViewAnchor.prevScrollTop + offViewAnchor.anchorY) - centerF5.y) < 1e-6);
  assert.ok(offViewAnchor.anchorX > layout.labelWidth && offViewAnchor.anchorX < vpW);

  // 3. 无选中事件 / 选中事件在折叠泳道 / 选中事件在未定位托盘：一律回退视口中心 (vpW/2, vpH/2)
  for (const selectedId of [null, 'C2_E1', 'UNTIMED_1']) {
    const fb = resolveToolbarZoomAnchor({
      layout,
      selectedEventId: selectedId,
      scrollLeft: 120,
      scrollTop: 40,
      viewportWidth: vpW,
      viewportHeight: vpH,
      axisHeight: axisH,
    });
    assert.equal(fb.source, 'viewport-center');
    assert.equal(fb.eventId, null);
    assert.equal(fb.anchorX, vpW / 2);
    assert.equal(fb.anchorY, vpH / 2);
    assert.equal(fb.prevScrollLeft, 120);
    assert.equal(fb.prevScrollTop, 40);
  }
});
