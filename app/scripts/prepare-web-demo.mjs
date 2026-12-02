// 构建期纯静态网页体验版资源准备脚本：
// 1. 仅从仓库公开示例 examples/三国演义/ 采集公开世界书文件（世界书/**、卡面.yaml、yggdrasill.yaml、外观/**），
//    严格排除任何 作者资料/、隐藏文件、node_modules、.git 与符号链接；
// 2. 计算每文件 sha256 与字节大小，经 Node 内置 zlib gzipSync 压缩输出至 app/public-web/demo-sanguo.json.gz；
// 3. 复制本地离线 esbuild-wasm/esbuild.wasm 至 app/public-web/esbuild.wasm（100% 离线，零 CDN）。
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');

const DEMO_SOURCE_DIR = path.join(REPO_ROOT, 'examples', '三国演义');
const PUBLIC_WEB_DIR = path.join(APP_ROOT, 'public-web');
const DEMO_OUT = path.join(PUBLIC_WEB_DIR, 'demo-sanguo.json.gz');
const WASM_SRC = path.join(APP_ROOT, 'node_modules', 'esbuild-wasm', 'esbuild.wasm');
const WASM_DST = path.join(PUBLIC_WEB_DIR, 'esbuild.wasm');
const FAVICON_SRC = path.join(APP_ROOT, 'src-tauri', 'icons', '32x32.png');
const FAVICON_DST = path.join(PUBLIC_WEB_DIR, 'favicon.png');

const FORBIDDEN_SEGMENTS = new Set(['作者资料', '.git', 'node_modules']);

function codepointCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isForbiddenSegment(name) {
  return !name || name.startsWith('.') || FORBIDDEN_SEGMENTS.has(name);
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

async function writeBufferIfChanged(dst, buf) {
  const nextHash = sha256Bytes(buf);
  try {
    const existing = await fs.readFile(dst);
    if (sha256Bytes(existing) === nextHash) {
      return {wrote: false, bytes: buf.byteLength, sha256: nextHash};
    }
  } catch {
    // 目标尚不存在
  }
  await fs.mkdir(path.dirname(dst), {recursive: true});
  await fs.writeFile(dst, buf);
  return {wrote: true, bytes: buf.byteLength, sha256: nextHash};
}

async function collectPublicDemo(sourceDir) {
  const files = [];
  const directories = [];

  async function walkDir(dirAbs, relPrefix, recordDirs) {
    const entries = await fs.readdir(dirAbs, {withFileTypes: true});
    entries.sort((a, b) => codepointCompare(a.name, b.name));
    for (const entry of entries) {
      if (isForbiddenSegment(entry.name)) continue;
      const full = path.join(dirAbs, entry.name);
      const st = await fs.lstat(full);
      if (st.isSymbolicLink()) continue;
      const rel = `${relPrefix}/${entry.name}`;
      if (st.isDirectory()) {
        if (recordDirs) directories.push(rel);
        await walkDir(full, rel, recordDirs);
      } else if (st.isFile()) {
        const content = await fs.readFile(full, 'utf8');
        const bytes = Buffer.from(content, 'utf8');
        files.push({
          path: rel,
          content,
          sha256: sha256Bytes(bytes),
          size: bytes.byteLength,
        });
      }
    }
  }

  const worldbookDir = path.join(sourceDir, '世界书');
  const wbStat = await fs.lstat(worldbookDir);
  if (wbStat.isSymbolicLink() || !wbStat.isDirectory()) {
    throw new Error(`示例世界书目录异常：${worldbookDir}`);
  }
  directories.push('世界书');
  await walkDir(worldbookDir, '世界书', true);

  let hasAppearance = false;
  const appearanceDir = path.join(sourceDir, '外观');
  try {
    const st = await fs.lstat(appearanceDir);
    if (!st.isSymbolicLink() && st.isDirectory()) {
      hasAppearance = true;
      await walkDir(appearanceDir, '外观', false);
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  let hasFace = false;
  let hasSettings = false;
  for (const topFile of ['卡面.yaml', 'yggdrasill.yaml']) {
    const full = path.join(sourceDir, topFile);
    try {
      const st = await fs.lstat(full);
      if (!st.isSymbolicLink() && st.isFile()) {
        const content = await fs.readFile(full, 'utf8');
        const bytes = Buffer.from(content, 'utf8');
        files.push({
          path: topFile,
          content,
          sha256: sha256Bytes(bytes),
          size: bytes.byteLength,
        });
        if (topFile === '卡面.yaml') hasFace = true;
        if (topFile === 'yggdrasill.yaml') hasSettings = true;
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  files.sort((a, b) => codepointCompare(a.path, b.path));
  directories.sort(codepointCompare);

  // 安全防线：严禁任何 作者资料/ 或隐藏路径混入公开示例包
  for (const f of files) {
    if (
      f.path.startsWith('作者资料/') ||
      f.path.includes('/作者资料/') ||
      f.path.split('/').some(seg => seg.startsWith('.'))
    ) {
      throw new Error(`检测到禁止采集的私有/隐藏文件：${f.path}`);
    }
  }

  return {
    version: 1,
    projectName: '三国演义',
    projectRoot: '三国演义',
    worldbookPath: '三国演义/世界书',
    worldbookRelPrefix: '世界书',
    readonly: false,
    readonlyReason: null,
    hasFace,
    hasAppearance,
    hasSettings,
    directories,
    files,
  };
}

async function main() {
  const wasmInfo = await copyFileIfChanged(WASM_SRC, WASM_DST);
  await copyFileIfChanged(FAVICON_SRC, FAVICON_DST);
  const demo = await collectPublicDemo(DEMO_SOURCE_DIR);
  const jsonBytes = Buffer.from(`${JSON.stringify(demo)}\n`, 'utf8');
  const gzBytes = gzipSync(jsonBytes, {level: 9});
  const demoInfo = await writeBufferIfChanged(DEMO_OUT, gzBytes);

  console.log(
    `[prepare-web-demo] demo=${demo.files.length} files ` +
      `(raw=${(jsonBytes.byteLength / 1024).toFixed(1)} KiB -> gz=${(demoInfo.bytes / 1024).toFixed(1)} KiB, ` +
      `${demoInfo.wrote ? 'updated' : 'up-to-date'}), ` +
      `esbuild.wasm=${(wasmInfo.bytes / (1024 * 1024)).toFixed(2)} MiB (${wasmInfo.copied ? 'updated' : 'up-to-date'})`,
  );
}

main().catch(err => {
  console.error('[prepare-web-demo] 失败：', err);
  process.exit(1);
});
