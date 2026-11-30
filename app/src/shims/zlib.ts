// 同步 zlib node:zlib 浏览器垫片，基于纯 JS fflate，完整支持 PNG zTXt / iTXt 区块解压与压缩。
import {unzlibSync, zlibSync} from 'fflate';
import {Buffer} from './buffer';

type ZlibInput = Uint8Array | ArrayBufferView | ArrayBuffer | string;

function toUint8Array(input: ZlibInput): Uint8Array {
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

export function inflateSync(input: ZlibInput): InstanceType<typeof Buffer> {
  return Buffer.from(unzlibSync(toUint8Array(input)));
}

export function deflateSync(input: ZlibInput): InstanceType<typeof Buffer> {
  return Buffer.from(zlibSync(toUint8Array(input)));
}

export default {
  inflateSync,
  deflateSync,
};
