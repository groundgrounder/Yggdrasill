import {groupDisplayName} from './profiles.mjs';
import {LOCATION_SPATIAL_FIELDS} from './contract.mjs';
import {normalizeEntry, normalizeSpace} from './schema-i18n.mjs';
import {codepointCompare, has, isMap, isText, issue, list, pairs} from './utils.mjs';

export const SPATIAL_KEYS = Object.freeze(['基准单位', '单位换算', '时间基准', '行程速率', '默认行程', '地形系数']);
const perDay = new Map(Object.entries({
  日: 1, 天: 1, 时辰: 12, 小时: 24, 时: 24, 分钟: 1440, 分: 1440,
  day: 1, days: 1, d: 1,
  hour: 24, hours: 24, hr: 24, hrs: 24, h: 24,
  minute: 1440, minutes: 1440, min: 1440, mins: 1440, m: 1440,
}));
const unit = name => isText(name) && !/[\s/]/u.test(name) && !/^\d+$/u.test(name);
const positive = n => Number.isFinite(n) && n > 0;
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;

export function validateSpatialDeclaration(input) {
  const issues = [];
  const fail = message => issues.push(issue('设定.空间', '错误', '设定/空间.yaml', message));
  if (!isMap(input)) {
    fail('空间声明须为映射');
    return {spatial: null, issues};
  }
  const normalized = normalizeSpace(input, '设定/空间.yaml');
  if (normalized.issues.length) {
    issues.push(...normalized.issues);
    return {spatial: null, issues};
  }
  const raw = normalized.value;
  for (const key of Object.keys(raw)) if (!SPATIAL_KEYS.includes(key)) fail(`未知字段“${key}”`);
  for (const key of SPATIAL_KEYS.slice(0, 5)) if (!has(raw, key)) fail(`缺少字段“${key}”`);
  for (const key of ['基准单位', '时间基准']) if (!unit(raw[key])) fail(`${key}须为非数字单位名，不含空白或斜线`);
  for (const key of ['单位换算', '行程速率', '地形系数']) {
    if (key === '地形系数' && !has(raw, key)) continue;
    if (!isMap(raw[key]) || (key !== '地形系数' && !pairs(raw[key]).length)) fail(`${key}须为${key === '地形系数' ? '' : '非空'}映射`);
    for (const [name, value] of pairs(raw[key])) {
      if (!(key === '单位换算' ? unit(name) : isText(name))) fail(`${key}名称“${name}”不合法`);
      if (key !== '行程速率' && !positive(value)) fail(`${key}.${name}须为有限正数`);
    }
  }
  if (!unit(raw.基准单位) || raw.单位换算?.[raw.基准单位] !== 1) fail('单位换算须包含基准单位且倍率为 1');
  if (!isText(raw.默认行程) || !has(raw.行程速率, raw.默认行程)) fail('默认行程须为已声明的行程名');
  const rates = [];
  for (const [name, rate] of pairs(raw.行程速率)) {
    const [length, time, extra] = isText(rate) ? rate.split('/') : [];
    const parsed = parseLengthValue(length, raw);
    const factor = time === raw.时间基准 ? 1 : perDay.get(time) / perDay.get(raw.时间基准);
    const speed = parsed.value * factor;
    if (extra !== undefined || !time || !positive(speed)) fail(`行程速率.${name}须为正数和已声明长度单位/可换算时间单位`);
    else rates.push([name, speed]);
  }
  return {issues, spatial: issues.length ? null : {...raw, 行程速率: Object.fromEntries(rates), 地形系数: raw.地形系数 ?? {}}};
}

export function parseLengthValue(raw, spatial) {
  if (Number.isFinite(raw)) return {ok: true, value: raw};
  if (isText(raw)) {
    for (const [name, scale] of pairs(spatial?.单位换算).sort(([a], [b]) => b.length - a.length)) {
      if (!name || !raw.endsWith(name)) continue;
      const number = raw.slice(0, -name.length).trimEnd();
      if (!decimal.test(number) || !positive(scale)) continue;
      const value = Number(number) * scale;
      if (Number.isFinite(value)) return {ok: true, value};
    }
  }
  return {ok: false, error: '长度须为有限数字或带已声明单位的数值'};
}

const concise = n => String(Number(n.toPrecision(6)));
export function formatDistance(value, spatial) {
  if (!spatial) return concise(value);
  const units = pairs(spatial.单位换算).sort(([, a], [, b]) => b - a);
  const [name, scale] = units.find(([, factor]) => Math.abs(value) >= factor) ?? [spatial.基准单位, 1];
  return `${concise(value / scale)} ${name}`;
}

function times(distance, spatial, mode) {
  if (!spatial || distance == null) return [];
  const rates = spatial.行程速率;
  const names = mode != null ? [mode] : [...new Set([spatial.默认行程, ...Object.keys(rates)])];
  return names.filter(name => has(rates, name)).map(name => {
    const duration = distance / rates[name];
    const label = duration > 0 && duration < 0.1 ? '不足 0.1' : `约 ${Number(duration.toFixed(1))}`;
    return {mode: name, duration, unit: spatial.时间基准, text: `${name}${label} ${spatial.时间基准}`};
  });
}

export function formatDuration(distance, spatial, mode) {
  return times(distance, spatial, mode).map(item => item.text).join(' / ');
}

export function compassBearing(dx, dy) {
  if (!dx && !dy) return '同点';
  return ['正东', '东北', '正北', '西北', '正西', '西南', '正南', '东南'][(Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 8) % 8];
}

export function formatVerticalDiff(dz, spatial) {
  return dz === 0 ? null : `${dz > 0 ? '高' : '低'} ${formatDistance(Math.abs(dz), spatial)}`;
}

export function validateSafeSvg(text) {
  const errors = [];
  const source = typeof text === 'string' ? text : '';
  const body = source.replace(/^\s*<\?xml\s[^?]*\?>/iu, '').replace(/<!--[\s\S]*?-->/gu, '').trim();
  if (!/^<svg(?=[\s/>])[^>]*>/iu.test(body) || !/(?:<\/svg\s*>|^<svg[^>]*\/>)$/iu.test(body))
    errors.push('底图须以 svg 为根元素');
  if (/<(?:[^\s<>:]+:)?(?:script|foreignObject|iframe|object|embed|animate\w*|set|discard)\b|<!\s*(?:ENTITY|DOCTYPE)|<\?xml-stylesheet/iu.test(source))
    errors.push('禁止活动元素与外部声明');
  if (/\bon[a-z]+\s*=/iu.test(source)) errors.push('禁止事件属性');
  // 引用只允许本地片段，禁用外链、样式导入和转义形式。
  const external = /\b(?:href|src)\s*=(?!\s*["']#)|url\((?!\s*["']?#)/iu;
  // 仅跳过起始标签内的标准命名空间声明，保留其他属性值、文本和注释中的 URI。
  const markup = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<[a-zA-Z_:](?:[^<>"']|"[^"<]*"|'[^'<]*')*>/gu;
  const attributes = /"[^"]*"|'[^']*'|\sxmlns(?::[a-z0-9_-]+)?\s*=\s*(["'])http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink)\1(?=[\s/>])/gu;
  const scanSource = source.replace(markup, tag => /^<[!?]/u.test(tag) ? tag :
    tag.replace(attributes, (value, quote) => quote ? ' ' : value));
  const unsafe = /https?:\/\/|(?:java|vb)script\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)|@import|\\|&#|xml:base\s*=|(?:^|[^\w-])(?:-webkit-)?image-set\s*\(/iu;
  if (unsafe.test(scanSource) || external.test(source)) errors.push('禁止外链或危险资源');
  return {ok: !errors.length, errors};
}

function displacement(a, b) {
  if (!a.positioned || !b.positioned || a.spaceId !== b.spaceId) return null;
  return b.globalCoord.map((value, i) => value - a.globalCoord[i]);
}

export function buildSpatialGraph(catalog, decl) {
  const spatial = decl?.spatial ?? null;
  const entries = new Map(list(catalog.entries?.地点).map(entry => [entry.id, entry]));
  const rawRoot = list(catalog.descriptions).find(row => row.文件 === '地点/地点.txt' || row.文件 === 'locations/locations.txt')?.内容;
  const root = isMap(rawRoot) ? normalizeEntry(rawRoot, '地点', 'locations').value : rawRoot;
  const nodes = new Map(), adjacency = new Map(), spaces = new Map([['__world__', []]]);
  const graph = {spatial, nodes, adjacency, spaces, rootBasemap: root?.底图 ?? null,
    hasSpatialConfig: Boolean(spatial), hasAnySpatialFields: has(root, '底图'), hasSpatialRouting: Boolean(spatial)};
  const visiting = new Set();
  function visit(id) {
    if (nodes.has(id)) return nodes.get(id);
    if (!entries.has(id) || visiting.has(id)) return null;
    visiting.add(id);
    const entry = entries.get(id);
    const data = isMap(entry.内容) ? normalizeEntry(entry.内容, '地点', 'locations', entry.文件).value : {};
    const parent = visit(entry.上级);
    const independent = data.独立空间 === true;
    const spaceId = independent ? id : parent?.spaceId ?? '__world__';
    const origin = independent || !parent ? [0, 0, 0] : parent.origin;
    const values = list(data.坐标).map(v => parseLengthValue(v, spatial).value);
    const positioned = [2, 3].includes(values.length) && values.every(Number.isFinite);
    const offset = positioned ? [values[0], values[1], values[2] ?? 0] : null;
    const globalCoord = offset?.map((v, i) => v + origin[i]) ?? null;
    const item = {id, name: data.名称 || id, parentId: parent?.id ?? null, spaceId, independent, positioned,
      offset, globalCoord, origin: globalCoord ?? origin, basemap: data.底图 ?? null,
      missingParentCoord: Boolean(positioned && !independent && parent && !parent.independent && !has(entries.get(parent.id).内容, '坐标'))};
    nodes.set(id, item);
    if (!spaces.has(spaceId)) spaces.set(spaceId, []);
    spaces.get(spaceId).push(id);
    adjacency.set(id, new Map());
    graph.hasAnySpatialFields ||= LOCATION_SPATIAL_FIELDS.some(key => has(data, key));
    graph.hasSpatialRouting ||= has(data, '坐标') || has(data, '通道');
    visiting.delete(id);
    return item;
  }
  for (const id of entries.keys()) visit(id);
  for (const [from, entry] of entries) for (const channel of list((isMap(entry.内容) ? normalizeEntry(entry.内容, '地点', 'locations', entry.文件).value : null)?.通道)) {
    const to = isText(channel) ? channel : channel?.目标;
    if (from === to || !nodes.has(to)) continue;
    const a = nodes.get(from), b = nodes.get(to), delta = displacement(a, b);
    const terrain = channel.地形 ?? null, terrainFactor = terrain && has(spatial?.地形系数, terrain) ? spatial.地形系数[terrain] : 1;
    const physicalDistance = delta ? Math.hypot(...delta) : null;
    const edge = {from, to, terrain, terrainFactor, method: channel.方式 ?? null, crossSpace: a.spaceId !== b.spaceId,
      measured: !!delta, physicalDistance, effectiveDistance: delta ? physicalDistance * terrainFactor : null, explicit: true};
    adjacency.get(from).set(to, edge);
    if (channel.双向 !== false && !adjacency.get(to).has(from)) adjacency.get(to).set(from, {...edge, from: to, to: from, explicit: false});
  }
  return graph;
}

function comparePath(a, b) {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return codepointCompare(a[index], b[index]);
  }
  return a.length - b.length;
}

// 未测量边仅用于拓扑可达性。有限路径优先，未知总长的路径按跳数破平。
function shortestPaths(graph, start) {
  const pending = new Map([[start, {id: start, cost: 0, path: [start]}]]), settled = new Map();
  const compare = (a, b) => a.cost - b.cost || a.path.length - b.path.length || comparePath(a.path, b.path);
  while (pending.size) {
    let next;
    for (const row of pending.values()) if (!next || compare(row, next) < 0) next = row;
    settled.set(next.id, next);
    pending.delete(next.id);
    for (const edge of graph.adjacency.get(next.id).values()) {
      if (settled.has(edge.to)) continue;
      const candidate = {id: edge.to, cost: next.cost + (edge.effectiveDistance ?? Infinity),
        path: [...next.path, edge.to], edge};
      if (!pending.has(edge.to) || compare(candidate, pending.get(edge.to)) < 0) pending.set(edge.to, candidate);
    }
  }
  return settled;
}

const join = parts => parts.filter(Boolean).join(' · ');
function straightLine(a, b, spatial, rate) {
  const delta = a === b ? [0, 0, 0] : displacement(a, b);
  if (!delta) return null;
  const [dx, dy, dz] = delta, distanceBase = Math.hypot(...delta);
  const distanceText = formatDistance(distanceBase, spatial), bearing = compassBearing(dx, dy);
  const vertical = formatVerticalDiff(dz, spatial);
  return {distanceBase, distanceText, bearing, dz, vertical, travelTimes: times(distanceBase, spatial, rate),
    summary: join([`${bearing} ${distanceText}`, vertical, formatDuration(distanceBase, spatial, rate)])};
}

function routeInfo(paths, to, spatial, rate) {
  const segments = [], reachable = paths.has(to);
  for (let row = paths.get(to); row?.edge; row = paths.get(row.edge.from)) segments.push(row.edge);
  segments.reverse();
  const path = paths.get(to)?.path ?? [];
  const hasUnmeasuredSegment = segments.some(edge => !edge.measured);
  const measured = reachable && !hasUnmeasuredSegment;
  const physicalDistanceBase = measured ? segments.reduce((sum, edge) => sum + edge.physicalDistance, 0) : null;
  const effectiveDistanceBase = measured ? paths.get(to).cost : null;
  const physicalDistanceText = measured ? formatDistance(physicalDistanceBase, spatial) : null;
  const effectiveDistanceText = measured ? formatDistance(effectiveDistanceBase, spatial) : null;
  const summary = reachable ? join([path.join(' → '), measured ? `路程 ${physicalDistanceText}，等效 ${effectiveDistanceText}` : '距离未知',
    formatDuration(effectiveDistanceBase, spatial, rate)]) : '通道不可达';
  return {reachable, path, via: path.slice(1, -1), segments, physicalDistanceBase, physicalDistanceText,
    effectiveDistanceBase, effectiveDistanceText, crossSpace: segments.some(edge => edge.crossSpace),
    hasUnmeasuredSegment, travelTimes: times(effectiveDistanceBase, spatial, rate), summary};
}

export function querySpatialDistance(graph, from, to, {rate} = {}) {
  const a = graph.nodes.get(from), b = graph.nodes.get(to);
  if (!a || !b) throw new Error(`地点不存在：${!a ? from : to}`);
  const straight = straightLine(a, b, graph.spatial, rate);
  const route = routeInfo(shortestPaths(graph, from), to, graph.spatial, rate);
  return {sameSpace: a.spaceId === b.spaceId, straight, route,
    summary: `直线：${straight?.summary ?? '无法测距'}\n通道：${route.summary}`};
}

export function renderLocationSlice(graph, focusId, {state, catalog, presentIds = [], maxNearby = 6, excludePresent = true} = {}) {
  const {nodes, spatial} = graph, focus = nodes.get(focusId);
  if (!focus) return null;
  const chain = [], nearby = [], children = [];
  for (let n = focus; n; n = nodes.get(n.parentId)) chain.unshift(n.name);
  const paths = shortestPaths(graph, focusId);
  for (const target of nodes.values()) {
    if (target === focus) continue;
    const child = target.parentId === focusId, exit = graph.adjacency.get(focusId).has(target.id);
    if (!child && !exit && focus.parentId !== target.parentId) continue;
    const line = straightLine(focus, target, spatial);
    if (!child && !exit && !(line && focus.parentId === target.parentId)) continue;
    const route = paths.has(target.id) ? routeInfo(paths, target.id, spatial) : null;
    const distance = route?.effectiveDistanceBase ?? line?.distanceBase;
    const details = join([line && `${line.bearing} ${line.distanceText}`, line?.vertical,
      focus.spaceId !== target.spaceId && '跨空间', route?.via.length && `经${route.via.join('、')}`,
      ...new Set((route?.segments ?? []).flatMap(edge => [edge.terrain, edge.method])),
      formatDuration(distance, spatial)]);
    const row = {id: target.id, distance: distance ?? Infinity, text: details ? `${target.name}（${details}）` : target.name};
    if (child) children.push({...row, distance: line?.distanceBase ?? Infinity});
    else nearby.push(row);
  }
  const compare = (a, b) => a.distance - b.distance || codepointCompare(a.id, b.id);
  const shown = nearby.sort(compare).slice(0, maxNearby);
  children.sort(compare);
  const places = new Map([...shown, ...children].map(row => [row.id, []]));
  for (const group of list(catalog?.groups)) {
    const {id, 内容: data} = group, run = state?.角色?.[id];
    if (excludePresent && presentIds.includes(id)) continue;
    if (state && (state.开局?.角色组?.[id]?.启用 !== true || run?.存亡 !== '存续')) continue;
    places.get(state ? run.所在 : data?.初始所在)?.push(groupDisplayName(group, state));
  }
  const distribution = [...places].filter(([, names]) => names.length).map(([id, names]) =>
    `${nodes.get(id).name}：${names.join('、')}`);
  const slice = {当前位置链: chain.join(' > '), 邻近与出口: shown.map(row => row.text),
    下级区域: children.map(row => row.text), 角色分布: distribution};
  const text = pairs(slice).filter(([, value]) => value.length)
    .map(([key, value]) => `${key}：${Array.isArray(value) ? value.join('；') : value}`).join('\n');
  return {slice, text};
}

// 分别记录使用特殊通道前后的最低普通路程。特殊通道和未测量段按零耗时估算。
function minPlainDistanceWithMethod(graph, from, to) {
  const start = {id: from, usedMethod: false, cost: 0};
  const plain = new Map([[from, start]]), special = new Map();
  const pending = new Set([start]);
  while (pending.size) {
    let next;
    for (const row of pending) if (!next || row.cost < next.cost) next = row;
    pending.delete(next);
    if (next.usedMethod && next.id === to) return next.cost;
    for (const edge of graph.adjacency.get(next.id).values()) {
      const usedMethod = next.usedMethod || Boolean(edge.method);
      const best = usedMethod ? special : plain;
      const cost = next.cost + (edge.method || !edge.measured ? 0 : edge.effectiveDistance);
      const previous = best.get(edge.to);
      if (!(cost < (previous?.cost ?? Infinity))) continue;
      if (previous) pending.delete(previous);
      const candidate = {id: edge.to, usedMethod, cost};
      best.set(edge.to, candidate);
      pending.add(candidate);
    }
  }
  return Infinity;
}

// 时间轴和小说共用宽松窗口，普通路程的下界也超出窗口时才提示。
export function travelWarning(graph, previous, current) {
  const {spatial} = graph, units = perDay.get(spatial?.时间基准);
  if (!units || !previous || previous.place === current.place || previous.start > current.start) return null;
  if (!graph.nodes.get(previous.place)?.positioned || !graph.nodes.get(current.place)?.positioned) return null;
  const {straight, route} = querySpatialDistance(graph, previous.place, current.place);
  if (!straight || route.crossSpace) return null;
  const distance = Math.min(straight.distanceBase, route.effectiveDistanceBase ?? Infinity);
  const maxPerDay = Math.max(...Object.values(spatial.行程速率)) * units;
  const required = distance / maxPerDay;
  const available = Math.max(1, current.end - previous.start);
  if (required <= available) return null;
  if (route.reachable && minPlainDistanceWithMethod(graph, previous.place, current.place) / maxPerDay <= available) return null;
  return `${previous.place}至${current.place}相距 ${straight.distanceText}，最快约需 ${concise(required)} 天，可用 ${available} 天，请核对行程`;
}
