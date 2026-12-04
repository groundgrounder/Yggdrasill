#!/usr/bin/env node
// 作者工坊本地 Node 桥接服务：仅监听 127.0.0.1，强制 Host/Origin 与一次性 X-Studio-Token 防护，
// 并支持目录模式、成品卡纯内存只读模式与 studio-ui/dist 生产静态托管。
import http from 'node:http';
import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {assertNoDangerousKeys, createStudioWorkspace, StudioError} from './workspace.mjs';
import {isInsidePath, SnapshotError} from './snapshots.mjs';

const HERE = defaultPath.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = defaultPath.resolve(HERE, '..');
const DEFAULT_DIST_DIR = defaultPath.join(STUDIO_ROOT, 'dist');
const DEFAULT_EXAMPLE_WORLDBOOK = defaultPath.resolve(STUDIO_ROOT, '..', 'examples', '三国演义', '世界书');
const MAX_BODY = 16_000_000;

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
  + "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
  + "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.woff2', 'font/woff2'],
]);

function baseHeaders(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': CSP,
    ...extra,
  };
}

function sendJson(res, status, data, extra = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, baseHeaders({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extra,
  }));
  res.end(payload);
}

function sendBuffer(res, status, buf, contentType, cacheControl = 'no-store') {
  res.writeHead(status, baseHeaders({
    'Cache-Control': cacheControl,
    'Content-Type': contentType,
    'Content-Length': buf.length,
  }));
  res.end(buf);
}

async function readJsonBody(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_BODY) {
    throw new StudioError('请求体超过大小限制', 413, 'http.body_too_large');
  }
  const chunks = [];
  let total = 0;
  let overflow = false;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY) overflow = true;
    else chunks.push(chunk);
  }
  if (overflow) throw new StudioError('请求体超过大小限制', 413, 'http.body_too_large');
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new StudioError('请求体不是合法 JSON', 400, 'http.invalid_json'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new StudioError('请求体须为 JSON 对象', 400, 'http.invalid_json');
  }
  assertNoDangerousKeys(parsed);
  return parsed;
}

function sendError(res, error) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const status = Number.isInteger(error?.status) ? error.status : 500;
  const message = error instanceof Error ? error.message : '服务内部错误';
  const code = typeof error?.code === 'string' ? error.code : undefined;
  sendJson(res, status, {error: message, ...(code ? {code} : {})});
}

async function tryServeStatic(res, pathname, distDir, {fs, path}) {
  let realDist;
  try { realDist = await fs.realpath(distDir); }
  catch { return false; }

  const rawRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (!rawRel || rawRel.includes('\0') || rawRel.includes('\\')) return false;
  const segments = rawRel.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..')) return false;

  const target = path.join(realDist, ...segments);
  if (!isInsidePath(realDist, target, path)) return false;

  try {
    const st = await fs.lstat(target);
    if (st.isSymbolicLink() || !st.isFile()) return false;
    const realTarget = await fs.realpath(target);
    if (!isInsidePath(realDist, realTarget, path)) return false;
    const data = await fs.readFile(realTarget);
    const ext = path.extname(realTarget).toLowerCase();
    const mime = MIME_TYPES.get(ext) ?? 'application/octet-stream';
    const cache = rawRel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-store';
    sendBuffer(res, 200, data, mime, cache);
    return true;
  } catch {
    return false;
  }
}

export async function createStudioServer({
  worldbook = null,
  card = null,
  port = 4321,
  host = '127.0.0.1',
  snapshotDir = null,
  distDir = DEFAULT_DIST_DIR,
  extraOrigins = [],
  readonly = null,
  allowExampleWrite = false,
  fs = defaultFs,
  path = defaultPath,
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new StudioError('端口须为 0 至 65535 的整数', 400, 'server.invalid_port');
  }
  if (host !== '127.0.0.1') {
    throw new StudioError('作者工坊本地桥接服务仅允许监听 127.0.0.1', 400, 'server.invalid_host');
  }

  const workspace = await createStudioWorkspace({
    worldbook,
    card,
    snapshotDir,
    readonly,
    allowExampleWrite,
    fs,
    path,
  });

  const token = randomUUID();
  const allowedHosts = new Set();
  const allowedOrigins = new Set();

  for (const origin of extraOrigins) {
    if (typeof origin !== 'string' || !origin.trim()) continue;
    try {
      const parsed = new URL(origin.trim());
      if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
        allowedOrigins.add(parsed.origin);
        allowedHosts.add(parsed.host);
      }
    } catch {
      // 忽略无效来源
    }
  }

  const handler = async (req, res) => {
    const hostHeader = req.headers.host;
    if (!hostHeader || !allowedHosts.has(hostHeader)) {
      return sendJson(res, 403, {error: '仅允许通过本机地址访问', code: 'security.invalid_host'});
    }
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
      return sendJson(res, 403, {error: '请求来源不符，已拒绝', code: 'security.invalid_origin'});
    }

    let url;
    try { url = new URL(req.url ?? '/', `http://${hostHeader}`); }
    catch { return sendJson(res, 400, {error: '请求地址不合法', code: 'http.invalid_url'}); }

    const pathname = url.pathname;

    if (req.method === 'GET') {
      if (pathname === '/favicon.ico') {
        res.writeHead(204, baseHeaders({'Cache-Control': 'no-store'}));
        return res.end();
      }
      if (pathname === '/api/bootstrap') {
        return sendJson(res, 200, {
          token,
          hostKind: 'http',
          mode: workspace.mode,
          readonly: workspace.readonly,
        });
      }
      if (pathname === '/api/capabilities') {
        return sendJson(res, 200, await workspace.capabilities());
      }
      if (pathname === '/api/workspace') {
        return sendJson(res, 200, await workspace.getWorkspace());
      }
      if (pathname === '/api/files') {
        return sendJson(res, 200, await workspace.listFiles());
      }
      if (pathname === '/api/file') {
        const relPath = url.searchParams.get('path') ?? '';
        return sendJson(res, 200, await workspace.readFile(relPath));
      }
      if (pathname === '/api/search') {
        const q = url.searchParams.get('q') ?? '';
        return sendJson(res, 200, await workspace.searchFiles(q));
      }
      if (pathname === '/api/check') {
        return sendJson(res, 200, await workspace.runCheck());
      }
      if (pathname === '/api/view') {
        return sendJson(res, 200, await workspace.getViewSnapshot());
      }
      if (pathname === '/api/relations') {
        const eventId = url.searchParams.get('eventId') ?? '';
        const depth = url.searchParams.get('depth') ?? '2';
        return sendJson(res, 200, await workspace.getLocalRelations(eventId, depth));
      }
      if (pathname === '/api/tree-markdown') {
        return sendJson(res, 200, await workspace.exportEventTreeMarkdown());
      }
      if (pathname === '/api/themes') {
        return sendJson(res, 200, await workspace.inspectThemes());
      }
      if (pathname === '/api/snapshots') {
        return sendJson(res, 200, await workspace.listSnapshots());
      }
      if (pathname === '/api/snapshots/diff') {
        const id = url.searchParams.get('id') || null;
        return sendJson(res, 200, await workspace.getSessionDiff(id));
      }

      if (!pathname.startsWith('/api/')) {
        const served = await tryServeStatic(res, pathname, distDir, {fs, path});
        if (served) return;
        if (pathname === '/' || !pathname.includes('.')) {
          const fallback = await tryServeStatic(res, '/index.html', distDir, {fs, path});
          if (fallback) return;
          return sendBuffer(
            res,
            200,
            Buffer.from('<!doctype html><meta charset="utf-8"><title>Yggdrasill 作者工坊</title><p>前端尚未构建，请运行 npm run build 或 npm run dev。</p>', 'utf8'),
            'text/html; charset=utf-8',
          );
        }
      }

      return sendJson(res, 404, {error: '未找到请求的接口或资源', code: 'http.not_found'});
    }

    if (req.method !== 'POST') {
      return sendJson(res, 405, {error: '不支持的 HTTP 方法', code: 'http.method_not_allowed'});
    }

    // 全部 POST 写/动作接口强制校验一次性 X-Studio-Token 与 Content-Type
    if (req.headers['x-studio-token'] !== token) {
      return sendJson(res, 403, {error: '缺少或无效的 X-Studio-Token，操作已拒绝', code: 'security.invalid_token'});
    }
    const contentType = String(req.headers['content-type'] ?? '');
    if (!contentType.toLowerCase().startsWith('application/json')) {
      return sendJson(res, 403, {error: '写请求须使用 application/json', code: 'security.invalid_content_type'});
    }

    const body = await readJsonBody(req);

    if (pathname === '/api/file/write') {
      return sendJson(res, 200, await workspace.writeFile(body.path, body.content, body.expectedSha256));
    }
    if (pathname === '/api/file/create') {
      return sendJson(res, 200, await workspace.createFile(body.path, body.content));
    }
    if (pathname === '/api/files/create') {
      return sendJson(res, 200, await workspace.createFiles(body.files));
    }
    if (pathname === '/api/path/rename') {
      return sendJson(res, 200, await workspace.renamePath(body.from, body.to));
    }
    if (pathname === '/api/path/delete') {
      return sendJson(res, 200, await workspace.deletePath(body.path));
    }
    if (pathname === '/api/yaml/format') {
      return sendJson(res, 200, await workspace.formatYaml(body.content, body.path));
    }
    if (pathname === '/api/what-if') {
      return sendJson(res, 200, await workspace.runWhatIf(body));
    }
    if (pathname === '/api/context-preview') {
      return sendJson(res, 200, await workspace.previewContext(body));
    }
    if (pathname === '/api/pack') {
      return sendJson(res, 200, await workspace.packCard(body));
    }
    if (pathname === '/api/unpack') {
      return sendJson(res, 200, await workspace.unpackCard(body));
    }
    if (pathname === '/api/card/inspect-fingerprints') {
      return sendJson(res, 200, await workspace.inspectCardFingerprints(body.cardPath));
    }
    if (pathname === '/api/tools/format-worldbook') {
      return sendJson(res, 200, await workspace.runFormatWorldbook(body));
    }
    if (pathname === '/api/tools/migrate-worldbook') {
      return sendJson(res, 200, await workspace.runMigrateWorldbook(body));
    }
    if (pathname === '/api/snapshots') {
      return sendJson(res, 200, await workspace.createSnapshot(body.label));
    }
    if (pathname === '/api/snapshots/rollback-file') {
      return sendJson(res, 200, await workspace.rollbackFile(body.snapshotId, body.path));
    }
    if (pathname === '/api/snapshots/rollback-all') {
      return sendJson(res, 200, await workspace.rollbackAll(body.snapshotId));
    }

    return sendJson(res, 404, {error: '未知的操作接口', code: 'http.not_found'});
  };

  const server = http.createServer((req, res) => {
    handler(req, res).catch(error => {
      if (error instanceof SnapshotError) {
        return sendError(res, new StudioError(error.message, error.status, error.code));
      }
      sendError(res, error);
    });
  });

  server.requestTimeout = 120_000;
  server.headersTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  await new Promise((resolve, reject) => {
    const onError = err => { server.off('listening', onReady); reject(err); };
    const onReady = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onReady);
    server.listen(port, host);
  });

  const actualPort = server.address().port;
  const url = `http://${host}:${actualPort}`;
  allowedHosts.add(`127.0.0.1:${actualPort}`);
  allowedHosts.add(`localhost:${actualPort}`);
  allowedOrigins.add(`http://127.0.0.1:${actualPort}`);
  allowedOrigins.add(`http://localhost:${actualPort}`);

  return {
    server,
    workspace,
    token,
    url,
    port: actualPort,
    host,
    mode: workspace.mode,
    readonly: workspace.readonly,
    snapshotDir: workspace.snapshotDir,
    close: () => new Promise((resolve, reject) => {
      server.close(error => (error ? reject(error) : resolve()));
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
    }),
  };
}

export function parseServerArgs(argv, env = process.env) {
  const options = {
    worldbook: null,
    card: null,
    port: 4321,
    snapshotDir: null,
    extraOrigins: [],
    readonly: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }
    if (arg === '--readonly') {
      options.readonly = true;
      continue;
    }
    if (arg === '--worldbook') {
      options.worldbook = argv[++i] ?? '';
      continue;
    }
    if (arg.startsWith('--worldbook=')) {
      options.worldbook = arg.slice('--worldbook='.length);
      continue;
    }
    if (arg === '--card') {
      options.card = argv[++i] ?? '';
      continue;
    }
    if (arg.startsWith('--card=')) {
      options.card = arg.slice('--card='.length);
      continue;
    }
    if (arg === '--port') {
      options.port = Number(argv[++i]);
      continue;
    }
    if (arg.startsWith('--port=')) {
      options.port = Number(arg.slice('--port='.length));
      continue;
    }
    if (arg === '--snapshot-dir') {
      options.snapshotDir = argv[++i] ?? '';
      continue;
    }
    if (arg.startsWith('--snapshot-dir=')) {
      options.snapshotDir = arg.slice('--snapshot-dir='.length);
      continue;
    }
    if (arg === '--dev-origin') {
      options.extraOrigins.push(argv[++i] ?? '');
      continue;
    }
    if (arg.startsWith('--dev-origin=')) {
      options.extraOrigins.push(arg.slice('--dev-origin='.length));
      continue;
    }
    throw new StudioError(`未知参数：${arg}`, 400, 'cli.unknown_arg');
  }

  if (!options.worldbook && !options.card && env.YGG_STUDIO_TARGET) {
    const target = env.YGG_STUDIO_TARGET.trim();
    if (/\.(?:json|png)$/i.test(target)) options.card = target;
    else options.worldbook = target;
  }

  if (!options.worldbook && !options.card) {
    options.worldbook = DEFAULT_EXAMPLE_WORLDBOOK;
  }

  return options;
}

const USAGE = `用法：node server/dev-server.mjs [--worldbook <目录> | --card <成品卡>] [选项]

选项：
  --worldbook <目录>       指定世界书目录或项目根目录（默认：../examples/三国演义/世界书）
  --card <文件>            以纯内存只读模式打开世界树成品卡（JSON / PNG）
  --port <端口>            监听端口（仅绑定 127.0.0.1，默认 4321，0 表示随机空闲端口）
  --snapshot-dir <目录>    自定义快照目录（须位于项目目录之外，默认写入系统临时目录）
  --dev-origin <URL>       允许同机 Vite 开发源（如 http://127.0.0.1:5173）
  --readonly               强制目录模式以只读打开
  -h, --help               显示帮助
`;

if (process.argv[1] && pathToFileURL(defaultPath.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const opts = parseServerArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(USAGE);
      process.exit(0);
    }
    const instance = await createStudioServer(opts);
    process.stdout.write(
      `Yggdrasill 作者工坊桥接服务已启动：${instance.url}\n`
      + `模式：${instance.mode === 'card' ? '成品卡只读' : (instance.readonly ? '目录只读' : '目录读写')} · 项目：${instance.workspace.projectName}\n`,
    );
    const shutdown = () => {
      instance.close().finally(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    process.stderr.write(`启动失败：${error?.message ?? String(error)}\n`);
    process.exit(1);
  }
}
