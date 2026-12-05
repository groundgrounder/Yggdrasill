import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {randomBytes} from 'node:crypto';
import {formatWorldbookCore} from './format-core.mjs';

export {recognizeWorldbookFile, detectKind, formatYamlText, formatAsYaml} from './format-core.mjs';

export async function formatWorldbook(root, options = {}) {
  return formatWorldbookCore(root, {
    ...options,
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    randomSuffix: options.randomSuffix ?? (() => `${process.pid}-${randomBytes(8).toString('hex')}`),
  });
}
