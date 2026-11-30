import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  classifyEdgeVisualKind,
  computeAutoPxPerYear,
  computeEdgeGeometry,
  computeGraphEdges,
  computeLocalGraphLayout,
  computeTickStep,
  computeTimelineLayout,
  formatCalendarYear,
  resolveCalendarConfig,
  TIMELINE_MAX_ZOOM,
  TIMELINE_MIN_ZOOM,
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
    门槛: null,
    叙事条件: null,
    默认分支: null,
    分支: [],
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
});
