import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createStudioServer} from '../server/dev-server.mjs';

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

async function snapshotDirInventory(rootDir) {
  const map = new Map();
  const walk = async (cur, relPrefix) => {
    const entries = await fs.readdir(cur, {withFileTypes: true});
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else {
        const buf = await fs.readFile(full);
        map.set(rel, createHash('sha256').update(buf).digest('hex'));
      }
    }
  };
  await walk(rootDir, '');
  return map;
}

test('全库快照、三类变更 Diff、单文件回滚、整场回滚逐字节复原与项目目录零污染验证', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-test-snap-'));
  const projectCopy = path.join(tmpBase, '雾港');
  const worldbookDir = path.join(projectCopy, '世界书');
  const externalSnapDir = path.join(tmpBase, 'external-snaps');
  await copyDir(WUGANG_SRC, projectCopy);

  // 初始逐字节基线（包含所有普通及隐藏文件）
  const baselineInventory = await snapshotDirInventory(projectCopy);

  // 快照目录位于世界书内时必须拒绝
  const badSrv = await createStudioServer({
    worldbook: worldbookDir,
    port: 0,
    snapshotDir: path.join(worldbookDir, '.studio-snaps'),
  });
  try {
    const badBoot = await (await fetch(`${badSrv.url}/api/bootstrap`)).json();
    const badSnap = await fetch(`${badSrv.url}/api/snapshots`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Studio-Token': badBoot.token},
      body: JSON.stringify({label: 'should-fail'}),
    });
    assert.equal(badSnap.status, 400);
  } finally {
    await badSrv.close();
  }

  const srv = await createStudioServer({
    worldbook: worldbookDir,
    port: 0,
    snapshotDir: externalSnapDir,
  });

  try {
    const boot = await (await fetch(`${srv.url}/api/bootstrap`)).json();
    const token = boot.token;
    const headers = {'Content-Type': 'application/json', 'X-Studio-Token': token};

    // 1. 拍全库快照
    const snapRes = await fetch(`${srv.url}/api/snapshots`, {
      method: 'POST',
      headers,
      body: JSON.stringify({label: '修改前基线'}),
    });
    assert.equal(snapRes.status, 200);
    const snap = await snapRes.json();
    assert.ok(snap.id);
    assert.ok(snap.fileCount > 0);

    // 确认快照列表可见
    const listRes = await (await fetch(`${srv.url}/api/snapshots`)).json();
    assert.equal(listRes.length, 1);
    assert.equal(listRes[0].id, snap.id);

    // 2. 制造三类变更：修改已有文件 + 新增文件 + 删除已有文件
    const filesRes = await (await fetch(`${srv.url}/api/files`)).json();
    const modifyTarget = filesRes.files.find(f => f.path.startsWith('世界书/设定/'));
    const deleteTarget = filesRes.files.find(f => f.path.endsWith('/事件.txt'));
    assert.ok(modifyTarget && deleteTarget);
    const addTargetPath = '世界书/设定/临时笔记.yaml';

    // 修改已有文件
    const readMod = await (await fetch(`${srv.url}/api/file?path=${encodeURIComponent(modifyTarget.path)}`)).json();
    const modWrite = await fetch(`${srv.url}/api/file/write`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: modifyTarget.path,
        content: `${readMod.content}\n# modified-line\n`,
        expectedSha256: readMod.sha256,
      }),
    });
    assert.equal(modWrite.status, 200);

    // 新增文件
    const addWrite = await fetch(`${srv.url}/api/file/write`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: addTargetPath,
        content: '测试新增: true\n',
      }),
    });
    assert.equal(addWrite.status, 200);

    // 删除已有文件（模拟外部或作者删除）
    const absDeleteTarget = path.join(worldbookDir, ...deleteTarget.path.slice('世界书/'.length).split('/'));
    await fs.rm(absDeleteTarget);

    // 3. 核验 getSessionDiff 精准检出三类变更与行级 diff
    const diff1 = await (await fetch(`${srv.url}/api/snapshots/diff?id=${encodeURIComponent(snap.id)}`)).json();
    assert.equal(diff1.snapshotId, snap.id);
    const byPath = new Map(diff1.changes.map(c => [c.path, c]));
    assert.equal(byPath.get(modifyTarget.path)?.status, 'modified');
    assert.ok(byPath.get(modifyTarget.path)?.hunks.length > 0);
    assert.equal(byPath.get(addTargetPath)?.status, 'added');
    assert.ok(byPath.get(addTargetPath)?.hunks.length > 0);
    assert.equal(byPath.get(deleteTarget.path)?.status, 'deleted');
    assert.ok(byPath.get(deleteTarget.path)?.hunks.length > 0);

    // 4. 单文件回滚：先回滚已修改文件
    const rbOne = await fetch(`${srv.url}/api/snapshots/rollback-file`, {
      method: 'POST',
      headers,
      body: JSON.stringify({snapshotId: snap.id, path: modifyTarget.path}),
    });
    assert.equal(rbOne.status, 200);
    const rbOneData = await rbOne.json();
    assert.equal(rbOneData.action, 'restored');

    const diffAfterOne = await (await fetch(`${srv.url}/api/snapshots/diff?id=${encodeURIComponent(snap.id)}`)).json();
    assert.equal(diffAfterOne.changes.some(c => c.path === modifyTarget.path), false);
    assert.equal(diffAfterOne.changes.some(c => c.path === addTargetPath), true);
    assert.equal(diffAfterOne.changes.some(c => c.path === deleteTarget.path), true);

    // 5. 整场回滚：清理新增文件并复原删除文件
    const rbAll = await fetch(`${srv.url}/api/snapshots/rollback-all`, {
      method: 'POST',
      headers,
      body: JSON.stringify({snapshotId: snap.id}),
    });
    assert.equal(rbAll.status, 200);
    const rbAllData = await rbAll.json();
    assert.deepEqual(rbAllData.deleted, [addTargetPath]);
    assert.deepEqual(rbAllData.restored, [deleteTarget.path]);
    assert.equal(rbAllData.check.errors, 0);

    // 6. 逐字节复原与零目录污染核验
    const diffAfterAll = await (await fetch(`${srv.url}/api/snapshots/diff?id=${encodeURIComponent(snap.id)}`)).json();
    assert.equal(diffAfterAll.changes.length, 0);

    const finalInventory = await snapshotDirInventory(projectCopy);
    assert.deepEqual(
      [...finalInventory.entries()].sort(),
      [...baselineInventory.entries()].sort(),
      '整场回滚后项目目录须 100% 逐字节复原且零新增任何隐藏/缓存/快照文件',
    );
  } finally {
    await srv.close();
    await fs.rm(tmpBase, {recursive: true, force: true});
  }
});
