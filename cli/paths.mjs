import {realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function isInsidePath(parent, child, pathApi) {
  const relative = pathApi.relative(parent, child);
  return !pathApi.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${pathApi.sep}`);
}

export async function realTarget(file, {fs, path: pathApi}) {
  try { await fs.lstat(file); }
  catch (error) {
    const parent = pathApi.dirname(file);
    if (error.code !== 'ENOENT' || parent === file) throw error;
    return pathApi.join(await realTarget(parent, {fs, path: pathApi}), pathApi.basename(file));
  }
  // 对存在的符号链接，realpath 失败时须拒绝该目标。
  return fs.realpath(file);
}

export function isDirectEntry(argv1, moduleUrl) {
  if (!argv1) return false;
  const entry = fileURLToPath(moduleUrl);
  let candidate = path.resolve(argv1), actual = entry;
  try {
    candidate = realpathSync(candidate);
    actual = realpathSync(actual);
  } catch {
    candidate = path.resolve(argv1);
    actual = entry;
  }
  return path.relative(actual, candidate) === '';
}
