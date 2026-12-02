import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {collectProgram, digestEntries} from '../../adapter/manifest.mjs';
import {parseYaml, stringifyYaml} from '../../core/yaml.mjs';
import {loadBrowserEngineBundle, readDirectoryAsBundle, REPO_ROOT} from './helpers/load-browser-engine.mjs';

const fixture = path.join(REPO_ROOT, 'test/fixtures/雾港');
const worldbookHash = '31745ccbec62ec3a775c33ff64cff7f72030aa3b0bd6325072a8cca8dba5988e';
const programFingerprint = digestEntries(await collectProgram(REPO_ROOT));

function entry(path, content) {
  return {path, content, sha256: createHash('sha256').update(content).digest('hex'), size: Buffer.byteLength(content)};
}

function loadEngine(module, bundle) {
  const engine = module.createStudioEngine();
  engine.loadDirectoryBundle(bundle);
  return engine;
}

test('A3 Windows 工作区路径显示正确，默认卡名净化且可移植', async () => {
  const module = await loadBrowserEngineBundle();
  const bundle = await readDirectoryAsBundle(fixture);
  bundle.projectRoot = 'C:\\Users\\Alice\\三国';
  bundle.worldbookPath = bundle.projectRoot + '\\世界书';
  const face = bundle.files.find(file => file.path === '卡面.yaml');
  const faceYaml = parseYaml(face.content);
  const engine = loadEngine(module, bundle);
  const workspace = await engine.getWorkspace();
  assert.equal(workspace.rootPath, '三国');
  assert.equal(workspace.worldbookPath, '三国/世界书');

  for (const [name, expected] of [
    [' Re:Zero? / .. / CON. ', 'Re_Zero_ _ .. _ CON.json'],
    ['CON', 'worldbook-card.json'],
    ['com1.txt', 'worldbook-card.json'],
    ['LPT²', 'worldbook-card.json'],
    ['..', 'worldbook-card.json'],
    ['雾'.repeat(100), '雾'.repeat(83) + '.json'],
  ]) {
    engine.loadDirectoryBundle({...bundle, files: bundle.files.map(file =>
      file === face ? entry(file.path, stringifyYaml({...faceYaml, 名称: name})) : file,
    )});
    assert.equal((await engine.packCardInMemory()).defaultFileName, expected);
  }
});

test('A4 静态检查通过但抽样有档案冲突时，Studio 打包拒绝', async () => {
  const module = await loadBrowserEngineBundle();
  const bundle = await readDirectoryAsBundle(fixture);
  const group = bundle.files.find(file => file.path === '世界书/角色/灯塔学徒/角色组.yaml');
  const yaml = parseYaml(group.content);
  delete yaml.档案.find(profile => profile.档案ID === '林澜·守塔期').前置档案;
  bundle.files[bundle.files.indexOf(group)] = entry(group.path, stringifyYaml(yaml));

  const engine = loadEngine(module, bundle);
  assert.equal((await engine.runCheck()).passed, true);
  await assert.rejects(engine.packCardInMemory(), /抽样\.档案冲突/u);
});

test('A4 打包使用调用时的世界书与主题，即使后台随后更新两者', async () => {
  const module = await loadBrowserEngineBundle();
  const bundle = await readDirectoryAsBundle(fixture);
  const original = '.ygg-panel[data-ygg-theme="harbor-ink"] { border-radius: 4px; }';
  const themePath = '外观/样式.css';
  bundle.files = bundle.files.filter(file => file.path !== themePath);
  bundle.files.push(entry('外观/主题.yaml', 'id: harbor-ink\nname: 雾港墨痕\nbase: classic\n'), entry(themePath, original));
  const engine = loadEngine(module, bundle);
  const packed = engine.packCardInMemory();

  const worldbook = bundle.files.find(file => file.path.startsWith('世界书/') && file.path.endsWith('.yaml'));
  engine.applyChangedFiles({
    updated: [entry(worldbook.path, 'malformed: [\n'), entry(themePath, '/* 修改后主题 */')],
    removed: [],
    hasFace: true,
    hasAppearance: true,
    hasSettings: bundle.hasSettings,
    requiresFullReload: false,
  });

  const result = await packed;
  assert.equal(result.manifest.世界书哈希, worldbookHash);
  const restored = await module.prepareUnpackFromCardBytes(Buffer.from(result.cardJsonText), '/card.json');
  assert.equal(restored.files.find(file => file.path === themePath)?.content, original);
  assert.equal((await engine.runCheck()).passed, false);
});

test('A4 出处与暂存清单仅参与检查及原台词统计，雾港哈希和指纹保持基线', async () => {
  const module = await loadBrowserEngineBundle();
  const bundle = await readDirectoryAsBundle(fixture);
  const sourcePath = '作者资料/出处/雾港.yaml';
  const source = await fs.readFile(path.join(fixture, sourcePath), 'utf8');
  const pendingPath = '作者资料/暂存/暂存清单.yaml';
  const engine = loadEngine(module, bundle);
  assert.equal((await engine.getViewSnapshot()).台词统计.总计.原台词数, 0);

  const privateNote = 'PRIVATE_AUX_NOTE_NEVER_PACK';
  bundle.authorAuxFiles = [
    entry(sourcePath, source),
    entry(pendingPath, '- 备注: ' + privateNote + '\n'),
    entry('作者资料/私密草稿.yaml', privateNote),
  ];
  engine.loadDirectoryBundle(bundle);
  assert.equal((await engine.runCheck()).errors, 0);
  const view = await engine.getViewSnapshot();
  assert.equal(view.台词统计.总计.原台词数, 1);
  assert.equal(view.元数据.暂存.文件, pendingPath);
  assert.equal(view.元数据.暂存.数量, 1);
  assert.throws(() => engine.readFile(sourcePath), {code: 'file.not_found'});

  const packed = await engine.packCardInMemory();
  assert.equal(packed.programFiles, 41);
  assert.equal(packed.manifest.世界书哈希, worldbookHash);
  assert.equal(packed.manifest.程序指纹, programFingerprint);
  for (const marker of ['/作者资料/', sourcePath, pendingPath, privateNote]) {
    assert.equal(packed.cardJsonText.includes(marker), false, marker);
  }
  console.log('雾港世界书哈希', packed.manifest.世界书哈希);
  console.log('雾港程序指纹', packed.manifest.程序指纹);

  bundle.authorAuxFiles = [entry(sourcePath, source + '\n- 事件ID: 不存在的测试事件\n  来源: 测试\n')];
  engine.loadDirectoryBundle(bundle);
  const check = await engine.runCheck();
  assert.ok(check.issues.some(issue => issue.规则 === '出处.引用'
    && /#\d+$/.test(issue.文件) && issue.项目路径 === null));
  await assert.rejects(engine.packCardInMemory(), /出处\.引用/u);

  engine.loadDirectoryBundle({...bundle, files: bundle.files.filter(file => !file.path.startsWith('世界书/角色/'))});
  const missing = (await engine.runCheck()).issues.find(issue => issue.规则 === '目录.缺少固定根' && issue.文件 === '角色');
  assert.equal(missing?.项目路径, null);
});

test('A4 历史卡中的 .gitkeep 可通过 Studio 卡片校验并交给原生解包', async () => {
  const module = await loadBrowserEngineBundle();
  const bundle = await readDirectoryAsBundle(fixture);
  const historicalPath = '世界书/角色/.gitkeep';
  bundle.files.push(entry(historicalPath, ''));
  const engine = loadEngine(module, bundle);
  const packed = await engine.packCardInMemory();
  const unpack = await module.prepareUnpackFromCardBytes(Buffer.from(packed.cardJsonText), '/historical.json');
  assert.equal(unpack.worldbookHash, packed.manifest.世界书哈希);
  assert.ok(unpack.files.some(file => file.path === historicalPath && file.content === ''));
  assert.ok(unpack.files.some(file => file.path === '卡面.yaml'));
});

test('A4 zlib 输出恰好 32 MiB 可读取，再多一个字节立即拒绝', async () => {
  const {zlibShim} = await loadBrowserEngineBundle();
  const limit = 32 * 1024 * 1024;
  const input = Buffer.alloc(limit + 1, 0x61);
  const accepted = zlibShim.inflateSync(deflateSync(input.subarray(0, limit)));
  assert.equal(accepted.length, limit);
  assert.equal(accepted[0], 0x61);
  assert.equal(accepted.at(-1), 0x61);
  assert.throws(() => zlibShim.inflateSync(deflateSync(input)), /超过 32 MiB/u);
});
