import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');
const WORKER_SCRIPT = path.join(STUDIO_ROOT, 'server', 'worker-stdio.mjs');
const WUGANG_SRC = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');

async function copyDir(src, dst) {
  await fs.mkdir(dst, {recursive: true});
  const entries = await fs.readdir(src, {withFileTypes: true});
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else if (entry.isFile()) await fs.copyFile(s, d);
  }
}

function createWorkerClient() {
  const child = spawn(process.execPath, [WORKER_SCRIPT], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let seq = 1;
  const pending = new Map();
  const stderrChunks = [];
  child.stderr.on('data', chunk => stderrChunks.push(chunk.toString('utf8')));

  const rl = readline.createInterface({input: child.stdout, crlfDelay: Infinity});
  rl.on('line', line => {
    const msg = JSON.parse(line);
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter.resolve(msg);
    }
  });

  function call(method, params = {}) {
    const id = seq++;
    return new Promise((resolve, reject) => {
      pending.set(id, {resolve, reject});
      child.stdin.write(`${JSON.stringify({id, method, params})}\n`);
    });
  }

  async function close() {
    try {
      await call('shutdown');
    } catch {
      child.kill();
    }
    rl.close();
    await new Promise(resolve => {
      if (child.exitCode !== null) resolve();
      else child.once('exit', () => resolve());
    });
  }

  return {call, close, child, stderrChunks};
}

test('worker-stdio.mjs：零端口 NDJSON RPC 闭环（雾港目录模式 + 成品卡只读 403 模式）', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-worker-stdio-'));
  const projectCopy = path.join(tmpBase, '雾港');
  const packOut = path.join(tmpBase, 'packed', '雾港.json');
  const unpackOut = path.join(tmpBase, 'unpacked');
  await copyDir(WUGANG_SRC, projectCopy);

  const client = createWorkerClient();
  try {
    const pong = await client.call('ping');
    assert.equal(pong.ok, true);
    assert.equal(pong.result.pong, true);

    const emptyWs = await client.call('getWorkspace');
    assert.equal(emptyWs.ok, true);
    assert.equal(emptyWs.result, null);

    // 1. 打开雾港临时副本（目录模式）
    const opened = await client.call('openWorkspace', {
      mode: 'directory',
      path: projectCopy,
    });
    assert.equal(opened.ok, true);
    assert.equal(opened.result.mode, 'directory');
    assert.equal(opened.result.readonly, false);
    assert.ok(opened.result.info.summary.events > 0);

    const files = await client.call('listFiles');
    assert.equal(files.ok, true);
    assert.ok(files.result.files.some(f => f.path === '卡面.yaml'));

    const check = await client.call('runCheck');
    assert.equal(check.ok, true);
    assert.equal(check.result.passed, true);
    assert.equal(check.result.errors, 0);

    const snap = await client.call('getViewSnapshot');
    assert.equal(snap.ok, true);
    assert.ok(snap.result.事件.length > 0);
    const sampleEventId = snap.result.事件[0].事件ID;

    const rel = await client.call('getLocalRelations', {eventId: sampleEventId, depth: 2});
    assert.equal(rel.ok, true);
    assert.equal(rel.result.center.id, sampleEventId);

    const wif = await client.call('runWhatIf', {排除: [sampleEventId]});
    assert.equal(wif.ok, true);
    assert.ok(wif.result.没发生.includes(sampleEventId));

    const ctx = await client.call('previewContext', {
      地点: snap.result.条目库.地点?.标识?.[0],
      raw: true,
    });
    assert.equal(ctx.ok, true);
    assert.ok(ctx.result.汇总.总字符 > 0);

    const md = await client.call('exportEventTreeMarkdown');
    assert.equal(md.ok, true);
    assert.ok(md.result.markdown.includes('# 事件树：'));

    const themes = await client.call('inspectThemes');
    assert.equal(themes.ok, true);
    assert.equal(themes.result.ok, true);

    const firstEventFile = files.result.files.find(f => f.path.endsWith('/事件.txt'));
    const readEv = await client.call('readFile', {path: firstEventFile.path});
    assert.equal(readEv.ok, true);
    const fmt = await client.call('formatYaml', {
      path: firstEventFile.path,
      content: readEv.result.content,
    });
    assert.equal(fmt.ok, true);
    assert.equal(typeof fmt.result.text, 'string');

    // 打包 + 解包
    const packed = await client.call('packCard', {outputPath: packOut});
    assert.equal(packed.ok, true);
    assert.equal(packed.result.outputPath, packOut);
    assert.equal(packed.result.programFiles, 40);

    const unpacked = await client.call('unpackCard', {
      cardPath: packOut,
      outputDir: unpackOut,
    });
    assert.equal(unpacked.ok, true);
    assert.equal(unpacked.result.worldbookHash, packed.result.manifest.世界书哈希);

    // 2. 切换至成品卡只读模式并验证 403 边界
    const cardWs = await client.call('openWorkspace', {
      mode: 'card',
      path: packOut,
    });
    assert.equal(cardWs.ok, true);
    assert.equal(cardWs.result.mode, 'card');
    assert.equal(cardWs.result.readonly, true);

    const cardCheck = await client.call('runCheck');
    assert.equal(cardCheck.ok, true);
    assert.equal(cardCheck.result.errors, 0);

    const cardFace = await client.call('readFile', {path: '卡面.yaml'});
    assert.equal(cardFace.ok, true);
    assert.equal(cardFace.result.readonly, true);

    const cardPackErr = await client.call('packCard', {});
    assert.equal(cardPackErr.ok, false);
    assert.equal(cardPackErr.error.status, 403);

    const cardFmtErr = await client.call('formatYaml', {content: 'a: 1\n'});
    assert.equal(cardFmtErr.ok, false);
    assert.equal(cardFmtErr.error.status, 403);
  } finally {
    await client.close();
    await fs.rm(tmpBase, {recursive: true, force: true});
  }
});

test('BottomTerminalPanel 切主题不重建 PTY 会话守卫', async () => {
  const src = await fs.readFile(
    path.join(STUDIO_ROOT, 'src', 'components', 'BottomTerminalPanel.tsx'),
    'utf8',
  );
  // PTY spawn 所在 useEffect 的依赖数组不得包含 theme
  const spawnEffectMatch = src.match(/termBridge\s*\.\s*spawn\([\s\S]*?return\s*\(\)\s*=>\s*\{[\s\S]*?\};\s*\},\s*\[([^\]]*)\]\);/);
  assert.ok(spawnEffectMatch, '应找到 PTY 生命周期 useEffect');
  const deps = spawnEffectMatch[1].split(',').map(s => s.trim());
  assert.equal(deps.includes('theme'), false, 'PTY 生命周期 useEffect 不得依赖 theme');
  // 应存在仅更新 term.options.theme 的独立 useEffect
  assert.match(src, /term\.options\.theme\s*=/, '应存在仅更新 term.options.theme 的独立 effect');
});
