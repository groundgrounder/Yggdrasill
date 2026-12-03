import type {FileEntry, ViewSnapshot} from '../bridge/types';
import {BUILTIN_VIEWS, type BuiltinViewId} from '../types/studio.ts';

export type QuickOpenItemKind = 'view' | 'event' | 'group' | 'chain' | 'file';

export interface QuickOpenCandidate {
  kind: QuickOpenItemKind;
  id: string;
  label: string;
  sub: string;
  badge: string;
  targetPath?: string;
  viewId?: BuiltinViewId;
  searchTitle: string;
  searchSecondary: string;
}

const KIND_PRIORITY: Record<QuickOpenItemKind, number> = {
  view: 5,
  event: 4,
  group: 4,
  chain: 3,
  file: 2,
};

function codepointCompare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function toProjectPath(file: string): string {
  const normalized = file.replace(/\\/g, '/').replace(/^\/+/, '');
  return normalized.startsWith('世界书/') ? normalized : `世界书/${normalized}`;
}

export function tokenizeQuickOpenQuery(query: string): string[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return [...new Set(tokens)];
}

export function buildQuickOpenCandidates(
  files: ReadonlyArray<FileEntry>,
  snapshot?: ViewSnapshot | null,
): QuickOpenCandidate[] {
  const items: QuickOpenCandidate[] = [];

  for (const view of BUILTIN_VIEWS) {
    items.push({
      kind: 'view',
      id: view.id,
      label: view.title,
      sub: '内置作者视图',
      badge: '视图',
      viewId: view.id,
      searchTitle: view.title,
      searchSecondary: `${view.id} ${view.short} 视图 内置作者视图`,
    });
  }

  if (snapshot) {
    for (const ev of snapshot.事件 ?? []) {
      const targetPath = toProjectPath(ev.文件);
      const title = (ev.事件标题 || ev.事件ID).trim();
      const idPart = ev.事件ID && ev.事件ID !== title ? `${ev.事件ID} · ` : '';
      const tagPart = ev.标签?.length ? ` [${ev.标签.join(' / ')}]` : '';
      items.push({
        kind: 'event',
        id: `event:${ev.事件ID}`,
        label: title,
        sub: `${idPart}${targetPath}${tagPart}`,
        badge: '事件',
        targetPath,
        searchTitle: title,
        searchSecondary: [
          ev.事件ID,
          ...(ev.标签 ?? []),
          ev.主类型 ?? '',
          targetPath,
          '事件',
        ].filter(Boolean).join(' '),
      });
    }

    for (const group of snapshot.角色组 ?? []) {
      const targetPath = toProjectPath(group.文件);
      const displayName = (group.显示名 || group.角色组ID).trim();
      const aliasText = group.别名?.length ? `（${group.别名.join(' / ')}）` : '';
      const idPart = group.角色组ID !== displayName ? `${group.角色组ID} · ` : '';
      items.push({
        kind: 'group',
        id: `group:${group.角色组ID}`,
        label: `${displayName}${aliasText}`,
        sub: `${idPart}${targetPath}`,
        badge: '角色',
        targetPath,
        searchTitle: displayName,
        searchSecondary: [
          group.角色组ID,
          ...(group.别名 ?? []),
          group.分类 ?? '',
          targetPath,
          '角色 角色组',
        ].filter(Boolean).join(' '),
      });
    }

    for (const chain of snapshot.事件串 ?? []) {
      const targetPath = toProjectPath(chain.文件);
      const summary = chain.概述?.trim() ?? '';
      items.push({
        kind: 'chain',
        id: `chain:${chain.事件串ID}`,
        label: chain.事件串ID,
        sub: summary ? `${summary} · ${targetPath}` : targetPath,
        badge: '事件串',
        targetPath,
        searchTitle: chain.事件串ID,
        searchSecondary: [
          chain.事件串ID,
          summary,
          targetPath,
          '事件串',
        ].filter(Boolean).join(' '),
      });
    }
  }

  for (const file of files) {
    items.push({
      kind: 'file',
      id: file.path,
      label: file.name,
      sub: file.path,
      badge: '文件',
      targetPath: file.path,
      searchTitle: file.name,
      searchSecondary: `${file.path} ${file.group}`,
    });
  }

  return items;
}

function scoreCandidate(
  item: QuickOpenCandidate,
  tokens: ReadonlyArray<string>,
  fullQuery: string,
): number | null {
  const title = item.searchTitle.toLowerCase();
  const secondary = item.searchSecondary.toLowerCase();
  const combined = `${title} ${secondary}`;

  for (const token of tokens) {
    if (!combined.includes(token)) return null;
  }

  let score = KIND_PRIORITY[item.kind] * 10;

  if (title === fullQuery) {
    score += 1000;
  } else if (title.startsWith(fullQuery)) {
    score += 700;
  } else if (tokens.length > 0 && title.startsWith(tokens[0])) {
    score += 450;
  }

  let allInTitle = true;
  for (const token of tokens) {
    const titleIdx = title.indexOf(token);
    if (titleIdx === 0) {
      score += 240;
    } else if (titleIdx > 0) {
      score += 150;
    } else {
      allInTitle = false;
      const secIdx = secondary.indexOf(token);
      if (secIdx === 0) score += 95;
      else if (secIdx > 0) score += 60;
    }
  }

  if (allInTitle) {
    score += 220;
  }

  // 更短更紧凑的标题/路径略优
  score -= Math.min(40, Math.floor(item.label.length / 4));
  return score;
}

export function searchQuickOpenCandidates(
  candidates: ReadonlyArray<QuickOpenCandidate>,
  query: string,
  limit = 60,
): QuickOpenCandidate[] {
  const tokens = tokenizeQuickOpenQuery(query);
  if (tokens.length === 0) {
    const views = candidates.filter(c => c.kind === 'view');
    const files = candidates.filter(c => c.kind === 'file');
    const rest = candidates.filter(c => c.kind !== 'view' && c.kind !== 'file');
    return [...views, ...files, ...rest].slice(0, limit);
  }

  const fullQuery = query.trim().toLowerCase();
  const scored: Array<{item: QuickOpenCandidate; score: number}> = [];

  for (const item of candidates) {
    const score = scoreCandidate(item, tokens, fullQuery);
    if (score !== null) {
      scored.push({item, score});
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const kp = KIND_PRIORITY[b.item.kind] - KIND_PRIORITY[a.item.kind];
    if (kp !== 0) return kp;
    return codepointCompare(a.item.label, b.item.label) || codepointCompare(a.item.sub, b.item.sub);
  });

  return scored.slice(0, limit).map(entry => entry.item);
}
