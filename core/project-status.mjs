import * as defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {StatusError, inspectProjectStatusCore} from './project-status-core.mjs';

export {StatusError};

export async function inspectProjectStatus(target, {fs = defaultFs, path = defaultPath} = {}) {
  return inspectProjectStatusCore(target, {fs, path});
}
