import {codepointCompare} from './utils.mjs';

const encoder = new TextEncoder();
const isBytes = value => ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]';
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const roundConstants = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotate = (value, count) => (value >>> count) | (value << (32 - count));

export function sha256Hex(input) {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  if (!isBytes(bytes)) throw new TypeError('SHA-256 输入须为文本或 Uint8Array');
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, bytes.length * 8);
  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const low = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const high = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + low + words[i - 7] + high;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      const upper = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choose = (e & f) ^ (~e & g);
      const first = h + upper + choose + roundConstants[i] + words[i];
      const lower = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      h = g; g = f; f = e; e = (d + first) | 0;
      d = c; c = b; b = a; a = (first + lower + majority) | 0;
    }
    hash[0] += a; hash[1] += b; hash[2] += c; hash[3] += d;
    hash[4] += e; hash[5] += f; hash[6] += g; hash[7] += h;
  }
  return Array.from(hash, value => value.toString(16).padStart(8, '0')).join('');
}

export function digestWorldbookEntries(entries) {
  const seen = new Set();
  const fail = message => { throw Object.assign(new Error(message), {code: '清单.路径'}); };
  const ordered = entries.map(({路径: path, SHA256: hash}) => {
    const relative = typeof path === 'string' && path.startsWith('/项目/') ? path.slice('/项目/'.length) : path;
    if (typeof relative !== 'string' || /[\\\0]/.test(relative)
      || /^[A-Za-z]:/.test(relative) || relative.split('/').some(part => ['', '.', '..'].includes(part)))
      fail(`摘要路径不合法：${path}`);
    if (!/^[0-9a-f]{64}$/.test(hash)) fail(`摘要中的 SHA-256 不合法：${path}`);
    if (seen.has(path)) fail(`规范化路径重复：${path}`);
    seen.add(path);
    return [path, hash];
  }).sort(([left], [right]) => codepointCompare(left, right));
  return sha256Hex(JSON.stringify(ordered));
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function utf8ToBase64(str) {
  const bytes = encoder.encode(str), chunks = [];
  const blockLength = 3 * 4096;
  for (let start = 0; start < bytes.length; start += blockLength) {
    let text = '';
    for (let i = start; i < Math.min(bytes.length, start + blockLength); i += 3) {
      const first = bytes[i], second = bytes[i + 1] ?? 0, third = bytes[i + 2] ?? 0;
      text += alphabet[first >>> 2] + alphabet[((first & 3) << 4) | (second >>> 4)]
        + (i + 1 < bytes.length ? alphabet[((second & 15) << 2) | (third >>> 6)] : '=')
        + (i + 2 < bytes.length ? alphabet[third & 63] : '=');
    }
    chunks.push(text);
  }
  return chunks.join('');
}

const base64Index = new Int16Array(128).fill(-1);
for (let i = 0; i < alphabet.length; i++) base64Index[alphabet.charCodeAt(i)] = i;

export function base64ToUtf8(b64) {
  if (typeof b64 !== 'string' || b64.length % 4) throw new TypeError('Base64 格式不合法');
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(b64.length / 4 * 3 - padding);
  let value = 0, available = 0, offset = 0;
  for (let i = 0; i < b64.length - padding; i++) {
    const digit = base64Index[b64.charCodeAt(i)] ?? -1;
    if (digit < 0) throw new TypeError('Base64 格式不合法');
    value = (value << 6) | digit;
    available += 6;
    if (available >= 8) {
      available -= 8;
      bytes[offset++] = value >>> available;
    }
  }
  if (value & ((1 << available) - 1)) throw new TypeError('Base64 尾部填充不合法');
  return decoder.decode(bytes);
}

const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textTypes = new Set(['tEXt', 'zTXt', 'iTXt']);
const chunkType = (bytes, offset) => String.fromCharCode(
  bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3],
);

export function embedCardInPng(pngBytes, cardObj) {
  if (!isBytes(pngBytes) || !pngMagic.every((value, i) => pngBytes[i] === value))
    throw new TypeError('文件头不是合法 PNG 魔数');
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const preserved = [pngBytes.subarray(0, pngMagic.length)];
  let offset = pngMagic.length;
  while (offset < pngBytes.length) {
    if (pngBytes.length - offset < 12) throw new Error('PNG 区块头截断');
    const length = view.getUint32(offset);
    const type = chunkType(pngBytes, offset + 4);
    const dataStart = offset + 8, end = dataStart + length + 4;
    if (end > pngBytes.length) throw new Error(`PNG ${type} 区块截断`);
    const chunk = pngBytes.subarray(offset, end);
    if (type === 'IEND') {
      if (length !== 0) throw new Error('PNG IEND 区块长度须为零');
      const cardData = encoder.encode(`chara\0${utf8ToBase64(JSON.stringify(cardObj))}`);
      const cardChunk = new Uint8Array(cardData.length + 12);
      const cardView = new DataView(cardChunk.buffer);
      cardView.setUint32(0, cardData.length);
      cardChunk.set(encoder.encode('tEXt'), 4);
      cardChunk.set(cardData, 8);
      cardView.setUint32(cardChunk.length - 4, crc32(cardChunk.subarray(4, -4)));
      preserved.push(cardChunk, pngBytes.subarray(offset));
      const result = new Uint8Array(preserved.reduce((size, piece) => size + piece.length, 0));
      let cursor = 0;
      for (const piece of preserved) {
        result.set(piece, cursor);
        cursor += piece.length;
      }
      return result;
    }
    const data = pngBytes.subarray(dataStart, dataStart + length);
    const keywordEnd = data.subarray(0, 6).indexOf(0);
    const keyword = keywordEnd === 4 || keywordEnd === 5
      ? String.fromCharCode(...data.subarray(0, keywordEnd)).toLowerCase() : '';
    const stale = textTypes.has(type) && (keyword === 'ccv3' || keyword === 'chara');
    if (!stale) preserved.push(chunk);
    offset = end;
  }
  throw new Error('PNG 缺少 IEND 结束区块');
}
