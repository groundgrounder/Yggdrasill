import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {test, assert, fs, path, fixture, edit, write, port, lighthouse, district, project} from './helpers.mjs';
import {loadRouter, route, renderContext, timelineEnd} from '../core/index.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {runCli} from '../cli/ygg.mjs';
import {readWorldbookFiles} from '../cli/novel/fs.mjs';

const map = {文件: '图.svg', 范围: [0, 0, 1, 1]};
const raw = {基准单位: '步', 单位换算: {步: 1, 里: 300}, 时间基准: '日', 行程速率: {步行: '20里/日', 骑行: '100里/日'},
  默认行程: '步行', 地形系数: {官道: 0.8}};

async function setup(t) {
  const root = await fixture(t);
  await write(root, '地点/地点.txt', {底图: map});
  await write(root, '设定/空间.yaml', raw);
  await edit(root, port, data => Object.assign(data, {坐标: [1, 1], 底图: map}));
  await edit(root, lighthouse, data => Object.assign(data, {坐标: [0, 0], 独立空间: false, 底图: map,
    通道: [{目标: '码头区', 地形: '官道', 方式: '车渡'}, '上城']}));
  await edit(root, district, data => { data.坐标 = ['-180里', 0, 6]; });
  return root;
}

async function scene(root, id) {
  const {protocol, router} = await loadRouter(root, {fs, path});
  const state = protocol.seal({开局时间: timelineEnd(router.catalog, router.decl)});
  state.世界.当前地点 = {地标: id ?? router.catalog.entries.地点.at(-1).id, 场景: '街头'};
  return {router, state};
}

// ce33166，在时间轴末尾封卷，取目录最后一处地点。依次锁定上下文、审计、渲染与检查输出。
test('test/fixtures/雾港/世界书 未声明空间时逐字节一致', async () => {
  const expected = [
    '726fa82735e142c6cde5d0eae42781eb4bb366e053bacb791f576dbf7eed52aa',
    'd3fcd90a848757df094b96c5ef2593fdf98ac52cc2c4eeb441d02c0237bd308d',
    'ade977d7d7b8c1557bef6dd27290ef55b41ec9ec5afe45f130d07ecb3cc51db8',
    '4e67c3b21540b09c2fa2a9db1f32ce0ea99298b9169ba9b0953a4850d31059a3',
  ];
  const root = path.resolve(project, 'test/fixtures/雾港/世界书');
  const {router, state} = await scene(root);
  const {context, audit} = route(router, state, []);
  const values = [context, audit, renderContext(context), await checkWorldbook(root)];
  assert.deepEqual(values.map(v => createHash('sha256').update(JSON.stringify(v)).digest('hex')), expected);
});

test('examples/three-kingdoms/worldbook 空间配置、CLI 查询、底图校验与路由切片正例契约', async () => {
  const root = path.resolve(project, 'examples/three-kingdoms/worldbook');
  const mapsDir = path.resolve(project, 'examples/three-kingdoms/maps');
  const {router, state} = await scene(root, '洛阳');
  assert.equal(router.spatial.hasAnySpatialFields, true);
  assert.equal(router.spatial.hasSpatialRouting, true);
  assert.equal(router.spatial.spatial?.基准单位, '步');
  assert.equal(router.spatial.spatial?.时间基准, '日');

  const {context} = route(router, state, []);
  const locsJson = JSON.stringify(context.条目.地点);
  assert.match(locsJson, /"空间切片":/u);
  assert.doesNotMatch(locsJson, /"坐标":|"独立空间":|"通道":|"底图":/u);

  const tree = await cli('tree', root, '--json');
  assert.equal(tree.code, 0, tree.stderr);
  assert.equal(tree.data.根底图?.文件, '天下.svg');
  assert.equal(tree.data.节点.length, 65);
  assert.deepEqual(
    tree.data.节点.filter(n => !n.parentId && n.positioned).map(n => n.id).sort(),
    ['并州', '幽州', '冀州', '司隶', '兖州', '西凉', '荆州', '豫州', '青州'].sort(),
  );
  assert.equal(tree.data.节点.filter(n => !n.parentId && !n.positioned).length, 3);

  const distZhuo = await cli('distance', root, '涿县', '洛阳', '--json');
  assert.equal(distZhuo.code, 0, distZhuo.stderr);
  assert.equal(distZhuo.data.同空间, true);
  assert.ok(distZhuo.data.直线?.bearing);
  assert.ok(distZhuo.data.通道路径?.reachable);
  assert.ok(distZhuo.data.通道路径?.travelTimes.length >= 4);

  const distXiliang = await cli('distance', root, '洛阳', '西凉', '--json');
  assert.equal(distXiliang.code, 0, distXiliang.stderr);
  assert.equal(distXiliang.data.同空间, true);
  assert.ok(distXiliang.data.通道路径?.reachable);

  const slice = await cli('slice', root, '洛阳', '--json');
  assert.equal(slice.code, 0, slice.stderr);
  assert.doesNotMatch(slice.stdout, /"坐标":|"底图":/u);

  for (const args of [[], ['司隶'], ['幽州'], ['洛阳'], ['涿郡']]) {
    const cv = await cli('canvas', root, ...args, '--json');
    assert.equal(cv.code, 0, cv.stderr);
    assert.ok(cv.data.viewBox?.attr);
    assert.ok(cv.data.nodes.some(n => Array.isArray(n.svgPos)));
  }

  for (const svg of ['天下.svg', '司隶.svg', '幽州.svg', '洛阳.svg', '涿郡.svg']) {
    const v = await cli('validate-svg', path.join(mapsDir, svg), '--json');
    assert.equal(v.code, 0, v.stderr);
    assert.equal(v.data.合法, true);
    assert.deepEqual(v.data.错误, []);
  }
});

test('路由剥离原始字段和空说明，预算依次保留、去掉角色分布、略过切片', async t => {
  const {router, state} = await scene(await setup(t), '灯塔');
  state.角色.秦守 = {...state.角色.秦守, 存亡: '存续', 所在: '码头区', 在场: false};
  const render = limit => route({...router, settings: {...router.settings, 条目字符: {地点: limit, 默认: 1500}}}, state, []);
  const {context, audit} = render(2000);
  const items = context.条目.地点, log = audit.条目.地点;
  assert.doesNotMatch(JSON.stringify(items), /坐标|独立空间|通道|底图|"说明":"地点"/u);
  assert.match(items.at(-1).空间切片.角色分布.join(), /秦守/u);
  assert.equal(log.选入.at(-1).理由, '空间切片');
  assert.equal(log.字符, items.reduce((sum, item) => sum + [...JSON.stringify(item)].length, 0));
  assert.equal(render(log.字符 - 1).context.条目.地点.at(-1).空间切片.角色分布, undefined);
  assert.deepEqual(render(log.字符 - log.选入.at(-1).字符).audit.条目.地点.略过.at(-1), {条目ID: '空间切片', 原因: '超出字符'});
  delete state.世界.当前地点;
  assert.doesNotMatch(JSON.stringify(render(2000).context), /空间切片/u);
});

test('单独声明底图不触发路由，纯数字坐标可以触发', async t => {
  const root = await fixture(t);
  await write(root, '地点/地点.txt', {底图: map});
  for (const enabled of [false, true]) {
    if (enabled) await edit(root, port, data => { data.坐标 = [1,2]; });
    const {router, state} = await scene(root, '雾港');
    assert.equal(router.spatial.hasAnySpatialFields, true);
    assert.equal(router.spatial.hasSpatialRouting, enabled);
    const output = JSON.stringify(route(router, state, []).context);
    assert.equal(output.includes('空间切片'), enabled);
    assert.doesNotMatch(output, /底图|图.svg/u);
  }
});

async function cli(...args) {
  let stdout = '', stderr = '';
  const code = await runCli(['map', ...args], {stdout: {write: v => { stdout += v; }}, stderr: {write: v => { stderr += v; }}});
  return {code, stdout, stderr, data: args.includes('--json') ? JSON.parse(stdout) : null};
}

test('map 三种文本与 JSON，行程筛选、在场排除、封卷、世界线和状态文件', async t => {
  const root = await setup(t);
  const tree = await cli('tree', root, '--json');
  assert.deepEqual(Object.keys(tree.data), ['世界书','空间配置','根底图','空间分区','节点','通道边','异常']);
  assert.deepEqual(tree.data.根底图, map);
  assert.match((await cli('tree', root)).stdout, /灯塔.*底图.*全局.*通道/u);
  const args = ['distance', root, '灯塔', '码头区'];
  assert.match((await cli(...args)).stdout, /正西.*高 6 步.*步行.*骑行[\s\S]*官道.*车渡/u);
  const dist = await cli(...args, '--rate','步行','--json');
  assert.deepEqual(Object.keys(dist.data), ['世界书','起点','终点','同空间','直线','通道路径','摘要','异常']);
  assert.equal(dist.data.通道路径.travelTimes.length, 1);
  assert.doesNotMatch(dist.stdout, /骑行/u);
  const slice = ['slice',root,'码头区'];
  assert.match((await cli(...slice)).stdout, /秦守/u);
  const result = await cli(...slice,'--max-nearby','1','--present','秦守','--present','白棠','--json');
  assert.deepEqual(Object.keys(result.data), ['世界书','焦点地点','切片','文本','异常']);
  assert.equal(result.data.切片.邻近与出口.length, 1);
  assert.doesNotMatch(result.data.文本, /秦守|白棠/u);
  const {state} = await scene(root, '码头区');
  state.角色.秦守 = {所在: '灯塔', 存亡: '存续'};
  const file = path.resolve(root, '../本局.json'), bytes = JSON.stringify(state);
  await fs.writeFile(file, bytes);
  assert.match((await cli(...slice,'--state',file)).stdout, /秦守/u);
  assert.equal(await fs.readFile(file,'utf8'), bytes);
  state.角色.秦守.在场 = true;
  await fs.writeFile(file, JSON.stringify(state));
  const inScene = await cli(...slice, '--state', file);
  assert.equal(inScene.code, 0, inScene.stderr);
  assert.doesNotMatch(inScene.stdout, /秦守/u);
  await write(root, '历史/世界线/正史.yaml', {默认: true, 概述: '海面平静。'});
  for (const flags of [['--plan','码头少年'],['--time','潮历072年','--worldline','正史']]) {
    const response = await cli(...slice,...flags,'--json');
    assert.equal(response.code, 0, response.stderr);
    assert.deepEqual(response.data.异常, []);
  }
});

test('map 帮助及结构化错误', async t => {
  const root = await setup(t);
  for (const action of ['tree','distance','slice']) for (const flag of ['--help','-h'])
    assert.equal((await cli(action, flag)).code, 0);
  for (const [rule, ...args] of [['参数','bad'],['参数','tree',root,'--rate','x'],['参数','slice',root,'灯塔','--max-nearby','0'],
    ['参数','distance',root],['地点','slice',root,'未知'],['行程','distance',root,'灯塔','上城','--rate','飞'],
    ['本局','slice',root,'上城','--state','无.json'],['读取失败','tree',root+'/不存在']]) {
    const result = await cli(...args,'--json');
    assert.equal(result.code, 1);
    assert.ok(result.stderr.includes('地图.' + rule), result.stderr);
    assert.equal(result.data.异常[0].规则, '地图.' + rule);
  }
});

const execFileAsync = promisify(execFile);

test('嵌入式引擎挂载项目地图并检查 SVG', async t => {
  const root = await setup(t), {files} = await readWorldbookFiles(fs, path, path.dirname(root));
  const pureJsPath = path.resolve(project, 'client/rust/assets/ygg_pure.generated.js');
  try {
    await fs.access(pureJsPath);
  } catch {
    await execFileAsync(
      process.execPath,
      [path.resolve(project, 'client/scripts/prepare-engine.mjs')],
      {cwd: project},
    );
  }
  const sandbox = {structuredClone, TextEncoder, TextDecoder};
  runInNewContext(await fs.readFile(pureJsPath, 'utf8'), sandbox);
  const standard = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" ' +
    'xmlns:xlink="http://www.w3.org/1999/xlink"><rect id="a"/><use xlink:href="#a"/></svg>';
  for (const [svg, expected] of [[null,'空间.底图文件'],['<svg/>',null],[standard,null],
    ['<svg><script/></svg>','空间.SVG安全'], ['<svg xmlns="http://www.w3.org/1999/xhtml"/>','空间.SVG安全'],
    ["<svg><style>.a{background:image-set('//evil.com/a.png' 1x)}</style></svg>",'空间.SVG安全']]) {
    if (svg) files['地图/图.svg'] = svg;
    const {errors} = JSON.parse(await sandbox.__ygg.checkWorldbook(JSON.stringify(files), '{"sampling":false}'));
    assert.deepEqual([...new Set(errors.map(i => i.规则))], expected ? [expected] : []);
  }
});
