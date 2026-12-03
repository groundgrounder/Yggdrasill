import * as defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {checkWorldbookCore} from './core.mjs';

export {issue, checkSampling, samplingYears} from './core.mjs';

export async function checkWorldbook(root, options = {}) {
  return checkWorldbookCore(root, {
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    sampling: options.sampling,
  });
}
