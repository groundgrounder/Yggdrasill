// 同步 zlib node:zlib 浏览器垫片，基于纯 JS fflate，完整支持 PNG zTXt / iTXt 区块解压与压缩。
import {Unzlib, zlibSync} from 'fflate';
import {Buffer} from './buffer';

type ZlibInput = Uint8Array | ArrayBufferView | ArrayBuffer | string;

function toUint8Array(input: ZlibInput): Uint8Array {
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

export function inflateSync(input: ZlibInput): InstanceType<typeof Buffer> {
  const data = toUint8Array(input);
  const maxOutput = 32 * 1024 * 1024;
  const inputChunk = 4 * 1024;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const inflater = new Unzlib(chunk => {
    size += chunk.byteLength;
    if (size > maxOutput) throw new RangeError('zlib 解压输出超过 32 MiB');
    chunks.push(chunk);
  });

  // Keep the four-byte zlib trailer in the final push.
  let offset = 0;
  while (offset + inputChunk <= data.byteLength - 4) {
    inflater.push(data.subarray(offset, offset + inputChunk));
    offset += inputChunk;
  }
  inflater.push(data.subarray(offset), true);

  const output = Buffer.alloc(size);
  offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

export function deflateSync(input: ZlibInput): InstanceType<typeof Buffer> {
  return Buffer.from(zlibSync(toUint8Array(input)));
}

export default {
  inflateSync,
  deflateSync,
};
