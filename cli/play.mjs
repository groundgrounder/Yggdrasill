import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {runAction} from './play/actions.mjs';
import {json} from './play/storage.mjs';

const actions = {
  inspect: {values: ['lorebook', 'out'], flags: ['force'],
    usage: '<来源目录或卡片文件> [--lorebook <世界书文件>] [--out <输出目录>] [--force]'},
  'sandbox-init': {required: ['spec'], values: ['prefs'], flags: ['force'],
    usage: '<saveId> --spec <spec.json> [--prefs <json或文件>] [--force]'},
  'card-init': {required: ['source'], values: ['plan', 'worldline', 'time', 'roleplay', 'player-spec', 'prefs'], flags: ['living', 'force'],
    usage: '<saveId> --source <目录或成品卡> [--plan <ID>] [--worldline <ID>] [--time <纪年>] [--roleplay <角色组ID>] [--player-spec <json>] [--prefs <json或文件>] [--living] [--force]'},
  context: {values: ['input', 'input-file'], flags: ['json'], usage: '<saveId> [--input <文本> | --input-file <文件>] [--json]'},
  stage: {values: ['narration-file', 'input', 'input-file'], flags: ['force', 'clear'],
    usage: '<saveId> (--narration-file <文件> [--input <文本> | --input-file <文件>] [--force] | --clear)'},
  'keep-prompt': {values: ['narration-file', 'input-file', 'hint-file', 'out'], flags: ['pending'],
    usage: '<saveId> (--narration-file <文件> [--input-file <文件>] | --pending) [--hint-file <文件>] [--out <文件>]'},
  commit: {required: ['keep-file'], values: ['narration-file', 'input-file'], flags: ['allow-partial', 'pending'],
    usage: '<saveId> (--narration-file <文件> [--input-file <文件>] | --pending) --keep-file <文件> [--allow-partial]'},
  status: {usage: '<saveId>'},
  cast: {values: ['role'], flags: ['present', 'json'], usage: '<saveId> [--role <角色ID或显示名>] [--present] [--json]'},
  config: {
    values: [
      'text-norms', 'text-norms-custom',
      'options', 'options-mode',
      'style-mode', 'style', 'style-preset', 'pov', 'length',
      'narrator', 'narrator-preset', 'narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice',
      'living', 'prefs',
    ],
    flags: ['clear-text-norms', 'clear-style', 'clear-narrator'],
    usage: '<saveId> [--text-norms <inherit|off|builtin|预设名>] [--text-norms-custom <文本>] [--clear-text-norms] [--options on|off] [--options-mode text|native] [--style-mode inherit|off|custom] [--style <文本>] [--style-preset <预设>] [--pov <人称>] [--length <篇幅>] [--clear-style] [--narrator on|off] [--narrator-preset <预设>] [--narrator-name <称呼>] [--narrator-role <身份>] [--narrator-traits <性格立场>] [--narrator-voice <口吻>] [--clear-narrator] [--living on|off] [--prefs <json或文件>]',
  },
  undo: {values: ['to'], flags: ['keep-growth'], usage: '<saveId> [--to <轮次号>] [--keep-growth]'},
  check: {usage: '<saveId>'},
  list: {usage: ''},
  export: {required: ['out'], values: ['plan-id'], flags: ['adopt-player', 'promote-events', 'pack', 'force'],
    usage: '<saveId> --out <目录> [--plan-id <ID>] [--adopt-player] [--promote-events] [--pack] [--force]'},
};

const usage = (action, definition) => `ygg play ${action}${definition.usage ? ` ${definition.usage}` : ''} [--saves-dir <目录>]`;
const allUsage = Object.entries(actions).map(([action, definition]) => usage(action, definition)).join('\n');
const saveIdPattern = /^(?!\.{1,2}$)(?!.*\.$)[\p{L}\p{N}._-]+$/u;

function parseArgs(action, args) {
  const definition = actions[action];
  const values = new Set(['saves-dir', ...(definition.required ?? []), ...(definition.values ?? [])]);
  const booleans = new Set(definition.flags ?? []);
  const flags = Object.create(null);
  const positionals = [];
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const key = token.slice(2);
    if (!token.startsWith('--') || (!values.has(key) && !booleans.has(key)) || Object.hasOwn(flags, key))
      throw new Error(`未知或重复的参数：${token}`);
    if (booleans.has(key)) flags[key] = true;
    else {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw new Error(`参数缺少值：${token}`);
      flags[key] = value;
    }
  }
  const [saveId] = positionals;
  if (action === 'inspect') {
    if (positionals.length !== 1 || !saveId) throw new Error('请提供 1 个来源目录或卡片文件路径');
    if (flags.force && !flags.out) throw new Error('--force 须与 --out 同时使用');
  } else if (positionals.length !== (action === 'list' ? 0 : 1) || (saveId && (!saveIdPattern.test(saveId) || saveId.startsWith('.')
    || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(saveId)))) {
    throw new Error('存档 ID 须为单段名称，可用汉字、字母、数字、点、下划线与连字符');
  }
  for (const key of definition.required ?? []) if (!flags[key]) throw new Error(`缺少 --${key}`);
  if (flags.input && flags['input-file']) throw new Error('--input 与 --input-file 只能选择一项');
  if (flags.roleplay && flags['player-spec']) throw new Error('--roleplay 与 --player-spec 只能选择一项');
  if (action === 'stage') {
    if (flags.clear) {
      if (flags['narration-file'] || flags.input || flags['input-file'] || flags.force) {
        throw new Error('--clear 不能与 --narration-file、--input、--input-file 或 --force 同时使用');
      }
    } else if (!flags['narration-file']) {
      throw new Error('缺少 --narration-file 或 --clear');
    }
  }
  if (action === 'keep-prompt' || action === 'commit') {
    if (flags.pending) {
      if (flags['narration-file'] || flags['input-file']) {
        throw new Error('--pending 不能与 --narration-file 或 --input-file 同时使用');
      }
    } else if (!flags['narration-file']) {
      throw new Error('缺少 --narration-file 或 --pending');
    }
  }
  return {saveId, flags};
}

export async function runPlay(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr,
  fs = defaultFs, path = defaultPath, env = process.env} = {}) {
  const [action, ...rest] = args;
  if (!action || action === '--help' || action === '-h') {
    stdout.write(`用法：\n${allUsage}\n`);
    return 0;
  }
  if (!Object.hasOwn(actions, action)) {
    stderr.write(json({ok: false, stage: 'usage', errors: [`未知扮演命令：${action}`]}));
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    stdout.write(`用法：${usage(action, actions[action])}\n`);
    return 0;
  }
  let parsed;
  try { parsed = parseArgs(action, rest); }
  catch (error) {
    stderr.write(json({ok: false, stage: 'usage', errors: [error.message], usage: usage(action, actions[action])}));
    return 2;
  }
  try { return await runAction(action, parsed.saveId, parsed.flags, {cwd, stdout, stderr, fs, path, env}); }
  catch (error) {
    stderr.write(json(error.result ?? {ok: false, stage: 'storage', errors: [error.message]}));
    return 2;
  }
}
