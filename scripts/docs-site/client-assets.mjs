/**
 * Generates static CSS and vanilla browser JS for the Yggdrasill docs site.
 * Architectural drafting grid aesthetic:
 * - Light canvas #FAFAF8 / surface #F4F3EF / ink #141413
 * - Dark canvas #0D1117 / surface #131922 / ink #E6EDF3
 * - Native color-scheme + :root:has(> head > meta[name="color-scheme"]) + light-dark()
 * - Full-height 1px Swiss hairline three-column grid with zero outer reading card
 * - Cross-sectional workspace/routing sandbox & 16x16 command/skill matrix
 * - Zero external CDN, zero fetch('*.json'), full file:// compatibility
 */

export function renderSiteCss() {
  return `/* Yggdrasill Offline Docs Site — Architectural Grid */

:root {
  color-scheme: light dark;

  --bg-light: #FAFAF8;
  --bg-dark: #0D1117;
  --surface-light: #F4F3EF;
  --surface-dark: #131922;
  --ink-light: #141413;
  --ink-dark: #E6EDF3;
  --ink-2-light: #595853;
  --ink-2-dark: #8B949E;
  --ink-3-light: #8C8A83;
  --ink-3-dark: #6E7681;
  --rule-light: rgba(20, 20, 19, 0.10);
  --rule-dark: rgba(230, 237, 243, 0.12);
  --rule-strong-light: rgba(20, 20, 19, 0.24);
  --rule-strong-dark: rgba(230, 237, 243, 0.28);
  --solid-bg-light: #141413;
  --solid-bg-dark: #E6EDF3;
  --solid-ink-light: #FAFAF8;
  --solid-ink-dark: #0D1117;
  --selection-light: rgba(20, 20, 19, 0.15);
  --selection-dark: rgba(230, 237, 243, 0.22);
  --mark-light: rgba(20, 20, 19, 0.12);
  --mark-dark: rgba(230, 237, 243, 0.24);
  --scroll-thumb-light: rgba(20, 20, 19, 0.30);
  --scroll-thumb-dark: rgba(230, 237, 243, 0.30);
  --backdrop-light: rgba(20, 20, 19, 0.34);
  --backdrop-dark: rgba(0, 0, 0, 0.56);

  /* Fallback tokens for browsers without light-dark() */
  --bg: var(--bg-light);
  --surface: var(--surface-light);
  --ink: var(--ink-light);
  --ink-2: var(--ink-2-light);
  --ink-3: var(--ink-3-light);
  --rule: var(--rule-light);
  --rule-strong: var(--rule-strong-light);
  --solid-bg: var(--solid-bg-light);
  --solid-ink: var(--solid-ink-light);
  --selection-bg: var(--selection-light);
  --mark-bg: var(--mark-light);
  --scroll-thumb: var(--scroll-thumb-light);
  --backdrop-bg: var(--backdrop-light);

  --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei UI", sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --topbar-h: 46px;
  --col-left: 248px;
  --col-right: 240px;
  --ease-fast: 160ms cubic-bezier(0.22, 1, 0.36, 1);

  &:has(> head > meta[name="color-scheme"][content="dark"]) {
    color-scheme: dark;
  }
  &:has(> head > meta[name="color-scheme"][content="light"]) {
    color-scheme: light;
  }
}

@media (prefers-color-scheme: dark) {
  :root:not(:has(> head > meta[name="color-scheme"][content="light"])) {
    --bg: var(--bg-dark);
    --surface: var(--surface-dark);
    --ink: var(--ink-dark);
    --ink-2: var(--ink-2-dark);
    --ink-3: var(--ink-3-dark);
    --rule: var(--rule-dark);
    --rule-strong: var(--rule-strong-dark);
    --solid-bg: var(--solid-bg-dark);
    --solid-ink: var(--solid-ink-dark);
    --selection-bg: var(--selection-dark);
    --mark-bg: var(--mark-dark);
    --scroll-thumb: var(--scroll-thumb-dark);
    --backdrop-bg: var(--backdrop-dark);
  }
}

:root:has(> head > meta[name="color-scheme"][content="dark"]) {
  --bg: var(--bg-dark);
  --surface: var(--surface-dark);
  --ink: var(--ink-dark);
  --ink-2: var(--ink-2-dark);
  --ink-3: var(--ink-3-dark);
  --rule: var(--rule-dark);
  --rule-strong: var(--rule-strong-dark);
  --solid-bg: var(--solid-bg-dark);
  --solid-ink: var(--solid-ink-dark);
  --selection-bg: var(--selection-dark);
  --mark-bg: var(--mark-dark);
  --scroll-thumb: var(--scroll-thumb-dark);
  --backdrop-bg: var(--backdrop-dark);
}

@supports (color: light-dark(white, black)) {
  :root {
    --bg: light-dark(var(--bg-light), var(--bg-dark));
    --surface: light-dark(var(--surface-light), var(--surface-dark));
    --ink: light-dark(var(--ink-light), var(--ink-dark));
    --ink-2: light-dark(var(--ink-2-light), var(--ink-2-dark));
    --ink-3: light-dark(var(--ink-3-light), var(--ink-3-dark));
    --rule: light-dark(var(--rule-light), var(--rule-dark));
    --rule-strong: light-dark(var(--rule-strong-light), var(--rule-strong-dark));
    --solid-bg: light-dark(var(--solid-bg-light), var(--solid-bg-dark));
    --solid-ink: light-dark(var(--solid-ink-light), var(--solid-ink-dark));
    --selection-bg: light-dark(var(--selection-light), var(--selection-dark));
    --mark-bg: light-dark(var(--mark-light), var(--mark-dark));
    --scroll-thumb: light-dark(var(--scroll-thumb-light), var(--scroll-thumb-dark));
    --backdrop-bg: light-dark(var(--backdrop-light), var(--backdrop-dark));
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

::selection {
  background: var(--selection-bg);
  color: var(--ink);
}

html {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 15px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
  accent-color: var(--ink);
  scrollbar-color: var(--scroll-thumb) transparent;
}

body {
  margin: 0;
  min-height: 100svh;
  background: var(--bg);
  color: var(--ink);
  caret-color: var(--ink);
  overflow-x: clip;
}

@supports not (scrollbar-color: auto) {
  html::-webkit-scrollbar,
  .col-nav::-webkit-scrollbar,
  .col-toc::-webkit-scrollbar,
  .search-results::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }
  html::-webkit-scrollbar-thumb,
  .col-nav::-webkit-scrollbar-thumb,
  .col-toc::-webkit-scrollbar-thumb,
  .search-results::-webkit-scrollbar-thumb {
    background: var(--scroll-thumb);
  }
  html::-webkit-scrollbar-track,
  .col-nav::-webkit-scrollbar-track,
  .col-toc::-webkit-scrollbar-track,
  .search-results::-webkit-scrollbar-track {
    background: transparent;
  }
}

button, input {
  font-family: inherit;
  color: inherit;
}

:focus-visible {
  outline: 1.5px solid var(--ink);
  outline-offset: 2px;
}

[hidden] {
  display: none !important;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.skip-link {
  position: fixed;
  top: -100px;
  left: 12px;
  z-index: 200;
  padding: 6px 12px;
  border-radius: 4px;
  background: var(--solid-bg);
  color: var(--solid-ink);
  text-decoration: none;
  font-size: 12.5px;
}
.skip-link:focus {
  top: 8px;
}

.mono {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.icon {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}

/* Theme icon switching driven purely by root color-scheme state */
.theme-icon-light { display: none; }
.theme-icon-dark { display: block; }

@media (prefers-color-scheme: dark) {
  :root:not(:has(> head > meta[name="color-scheme"][content="light"])) .theme-icon-light { display: block; }
  :root:not(:has(> head > meta[name="color-scheme"][content="light"])) .theme-icon-dark { display: none; }
}
:root:has(> head > meta[name="color-scheme"][content="dark"]) .theme-icon-light { display: block; }
:root:has(> head > meta[name="color-scheme"][content="dark"]) .theme-icon-dark { display: none; }

/* ---------- 46px Swiss Three-Segment Top Bar ---------- */
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  height: var(--topbar-h);
  background: var(--bg);
  border-bottom: 1px solid var(--rule);
  display: grid;
  grid-template-columns: var(--col-left) minmax(0, 1fr) var(--col-right);
}

.topbar-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 20px;
  border-right: 1px solid var(--rule);
  min-width: 0;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: var(--ink);
  text-decoration: none;
  font-weight: 600;
  font-size: 14.5px;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.brand-tag {
  letter-spacing: 0.04em;
}

.mobile-nav-trigger {
  display: none;
}

.topbar-mid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  gap: 16px;
  min-width: 0;
}

.grid-tabs {
  display: flex;
  height: 100%;
  gap: 20px;
}

.grid-tab {
  appearance: none;
  border: 0;
  background: transparent;
  height: 100%;
  padding: 0 2px;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  position: relative;
  white-space: nowrap;
  transition: color var(--ease-fast);
}
.grid-tab:hover {
  color: var(--ink);
}
.grid-tab[aria-pressed="true"] {
  color: var(--ink);
  font-weight: 600;
}
.grid-tab[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0 -1px;
  border-block-end: 2px solid var(--ink);
}

.topbar-meta {
  white-space: nowrap;
}

.topbar-right {
  border-left: 1px solid var(--rule);
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.search-line {
  appearance: none;
  border: 1px solid var(--rule);
  background: transparent;
  height: 28px;
  padding: 0 8px 0 9px;
  border-radius: 4px;
  font-size: 12px;
  color: var(--ink-2);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  white-space: nowrap;
  margin-right: auto;
  min-width: 0;
  transition: border-color var(--ease-fast), color var(--ease-fast);
}
.search-line:hover {
  border-color: var(--rule-strong);
  color: var(--ink);
}

.search-kbd {
  font-size: 10.5px;
  line-height: 1;
}

.theme-btn {
  appearance: none;
  border: 1px solid var(--rule);
  background: transparent;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 4px;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  color: var(--ink-2);
  text-decoration: none;
  flex: none;
  transition: border-color var(--ease-fast), color var(--ease-fast);
}
.theme-btn:hover {
  border-color: var(--rule-strong);
  color: var(--ink);
}

/* ---------- Main Three-Column Hairline Reading Grid ---------- */
.app-main {
  min-height: calc(100svh - var(--topbar-h));
}

.grid-read {
  display: grid;
  grid-template-columns: var(--col-left) minmax(0, 1fr) var(--col-right);
  min-height: calc(100svh - var(--topbar-h));
}

.col-nav {
  border-right: 1px solid var(--rule);
  padding: 24px 16px 64px;
  position: sticky;
  top: var(--topbar-h);
  height: calc(100svh - var(--topbar-h));
  overflow-y: auto;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.nav-sec {
  margin-bottom: 22px;
}

.nav-sec-head {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
  padding: 0 8px 6px;
  border-bottom: 1px solid var(--rule);
  margin: 0 0 6px;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-weight: 400;
}

.nav-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.nav-row {
  width: 100%;
  padding: 5.5px 8px;
  border-radius: 4px;
  text-decoration: none;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ink-2);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.nav-row:hover {
  color: var(--ink);
  background: var(--surface);
}
.nav-row[aria-current="page"] {
  background: var(--solid-bg);
  color: var(--solid-ink);
  font-weight: 500;
}
.nav-row[aria-current="page"] .mono {
  color: inherit;
  opacity: 0.72;
}

.col-main {
  min-width: 0;
  padding: 36px 56px 88px;
  display: flex;
  justify-content: center;
}

.article {
  width: 100%;
  max-width: 720px;
  min-width: 0;
}

.doc-prose {
  overflow-wrap: break-word;
}

.doc-prose > :first-child {
  margin-top: 0;
}

.doc-prose h1 {
  font-size: 27px;
  font-weight: 650;
  line-height: 1.28;
  letter-spacing: -0.02em;
  margin: 0 0 12px;
  text-wrap: balance;
}

.doc-prose > h1 + p {
  font-size: 15px;
  color: var(--ink-2);
  margin: 0 0 12px;
}

.doc-prose > h1 + p:not(:has(+ p)) {
  margin-bottom: 26px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--rule);
}

.doc-prose > h1 + p + p:has(+ h2),
.doc-prose > h1 + p + p:has(+ .readme-quick-grid) {
  color: var(--ink-2);
  margin-bottom: 26px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--rule);
}

.doc-prose h2 {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.38;
  letter-spacing: -0.015em;
  margin: 38px 0 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--rule);
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.doc-prose h3 {
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.42;
  margin: 26px 0 8px;
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.doc-prose h4,
.doc-prose h5,
.doc-prose h6 {
  font-size: 14.5px;
  font-weight: 600;
  margin: 20px 0 6px;
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.heading-anchor {
  margin-left: 6px;
  font-weight: 400;
  color: var(--ink-3);
  text-decoration: none;
  opacity: 0;
  transition: opacity var(--ease-fast);
}
.doc-prose h2:hover .heading-anchor,
.doc-prose h3:hover .heading-anchor,
.heading-anchor:focus-visible {
  opacity: 1;
}

.doc-prose p {
  margin: 0 0 15px;
}

.doc-prose ul,
.doc-prose ol {
  margin: 0 0 15px;
  padding-left: 22px;
}

.doc-prose li {
  margin-bottom: 5px;
}

.doc-prose li > ul,
.doc-prose li > ol {
  margin: 6px 0 4px;
}

/* Restrained monochrome ink-underline links */
.doc-prose a,
.doc-foot a,
.spec-foot a,
.insp-doc-link,
.matrix-ext-link {
  color: var(--ink);
  text-decoration: underline;
  text-decoration-color: var(--rule-strong);
  text-underline-offset: 3px;
  transition: text-decoration-color var(--ease-fast);
}
.doc-prose a:hover,
.doc-foot a:hover,
.spec-foot a:hover,
.insp-doc-link:hover,
.matrix-ext-link:hover {
  text-decoration-color: var(--ink);
}

.doc-prose code {
  font-family: var(--font-mono);
  font-size: 0.87em;
  padding: 1.5px 5px;
  border: 1px solid var(--rule);
  border-radius: 3px;
  background: var(--surface);
  color: var(--ink);
}

/* Quick index cards injected on docs/README.md */
.readme-quick-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 4px 0 32px;
}

.quick-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 14px 15px;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--bg);
  text-decoration: none !important;
  color: var(--ink);
  transition: border-color var(--ease-fast), background-color var(--ease-fast);
}
.quick-card:hover {
  border-color: var(--ink);
  background: var(--surface);
}
.quick-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.quick-card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.quick-card-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}

/* Spec drafting dot-grid container for transparent mechanism SVGs */
.spec-diagram {
  margin: 22px 0 28px;
  border: 1px solid var(--rule);
  border-radius: 4px;
  padding: 18px 20px 12px;
  background: radial-gradient(var(--rule) 1px, transparent 1px);
  background-size: 16px 16px;
}

.spec-diagram svg,
.spec-diagram img {
  width: 100%;
  height: auto;
  display: block;
}

.spec-foot {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--rule);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
}

/* Regular images */
.doc-figure,
.doc-centered {
  margin: 20px 0 24px;
}
.doc-figure img,
.doc-centered img,
.doc-inline-img {
  display: block;
  max-width: 100%;
  height: auto;
  border: 1px solid var(--rule);
  border-radius: 4px;
}

/* Swiss horizontal-rule table */
.table-wrapper {
  margin: 16px 0 26px;
  overflow-x: auto;
  max-inline-size: 100%;
}

.table-wrapper table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13.5px;
  line-height: 1.6;
  border-top: 1px solid var(--rule-strong);
  border-bottom: 1px solid var(--rule-strong);
}

.table-wrapper thead th {
  text-align: left;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-2);
  padding: 9px 12px;
  background: var(--surface);
  border-bottom: 1px solid var(--rule);
  white-space: nowrap;
}

.table-wrapper tbody td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--rule);
  vertical-align: top;
}

.table-wrapper tbody tr:last-child td {
  border-bottom: 0;
}

.table-wrapper tbody td:first-child a,
.table-wrapper tbody td:first-child code {
  white-space: nowrap;
}

/* Code blocks */
.code-block {
  margin: 16px 0 24px;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--surface);
  overflow: hidden;
}

.code-block-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px 5px 14px;
  border-bottom: 1px solid var(--rule);
}

.code-lang {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
}

.code-copy {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ink-2);
  font-family: inherit;
  font-size: 11.5px;
  padding: 2px 6px;
  border-radius: 3px;
  cursor: pointer;
  transition: color var(--ease-fast), background-color var(--ease-fast);
}
.code-copy:hover {
  color: var(--ink);
  background: var(--bg);
}
.code-copy.is-copied {
  color: var(--ink);
  font-weight: 500;
}

.code-block pre {
  margin: 0;
  padding: 13px 16px;
  overflow-x: auto;
  max-inline-size: 100%;
  font-family: var(--font-mono);
  font-size: 12.8px;
  line-height: 1.65;
}

.code-block pre code {
  border: 0;
  padding: 0;
  background: none;
  font-size: inherit;
}

.doc-quote {
  margin: 18px 0;
  padding: 12px 16px;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: 14px;
}
.doc-quote > :last-child {
  margin-bottom: 0;
}

.doc-rule {
  border: 0;
  border-top: 1px solid var(--rule);
  margin: 28px 0;
}

.doc-details {
  margin: 16px 0;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--bg);
}
.doc-details summary {
  padding: 10px 14px;
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink);
  background: var(--surface);
}
.doc-details-body {
  padding: 12px 14px 4px;
  font-size: 14px;
}

/* Footer metadata & prev/next pager */
.doc-foot {
  margin-top: 48px;
  padding-top: 16px;
  border-top: 1px solid var(--rule);
}

.doc-foot-meta {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}

.doc-pager {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.pager-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-decoration: none !important;
  color: var(--ink);
  padding: 6px 0;
}
.pager-link.is-next {
  text-align: right;
  grid-column: 2;
}
.pager-dir {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
}
.pager-title {
  font-size: 14px;
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: var(--rule-strong);
  text-underline-offset: 3px;
}
.pager-link:hover .pager-title {
  text-decoration-color: var(--ink);
}

/* Right TOC column (pure outline, zero pill wall) */
.col-toc {
  border-left: 1px solid var(--rule);
  padding: 24px 20px 64px;
  position: sticky;
  top: var(--topbar-h);
  height: calc(100svh - var(--topbar-h));
  overflow-y: auto;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.toc-head {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
  margin: 0 0 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--rule);
}

.outline-toc {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toc-item {
  display: block;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-2);
  text-decoration: none;
  padding: 3.5px 0;
  transition: color var(--ease-fast);
}
.toc-item.level-3 {
  padding-left: 12px;
  font-size: 12px;
  color: var(--ink-3);
}
.toc-item:hover,
.toc-item.active {
  color: var(--ink);
  font-weight: 500;
}

.toc-empty {
  font-size: 12px;
  color: var(--ink-3);
}

/* ---------- Cross-Sectional Architecture Sandbox ---------- */
.grid-sandbox {
  max-width: 1360px;
  margin: 0 auto;
  padding: 24px 28px 80px;
}

.sandbox-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  border-bottom: 1px solid var(--rule);
  margin-bottom: 22px;
}

.sandbox-tablist {
  display: flex;
  gap: 20px;
}

.subtab-btn {
  appearance: none;
  position: relative;
  border: 0;
  background: transparent;
  padding: 10px 2px 11px;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--ease-fast);
}
.subtab-btn:hover {
  color: var(--ink);
}
.subtab-btn[aria-selected="true"] {
  color: var(--ink);
  font-weight: 600;
}
.subtab-btn[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0 -1px;
  border-block-end: 2px solid var(--ink);
}

.sandbox-stats {
  padding-bottom: 4px;
}

.rail-box {
  border: 1px solid var(--rule);
  border-radius: 4px;
  overflow: hidden;
  background: var(--bg);
}

.rail-header {
  background: var(--surface);
  padding: 10px 16px;
  border-bottom: 1px solid var(--rule);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-2);
}

.rail-header-hint {
  color: var(--ink-3);
}

.rail-steps {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  border-bottom: 1px solid var(--rule);
}

.rail-step {
  appearance: none;
  border: 0;
  border-right: 1px solid var(--rule);
  background: var(--bg);
  padding: 16px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.rail-step:last-child {
  border-right: 0;
}
.rail-step:hover {
  background: var(--surface);
}
.rail-step[aria-pressed="true"] {
  background: var(--solid-bg);
  color: var(--solid-ink);
}
.rail-step[aria-pressed="true"] .mono {
  color: inherit;
  opacity: 0.72;
}
.rail-step-title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
}
.rail-step-brief {
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.78;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.rail-detail {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
}

.rail-dirs {
  border-right: 1px solid var(--rule);
  padding: 20px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  align-content: start;
}

.dir-cell {
  appearance: none;
  border: 1px solid var(--rule);
  background: var(--bg);
  border-radius: 3px;
  padding: 11px 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: border-color var(--ease-fast), background-color var(--ease-fast);
}
.dir-cell:hover {
  border-color: var(--rule-strong);
  background: var(--surface);
}
.dir-cell[aria-pressed="true"] {
  border-color: var(--ink);
  background: var(--surface);
}
.dir-cell-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}
.dir-cell-name {
  font-family: var(--font-mono);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}
.dir-cell-kind {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-3);
  white-space: nowrap;
}
.dir-cell-desc {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.rail-insp {
  padding: 24px 28px;
  min-width: 0;
}

.insp-kicker {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
  margin: 0 0 6px;
}

.insp-title {
  margin: 0 0 10px;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.015em;
}
.insp-title code {
  font-family: var(--font-mono);
  font-size: 18px;
}

.insp-summary {
  margin: 0 0 18px;
  color: var(--ink-2);
  font-size: 14px;
  line-height: 1.65;
}

.insp-row {
  padding: 12px 0;
  border-top: 1px solid var(--rule);
  font-size: 13px;
}

.insp-row-label {
  display: block;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
  margin-bottom: 5px;
}

.insp-row code {
  font-family: var(--font-mono);
  font-size: 12.2px;
  padding: 1.5px 5px;
  border: 1px solid var(--rule);
  border-radius: 3px;
  background: var(--surface);
  word-break: break-word;
}

.pre-box {
  margin: 6px 0 0;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--surface);
  padding: 11px 14px;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
}

.insp-links {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}

/* ---------- 16x16 Commands & Skills Matrix ---------- */
.matrix-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 20px;
}

.filter-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.filter-btn {
  appearance: none;
  border: 1px solid var(--rule);
  background: transparent;
  color: var(--ink-2);
  font-size: 12.5px;
  padding: 5px 11px;
  border-radius: 4px;
  cursor: pointer;
  transition: border-color var(--ease-fast), color var(--ease-fast), background-color var(--ease-fast);
}
.filter-btn:hover {
  border-color: var(--rule-strong);
  color: var(--ink);
}
.filter-btn[aria-pressed="true"] {
  background: var(--solid-bg);
  border-color: var(--solid-bg);
  color: var(--solid-ink);
  font-weight: 500;
}

.matrix-section {
  margin-bottom: 32px;
}

.matrix-heading {
  font-size: 15px;
  font-weight: 600;
  margin: 0 0 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--rule);
}

.matrix-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 10px;
}

.matrix-card {
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--bg);
  padding: 14px 15px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  transition: border-color var(--ease-fast), background-color var(--ease-fast);
}
.matrix-card:hover {
  border-color: var(--rule-strong);
}
.matrix-card.is-linked {
  border-color: var(--ink);
  background: var(--surface);
}

.matrix-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.matrix-card-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.matrix-card-title code {
  font-family: var(--font-mono);
  font-size: 13px;
}

.matrix-card-mode {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-3);
  border: 1px solid var(--rule);
  border-radius: 3px;
  padding: 1px 6px;
  white-space: nowrap;
}

.matrix-card-board {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-3);
}

.matrix-card-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-2);
}

.matrix-syntax {
  margin: 0;
  border: 1px solid var(--rule);
  border-radius: 3px;
  background: var(--surface);
  padding: 7px 10px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.matrix-card-foot {
  margin-top: auto;
  padding-top: 9px;
  border-top: 1px solid var(--rule);
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

.matrix-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.inline-ref-btn {
  appearance: none;
  border: 1px solid var(--rule);
  background: transparent;
  color: var(--ink-2);
  font-size: 11.5px;
  padding: 2px 7px;
  border-radius: 3px;
  text-decoration: none;
  cursor: pointer;
  transition: border-color var(--ease-fast), color var(--ease-fast);
}
.inline-ref-btn:hover {
  border-color: var(--ink);
  color: var(--ink);
}
.inline-ref-btn code {
  font-family: var(--font-mono);
  font-size: 11px;
}

.matrix-ext-link {
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}

/* ---------- Modal Search Dialog (closedby="any") ---------- */
.search-dialog {
  width: min(640px, calc(100vw - 24px));
  max-height: min(76svh, 580px);
  padding: 0;
  border: 1px solid var(--rule-strong);
  border-radius: 4px;
  background: var(--bg);
  color: var(--ink);
  overflow: hidden;
  margin-top: min(10vh, 72px);
}

.search-dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog:modal {
  overscroll-behavior: contain;
}

dialog::backdrop {
  background: var(--backdrop-bg);
  overflow: hidden;
  overscroll-behavior: contain;
}

.search-dialog-inner {
  display: flex;
  flex-direction: column;
  max-height: min(76svh, 580px);
  min-height: 0;
  overflow: hidden;
}

.search-input-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px 12px 10px 14px;
  border-bottom: 1px solid var(--rule);
  background: var(--bg);
}

.search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 14.5px;
  outline: none;
  padding: 4px 0;
}
.search-input::-webkit-search-cancel-button,
.search-input::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.search-input::placeholder {
  color: var(--ink-3);
}

.search-close-btn {
  border-color: transparent;
}

.search-results {
  overflow-y: auto;
  min-height: 0;
  padding: 6px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.search-item {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ink);
  width: 100%;
  text-align: left;
  padding: 9px 11px;
  border-radius: 4px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.search-item:hover,
.search-item[aria-selected="true"] {
  background: var(--surface);
}

.search-item-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.search-kind {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 1px 6px;
  border: 1px solid var(--rule);
  border-radius: 3px;
  color: var(--ink-2);
  flex: none;
}

.search-title {
  font-size: 13.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-snippet {
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.search-snippet mark,
.search-title mark {
  background: var(--mark-bg);
  color: inherit;
  padding: 0 2px;
  border-radius: 2px;
}

.search-empty {
  padding: 28px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-2);
}

.search-footer {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 7px 14px;
  background: var(--surface);
  border-top: 1px solid var(--rule);
}
.search-footer kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 4px;
  border: 1px solid var(--rule);
  border-radius: 3px;
  background: var(--bg);
  color: var(--ink-2);
  margin-right: 2px;
}

/* ---------- Mobile Navigation Drawer ---------- */
.drawer {
  --drawer-width: min(280px, 82dvw, 100dvw - 24px);
  --drawer-backdrop: 0;
  inset: 0;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
  overflow: visible;
}

.drawer::backdrop {
  background: #000;
  opacity: calc(var(--drawer-backdrop) * 0.42);
}

.drawer-scroller {
  position: relative;
  display: grid;
  grid-template-columns: var(--drawer-width) 100%;
  overflow-x: scroll;
  overscroll-behavior: none;
  scrollbar-width: none;
  scroll-snap-type: x mandatory;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer-scroller {
    scroll-behavior: smooth;
  }
}

.drawer-scroller::after {
  content: "";
  scroll-snap-align: end;
  scroll-initial-target: nearest;
}

.drawer-sheet {
  display: grid;
  grid-template-rows: auto 1fr;
  height: 100svh;
  background: var(--bg);
  color: var(--ink);
  border-right: 1px solid var(--rule);
  overflow-y: auto;
  scroll-snap-align: start;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px 9px 16px;
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
}

.drawer-title {
  font-size: 13.5px;
  font-weight: 600;
}

.drawer-nav-body {
  padding: 18px 14px 40px;
}

@supports (animation-timeline: scroll()) {
  .drawer {
    timeline-scope: --drawer-fade;
    animation: fade-drawer-backdrop linear both;
    animation-timeline: --drawer-fade;
  }
  .drawer-scroller {
    scroll-timeline: --drawer-fade x;
  }
  @property --drawer-backdrop {
    syntax: "<number>";
    inherits: true;
    initial-value: 0;
  }
  @keyframes fade-drawer-backdrop {
    0% { --drawer-backdrop: 1; }
    100% { --drawer-backdrop: 0; }
  }
}

.noscript-banner {
  padding: 20px;
  text-align: center;
  background: var(--surface);
  color: var(--ink);
}

/* ---------- Responsive Breakpoints ---------- */
@media (max-width: 1180px) {
  .topbar-meta {
    display: none;
  }
}

@media (max-width: 980px) {
  .topbar {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .topbar-brand {
    border-right: 0;
    padding: 0 12px;
  }
  .topbar-mid {
    padding: 0 8px;
    justify-content: center;
  }
  .topbar-right {
    border-left: 0;
    padding: 0 12px;
  }
  .mobile-nav-trigger:not([hidden]) {
    display: inline-grid;
  }
  .grid-read {
    grid-template-columns: minmax(0, 1fr);
  }
  .col-nav,
  .col-toc {
    display: none;
  }
  .col-main {
    padding: 26px 22px 64px;
  }
  .grid-sandbox {
    padding: 18px 16px 64px;
  }
  .rail-steps {
    grid-template-columns: minmax(0, 1fr);
  }
  .rail-step {
    border-right: 0;
    border-bottom: 1px solid var(--rule);
  }
  .rail-step:last-child {
    border-bottom: 0;
  }
  .rail-detail {
    grid-template-columns: minmax(0, 1fr);
  }
  .rail-dirs {
    border-right: 0;
    border-bottom: 1px solid var(--rule);
  }
  .rail-insp {
    padding: 20px 18px;
  }
}

@media (max-width: 720px) {
  .brand-tag,
  .search-line-text,
  .search-kbd,
  .sandbox-stats {
    display: none;
  }
  .search-line {
    width: 28px;
    padding: 0;
    justify-content: center;
    margin-right: 0;
  }
  .readme-quick-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .spec-diagram {
    padding: 12px 10px 10px;
  }
  .matrix-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .doc-pager {
    grid-template-columns: minmax(0, 1fr);
  }
  .pager-link.is-next {
    grid-column: 1;
    text-align: left;
  }
  .doc-prose h1 {
    font-size: 23px;
  }
  .doc-prose h2 {
    font-size: 17px;
  }
}

@media (max-width: 520px) {
  .topbar-brand {
    gap: 6px;
    padding: 0 8px 0 10px;
  }
  .brand-link {
    gap: 6px;
    font-size: 13px;
  }
  .topbar-mid {
    padding: 0 4px;
  }
  .grid-tabs {
    gap: 12px;
  }
  .grid-tab {
    font-size: 12px;
  }
  .topbar-right {
    padding: 0 10px 0 6px;
    gap: 5px;
  }
  .rail-dirs {
    grid-template-columns: minmax(0, 1fr);
    padding: 14px;
  }
  .col-main {
    padding: 22px 16px 56px;
  }
}
`;
}

export function renderSiteAppJs() {
  return `(function () {
  'use strict';

  var DATA = window.YGG_DOCS_SITE_DATA;
  if (!DATA) return;

  var docById = new Map();
  DATA.docs.forEach(function (d) { docById.set(d.id, d); });
  var groupById = new Map();
  DATA.groups.forEach(function (g) { groupById.set(g.id, g); });
  var boardById = new Map();
  DATA.skillBoards.forEach(function (b) { boardById.set(b.id, b); });
  var cmdById = new Map();
  DATA.commands.forEach(function (c) { cmdById.set(c.id, c); });
  var skillById = new Map();
  DATA.skills.forEach(function (s) { skillById.set(s.id, s); });

  var defaultDocId = docById.has('docs/README.md') ? 'docs/README.md' : DATA.docs[0].id;
  var state = {
    mode: 'read',
    subview: 'workspace',
    docId: defaultDocId,
    sandboxTarget: {kind: 'step', id: DATA.routingSteps[0].id},
    matrixBoard: 'all',
    matrixHighlight: null,
    searchIndex: -1,
    searchResults: [],
  };

  var STORAGE_KEY = 'ygg-docs-theme';
  var isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  var colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  var mediaDark = window.matchMedia('(prefers-color-scheme: dark)');

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function makeHash(paramsObj) {
    var p = new URLSearchParams();
    Object.keys(paramsObj).forEach(function (k) {
      if (paramsObj[k]) p.set(k, paramsObj[k]);
    });
    return '#' + p.toString();
  }

  function navigateHash(hash, replace) {
    if (replace) {
      try {
        history.replaceState(null, '', hash);
      } catch (e) {
        location.hash = hash;
      }
      applyRouteFromHash();
      return;
    }
    if (location.hash === hash) {
      applyRouteFromHash();
    } else {
      location.hash = hash;
    }
  }

  /* ---------- Two-State Theme Toggle (modern-web-guidance) ---------- */
  function isCurrentlyDark() {
    var content = colorSchemeMeta ? colorSchemeMeta.content : 'light dark';
    if (content === 'dark') return true;
    if (content === 'light') return false;
    return mediaDark.matches;
  }

  function syncThemePictures(root) {
    var dark = isCurrentlyDark();
    qsa('picture.ygg-theme-picture', root).forEach(function (pic) {
      var lightSrc = pic.getAttribute('data-light-src');
      var darkSrc = pic.getAttribute('data-dark-src');
      var targetSrc = dark ? darkSrc : lightSrc;
      var sDark = qs('source[data-theme-source="dark"]', pic);
      var sLight = qs('source[data-theme-source="light"]', pic);
      var img = qs('img', pic);
      if (sDark) sDark.media = dark ? 'all' : 'not all';
      if (sLight) sLight.media = dark ? 'not all' : 'all';
      if (img && targetSrc && img.getAttribute('src') !== targetSrc) {
        img.setAttribute('src', targetSrc);
      }
    });
  }

  function syncThemeButton() {
    var btn = qs('#theme-toggle-btn');
    if (!btn) return;
    var label = isCurrentlyDark() ? '切换至亮色' : '切换至暗色';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  function toggleTheme() {
    var sysDark = mediaDark.matches;
    var targetDark = !isCurrentlyDark();
    var nextMeta = 'light dark';
    try {
      if (targetDark === sysDark) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        nextMeta = targetDark ? 'dark' : 'light';
        localStorage.setItem(STORAGE_KEY, nextMeta);
      }
    } catch (e) {
      nextMeta = targetDark === sysDark ? 'light dark' : (targetDark ? 'dark' : 'light');
    }
    if (colorSchemeMeta) colorSchemeMeta.content = nextMeta;
    syncThemeButton();
    syncThemePictures(document);
  }

  function initTheme() {
    syncThemeButton();
    syncThemePictures(document);

    var btn = qs('#theme-toggle-btn');
    if (btn) btn.addEventListener('click', toggleTheme);

    if (mediaDark.addEventListener) {
      mediaDark.addEventListener('change', function () {
        // Never retroactively clear localStorage when OS shifts to match override.
        syncThemeButton();
        syncThemePictures(document);
      });
    }
    window.addEventListener('storage', function (ev) {
      if (ev.key === STORAGE_KEY) {
        var val = ev.newValue === 'light' || ev.newValue === 'dark' ? ev.newValue : 'light dark';
        if (colorSchemeMeta) colorSchemeMeta.content = val;
        syncThemeButton();
        syncThemePictures(document);
      }
    });
  }

  /* ---------- Mode & Sandbox Subview Chrome ---------- */
  function syncModeChrome() {
    var isRead = state.mode === 'read';
    qsa('[data-mode]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-mode') === state.mode ? 'true' : 'false');
    });
    qs('#read-view').hidden = !isRead;
    qs('#sandbox-view').hidden = isRead;
    var drawerBtn = qs('#nav-drawer-open');
    if (drawerBtn) drawerBtn.hidden = !isRead;

    qsa('.subtab-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-subview') === state.subview;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      if (!active) btn.setAttribute('tabindex', '-1');
      else btn.removeAttribute('tabindex');
    });
    qs('#panel-workspace').hidden = state.subview !== 'workspace';
    qs('#panel-matrix').hidden = state.subview !== 'matrix';

    var statsEl = qs('#sandbox-stats');
    if (statsEl) {
      if (state.subview === 'workspace') {
        statsEl.textContent = DATA.sandboxModules.length + ' 项模块 · ' + DATA.routingSteps.length + ' 道工序';
      } else {
        statsEl.textContent = DATA.meta.commandCount + ' 项命令 · ' + DATA.meta.skillsCount + ' 项技能 · ' + DATA.meta.skillsTag;
      }
    }
  }

  /* ---------- Reading Mode ---------- */
  function buildNavHtml(activeDocId) {
    return DATA.groups.map(function (group) {
      var items = group.docIds.map(function (id) {
        var d = docById.get(id);
        var current = id === activeDocId ? ' aria-current="page"' : '';
        var codeHtml = d.navCode ? '<span class="mono">' + esc(d.navCode) + '</span>' : '';
        return '<li><a class="nav-row" href="' + esc(makeHash({doc: id})) + '"' + current + '>' +
          '<span>' + esc(d.navLabel || d.shortTitle) + '</span>' + codeHtml + '</a></li>';
      }).join('');
      return '<div class="nav-sec">' +
        '<h2 class="nav-sec-head"><span>' + esc(group.label) + '</span><span>' + esc(group.code || '') + '</span></h2>' +
        '<ul class="nav-list">' + items + '</ul></div>';
    }).join('');
  }

  function buildReadmeQuickCardsHtml() {
    var cards = [
      {
        num: '01',
        title: '初次体验',
        desc: '安装客户端或配置外部 Agent，完成第一轮创作',
        href: makeHash({doc: 'docs/快速上手.md'}),
      },
      {
        num: '02',
        title: '构筑世界书',
        desc: '分层搭建结构化世界书，把关审树与文本规范',
        href: makeHash({doc: 'docs/作者指南.md'}),
      },
      {
        num: '03',
        title: '架构沙盘',
        desc: '查看作品目录模块、五步路由工序与命令技能矩阵',
        href: '#view=sandbox',
      },
    ];
    return '<div class="readme-quick-grid">' + cards.map(function (c) {
      return '<a class="quick-card" href="' + esc(c.href) + '">' +
        '<div class="quick-card-top"><span class="mono">' + esc(c.num) + '</span><span class="mono">→</span></div>' +
        '<div class="quick-card-title">' + esc(c.title) + '</div>' +
        '<div class="quick-card-desc">' + esc(c.desc) + '</div>' +
      '</a>';
    }).join('') + '</div>';
  }

  var outlineObserver = null;

  function renderReadDoc(docId, anchor) {
    var doc = docById.get(docId) || docById.get(defaultDocId) || DATA.docs[0];
    state.docId = doc.id;

    var navHtml = buildNavHtml(doc.id);
    qs('#read-nav').innerHTML = navHtml;
    qs('#drawer-nav-body').innerHTML = navHtml;

    var prose = qs('#doc-prose');
    var html = doc.html;
    if (doc.id === 'docs/README.md') {
      var quickHtml = buildReadmeQuickCardsHtml();
      var firstH2 = html.indexOf('<h2');
      if (firstH2 !== -1) {
        html = html.slice(0, firstH2) + quickHtml + html.slice(firstH2);
      } else {
        html = html + quickHtml;
      }
    }
    prose.innerHTML = html;
    syncThemePictures(prose);

    // Wire copy buttons
    qsa('[data-copy-code]', prose).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var block = btn.closest('.code-block');
        var code = block ? qs('pre code', block) : null;
        if (!code) return;
        var text = code.textContent || '';
        function done() {
          btn.textContent = '已复制';
          btn.classList.add('is-copied');
          setTimeout(function () {
            btn.textContent = '复制';
            btn.classList.remove('is-copied');
          }, 1600);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
        } else {
          fallbackCopy(text, done);
        }
      });
    });

    // Footer metadata & Prev / Next pager
    var group = groupById.get(doc.group);
    qs('#doc-foot-meta').innerHTML =
      '<span>' + esc(group ? (group.code + ' ' + group.label) : '') + ' · ' + esc(doc.id) + '</span>' +
      '<span>' + doc.charCount + ' 字</span>';

    var idx = doc.order;
    var prev = idx > 0 ? DATA.docs[idx - 1] : null;
    var next = idx + 1 < DATA.docs.length ? DATA.docs[idx + 1] : null;
    var pager = '';
    if (prev) {
      pager += '<a class="pager-link" href="' + esc(makeHash({doc: prev.id})) + '"><span class="pager-dir">← 上一篇</span><span class="pager-title">' + esc(prev.shortTitle) + '</span></a>';
    }
    if (next) {
      pager += '<a class="pager-link is-next" href="' + esc(makeHash({doc: next.id})) + '"><span class="pager-dir">下一篇 →</span><span class="pager-title">' + esc(next.shortTitle) + '</span></a>';
    }
    qs('#doc-pager').innerHTML = pager;

    // Right TOC column (headings only, zero pill wall)
    var tocHost = qs('#outline-toc');
    var tocHeadings = doc.headings.filter(function (h) { return h.level === 2 || h.level === 3; });
    if (tocHeadings.length === 0) {
      tocHost.innerHTML = '<span class="toc-empty">无二级小节</span>';
    } else {
      tocHost.innerHTML = tocHeadings.map(function (h, i) {
        var activeCls = i === 0 ? ' active' : '';
        return '<a class="toc-item level-' + h.level + activeCls + '" data-toc-slug="' + esc(h.slug) + '" href="' + esc(makeHash({doc: doc.id, sec: h.slug})) + '">' + esc(h.text) + '</a>';
      }).join('');
    }

    // Scroll spy for active heading in TOC
    if (outlineObserver) outlineObserver.disconnect();
    if ('IntersectionObserver' in window && tocHeadings.length > 0) {
      var headingsEls = qsa('h2[id], h3[id]', prose);
      outlineObserver = new IntersectionObserver(function (entries) {
        var visible = entries.filter(function (e) { return e.isIntersecting; });
        if (!visible.length) return;
        var slug = visible[0].target.getAttribute('id');
        qsa('.toc-item', tocHost).forEach(function (a) {
          a.classList.toggle('active', a.getAttribute('data-toc-slug') === slug);
        });
      }, {rootMargin: '-60px 0px -70% 0px', threshold: 0});
      headingsEls.forEach(function (el) { outlineObserver.observe(el); });
    }

    if (anchor) {
      scrollToHeading(anchor, true);
    } else {
      window.scrollTo({top: 0, behavior: 'auto'});
    }
  }

  function scrollToHeading(anchor, instant) {
    var prose = qs('#doc-prose');
    if (!prose) return;
    var el = document.getElementById(anchor);
    if (!el || !prose.contains(el)) return;
    var doScroll = function () {
      var target = document.getElementById(anchor);
      if (!target) return;
      target.scrollIntoView({behavior: instant ? 'auto' : 'smooth', block: 'start'});
      qsa('.toc-item').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('data-toc-slug') === anchor);
      });
    };
    if (instant) {
      doScroll();
      requestAnimationFrame(doScroll);
    } else {
      doScroll();
    }
  }

  function fallbackCopy(text, onDone) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onDone();
    } catch (e) {}
  }

  /* ---------- Sandbox Subview 1: Workspace & Routing Inspector ---------- */
  function renderSandboxOnce() {
    var stepsHost = qs('#rail-steps');
    stepsHost.innerHTML = DATA.routingSteps.map(function (st) {
      return '<button type="button" class="rail-step" data-sandbox-kind="step" data-sandbox-id="' + esc(st.id) + '" aria-pressed="false">' +
        '<span class="mono">工序 ' + esc(st.step) + '</span>' +
        '<span class="rail-step-title">' + esc(st.name) + '</span>' +
        '<span class="rail-step-brief">' + esc(st.summary) + '</span>' +
      '</button>';
    }).join('');

    var dirsHost = qs('#rail-dirs');
    dirsHost.innerHTML = DATA.sandboxModules.map(function (mod) {
      var kindText = mod.kind === 'dir' ? '目录' : '文件';
      return '<button type="button" class="dir-cell" data-sandbox-kind="module" data-sandbox-id="' + esc(mod.id) + '" aria-pressed="false">' +
        '<div class="dir-cell-head"><span class="dir-cell-name">' + esc(mod.name) + '</span><span class="dir-cell-kind">' + esc(kindText) + '</span></div>' +
        '<span class="dir-cell-desc">' + esc(mod.summary) + '</span>' +
      '</button>';
    }).join('');

    qsa('[data-sandbox-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sandboxTarget = {
          kind: btn.getAttribute('data-sandbox-kind'),
          id: btn.getAttribute('data-sandbox-id'),
        };
        updateSandbox();
      });
    });
  }

  function updateSandbox() {
    qsa('[data-sandbox-id]').forEach(function (btn) {
      var active = btn.getAttribute('data-sandbox-kind') === state.sandboxTarget.kind &&
                   btn.getAttribute('data-sandbox-id') === state.sandboxTarget.id;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    var host = qs('#rail-insp');
    if (state.sandboxTarget.kind === 'module') {
      var mod = DATA.sandboxModules.find(function (m) { return m.id === state.sandboxTarget.id; }) || DATA.sandboxModules[0];
      var mLinks = mod.docLinks.map(function (l) {
        return '<a class="insp-doc-link" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + ' ↗</a>';
      }).join('');
      host.innerHTML =
        '<p class="insp-kicker">' + esc(mod.kind === 'dir' ? '目录规格' : '文件规格') + ' · ' + esc(mod.boundary) + '</p>' +
        '<h2 class="insp-title"><code>' + esc(mod.name) + '</code></h2>' +
        '<p class="insp-summary">' + esc(mod.summary) + '</p>' +
        '<div class="insp-row"><span class="insp-row-label">结构速览</span><pre class="pre-box">' + esc(mod.structure) + '</pre></div>' +
        '<div class="insp-row"><span class="insp-row-label">客户端入口</span><span>' + esc(mod.clientEntry) + '</span></div>' +
        '<div class="insp-row"><span class="insp-row-label">命令行入口</span><code>' + esc(mod.cliEntry) + '</code></div>' +
        '<div class="insp-row"><span class="insp-row-label">规范文档</span><div class="insp-links">' + mLinks + '</div></div>';
      return;
    }

    var st = DATA.routingSteps.find(function (s) { return s.id === state.sandboxTarget.id; }) || DATA.routingSteps[0];
    var sLinks = st.docLinks.map(function (l) {
      return '<a class="insp-doc-link" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + ' ↗</a>';
    }).join('');
    host.innerHTML =
      '<p class="insp-kicker">工序 ' + esc(st.step) + ' · 单轮防剧透路由</p>' +
      '<h2 class="insp-title">' + esc(st.name) + '</h2>' +
      '<p class="insp-summary">' + esc(st.summary) + '</p>' +
      '<div class="insp-row"><span class="insp-row-label">数据流向</span><span>' + esc(st.io) + '</span></div>' +
      '<div class="insp-row"><span class="insp-row-label">客户端入口</span><span>' + esc(st.clientEntry) + '</span></div>' +
      '<div class="insp-row"><span class="insp-row-label">命令行入口</span><code>' + esc(st.cliEntry) + '</code></div>' +
      '<div class="insp-row"><span class="insp-row-label">规范文档</span><div class="insp-links">' + sLinks + '</div></div>';
  }

  /* ---------- Sandbox Subview 2: 16x16 Commands & Skills Matrix ---------- */
  function renderMatrixOnce() {
    var filters = qs('#matrix-filters');
    var items = [{id: 'all', label: '全部'}].concat(DATA.skillBoards);
    filters.innerHTML = items.map(function (b) {
      return '<button type="button" class="filter-btn" data-board-filter="' + esc(b.id) + '" aria-pressed="' + (b.id === 'all' ? 'true' : 'false') + '">' + esc(b.label) + '</button>';
    }).join('');
    qsa('[data-board-filter]', filters).forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.matrixBoard = btn.getAttribute('data-board-filter');
        state.matrixHighlight = null;
        renderMatrix();
      });
    });
  }

  function renderMatrix() {
    qsa('[data-board-filter]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-board-filter') === state.matrixBoard ? 'true' : 'false');
    });

    var cmds = DATA.commands.filter(function (c) { return state.matrixBoard === 'all' || c.board === state.matrixBoard; });
    var skills = DATA.skills.filter(function (s) { return state.matrixBoard === 'all' || s.board === state.matrixBoard; });

    qs('#matrix-summary').textContent = cmds.length + ' 项命令 · ' + skills.length + ' 项技能（锁定 ' + DATA.meta.skillsTag + '）';
    qs('#matrix-cmd-heading').textContent = 'ygg 命令（' + cmds.length + '）';
    qs('#matrix-skill-heading').textContent = '官方技能（' + skills.length + '）';

    var cmdHost = qs('#matrix-commands');
    cmdHost.innerHTML = cmds.map(function (cmd) {
      var board = boardById.get(cmd.board);
      var skillBtns = cmd.skills.map(function (sid) {
        var sk = skillById.get(sid);
        return '<button type="button" class="inline-ref-btn" data-matrix-hl-skill="' + esc(sid) + '">' + esc(sk ? sk.name : sid) + '</button>';
      }).join('');
      return '<article class="matrix-card" data-cmd-card="' + esc(cmd.id) + '">' +
        '<div class="matrix-card-head"><h3 class="matrix-card-title"><code>' + esc(cmd.name) + '</code></h3><span class="matrix-card-mode">' + esc(cmd.mode) + '</span></div>' +
        '<div class="matrix-card-board">' + esc(board ? board.label : '') + '</div>' +
        '<p class="matrix-card-desc">' + esc(cmd.summary) + '</p>' +
        '<pre class="matrix-syntax">' + esc(cmd.syntax) + '</pre>' +
        '<div class="matrix-card-foot">' +
          '<div class="matrix-links">' + (skillBtns || '<span class="mono">无直连技能</span>') + '</div>' +
          '<a class="matrix-ext-link" href="' + esc(makeHash({doc: cmd.doc, sec: cmd.anchor})) + '">查看参考 ↗</a>' +
        '</div>' +
      '</article>';
    }).join('');

    var skillHost = qs('#matrix-skills');
    skillHost.innerHTML = skills.map(function (sk) {
      var board = boardById.get(sk.board);
      var cmdLinks = sk.commands.map(function (cid) {
        var c = cmdById.get(cid);
        return '<a class="inline-ref-btn" href="' + esc(makeHash({doc: c.doc, sec: c.anchor})) + '"><code>' + esc(c.name) + '</code></a>';
      }).join('');
      return '<article class="matrix-card" data-skill-card="' + esc(sk.id) + '">' +
        '<div class="matrix-card-head"><h3 class="matrix-card-title">' + esc(sk.name) + '</h3><span class="matrix-card-mode">' + esc(sk.id) + '</span></div>' +
        '<div class="matrix-card-board">' + esc(board ? board.label : '') + '</div>' +
        '<p class="matrix-card-desc">' + esc(sk.summary) + '</p>' +
        '<div class="matrix-card-foot">' +
          '<div class="matrix-links">' + (cmdLinks || '<span class="mono">纯协作流程</span>') + '</div>' +
          '<a class="matrix-ext-link" href="' + esc(makeHash({doc: sk.doc.doc, sec: sk.doc.anchor})) + '">' + esc(sk.doc.label) + ' ↗</a>' +
        '</div>' +
      '</article>';
    }).join('');

    qsa('[data-matrix-hl-skill]', cmdHost).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sid = btn.getAttribute('data-matrix-hl-skill');
        state.matrixHighlight = state.matrixHighlight === sid ? null : sid;
        qsa('[data-skill-card]').forEach(function (card) {
          card.classList.toggle('is-linked', card.getAttribute('data-skill-card') === state.matrixHighlight);
        });
        if (state.matrixHighlight) {
          var target = qs('[data-skill-card="' + state.matrixHighlight + '"]');
          if (target) target.scrollIntoView({behavior: 'smooth', block: 'center'});
        }
      });
    });
  }

  /* ---------- Search Modal (<dialog closedby="any">) ---------- */
  var searchDialog = qs('#search-dialog');
  var searchInput = qs('#search-input');
  var searchResultsEl = qs('#search-results');

  function highlightMatch(text, query) {
    if (!query) return esc(text);
    var lower = text.toLowerCase();
    var qLower = query.toLowerCase();
    var idx = lower.indexOf(qLower);
    if (idx === -1) return esc(text);
    return esc(text.slice(0, idx)) + '<mark>' + esc(text.slice(idx, idx + query.length)) + '</mark>' + esc(text.slice(idx + query.length));
  }

  function runSearch(rawQuery) {
    var q = String(rawQuery || '').trim();
    var ql = q.toLowerCase();
    var hits = [];

    if (!q) {
      DATA.docs.slice(0, 8).forEach(function (d) {
        hits.push({
          kind: '文档',
          title: d.title,
          snippet: d.summary || d.id,
          hash: makeHash({doc: d.id}),
          score: 1,
        });
      });
    } else {
      DATA.commands.forEach(function (c) {
        var hay = (c.name + ' ' + c.summary + ' ' + c.syntax).toLowerCase();
        if (hay.indexOf(ql) !== -1) {
          hits.push({
            kind: '命令',
            title: c.name,
            snippet: c.summary,
            hash: makeHash({doc: c.doc, sec: c.anchor}),
            score: c.name.toLowerCase().indexOf(ql) !== -1 ? 120 : 65,
          });
        }
      });
      DATA.skills.forEach(function (s) {
        var hay = (s.id + ' ' + s.name + ' ' + s.summary).toLowerCase();
        if (hay.indexOf(ql) !== -1) {
          hits.push({
            kind: '技能',
            title: s.name + '（' + s.id + '）',
            snippet: s.summary,
            hash: makeHash({doc: s.doc.doc, sec: s.doc.anchor}),
            score: (s.id.toLowerCase().indexOf(ql) !== -1 || s.name.toLowerCase().indexOf(ql) !== -1) ? 115 : 60,
          });
        }
      });
      DATA.docs.forEach(function (d) {
        var tScore = d.title.toLowerCase().indexOf(ql) !== -1 ? 110 : (d.id.toLowerCase().indexOf(ql) !== -1 ? 95 : 0);
        if (tScore > 0) {
          hits.push({
            kind: '文档',
            title: d.title,
            snippet: d.summary || d.id,
            hash: makeHash({doc: d.id}),
            score: tScore,
          });
        }
        var secMatches = 0;
        d.sections.forEach(function (sec) {
          if (secMatches >= 3) return;
          var hIdx = sec.title.toLowerCase().indexOf(ql);
          var bIdx = sec.text.toLowerCase().indexOf(ql);
          if (hIdx !== -1 || bIdx !== -1) {
            var snip = bIdx > 24 ? '…' + sec.text.slice(Math.max(0, bIdx - 24), bIdx + 90) : sec.text.slice(0, 114);
            hits.push({
              kind: '章节',
              title: d.shortTitle + ' · ' + sec.title,
              snippet: snip || d.id,
              hash: makeHash({doc: d.id, sec: sec.slug}),
              score: hIdx !== -1 ? 90 : 40,
            });
            secMatches += 1;
          }
        });
        if (!tScore && secMatches === 0) {
          var pIdx = d.plainText.toLowerCase().indexOf(ql);
          if (pIdx !== -1) {
            var bodySnip = (pIdx > 24 ? '…' : '') + d.plainText.slice(Math.max(0, pIdx - 24), pIdx + 92);
            hits.push({
              kind: '文档',
              title: d.title,
              snippet: bodySnip,
              hash: makeHash({doc: d.id}),
              score: 25,
            });
          }
        }
      });
      hits.sort(function (a, b) { return b.score - a.score; });
    }

    state.searchResults = hits.slice(0, 24);
    state.searchIndex = state.searchResults.length ? 0 : -1;

    if (!state.searchResults.length) {
      searchResultsEl.innerHTML = '<div class="search-empty">未找到匹配内容，请更换关键词。</div>';
      return;
    }
    searchResultsEl.innerHTML = state.searchResults.map(function (item, idx) {
      return '<button type="button" class="search-item" role="option" data-search-idx="' + idx + '" aria-selected="' + (idx === 0 ? 'true' : 'false') + '">' +
        '<div class="search-item-top"><span class="search-kind">' + esc(item.kind) + '</span><span class="search-title">' + highlightMatch(item.title, q) + '</span></div>' +
        '<div class="search-snippet">' + highlightMatch(item.snippet, q) + '</div>' +
      '</button>';
    }).join('');

    qsa('[data-search-idx]', searchResultsEl).forEach(function (btn) {
      btn.addEventListener('click', function () {
        chooseSearchResult(Number(btn.getAttribute('data-search-idx')));
      });
    });
  }

  function updateSearchActive() {
    qsa('[data-search-idx]', searchResultsEl).forEach(function (btn, idx) {
      var sel = idx === state.searchIndex;
      btn.setAttribute('aria-selected', sel ? 'true' : 'false');
      if (sel) btn.scrollIntoView({block: 'nearest'});
    });
  }

  function chooseSearchResult(idx) {
    var item = state.searchResults[idx];
    if (!item) return;
    searchDialog.close();
    navigateHash(item.hash);
  }

  function openSearch() {
    if (!searchDialog.open) searchDialog.showModal();
    runSearch(searchInput.value);
    setTimeout(function () { searchInput.focus(); searchInput.select(); }, 0);
  }

  function initSearch() {
    var kbd = qs('#search-kbd');
    if (kbd) kbd.textContent = isMac ? '⌘K' : '/';

    qs('#search-open-btn').addEventListener('click', openSearch);
    qs('#search-close-btn').addEventListener('click', function () { searchDialog.close(); });
    searchInput.addEventListener('input', function () { runSearch(searchInput.value); });

    searchInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (state.searchResults.length) {
          state.searchIndex = (state.searchIndex + 1) % state.searchResults.length;
          updateSearchActive();
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (state.searchResults.length) {
          state.searchIndex = (state.searchIndex - 1 + state.searchResults.length) % state.searchResults.length;
          updateSearchActive();
        }
      } else if (ev.key === 'Enter' && state.searchIndex >= 0) {
        ev.preventDefault();
        chooseSearchResult(state.searchIndex);
      }
    });

    // Safari fallback for browsers lacking <dialog closedby="any">
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      searchDialog.addEventListener('click', function (event) {
        if (event.target !== searchDialog) return;
        var rect = searchDialog.getBoundingClientRect();
        var inside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        );
        if (!inside) searchDialog.close();
      });
    }

    document.addEventListener('keydown', function (ev) {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        openSearch();
        return;
      }
      if (ev.key === '/' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        var tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || (ev.target && ev.target.isContentEditable)) return;
        ev.preventDefault();
        openSearch();
      }
    });
  }

  /* ---------- Mobile Nav Drawer ---------- */
  function initDrawer() {
    var drawer = qs('#nav-drawer');
    var openBtn = qs('#nav-drawer-open');
    var closeBtn = qs('#nav-drawer-close');
    var scroller = qs('.drawer-scroller', drawer);
    var sheet = qs('.drawer-sheet', drawer);
    if (!drawer || !openBtn || !closeBtn || !scroller || !sheet) return;
    var drawerReady = false;

    function openDrawer() {
      drawerReady = false;
      drawer.showModal();
      openBtn.setAttribute('aria-expanded', 'true');
      if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('scroll-initial-target', 'nearest')) {
        scroller.scrollTo({left: scroller.offsetWidth, behavior: 'instant'});
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            scroller.scrollTo({left: 0, behavior: 'auto'});
          });
        });
      } else {
        scroller.scrollTo({left: 0, behavior: 'auto'});
      }
    }

    function closeDrawerInstant() {
      drawerReady = false;
      if (drawer.open) drawer.close();
      openBtn.setAttribute('aria-expanded', 'false');
    }

    function closeDrawerSmooth() {
      if (!drawer.open) return;
      drawerReady = true;
      scroller.scrollTo({left: scroller.offsetWidth, behavior: 'auto'});
    }

    if ('IntersectionObserver' in window) {
      var threshold = 1 / Math.max(window.innerWidth, 1);
      var io = new IntersectionObserver(function (entries) {
        var entry = entries[entries.length - 1];
        if (!entry) return;
        if (entry.intersectionRatio === 1) {
          drawerReady = true;
          openBtn.setAttribute('aria-expanded', 'true');
        } else if (drawerReady && entry.intersectionRatio < threshold && drawer.open) {
          drawerReady = false;
          drawer.close();
          openBtn.setAttribute('aria-expanded', 'false');
        }
      }, {root: drawer, threshold: [threshold, 1]});
      io.observe(sheet);
    }

    openBtn.addEventListener('click', openDrawer);
    closeBtn.addEventListener('click', closeDrawerSmooth);
    drawer.addEventListener('click', function (ev) {
      var link = ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (link) {
        closeDrawerInstant();
        return;
      }
      if (!sheet.contains(ev.target)) closeDrawerSmooth();
    });
    drawer.addEventListener('cancel', function (ev) {
      if (ev.cancelable) {
        ev.preventDefault();
        closeDrawerSmooth();
      }
    });
    drawer.addEventListener('close', function () {
      drawerReady = false;
      openBtn.setAttribute('aria-expanded', 'false');
    });

    if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('animation-timeline', 'scroll()')) {
      scroller.addEventListener('scroll', function () {
        var w = sheet.offsetWidth || 1;
        var ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / w));
        drawer.style.setProperty('--drawer-backdrop', String(ratio));
      });
    }
  }

  /* ---------- Hash Routing (default: read docs/README.md) ---------- */
  function applyRouteFromHash() {
    var raw = location.hash ? location.hash.slice(1) : '';
    var p = new URLSearchParams(raw);
    var docParam = p.get('doc');
    var secParam = p.get('sec') || '';
    var viewParam = p.get('view');
    var subParam = p.get('sub');
    var focusParam = p.get('focus');
    var stepParam = p.get('step');
    var boardParam = p.get('board');

    if (docParam && docById.has(docParam)) {
      var sameDoc = state.mode === 'read' && state.docId === docParam;
      state.mode = 'read';
      syncModeChrome();
      if (!sameDoc) {
        renderReadDoc(docParam, secParam);
      } else if (secParam) {
        scrollToHeading(secParam, false);
      }
      return;
    }

    // Support #view=sandbox and legacy #view=atlas compatibility
    if (viewParam === 'sandbox' || viewParam === 'atlas') {
      var prevMode = state.mode;
      var prevSub = state.subview;
      state.mode = 'sandbox';
      if (subParam === 'matrix') {
        state.subview = 'matrix';
      } else if (subParam === 'workspace' || subParam === 'sandbox' || subParam === 'map' || !subParam) {
        state.subview = 'workspace';
      }
      if (stepParam && DATA.routingSteps.some(function (s) { return s.id === stepParam; })) {
        state.sandboxTarget = {kind: 'step', id: stepParam};
      } else if (focusParam && DATA.sandboxModules.some(function (m) { return m.id === focusParam; })) {
        state.sandboxTarget = {kind: 'module', id: focusParam};
      }
      if (boardParam && (boardParam === 'all' || boardById.has(boardParam))) {
        state.matrixBoard = boardParam;
      }
      syncModeChrome();
      updateSandbox();
      renderMatrix();
      if (prevMode !== 'sandbox' || prevSub !== state.subview) {
        window.scrollTo({top: 0, behavior: 'auto'});
      }
      return;
    }

    // Empty or unknown hash defaults to reading docs/README.md (文档总览)
    var needRender = state.mode !== 'read' || state.docId !== defaultDocId || !qs('#doc-prose').innerHTML;
    state.mode = 'read';
    syncModeChrome();
    if (needRender) {
      renderReadDoc(defaultDocId, '');
    }
  }

  /* ---------- Global Controls & Keyboard Tabs ---------- */
  function initControls() {
    qsa('[data-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetMode = btn.getAttribute('data-mode');
        if (targetMode === 'read') {
          navigateHash(makeHash({doc: state.docId}));
        } else {
          navigateHash(makeHash({view: 'sandbox', sub: state.subview}));
        }
      });
    });

    var subtabs = qsa('.subtab-btn');
    subtabs.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        navigateHash(makeHash({view: 'sandbox', sub: btn.getAttribute('data-subview')}));
      });
      btn.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
          ev.preventDefault();
          var dir = ev.key === 'ArrowRight' ? 1 : -1;
          var nextBtn = subtabs[(idx + dir + subtabs.length) % subtabs.length];
          nextBtn.focus();
          navigateHash(makeHash({view: 'sandbox', sub: nextBtn.getAttribute('data-subview')}));
        }
      });
    });
  }

  /* ---------- Boot ---------- */
  initTheme();
  renderSandboxOnce();
  renderMatrixOnce();
  initSearch();
  initDrawer();
  initControls();

  window.addEventListener('hashchange', applyRouteFromHash);
  applyRouteFromHash();
})();
`;
}
