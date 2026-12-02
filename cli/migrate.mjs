import path from 'node:path';
import {migrateWorldbookProfiles} from '../core/migrate.mjs';

export const USAGE = '用法：ygg migrate <世界书目录> [--dry-run] [--multi-only] [--json]\n';

export async function runMigrate(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr, fs, path: pathImpl} = {}) {
  const allowed = new Set(['--dry-run', '--multi-only', '--json', '--help', '-h']);
  const flags = new Set(args.filter(value => value.startsWith('-')));
  const positionals = args.filter(value => !value.startsWith('-'));
  const unknown = [...flags].filter(value => !allowed.has(value));
  const dryRun = flags.has('--dry-run');
  const multiOnly = flags.has('--multi-only');
  const json = flags.has('--json');
  const help = flags.has('--help') || flags.has('-h');

  if (unknown.length || (!help && positionals.length !== 1) || (help && positionals.length > 1)) {
    stderr.write(USAGE);
    return 1;
  }
  if (help) {
    stdout.write(USAGE);
    return 0;
  }

  const root = (pathImpl ?? path).resolve(cwd, positionals[0]);
  try {
    const result = await migrateWorldbookProfiles(root, {write: !dryRun, multiOnly, fs, path: pathImpl});
    if (json) {
      stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const change of result.变更) {
        const prefix = dryRun ? `计划${change.操作}` : `已${change.操作}`;
        stdout.write(`${prefix} ${change.文件}\n`);
      }
      const p = result.项目;
      stdout.write(`摘要（${p.模式}）：共 ${p.总角色组} 角色组（迁移 ${p.迁移角色组}，跳过 ${p.跳过角色组}）；新增组级 ${p.新增组级文件}，改写增量 ${p.改写增量文件}，删除冗余 ${p.删除冗余文件}，去重配置 ${p.去重角色组配置}；已写入 ${p.已写入}，已删除 ${p.已删除}\n`);
    }
    return 0;
  } catch (error) {
    const message = error?.message ?? String(error);
    if (json) {
      stdout.write(`${JSON.stringify({错误: message, 目录: root}, null, 2)}\n`);
    } else {
      stderr.write(`错误 migrate.失败 ${root}：${message}\n`);
    }
    return 1;
  }
}
