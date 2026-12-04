import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createStudioWorkspace} from '../server/workspace.mjs';
import {createStudioServer} from '../server/dev-server.mjs';
import {checkWorldbook} from '../../checker/index.mjs';
import {inspectCard, unpackCard} from '../../adapter/unpack.mjs';
import {embedCardInPng} from '../../core/sha256.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');
const WUGANG_FIXTURE = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');
const SANGUO_EXAMPLE = path.join(REPO_ROOT, 'examples', '三国演义');

// 最小合法 1×1 PNG（仅用于测试封面封装与读写往返）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
);

async function copyDir(src, dst) {
  await fs.mkdir(dst, {recursive: true});
  for (const entry of await fs.readdir(src, {withFileTypes: true})) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else if (entry.isFile()) await fs.copyFile(s, d);
  }
}

async function loadTsModule(relPath) {
  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, relPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

test('A2 HTTP/Workspace 旧卡兼容指纹静态提取（JSON / PNG）与带封面 .png 打包无损往返', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio14-pack-'));
  try {
    const projDir = path.join(tmpDir, '雾港副本');
    await copyDir(WUGANG_FIXTURE, projDir);

    const ws = await createStudioWorkspace({
      worldbook: projDir,
      snapshotDir: path.join(tmpDir, 'snaps'),
    });

    // 1. 打包 JSON 成品卡（带一条历史兼容指纹）
    const fakeOldFp = 'a'.repeat(64);
    const jsonOut = path.join(tmpDir, 'dist', '雾港-json.json');
    const jsonPack = await ws.packCard({
      compatible: [fakeOldFp],
      outputPath: jsonOut,
    });
    assert.equal(jsonPack.ok, true);
    assert.equal(jsonPack.outputPath, jsonOut);

    // 2. 从 JSON 成品卡提取指纹
    const inspectedJson = await ws.inspectCardFingerprints(jsonOut);
    assert.equal(inspectedJson.cardId, jsonPack.manifest.卡ID);
    assert.equal(inspectedJson.programFingerprint, jsonPack.manifest.程序指纹);
    assert.deepEqual(inspectedJson.compatible, [fakeOldFp]);

    // 3. 附带合法封面 PNG 导出 .png 成品卡（即使传入 .json 后缀也会按封面输出 .png）
    const pngOutReq = path.join(tmpDir, 'dist', '雾港-cover.json');
    const pngPack = await ws.packCard({
      compatible: [fakeOldFp],
      outputPath: pngOutReq,
      coverPngBase64: TINY_PNG.toString('base64'),
    });
    assert.equal(pngPack.ok, true);
    assert.equal(pngPack.outputPath.endsWith('.png'), true);
    assert.ok(pngPack.bytes > TINY_PNG.length);

    // 校验 PNG 成品卡 100% 通过 inspectCard / unpackCard 无损往返且无作者资料泄露
    const inspectedPngCard = await inspectCard(pngPack.outputPath);
    assert.equal(inspectedPngCard.format, 'png');
    assert.equal(inspectedPngCard.manifest.世界书哈希, pngPack.manifest.世界书哈希);
    assert.equal(inspectedPngCard.manifest.程序指纹, pngPack.manifest.程序指纹);
    assert.equal(Object.keys(inspectedPngCard.bundle.files).some(p => p.includes('/作者资料/')), false);

    const unpackDir = path.join(tmpDir, 'unpacked-from-png');
    const unpacked = await unpackCard(pngPack.outputPath, unpackDir);
    assert.equal(unpacked.已提取封面, true);
    assert.equal(unpacked.世界书哈希, pngPack.manifest.世界书哈希);

    // 4. 从 PNG 成品卡提取指纹
    const inspectedPngFp = await ws.inspectCardFingerprints(pngPack.outputPath);
    assert.equal(inspectedPngFp.programFingerprint, pngPack.manifest.程序指纹);
    assert.deepEqual(inspectedPngFp.compatible, [fakeOldFp]);

    // 5. 非法旧卡与非法封面字节均明确报错
    const badFile = path.join(tmpDir, 'not-a-card.json');
    await fs.writeFile(badFile, '{"hello":"world"}', 'utf8');
    await assert.rejects(() => ws.inspectCardFingerprints(badFile));

    await assert.rejects(
      () => ws.packCard({coverPngBase64: Buffer.from('NOT_A_PNG_FILE').toString('base64')}),
      err => err?.code === 'pack.invalid_cover' && err?.status === 400,
    );

    // 6. 验证手工 embedCardInPng 的 PNG 同样可静态提取
    const rawCardObj = JSON.parse(await fs.readFile(jsonOut, 'utf8'));
    const embeddedPng = embedCardInPng(new Uint8Array(TINY_PNG), rawCardObj);
    const manualPngPath = path.join(tmpDir, 'manual.png');
    await fs.writeFile(manualPngPath, embeddedPng);
    const manualFp = await ws.inspectCardFingerprints(manualPngPath);
    assert.equal(manualFp.programFingerprint, jsonPack.manifest.程序指纹);
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A3 文件管理安全边界（新建/批量原子新建/重命名/删除/清理空父目录/403/409/符号链接防护）与 HTTP API', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio14-fileops-'));
  let srv = null;
  try {
    const projDir = path.join(tmpDir, '雾港副本');
    await copyDir(WUGANG_FIXTURE, projDir);

    srv = await createStudioServer({
      worldbook: projDir,
      port: 0,
      snapshotDir: path.join(tmpDir, 'snaps'),
    });

    const post = async (endpoint, body) => {
      const res = await fetch(`${srv.url}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Studio-Token': srv.token,
        },
        body: JSON.stringify(body),
      });
      return {status: res.status, data: await res.json()};
    };

    // 1. 新建文件（自动建父目录）与重复 409
    const c1 = await post('/api/file/create', {
      path: '世界书/世界概况/临时草稿.txt',
      content: '概况: 临时草稿。\n',
    });
    assert.equal(c1.status, 200);
    assert.equal(c1.data.path, '世界书/世界概况/临时草稿.txt');

    const cDup = await post('/api/file/create', {
      path: '世界书/世界概况/临时草稿.txt',
      content: '重复\n',
    });
    assert.equal(cDup.status, 409);

    // 2. 批量新建：若任一路径已存在则整批预检 409，不得留下半成品
    const cBatchConflict = await post('/api/files/create', {
      files: [
        {path: '世界书/世界概况/半成品不应落地.txt', content: '不应存在\n'},
        {path: '世界书/世界概况/临时草稿.txt', content: '冲突\n'},
      ],
    });
    assert.equal(cBatchConflict.status, 409);
    await assert.rejects(() =>
      fs.access(path.join(projDir, '世界书', '世界概况', '半成品不应落地.txt')),
    );

    // 3. 文件与目录重命名、409 冲突、自身子目录拒绝、受保护目录 403
    const rFile = await post('/api/path/rename', {
      from: '世界书/世界概况/临时草稿.txt',
      to: '世界书/世界概况/已改名草稿.txt',
    });
    assert.equal(rFile.status, 200);
    assert.equal(rFile.data.to, '世界书/世界概况/已改名草稿.txt');

    const rProtected = await post('/api/path/rename', {
      from: '世界书/设定',
      to: '世界书/设定改名',
    });
    assert.equal(rProtected.status, 403);

    const rRootProtected = await post('/api/path/delete', {path: '世界书'});
    assert.equal(rRootProtected.status, 403);

    const rTraversal = await post('/api/file/create', {
      path: '../越界.txt',
      content: 'bad',
    });
    assert.equal(rTraversal.status, 400);

    // 4. 删除目录并自动清理已变空的非固定父目录（同时保留固定根 世界书/历史/事件）
    const cNested = await post('/api/files/create', {
      files: [
        {path: '世界书/历史/事件/待删目录测试/事件.txt', content: '事件ID: 待删目录测试\n'},
      ],
    });
    assert.equal(cNested.status, 200);

    const delNestedFile = await post('/api/path/delete', {
      path: '世界书/历史/事件/待删目录测试/事件.txt',
    });
    assert.equal(delNestedFile.status, 200);
    assert.deepEqual(delNestedFile.data.deletedPaths, ['世界书/历史/事件/待删目录测试/事件.txt']);
    await assert.rejects(() =>
      fs.access(path.join(projDir, '世界书', '历史', '事件', '待删目录测试')),
      '已变空的非固定父目录应自动清理',
    );
    await fs.access(path.join(projDir, '世界书', '历史', '事件'));

    // 5. 符号链接逃逸防护
    if (process.platform !== 'win32') {
      const outside = path.join(tmpDir, 'outside.txt');
      await fs.writeFile(outside, 'secret', 'utf8');
      await fs.symlink(outside, path.join(projDir, '世界书', '世界概况', 'link.txt'));
      const delLink = await post('/api/path/delete', {path: '世界书/世界概况/link.txt'});
      assert.equal(delLink.status, 400);
      assert.equal(delLink.data.code, 'path.symlink');
    }

    // 6. 只读工作区一律返回 403
    const roWs = await createStudioWorkspace({
      worldbook: projDir,
      readonly: true,
    });
    await assert.rejects(
      () => roWs.createFile('世界书/世界概况/ro.txt', 'x'),
      err => err?.status === 403,
    );
    await assert.rejects(
      () => roWs.deletePath('世界书/世界概况/已改名草稿.txt'),
      err => err?.status === 403,
    );
  } finally {
    if (srv) await srv.close();
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A3 规范实体模板生成器（事件/两层角色组/条目/事件串）在三国演义与雾港中 100% 通过真实 checkWorldbook 0 错误', async () => {
  const tplMod = await loadTsModule('src/utils/entityTemplates.ts');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio14-tpl-'));

  try {
    // ID 校验负面用例
    assert.equal(tplMod.validateEntityId('', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含 空格', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含.点号', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含/斜杠', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('玩家', [], '角色组').ok, false);
    assert.equal(tplMod.validateEntityId('已存在', ['已存在'], '事件').ok, false);

    // 1. 三国演义副本测试：事件 + 两层角色组 + 地点/装备/势力条目 + 事件串
    const sanguoCopy = path.join(tmpDir, '三国副本');
    await copyDir(SANGUO_EXAMPLE, sanguoCopy);
    const sanguoWs = await createStudioWorkspace({
      worldbook: sanguoCopy,
      readonly: false,
      allowExampleWrite: true,
      snapshotDir: path.join(tmpDir, 'snaps-sg'),
    });
    const sgSnap = await sanguoWs.getViewSnapshot();

    const sgEvent = tplMod.buildEntityTemplateFiles({kind: 'event', id: '新演义试炼事件'}, sgSnap);
    await sanguoWs.createFiles(sgEvent.files);

    const sgGroup = tplMod.buildEntityTemplateFiles({kind: 'group', id: '新登场谋士'}, sgSnap);
    assert.equal(sgGroup.files.length, 3);
    assert.equal(sgGroup.files[0].path, '世界书/角色/新登场谋士/角色组.yaml');
    assert.equal(sgGroup.files[1].path, '世界书/角色/新登场谋士/基本信息.txt');
    assert.equal(sgGroup.files[2].path, '世界书/角色/新登场谋士/档案/新登场谋士·初期/角色印象.txt');
    await sanguoWs.createFiles(sgGroup.files);

    for (const lib of ['地点', '装备', '势力']) {
      const entry = tplMod.buildEntityTemplateFiles(
        {kind: 'entry', id: `新建${lib}示例`, library: lib},
        sgSnap,
      );
      await sanguoWs.createFiles(entry.files);
    }

    const sgSnapAfter = await sanguoWs.getViewSnapshot();
    const sgChain = tplMod.buildEntityTemplateFiles(
      {kind: 'chain', id: '新建演义事件串', eventIds: ['新演义试炼事件']},
      sgSnapAfter,
    );
    await sanguoWs.createFiles(sgChain.files);

    const sgCheck = await checkWorldbook(path.join(sanguoCopy, '世界书'), {sampling: false});
    assert.equal(
      sgCheck.errors.length,
      0,
      `三国副本按模板新建全实体后须 0 错误，实际：${JSON.stringify(sgCheck.errors)}`,
    );

    // 2. 雾港副本测试：含 上级类型 的地点 + 技能可用规则 的技能 + 船只 + 两层角色组 + 事件
    const wugangCopy = path.join(tmpDir, '雾港副本');
    await copyDir(WUGANG_FIXTURE, wugangCopy);
    const wgWs = await createStudioWorkspace({
      worldbook: wugangCopy,
      snapshotDir: path.join(tmpDir, 'snaps-wg'),
    });
    const wgSnap = await wgWs.getViewSnapshot();

    await wgWs.createFiles(tplMod.buildEntityTemplateFiles({kind: 'event', id: '雾港新风波'}, wgSnap).files);
    await wgWs.createFiles(tplMod.buildEntityTemplateFiles({kind: 'group', id: '新航船大副'}, wgSnap).files);
    for (const lib of ['地点', '技能', '装备', '势力', '船只']) {
      const entry = tplMod.buildEntityTemplateFiles(
        {kind: 'entry', id: `雾港新建${lib}`, library: lib},
        wgSnap,
      );
      await wgWs.createFiles(entry.files);
    }

    const wgCheck = await checkWorldbook(path.join(wugangCopy, '世界书'), {sampling: false});
    assert.equal(
      wgCheck.errors.length,
      0,
      `雾港副本按模板新建全实体后须 0 错误，实际：${JSON.stringify(wgCheck.errors)}`,
    );

    // 3. 中区标签重命名/删除同步纯函数验证
    const mockTabs = [
      {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
      {
        id: 'file:世界书/角色/甲/角色组.yaml',
        kind: 'file',
        path: '世界书/角色/甲/角色组.yaml',
        title: '角色组.yaml',
        content: 'a',
        savedContent: 'a',
        sha256: '1',
        readonly: false,
      },
      {
        id: 'file:世界书/角色/甲/基本信息.txt',
        kind: 'file',
        path: '世界书/角色/甲/基本信息.txt',
        title: '基本信息.txt',
        content: 'b',
        savedContent: 'b',
        sha256: '2',
        readonly: false,
      },
    ];
    const renamedTabs = tplMod.computeTabsAfterPathRename(
      mockTabs,
      'file:世界书/角色/甲/角色组.yaml',
      '世界书/角色/甲',
      '世界书/角色/乙',
    );
    assert.equal(renamedTabs.nextActiveTabId, 'file:世界书/角色/乙/角色组.yaml');
    assert.equal(renamedTabs.nextTabs[1].path, '世界书/角色/乙/角色组.yaml');
    assert.equal(renamedTabs.nextTabs[2].path, '世界书/角色/乙/基本信息.txt');
    assert.deepEqual(renamedTabs.removedCachePaths, [
      '世界书/角色/甲/角色组.yaml',
      '世界书/角色/甲/基本信息.txt',
    ]);

    const deletedTabs = tplMod.computeTabsAfterPathDelete(
      renamedTabs.nextTabs,
      renamedTabs.nextActiveTabId,
      ['世界书/角色/乙/角色组.yaml', '世界书/角色/乙/基本信息.txt'],
    );
    assert.equal(deletedTabs.nextTabs.length, 1);
    assert.equal(deletedTabs.nextActiveTabId, 'view:tree');
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A3 全库 ygg format 与两层角色 ygg migrate 端到端闭环（预演 + 自动拍快照 + 写入 + 二次幂等 0 变更）', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio14-tools-'));
  try {
    const projDir = path.join(tmpDir, '雾港副本');
    await copyDir(WUGANG_FIXTURE, projDir);

    const ws = await createStudioWorkspace({
      worldbook: projDir,
      snapshotDir: path.join(tmpDir, 'snaps'),
    });

    // 1. 构造一处待格式化差异，测试 runFormatWorldbook 预演 -> 自动拍快照写入 -> 二次 0 差异
    const targetFile = path.join(projDir, '世界书', '设定', '纪年.yaml');
    const origContent = await fs.readFile(targetFile, 'utf8');
    await fs.writeFile(targetFile, `{前缀: 潮历, 年位数: 3, 月数: 4, 每月天数: [91, 91, 91, 92]}\n`, 'utf8');

    const fmtCheck = await ws.runFormatWorldbook({write: false});
    assert.equal(fmtCheck.mode, 'check');
    assert.equal(fmtCheck.changedFiles.includes('世界书/设定/纪年.yaml'), true);
    assert.equal(fmtCheck.writtenFiles.length, 0);

    const fmtWrite = await ws.runFormatWorldbook({write: true, createSnapshotFirst: true});
    assert.equal(fmtWrite.mode, 'write');
    assert.equal(fmtWrite.writtenFiles.includes('世界书/设定/纪年.yaml'), true);
    assert.ok(fmtWrite.snapshotId, '写入前须自动拍摄全库快照');
    assert.equal(fmtWrite.check.errors, 0);

    const fmtSecond = await ws.runFormatWorldbook({write: false});
    assert.equal(fmtSecond.changedFiles.includes('世界书/设定/纪年.yaml'), false);

    // 恢复原 纪年.yaml 内容（避免无关改动）
    await fs.writeFile(targetFile, origContent, 'utf8');

    // 2. 单层雾港副本 ygg migrate：预演 -> 写入 + 自动拍快照 -> 校验 0 错误 -> 二次幂等 0 变更
    const migDry = await ws.runMigrateWorldbook({write: false});
    assert.equal(migDry.mode, 'dry-run');
    assert.ok(migDry.migratedGroups > 0, '单层雾港副本应检测到可迁移角色组');
    assert.ok(migDry.changes.length > 0);

    const migWrite = await ws.runMigrateWorldbook({write: true, createSnapshotFirst: true});
    assert.equal(migWrite.mode, 'write');
    assert.ok(migWrite.snapshotId, '迁移写入前须自动拍摄全库快照');
    assert.equal(migWrite.migratedGroups, migDry.migratedGroups);
    assert.equal(migWrite.check.errors, 0, '迁移后世界书校验须 0 错误');

    // 二次运行须严格幂等 0 变更
    const migIdempotent = await ws.runMigrateWorldbook({write: false});
    assert.equal(migIdempotent.migratedGroups, 0);
    assert.equal(migIdempotent.changes.length, 0);
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('A4 / R2 新增控件暗色主题与 appearance: none 守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'styles', 'studio.css'), 'utf8');
  for (const selector of ['.tree-action-btn', '.modal-tab-btn']) {
    const escaped = selector.replace('.', '\\.');
    const rule = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `studio.css 须包含 ${selector}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/);
    assert.match(rule[1], /color\s*:\s*var\(--/);
  }
});
