import path from 'node:path';
import {migrateProjectToEnglish, migrateWorldbookProfiles} from '../core/migrate.mjs';

export const USAGE = '用法：ygg migrate <世界书目录> [--dry-run] [--multi-only] [--json]\n'
  + '      ygg migrate <项目目录或世界书目录> --to-english [--dry-run] [--iso-dates] [--clean-en-ban-prefix] [--json]\n';

export async function runMigrate(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr, fs, path: pathImpl} = {}) {
  const allowed = new Set([
    '--dry-run', '--multi-only', '--to-english', '--iso-dates', '--clean-en-ban-prefix',
    '--json', '--help', '-h',
  ]);
  const flags = new Set(args.filter(value => value.startsWith('-')));
  const positionals = args.filter(value => !value.startsWith('-'));
  const unknown = [...flags].filter(value => !allowed.has(value));
  const dryRun = flags.has('--dry-run');
  const multiOnly = flags.has('--multi-only');
  const toEnglish = flags.has('--to-english');
  const isoDates = flags.has('--iso-dates');
  const cleanEnglishBanPrefix = flags.has('--clean-en-ban-prefix');
  const json = flags.has('--json');
  const help = flags.has('--help') || flags.has('-h');

  if (
    unknown.length ||
    (!help && positionals.length !== 1) ||
    (help && positionals.length > 1) ||
    (toEnglish && multiOnly) ||
    (!toEnglish && (isoDates || cleanEnglishBanPrefix))
  ) {
    stderr.write(USAGE);
    return 1;
  }
  if (help) {
    stdout.write(USAGE);
    return 0;
  }

  const root = (pathImpl ?? path).resolve(cwd, positionals[0]);
  try {
    if (toEnglish) {
      const result = await migrateProjectToEnglish(root, {
        write: !dryRun,
        isoDates,
        cleanEnglishBanPrefix,
        fs,
        path: pathImpl,
      });
      if (json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        const opLabels = {
          rename: '重命名',
          rewrite: '改写',
          'rename+rewrite': '重命名并改写',
        };
        for (const change of result.changes) {
          const label = opLabels[change.op] ?? change.op;
          const actionLabel = dryRun ? `计划${label}` : `已${label}`;
          stdout.write(change.from === change.to
            ? `${actionLabel} ${change.to}\n`
            : `${actionLabel} ${change.from} -> ${change.to}\n`);
        }
        for (const removedDir of result.removedDirs) {
          stdout.write(`已清理空目录 ${removedDir}\n`);
        }
        const s = result.summary;
        stdout.write(
          `摘要（${result.mode}，to-english）：共变更 ${s.totalChanges} 项`
          + `（重命名 ${s.renamedFiles}，原地改写 ${s.rewrittenFiles}，未变化 ${s.unchangedFiles}，清理空目录 ${s.removedDirs}）；`
          + `世界书 ${s.worldbookFiles}、小说 ${s.novelFiles}、规范 ${s.guidelineFiles}、`
          + `外观 ${s.appearanceFiles}、地图 ${s.mapFiles}、作者资料 ${s.authorFiles}、来源资料 ${s.referenceFiles}\n`,
        );
      }
      return 0;
    }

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
