// 同步 SHA-256 node:crypto 浏览器垫片，基于纯 JS @noble/hashes/sha2.js，与 Node crypto 逐字节等价。
import {sha256} from '@noble/hashes/sha2.js';
import {Buffer} from './buffer';

type HashInput = string | Uint8Array | ArrayBufferView;

function toBytes(data: HashInput, encoding?: string): Uint8Array {
  if (typeof data === 'string') {
    return Buffer.from(data, encoding ?? 'utf8');
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

export interface HashInstance {
  update(data: HashInput, inputEncoding?: string): HashInstance;
  digest(): InstanceType<typeof Buffer>;
  digest(encoding: 'hex' | 'base64' | 'base64url' | 'latin1' | 'binary'): string;
  digest(encoding?: string): string | InstanceType<typeof Buffer>;
}

export function createHash(algorithm: string): HashInstance {
  const normalized = String(algorithm).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized !== 'sha256') {
    throw new Error(`浏览器 crypto 垫片仅支持 sha256，收到：${algorithm}`);
  }
  const hasher = sha256.create();
  const instance: HashInstance = {
    update(data: HashInput, inputEncoding?: string): HashInstance {
      hasher.update(toBytes(data, inputEncoding));
      return instance;
    },
    digest(encoding?: string): any {
      const out = Buffer.from(hasher.digest());
      if (!encoding) return out;
      return out.toString(encoding);
    },
  };
  return instance;
}

export function randomBytes(size: number): InstanceType<typeof Buffer> {
  const out = Buffer.alloc(size);
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('当前运行时缺少 Web Crypto getRandomValues');
  }
  const CHUNK = 65536;
  for (let offset = 0; offset < size; offset += CHUNK) {
    cryptoObj.getRandomValues(out.subarray(offset, Math.min(offset + CHUNK, size)));
  }
  return out;
}

export default {
  createHash,
  randomBytes,
};
