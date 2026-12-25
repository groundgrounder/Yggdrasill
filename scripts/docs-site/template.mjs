/**
 * Generates the self-contained offline index.html shell for the Yggdrasill docs site.
 * Uses only relative asset paths so file:// and any subpath static host both work.
 */

import {escapeAttr, escapeHtml} from './markdown.mjs';

const ICON_SEARCH = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICON_SUN = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>';
const ICON_MOON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"/></svg>';
const ICON_SYSTEM = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4"/></svg>';
const ICON_REPO = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65S8.93 17.38 9 18v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>';
const ICON_MENU = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
const ICON_CLOSE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

export function renderIndexHtml(meta) {
  const title = `${meta.title} 文档`;
  const repoUrl = escapeAttr(meta.repoUrl);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<script>
try {
  var _t = localStorage.getItem('ygg-docs-theme');
  if (_t === 'light' || _t === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = _t;
    document.documentElement.dataset.themePref = _t;
    document.documentElement.dataset.resolvedTheme = _t;
  } else {
    document.documentElement.dataset.themePref = 'system';
    document.documentElement.dataset.resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
} catch (e) {
  document.documentElement.dataset.themePref = 'system';
  document.documentElement.dataset.resolvedTheme = 'light';
}
</script>
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
<a class="skip-link" href="#main-content">跳至正文</a>

<header class="topbar" role="banner">
  <div class="topbar-left">
    <button type="button" id="nav-drawer-open" class="icon-btn mobile-nav-trigger" aria-label="打开文档目录" aria-expanded="false" aria-controls="nav-drawer" hidden>
      ${ICON_MENU}
    </button>
    <a class="brand-link" href="#view=atlas&amp;sub=map" id="brand-home">
      <span class="brand-name">${escapeHtml(meta.title)}</span>
      <span class="brand-tag">文档</span>
    </a>
  </div>

  <div class="topbar-center">
    <div class="segmented mode-switch" role="group" aria-label="视图模式">
      <button type="button" class="seg-btn" data-mode="atlas" aria-pressed="true">结构图谱</button>
      <button type="button" class="seg-btn" data-mode="read" aria-pressed="false">文档阅读</button>
    </div>
    <button type="button" id="search-open-btn" class="search-trigger" aria-label="搜索文档">
      ${ICON_SEARCH}
      <span class="search-trigger-label">搜索</span>
      <kbd class="search-kbd" id="search-kbd">/</kbd>
    </button>
  </div>

  <div class="topbar-right">
    <div class="segmented theme-switch" role="group" aria-label="界面主题">
      <button type="button" class="seg-btn seg-icon-btn" data-theme-choice="light" aria-pressed="false" title="暖纸亮色" aria-label="暖纸亮色">
        ${ICON_SUN}<span class="theme-label">亮色</span>
      </button>
      <button type="button" class="seg-btn seg-icon-btn" data-theme-choice="dark" aria-pressed="false" title="深炭暗色" aria-label="深炭暗色">
        ${ICON_MOON}<span class="theme-label">暗色</span>
      </button>
      <button type="button" class="seg-btn seg-icon-btn" data-theme-choice="system" aria-pressed="true" title="跟随系统" aria-label="跟随系统">
        ${ICON_SYSTEM}<span class="theme-label">系统</span>
      </button>
    </div>
    <button type="button" id="theme-cycle-btn" class="icon-btn theme-cycle-btn" title="切换主题" aria-label="切换主题">
      ${ICON_SYSTEM}
    </button>
    <a class="icon-btn repo-link" href="${repoUrl}" target="_blank" rel="noopener noreferrer" title="代码仓库" aria-label="代码仓库">
      ${ICON_REPO}
    </a>
  </div>
</header>

<main id="main-content" class="app-main">
  <section id="atlas-view" class="atlas-view" aria-label="结构图谱">
    <div class="atlas-subbar">
      <div class="subtab-list" role="tablist" aria-label="图谱子视图">
        <button type="button" role="tab" class="subtab-btn" id="tab-map" data-subview="map" aria-selected="true">文档星图</button>
        <button type="button" role="tab" class="subtab-btn" id="tab-sandbox" data-subview="sandbox" aria-selected="false">作品沙盘</button>
        <button type="button" role="tab" class="subtab-btn" id="tab-matrix" data-subview="matrix" aria-selected="false">命令矩阵</button>
      </div>
      <div class="atlas-stats" id="atlas-stats" aria-live="polite"></div>
    </div>

    <div id="panel-map" class="atlas-panel" role="tabpanel" aria-labelledby="tab-map">
      <div class="map-toolbar">
        <div class="route-strip" id="route-strip" role="group" aria-label="阅读路线"></div>
        <button type="button" id="route-clear-btn" class="ghost-btn" hidden>清除路线</button>
      </div>
      <div class="split-workspace">
        <div class="map-canvas-column">
          <div class="star-map-viewport" id="star-map-viewport" tabindex="0" role="region" aria-label="文档引用星图">
            <div id="star-map-host"></div>
          </div>
          <p class="map-hint" id="map-hint">悬停或聚焦节点查看上下游引用，点击节点在右侧查看摘要与章节入口。</p>
          <div class="mobile-node-index" id="mobile-node-index" aria-label="文档索引"></div>
        </div>
        <aside class="inspector-panel" id="map-inspector" aria-label="文档详情"></aside>
      </div>
    </div>

    <div id="panel-sandbox" class="atlas-panel" role="tabpanel" aria-labelledby="tab-sandbox" hidden>
      <div class="split-workspace sandbox-workspace">
        <div class="sandbox-canvas-column">
          <div class="sandbox-section">
            <div class="sandbox-head">
              <h1 class="section-heading">作品目录结构</h1>
              <div class="legend-row" aria-label="图例">
                <span class="legend-item"><span class="legend-dot dot-engine"></span>核心引擎</span>
                <span class="legend-item"><span class="legend-dot dot-creative"></span>独立创作</span>
                <span class="legend-item"><span class="legend-dot dot-export"></span>可选导出</span>
              </div>
            </div>
            <div class="module-grid" id="sandbox-modules"></div>
          </div>
          <div class="sandbox-section">
            <div class="sandbox-head">
              <h2 class="section-heading">单轮路由工序</h2>
            </div>
            <div class="pipeline-strip" id="routing-pipeline"></div>
          </div>
        </div>
        <aside class="inspector-panel" id="sandbox-inspector" aria-label="模块详情"></aside>
      </div>
    </div>

    <div id="panel-matrix" class="atlas-panel" role="tabpanel" aria-labelledby="tab-matrix" hidden>
      <div class="matrix-toolbar">
        <div class="filter-strip" id="matrix-filters" role="group" aria-label="板块筛选"></div>
        <div class="matrix-summary" id="matrix-summary"></div>
      </div>
      <div class="matrix-section">
        <h2 class="section-heading" id="matrix-cmd-heading">ygg 命令</h2>
        <div class="matrix-grid" id="matrix-commands"></div>
      </div>
      <div class="matrix-section">
        <h2 class="section-heading" id="matrix-skill-heading">官方技能</h2>
        <div class="matrix-grid" id="matrix-skills"></div>
      </div>
    </div>
  </section>

  <section id="read-view" class="read-view" aria-label="文档阅读" hidden>
    <aside class="read-nav" id="read-nav" aria-label="文档导航"></aside>
    <div class="read-paper-wrap">
      <article class="read-paper" id="read-article">
        <div class="doc-meta-bar" id="doc-meta-bar"></div>
        <div class="doc-prose" id="doc-prose"></div>
        <nav class="doc-pager" id="doc-pager" aria-label="前后篇导航"></nav>
      </article>
    </div>
    <aside class="read-outline" id="read-outline" aria-label="本页大纲">
      <div class="outline-inner">
        <div class="outline-actions">
          <button type="button" id="locate-in-graph-btn" class="ghost-btn full-width-btn">在文档星图中查看</button>
        </div>
        <div class="outline-block">
          <h2 class="outline-title">本页大纲</h2>
          <nav id="outline-toc" class="outline-toc" aria-label="本页章节"></nav>
        </div>
        <div class="outline-block" id="outline-relations-block">
          <h2 class="outline-title">关联文档</h2>
          <div id="outline-relations" class="outline-relations"></div>
        </div>
      </div>
    </aside>
  </section>
</main>

<dialog id="search-dialog" class="search-dialog" closedby="any" aria-labelledby="search-dialog-title">
  <div class="search-dialog-inner">
    <div class="search-input-row">
      ${ICON_SEARCH}
      <h1 id="search-dialog-title" class="visually-hidden">搜索文档</h1>
      <input type="search" id="search-input" class="search-input" placeholder="搜索文档、章节、命令或关键词…" autocomplete="off" spellcheck="false" autofocus>
      <button type="button" id="search-close-btn" class="icon-btn" aria-label="关闭搜索">${ICON_CLOSE}</button>
    </div>
    <div class="search-results" id="search-results" role="listbox" aria-label="搜索结果"></div>
    <div class="search-footer">
      <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
      <span><kbd>Enter</kbd> 打开</span>
      <span><kbd>Esc</kbd> 关闭</span>
    </div>
  </div>
</dialog>

<dialog id="nav-drawer" class="drawer" aria-label="文档目录">
  <div class="drawer-scroller">
    <div class="drawer-sheet">
      <div class="drawer-head">
        <span class="drawer-title">文档目录</span>
        <button type="button" id="nav-drawer-close" class="icon-btn" aria-label="关闭目录" autofocus>${ICON_CLOSE}</button>
      </div>
      <div id="drawer-nav-body" class="drawer-nav-body"></div>
    </div>
  </div>
</dialog>

<noscript>
  <div class="noscript-banner">请启用 JavaScript 以浏览交互式文档图谱与离线全文搜索。</div>
</noscript>

<script src="assets/site-data.js"></script>
<script src="assets/site-app.js"></script>
</body>
</html>
`;
}
