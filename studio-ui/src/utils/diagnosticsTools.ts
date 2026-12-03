import type {CheckIssue} from '../bridge/types';

export type DiagnosticsViewMode = 'list' | 'file' | 'rule';

export interface DiagnosticsGroup {
  key: string;
  label: string;
  targetPath: string | null;
  errorCount: number;
  hintCount: number;
  issues: CheckIssue[];
}

function codepointCompare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function resolveIssueTargetPath(issue: CheckIssue): string | null {
  if (issue.项目路径) return issue.项目路径;
  if (issue.文件 && issue.文件 !== '.') {
    return issue.文件.startsWith('世界书/') ? issue.文件 : `世界书/${issue.文件}`;
  }
  return null;
}

/**
 * 将筛选后的诊断按文件或按规则聚合，统计错误/提示计数，错误多的分组优先展示。
 */
export function groupDiagnostics(
  issues: ReadonlyArray<CheckIssue>,
  mode: 'file' | 'rule',
): DiagnosticsGroup[] {
  const map = new Map<string, DiagnosticsGroup>();

  for (const item of issues) {
    const targetPath = resolveIssueTargetPath(item);
    const key = mode === 'file'
      ? (targetPath ?? '工作区全局')
      : (item.规则 || '未命名规则');
    const label = mode === 'file'
      ? (item.文件 && item.文件 !== '.' ? item.文件 : '工作区全局')
      : (item.规则 || '未命名规则');

    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        key,
        label,
        targetPath: mode === 'file' ? targetPath : null,
        errorCount: 0,
        hintCount: 0,
        issues: [],
      };
      map.set(key, bucket);
    }

    if (item.级别 === '错误') bucket.errorCount += 1;
    else bucket.hintCount += 1;
    bucket.issues.push(item);
  }

  return [...map.values()].sort((a, b) => (
    b.errorCount - a.errorCount
    || b.issues.length - a.issues.length
    || codepointCompare(a.key, b.key)
  ));
}

/**
 * 生成面向作者/AI 助手的简洁结构化纯文本诊断清单；超过 maxItems（默认 30）自动截断并标注总数。
 */
export function formatDiagnosticsForAgent(
  issues: ReadonlyArray<CheckIssue>,
  scopeLabel?: string,
  maxItems = 30,
): string {
  const safeMax = Math.max(1, Math.trunc(maxItems));
  const errCount = issues.filter(i => i.级别 === '错误').length;
  const hintCount = issues.length - errCount;
  const scopePart = scopeLabel?.trim() ? `（${scopeLabel.trim()}）` : '';

  if (issues.length === 0) {
    return `Yggdrasill 诊断摘要${scopePart}：0 条问题。`;
  }

  const lines: string[] = [
    `Yggdrasill 诊断摘要${scopePart}：共 ${issues.length} 条（错误 ${errCount} · 提示 ${hintCount}）`,
  ];

  const shown = issues.slice(0, safeMax);
  for (const item of shown) {
    const loc = item.行号 ? `${item.文件}:${item.行号}` : (item.文件 || '.');
    lines.push(`- [${item.级别}][${item.规则}] ${loc} — ${item.说明}`);
  }

  if (issues.length > safeMax) {
    lines.push(`... 其余 ${issues.length - safeMax} 条已省略（总计 ${issues.length} 条）`);
  }

  return lines.join('\n');
}

/**
 * 将多行诊断摘要转为可安全写入交互终端的单行可编辑注释块（无换行/回车，绝不误触发命令执行）。
 */
export function formatDiagnosticPromptForTerminal(text: string): string {
  const compact = text
    .replace(/\r?\n+/g, ' | ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!compact) return '';
  return `# ${compact}`;
}
