// 零 node:* 纯 JS 小说写作内核统一聚合入口。
export {
  NOVEL_FRONTMATTER_KEYS,
  NOVEL_STATUS_VALUES,
  NOVEL_NARRATIVE_ORDERS,
  normalizeNovelPath,
  parseNovelMarkdown,
  stringifyNovelMarkdown,
  orderFrontmatter,
  stripAuthorComments,
  extractAuthorComments,
  countNovelWords,
  compareNaturalSegment,
  compareNaturalPath,
  defaultTitleFromPath,
  scanNovelTree,
  findNovelChapter,
} from './novel-format.mjs';

export {
  stripNovelFromWorldFiles,
  compileNovelWorldbook,
  sanitizeNonPovProfileObject,
  extractChapterAnchor,
  resolveChapterSnapshot,
  buildNovelContext,
  checkNovelConsistency,
  buildNovelReviewPrompt,
} from './novel-engine.mjs';

export {
  buildNovelSyncPrompt,
  applyNovelSyncProposal,
  buildNovelPlaySeed,
  buildPlayToNovelDraft,
} from './novel-sync.mjs';

export {
  escapeXml,
  buildNovelExportModel,
  renderNovelMarkdown,
  renderNovelText,
  buildEpubDocumentEntries,
} from './novel-export.mjs';
