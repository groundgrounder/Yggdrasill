import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {randomBytes} from 'node:crypto';
import {migrateProjectToEnglish as migrateProjectToEnglishCore, migrateWorldbookProfilesCore} from './migrate-core.mjs';

const defaultRandomSuffix = () => `${process.pid}-${randomBytes(8).toString('hex')}`;

export async function migrateWorldbookProfiles(root, options = {}) {
  return migrateWorldbookProfilesCore(root, {
    ...options,
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    randomSuffix: options.randomSuffix ?? defaultRandomSuffix,
  });
}

export async function migrateProjectToEnglish(root, options = {}) {
  return migrateProjectToEnglishCore(root, {
    ...options,
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    randomSuffix: options.randomSuffix ?? defaultRandomSuffix,
  });
}
