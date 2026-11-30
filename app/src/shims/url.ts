// 最小 node:url 浏览器垫片。
export function fileURLToPath(url: string | URL): string {
  const raw = typeof url === 'string' ? url : url.href;
  if (!raw.startsWith('file://')) {
    throw new TypeError(`fileURLToPath 仅支持 file:// URL，收到：${raw}`);
  }
  const parsed = new URL(raw);
  return decodeURIComponent(parsed.pathname);
}

export function pathToFileURL(filepath: string): URL {
  const normalized = filepath.startsWith('/') ? filepath : `/${filepath}`;
  return new URL(`file://${encodeURI(normalized)}`);
}

export default {
  fileURLToPath,
  pathToFileURL,
};
