import type {FileEntry, ViewSnapshot} from '../bridge/types';

export type StudioSymbolKind = 'group' | 'event' | 'chain' | 'entry' | 'profile';

export interface StudioSymbolEntry {
  id: string;
  kind: StudioSymbolKind;
  label: string;
  detail: string;
  targetPath: string;
  category?: string;
  aliases?: string[];
  branches?: string[];
}

export interface StudioSymbolIndex {
  byId: Map<string, StudioSymbolEntry>;
  groups: StudioSymbolEntry[];
  events: StudioSymbolEntry[];
  chains: StudioSymbolEntry[];
  profiles: StudioSymbolEntry[];
  entries: StudioSymbolEntry[];
  entriesByCategory: Map<string, StudioSymbolEntry[]>;
  eventBranches: Map<string, string[]>;
}

export interface ResolvedYamlReference {
  token: string;
  kind: StudioSymbolKind;
  targetPath: string;
  label: string;
  from: number;
  to: number;
}

export interface YamlCompletionItem {
  label: string;
  detail: string;
  type: string;
  kind: StudioSymbolKind | 'branch';
  boost?: number;
}

function codepointCompare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function toProjectPath(file: string): string {
  const normalized = file.replace(/\\/g, '/').replace(/^\/+/, '');
  return normalized.startsWith('世界书/') ? normalized : `世界书/${normalized}`;
}

function stripExt(name: string): string {
  return name.replace(/\.(?:ya?ml|txt)$/i, '');
}

const EVENT_KEYS = new Set([
  '事件ID',
  '关联事件',
  '事件',
  '前置事件',
  '排除事件',
  '互斥事件',
  '触发事件',
]);

const GROUP_KEYS = new Set([
  '角色组',
  '角色组ID',
  '核心参与者',
  '扮演角色组',
  '参与者',
  '相关角色组',
  '在场',
  '停用角色组',
  '对象',
  '发起者',
  '目标角色',
]);

const PROFILE_KEYS = new Set([
  '前置档案',
  '档案ID',
  '默认档案',
]);

const CHAIN_KEYS = new Set([
  '事件串',
  '事件串ID',
]);

const LOCATION_KEYS = new Set([
  '地点',
  '初始所在',
  '所在',
  '位置',
  '地标',
]);

const BRANCH_KEYS = new Set([
  '分支ID',
  '默认分支',
]);

/**
 * 从 viewSnapshot 与 fileTree.files 构建只读语义符号表。
 */
export function buildStudioSymbolIndex(
  snapshot?: ViewSnapshot | null,
  files: ReadonlyArray<FileEntry> = [],
): StudioSymbolIndex {
  const byId = new Map<string, StudioSymbolEntry>();
  const groups: StudioSymbolEntry[] = [];
  const events: StudioSymbolEntry[] = [];
  const chains: StudioSymbolEntry[] = [];
  const profiles: StudioSymbolEntry[] = [];
  const entries: StudioSymbolEntry[] = [];
  const entriesByCategory = new Map<string, StudioSymbolEntry[]>();
  const eventBranches = new Map<string, string[]>();

  const filePathSet = new Set(files.map(f => f.path.replace(/\\/g, '/')));

  // 按条目分类预先索引文件路径（支持 地点/五原.txt 与 地点/中山/中山.txt 等嵌套形式）
  const entryFilesByCategory = new Map<string, Map<string, string>>();
  for (const f of files) {
    const normalized = f.path.replace(/\\/g, '/');
    if (!normalized.startsWith('世界书/')) continue;
    const sub = normalized.slice('世界书/'.length);
    const parts = sub.split('/');
    if (parts.length < 2) continue;
    const topDir = parts[0];
    if (topDir === '设定' || topDir === '角色' || topDir === '历史') continue;
    const stem = stripExt(parts[parts.length - 1]);
    if (!stem) continue;
    let catMap = entryFilesByCategory.get(topDir);
    if (!catMap) {
      catMap = new Map<string, string>();
      entryFilesByCategory.set(topDir, catMap);
    }
    // 优先匹配更浅层或同名文件
    if (!catMap.has(stem) || normalized.length < catMap.get(stem)!.length) {
      catMap.set(stem, normalized);
    }
  }

  const registerPrimary = (entry: StudioSymbolEntry) => {
    if (!byId.has(entry.id)) {
      byId.set(entry.id, entry);
    }
  };

  if (snapshot) {
    for (const g of snapshot.角色组 ?? []) {
      const targetPath = toProjectPath(g.文件);
      const entry: StudioSymbolEntry = {
        id: g.角色组ID,
        kind: 'group',
        label: g.显示名 || g.角色组ID,
        detail: g.分类 ? `角色组 · ${g.分类}` : '角色组',
        targetPath,
        aliases: g.别名 ?? [],
      };
      groups.push(entry);
      registerPrimary(entry);

      for (const p of g.档案 ?? []) {
        const docBasic = p.文档?.['基本信息']?.文件
          ? toProjectPath(p.文档['基本信息'].文件)
          : null;
        const guessBasic = p.目录 ? toProjectPath(`${p.目录}/基本信息.txt`) : null;
        const profileTarget =
          (docBasic && (filePathSet.size === 0 || filePathSet.has(docBasic)) ? docBasic : null)
          ?? (guessBasic && filePathSet.has(guessBasic) ? guessBasic : null)
          ?? targetPath;
        const profileEntry: StudioSymbolEntry = {
          id: p.档案ID,
          kind: 'profile',
          label: p.档案ID,
          detail: `角色档案 · ${g.显示名 || g.角色组ID}`,
          targetPath: profileTarget,
        };
        profiles.push(profileEntry);
        registerPrimary(profileEntry);
      }
    }

    for (const ev of snapshot.事件 ?? []) {
      const targetPath = toProjectPath(ev.文件);
      const branchIds = (ev.分支 ?? [])
        .map(b => b.分支ID)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      eventBranches.set(ev.事件ID, branchIds);
      const entry: StudioSymbolEntry = {
        id: ev.事件ID,
        kind: 'event',
        label: ev.事件标题 || ev.事件ID,
        detail: ev.主类型 ? `事件 · ${ev.主类型}` : '事件',
        targetPath,
        branches: branchIds,
      };
      events.push(entry);
      registerPrimary(entry);
    }

    for (const chain of snapshot.事件串 ?? []) {
      const targetPath = toProjectPath(chain.文件);
      const entry: StudioSymbolEntry = {
        id: chain.事件串ID,
        kind: 'chain',
        label: chain.事件串ID,
        detail: chain.概述?.trim() ? `事件串 · ${chain.概述.trim()}` : '事件串',
        targetPath,
      };
      chains.push(entry);
      registerPrimary(entry);
    }

    for (const [category, info] of Object.entries(snapshot.条目库 ?? {})) {
      const catFiles = entryFilesByCategory.get(category);
      const list: StudioSymbolEntry[] = [];
      for (const entryId of info?.标识 ?? []) {
        const directTxt = `世界书/${category}/${entryId}.txt`;
        const directYaml = `世界书/${category}/${entryId}.yaml`;
        const nestedTxt = `世界书/${category}/${entryId}/${entryId}.txt`;
        const targetPath =
          (filePathSet.has(directTxt) ? directTxt : null)
          ?? (filePathSet.has(directYaml) ? directYaml : null)
          ?? (filePathSet.has(nestedTxt) ? nestedTxt : null)
          ?? catFiles?.get(entryId)
          ?? null;
        if (!targetPath) continue;
        const entry: StudioSymbolEntry = {
          id: entryId,
          kind: 'entry',
          label: entryId,
          detail: `条目 · ${category}`,
          targetPath,
          category,
        };
        list.push(entry);
        entries.push(entry);
        registerPrimary(entry);
      }
      if (list.length > 0) {
        entriesByCategory.set(category, list);
      }
    }
  }

  // 若快照未列出但文件树存在条目文件，补充进条目索引
  for (const [category, catMap] of entryFilesByCategory.entries()) {
    let list = entriesByCategory.get(category);
    if (!list) {
      list = [];
      entriesByCategory.set(category, list);
    }
    const existingIds = new Set(list.map(e => e.id));
    for (const [stem, targetPath] of catMap.entries()) {
      if (existingIds.has(stem)) continue;
      const entry: StudioSymbolEntry = {
        id: stem,
        kind: 'entry',
        label: stem,
        detail: `条目 · ${category}`,
        targetPath,
        category,
      };
      list.push(entry);
      entries.push(entry);
      registerPrimary(entry);
    }
  }

  groups.sort((a, b) => codepointCompare(a.id, b.id));
  events.sort((a, b) => codepointCompare(a.id, b.id));
  chains.sort((a, b) => codepointCompare(a.id, b.id));
  profiles.sort((a, b) => codepointCompare(a.id, b.id));
  entries.sort((a, b) => codepointCompare(a.id, b.id));
  for (const list of entriesByCategory.values()) {
    list.sort((a, b) => codepointCompare(a.id, b.id));
  }

  return {
    byId,
    groups,
    events,
    chains,
    profiles,
    entries,
    entriesByCategory,
    eventBranches,
  };
}

function stripYamlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function lookupSymbolByContext(
  token: string,
  keyContext: string | null,
  index: StudioSymbolIndex,
): StudioSymbolEntry | null {
  if (!token) return null;

  if (keyContext) {
    if (EVENT_KEYS.has(keyContext)) {
      const hit = index.events.find(e => e.id === token);
      if (hit) return hit;
    } else if (GROUP_KEYS.has(keyContext)) {
      const hit = index.groups.find(g => g.id === token);
      if (hit) return hit;
    } else if (PROFILE_KEYS.has(keyContext)) {
      const hit = index.profiles.find(p => p.id === token);
      if (hit) return hit;
    } else if (CHAIN_KEYS.has(keyContext)) {
      const hit = index.chains.find(c => c.id === token);
      if (hit) return hit;
    } else if (LOCATION_KEYS.has(keyContext)) {
      const hit = (index.entriesByCategory.get('地点') ?? []).find(e => e.id === token);
      if (hit) return hit;
    } else if (index.entriesByCategory.has(keyContext)) {
      const hit = index.entriesByCategory.get(keyContext)!.find(e => e.id === token);
      if (hit) return hit;
    }
  }

  return index.byId.get(token) ?? null;
}

function extractSpanAtColumn(
  text: string,
  col: number,
  boundaryRegex: RegExp,
): {token: string; from: number; to: number} | null {
  if (col < 0 || col > text.length) return null;
  let pos = col;
  if (pos === text.length && pos > 0) pos -= 1;
  if (pos >= text.length || boundaryRegex.test(text[pos])) {
    if (pos > 0 && !boundaryRegex.test(text[pos - 1])) {
      pos -= 1;
    } else {
      return null;
    }
  }
  let from = pos;
  while (from > 0 && !boundaryRegex.test(text[from - 1])) from -= 1;
  let to = pos + 1;
  while (to < text.length && !boundaryRegex.test(text[to])) to += 1;
  const token = text.slice(from, to).trim();
  if (!token) return null;
  return {token, from, to};
}

/**
 * 解析当前行指定列（0-based）处的 YAML 语义引用，命中已知符号时返回跳转目标。
 */
export function resolveReferenceAtPosition(
  lineText: string,
  col: number,
  index: StudioSymbolIndex | null | undefined,
): ResolvedYamlReference | null {
  if (!index || !lineText || col < 0 || col > lineText.length) return null;

  const effectiveLine = stripYamlComment(lineText);
  if (col > effectiveLine.length) return null;

  let keyContext: string | null = null;
  let valueStart = 0;

  // 检查 `key: value` 或 `- key: value`
  const kvMatch = /^(\s*(?:-\s+)?)([^\s:#][^:#]*?)\s*:\s*/.exec(effectiveLine);
  if (kvMatch) {
    const colonEnd = kvMatch[0].length;
    if (col < colonEnd) return null; // 光标位于键名或冒号处不触发跳转
    keyContext = kvMatch[2].trim();
    valueStart = colonEnd;
  } else {
    // 检查列表项 `- value`
    const listMatch = /^(\s*-\s+)/.exec(effectiveLine);
    if (listMatch) {
      if (col < listMatch[0].length) return null;
      valueStart = listMatch[0].length;
    }
  }

  // 1. 先尝试当前光标所在括号/逗号/引号分隔的完整值片段（支持含空格或 `·` 的 ID，如 `刘备·白身期`）
  const valueSlice = effectiveLine.slice(valueStart);
  const localCol = col - valueStart;
  const coarseSpan = extractSpanAtColumn(valueSlice, localCol, /[\[\]{},，'"`]/);
  if (coarseSpan) {
    const trimmed = coarseSpan.token.trim();
    if (trimmed) {
      const leadSpaces = coarseSpan.token.length - coarseSpan.token.trimStart().length;
      const absFrom = valueStart + coarseSpan.from + leadSpaces;
      const absTo = absFrom + trimmed.length;
      if (col >= absFrom && col <= absTo) {
        const hit = lookupSymbolByContext(trimmed, keyContext, index);
        if (hit) {
          return {
            token: trimmed,
            kind: hit.kind,
            targetPath: hit.targetPath,
            label: hit.label,
            from: absFrom,
            to: absTo,
          };
        }
      }
    }
  }

  // 2. 再尝试按空白与点号拆分的细粒度词元（支持 `路径: 角色.刘备.关系.关羽` 与多词值）
  const fineSpan = extractSpanAtColumn(valueSlice, localCol, /[\s\[\]{},，'"`:.]/);
  if (fineSpan) {
    const absFrom = valueStart + fineSpan.from;
    const absTo = valueStart + fineSpan.to;
    const effectiveKey = keyContext === '路径' ? '角色组' : keyContext;
    const hit = lookupSymbolByContext(fineSpan.token, effectiveKey, index);
    if (hit) {
      return {
        token: fineSpan.token,
        kind: hit.kind,
        targetPath: hit.targetPath,
        label: hit.label,
        from: absFrom,
        to: absTo,
      };
    }
  }

  return null;
}

function findParentYamlKey(
  contextLines: ReadonlyArray<string>,
  currentIndent: number,
): string | null {
  for (let i = contextLines.length - 1; i >= 0; i -= 1) {
    const raw = stripYamlComment(contextLines[i]);
    if (!raw.trim()) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent >= currentIndent) continue;
    const keyMatch = /^\s*(?:-\s+)?([^\s:#][^:#]*?)\s*:\s*$/.exec(raw);
    if (keyMatch) return keyMatch[1].trim();
    // 遇到缩进更浅的非键行则停止上溯
    if (!/^\s*-/.test(raw)) break;
  }
  return null;
}

function findNearbyEventId(contextLines: ReadonlyArray<string>): string | null {
  for (let i = contextLines.length - 1; i >= Math.max(0, contextLines.length - 12); i -= 1) {
    const raw = stripYamlComment(contextLines[i]);
    const match = /^\s*(?:-\s+)?事件ID\s*:\s*['"]?([^\s#'"]+)['"]?/.exec(raw);
    if (match && match[1]) return match[1].trim();
  }
  return null;
}

export interface YamlCompletionContextInfo {
  keyContext: string | null;
  typedPrefix: string;
  replaceLength: number;
}

export function parseYamlCompletionContext(
  linePrefix: string,
  contextLines: ReadonlyArray<string> = [],
): YamlCompletionContextInfo {
  const effective = stripYamlComment(linePrefix);
  if (effective.length !== linePrefix.length) {
    return {keyContext: null, typedPrefix: '', replaceLength: 0};
  }

  // 1. 行内 `key: value` 或 `key: [a, b`
  const kvMatch = /^\s*(?:-\s+)?([^\s:#][^:#]*?)\s*:\s*(.*)$/.exec(effective);
  if (kvMatch) {
    const key = kvMatch[1].trim();
    const rest = kvMatch[2];
    if (key === '路径') {
      const dotMatch = /^角色\.([^\s.[\],]*)$/.exec(rest);
      if (dotMatch) {
        return {
          keyContext: '角色组',
          typedPrefix: dotMatch[1],
          replaceLength: dotMatch[1].length,
        };
      }
      return {keyContext: null, typedPrefix: '', replaceLength: 0};
    }
    const tokenMatch = /([^\s[\]{},，'"]*)$/.exec(rest);
    const typed = tokenMatch ? tokenMatch[1] : '';
    return {
      keyContext: key,
      typedPrefix: typed,
      replaceLength: typed.length,
    };
  }

  // 2. 列表项 `  - value`
  const listMatch = /^(\s*)-\s+(.*)$/.exec(effective);
  if (listMatch) {
    const indent = listMatch[1].length;
    const parentKey = findParentYamlKey(contextLines, indent);
    const typed = listMatch[2].replace(/^['"]/, '');
    return {
      keyContext: parentKey,
      typedPrefix: typed,
      replaceLength: typed.length,
    };
  }

  return {keyContext: null, typedPrefix: '', replaceLength: 0};
}

function filterAndRankSymbols(
  pool: ReadonlyArray<StudioSymbolEntry>,
  typedPrefix: string,
  cmType: string,
): YamlCompletionItem[] {
  const q = typedPrefix.trim().toLowerCase();
  const matched: YamlCompletionItem[] = [];

  for (const sym of pool) {
    const idLower = sym.id.toLowerCase();
    const labelLower = sym.label.toLowerCase();
    const aliasMatch = (sym.aliases ?? []).some(a => a.toLowerCase().includes(q));

    if (q && !idLower.includes(q) && !labelLower.includes(q) && !aliasMatch) {
      continue;
    }

    let boost = 0;
    if (q) {
      if (idLower === q) boost = 90;
      else if (idLower.startsWith(q)) boost = 60;
      else if (labelLower.startsWith(q)) boost = 40;
      else if (idLower.includes(q)) boost = 20;
      else boost = 10;
    }

    const detail = sym.label !== sym.id ? `${sym.label} · ${sym.detail}` : sym.detail;
    matched.push({
      label: sym.id,
      detail,
      type: cmType,
      kind: sym.kind,
      boost,
    });
  }

  matched.sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0) || codepointCompare(a.label, b.label));
  return matched.slice(0, 50);
}

/**
 * 根据当前 YAML 行前缀与上下文返回高相关的轻量语义补全候选，避免无关噪音弹出。
 */
export function computeYamlCompletions(
  linePrefix: string,
  index: StudioSymbolIndex | null | undefined,
  contextLines: ReadonlyArray<string> = [],
): YamlCompletionItem[] {
  if (!index) return [];
  const {keyContext, typedPrefix} = parseYamlCompletionContext(linePrefix, contextLines);
  if (!keyContext) return [];

  if (EVENT_KEYS.has(keyContext)) {
    return filterAndRankSymbols(index.events, typedPrefix, 'function');
  }

  if (GROUP_KEYS.has(keyContext)) {
    return filterAndRankSymbols(index.groups, typedPrefix, 'class');
  }

  if (PROFILE_KEYS.has(keyContext)) {
    return filterAndRankSymbols(index.profiles, typedPrefix, 'variable');
  }

  if (CHAIN_KEYS.has(keyContext)) {
    return filterAndRankSymbols(index.chains, typedPrefix, 'namespace');
  }

  if (LOCATION_KEYS.has(keyContext)) {
    const locations = index.entriesByCategory.get('地点') ?? [];
    return filterAndRankSymbols(locations, typedPrefix, 'constant');
  }

  if (BRANCH_KEYS.has(keyContext)) {
    const nearbyEventId = findNearbyEventId(contextLines);
    const branchIds = nearbyEventId && index.eventBranches.has(nearbyEventId)
      ? index.eventBranches.get(nearbyEventId)!
      : [...new Set([...index.eventBranches.values()].flat())].sort(codepointCompare);
    const q = typedPrefix.trim().toLowerCase();
    return branchIds
      .filter(id => !q || id.toLowerCase().includes(q))
      .map(id => ({
        label: id,
        detail: nearbyEventId ? `分支 · ${nearbyEventId}` : '事件分支',
        type: 'enum',
        kind: 'branch' as const,
        boost: q && id.toLowerCase().startsWith(q) ? 50 : 0,
      }))
      .slice(0, 50);
  }

  if (index.entriesByCategory.has(keyContext)) {
    return filterAndRankSymbols(index.entriesByCategory.get(keyContext)!, typedPrefix, 'constant');
  }

  return [];
}
