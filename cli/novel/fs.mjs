import {FIXED_ROOTS} from '../../core/contract.mjs';
import {normalizeNovelPath, scanNovelTree} from '../../core/novel.mjs';
import {codepointCompare} from '../../core/utils.mjs';

export const json = value => `${JSON.stringify(value, null, 2)}\n`;

export async function lstatOrNull(fs, target) {
  try { return await fs.lstat(target); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

export function assertSafeSegment(value, label = '名称') {
  const segment = typeof value === 'string' ? value.trim() : '';
  if (!segment || segment === '.' || segment === '..' || segment.endsWith('.')
    || /[<>:"/\\|?*\u0000-\u001f]/u.test(segment)
    || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu.test(segment)) {
    throw new Error(`非法${label}：${String(value)}`);
  }
  return segment;
}

export function sanitizeFileSegment(title) {
  const cleaned = String(title ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '-')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error(`标题无法生成合法文件名：${String(title)}`);
  }
  return cleaned;
}

export function resolveSafeSubpath(path, rootDir, relativePath, label = '路径') {
  if (typeof relativePath !== 'string' || !relativePath.trim() || relativePath.includes('\0')) {
    throw new Error(`非法${label}：${String(relativePath)}`);
  }
  const normalized = relativePath.replace(/\\/gu, '/').replace(/^\.\//u, '');
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)) {
    throw new Error(`${label}不得为绝对路径：${relativePath}`);
  }
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some(part => part.trim() === '.' || part.trim() === '..')) {
    throw new Error(`${label}不得包含 . 或 ..：${relativePath}`);
  }
  for (const part of parts) assertSafeSegment(part, label);
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, ...parts);
  const rel = path.relative(resolvedRoot, full);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`${label}越出允许目录：${relativePath}`);
  }
  return {full, rel: parts.join('/')};
}

async function walkTextDir(fs, path, dir, prefix, out) {
  const entries = await fs.readdir(dir, {withFileTypes: true});
  entries.sort((a, b) => codepointCompare(a.name, b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    const stat = await fs.lstat(full);
    if (stat.isSymbolicLink()) throw new Error(`不跟随符号链接：${full}`);
    const key = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (stat.isDirectory()) {
      await walkTextDir(fs, path, full, key, out);
    } else if (stat.isFile()) {
      out[key] = await fs.readFile(full, 'utf8');
    }
  }
}

export async function readNovelFiles(fs, path, projectDir) {
  const novelDir = path.join(projectDir, '小说');
  const info = await lstatOrNull(fs, novelDir);
  if (!info) return {exists: false, novelDir, files: {}};
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`小说目录不是普通目录：${novelDir}`);
  }
  const files = {};
  await walkTextDir(fs, path, novelDir, '小说', files);
  return {exists: true, novelDir, files};
}

export async function loadNovelTree(fs, path, projectDir) {
  const loaded = await readNovelFiles(fs, path, projectDir);
  if (!loaded.exists) {
    throw new Error(`找不到小说目录：${loaded.novelDir}（可先运行 ygg novel init 初始化）`);
  }
  return {
    novelDir: loaded.novelDir,
    files: loaded.files,
    tree: scanNovelTree(loaded.files),
  };
}

export async function readWorldbookFiles(fs, path, projectDir) {
  const worldDir = path.join(projectDir, '世界书');
  const info = await lstatOrNull(fs, worldDir);
  if (!info || !info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`找不到普通世界书目录：${worldDir}`);
  }
  const files = {};
  await walkTextDir(fs, path, worldDir, '世界书', files);
  for (const name of ['卡面.yaml', 'yggdrasill.yaml']) {
    const metaPath = path.join(projectDir, name);
    const metaInfo = await lstatOrNull(fs, metaPath);
    if (!metaInfo) continue;
    if (!metaInfo.isFile() || metaInfo.isSymbolicLink()) throw new Error(`${name} 须为普通文件`);
    files[name] = await fs.readFile(metaPath, 'utf8');
  }
  return {worldDir, files};
}

export async function nextNumberedPrefix(fs, path, targetDir, width = 3) {
  const info = await lstatOrNull(fs, targetDir);
  if (!info) return String(1).padStart(width, '0');
  const entries = await fs.readdir(targetDir, {withFileTypes: true});
  let maxNum = 0;
  for (const entry of entries) {
    const match = entry.name.match(/^(\d+)(?:[-_.\s]|$)/u);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return String(maxNum + 1).padStart(width, '0');
}

export async function readNormsFiles(fs, path, projectDir) {
  const normsDir = path.join(projectDir, '规范');
  const info = await lstatOrNull(fs, normsDir);
  if (!info) return {exists: false, normsDir, files: {}};
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`规范目录不是普通目录：${normsDir}`);
  }
  const files = {};
  await walkTextDir(fs, path, normsDir, '规范', files);
  return {exists: true, normsDir, files};
}

export async function writeTextFile(fs, path, fullPath, content) {
  await fs.mkdir(path.dirname(fullPath), {recursive: true});
  await fs.writeFile(fullPath, content, 'utf8');
}

export async function writeAtomicTextFile(fs, path, fullPath, content) {
  const dir = path.dirname(fullPath);
  await fs.mkdir(dir, {recursive: true});
  const tmp = path.join(dir, `.${path.basename(fullPath)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
  try {
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, fullPath);
  } catch (error) {
    await fs.rm(tmp, {force: true}).catch(() => {});
    throw error;
  }
}

export async function applyWorldbookPatch(fs, path, projectDir, {writtenFiles = {}, deletedFiles = []}) {
  const worldRoot = path.resolve(projectDir, '世界书');
  const fixedDirs = new Set(FIXED_ROOTS.map(name => path.join(worldRoot, name)));
  const target = rel => resolveSafeSubpath(path, worldRoot, rel.replace(/^世界书\//u, '')).full;
  const edits = new Map(deletedFiles.map(rel => [target(rel), {remove: true}]));
  for (const [rel, content] of Object.entries(writtenFiles)) edits.set(target(rel), {remove: false, content});
  if (!edits.size) return;

  const lock = path.join(worldRoot, '.novel-patch-lock');
  await fs.mkdir(lock);
  let staging, preserveBackup = false;
  const published = [];
  try {
    staging = await fs.mkdtemp(path.join(worldRoot, '.novel-patch-'));
    let index = 0;
    for (const [file, edit] of edits) {
      index += 1;
      edit.next = path.join(staging, `next-${index}`);
      edit.backup = path.join(staging, `previous-${index}`);
      for (let dir = path.dirname(file); dir !== worldRoot; dir = path.dirname(dir)) {
        const info = await lstatOrNull(fs, dir);
        if (info && !info.isDirectory()) throw new Error(`写入路径的上级不是目录：${dir}`);
      }
      const previous = await lstatOrNull(fs, file);
      if (previous && !previous.isFile()) throw new Error(`更新目标不是普通文件：${file}`);
      edit.existed = Boolean(previous);
      if (edit.remove && !previous) throw new Error(`待删除文件不存在：${file}`);
      if (!edit.remove) {
        await fs.writeFile(edit.next, edit.content, 'utf8');
        if (previous) await fs.copyFile(file, edit.backup);
      }
    }
    for (const [file, edit] of edits) {
      if (edit.remove) continue;
      await fs.mkdir(path.dirname(file), {recursive: true});
      await fs.rename(edit.next, file);
      published.push([file, edit]);
    }
    for (const [file, edit] of edits) {
      if (!edit.remove) continue;
      await fs.rename(file, edit.backup);
      published.push([file, edit]);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const [file, edit] of published.reverse()) {
      try {
        if (edit.existed) await fs.rename(edit.backup, file);
        else await fs.unlink(file);
      } catch (restoreError) { rollbackErrors.push(restoreError); }
    }
    if (rollbackErrors.length) {
      preserveBackup = true;
      throw new AggregateError([error, ...rollbackErrors], `世界书回滚失败，备份位于 ${staging}`);
    }
    throw error;
  } finally {
    try {
      if (staging && !preserveBackup) await fs.rm(staging, {recursive: true, force: true});
    } finally { await fs.rmdir(lock); }
  }

  for (const [file, {remove}] of edits) {
    if (!remove) continue;
    let dir = path.dirname(file);
    while (dir !== worldRoot && !fixedDirs.has(dir)) {
      try { await fs.rmdir(dir); }
      catch (error) {
        if (['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(error.code)) break;
        throw error;
      }
      dir = path.dirname(dir);
    }
  }
}

export function normalizeChapterArg(raw) {
  const norm = normalizeNovelPath(raw);
  if (!norm) throw new Error(`非法章节相对路径：${String(raw)}`);
  return norm;
}
