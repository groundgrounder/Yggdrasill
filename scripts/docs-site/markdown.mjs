/**
 * Pure node:* Markdown-to-HTML compiler and link/heading/asset extractor
 * for the offline Yggdrasill documentation visualization site.
 *
 * Heading anchor generation reuses slugifyHeading() from scripts/check-docs.mjs
 * so every cross-document #anchor matches the repository's doc gate verbatim.
 */

import path from 'node:path';
import {slugifyHeading} from '../check-docs.mjs';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

export function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function stripHtmlTags(html) {
  return String(html)
    .replace(/<\/?(?:br|p|div|li|tr|td|th|h[1-6]|blockquote|pre|hr|table|thead|tbody|ul|ol|details|summary|figure|figcaption)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/\s+([，。；：、！？）])/g, '$1')
    .replace(/（\s+/g, '（')
    .trim();
}

export function stripInlineMarkdown(raw) {
  return String(raw)
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function makeDocHash(docId, anchor = '') {
  const params = new URLSearchParams();
  params.set('doc', docId);
  if (anchor) params.set('sec', anchor);
  return `#${params.toString()}`;
}

function isExternalUrl(url) {
  return /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(url);
}

const DOCS_SITE_ROOT_URL = 'https://groundgrounder.github.io/Yggdrasill';
const DEFAULT_REPO_URL = 'https://github.com/groundgrounder/Yggdrasill';

const SPEC_DIAGRAMS = {
  'media/vis-flywheel-light.svg': {
    tag: '作品目录分工与写作、扮演双工作流联动（SillyTavern 角色卡导出为可选扩展）',
    linkLabel: '在架构沙盘中查看 →',
    target: '#view=sandbox&sub=workspace&focus=worldbook',
  },
  'media/vis-routing-light.svg': {
    tag: '单轮防剧透路由五道工序与三级创作规范继承顺序',
    linkLabel: '在架构沙盘中查看 →',
    target: '#view=sandbox&sub=workspace&step=seal',
  },
  'media/vis-layers-light.svg': {
    tag: '第 0–5 层世界书构筑审树门禁与三级局部修订范围',
    linkLabel: '在架构沙盘中查看 →',
    target: '#view=sandbox&sub=matrix',
  },
  'media/vis-flywheel-en-light.svg': {
    tag: 'Project directory layout and dual Writing and Roleplay workflows (SillyTavern export is optional)',
    linkLabel: 'View in Architecture Sandbox →',
    target: '#lang=en&view=sandbox&sub=workspace&focus=worldbook',
  },
  'media/vis-routing-en-light.svg': {
    tag: 'Five-step single-turn spoiler-free routing pipeline and three-level guideline inheritance',
    linkLabel: 'View in Architecture Sandbox →',
    target: '#lang=en&view=sandbox&sub=workspace&step=seal',
  },
  'media/vis-layers-en-light.svg': {
    tag: 'Layers 0–5 Worldbook authoring tree gate and three-tier scoped revision boundaries',
    linkLabel: 'View in Architecture Sandbox →',
    target: '#lang=en&view=sandbox&sub=matrix',
  },
};

function parseTagAttrs(tagText) {
  const attrs = {};
  for (const match of tagText.matchAll(/([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    attrs[match[1].toLowerCase()] = (match[2] ?? match[3] ?? match[4] ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }
  return attrs;
}

function normalizeRelPosix(fromDoc, rawRelPath) {
  const decoded = safeDecode(rawRelPath);
  if (!decoded) return fromDoc;
  const dir = path.posix.dirname(fromDoc);
  return path.posix.normalize(dir === '.' ? decoded : path.posix.join(dir, decoded));
}

function isTableDivider(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !/^:?-+:?$/.test(trimmed)) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell.trim()));
}

function splitTableRow(line) {
  let raw = line.trim();
  if (raw.startsWith('|')) raw = raw.slice(1);
  if (raw.endsWith('|') && !raw.endsWith('\\|')) raw = raw.slice(0, -1);
  const cells = [];
  let current = '';
  let inCode = false;
  let codeTicks = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && !inCode && i + 1 < raw.length && raw[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (i + run < raw.length && raw[i + run] === '`') run += 1;
      if (!inCode) {
        inCode = true;
        codeTicks = run;
      } else if (run === codeTicks) {
        inCode = false;
        codeTicks = 0;
      }
      current += '`'.repeat(run);
      i += run - 1;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(dividerLine) {
  return splitTableRow(dividerLine).map(cell => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function countIndent(line) {
  let count = 0;
  for (const ch of line) {
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

/**
 * Compile a single Markdown document into HTML and structured metadata.
 *
 * @param {string} docId POSIX path relative to repo root (e.g. "docs/05-路由.md")
 * @param {string} source Raw Markdown text
 * @param {object} ctx Shared compilation context
 * @param {Set<string>} ctx.docSet All valid repo doc IDs
 * @param {Map<string, string>} ctx.assetMap Map of repo asset path -> built relative path (e.g. "media/hero-light.svg")
 * @param {Map<string, string>} ctx.fileMap Map of repo non-md file path -> built relative path (e.g. "files/LICENSE")
 */
export function renderMarkdownDoc(docId, source, ctx) {
  const isEn = ctx.docLang === 'en';
  const ui = isEn
    ? {
      copy: 'Copy',
      copyAria: 'Copy code',
      detailsDefault: 'Details',
      jumpTo: text => `Jump to ${text}`,
      dataTable: 'Data table',
      langNavAria: 'Language',
    }
    : {
      copy: '复制',
      copyAria: '复制代码',
      detailsDefault: '展开详情',
      jumpTo: text => `跳转至 ${text}`,
      dataTable: '数据表',
      langNavAria: '语言切换',
    };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const seenAnchors = new Map();
  const usedAnchors = new Set();
  const headings = [];
  const docLinks = [];
  const assetRefs = [];
  const resolvedLinks = [];
  const plainChunks = [];

  function allocSlug(rawHeading) {
    const cleaned = rawHeading.replace(/\s+#+\s*$/, '').trim();
    const base = slugifyHeading(cleaned);
    let count = seenAnchors.get(base) ?? 0;
    let slug = count === 0 ? base : `${base}-${count}`;
    while (usedAnchors.has(slug)) {
      count += 1;
      slug = `${base}-${count}`;
    }
    seenAnchors.set(base, count + 1);
    usedAnchors.add(slug);
    return slug;
  }

  function resolveLinkTarget(rawUrl) {
    const cleaned = rawUrl.trim()
      .replace(/^<(.+)>$/, '$1')
      .replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, '')
      .trim();
    if (!cleaned) return {kind: 'empty', href: '#'};

    // In-site docs site URLs stay local so offline file:// browsing never leaves the bundle.
    if (cleaned === DOCS_SITE_ROOT_URL || cleaned.startsWith(`${DOCS_SITE_ROOT_URL}/`) || cleaned.startsWith(`${DOCS_SITE_ROOT_URL}#`)) {
      const rest = cleaned.slice(DOCS_SITE_ROOT_URL.length);
      const hashIdx = rest.indexOf('#');
      const sitePath = hashIdx === -1 ? rest : rest.slice(0, hashIdx);
      const siteHash = hashIdx === -1 ? '' : rest.slice(hashIdx + 1);
      if (sitePath === '' || sitePath === '/') {
        if (siteHash) {
          const params = new URLSearchParams(siteHash);
          const targetDoc = params.get('doc');
          if (targetDoc && ctx.docSet.has(targetDoc)) {
            const anchor = params.get('sec') ?? '';
            docLinks.push({to: targetDoc, anchor});
            resolvedLinks.push({raw: cleaned, from: docId, to: targetDoc, anchor, kind: 'doc'});
            return {kind: 'doc', docId: targetDoc, anchor, href: makeDocHash(targetDoc, anchor)};
          }
        } else {
          return {kind: 'site', href: '#view=sandbox'};
        }
      }
      return {kind: 'external', href: cleaned};
    }

    if (isExternalUrl(cleaned)) return {kind: 'external', href: cleaned};

    const hashIdx = cleaned.indexOf('#');
    const rawFile = hashIdx === -1 ? cleaned : cleaned.slice(0, hashIdx);
    const rawAnchor = hashIdx === -1 ? '' : cleaned.slice(hashIdx + 1);
    const decodedAnchor = safeDecode(rawAnchor);

    if (!rawFile) {
      resolvedLinks.push({raw: cleaned, from: docId, to: docId, anchor: decodedAnchor, kind: 'doc'});
      return {kind: 'doc', docId, anchor: decodedAnchor, href: makeDocHash(docId, decodedAnchor)};
    }

    const targetPath = normalizeRelPosix(docId, rawFile);
    if (ctx.docSet.has(targetPath)) {
      docLinks.push({to: targetPath, anchor: decodedAnchor});
      resolvedLinks.push({raw: cleaned, from: docId, to: targetPath, anchor: decodedAnchor, kind: 'doc'});
      return {kind: 'doc', docId: targetPath, anchor: decodedAnchor, href: makeDocHash(targetPath, decodedAnchor)};
    }
    // Root README.md and README.zh-CN.md stay on GitHub, outside the docs site.
    if (targetPath === 'README.md') {
      const repoUrl = ctx.repoUrl || DEFAULT_REPO_URL;
      const href = decodedAnchor ? `${repoUrl}#${decodedAnchor}` : repoUrl;
      resolvedLinks.push({raw: cleaned, from: docId, to: href, anchor: '', kind: 'external'});
      return {kind: 'external', href};
    }
    if (targetPath === 'README.zh-CN.md') {
      const repoUrl = ctx.repoUrl || DEFAULT_REPO_URL;
      const href = decodedAnchor
        ? `${repoUrl}/blob/main/${targetPath}#${decodedAnchor}`
        : `${repoUrl}/blob/main/${targetPath}`;
      resolvedLinks.push({raw: cleaned, from: docId, to: href, anchor: '', kind: 'external'});
      return {kind: 'external', href};
    }
    if (ctx.assetMap.has(targetPath)) {
      const built = ctx.assetMap.get(targetPath);
      assetRefs.push({repoPath: targetPath, builtPath: built});
      resolvedLinks.push({raw: cleaned, from: docId, to: targetPath, anchor: '', kind: 'asset'});
      return {kind: 'asset', href: built, repoPath: targetPath};
    }
    if (ctx.fileMap.has(targetPath)) {
      const built = ctx.fileMap.get(targetPath);
      resolvedLinks.push({raw: cleaned, from: docId, to: targetPath, anchor: '', kind: 'file'});
      return {kind: 'file', href: built, repoPath: targetPath};
    }
    resolvedLinks.push({raw: cleaned, from: docId, to: targetPath, anchor: decodedAnchor, kind: 'unknown'});
    return {kind: 'unknown', href: cleaned, repoPath: targetPath};
  }

  function resolveAssetSrc(rawPath) {
    const clean = rawPath.trim().split(/[?#]/, 1)[0];
    if (!clean || isExternalUrl(clean)) return {built: rawPath, repoPath: rawPath, external: true};
    const repoPath = normalizeRelPosix(docId, clean);
    const built = ctx.assetMap.get(repoPath) ?? clean;
    if (ctx.assetMap.has(repoPath)) {
      assetRefs.push({repoPath, builtPath: built});
    }
    return {built, repoPath, external: false};
  }

  function renderPictureHtml(rawInner, wrapperLink = null) {
    const sources = [...rawInner.matchAll(/<source\b[^>]*>/gi)].map(m => parseTagAttrs(m[0]));
    const imgMatch = rawInner.match(/<img\b[^>]*>/i);
    if (!imgMatch) return '';
    const imgAttrs = parseTagAttrs(imgMatch[0]);

    let darkRaw = '';
    let lightRaw = '';
    for (const s of sources) {
      const media = s.media ?? '';
      const src = (s.srcset ?? '').split(',')[0].trim().split(/\s+/)[0] ?? '';
      if (!src) continue;
      if (media.includes('dark')) darkRaw = src;
      else if (media.includes('light')) lightRaw = src;
    }
    const fallbackRaw = imgAttrs.src ?? lightRaw ?? darkRaw;
    if (!lightRaw) lightRaw = fallbackRaw;
    if (!darkRaw) darkRaw = fallbackRaw;

    const lightResolved = resolveAssetSrc(lightRaw);
    const darkResolved = resolveAssetSrc(darkRaw);
    const alt = imgAttrs.alt ?? '';
    const widthAttr = imgAttrs.width && !wrapperLink ? ` style="max-width:${escapeAttr(imgAttrs.width)}"` : '';

    const pictureHtml = [
      `<picture class="ygg-theme-picture" data-light-src="${escapeAttr(lightResolved.built)}" data-dark-src="${escapeAttr(darkResolved.built)}">`,
      `<source data-theme-source="dark" media="(prefers-color-scheme: dark)" srcset="${escapeAttr(darkResolved.built)}">`,
      `<source data-theme-source="light" media="(prefers-color-scheme: light)" srcset="${escapeAttr(lightResolved.built)}">`,
      `<img alt="${escapeAttr(alt)}" src="${escapeAttr(lightResolved.built)}" loading="lazy"${widthAttr}>`,
      '</picture>',
    ].join('');

    if (wrapperLink) {
      const target = resolveLinkTarget(wrapperLink);
      if (target.kind === 'doc') {
        const anchorAttr = target.anchor ? ` data-doc-anchor="${escapeAttr(target.anchor)}"` : '';
        return `<a class="readme-card-link" href="${escapeAttr(target.href)}" data-doc-link="${escapeAttr(target.docId)}"${anchorAttr}>${pictureHtml}</a>`;
      }
      if (target.kind === 'external') {
        return `<a class="readme-card-link" href="${escapeAttr(target.href)}" target="_blank" rel="noopener noreferrer">${pictureHtml}</a>`;
      }
      return `<a class="readme-card-link" href="${escapeAttr(target.href)}">${pictureHtml}</a>`;
    }
    const specDiagram = SPEC_DIAGRAMS[lightResolved.built];
    if (specDiagram) {
      return [
        '<figure class="spec-diagram">',
        pictureHtml,
        '<figcaption class="spec-foot">',
        `<span>${escapeHtml(specDiagram.tag)}</span>`,
        `<a href="${escapeAttr(specDiagram.target)}">${escapeHtml(specDiagram.linkLabel)}</a>`,
        '</figcaption>',
        '</figure>',
      ].join('');
    }
    return `<figure class="doc-figure">${pictureHtml}</figure>`;
  }

  function renderInline(text) {
    let out = '';
    let i = 0;

    while (i < text.length) {
      // Escaped ASCII punctuation
      if (text[i] === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|>~]/.test(text[i + 1])) {
        out += escapeHtml(text[i + 1]);
        i += 2;
        continue;
      }

      // Inline code span (supports multi-backtick spans)
      if (text[i] === '`') {
        let ticks = 1;
        while (i + ticks < text.length && text[i + ticks] === '`') ticks += 1;
        const fence = '`'.repeat(ticks);
        const closeIdx = text.indexOf(fence, i + ticks);
        if (closeIdx !== -1) {
          let code = text.slice(i + ticks, closeIdx);
          if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) {
            code = code.slice(1, -1);
          }
          out += `<code>${escapeHtml(code)}</code>`;
          i = closeIdx + ticks;
          continue;
        }
      }

      // Inline HTML line break <br> / <br/>
      if (/^<br\s*\/?>/i.test(text.slice(i))) {
        const m = text.slice(i).match(/^<br\s*\/?>/i);
        out += '<br>';
        i += m[0].length;
        continue;
      }

      // Markdown image ![alt](url)
      if (text[i] === '!' && text[i + 1] === '[') {
        const altEnd = text.indexOf(']', i + 2);
        if (altEnd !== -1 && text[altEnd + 1] === '(') {
          const parenEnd = findClosingParen(text, altEnd + 2);
          if (parenEnd !== -1) {
            const alt = text.slice(i + 2, altEnd);
            const rawUrl = text.slice(altEnd + 2, parenEnd);
            const resolved = resolveAssetSrc(rawUrl.trim().replace(/^<(.+)>$/, '$1').replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, ''));
            out += `<img class="doc-inline-img" alt="${escapeAttr(alt)}" src="${escapeAttr(resolved.built)}" loading="lazy">`;
            i = parenEnd + 1;
            continue;
          }
        }
      }

      // Markdown link [label](url)
      if (text[i] === '[') {
        const labelEnd = findClosingBracket(text, i + 1);
        if (labelEnd !== -1 && text[labelEnd + 1] === '(') {
          const parenEnd = findClosingParen(text, labelEnd + 2);
          if (parenEnd !== -1) {
            const labelRaw = text.slice(i + 1, labelEnd);
            const rawUrl = text.slice(labelEnd + 2, parenEnd);
            const target = resolveLinkTarget(rawUrl);
            const inner = renderInline(labelRaw);
            if (target.kind === 'doc') {
              const anchorAttr = target.anchor ? ` data-doc-anchor="${escapeAttr(target.anchor)}"` : '';
              out += `<a class="doc-link" href="${escapeAttr(target.href)}" data-doc-link="${escapeAttr(target.docId)}"${anchorAttr}>${inner}</a>`;
            } else if (target.kind === 'external') {
              out += `<a class="ext-link" href="${escapeAttr(target.href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
            } else if (target.kind === 'asset' || target.kind === 'file') {
              out += `<a class="file-link" href="${escapeAttr(target.href)}" target="_blank" rel="noopener">${inner}</a>`;
            } else {
              out += `<a class="doc-link" href="${escapeAttr(target.href)}">${inner}</a>`;
            }
            i = parenEnd + 1;
            continue;
          }
        }
      }

      // Strikethrough ~~...~~
      if (text[i] === '~' && text[i + 1] === '~') {
        const end = text.indexOf('~~', i + 2);
        if (end !== -1 && end > i + 2) {
          out += `<del>${renderInline(text.slice(i + 2, end))}</del>`;
          i = end + 2;
          continue;
        }
      }

      // Bold **...**
      if (text[i] === '*' && text[i + 1] === '*') {
        const end = text.indexOf('**', i + 2);
        if (end !== -1 && end > i + 2) {
          out += `<strong>${renderInline(text.slice(i + 2, end))}</strong>`;
          i = end + 2;
          continue;
        }
      }

      // Bold __...__ (avoid snake_case)
      if (text[i] === '_' && text[i + 1] === '_' && (i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]))) {
        const end = text.indexOf('__', i + 2);
        if (end !== -1 && end > i + 2) {
          out += `<strong>${renderInline(text.slice(i + 2, end))}</strong>`;
          i = end + 2;
          continue;
        }
      }

      // Italic *...*
      if (text[i] === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') {
        const end = text.indexOf('*', i + 1);
        if (end !== -1 && end > i + 1 && text[end - 1] !== ' ') {
          out += `<em>${renderInline(text.slice(i + 1, end))}</em>`;
          i = end + 1;
          continue;
        }
      }

      // Italic _..._ (word boundary safe so foo_bar_baz is preserved)
      if (text[i] === '_' && (i === 0 || !/[A-Za-z0-9_]/.test(text[i - 1])) && text[i + 1] && text[i + 1] !== ' ' && text[i + 1] !== '_') {
        let end = text.indexOf('_', i + 1);
        while (end !== -1 && end + 1 < text.length && /[A-Za-z0-9_]/.test(text[end + 1])) {
          end = text.indexOf('_', end + 1);
        }
        if (end !== -1 && end > i + 1 && text[end - 1] !== ' ') {
          out += `<em>${renderInline(text.slice(i + 1, end))}</em>`;
          i = end + 1;
          continue;
        }
      }

      out += escapeHtml(text[i]);
      i += 1;
    }
    return out;
  }

  function findClosingBracket(text, start) {
    let depth = 1;
    let inCode = false;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '\\') { i += 1; continue; }
      if (text[i] === '`') { inCode = !inCode; continue; }
      if (inCode) continue;
      if (text[i] === '[') depth += 1;
      else if (text[i] === ']') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  function findClosingParen(text, start) {
    let depth = 1;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '\\') { i += 1; continue; }
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  function renderCodeBlock(lang, codeText) {
    const safeLang = (lang || 'text').trim().split(/\s+/)[0] || 'text';
    plainChunks.push(codeText);
    return [
      `<div class="code-block" data-lang="${escapeAttr(safeLang)}">`,
      '<div class="code-block-bar">',
      `<span class="code-lang">${escapeHtml(safeLang)}</span>`,
      `<button type="button" class="code-copy" data-copy-code aria-label="${escapeAttr(ui.copyAria)}">${escapeHtml(ui.copy)}</button>`,
      '</div>',
      `<pre><code class="lang-${escapeAttr(safeLang)}">${escapeHtml(codeText)}</code></pre>`,
      '</div>',
    ].join('');
  }

  function renderBlocks(blockLines, startLineOffset = 0) {
    const html = [];
    let i = 0;

    while (i < blockLines.length) {
      const line = blockLines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
        const mark = fenceMatch[1];
        const lang = fenceMatch[2].trim();
        const codeLines = [];
        i += 1;
        while (i < blockLines.length) {
          const close = blockLines[i].match(/^\s*([`~]{3,})\s*$/);
          if (close && close[1][0] === mark[0] && close[1].length >= mark.length) {
            i += 1;
            break;
          }
          codeLines.push(blockLines[i]);
          i += 1;
        }
        html.push(renderCodeBlock(lang, codeLines.join('\n')));
        continue;
      }

      // Raw HTML <details> block
      if (/^<details(?:\s|>)/i.test(trimmed)) {
        let depth = 1;
        const innerLines = [];
        let summaryHtml = '';
        i += 1;
        while (i < blockLines.length && depth > 0) {
          const l = blockLines[i];
          const lt = l.trim();
          if (/^<details(?:\s|>)/i.test(lt)) depth += 1;
          else if (/^<\/details>/i.test(lt)) {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              break;
            }
          }
          const sumMatch = lt.match(/^<summary>([\s\S]*?)<\/summary>$/i);
          if (depth === 1 && !summaryHtml && sumMatch) {
            summaryHtml = renderInline(sumMatch[1].trim());
            plainChunks.push(stripInlineMarkdown(sumMatch[1]));
          } else {
            innerLines.push(l);
          }
          i += 1;
        }
        const innerHtml = renderBlocks(innerLines, startLineOffset);
        html.push(`<details class="doc-details"><summary>${summaryHtml || escapeHtml(ui.detailsDefault)}</summary><div class="doc-details-body">${innerHtml}</div></details>`);
        continue;
      }

      // Raw HTML <p align="center">...</p> or right-aligned language switcher block
      if (/^<p\b[^>]*>/i.test(trimmed)) {
        const blockBuf = [trimmed];
        while (i + 1 < blockLines.length && !/<\/p>\s*$/i.test(blockBuf[blockBuf.length - 1])) {
          i += 1;
          blockBuf.push(blockLines[i].trim());
        }
        i += 1;
        const rawHtml = blockBuf.join('\n');
        const langSwitchMatch = rawHtml.match(/^<p\s+align=["']right["']>\s*<sub>([\s\S]*?)<\/sub>\s*<\/p>\s*$/i);
        if (langSwitchMatch) {
          const parts = [];
          const tokenRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<b>([\s\S]*?)<\/b>/gi;
          for (const tm of langSwitchMatch[1].matchAll(tokenRe)) {
            if (tm[1] !== undefined) {
              const target = resolveLinkTarget(tm[1]);
              const label = stripHtmlTags(tm[2]);
              if (target.kind === 'doc') {
                const anchorAttr = target.anchor ? ` data-doc-anchor="${escapeAttr(target.anchor)}"` : '';
                parts.push(`<a class="doc-link" href="${escapeAttr(target.href)}" data-doc-link="${escapeAttr(target.docId)}"${anchorAttr}>${escapeHtml(label)}</a>`);
              } else if (target.kind === 'external') {
                parts.push(`<a class="ext-link" href="${escapeAttr(target.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
              } else {
                parts.push(`<a class="doc-link" href="${escapeAttr(target.href)}">${escapeHtml(label)}</a>`);
              }
            } else if (tm[3] !== undefined) {
              parts.push(`<span class="doc-lang-current" aria-current="true">${escapeHtml(stripHtmlTags(tm[3]))}</span>`);
            }
          }
          if (parts.length > 0) {
            html.push(`<nav class="doc-lang-switcher" aria-label="${escapeAttr(ui.langNavAria)}">${parts.join('<span class="doc-lang-sep" aria-hidden="true">·</span>')}</nav>`);
            continue;
          }
        }
        const linkedPictures = [...rawHtml.matchAll(/<a\b[^>]*href\s*=\s*"([^"]*)"[^>]*>\s*(<picture\b[\s\S]*?<\/picture>)\s*<\/a>/gi)];
        if (linkedPictures.length >= 2) {
          const cards = linkedPictures.map(m => renderPictureHtml(m[2], m[1])).join('');
          html.push(`<div class="readme-card-row">${cards}</div>`);
          continue;
        }
        const picMatch = rawHtml.match(/<picture\b[\s\S]*?<\/picture>/i);
        if (picMatch) {
          const hrefMatch = rawHtml.match(/<a\b[^>]*href\s*=\s*"([^"]*)"/i);
          const rendered = renderPictureHtml(picMatch[0], hrefMatch ? hrefMatch[1] : null);
          html.push(`<div class="doc-centered">${rendered}</div>`);
          continue;
        }
        html.push(`<p>${renderInline(rawHtml.replace(/^<p\b[^>]*>/i, '').replace(/<\/p>\s*$/i, '').trim())}</p>`);
        continue;
      }

      // Raw HTML <picture>...</picture> block
      if (/^<picture\b/i.test(trimmed)) {
        const picBuf = [trimmed];
        while (i + 1 < blockLines.length && !/<\/picture>/i.test(picBuf[picBuf.length - 1])) {
          i += 1;
          picBuf.push(blockLines[i].trim());
        }
        i += 1;
        html.push(renderPictureHtml(picBuf.join('\n')));
        continue;
      }

      // ATX heading
      const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const rawTitle = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
        const slug = allocSlug(rawTitle);
        const text = stripInlineMarkdown(rawTitle);
        headings.push({level, text, slug});
        plainChunks.push(text);
        const anchorHref = makeDocHash(docId, slug);
        const anchorBtn = level >= 2
          ? `<a class="heading-anchor" href="${escapeAttr(anchorHref)}" data-doc-link="${escapeAttr(docId)}" data-doc-anchor="${escapeAttr(slug)}" aria-label="${escapeAttr(ui.jumpTo(text))}">#</a>`
          : '';
        html.push(`<h${level} id="${escapeAttr(slug)}" data-heading-slug="${escapeAttr(slug)}">${renderInline(rawTitle)}${anchorBtn}</h${level}>`);
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^(?:---+|\*\*\*+|___+)\s*$/.test(trimmed)) {
        html.push('<hr class="doc-rule">');
        i += 1;
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < blockLines.length && /^\s*>\s?/.test(blockLines[i])) {
          qLines.push(blockLines[i].replace(/^\s*>\s?/, ''));
          i += 1;
        }
        html.push(`<blockquote class="doc-quote">${renderBlocks(qLines, startLineOffset)}</blockquote>`);
        continue;
      }

      // GFM Table
      if (line.includes('|') && i + 1 < blockLines.length && isTableDivider(blockLines[i + 1])) {
        const headerCells = splitTableRow(line);
        const aligns = parseTableAlignments(blockLines[i + 1]);
        i += 2;
        const bodyRows = [];
        while (i < blockLines.length) {
          const rowTrim = blockLines[i].trim();
          if (!rowTrim || !rowTrim.includes('|')) break;
          bodyRows.push(splitTableRow(blockLines[i]));
          i += 1;
        }
        plainChunks.push(headerCells.map(stripInlineMarkdown).join(' '));
        const ths = headerCells.map((cell, idx) => {
          const align = aligns[idx] ?? 'left';
          const style = align !== 'left' ? ` style="text-align:${align}"` : '';
          return `<th scope="col"${style}>${renderInline(cell)}</th>`;
        }).join('');
        const trs = bodyRows.map(cells => {
          plainChunks.push(cells.map(stripInlineMarkdown).join(' '));
          const tds = headerCells.map((_, idx) => {
            const align = aligns[idx] ?? 'left';
            const style = align !== 'left' ? ` style="text-align:${align}"` : '';
            return `<td${style}>${renderInline(cells[idx] ?? '')}</td>`;
          }).join('');
          return `<tr>${tds}</tr>`;
        }).join('');
        html.push(`<div class="table-wrapper" tabindex="0" role="region" aria-label="${escapeAttr(ui.dataTable)}"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }

      // List (unordered or ordered, supporting nested sublists)
      const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (listMatch) {
        const {html: listHtml, nextIndex} = parseList(blockLines, i);
        html.push(listHtml);
        i = nextIndex;
        continue;
      }

      // Paragraph (accumulate lines until blank line or block starter)
      const paraLines = [trimmed];
      i += 1;
      while (i < blockLines.length) {
        const next = blockLines[i];
        const nt = next.trim();
        if (!nt) break;
        if (/^(#{1,6})\s+/.test(next)) break;
        if (/^\s*(`{3,}|~{3,})/.test(next)) break;
        if (/^\s*>\s?/.test(next)) break;
        if (/^(?:---+|\*\*\*+|___+)\s*$/.test(nt)) break;
        if (/^<(?:details|picture|p\b)/i.test(nt)) break;
        if (/^(\s*)([-*+]|\d+[.)])\s+/.test(next)) break;
        if (next.includes('|') && i + 1 < blockLines.length && isTableDivider(blockLines[i + 1])) break;
        paraLines.push(nt);
        i += 1;
      }
      const paraRaw = paraLines.join(' ');
      plainChunks.push(stripInlineMarkdown(paraRaw));
      html.push(`<p>${renderInline(paraRaw)}</p>`);
    }
    return html.join('\n');
  }

  function parseList(blockLines, startIndex) {
    const firstMatch = blockLines[startIndex].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    const baseIndent = countIndent(firstMatch[1]);
    const isOrdered = /\d/.test(firstMatch[2]);
    const startNum = isOrdered ? Number.parseInt(firstMatch[2], 10) : 1;
    const tag = isOrdered ? 'ol' : 'ul';
    const items = [];
    let i = startIndex;

    while (i < blockLines.length) {
      const line = blockLines[i];
      if (!line.trim()) {
        // Peek ahead: if next non-blank line continues same list at >= baseIndent, keep going
        let j = i + 1;
        while (j < blockLines.length && !blockLines[j].trim()) j += 1;
        if (j < blockLines.length) {
          const nextM = blockLines[j].match(/^(\s*)([-*+]|\d+[.)])\s+/);
          if (nextM && countIndent(nextM[1]) === baseIndent && /\d/.test(nextM[2]) === isOrdered) {
            i = j;
            continue;
          }
          if (countIndent(blockLines[j]) > baseIndent) {
            i = j;
            continue;
          }
        }
        break;
      }

      const itemMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      const indent = countIndent(line);
      if (!itemMatch || indent !== baseIndent || /\d/.test(itemMatch[2]) !== isOrdered) {
        if (indent > baseIndent && items.length > 0) {
          items[items.length - 1].extraLines.push(line.slice(Math.min(line.length, baseIndent + 2)));
          i += 1;
          continue;
        }
        break;
      }

      items.push({textLines: [itemMatch[3]], extraLines: []});
      i += 1;

      while (i < blockLines.length) {
        const cont = blockLines[i];
        if (!cont.trim()) {
          let j = i + 1;
          while (j < blockLines.length && !blockLines[j].trim()) j += 1;
          if (j < blockLines.length && countIndent(blockLines[j]) > baseIndent) {
            items[items.length - 1].extraLines.push('');
            i += 1;
            continue;
          }
          break;
        }
        const contMatch = cont.match(/^(\s*)([-*+]|\d+[.)])\s+/);
        const contIndent = countIndent(cont);
        if (contMatch && contIndent === baseIndent && /\d/.test(contMatch[2]) === isOrdered) {
          break;
        }
        if (contMatch && contIndent > baseIndent) {
          items[items.length - 1].extraLines.push(cont);
          i += 1;
          continue;
        }
        if (contIndent > baseIndent) {
          if (items[items.length - 1].extraLines.length > 0) {
            items[items.length - 1].extraLines.push(cont);
          } else {
            items[items.length - 1].textLines.push(cont.trim());
          }
          i += 1;
          continue;
        }
        break;
      }
    }

    const body = items.map(item => {
      const leadRaw = item.textLines.join(' ');
      plainChunks.push(stripInlineMarkdown(leadRaw));
      let inner = renderInline(leadRaw);
      if (item.extraLines.length > 0) {
        const stripped = dedentLines(item.extraLines);
        inner += renderBlocks(stripped);
      }
      return `<li>${inner}</li>`;
    }).join('');
    const startAttr = isOrdered && startNum !== 1 ? ` start="${startNum}"` : '';
    return {html: `<${tag}${startAttr}>${body}</${tag}>`, nextIndex: i};
  }

  function dedentLines(rawLines) {
    let minIndent = Infinity;
    for (const l of rawLines) {
      if (!l.trim()) continue;
      minIndent = Math.min(minIndent, countIndent(l));
    }
    if (!Number.isFinite(minIndent) || minIndent <= 0) return rawLines;
    return rawLines.map(l => {
      if (!l.trim()) return '';
      let removed = 0;
      let idx = 0;
      while (idx < l.length && removed < minIndent) {
        if (l[idx] === ' ') { removed += 1; idx += 1; }
        else if (l[idx] === '\t') { removed += 2; idx += 1; }
        else break;
      }
      return l.slice(idx);
    });
  }

  const html = renderBlocks(lines);
  const plainText = plainChunks.join(' ').replace(/\s+/g, ' ').trim();
  const h1 = headings.find(h => h.level === 1);
  const title = h1 ? h1.text : path.posix.basename(docId, '.md');

  // Extract concise first-paragraph summary (skipping picture-only / badge-only blocks)
  const summaryMatch = html.match(/<p>(?!\s*<a class="readme-card-link")([\s\S]*?)<\/p>/);
  const rawSummary = summaryMatch ? stripHtmlTags(summaryMatch[1]) : '';
  let summary = rawSummary;
  if (rawSummary.length > 150) {
    const cut = rawSummary.slice(0, 150);
    const punct = isEn
      ? Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '))
      : Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'));
    if (punct >= 50) {
      summary = cut.slice(0, punct + 1).trim();
    } else if (isEn && cut.lastIndexOf(' ') >= 50) {
      summary = `${cut.slice(0, cut.lastIndexOf(' ')).trim()}…`;
    } else {
      summary = `${cut.trim()}…`;
    }
  }

  // Build section index chunks for search precision
  const sections = [];
  const htmlParts = html.split(/(?=<h[23]\s+id=")/);
  for (const part of htmlParts) {
    const hm = part.match(/^<h([23])\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/);
    if (!hm) continue;
    const slug = hm[2];
    const headingText = stripHtmlTags(hm[3].replace(/<a class="heading-anchor"[\s\S]*?<\/a>/, '')).trim();
    const bodyText = stripHtmlTags(part.slice(hm[0].length)).slice(0, 1200);
    sections.push({level: Number(hm[1]), slug, title: headingText, text: bodyText});
  }

  return {
    html,
    title,
    summary,
    headings,
    anchors: [...usedAnchors],
    docLinks,
    assetRefs,
    resolvedLinks,
    plainText,
    charCount: plainText.replace(/\s+/g, '').length,
    sections,
  };
}
