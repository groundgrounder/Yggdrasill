// 使用与 app/vite.config.ts 完全一致的 node:* -> app/src/shims/* 别名规则，
// 将 studioEngine、wasmPack 与 shims 打包为纯浏览器 ESM 模块，在单测中真实验证零 node:fs 调用与 esbuild-wasm 打包。
import fs from 'node:fs/promises';
import {rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..', '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');
const SHIMS_DIR = path.join(APP_ROOT, 'src', 'shims');

let cachedBundlePromise = null;
let cachedDir = null;

function loadEsbuild() {
  const req = createRequire(import.meta.url);
  return req(path.join(REPO_ROOT, 'node_modules', 'esbuild'));
}

export async function loadBrowserEngineBundle() {
  if (!cachedBundlePromise) {
    cachedBundlePromise = (async () => {
      const esbuild = loadEsbuild();
      cachedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-app-browser-test-'));
      process.once('exit', () => {
        if (cachedDir) {
          try {
            rmSync(cachedDir, {recursive: true, force: true});
          } catch {
            // 忽略退出清理失败
          }
        }
      });
      const outFile = path.join(cachedDir, 'browser-engine.mjs');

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
        name: 'ygg-browser-shims',
        setup(build) {
          build.onResolve({filter: /^node:/}, args => {
            const target = aliasMap.get(args.path);
            if (target) return {path: target};
            return {errors: [{text: `未允许的 Node 内置模块导入：${args.path}（来自 ${args.importer}）`}]};
          });
          build.onResolve({filter: /^yaml$/}, () => ({
            path: path.join(APP_ROOT, 'node_modules', 'yaml', 'browser', 'index.js'),
          }));
        },
      };

      const entrySource = `
        export * as pathShim from './src/shims/path.ts';
        export * as cryptoShim from './src/shims/crypto.ts';
        export * as zlibShim from './src/shims/zlib.ts';
        export * as bufferShim from './src/shims/buffer.ts';
        export * as urlShim from './src/shims/url.ts';
        export * as utilShim from './src/shims/util.ts';
        export * as fsPromisesShim from './src/shims/fs-promises.ts';
        export {
          StudioEngine,
          createStudioEngine,
          prepareUnpackFromCardBytes,
        } from './src/engine/studioEngine.ts';
        export {
          configureEsbuildWasm,
          packWorkspaceWithWasm,
        } from './src/engine/wasmPack.ts';
        export {loadProgramAssets} from './src/engine/programAssets.ts';
      `;

      await esbuild.build({
        stdin: {
          contents: entrySource,
          resolveDir: APP_ROOT,
          loader: 'ts',
        },
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        outfile: outFile,
        plugins: [shimPlugin],
      });

      const mod = await import(pathToFileURL(outFile).href);

      // 使用本地 app/public/esbuild.wasm 预编译 WebAssembly.Module（纯 WASM，不拉起任何 native 子进程）
      const wasmBytes = await fs.readFile(path.join(APP_ROOT, 'public', 'esbuild.wasm'));
      const wasmModule = await WebAssembly.compile(wasmBytes);
      mod.configureEsbuildWasm({wasmModule, worker: false});

      return mod;
    })();
  }
  return cachedBundlePromise;
}

/**
 * 读取本地项目目录为纯内存 RustWorkspaceBundle 结构（模拟 Rust studio_read_workspace_bundle）。
 */
export async function readDirectoryAsBundle(projectDir, {readonly = false} = {}) {
  const realProject = await fs.realpath(projectDir);
  const realWorldbook = await fs.realpath(path.join(realProject, '世界书'));
  const files = [];

  async function walk(dirAbs, relPrefix) {
    const entries = await fs.readdir(dirAbs, {withFileTypes: true});
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name.startsWith('.')) {
        continue;
      }
      const full = path.join(dirAbs, entry.name);
      const st = await fs.lstat(full);
      if (st.isSymbolicLink()) continue;
      const rel = `${relPrefix}/${entry.name}`;
      if (st.isDirectory()) {
        await walk(full, rel);
      } else if (st.isFile()) {
        const content = await fs.readFile(full, 'utf8');
        const bytes = Buffer.from(content, 'utf8');
        const {createHash} = await import('node:crypto');
        files.push({
          path: rel,
          content,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.byteLength,
        });
      }
    }
  }

  await walk(realWorldbook, '世界书');

  let hasAppearance = false;
  try {
    const st = await fs.lstat(path.join(realProject, '外观'));
    if (!st.isSymbolicLink() && st.isDirectory()) {
      hasAppearance = true;
      await walk(path.join(realProject, '外观'), '外观');
    }
  } catch {
    // 无外观目录
  }

  let hasFace = false;
  let hasSettings = false;
  const {createHash} = await import('node:crypto');
  for (const top of ['卡面.yaml', 'yggdrasill.yaml']) {
    try {
      const full = path.join(realProject, top);
      const st = await fs.lstat(full);
      if (!st.isSymbolicLink() && st.isFile()) {
        const content = await fs.readFile(full, 'utf8');
        const bytes = Buffer.from(content, 'utf8');
        files.push({
          path: top,
          content,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.byteLength,
        });
        if (top === '卡面.yaml') hasFace = true;
        if (top === 'yggdrasill.yaml') hasSettings = true;
      }
    } catch {
      // 文件不存在
    }
  }

  return {
    projectRoot: realProject,
    worldbookPath: realWorldbook,
    worldbookRelPrefix: '世界书',
    projectName: path.basename(realProject),
    readonly,
    readonlyReason: readonly ? '只读测试' : null,
    hasFace,
    hasAppearance,
    hasSettings,
    files,
  };
}

export {APP_ROOT, REPO_ROOT};
