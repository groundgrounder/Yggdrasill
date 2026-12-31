// 零 node:* 纯 JS 小说目录、Frontmatter、自然排序与树扫描内核。
import {
  denormalizeNovelFrontmatterToEnglish,
  normalizeNovelBook,
  normalizeNovelBranchMeta,
  normalizeNovelFrontmatter,
  normalizeNovelVolumeMeta,
  NOVEL_FRONTMATTER_ZH_TO_EN,
} from './schema-i18n.mjs';
import {codepointCompare, freeze, has, isMap, isText} from './utils.mjs';
import {parseYaml, stringifyYaml} from './yaml.mjs';

export const NOVEL_FRONTMATTER_KEYS = freeze([
  '标题',
  '状态',
  '梗概',
  '时间',
  '世界线',
  '地点',
  '场景',
  '视角',
  '出场',
  '锚点事件',
  '目标事件',
  '叙事顺序',
  '来源存档',
  '已记账',
]);

export const NOVEL_STATUS_VALUES = freeze(['草稿', '润色', '定稿']);
export const NOVEL_NARRATIVE_ORDERS = freeze(['顺叙', '倒叙', '插叙']);

const COMMENT_RE = /<!--([\s\S]*?)-->/gu;
const NATURAL_TOKEN_RE = /(\d+)|(\D+)/gu;
const VOLUME_NAME_RE = /^(?:第[\d零一二三四五六七八九十百千]+[卷部篇幕]|[卷部篇幕][\d零一二三四五六七八九十百千]+|vol(?:ume)?[\s._-]?\d+)/iu;
const CHAPTER_NUM_PREFIX_RE = /^\d+[-_.\s]+(.+)$/u;

export function normalizeNovelPath(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\\/gu, '/').trim();
  text = text.replace(/^\.\//u, '').replace(/^\/+/u, '').replace(/\/+$/u, '');
  if (text === '小说' || text === 'novel') return '';
  if (text.startsWith('小说/')) text = text.slice('小说/'.length);
  else if (text.startsWith('novel/')) text = text.slice('novel/'.length);
  return text;
}

export function stripAuthorComments(body) {
  const normalized = String(body ?? '').replace(/\r\n/gu, '\n');
  const stripped = normalized.replace(COMMENT_RE, '');
  return stripped
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

export function extractAuthorComments(body) {
  const normalized = String(body ?? '').replace(/\r\n/gu, '\n');
  const notes = [];
  for (const match of normalized.matchAll(COMMENT_RE)) {
    const content = match[1].trim();
    if (content) notes.push(content);
  }
  return notes;
}

export function countNovelWords(body) {
  const clean = stripAuthorComments(body);
  if (!clean) return 0;
  const plain = clean
    .replace(/^#{1,6}\s+/gmu, '')
    .replace(/[*_~`>]+/gu, ' ');
  const hanMatches = plain.match(/\p{Script=Han}/gu);
  const hanCount = hanMatches ? hanMatches.length : 0;
  const nonHan = plain.replace(/\p{Script=Han}/gu, ' ');
  const wordMatches = nonHan.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  const wordCount = wordMatches ? wordMatches.length : 0;
  return hanCount + wordCount;
}

function tokenizeSegment(seg) {
  const tokens = [];
  for (const match of String(seg).matchAll(NATURAL_TOKEN_RE)) {
    if (match[1] !== undefined) {
      tokens.push({num: true, value: BigInt(match[1]), raw: match[1]});
    } else {
      tokens.push({num: false, value: match[2], raw: match[2]});
    }
  }
  return tokens;
}

export function compareNaturalSegment(a, b) {
  const left = tokenizeSegment(a);
  const right = tokenizeSegment(b);
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = right[i];
    if (l.num && r.num) {
      if (l.value !== r.value) return l.value < r.value ? -1 : 1;
      if (l.raw !== r.raw) return codepointCompare(l.raw, r.raw);
    } else if (l.num !== r.num) {
      return codepointCompare(l.raw, r.raw);
    } else if (l.value !== r.value) {
      return codepointCompare(l.value, r.value);
    }
  }
  if (left.length !== right.length) return left.length - right.length;
  return codepointCompare(String(a), String(b));
}

export function compareNaturalPath(a, b) {
  const segA = String(a ?? '').replace(/\\/gu, '/').split('/');
  const segB = String(b ?? '').replace(/\\/gu, '/').split('/');
  const len = Math.min(segA.length, segB.length);
  for (let i = 0; i < len; i++) {
    const diff = compareNaturalSegment(segA[i], segB[i]);
    if (diff !== 0) return diff;
  }
  if (segA.length !== segB.length) return segA.length - segB.length;
  return codepointCompare(String(a ?? ''), String(b ?? ''));
}

export function defaultTitleFromPath(relPath) {
  const normalized = normalizeNovelPath(relPath);
  const base = normalized.split('/').at(-1) ?? '';
  const stem = base.replace(/\.md$/iu, '');
  const stripped = stem.replace(CHAPTER_NUM_PREFIX_RE, '$1').trim();
  return stripped || stem || '未命名';
}

export function parseNovelMarkdown(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n');
  const openMatch = raw.match(/^---[ \t]*\n/u);
  if (!openMatch) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      schemaLocale: 'unknown',
      body: raw,
      rawFrontmatter: '',
      comments: extractAuthorComments(raw),
    };
  }
  const rest = raw.slice(openMatch[0].length);
  const closeMatch = rest.match(/^---[ \t]*(?:\n|$)/mu);
  if (!closeMatch) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      schemaLocale: 'unknown',
      body: raw,
      rawFrontmatter: '',
      comments: extractAuthorComments(raw),
    };
  }
  const rawFrontmatter = rest.slice(0, closeMatch.index);
  let afterClose = rest.slice(closeMatch.index + closeMatch[0].length);
  if (afterClose.startsWith('\n')) afterClose = afterClose.slice(1);
  let frontmatter = {};
  let schemaLocale = 'unknown';
  if (rawFrontmatter.trim()) {
    const parsed = parseYaml(rawFrontmatter);
    if (parsed !== null && parsed !== undefined) {
      if (!isMap(parsed)) {
        throw new Error('章节 YAML Frontmatter 根节点须为映射');
      }
      const norm = normalizeNovelFrontmatter(parsed);
      if (norm.issues.length) {
        throw new Error(norm.issues.map(item => item.说明).join('；'));
      }
      frontmatter = norm.value;
      schemaLocale = norm.locale;
    }
  }
  return {
    hasFrontmatter: true,
    frontmatter,
    schemaLocale,
    body: afterClose,
    rawFrontmatter,
    comments: extractAuthorComments(afterClose),
  };
}

export function orderFrontmatter(frontmatter, {locale = 'zh'} = {}) {
  if (!isMap(frontmatter)) return {};
  if (locale === 'en') {
    const enObj = denormalizeNovelFrontmatterToEnglish(frontmatter);
    const ordered = {};
    const enKeys = Object.values(NOVEL_FRONTMATTER_ZH_TO_EN);
    for (const key of enKeys) {
      if (has(enObj, key) && enObj[key] !== undefined) ordered[key] = enObj[key];
    }
    const extras = Object.keys(enObj)
      .filter(key => !enKeys.includes(key) && enObj[key] !== undefined)
      .sort(codepointCompare);
    for (const key of extras) ordered[key] = enObj[key];
    return ordered;
  }
  const ordered = {};
  for (const key of NOVEL_FRONTMATTER_KEYS) {
    if (has(frontmatter, key) && frontmatter[key] !== undefined) {
      ordered[key] = frontmatter[key];
    }
  }
  const extras = Object.keys(frontmatter)
    .filter(key => !NOVEL_FRONTMATTER_KEYS.includes(key) && frontmatter[key] !== undefined)
    .sort(codepointCompare);
  for (const key of extras) {
    ordered[key] = frontmatter[key];
  }
  return ordered;
}

export function stringifyNovelMarkdown(frontmatter, body = '', options = {}) {
  let locale = options?.locale;
  let normalizedFm = frontmatter ?? {};
  if (!locale && isMap(normalizedFm)) {
    const detected = normalizeNovelFrontmatter(normalizedFm);
    locale = detected.locale === 'en' ? 'en' : 'zh';
    if (detected.locale === 'en' && !detected.issues.length) normalizedFm = detected.value;
  }
  const ordered = orderFrontmatter(normalizedFm, {locale: locale || 'zh'});
  const keys = Object.keys(ordered);
  const normalizedBody = String(body ?? '').replace(/\r\n/gu, '\n');
  const bodyOut = normalizedBody
    ? (normalizedBody.endsWith('\n') ? normalizedBody : `${normalizedBody}\n`)
    : '';
  if (!keys.length) return bodyOut;
  const yamlText = stringifyYaml(ordered, {lineWidth: 0}).trimEnd();
  if (!bodyOut) return `---\n${yamlText}\n---\n`;
  return `---\n${yamlText}\n---\n\n${bodyOut}`;
}

function normalizeStringList(value) {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.map(item => String(item ?? '').trim()).filter(Boolean);
  return [];
}

function applyOrderOverride(items, orderList, getCandidateKeys, fallbackCompare) {
  const normalizedOrder = Array.isArray(orderList)
    ? orderList.map(item => normalizeNovelPath(String(item ?? ''))).filter(Boolean)
    : [];
  const rankMap = new Map();
  normalizedOrder.forEach((entry, index) => {
    if (!rankMap.has(entry)) rankMap.set(entry, index);
  });
  const rankOf = item => {
    let best = Infinity;
    for (const key of getCandidateKeys(item)) {
      const norm = normalizeNovelPath(key);
      if (rankMap.has(norm)) best = Math.min(best, rankMap.get(norm));
      if (rankMap.has(key)) best = Math.min(best, rankMap.get(key));
    }
    return best;
  };
  return [...items].sort((a, b) => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra !== rb) return ra - rb;
    return fallbackCompare(a, b);
  });
}

function parseOptionalYamlMap(text, label, normalizer = null) {
  if (typeof text !== 'string' || !text.trim()) return {};
  const parsed = parseYaml(text);
  if (parsed === null || parsed === undefined) return {};
  if (!isMap(parsed)) throw new Error(`${label} 须为 YAML 映射`);
  if (!normalizer) return parsed;
  const res = normalizer(parsed, label);
  if (res.issues.length) throw new Error(res.issues.map(item => item.说明).join('；'));
  return res.value;
}

const CHAPTER_META_FILES = ['章节.yaml', 'chapter.yaml'];
const VOLUME_META_FILES = ['卷.yaml', 'volume.yaml'];
const BRANCH_META_FILES = ['支线.yaml', 'branch.yaml', 'storyline.yaml'];
const BOOK_META_FILES = ['书目.yaml', 'book.yaml'];
const OUTLINE_FILES = ['总纲.md', 'outline.md'];
const MAIN_SUBDIRS = ['正文', 'chapters'];
const BRANCH_SUBDIRS = ['番外', '剧情线', 'branches', 'storylines'];
const NOTE_SUBDIRS = ['笔记', 'notes'];

function pickMetaFile(mapOrArray, candidates, label) {
  const hasFn = key => mapOrArray instanceof Map ? mapOrArray.has(key) : Boolean(mapOrArray.get?.(key));
  const getFn = key => mapOrArray instanceof Map ? mapOrArray.get(key) : undefined;
  const found = candidates.filter(name => hasFn(name));
  if (found.length > 1) {
    throw new Error(`目录.双语冲突：${label}内同时存在 ${found.join(' 与 ')}`);
  }
  return found.length ? {name: found[0], text: getFn(found[0])} : null;
}

function buildSceneNode(relPath, rawText, {branchId = null, volume = null, parentMeta = null} = {}) {
  const parsed = parseNovelMarkdown(rawText);
  const fm = parsed.frontmatter;
  const mergedFm = parentMeta ? {...parentMeta, ...fm} : {...fm};
  const title = isText(fm.标题) ? fm.标题.trim() : defaultTitleFromPath(relPath);
  const status = isText(mergedFm.状态) ? mergedFm.状态.trim() : '草稿';
  const narrativeOrder = isText(mergedFm.叙事顺序) ? mergedFm.叙事顺序.trim() : '顺叙';
  const accounted = Boolean(mergedFm.已记账 === true);
  const words = countNovelWords(parsed.body);
  return {
    kind: 'chapter',
    path: relPath,
    name: relPath.split('/').at(-1),
    title,
    status,
    outline: isText(mergedFm.梗概) ? mergedFm.梗概.trim() : '',
    narrativeOrder,
    accounted,
    hasFrontmatter: parsed.hasFrontmatter,
    schemaLocale: parsed.schemaLocale,
    frontmatter: fm,
    effectiveFrontmatter: mergedFm,
    body: parsed.body,
    comments: parsed.comments,
    words,
    branchId,
    volume,
    isMultiScene: false,
    scenes: [],
  };
}

function isVolumeDirectory(dirName, childFiles, childDirs) {
  if (CHAPTER_META_FILES.some(name => childFiles.has(name))) return false;
  if (VOLUME_META_FILES.some(name => childFiles.has(name))) return true;
  if (childDirs.size > 0) return true;
  if (VOLUME_NAME_RE.test(dirName)) return true;
  if (/^\d+[-_.\s]/u.test(dirName)) return false;
  return /[卷部篇幕]/u.test(dirName);
}

function buildMultiSceneChapter(dirRelPath, dirFilesMap, {branchId = null, volume = null, orderOverride = []} = {}) {
  const dirName = dirRelPath.split('/').at(-1);
  const metaEntry = pickMetaFile(dirFilesMap, CHAPTER_META_FILES, dirRelPath);
  const chapterMeta = metaEntry
    ? parseOptionalYamlMap(metaEntry.text, `${dirRelPath}/${metaEntry.name}`, normalizeNovelFrontmatter)
    : {};
  const inheritedMeta = {...chapterMeta};
  delete inheritedMeta.排序;
  delete inheritedMeta.order;
  delete inheritedMeta.标题;

  const sceneItems = [];
  for (const [fileName, text] of dirFilesMap.entries()) {
    if (!fileName.toLowerCase().endsWith('.md')) continue;
    const scenePath = `${dirRelPath}/${fileName}`;
    sceneItems.push(buildSceneNode(scenePath, text, {branchId, volume, parentMeta: inheritedMeta}));
  }
  const chOrderList = Array.isArray(chapterMeta.排序) ? chapterMeta.排序 : (Array.isArray(chapterMeta.order) ? chapterMeta.order : []);
  const sceneOrder = [...chOrderList, ...orderOverride];
  const scenes = applyOrderOverride(
    sceneItems,
    sceneOrder,
    item => [item.path, item.path.replace(/^(?:正文|chapters)\//u, ''), item.name],
    (a, b) => compareNaturalPath(a.path, b.path),
  );
  const firstFm = scenes[0]?.frontmatter ?? {};
  const mergedFm = {...firstFm, ...chapterMeta};
  delete mergedFm.排序;
  delete mergedFm.order;
  const title = isText(chapterMeta.标题) ? chapterMeta.标题.trim() : defaultTitleFromPath(dirName);
  const status = isText(mergedFm.状态) ? mergedFm.状态.trim() : (scenes[0]?.status ?? '草稿');
  const narrativeOrder = isText(mergedFm.叙事顺序) ? mergedFm.叙事顺序.trim() : '顺叙';
  const accounted = chapterMeta.已记账 === true || (scenes.length > 0 && scenes.every(scene => scene.accounted));
  const combinedBody = scenes.map(scene => scene.body).filter(Boolean).join('\n\n');
  const words = scenes.reduce((sum, scene) => sum + scene.words, 0);
  return {
    kind: 'chapter',
    path: dirRelPath,
    name: dirName,
    title,
    status,
    outline: isText(mergedFm.梗概) ? mergedFm.梗概.trim() : '',
    narrativeOrder,
    accounted,
    hasFrontmatter: Object.keys(chapterMeta).length > 0 || scenes.some(scene => scene.hasFrontmatter),
    frontmatter: chapterMeta,
    effectiveFrontmatter: mergedFm,
    body: combinedBody,
    comments: scenes.flatMap(scene => scene.comments),
    words,
    branchId,
    volume,
    isMultiScene: true,
    scenes,
  };
}

function scanChapterContainer(prefix, entries, {branchId = null, volume = null, orderOverride = []} = {}) {
  const directFiles = new Map();
  const subdirs = new Map();
  for (const [rel, text] of entries) {
    const rest = rel.slice(prefix.length + 1);
    const slash = rest.indexOf('/');
    if (slash < 0) {
      directFiles.set(rest, text);
    } else {
      const dir = rest.slice(0, slash);
      const inner = rest.slice(slash + 1);
      if (!subdirs.has(dir)) subdirs.set(dir, new Map());
      subdirs.get(dir).set(inner, text);
    }
  }
  const chapters = [];
  for (const [fileName, text] of directFiles.entries()) {
    if (!fileName.toLowerCase().endsWith('.md')) continue;
    chapters.push(buildSceneNode(`${prefix}/${fileName}`, text, {branchId, volume}));
  }
  for (const [dirName, innerMap] of subdirs.entries()) {
    const flatFiles = new Map();
    for (const [innerPath, text] of innerMap.entries()) {
      if (!innerPath.includes('/')) flatFiles.set(innerPath, text);
    }
    const chapter = buildMultiSceneChapter(`${prefix}/${dirName}`, flatFiles, {branchId, volume, orderOverride});
    if (chapter.scenes.length > 0 || CHAPTER_META_FILES.some(name => flatFiles.has(name))) {
      chapters.push(chapter);
    }
  }
  return applyOrderOverride(
    chapters,
    orderOverride,
    item => [item.path, item.path.replace(/^(?:正文|chapters)\//u, ''), item.path.replace(/^(?:番外|剧情线|branches|storylines)\/[^/]+\//u, ''), item.name],
    (a, b) => compareNaturalPath(a.path, b.path),
  );
}

export function scanNovelTree(filesMap) {
  const entries = filesMap instanceof Map
    ? [...filesMap.entries()]
    : isMap(filesMap)
      ? Object.entries(filesMap)
      : [];

  let hasEnNovelPrefix = false;
  let hasZhNovelPrefix = false;
  for (const [rawKey, text] of entries) {
    if (typeof text !== 'string') continue;
    const clean = String(rawKey).replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
    if (clean.startsWith('novel/')) hasEnNovelPrefix = true;
    else if (clean.startsWith('小说/')) hasZhNovelPrefix = true;
  }
  if (hasEnNovelPrefix && hasZhNovelPrefix) {
    throw new Error('目录.双语冲突：同一项目根内同时存在 novel/ 与 小说/');
  }

  const hasNovelPrefix = hasEnNovelPrefix || hasZhNovelPrefix;
  const rootDir = hasEnNovelPrefix ? 'novel' : '小说';
  const schemaLocale = hasEnNovelPrefix ? 'en' : (hasZhNovelPrefix ? 'zh' : 'none');
  const novelEntries = [];
  for (const [rawKey, text] of entries) {
    if (typeof text !== 'string') continue;
    const clean = String(rawKey).replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
    if (hasNovelPrefix) {
      const prefix = `${rootDir}/`;
      if (!clean.startsWith(prefix)) continue;
      const rel = clean.slice(prefix.length);
      if (rel) novelEntries.push([rel, text]);
    } else if (
      BOOK_META_FILES.includes(clean) ||
      OUTLINE_FILES.includes(clean) ||
      MAIN_SUBDIRS.some(d => clean.startsWith(`${d}/`)) ||
      BRANCH_SUBDIRS.some(d => clean.startsWith(`${d}/`)) ||
      NOTE_SUBDIRS.some(d => clean.startsWith(`${d}/`))
    ) {
      novelEntries.push([clean, text]);
    }
  }

  const fileTable = new Map(novelEntries);
  const bookEntry = pickMetaFile(fileTable, BOOK_META_FILES, rootDir);
  const hasBookMeta = Boolean(bookEntry);
  const book = bookEntry
    ? parseOptionalYamlMap(bookEntry.text, `${rootDir}/${bookEntry.name}`, normalizeNovelBook)
    : {};
  const bookOrder = Array.isArray(book.排序) ? book.排序 : [];

  const outlineEntry = pickMetaFile(fileTable, OUTLINE_FILES, rootDir);
  const outline = outlineEntry ? outlineEntry.text : null;

  // 检测顶层子目录双语冲突
  const presentMainDirs = MAIN_SUBDIRS.filter(d => novelEntries.some(([rel]) => rel.startsWith(`${d}/`)));
  if (presentMainDirs.length > 1) {
    throw new Error(`目录.双语冲突：${rootDir}/ 内同时存在 ${presentMainDirs.join(' 与 ')}`);
  }
  const presentBranchZh = ['番外', '剧情线'].filter(d => novelEntries.some(([rel]) => rel.startsWith(`${d}/`)));
  const presentBranchEn = ['branches', 'storylines'].filter(d => novelEntries.some(([rel]) => rel.startsWith(`${d}/`)));
  if (presentBranchZh.length && presentBranchEn.length) {
    throw new Error(`目录.双语冲突：${rootDir}/ 内同时存在 ${[...presentBranchEn, ...presentBranchZh].join(' 与 ')}`);
  }
  const presentNoteDirs = NOTE_SUBDIRS.filter(d => novelEntries.some(([rel]) => rel.startsWith(`${d}/`)));
  if (presentNoteDirs.length > 1) {
    throw new Error(`目录.双语冲突：${rootDir}/ 内同时存在 ${presentNoteDirs.join(' 与 ')}`);
  }

  const mainPrefix = presentMainDirs[0] ?? '正文';
  const notePrefix = presentNoteDirs[0] ?? '笔记';

  // 1. 扫描 正文/ (或 chapters/)
  const mainDirectMd = [];
  const mainTopDirs = new Map();
  for (const [rel, text] of novelEntries) {
    if (!rel.startsWith(`${mainPrefix}/`)) continue;
    const rest = rel.slice(mainPrefix.length + 1);
    const slash = rest.indexOf('/');
    if (slash < 0) {
      if (rest.toLowerCase().endsWith('.md')) mainDirectMd.push([rel, text]);
    } else {
      const top = rest.slice(0, slash);
      const sub = rest.slice(slash + 1);
      if (!mainTopDirs.has(top)) mainTopDirs.set(top, []);
      mainTopDirs.get(top).push([rel, text, sub]);
    }
  }

  const mainItemsRaw = [];
  for (const [rel, text] of mainDirectMd) {
    mainItemsRaw.push(buildSceneNode(rel, text));
  }
  for (const [dirName, dirEntries] of mainTopDirs.entries()) {
    const childFiles = new Map();
    const childDirs = new Set();
    for (const [, text, sub] of dirEntries) {
      const slash = sub.indexOf('/');
      if (slash < 0) childFiles.set(sub, text);
      else childDirs.add(sub.slice(0, slash));
    }
    const dirRel = `${mainPrefix}/${dirName}`;
    if (isVolumeDirectory(dirName, childFiles, childDirs)) {
      const volMetaEntry = pickMetaFile(childFiles, VOLUME_META_FILES, dirRel);
      const volMeta = volMetaEntry
        ? parseOptionalYamlMap(volMetaEntry.text, `${dirRel}/${volMetaEntry.name}`, normalizeNovelVolumeMeta)
        : {};
      const volOrder = [...(Array.isArray(volMeta.排序) ? volMeta.排序 : []), ...bookOrder];
      const chapters = scanChapterContainer(
        dirRel,
        dirEntries.map(([rel, text]) => [rel, text]),
        {volume: dirName, orderOverride: volOrder},
      );
      const volWords = chapters.reduce((sum, ch) => sum + ch.words, 0);
      mainItemsRaw.push({
        kind: 'volume',
        path: dirRel,
        name: dirName,
        title: isText(volMeta.标题) ? volMeta.标题.trim() : defaultTitleFromPath(dirName),
        meta: volMeta,
        chapters,
        words: volWords,
      });
    } else {
      const chapter = buildMultiSceneChapter(dirRel, childFiles, {orderOverride: bookOrder});
      if (chapter.scenes.length > 0 || CHAPTER_META_FILES.some(name => childFiles.has(name))) {
        mainItemsRaw.push(chapter);
      }
    }
  }

  const mainItems = applyOrderOverride(
    mainItemsRaw,
    bookOrder,
    item => [item.path, item.path.replace(/^(?:正文|chapters)\//u, ''), item.name],
    (a, b) => compareNaturalPath(a.path, b.path),
  );
  const volumes = mainItems.filter(item => item.kind === 'volume');
  const mainChapters = [];
  for (const item of mainItems) {
    if (item.kind === 'volume') mainChapters.push(...item.chapters);
    else mainChapters.push(item);
  }

  // 2. 扫描 番外/<支线ID>/ (或 剧情线/ / branches/ / storylines/)
  const activeBranchDirs = [...presentBranchEn, ...presentBranchZh];
  const branchBuckets = new Map();
  for (const bDir of activeBranchDirs) {
    for (const [rel, text] of novelEntries) {
      if (!rel.startsWith(`${bDir}/`)) continue;
      const rest = rel.slice(bDir.length + 1);
      const slash = rest.indexOf('/');
      if (slash < 0) continue;
      const branchId = rest.slice(0, slash);
      const key = `${bDir}/${branchId}`;
      if (!branchBuckets.has(key)) branchBuckets.set(key, {bDir, branchId, items: []});
      branchBuckets.get(key).items.push([rel, text, rest.slice(slash + 1)]);
    }
  }
  const branchesRaw = [];
  for (const {bDir, branchId, items} of branchBuckets.values()) {
    const branchPrefix = `${bDir}/${branchId}`;
    const directMap = new Map(items.filter(([, , sub]) => !sub.includes('/')).map(([, text, sub]) => [sub, text]));
    const metaEntry = pickMetaFile(directMap, BRANCH_META_FILES, branchPrefix);
    const meta = metaEntry ? parseOptionalYamlMap(metaEntry.text, `${branchPrefix}/${metaEntry.name}`, normalizeNovelBranchMeta) : {};
    const branchOrder = [...(Array.isArray(meta.排序) ? meta.排序 : []), ...bookOrder];
    const chapters = scanChapterContainer(
      branchPrefix,
      items.filter(([, , sub]) => !BRANCH_META_FILES.includes(sub)).map(([rel, text]) => [rel, text]),
      {branchId, orderOverride: branchOrder},
    );
    const words = chapters.reduce((sum, ch) => sum + ch.words, 0);
    branchesRaw.push({
      id: branchId,
      path: branchPrefix,
      title: isText(meta.标题) ? meta.标题.trim() : branchId,
      meta,
      chapters,
      stats: {
        chapters: chapters.length,
        scenes: chapters.reduce((sum, ch) => sum + (ch.isMultiScene ? ch.scenes.length : 1), 0),
        words,
      },
    });
  }
  const branches = applyOrderOverride(
    branchesRaw,
    bookOrder,
    item => [item.path, item.id],
    (a, b) => compareNaturalPath(a.id, b.id),
  );

  // 3. 扫描 笔记/ (或 notes/)
  const notes = novelEntries
    .filter(([rel]) => rel.startsWith(`${notePrefix}/`))
    .map(([rel, text]) => ({
      path: rel,
      name: rel.split('/').at(-1),
      title: defaultTitleFromPath(rel),
      words: countNovelWords(text),
      body: text,
    }))
    .sort((a, b) => compareNaturalPath(a.path, b.path));

  // 4. 索引与统计
  const chaptersByPath = Object.create(null);
  const allChapters = [...mainChapters, ...branches.flatMap(b => b.chapters)];
  for (const ch of allChapters) {
    chaptersByPath[ch.path] = ch;
    if (ch.isMultiScene) {
      for (const scene of ch.scenes) {
        chaptersByPath[scene.path] = scene;
      }
    }
  }

  const byStatus = Object.create(null);
  for (const ch of allChapters) {
    byStatus[ch.status] = (byStatus[ch.status] ?? 0) + 1;
  }
  const mainWords = mainChapters.reduce((sum, ch) => sum + ch.words, 0);
  const branchChapters = branches.reduce((sum, b) => sum + b.chapters.length, 0);
  const branchWords = branches.reduce((sum, b) => sum + b.stats.words, 0);

  return {
    book,
    hasBookMeta,
    outline,
    rootDir,
    schemaLocale,
    volumes,
    mainItems,
    mainChapters,
    branches,
    notes,
    chaptersByPath,
    allChapters,
    stats: {
      volumes: volumes.length,
      mainChapters: mainChapters.length,
      mainScenes: mainChapters.reduce((sum, ch) => sum + (ch.isMultiScene ? ch.scenes.length : 1), 0),
      mainWords,
      branches: branches.length,
      branchChapters,
      branchWords,
      notes: notes.length,
      totalChapters: allChapters.length,
      totalWords: mainWords + branchWords,
      byStatus: {...byStatus},
    },
  };
}

export function findNovelChapter(novelTree, chapterPath) {
  if (!novelTree || typeof chapterPath !== 'string') return null;
  const norm = normalizeNovelPath(chapterPath);
  if (!norm) return null;
  return novelTree.chaptersByPath?.[norm] ?? null;
}

export {normalizeStringList};
