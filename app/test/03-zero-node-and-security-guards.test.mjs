import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {APP_ROOT} from './helpers/load-browser-engine.mjs';

async function walkFiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, {withFileTypes: true});
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test('A2 彻底消除 Rust 端 Node 子进程依赖：engine_worker.rs 已删除且 0 处 node 探测/拉起', async () => {
  const rustSrcDir = path.join(APP_ROOT, 'src-tauri', 'src');
  await assert.rejects(
    () => fs.access(path.join(rustSrcDir, 'engine_worker.rs')),
    'engine_worker.rs 必须已删除',
  );

  const rsFiles = (await walkFiles(rustSrcDir)).filter(f => f.endsWith('.rs'));
  assert.ok(rsFiles.length >= 6);

  const forbidden = [
    {re: /\bengine_worker\b/, label: 'engine_worker 模块引用'},
    {re: /\bengine_call\b/, label: 'engine_call 命令引用'},
    {re: /resolve_node_binary/, label: 'Node 二进制探测函数'},
    {re: /worker-stdio\.mjs/, label: 'Node worker 脚本引用'},
    {re: /YGG_NODE_BIN/, label: 'YGG_NODE_BIN 环境变量'},
    {re: /Command::new\(\s*"node"\s*\)/, label: '直接拉起 node 子进程'},
  ];

  for (const file of rsFiles) {
    const text = await fs.readFile(file, 'utf8');
    const rel = path.relative(APP_ROOT, file);
    for (const rule of forbidden) {
      assert.equal(rule.re.test(text), false, `${rel} 不得包含 ${rule.label}`);
    }
  }
});

test('A5 / A7 本地 esbuild.wasm、最小 CSP 与零外链守卫', async () => {
  // 1. 本地 app/public/esbuild.wasm 存在且为合法 WebAssembly 二进制头（\0asm）
  const wasmPath = path.join(APP_ROOT, 'public', 'esbuild.wasm');
  const wasmHeader = (await fs.readFile(wasmPath)).subarray(0, 4);
  assert.deepEqual([...wasmHeader], [0x00, 0x61, 0x73, 0x6d], 'esbuild.wasm 须为合法 WASM 魔数');

  // 2. Tauri CSP 仅最小放行 wasm-unsafe-eval 与 worker-src self blob:，不含远程外链
  const tauriConf = JSON.parse(
    await fs.readFile(path.join(APP_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'),
  );
  const csp = String(tauriConf?.app?.security?.csp ?? '');
  assert.ok(csp.includes("'wasm-unsafe-eval'"), 'CSP 须允许 wasm-unsafe-eval');
  assert.ok(csp.includes("worker-src 'self' blob:"), 'CSP 须允许 worker-src self blob:');
  const nonIpcUrls = csp.match(/https?:\/\/[^\s;'"]+/gi) ?? [];
  assert.deepEqual(
    nonIpcUrls.filter(u => u !== 'http://ipc.localhost'),
    [],
    'Tauri CSP 严禁包含远程外链',
  );

  // 3. app/index.html、app/web.html 与 app/src/**（排除生成文件）零外链
  //    仅精准放行 app/src/bridge/webBridge.ts 中的 GitHub Releases 桌面版下载导航链接，严禁任何 CDN/外部脚本/字体外链。
  const ALLOWED_WEB_NAV_URLS = new Map([
    ['src/bridge/webBridge.ts', ['https://github.com/groundgrounder/Yggdrasill/releases']],
  ]);
  const targets = [
    path.join(APP_ROOT, 'index.html'),
    path.join(APP_ROOT, 'web.html'),
    ...(await walkFiles(path.join(APP_ROOT, 'src'))).filter(
      f => !f.endsWith('program-assets.generated.json'),
    ),
  ];
  for (const file of targets) {
    let text = await fs.readFile(file, 'utf8');
    const rel = path.relative(APP_ROOT, file).replace(/\\/g, '/');
    for (const allowedUrl of ALLOWED_WEB_NAV_URLS.get(rel) ?? []) {
      text = text.replaceAll(allowedUrl, '');
    }
    assert.equal(/https?:\/\//i.test(text), false, `${rel} 不得包含外部 http(s) 链接`);
  }
});

test('R1 Linux xdg-portal 文件对话框守卫：Linux 端禁用默认 gtk3 并启用 xdg-portal', async () => {
  const cargoToml = await fs.readFile(path.join(APP_ROOT, 'src-tauri', 'Cargo.toml'), 'utf8');

  // 1. 通用 [dependencies] 段不得再无条件声明 tauri-plugin-dialog
  const depsMatch = cargoToml.match(/\[dependencies\]([\s\S]*?)(?:\n\[|$)/);
  assert.ok(depsMatch, 'Cargo.toml 须包含 [dependencies] 段');
  assert.equal(
    /^\s*tauri-plugin-dialog\s*=/m.test(depsMatch[1]),
    false,
    '[dependencies] 不得无条件声明 tauri-plugin-dialog（否则 Linux 仍会默认开启 gtk3 后端）',
  );

  // 2. Linux 目标段启用 xdg-portal 且 default-features = false
  const linuxMatch = cargoToml.match(
    /\[target\.'cfg\(target_os\s*=\s*"linux"\)'\.dependencies\]([\s\S]*?)(?:\n\[|$)/,
  );
  assert.ok(linuxMatch, 'Cargo.toml 须声明 Linux 专属依赖段');
  const linuxBlock = linuxMatch[1];
  assert.match(
    linuxBlock,
    /tauri-plugin-dialog\s*=\s*\{[^}]*default-features\s*=\s*false[^}]*\}/,
    'Linux 端 tauri-plugin-dialog 须设置 default-features = false',
  );
  assert.match(
    linuxBlock,
    /tauri-plugin-dialog\s*=\s*\{[^}]*features\s*=\s*\[[^\]]*"xdg-portal"[^\]]*\][^}]*\}/,
    'Linux 端 tauri-plugin-dialog 须启用 xdg-portal 特性',
  );

  // 3. 非 Linux 目标段保留默认 tauri-plugin-dialog = "2"（macOS / Windows 原生面板）
  const nonLinuxMatch = cargoToml.match(
    /\[target\.'cfg\(not\(target_os\s*=\s*"linux"\)\)'\.dependencies\]([\s\S]*?)(?:\n\[|$)/,
  );
  assert.ok(nonLinuxMatch, 'Cargo.toml 须声明非 Linux 依赖段以保留 macOS / Windows 原生文件面板');
  assert.match(nonLinuxMatch[1], /^\s*tauri-plugin-dialog\s*=\s*"2"/m);
});

test('M3C Windows icon.ico 合法性与 tauri.conf.json 三端打包目标守卫', async () => {
  // 1. 校验 app/src-tauri/icons/icon.ico 魔数、帧数与 PNG-in-ICO 各尺寸编码
  const icoPath = path.join(APP_ROOT, 'src-tauri', 'icons', 'icon.ico');
  const ico = await fs.readFile(icoPath);
  assert.ok(ico.length >= 6 + 16 * 3, 'icon.ico 体积过小');
  assert.deepEqual([...ico.subarray(0, 4)], [0x00, 0x00, 0x01, 0x00], 'icon.ico 魔数须为 00 00 01 00');

  const count = ico.readUInt16LE(4);
  assert.ok(count >= 3, `icon.ico 至少须包含 3 帧（32/128/256），实际 ${count}`);

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const decodedSizes = new Set();
  for (let i = 0; i < count; i += 1) {
    const base = 6 + i * 16;
    const rawW = ico.readUInt8(base);
    const rawH = ico.readUInt8(base + 1);
    const width = rawW === 0 ? 256 : rawW;
    const height = rawH === 0 ? 256 : rawH;
    const bytesInRes = ico.readUInt32LE(base + 8);
    const imageOffset = ico.readUInt32LE(base + 12);

    assert.ok(bytesInRes > 24, `第 ${i} 帧体积异常：${bytesInRes}`);
    assert.ok(imageOffset + bytesInRes <= ico.length, `第 ${i} 帧偏移越界`);
    const payload = ico.subarray(imageOffset, imageOffset + bytesInRes);
    assert.equal(payload.subarray(0, 8).equals(pngMagic), true, `第 ${i} 帧须为合法 PNG 数据`);
    assert.equal(payload.readUInt32BE(16), width, `第 ${i} 帧宽度与 PNG IHDR 不一致`);
    assert.equal(payload.readUInt32BE(20), height, `第 ${i} 帧高度与 PNG IHDR 不一致`);
    decodedSizes.add(`${width}x${height}`);
  }
  assert.equal(decodedSizes.has('32x32'), true, 'icon.ico 须包含 32x32 帧');
  assert.equal(decodedSizes.has('128x128'), true, 'icon.ico 须包含 128x128 帧');
  assert.equal(decodedSizes.has('256x256'), true, 'icon.ico 须包含 256x256 帧（宽高字段编码为 0）');

  // 2. 校验 tauri.conf.json 包含 icons/icon.ico 与全部三端目标
  const tauriConf = JSON.parse(
    await fs.readFile(path.join(APP_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'),
  );
  const icons = Array.isArray(tauriConf?.bundle?.icon) ? tauriConf.bundle.icon : [];
  assert.equal(icons.includes('icons/icon.ico'), true, 'tauri.conf.json bundle.icon 须包含 icons/icon.ico');
  assert.deepEqual(
    tauriConf?.bundle?.targets,
    ['deb', 'rpm', 'appimage', 'dmg', 'app', 'nsis', 'msi'],
    'tauri.conf.json bundle.targets 须完整覆盖 Linux / macOS / Windows 三端目标',
  );
});

test('M-16 RPM 包声明 WebKitGTK 4.1、GTK 3、libsoup 3 与 GIO 网络运行依赖', async () => {
  const tauriConf = JSON.parse(
    await fs.readFile(path.join(APP_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'),
  );
  const deps = tauriConf.bundle?.linux?.rpm?.depends;
  assert.deepEqual(new Set(deps), new Set(['webkit2gtk4.1', 'gtk3', 'libsoup3', 'glib-networking']));
  assert.equal(deps.length, 4);
});
