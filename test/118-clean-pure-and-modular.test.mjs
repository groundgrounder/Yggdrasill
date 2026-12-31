import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {build} from 'esbuild';
import {collectProgram, digestEntries, importSpecifiers} from '../adapter/manifest.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {packCard} from '../adapter/pack.mjs';
import {parsePngCard, unpackCards} from '../adapter/st-unpack.mjs';
import {inspectCard} from '../adapter/unpack.mjs';
import {runPlay} from '../cli/play.mjs';
import {embedCardInPng} from '../core/sha256.mjs';
import {createTempPackRepo} from './helpers.mjs';

const execFileAsync = promisify(execFile);
const repo = fileURLToPath(new URL('..', import.meta.url));
const fogProject = path.join(repo, 'test/fixtures/雾港');
const EXPECTED_PROGRAM_FINGERPRINT = 'a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960';

async function makeTempDir(t, prefix = 'ygg-clean-test-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function listMjsFiles(dir, base = dir) {
  const results = [];
  for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...await listMjsFiles(full, base));
    else if (entry.isFile() && entry.name.endsWith('.mjs')) {
      results.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return results.sort();
}

async function loadFixtureIntoMemFiles(projectDir) {
  const table = {};
  async function walk(dir, prefix) {
    for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const key = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await walk(full, key);
      else if (entry.isFile()) table[key] = await fs.readFile(full, 'utf8');
    }
  }
  await walk(path.join(projectDir, '世界书'), '/项目/世界书');
  for (const extra of ['卡面.yaml', 'yggdrasill.yaml']) {
    try { table[`/项目/${extra}`] = await fs.readFile(path.join(projectDir, extra), 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return table;
}

function createWritableMemFs(initialFiles) {
  const store = {...initialFiles};
  const mem = () => createMemFs(store);
  return {
    store,
    fs: {
      readFile: (file, enc) => mem().readFile(file, enc),
      readdir: (dir, opts) => mem().readdir(dir, opts),
      async writeFile(file, content) {
        store[memPath.resolve(file)] = typeof content === 'string' ? content : new TextDecoder('utf-8').decode(content);
      },
      async unlink(file) {
        const key = memPath.resolve(file);
        if (!(key in store)) throw Object.assign(new Error(`ENOENT: ${key}`), {code: 'ENOENT'});
        delete store[key];
      },
    },
    path: memPath,
  };
}

test('纯 JS 内核静态扫描、零 alias 打包与完整 core/pure.mjs 内存实跑', async t => {
  const pureFiles = [
    'core/spatial.mjs', 'checker/rules/spatial.mjs',
    'core/format-core.mjs',
    'core/migrate-core.mjs',
    'core/context-preview-core.mjs',
    'core/project-status-core.mjs',
    'core/novel-format.mjs',
    'core/novel-engine.mjs',
    'core/novel-sync.mjs',
    'core/novel-export.mjs',
    'core/novel.mjs',
    'core/norms.mjs',
    'core/st-preset.mjs',
    'core/st-card-import.mjs',
    'core/st-card-merge.mjs',
    'core/pure.mjs',
  ];
  for (const rel of pureFiles) {
    const source = await fs.readFile(path.join(repo, rel), 'utf8');
    const specs = importSpecifiers(source);
    assert.ok(specs.every(spec => !spec.startsWith('node:')), `${rel} 不得导入 node:*：${specs.join(', ')}`);
    assert.doesNotMatch(source, /\b(?:process|Buffer)\s*\./u, `${rel} 不得直接依赖 process/Buffer`);
  }

  const pkg = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./pure'], './core/pure.mjs');

  const tmp = await makeTempDir(t);
  const memFiles = await loadFixtureIntoMemFiles(fogProject);

  // 1. 非 router 纯子集：0 alias / 0 shim 直接 esbuild 打包并在内存 FS 实跑
  const subsetEntry = path.join(tmp, 'subset-entry.mjs');
  await fs.writeFile(subsetEntry, [
    `export {formatWorldbookCore} from ${JSON.stringify(path.join(repo, 'core/format-core.mjs'))};`,
    `export {migrateWorldbookProfilesCore} from ${JSON.stringify(path.join(repo, 'core/migrate-core.mjs'))};`,
    `export {inspectProjectStatusCore} from ${JSON.stringify(path.join(repo, 'core/project-status-core.mjs'))};`,
    `export {checkWorldbookCore} from ${JSON.stringify(path.join(repo, 'checker/core.mjs'))};`,
  ].join('\n'));
  const subsetBuild = await build({
    absWorkingDir: repo,
    entryPoints: [subsetEntry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
  });
  const subsetText = subsetBuild.outputFiles[0].text;
  assert.doesNotMatch(subsetText, /(?:from\s*|import\s*[(]?)['"]node:|\brequire\(|\bprocess\./u);
  const subsetOut = path.join(tmp, 'subset-bundle.mjs');
  await fs.writeFile(subsetOut, subsetText);
  const subset = await import(pathToFileURL(subsetOut));

  const vfs = createWritableMemFs(memFiles);
  const checkRes = await subset.checkWorldbookCore('/项目/世界书', {fs: vfs.fs, path: vfs.path, sampling: false});
  assert.equal(checkRes.errors.length, 0);

  const fmtRes = await subset.formatWorldbookCore('/项目/世界书', {fs: vfs.fs, path: vfs.path, write: false});
  assert.equal(fmtRes.项目.异常, 0);
  assert.ok(fmtRes.项目.文件 > 20);

  const statusRes = await subset.inspectProjectStatusCore('/项目', {fs: vfs.fs, path: vfs.path});
  assert.equal(statusRes.静态检查.错误, 0);
  assert.equal(statusRes.各层.第5层.完成, true);

  const migrateRes = await subset.migrateWorldbookProfilesCore('/项目/世界书', {fs: vfs.fs, path: vfs.path, write: true});
  assert.ok(migrateRes.项目.已写入 > 0);
  assert.ok(migrateRes.项目.已删除 > 0);
  const afterMigrateCheck = await subset.checkWorldbookCore('/项目/世界书', {fs: vfs.fs, path: vfs.path, sampling: false});
  assert.equal(afterMigrateCheck.errors.length, 0);

  // 2. 完整 core/pure.mjs：仅单条 node:url alias 打包并实跑 previewContextCore + initSandboxSession
  const pureBuild = await build({
    absWorkingDir: repo,
    entryPoints: ['core/pure.mjs'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    alias: {'node:url': path.join(repo, 'adapter/node-url-shim.mjs')},
  });
  const pureText = pureBuild.outputFiles[0].text;
  assert.doesNotMatch(pureText, /(?:from\s*|import\s*[(]?)['"]node:|\brequire\(|\bprocess\./u);
  const pureOut = path.join(tmp, 'pure-bundle.mjs');
  await fs.writeFile(pureOut, pureText);
  const pure = await import(pathToFileURL(pureOut));

  const templates = Object.fromEntries(await Promise.all(
    pure.TEMPLATE_NAMES.map(async name => [name, await fs.readFile(path.join(repo, 'templates', `${name}.txt`), 'utf8')]),
  ));
  const vfs2 = createWritableMemFs(memFiles);
  const ctxRes = await pure.previewContextCore('/项目/世界书', {
    fs: vfs2.fs,
    path: vfs2.path,
    templates,
    方案: '码头少年',
    raw: true,
  });
  assert.ok(ctxRes.汇总.总字符 > 0);
  assert.match(ctxRes.正文, /<世界状态>/u);

  const sandbox = await pure.initSandboxSession({
    标题: '纯内存沙盒',
    开局时间: '纪元0001年01月01日',
    开场白: '海风吹过栈桥。',
  });
  assert.equal(sandbox.ok, true);
});

test('core/play 与 cli/play 模块化体积护栏及零 node:* 约束', async () => {
  const corePlayFiles = ['core/play.mjs', ...(await listMjsFiles(path.join(repo, 'core/play'), repo))];
  assert.ok(corePlayFiles.length >= 5, 'core/play/ 应拆分为多个内聚子模块');
  for (const rel of corePlayFiles) {
    const source = await fs.readFile(path.join(repo, rel), 'utf8');
    const lines = source.split('\n').length;
    assert.ok(lines <= 500, `${rel} 行数超限：${lines} > 500`);
    const specs = importSpecifiers(source);
    assert.ok(specs.every(spec => !spec.startsWith('node:')), `${rel} 不得导入 node:*`);
    assert.doesNotMatch(source, /\b(?:process|Buffer)\s*\./u, `${rel} 不得依赖 process/Buffer`);
  }

  const cliPlayFiles = ['cli/play.mjs', ...(await listMjsFiles(path.join(repo, 'cli/play'), repo))];
  assert.ok(cliPlayFiles.length >= 4, 'cli/play/ 应拆分为多个内聚子模块');
  for (const rel of cliPlayFiles) {
    const source = await fs.readFile(path.join(repo, rel), 'utf8');
    const lines = source.split('\n').length;
    assert.ok(lines <= 450, `${rel} 行数超限：${lines} > 450`);
  }

  const cliNovelFiles = ['cli/novel.mjs', ...(await listMjsFiles(path.join(repo, 'cli/novel'), repo))];
  assert.ok(cliNovelFiles.length >= 4, 'cli/novel/ 应拆分为多个内聚子模块');
  for (const rel of cliNovelFiles) {
    const source = await fs.readFile(path.join(repo, rel), 'utf8');
    const lines = source.split('\n').length;
    assert.ok(lines <= 450, `${rel} 行数超限：${lines} > 450`);
  }
});

test('全仓 cli/ 与 core/ 对 skills/ 的静态引用严格为 0', async () => {
  const targets = [
    ...(await listMjsFiles(path.join(repo, 'cli'), repo)),
    ...(await listMjsFiles(path.join(repo, 'core'), repo)),
  ];
  const violations = [];
  for (const rel of targets) {
    const source = await fs.readFile(path.join(repo, rel), 'utf8');
    for (const spec of importSpecifiers(source)) {
      if (spec.includes('skills/')) violations.push(`${rel} -> ${spec}`);
    }
    if (/skills\//u.test(source)) {
      // 确保动态路径拼接也不引用 skills/
      violations.push(`${rel} (string reference to skills/)`);
    }
  }
  assert.deepEqual(violations, []);
});

test('adapter/st-unpack.mjs 与 ygg play inspect 支持普通 ST PNG/JSON 卡与独立世界书', async t => {
  const tmp = await makeTempDir(t);
  const stCard = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '海雾旅人',
      creator: 'tester',
      character_version: '1.0',
      description: '一位在雾海航行的记录者。',
      personality: '沉稳、克制',
      scenario: '旧港码头的清晨',
      first_mes: '石堤上的灯塔刚熄灭最后一缕黄光。',
      alternate_greetings: ['海鸟掠过潮湿的桅杆。'],
      tags: ['奇幻', '航海'],
      character_book: {
        entries: [
          {uid: 1, comment: '旧港码头', keys: ['码头'], content: '旧港码头是远航船队的停泊地。', enabled: true, constant: true},
        ],
      },
    },
  };
  const standaloneLore = {
    entries: {
      '0': {uid: 10, comment: '潮汐灯塔', keys: ['灯塔'], content: '灯塔只在雾季夜间点亮。', enabled: true, constant: false},
    },
  };

  const jsonCardFile = path.join(tmp, 'traveler.json');
  const loreFile = path.join(tmp, 'extra-lore.json');
  const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const pngCardFile = path.join(tmp, 'traveler.png');
  await fs.writeFile(jsonCardFile, JSON.stringify(stCard, null, 2));
  await fs.writeFile(loreFile, JSON.stringify(standaloneLore, null, 2));
  await fs.writeFile(pngCardFile, embedCardInPng(cover, stCard));

  // parsePngCard 直接解析 PNG 角色卡
  const parsedPng = parsePngCard(await fs.readFile(pngCardFile));
  assert.equal(parsedPng.chunk, 'chara');
  assert.equal(parsedPng.raw.data.name, '海雾旅人');

  // unpackCards 合并 PNG 卡与独立世界书，并校验目录保护与符号链接防线
  const unpackOut = path.join(tmp, 'unpacked-st');
  const manifest = await unpackCards([pngCardFile, loreFile], unpackOut);
  assert.equal(manifest.card.name, '海雾旅人');
  assert.equal(manifest.counts.greetings, 2);
  assert.equal(manifest.counts.lorebook_total, 2);
  assert.ok(manifest.files.includes('card-core.md'));
  assert.ok(manifest.files.includes('greetings.md'));
  assert.ok(manifest.files.includes('lorebook/index.json'));
  assert.ok(manifest.files.includes('manifest.json'));

  await assert.rejects(() => unpackCards([pngCardFile], unpackOut), /输出目录非空/u);
  const forced = await unpackCards([jsonCardFile], unpackOut, {force: true});
  assert.equal(forced.counts.lorebook_total, 1);

  const symlinkInput = path.join(tmp, 'link.json');
  await fs.symlink(jsonCardFile, symlinkInput);
  await assert.rejects(() => unpackCards([symlinkInput], path.join(tmp, 'out-link')), /符号链接/u);

  // ygg play inspect 实跑普通 ST PNG 卡 + --lorebook + --out
  let stdout = '';
  let stderr = '';
  const cliOutDir = path.join(tmp, 'cli-inspect-out');
  const code = await runPlay(['inspect', pngCardFile, '--lorebook', loreFile, '--out', cliOutDir], {
    cwd: tmp,
    stdout: {write: s => { stdout += s; }},
    stderr: {write: s => { stderr += s; }},
  });
  assert.equal(code, 0, stderr);
  const inspected = JSON.parse(stdout);
  assert.equal(inspected.ok, true);
  assert.equal(inspected.kind, 'sillytavern');
  assert.equal(inspected.counts.lorebook_total, 2);
  assert.equal(inspected.out, cliOutDir);
});

test('adapter/pack.mjs 支持只读安装目录自动回退 cwd 与显式 outputDir，且移除 Nix patch', async t => {
  // 1. 核对 Nix 打包文件已清理 patch 与 skills 复制
  await assert.rejects(() => fs.access(path.join(repo, 'nix/ygg-pack-output.patch')));
  const yggNix = await fs.readFile(path.join(repo, 'nix/ygg.nix'), 'utf8');
  assert.doesNotMatch(yggNix, /ygg-pack-output\.patch/u);
  assert.doesNotMatch(yggNix, /\bskills\b/u);
  assert.doesNotMatch(yggNix, /\bview\b/u);
  const flakeNix = await fs.readFile(path.join(repo, 'flake.nix'), 'utf8');
  assert.doesNotMatch(flakeNix, /unpack-card\.mjs/u);
  assert.match(flakeNix, /"\$ygg" pack/u);
  assert.match(flakeNix, /"\$ygg" play inspect/u);

  // 2. 67 文件程序指纹严格不变
  const program = await collectProgram(repo);
  assert.equal(program.length, 67);
  assert.equal(digestEntries(program), EXPECTED_PROGRAM_FINGERPRINT);

  // 3. 显式 outputDir 打包
  const tmpRepo = await createTempPackRepo(t);
  const explicitOut = await makeTempDir(t, 'ygg-pack-explicit-');
  const log = [];
  const quiet = {write: s => log.push(s)};
  const explicitRes = await packCard({
    projectDir: fogProject,
    faceFile: path.join(fogProject, '卡面.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    outputDir: explicitOut,
    stdout: quiet,
    stderr: quiet,
  });
  assert.equal(explicitRes.bundleFile, path.join(explicitOut, 'bundle.generated.json'));
  assert.equal(explicitRes.cardFile, path.join(explicitOut, 'dist', '雾港.json'));
  assert.equal(explicitRes.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
  await assert.rejects(() => fs.access(path.join(tmpRepo, 'adapter', 'bundle.generated.json')));

  // 4. 模拟只读安装目录（与 nix/ygg.nix 安装布局一致，不含 skills/，chmod 0555 adapter/）：
  //    子进程执行 cli/ygg.mjs pack 自动回退写至 cwd/adapter，同时验证 play inspect 无需 skills/
  const roRepo = await createTempPackRepo(t, 'ygg-pack-ro-');
  await fs.cp(path.join(repo, 'cli'), path.join(roRepo, 'cli'), {recursive: true});
  await fs.cp(path.join(repo, 'defaults'), path.join(roRepo, 'defaults'), {recursive: true});
  await assert.rejects(() => fs.access(path.join(roRepo, 'skills')));
  const roAdapter = path.join(roRepo, 'adapter');
  await fs.chmod(roAdapter, 0o555);
  try {
    const callerCwd = await makeTempDir(t, 'ygg-pack-cwd-');
    const {stdout} = await execFileAsync(process.execPath, [path.join(roRepo, 'cli/ygg.mjs'), 'pack', fogProject], {
      cwd: callerCwd,
    });
    assert.match(stdout, new RegExp(EXPECTED_PROGRAM_FINGERPRINT));
    const fallbackBundle = path.join(callerCwd, 'adapter', 'bundle.generated.json');
    const fallbackCard = path.join(callerCwd, 'adapter', 'dist', '雾港.json');
    await fs.access(fallbackBundle);
    await fs.access(fallbackCard);
    const inspected = await inspectCard(fallbackCard);
    assert.equal(inspected.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
    await assert.rejects(() => fs.access(path.join(roAdapter, 'bundle.generated.json')));

    const {stdout: projectInspectOut} = await execFileAsync(process.execPath, [path.join(roRepo, 'cli/ygg.mjs'), 'play', 'inspect', fogProject], {
      cwd: callerCwd,
    });
    assert.equal(JSON.parse(projectInspectOut).kind, 'yggdrasill-project');

    const smokeStCard = path.join(callerCwd, 'st-card.json');
    await fs.writeFile(smokeStCard, JSON.stringify({spec: 'chara_card_v2', spec_version: '2.0', data: {name: 'Smoke', description: 'desc', first_mes: 'hi'}}));
    const {stdout: stInspectOut} = await execFileAsync(process.execPath, [path.join(roRepo, 'cli/ygg.mjs'), 'play', 'inspect', smokeStCard], {
      cwd: callerCwd,
    });
    assert.equal(JSON.parse(stInspectOut).kind, 'sillytavern');
  } finally {
    await fs.chmod(roAdapter, 0o755).catch(() => {});
  }
});
