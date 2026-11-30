// 构建期程序源采集脚本：
// 1. 复制本地 esbuild-wasm/esbuild.wasm -> app/public/esbuild.wasm（100% 离线，零 CDN）
// 2. 调用根仓 adapter/manifest.mjs collectProgram() 精确采集 40 个程序文件 + node-url-shim + 版本，
//    并预打包根仓 node_modules/yaml 为单份纯 ESM 源码，输出至 app/src/engine/program-assets.generated.json。
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {collectProgram, digestEntries} from '../../adapter/manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');

const WASM_SRC = path.join(APP_ROOT, 'node_modules', 'esbuild-wasm', 'esbuild.wasm');
const WASM_DST = path.join(APP_ROOT, 'public', 'esbuild.wasm');
const ASSETS_OUT = path.join(APP_ROOT, 'src', 'engine', 'program-assets.generated.json');

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function copyFileIfChanged(src, dst) {
  const srcBuf = await fs.readFile(src);
  const srcHash = sha256Bytes(srcBuf);
  try {
    const dstBuf = await fs.readFile(dst);
    if (sha256Bytes(dstBuf) === srcHash) {
      return {copied: false, bytes: srcBuf.byteLength, sha256: srcHash};
    }
  } catch {
    // 目标尚不存在
  }
  await fs.mkdir(path.dirname(dst), {recursive: true});
  await fs.writeFile(dst, srcBuf);
  return {copied: true, bytes: srcBuf.byteLength, sha256: srcHash};
}

async function loadBuildEsbuild() {
  const req = createRequire(import.meta.url);
  // 优先使用根仓锁定精确版本的 esbuild@0.28.2，回退 app/node_modules/esbuild
  const candidates = [
    path.join(REPO_ROOT, 'node_modules', 'esbuild'),
    path.join(APP_ROOT, 'node_modules', 'esbuild'),
  ];
  for (const candidate of candidates) {
    try {
      return req(candidate);
    } catch {
      // 尝试下一个候选
    }
  }
  throw new Error('未找到构建期 esbuild（请先在根仓执行 npm ci）');
}

async function bundleYamlEsm(esbuild) {
  const result = await esbuild.build({
    stdin: {
      contents: "export * from 'yaml';\nexport { default } from 'yaml';\n",
      resolveDir: REPO_ROOT,
      loader: 'js',
    },
    absWorkingDir: REPO_ROOT,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    charset: 'utf8',
    legalComments: 'none',
    write: false,
  });
  const output = result.outputFiles?.[0]?.text;
  if (!output) {
    throw new Error('预打包根仓 yaml 模块失败：无输出内容');
  }
  return output;
}

async function main() {
  const wasmInfo = await copyFileIfChanged(WASM_SRC, WASM_DST);

  const pkg = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const programVersion = String(pkg.version ?? '').trim();
  if (!programVersion) {
    throw new Error('无法从根仓 package.json 读取版本号');
  }

  const program = await collectProgram(REPO_ROOT);
  const programFingerprint = digestEntries(program);

  const esbuild = await loadBuildEsbuild();
  const yamlBundle = await bundleYamlEsm(esbuild);

  const payload = {
    programVersion,
    programFingerprint,
    program: program.map(item => ({
      路径: item.路径,
      长度: item.长度,
      SHA256: item.SHA256,
      text: item.text,
    })),
    yamlBundle,
  };

  const jsonText = `${JSON.stringify(payload, null, 2)}\n`;
  let wroteAssets = true;
  try {
    const existing = await fs.readFile(ASSETS_OUT, 'utf8');
    if (existing === jsonText) wroteAssets = false;
  } catch {
    // 尚不存在
  }
  if (wroteAssets) {
    await fs.mkdir(path.dirname(ASSETS_OUT), {recursive: true});
    await fs.writeFile(ASSETS_OUT, jsonText, 'utf8');
  }

  console.log(
    `[prepare-program-assets] esbuild.wasm=${(wasmInfo.bytes / (1024 * 1024)).toFixed(2)} MiB (${wasmInfo.copied ? 'updated' : 'up-to-date'}), ` +
      `program=${program.length} files, fingerprint=${programFingerprint.slice(0, 12)}…, ` +
      `yamlBundle=${(yamlBundle.length / 1024).toFixed(1)} KiB (${wroteAssets ? 'updated' : 'up-to-date'})`,
  );
}

main().catch(err => {
  console.error('[prepare-program-assets] 失败：', err);
  process.exit(1);
});
