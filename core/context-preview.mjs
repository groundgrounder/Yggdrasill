import * as defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMap} from './utils.mjs';
import {ContextError, previewContextCore, TEMPLATE_NAMES} from './context-preview-core.mjs';

export {ContextError};

/**
 * 只读推演一局的路由上下文与预算占用：封卷或读入本局、按需写场景后复用现行路由。
 * 世界书、作者资料、yggdrasill.yaml 与 --state 文件一律走传入的 {fs, path}；
 * 仓库固定模板优先取 options.templates，未传时用真实 node:fs/promises 定位本仓库 templates/。
 */
export async function previewContext(root, options = {}) {
  const templates = isMap(options.templates) ? options.templates : await loadTemplates();
  return previewContextCore(root, {
    ...options,
    fs: options.fs ?? defaultFs,
    path: options.path ?? defaultPath,
    cwd: options.cwd ?? process.cwd(),
    templates,
  });
}

async function loadTemplates() {
  const root = defaultPath.resolve(defaultPath.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
  return Object.fromEntries(await Promise.all(TEMPLATE_NAMES.map(async name =>
    [name, await defaultFs.readFile(defaultPath.join(root, `${name}.txt`), 'utf8')])));
}
