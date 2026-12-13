import {test, assert, fixture, fs, path, edit, write, read, port, lighthouse, district} from './helpers.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {checkSpatial} from '../checker/rules/spatial.mjs';
import {travelWarning} from '../core/spatial.mjs';
import {runCli} from '../cli/ygg.mjs';
import {readWorldbookFiles} from '../cli/novel/fs.mjs';
import {checkNovelConsistency} from '../core/novel-engine.mjs';
import {validateCanonizedWorldbook} from '../core/canonize.mjs';
import {validateSpatialDeclaration, parseLengthValue, formatDistance, formatDuration, compassBearing, formatVerticalDiff,
  validateSafeSvg, buildSpatialGraph, querySpatialDistance, renderLocationSlice} from '../core/pure.mjs';

const raw = {默认行程: '步行', 基准单位: '步', 单位换算: {步: 1, 里: 300}, 时间基准: '日',
  行程速率: {骑行: '5里/小时', 步行: '20 里/日'}, 地形系数: {官道: 0.8, 山路: 2}};
const {spatial} = validateSpatialDeclaration(raw);
const declaration = '设定/空间.yaml', description = '地点/地点.txt';
const map = {范围: [-1, -1, 1, 1], 文件: '系统—图.svg'};
const place = (id, 内容, 上级 = null) => ({id, 内容, 上级, 文件: id + '.txt'});

test('空间声明编译日历倍率、长度、精度和八方位', () => {
  assert.equal(spatial.行程速率.骑行, 36000);
  assert.equal(validateSpatialDeclaration({...raw, 时间基准: '时辰'}).spatial.行程速率.步行, 500);
  for (const [v, expected] of [[0, 0], ['-180里', -54000], ['+2.5 里', 750], ['30 步', 30]])
    assert.equal(parseLengthValue(v, spatial).value, expected);
  for (const v of [Infinity, '2', '2公里', '0xFF步', null, [], '1e999里']) assert.equal(parseLengthValue(v, spatial).ok, false);
  assert.equal(parseLengthValue(1).value, 1);
  assert.equal(parseLengthValue('2里').ok, false);
  assert.equal(formatDistance(450, spatial), '1.5 里');
  assert.equal(formatDistance(120, spatial), '120 步');
  assert.equal(formatDuration(54000, spatial), '步行约 9 日 / 骑行约 1.5 日');
  assert.equal(formatDuration(1, spatial, '步行'), '步行不足 0.1 日');
  assert.equal(formatVerticalDiff(0), null);
  assert.equal(formatVerticalDiff(-300, spatial), '低 1 里');
  assert.deepEqual([[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1],[0,0]].map(v => compassBearing(...v)),
    ['正东','东北','正北','西北','正西','西南','正南','东南','同点']);
});

test('声明拒绝空名、非法倍率、未声明的单位与行程', () => {
  for (const patch of [{未知: true}, {基准单位: ' 步'}, {时间基准: '123'}, {时间基准: '自定义'}, {单位换算: {}},
    {单位换算: {步: 2}}, {单位换算: {步: 1, '米/秒': 1}}, {单位换算: {步: 1, 米: Infinity}}, {默认行程: '无'},
    {地形系数: []}, {地形系数: {山: 0}}, {行程速率: {}}, ...['1米/日','0步/日','-1步/小时','1步/年','1e999里/日']
      .map(步行 => ({行程速率: {步行}}))]) {
    const result = validateSpatialDeclaration({...raw, ...patch});
    assert.equal(result.spatial, null, JSON.stringify(patch));
    assert.ok(result.issues.length && result.issues.every(i => i.规则 === '设定.空间' && i.文件 === declaration && i.级别 === '错误'));
  }
});

test('偏移累加、独立原点、加权最短路、单向与反向覆盖、未定位拓扑', () => {
  const catalog = {entries: {地点: [
    place('甲', {坐标: [10, 0], 通道: [{目标: '丙', 地形: '山路'}, {目标: '乙', 地形: '官道'}, '丁']}),
    place('乙', {坐标: [0, 0, 4], 通道: ['丙']}, '甲'),
    place('丙', {坐标: [3, 0], 通道: [{目标: '甲', 地形: '官道'}]}, '乙'),
    place('丁', {独立空间: true, 坐标: [1, 2], 通道: [{目标: '戊', 双向: false, 方式: '渡口'}]}, '甲'),
    place('戊', {}, '丁'),
  ]}, groups: [{id: '张', 内容: {初始所在: '乙', 显示名: '张三'}}]};
  const graph = buildSpatialGraph(catalog, {spatial});
  assert.deepEqual(graph.nodes.get('丙').globalCoord, [13, 0, 4]);
  assert.deepEqual(graph.nodes.get('丁').globalCoord, [1, 2, 0]);
  assert.equal(graph.nodes.get('戊').globalCoord, null);
  const {straight, route} = querySpatialDistance(graph, '甲', '丙');
  assert.equal(straight.distanceBase, 5);
  assert.equal(straight.vertical, '高 4 步');
  assert.deepEqual(route.via, ['乙']);
  assert.equal(route.physicalDistanceBase, 7);
  assert.equal(route.effectiveDistanceBase, 6.2);
  assert.equal(querySpatialDistance(graph, '丙', '甲').route.effectiveDistanceBase, 4);
  const cross = querySpatialDistance(graph, '甲', '戊');
  assert.equal(cross.straight, null);
  assert.equal(cross.route.crossSpace, true);
  assert.equal(cross.route.effectiveDistanceBase, null);
  assert.deepEqual(cross.route.path, ['甲', '丁', '戊']);
  assert.equal(querySpatialDistance(graph, '戊', '甲').route.reachable, false);
  assert.equal(querySpatialDistance(graph, '戊', '戊').straight.distanceBase, 0);
  assert.match(renderLocationSlice(graph, '甲', {catalog}).text, /乙：张三/u);
  assert.doesNotMatch(renderLocationSlice(graph, '甲', {catalog, presentIds: ['张']}).text, /张三/u);
});

const standardSvg = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" ' +
  'xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100"><text id="a">灯塔</text><use xlink:href="#a"/></svg>';

test('SVG 和 XLink 标准 URI 仅允许用于命名空间声明', () => {
  for (const svg of [standardSvg, "<svg\nxmlns = 'http://www.w3.org/2000/svg'/>", '<svg><g xmlns:x="http://www.w3.org/1999/xlink"/></svg>'])
    assert.deepEqual(validateSafeSvg(svg), {ok: true, errors: []});
  for (const svg of ['<svg xmlns="http://www.w3.org/1999/xhtml"/>', '<svg xmlns="https://www.w3.org/2000/svg"/>',
    '<svg href="http://www.w3.org/2000/svg"/>', '<svg xlink:href="http://www.w3.org/1999/xlink"/>',
    '<svg src="http://www.w3.org/2000/svg"/>', '<svg fill="url(http://www.w3.org/2000/svg)"/>',
    '<svg data-xmlns="http://www.w3.org/2000/svg"/>', '<svg> xmlns="http://www.w3.org/2000/svg"</svg>',
    '<svg title=\' xmlns="http://www.w3.org/2000/svg"\'/>'])
    assert.equal(validateSafeSvg(svg).ok, false, svg);
});

test('SVG 禁止样式表和内联样式中的 image-set', () => {
  for (const name of ['image-set', '-webkit-image-set', 'IMAGE-SET ', '-WebKit-Image-Set\n']) {
    const css = name + "('//evil.com/a.png' 1x)";
    assert.equal(validateSafeSvg('<svg><style>.a{background:' + css + '}</style></svg>').ok, false, name);
    assert.equal(validateSafeSvg('<svg style="background:' + css + '"/>').ok, false, name);
  }
});

test('离线 SVG 拒绝活动内容、事件、实体和外链', () => {
  for (const bad of ['<SCRIPT/>','<svg:script/>','<foreignObject/>','<iframe/>','<object/>','<embed/>','<!ENTITY a>',
    'onload =','onclick=','onerror=','http://a','https://a','href="//a"','xlink:href="//a"','url(//a)',
    'javascript:', 'vbscript:', 'data:text/html', 'data:image/svg+xml', 'href="a.png"', 'url(https://a)',
    '<ScRiPt\n/>','<x:foreignObject/>','<animate/>','<set/>','<?xml-stylesheet?>','&#65;',
    'onload\n=', 'onMouseOver=', '/onload=', 'data: text/html', '@import', '@IMPORT', '\\',
    'url(\n //a)', 'href="&#65;"', '@\\69mport', 'href=a', 'xml:base=', '<g xmlns="http://www.w3.org/1999/xhtml"/>'])
    assert.equal(validateSafeSvg(`<svg>${bad}</svg>`).ok, false, bad);
  for (const bad of ['', null, '<html><svg/></html>', '<svg/>extra']) assert.equal(validateSafeSvg(bad).ok, false);
  assert.equal(validateSafeSvg('<svg><path fill="url(#a)"/></svg>').ok, true);
});

test('检查器逐项报告空间声明、保留字段、坐标、通道、底图与地形冲突', async t => {
  const root = await fixture(t);
  await write(root, declaration, {...raw, 默认行程: '不存在'});
  await edit(root, '设定/条目库.yaml', d => { d.地点.字段.坐标 = {形态: '文本'}; });
  await edit(root, port, d => Object.assign(d, {独立空间: 1, 通道: {}, 底图: {...map, 文件: '../a.svg'}}));
  await edit(root, lighthouse, d => Object.assign(d, {坐标: [1, 0], 通道: [null, '', '灯塔', '无', '上城', '上城',
    {目标: '码头区', 双向: 0, 方式: '', 地形: '山路', 距离: 1}]}));
  await edit(root, district, d => { d.坐标 = ['2里']; d.通道 = [{目标: '灯塔', 地形: '官道'}]; });
  const {errors, hints} = await checkWorldbook(root, {sampling: false});
  for (const rule of ['设定.空间','设定.字段声明','空间.坐标','空间.独立空间','空间.通道','空间.底图'])
    assert.ok(errors.some(row => row.规则 === rule), rule);
  assert.ok(errors.filter(row => row.规则 === '空间.通道').length >= 10);
  for (const rule of ['空间.上级缺坐标','空间.通道冲突']) assert.ok(hints.some(row => row.规则 === rule));
});

test('底图只在项目检查中读取，正文与长度预算排除空间字段，排版幂等且索引通道', async t => {
  const root = await fixture(t), project = path.dirname(root);
  await write(root, declaration, raw);
  await write(root, description, {简介: '港口', 底图: map, 说明: '海湾'});
  await edit(root, lighthouse, d => Object.assign(d, {底图: map, 通道: [{方式: '系统—'.repeat(500), 双向: true, 地形: '官道', 目标: '码头区'}, '上城'], 坐标: [0, 0]}));
  const check = async () => (await checkWorldbook(root, {sampling: false})).errors;
  assert.deepEqual((await check()).map(i => i.规则), ['空间.底图文件', '空间.底图文件']);
  const {files} = await readWorldbookFiles(fs, path, project);
  const memory = Object.fromEntries(Object.entries(files).map(([key, value]) => ['/项目/' + key, value]));
  const result = await validateCanonizedWorldbook({files: memory});
  assert.ok(result.ok, result.repairPromptSummary);
  await fs.mkdir(path.join(project, '地图'));
  const file = path.join(project, '地图', map.文件);
  await fs.writeFile(file, '<svg onload="bad"/>');
  assert.deepEqual((await check()).map(i => i.规则), ['空间.SVG安全', '空间.SVG安全']);
  await fs.writeFile(file, standardSvg);
  const checked = await checkWorldbook(root);
  assert.deepEqual(checked.errors, []);
  assert.ok(!checked.hints.some(i => i.规则.startsWith('文本.')));
  for (const args of [['format',root,'--write'],['format',root,'--check'],['trace',root,'条目:地点:码头区','--json'],['trace',root,'条目:地点:上城','--json']]) {
    let output = '';
    const stream = {write: text => { output += text; }};
    assert.equal(await runCli(args, {stdout: stream, stderr: stream}), 0, output);
    if (args[0] === 'trace') assert.match(output, /通道\[/u);
  }
  assert.deepEqual(Object.keys(await read(root, declaration)), ['基准单位','单位换算','时间基准','行程速率','默认行程','地形系数']);
  assert.deepEqual(Object.keys(await read(root, description)), ['简介','底图','说明']);
  assert.deepEqual(Object.keys((await read(root, description)).底图), ['文件','范围']);
  assert.deepEqual(Object.keys((await read(root, lighthouse)).通道[0]), ['目标','地形','双向','方式']);
});

test('预设事件和顺叙相邻章节按最快行程与宽松窗口提示，支线隔离', async t => {
  const time = '潮历072年01月01日';
  const catalog = {descriptions: [], groups: [{id: '秦守'}], entries: {地点: [place('灯塔', {坐标: [0,0]}), place('码头区', {坐标: [90000,0]})]},
    events: ['灯塔','码头区'].map(id => ({文件: id, 内容: {地点: [id], 核心参与者: ['秦守'], 触发时间: {最早: time, 最晚: time}}}))};
  const root = await fixture(t), calendar = await read(root, '设定/纪年.yaml');
  const check = config => checkSpatial(catalog, {calendar, spatial: config}, {});
  const findings = await check(spatial);
  assert.deepEqual(findings.map(i => [i.规则,i.级别,i.文件]), [['空间.行程过快','提示','码头区']]);
  assert.deepEqual(await check({...spatial, 时间基准: '刻'}), []);
  catalog.entries.地点[0].内容.通道 = [{目标: '码头区', 方式: '传送'}];
  assert.deepEqual(await check(spatial), []);
  await write(root, declaration, raw);
  await edit(root, lighthouse, d => { d.坐标 = [0,0]; });
  await edit(root, district, d => { d.坐标 = [90000,0]; });
  const {files} = await readWorldbookFiles(fs, path, path.dirname(root));
  const chapters = ['灯塔','码头区'].map((地点, i) => ({path: `正文/${i}.md`, body: '', frontmatter: {地点, 时间: time,
    ...(i ? {出场: ['秦守']} : {视角: '秦守'})}}));
  const tree = {allChapters: chapters, mainChapters: chapters, branches: []};
  const result = await checkNovelConsistency(files, tree);
  assert.equal(result.stats.byCategory.spatial, 1);
  assert.equal(result.issues.find(i => i.rule === 'spatial.travel_too_fast').severity, 'warning');
  chapters[1].frontmatter.叙事顺序 = '倒叙';
  assert.equal((await checkNovelConsistency(files, tree)).stats.byCategory.spatial, 0);
  delete chapters[1].frontmatter.叙事顺序;
  tree.mainChapters = [chapters[0]];
  tree.branches = [{id: '另线', chapters: [chapters[1]]}];
  assert.equal((await checkNovelConsistency(files, tree)).stats.byCategory.spatial, 0);
});

test('等效长度相同先取少跳路径，再按码点取中间地点，缺失的上级坐标继承最近原点', () => {
  const entries = [place('A', {坐标: [1, 0], 通道: ['C', 'B']}), place('B', {坐标: [2, 0], 通道: ['D']}),
    place('C', {坐标: [2, 0], 通道: ['D']}), place('D', {坐标: [3, 0]}), place('E', {}, 'A'),
    place('F', {坐标: [1, 2]}, 'E')];
  const build = () => buildSpatialGraph({entries: {地点: entries}}, {});
  assert.deepEqual(querySpatialDistance(build(), 'A', 'D').route.path, ['A', 'B', 'D']);
  entries[0].内容.通道.push('D');
  assert.deepEqual(querySpatialDistance(build(), 'A', 'D').route.path, ['A', 'D']);
  assert.deepEqual(build().nodes.get('F').globalCoord, [2, 2, 0]);
  assert.ok(build().nodes.get('F').missingParentCoord);
});

test('底图拒绝非法边界、越界路径与越界链接，允许本地位图', async t => {
  const root = await fixture(t), dir = path.join(path.dirname(root), '地图');
  await fs.mkdir(dir);
  const check = async 底图 => {
    await write(root, description, {底图});
    return (await checkWorldbook(root, {sampling: false})).errors.map(item => item.规则);
  };
  for (const 文件 of ['../x.jpg', '/x.png', 'a\\x.jpg', 'x.gif', 'C:/x.png'])
    assert.deepEqual(await check({...map, 文件}), ['空间.底图']);
  assert.deepEqual(await check({...map, 范围: [1, 1, 0, 0]}), ['空间.底图']);
  await fs.writeFile(path.join(dir, '图.webp'), new Uint8Array([1, 2]));
  assert.deepEqual(await check({...map, 文件: '图.webp'}), []);
  await fs.symlink(path.join(root, port), path.join(dir, '外.jpg'));
  assert.deepEqual(await check({...map, 文件: '外.jpg'}), ['空间.底图文件']);
});

test('无坐标父地点只对共用坐标系的已定位子地点提示', async t => {
  const root = await fixture(t);
  for (const 独立空间 of [true, false]) {
    const data = {独立空间, 坐标: [1, 2]};
    const graph = buildSpatialGraph({entries: {地点: [place('根城', {}), place('秘境', data, '根城')]}});
    const node = graph.nodes.get('秘境');
    assert.deepEqual(node.globalCoord, [1, 2, 0]);
    assert.equal(node.missingParentCoord, !独立空间);
    await edit(root, lighthouse, d => Object.assign(d, data));
    const {errors, hints} = await checkWorldbook(root, {sampling: false});
    assert.deepEqual(errors, []);
    assert.deepEqual(hints.filter(i => i.规则 === '空间.上级缺坐标').map(i => i.文件), 独立空间 ? [] : [lighthouse]);
  }
});

test('等权等跳路径按完整地点序列破平，不受前缀长度和录入顺序影响', () => {
  const entries = [place('A', {坐标: [0, 0], 通道: ['C', 'B']}), place('B', {坐标: [3, 0], 通道: ['D']}),
    place('C', {坐标: [1, 0], 通道: ['D']}), place('D', {坐标: [4, 0]})];
  for (const 地点 of [entries, [...entries].reverse()]) {
    const graph = buildSpatialGraph({entries: {地点}});
    const {route} = querySpatialDistance(graph, 'A', 'D');
    assert.equal(route.effectiveDistanceBase, 4);
    assert.deepEqual(route.path, ['A', 'B', 'D']);
  }
});

const day = '潮历072年01月01日';
const chapter = (i, 地点, 叙事顺序 = '顺叙', 时间 = day) => ({
  path: '正文/0' + i + '.md', body: '', frontmatter: {地点, 时间, 叙事顺序, 视角: '秦守'},
});
async function travelIssues(root, chapters, target) {
  const {files} = await readWorldbookFiles(fs, path, path.dirname(root));
  const chaptersByPath = Object.fromEntries(chapters.map(ch => [ch.path, ch]));
  const tree = {allChapters: chapters, mainChapters: chapters, chaptersByPath, branches: []};
  const result = await checkNovelConsistency(files, tree, target);
  return result.issues.filter(i => i.rule === 'spatial.travel_too_fast');
}

test('倒叙和插叙保留上一顺叙章行程，全书及单章均只提示第三章', async t => {
  const root = await fixture(t);
  await write(root, declaration, raw);
  await edit(root, lighthouse, d => { d.坐标 = [0, 0]; });
  await edit(root, district, d => { d.坐标 = ['300里', 0]; });
  await edit(root, '地点/北湾/雾港/上城/上城.txt', d => { d.坐标 = ['500里', 0]; });
  for (const order of ['倒叙', '插叙']) {
    const chapters = [chapter(1, '灯塔'), chapter(2, '上城', order, '潮历070年01月01日'), chapter(3, '码头区')];
    for (const target of [null, '正文/03.md']) {
      const issues = await travelIssues(root, chapters, target);
      assert.deepEqual(issues.map(i => [i.chapterPath, i.severity, i.entityId]), [['正文/03.md', 'warning', '秦守']]);
      assert.match(issues[0].evidence, /灯塔至码头区/u);
    }
    assert.deepEqual(await travelIssues(root, chapters, '正文/02.md'), []);
  }
});

const road = 目标 => ({目标, 地形: '官道'});
const teleport = 目标 => ({目标, 方式: '传送', 双向: false});
const walking = {...raw, 行程速率: {步行: '20里/日'}};
const journeyEvents = (from, to) => [from, to].map((id, i) => ({文件: String(i), 内容: {
  地点: [id], 核心参与者: ['秦守'], 触发时间: {最早: day, 最晚: day},
}}));

test('低系数官道不掩盖直连或多跳特殊通道，事件与小说均按方向判断', async t => {
  const root = await fixture(t), calendar = await read(root, '设定/纪年.yaml');
  const {spatial} = validateSpatialDeclaration(walking);
  await write(root, declaration, walking);
  const events = journeyEvents('灯塔', '码头区');
  const chapters = [chapter(1, '灯塔'), chapter(2, '码头区')];
  for (const [extra, exit, expected, reverse] of [
    [[{目标: '码头区', 方式: '传送'}], [], 0, 0], [[teleport('码头区')], [], 0, 1],
    [['雾港'], [teleport('码头区')], 0, 1], [[], [teleport('码头区')], 1, 1], [[], [], 1, 1],
  ]) {
    const a = {坐标: [0, 0], 通道: [road('上城'), ...extra]};
    const c = {坐标: ['50里', 0], 通道: [road('码头区')]};
    const b = {坐标: ['100里', 0]}, hub = {通道: exit};
    const 地点 = [place('灯塔', a), place('上城', c), place('码头区', b), place('雾港', hub)];
    const catalog = {entries: {地点}, descriptions: [], groups: [{id: '秦守'}], events};
    const graph = buildSpatialGraph(catalog, {spatial});
    const {route} = querySpatialDistance(graph, '灯塔', '码头区');
    assert.deepEqual(route.path, ['灯塔', '上城', '码头区']);
    assert.equal(route.effectiveDistanceBase, 80 * 300);
    const findings = await checkSpatial(catalog, {calendar, spatial}, {});
    assert.equal(findings.filter(i => i.规则 === '空间.行程过快').length, expected);
    for (const [file, data] of [[lighthouse, a], [district, b], ['地点/北湾/雾港/上城/上城.txt', c], [port, hub]])
      await edit(root, file, d => Object.assign(d, data));
    assert.equal((await travelIssues(root, chapters)).length, expected);
    assert.equal((await travelIssues(root, [chapter(1, '码头区'), chapter(2, '灯塔')])).length, reverse);
  }
});

const station = (id, x, ...通道) => place(id, {坐标: [x + '里', 0], 通道});

function checkJourney(name, from, to, 地点, tooFast) {
  test(name, async t => {
    const root = await fixture(t), calendar = await read(root, '设定/纪年.yaml');
    const {spatial} = validateSpatialDeclaration(walking);
    const events = journeyEvents(from, to);
    const catalog = {entries: {地点}, descriptions: [], groups: [{id: '秦守'}], events};
    const graph = buildSpatialGraph(catalog, {spatial});
    const visit = place => ({place, start: 1, end: 1});
    const warning = travelWarning(graph, visit(from), visit(to));
    const findings = await checkSpatial(catalog, {calendar, spatial}, {});

    await write(root, declaration, walking);
    const existing = new Map([['灯塔', lighthouse], ['码头区', district], ['上城', '地点/北湾/雾港/上城/上城.txt']]);
    for (const {id, 内容} of 地点) {
      if (existing.has(id)) await edit(root, existing.get(id), data => Object.assign(data, 内容));
      else await write(root, `地点/${id}/${id}.txt`, {名称: id, ...内容});
    }
    const issues = await travelIssues(root, [chapter(1, from), chapter(2, to)]);
    assert.deepEqual({
      内核: warning !== null,
      事件: findings.map(i => [i.规则, i.级别, i.文件]),
      小说: issues.map(i => [i.rule, i.severity, i.chapterPath]),
    }, {
      内核: tooFast,
      事件: tooFast ? [['空间.行程过快', '提示', '1']] : [],
      小说: tooFast ? [['spatial.travel_too_fast', 'warning', '正文/02.md']] : [],
    });
    if (tooFast) {
      assert.ok(warning.startsWith(from + '至' + to) && warning.includes('可用 1 天'));
      assert.equal(findings[0].说明, '秦守：' + warning);
      assert.equal(issues[0].evidence, warning);
    }
  });
}

checkJourney('中途往返钟楼的双向升降梯不能缩短官道行程', 'A', 'B', [
  station('A', 0, road('M')), station('M', 50, road('B'), {目标: '钟楼顶', 方式: '升降梯'}),
  place('钟楼顶', {坐标: ['50里', 0, '10步']}), station('B', 300),
], true);

checkJourney('远处赤壁渡船不影响洛阳至成都的行程', '洛阳', '成都', [
  station('洛阳', 0, road('长安')), station('长安', 300, road('成都'), road('赤壁')), station('成都', 600),
  place('赤壁', {坐标: ['300里', '-300里'], 通道: [{目标: '乌林', 方式: '渡船'}]}),
  place('乌林', {坐标: ['301里', '-300里']}),
], true);

checkJourney('沿途逆向单向传送不能豁免正向行程', '远港2', '远港', [
  station('远港2', 0, road('码头区')), station('码头区', 100, road('上城')), station('上城', 200, road('灯塔')),
  station('灯塔', 300, road('远港'), teleport('码头区')), station('远港', 400),
], true);

checkJourney('末段一里渡船不能豁免前段二百里官道', 'A', 'B', [
  station('A', 0, {...road('P'), 双向: false}), station('P', 200, {目标: 'B', 方式: '渡船', 双向: false}), station('B', 201),
], true);

for (const last of [8, 17, 18]) {
  checkJourney(`多跳传送前后官道合计 ${8 + last} 里，按等效距离判断一天窗口`, 'A', 'B', [
    station('A', 0, road('P')), station('P', 8, teleport('Q')), station('Q', 150, teleport('R')),
    station('R', 300, road('B')), station('B', 300 + last),
  ], last > 17);
}
