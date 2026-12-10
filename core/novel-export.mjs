// 零 node:* 纯 JS 小说多格式导出模型与渲染器（MD / TXT / EPUB 3 XHTML 内容生成）。
import {findNovelChapter, normalizeNovelPath, stripAuthorComments, countNovelWords} from './novel-format.mjs';
import {isText} from './utils.mjs';

export function escapeXml(text) {
  return String(text ?? '')
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function cleanChapterForExport(chapter) {
  if (chapter.isMultiScene && chapter.scenes.length > 0) {
    const scenes = chapter.scenes.map(scene => ({
      path: scene.path,
      title: scene.title,
      body: stripAuthorComments(scene.body),
    }));
    const body = scenes.map(scene => scene.body).filter(Boolean).join('\n\n');
    return {
      path: chapter.path,
      title: chapter.title,
      body,
      words: countNovelWords(body),
      isMultiScene: true,
      scenes,
    };
  }
  const body = stripAuthorComments(chapter.body);
  return {
    path: chapter.path,
    title: chapter.title,
    body,
    words: countNovelWords(body),
    isMultiScene: false,
    scenes: [],
  };
}

function buildMainSections(novelTree) {
  const sections = [];
  let rootBucket = null;
  const flushRoot = () => {
    if (rootBucket && rootBucket.chapters.length > 0) sections.push(rootBucket);
    rootBucket = null;
  };
  for (const item of novelTree.mainItems ?? []) {
    if (item.kind === 'volume') {
      flushRoot();
      const chapters = item.chapters.map(cleanChapterForExport);
      if (chapters.length > 0) {
        sections.push({
          id: item.path,
          kind: 'volume',
          title: item.title,
          subtitle: isText(item.meta?.简介) ? item.meta.简介.trim() : '',
          chapters,
        });
      }
    } else {
      if (!rootBucket) {
        rootBucket = {id: 'main', kind: 'main', title: '', subtitle: '', chapters: []};
      }
      rootBucket.chapters.push(cleanChapterForExport(item));
    }
  }
  flushRoot();
  return sections;
}

function buildBranchSection(branch) {
  return {
    id: branch.path,
    kind: 'branch',
    branchId: branch.id,
    title: `番外 · ${branch.title}`,
    subtitle: isText(branch.meta?.简介) ? branch.meta.简介.trim() : '',
    chapters: branch.chapters.map(cleanChapterForExport),
  };
}

export function buildNovelExportModel(novelTree, {scope = 'main'} = {}) {
  if (!novelTree || typeof novelTree !== 'object') {
    throw new Error('缺少已扫描的小说目录树');
  }
  const normalizedScope = String(scope ?? 'main').trim() || 'main';
  const book = novelTree.book ?? {};
  const meta = {
    title: isText(book.书名) ? book.书名.trim() : '未命名作品',
    author: isText(book.作者) ? book.作者.trim() : '',
    description: isText(book.简介) ? book.简介.trim() : '',
    language: isText(book.导出?.语言) ? book.导出.语言.trim() : 'zh-CN',
    scope: normalizedScope,
  };

  const sections = [];
  if (normalizedScope === 'main') {
    sections.push(...buildMainSections(novelTree));
  } else if (normalizedScope === 'all') {
    sections.push(...buildMainSections(novelTree));
    for (const branch of novelTree.branches ?? []) {
      const section = buildBranchSection(branch);
      if (section.chapters.length > 0) sections.push(section);
    }
  } else if (normalizedScope.startsWith('branch:')) {
    const branchId = normalizedScope.slice('branch:'.length).trim();
    const branch = (novelTree.branches ?? []).find(item => item.id === branchId);
    if (!branch) throw new Error(`找不到番外支线：${branchId}`);
    sections.push(buildBranchSection(branch));
  } else if (normalizedScope.startsWith('chapter:')) {
    const targetPath = normalizeNovelPath(normalizedScope.slice('chapter:'.length).trim());
    const chapter = findNovelChapter(novelTree, targetPath);
    if (!chapter) throw new Error(`找不到指定章节：${targetPath}`);
    sections.push({
      id: chapter.path,
      kind: 'chapter',
      title: '',
      subtitle: '',
      chapters: [cleanChapterForExport(chapter)],
    });
  } else {
    throw new Error(`不支持的导出范围：${normalizedScope}（支持 main、all、branch:<ID>、chapter:<相对路径>）`);
  }

  const flatChapters = [];
  let seq = 1;
  for (const section of sections) {
    for (const chapter of section.chapters) {
      flatChapters.push({
        index: seq++,
        id: `ch-${String(seq - 1).padStart(4, '0')}`,
        sectionTitle: section.title,
        sectionKind: section.kind,
        ...chapter,
      });
    }
  }
  const scenes = flatChapters.reduce((sum, ch) => sum + (ch.isMultiScene ? ch.scenes.length : 1), 0);
  const words = flatChapters.reduce((sum, ch) => sum + ch.words, 0);

  return {
    meta,
    sections,
    flatChapters,
    stats: {
      sections: sections.length,
      chapters: flatChapters.length,
      scenes,
      words,
    },
  };
}

export function renderNovelMarkdown(model) {
  const lines = [`# ${model.meta.title}`];
  if (model.meta.author) lines.push('', `作者：${model.meta.author}`);
  if (model.meta.description) lines.push('', `> ${model.meta.description.replace(/\n/gu, '\n> ')}`);

  for (const section of model.sections) {
    const hasSectionTitle = Boolean(section.title);
    if (hasSectionTitle) {
      lines.push('', `## ${section.title}`);
      if (section.subtitle) lines.push('', `> ${section.subtitle.replace(/\n/gu, '\n> ')}`);
    }
    const chapterHeading = hasSectionTitle ? '###' : '##';
    const sceneHeading = hasSectionTitle ? '####' : '###';
    for (const chapter of section.chapters) {
      lines.push('', `${chapterHeading} ${chapter.title}`);
      if (chapter.isMultiScene && chapter.scenes.length > 0) {
        for (const scene of chapter.scenes) {
          lines.push('', `${sceneHeading} ${scene.title}`);
          if (scene.body) lines.push('', scene.body);
        }
      } else if (chapter.body) {
        lines.push('', chapter.body);
      }
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function stripInlineMarkdown(text) {
  return String(text ?? '')
    .replace(/^#{1,6}\s+/gmu, '')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/__([^_]+)__/gu, '$1')
    .replace(/\*([^*]+)\*/gu, '$1')
    .replace(/~~([^~]+)~~/gu, '$1')
    .replace(/`([^`]+)`/gu, '$1');
}

export function renderNovelText(model) {
  const lines = [model.meta.title];
  if (model.meta.author) lines.push(`作者：${model.meta.author}`);
  if (model.meta.description) lines.push('', model.meta.description);

  for (const section of model.sections) {
    if (section.title) {
      lines.push('', `========== ${section.title} ==========`);
      if (section.subtitle) lines.push(section.subtitle);
    }
    for (const chapter of section.chapters) {
      lines.push('', chapter.title, '');
      if (chapter.isMultiScene && chapter.scenes.length > 0) {
        for (let i = 0; i < chapter.scenes.length; i++) {
          const scene = chapter.scenes[i];
          if (i > 0) lines.push('', '---', '');
          if (scene.title) lines.push(`【${scene.title}】`, '');
          if (scene.body) lines.push(stripInlineMarkdown(scene.body));
        }
      } else if (chapter.body) {
        lines.push(stripInlineMarkdown(chapter.body));
      }
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/gu, '\n\n').trimEnd()}\n`;
}

function bodyToXhtmlParagraphs(body) {
  const blocks = String(body ?? '').split(/\n{2,}/u).map(b => b.trim()).filter(Boolean);
  const out = [];
  for (const block of blocks) {
    if (/^[-*_]{3,}$/u.test(block)) {
      out.push('    <hr class="scene-break"/>');
      continue;
    }
    const headingMatch = block.match(/^(#{1,4})\s+(.+)$/u);
    if (headingMatch) {
      const level = Math.min(6, headingMatch[1].length + 2);
      out.push(`    <h${level}>${escapeXml(headingMatch[2].trim())}</h${level}>`);
      continue;
    }
    const lines = block.split('\n').map(line => escapeXml(stripInlineMarkdown(line.trim()))).filter(Boolean);
    if (lines.length) {
      out.push(`    <p>${lines.join('<br/>')}</p>`);
    }
  }
  return out.join('\n');
}

export function buildEpubDocumentEntries(model, {bookId = 'urn:yggdrasill:novel', modifiedIso = '2026-01-01T00:00:00Z'} = {}) {
  if (!model.flatChapters.length) throw new Error('没有可导出的章节，无法生成 EPUB');
  const lang = escapeXml(model.meta.language || 'zh-CN');
  const title = escapeXml(model.meta.title);
  const author = escapeXml(model.meta.author || '佚名');
  const description = escapeXml(model.meta.description || '');
  const modified = String(modifiedIso).replace(/\.\d+Z$/u, 'Z');

  const entries = [];
  entries.push({name: 'mimetype', content: 'application/epub+zip', store: true});
  entries.push({
    name: 'META-INF/container.xml',
    content: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
      '  <rootfiles>',
      '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>',
      '  </rootfiles>',
      '</container>',
      '',
    ].join('\n'),
  });

  const css = [
    'body { font-family: serif; line-height: 1.8; margin: 1.2em; color: #1f1f1f; }',
    'h1, h2, h3 { font-weight: 600; line-height: 1.4; }',
    'h1.chapter-title { margin-top: 1.2em; margin-bottom: 1em; }',
    'p.section-label { font-size: 0.9em; color: #666; margin-bottom: 0.3em; }',
    'p { text-indent: 2em; margin: 0.6em 0; }',
    'hr.scene-break { border: none; border-top: 1px solid #ccc; margin: 1.4em auto; width: 40%; }',
    '',
  ].join('\n');
  entries.push({name: 'OEBPS/style.css', content: css});

  const manifestItems = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '    <item id="css" href="style.css" media-type="text/css"/>',
  ];
  const spineItems = [];
  const navItems = [];
  const ncxPoints = [];

  for (const ch of model.flatChapters) {
    const fileName = `${ch.id}.xhtml`;
    const chTitle = escapeXml(ch.title);
    const sectionHeader = ch.sectionTitle
      ? `    <p class="section-label">${escapeXml(ch.sectionTitle)}</p>\n`
      : '';
    let contentHtml = '';
    if (ch.isMultiScene && ch.scenes.length > 0) {
      contentHtml = ch.scenes
        .map(scene => [
          `    <section>`,
          `      <h2>${escapeXml(scene.title)}</h2>`,
          bodyToXhtmlParagraphs(scene.body),
          `    </section>`,
        ].join('\n'))
        .join('\n');
    } else {
      contentHtml = bodyToXhtmlParagraphs(ch.body);
    }
    const xhtml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE html>',
      `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}" lang="${lang}">`,
      '  <head>',
      '    <meta charset="UTF-8"/>',
      `    <title>${chTitle}</title>`,
      '    <link rel="stylesheet" type="text/css" href="style.css"/>',
      '  </head>',
      '  <body>',
      `${sectionHeader}    <h1 class="chapter-title">${chTitle}</h1>`,
      contentHtml,
      '  </body>',
      '</html>',
      '',
    ].join('\n');
    entries.push({name: `OEBPS/${fileName}`, content: xhtml});
    manifestItems.push(`    <item id="${ch.id}" href="${fileName}" media-type="application/xhtml+xml"/>`);
    spineItems.push(`    <itemref idref="${ch.id}"/>`);
    const label = ch.sectionTitle ? `${escapeXml(ch.sectionTitle)} · ${chTitle}` : chTitle;
    navItems.push(`        <li><a href="${fileName}">${label}</a></li>`);
    ncxPoints.push([
      `    <navPoint id="navPoint-${ch.index}" playOrder="${ch.index}">`,
      `      <navLabel><text>${label}</text></navLabel>`,
      `      <content src="${fileName}"/>`,
      '    </navPoint>',
    ].join('\n'));
  }

  const navXhtml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">`,
    '  <head>',
    '    <meta charset="UTF-8"/>',
    `    <title>${title} - 目录</title>`,
    '    <link rel="stylesheet" type="text/css" href="style.css"/>',
    '  </head>',
    '  <body>',
    '    <nav epub:type="toc" id="toc">',
    `      <h1>${title}</h1>`,
    '      <ol>',
    ...navItems,
    '      </ol>',
    '    </nav>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
  entries.push({name: 'OEBPS/nav.xhtml', content: navXhtml});

  const tocNcx = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
    '  <head>',
    `    <meta name="dtb:uid" content="${escapeXml(bookId)}"/>`,
    '    <meta name="dtb:depth" content="1"/>',
    '    <meta name="dtb:totalPageCount" content="0"/>',
    '    <meta name="dtb:maxPageNumber" content="0"/>',
    '  </head>',
    `  <docTitle><text>${title}</text></docTitle>`,
    '  <navMap>',
    ...ncxPoints,
    '  </navMap>',
    '</ncx>',
    '',
  ].join('\n');
  entries.push({name: 'OEBPS/toc.ncx', content: tocNcx});

  const contentOpf = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">',
    '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `    <dc:identifier id="bookid">${escapeXml(bookId)}</dc:identifier>`,
    `    <dc:title>${title}</dc:title>`,
    `    <dc:language>${lang}</dc:language>`,
    `    <dc:creator>${author}</dc:creator>`,
    ...(description ? [`    <dc:description>${description}</dc:description>`] : []),
    `    <meta property="dcterms:modified">${escapeXml(modified)}</meta>`,
    '  </metadata>',
    '  <manifest>',
    ...manifestItems,
    '  </manifest>',
    '  <spine toc="ncx">',
    ...spineItems,
    '  </spine>',
    '</package>',
    '',
  ].join('\n');
  entries.push({name: 'OEBPS/content.opf', content: contentOpf});

  return entries;
}
