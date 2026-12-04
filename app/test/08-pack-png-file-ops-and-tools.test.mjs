import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {APP_ROOT, REPO_ROOT} from './helpers/load-browser-engine.mjs';

const execFileAsync = promisify(execFile);
const SHIMS_DIR = path.join(APP_ROOT, 'src', 'shims');

// 最小合法 1×1 PNG（仅用于测试封面封装与读写往返）
const TINY_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
    'base64',
  ),
);

let cachedBundle = null;

async function loadBrowserWebBridgeAndEngine() {
  if (!cachedBundle) {
    cachedBundle = (async () => {
      await execFileAsync(process.execPath, [path.join(APP_ROOT, 'scripts', 'prepare-web-demo.mjs')], {
        cwd: APP_ROOT,
      });

      const req = createRequire(import.meta.url);
      const esbuild = req(path.join(REPO_ROOT, 'node_modules', 'esbuild'));
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio14-app-test-'));
      process.once('exit', () => {
        try {
          rmSync(tmpDir, {recursive: true, force: true});
        } catch {
          // 忽略清理异常
        }
      });

      const aliasMap = new Map([
        ['node:path', path.join(SHIMS_DIR, 'path.ts')],
        ['node:crypto', path.join(SHIMS_DIR, 'crypto.ts')],
        ['node:zlib', path.join(SHIMS_DIR, 'zlib.ts')],
        ['node:buffer', path.join(SHIMS_DIR, 'buffer.ts')],
        ['node:url', path.join(SHIMS_DIR, 'url.ts')],
        ['node:util', path.join(SHIMS_DIR, 'util.ts')],
        ['node:fs/promises', path.join(SHIMS_DIR, 'fs-promises.ts')],
      ]);

      const shimPlugin = {
        name: 'ygg-studio14-browser-shims',
        setup(build) {
          build.onResolve({filter: /^node:/}, args => {
            const target = aliasMap.get(args.path);
            if (target) return {path: target};
            return {errors: [{text: `未允许的 Node 模块：${args.path}`}]};
          });
          build.onResolve({filter: /^yaml$/}, () => ({
            path: path.join(APP_ROOT, 'node_modules', 'yaml', 'browser', 'index.js'),
          }));
          build.onResolve({filter: /^@tauri-apps\//}, args => ({
            errors: [{text: `WebBridge 严禁引入 Tauri 依赖：${args.path}`}],
          }));
          build.onResolve({filter: /^@xterm\//}, args => ({
            errors: [{text: `WebBridge 严禁引入 xterm 依赖：${args.path}`}],
          }));
        },
      };

      const entryFile = path.join(tmpDir, 'entry.ts');
      await fs.writeFile(
        entryFile,
        `export * from ${JSON.stringify(path.join(APP_ROOT, 'src', 'bridge', 'webBridge.ts'))};\n` +
          `export {inspectCardFingerprintsFromBytes, prepareUnpackFromCardBytes} from ${JSON.stringify(path.join(APP_ROOT, 'src', 'engine', 'studioEngine.ts'))};\n`,
        'utf8',
      );
      const outFile = path.join(tmpDir, 'bundle.mjs');
      await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        outfile: outFile,
        plugins: [shimPlugin],
      });

      const mod = await import(pathToFileURL(outFile).href);
      const wasmBytes = await fs.readFile(path.join(APP_ROOT, 'public-web', 'esbuild.wasm'));
      const wasmModule = await WebAssembly.compile(wasmBytes);
      const demoGz = new Uint8Array(
        await fs.readFile(path.join(APP_ROOT, 'public-web', 'demo-sanguo.json.gz')),
      );
      return {mod, wasmModule, demoGz};
    })();
  }
  return cachedBundle;
}

function createMockDirectoryHandle(name, initialTree = {}) {
  function makeFileHandle(fileName, initialContent) {
    let text = initialContent;
    return {
      kind: 'file',
      name: fileName,
      async getFile() {
        return {async text() { return text; }};
      },
      async createWritable() {
        let next = '';
        return {
          async write(data) {
            next += typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
          },
          async close() {
            text = next;
          },
        };
      },
      _read() {
        return text;
      },
    };
  }

  function buildDir(dirName, spec) {
    const map = new Map();
    for (const [k, v] of Object.entries(spec)) {
      if (typeof v === 'string') map.set(k, makeFileHandle(k, v));
      else if (v && typeof v === 'object') map.set(k, buildDir(k, v));
    }
    return {
      kind: 'directory',
      name: dirName,
      async *entries() {
        for (const pair of map.entries()) yield pair;
      },
      async getDirectoryHandle(childName, opts = {}) {
        let child = map.get(childName);
        if (!child) {
          if (opts.create) {
            child = buildDir(childName, {});
            map.set(childName, child);
          } else {
            throw Object.assign(new Error(`ENOENT dir: ${childName}`), {name: 'NotFoundError'});
          }
        }
        return child;
      },
      async getFileHandle(childName, opts = {}) {
        let child = map.get(childName);
        if (!child) {
          if (opts.create) {
            child = makeFileHandle(childName, '');
            map.set(childName, child);
          } else {
            throw Object.assign(new Error(`ENOENT file: ${childName}`), {name: 'NotFoundError'});
          }
        }
        return child;
      },
      async removeEntry(childName) {
        if (!map.has(childName)) {
          throw Object.assign(new Error(`ENOENT: ${childName}`), {name: 'NotFoundError'});
        }
        map.delete(childName);
      },
      _map: map,
    };
  }

  return buildDir(name, initialTree);
}

async function loadDirTree(absDir) {
  const out = {};
  for (const entry of await fs.readdir(absDir, {withFileTypes: true})) {
    if (entry.name.startsWith('.') || entry.name === '作者资料') continue;
    const full = path.join(absDir, entry.name);
    if (entry.isDirectory()) out[entry.name] = await loadDirTree(full);
    else if (entry.isFile()) out[entry.name] = await fs.readFile(full, 'utf8');
  }
  return out;
}

test('A2 WebBridge + wasmPack：旧卡指纹导入、带封面 .png 导出、原卡封面自动继承与 prepareUnpackFromCardBytes 往返', async () => {
  const {mod, wasmModule, demoGz} = await loadBrowserWebBridgeAndEngine();

  const jsonDownloads = [];
  const pngDownloads = [];
  let pendingPick = null;

  const bridge = mod.createWebStudioBridge({
    loadDemoGzip: async () => demoGz,
    pickCardFile: async () => pendingPick,
    triggerDownload: (fileName, content) => {
      jsonDownloads.push({fileName, content});
    },
    triggerBinaryDownload: (fileName, bytes, mimeType) => {
      pngDownloads.push({fileName, bytes, mimeType});
    },
    wasmInitConfig: {wasmModule, worker: false},
  });

  // 1. 初始内置示例无原卡封面
  await bridge.getWorkspace();
  assert.equal(await bridge.getLoadedCardCover(), null);

  // 2. 非法封面 PNG 明确报错
  await assert.rejects(
    () => bridge.packCard({coverPngBytes: new Uint8Array([1, 2, 3, 4])}),
    err => err?.code === 'pack.invalid_cover' && err?.status === 400,
  );

  // 3. 附带合法封面 PNG 与兼容指纹打包导出 .png
  const compatFp = 'b'.repeat(64);
  const pngPack = await bridge.packCard({
    compatible: [compatFp],
    coverPngBytes: TINY_PNG,
  });
  assert.equal(pngPack.ok, true);
  assert.equal(pngPack.outputPath, '三国演义·第一至三回.png');
  assert.equal(pngDownloads.length, 1);
  assert.equal(pngDownloads[0].mimeType, 'image/png');
  assert.equal(pngDownloads[0].fileName, '三国演义·第一至三回.png');

  const pngBytes = pngDownloads[0].bytes;
  // 校验 PNG 魔数与 tEXt(chara)
  assert.deepEqual([...pngBytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(Buffer.from(pngBytes).includes(Buffer.from('tEXtchara\0')), true);

  // 校验 prepareUnpackFromCardBytes 无损往返且 0 作者资料泄露
  const prepared = await mod.prepareUnpackFromCardBytes(pngBytes, '三国演义·第一至三回.png');
  assert.equal(prepared.format, 'png');
  assert.equal(prepared.hasCover, true);
  assert.equal(prepared.worldbookHash, pngPack.manifest.世界书哈希);
  assert.equal(prepared.files.some(f => f.path.includes('作者资料')), false);

  // 4. 从导出的 .png 成品卡静态提取指纹（通过 webBridge.inspectCardFingerprints）
  pendingPick = {name: '三国演义·第一至三回.png', bytes: pngBytes};
  const inspected = await bridge.inspectCardFingerprints();
  assert.ok(inspected);
  assert.equal(inspected.programFingerprint, pngPack.manifest.程序指纹);
  assert.deepEqual(inspected.compatible, [compatFp]);

  // 非法文件提取指纹报错
  pendingPick = {name: 'bad.png', bytes: new Uint8Array([9, 8, 7])};
  await assert.rejects(() => bridge.inspectCardFingerprints());

  // 5. 在 WebBridge 中打开 .png 成品卡 -> 自动暂存原封面 -> 沿用原封面再次导出 .png
  await bridge.openCardBytes(pngBytes, '三国演义·第一至三回.png');
  const cachedCover = await bridge.getLoadedCardCover();
  assert.ok(cachedCover, '打开 .png 成品卡后须在会话内存中自动暂存原封面');
  assert.equal(cachedCover.name, '三国演义·第一至三回.png');
  assert.ok(cachedCover.bytes > 0);

  const repackWithInheritedCover = await bridge.packCard({useLoadedCardCover: true});
  assert.equal(repackWithInheritedCover.outputPath, '三国演义·第一至三回.png');
  assert.equal(pngDownloads.length, 2);
  const prepared2 = await mod.prepareUnpackFromCardBytes(pngDownloads[1].bytes, 'repacked.png');
  assert.equal(prepared2.hasCover, true);
  assert.equal(prepared2.worldbookHash, pngPack.manifest.世界书哈希);

  // 6. 切回内置示例后原封面自动清空，未传封面时正常导出 .json
  await bridge.resetDemoWorkspace();
  assert.equal(await bridge.getLoadedCardCover(), null);
  const jsonPack = await bridge.packCard();
  assert.equal(jsonPack.outputPath, '三国演义·第一至三回.json');
  assert.equal(jsonDownloads.length, 1);
});

test('A3 WebBridge 文件新建/改名/删除（沙盒 + 本地目录句柄）与内存 VFS formatWorldbook / migrateWorldbook 端到端闭环', async () => {
  const {mod, demoGz} = await loadBrowserWebBridgeAndEngine();

  // 1. 以单层 雾港 夹具通过 mock FileSystemDirectoryHandle 挂载，同时测试文件管理与 format/migrate
  const fixtureDir = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');
  const mockRoot = createMockDirectoryHandle('雾港', await loadDirTree(fixtureDir));

  const bridge = mod.createWebStudioBridge({
    loadDemoGzip: async () => demoGz,
    pickDirectoryHandle: async () => mockRoot,
  });

  const ws = await bridge.pickWorkspace('directory');
  assert.equal(ws.projectName, '雾港');
  assert.equal(ws.summary.errors, 0);

  // 2. 批量原子新建（遇到 409 零残留）+ 重命名文件与目录 + 删除文件与目录 + 受保护根 403
  await bridge.createFiles([
    {path: '世界书/世界概况/甲.txt', content: '甲内容\n'},
    {path: '世界书/世界概况/乙.txt', content: '乙内容\n'},
  ]);
  await assert.rejects(
    () =>
      bridge.createFiles([
        {path: '世界书/世界概况/丙.txt', content: '不应落地\n'},
        {path: '世界书/世界概况/甲.txt', content: '冲突\n'},
      ]),
    err => err?.status === 409,
  );
  await assert.rejects(() => bridge.readFile('世界书/世界概况/丙.txt'));

  const renamed = await bridge.renamePath('世界书/世界概况/甲.txt', '世界书/世界概况/甲改名.txt');
  assert.equal(renamed.ok, true);
  assert.equal((await bridge.readFile('世界书/世界概况/甲改名.txt')).content, '甲内容\n');

  await assert.rejects(
    () => bridge.renamePath('世界书/设定', '世界书/设定2'),
    err => err?.status === 403,
  );
  await assert.rejects(
    () => bridge.deletePath('世界书/历史/事件'),
    err => err?.status === 403,
  );

  const deleted = await bridge.deletePath('世界书/世界概况/甲改名.txt');
  assert.deepEqual(deleted.deletedPaths, ['世界书/世界概况/甲改名.txt']);
  await bridge.deletePath('世界书/世界概况/乙.txt');

  // 3. 内存 VFS formatWorldbook（预演 -> 自动拍快照写入 -> 二次 0 差异）
  const calPath = '世界书/设定/纪年.yaml';
  const origCal = await bridge.readFile(calPath);
  await bridge.writeFile(calPath, '{前缀: 潮历, 年位数: 3, 月数: 4, 每月天数: [91, 91, 91, 92]}\n', origCal.sha256);

  const fmtDry = await bridge.runFormatWorldbook({write: false});
  assert.equal(fmtDry.mode, 'check');
  assert.equal(fmtDry.changedFiles.includes(calPath), true);

  const fmtWrite = await bridge.runFormatWorldbook({write: true, createSnapshotFirst: true});
  assert.equal(fmtWrite.mode, 'write');
  assert.equal(fmtWrite.writtenFiles.includes(calPath), true);
  assert.ok(fmtWrite.snapshotId);
  assert.equal(fmtWrite.check.errors, 0);

  const fmtAgain = await bridge.runFormatWorldbook({write: false});
  assert.equal(fmtAgain.changedFiles.includes(calPath), false);

  // 恢复原 纪年.yaml
  const formattedCal = await bridge.readFile(calPath);
  await bridge.writeFile(calPath, origCal.content, formattedCal.sha256);

  // 4. 内存 VFS migrateWorldbookProfiles（单层雾港预演 -> 自动拍快照写入 -> 0 错误 -> 二次幂等 0 变更）
  const migDry = await bridge.runMigrateWorldbook({write: false});
  assert.equal(migDry.mode, 'dry-run');
  assert.ok(migDry.migratedGroups > 0);
  assert.ok(migDry.changes.length > 0);

  const migWrite = await bridge.runMigrateWorldbook({write: true, createSnapshotFirst: true});
  assert.equal(migWrite.mode, 'write');
  assert.ok(migWrite.snapshotId);
  assert.equal(migWrite.migratedGroups, migDry.migratedGroups);
  assert.equal(migWrite.check.errors, 0);

  // 验证同步写回本地目录句柄（组级 基本信息.txt 已生成）
  const rolesDir = mockRoot._map.get('世界书')._map.get('角色');
  let foundGroupBasic = false;
  for (const [, roleDir] of rolesDir._map.entries()) {
    if (roleDir.kind === 'directory' && roleDir._map.has('基本信息.txt')) {
      foundGroupBasic = true;
      break;
    }
  }
  assert.equal(foundGroupBasic, true, '迁移生成的组级 基本信息.txt 须同步写回本地目录句柄');

  // 二次迁移严格幂等 0 变更
  const migSecond = await bridge.runMigrateWorldbook({write: false});
  assert.equal(migSecond.migratedGroups, 0);
  assert.equal(migSecond.changes.length, 0);

  // 验证自动拍摄的迁移前快照可一键回滚还原
  const rb = await bridge.rollbackAll(migWrite.snapshotId);
  assert.equal(rb.ok, true);
  assert.equal(rb.check.errors, 0);
  const migAfterRollback = await bridge.runMigrateWorldbook({write: false});
  assert.equal(migAfterRollback.migratedGroups, migDry.migratedGroups);

  // 5. 校验 ViewSnapshot.声明 包含增强字段供新建实体模板使用
  const snap = await bridge.getViewSnapshot();
  assert.ok(snap.声明?.条目库 && typeof snap.声明.条目库 === 'object');
  assert.ok(snap.声明?.角色分类 && typeof snap.声明.角色分类 === 'object');
  assert.equal(gunzipSync(demoGz).length > 0, true);
});
