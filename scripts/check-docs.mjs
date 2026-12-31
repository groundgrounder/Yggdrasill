import * as fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GLOSSARY_REL_PATH = 'client/lib/l10n/copy-glossary.json';
const SINGLE_DOC_FILES = [
  'README.md',
  'README.zh-CN.md',
  'CHANGELOG.md',
  'presets/README.md',
  'presets/README.zh-CN.md',
  'client/README.md',
  'client/README.zh-CN.md',
  'client/DESIGN.md',
  'client/DESIGN.en.md',
];
const BANNED_TERMS = ['原著', '完整检查', '孤立事件'];
const PRIVACY_CHECKS = [
  {label: '/home/', test: line => line.includes('/home/')},
  {label: '/Users/', test: line => line.includes('/Users/')},
  {label: 'C:\\Users', test: line => /[A-Za-z]:\\Users/i.test(line)},
  {label: 'syncL', test: line => line.includes('syncL')},
  {label: 'reports/YG-VIEW-', test: line => /reports\/YG-(?:VIEW-|[A-Z0-9]+-)/i.test(line)},
];

const URL_RE = /https?:\/\/\S+/g;
const LINK_TARGET_RE = /\]\([^)\r\n]+\)/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const QUOTED_SPAN_RE = /(?:「[^」\n]*」|“[^”\n]*”|"[^"\n]*")/g;
const CN_CHAR_RE = /[\u4e00-\u9fff]/;
const LOWERCASE_AGENT_RE = /(?<![A-Za-z0-9_/-])agent(?![A-Za-z0-9_/-])/;
const NESTED_COLON_RE = /：[^。？！\n]*：/;
const DIGIT_ENUM_COMMA_RE = /\b\d+、\d+\b/;
const ASCII_ENUM_COMMA_RE = /\b[A-Za-z][A-Za-z0-9._+-]*、[A-Za-z][A-Za-z0-9._+-]*\b/;
const CODE_ASCII_ENUM_COMMA_RE = /`[A-Za-z0-9][A-Za-z0-9._+-]*`、`[A-Za-z0-9][A-Za-z0-9._+-]*`/;

const compareCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toPosix = p => p.split(path.sep).join('/');
const safeDecode = value => {
  try { return decodeURIComponent(value); } catch { return value; }
};

export function slugifyHeading(raw) {
  const plain = raw
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '');
  return plain
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function updateFence(line, currentFence) {
  if (!currentFence) {
    const open = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!open) return {inFence: false, nextFence: null, toggled: false};
    const mark = open[1];
    if (mark[0] === '`' && open[2].includes('`')) return {inFence: false, nextFence: null, toggled: false};
    return {inFence: true, nextFence: {char: mark[0], len: mark.length}, toggled: true};
  }
  const close = line.match(/^\s*([`~]{3,})\s*$/);
  if (close && close[1][0] === currentFence.char && close[1].length >= currentFence.len) {
    return {inFence: true, nextFence: null, toggled: true};
  }
  return {inFence: true, nextFence: currentFence, toggled: false};
}

function collectAnchors(text) {
  const anchors = new Set();
  const seen = new Map();
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const state = updateFence(line, fence);
    fence = state.nextFence;
    if (state.inFence || state.toggled) continue;
    const match = line.match(/^#{1,6}\s+(.+?)\s*$/);
    if (!match) continue;
    const heading = match[1].replace(/\s+#+\s*$/, '');
    const base = slugifyHeading(heading);
    let count = seen.get(base) ?? 0;
    let slug = count === 0 ? base : `${base}-${count}`;
    while (anchors.has(slug)) {
      count += 1;
      slug = `${base}-${count}`;
    }
    seen.set(base, count + 1);
    anchors.add(slug);
  }
  return anchors;
}

async function isRegularFile(filePath) {
  try { return (await fs.stat(filePath)).isFile(); } catch { return false; }
}

async function walkMarkdown(absRoot, relDir) {
  const start = path.join(absRoot, relDir);
  try {
    if (!(await fs.stat(start)).isDirectory()) return [];
  } catch { return []; }
  const out = [];
  async function visit(currentAbs, currentRel) {
    const entries = await fs.readdir(currentAbs, {withFileTypes: true});
    entries.sort((a, b) => compareCodePoint(a.name, b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const nextRel = toPosix(path.join(currentRel, entry.name));
      const nextAbs = path.join(currentAbs, entry.name);
      if (entry.isDirectory()) {
        if (nextRel === 'docs/归档') continue;
        await visit(nextAbs, nextRel);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(nextRel);
      }
    }
  }
  await visit(start, toPosix(relDir));
  return out;
}

function stripGlossaryUnusedColumn(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || /^\|[\s|:-]+\|$/.test(trimmed)) return line;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length >= 2 ? cells.slice(1).join('|') : line;
}

function stripUrlsAndLinkTargets(line) {
  return line.replace(URL_RE, '').replace(LINK_TARGET_RE, ']');
}

function stripNonProseUnquoted(line) {
  return stripUrlsAndLinkTargets(line)
    .replace(INLINE_CODE_RE, '')
    .replace(QUOTED_SPAN_RE, '');
}

function buildEnPhraseRegex(phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const startBoundary = /^[A-Za-z0-9]/.test(phrase) ? '(?<![A-Za-z0-9_-])' : '';
  const endBoundary = /[A-Za-z0-9]$/.test(phrase) ? '(?![A-Za-z0-9_-])' : '';
  return new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'i');
}

function isEnglishDoc(relFile, text) {
  if (relFile.startsWith('docs/en/') || relFile.endsWith('.en.md')) return true;
  if (relFile !== 'README.md' && relFile !== 'client/README.md' && relFile !== 'presets/README.md') return false;
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const state = updateFence(line, fence);
    fence = state.nextFence;
    if (state.inFence || state.toggled) continue;
    const withoutSwitcher = line.replace(/<a\b[^>]*href=["'](?:[^"']*\/)?README\.zh-CN\.md["'][^>]*>.*?<\/a>/gi, '');
    const prose = stripNonProseUnquoted(withoutSwitcher).replace(/<[^>]+>/g, '');
    if (CN_CHAR_RE.test(prose)) return false;
  }
  return true;
}

async function loadCopyGlossary(absRoot) {
  const glossaryPath = path.join(absRoot, GLOSSARY_REL_PATH);
  if (!(await isRegularFile(glossaryPath))) return null;
  const raw = JSON.parse(await fs.readFile(glossaryPath, 'utf8'));
  const preferred = [];
  if (raw?.preferred && typeof raw.preferred === 'object') {
    for (const [pref, badList] of Object.entries(raw.preferred)) {
      if (!Array.isArray(badList)) continue;
      for (const bad of badList) {
        if (typeof bad === 'string' && bad) preferred.push({bad, preferred: pref});
      }
    }
  }
  const forbidden = Array.isArray(raw?.forbidden)
    ? raw.forbidden.filter(word => typeof word === 'string' && word)
    : [];
  const enPreferred = [];
  if (raw?.en?.preferred && typeof raw.en.preferred === 'object') {
    for (const [pref, badList] of Object.entries(raw.en.preferred)) {
      if (!Array.isArray(badList)) continue;
      for (const bad of badList) {
        if (typeof bad === 'string' && bad) {
          enPreferred.push({bad, preferred: pref, regex: buildEnPhraseRegex(bad)});
        }
      }
    }
  }
  const enForbidden = Array.isArray(raw?.en?.forbidden)
    ? raw.en.forbidden
      .filter(word => typeof word === 'string' && word)
      .map(word => ({word, regex: buildEnPhraseRegex(word)}))
    : [];
  return {preferred, forbidden, enPreferred, enForbidden};
}

export async function checkDocs(root = DEFAULT_ROOT) {
  const absRoot = path.resolve(root);
  const candidates = [];
  for (const single of SINGLE_DOC_FILES) {
    if (await isRegularFile(path.join(absRoot, single))) candidates.push(single);
  }
  candidates.push(...await walkMarkdown(absRoot, 'docs'));
  const files = [...new Set(candidates)].sort(compareCodePoint);
  const glossary = await loadCopyGlossary(absRoot);

  const fileTexts = new Map();
  const anchorCache = new Map();
  await Promise.all(files.map(async rel => {
    const abs = path.join(absRoot, rel);
    const text = await fs.readFile(abs, 'utf8');
    fileTexts.set(rel, text);
    anchorCache.set(abs, collectAnchors(text));
  }));

  async function getAnchorsForFile(absFile) {
    if (anchorCache.has(absFile)) return anchorCache.get(absFile);
    const text = await fs.readFile(absFile, 'utf8');
    const anchors = collectAnchors(text);
    anchorCache.set(absFile, anchors);
    return anchors;
  }

  let linkCount = 0;
  let anchorCount = 0;
  let assetCount = 0;
  const errors = [];

  for (const relFile of files) {
    const absFile = path.join(absRoot, relFile);
    const fullText = fileTexts.get(relFile);
    const lines = fullText.split(/\r?\n/);
    const enDoc = isEnglishDoc(relFile, fullText);
    const isGlossary = relFile === 'docs/术语.md';
    const isEnGlossary = relFile === 'docs/en/glossary.md';
    let inGlossaryTable = false;
    let fence = null;

    for (let index = 0; index < lines.length; index++) {
      const lineNo = index + 1;
      const line = lines[index];
      const state = updateFence(line, fence);
      fence = state.nextFence;
      if (state.inFence || state.toggled) continue;

      if (isGlossary || isEnGlossary) {
        const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/);
        if (headingMatch) {
          const title = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
          if (headingMatch[1].length <= 2) {
            inGlossaryTable = isGlossary ? title === '统一用语' : title === 'Unified Terminology';
          }
        }
      }

      const termScanLine = ((isGlossary || isEnGlossary) && inGlossaryTable)
        ? stripGlossaryUnusedColumn(line)
        : line;
      if (!enDoc) {
        for (const term of BANNED_TERMS) {
          if (termScanLine.includes(term)) {
            errors.push({rule: 'banned-term', file: relFile, line: lineNo, detail: `禁用术语“${term}”`});
          }
        }
      }
      for (const check of PRIVACY_CHECKS) {
        if (check.test(line)) {
          errors.push({rule: 'privacy-path', file: relFile, line: lineNo, detail: `疑似本机或私有路径（${check.label}）`});
        }
      }
      if (line.includes('examples/雾港')) {
        errors.push({rule: 'legacy-path', file: relFile, line: lineNo, detail: '含旧示例路径“examples/雾港”'});
      }

      if (glossary) {
        const proseWithCode = stripUrlsAndLinkTargets(termScanLine);
        const proseUnquoted = stripNonProseUnquoted(termScanLine);
        const fullProseUnquoted = stripNonProseUnquoted(line);
        const isBlockquote = line.trim().startsWith('>');

        if (enDoc) {
          for (const entry of glossary.enPreferred) {
            if (entry.regex.test(proseUnquoted)) {
              errors.push({
                rule: 'glossary-preferred',
                file: relFile,
                line: lineNo,
                detail: `Deprecated term "${entry.bad}"; use "${entry.preferred}"`,
              });
            }
          }
          for (const entry of glossary.enForbidden) {
            if (entry.regex.test(proseUnquoted)) {
              errors.push({
                rule: 'glossary-forbidden',
                file: relFile,
                line: lineNo,
                detail: `Forbidden term "${entry.word}"`,
              });
            }
          }
          const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*$/);
          if (headingMatch) {
            const headingText = stripUrlsAndLinkTargets(headingMatch[1]).replace(INLINE_CODE_RE, '').trim();
            if (headingText.endsWith('.') || headingText.endsWith('!')) {
              errors.push({
                rule: 'format-punctuation',
                file: relFile,
                line: lineNo,
                detail: `Heading must not end with "." or "!": "${headingText}"`,
              });
            }
          }
          const enBangLine = fullProseUnquoted.replace(/<!--[^>]*-->/g, '').replace(/!(?=\[)/g, '');
          if (!isBlockquote && enBangLine.includes('!')) {
            errors.push({
              rule: 'format-punctuation',
              file: relFile,
              line: lineNo,
              detail: 'Exclamation mark "!" is not allowed in prose',
            });
          }
        } else {
          for (const entry of glossary.preferred) {
            if (proseUnquoted.includes(entry.bad)) {
              errors.push({
                rule: 'glossary-preferred',
                file: relFile,
                line: lineNo,
                detail: `废弃词「${entry.bad}」，请统一为「${entry.preferred}」`,
              });
            }
          }
          if (CN_CHAR_RE.test(proseUnquoted) && LOWERCASE_AGENT_RE.test(proseUnquoted)) {
            errors.push({
              rule: 'glossary-preferred',
              file: relFile,
              line: lineNo,
              detail: '正文中的「agent」请统一为「Agent」',
            });
          }
          for (const word of glossary.forbidden) {
            if (proseUnquoted.includes(word)) {
              errors.push({
                rule: 'glossary-forbidden',
                file: relFile,
                line: lineNo,
                detail: `禁用词「${word}」`,
              });
            }
          }

          const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*$/);
          if (headingMatch) {
            const headingText = stripUrlsAndLinkTargets(headingMatch[1]).replace(INLINE_CODE_RE, '').trim();
            if (headingText.endsWith('。')) {
              errors.push({
                rule: 'format-punctuation',
                file: relFile,
                line: lineNo,
                detail: `标题末尾不加句号：「${headingText}」`,
              });
            }
          }
          if (!isBlockquote && fullProseUnquoted.includes('！')) {
            errors.push({
              rule: 'format-punctuation',
              file: relFile,
              line: lineNo,
              detail: '正文禁用感叹号「！」',
            });
          }
          if (NESTED_COLON_RE.test(fullProseUnquoted)) {
            errors.push({
              rule: 'format-punctuation',
              file: relFile,
              line: lineNo,
              detail: '禁止冒号套冒号',
            });
          }
          const enumMatch =
            DIGIT_ENUM_COMMA_RE.exec(fullProseUnquoted)
            ?? ASCII_ENUM_COMMA_RE.exec(fullProseUnquoted)
            ?? CODE_ASCII_ENUM_COMMA_RE.exec(proseWithCode);
          if (enumMatch) {
            errors.push({
              rule: 'format-punctuation',
              file: relFile,
              line: lineNo,
              detail: `并列数字或外文应使用逗号而非顿号：「${enumMatch[0]}」`,
            });
          }
        }
      }

      const linkLine = line.replace(/`[^`]*`/g, '');
      for (const match of linkLine.matchAll(/!?\[[^\]]*\]\(([^)\r\n]+)\)/g)) {
        const cleaned = match[1].trim()
          .replace(/^<(.+)>$/, '$1')
          .replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, '')
          .trim();
        if (!cleaned || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(cleaned)) continue;

        linkCount += 1;
        const hashIdx = cleaned.indexOf('#');
        const rawFile = hashIdx === -1 ? cleaned : cleaned.slice(0, hashIdx);
        const rawAnchor = hashIdx === -1 ? '' : cleaned.slice(hashIdx + 1);
        if (hashIdx !== -1) anchorCount += 1;

        const decodedFile = safeDecode(rawFile);
        const targetAbs = decodedFile ? path.resolve(path.dirname(absFile), decodedFile) : absFile;

        let stat = null;
        if (decodedFile) {
          try { stat = await fs.stat(targetAbs); } catch { stat = null; }
          if (!stat) {
            errors.push({rule: 'broken-link', file: relFile, line: lineNo, detail: `失效相对链接：${cleaned}`});
            continue;
          }
        }
        if (hashIdx !== -1 && (!stat || stat.isFile()) && targetAbs.toLowerCase().endsWith('.md')) {
          const decodedAnchor = safeDecode(rawAnchor);
          const anchors = await getAnchorsForFile(targetAbs);
          if (!decodedAnchor || !anchors.has(decodedAnchor)) {
            errors.push({rule: 'broken-anchor', file: relFile, line: lineNo, detail: `失效锚点：${cleaned}`});
          }
        }
      }

      for (const tagMatch of linkLine.matchAll(/<(img|source)\b[^>]*>/gi)) {
        const tagName = tagMatch[1].toLowerCase();
        const tagText = tagMatch[0];
        const attrRe = tagName === 'img'
          ? /(?<![A-Za-z0-9_-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi
          : /(?<![A-Za-z0-9_-])srcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
        for (const attrMatch of tagText.matchAll(attrRe)) {
          const rawAttr = (attrMatch[1] ?? attrMatch[2] ?? attrMatch[3] ?? '').trim();
          const candidates = tagName === 'source'
            ? rawAttr.split(',').map(part => part.trim().split(/\s+/)[0] ?? '').filter(Boolean)
            : [rawAttr];
          for (const rawPath of candidates) {
            if (!rawPath || /^(?:https?:|mailto:|tel:|data:|javascript:|#)/i.test(rawPath)) continue;
            const cleanPath = rawPath.split(/[?#]/, 1)[0];
            if (!cleanPath) continue;
            assetCount += 1;
            const targetAbs = path.resolve(path.dirname(absFile), safeDecode(cleanPath));
            let stat = null;
            try { stat = await fs.stat(targetAbs); } catch { stat = null; }
            if (!stat || !stat.isFile()) {
              errors.push({rule: 'broken-asset', file: relFile, line: lineNo, detail: `失效静态资源：${rawPath}`});
            }
          }
        }
      }
    }
  }
  return {files, linkCount, anchorCount, assetCount, errors};
}

async function main(argv) {
  let json = false;
  let root = DEFAULT_ROOT;
  for (const arg of argv) {
    if (arg === '--json') json = true;
    else if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    else root = path.resolve(arg);
  }
  const result = await checkDocs(root);
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.errors.length === 0) {
    process.stdout.write(
      `check-docs: ${result.files.length} 个文件，${result.linkCount} 个相对链接，${result.anchorCount} 个锚点，${result.assetCount} 个静态资源，0 错误\n`,
    );
  } else {
    for (const err of result.errors) {
      process.stderr.write(`${err.rule} ${err.file}:${err.line} ${err.detail}\n`);
    }
    process.stderr.write(
      `check-docs: ${result.files.length} 个文件，${result.linkCount} 个相对链接，${result.anchorCount} 个锚点，${result.assetCount} 个静态资源，共 ${result.errors.length} 个错误\n`,
    );
  }
  return result.errors.length === 0 ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
