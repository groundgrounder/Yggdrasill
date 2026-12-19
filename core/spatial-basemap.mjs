import {formatDistance, parseLengthValue} from './spatial.mjs';
import {codepointCompare, isMap, isText, list, pairs} from './utils.mjs';

const ALLOWED_BASEMAP_EXT_RE = /\.(svg|png|jpe?g|webp)$/iu;
const UNSAFE_BASEMAP_PATH_RE = /^(?:\/|[a-z]:)|[\\\0]|\.\./iu;

export const BASEMAP_CANVAS_MIN_PX = 200;
export const BASEMAP_CANVAS_MAX_PX = 8000;
export const BASEMAP_CALIBRATION_MIN_PX_DIST = 8;

export const BASEMAP_THEME_TOKENS = Object.freeze({
  '--ygg-paper': Object.freeze({light: '#F7F4EE', dark: '#171614', description: '画布纸面底色'}),
  '--ygg-ink': Object.freeze({light: '#22201D', dark: '#EDEAE2', description: '主墨色（山脊、边界与主标注）'}),
  '--ygg-ink-muted': Object.freeze({light: '#6A655D', dark: '#9C968B', description: '次墨色（等高线、辅线与次标注）'}),
  '--ygg-water': Object.freeze({light: '#C8D8E4', dark: '#273847', description: '水系江河湖海色'}),
  '--ygg-land': Object.freeze({light: '#EAE3D2', dark: '#24221E', description: '陆地、台地与建筑底色'}),
  '--ygg-accent': Object.freeze({light: '#A36A2B', dark: '#CFA05E', description: '关隘、要道与重点强调色'}),
  '--ygg-border': Object.freeze({light: '#D8D1C4', dark: '#3A362F', description: '图框边线与细分隔线'}),
});

function cleanZero(value) {
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

function roundMetric(value, digits = 6) {
  const num = Number(value.toFixed(digits));
  return cleanZero(num);
}

function roundDisplay(value) {
  const num = Number(value.toFixed(4));
  return cleanZero(num);
}

export function isSafeBasemapRelFile(file) {
  if (!isText(file)) return false;
  const trimmed = file.trim();
  if (UNSAFE_BASEMAP_PATH_RE.test(trimmed)) return false;
  if (!ALLOWED_BASEMAP_EXT_RE.test(trimmed)) return false;
  const segments = trimmed.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) {
    return false;
  }
  return true;
}

export function parseBasemapMeta(rawBasemap, spatial = null) {
  if (rawBasemap === null || rawBasemap === undefined) return null;
  if (!isMap(rawBasemap)) {
    return {
      file: '',
      rawBounds: null,
      boundsBase: null,
      valid: false,
      error: '底图须为包含 文件 与 范围 的映射',
    };
  }
  const keys = Object.keys(rawBasemap);
  const rawFile = typeof rawBasemap.文件 === 'string' ? rawBasemap.文件.trim() : '';
  const rawBounds = Array.isArray(rawBasemap.范围) ? [...rawBasemap.范围] : null;
  if (keys.length !== 2 || !Object.hasOwn(rawBasemap, '文件') || !Object.hasOwn(rawBasemap, '范围')) {
    return {
      file: rawFile,
      rawBounds,
      boundsBase: null,
      valid: false,
      error: '底图仅允许包含 文件 与 范围 两个字段',
    };
  }
  if (!isSafeBasemapRelFile(rawFile)) {
    return {
      file: rawFile,
      rawBounds,
      boundsBase: null,
      valid: false,
      error: '底图文件须为安全的相对路径，后缀限于 .svg / .png / .jpg / .jpeg / .webp',
    };
  }
  if (!rawBounds || rawBounds.length !== 4) {
    return {
      file: rawFile,
      rawBounds,
      boundsBase: null,
      valid: false,
      error: '底图范围须为长度 4 的数组 [西, 南, 东, 北]',
    };
  }
  const parsed = [];
  for (const item of rawBounds) {
    const res = parseLengthValue(item, spatial);
    if (!res.ok || !Number.isFinite(res.value)) {
      return {
        file: rawFile,
        rawBounds,
        boundsBase: null,
        valid: false,
        error: `底图范围含无法解析的长度值：${String(item)}`,
      };
    }
    parsed.push(cleanZero(res.value));
  }
  const [west, south, east, north] = parsed;
  if (!(west < east && south < north)) {
    return {
      file: rawFile,
      rawBounds,
      boundsBase: null,
      valid: false,
      error: '底图范围须满足 西 < 东 且 南 < 北',
    };
  }
  return {
    file: rawFile,
    rawBounds,
    boundsBase: [west, south, east, north],
    valid: true,
    error: null,
  };
}

export function formatBasemapBounds(boundsBase, spatial = null, preferUnit = null) {
  if (!Array.isArray(boundsBase) || boundsBase.length !== 4 || !boundsBase.every(Number.isFinite)) {
    throw new Error('底图范围须为四个有限数值');
  }
  if (!spatial) {
    return boundsBase.map(v => roundDisplay(v));
  }
  const units = pairs(spatial.单位换算)
    .map(([name, factor]) => [name, Number(factor)])
    .filter(([, factor]) => Number.isFinite(factor) && factor > 0)
    .sort((a, b) => b[1] - a[1]);
  const fallback = [spatial.基准单位, 1];

  let chosen = fallback;
  if (isText(preferUnit)) {
    const trimmed = preferUnit.trim();
    const matched = units.find(([name]) => name === trimmed);
    if (!matched) {
      throw new Error(`未声明的长度单位：${trimmed}`);
    }
    chosen = matched;
  } else {
    const maxMag = Math.max(
      Math.abs(boundsBase[2] - boundsBase[0]),
      Math.abs(boundsBase[3] - boundsBase[1]),
      ...boundsBase.map(v => Math.abs(v)),
    );
    chosen = units.find(([, factor]) => maxMag >= factor) ?? fallback;
  }
  const [unitName, factor] = chosen;
  return boundsBase.map(v => `${roundDisplay(v / factor)}${unitName}`);
}

function defaultLayerSpanBase(spatial) {
  if (!spatial) return 200;
  const factors = Object.values(spatial.单位换算 ?? {})
    .map(Number)
    .filter(v => Number.isFinite(v) && v > 0);
  const maxFactor = factors.length ? Math.max(...factors) : 1;
  return maxFactor * 20;
}

function parseExplicitBounds(rawBounds, spatial) {
  if (!Array.isArray(rawBounds) || rawBounds.length !== 4) {
    throw new Error('bounds 须为长度 4 的数组 [西, 南, 东, 北]');
  }
  const values = rawBounds.map(item => {
    const res = parseLengthValue(item, spatial);
    if (!res.ok || !Number.isFinite(res.value)) {
      throw new Error(`bounds 含非法长度值：${String(item)}`);
    }
    return cleanZero(res.value);
  });
  const [west, south, east, north] = values;
  if (!(west < east && south < north)) {
    throw new Error('bounds 须满足 西 < 东 且 南 < 北');
  }
  return values;
}

export function computeLayerBasemapCanvas(graph, options = {}) {
  if (!graph || !(graph.nodes instanceof Map)) {
    throw new Error('缺少有效的空间图对象');
  }
  const spatial = graph.spatial ?? null;
  const rawParentId = typeof options.parentId === 'string' ? options.parentId.trim() : '';
  const parentId = rawParentId || null;

  let targetNode = null;
  if (parentId !== null) {
    targetNode = graph.nodes.get(parentId) ?? null;
    if (!targetNode) {
      throw new Error(`地点不存在：${parentId}`);
    }
  }

  const rawSpaceId = typeof options.spaceId === 'string' ? options.spaceId.trim() : '';
  const spaceId = rawSpaceId || (targetNode ? targetNode.spaceId : '__world__');
  if (parentId === null && spaceId !== '__world__' && !graph.spaces?.has(spaceId)) {
    throw new Error(`空间分区不存在：${spaceId}`);
  }
  if (parentId === null && spaceId !== '__world__' && graph.nodes.has(spaceId)) {
    targetNode = graph.nodes.get(spaceId);
  }

  const widthRaw = options.width === undefined || options.width === null ? 1000 : Number(options.width);
  if (
    !Number.isInteger(widthRaw) ||
    widthRaw < BASEMAP_CANVAS_MIN_PX ||
    widthRaw > BASEMAP_CANVAS_MAX_PX
  ) {
    throw new Error(`width 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
  }

  let explicitHeight = null;
  if (options.height !== undefined && options.height !== null) {
    const h = Number(options.height);
    if (!Number.isInteger(h) || h < BASEMAP_CANVAS_MIN_PX || h > BASEMAP_CANVAS_MAX_PX) {
      throw new Error(`height 须为 ${BASEMAP_CANVAS_MIN_PX} 至 ${BASEMAP_CANVAS_MAX_PX} 的正整数`);
    }
    explicitHeight = h;
  }

  const paddingRatio =
    options.paddingRatio === undefined || options.paddingRatio === null
      ? 0.15
      : Number(options.paddingRatio);
  if (!Number.isFinite(paddingRatio) || paddingRatio < 0 || paddingRatio > 1) {
    throw new Error('paddingRatio 须为 0 至 1 之间的有限数值');
  }

  // 收集当前层直接子地点
  let layerNodes;
  if (targetNode) {
    const children = [...graph.nodes.values()].filter(
      n => n.parentId === targetNode.id && n.spaceId === spaceId,
    );
    layerNodes =
      children.length > 0 || parentId !== null
        ? children
        : [targetNode];
  } else {
    layerNodes = [...graph.nodes.values()].filter(
      n => n.parentId === null && n.spaceId === spaceId,
    );
  }
  layerNodes.sort((a, b) => codepointCompare(a.id, b.id));

  const catalogEntries = new Map(
    list(options.catalog?.entries?.地点).map(entry => [entry.id, entry]),
  );
  const targetEntry = targetNode ? catalogEntries.get(targetNode.id) ?? null : null;
  const targetFile = targetNode
    ? targetEntry?.文件 ?? `地点/${targetNode.id}.txt`
    : '地点/地点.txt';

  const existingBasemap = parseBasemapMeta(
    targetNode ? targetNode.basemap : graph.rootBasemap,
    spatial,
  );

  // 计算物理范围：[西, 南, 东, 北]
  const positionedCoords = [];
  for (const node of layerNodes) {
    if (!node.positioned || !Array.isArray(node.offset) || node.offset.length < 2) continue;
    const x = targetNode && node.id === targetNode.id ? 0 : node.offset[0];
    const y = targetNode && node.id === targetNode.id ? 0 : node.offset[1];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      positionedCoords.push([x, y]);
    }
  }
  const hasPositionedNodes = positionedCoords.length > 0;

  let boundsBase;
  if (options.bounds !== undefined && options.bounds !== null) {
    boundsBase = parseExplicitBounds(options.bounds, spatial);
  } else if (existingBasemap?.valid && existingBasemap.boundsBase) {
    boundsBase = [...existingBasemap.boundsBase];
  } else if (hasPositionedNodes) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of positionedCoords) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const maxSpan = Math.max(spanX, spanY);
    const defaultSpan = defaultLayerSpanBase(spatial);
    if (maxSpan <= 1e-9) {
      const half = defaultSpan / 2;
      boundsBase = [
        cleanZero(minX - half),
        cleanZero(minY - half),
        cleanZero(maxX + half),
        cleanZero(maxY + half),
      ];
    } else {
      const padX = spanX > 1e-9 ? spanX * paddingRatio : Math.max(maxSpan * 0.5, defaultSpan * 0.5);
      const padY = spanY > 1e-9 ? spanY * paddingRatio : Math.max(maxSpan * 0.5, defaultSpan * 0.5);
      boundsBase = [
        cleanZero(minX - padX),
        cleanZero(minY - padY),
        cleanZero(maxX + padX),
        cleanZero(maxY + padY),
      ];
    }
  } else {
    const half = defaultLayerSpanBase(spatial) / 2;
    boundsBase = [-half, -half, half, half];
  }

  const [west, south, east, north] = boundsBase;
  const physW = east - west;
  const physH = north - south;
  const aspect = physH / physW;
  const viewBoxWidth = widthRaw;
  const viewBoxHeight =
    explicitHeight ??
    Math.min(
      BASEMAP_CANVAS_MAX_PX,
      Math.max(BASEMAP_CANVAS_MIN_PX, Math.round(viewBoxWidth * aspect)),
    );

  const project = (x, y) => [
    roundMetric(((x - west) / physW) * viewBoxWidth, 6),
    roundMetric(((north - y) / physH) * viewBoxHeight, 6),
  ];

  const svgPosById = new Map();
  const nodes = layerNodes.map(node => {
    const entry = catalogEntries.get(node.id);
    const hasPos = Boolean(node.positioned && Array.isArray(node.offset) && node.offset.length >= 2);
    const relX = hasPos ? (targetNode && node.id === targetNode.id ? 0 : node.offset[0]) : null;
    const relY = hasPos ? (targetNode && node.id === targetNode.id ? 0 : node.offset[1]) : null;
    const svgPos = hasPos ? project(relX, relY) : null;
    if (svgPos) svgPosById.set(node.id, svgPos);
    const rawCoord =
      entry?.内容 && Object.hasOwn(entry.内容, '坐标') ? entry.内容.坐标 : null;
    return {
      id: node.id,
      name: node.name,
      type: typeof entry?.内容?.类型 === 'string' ? entry.内容.类型 : '',
      positioned: hasPos,
      offset: hasPos ? [...node.offset] : null,
      rawCoord,
      zLevel: node.globalCoord?.[2] ?? 0,
      svgPos,
    };
  });

  const layerIdSet = new Set(layerNodes.map(n => n.id));
  const edges = [];
  const handled = new Set();
  for (const fromNode of layerNodes) {
    const outMap = graph.adjacency?.get(fromNode.id);
    if (!outMap) continue;
    const toIds = [...outMap.keys()].filter(id => layerIdSet.has(id)).sort(codepointCompare);
    for (const toId of toIds) {
      const forwardKey = `${fromNode.id}->${toId}`;
      if (handled.has(forwardKey)) continue;
      const edge = outMap.get(toId);
      const rev = graph.adjacency?.get(toId)?.get(fromNode.id) ?? null;
      const sameAttrs =
        Boolean(rev) &&
        rev.terrain === edge.terrain &&
        rev.terrainFactor === edge.terrainFactor &&
        rev.method === edge.method;
      let bidirectional = false;
      if (sameAttrs) {
        if (!edge.explicit && rev.explicit) continue;
        bidirectional = true;
        handled.add(`${toId}->${fromNode.id}`);
      }
      handled.add(forwardKey);
      const toNode = graph.nodes.get(toId);
      edges.push({
        from: edge.from,
        to: edge.to,
        fromName: fromNode.name,
        toName: toNode?.name ?? toId,
        fromSvgPos: svgPosById.get(edge.from) ?? null,
        toSvgPos: svgPosById.get(edge.to) ?? null,
        terrain: edge.terrain ?? null,
        terrainFactor: edge.terrainFactor ?? 1,
        method: edge.method ?? null,
        bidirectional,
        measured: Boolean(edge.measured),
        physicalDistanceBase: edge.physicalDistance ?? null,
        physicalDistanceText: edge.measured
          ? formatDistance(edge.physicalDistance, spatial)
          : null,
        effectiveDistanceBase: edge.effectiveDistance ?? null,
        effectiveDistanceText: edge.measured
          ? formatDistance(edge.effectiveDistance, spatial)
          : null,
      });
    }
  }

  return {
    targetLocationId: targetNode?.id ?? null,
    targetFile,
    spaceId,
    hasSpatialConfig: Boolean(graph.hasSpatialConfig),
    hasPositionedNodes,
    existingBasemap,
    recommendedBasemapFile: targetNode ? `${targetNode.id}.svg` : '天下.svg',
    boundsBase,
    boundsFormatted: formatBasemapBounds(boundsBase, spatial),
    viewBox: {
      minX: 0,
      minY: 0,
      width: viewBoxWidth,
      height: viewBoxHeight,
      attr: `0 0 ${viewBoxWidth} ${viewBoxHeight}`,
    },
    scale: {
      pxPerBaseUnitX: roundMetric(viewBoxWidth / physW, 8),
      pxPerBaseUnitY: roundMetric(viewBoxHeight / physH, 8),
      physicalWidthText: formatDistance(physW, spatial),
      physicalHeightText: formatDistance(physH, spatial),
    },
    nodes,
    edges,
    themeTokens: BASEMAP_THEME_TOKENS,
  };
}

export function calibrateBasemapBounds(params) {
  if (!isMap(params)) {
    return {ok: false, error: '校准参数须为对象'};
  }
  const mode = typeof params.mode === 'string' ? params.mode.trim() : '';
  const imageWidth = Number(params.imageWidth);
  const imageHeight = Number(params.imageHeight);
  if (!Number.isFinite(imageWidth) || imageWidth <= 0 || !Number.isFinite(imageHeight) || imageHeight <= 0) {
    return {ok: false, error: '底图宽高须为有限正数'};
  }

  if (mode === 'two_points') {
    const a = params.anchorA;
    const b = params.anchorB;
    if (!isMap(a) || !isMap(b)) {
      return {ok: false, error: '两点校准须提供 anchorA 与 anchorB'};
    }
    const ax = Number(a.px);
    const ay = Number(a.py);
    const awx = Number(a.worldX);
    const awy = Number(a.worldY);
    const bx = Number(b.px);
    const by = Number(b.py);
    const bwx = Number(b.worldX);
    const bwy = Number(b.worldY);
    if (![ax, ay, awx, awy, bx, by, bwx, bwy].every(Number.isFinite)) {
      return {ok: false, error: '锚点像素坐标与物理坐标均须为有限数值'};
    }
    const du = bx - ax;
    const dv = by - ay;
    const pixelDistance = Math.hypot(du, dv);
    if (pixelDistance < BASEMAP_CALIBRATION_MIN_PX_DIST) {
      return {
        ok: false,
        error: `两锚点像素间距过近（当前 ${pixelDistance.toFixed(1)} px，须不少于 ${BASEMAP_CALIBRATION_MIN_PX_DIST} px）`,
      };
    }
    const dxWorld = bwx - awx;
    const dyWorld = bwy - awy;
    const worldDistance = Math.hypot(dxWorld, dyWorld);
    if (!(worldDistance > 0)) {
      return {ok: false, error: '两锚点物理坐标重合，无法校准'};
    }
    // 屏幕坐标 v 向下、物理坐标 y 向北，故正北同向点积为 dxWorld * du - dyWorld * dv
    const orientationDot = dxWorld * du - dyWorld * dv;
    if (!(orientationDot > 0)) {
      return {
        ok: false,
        error: '两锚点东西或南北朝向相反，请核对锚点与物理坐标对应关系',
      };
    }
    const scaleBasePerPx = worldDistance / pixelDistance;
    const midU = (ax + bx) / 2;
    const midV = (ay + by) / 2;
    const midX = (awx + bwx) / 2;
    const midY = (awy + bwy) / 2;

    const west = cleanZero(midX - midU * scaleBasePerPx);
    const east = cleanZero(midX + (imageWidth - midU) * scaleBasePerPx);
    const north = cleanZero(midY + midV * scaleBasePerPx);
    const south = cleanZero(midY - (imageHeight - midV) * scaleBasePerPx);

    const predAX = west + ax * scaleBasePerPx;
    const predAY = north - ay * scaleBasePerPx;
    const predBX = west + bx * scaleBasePerPx;
    const predBY = north - by * scaleBasePerPx;
    const maxErrorBase = cleanZero(
      Math.max(Math.hypot(predAX - awx, predAY - awy), Math.hypot(predBX - bwx, predBY - bwy)),
    );

    return {
      ok: true,
      mode: 'two_points',
      boundsBase: [west, south, east, north],
      scaleBasePerPx,
      maxErrorBase,
      pixelDistance,
      worldDistance,
    };
  }

  if (mode === 'ruler') {
    const a = params.pointA;
    const b = params.pointB;
    if (!isMap(a) || !isMap(b)) {
      return {ok: false, error: '标尺校准须提供 pointA 与 pointB'};
    }
    const ax = Number(a.px);
    const ay = Number(a.py);
    const bx = Number(b.px);
    const by = Number(b.py);
    const knownDistanceBase = Number(params.knownDistanceBase);
    const centerWorldX =
      params.centerWorldX === undefined || params.centerWorldX === null
        ? 0
        : Number(params.centerWorldX);
    const centerWorldY =
      params.centerWorldY === undefined || params.centerWorldY === null
        ? 0
        : Number(params.centerWorldY);
    if (![ax, ay, bx, by, knownDistanceBase, centerWorldX, centerWorldY].every(Number.isFinite)) {
      return {ok: false, error: '标尺端点、已知距离与中心坐标均须为有限数值'};
    }
    const pixelDistance = Math.hypot(bx - ax, by - ay);
    if (pixelDistance < BASEMAP_CALIBRATION_MIN_PX_DIST) {
      return {
        ok: false,
        error: `标尺两像素端点间距过近（当前 ${pixelDistance.toFixed(1)} px，须不少于 ${BASEMAP_CALIBRATION_MIN_PX_DIST} px）`,
      };
    }
    if (!(knownDistanceBase > 0)) {
      return {ok: false, error: '已知物理距离须为正数'};
    }
    const scaleBasePerPx = knownDistanceBase / pixelDistance;
    const halfW = (imageWidth * scaleBasePerPx) / 2;
    const halfH = (imageHeight * scaleBasePerPx) / 2;
    const boundsBase = [
      cleanZero(centerWorldX - halfW),
      cleanZero(centerWorldY - halfH),
      cleanZero(centerWorldX + halfW),
      cleanZero(centerWorldY + halfH),
    ];
    return {
      ok: true,
      mode: 'ruler',
      boundsBase,
      scaleBasePerPx,
      maxErrorBase: 0,
      pixelDistance,
      worldDistance: knownDistanceBase,
    };
  }

  return {ok: false, error: `不支持的校准模式：${mode || '空'}（可选 two_points / ruler）`};
}
