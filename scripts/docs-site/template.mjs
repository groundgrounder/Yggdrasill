/**
 * Generates the self-contained offline index.html shell for the Yggdrasill docs site.
 * Uses the architectural Swiss hairline grid layout with relative paths only so
 * file:// and subpath static hosting both work cleanly without external requests.
 */

import {escapeAttr, escapeHtml} from './markdown.mjs';

const ICON_MARK = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">'
  + '<rect x="1" y="1" width="4" height="4" fill="currentColor"/>'
  + '<rect x="6" y="1" width="4" height="4" fill="currentColor" fill-opacity="0.55"/>'
  + '<rect x="1" y="6" width="4" height="4" fill="currentColor" fill-opacity="0.8"/>'
  + '<rect x="6" y="6" width="4" height="4" fill="currentColor"/>'
  + '<rect x="6" y="11" width="4" height="4" fill="currentColor" fill-opacity="0.75"/>'
  + '</svg>';
const ICON_SEARCH = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICON_SUN = '<svg class="icon theme-icon-light" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>';
const ICON_MOON = '<svg class="icon theme-icon-dark" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"/></svg>';
const ICON_REPO = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65S8.93 17.38 9 18v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>';
const ICON_MENU = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
const ICON_CLOSE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

export function renderIndexHtml(meta) {
  const title = `${meta.title} 文档`;
  const repoUrl = escapeAttr(meta.repoUrl);
  const versionBadge = `v${escapeHtml(meta.version)}`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<script>
try {
  var _s = localStorage.getItem('ygg-docs-theme');
  if (_s === 'light' || _s === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = _s;
  }
} catch (e) {}
</script>
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
<a class="skip-link" id="skip-link" href="#main-content">跳至正文</a>

<header class="topbar" role="banner">
  <div class="topbar-brand">
    <button type="button" id="nav-drawer-open" class="ghost-icon mobile-nav-trigger" aria-label="打开文档目录" aria-expanded="false" aria-controls="nav-drawer">
      ${ICON_MENU}
    </button>
    <a class="brand-link" href="#doc=docs%2FREADME.md" id="brand-home">
      ${ICON_MARK}
      <span class="brand-name">${escapeHtml(meta.title)}</span>
    </a>
  </div>

  <div class="topbar-mid">
    <nav class="grid-tabs" id="primary-tabs" aria-label="主视图">
      <button type="button" class="grid-tab" id="tab-mode-read" data-mode="read" aria-pressed="true">文档阅读</button>
      <button type="button" class="grid-tab" id="tab-mode-sandbox" data-mode="sandbox" aria-pressed="false">架构沙盘</button>
    </nav>
    <span class="mono ver-badge">${versionBadge}</span>
  </div>

  <div class="topbar-right">
    <button type="button" id="search-open-btn" class="search-line" aria-label="搜索文档">
      <span class="search-line-lead">${ICON_SEARCH}<span class="search-line-text" id="search-line-text">搜索…</span></span>
      <kbd class="mono search-kbd" id="search-kbd">⌘K</kbd>
    </button>
    <button type="button" id="lang-toggle-btn" class="lang-toggle" aria-label="Switch to English" title="Switch to English">
      <span class="lang-opt" data-lang-opt="en">EN</span>
      <span class="lang-sep" aria-hidden="true">/</span>
      <span class="lang-opt" data-lang-opt="zh" data-active="true">中文</span>
    </button>
    <button type="button" id="theme-toggle-btn" class="ghost-icon" aria-label="切换明暗主题" title="切换明暗主题">
      ${ICON_MOON}
      ${ICON_SUN}
    </button>
    <a class="ghost-icon repo-link" id="repo-link" href="${repoUrl}" target="_blank" rel="noopener noreferrer" title="代码仓库" aria-label="代码仓库">
      ${ICON_REPO}
    </a>
  </div>
</header>

<main id="main-content" class="app-main">
  <section id="read-view" class="grid-read" aria-label="文档阅读">
    <aside class="col-nav" id="read-nav" aria-label="章节导航"></aside>
    <div class="col-main">
      <article class="article" id="read-article">
        <nav class="doc-breadcrumb" id="doc-breadcrumb" aria-label="当前位置" hidden></nav>
        <details class="doc-details doc-inline-toc" id="doc-inline-toc" hidden>
          <summary id="inline-toc-summary">本页目录</summary>
          <div class="doc-details-body doc-inline-toc-body" id="doc-inline-toc-body"></div>
        </details>
        <div class="doc-prose" id="doc-prose"></div>
        <footer class="doc-foot">
          <div class="doc-foot-meta mono" id="doc-foot-meta"></div>
          <nav class="doc-pager" id="doc-pager" aria-label="前后篇导航"></nav>
        </footer>
      </article>
    </div>
    <aside class="col-toc" id="read-outline" aria-label="本页目录">
      <div class="toc-sticky">
        <p class="toc-head" id="toc-head">本页目录</p>
        <nav id="outline-toc" class="outline-toc" aria-label="本页章节"></nav>
      </div>
    </aside>
  </section>

  <section id="sandbox-view" class="grid-sandbox" aria-label="架构沙盘" hidden>
    <div class="sandbox-subbar">
      <div class="sandbox-tablist" id="sandbox-tablist" role="tablist" aria-label="沙盘视图">
        <button type="button" role="tab" class="subtab-btn" id="tab-workspace" data-subview="workspace" aria-selected="true">作品与路由</button>
        <button type="button" role="tab" class="subtab-btn" id="tab-matrix" data-subview="matrix" aria-selected="false">命令与技能</button>
      </div>
      <span class="mono sandbox-hint" id="sandbox-hint" aria-live="polite">点击工序或目录模块查看读写契约</span>
    </div>

    <div id="panel-workspace" role="tabpanel" aria-labelledby="tab-workspace">
      <div class="rail-box">
        <div class="rail-steps" id="rail-steps"></div>
        <div class="rail-detail">
          <div class="rail-dirs" id="rail-dirs"></div>
          <div class="rail-insp" id="rail-insp"></div>
        </div>
      </div>
    </div>

    <div id="panel-matrix" role="tabpanel" aria-labelledby="tab-matrix" hidden>
      <div class="matrix-wrap">
        <div class="filter-pills" id="matrix-filters" role="group" aria-label="板块筛选"></div>
        <div class="matrix-section">
          <h2 class="directory-section-title" id="matrix-cmd-heading">命令行工具</h2>
          <div class="dir-table-wrap">
            <table class="dir-table" aria-labelledby="matrix-cmd-heading">
              <thead>
                <tr>
                  <th scope="col" id="th-cmd-name">命令</th>
                  <th scope="col" id="th-cmd-desc">职责说明</th>
                  <th scope="col" id="th-cmd-skills">关联技能</th>
                  <th scope="col" id="th-cmd-ref">参考</th>
                </tr>
              </thead>
              <tbody id="matrix-commands"></tbody>
            </table>
          </div>
        </div>
        <div class="matrix-section">
          <h2 class="directory-section-title" id="matrix-skill-heading">官方技能集（yggdrasill-skills ${escapeHtml(meta.skillsTag)}）</h2>
          <div class="dir-table-wrap">
            <table class="dir-table dir-table-skills" aria-labelledby="matrix-skill-heading">
              <thead>
                <tr>
                  <th scope="col" id="th-skill-name">技能</th>
                  <th scope="col" id="th-skill-desc">职责说明</th>
                  <th scope="col" id="th-skill-cmds">关联命令</th>
                  <th scope="col" id="th-skill-entry">入口</th>
                </tr>
              </thead>
              <tbody id="matrix-skills"></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </section>
</main>

<dialog id="search-dialog" class="search-dialog" closedby="any" aria-labelledby="search-dialog-title">
  <div class="search-dialog-inner">
    <div class="search-input-row">
      ${ICON_SEARCH}
      <h1 id="search-dialog-title" class="visually-hidden">搜索文档</h1>
      <input type="search" id="search-input" class="search-input" placeholder="搜索文档、章节、命令或关键词…" autocomplete="off" spellcheck="false" autofocus>
      <button type="button" id="search-close-btn" class="ghost-icon search-close-btn" aria-label="关闭搜索">${ICON_CLOSE}</button>
    </div>
    <div class="search-results" id="search-results" role="listbox" aria-label="搜索结果"></div>
    <div class="search-footer mono" id="search-footer">
      <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
      <span><kbd>Enter</kbd> 打开</span>
      <span><kbd>Esc</kbd> 关闭</span>
    </div>
  </div>
</dialog>

<dialog id="nav-drawer" class="drawer" aria-label="章节导航">
  <div class="drawer-scroller">
    <div class="drawer-sheet">
      <div class="drawer-head">
        <span class="drawer-title" id="drawer-title">文档目录</span>
        <button type="button" id="nav-drawer-close" class="ghost-icon" aria-label="关闭目录" autofocus>${ICON_CLOSE}</button>
      </div>
      <nav id="drawer-nav-body" class="drawer-nav-body" aria-label="移动章节导航"></nav>
    </div>
  </div>
</dialog>

<noscript>
  <div class="noscript-banner">请启用 JavaScript 以浏览文档阅读界面、架构沙盘与离线全文搜索。</div>
</noscript>

<script src="assets/site-data.js"></script>
<script src="assets/site-app.js"></script>
</body>
</html>
`;
}
