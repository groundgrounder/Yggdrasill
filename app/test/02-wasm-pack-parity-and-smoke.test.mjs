import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {collectProgram, digestEntries} from '../../adapter/manifest.mjs';
import {inspectCard, unpackCard} from '../../adapter/unpack.mjs';
import {mountCard} from '../../skills/ygg-playtest/scripts/mount-card.mjs';
import {
  loadBrowserEngineBundle,
  readDirectoryAsBundle,
  REPO_ROOT,
} from './helpers/load-browser-engine.mjs';

const EXPECTED_WUGANG_WORLDBOOK_HASH =
  '31745ccbec62ec3a775c33ff64cff7f72030aa3b0bd6325072a8cca8dba5988e';
const EXPECTED_PROGRAM_FINGERPRINT = digestEntries(await collectProgram(REPO_ROOT));
const SAMPLE_COMPATIBLE_FP = 'a'.repeat(64);

test('A3 零 Node esbuild-wasm 打包雾港：与 CLI 100% 哈希等价、unpack 无损往返及运行时挂载闭环', async () => {
  const mod = await loadBrowserEngineBundle();
  const engine = mod.createStudioEngine();

  // 1. 通过纯内存零 Node wasmPack 打包雾港（传入历史兼容指纹）
  const wugangBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'test/fixtures/雾港'));
  engine.loadDirectoryBundle(wugangBundle);
  const wasmPacked = await engine.packCardInMemory({compatible: [SAMPLE_COMPATIBLE_FP]});

  assert.equal(wasmPacked.worldbookFiles, 87);
  assert.equal(wasmPacked.programFiles, 64);
  assert.equal(wasmPacked.manifest.世界书哈希, EXPECTED_WUGANG_WORLDBOOK_HASH);
  assert.equal(wasmPacked.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
  assert.deepEqual(wasmPacked.manifest.兼容程序, [SAMPLE_COMPATIBLE_FP]);
  assert.ok(wasmPacked.scriptChars > 50_000);
  assert.equal(wasmPacked.cardJsonText.includes('/作者资料/'), false);

  // 2. 与根仓 CLI `node cli/ygg.mjs pack` 逐字对账
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-03-parity-'));
  try {
    const cliStdout = execFileSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'cli/ygg.mjs'),
        'pack',
        path.join(REPO_ROOT, 'test/fixtures/雾港'),
        '--compatible',
        SAMPLE_COMPATIBLE_FP,
      ],
      {cwd: REPO_ROOT, encoding: 'utf8'},
    );
    assert.ok(cliStdout.includes(EXPECTED_WUGANG_WORLDBOOK_HASH));
    assert.ok(cliStdout.includes(EXPECTED_PROGRAM_FINGERPRINT));

    const cardLineMatch = /^卡\s+(.+)$/m.exec(cliStdout);
    assert.ok(cardLineMatch, `CLI 输出应包含卡路径：${cliStdout}`);
    const cliCardPath = cardLineMatch[1].trim();
    const cliInspected = await inspectCard(cliCardPath);

    const wasmCardPath = path.join(tmpDir, 'wasm-wugang.json');
    await fs.writeFile(wasmCardPath, wasmPacked.cardJsonText, 'utf8');
    const wasmInspected = await inspectCard(wasmCardPath);

    assert.equal(wasmInspected.manifest.世界书哈希, cliInspected.manifest.世界书哈希);
    assert.equal(wasmInspected.manifest.程序指纹, cliInspected.manifest.程序指纹);
    assert.equal(wasmInspected.manifest.卡ID, cliInspected.manifest.卡ID);
    assert.equal(wasmInspected.manifest.卡版本, cliInspected.manifest.卡版本);
    assert.equal(wasmInspected.manifest.程序版本, cliInspected.manifest.程序版本);
    assert.deepEqual(wasmInspected.manifest.兼容程序, cliInspected.manifest.兼容程序);
    assert.deepEqual(wasmInspected.manifest.世界书文件, cliInspected.manifest.世界书文件);
    assert.deepEqual(wasmInspected.manifest.程序文件, cliInspected.manifest.程序文件);

    // 3. adapter/unpack.mjs 无损往返校验
    const unpackDir = path.join(tmpDir, 'unpacked');
    const unpacked = await unpackCard(wasmCardPath, unpackDir);
    const expectedWorldbookOnlyCount = cliInspected.manifest.世界书文件.filter(item =>
      item.路径.startsWith('/项目/世界书/'),
    ).length;
    assert.equal(unpacked.世界书哈希, EXPECTED_WUGANG_WORLDBOOK_HASH);
    assert.equal(unpacked.世界书文件数, expectedWorldbookOnlyCount);
    assert.equal(unpacked.异常.length, 0);

    // 4. 运行时挂载冒烟（直接执行 wasmPack 产出的内嵌 ESM 运行时脚本）
    const mounted = await mountCard(wasmCardPath);
    try {
      assert.equal(mounted.mode, 'hook');
      const {api} = mounted;
      assert.equal(api.manifest.世界书哈希, EXPECTED_WUGANG_WORLDBOOK_HASH);
      assert.equal(api.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
      assert.ok(api.catalog.events.length > 0);
      assert.ok(api.catalog.groups.length > 0);
      const sealed = api.seal(api.protocol, api.bundle.opening);
      const routed = api.route(api.router, sealed, []);
      const rendered = api.renderContext(routed.context);
      assert.equal(typeof rendered, 'string');
      assert.ok(rendered.length > 100);
      assert.ok(rendered.includes('<协议>'));
    } finally {
      mounted.cleanup();
    }
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A3 三国演义与多套外观主题打包校验：零 /作者资料/ 泄露与无损解包往返', async () => {
  const mod = await loadBrowserEngineBundle();
  const engine = mod.createStudioEngine();

  // 1. 公开示例 examples/三国演义 打包与校验
  const sanguoBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'examples/三国演义'));
  // 注入模拟 /作者资料/ 诱饵文件，验证严禁泄露进成品卡
  sanguoBundle.files.push({
    path: '作者资料/私密草稿.md',
    content: 'PRIVATE_DRAFT_SHOULD_NEVER_PACK',
    sha256: '0'.repeat(64),
    size: 31,
  });
  engine.loadDirectoryBundle(sanguoBundle);

  const packed = await engine.packCardInMemory();
  assert.equal(packed.programFiles, 64);
  assert.equal(packed.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
  assert.equal(packed.cardJsonText.includes('/作者资料/'), false);
  assert.equal(packed.cardJsonText.includes('PRIVATE_DRAFT_SHOULD_NEVER_PACK'), false);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-03-sanguo-'));
  try {
    const sgCardPath = path.join(tmpDir, 'sanguo.json');
    await fs.writeFile(sgCardPath, packed.cardJsonText, 'utf8');
    const inspected = await inspectCard(sgCardPath);
    assert.equal(inspected.cardInfo.主题数, 1);
    assert.equal(inspected.manifest.世界书哈希, packed.manifest.世界书哈希);

    // 2. 验证多套（3 套）外观主题打包、主题校验与 unpack 无损往返
    const multiThemeBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'test/fixtures/雾港'));
    multiThemeBundle.hasAppearance = true;
    const sampleThemes = [
      {id: 'harbor-ink', name: '雾港墨痕', base: 'classic', isDefault: true, css: '.ygg-panel[data-ygg-theme="harbor-ink"] { border-radius: 4px; }\n'},
      {id: 'harbor-brass', name: '灯塔黄铜', base: 'fantasy', isDefault: false, css: '.ygg-panel[data-ygg-theme="harbor-brass"] { border-radius: 6px; }\n'},
      {id: 'harbor-radar', name: '海雾雷达', base: 'cyber', isDefault: false, css: '.ygg-panel[data-ygg-theme="harbor-radar"] { border-radius: 2px; }\n'},
    ];
    for (const t of sampleThemes) {
      const yaml = `id: ${t.id}\nname: ${t.name}\nbase: ${t.base}\n${t.isDefault ? 'default: true\n' : ''}`;
      multiThemeBundle.files.push(
        {path: `外观/${t.id}/主题.yaml`, content: yaml, sha256: '1'.repeat(64), size: yaml.length},
        {path: `外观/${t.id}/样式.css`, content: t.css, sha256: '2'.repeat(64), size: t.css.length},
      );
    }

    const multiEngine = mod.createStudioEngine();
    multiEngine.loadDirectoryBundle(multiThemeBundle);
    const inspectedThemes = multiEngine.inspectThemes();
    assert.equal(inspectedThemes.ok, true);
    assert.equal(inspectedThemes.themes.length, 3);

    const multiPacked = await multiEngine.packCardInMemory();
    // 主题不污染世界书哈希！
    assert.equal(multiPacked.manifest.世界书哈希, EXPECTED_WUGANG_WORLDBOOK_HASH);

    const multiCardPath = path.join(tmpDir, 'multi-theme.json');
    await fs.writeFile(multiCardPath, multiPacked.cardJsonText, 'utf8');
    const multiUnpackDir = path.join(tmpDir, 'multi-unpacked');
    const multiUnpacked = await unpackCard(multiCardPath, multiUnpackDir);
    assert.equal(multiUnpacked.主题数, 3);
    assert.equal(multiUnpacked.世界书哈希, EXPECTED_WUGANG_WORLDBOOK_HASH);
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});
