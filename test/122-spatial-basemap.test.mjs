import {test, assert, fs, path, fixture, edit, write, port, lighthouse, district, project} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {buildSpatialGraph} from '../core/spatial.mjs';
import {
  BASEMAP_THEME_TOKENS,
  calibrateBasemapBounds,
  computeLayerBasemapCanvas,
  formatBasemapBounds,
  parseBasemapMeta,
} from '../core/spatial-basemap.mjs';
import {runCli} from '../cli/ygg.mjs';
import {collectProgram, digestEntries} from '../adapter/manifest.mjs';

const EXPECTED_PROGRAM_FINGERPRINT =
  'de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd';

const spatialDecl = {
  基准单位: '步',
  单位换算: {步: 1, 丈: 2, 里: 300},
  时间基准: '日',
  行程速率: {步行: '20里/日', 骑行: '100里/日'},
  默认行程: '步行',
  地形系数: {官道: 0.8, 山路: 1.5},
};

async function setupSpatialWorld(t) {
  const root = await fixture(t);
  await write(root, '设定/空间.yaml', spatialDecl);
  await edit(root, port, data => Object.assign(data, {坐标: ['0里', '0里']}));
  await edit(root, district, data => Object.assign(data, {坐标: ['100里', '50里']}));
  await edit(root, lighthouse, data =>
    Object.assign(data, {
      坐标: ['-50里', '-25里', '6步'],
      通道: [{目标: '码头区', 地形: '官道', 双向: true}],
    }),
  );
  // 增加一个同层子地点与一个独立空间节点
  await write(root, '地点/雾港/上城/北塔.txt', {
    名称: '北塔',
    类型: '地标',
    概况: '城北瞭望高塔。',
    坐标: ['20里', '40里'],
  });
  await write(root, '地点/雾港/上城/南门.txt', {
    名称: '南门',
    类型: '地标',
    概况: '上城南门。',
    坐标: ['-20里', '-40里'],
    通道: [{目标: '北塔', 地形: '官道', 双向: true}],
  });
  await write(root, '地点/秘境/秘境.txt', {
    名称: '幻雾秘境',
    类型: '区域',
    概况: '海雾深处的独立秘境。',
    独立空间: true,
    坐标: ['0里', '0里'],
  });
  await write(root, '地点/秘境/灵泉.txt', {
    名称: '灵泉',
    类型: '地标',
    概况: '秘境中心的灵泉。',
    坐标: ['10里', '20里'],
  });
  await write(root, '地点/秘境/古碑.txt', {
    名称: '古碑',
    类型: '地标',
    概况: '秘境西侧的石碑。',
    坐标: ['-30里', '-10里'],
  });
  return root;
}

async function runMapCli(...args) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(['map', ...args], {
    stdout: {write: v => { stdout += v; }},
    stderr: {write: v => { stderr += v; }},
  });
  let data = null;
  if (args.includes('--json') && stdout.trim()) {
    data = JSON.parse(stdout);
  }
  return {code, stdout, stderr, data};
}

test('66 文件酒馆程序指纹严格守恒且 core/spatial-basemap.mjs 零 node:* 且不进入闭包', async () => {
  const source = await fs.readFile(path.resolve(project, 'core/spatial-basemap.mjs'), 'utf8');
  assert.doesNotMatch(source, /\bnode:/u);
  assert.doesNotMatch(source, /\brequire\s*\(/u);

  const program = await collectProgram(project);
  assert.equal(program.length, 66);
  assert.equal(digestEntries(program), EXPECTED_PROGRAM_FINGERPRINT);
  assert.equal(
    program.some(entry => entry.路径 === 'core/spatial-basemap.mjs' || entry.路径 === 'cli/map.mjs'),
    false,
  );
});

test('parseBasemapMeta 校验合法与非法底图元数据', () => {
  assert.equal(parseBasemapMeta(null, spatialDecl), null);
  assert.equal(parseBasemapMeta(undefined, spatialDecl), null);

  const ok = parseBasemapMeta({文件: 'sub/天下.svg', 范围: ['-100里', '-50里', '100里', '50里']}, spatialDecl);
  assert.equal(ok.valid, true);
  assert.equal(ok.error, null);
  assert.equal(ok.file, 'sub/天下.svg');
  assert.deepEqual(ok.boundsBase, [-30000, -15000, 30000, 15000]);

  const okPng = parseBasemapMeta({文件: 'map.PNG', 范围: [0, 0, 100, 200]}, null);
  assert.equal(okPng.valid, true);
  assert.deepEqual(okPng.boundsBase, [0, 0, 100, 200]);

  for (const bad of [
    'not-a-map',
    {文件: 'a.svg'},
    {文件: 'a.svg', 范围: [0, 0, 10, 10], 额外: 1},
    {文件: '../escape.svg', 范围: [0, 0, 10, 10]},
    {文件: '/abs.svg', 范围: [0, 0, 10, 10]},
    {文件: 'C:\\win.svg', 范围: [0, 0, 10, 10]},
    {文件: 'dir\\a.svg', 范围: [0, 0, 10, 10]},
    {文件: '.hidden.svg', 范围: [0, 0, 10, 10]},
    {文件: 'bad.gif', 范围: [0, 0, 10, 10]},
    {文件: 'a.svg', 范围: [0, 0, 10]},
    {文件: 'a.svg', 范围: [10, 0, 10, 10]},
    {文件: 'a.svg', 范围: [0, 20, 10, 10]},
    {文件: 'a.svg', 范围: ['10未知单位', 0, 10, 10]},
  ]) {
    const res = parseBasemapMeta(bad, spatialDecl);
    assert.equal(res.valid, false, `预期拦截：${JSON.stringify(bad)}`);
    assert.equal(res.boundsBase, null);
    assert.ok(res.error);
  }
});

test('computeLayerBasemapCanvas 精确计算世界根层、嵌套子层、独立空间、既有底图复用与 Y 轴翻转', async t => {
  const root = await setupSpatialWorld(t);
  const {catalog, decl} = await compileWorldbook(root, {fs, path});
  const graph = buildSpatialGraph(catalog, decl);

  // 1. 嵌套子层（上城）：北塔 (20里, 40里), 南门 (-20里, -40里)，默认 width=1000, padding=0.15
  const subCanvas = computeLayerBasemapCanvas(graph, {catalog, parentId: '上城'});
  assert.equal(subCanvas.targetLocationId, '上城');
  assert.equal(subCanvas.spaceId, '__world__');
  assert.equal(subCanvas.hasSpatialConfig, true);
  assert.equal(subCanvas.hasPositionedNodes, true);
  assert.equal(subCanvas.recommendedBasemapFile, '上城.svg');
  // spanX = 40里 = 12000步，padX = 1800步 -> [-7800, 7800]；spanY = 80里 = 24000步，padY = 3600步 -> [-15600, 15600]
  assert.deepEqual(subCanvas.boundsBase, [-7800, -15600, 7800, 15600]);
  assert.equal(subCanvas.viewBox.width, 1000);
  assert.equal(subCanvas.viewBox.height, 2000);
  assert.equal(subCanvas.viewBox.attr, '0 0 1000 2000');

  // 精确核验 svgX 与 svgY（Y 轴向下翻转精度 <= 1e-6），同时验证未定位节点 svgPos 为 null
  const [west, south, east, north] = subCanvas.boundsBase;
  for (const node of subCanvas.nodes) {
    if (!node.positioned) {
      assert.equal(node.svgPos, null);
      continue;
    }
    const expectedX = ((node.offset[0] - west) / (east - west)) * subCanvas.viewBox.width;
    const expectedY = ((north - node.offset[1]) / (north - south)) * subCanvas.viewBox.height;
    assert.ok(Math.abs(node.svgPos[0] - expectedX) <= 1e-6);
    assert.ok(Math.abs(node.svgPos[1] - expectedY) <= 1e-6);
  }
  const northTower = subCanvas.nodes.find(n => n.id === '北塔');
  const southGate = subCanvas.nodes.find(n => n.id === '南门');
  assert.ok(northTower.svgPos[1] < southGate.svgPos[1], '北方节点 svgY 须更小');
  assert.ok(northTower.svgPos[0] > southGate.svgPos[0], '东方节点 svgX 须更大');
  assert.equal(subCanvas.edges.length, 1);
  assert.ok(subCanvas.edges[0].fromSvgPos && subCanvas.edges[0].toSvgPos);
  assert.deepEqual(subCanvas.themeTokens, BASEMAP_THEME_TOKENS);

  // 2. 自定义 width / height / paddingRatio / bounds
  const custom = computeLayerBasemapCanvas(graph, {
    catalog,
    parentId: '上城',
    width: 1200,
    height: 800,
    bounds: ['-100里', '-100里', '100里', '100里'],
  });
  assert.equal(custom.viewBox.width, 1200);
  assert.equal(custom.viewBox.height, 800);
  const nt2 = custom.nodes.find(n => n.id === '北塔');
  // x = 20里 in [-100, 100] -> 0.6 * 1200 = 720; y = 40里 in [-100, 100] -> (100-40)/200 * 800 = 240
  assert.ok(Math.abs(nt2.svgPos[0] - 720) <= 1e-6);
  assert.ok(Math.abs(nt2.svgPos[1] - 240) <= 1e-6);

  // 3. 独立空间（秘境）
  const realm = computeLayerBasemapCanvas(graph, {catalog, parentId: '秘境'});
  assert.equal(realm.targetLocationId, '秘境');
  assert.equal(realm.spaceId, '秘境');
  assert.deepEqual(
    realm.nodes.map(n => n.id),
    ['古碑', '灵泉'],
  );

  // 4. 既有合法底图范围复用（世界根）
  await write(root, '地点/地点.txt', {
    概况: '全书地点总览。',
    底图: {文件: '天下.svg', 范围: ['-200里', '-100里', '200里', '100里']},
  });
  const compiled2 = await compileWorldbook(root, {fs, path});
  const graph2 = buildSpatialGraph(compiled2.catalog, compiled2.decl);
  const rootCanvas = computeLayerBasemapCanvas(graph2, {catalog: compiled2.catalog});
  assert.equal(rootCanvas.targetLocationId, null);
  assert.equal(rootCanvas.targetFile, '地点/地点.txt');
  assert.equal(rootCanvas.existingBasemap.valid, true);
  assert.deepEqual(rootCanvas.boundsBase, [-60000, -30000, 60000, 30000]);
  assert.equal(rootCanvas.viewBox.width, 1000);
  assert.equal(rootCanvas.viewBox.height, 500);

  // 5. 无定位节点兜底
  const emptyRoot = await fixture(t);
  const compiledEmpty = await compileWorldbook(emptyRoot, {fs, path});
  const graphEmpty = buildSpatialGraph(compiledEmpty.catalog, compiledEmpty.decl);
  const emptyCanvas = computeLayerBasemapCanvas(graphEmpty, {catalog: compiledEmpty.catalog});
  assert.equal(emptyCanvas.hasPositionedNodes, false);
  assert.equal(emptyCanvas.boundsBase.length, 4);
  assert.ok(emptyCanvas.boundsBase[0] < emptyCanvas.boundsBase[2]);
  assert.ok(emptyCanvas.boundsBase[1] < emptyCanvas.boundsBase[3]);
  assert.equal(formatBasemapBounds([-100, -50, 100, 50], null).join(','), '-100,-50,100,50');
});

test('calibrateBasemapBounds 覆盖两点校准（精确/共线/倾斜残差/反向与重合拦截）与标尺校准', () => {
  // 1. 精确反算：1000x600 图，boundsBase = [-200, -100, 300, 200] -> s = 0.5 base/px
  // px=200 -> worldX = -200 + 100 = -100; py=100 -> worldY = 200 - 50 = 150
  // px=800 -> worldX = -200 + 400 = 200;  py=500 -> worldY = 200 - 250 = -50
  const exact = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 600,
    anchorA: {px: 200, py: 100, worldX: -100, worldY: 150},
    anchorB: {px: 800, py: 500, worldX: 200, worldY: -50},
  });
  assert.equal(exact.ok, true);
  assert.ok(Math.abs(exact.scaleBasePerPx - 0.5) <= 1e-9);
  assert.ok(exact.maxErrorBase <= 1e-9);
  assert.deepEqual(exact.boundsBase, [-200, -100, 300, 200]);

  // 2. 水平共线 & 垂直共线
  const horiz = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 500,
    anchorA: {px: 100, py: 250, worldX: -400, worldY: 0},
    anchorB: {px: 900, py: 250, worldX: 400, worldY: 0},
  });
  assert.equal(horiz.ok, true);
  assert.deepEqual(horiz.boundsBase, [-500, -250, 500, 250]);
  assert.ok(horiz.maxErrorBase <= 1e-9);

  const vert = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 400,
    imageHeight: 1000,
    anchorA: {px: 200, py: 100, worldX: 0, worldY: 400},
    anchorB: {px: 200, py: 900, worldX: 0, worldY: -400},
  });
  assert.equal(vert.ok, true);
  assert.deepEqual(vert.boundsBase, [-200, -500, 200, 500]);
  assert.ok(vert.maxErrorBase <= 1e-9);

  // 3. 倾斜残差（略微偏离正北向）
  const skewed = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 1000,
    anchorA: {px: 100, py: 500, worldX: -400, worldY: 0},
    anchorB: {px: 900, py: 500, worldX: 400, worldY: 60},
  });
  assert.equal(skewed.ok, true);
  assert.ok(skewed.maxErrorBase > 0, '倾斜残差应大于 0');

  // 4. 东西反向拦截、南北反向拦截、像素过近与物理重合拦截
  const flippedEW = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 600,
    anchorA: {px: 200, py: 300, worldX: 100, worldY: 0},
    anchorB: {px: 800, py: 300, worldX: -100, worldY: 0},
  });
  assert.equal(flippedEW.ok, false);

  const flippedNS = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 600,
    anchorA: {px: 500, py: 100, worldX: 0, worldY: -100},
    anchorB: {px: 500, py: 500, worldX: 0, worldY: 100},
  });
  assert.equal(flippedNS.ok, false);

  const tooClose = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 600,
    anchorA: {px: 200, py: 200, worldX: 0, worldY: 0},
    anchorB: {px: 204, py: 203, worldX: 10, worldY: 10},
  });
  assert.equal(tooClose.ok, false);

  const sameWorld = calibrateBasemapBounds({
    mode: 'two_points',
    imageWidth: 1000,
    imageHeight: 600,
    anchorA: {px: 200, py: 200, worldX: 10, worldY: 10},
    anchorB: {px: 600, py: 400, worldX: 10, worldY: 10},
  });
  assert.equal(sameWorld.ok, false);

  // 5. 标尺校准与非法距离拦截
  const ruler = calibrateBasemapBounds({
    mode: 'ruler',
    imageWidth: 1000,
    imageHeight: 500,
    pointA: {px: 100, py: 250},
    pointB: {px: 300, py: 250},
    knownDistanceBase: 6000,
    centerWorldX: 1000,
    centerWorldY: -500,
  });
  assert.equal(ruler.ok, true);
  // s = 6000 / 200 = 30 -> halfW = 15000, halfH = 7500
  assert.deepEqual(ruler.boundsBase, [-14000, -8000, 16000, 7000]);

  const badRulerDist = calibrateBasemapBounds({
    mode: 'ruler',
    imageWidth: 1000,
    imageHeight: 500,
    pointA: {px: 100, py: 250},
    pointB: {px: 300, py: 250},
    knownDistanceBase: 0,
  });
  assert.equal(badRulerDist.ok, false);

  const badRulerPx = calibrateBasemapBounds({
    mode: 'ruler',
    imageWidth: 1000,
    imageHeight: 500,
    pointA: {px: 100, py: 250},
    pointB: {px: 103, py: 252},
    knownDistanceBase: 100,
  });
  assert.equal(badRulerPx.ok, false);
});

test('ygg map canvas 与 ygg map validate-svg 文本/JSON 输出及退出码', async t => {
  const root = await setupSpatialWorld(t);

  // --help
  assert.equal((await runMapCli('canvas', '--help')).code, 0);
  assert.equal((await runMapCli('validate-svg', '-h')).code, 0);

  // canvas 文本与 JSON
  const textRes = await runMapCli('canvas', root, '上城', '--width', '800', '--padding', '0.2');
  assert.equal(textRes.code, 0, textRes.stderr);
  assert.match(textRes.stdout, /目标层：上城/u);
  assert.match(textRes.stdout, /viewBox：0 0 800/u);
  assert.match(textRes.stdout, /北塔/u);

  const jsonRes = await runMapCli('canvas', root, '上城', '--width', '1000', '--height', '1200', '--json');
  assert.equal(jsonRes.code, 0, jsonRes.stderr);
  assert.deepEqual(jsonRes.data.异常, []);
  assert.equal(jsonRes.data.targetLocationId, '上城');
  assert.equal(jsonRes.data.viewBox.width, 1000);
  assert.equal(jsonRes.data.viewBox.height, 1200);
  assert.ok(jsonRes.data.nodes.some(n => n.id === '北塔'));
  assert.ok(jsonRes.data.nodes.some(n => n.id === '南门'));

  // canvas 错误参数与不存在父地点
  const badWidth = await runMapCli('canvas', root, '--width', '50', '--json');
  assert.equal(badWidth.code, 1);
  assert.equal(badWidth.data.异常[0].规则, '地图.参数');

  const missingParent = await runMapCli('canvas', root, '不存在地点', '--json');
  assert.equal(missingParent.code, 1);
  assert.equal(missingParent.data.异常[0].规则, '地图.地点');

  // validate-svg 合法与危险 SVG
  const mapDir = path.join(path.dirname(root), '地图');
  await fs.mkdir(mapDir, {recursive: true});
  const safeSvgPath = path.join(mapDir, 'safe.svg');
  const unsafeSvgPath = path.join(mapDir, 'unsafe.svg');
  await fs.writeFile(
    safeSvgPath,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="var(--ygg-paper, #F7F4EE)"/></svg>',
  );
  await fs.writeFile(
    unsafeSvgPath,
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="evil()"/></svg>',
  );

  const safeText = await runMapCli('validate-svg', safeSvgPath);
  assert.equal(safeText.code, 0, safeText.stderr);
  assert.match(safeText.stdout, /通过/u);

  const safeJson = await runMapCli('validate-svg', safeSvgPath, '--json');
  assert.equal(safeJson.code, 0);
  assert.equal(safeJson.data.合法, true);
  assert.deepEqual(safeJson.data.错误, []);
  assert.deepEqual(safeJson.data.异常, []);

  const unsafeText = await runMapCli('validate-svg', unsafeSvgPath);
  assert.equal(unsafeText.code, 1);
  assert.match(unsafeText.stderr, /地图\.SVG安全/u);

  const unsafeJson = await runMapCli('validate-svg', unsafeSvgPath, '--json');
  assert.equal(unsafeJson.code, 1);
  assert.equal(unsafeJson.data.合法, false);
  assert.ok(unsafeJson.data.错误.length >= 2);
  assert.equal(unsafeJson.data.异常[0].规则, '地图.SVG安全');
});
