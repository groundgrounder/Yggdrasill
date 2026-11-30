// 最小精准 node:util 浏览器垫片（供 core/format.mjs 语义等价复核使用）。
export const TextDecoder = globalThis.TextDecoder;
export const TextEncoder = globalThis.TextEncoder;

function deepEqualInner(a: unknown, b: unknown, seen: Map<object, object>): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    return false;
  }
  if (seen.get(a) === b) return true;
  seen.set(a, b);

  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }
  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (Object.hasOwn(a, i) !== Object.hasOwn(b, i)) return false;
      if (!deepEqualInner(a[i], b[i], seen)) return false;
    }
    return true;
  }
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    if (a.byteLength !== b.byteLength) return false;
    const ua = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const ub = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i < ua.length; i += 1) {
      if (ua[i] !== ub[i]) return false;
    }
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const item of a) {
      if (!b.has(item)) return false;
    }
    return true;
  }
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a.entries()) {
      if (!b.has(k) || !deepEqualInner(v, b.get(k), seen)) return false;
    }
    return true;
  }

  const keysA = Reflect.ownKeys(a);
  const keysB = Reflect.ownKeys(b);
  if (keysA.length !== keysB.length) return false;
  const objA = a as Record<PropertyKey, unknown>;
  const objB = b as Record<PropertyKey, unknown>;
  for (const key of keysA) {
    if (!Object.prototype.propertyIsEnumerable.call(a, key)) continue;
    if (!Object.prototype.propertyIsEnumerable.call(b, key)) return false;
    if (!deepEqualInner(objA[key], objB[key], seen)) return false;
  }
  return true;
}

export function isDeepStrictEqual(a: unknown, b: unknown): boolean {
  return deepEqualInner(a, b, new Map());
}

export default {
  isDeepStrictEqual,
  TextDecoder,
  TextEncoder,
};
