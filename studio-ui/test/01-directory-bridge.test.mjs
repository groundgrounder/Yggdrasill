import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStudioServer} from '../server/dev-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const WUGANG_SRC = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');
const SANGUO_WORLDBOOK = path.join(REPO_ROOT, 'examples', '三国演义', '世界书');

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

async function apiGet(baseUrl, pathname) {
  const res = await fetch(`${baseUrl}${pathname}`);
  const data = await res.json();
  return {status: res.status, data};
}

async function apiPost(baseUrl, token, pathname, body = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Studio-Token': token,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return {status: res.status, data};
}

test('目录模式（雾港临时副本）：全链路读写、409并发冲突、格式化、搜索、推演、打包与解包往返', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-test-wugang-'));
  const projectCopy = path.join(tmpBase, '雾港');
  const snapDir = path.join(tmpBase, 'snaps');
  const packOut = path.join(tmpBase, 'packed', '雾港.json');
  const unpackOut = path.join(tmpBase, 'unpacked');

  await copyDir(WUGANG_SRC, projectCopy);
  const srv = await createStudioServer({
    worldbook: path.join(projectCopy, '世界书'),
    port: 0,
    snapshotDir: snapDir,
  });

  try {
    const boot = await apiGet(srv.url, '/api/bootstrap');
    assert.equal(boot.status, 200);
    assert.equal(boot.data.mode, 'directory');
    assert.equal(boot.data.readonly, false);
    const token = boot.data.token;

    const caps = await apiGet(srv.url, '/api/capabilities');
    assert.equal(caps.status, 200);
    assert.equal(caps.data.hostKind, 'http');
    assert.equal(caps.data.canWrite, true);
    assert.equal(caps.data.canSnapshot, true);
    assert.equal(caps.data.canTerminal, false);
    assert.equal(caps.data.canPack, true);
    assert.equal(caps.data.canUnpack, true);

    const ws = await apiGet(srv.url, '/api/workspace');
    assert.equal(ws.status, 200);
    assert.equal(ws.data.mode, 'directory');
    assert.equal(ws.data.hasFace, true);
    assert.ok(ws.data.summary.events > 0);
    assert.ok(ws.data.summary.groups > 0);

    // 语义树与目录树
    const files = await apiGet(srv.url, '/api/files');
    assert.equal(files.status, 200);
    assert.ok(Array.isArray(files.data.semantic));
    assert.ok(files.data.semantic.some(g => g.name === '设定' && g.count > 0));
    assert.ok(files.data.semantic.some(g => g.name === '事件' && g.count > 0));
    assert.ok(files.data.semantic.some(g => g.name === '卡面与外观' && g.count > 0));
    assert.ok(Array.isArray(files.data.tree) && files.data.tree.length > 0);
    assert.ok(files.data.files.some(f => f.path === '卡面.yaml'));

    // 读取与写入 + 乐观并发 409
    const firstEventFile = files.data.files.find(f => f.path.endsWith('/事件.txt'));
    assert.ok(firstEventFile, '应存在事件文件');
    const read1 = await apiGet(srv.url, `/api/file?path=${encodeURIComponent(firstEventFile.path)}`);
    assert.equal(read1.status, 200);
    assert.equal(read1.data.readonly, false);
    const origContent = read1.data.content;
    const origHash = read1.data.sha256;

    // 过期哈希写入应返回 409
    const conflict = await apiPost(srv.url, token, '/api/file/write', {
      path: firstEventFile.path,
      content: `${origContent}\n# test`,
      expectedSha256: '0'.repeat(64),
    });
    assert.equal(conflict.status, 409);

    // 合法哈希写入应成功并返回最新 sha256 与 check
    const updatedContent = `${origContent.trimEnd()}\n# studio-comment\n`;
    const written = await apiPost(srv.url, token, '/api/file/write', {
      path: firstEventFile.path,
      content: updatedContent,
      expectedSha256: origHash,
    });
    assert.equal(written.status, 200);
    assert.notEqual(written.data.sha256, origHash);
    assert.equal(written.data.check.passed, true);

    // 故意写入非法 YAML 验证实时 check 报错与行号提取
    const badYamlRes = await apiPost(srv.url, token, '/api/file/write', {
      path: firstEventFile.path,
      content: '事件ID: broken\n  bad_indent: [unclosed\n',
      expectedSha256: written.data.sha256,
    });
    assert.equal(badYamlRes.status, 200);
    assert.ok(badYamlRes.data.check.errors > 0);
    assert.ok(badYamlRes.data.check.issues.some(i => i.级别 === '错误' && Number.isInteger(i.行号) && i.行号 >= 1));

    // 恢复原内容
    const restore = await apiPost(srv.url, token, '/api/file/write', {
      path: firstEventFile.path,
      content: origContent,
      expectedSha256: badYamlRes.data.sha256,
    });
    assert.equal(restore.status, 200);
    assert.equal(restore.data.check.errors, 0);

    // YAML 格式化
    const fmt = await apiPost(srv.url, token, '/api/yaml/format', {
      path: firstEventFile.path,
      content: origContent,
    });
    assert.equal(fmt.status, 200);
    assert.equal(typeof fmt.data.text, 'string');
    assert.equal(typeof fmt.data.changed, 'boolean');

    // 全库搜索
    const search = await apiGet(srv.url, `/api/search?q=${encodeURIComponent('秦守')}`);
    assert.equal(search.status, 200);
    assert.ok(search.data.totalMatches > 0);
    assert.ok(search.data.matches.length > 0);
    assert.ok(search.data.matches[0].line >= 1);

    // runCheck / getViewSnapshot / getLocalRelations / runWhatIf / previewContext / exportEventTreeMarkdown
    const check = await apiGet(srv.url, '/api/check');
    assert.equal(check.status, 200);
    assert.equal(check.data.errors, 0);

    const view = await apiGet(srv.url, '/api/view');
    assert.equal(view.status, 200);
    assert.ok(view.data.事件.length > 0);
    const sampleEventId = view.data.事件[0].事件ID;

    const rel = await apiGet(srv.url, `/api/relations?eventId=${encodeURIComponent(sampleEventId)}&depth=3`);
    assert.equal(rel.status, 200);
    assert.equal(rel.data.eventId, sampleEventId);
    assert.equal(rel.data.depth, 3);
    assert.equal(rel.data.center.id, sampleEventId);

    const wif = await apiPost(srv.url, token, '/api/what-if', {
      排除: [sampleEventId],
    });
    assert.equal(wif.status, 200);
    assert.ok(Array.isArray(wif.data.没发生));
    assert.ok(wif.data.没发生.includes(sampleEventId));

    const ctx = await apiPost(srv.url, token, '/api/context-preview', {
      地点: view.data.条目库.地点?.标识?.[0],
      raw: true,
    });
    assert.equal(ctx.status, 200);
    assert.ok(ctx.data.汇总.总字符 > 0);
    assert.equal(typeof ctx.data.正文, 'string');

    const md = await apiGet(srv.url, '/api/tree-markdown');
    assert.equal(md.status, 200);
    assert.ok(md.data.markdown.includes('# 事件树：'));

    // 打包 + 解包往返
    const fakeCompat = 'a'.repeat(64);
    const packed = await apiPost(srv.url, token, '/api/pack', {
      compatible: [fakeCompat],
      outputPath: packOut,
    });
    assert.equal(packed.status, 200);
    assert.equal(packed.data.ok, true);
    assert.equal(packed.data.outputPath, packOut);
    assert.ok(packed.data.scriptChars > 1000);
    assert.ok(packed.data.worldbookFiles > 0);
    assert.equal(packed.data.programFiles, 41);
    assert.ok(packed.data.manifest.兼容程序.includes(fakeCompat));

    const unpacked = await apiPost(srv.url, token, '/api/unpack', {
      cardPath: packOut,
      outputDir: unpackOut,
    });
    assert.equal(unpacked.status, 200);
    assert.equal(unpacked.data.ok, true);
    assert.equal(unpacked.data.worldbookHash, packed.data.manifest.世界书哈希);
    assert.ok(unpacked.data.writtenFiles.includes('卡面.yaml'));
  } finally {
    await srv.close();
    await fs.rm(tmpBase, {recursive: true, force: true});
  }
});

test('目录模式（examples/三国演义）：示范主题校验通过、只读视图完整且内置示例默认防写', async () => {
  const srv = await createStudioServer({
    worldbook: SANGUO_WORLDBOOK,
    port: 0,
  });

  try {
    const boot = await apiGet(srv.url, '/api/bootstrap');
    assert.equal(boot.status, 200);
    assert.equal(boot.data.mode, 'directory');
    assert.equal(boot.data.readonly, true);

    const check = await apiGet(srv.url, '/api/check');
    assert.equal(check.status, 200);
    assert.equal(check.data.errors, 0);

    const themes = await apiGet(srv.url, '/api/themes');
    assert.equal(themes.status, 200);
    assert.equal(themes.data.hasAppearance, true);
    assert.equal(themes.data.ok, true);
    assert.ok(themes.data.themes.some(t => t.id === 'sanguo-scroll'));

    const search = await apiGet(srv.url, `/api/search?q=${encodeURIComponent('刘备')}`);
    assert.equal(search.status, 200);
    assert.ok(search.data.totalMatches > 0);

    // 内置示例默认禁止写入，防止脏仓
    const writeAttempt = await apiPost(srv.url, boot.data.token, '/api/file/write', {
      path: '卡面.yaml',
      content: 'test: 1\n',
    });
    assert.equal(writeAttempt.status, 403);
  } finally {
    await srv.close();
  }
});
