// 会话全库快照、Diff 与安全回滚模块。
// 全部快照落盘在系统临时目录或外部指定目录，绝不向用户世界书/项目目录写入任何缓存、索引或隐藏文件。
import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import os from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {codepointCompare} from '../../core/utils.mjs';
import {atomicWrite, lineDiff} from '../../view/store.mjs';

const SNAPSHOT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export class SnapshotError extends Error {
  constructor(message, status = 400, code = 'snapshot.error') {
    super(message);
    this.name = 'SnapshotError';
    this.status = status;
    this.code = code;
  }
}

export function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function isInsidePath(parent, child, pathImpl = defaultPath) {
  const rel = pathImpl.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !pathImpl.isAbsolute(rel));
}

async function realOrNull(fsImpl, target) {
  try { return await fsImpl.realpath(target); }
  catch { return null; }
}

async function resolveWithRealAncestor(fsImpl, pathImpl, target) {
  const resolved = pathImpl.resolve(target);
  const direct = await realOrNull(fsImpl, resolved);
  if (direct) return direct;
  let ancestor = pathImpl.dirname(resolved);
  for (;;) {
    const realAncestor = await realOrNull(fsImpl, ancestor);
    if (realAncestor) return pathImpl.join(realAncestor, pathImpl.relative(ancestor, resolved));
    const next = pathImpl.dirname(ancestor);
    if (next === ancestor) return resolved;
    ancestor = next;
  }
}

/**
 * 严格校验快照目录位于项目根与世界书目录之外，防止任何缓存落入项目目录。
 */
export async function assertSnapshotDirSafe({projectRoot, worldbookPath, snapshotDir, fs = defaultFs, path = defaultPath}) {
  const resolved = path.resolve(snapshotDir);
  if (resolved === path.parse(resolved).root) {
    throw new SnapshotError('快照目录不能是文件系统根目录', 400, 'snapshot.invalid_dir');
  }
  const realProject = (await realOrNull(fs, path.resolve(projectRoot))) ?? path.resolve(projectRoot);
  const realWorldbook = (await realOrNull(fs, path.resolve(worldbookPath))) ?? path.resolve(worldbookPath);
  const realCandidate = await resolveWithRealAncestor(fs, path, resolved);

  if (isInsidePath(realProject, realCandidate, path) || isInsidePath(realWorldbook, realCandidate, path)) {
    throw new SnapshotError('快照目录必须位于世界书与项目目录之外', 400, 'snapshot.inside_project');
  }
  return resolved;
}

/**
 * 枚举项目全部可管理用户文件（世界书/**、卡面.yaml、yggdrasill.yaml、外观/**）。
 * 自动跳过 .git、隐藏目录/临时文件和符号链接。
 */
export async function collectProjectUserFiles(projectRoot, worldbookPath, {fs = defaultFs, path = defaultPath} = {}) {
  const files = new Map();
  const realProject = await fs.realpath(projectRoot);
  const realWorldbook = await fs.realpath(worldbookPath);

  async function walkDir(dirAbs, relPrefix, containRoot) {
    let entries;
    try {
      entries = await fs.readdir(dirAbs, {withFileTypes: true});
    } catch (error) {
      if (error?.code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => codepointCompare(a.name, b.name));
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name.startsWith('.')) continue;
      const full = path.join(dirAbs, entry.name);
      let st;
      try { st = await fs.lstat(full); }
      catch { continue; }
      if (st.isSymbolicLink()) continue;
      const realFull = await realOrNull(fs, full);
      if (!realFull || !isInsidePath(containRoot, realFull, path)) continue;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (st.isDirectory()) {
        await walkDir(full, rel, containRoot);
      } else if (st.isFile()) {
        files.set(rel, {absPath: full, size: st.size});
      }
    }
  }

  await walkDir(worldbookPath, '世界书', realWorldbook);

  const appearanceDir = path.join(projectRoot, '外观');
  try {
    const appStat = await fs.lstat(appearanceDir);
    if (!appStat.isSymbolicLink() && appStat.isDirectory()) {
      const realApp = await fs.realpath(appearanceDir);
      if (isInsidePath(realProject, realApp, path)) {
        await walkDir(appearanceDir, '外观', realApp);
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  for (const topFile of ['卡面.yaml', 'yggdrasill.yaml']) {
    const full = path.join(projectRoot, topFile);
    try {
      const st = await fs.lstat(full);
      if (!st.isSymbolicLink() && st.isFile()) {
        const realFull = await fs.realpath(full);
        if (isInsidePath(realProject, realFull, path)) {
          files.set(topFile, {absPath: full, size: st.size});
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }

  return files;
}

/**
 * 将行级 diff 打包为带上下文的紧凑 hunk 列表，便于前端审阅。
 */
export function buildDiffHunks(beforeText, afterText, contextLines = 3) {
  const before = beforeText ?? '';
  const after = afterText ?? '';
  if (before === after) return [];

  const rawRows = lineDiff(before, after);
  let oldNum = 1;
  let newNum = 1;
  const annotated = rawRows.map(row => {
    if (row.type === ' ') {
      const item = {type: ' ', text: row.text, oldLine: oldNum, newLine: newNum};
      oldNum += 1;
      newNum += 1;
      return item;
    }
    if (row.type === '-') {
      const item = {type: '-', text: row.text, oldLine: oldNum, newLine: null};
      oldNum += 1;
      return item;
    }
    const item = {type: '+', text: row.text, oldLine: null, newLine: newNum};
    newNum += 1;
    return item;
  });

  const changedIndices = [];
  for (let i = 0; i < annotated.length; i += 1) {
    if (annotated[i].type !== ' ') changedIndices.push(i);
  }
  if (!changedIndices.length) return [];

  const ranges = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(annotated.length - 1, idx + contextLines);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      ranges.push({start, end});
    }
  }

  return ranges.map(({start, end}) => {
    const slice = annotated.slice(start, end + 1);
    const firstOld = slice.find(item => item.oldLine !== null)?.oldLine ?? 1;
    const firstNew = slice.find(item => item.newLine !== null)?.newLine ?? 1;
    const oldLines = slice.filter(item => item.type !== '+').length;
    const newLines = slice.filter(item => item.type !== '-').length;
    return {
      oldStart: firstOld,
      oldLines,
      newStart: firstNew,
      newLines,
      lines: slice,
    };
  });
}

async function removeEmptyAncestors(dirPath, floorDir, {fs, path}) {
  let current = dirPath;
  for (;;) {
    if (current === floorDir || current === path.dirname(current) || !isInsidePath(floorDir, current, path)) return;
    let items;
    try { items = await fs.readdir(current); }
    catch { return; }
    if (items.length > 0) return;
    try { await fs.rmdir(current); }
    catch { return; }
    current = path.dirname(current);
  }
}

export function createSnapshotManager({
  projectRoot,
  worldbookPath,
  snapshotDir = null,
  fs = defaultFs,
  path = defaultPath,
  now = () => new Date(),
}) {
  const projectKey = createHash('sha256').update(path.resolve(worldbookPath)).digest('hex').slice(0, 12);
  const defaultDir = path.join(os.tmpdir(), 'yggdrasill-studio-snapshots', `${projectKey}-${randomUUID().slice(0, 8)}`);
  const targetDir = snapshotDir ? path.resolve(snapshotDir) : defaultDir;
  let validatedDir = null;

  async function ensureDirValidated() {
    if (!validatedDir) {
      validatedDir = await assertSnapshotDirSafe({
        projectRoot,
        worldbookPath,
        snapshotDir: targetDir,
        fs,
        path,
      });
    }
    return validatedDir;
  }

  function assertSnapshotId(snapshotId) {
    if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) {
      throw new SnapshotError('非法的快照 ID', 400, 'snapshot.invalid_id');
    }
    return snapshotId;
  }

  async function readSnapshotMeta(id) {
    const dir = await ensureDirValidated();
    const safeId = assertSnapshotId(id);
    const snapRoot = path.join(dir, safeId);
    const metaPath = path.join(snapRoot, 'meta.json');
    let raw;
    try { raw = await fs.readFile(metaPath, 'utf8'); }
    catch { throw new SnapshotError(`快照不存在：${safeId}`, 404, 'snapshot.not_found'); }
    const meta = JSON.parse(raw);
    return {snapRoot, meta};
  }

  async function createSnapshot(label = '') {
    const dir = await ensureDirValidated();
    const createdAt = now().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const id = `snap-${stamp}-${randomUUID().slice(0, 6)}`;
    const snapRoot = path.join(dir, id);
    const filesRoot = path.join(snapRoot, 'files');

    await fs.mkdir(filesRoot, {recursive: true});

    const projectFiles = await collectProjectUserFiles(projectRoot, worldbookPath, {fs, path});
    const manifest = {};

    for (const [relPath, info] of projectFiles.entries()) {
      const data = await fs.readFile(info.absPath);
      const digest = sha256Buffer(data);
      const dest = path.join(filesRoot, ...relPath.split('/'));
      await fs.mkdir(path.dirname(dest), {recursive: true});
      await fs.writeFile(dest, data);
      manifest[relPath] = {sha256: digest, size: data.length};
    }

    const cleanLabel = typeof label === 'string' && label.trim()
      ? label.trim().slice(0, 120)
      : `快照 ${createdAt.slice(0, 19).replace('T', ' ')}`;
    const meta = {
      id,
      label: cleanLabel,
      createdAt,
      fileCount: Object.keys(manifest).length,
      files: manifest,
    };
    await atomicWrite(path.join(snapRoot, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`, {fs, path});

    return {
      id: meta.id,
      label: meta.label,
      createdAt: meta.createdAt,
      fileCount: meta.fileCount,
    };
  }

  async function listSnapshots() {
    const dir = await ensureDirValidated();
    let entries;
    try { entries = await fs.readdir(dir, {withFileTypes: true}); }
    catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    const items = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SNAPSHOT_ID_RE.test(entry.name)) continue;
      const metaPath = path.join(dir, entry.name, 'meta.json');
      try {
        const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
        items.push({
          id: meta.id,
          label: meta.label,
          createdAt: meta.createdAt,
          fileCount: meta.fileCount,
        });
      } catch {
        // 忽略未完成快照
      }
    }
    items.sort((a, b) => codepointCompare(b.createdAt, a.createdAt) || codepointCompare(b.id, a.id));
    return items;
  }

  async function getSessionDiff(snapshotId = null) {
    let targetId = snapshotId;
    if (!targetId) {
      const list = await listSnapshots();
      if (!list.length) {
        return {snapshotId: null, label: null, createdAt: null, changes: []};
      }
      targetId = list[0].id;
    }

    const {snapRoot, meta} = await readSnapshotMeta(targetId);
    const filesRoot = path.join(snapRoot, 'files');
    const currentFiles = await collectProjectUserFiles(projectRoot, worldbookPath, {fs, path});
    const allPaths = new Set([...Object.keys(meta.files), ...currentFiles.keys()]);
    const sortedPaths = [...allPaths].sort(codepointCompare);

    const changes = [];
    for (const relPath of sortedPaths) {
      const snapInfo = meta.files[relPath] ?? null;
      const curInfo = currentFiles.get(relPath) ?? null;

      if (!snapInfo && curInfo) {
        const afterBuf = await fs.readFile(curInfo.absPath);
        const afterText = afterBuf.toString('utf8');
        changes.push({
          path: relPath,
          status: 'added',
          after: afterText,
          beforeSha256: null,
          afterSha256: sha256Buffer(afterBuf),
          hunks: buildDiffHunks('', afterText),
        });
      } else if (snapInfo && !curInfo) {
        const beforeBuf = await fs.readFile(path.join(filesRoot, ...relPath.split('/')));
        const beforeText = beforeBuf.toString('utf8');
        changes.push({
          path: relPath,
          status: 'deleted',
          before: beforeText,
          beforeSha256: snapInfo.sha256,
          afterSha256: null,
          hunks: buildDiffHunks(beforeText, ''),
        });
      } else if (snapInfo && curInfo) {
        const afterBuf = await fs.readFile(curInfo.absPath);
        const afterHash = sha256Buffer(afterBuf);
        if (afterHash !== snapInfo.sha256) {
          const beforeBuf = await fs.readFile(path.join(filesRoot, ...relPath.split('/')));
          const beforeText = beforeBuf.toString('utf8');
          const afterText = afterBuf.toString('utf8');
          changes.push({
            path: relPath,
            status: 'modified',
            before: beforeText,
            after: afterText,
            beforeSha256: snapInfo.sha256,
            afterSha256: afterHash,
            hunks: buildDiffHunks(beforeText, afterText),
          });
        }
      }
    }

    return {
      snapshotId: meta.id,
      label: meta.label,
      createdAt: meta.createdAt,
      changes,
    };
  }

  function resolveManagedTarget(relPath) {
    if (typeof relPath !== 'string' || !relPath.trim()) {
      throw new SnapshotError('文件路径不能为空', 400, 'snapshot.invalid_path');
    }
    const clean = relPath.replace(/\\/g, '/');
    const parts = clean.split('/');
    if (clean.startsWith('/') || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) {
      throw new SnapshotError(`非法文件路径：${relPath}`, 400, 'snapshot.invalid_path');
    }
    const allowedTop = clean === '卡面.yaml' || clean === 'yggdrasill.yaml'
      || clean.startsWith('世界书/') || clean.startsWith('外观/');
    if (!allowedTop) {
      throw new SnapshotError(`文件不在允许回滚范围内：${relPath}`, 400, 'snapshot.invalid_path');
    }
    const absTarget = clean.startsWith('世界书/')
      ? path.join(worldbookPath, ...parts.slice(1))
      : path.join(projectRoot, ...parts);
    const containRoot = clean.startsWith('世界书/') ? worldbookPath : projectRoot;
    if (!isInsidePath(containRoot, absTarget, path)) {
      throw new SnapshotError(`目标路径越界：${relPath}`, 400, 'snapshot.path_escape');
    }
    return {clean, absTarget, containRoot};
  }

  async function rollbackSingle(snapRoot, meta, relPath) {
    const {clean, absTarget} = resolveManagedTarget(relPath);
    const snapInfo = meta.files[clean] ?? null;

    if (!snapInfo) {
      // 快照中无此文件 -> 若当前存在则安全删除并清理空目录
      let st;
      try { st = await fs.lstat(absTarget); }
      catch (error) {
        if (error?.code === 'ENOENT') return 'unchanged';
        throw error;
      }
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new SnapshotError(`拒绝删除非普通文件或符号链接：${clean}`, 400, 'snapshot.symlink');
      }
      await fs.rm(absTarget);
      if (clean.startsWith('世界书/')) {
        await removeEmptyAncestors(path.dirname(absTarget), worldbookPath, {fs, path});
      } else if (clean.startsWith('外观/')) {
        await removeEmptyAncestors(path.dirname(absTarget), path.join(projectRoot, '外观'), {fs, path});
      }
      return 'deleted';
    }

    // 快照中有此文件 -> 原子恢复原字节
    const backupFile = path.join(snapRoot, 'files', ...clean.split('/'));
    const backupBuf = await fs.readFile(backupFile);
    if (sha256Buffer(backupBuf) !== snapInfo.sha256) {
      throw new SnapshotError(`快照文件哈希校验失败：${clean}`, 500, 'snapshot.corrupt');
    }

    try {
      const curBuf = await fs.readFile(absTarget);
      if (sha256Buffer(curBuf) === snapInfo.sha256) return 'unchanged';
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    // 校验目标不是符号链接
    try {
      const st = await fs.lstat(absTarget);
      if (st.isSymbolicLink()) {
        throw new SnapshotError(`拒绝覆盖符号链接：${clean}`, 400, 'snapshot.symlink');
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    const dir = path.dirname(absTarget);
    await fs.mkdir(dir, {recursive: true});
    const temp = path.join(dir, `.${path.basename(absTarget)}.${randomUUID()}.tmp`);
    try {
      const handle = await fs.open(temp, 'wx', 0o644);
      try {
        await handle.writeFile(backupBuf);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temp, absTarget);
    } finally {
      await fs.rm(temp, {force: true});
    }
    return 'restored';
  }

  async function rollbackFile(snapshotId, relPath) {
    const {snapRoot, meta} = await readSnapshotMeta(snapshotId);
    const action = await rollbackSingle(snapRoot, meta, relPath);
    return {
      ok: true,
      snapshotId: meta.id,
      path: relPath,
      action,
    };
  }

  async function rollbackAll(snapshotId) {
    const {snapRoot, meta} = await readSnapshotMeta(snapshotId);
    const currentFiles = await collectProjectUserFiles(projectRoot, worldbookPath, {fs, path});
    const restored = [];
    const deleted = [];

    // 先删除快照后新增的全部文件
    const addedPaths = [...currentFiles.keys()].filter(p => !Object.hasOwn(meta.files, p)).sort(codepointCompare);
    for (const relPath of addedPaths) {
      const action = await rollbackSingle(snapRoot, meta, relPath);
      if (action === 'deleted') deleted.push(relPath);
    }

    // 再恢复快照中的所有已修改/已删除文件
    const snapPaths = Object.keys(meta.files).sort(codepointCompare);
    for (const relPath of snapPaths) {
      const action = await rollbackSingle(snapRoot, meta, relPath);
      if (action === 'restored') restored.push(relPath);
    }

    return {
      ok: true,
      snapshotId: meta.id,
      restored,
      deleted,
    };
  }

  return Object.freeze({
    snapshotDir: targetDir,
    createSnapshot,
    listSnapshots,
    getSessionDiff,
    rollbackFile,
    rollbackAll,
  });
}
