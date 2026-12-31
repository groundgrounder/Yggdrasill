// 世界树成品卡纯静态解包与纯内存挂载核心。
// 严格禁止动态代码执行，仅通过静态字面量解析提取 bundle 并核验世界书哈希。
import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import zlib from 'node:zlib';
import {denormalizeCardToEnglish, denormalizeThemeToEnglish} from '../core/schema-i18n.mjs';
import {codepointCompare, isMap} from '../core/utils.mjs';
import {stringifyYaml} from '../core/yaml.mjs';
import {digestEntries, normalizeVirtualPath, RUNTIME_ROOT, sha256} from './manifest.mjs';
import {createMemFs, memPath} from './memfs.mjs';
import {isPlainObject, locateBundleLiteralSpan, locateYggScript, UnpackError} from './bundle-locator.mjs';
import {validateThemeEntry} from './themes.mjs';

const UNPACK_NON_YGG_HINT = '该文件不是世界树打包角色卡；如需将普通酒馆卡或世界书迁移为世界树，请使用 `世界树·迁移`（`groundgrounder/yggdrasill-skills` 中的 `ygg-migrate`）';

function normalizeUnpackHint(error) {
  if (error instanceof UnpackError && error.code === 'unpack.非世界树卡') {
    return new UnpackError('unpack.非世界树卡', UNPACK_NON_YGG_HINT);
  }
  return error;
}

const MAX_PNG_TEXT_BYTES = 64 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WORLDBOOK_ROOT = `${RUNTIME_ROOT}/世界书`;
const EN_WORLDBOOK_ROOT = `${RUNTIME_ROOT}/worldbook`;
const isWorldbookRoot = value => value === WORLDBOOK_ROOT || value === EN_WORLDBOOK_ROOT;
const WORLDBOOK_PREFIX = `${WORLDBOOK_ROOT}/`;
const SETTINGS_VIRTUAL_PATH = `${RUNTIME_ROOT}/yggdrasill.yaml`;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const UTF8_DECODER = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

export {UnpackError} from './bundle-locator.mjs';

function hasDangerousKeysDeep(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = hasDangerousKeysDeep(item, seen);
      if (hit) return hit;
    }
    return null;
  }
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key)) return key;
    const hit = hasDangerousKeysDeep(value[key], seen);
    if (hit) return hit;
  }
  return null;
}

function deepEqual(left, right) {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== typeof right) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i])) return false;
    }
    return true;
  }
  if (typeof left === 'object') {
    const leftKeys = Object.keys(left).sort(codepointCompare);
    const rightKeys = Object.keys(right).sort(codepointCompare);
    if (leftKeys.length !== rightKeys.length) return false;
    for (let i = 0; i < leftKeys.length; i += 1) {
      if (leftKeys[i] !== rightKeys[i]) return false;
      if (!deepEqual(left[leftKeys[i]], right[rightKeys[i]])) return false;
    }
    return true;
  }
  return false;
}

function decodeUtf8Strict(buffer, label) {
  try {
    return UTF8_DECODER.decode(buffer);
  } catch {
    throw new UnpackError('unpack.失败', `${label}不是合法的 UTF-8 编码`);
  }
}

function decodeBase64Json(base64Text, chunkLabel) {
  const trimmed = String(base64Text ?? '').replace(/\s+/gu, '');
  if (!trimmed) {
    throw new UnpackError('unpack.失败', `PNG 区块 ${chunkLabel} 内容为空，无法解码角色卡 JSON`);
  }
  const base64 = trimmed.replace(/-/gu, '+').replace(/_/gu, '/').replace(/=+$/u, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(trimmed.replace(/-/gu, '+').replace(/_/gu, '/')) || base64.length % 4 === 1) {
    throw new UnpackError('unpack.失败', `PNG 区块 ${chunkLabel} 不是合法的 Base64 编码`);
  }
  let rawBytes;
  try {
    rawBytes = Buffer.from(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='), 'base64');
  } catch (error) {
    throw new UnpackError('unpack.失败', `PNG 区块 ${chunkLabel} Base64 解码失败：${error.message}`);
  }
  const utf8Text = decodeUtf8Strict(rawBytes, `PNG 区块 ${chunkLabel}`);
  let parsed;
  try {
    parsed = JSON.parse(utf8Text);
  } catch (error) {
    throw new UnpackError('unpack.失败', `PNG 区块 ${chunkLabel} JSON 解析失败：${error.message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new UnpackError('unpack.失败', `PNG 区块 ${chunkLabel} 顶层不是 JSON 对象`);
  }
  return parsed;
}

function parseTextChunk(type, data) {
  const nullIdx = data.indexOf(0);
  if (nullIdx === -1) {
    throw new UnpackError('unpack.失败', `PNG ${type} 区块缺少关键字分隔符`);
  }
  const keyword = data.subarray(0, nullIdx).toString('latin1');
  if (type === 'tEXt') {
    return {keyword, text: data.subarray(nullIdx + 1).toString('latin1')};
  }
  if (type === 'zTXt') {
    if (nullIdx + 2 > data.length) {
      throw new UnpackError('unpack.失败', `PNG zTXt 区块（${keyword}）缺少压缩方法字节`);
    }
    const method = data[nullIdx + 1];
    if (method !== 0) {
      throw new UnpackError('unpack.失败', `PNG zTXt 区块（${keyword}）使用了不支持的压缩方法：${method}`);
    }
    try {
      const inflated = zlib.inflateSync(data.subarray(nullIdx + 2), {maxOutputLength: MAX_PNG_TEXT_BYTES});
      return {keyword, text: inflated.toString('latin1')};
    } catch (error) {
      throw new UnpackError('unpack.失败', `PNG zTXt 区块（${keyword}）zlib 解压失败：${error.message}`);
    }
  }
  // iTXt: keyword\0compressionFlag\0compressionMethod\0languageTag\0translatedKeyword\0text
  if (nullIdx + 3 > data.length) {
    throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）头部截断`);
  }
  const compressionFlag = data[nullIdx + 1];
  const compressionMethod = data[nullIdx + 2];
  const langEnd = data.indexOf(0, nullIdx + 3);
  if (langEnd === -1) {
    throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）缺少语言标签分隔符`);
  }
  const translatedEnd = data.indexOf(0, langEnd + 1);
  if (translatedEnd === -1) {
    throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）缺少译名关键字分隔符`);
  }
  const payload = data.subarray(translatedEnd + 1);
  if (compressionFlag === 1) {
    if (compressionMethod !== 0) {
      throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）使用了不支持的压缩方法：${compressionMethod}`);
    }
    try {
      const inflated = zlib.inflateSync(payload, {maxOutputLength: MAX_PNG_TEXT_BYTES});
      return {keyword, text: inflated.toString('utf8')};
    } catch (error) {
      throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）zlib 解压失败：${error.message}`);
    }
  }
  if (compressionFlag !== 0) {
    throw new UnpackError('unpack.失败', `PNG iTXt 区块（${keyword}）压缩标志非法：${compressionFlag}`);
  }
  return {keyword, text: payload.toString('utf8')};
}

/**
 * 解析 SillyTavern PNG 角色卡缓冲区，支持 tEXt / zTXt / iTXt；优先 ccv3，回退 chara。
 */
export function parsePngCard(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new UnpackError('unpack.参数', 'parsePngCard 仅接受 Buffer 输入');
  }
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new UnpackError('unpack.失败', '文件头不是合法 PNG 魔数');
  }

  const found = new Map();
  let offset = 8;
  let seenIend = false;

  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      throw new UnpackError('unpack.失败', `PNG 区块头越界（偏移 ${offset}，文件长度 ${buffer.length}）`);
    }
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const nextOffset = dataEnd + 4;
    if (nextOffset > buffer.length) {
      throw new UnpackError('unpack.失败', `PNG 区块 ${type} 数据越界（声明长度 ${length}，剩余 ${buffer.length - dataStart} 字节）`);
    }
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const data = buffer.subarray(dataStart, dataEnd);
      const keywordEnd = data.indexOf(0);
      if (keywordEnd === 4 || keywordEnd === 5) {
        const key = data.subarray(0, keywordEnd).toString('latin1').toLowerCase();
        if (key === 'ccv3' || key === 'chara') {
          const {text} = parseTextChunk(type, data);
          found.set(key, {keyword: key, chunkType: type, text});
        }
      }
    }
    offset = nextOffset;
    if (type === 'IEND') {
      seenIend = true;
      break;
    }
  }

  if (!seenIend && found.size === 0) {
    throw new UnpackError('unpack.失败', 'PNG 文件已截断，未找到 IEND 结束区块');
  }

  const chosen = found.get('ccv3') ?? found.get('chara');
  if (!chosen) {
    throw new UnpackError('unpack.非世界树卡', `PNG 文件不含 ccv3 或 chara 角色卡数据区块。${UNPACK_NON_YGG_HINT}`);
  }
  const card = decodeBase64Json(chosen.text, `${chosen.chunkType}(${chosen.keyword})`);
  return {
    card,
    chunk: chosen.keyword,
    chunkType: chosen.chunkType,
    chunksFound: [...found.keys()].sort(codepointCompare),
  };
}

/**
 * 读取角色卡文件（自动按 PNG 魔数识别 PNG 或按 UTF-8 JSON 解析），拒绝符号链接与非普通文件。
 */
export async function readCardFile(cardPath, {fs = defaultFs} = {}) {
  if (typeof cardPath !== 'string' || !cardPath.trim()) {
    throw new UnpackError('unpack.参数', '请提供角色卡文件路径');
  }
  let stat;
  try {
    stat = await fs.lstat(cardPath);
  } catch (error) {
    throw new UnpackError('unpack.失败', `无法访问角色卡文件 ${cardPath}：${error.message}`);
  }
  if (stat.isSymbolicLink()) {
    throw new UnpackError('unpack.失败', `拒绝读取符号链接输入：${cardPath}`);
  }
  if (!stat.isFile()) {
    throw new UnpackError('unpack.失败', `输入路径不是普通文件：${cardPath}`);
  }

  let buffer;
  try {
    buffer = await fs.readFile(cardPath);
  } catch (error) {
    throw new UnpackError('unpack.失败', `无法读取角色卡文件 ${cardPath}：${error.message}`);
  }
  if (!Buffer.isBuffer(buffer)) {
    buffer = Buffer.from(buffer);
  }
  return decodeCardBuffer(buffer, cardPath);
}

function decodeCardBuffer(buffer, cardPath) {
  if (buffer.length === 0) {
    throw new UnpackError('unpack.失败', `角色卡文件为空：${cardPath}`);
  }

  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    const png = parsePngCard(buffer);
    return {
      format: 'png',
      card: png.card,
      pngBuffer: buffer,
      chunk: png.chunk,
      chunkType: png.chunkType,
      chunksFound: png.chunksFound,
    };
  }

  const text = decodeUtf8Strict(buffer, `角色卡文件 ${cardPath}`);
  let card;
  try {
    card = JSON.parse(text);
  } catch (error) {
    throw new UnpackError('unpack.失败', `角色卡文件不是合法 JSON：${error.message}`);
  }
  if (!isPlainObject(card)) {
    throw new UnpackError('unpack.失败', '角色卡文件顶层须为 JSON 对象');
  }
  return {
    format: 'json',
    card,
    pngBuffer: null,
    chunk: null,
    chunkType: null,
    chunksFound: [],
  };
}

export function extractBundleFromScript(scriptContent) {
  try {
    return locateBundleLiteralSpan(scriptContent).value;
  } catch (error) {
    throw normalizeUnpackHint(error);
  }
}

function validateExtractedBundle(bundle) {
  if (!isPlainObject(bundle)) {
    throw new UnpackError('unpack.校验失败', '提取的 bundle 不是对象');
  }
  const dangerous = hasDangerousKeysDeep(bundle);
  if (dangerous) {
    throw new UnpackError('unpack.校验失败', `bundle 含危险原型键：${dangerous}`);
  }
  if (!isWorldbookRoot(bundle.root)) {
    throw new UnpackError('unpack.校验失败', `bundle.root 须为 ${WORLDBOOK_ROOT} 或 ${EN_WORLDBOOK_ROOT}，实际为 ${String(bundle.root)}`);
  }
  const wbPrefix = `${bundle.root}/`;
  if (!isPlainObject(bundle.files)) {
    throw new UnpackError('unpack.校验失败', 'bundle.files 须为路径到文本的对象映射');
  }
  if (!isPlainObject(bundle.manifest)) {
    throw new UnpackError('unpack.校验失败', 'bundle.manifest 缺失或不是对象');
  }

  const manifest = bundle.manifest;
  for (const field of ['卡ID', '卡版本', '程序版本']) {
    if (typeof manifest[field] !== 'string' || !manifest[field].trim()) {
      throw new UnpackError('unpack.校验失败', `bundle.manifest 缺少合法“${field}”`);
    }
  }
  for (const field of ['世界书哈希', '程序指纹']) {
    if (typeof manifest[field] !== 'string' || !HASH_PATTERN.test(manifest[field])) {
      throw new UnpackError('unpack.校验失败', `bundle.manifest.${field} 须为 64 位小写十六进制 SHA-256`);
    }
  }

  const seenPaths = new Set();
  const digestList = [];
  let worldbookCount = 0;

  for (const [rawKey, text] of Object.entries(bundle.files)) {
    if (typeof text !== 'string') {
      throw new UnpackError('unpack.校验失败', `bundle.files 中文件内容须为字符串：${rawKey}`);
    }
    let normalized;
    try {
      normalized = normalizeVirtualPath(rawKey, '世界书路径');
    } catch (error) {
      throw new UnpackError('unpack.校验失败', error.message);
    }
    if (normalized !== rawKey) {
      throw new UnpackError('unpack.校验失败', `bundle.files 含非规范路径：${rawKey}`);
    }
    const isWorldbookFile = normalized.startsWith(wbPrefix) && normalized.length > wbPrefix.length;
    const isSettingsFile = normalized === SETTINGS_VIRTUAL_PATH;
    if (!isWorldbookFile && !isSettingsFile) {
      throw new UnpackError('unpack.校验失败', `bundle.files 含越界或不允许的路径：${normalized}`);
    }
    if (seenPaths.has(normalized)) {
      throw new UnpackError('unpack.校验失败', `bundle.files 含重复路径：${normalized}`);
    }
    seenPaths.add(normalized);
    if (isWorldbookFile) worldbookCount += 1;
    digestList.push({路径: normalized, SHA256: sha256(Buffer.from(text, 'utf8'))});
  }

  if (worldbookCount === 0) {
    throw new UnpackError('unpack.校验失败', 'bundle.files 不包含任何世界书文件');
  }

  let computedHash;
  try {
    computedHash = digestEntries(digestList);
  } catch (error) {
    throw new UnpackError('unpack.校验失败', `重算世界书哈希失败：${error.message}`);
  }
  if (computedHash !== manifest.世界书哈希) {
    throw new UnpackError(
      'unpack.校验失败',
      `世界书哈希校验失败：清单记录 ${manifest.世界书哈希}，实际计算 ${computedHash}`,
    );
  }

  if (bundle.themes !== undefined) {
    if (!Array.isArray(bundle.themes)) {
      throw new UnpackError('unpack.校验失败', 'bundle.themes 须为列表');
    }
    const existingIds = new Set();
    for (const theme of bundle.themes) {
      if (!isPlainObject(theme) || typeof theme.id !== 'string' || !THEME_ID_PATTERN.test(theme.id.trim())) {
        throw new UnpackError('unpack.校验失败', `bundle.themes 含非法主题 ID：${String(theme?.id)}`);
      }
      try {
        validateThemeEntry(theme, {existingIds});
      } catch (error) {
        throw new UnpackError('unpack.校验失败', `bundle.themes 校验失败：${error.message}`);
      }
      existingIds.add(theme.id.trim());
    }
  }

  return bundle;
}

/**
 * 读取并静态检验一张世界树成品卡（JSON 或 PNG），返回卡体、bundle、清单与卡信息摘要。
 */
export async function inspectCard(cardPath, {fs = defaultFs} = {}) {
  const read = await readCardFile(cardPath, {fs});
  return inspectDecodedCard(read, cardPath);
}

export function unpackCardFromBuffer(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new UnpackError('unpack.参数', '角色卡字节须为 Uint8Array');
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return inspectDecodedCard(decodeCardBuffer(buffer, '内存角色卡'), '内存角色卡');
}

export function mountCardFromBuffer(bytes) {
  const result = unpackCardFromBuffer(bytes);
  return {...result, root: result.bundle.root, ...createCardMemFs(result.bundle.files)};
}

function inspectDecodedCard(read, cardPath) {
  let scriptContent;
  try {
    ({content: scriptContent} = locateYggScript(read.card));
  } catch (error) {
    throw normalizeUnpackHint(error);
  }
  const bundle = validateExtractedBundle(extractBundleFromScript(scriptContent));
  const data = isPlainObject(read.card.data) ? read.card.data : read.card;
  const name = typeof data.name === 'string' && data.name.trim()
    ? data.name
    : (typeof read.card.name === 'string' && read.card.name.trim() ? read.card.name : bundle.manifest.卡ID);

  return {
    source: cardPath,
    format: read.format,
    chunk: read.chunk,
    chunkType: read.chunkType,
    chunksFound: read.chunksFound,
    pngBuffer: read.pngBuffer,
    card: read.card,
    bundle,
    manifest: bundle.manifest,
    cardInfo: {
      名称: name,
      卡ID: bundle.manifest.卡ID,
      卡版本: bundle.manifest.卡版本,
      程序版本: bundle.manifest.程序版本,
      世界书哈希: bundle.manifest.世界书哈希,
      程序指纹: bundle.manifest.程序指纹,
      主题数: Array.isArray(bundle.themes) ? bundle.themes.length : 0,
    },
  };
}

// ---------- 只读内存文件系统适配器 ----------

const notFound = target => Object.assign(new Error(`ENOENT: ${target}`), {code: 'ENOENT'});

/**
 * 基于 adapter/memfs.mjs 封装供 core/、checker/、context-preview 与 what-if 共用的只读 {fs, path}。
 */
export function createCardMemFs(files) {
  const baseFs = createMemFs(files);
  const fileMap = new Map();
  const dirs = new Set([RUNTIME_ROOT]);

  for (const [rawKey, text] of Object.entries(files)) {
    const key = memPath.resolve(rawKey);
    fileMap.set(key, text);
    let current = memPath.dirname(key);
    while (current && current !== '/' && current.startsWith(RUNTIME_ROOT)) {
      dirs.add(current);
      if (current === RUNTIME_ROOT) break;
      current = memPath.dirname(current);
    }
  }

  const cardFs = {
    async readFile(target, encoding) {
      const text = await baseFs.readFile(target);
      if (encoding === null) return Buffer.from(text, 'utf8');
      return text;
    },
    async readdir(directory, options) {
      const rawEntries = await baseFs.readdir(directory);
      const entries = rawEntries
        .map(entry => ({
          name: entry.name,
          isFile: entry.isFile,
          isDirectory: entry.isDirectory,
          isSymbolicLink: () => false,
        }))
        .sort((left, right) => codepointCompare(left.name, right.name));
      if (options && typeof options === 'object' && options.withFileTypes === true) {
        return entries;
      }
      return entries.map(entry => entry.name);
    },
    async access(target) {
      const key = memPath.resolve(target);
      if (fileMap.has(key) || dirs.has(key)) return undefined;
      throw notFound(key);
    },
    async stat(target) {
      const key = memPath.resolve(target);
      if (fileMap.has(key)) {
        const size = Buffer.byteLength(fileMap.get(key), 'utf8');
        return {isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, size};
      }
      if (dirs.has(key)) {
        return {isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false, size: 0};
      }
      throw notFound(key);
    },
    async lstat(target) {
      return cardFs.stat(target);
    },
    async realpath(target) {
      const key = memPath.resolve(target);
      if (fileMap.has(key) || dirs.has(key)) return key;
      throw notFound(key);
    },
  };

  const cardPath = {
    join: (...parts) => memPath.join(...parts),
    resolve: (...parts) => memPath.resolve(...parts),
    dirname: value => memPath.dirname(value),
    extname: value => memPath.extname(value),
    basename: (value, suffix) => defaultPath.posix.basename(String(value), suffix),
    relative: (from, to) => defaultPath.posix.relative(memPath.resolve(from), memPath.resolve(to)),
    sep: '/',
  };

  return {fs: cardFs, path: cardPath};
}

// ---------- 卡面.yaml 与本地项目还原 ----------

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new UnpackError('unpack.校验失败', `缺少合法卡面字段“${label}”`);
  }
  return value;
}

/**
 * 按 adapter/pack.mjs 白名单字段顺序还原卡面 YAML。
 */
export function buildFaceYaml(card, bundle) {
  if (!isPlainObject(card) || !isPlainObject(bundle) || !isPlainObject(bundle.manifest)) {
    throw new UnpackError('unpack.校验失败', '还原卡面需要合法的 card 与 bundle');
  }
  const data = isPlainObject(card.data) ? card.data : card;
  const cardId = nonEmptyString(bundle.manifest.卡ID, '卡ID');
  const cardVersion = nonEmptyString(bundle.manifest.卡版本, '卡版本');
  const name = nonEmptyString(data.name ?? card.name, '名称');
  const description = nonEmptyString(data.description ?? card.description, '描述');
  if (!isMap(bundle.opening)) {
    throw new UnpackError('unpack.校验失败', 'bundle 缺少默认开局配置（opening）');
  }
  const greeting = nonEmptyString(bundle.openingGreeting ?? data.first_mes ?? card.first_mes, '开场白');

  const topCommands = Array.isArray(bundle.openingCommands) ? bundle.openingCommands : [];
  const topOptional = Array.isArray(bundle.openingOptionalPresent) ? bundle.openingOptionalPresent : [];
  const topRequired = Array.isArray(bundle.openingRequiredGroups) ? bundle.openingRequiredGroups : [];

  const face = {
    卡ID: cardId,
    卡版本: cardVersion,
    名称: name,
    描述: description,
    开局: bundle.opening,
    开场白: greeting,
  };
  if (topCommands.length > 0) face.开场命令 = topCommands;
  if (topOptional.length > 0) face.可选在场 = topOptional;
  if (topRequired.length > 0) face.必需角色组 = topRequired;

  if (isPlainObject(bundle.planOpenings)) {
    const planIds = Object.keys(bundle.planOpenings).sort(codepointCompare);
    if (planIds.length > 0) {
      const byPlan = {};
      for (const planId of planIds) {
        const resolved = bundle.planOpenings[planId];
        if (!isPlainObject(resolved)) continue;
        const entry = {};
        if (typeof resolved.开场白 === 'string' && resolved.开场白 !== greeting) {
          entry.开场白 = resolved.开场白;
        }
        if (Array.isArray(resolved.开场命令) && !deepEqual(resolved.开场命令, topCommands)) {
          entry.开场命令 = resolved.开场命令;
        }
        if (Array.isArray(resolved.可选在场) && !deepEqual(resolved.可选在场, topOptional)) {
          entry.可选在场 = resolved.可选在场;
        }
        if (Array.isArray(resolved.必需角色组) && !deepEqual(resolved.必需角色组, topRequired)) {
          entry.必需角色组 = resolved.必需角色组;
        }
        if (isPlainObject(resolved.玩家) && !deepEqual(resolved.玩家, bundle.opening?.玩家)) {
          entry.玩家 = resolved.玩家;
        }
        byPlan[planId] = entry;
      }
      if (Object.keys(byPlan).length > 0) {
        face.按方案 = byPlan;
      }
    }
  }

  const isEn = bundle.root === EN_WORLDBOOK_ROOT;
  const output = isEn ? denormalizeCardToEnglish(face) : face;
  const text = stringifyYaml(output);
  return text.endsWith('\n') ? text : `${text}\n`;
}

function buildThemeYaml(theme, {locale = 'zh'} = {}) {
  const payload = {
    id: theme.id,
    name: theme.name,
  };
  if (typeof theme.description === 'string' && theme.description.trim()) {
    payload.description = theme.description.trim();
  }
  if (theme.default === true) {
    payload.default = true;
  }
  payload.base = theme.base || 'modern';
  if (isPlainObject(theme.tokens) && Object.keys(theme.tokens).length > 0) {
    const orderedTokens = {};
    for (const key of Object.keys(theme.tokens).sort(codepointCompare)) {
      orderedTokens[key] = theme.tokens[key];
    }
    payload.tokens = orderedTokens;
  }
  if (isPlainObject(theme.layout) && Object.keys(theme.layout).length > 0) {
    payload.layout = {...theme.layout};
  }
  const finalPayload = locale === 'en' ? denormalizeThemeToEnglish(payload) : payload;
  const text = stringifyYaml(finalPayload, {lineWidth: 0});
  return text.endsWith('\n') ? text : `${text}\n`;
}

function isInside(parent, child, pathImpl) {
  const rel = pathImpl.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !pathImpl.isAbsolute(rel));
}

async function lstatOrNull(fsImpl, target) {
  try {
    return await fsImpl.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function realOrNull(fsImpl, target) {
  try {
    return await fsImpl.realpath(target);
  } catch {
    return null;
  }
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

async function assertNotSymlinkFile(fsImpl, target) {
  const stat = await lstatOrNull(fsImpl, target);
  if (!stat) return;
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new UnpackError('unpack.失败', `目标文件已存在且不是普通文件（禁止符号链接）：${target}`);
  }
}

async function assertOutputSubdir(fs, target) {
  const stat = await lstatOrNull(fs, target);
  if (stat && !stat.isDirectory())
    throw new UnpackError('unpack.失败', `目标已存在且不是普通目录（禁止符号链接）：${target}`);
}

/**
 * 将世界树成品卡（JSON 或 PNG）解包还原为本地可编辑、可重打的项目目录。
 */
export async function unpackCard(cardPath, outDir, {force = false, fs = defaultFs, path = defaultPath} = {}) {
  if (typeof cardPath !== 'string' || !cardPath.trim()) {
    throw new UnpackError('unpack.参数', '缺少角色卡文件路径');
  }
  if (typeof outDir !== 'string' || !outDir.trim()) {
    throw new UnpackError('unpack.参数', '缺少输出目录');
  }

  const resolvedCard = path.resolve(cardPath);
  const resolvedOut = path.resolve(outDir);
  if (resolvedOut === path.parse(resolvedOut).root) {
    throw new UnpackError('unpack.参数', '输出目录不能是文件系统根目录');
  }

  // 先完整读取、静态提取并校验卡文件与产物内容，任何错误均不触碰输出目录。
  const inspected = await inspectCard(resolvedCard, {fs});
  const faceYaml = buildFaceYaml(inspected.card, inspected.bundle);

  const realCard = (await realOrNull(fs, resolvedCard)) ?? resolvedCard;
  const realOutCandidate = await resolveWithRealAncestor(fs, path, resolvedOut);
  if (isInside(resolvedOut, resolvedCard, path) || isInside(realOutCandidate, realCard, path)) {
    throw new UnpackError('unpack.参数', '输出目录不能包含输入角色卡文件');
  }

  // 组装拟写入的全部文件清单（先在内存中确认路径无冲突）。
  const writes = [];
  let worldbookFileCount = 0;
  let hasSettings = false;

  const isEn = inspected.bundle.root === EN_WORLDBOOK_ROOT;
  const wbDirName = isEn ? 'worldbook' : '世界书';
  const wbVirtualPrefix = `${inspected.bundle.root}/`;
  const appDirName = isEn ? 'appearance' : '外观';
  const faceFileName = isEn ? 'card.yaml' : '卡面.yaml';
  const coverFileName = isEn ? 'cover.png' : '封面.png';
  const themeYamlName = isEn ? 'theme.yaml' : '主题.yaml';
  const themeCssName = isEn ? 'theme.css' : '样式.css';

  const sortedVirtualPaths = Object.keys(inspected.bundle.files).sort(codepointCompare);
  for (const virtualPath of sortedVirtualPaths) {
    const content = inspected.bundle.files[virtualPath];
    if (virtualPath === SETTINGS_VIRTUAL_PATH) {
      hasSettings = true;
      writes.push({rel: 'yggdrasill.yaml', content});
    } else if (virtualPath.startsWith(wbVirtualPrefix)) {
      worldbookFileCount += 1;
      const rel = `${wbDirName}/${virtualPath.slice(wbVirtualPrefix.length)}`;
      writes.push({rel, content});
    }
  }

  writes.push({rel: faceFileName, content: faceYaml});

  const themes = Array.isArray(inspected.bundle.themes) ? inspected.bundle.themes : [];
  if (themes.length === 1) {
    const theme = themes[0];
    writes.push({rel: `${appDirName}/${themeYamlName}`, content: buildThemeYaml(theme, {locale: isEn ? 'en' : 'zh'})});
    if (typeof theme.css === 'string' && theme.css.length > 0) {
      writes.push({rel: `${appDirName}/${themeCssName}`, content: theme.css});
    }
  } else if (themes.length > 1) {
    const orderedThemes = [...themes].sort((a, b) => codepointCompare(a.id, b.id));
    for (const theme of orderedThemes) {
      if (!THEME_ID_PATTERN.test(theme.id)) {
        throw new UnpackError('unpack.校验失败', `外观主题 ID 非法：${theme.id}`);
      }
      writes.push({rel: `${appDirName}/${theme.id}/${themeYamlName}`, content: buildThemeYaml(theme, {locale: isEn ? 'en' : 'zh'})});
      if (typeof theme.css === 'string' && theme.css.length > 0) {
        writes.push({rel: `${appDirName}/${theme.id}/${themeCssName}`, content: theme.css});
      }
    }
  }

  const hasCover = Boolean(inspected.pngBuffer);
  if (hasCover) {
    writes.push({rel: coverFileName, content: inspected.pngBuffer, binary: true});
  }

  // 先检查全部受管目标，再在同卷隔离副本中完成写盘。
  const outStat = await lstatOrNull(fs, resolvedOut);
  if (outStat) {
    if (!outStat.isDirectory())
      throw new UnpackError('unpack.失败', `输出路径已存在且不是普通目录：${resolvedOut}`);
    if (!force && (await fs.readdir(resolvedOut)).length)
      throw new UnpackError('unpack.已存在', `输出目录非空，未写入任何文件（如需覆盖还原文件请传 --force）：${resolvedOut}`);
    for (const key of [wbDirName, appDirName]) await assertOutputSubdir(fs, path.join(resolvedOut, key));
    for (const key of [faceFileName, ...(hasSettings ? ['yggdrasill.yaml'] : []), ...(hasCover ? [coverFileName] : [])])
      await assertNotSymlinkFile(fs, path.join(resolvedOut, key));
  }

  const writtenFiles = [];
  const parent = path.dirname(resolvedOut);
  await fs.mkdir(parent, {recursive: true});
  const staging = await fs.mkdtemp(path.join(parent, '.unpack-'));
  const next = path.join(staging, 'next'), backup = path.join(staging, 'previous');
  let preserveBackup = false;
  try {
    await fs.mkdir(next);
    if (outStat) {
      for (const name of await fs.readdir(resolvedOut)) {
        if ([wbDirName, appDirName].includes(name)) continue;
        await fs.cp(path.join(resolvedOut, name), path.join(next, name), {recursive: true, verbatimSymlinks: true, preserveTimestamps: true});
      }
    }
    for (const item of writes) {
      const target = path.join(next, ...item.rel.split('/'));
      if (!isInside(next, target, path) || target === next)
        throw new UnpackError('unpack.校验失败', `拟写路径越出输出目录：${item.rel}`);
      await fs.mkdir(path.dirname(target), {recursive: true});
      await fs.writeFile(target, item.content, item.binary ? undefined : 'utf8');
      writtenFiles.push(item.rel);
    }
    const current = await lstatOrNull(fs, resolvedOut);
    if (current?.dev !== outStat?.dev || current?.ino !== outStat?.ino)
      throw new UnpackError('unpack.失败', '输出目录在暂存期间已变化');
    if (outStat) await fs.rename(resolvedOut, backup);
    try { await fs.rename(next, resolvedOut); }
    catch (error) {
      if (outStat) {
        try { await fs.rename(backup, resolvedOut); }
        catch (restoreError) {
          preserveBackup = true;
          throw new UnpackError('unpack.失败', `发布失败：${error.message}；已保留原目录 ${backup}：${restoreError.message}`);
        }
      }
      throw error;
    }
  } finally {
    if (!preserveBackup) await fs.rm(staging, {recursive: true, force: true});
  }
  writtenFiles.sort(codepointCompare);

  return {
    来源: resolvedCard,
    格式: inspected.format,
    卡信息: inspected.cardInfo,
    输出目录: resolvedOut,
    世界书文件数: worldbookFileCount,
    含运行参数: hasSettings,
    主题数: themes.length,
    已提取封面: hasCover,
    世界书哈希: inspected.manifest.世界书哈希,
    已写入文件: writtenFiles,
    异常: [],
  };
}
