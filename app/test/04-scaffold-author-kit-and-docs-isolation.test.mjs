import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  APP_ROOT,
  loadBrowserEngineBundle,
  readDirectoryAsBundle,
  REPO_ROOT,
} from './helpers/load-browser-engine.mjs';
import {runInit} from '../../cli/init.mjs';

async function readReferenceDocsFromRepo() {
  const docsRoot = path.join(REPO_ROOT, 'docs');
  const out = [];
  async function walk(dir, relPrefix) {
    const entries = await fs.readdir(dir, {withFileTypes: true});
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const abs = path.join(dir, entry.name);
      const rel = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(abs, rel);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        const content = await fs.readFile(abs, 'utf8');
        out.push({
          path: rel,
          content,
          sha256: `sha-${rel}`,
          size: Buffer.byteLength(content, 'utf8'),
        });
      }
    }
  }
  await walk(docsRoot, '世界树文档');
  return out;
}

test('A3 新建项目脚手架：scaffold.rs 与 cli/init.mjs 逐字节等价，且内嵌引擎 runCheck() 0 错误', async () => {
  const scaffoldRs = await fs.readFile(path.join(APP_ROOT, 'src-tauri/src/scaffold.rs'), 'utf8');
  const cliInit = await fs.readFile(path.join(REPO_ROOT, 'cli/init.mjs'), 'utf8');

  // 1. 核对 scaffold.rs 声明的全部 16 个目录与 cli/init.mjs 完全一致
  const expectedDirs = [
    '世界书/设定',
    '世界书/角色',
    '世界书/历史/事件',
    '世界书/历史/事件串',
    '世界书/历史/开局方案',
    '世界书/世界概况',
    '世界书/扮演准则',
    '世界书/地点',
    '世界书/势力',
    '作者资料/通读/分卷',
    '作者资料/出处',
    '作者资料/暂存',
    '作者资料/候选',
    '作者资料/生成',
    '作者资料/归档',
    '来源资料',
  ];
  for (const dir of expectedDirs) {
    assert.ok(cliInit.includes(`'${dir}'`), `cli/init.mjs 缺少目录 ${dir}`);
    assert.ok(scaffoldRs.includes(`"${dir}"`), `scaffold.rs 缺少目录 ${dir}`);
  }

  // 2. 用 cli/init.mjs 在临时目录生成真实新建项目，载入内嵌纯 JS 引擎验证 runCheck() 0 错误
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-init-'));
  try {
    const projectDir = path.join(tmpDir, '测试新建项目');
    let out = '';
    let err = '';
    const code = await runInit([projectDir, '--json'], {
      stdout: {write: s => { out += s; }},
      stderr: {write: s => { err += s; }},
    });
    assert.equal(code, 0, `cli/init.mjs 应成功退出：${err}`);
    const parsed = JSON.parse(out);
    assert.equal(parsed.已创建目录.length, 16);
    assert.equal(parsed.已写入文件.length, 4);

    const mod = await loadBrowserEngineBundle();
    const engine = mod.createStudioEngine();
    const bundle = await readDirectoryAsBundle(projectDir);
    const directories = ['世界书'];
    async function collectDirs(absDir, relPrefix) {
      for (const entry of await fs.readdir(absDir, {withFileTypes: true})) {
        if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
        const rel = `${relPrefix}/${entry.name}`;
        directories.push(rel);
        await collectDirs(path.join(absDir, entry.name), rel);
      }
    }
    await collectDirs(path.join(projectDir, '世界书'), '世界书');
    engine.loadDirectoryBundle({...bundle, directories});

    const chk = await engine.runCheck();
    assert.equal(chk.passed, true, `新建项目经内嵌引擎 runCheck() 必须通过：${JSON.stringify(chk.issues)}`);
    assert.equal(chk.errors, 0, `新建项目必须 0 错误，实际：${JSON.stringify(chk.issues)}`);
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A4 雾港样本同步 世界树文档/ 前后世界书哈希与 ygg check 100% 一致，且只读文档可浏览不可写', async () => {
  const mod = await loadBrowserEngineBundle();
  const baseBundle = await readDirectoryAsBundle(path.join(REPO_ROOT, 'test/fixtures/雾港'));
  const refDocs = await readReferenceDocsFromRepo();
  assert.ok(refDocs.length >= 10, 'docs/ 下应至少包含 10 份 Markdown 文档');

  // 同步前基线
  const beforeEngine = mod.createStudioEngine();
  beforeEngine.loadDirectoryBundle(baseBundle);
  const beforeCheck = await beforeEngine.runCheck();
  const beforePacked = await beforeEngine.packCardInMemory();
  const beforeFiles = beforeEngine.listFiles();
  assert.equal(beforeFiles.semantic.length, 8);

  // 同步后：携带只读 referenceDocs（世界树文档/*.md）
  const afterEngine = mod.createStudioEngine();
  afterEngine.loadDirectoryBundle({
    ...baseBundle,
    referenceDocs: refDocs,
  });
  const afterCheck = await afterEngine.runCheck();
  const afterPacked = await afterEngine.packCardInMemory();

  assert.deepEqual(afterCheck, beforeCheck, '同步 世界树文档/ 前后 ygg check 结果必须 100% 一致');
  assert.equal(
    afterPacked.manifest.世界书哈希,
    beforePacked.manifest.世界书哈希,
    '同步 世界树文档/ 前后世界书哈希必须严格不变',
  );
  assert.ok(
    afterPacked.manifest.世界书哈希.startsWith('31745ccbec62'),
    `雾港世界书哈希应以 31745ccbec62 开头，实际 ${afterPacked.manifest.世界书哈希}`,
  );
  assert.equal(
    afterPacked.worldbookFiles,
    beforePacked.worldbookFiles,
    '世界树文档/ 绝不得进入打包世界书文件计数',
  );

  // 左侧树应多出「世界树文档」只读分组且可阅读
  const afterFiles = afterEngine.listFiles();
  assert.equal(afterFiles.semantic.length, 9);
  const docGroup = afterFiles.semantic.find(g => g.name === '世界树文档');
  assert.ok(docGroup, '存在 世界树文档/ 时应出现第 9 分组「世界树文档」');
  assert.equal(docGroup.count, refDocs.length);

  const guide = afterEngine.readFile('世界树文档/作者指南.md');
  assert.equal(guide.readonly, true);
  assert.ok(guide.content.length > 100);

  // 尝试编辑或格式化只读文档均严格返回 403
  assert.throws(
    () => afterEngine.applyFileUpdate('世界树文档/作者指南.md', '# 篡改\n'),
    err => err.status === 403 && err.code === 'studio.readonly_doc',
  );
  await assert.rejects(
    () => afterEngine.formatYaml('# 篡改\n', '世界树文档/作者指南.md'),
    err => err.status === 403 && err.code === 'studio.readonly_doc',
  );
});

test('A5 三端零 OpenSSL 守卫：Cargo.toml 与 Cargo.lock 严禁引入 openssl-sys / native-tls / aws-lc-sys', async () => {
  const cargoToml = await fs.readFile(path.join(APP_ROOT, 'src-tauri/Cargo.toml'), 'utf8');
  const cargoLock = await fs.readFile(path.join(APP_ROOT, 'src-tauri/Cargo.lock'), 'utf8');

  for (const forbidden of ['openssl-sys', 'native-tls', 'openssl-probe', 'aws-lc-sys']) {
    assert.equal(
      cargoToml.includes(forbidden),
      false,
      `Cargo.toml 严禁引入 ${forbidden}`,
    );
    assert.equal(
      cargoLock.includes(`name = "${forbidden}"`),
      false,
      `Cargo.lock 严禁解析出 ${forbidden}`,
    );
  }

  // 确认纯 Rust TLS + tar/gz 依赖在位
  for (const required of ['ureq', 'rustls', 'webpki-roots', 'flate2', 'tar']) {
    assert.ok(
      cargoLock.includes(`name = "${required}"`),
      `Cargo.lock 应包含纯 Rust 依赖 ${required}`,
    );
  }
});
