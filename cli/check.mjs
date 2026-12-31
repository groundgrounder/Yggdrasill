import * as defaultFs from 'node:fs/promises';
import path from 'node:path';
import {checkWorldbook} from '../checker/index.mjs';
import {appendAuthoringHints} from '../core/authoring-hints.mjs';
import {resolveDefaultWorldbookDir} from './paths.mjs';

export const CHECK_USAGE = '用法：ygg check [世界书目录] [--json] [--static-only]\n';

export const USAGE = CHECK_USAGE
  + '      ygg format <世界书目录> [--check] [--write] [--json]\n'
  + '      ygg migrate <世界书目录或项目目录> [--to-english [--iso-dates] [--clean-en-ban-prefix]] [--dry-run] [--multi-only] [--json]\n'
  + '      ygg trace <世界书目录> <对象键> [--json]\n'
  + '      ygg if <世界书目录> [--worldline <世界线ID>] [--plan <方案ID>] [--exclude <事件ID>]... [--branch <事件ID>:<分支ID>]... [--disable-group <角色组ID>]... [--json]\n'
  + '      ygg preview <世界书目录> <角色组ID> [--worldline <世界线ID>] [--time <纪年>] [--plan <方案ID>] [--state <本局JSON>] [--show-state] [--json]\n'
  + '      ygg context <世界书目录> [--worldline <世界线ID>] [--time <纪年>] [--plan <方案ID>] [--state <本局JSON>] [--location <地标ID>] [--scene <场景文本>] [--present <角色组ID>]... [--message <文本>]... [--no-auto-init] [--raw] [--json]\n'
  + '      ygg tree <世界书目录> [--out <文件路径>] [--stats-only] [--json]\n'
  + '      ygg status [项目目录或世界书目录] [--json]\n'
  + '      ygg init <项目目录> [--era-prefix <前缀>] [--year-digits <整数>] [--months <整数>] [--days-per-month <整数>] [--legacy-zh] [--force] [--json]\n'
  + '      ygg pack [项目目录] [--face <卡面文件>] [--prepare-only] [--compatible <64位指纹>]...\n'
  + '      ygg unpack <角色卡文件> -o <输出目录> [--force] [--json]\n'
  + '      ygg play <子动作> [--help]\n'
  + '      ygg novel <子动作> [--help]\n'
  + '      ygg norms <子动作> [--help]\n'
  + '      ygg map <子动作> [--help]\n'
  + '      ygg mcp [--project <项目目录>] [--skills-dir <技能目录>] [--read-only] [--help]\n'
  + '      ygg [--help | -h] [--version | -v]\n';

export async function runCheck(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr,
  fs, path: pathImpl} = {}) {
  const allowed = new Set(['--json', '--static-only', '--help', '-h']);
  const help = args.includes('--help') || args.includes('-h');
  const json = args.includes('--json');
  const positionals = args.filter(value => !allowed.has(value));
  if (positionals[0] !== 'check' || positionals.length > 2 || args.some(value => value.startsWith('-') && !allowed.has(value))) {
    stderr.write(USAGE);
    return 1;
  }
  if (help) {
    stdout.write(CHECK_USAGE);
    return 0;
  }
  const activeFs = fs ?? defaultFs;
  const activePath = pathImpl ?? path;
  let root = activePath.resolve(cwd, positionals[1] ?? 'worldbook');
  try {
    if (positionals[1] === undefined) {
      root = await resolveDefaultWorldbookDir(cwd, {fs: activeFs, path: activePath});
    }
    const result = await checkWorldbook(root, {sampling: !args.includes('--static-only'), fs, path: pathImpl});
    await appendAuthoringHints(result, root, {fs: activeFs, path: activePath});
    if (json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else {
      for (const item of [...result.errors, ...result.hints]) stdout.write(`${item.级别} ${item.规则} ${item.文件}：${item.说明}\n`);
      stdout.write(`摘要：${result.summary.错误} 错误，${result.summary.提示} 提示；${result.summary.角色组} 角色组，${result.summary.档案} 档案，${result.summary.条目} 条目，${result.summary.事件 ?? 0} 事件\n`);
    }
    return result.errors.length ? 1 : 0;
  } catch (error) {
    const name = error?.name ?? 'Error', message = error?.message ?? String(error);
    const detail = `检查未能完成（检查器外层）：${name}: ${message}`;
    const result = {errors: [{规则: '检查.规则失败', 级别: '错误', 文件: root, 说明: detail}], hints: [],
      summary: {错误: 1, 提示: 0, 文件: 0, 角色组: 0, 档案: 0, 条目: 0, 事件: 0}};
    if (json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else {
      stderr.write(`错误 检查.规则失败 ${root}：${detail}\n`);
      stderr.write(`摘要：1 错误，0 提示；0 角色组，0 档案，0 条目，0 事件\n`);
    }
    return 1;
  }
}
