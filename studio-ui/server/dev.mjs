#!/usr/bin/env node
// 开发模式一键启动器：先启动本地 Node 桥接服务，再启动 Vite 开发服务器代理 /api 请求。
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStudioServer, parseServerArgs} from './dev-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

const args = process.argv.slice(2);
const opts = parseServerArgs(args, process.env);

const vitePort = Number(process.env.YGG_STUDIO_VITE_PORT || 5173);
opts.extraOrigins.push(`http://127.0.0.1:${vitePort}`, `http://localhost:${vitePort}`);

const bridge = await createStudioServer(opts);
process.stdout.write(
  `[bridge] ${bridge.url} (${bridge.mode === 'card' ? '成品卡只读' : (bridge.readonly ? '目录只读' : '目录读写')})\n`,
);

const viteBin = path.join(STUDIO_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');
const child = spawn(viteBin, ['--host', '127.0.0.1', '--port', String(vitePort)], {
  cwd: STUDIO_ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    YGG_STUDIO_BRIDGE_URL: bridge.url,
  },
});

const cleanup = async (code = 0) => {
  if (!child.killed) child.kill('SIGTERM');
  await bridge.close().catch(() => {});
  process.exit(code);
};

child.on('exit', code => {
  bridge.close().finally(() => process.exit(code ?? 0));
});
process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
