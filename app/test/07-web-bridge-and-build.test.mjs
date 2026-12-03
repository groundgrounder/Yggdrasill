import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {APP_ROOT, REPO_ROOT} from './helpers/load-browser-engine.mjs';

const execFileAsync = promisify(execFile);
const SHIMS_DIR = path.join(APP_ROOT, 'src', 'shims');

let cachedWebBridgeMod = null;
let cachedBuildReady = null;

async function ensureWebBuildArtifacts() {
  if (!cachedBuildReady) {
    cachedBuildReady = (async () => {
      await execFileAsync(process.execPath, [path.join(APP_ROOT, 'scripts', 'prepare-web-demo.mjs')], {
        cwd: APP_ROOT,
      });
      const distIndex = path.join(APP_ROOT, 'dist-web', 'index.html');
      try {
        await fs.access(distIndex);
      } catch {
        const viteBin = path.join(APP_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
        await execFileAsync(process.execPath, [viteBin, 'build', '--config', 'vite.web.config.ts'], {
          cwd: APP_ROOT,
        });
      }
    })();
  }
  await cachedBuildReady;
}

async function loadBrowserWebBridgeBundle() {
  if (!cachedWebBridgeMod) {
    cachedWebBridgeMod = (async () => {
      const req = createRequire(import.meta.url);
      const esbuild = req(path.join(REPO_ROOT, 'node_modules', 'esbuild'));
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-web-bridge-test-'));
      process.once('exit', () => {
        try {
          rmSync(tmpDir, {recursive: true, force: true});
        } catch {
          // 忽略退出清理失败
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
        name: 'ygg-web-bridge-browser-shims',
        setup(build) {
          build.onResolve({filter: /^node:/}, args => {
            const target = aliasMap.get(args.path);
            if (target) return {path: target};
            return {errors: [{text: `未允许的 Node 内置模块：${args.path}（来自 ${args.importer}）`}]};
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

      const outFile = path.join(tmpDir, 'web-bridge.mjs');
      await esbuild.build({
        entryPoints: [path.join(APP_ROOT, 'src', 'bridge', 'webBridge.ts')],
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
      return {mod, wasmModule};
    })();
  }
  return cachedWebBridgeMod;
}

function createMockDirectoryHandle(name, initialTree = {}) {
  const entriesMap = new Map();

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
      if (typeof v === 'string') {
        map.set(k, makeFileHandle(k, v));
      } else if (v && typeof v === 'object') {
        map.set(k, buildDir(k, v));
      }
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
        if (child.kind !== 'directory') throw new Error(`Not a directory: ${childName}`);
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
        if (child.kind !== 'file') throw new Error(`Not a file: ${childName}`);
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

  for (const [k, v] of Object.entries(initialTree)) {
    entriesMap.set(k, typeof v === 'string' ? makeFileHandle(k, v) : buildDir(k, v));
  }
  const root = buildDir(name, initialTree);
  return root;
}

test('A2-1 prepare-web-demo 生成合法三国示例压缩包（0 作者资料泄露）与本地 esbuild.wasm', async () => {
  await ensureWebBuildArtifacts();

  const gzPath = path.join(APP_ROOT, 'public-web', 'demo-sanguo.json.gz');
  const wasmPath = path.join(APP_ROOT, 'public-web', 'esbuild.wasm');

  const wasmHeader = (await fs.readFile(wasmPath)).subarray(0, 4);
  assert.deepEqual([...wasmHeader], [0x00, 0x61, 0x73, 0x6d], 'public-web/esbuild.wasm 须为合法 WASM 二进制');

  const gzBytes = await fs.readFile(gzPath);
  const rawJson = gunzipSync(gzBytes).toString('utf8');
  assert.equal(rawJson.includes('/作者资料/'), false, '示例包严禁泄露 /作者资料/');

  const demo = JSON.parse(rawJson);
  assert.equal(demo.projectName, '三国演义');
  assert.equal(demo.readonly, false);
  assert.equal(demo.hasFace, true);
  assert.equal(demo.hasAppearance, true);
  assert.equal(demo.files.length, 747, `三国示例文件数应为 747（744 世界书 + 3 卡面/外观），实际 ${demo.files.length}`);

  const paths = new Set(demo.files.map(f => f.path));
  assert.equal(paths.has('卡面.yaml'), true, '示例包须包含 卡面.yaml');
  assert.equal([...paths].some(p => p.startsWith('世界书/')), true, '示例包须包含 世界书/**');
  assert.equal([...paths].some(p => p.startsWith('外观/')), true, '示例包须包含 外观/**');

  for (const f of demo.files) {
    assert.equal(f.path.includes('作者资料'), false, `禁止采集作者资料：${f.path}`);
    assert.equal(
      f.path.split('/').some(seg => seg.startsWith('.')),
      false,
      `禁止采集隐藏路径：${f.path}`,
    );
    const buf = Buffer.from(f.content, 'utf8');
    assert.equal(f.size, buf.byteLength, `文件大小不一致：${f.path}`);
    assert.equal(
      f.sha256,
      createHash('sha256').update(buf).digest('hex'),
      `文件 SHA-256 不一致：${f.path}`,
    );
  }
});

test('A2-2 纯静态产物 app/dist-web 子路径相对引用、零外链、零 Tauri/xterm 与打包懒加载分块守卫', async () => {
  await ensureWebBuildArtifacts();

  const distDir = path.join(APP_ROOT, 'dist-web');
  const indexPath = path.join(distDir, 'index.html');
  const indexHtml = await fs.readFile(indexPath, 'utf8');

  // 1. 必备根静态资源存在
  await fs.access(path.join(distDir, 'demo-sanguo.json.gz'));
  await fs.access(path.join(distDir, 'esbuild.wasm'));
  await assert.rejects(() => fs.access(path.join(distDir, 'web.html')), '不应残留 web.html');

  // 2. index.html 零外部链接、全部引用均为 ./ 相对路径
  assert.equal(/https?:\/\//i.test(indexHtml), false, 'dist-web/index.html 严禁包含外部 CDN/字体链接');
  const refs = [...indexHtml.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  assert.ok(refs.length >= 2, 'index.html 应包含至少 1 个脚本和 1 个样式引用');
  for (const ref of refs) {
    assert.equal(ref.startsWith('./'), true, `静态资源引用须为相对路径 ./ 开头：${ref}`);
  }

  // 3. 首屏 HTML 不预加载 esbuild-wasm / ygg-wasm-pack / ygg-pack-assets / tauri / xterm
  for (const forbidden of ['esbuild-wasm', 'ygg-wasm-pack', 'ygg-pack-assets', 'tauri', 'xterm']) {
    assert.equal(
      indexHtml.includes(forbidden),
      false,
      `首屏 index.html 不应预加载 ${forbidden}`,
    );
  }

  // 4. 校验 assets 目录分块与首屏入口 JS 洁净度
  const assetFiles = await fs.readdir(path.join(distDir, 'assets'));
  assert.equal(assetFiles.some(f => f.startsWith('tauri-')), false, 'dist-web 不得生成 tauri 分块');
  assert.equal(assetFiles.some(f => f.startsWith('xterm-')), false, 'dist-web 不得生成 xterm 分块');
  assert.equal(assetFiles.some(f => f.startsWith('ygg-wasm-pack-')), true, '应生成独立的 ygg-wasm-pack 懒加载分块');
  assert.equal(assetFiles.some(f => f.startsWith('esbuild-wasm-')), true, '应生成独立的 esbuild-wasm 懒加载分块');
  assert.equal(assetFiles.some(f => f.startsWith('ygg-pack-assets-')), true, '应生成独立的 ygg-pack-assets 懒加载分块');

  const eagerJsRefs = refs.filter(r => r.endsWith('.js'));
  assert.ok(eagerJsRefs.length >= 2);
  for (const relRef of eagerJsRefs) {
    const absPath = path.join(distDir, relRef.slice(2));
    const code = await fs.readFile(absPath, 'utf8');
    assert.equal(/@tauri-apps\/|__TAURI_INTERNALS__|__TAURI__/.test(code), false, `${relRef} 不得含 Tauri 绑定`);
    assert.equal(/@xterm\/xterm|xterm-helper-textarea/.test(code), false, `${relRef} 不得含 xterm`);
    assert.equal(code.includes('"programFingerprint"'), false, `${relRef} 不得静态内联 program-assets`);
    // 不得在顶层静态 import esbuild-wasm / ygg-wasm-pack / ygg-pack-assets
    const staticImports = [...code.matchAll(/\bimport\s*(?:[^"'`]*?from\s*)?["']([^"']+)["']/g)].map(m => m[1]);
    for (const spec of staticImports) {
      assert.equal(
        /esbuild-wasm|ygg-wasm-pack|ygg-pack-assets/.test(spec),
        false,
        `${relRef} 严禁静态导入懒加载分块：${spec}`,
      );
    }
  }
});

test('A2-3 WebBridge 全能力端到端：内置三国、编辑与诊断、内存快照与回滚、重置示例、离线打包与成品卡内存打开', async () => {
  await ensureWebBuildArtifacts();
  const {mod, wasmModule} = await loadBrowserWebBridgeBundle();
  const demoGz = await fs.readFile(path.join(APP_ROOT, 'public-web', 'demo-sanguo.json.gz'));

  let demoFetchCount = 0;
  const downloads = [];
  let pendingCardFile = null;

  const bridge = mod.createWebStudioBridge({
    loadDemoGzip: async () => {
      demoFetchCount += 1;
      return new Uint8Array(demoGz);
    },
    pickCardFile: async () => pendingCardFile,
    triggerDownload: (fileName, content) => {
      downloads.push({fileName, content});
    },
    wasmInitConfig: {wasmModule, worker: false},
  });

  // 1. 能力矩阵校验
  const caps = await bridge.capabilities();
  assert.deepEqual(caps, {
    hostKind: 'web',
    canWrite: true,
    canWatch: false,
    canSnapshot: true,
    canTerminal: false,
    canPack: true,
    canUnpack: false,
    canPickDirectory: true,
    canCreateProject: false,
    canSyncAuthorKit: false,
    canResetDemo: true,
    desktopDownloadUrl: 'https://github.com/groundgrounder/Yggdrasill/releases',
  });

  // 2. 开箱自动进入内置《三国演义》可编辑沙盒
  const ws = await bridge.getWorkspace();
  assert.ok(ws);
  assert.equal(ws.mode, 'directory');
  assert.equal(ws.projectName, '三国演义');
  assert.equal(ws.readonly, false);
  assert.equal(ws.storageKind, 'sandbox');
  assert.equal(ws.hasFace, true);
  assert.equal(ws.hasAppearance, true);
  assert.equal(ws.summary.errors, 0);
  assert.equal(ws.summary.groups, 37);
  assert.equal(ws.summary.events, 150);
  assert.equal(demoFetchCount, 1);

  // 2.5 校验 StudioEngine 语义树角色组子节点排序与 组级/增量 徽章
  const fileTree = await bridge.listFiles();
  const roleSemantic = fileTree.semantic.find(g => g.name === '角色');
  assert.ok(roleSemantic);
  const liubeiNode = roleSemantic.items.find(item => item.id === 'role:刘备');
  assert.ok(liubeiNode);
  assert.equal(liubeiNode.children[0].label, '角色组.yaml');
  assert.equal(liubeiNode.children[1].label, '基本信息.txt');
  assert.equal(liubeiNode.children[1].badge, '组级');
  assert.equal(
    liubeiNode.children.find(c => c.label === '档案/刘备·白身期/基本信息.txt')?.badge,
    '增量',
  );

  const initialSnaps = await bridge.listSnapshots();
  assert.equal(initialSnaps.length, 1, '首次进入工作区须自动拍摄初始基线快照');
  const baseSnapId = initialSnaps[0].id;

  // 3. 修改文件、新建文件、删除文件并校验三类 Diff + 乐观锁 409
  const targetPath = '世界书/设定/纪年.yaml';
  const origFile = await bridge.readFile(targetPath);
  const editedContent = `${origFile.content}# web-sandbox-edit\n`;

  await assert.rejects(
    () => bridge.writeFile(targetPath, editedContent, '0'.repeat(64)),
    err => err?.status === 409,
    'expectedSha256 不一致须返回 409 冲突',
  );

  const writeRes = await bridge.writeFile(targetPath, editedContent, origFile.sha256);
  assert.equal(writeRes.path, targetPath);
  assert.equal(writeRes.check.errors, 0);

  const addedPath = '世界书/设定/临时草稿.yaml';
  await bridge.createFile(addedPath, '说明: 网页沙盒测试\n');

  const diff1 = await bridge.getSessionDiff(baseSnapId);
  assert.equal(diff1.changes.length, 2);
  const modChange = diff1.changes.find(c => c.path === targetPath);
  const addChange = diff1.changes.find(c => c.path === addedPath);
  assert.equal(modChange?.status, 'modified');
  assert.ok(modChange.hunks.length >= 1, 'modified 文件须包含行级 Diff hunk');
  assert.equal(addChange?.status, 'added');

  // 4. 单文件回滚（恢复修改 + 清理新增）
  const rbAdded = await bridge.rollbackFile(baseSnapId, addedPath);
  assert.equal(rbAdded.action, 'deleted');
  const rbMod = await bridge.rollbackFile(baseSnapId, targetPath);
  assert.equal(rbMod.action, 'restored');
  assert.equal((await bridge.readFile(targetPath)).content, origFile.content);
  assert.equal((await bridge.getSessionDiff(baseSnapId)).changes.length, 0);

  // 5. 整场回滚（覆盖 modified + added + deleted 三类）
  await bridge.writeFile(targetPath, `${origFile.content}# rollback-all-test\n`);
  await bridge.createFile(addedPath, '临时: 1\n');
  const deletedPath = '外观/样式.css';
  const origCss = await bridge.readFile(deletedPath);
  await bridge.deleteFile(deletedPath);

  const diffAll = await bridge.getSessionDiff(baseSnapId);
  assert.deepEqual(
    Object.fromEntries(diffAll.changes.map(c => [c.path, c.status])),
    {
      [targetPath]: 'modified',
      [addedPath]: 'added',
      [deletedPath]: 'deleted',
    },
  );

  const rbAll = await bridge.rollbackAll(baseSnapId);
  assert.equal(rbAll.ok, true);
  assert.deepEqual(rbAll.restored.sort(), [deletedPath, targetPath].sort());
  assert.deepEqual(rbAll.deleted, [addedPath]);
  assert.equal((await bridge.readFile(deletedPath)).content, origCss.content);
  assert.equal((await bridge.getSessionDiff(baseSnapId)).changes.length, 0);

  // 6. 重置内置示例（命中内存缓存，0 次额外 fetch）
  await bridge.writeFile(targetPath, `${origFile.content}# before-reset\n`);
  const resetWs = await bridge.resetDemoWorkspace();
  assert.equal(resetWs.projectName, '三国演义');
  assert.equal(demoFetchCount, 1, '重置内置示例应复用内存缓存，不重新 fetch');
  assert.equal((await bridge.readFile(targetPath)).content, origFile.content);

  // 7. 浏览器离线打包下载角色卡（按需加载 esbuild-wasm）
  const packRes = await bridge.packCard();
  assert.equal(packRes.ok, true);
  assert.equal(packRes.outputPath, '三国演义·第一至三回.json');
  assert.ok(packRes.bytes > 100_000);
  assert.equal(packRes.programFiles, 64);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].fileName, '三国演义·第一至三回.json');
  assert.equal(downloads[0].content.includes('/作者资料/'), false, '打包卡不得泄露 /作者资料/');
  const packedCard = JSON.parse(downloads[0].content);
  assert.equal(packedCard.spec, 'chara_card_v2');

  // 8. 纯内存打开成品卡（取消静默返回 null；选中则解包为可编辑目录工作区并带 cardInfo）
  pendingCardFile = null;
  assert.equal(await bridge.openCardFileDirect(), null);

  pendingCardFile = {
    name: downloads[0].fileName,
    bytes: new Uint8Array(Buffer.from(downloads[0].content, 'utf8')),
  };
  const cardWs = await bridge.openCardFileDirect();
  assert.ok(cardWs);
  assert.equal(cardWs.mode, 'directory');
  assert.equal(cardWs.readonly, false);
  assert.equal(cardWs.storageKind, 'sandbox');
  assert.equal(cardWs.cardInfo?.名称, '三国演义·第一至三回');
  assert.equal(cardWs.cardInfo?.世界书哈希, packRes.manifest.世界书哈希);
  assert.equal(cardWs.summary.errors, 0);

  // 成品卡解包后支持直接编辑与重新打包
  const cardTimeFile = await bridge.readFile(targetPath);
  await bridge.writeFile(targetPath, `${cardTimeFile.content}# edited-from-card\n`, cardTimeFile.sha256);
  const repackRes = await bridge.packCard();
  assert.equal(repackRes.ok, true);
  assert.notEqual(repackRes.manifest.世界书哈希, packRes.manifest.世界书哈希);
});

test('A2-4 WebBridge 本地目录直连：无 showDirectoryPicker 友好报错 + mock FileSystemDirectoryHandle 读写回滚同步', async () => {
  await ensureWebBuildArtifacts();
  const {mod} = await loadBrowserWebBridgeBundle();
  const demoGz = await fs.readFile(path.join(APP_ROOT, 'public-web', 'demo-sanguo.json.gz'));

  // 1. 不支持 showDirectoryPicker 的浏览器返回友好提示
  const noPickerBridge = mod.createWebStudioBridge({
    loadDemoGzip: async () => new Uint8Array(demoGz),
  });
  await assert.rejects(
    () => noPickerBridge.pickWorkspace('directory'),
    err => err?.code === 'web.fs_access_unsupported' && /Chrome \/ Edge/.test(err.message),
  );

  // 2. 支持 showDirectoryPicker 时：读取项目目录、写入同步写回、回滚同步还原/删除
  const fixtureDir = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');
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

  const mockRoot = createMockDirectoryHandle('雾港', await loadDirTree(fixtureDir));
  const fsBridge = mod.createWebStudioBridge({
    loadDemoGzip: async () => new Uint8Array(demoGz),
    pickDirectoryHandle: async () => mockRoot,
  });

  const localWs = await fsBridge.pickWorkspace('directory');
  assert.ok(localWs);
  assert.equal(localWs.projectName, '雾港');
  assert.equal(localWs.storageKind, 'local-directory');
  assert.equal(localWs.readonly, false);
  assert.equal(localWs.summary.errors, 0);

  const snapId = (await fsBridge.listSnapshots())[0].id;
  const origFace = await fsBridge.readFile('卡面.yaml');
  await fsBridge.writeFile('卡面.yaml', `${origFace.content}# local-dir-write\n`, origFace.sha256);
  assert.equal(
    mockRoot._map.get('卡面.yaml')._read(),
    `${origFace.content}# local-dir-write\n`,
    'writeFile 须同步写回本地目录句柄',
  );

  await fsBridge.createFile('世界书/设定/新增本地.yaml', '测试: 1\n');
  assert.ok(mockRoot._map.get('世界书')._map.get('设定')._map.has('新增本地.yaml'));

  await fsBridge.rollbackAll(snapId);
  assert.equal(mockRoot._map.get('卡面.yaml')._read(), origFace.content, 'rollbackAll 须同步还原本地文件');
  assert.equal(
    mockRoot._map.get('世界书')._map.get('设定')._map.has('新增本地.yaml'),
    false,
    'rollbackAll 须同步移除新增本地文件',
  );
});
