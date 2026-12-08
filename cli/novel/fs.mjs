import {FIXED_ROOTS} from '../../core/contract.mjs';
import {normalizeNovelPath, scanNovelTree} from '../../core/novel.mjs';
import {codepointCompare} from '../../core/utils.mjs';

export const json = value => `${JSON.stringify(value, null, 2)}\n`;

export async function lstatOrNull(fs, target) {
  try { return await fs.lstat(target); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

export function assertSafeSegment(value, label = '名称') {
  if (typeof value !== 'string' || !value.trim() || /[\\/\0]/u.test(value) || value === '.' || value === '..') {
    throw new Error(`非法${label}：${String(value)}`);
  }
  return value.trim();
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
  if (!parts.length || parts.some(part => part === '.' || part === '..')) {
    throw new Error(`${label}不得包含 . 或 ..：${relativePath}`);
  }
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, ...parts);
  const rel = path.relative(resolvedRoot, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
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

export async function writeTextFile(fs, path, fullPath, content) {
  await fs.mkdir(path.dirname(fullPath), {recursive: true});
  await fs.writeFile(fullPath, content, 'utf8');
}

export async function applyWorldbookPatch(fs, path, projectDir, {writtenFiles = {}, deletedFiles = []}) {
  const worldRoot = path.resolve(projectDir, '世界书');
  const fixedDirs = new Set(FIXED_ROOTS.map(name => path.join(worldRoot, name)));
  for (const rel of deletedFiles) {
    const clean = rel.startsWith('世界书/') ? rel.slice('世界书/'.length) : rel;
    const {full} = resolveSafeSubpath(path, worldRoot, clean, '删除路径');
    await fs.unlink(full);
  }
  for (const [rel, content] of Object.entries(writtenFiles)) {
    const clean = rel.startsWith('世界书/') ? rel.slice('世界书/'.length) : rel;
    const {full} = resolveSafeSubpath(path, worldRoot, clean, '写入路径');
    await writeTextFile(fs, path, full, content);
  }
  for (const rel of deletedFiles) {
    const clean = rel.startsWith('世界书/') ? rel.slice('世界书/'.length) : rel;
    let dir = path.dirname(resolveSafeSubpath(path, worldRoot, clean, '清理路径').full);
    while (dir !== worldRoot && !fixedDirs.has(dir)) {
      try { await fs.rmdir(dir); }
      catch (err) {
        if (err.code === 'ENOTEMPTY' || err.code === 'EEXIST' || err.code === 'ENOENT') break;
        throw err;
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
