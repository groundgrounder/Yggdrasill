import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {collectProgram, PROGRAM_TEMPLATES} from '../../adapter/manifest.mjs';
import {packCard} from '../../adapter/pack.mjs';
import {FIXED_ROOTS} from '../../core/contract.mjs';
import {DEFAULT_SANDBOX_FILES} from '../../core/play.mjs';
import {parseYaml} from '../../core/yaml.mjs';

import {EN_FIXED_ROOTS, isInsidePath, realTarget, resolveProjectSlotForWrite, resolveProjectSlotPath} from '../paths.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));

export const json = value => `${JSON.stringify(value, null, 2)}\n`;
export const jsonLines = records => records.map(record => `${typeof record === 'string' ? record : JSON.stringify(record)}\n`).join('');
export const floorPath = floor => `floors/${String(floor).padStart(4, '0')}.json`;

export function createStorage(fs, path) {
  async function stat(file) {
    try { return await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async function write(root, file, data) {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.writeFile(target, data, 'utf8');
  }
  async function writeAtomic(file, data) {
    const dir = path.dirname(file);
    await fs.mkdir(dir, {recursive: true});
    const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
    try {
      await fs.writeFile(temp, data, 'utf8');
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, {force: true}).catch(() => {});
      throw error;
    }
  }
  async function listFiles(dir, prefix) {
    const files = [];
    for (const item of await fs.readdir(dir, {withFileTypes: true})) {
      const target = path.join(dir, item.name), key = `${prefix}/${item.name}`;
      if (item.isDirectory()) files.push(...await listFiles(target, key));
      else if (item.isFile()) files.push([key, await fs.readFile(target, 'utf8')]);
      else throw new Error(`世界书仅接受普通文件与目录：${key}`);
    }
    return files;
  }
  async function readProject(project, worldbookDir) {
    const root = await stat(worldbookDir);
    if (!root?.isDirectory() || root.isSymbolicLink()) throw new Error('找不到普通世界书目录');
    const wbDirName = path.basename(worldbookDir) === 'worldbook' ? 'worldbook' : '世界书';
    const files = await listFiles(worldbookDir, wbDirName);
    const cardSlot = await resolveProjectSlotPath(project, 'card.yaml', {fs, path});
    const metaNames = [...(cardSlot.found ? [cardSlot.found] : []), 'yggdrasill.yaml'];
    for (const name of metaNames) {
      const file = path.join(project, name), info = await stat(file);
      if (!info) continue;
      if (!info.isFile()) throw new Error(`${name} 须为普通文件`);
      files.push([name, await fs.readFile(file, 'utf8')]);
    }
    return Object.fromEntries(files);
  }
  async function copyThemes(source, destination) {
    const slot = await resolveProjectSlotPath(source, 'appearance', {fs, path});
    if (slot.exists && await stat(slot.fullPath)) {
      await fs.cp(slot.fullPath, path.join(destination, slot.found), {recursive: true, verbatimSymlinks: true});
    }
  }
  async function copyMaps(source, destination) {
    const slot = await resolveProjectSlotPath(source, 'maps', {fs, path});
    if (slot.exists && await stat(slot.fullPath)) {
      await fs.cp(slot.fullPath, path.join(destination, slot.found), {recursive: true, verbatimSymlinks: true});
    }
  }
  async function listNormsFiles(dir, prefix) {
    const files = [];
    for (const item of await fs.readdir(dir, {withFileTypes: true})) {
      if (item.name.startsWith('.')) continue;
      const target = path.join(dir, item.name), key = `${prefix}/${item.name}`;
      const info = await stat(target);
      if (info.isSymbolicLink()) throw new Error(`规范目录不跟随符号链接：${key}`);
      if (info.isDirectory()) files.push(...await listNormsFiles(target, key));
      else if (info.isFile()) files.push([key, await fs.readFile(target, 'utf8')]);
    }
    return files;
  }
  async function readNormsFiles(project) {
    const slot = await resolveProjectSlotPath(project, 'guidelines', {fs, path});
    if (!slot.exists) return {};
    const normsDir = slot.fullPath;
    const info = await stat(normsDir);
    if (!info) return {};
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('规范目录须为普通目录');
    return Object.fromEntries(await listNormsFiles(normsDir, slot.found));
  }
  async function copyNorms(source, destination) {
    const slot = await resolveProjectSlotPath(source, 'guidelines', {fs, path});
    if (!slot.exists) return;
    const normsDir = slot.fullPath;
    const info = await stat(normsDir);
    if (!info) return;
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('规范目录须为普通目录');
    await listNormsFiles(normsDir, slot.found);
    await fs.cp(normsDir, path.join(destination, slot.found), {recursive: true, verbatimSymlinks: true});
  }
  async function ensureWorldbookRoots(root, wbDirName = '世界书') {
    const roots = wbDirName === 'worldbook' ? EN_FIXED_ROOTS : FIXED_ROOTS;
    for (const dir of roots) await fs.mkdir(path.join(root, wbDirName, dir), {recursive: true});
  }
  async function copyProject(project, worldbookDir, destination) {
    const wbDirName = path.basename(worldbookDir) === 'worldbook' ? 'worldbook' : '世界书';
    await fs.cp(worldbookDir, path.join(destination, wbDirName), {recursive: true, verbatimSymlinks: true});
    const cardSlot = await resolveProjectSlotPath(project, 'card.yaml', {fs, path});
    const metaNames = [...(cardSlot.found ? [cardSlot.found] : []), 'yggdrasill.yaml'];
    for (const name of metaNames) {
      const from = path.join(project, name);
      const info = await stat(from);
      if (!info) continue;
      if (!info.isFile()) throw new Error(`${name} 须为普通文件`);
      await fs.copyFile(from, path.join(destination, name));
    }
    await copyThemes(project, destination);
    await copyMaps(project, destination);
    await copyNorms(project, destination);
  }
  async function writeProject(root, files) {
    for (const [file, text] of Object.entries(files)) await write(root, file, text);
    const wbDirName = Object.keys(files).some(key => key.startsWith('worldbook/')) ? 'worldbook' : '世界书';
    await ensureWorldbookRoots(root, wbDirName);
  }
  async function lock(destination, work) {
    const parent = path.dirname(destination);
    const lockDir = path.join(parent, `.${path.basename(destination)}.play-lock`);
    try { await fs.mkdir(lockDir); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error(`该目录正在执行扮演操作：${destination}`);
      throw error;
    }
    try { return await work(); }
    finally { await fs.rmdir(lockDir); }
  }

  // 写入失败发生在隔离副本中。发布只重命名同一文件系统中的目录，第二步失败时原位放回备份。
  async function stageDirectory(destination, {force, copy = false}, work) {
    const original = await stat(destination);
    if (original && (!force || !original.isDirectory())) throw new Error(`输出目录已存在：${destination}`);
    if (copy && !original) throw new Error(`存档不存在：${destination}`);
    const working = await fs.mkdtemp(path.join(path.dirname(destination), '.play-transaction-'));
    const staged = path.join(working, 'next'), backup = path.join(working, 'previous');
    let preserveBackup = false;
    try {
      await fs.mkdir(staged);
      if (copy) await fs.cp(destination, staged, {recursive: true, verbatimSymlinks: true});
      const result = await work(staged);
      if (original) await fs.rename(destination, backup);
      try { await fs.rename(staged, destination); }
      catch (error) {
        if (original) {
          try { await fs.rename(backup, destination); }
          catch (restoreError) {
            preserveBackup = true;
            throw new Error(`发布失败：${error.message}。原存档位于 ${backup}，还原失败：${restoreError.message}`);
          }
        }
        throw error;
      }
      return result;
    } finally {
      if (!preserveBackup) await fs.rm(working, {recursive: true, force: true});
    }
  }
  async function prune(root, file) {
    const wbDirName = file.startsWith('worldbook/') ? 'worldbook' : '世界书';
    const worldbook = path.join(root, wbDirName);
    const fixed = new Set((wbDirName === 'worldbook' ? EN_FIXED_ROOTS : FIXED_ROOTS).map(name => path.join(worldbook, name)));
    let dir = path.dirname(path.join(root, file));
    while (dir !== worldbook && !fixed.has(dir)) {
      try { await fs.rmdir(dir); }
      catch (error) {
        if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') return;
        if (error.code !== 'ENOENT') throw error;
      }
      dir = path.dirname(dir);
    }
  }
  async function applyFiles(root, {written, deleted}) {
    for (const file of deleted) await fs.unlink(path.join(root, file));
    for (const [file, text] of Object.entries(written)) await write(root, file, text);
    for (const file of deleted) await prune(root, file);
  }
  return {stat, write, writeAtomic, readProject, writeProject, copyProject, copyThemes, copyMaps, readNormsFiles, copyNorms, ensureWorldbookRoots, lock, stageDirectory, applyFiles};
}

export function summarizePending(pending, currentFloor) {
  return {
    baseFloor: pending.baseFloor,
    pendingFloor: pending.pendingFloor,
    createdAt: pending.createdAt,
    updatedAt: pending.updatedAt,
    attempts: pending.attempts ?? 0,
    lastError: pending.lastError ?? null,
    stale: pending.baseFloor !== currentFloor,
    workDir: pending.workDir,
    inputFile: pending.inputFile,
    narrationFile: pending.narrationFile,
    promptFile: pending.promptFile,
    keepFile: pending.keepFile,
  };
}

export function formatLastErrorHint(lastError) {
  if (!lastError) return '';
  const items = Array.isArray(lastError.errors)
    ? lastError.errors.map(item => typeof item === 'string'
      ? item
      : item?.说明
        ? `${item.规则 ? `${item.规则}：` : ''}${item.说明}${item.文件 ? `（${item.文件}）` : ''}`
        : JSON.stringify(item))
    : [];
  return [`上次提交失败阶段：${lastError.stage}`, ...items.map(line => `- ${line}`)].join('\n');
}

export async function assertSeparate(a, b, io) {
  const [left, right] = await Promise.all([realTarget(a, io), realTarget(b, io)]);
  if (isInsidePath(left, right, io.path) || isInsidePath(right, left, io.path))
    throw new Error(`输入和输出目录不能重叠：${a}、${b}`);
}

export async function loadTemplates(fs) {
  return Object.fromEntries(await Promise.all(PROGRAM_TEMPLATES.map(async name =>
    [name, await fs.readFile(new URL(`../../templates/${name}.txt`, import.meta.url), 'utf8')])));
}

export async function loadDefaults(fs) {
  const defaults = {...DEFAULT_SANDBOX_FILES};
  for (const name of ['事件分类.yaml', '本局变量.yaml']) {
    defaults[`设定/${name}`] = await fs.readFile(new URL(`../../defaults/设定/${name}`, import.meta.url), 'utf8');
  }
  return defaults;
}

export async function packExport(projectDir, faceYaml, {fs, path, write}) {
  const parsed = parseYaml(faceYaml);
  const title = parsed.名称 ?? parsed.name;
  if (typeof title !== 'string' || /[<>:"/\\|?*\u0000-\u001f]/u.test(title) || !title.trim() || /[. ]$/u.test(title)) {
    throw new Error('卡面名称不能用作成品文件名');
  }
  const isolated = await fs.mkdtemp(path.join(tmpdir(), 'ygg-play-pack-'));
  const log = [];
  const quiet = {write: line => log.push(line.trimEnd())};
  try {
    for (const item of await collectProgram(repo)) await write(isolated, item.路径, item.text);
    await fs.copyFile(path.join(repo, 'package.json'), path.join(isolated, 'package.json'));
    await fs.symlink(path.join(repo, 'node_modules'), path.join(isolated, 'node_modules'), 'junction');
    const cardSlot = await resolveProjectSlotForWrite(projectDir, 'card.yaml', {fs, path});
    const packed = await packCard({projectDir, faceFile: cardSlot.fullPath,
      repo: isolated, adapterDir: path.join(isolated, 'adapter'), stdout: quiet, stderr: quiet});
    const name = path.basename(packed.cardFile);
    await fs.copyFile(packed.cardFile, path.join(projectDir, name));
    return name;
  } catch (error) {
    throw new Error([error.message, ...log].filter(Boolean).join('\n'));
  } finally { await fs.rm(isolated, {recursive: true, force: true}); }
}
