import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStudioServer} from '../server/dev-server.mjs';
import {packCard} from '../../adapter/pack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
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

test('成品卡只读模式（--card）与安全防线：全部只读视图可用、写/格式化/快照回滚/打包均严格 403、防路径穿越与令牌校验', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-test-card-'));
  const projectCopy = path.join(tmpBase, '雾港');
  const cardPath = path.join(tmpBase, '雾港-card.json');
  await copyDir(WUGANG_SRC, projectCopy);

  const packRes = await packCard({
    projectDir: projectCopy,
    faceFile: path.join(projectCopy, '卡面.yaml'),
    repo: REPO_ROOT,
    adapterDir: path.join(REPO_ROOT, 'adapter'),
    stdout: {write() {}},
    stderr: {write() {}},
  });
  await fs.copyFile(packRes.cardFile, cardPath);

  // 非 127.0.0.1 绑定必须拒绝
  await assert.rejects(
    () => createStudioServer({card: cardPath, port: 0, host: '0.0.0.0'}),
    /127\.0\.0\.1/,
  );

  const srv = await createStudioServer({card: cardPath, port: 0});
  try {
    const bootRes = await fetch(`${srv.url}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    assert.equal(boot.mode, 'card');
    assert.equal(boot.readonly, true);
    const token = boot.token;

    // 能力声明与只读视图
    const caps = await (await fetch(`${srv.url}/api/capabilities`)).json();
    assert.equal(caps.canWrite, false);
    assert.equal(caps.canSnapshot, false);
    assert.equal(caps.canPack, false);
    assert.equal(caps.canTerminal, false);

    const ws = await (await fetch(`${srv.url}/api/workspace`)).json();
    assert.equal(ws.mode, 'card');
    assert.equal(ws.readonly, true);
    assert.ok(ws.cardInfo?.卡ID);

    const files = await (await fetch(`${srv.url}/api/files`)).json();
    assert.ok(files.semantic.some(g => g.name === '事件' && g.count > 0));
    assert.ok(files.files.every(f => f.readonly === true));

    const firstFile = files.files[0];
    const readRes = await fetch(`${srv.url}/api/file?path=${encodeURIComponent(firstFile.path)}`);
    assert.equal(readRes.status, 200);
    const readData = await readRes.json();
    assert.equal(readData.readonly, true);

    const view = await (await fetch(`${srv.url}/api/view`)).json();
    assert.ok(view.事件.length > 0);

    const rel = await fetch(`${srv.url}/api/relations?eventId=${encodeURIComponent(view.事件[0].事件ID)}&depth=2`);
    assert.equal(rel.status, 200);

    const md = await fetch(`${srv.url}/api/tree-markdown`);
    assert.equal(md.status, 200);

    const wif = await fetch(`${srv.url}/api/what-if`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Studio-Token': token},
      body: JSON.stringify({排除: [view.事件[0].事件ID]}),
    });
    assert.equal(wif.status, 200);

    const ctx = await fetch(`${srv.url}/api/context-preview`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Studio-Token': token},
      body: JSON.stringify({raw: true}),
    });
    assert.equal(ctx.status, 200);

    // 成品卡模式下全部写/格式化/快照/回滚/打包接口必须返回 403
    const forbiddenCalls = [
      ['/api/file/write', {path: firstFile.path, content: 'x: 1\n'}],
      ['/api/yaml/format', {path: firstFile.path, content: 'x: 1\n'}],
      ['/api/snapshots', {label: 'test'}],
      ['/api/snapshots/rollback-file', {snapshotId: 'snap-1234', path: firstFile.path}],
      ['/api/snapshots/rollback-all', {snapshotId: 'snap-1234'}],
      ['/api/pack', {}],
    ];
    for (const [endpoint, body] of forbiddenCalls) {
      const r = await fetch(`${srv.url}${endpoint}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Studio-Token': token},
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 403, `${endpoint} 在成品卡只读模式下须返回 403`);
    }

    // 安全防线：缺少或错误 X-Studio-Token 拒绝（403）
    const noToken = await fetch(`${srv.url}/api/what-if`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({}),
    });
    assert.equal(noToken.status, 403);

    const badToken = await fetch(`${srv.url}/api/what-if`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Studio-Token': 'wrong-token'},
      body: JSON.stringify({}),
    });
    assert.equal(badToken.status, 403);

    // 安全防线：伪造 Origin 拒绝（403）
    const badOrigin = await fetch(`${srv.url}/api/workspace`, {
      headers: {Origin: 'https://evil.example'},
    });
    assert.equal(badOrigin.status, 403);

    // 安全防线：路径穿越拒绝（400）
    for (const badPath of ['../package.json', '世界书/../../etc/passwd', '/etc/passwd', '__proto__/a.yaml']) {
      const r = await fetch(`${srv.url}/api/file?path=${encodeURIComponent(badPath)}`);
      assert.equal(r.status, 400, `非法路径 ${badPath} 须返回 400`);
    }

    // 安全防线：危险原型键拒绝（400）
    const protoBody = await fetch(`${srv.url}/api/what-if`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Studio-Token': token},
      body: '{"__proto__":{"polluted":true}}',
    });
    assert.equal(protoBody.status, 400);

    // 生产静态托管：已构建 studio-ui/dist 时可直接返回 index.html
    const htmlRes = await fetch(`${srv.url}/`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('Yggdrasill 作者工坊'));
  } finally {
    await srv.close();
    await fs.rm(tmpBase, {recursive: true, force: true});
  }
});
