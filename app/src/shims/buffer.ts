// 最小精准浏览器 node:buffer 垫片，支持 utf8 / base64 / latin1 / ascii / hex 与 PNG 解析所需全部 Buffer 方法。
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  let i = 0;
  while (i + 2 < len) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64_ALPHABET[(n >>> 18) & 63] +
      BASE64_ALPHABET[(n >>> 12) & 63] +
      BASE64_ALPHABET[(n >>> 6) & 63] +
      BASE64_ALPHABET[n & 63];
    i += 3;
  }
  const rem = len - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += BASE64_ALPHABET[(n >>> 18) & 63] + BASE64_ALPHABET[(n >>> 12) & 63] + '==';
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      BASE64_ALPHABET[(n >>> 18) & 63] +
      BASE64_ALPHABET[(n >>> 12) & 63] +
      BASE64_ALPHABET[(n >>> 6) & 63] +
      '=';
  }
  return out;
}

function decodeBase64(input: string): Uint8Array {
  let clean = input.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (clean.length === 0) return new Uint8Array(0);
  while (clean.length % 4 !== 0) clean += '=';

  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;

  const outLen = (clean.length / 4) * 3 - pad;
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : 255;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : 255;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : 255;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : 255;
    if (v0 === 255 || v1 === 255 || v2 === 255 || v3 === 255) {
      throw new TypeError('Invalid base64 character');
    }
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < outLen) out[outIdx++] = (n >>> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (n >>> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = n & 0xff;
  }
  return out;
}

function encodeString(str: string, encoding = 'utf8'): Uint8Array {
  const enc = encoding.toLowerCase();
  if (enc === 'utf8' || enc === 'utf-8') {
    return utf8Encoder.encode(str);
  }
  if (enc === 'latin1' || enc === 'binary') {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i += 1) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }
  if (enc === 'ascii') {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i += 1) out[i] = str.charCodeAt(i) & 0x7f;
    return out;
  }
  if (enc === 'base64' || enc === 'base64url') {
    return decodeBase64(str);
  }
  if (enc === 'hex') {
    const len = Math.floor(str.length / 2);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      const byte = parseInt(str.slice(i * 2, i * 2 + 2), 16);
      if (Number.isNaN(byte)) break;
      out[i] = byte;
    }
    return out;
  }
  throw new TypeError(`Unsupported encoding: ${encoding}`);
}

function decodeBytes(bytes: Uint8Array, encoding = 'utf8'): string {
  const enc = encoding.toLowerCase();
  if (enc === 'utf8' || enc === 'utf-8') {
    return utf8Decoder.decode(bytes);
  }
  if (enc === 'latin1' || enc === 'binary') {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return out;
  }
  if (enc === 'ascii') {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const sub = bytes.subarray(i, i + CHUNK);
      let part = '';
      for (let j = 0; j < sub.length; j += 1) part += String.fromCharCode(sub[j] & 0x7f);
      out += part;
    }
    return out;
  }
  if (enc === 'hex') {
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) {
      out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
  }
  if (enc === 'base64') {
    return encodeBase64(bytes);
  }
  if (enc === 'base64url') {
    return encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  throw new TypeError(`Unsupported encoding: ${encoding}`);
}

export class ShimBuffer extends Uint8Array {
  readonly _isBuffer = true;

  static isBuffer(obj: unknown): obj is ShimBuffer {
    if (obj instanceof ShimBuffer) return true;
    if (obj && typeof obj === 'object' && (obj as {_isBuffer?: boolean})._isBuffer === true) {
      return true;
    }
    const nativeBuf = (globalThis as {Buffer?: {isBuffer?: (x: unknown) => boolean}}).Buffer;
    if (nativeBuf && nativeBuf !== (ShimBuffer as unknown) && typeof nativeBuf.isBuffer === 'function') {
      return nativeBuf.isBuffer(obj);
    }
    return false;
  }

  static alloc(size: number, fill?: string | number | Uint8Array, encoding?: string): ShimBuffer {
    const buf = new ShimBuffer(size);
    if (fill === undefined) return buf;
    if (typeof fill === 'number') {
      buf.fill(fill & 0xff);
      return buf;
    }
    const pattern = typeof fill === 'string' ? encodeString(fill, encoding) : fill;
    if (pattern.length === 0) return buf;
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = pattern[i % pattern.length];
    }
    return buf;
  }

  static allocUnsafe(size: number): ShimBuffer {
    return new ShimBuffer(size);
  }

  static override from(
    value: any,
    encodingOrOffset?: any,
    length?: any,
  ): ShimBuffer {
    if (typeof value === 'string') {
      const bytes = encodeString(value, typeof encodingOrOffset === 'string' ? encodingOrOffset : 'utf8');
      return new ShimBuffer(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
    }
    if (value instanceof ArrayBuffer) {
      const offset = typeof encodingOrOffset === 'number' ? encodingOrOffset : 0;
      const len = typeof length === 'number' ? length : value.byteLength - offset;
      return new ShimBuffer(value, offset, len);
    }
    if (ArrayBuffer.isView(value)) {
      const copy = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      const out = new ShimBuffer(copy.byteLength);
      out.set(copy);
      return out;
    }
    if (value && typeof value === 'object' && typeof value.length === 'number') {
      const mapfn = typeof encodingOrOffset === 'function' ? encodingOrOffset : null;
      const out = new ShimBuffer(value.length);
      for (let i = 0; i < value.length; i += 1) {
        out[i] = Number(mapfn ? mapfn.call(length, value[i], i) : value[i]) & 0xff;
      }
      return out;
    }
    if (value && typeof value[Symbol.iterator] === 'function') {
      const arr = Array.from(value as Iterable<number>);
      const mapfn = typeof encodingOrOffset === 'function' ? encodingOrOffset : null;
      const out = new ShimBuffer(arr.length);
      for (let i = 0; i < arr.length; i += 1) {
        out[i] = Number(mapfn ? mapfn.call(length, arr[i], i) : arr[i]) & 0xff;
      }
      return out;
    }
    throw new TypeError('Buffer.from received unsupported value');
  }

  static concat(list: ReadonlyArray<Uint8Array>, totalLength?: number): ShimBuffer {
    const computed = totalLength ?? list.reduce((acc, item) => acc + item.byteLength, 0);
    const out = new ShimBuffer(computed);
    let offset = 0;
    for (const item of list) {
      if (offset >= computed) break;
      const slice = item.byteLength + offset > computed ? item.subarray(0, computed - offset) : item;
      out.set(slice, offset);
      offset += slice.byteLength;
    }
    return out;
  }

  static byteLength(value: string | ArrayBuffer | ArrayBufferView, encoding = 'utf8'): number {
    if (typeof value === 'string') {
      return encodeString(value, encoding).byteLength;
    }
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (ArrayBuffer.isView(value)) return value.byteLength;
    return 0;
  }

  override subarray(begin?: number, end?: number): ShimBuffer {
    const view = super.subarray(begin, end);
    return new ShimBuffer(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
  }

  override slice(start?: number, end?: number): ShimBuffer {
    const view = super.subarray(start, end);
    return new ShimBuffer(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
  }

  override toString(encoding = 'utf8', start = 0, end = this.length): string {
    const view = start === 0 && end === this.length ? this : super.subarray(start, end);
    return decodeBytes(view, encoding);
  }

  equals(other: Uint8Array): boolean {
    if (!other || this.byteLength !== other.byteLength) return false;
    for (let i = 0; i < this.byteLength; i += 1) {
      if (this[i] !== other[i]) return false;
    }
    return true;
  }

  readUInt32BE(offset = 0): number {
    if (offset < 0 || offset + 4 > this.byteLength) {
      throw new RangeError(`Index out of range: ${offset}`);
    }
    return (
      (((this[offset] << 24) >>> 0) +
        (this[offset + 1] << 16) +
        (this[offset + 2] << 8) +
        this[offset + 3]) >>>
      0
    );
  }

  writeUInt32BE(value: number, offset = 0): number {
    if (offset < 0 || offset + 4 > this.byteLength) {
      throw new RangeError(`Index out of range: ${offset}`);
    }
    this[offset] = (value >>> 24) & 0xff;
    this[offset + 1] = (value >>> 16) & 0xff;
    this[offset + 2] = (value >>> 8) & 0xff;
    this[offset + 3] = value & 0xff;
    return offset + 4;
  }

  override indexOf(value: any, byteOffset = 0, encoding = 'utf8'): number {
    let start = byteOffset < 0 ? Math.max(0, this.length + byteOffset) : byteOffset;
    if (start >= this.length) return -1;
    if (typeof value === 'number') {
      const target = value & 0xff;
      for (let i = start; i < this.length; i += 1) {
        if (this[i] === target) return i;
      }
      return -1;
    }
    const needle = typeof value === 'string' ? encodeString(value, encoding) : value;
    if (needle.length === 0) return start;
    if (needle.length > this.length - start) return -1;
    outer: for (let i = start; i <= this.length - needle.length; i += 1) {
      for (let j = 0; j < needle.length; j += 1) {
        if (this[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  }
}

export const Buffer = ShimBuffer;

export function installGlobalBuffer(): void {
  if (typeof (globalThis as {Buffer?: unknown}).Buffer === 'undefined') {
    (globalThis as {Buffer?: unknown}).Buffer = ShimBuffer;
  }
}

installGlobalBuffer();

export default {
  Buffer: ShimBuffer,
};
