import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {parseYaml} from './yaml.mjs';
import {codepointCompare, isMap as isPlainMap} from './utils.mjs';
import {recognizeWorldbookFile, formatYamlText} from './format-text.mjs';

export {recognizeWorldbookFile, detectKind, formatYamlText, formatAsYaml} from './format-text.mjs';

export async function formatWorldbook(root, options = {}) {
  const fs = options.fs ?? defaultFs, path = options.path ?? defaultPath, write = options.write === true;
  const result = {项目: {目录: root, 模式: write ? '写入' : '检查', 文件: 0, 差异: 0, 已写入: 0, 异常: 0}, 文件: [], 异常: [], 已写入: []};
  let stat;
  try { stat = await fs.lstat(root); }
  catch { return fail(result, root, '无法读取世界书目录'); }
  if (stat.isSymbolicLink() || !stat.isDirectory()) return fail(result, root, '世界书目录须为普通目录，不跟随符号链接');
  let libraries;
  try { libraries = await readLibraries(root, {fs, path}); }
  catch (error) { return fail(result, '设定/条目库.yaml', error.message); }
  const records = [];
  await walk(root, [], records, {fs, path, libraries, result});
  for (const record of records) {
    const file = path.join(root, ...record.相对.split('/'));
    let buffer;
    try { buffer = await fs.readFile(file); }
    catch { pushFile(result, record.相对, '读取失败', null, null, '无法读取文件'); continue; }
    const originalHash = hash(buffer);
    let text;
    try { text = new TextDecoder('utf-8', {fatal: true}).decode(buffer); }
    catch { pushFile(result, record.相对, '读取失败', originalHash, null, '文件不是有效的 UTF-8'); continue; }
    let formatted;
    try { formatted = formatYamlText(text, {kind: record.种类, libraries}); }
    catch (error) { pushFile(result, record.相对, '解析失败', originalHash, null, error.message); continue; }
    const newHash = hash(Buffer.from(formatted.text, 'utf8'));
    const entry = {文件: record.相对, 状态: formatted.changed ? (write ? '待写入' : '有差异') : '无差异',
      原哈希: originalHash, 新哈希: newHash, 解析异常: null, 字节: buffer.length, 新字节: Buffer.byteLength(formatted.text)};
    result.文件.push(entry);
    if (!formatted.changed) continue;
    result.项目.差异++;
    if (!write) continue;
    try {
      const original = await fs.stat(file);
      await atomicReplace(file, formatted.text, original.mode & 0o7777, {fs, path});
      entry.状态 = '已格式化';
      result.已写入.push({文件: record.相对, 原哈希: originalHash, 新哈希: newHash, 字节: entry.新字节});
    } catch (error) {
      entry.状态 = '写入失败';
      result.异常.push({文件: record.相对, 说明: `写入失败：${error.message}`});
    }
  }
  result.文件.sort((left, right) => codepointCompare(left.文件, right.文件));
  result.已写入.sort((left, right) => codepointCompare(left.文件, right.文件));
  result.项目.文件 = result.文件.length;
  result.项目.已写入 = result.已写入.length;
  result.项目.异常 = result.异常.length;
  return result;
}

async function readLibraries(root, {fs, path}) {
  const file = path.join(root, '设定', '条目库.yaml');
  let text;
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(await fs.readFile(file)); }
  catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw new Error(`无法读取条目库 ${file}：${error?.code ?? error?.message ?? error}`);
  }
  let value;
  try { value = parseYaml(text); }
  catch (error) { throw new Error(`条目库 YAML 解析失败 ${file}：${error.message}`); }
  if (!isPlainMap(value)) throw new Error(`条目库根节点须为映射 ${file}`);
  return value;
}

async function walk(root, parts, records, context) {
  const {fs, path, libraries, result} = context, relative = parts.join('/');
  let children;
  try { children = await fs.readdir(path.join(root, ...parts), {withFileTypes: true}); }
  catch { result.异常.push({文件: relative || '.', 说明: '无法读取目录'}); return; }
  children.sort((left, right) => codepointCompare(left.name, right.name));
  for (const child of children) {
    if (child.name.startsWith('.')) continue;
    const next = [...parts, child.name], file = next.join('/');
    if (child.isSymbolicLink()) continue;
    if (child.isDirectory()) { await walk(root, next, records, context); continue; }
    if (!child.isFile()) continue;
    const kind = recognizeWorldbookFile(file, libraries);
    if (kind) records.push({相对: file, 种类: kind});
  }
}

async function atomicReplace(file, text, mode, {fs, path}) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.ygg-format-${process.pid}-${randomBytes(8).toString('hex')}.tmp`);
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', mode);
    try {
      await handle.writeFile(Buffer.from(text, 'utf8'));
      await handle.sync();
    } finally { await handle.close(); }
    await fs.chmod(temporary, mode);
    await fs.rename(temporary, file);
  } catch (error) {
    try { await fs.unlink(temporary); } catch {}
    throw error;
  }
}

function pushFile(result, file, status, originalHash, newHash, message) {
  result.文件.push({文件: file, 状态: status, 原哈希: originalHash, 新哈希: newHash, 解析异常: message});
  result.异常.push({文件: file, 说明: message});
}

function fail(result, file, message) {
  result.异常.push({文件: file, 说明: message});
  result.项目.异常 = result.异常.length;
  return result;
}

function hash(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}
