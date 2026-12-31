import {parseYaml} from './yaml.mjs';
import {sha256Hex} from './sha256.mjs';
import {normalizeLibraries} from './schema-i18n.mjs';
import {codepointCompare, isMap as isPlainMap} from './utils.mjs';
import {recognizeWorldbookFile, formatYamlText} from './format-text.mjs';

export {recognizeWorldbookFile, detectKind, formatYamlText, formatAsYaml} from './format-text.mjs';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {fatal: true});
let suffixCounter = 0;

function defaultRandomSuffix() {
  suffixCounter = (suffixCounter + 1) >>> 0;
  const rand = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${Date.now().toString(36)}-${suffixCounter.toString(36)}-${rand}`;
}

function baseNameOf(file, path) {
  if (typeof path.basename === 'function') return path.basename(file);
  const trimmed = String(file).replace(/[\\/]+$/u, '');
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

function toBytes(value) {
  if (typeof value === 'string') return utf8Encoder.encode(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

export async function formatWorldbookCore(root, options = {}) {
  const {fs, path, randomSuffix} = options;
  if (!fs || !path) throw new Error('formatWorldbookCore 需要提供 fs 与 path');
  const write = options.write === true;
  const result = {项目: {目录: root, 模式: write ? '写入' : '检查', 文件: 0, 差异: 0, 已写入: 0, 异常: 0}, 文件: [], 异常: [], 已写入: []};

  if (typeof fs.lstat === 'function') {
    let stat;
    try { stat = await fs.lstat(root); }
    catch { return fail(result, root, '无法读取世界书目录'); }
    if ((typeof stat.isSymbolicLink === 'function' && stat.isSymbolicLink()) || !stat.isDirectory()) {
      return fail(result, root, '世界书目录须为普通目录，不跟随符号链接');
    }
  } else if (typeof fs.stat === 'function') {
    let stat;
    try { stat = await fs.stat(root); }
    catch { return fail(result, root, '无法读取世界书目录'); }
    if (!stat.isDirectory()) return fail(result, root, '世界书目录须为普通目录，不跟随符号链接');
  } else {
    try { await fs.readdir(root, {withFileTypes: true}); }
    catch { return fail(result, root, '无法读取世界书目录'); }
  }

  let libraries;
  try { libraries = await readLibraries(root, {fs, path}); }
  catch (error) { return fail(result, '设定/条目库.yaml', error.message); }

  const records = [];
  await walk(root, [], records, {fs, path, libraries, result});
  for (const record of records) {
    const file = path.join(root, ...record.相对.split('/'));
    let raw;
    try { raw = await fs.readFile(file); }
    catch { pushFile(result, record.相对, '读取失败', null, null, '无法读取文件'); continue; }
    const bytes = toBytes(raw);
    if (!bytes) { pushFile(result, record.相对, '读取失败', null, null, '无法读取文件'); continue; }
    const originalHash = sha256Hex(bytes);
    let text;
    if (typeof raw === 'string') {
      text = raw;
    } else {
      try { text = utf8Decoder.decode(bytes); }
      catch { pushFile(result, record.相对, '读取失败', originalHash, null, '文件不是有效的 UTF-8'); continue; }
    }
    let formatted;
    try { formatted = formatYamlText(text, {kind: record.种类, libraries}); }
    catch (error) { pushFile(result, record.相对, '解析失败', originalHash, null, error.message); continue; }
    const encoded = utf8Encoder.encode(formatted.text);
    const newHash = sha256Hex(encoded);
    const entry = {
      文件: record.相对,
      状态: formatted.changed ? (write ? '待写入' : '有差异') : '无差异',
      原哈希: originalHash,
      新哈希: newHash,
      解析异常: null,
      字节: bytes.byteLength,
      新字节: encoded.byteLength,
    };
    result.文件.push(entry);
    if (!formatted.changed) continue;
    result.项目.差异++;
    if (!write) continue;
    try {
      const original = typeof fs.stat === 'function' ? await fs.stat(file) : null;
      const mode = original && typeof original.mode === 'number' ? (original.mode & 0o7777) : 0o644;
      await atomicReplace(file, formatted.text, mode, {fs, path, randomSuffix});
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
  const readOptional = async rel => {
    const file = path.join(root, ...rel.split('/'));
    try {
      const raw = await fs.readFile(file);
      return {found: true, file: rel, text: typeof raw === 'string' ? raw : utf8Decoder.decode(toBytes(raw))};
    } catch (error) {
      if (error?.code === 'ENOENT') return {found: false, file: rel, text: null};
      throw new Error(`无法读取条目库 ${file}：${error?.code ?? error?.message ?? error}`);
    }
  };
  const en = await readOptional('settings/libraries.yaml');
  const zh = await readOptional('设定/条目库.yaml');
  if (en.found && zh.found) throw new Error('同时存在 settings/libraries.yaml 与 设定/条目库.yaml（目录.双语冲突）');
  const chosen = en.found ? en : zh.found ? zh : null;
  if (!chosen) return {};
  let value;
  try { value = parseYaml(chosen.text); }
  catch (error) { throw new Error(`条目库 YAML 解析失败 ${chosen.file}：${error.message}`); }
  if (!isPlainMap(value)) throw new Error(`条目库根节点须为映射 ${chosen.file}`);
  const norm = normalizeLibraries(value, chosen.file);
  if (norm.issues.length) throw new Error(norm.issues[0].说明);
  return norm.value;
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
    if (typeof child.isSymbolicLink === 'function' && child.isSymbolicLink()) continue;
    if (child.isDirectory()) { await walk(root, next, records, context); continue; }
    if (!child.isFile()) continue;
    const kind = recognizeWorldbookFile(file, libraries);
    if (kind) records.push({相对: file, 种类: kind});
  }
}

async function atomicReplace(file, text, mode, {fs, path, randomSuffix}) {
  if (typeof fs.open !== 'function' || typeof fs.rename !== 'function') {
    await fs.writeFile(file, text, 'utf8');
    return;
  }
  const suffix = typeof randomSuffix === 'function' ? randomSuffix() : defaultRandomSuffix();
  const temporary = path.join(path.dirname(file), `.${baseNameOf(file, path)}.ygg-format-${suffix}.tmp`);
  let handle;
  try {
    handle = await fs.open(temporary, 'wx', mode);
    try {
      await handle.writeFile(utf8Encoder.encode(text));
      if (typeof handle.sync === 'function') await handle.sync();
    } finally { await handle.close(); }
    if (typeof fs.chmod === 'function') await fs.chmod(temporary, mode);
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
