import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {randomBytes} from 'node:crypto';
import {migrateWorldbookProfilesCore} from './migrate-core.mjs';

export async function migrateWorldbookProfiles(root, options = {}) {
  return migrateWorldbookProfilesCore(root, {
    ...options,
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    randomSuffix: options.randomSuffix ?? (() => `${process.pid}-${randomBytes(8).toString('hex')}`),
  });
}
