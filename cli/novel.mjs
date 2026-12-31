import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {
  runBranchAction,
  runCheckAction,
  runContextAction,
  runInitAction,
  runListAction,
  runNewAction,
  runSyncApplyAction,
  runSyncPromptAction,
} from './novel/actions.mjs';
import {runNovelAdaptAction, runNovelPlayAction} from './novel/bridge.mjs';
import {runNovelConfigAction} from './novel/config.mjs';
import {runExportAction} from './novel/epub.mjs';
import {json, lstatOrNull} from './novel/fs.mjs';

const ACTIONS = {
  init: {
    values: ['title', 'author', 'style'],
    flags: ['force', 'json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] [--title <书名>] [--author <作者>] [--style <文风>] [--force] [--json]',
  },
  list: {
    values: ['branch'],
    flags: ['json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] [--branch <支线ID>] [--json]',
  },
  new: {
    required: ['title'],
    values: ['title', 'volume', 'branch', 'chapter-dir', 'time', 'location', 'pov', 'present'],
    flags: ['json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] --title <标题> [--volume <卷目录>] [--branch <支线ID>] [--chapter-dir <章目录>] [--time <纪年>] [--location <地标ID>] [--pov <角色组ID>] [--present <ID,ID>] [--json]',
  },
  branch: {
    required: ['title'],
    values: ['title', 'worldline', 'time', 'premise'],
    multi: ['choice'],
    flags: ['json'],
    minPos: 1,
    maxPos: 2,
    usage: '[项目目录] <支线ID> --title <支线名> [--worldline <ID>] [--time <纪年>] [--premise <前提>] [--choice <事件ID>:<分支ID或未发生>]... [--json]',
  },
  context: {
    flags: ['json'],
    minPos: 1,
    maxPos: 2,
    usage: '[项目目录] <章节相对路径> [--json]',
  },
  check: {
    flags: ['deep-prompt', 'json'],
    minPos: 0,
    maxPos: 2,
    usage: '[项目目录] [章节相对路径] [--deep-prompt] [--json]',
  },
  'sync-prompt': {
    values: ['out'],
    flags: ['json'],
    minPos: 1,
    maxPos: 2,
    usage: '[项目目录] <章节相对路径> [--out <文件>] [--json]',
  },
  'sync-apply': {
    required: ['proposal'],
    values: ['proposal'],
    flags: ['dry-run', 'json'],
    minPos: 1,
    maxPos: 2,
    usage: '[项目目录] <章节相对路径> --proposal <提案JSON文件> [--dry-run] [--json]',
  },
  play: {
    required: ['save'],
    values: ['save', 'saves-dir'],
    flags: ['living', 'force', 'json'],
    minPos: 1,
    maxPos: 2,
    usage: '[项目目录] <章节相对路径> --save <saveId> [--saves-dir <目录>] [--living] [--force] [--json]',
  },
  adapt: {
    required: ['save'],
    values: ['save', 'saves-dir', 'from', 'to', 'out-chapter'],
    flags: ['prompt-only', 'json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] --save <saveId> [--saves-dir <目录>] [--from <起始轮次>] [--to <结束轮次>] [--out-chapter <章节相对路径>] [--prompt-only] [--json]',
  },
  export: {
    required: ['format', 'out'],
    values: ['format', 'out', 'scope'],
    flags: ['json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] --format <md|txt|epub> --out <输出文件> [--scope <main|all|branch:<ID>|chapter:<路径>>] [--json]',
  },
  config: {
    values: ['branch', 'text-norms', 'style-preset', 'style'],
    flags: ['clear-style', 'json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] [--branch <支线ID>] [--text-norms <跟随作品默认|关闭|内置默认|预设名>] [--style-preset <跟随作品默认|不限定|预设名>] [--style <补充说明>] [--clear-style] [--json]',
  },
};

const actionUsage = (name, def) => `ygg novel ${name} ${def.usage}`;
export const NOVEL_USAGE = `用法：\n${Object.entries(ACTIONS).map(([name, def]) => actionUsage(name, def)).join('\n')}\n`;

function parseArgs(action, args) {
  const def = ACTIONS[action];
  const valueKeys = new Set([...(def.required ?? []), ...(def.values ?? [])]);
  const multiKeys = new Set(def.multi ?? []);
  const boolKeys = new Set(def.flags ?? []);
  const flags = Object.create(null);
  const positionals = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数：${token}`);
    const key = token.slice(2);
    if (boolKeys.has(key)) {
      if (Object.hasOwn(flags, key)) throw new Error(`重复的参数：${token}`);
      flags[key] = true;
    } else if (multiKeys.has(key)) {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`参数缺少值：${token}`);
      if (!flags[key]) flags[key] = [];
      flags[key].push(value);
    } else if (valueKeys.has(key)) {
      if (Object.hasOwn(flags, key)) throw new Error(`重复的参数：${token}`);
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`参数缺少值：${token}`);
      flags[key] = value;
    } else {
      throw new Error(`未知参数：${token}`);
    }
  }

  for (const key of def.required ?? []) {
    if (!flags[key]) throw new Error(`缺少必填参数：--${key}`);
  }
  if (positionals.length < def.minPos || positionals.length > def.maxPos) {
    throw new Error(`位置参数数量不合法（需要 ${def.minPos}–${def.maxPos} 个，实际 ${positionals.length} 个）`);
  }
  return {positionals, flags};
}

async function resolveProjectAndTarget(action, positionals, {cwd, fs, path}) {
  if (['init', 'list', 'new', 'adapt', 'export', 'config'].includes(action)) {
    return {projectDir: positionals[0] ? path.resolve(cwd, positionals[0]) : cwd, target: null};
  }
  if (['branch', 'context', 'sync-prompt', 'sync-apply', 'play'].includes(action)) {
    if (positionals.length === 1) return {projectDir: cwd, target: positionals[0]};
    return {projectDir: path.resolve(cwd, positionals[0]), target: positionals[1]};
  }
  // check [项目目录] [章节相对路径]
  if (positionals.length === 0) return {projectDir: cwd, target: null};
  if (positionals.length === 2) return {projectDir: path.resolve(cwd, positionals[0]), target: positionals[1]};
  const only = positionals[0];
  const candidateDir = path.resolve(cwd, only);
  const dirStat = await lstatOrNull(fs, candidateDir);
  if (dirStat?.isDirectory()) {
    const hasNovel = await lstatOrNull(fs, path.join(candidateDir, 'novel')) || await lstatOrNull(fs, path.join(candidateDir, '小说'));
    const hasWorld = await lstatOrNull(fs, path.join(candidateDir, 'worldbook')) || await lstatOrNull(fs, path.join(candidateDir, '世界书'));
    if (hasNovel || hasWorld) return {projectDir: candidateDir, target: null};
  }
  return {projectDir: cwd, target: only};
}

export async function runNovel(args, {
  cwd = process.cwd(),
  stdout = process.stdout,
  stderr = process.stderr,
  fs = defaultFs,
  path = defaultPath,
  env = process.env,
} = {}) {
  const [action, ...rest] = args;
  if (!action || action === '--help' || action === '-h') {
    stdout.write(NOVEL_USAGE);
    return 0;
  }
  if (!Object.hasOwn(ACTIONS, action)) {
    stderr.write(`未知写作子命令：${action}\n${NOVEL_USAGE}`);
    return 1;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    stdout.write(`用法：${actionUsage(action, ACTIONS[action])}\n`);
    return 0;
  }

  let parsed;
  try {
    parsed = parseArgs(action, rest);
  } catch (err) {
    if (rest.includes('--json')) {
      stderr.write(json({ok: false, stage: 'usage', errors: [err.message], usage: actionUsage(action, ACTIONS[action])}));
    } else {
      stderr.write(`${err.message}\n用法：${actionUsage(action, ACTIONS[action])}\n`);
    }
    return 1;
  }

  try {
    const {projectDir, target} = await resolveProjectAndTarget(action, parsed.positionals, {cwd, fs, path});
    const ctx = {projectDir, chapterPath: target, branchId: target, flags: parsed.flags, cwd, env, stdout, stderr, fs, path};
    switch (action) {
      case 'init': return await runInitAction(ctx);
      case 'list': return await runListAction(ctx);
      case 'new': return await runNewAction(ctx);
      case 'branch': return await runBranchAction(ctx);
      case 'context': return await runContextAction(ctx);
      case 'check': return await runCheckAction(ctx);
      case 'sync-prompt': return await runSyncPromptAction(ctx);
      case 'sync-apply': return await runSyncApplyAction(ctx);
      case 'play': return await runNovelPlayAction(ctx);
      case 'adapt': return await runNovelAdaptAction(ctx);
      case 'export': return await runExportAction(ctx);
      case 'config': return await runNovelConfigAction(ctx);
      default: return 1;
    }
  } catch (err) {
    if (parsed.flags.json) {
      stderr.write(json(err.result ?? {ok: false, stage: 'novel', errors: [err.message]}));
    } else {
      stderr.write(`错误：${err.message}\n`);
    }
    return 1;
  }
}
