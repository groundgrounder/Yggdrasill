import {buildSpatialGraph, parseLengthValue, travelWarning, validateSafeSvg} from '../../core/spatial.mjs';
import {createCalendar} from '../../core/calendar.mjs';
import {codepointCompare, has, isMap, isText, issue, list} from '../../core/utils.mjs';

export async function checkSpatial(catalog, decl, options) {
  const issues = [], graph = buildSpatialGraph(catalog, decl);
  const report = (rule, file, message, level = '错误') => issues.push(issue(`空间.${rule}`, level, file, message));
  const length = value => parseLengthValue(value, decl.spatial).value;
  const root = catalog.descriptions.find(row => row.文件 === '地点/地点.txt');
  if (has(root?.内容, '底图')) await checkMap(root);
  for (const entry of list(catalog.entries.地点)) {
    const {id, 文件: file, 内容: data} = entry;
    if (has(data, '坐标')) {
      if (!Array.isArray(data.坐标) || ![2, 3].includes(data.坐标.length) || !data.坐标.every(v => Number.isFinite(length(v))))
        report('坐标', file, '坐标须含两个或三个合法长度');
      if (graph.nodes.get(id)?.missingParentCoord) report('上级缺坐标', file, `上级“${entry.上级}”缺坐标`, '提示');
    }
    if (has(data, '独立空间') && typeof data.独立空间 !== 'boolean') report('独立空间', file, '独立空间须为布尔值');
    if (has(data, '底图')) await checkMap(entry);
    if (!has(data, '通道')) continue;
    if (!Array.isArray(data.通道)) report('通道', file, '通道须为列表');
    const seen = new Set();
    for (const [index, item] of list(data.通道).entries()) {
      const fail = message => report('通道', file, `通道[${index + 1}]：${message}`);
      const edge = isText(item) ? {目标: item} : item;
      if (!isMap(edge)) { fail('须为地点ID或映射'); continue; }
      for (const key of Object.keys(edge)) if (!['目标', '地形', '双向', '方式'].includes(key)) fail(`未知键“${key}”`);
      const to = edge.目标;
      if (!isText(to) || !graph.nodes.has(to)) fail('目标须为已有地点ID');
      if (to === id) fail('不能指向自身');
      if (isText(to) && seen.has(to)) fail(`重复目标“${to}”`);
      seen.add(to);
      if (has(edge, '地形') && (!isText(edge.地形) || !has(decl.spatial?.地形系数, edge.地形))) fail('地形未声明');
      if (has(edge, '双向') && typeof edge.双向 !== 'boolean') fail('双向须为布尔值');
      if (has(edge, '方式') && !isText(edge.方式)) fail('方式须为非空文本');
      const reverse = graph.adjacency.get(to)?.get(id);
      if (reverse?.explicit && codepointCompare(id, to) < 0 && reverse.terrain !== (edge.地形 ?? null))
        report('通道冲突', file, `${id}与${to}往返地形不一致`, '提示');
    }
  }
  if (decl.spatial && decl.calendar) checkTravel(catalog, graph, createCalendar(decl.calendar), report);
  return issues;

  async function checkMap({文件: file, 内容: {底图: map}}) {
    const name = map?.文件, bounds = list(map?.范围).map(length);
    if (!isMap(map) || Object.keys(map).length !== 2 || !isText(name) || /^(?:\/|[a-z]:)|[\\\0]|\.\./iu.test(name)
      || !/\.(svg|png|jpe?g|webp)$/iu.test(name) || bounds.length !== 4 || !(bounds[0] < bounds[2] && bounds[1] < bounds[3])) {
      report('底图', file, '底图须含安全的相对图片文件名和有效范围 [西, 南, 东, 北]');
      return;
    }
    const {root, fs, path, checkBasemapFiles} = options;
    if (checkBasemapFiles === false) return;
    const isDir = async dir => {
      if (typeof fs.stat === 'function') {
        try { return (await fs.stat(dir)).isDirectory(); }
        catch { return false; }
      }
      try { await fs.readdir(dir, {withFileTypes: true}); return true; }
      catch { return false; }
    };
    const project = path.dirname(root);
    const hasEnMaps = await isDir(path.resolve(project, 'maps'));
    const hasZhMaps = await isDir(path.resolve(project, '地图'));
    if (hasEnMaps && hasZhMaps) {
      issues.push(issue('目录.双语冲突', '错误', 'maps', '同一项目根下同时存在 maps/ 与 地图/ 目录'));
      return;
    }
    const mapDirName = hasEnMaps ? 'maps' : hasZhMaps ? '地图' : (decl?.schemaLocale === 'en' ? 'maps' : '地图');
    try {
      const base = path.resolve(project, mapDirName), target = path.resolve(base, name);
      const inside = (dir, value) => value.startsWith(dir + (path.sep ?? '/'));
      if (!inside(base, target)) throw new Error('路径越界');
      if (fs.realpath) {
        const realBase = path.join(await fs.realpath(project), mapDirName);
        if (!inside(realBase, await fs.realpath(target))) throw new Error('链接越界');
      }
      const svg = /\.svg$/iu.test(name);
      const content = await fs.readFile(target, svg ? 'utf8' : undefined);
      if (svg) for (const message of validateSafeSvg(content).errors) report('SVG安全', file, `${name}：${message}`);
    } catch { report('底图文件', file, `无法安全读取${mapDirName}/${name}`); }
  }
}

function checkTravel(catalog, graph, calendar, report) {
  const visits = new Map(catalog.groups.map(group => [group.id, []]));
  for (const event of catalog.events) {
    const data = event.内容, window = data?.触发时间;
    const first = calendar.time(window?.最早), last = calendar.time(window?.最晚);
    const place = list(data?.地点).find(id => graph.nodes.get(id)?.positioned);
    if (!place || !first || !last || first[0] > last[0]) continue;
    for (const id of list(data.核心参与者)) visits.get(id)?.push({place, start: first[0], end: last[1], file: event.文件});
  }
  for (const [id, rows] of visits) {
    rows.sort((a, b) => a.start - b.start || codepointCompare(a.file, b.file));
    rows.forEach((row, index) => {
      const warning = travelWarning(graph, rows[index - 1], row);
      if (warning) report('行程过快', row.file, `${id}：${warning}`, '提示');
    });
  }
}
