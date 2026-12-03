import type {FileEntry, ViewEventItem, ViewGroupItem} from '../bridge/types';

// 与 core/catalog.mjs 同源匹配规则（兼容带或不带「世界书/」前缀）
export const WORLDLINE_FILE_PATTERN = /^(?:世界书\/)?历史\/世界线\/([^/]+)\.yaml$/u;

function codepointCompare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * 从工作区文件列表中提取全部世界线 ID，去重并按码点序排序。
 */
export function extractWorldlineIds(
  files: ReadonlyArray<Pick<FileEntry, 'path'>>,
): string[] {
  const seen = new Set<string>();
  for (const entry of files) {
    if (!entry?.path) continue;
    const normalized = entry.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const match = WORLDLINE_FILE_PATTERN.exec(normalized);
    if (match && match[1]) {
      seen.add(match[1]);
    }
  }
  return [...seen].sort(codepointCompare);
}

/**
 * 按关键字（支持多词空白分词）过滤事件列表：匹配事件标题、事件ID与标签。
 */
export function filterEventsByQuery(
  events: ReadonlyArray<ViewEventItem>,
  query: string,
): ViewEventItem[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...events];
  return events.filter(ev => {
    const haystack = [
      ev.事件标题 ?? '',
      ev.事件ID ?? '',
      ...(ev.标签 ?? []),
    ].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token));
  });
}

/**
 * 按关键字（支持多词空白分词）过滤角色组列表：匹配显示名、角色组ID、别名与分类。
 */
export function filterGroupsByQuery(
  groups: ReadonlyArray<ViewGroupItem>,
  query: string,
): ViewGroupItem[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...groups];
  return groups.filter(group => {
    const haystack = [
      group.显示名 ?? '',
      group.角色组ID ?? '',
      ...(group.别名 ?? []),
      group.分类 ?? '',
    ].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token));
  });
}
