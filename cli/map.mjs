import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {timelineEnd} from '../core/what-if.mjs';
import {
  buildSpatialGraph,
  formatDistance,
  querySpatialDistance,
  renderLocationSlice,
  validateSafeSvg,
} from '../core/spatial.mjs';
import {
  BASEMAP_CANVAS_MAX_PX,
  BASEMAP_CANVAS_MIN_PX,
  computeLayerBasemapCanvas,
} from '../core/spatial-basemap.mjs';

const usage = `用法：ygg map tree <世界书目录> [--json]
      ygg map distance <世界书目录> <起点地点ID> <终点地点ID> [--rate <行程名>] [--json]
      ygg map slice <世界书目录> <焦点地点ID> [--worldline <世界线ID>] [--time <纪年>] [--plan <方案ID>]
        [--state <本局JSON>] [--present <角色组ID>]... [--max-nearby <正整数>] [--json]
      ygg map canvas <世界书目录> [父地点ID] [--width <正整数>] [--height <正整数>] [--padding <非负数>] [--json]
      ygg map validate-svg <SVG文件路径> [--json]
      ygg map [--help | -h]
`;

function fail(kind, message) {
  throw Object.assign(new Error(message), {rule: `地图.${kind}`});
}

function parse([action, ...args]) {
  const ranges = {
    tree: [1, 1],
    distance: [3, 3],
    slice: [2, 2],
    canvas: [1, 2],
    'validate-svg': [1, 1],
  };
  if (!Object.hasOwn(ranges, action)) fail('参数', `未知子动作：${action ?? '未指定'}`);
  const allowed = action === 'slice'
    ? ['--worldline', '--time', '--plan', '--state', '--present', '--max-nearby']
    : action === 'distance'
      ? ['--rate']
      : action === 'canvas'
        ? ['--width', '--height', '--padding']
        : [];
  const options = {}, positional = [], present = [];
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!key.startsWith('-')) { positional.push(key); continue; }
    if (Object.hasOwn(options, key)) fail('参数', `重复选项：${key}`);
    if (key === '--json') { options[key] = true; continue; }
    if (!allowed.includes(key)) fail('参数', `未知选项：${key}`);
    const value = args[++i];
    if (!value?.trim() || value.startsWith('-')) fail('参数', `${key} 缺少值`);
    if (key === '--present') present.push(value);
    else options[key] = value;
  }
  const [minPos, maxPos] = ranges[action];
  if (positional.length < minPos || positional.length > maxPos || positional.some(arg => !arg.trim())) {
    fail('参数', action === 'validate-svg' ? '请提供待校验的 SVG 文件路径' : '请核对世界书目录与地点参数数量');
  }
  const limit = options['--max-nearby'] ?? '6';
  if (!/^[1-9]\d*$/u.test(limit) || !Number.isSafeInteger(Number(limit))) fail('参数', '--max-nearby 须为正整数');
  if (options['--state'] && (options['--plan'] || options['--worldline'] || options['--time']))
    fail('参数', '--state 不能与开局选项同用');

  let width;
  if (options['--width'] !== undefined) {
    if (!/^[1-9]\d*$/u.test(options['--width'])) fail('参数', `--width 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
    width = Number(options['--width']);
    if (!Number.isSafeInteger(width) || width < BASEMAP_CANVAS_MIN_PX || width > BASEMAP_CANVAS_MAX_PX) {
      fail('参数', `--width 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
    }
  }
  let height;
  if (options['--height'] !== undefined) {
    if (!/^[1-9]\d*$/u.test(options['--height'])) fail('参数', `--height 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
    height = Number(options['--height']);
    if (!Number.isSafeInteger(height) || height < BASEMAP_CANVAS_MIN_PX || height > BASEMAP_CANVAS_MAX_PX) {
      fail('参数', `--height 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
    }
  }
  let paddingRatio;
  if (options['--padding'] !== undefined) {
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(options['--padding'])) fail('参数', '--padding 须为 0 至 1 之间的非负数');
    paddingRatio = Number(options['--padding']);
    if (!Number.isFinite(paddingRatio) || paddingRatio < 0 || paddingRatio > 1) {
      fail('参数', '--padding 须为 0 至 1 之间的非负数');
    }
  }

  const [target, ...ids] = positional;
  return {action, target, ids, present, maxNearby: Number(limit), width, height, paddingRatio, options};
}

async function loadView(options, catalog, decl, {fs, path, cwd}) {
  const {'--state': file, '--time': time, '--plan': plan, '--worldline': worldline} = options;
  if (!file && !time && !plan && !worldline) return undefined;
  try {
    const protocol = createProtocol({catalog, decl});
    if (file) {
      const state = JSON.parse(await fs.readFile(path.resolve(cwd, file), 'utf8'));
      if (state?.开局?.已封卷 !== true) fail('本局', '本局须已封卷');
      return protocol.createReadView(state);
    }
    const opening = catalog.openingPlans.find(row => row.id === plan);
    if (plan && !opening) fail('本局', `方案不存在：${plan}`);
    if (worldline && !catalog.worldlines.some(row => row.id === worldline)) fail('本局', `世界线不存在：${worldline}`);
    const state = protocol.seal({开局时间: time ?? opening?.内容.开局时间 ?? timelineEnd(catalog, decl),
      ...(worldline && {世界线: worldline}), ...(plan && {方案: plan})});
    return protocol.createReadView(state);
  } catch (error) { fail('本局', error.message); }
}

function treeText(graph) {
  const lines = graph.rootBasemap ? [`世界 [底图] ${graph.rootBasemap.文件}`] : [];
  const coord = point => point ? point.map(n => formatDistance(n, graph.spatial)).join(', ') : '未定位';
  const children = new Map();
  for (const item of graph.nodes.values()) {
    if (!children.has(item.parentId)) children.set(item.parentId, []);
    children.get(item.parentId).push(item);
  }
  function visit(item, indent) {
    const edges = [...graph.adjacency.get(item.id).keys()];
    lines.push([`${indent}${item.id}`, item.independent && '[独立空间]', item.basemap && `[底图] ${item.basemap.文件}`,
      `相对 (${coord(item.offset)}) 全局 (${coord(item.globalCoord)})`, edges.length && `通道 → ${edges.join('、')}`].filter(Boolean).join(' '));
    for (const child of children.get(item.id) ?? []) if (!child.independent) visit(child, indent + '  ');
  }
  for (const [space, ids] of graph.spaces) {
    lines.push(`空间分区：${space}`);
    for (const id of ids) {
      const item = graph.nodes.get(id);
      if (!item.parentId || item.independent) visit(item, '');
    }
  }
  return lines.join('\n');
}

function canvasText(canvas) {
  const targetLabel = canvas.targetLocationId ?? '世界根';
  const lines = [
    `目标层：${targetLabel}（${canvas.targetFile}）`,
    `空间分区：${canvas.spaceId} · 推荐底图：${canvas.recommendedBasemapFile}`,
    `物理范围：[${canvas.boundsFormatted.join(', ')}]（宽 ${canvas.scale.physicalWidthText} × 高 ${canvas.scale.physicalHeightText}）`,
    `viewBox：${canvas.viewBox.attr}`,
  ];
  if (canvas.existingBasemap) {
    lines.push(
      `既有底图：${canvas.existingBasemap.file}（${canvas.existingBasemap.valid ? '有效' : `无效：${canvas.existingBasemap.error}`}）`,
    );
  }
  lines.push('子地点像素对照：');
  if (!canvas.nodes.length) {
    lines.push('  （当前层无直接子地点）');
  } else {
    for (const node of canvas.nodes) {
      const posText = node.svgPos ? `(${node.svgPos[0]}, ${node.svgPos[1]})` : '未定位';
      lines.push(`  - ${node.id}${node.name !== node.id ? `（${node.name}）` : ''} -> ${posText}`);
    }
  }
  if (canvas.edges.length) {
    lines.push('同层通道：');
    for (const edge of canvas.edges) {
      const attrs = [edge.terrain, edge.method, edge.physicalDistanceText].filter(Boolean).join(' · ');
      lines.push(`  - ${edge.from} ${edge.bidirectional ? '↔' : '→'} ${edge.to}${attrs ? `（${attrs}）` : ''}`);
    }
  }
  return lines.join('\n');
}

export async function runMap(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr,
  fs = defaultFs, path = defaultPath} = {}) {
  if (args.includes('--help') || args.includes('-h')) { stdout.write(usage); return 0; }
  const json = args.includes('--json');
  function output(result, text) {
    stdout.write((json ? JSON.stringify({...result, 异常: []}, null, 2) : text) + '\n');
    return 0;
  }
  try {
    const {action, target, ids, options, present, maxNearby, width, height, paddingRatio} = parse(args);

    if (action === 'validate-svg') {
      const filePath = path.resolve(cwd, target);
      let content;
      try {
        content = await fs.readFile(filePath, 'utf8');
      } catch (err) {
        fail('读取失败', `无法读取 SVG 文件 ${filePath}：${err.message}`);
      }
      const result = validateSafeSvg(content);
      if (result.ok) {
        return output({文件: filePath, 合法: true, 错误: []}, `通过：${filePath}`);
      }
      for (const message of result.errors) {
        stderr.write(`错误 地图.SVG安全：${message}\n`);
      }
      if (json) {
        stdout.write(
          JSON.stringify(
            {
              文件: filePath,
              合法: false,
              错误: result.errors,
              异常: result.errors.map(message => ({规则: '地图.SVG安全', 说明: message})),
            },
            null,
            2,
          ) + '\n',
        );
      }
      return 1;
    }

    const root = path.resolve(cwd, target);
    const {catalog, decl, issues} = await compileWorldbook(root, {fs, path});
    const errors = issues.filter(item => item.级别 === '错误');
    if (errors.length) fail('读取失败', errors.map(item => `${item.文件}：${item.说明}`).join('；'));
    const graph = buildSpatialGraph(catalog, decl);

    if (action === 'canvas') {
      const parentId = ids[0] ?? null;
      if (parentId && !graph.nodes.has(parentId)) fail('地点', `地点不存在：${parentId}`);
      const canvas = computeLayerBasemapCanvas(graph, {
        catalog,
        parentId,
        width,
        height,
        paddingRatio,
      });
      return output({世界书: root, ...canvas}, canvasText(canvas));
    }

    if (!graph.nodes.size) fail('地点库', '世界书没有可查询的地点');
    for (const id of ids) if (!graph.nodes.has(id)) fail('地点', `地点不存在：${id}`);
    const [from, to] = ids;
    if (action === 'tree') {
      return output({世界书: root, 空间配置: graph.spatial, 根底图: graph.rootBasemap,
        空间分区: Object.fromEntries(graph.spaces), 节点: [...graph.nodes.values()],
        通道边: [...graph.adjacency.values()].flatMap(edges => [...edges.values()])}, treeText(graph));
    }
    if (action === 'distance') {
      const rate = options['--rate'];
      if (rate && !Object.hasOwn(graph.spatial?.行程速率 ?? {}, rate)) fail('行程', `行程未声明：${rate}`);
      const {sameSpace, straight, route, summary} = querySpatialDistance(graph, from, to, {rate});
      const segments = route.segments.map(edge => [`${edge.from} → ${edge.to}`, edge.terrain, edge.method,
        edge.measured ? formatDistance(edge.physicalDistance, graph.spatial) : '距离未知'].filter(Boolean).join(' · '));
      return output({世界书: root, 起点: from, 终点: to, 同空间: sameSpace, 直线: straight, 通道路径: route, 摘要: summary},
        [summary, ...segments].join('\n'));
    }
    const view = await loadView(options, catalog, decl, {fs, path, cwd});
    const presentIds = [...present, ...(view?.presentIDs() ?? [])];
    const {slice, text} = renderLocationSlice(graph, from, {catalog, state: view?.state, presentIds, maxNearby});
    return output({世界书: root, 焦点地点: from, 切片: slice, 文本: text}, text);
  } catch (error) {
    const rule = error.rule ?? '地图.读取失败';
    stderr.write(`${rule === '地图.参数' ? usage : ''}错误 ${rule}：${error.message}\n`);
    if (json) stdout.write(JSON.stringify({异常: [{规则: rule, 说明: error.message}]}) + '\n');
    return 1;
  }
}
