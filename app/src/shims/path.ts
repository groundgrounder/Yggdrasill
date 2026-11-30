// 完整 POSIX 语义 node:path 浏览器垫片，供 core/、checker/、view/、adapter/ 零修改复用。
export const sep = '/';
export const delimiter = ':';

function assertPath(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TypeError(`The "path" argument must be of type string. Received ${typeof value}`);
  }
  return value;
}

function normalizeParts(parts: string[], allowAboveRoot: boolean): string[] {
  const res: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (res.length > 0 && res[res.length - 1] !== '..') {
        res.pop();
      } else if (allowAboveRoot) {
        res.push('..');
      }
    } else {
      res.push(part);
    }
  }
  return res;
}

export function isAbsolute(p: string): boolean {
  assertPath(p);
  return p.length > 0 && p.charCodeAt(0) === 47;
}

export function normalize(p: string): string {
  assertPath(p);
  if (p.length === 0) return '.';
  const absolute = p.startsWith('/');
  const trailingSlash = p.endsWith('/');
  const normalized = normalizeParts(p.split('/'), !absolute).join('/');
  if (!normalized && !absolute) return trailingSlash ? './' : '.';
  if (normalized && trailingSlash) return `${absolute ? '/' : ''}${normalized}/`;
  return `${absolute ? '/' : ''}${normalized}`;
}

export function join(...paths: string[]): string {
  if (paths.length === 0) return '.';
  let joined = '';
  for (const seg of paths) {
    assertPath(seg);
    if (seg.length > 0) {
      joined = joined.length === 0 ? seg : `${joined}/${seg}`;
    }
  }
  return joined.length === 0 ? '.' : normalize(joined);
}

export function resolve(...paths: string[]): string {
  let resolvedPath = '';
  let resolvedAbsolute = false;

  for (let i = paths.length - 1; i >= 0 && !resolvedAbsolute; i -= 1) {
    const p = assertPath(paths[i]);
    if (p.length === 0) continue;
    resolvedPath = resolvedPath ? `${p}/${resolvedPath}` : p;
    resolvedAbsolute = p.startsWith('/');
  }

  const normalized = normalizeParts(resolvedPath.split('/'), !resolvedAbsolute).join('/');
  if (resolvedAbsolute) {
    return normalized ? `/${normalized}` : '/';
  }
  return normalized ? `/${normalized}` : '/';
}

export function relative(from: string, to: string): string {
  const fromResolved = resolve(assertPath(from));
  const toResolved = resolve(assertPath(to));
  if (fromResolved === toResolved) return '';

  const fromParts = fromResolved.split('/').filter(Boolean);
  const toParts = toResolved.split('/').filter(Boolean);
  let same = 0;
  const minLen = Math.min(fromParts.length, toParts.length);
  while (same < minLen && fromParts[same] === toParts[same]) {
    same += 1;
  }

  const out: string[] = [];
  for (let i = same; i < fromParts.length; i += 1) out.push('..');
  for (let i = same; i < toParts.length; i += 1) out.push(toParts[i]);
  return out.join('/');
}

export function dirname(p: string): string {
  assertPath(p);
  if (p.length === 0) return '.';
  let end = p.length;
  while (end > 1 && p.charCodeAt(end - 1) === 47) end -= 1;
  const trimmed = p.slice(0, end);
  const slash = trimmed.lastIndexOf('/');
  if (slash === -1) return '.';
  if (slash === 0) return '/';
  let dirEnd = slash;
  while (dirEnd > 1 && trimmed.charCodeAt(dirEnd - 1) === 47) dirEnd -= 1;
  return trimmed.slice(0, dirEnd);
}

export function basename(p: string, suffix?: string): string {
  assertPath(p);
  let end = p.length;
  while (end > 0 && p.charCodeAt(end - 1) === 47) end -= 1;
  if (end === 0) return '';
  const start = p.lastIndexOf('/', end - 1) + 1;
  let base = p.slice(start, end);
  if (suffix && base.endsWith(suffix) && base.length >= suffix.length) {
    base = base.slice(0, base.length - suffix.length);
  }
  return base;
}

export function extname(p: string): string {
  const base = basename(assertPath(p));
  if (!base || base === '.' || base === '..') return '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot);
}

export function parse(p: string): {
  root: string;
  dir: string;
  base: string;
  ext: string;
  name: string;
} {
  assertPath(p);
  const root = p.startsWith('/') ? '/' : '';
  const base = basename(p);
  const ext = extname(base);
  const name = ext ? base.slice(0, -ext.length) : base;
  const dir = p === '/' ? '/' : dirname(p) === '.' && !p.startsWith('.') ? '' : dirname(p);
  return {root, dir, base, ext, name};
}

export interface PosixPathApi {
  sep: string;
  delimiter: string;
  isAbsolute: typeof isAbsolute;
  normalize: typeof normalize;
  join: typeof join;
  resolve: typeof resolve;
  relative: typeof relative;
  dirname: typeof dirname;
  basename: typeof basename;
  extname: typeof extname;
  parse: typeof parse;
  posix: PosixPathApi;
}

const pathApi: PosixPathApi = {
  sep,
  delimiter,
  isAbsolute,
  normalize,
  join,
  resolve,
  relative,
  dirname,
  basename,
  extname,
  parse,
  posix: null as unknown as PosixPathApi,
};
pathApi.posix = pathApi;

export const posix = pathApi;
export default pathApi;
