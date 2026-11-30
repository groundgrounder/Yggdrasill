import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import nodeZlib from 'node:zlib';
import {
  loadBrowserEngineBundle,
  readDirectoryAsBundle,
  REPO_ROOT,
} from './helpers/load-browser-engine.mjs';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function buildPngCard(cardJsonText, mode) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const b64 = Buffer.from(cardJsonText, 'utf8').toString('base64');

  let textChunk;
  if (mode === 'tEXt') {
    textChunk = makePngChunk('tEXt', Buffer.concat([Buffer.from('chara\0', 'latin1'), Buffer.from(b64, 'latin1')]));
  } else if (mode === 'zTXt') {
    const compressed = nodeZlib.deflateSync(Buffer.from(b64, 'latin1'));
    textChunk = makePngChunk(
      'zTXt',
      Buffer.concat([Buffer.from('chara\0', 'latin1'), Buffer.from([0]), compressed]),
    );
  } else if (mode === 'iTXt') {
    const compressed = nodeZlib.deflateSync(Buffer.from(b64, 'utf8'));
    textChunk = makePngChunk(
      'iTXt',
      Buffer.concat([
        Buffer.from('ccv3\0', 'latin1'),
        Buffer.from([1, 0]),
        Buffer.from('\0\0', 'latin1'),
        compressed,
      ]),
    );
  } else {
    throw new Error(`Unsupported PNG mode: ${mode}`);
  }

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    textChunk,
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

test('浏览器垫片：path / crypto(SHA-256) / zlib / buffer / util 与 node:fs/promises 防护', async () => {
  const mod = await loadBrowserEngineBundle();

  // node:path POSIX 语义
  assert.equal(mod.pathShim.join('/项目', '世界书', '../yggdrasill.yaml'), '/项目/yggdrasill.yaml');
  assert.equal(mod.pathShim.resolve('/项目/世界书', '..'), '/项目');
  assert.equal(mod.pathShim.relative('/项目/世界书', '/项目/世界书/设定/纪年.yaml'), '设定/纪年.yaml');
  assert.equal(mod.pathShim.dirname('/项目/世界书'), '/项目');
  assert.equal(mod.pathShim.basename('/项目/卡面.yaml', '.yaml'), '卡面');
  assert.equal(mod.pathShim.extname('事件.txt'), '.txt');
  assert.equal(mod.pathShim.isAbsolute('/项目'), true);
  assert.equal(mod.pathShim.sep, '/');
  assert.equal(mod.pathShim.posix.basename('/a/b/c.yaml'), 'c.yaml');

  // node:crypto SHA-256 与 Node crypto 逐字节等价
  const sampleText = '世界树 Yggdrasill 零 Node 引擎 SHA-256 校验\n';
  const expectedHash = nodeCrypto.createHash('sha256').update(sampleText, 'utf8').digest('hex');
  const shimHash = mod.cryptoShim.createHash('sha256').update(sampleText).digest('hex');
  assert.equal(shimHash, expectedHash);

  // node:zlib deflateSync / inflateSync 双向一致
  const rawBytes = Buffer.from('雾港·灯塔与三国演义 PNG zTXt/iTXt 压缩测试', 'utf8');
  const deflated = mod.zlibShim.deflateSync(rawBytes);
  const inflated = mod.zlibShim.inflateSync(deflated);
  assert.equal(inflated.toString('utf8'), rawBytes.toString('utf8'));
  assert.equal(mod.zlibShim.inflateSync(nodeZlib.deflateSync(rawBytes)).toString('utf8'), rawBytes.toString('utf8'));

  // node:buffer 核心能力
  const b1 = mod.bufferShim.Buffer.from('Hello 世界', 'utf8');
  const b64 = b1.toString('base64');
  assert.equal(mod.bufferShim.Buffer.from(b64, 'base64').toString('utf8'), 'Hello 世界');
  assert.equal(mod.bufferShim.Buffer.isBuffer(b1), true);
  assert.equal(b1.indexOf(0x6f), 4);
  const numBuf = mod.bufferShim.Buffer.from([0x00, 0x01, 0x02, 0x03]);
  assert.equal(numBuf.readUInt32BE(0), 0x00010203);

  // node:util isDeepStrictEqual
  assert.equal(mod.utilShim.isDeepStrictEqual({a: [1, {b: 'x'}]}, {a: [1, {b: 'x'}]}), true);
  assert.equal(mod.utilShim.isDeepStrictEqual({a: [1, {b: 'x'}]}, {a: [1, {b: 'y'}]}), false);

  // node:fs/promises 防护垫片禁止真实磁盘访问
  await assert.rejects(() => mod.fsPromisesShim.readFile('/etc/hosts'), /禁止直接调用 node:fs\/promises/);
});

test('A4 目录模式（雾港 + 三国演义）：纯内存 VFS 零 node:fs 全功能闭环', async () => {
  const mod = await loadBrowserEngineBundle();
  const engine = mod.createStudioEngine();

  // 1. 雾港目录模式
  const wugangBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'test/fixtures/雾港'));
  engine.loadDirectoryBundle(wugangBundle);

  const ws = await engine.getWorkspace();
  assert.equal(ws.mode, 'directory');
  assert.equal(ws.projectName, '雾港');
  assert.equal(ws.hasFace, true);
  assert.equal(ws.summary.errors, 0);

  const files = engine.listFiles();
  assert.equal(files.semantic.length, 8);
  assert.ok(files.files.length >= 87);
  assert.ok(files.tree.length > 0);

  const chk = await engine.runCheck();
  assert.equal(chk.passed, true);
  assert.equal(chk.errors, 0);

  const snap = await engine.getViewSnapshot();
  assert.ok(snap.事件.length > 0);
  const firstEventId = snap.事件[0].事件ID;

  const rel = await engine.getLocalRelations(firstEventId, 2);
  assert.equal(rel.center.id, firstEventId);
  assert.ok(rel.nodes.length >= 1);

  const wif = await engine.runWhatIf({排除: [firstEventId]});
  assert.ok(Array.isArray(wif.没发生));
  assert.ok(wif.没发生.includes(firstEventId));

  const firstPlace = snap.条目库?.地点?.标识?.[0];
  const ctx = await engine.previewContext({地点: firstPlace, raw: true});
  assert.ok(ctx.汇总.总字符 > 0);
  assert.ok(typeof ctx.正文 === 'string' && ctx.正文.length > 0);

  const treeMd = await engine.exportEventTreeMarkdown();
  assert.ok(treeMd.markdown.includes('# '));

  const sampleFile = engine.readFile('世界书/设定/纪年.yaml');
  const formatted = await engine.formatYaml(sampleFile.content, sampleFile.path);
  assert.equal(typeof formatted.text, 'string');

  const themes = engine.inspectThemes();
  assert.equal(themes.hasAppearance, false);
  assert.equal(themes.ok, true);

  // 增量更新后触发 YAML 行号提取与缓存失效
  engine.applyFileUpdate('世界书/设定/纪年.yaml', '前缀: "未闭合引号\n年位数: 3\n');
  const brokenCheck = await engine.runCheck();
  assert.equal(brokenCheck.passed, false);
  assert.ok(brokenCheck.errors > 0);
  assert.ok(brokenCheck.issues.some(i => i.项目路径 === '世界书/设定/纪年.yaml' && i.行号 >= 1));

  // 2. 三国演义目录模式（含外观主题）
  const sanguoBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'examples/三国演义'));
  engine.loadDirectoryBundle(sanguoBundle);
  const sgCheck = await engine.runCheck();
  assert.equal(sgCheck.passed, true);
  assert.equal(sgCheck.errors, 0);
  const sgThemes = engine.inspectThemes();
  assert.equal(sgThemes.hasAppearance, true);
  assert.equal(sgThemes.ok, true);
  assert.equal(sgThemes.themes.length, 1);
  assert.equal(sgThemes.themes[0].id, 'sanguo-scroll');
  assert.ok(sgThemes.themes[0].cssBytes > 0);
});

test('A4 成品卡只读模式（JSON 与 PNG tEXt / zTXt / iTXt）：全只读视图、解包还原与写操作 403', async () => {
  const mod = await loadBrowserEngineBundle();
  const engine = mod.createStudioEngine();

  // 先用零 Node wasmPack 打包雾港得到成品卡 JSON
  const wugangBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'test/fixtures/雾港'));
  engine.loadDirectoryBundle(wugangBundle);
  const packed = await engine.packCardInMemory();

  const cardVariants = [
    {label: 'JSON', path: '/virtual/雾港.json', bytes: Buffer.from(packed.cardJsonText, 'utf8'), isPng: false},
    {label: 'PNG-tEXt', path: '/virtual/雾港-text.png', bytes: buildPngCard(packed.cardJsonText, 'tEXt'), isPng: true},
    {label: 'PNG-zTXt', path: '/virtual/雾港-ztxt.png', bytes: buildPngCard(packed.cardJsonText, 'zTXt'), isPng: true},
    {label: 'PNG-iTXt', path: '/virtual/雾港-itxt.png', bytes: buildPngCard(packed.cardJsonText, 'iTXt'), isPng: true},
  ];

  for (const variant of cardVariants) {
    const cardEngine = mod.createStudioEngine();
    const cardInfo = await cardEngine.loadCardBytes(variant.path, variant.bytes);
    assert.equal(cardInfo.世界书哈希, packed.manifest.世界书哈希, `${variant.label} 世界书哈希应一致`);

    const ws = await cardEngine.getWorkspace();
    assert.equal(ws.mode, 'card', `${variant.label} mode`);
    assert.equal(ws.readonly, true, `${variant.label} readonly`);
    assert.equal(ws.summary.errors, 0, `${variant.label} 0 errors`);

    const fileTree = cardEngine.listFiles();
    assert.ok(fileTree.files.some(f => f.path === '卡面.yaml'), `${variant.label} 应含虚拟 卡面.yaml`);
    assert.ok(fileTree.files.every(f => f.readonly === true), `${variant.label} 全文件只读`);

    const search = cardEngine.searchFiles('雾港');
    assert.ok(search.totalMatches > 0, `${variant.label} 内存搜索应命中`);

    const snap = await cardEngine.getViewSnapshot();
    const firstEventId = snap.事件[0].事件ID;
    const rel = await cardEngine.getLocalRelations(firstEventId, 2);
    assert.equal(rel.center.id, firstEventId);

    const wif = await cardEngine.runWhatIf({排除: [firstEventId]});
    assert.ok(Array.isArray(wif.没发生));

    const ctx = await cardEngine.previewContext({地点: snap.条目库?.地点?.标识?.[0], raw: true});
    assert.ok(ctx.汇总.总字符 > 0);

    const md = await cardEngine.exportEventTreeMarkdown();
    assert.ok(md.markdown.length > 0);

    const themes = cardEngine.inspectThemes();
    assert.equal(themes.ok, true);

    // 写操作严格 403
    assert.throws(
      () => cardEngine.applyFileUpdate('世界书/设定/纪年.yaml', 'x: 1\n'),
      err => err.status === 403,
      `${variant.label} applyFileUpdate 应返回 403`,
    );
    await assert.rejects(
      () => cardEngine.formatYaml('a: 1\n'),
      err => err.status === 403,
      `${variant.label} formatYaml 应返回 403`,
    );
    await assert.rejects(
      () => cardEngine.packCardInMemory(),
      err => err.status === 403,
      `${variant.label} packCardInMemory 应返回 403`,
    );

    // prepareUnpackFromCardBytes 含封面还原
    const unpacked = await mod.prepareUnpackFromCardBytes(variant.bytes, variant.path);
    assert.equal(unpacked.worldbookHash, packed.manifest.世界书哈希);
    assert.equal(unpacked.hasCover, variant.isPng);
    assert.equal(
      unpacked.files.some(f => f.path === '封面.png' && f.base64 === true),
      variant.isPng,
    );
  }
});
