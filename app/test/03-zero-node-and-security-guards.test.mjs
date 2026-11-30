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

  // 3. app/index.html 与 app/src/**（排除生成文件）零外链
  const targets = [
    path.join(APP_ROOT, 'index.html'),
    ...(await walkFiles(path.join(APP_ROOT, 'src'))).filter(
      f => !f.endsWith('program-assets.generated.json'),
    ),
  ];
  for (const file of targets) {
    const text = await fs.readFile(file, 'utf8');
    const rel = path.relative(APP_ROOT, file);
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

  // 3. 非 Linux 目标段保留默认 tauri-plugin-dialog = "2"（macOS 原生面板）
  const nonLinuxMatch = cargoToml.match(
    /\[target\.'cfg\(not\(target_os\s*=\s*"linux"\)\)'\.dependencies\]([\s\S]*?)(?:\n\[|$)/,
  );
  assert.ok(nonLinuxMatch, 'Cargo.toml 须声明非 Linux 依赖段以保留 macOS 原生文件面板');
  assert.match(nonLinuxMatch[1], /^\s*tauri-plugin-dialog\s*=\s*"2"/m);
});
